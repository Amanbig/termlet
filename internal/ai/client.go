package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// Config stores AI provider settings, API keys, and MCP server configuration.
type Config struct {
	Provider   string            `json:"provider"`
	Model      string            `json:"model"`
	BaseURL    string            `json:"base_url,omitempty"`
	APIKeys    map[string]string `json:"api_keys,omitempty"`
	MCPEnabled bool              `json:"mcp_enabled"`
	MCPPort    int               `json:"mcp_port"`
	MCPToken   string            `json:"mcp_token,omitempty"`
}

func defaultBaseURLForProvider(provider string) string {
	switch strings.ToLower(strings.TrimSpace(provider)) {
	case "openai":
		return "https://api.openai.com/v1"
	case "anthropic":
		return "https://api.anthropic.com"
	case "gemini":
		return "https://generativelanguage.googleapis.com/v1beta"
	case "openrouter":
		return "https://openrouter.ai/api/v1"
	case "groq":
		return "https://api.groq.com/openai/v1"
	case "deepseek":
		return "https://api.deepseek.com/v1"
	case "mistral":
		return "https://api.mistral.ai/v1"
	case "xai":
		return "https://api.x.ai/v1"
	case "together":
		return "https://api.together.xyz/v1"
	case "ollama":
		return "http://127.0.0.1:11434/v1"
	case "lmstudio":
		return "http://127.0.0.1:1234/v1"
	default:
		return ""
	}
}

func isOpenAICompatibleProvider(provider string) bool {
	switch strings.ToLower(strings.TrimSpace(provider)) {
	case "openai", "openrouter", "groq", "deepseek", "mistral", "xai", "together", "ollama", "lmstudio", "custom":
		return true
	default:
		return false
	}
}

func resolveBaseURL(provider string, baseURL string) (string, error) {
	p := strings.ToLower(strings.TrimSpace(provider))
	if p == "" {
		p = "openai"
	}
	base := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if base == "" {
		base = defaultBaseURLForProvider(p)
	}
	if base == "" {
		if p == "custom" {
			return "", fmt.Errorf("base URL is required for custom provider")
		}
		return "", fmt.Errorf("unsupported AI provider: %s", provider)
	}
	switch p {
	case "anthropic":
		base = strings.TrimSuffix(base, "/v1")
	case "gemini":
		if !strings.HasSuffix(base, "/v1beta") && !strings.HasSuffix(base, "/v1") {
			base += "/v1beta"
		}
	}
	return base, nil
}

// ChatMessage represents a single turn in the AI conversation.
type ChatMessage struct {
	Role    string `json:"role"` // system | user | assistant
	Content string `json:"content"`
}

// ChatRequest is sent from the frontend AI Sidepanel to the Go backend.
type ChatRequest struct {
	Provider    string        `json:"provider"`
	Model       string        `json:"model"`
	APIKey      string        `json:"api_key,omitempty"`
	BaseURL     string        `json:"base_url,omitempty"`
	System      string        `json:"system,omitempty"`
	Messages    []ChatMessage `json:"messages"`
	Temperature float64       `json:"temperature,omitempty"`
}

// ChatResponse returns the model's reply.
type ChatResponse struct {
	Content string `json:"content"`
	Model   string `json:"model"`
}

// ConfigStore persists AI & MCP configuration with 0600 file permissions.
type ConfigStore struct {
	mu       sync.Mutex
	filePath string
}

// NewConfigStore initializes a ConfigStore under ~/.config/termlet/ai_config.json.
func NewConfigStore() (*ConfigStore, error) {
	cfgDir, err := os.UserConfigDir()
	if err != nil {
		cfgDir = os.TempDir()
	}
	dir := filepath.Join(cfgDir, "termlet")
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	return &ConfigStore{
		filePath: filepath.Join(dir, "ai_config.json"),
	}, nil
}

// DefaultConfig returns sensible defaults.
func DefaultConfig() Config {
	return Config{
		Provider:   "openai",
		Model:      "gpt-4.1",
		APIKeys:    map[string]string{},
		MCPEnabled: true,
		MCPPort:    4747,
	}
}

// Load reads the config from disk, returning defaults if not yet created.
func (cs *ConfigStore) Load() (Config, error) {
	cs.mu.Lock()
	defer cs.mu.Unlock()

	def := DefaultConfig()
	data, err := os.ReadFile(cs.filePath)
	if err != nil {
		if os.IsNotExist(err) {
			return def, nil
		}
		return def, err
	}
	var cfg Config
	if err := json.Unmarshal(data, &cfg); err != nil {
		return def, err
	}
	if cfg.APIKeys == nil {
		cfg.APIKeys = map[string]string{}
	}
	if cfg.Provider == "" {
		cfg.Provider = def.Provider
	}
	if cfg.Model == "" {
		cfg.Model = def.Model
	}
	if cfg.MCPPort <= 0 {
		cfg.MCPPort = def.MCPPort
	}
	return cfg, nil
}

