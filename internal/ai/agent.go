package ai

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"termlet/internal/connections"
	"termlet/internal/diagnostics"
	"time"
)

// AgentRequest configures a streaming agentic chat turn.
type AgentRequest struct {
	Provider            string        `json:"provider"`
	Model               string        `json:"model"`
	APIKey              string        `json:"api_key,omitempty"`
	BaseURL             string        `json:"base_url,omitempty"`
	System              string        `json:"system,omitempty"`
	Messages            []ChatMessage `json:"messages"`
	EnableTools         bool          `json:"enable_tools"`
	RequireToolApproval bool          `json:"require_tool_approval"`
}

// StreamEvent is emitted to the frontend over Wails events during streaming.
type StreamEvent struct {
	Type       string `json:"type"` // thought_delta | text_delta | tool_start | tool_approval_required | tool_result | done | error
	Delta      string `json:"delta,omitempty"`
	ToolID     string `json:"tool_id,omitempty"`
	ToolName   string `json:"tool_name,omitempty"`
	ToolArgs   string `json:"tool_args,omitempty"`
	ToolOutput string `json:"tool_output,omitempty"`
	ToolError  bool   `json:"tool_error,omitempty"`
	ElapsedMs  int64  `json:"elapsed_ms,omitempty"`
	Error      string `json:"error,omitempty"`
}

// ToolApprovalFunc blocks until the user approves or denies a mutating tool call.
type ToolApprovalFunc func(toolID, toolName, toolArgs string) bool

type toolRunnerFunc func(toolID, name, rawArgs string) (string, bool)

type agentToolDef struct {
	Name        string
	Description string
	Parameters  map[string]interface{}
}

func defaultAgentTools() []agentToolDef {
	return []agentToolDef{
		{
			Name:        "exec_command",
			Description: "Execute a shell command on the active SSH server and return stdout, stderr, and exit code.",
			Parameters: map[string]interface{}{
				"type": "object",
				"properties": map[string]interface{}{
					"command": map[string]interface{}{
						"type":        "string",
						"description": "Shell command to run on the remote server.",
					},
				},
				"required": []string{"command"},
			},
		},
		{
			Name:        "list_remote_files",
			Description: "List files and directories at a remote path via SFTP.",
			Parameters: map[string]interface{}{
				"type": "object",
				"properties": map[string]interface{}{
					"path": map[string]interface{}{
						"type":        "string",
						"description": "Remote directory path (default '.').",
					},
				},
			},
		},
		{
			Name:        "read_remote_file",
			Description: "Read the contents of a remote file via SFTP.",
			Parameters: map[string]interface{}{
				"type": "object",
				"properties": map[string]interface{}{
					"path": map[string]interface{}{
						"type":        "string",
						"description": "Remote file path to read.",
					},
				},
				"required": []string{"path"},
			},
		},
		{
			Name:        "write_remote_file",
			Description: "Write or update a remote file via SFTP.",
			Parameters: map[string]interface{}{
				"type": "object",
				"properties": map[string]interface{}{
					"path": map[string]interface{}{
						"type":        "string",
						"description": "Remote file path.",
					},
					"content": map[string]interface{}{
						"type":        "string",
						"description": "Full file content to write.",
					},
				},
				"required": []string{"path", "content"},
			},
		},
		{
			Name:        "get_system_stats",
			Description: "Collect live CPU, RAM, Swap, Disk, Uptime, and top processes from the remote server.",
			Parameters: map[string]interface{}{
				"type":       "object",
				"properties": map[string]interface{}{},
			},
		},
		{
			Name:        "tail_remote_log",
			Description: "Read the last N lines of a remote log file.",
			Parameters: map[string]interface{}{
				"type": "object",
				"properties": map[string]interface{}{
					"path": map[string]interface{}{
						"type":        "string",
						"description": "Remote log file path.",
					},
					"lines": map[string]interface{}{
						"type":        "integer",
						"description": "Number of trailing lines (default 100).",
					},
				},
				"required": []string{"path"},
			},
		},
	}
}

