package mcp

import (
	"bufio"
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"termlet/internal/ai"
	"termlet/internal/connections"
	"termlet/internal/diagnostics"
	"termlet/internal/storage"
	"termlet/internal/version"
	"time"
)

const (
	DefaultPort            = 4747
	DefaultProtocolVersion = "2024-11-05"
)

// Config configures the local MCP server.
type Config struct {
	Enabled   bool   `json:"enabled"`
	Port      int    `json:"port"`
	AuthToken string `json:"auth_token,omitempty"`
}

// Status describes the current runtime state of the MCP server.
type Status struct {
	Running   bool   `json:"running"`
	Port      int    `json:"port"`
	URL       string `json:"url"`
	AuthToken string `json:"auth_token,omitempty"`
	Error     string `json:"error,omitempty"`
}

type jsonRPCRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type jsonRPCResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Result  interface{}     `json:"result,omitempty"`
	Error   *jsonRPCError   `json:"error,omitempty"`
}

type jsonRPCError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type toolDefinition struct {
	Name        string                 `json:"name"`
	Description string                 `json:"description"`
	InputSchema map[string]interface{} `json:"inputSchema"`
}

type toolCallParams struct {
	Name      string                 `json:"name"`
	Arguments map[string]interface{} `json:"arguments"`
}

type toolCallResult struct {
	Content []toolContentItem `json:"content"`
	IsError bool              `json:"isError,omitempty"`
}

type toolContentItem struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

// Server exposes Termlet SSH & SFTP capabilities over the Model Context Protocol (MCP).
type Server struct {
	mu           sync.Mutex
	connMgr      *connections.Manager
	profileStore *storage.ProfileStorage
	httpServer   *http.Server
	listener     net.Listener
	port         int
	authToken    string
	running      bool
	lastErr      string
}

// NewServer creates a new MCP Server instance.
func NewServer(connMgr *connections.Manager, profileStore *storage.ProfileStorage) *Server {
	return &Server{
		connMgr:      connMgr,
		profileStore: profileStore,
		port:         DefaultPort,
	}
}

// StartHTTP starts the local loopback HTTP MCP server on 127.0.0.1:<port>.
func (s *Server) StartHTTP(port int, authToken string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if port <= 0 || port > 65535 {
		port = DefaultPort
	}
	if s.running && s.port == port && s.authToken == authToken {
		return nil
	}
	s.stopLocked()

	addr := fmt.Sprintf("127.0.0.1:%d", port)
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		s.lastErr = err.Error()
		return fmt.Errorf("failed to listen on %s: %w", addr, err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/mcp", s.handleHTTP)
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"ok":      true,
			"service": "termlet-mcp",
			"version": version.Version,
		})
	})

	srv := &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}

	s.listener = ln
	s.httpServer = srv
	s.port = port
	s.authToken = authToken
	s.running = true
	s.lastErr = ""

	go func() {
		if serveErr := srv.Serve(ln); serveErr != nil && serveErr != http.ErrServerClosed {
			s.mu.Lock()
			s.running = false
			s.lastErr = serveErr.Error()
			s.mu.Unlock()
		}
	}()

	return nil
}

// Stop shuts down the HTTP MCP server if running.
func (s *Server) Stop() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.stopLocked()
}

func (s *Server) stopLocked() {
	if s.httpServer != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		_ = s.httpServer.Shutdown(ctx)
		cancel()
		s.httpServer = nil
	}
	if s.listener != nil {
		_ = s.listener.Close()
		s.listener = nil
	}
	s.running = false
}

// Status returns the current MCP server status.
func (s *Server) Status() Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	return Status{
		Running:   s.running,
		Port:      s.port,
		URL:       fmt.Sprintf("http://127.0.0.1:%d/mcp", s.port),
		AuthToken: s.authToken,
		Error:     s.lastErr,
	}
}

func (s *Server) handleHTTP(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	token := s.authToken
	s.mu.Unlock()

	if token != "" {
		auth := r.Header.Get("Authorization")
		expected := "Bearer " + token
		if subtle.ConstantTimeCompare([]byte(auth), []byte(expected)) != 1 {
			http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
			return
		}
	}

	if r.Method == http.MethodGet {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"service":  "termlet-mcp",
			"version":  version.Version,
			"protocol": DefaultProtocolVersion,
			"status":   "ready",
		})
		return
	}

	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	body, err := io.ReadAll(io.LimitReader(r.Body, 4*1024*1024))
	if err != nil {
		http.Error(w, "failed to read request body", http.StatusBadRequest)
		return
	}

	resp := s.HandleJSONRPC(r.Context(), body)
	if resp == nil {
		w.WriteHeader(http.StatusAccepted)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(resp)
}