// Save writes the config to disk with 0600 permissions.
func (cs *ConfigStore) Save(cfg Config) error {
	cs.mu.Lock()
	defer cs.mu.Unlock()

	if cfg.APIKeys == nil {
		cfg.APIKeys = map[string]string{}
	}
	if cfg.MCPPort <= 0 {
		cfg.MCPPort = 4747
	}
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(cs.filePath, data, 0600)
}

// SendChat dispatches a chat completion request to OpenAI, Anthropic, Gemini, Ollama, or a custom OpenAI-compatible endpoint.
func SendChat(ctx context.Context, req ChatRequest) (*ChatResponse, error) {
	if len(req.Messages) == 0 {
		return nil, fmt.Errorf("messages cannot be empty")
	}
	provider := strings.ToLower(strings.TrimSpace(req.Provider))
	if provider == "" {
		provider = "openai"
	}
	model := strings.TrimSpace(req.Model)
	if model == "" {
		return nil, fmt.Errorf("model name is required")
	}

	client := &http.Client{Timeout: 90 * time.Second}

	base, err := resolveBaseURL(provider, req.BaseURL)
	if err != nil {
		return nil, err
	}

	switch provider {
	case "anthropic":
		return callAnthropic(ctx, client, req, model, base)
	case "gemini":
		return callGemini(ctx, client, req, model, base)
	default:
		if isOpenAICompatibleProvider(provider) {
			return callOpenAICompatible(ctx, client, req, model, base)
		}
		return nil, fmt.Errorf("unsupported AI provider: %s", req.Provider)
	}
}

func callOpenAICompatible(ctx context.Context, client *http.Client, req ChatRequest, model string, baseURL string) (*ChatResponse, error) {
	msgs := make([]map[string]string, 0, len(req.Messages)+1)
	if strings.TrimSpace(req.System) != "" {
		msgs = append(msgs, map[string]string{"role": "system", "content": req.System})
	}
	for _, m := range req.Messages {
		msgs = append(msgs, map[string]string{"role": m.Role, "content": m.Content})
	}

	payload := map[string]interface{}{
		"model":    model,
		"messages": msgs,
	}
	if req.Temperature > 0 {
		payload["temperature"] = req.Temperature
	}

	body, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	endpoint := baseURL + "/chat/completions"
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	if strings.TrimSpace(req.APIKey) != "" {
		httpReq.Header.Set("Authorization", "Bearer "+strings.TrimSpace(req.APIKey))
	}

	resp, err := client.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("request failed: %w", err)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 4*1024*1024))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("provider error (%d): %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}

	var parsed struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
		Model string `json:"model"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, fmt.Errorf("failed to parse response: %w", err)
	}
	if len(parsed.Choices) == 0 {
		return nil, fmt.Errorf("empty choices returned by model")
	}
	usedModel := parsed.Model
	if usedModel == "" {
		usedModel = model
	}
	return &ChatResponse{
		Content: parsed.Choices[0].Message.Content,
		Model:   usedModel,
	}, nil
}

func callAnthropic(ctx context.Context, client *http.Client, req ChatRequest, model string, baseURL string) (*ChatResponse, error) {
	if strings.TrimSpace(req.APIKey) == "" {
		return nil, fmt.Errorf("Anthropic API key is required")
	}

	msgs := make([]map[string]string, 0, len(req.Messages))
	for _, m := range req.Messages {
		role := m.Role
		if role != "assistant" {
			role = "user"
		}
		msgs = append(msgs, map[string]string{"role": role, "content": m.Content})
	}

	payload := map[string]interface{}{
		"model":      model,
		"max_tokens": 4096,
		"messages":   msgs,
	}
	if strings.TrimSpace(req.System) != "" {
		payload["system"] = req.System
	}

	body, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, baseURL+"/v1/messages", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("x-api-key", strings.TrimSpace(req.APIKey))
	httpReq.Header.Set("anthropic-version", "2023-06-01")

	resp, err := client.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("anthropic request failed: %w", err)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 4*1024*1024))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("anthropic error (%d): %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}

	var parsed struct {
		Content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
		Model string `json:"model"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, fmt.Errorf("failed to parse anthropic response: %w", err)
	}
	var out strings.Builder
	for _, block := range parsed.Content {
		if block.Type == "text" {
			out.WriteString(block.Text)
		}
	}
	return &ChatResponse{
		Content: out.String(),
		Model:   parsed.Model,
	}, nil
}