func executeServerTool(ctx context.Context, sess *connections.Session, name string, rawArgs string) (string, bool) {
	if sess == nil {
		return "No active SSH session connected in Termlet. Connect to a server first.", true
	}

	var args map[string]interface{}
	if strings.TrimSpace(rawArgs) != "" {
		_ = json.Unmarshal([]byte(rawArgs), &args)
	}
	if args == nil {
		args = map[string]interface{}{}
	}
	strArg := func(k string) string {
		if v, ok := args[k]; ok {
			if s, ok := v.(string); ok {
				return s
			}
		}
		return ""
	}
	intArg := func(k string, def int) int {
		if v, ok := args[k]; ok {
			switch n := v.(type) {
			case float64:
				return int(n)
			case int:
				return n
			}
		}
		return def
	}

	switch name {
	case "exec_command":
		cmd := strArg("command")
		if strings.TrimSpace(cmd) == "" {
			return "command is required", true
		}
		execCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
		defer cancel()
		res, err := sess.ExecCommand(execCtx, cmd, "ai-agent")
		if err != nil && res == nil {
			return "command failed: " + err.Error(), true
		}
		if res != nil {
			res.Output = RedactCommandOutputIfEnv(cmd, res.Output)
		}
		b, _ := json.MarshalIndent(res, "", "  ")
		return string(b), res != nil && res.ExitCode != 0

	case "list_remote_files":
		sftpCl, err := sess.GetSFTP()
		if err != nil {
			return err.Error(), true
		}
		p := strArg("path")
		if p == "" {
			p = "."
		}
		files, err := sftpCl.ListDirectory(p)
		if err != nil {
			return "list_remote_files error: " + err.Error(), true
		}
		b, _ := json.MarshalIndent(files, "", "  ")
		return string(b), false

	case "read_remote_file":
		p := strArg("path")
		if p == "" {
			return "path is required", true
		}
		sftpCl, err := sess.GetSFTP()
		if err != nil {
			return err.Error(), true
		}
		fc, err := sftpCl.ReadFile(p, 512*1024)
		if err != nil {
			return "read_remote_file error: " + err.Error(), true
		}
		if IsEnvFile(p) {
			return RedactEnvContent(fc.Content), false
		}
		return fc.Content, false

	case "write_remote_file":
		p := strArg("path")
		if p == "" {
			return "path is required", true
		}
		sftpCl, err := sess.GetSFTP()
		if err != nil {
			return err.Error(), true
		}
		res, err := sftpCl.SaveFile(p, strArg("content"), 0)
		if err != nil {
			return "write_remote_file error: " + err.Error(), true
		}
		b, _ := json.MarshalIndent(res, "", "  ")
		return string(b), false

	case "get_system_stats":
		execCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
		defer cancel()
		res, err := sess.ExecCommand(execCtx, diagnostics.GetSystemStatsScript(), "ai-diag")
		if err != nil || res == nil {
			return fmt.Sprintf("get_system_stats failed: %v", err), true
		}
		stats := diagnostics.ParseSystemStats(res.Output)
		b, _ := json.MarshalIndent(stats, "", "  ")
		return string(b), false

	case "tail_remote_log":
		p := strArg("path")
		if p == "" {
			return "path is required", true
		}
		lines := intArg("lines", 100)
		if lines <= 0 {
			lines = 100
		}
		if lines > 2000 {
			lines = 2000
		}
		escaped := "'" + strings.ReplaceAll(strings.TrimSpace(p), "'", "'\\''") + "'"
		cmd := fmt.Sprintf("tail -n %d %s", lines, escaped)
		execCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
		defer cancel()
		res, err := sess.ExecCommand(execCtx, cmd, "ai-tail")
		if err != nil && res == nil {
			return "tail_remote_log failed: " + err.Error(), true
		}
		if res != nil && res.Output != "" {
			return res.Output, res.ExitCode != 0
		}
		if res != nil && res.Error != "" {
			return res.Error, true
		}
		return "", false

	default:
		return "unknown tool: " + name, true
	}
}

// RunAgentStream executes a streaming multi-step AI agent loop with tool calls and emits StreamEvents.
func RunAgentStream(ctx context.Context, req AgentRequest, sess *connections.Session, emit func(StreamEvent)) {
	RunAgentStreamWithApproval(ctx, req, sess, emit, nil)
}