// RunStdio runs the MCP server over stdin/stdout (used by `termlet mcp` for Claude Code / Codex).
// If a local Termlet desktop MCP HTTP server is already running, it proxies tool calls to it so
// agents can interact with active GUI SSH sessions seamlessly.
func (s *Server) RunStdio(ctx context.Context, in io.Reader, out io.Writer, proxyURL string, authToken string) error {
	scanner := bufio.NewScanner(in)
	scanner.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
	client := &http.Client{Timeout: 60 * time.Second}

	for scanner.Scan() {
		select {
		case <-ctx.Done():
			return nil
		default:
		}

		line := bytes.TrimSpace(scanner.Bytes())
		if len(line) == 0 {
			continue
		}

		var respBytes []byte
		if proxyURL != "" && isHTTPAlive(client, proxyURL, authToken) {
			proxied, err := proxyToHTTP(client, proxyURL, authToken, line)
			if err == nil {
				respBytes = proxied
			}
		}

		if respBytes == nil {
			resp := s.HandleJSONRPC(ctx, line)
			if resp == nil {
				continue
			}
			encoded, err := json.Marshal(resp)
			if err != nil {
				continue
			}
			respBytes = encoded
		}

		if len(respBytes) > 0 {
			_, _ = out.Write(append(respBytes, '\n'))
		}
	}

	return scanner.Err()
}

func isHTTPAlive(client *http.Client, mcpURL string, authToken string) bool {
	req, err := http.NewRequest(http.MethodGet, mcpURL, nil)
	if err != nil {
		return false
	}
	if authToken != "" {
		req.Header.Set("Authorization", "Bearer "+authToken)
	}
	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	_ = resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}

func proxyToHTTP(client *http.Client, mcpURL string, authToken string, payload []byte) ([]byte, error) {
	req, err := http.NewRequest(http.MethodPost, mcpURL, bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if authToken != "" {
		req.Header.Set("Authorization", "Bearer "+authToken)
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusAccepted || resp.StatusCode == http.StatusNoContent {
		return []byte{}, nil
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("http status %d", resp.StatusCode)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 4*1024*1024))
}

// HandleJSONRPC processes a single JSON-RPC 2.0 MCP message and returns a response (nil for notifications).
func (s *Server) HandleJSONRPC(ctx context.Context, raw []byte) *jsonRPCResponse {
	var req jsonRPCRequest
	if err := json.Unmarshal(raw, &req); err != nil {
		return &jsonRPCResponse{
			JSONRPC: "2.0",
			Error:   &jsonRPCError{Code: -32700, Message: "Parse error: " + err.Error()},
		}
	}

	// Notifications have no ID and expect no response.
	isNotification := len(req.ID) == 0 || string(bytes.TrimSpace(req.ID)) == "null"

	switch req.Method {
	case "initialize":
		return &jsonRPCResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Result: map[string]interface{}{
				"protocolVersion": DefaultProtocolVersion,
				"capabilities": map[string]interface{}{
					"tools": map[string]interface{}{},
				},
				"serverInfo": map[string]interface{}{
					"name":    "termlet-mcp",
					"version": version.Version,
				},
			},
		}

	case "notifications/initialized", "initialized":
		if isNotification {
			return nil
		}
		return &jsonRPCResponse{JSONRPC: "2.0", ID: req.ID, Result: map[string]interface{}{}}

	case "ping":
		return &jsonRPCResponse{JSONRPC: "2.0", ID: req.ID, Result: map[string]interface{}{}}

	case "tools/list":
		return &jsonRPCResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Result: map[string]interface{}{
				"tools": s.toolDefinitions(),
			},
		}

	case "tools/call":
		var params toolCallParams
		if err := json.Unmarshal(req.Params, &params); err != nil {
			return &jsonRPCResponse{
				JSONRPC: "2.0",
				ID:      req.ID,
				Error:   &jsonRPCError{Code: -32602, Message: "Invalid params: " + err.Error()},
			}
		}
		res := s.executeTool(ctx, params.Name, params.Arguments)
		return &jsonRPCResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Result:  res,
		}

	default:
		if isNotification {
			return nil
		}
		return &jsonRPCResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Error:   &jsonRPCError{Code: -32601, Message: "Method not found: " + req.Method},
		}
	}
}