func callGemini(ctx context.Context, client *http.Client, req ChatRequest, model string, baseURL string) (*ChatResponse, error) {
	if strings.TrimSpace(req.APIKey) == "" {
		return nil, fmt.Errorf("Gemini API key is required")
	}

	contents := make([]map[string]interface{}, 0, len(req.Messages))
	for _, m := range req.Messages {
		role := "user"
		if m.Role == "assistant" {
			role = "model"
		}
		contents = append(contents, map[string]interface{}{
			"role":  role,
			"parts": []map[string]string{{"text": m.Content}},
		})
	}

	payload := map[string]interface{}{
		"contents": contents,
	}
	if strings.TrimSpace(req.System) != "" {
		payload["systemInstruction"] = map[string]interface{}{
			"parts": []map[string]string{{"text": req.System}},
		}
	}

	body, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	endpoint := fmt.Sprintf("%s/models/%s:generateContent?key=%s", baseURL, url.PathEscape(model), url.QueryEscape(strings.TrimSpace(req.APIKey)))
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("gemini request failed: %w", err)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 4*1024*1024))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("gemini error (%d): %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}

	var parsed struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text string `json:"text"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, fmt.Errorf("failed to parse gemini response: %w", err)
	}
	if len(parsed.Candidates) == 0 || len(parsed.Candidates[0].Content.Parts) == 0 {
		return nil, fmt.Errorf("empty response from Gemini")
	}
	var out strings.Builder
	for _, p := range parsed.Candidates[0].Content.Parts {
		out.WriteString(p.Text)
	}
	return &ChatResponse{
		Content: out.String(),
		Model:   model,
	}, nil
}

// FetchAvailableModels queries the provider's live /models endpoint to populate the model picker.
func FetchAvailableModels(ctx context.Context, provider string, apiKey string, baseURL string) ([]string, error) {
	p := strings.ToLower(strings.TrimSpace(provider))
	if p == "" {
		p = "openai"
	}
	base, err := resolveBaseURL(p, baseURL)
	if err != nil {
		return nil, err
	}

	key := strings.TrimSpace(apiKey)
	client := &http.Client{Timeout: 10 * time.Second}

	switch p {
	case "anthropic":
		if key == "" {
			return nil, fmt.Errorf("Anthropic API key is required to fetch models")
		}
		endpoint := base + "/v1/models?limit=100"
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("x-api-key", key)
		req.Header.Set("anthropic-version", "2023-06-01")
		return fetchDataIDModels(client, req)

	case "gemini":
		if key == "" {
			return nil, fmt.Errorf("Gemini API key is required to fetch models")
		}
		endpoint := fmt.Sprintf("%s/models?pageSize=200&key=%s", base, url.QueryEscape(key))
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		if err != nil {
			return nil, err
		}
		resp, err := client.Do(req)
		if err != nil {
			return nil, err
		}
		defer resp.Body.Close()

		if resp.StatusCode >= 400 {
			raw, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
			return nil, fmt.Errorf("status %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
		}

		var parsed struct {
			Models []struct {
				Name                       string   `json:"name"`
				SupportedGenerationMethods []string `json:"supportedGenerationMethods"`
			} `json:"models"`
		}
		if err := json.NewDecoder(io.LimitReader(resp.Body, 2*1024*1024)).Decode(&parsed); err != nil {
			return nil, err
		}
		models := make([]string, 0, len(parsed.Models))
		for _, item := range parsed.Models {
			id := strings.TrimPrefix(strings.TrimSpace(item.Name), "models/")
			if id == "" {
				continue
			}
			if len(item.SupportedGenerationMethods) > 0 {
				supportsChat := false
				for _, m := range item.SupportedGenerationMethods {
					if m == "generateContent" {
						supportsChat = true
						break
					}
				}
				if !supportsChat {
					continue
				}
			}
			models = append(models, id)
		}
		sort.Strings(models)
		return models, nil

	default:
		if !isOpenAICompatibleProvider(p) {
			return nil, fmt.Errorf("unknown provider: %s", provider)
		}
		endpoint := base + "/models"
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		if err != nil {
			return nil, err
		}
		if key != "" {
			req.Header.Set("Authorization", "Bearer "+key)
		}
		return fetchDataIDModels(client, req)
	}
}

func fetchDataIDModels(client *http.Client, req *http.Request) ([]string, error) {
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return nil, fmt.Errorf("status %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}

	var parsed struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4*1024*1024)).Decode(&parsed); err != nil {
		return nil, err
	}
	models := make([]string, 0, len(parsed.Data))
	for _, item := range parsed.Data {
		id := strings.TrimSpace(item.ID)
		if id != "" {
			models = append(models, id)
		}
	}
	sort.Strings(models)
	return models, nil
}