// RunAgentStreamWithApproval executes a streaming agent loop with optional user approval for mutating tools.
func RunAgentStreamWithApproval(ctx context.Context, req AgentRequest, sess *connections.Session, emit func(StreamEvent), approveFn ToolApprovalFunc) {
	startTime := time.Now()
	provider := strings.ToLower(strings.TrimSpace(req.Provider))
	if provider == "" {
		provider = "openai"
	}
	model := strings.TrimSpace(req.Model)
	if model == "" {
		emit(StreamEvent{Type: "error", Error: "model is required"})
		return
	}

	runTool := func(toolID, name, rawArgs string) (string, bool) {
		if req.RequireToolApproval && approveFn != nil && (name == "exec_command" || name == "write_remote_file") {
			emit(StreamEvent{
				Type:     "tool_approval_required",
				ToolID:   toolID,
				ToolName: name,
				ToolArgs: rawArgs,
			})
			if !approveFn(toolID, name, rawArgs) {
				return "Tool execution denied by user.", true
			}
		}
		return executeServerTool(ctx, sess, name, rawArgs)
	}

	var err error
	switch provider {
	case "anthropic":
		err = streamAnthropicAgent(ctx, req, model, sess != nil, runTool, emit)
	case "gemini":
		err = streamGeminiAgent(ctx, req, model, sess != nil, runTool, emit)
	case "ollama":
		base := strings.TrimRight(strings.TrimSpace(req.BaseURL), "/")
		if base == "" {
			base = "http://127.0.0.1:11434/v1"
		}
		err = streamOpenAIAgent(ctx, req, model, base, sess != nil, runTool, emit)
	case "openai", "custom":
		base := strings.TrimRight(strings.TrimSpace(req.BaseURL), "/")
		if base == "" {
			base = "https://api.openai.com/v1"
		}
		err = streamOpenAIAgent(ctx, req, model, base, sess != nil, runTool, emit)
	default:
		err = fmt.Errorf("unsupported provider: %s", req.Provider)
	}

	if err != nil {
		if ctx.Err() != nil {
			emit(StreamEvent{Type: "done", ElapsedMs: time.Since(startTime).Milliseconds()})
			return
		}
		emit(StreamEvent{Type: "error", Error: err.Error(), ElapsedMs: time.Since(startTime).Milliseconds()})
		return
	}
	emit(StreamEvent{Type: "done", ElapsedMs: time.Since(startTime).Milliseconds()})
}