func (s *Server) toolDefinitions() []toolDefinition {
	return []toolDefinition{
		{
			Name:        "list_profiles",
			Description: "List all saved SSH server profiles in Termlet (secrets are never exposed).",
			InputSchema: map[string]interface{}{
				"type":       "object",
				"properties": map[string]interface{}{},
			},
		},
		{
			Name:        "list_sessions",
			Description: "List currently active SSH connections in Termlet.",
			InputSchema: map[string]interface{}{
				"type":       "object",
				"properties": map[string]interface{}{},
			},
		},
		{
			Name:        "exec_command",
			Description: "Execute a shell command on an active SSH session and return stdout, stderr, and exit code.",
			InputSchema: map[string]interface{}{
				"type": "object",
				"properties": map[string]interface{}{
					"session_id": map[string]interface{}{
						"type":        "string",
						"description": "Active SSH session ID (from list_sessions). Optional if only one session is active.",
					},
					"command": map[string]interface{}{
						"type":        "string",
						"description": "Shell command to execute on the remote server.",
					},
				},
				"required": []string{"command"},
			},
		},
		{
			Name:        "list_remote_files",
			Description: "List files and directories at a remote path via SFTP.",
			InputSchema: map[string]interface{}{
				"type": "object",
				"properties": map[string]interface{}{
					"session_id": map[string]interface{}{
						"type":        "string",
						"description": "Active SSH session ID (optional if only one session is active).",
					},
					"path": map[string]interface{}{
						"type":        "string",
						"description": "Remote directory path (defaults to '.').",
					},
				},
			},
		},
		{
			Name:        "read_remote_file",
			Description: "Read the contents of a remote file via SFTP.",
			InputSchema: map[string]interface{}{
				"type": "object",
				"properties": map[string]interface{}{
					"session_id": map[string]interface{}{
						"type":        "string",
						"description": "Active SSH session ID (optional if only one session is active).",
					},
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
			Description: "Write or overwrite a remote file via SFTP.",
			InputSchema: map[string]interface{}{
				"type": "object",
				"properties": map[string]interface{}{
					"session_id": map[string]interface{}{
						"type":        "string",
						"description": "Active SSH session ID (optional if only one session is active).",
					},
					"path": map[string]interface{}{
						"type":        "string",
						"description": "Remote file path to write.",
					},
					"content": map[string]interface{}{
						"type":        "string",
						"description": "Full UTF-8 file content to write.",
					},
				},
				"required": []string{"path", "content"},
			},
		},
		{
			Name:        "get_system_stats",
			Description: "Collect live CPU, RAM, Swap, Disk, Uptime, and top processes from the remote server.",
			InputSchema: map[string]interface{}{
				"type": "object",
				"properties": map[string]interface{}{
					"session_id": map[string]interface{}{
						"type":        "string",
						"description": "Active SSH session ID (optional if only one session is active).",
					},
				},
			},
		},
		{
			Name:        "tail_remote_log",
			Description: "Read the last N lines of a remote log file safely.",
			InputSchema: map[string]interface{}{
				"type": "object",
				"properties": map[string]interface{}{
					"session_id": map[string]interface{}{
						"type":        "string",
						"description": "Active SSH session ID (optional if only one session is active).",
					},
					"path": map[string]interface{}{
						"type":        "string",
						"description": "Remote log file path (e.g. /var/log/syslog).",
					},
					"lines": map[string]interface{}{
						"type":        "integer",
						"description": "Number of trailing lines to read (default 100, max 2000).",
					},
				},
				"required": []string{"path"},
			},
		},
	}
}

func (s *Server) resolveSession(sessionID string) (*connections.Session, error) {
	if s.connMgr == nil {
		return nil, fmt.Errorf("no active Termlet connection manager; open Termlet desktop app and connect to a server first")
	}
	if strings.TrimSpace(sessionID) != "" {
		sess, err := s.connMgr.GetSession(sessionID)
		if err != nil {
			return nil, err
		}
		return sess, nil
	}
	summaries := s.connMgr.ListSessions()
	if len(summaries) == 0 {
		return nil, fmt.Errorf("no active SSH sessions in Termlet; connect to a server first")
	}
	if len(summaries) == 1 {
		return s.connMgr.GetSession(summaries[0].ID)
	}
	return nil, fmt.Errorf("multiple active SSH sessions found (%d); please specify session_id from list_sessions", len(summaries))
}

func (s *Server) executeTool(ctx context.Context, name string, args map[string]interface{}) toolCallResult {
	strArg := func(k string) string {
		if v, ok := args[k]; ok {
			if str, ok := v.(string); ok {
				return str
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
	case "list_profiles":
		if s.profileStore == nil {
			return textResult("[]", false)
		}
		profiles, err := s.profileStore.List()
		if err != nil {
			return textResult("failed to list profiles: "+err.Error(), true)
		}
		return jsonResult(profiles)

	case "list_sessions":
		if s.connMgr == nil {
			return textResult("[]", false)
		}
		return jsonResult(s.connMgr.ListSessions())

	case "exec_command":
		cmd := strArg("command")
		if strings.TrimSpace(cmd) == "" {
			return textResult("command is required", true)
		}
		sess, err := s.resolveSession(strArg("session_id"))
		if err != nil {
			return textResult(err.Error(), true)
		}
		execCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
		defer cancel()
		res, err := sess.ExecCommand(execCtx, cmd, "mcp-exec")
		if err != nil && res == nil {
			return textResult("command execution failed: "+err.Error(), true)
		}
		if res != nil {
			res.Output = ai.RedactCommandOutputIfEnv(cmd, res.Output)
		}
		return jsonResult(res)

	case "list_remote_files":
		sess, err := s.resolveSession(strArg("session_id"))
		if err != nil {
			return textResult(err.Error(), true)
		}
		sftpCl, err := sess.GetSFTP()
		if err != nil {
			return textResult(err.Error(), true)
		}
		path := strArg("path")
		if path == "" {
			path = "."
		}
		files, err := sftpCl.ListDirectory(path)
		if err != nil {
			return textResult("failed to list directory: "+err.Error(), true)
		}
		return jsonResult(files)

	case "read_remote_file":
		path := strArg("path")
		if path == "" {
			return textResult("path is required", true)
		}
		sess, err := s.resolveSession(strArg("session_id"))
		if err != nil {
			return textResult(err.Error(), true)
		}
		sftpCl, err := sess.GetSFTP()
		if err != nil {
			return textResult(err.Error(), true)
		}
		fc, err := sftpCl.ReadFile(path, 2*1024*1024)
		if err != nil {
			return textResult("failed to read file: "+err.Error(), true)
		}
		if ai.IsEnvFile(path) {
			fc.Content = ai.RedactEnvContent(fc.Content)
		}
		return jsonResult(fc)

	case "write_remote_file":
		path := strArg("path")
		if path == "" {
			return textResult("path is required", true)
		}
		sess, err := s.resolveSession(strArg("session_id"))
		if err != nil {
			return textResult(err.Error(), true)
		}
		sftpCl, err := sess.GetSFTP()
		if err != nil {
			return textResult(err.Error(), true)
		}
		res, err := sftpCl.SaveFile(path, strArg("content"), 0)
		if err != nil {
			return textResult("failed to write file: "+err.Error(), true)
		}
		return jsonResult(res)

	case "get_system_stats":
		sess, err := s.resolveSession(strArg("session_id"))
		if err != nil {
			return textResult(err.Error(), true)
		}
		execCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
		defer cancel()
		res, err := sess.ExecCommand(execCtx, diagnostics.GetSystemStatsScript(), "mcp-diag")
		if err != nil || res == nil {
			return textResult(fmt.Sprintf("failed to get stats: %v", err), true)
		}
		return jsonResult(diagnostics.ParseSystemStats(res.Output))

	case "tail_remote_log":
		path := strArg("path")
		if path == "" {
			return textResult("path is required", true)
		}
		lines := intArg("lines", 100)
		if lines <= 0 {
			lines = 100
		}
		if lines > 2000 {
			lines = 2000
		}
		sess, err := s.resolveSession(strArg("session_id"))
		if err != nil {
			return textResult(err.Error(), true)
		}
		escaped := "'" + strings.ReplaceAll(strings.TrimSpace(path), "'", "'\\''") + "'"
		cmd := fmt.Sprintf("tail -n %d %s", lines, escaped)
		execCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
		defer cancel()
		res, err := sess.ExecCommand(execCtx, cmd, "mcp-tail")
		if err != nil && res == nil {
			return textResult("failed to tail log: "+err.Error(), true)
		}
		return jsonResult(res)

	default:
		return textResult("unknown tool: "+name, true)
	}
}

func textResult(text string, isErr bool) toolCallResult {
	return toolCallResult{
		Content: []toolContentItem{{Type: "text", Text: text}},
		IsError: isErr,
	}
}

func jsonResult(v interface{}) toolCallResult {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return textResult("json marshal error: "+err.Error(), true)
	}
	return textResult(string(b), false)
}

// RunCLIEntry executes the `termlet mcp` stdio subcommand.
func RunCLIEntry() error {
	profileStore, _ := storage.NewProfileStorage()
	srv := NewServer(nil, profileStore)
	proxyURL := os.Getenv("TERMLET_MCP_URL")
	if proxyURL == "" {
		proxyURL = fmt.Sprintf("http://127.0.0.1:%d/mcp", DefaultPort)
	}
	authToken := os.Getenv("TERMLET_MCP_TOKEN")
	return srv.RunStdio(context.Background(), os.Stdin, os.Stdout, proxyURL, authToken)
}