func streamOpenAIAgent(ctx context.Context, req AgentRequest, model, baseURL string, hasSession bool, runTool toolRunnerFunc, emit func(StreamEvent)) error {
	msgs := make([]map[string]interface{}, 0, len(req.Messages)+1)
	if strings.TrimSpace(req.System) != "" {
		msgs = append(msgs, map[string]interface{}{"role": "system", "content": req.System})
	}
	for _, m := range req.Messages {
		msgs = append(msgs, map[string]interface{}{"role": m.Role, "content": m.Content})
	}

	var tools []map[string]interface{}
	if req.EnableTools && hasSession {
		for _, td := range defaultAgentTools() {
			tools = append(tools, map[string]interface{}{
				"type": "function",
				"function": map[string]interface{}{
					"name":        td.Name,
					"description": td.Description,
					"parameters":  td.Parameters,
				},
			})
		}
	}

	client := &http.Client{Timeout: 0}
	const maxTurns = 10

	for turn := 0; turn < maxTurns; turn++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}

		payload := map[string]interface{}{
			"model":    model,
			"messages": msgs,
			"stream":   true,
		}
		if len(tools) > 0 {
			payload["tools"] = tools
		}

		body, _ := json.Marshal(payload)
		httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, baseURL+"/chat/completions", bytes.NewReader(body))
		if err != nil {
			return err
		}
		httpReq.Header.Set("Content-Type", "application/json")
		if strings.TrimSpace(req.APIKey) != "" {
			httpReq.Header.Set("Authorization", "Bearer "+strings.TrimSpace(req.APIKey))
		}

		resp, err := client.Do(httpReq)
		if err != nil {
			return err
		}
		if resp.StatusCode >= 400 {
			raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1024*1024))
			resp.Body.Close()
			return fmt.Errorf("provider error (%d): %s", resp.StatusCode, strings.TrimSpace(string(raw)))
		}

		type pendingTool struct {
			ID   string
			Name string
			Args strings.Builder
		}
		toolCallsMap := map[int]*pendingTool{}
		var textAcc strings.Builder

		scanner := bufio.NewScanner(resp.Body)
		scanner.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)

		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if !strings.HasPrefix(line, "data:") {
				continue
			}
			data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
			if data == "[DONE]" {
				break
			}

			var chunk struct {
				Choices []struct {
					Delta struct {
						Content          string `json:"content"`
						ReasoningContent string `json:"reasoning_content"`
						ToolCalls        []struct {
							Index    int    `json:"index"`
							ID       string `json:"id"`
							Function struct {
								Name      string `json:"name"`
								Arguments string `json:"arguments"`
							} `json:"function"`
						} `json:"tool_calls"`
					} `json:"delta"`
				} `json:"choices"`
			}
			if err := json.Unmarshal([]byte(data), &chunk); err != nil || len(chunk.Choices) == 0 {
				continue
			}

			delta := chunk.Choices[0].Delta
			if delta.ReasoningContent != "" {
				emit(StreamEvent{Type: "thought_delta", Delta: delta.ReasoningContent})
			}
			if delta.Content != "" {
				textAcc.WriteString(delta.Content)
				emit(StreamEvent{Type: "text_delta", Delta: delta.Content})
			}
			for _, tc := range delta.ToolCalls {
				pt, ok := toolCallsMap[tc.Index]
				if !ok {
					pt = &pendingTool{}
					toolCallsMap[tc.Index] = pt
				}
				if tc.ID != "" {
					pt.ID = tc.ID
				}
				if tc.Function.Name != "" {
					pt.Name += tc.Function.Name
				}
				if tc.Function.Arguments != "" {
					pt.Args.WriteString(tc.Function.Arguments)
				}
			}
		}
		resp.Body.Close()

		if len(toolCallsMap) == 0 {
			return nil
		}

		// Execute tool calls in index order
		assistantToolCalls := make([]map[string]interface{}, 0, len(toolCallsMap))
		for i := 0; i < len(toolCallsMap); i++ {
			pt, ok := toolCallsMap[i]
			if !ok {
				continue
			}
			if pt.ID == "" {
				pt.ID = fmt.Sprintf("call_%d_%d", turn, i)
			}
			assistantToolCalls = append(assistantToolCalls, map[string]interface{}{
				"id":   pt.ID,
				"type": "function",
				"function": map[string]interface{}{
					"name":      pt.Name,
					"arguments": pt.Args.String(),
				},
			})
		}

		msgs = append(msgs, map[string]interface{}{
			"role":       "assistant",
			"content":    textAcc.String(),
			"tool_calls": assistantToolCalls,
		})

		for i := 0; i < len(toolCallsMap); i++ {
			pt, ok := toolCallsMap[i]
			if !ok {
				continue
			}
			argsStr := pt.Args.String()
			emit(StreamEvent{
				Type:     "tool_start",
				ToolID:   pt.ID,
				ToolName: pt.Name,
				ToolArgs: argsStr,
			})
			out, isErr := runTool(pt.ID, pt.Name, argsStr)
			emit(StreamEvent{
				Type:       "tool_result",
				ToolID:     pt.ID,
				ToolName:   pt.Name,
				ToolArgs:   argsStr,
				ToolOutput: out,
				ToolError:  isErr,
			})
			msgs = append(msgs, map[string]interface{}{
				"role":         "tool",
				"tool_call_id": pt.ID,
				"content":      out,
			})
		}
	}
	return nil
}

func streamAnthropicAgent(ctx context.Context, req AgentRequest, model string, hasSession bool, runTool toolRunnerFunc, emit func(StreamEvent)) error {
	if strings.TrimSpace(req.APIKey) == "" {
		return fmt.Errorf("Anthropic API key is required")
	}

	msgs := make([]map[string]interface{}, 0, len(req.Messages))
	for _, m := range req.Messages {
		role := m.Role
		if role != "assistant" {
			role = "user"
		}
		msgs = append(msgs, map[string]interface{}{"role": role, "content": m.Content})
	}

	var tools []map[string]interface{}
	if req.EnableTools && hasSession {
		for _, td := range defaultAgentTools() {
			tools = append(tools, map[string]interface{}{
				"name":         td.Name,
				"description":  td.Description,
				"input_schema": td.Parameters,
			})
		}
	}

	client := &http.Client{Timeout: 0}
	const maxTurns = 10

	for turn := 0; turn < maxTurns; turn++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}

		payload := map[string]interface{}{
			"model":      model,
			"max_tokens": 4096,
			"messages":   msgs,
			"stream":     true,
		}
		if strings.TrimSpace(req.System) != "" {
			payload["system"] = req.System
		}
		if len(tools) > 0 {
			payload["tools"] = tools
		}

		body, _ := json.Marshal(payload)
		httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.anthropic.com/v1/messages", bytes.NewReader(body))
		if err != nil {
			return err
		}
		httpReq.Header.Set("Content-Type", "application/json")
		httpReq.Header.Set("x-api-key", strings.TrimSpace(req.APIKey))
		httpReq.Header.Set("anthropic-version", "2023-06-01")

		resp, err := client.Do(httpReq)
		if err != nil {
			return err
		}
		if resp.StatusCode >= 400 {
			raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1024*1024))
			resp.Body.Close()
			return fmt.Errorf("anthropic error (%d): %s", resp.StatusCode, strings.TrimSpace(string(raw)))
		}

		type toolUseBlock struct {
			ID   string
			Name string
			Args strings.Builder
		}
		blocks := map[int]*toolUseBlock{}
		var textAcc strings.Builder

		scanner := bufio.NewScanner(resp.Body)
		scanner.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)

		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if !strings.HasPrefix(line, "data:") {
				continue
			}
			data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
			var ev struct {
				Type         string `json:"type"`
				Index        int    `json:"index"`
				ContentBlock struct {
					Type string `json:"type"`
					ID   string `json:"id"`
					Name string `json:"name"`
				} `json:"content_block"`
				Delta struct {
					Type        string `json:"type"`
					Text        string `json:"text"`
					Thinking    string `json:"thinking"`
					PartialJSON string `json:"partial_json"`
				} `json:"delta"`
			}
			if err := json.Unmarshal([]byte(data), &ev); err != nil {
				continue
			}
			switch ev.Type {
			case "content_block_start":
				if ev.ContentBlock.Type == "tool_use" {
					blocks[ev.Index] = &toolUseBlock{
						ID:   ev.ContentBlock.ID,
						Name: ev.ContentBlock.Name,
					}
				}
			case "content_block_delta":
				if ev.Delta.Type == "thinking_delta" && ev.Delta.Thinking != "" {
					emit(StreamEvent{Type: "thought_delta", Delta: ev.Delta.Thinking})
				} else if ev.Delta.Type == "text_delta" && ev.Delta.Text != "" {
					textAcc.WriteString(ev.Delta.Text)
					emit(StreamEvent{Type: "text_delta", Delta: ev.Delta.Text})
				} else if ev.Delta.Type == "input_json_delta" && ev.Delta.PartialJSON != "" {
					if b, ok := blocks[ev.Index]; ok {
						b.Args.WriteString(ev.Delta.PartialJSON)
					}
				}
			}
		}
		resp.Body.Close()

		if len(blocks) == 0 {
			return nil
		}

		assistantContent := make([]map[string]interface{}, 0)
		if textAcc.Len() > 0 {
			assistantContent = append(assistantContent, map[string]interface{}{
				"type": "text",
				"text": textAcc.String(),
			})
		}

		toolResults := make([]map[string]interface{}, 0, len(blocks))
		for _, b := range blocks {
			argsStr := b.Args.String()
			if strings.TrimSpace(argsStr) == "" {
				argsStr = "{}"
			}
			var parsedArgs interface{}
			_ = json.Unmarshal([]byte(argsStr), &parsedArgs)
			if parsedArgs == nil {
				parsedArgs = map[string]interface{}{}
			}
			assistantContent = append(assistantContent, map[string]interface{}{
				"type":  "tool_use",
				"id":    b.ID,
				"name":  b.Name,
				"input": parsedArgs,
			})

			emit(StreamEvent{Type: "tool_start", ToolID: b.ID, ToolName: b.Name, ToolArgs: argsStr})
			out, isErr := runTool(b.ID, b.Name, argsStr)
			emit(StreamEvent{Type: "tool_result", ToolID: b.ID, ToolName: b.Name, ToolArgs: argsStr, ToolOutput: out, ToolError: isErr})

			toolResults = append(toolResults, map[string]interface{}{
				"type":        "tool_result",
				"tool_use_id": b.ID,
				"content":     out,
				"is_error":    isErr,
			})
		}

		msgs = append(msgs, map[string]interface{}{"role": "assistant", "content": assistantContent})
		msgs = append(msgs, map[string]interface{}{"role": "user", "content": toolResults})
	}
	return nil
}

func streamGeminiAgent(ctx context.Context, req AgentRequest, model string, hasSession bool, runTool toolRunnerFunc, emit func(StreamEvent)) error {
	if strings.TrimSpace(req.APIKey) == "" {
		return fmt.Errorf("Gemini API key is required")
	}

	contents := make([]map[string]interface{}, 0, len(req.Messages))
	for _, m := range req.Messages {
		role := "user"
		if m.Role == "assistant" {
			role = "model"
		}
		contents = append(contents, map[string]interface{}{
			"role":  role,
			"parts": []map[string]interface{}{{"text": m.Content}},
		})
	}

	var funcDecls []map[string]interface{}
	if req.EnableTools && hasSession {
		for _, td := range defaultAgentTools() {
			funcDecls = append(funcDecls, map[string]interface{}{
				"name":        td.Name,
				"description": td.Description,
				"parameters":  td.Parameters,
			})
		}
	}

	client := &http.Client{Timeout: 0}
	const maxTurns = 10

	for turn := 0; turn < maxTurns; turn++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}

		payload := map[string]interface{}{
			"contents": contents,
		}
		if strings.TrimSpace(req.System) != "" {
			payload["systemInstruction"] = map[string]interface{}{
				"parts": []map[string]string{{"text": req.System}},
			}
		}
		if len(funcDecls) > 0 {
			payload["tools"] = []map[string]interface{}{{"functionDeclarations": funcDecls}}
		}

		body, _ := json.Marshal(payload)
		endpoint := fmt.Sprintf("https://generativelanguage.googleapis.com/v1beta/models/%s:streamGenerateContent?alt=sse&key=%s", model, strings.TrimSpace(req.APIKey))
		httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
		if err != nil {
			return err
		}
		httpReq.Header.Set("Content-Type", "application/json")

		resp, err := client.Do(httpReq)
		if err != nil {
			return err
		}
		if resp.StatusCode >= 400 {
			raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1024*1024))
			resp.Body.Close()
			return fmt.Errorf("gemini error (%d): %s", resp.StatusCode, strings.TrimSpace(string(raw)))
		}

		type pendingCall struct {
			Name string
			Args map[string]interface{}
		}
		var calls []pendingCall
		var modelParts []json.RawMessage

		scanner := bufio.NewScanner(resp.Body)
		scanner.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)

		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if !strings.HasPrefix(line, "data:") {
				continue
			}
			data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
			var chunk struct {
				Candidates []struct {
					Content struct {
						Parts []json.RawMessage `json:"parts"`
					} `json:"content"`
				} `json:"candidates"`
			}
			if err := json.Unmarshal([]byte(data), &chunk); err != nil || len(chunk.Candidates) == 0 {
				continue
			}
			for _, rawPart := range chunk.Candidates[0].Content.Parts {
				var p struct {
					Thought      bool   `json:"thought"`
					Text         string `json:"text"`
					FunctionCall *struct {
						Name string                 `json:"name"`
						Args map[string]interface{} `json:"args"`
					} `json:"functionCall"`
				}
				if err := json.Unmarshal(rawPart, &p); err != nil {
					continue
				}
				// Preserve exact raw part (including thoughtSignature / thought flags) for Gemini multi-turn tool calls.
				modelParts = append(modelParts, rawPart)
				if p.Text != "" {
					if p.Thought {
						emit(StreamEvent{Type: "thought_delta", Delta: p.Text})
					} else {
						emit(StreamEvent{Type: "text_delta", Delta: p.Text})
					}
				}
				if p.FunctionCall != nil {
					calls = append(calls, pendingCall{Name: p.FunctionCall.Name, Args: p.FunctionCall.Args})
				}
			}
		}
		resp.Body.Close()

		if len(calls) == 0 {
			return nil
		}

		contents = append(contents, map[string]interface{}{"role": "model", "parts": modelParts})
		responseParts := make([]map[string]interface{}, 0, len(calls))

		for idx, c := range calls {
			argsBytes, _ := json.Marshal(c.Args)
			argsStr := string(argsBytes)
			toolID := fmt.Sprintf("gem_%d_%d", turn, idx)
			emit(StreamEvent{Type: "tool_start", ToolID: toolID, ToolName: c.Name, ToolArgs: argsStr})
			out, isErr := runTool(toolID, c.Name, argsStr)
			emit(StreamEvent{Type: "tool_result", ToolID: toolID, ToolName: c.Name, ToolArgs: argsStr, ToolOutput: out, ToolError: isErr})

			responseParts = append(responseParts, map[string]interface{}{
				"functionResponse": map[string]interface{}{
					"name": c.Name,
					"response": map[string]interface{}{
						"output": out,
						"error":  isErr,
					},
				},
			})
		}

		contents = append(contents, map[string]interface{}{"role": "user", "parts": responseParts})
	}
	return nil
}
