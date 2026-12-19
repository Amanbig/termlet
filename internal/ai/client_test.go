package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestSendChatOpenAICompatible(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/chat/completions" {
			t.Fatalf("unexpected path: %s", r.URL.Path)
		}
		if r.Header.Get("Authorization") != "Bearer test-key" {
			t.Fatalf("missing auth header")
		}
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"model": "gpt-4.1",
			"choices": []map[string]interface{}{
				{"message": map[string]string{"content": "df -h shows disk usage."}},
			},
		})
	}))
	defer srv.Close()

	resp, err := SendChat(context.Background(), ChatRequest{
		Provider: "custom",
		Model:    "gpt-4.1",
		APIKey:   "test-key",
		BaseURL:  srv.URL,
		System:   "You are a Linux assistant.",
		Messages: []ChatMessage{{Role: "user", Content: "check disk"}},
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if resp.Content != "df -h shows disk usage." {
		t.Fatalf("unexpected content: %q", resp.Content)
	}
}

func TestConfigStoreRoundTrip(t *testing.T) {
	cs := &ConfigStore{filePath: filepath.Join(t.TempDir(), "ai_config.json")}
	cfg := DefaultConfig()
	cfg.Provider = "anthropic"
	cfg.Model = "claude-sonnet-4-20250514"
	cfg.MCPPort = 4848
	if err := cs.Save(cfg); err != nil {
		t.Fatalf("save failed: %v", err)
	}
	loaded, err := cs.Load()
	if err != nil {
		t.Fatalf("load failed: %v", err)
	}
	if loaded.Provider != "anthropic" || loaded.MCPPort != 4848 {
		t.Fatalf("unexpected loaded config: %+v", loaded)
	}
}

func TestRunAgentStreamOpenAISSE(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = w.Write([]byte("data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"Checking host\"}}]}\n\n"))
		_, _ = w.Write([]byte("data: {\"choices\":[{\"delta\":{\"content\":\"All systems nominal.\"}}]}\n\n"))
		_, _ = w.Write([]byte("data: [DONE]\n\n"))
	}))
	defer srv.Close()

	var events []StreamEvent
	RunAgentStream(context.Background(), AgentRequest{
		Provider: "custom",
		Model:    "gpt-4.1",
		APIKey:   "k",
		BaseURL:  srv.URL,
		Messages: []ChatMessage{{Role: "user", Content: "status?"}},
	}, nil, func(ev StreamEvent) {
		events = append(events, ev)
	})

	if len(events) < 3 {
		t.Fatalf("expected at least 3 stream events, got %+v", events)
	}
	if events[0].Type != "thought_delta" || events[1].Type != "text_delta" || events[len(events)-1].Type != "done" {
		t.Fatalf("unexpected event sequence: %+v", events)
	}
}

func TestGeminiRawPartPreservesThoughtSignature(t *testing.T) {
	raw := `{"functionCall":{"name":"exec_command","args":{"command":"ls"}},"thoughtSignature":"sig123abc"}`
	var parts []json.RawMessage
	parts = append(parts, json.RawMessage(raw))
	out, err := json.Marshal(map[string]interface{}{"role": "model", "parts": parts})
	if err != nil {
		t.Fatalf("marshal failed: %v", err)
	}
	if !bytes.Contains(out, []byte(`"thoughtSignature":"sig123abc"`)) {
		t.Fatalf("expected thoughtSignature to be preserved, got %s", string(out))
	}
}

func TestRedactEnvContent(t *testing.T) {
	if !IsEnvFile("/app/.env") || !IsEnvFile("/app/.env.production") || !IsEnvFile("prod.env") {
		t.Fatalf("expected .env files to be detected")
	}
	if IsEnvFile("/app/.env.example") || IsEnvFile("/app/config.yaml") {
		t.Fatalf("did not expect .env.example or config.yaml to be redacted")
	}

	raw := "# Database config\nDB_HOST=10.0.0.5\nexport API_SECRET=\"super-secret-value\"\nEMPTY_VAR=\n"
	redacted := RedactEnvContent(raw)

	if strings.Contains(redacted, "10.0.0.5") || strings.Contains(redacted, "super-secret-value") {
		t.Fatalf("secret values leaked in redacted output:\n%s", redacted)
	}
	if !strings.Contains(redacted, "DB_HOST=[REDACTED]") || !strings.Contains(redacted, "export API_SECRET=[REDACTED]") || !strings.Contains(redacted, "EMPTY_VAR=") {
		t.Fatalf("expected keys and empty vars preserved, got:\n%s", redacted)
	}
}

func TestRedactCommandOutputIfEnv(t *testing.T) {
	out := RedactCommandOutputIfEnv("cat /app/.env", "JWT_SECRET=abc123xyz\nPORT=8080\n")
	if strings.Contains(out, "abc123xyz") || strings.Contains(out, "8080") {
		t.Fatalf("expected .env command output to be redacted, got %s", out)
	}
	if !strings.Contains(out, "JWT_SECRET=[REDACTED]") {
		t.Fatalf("expected key preserved, got %s", out)
	}

	dump := RedactCommandOutputIfEnv("printenv", "AWS_SECRET=secret999\n")
	if strings.Contains(dump, "secret999") {
		t.Fatalf("expected printenv output to be redacted, got %s", dump)
	}

	safe := RedactCommandOutputIfEnv("ls -la", "JWT_SECRET=abc123xyz")
	if safe != "JWT_SECRET=abc123xyz" {
		t.Fatalf("expected non-env command output untouched, got %s", safe)
	}
}

func TestFetchAvailableModelsAnthropic(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/models" {
			t.Fatalf("unexpected path: %s", r.URL.Path)
		}
		if r.Header.Get("x-api-key") != "sk-ant-test" {
			t.Fatalf("missing x-api-key header")
		}
		if r.Header.Get("anthropic-version") != "2023-06-01" {
			t.Fatalf("missing anthropic-version header")
		}
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"data": []map[string]string{
				{"id": "claude-sonnet-4-5"},
				{"id": "claude-3-5-haiku"},
			},
		})
	}))
	defer srv.Close()

	// Also verify trailing /v1 is normalized
	models, err := FetchAvailableModels(context.Background(), "anthropic", "sk-ant-test", srv.URL+"/v1")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(models) != 2 || models[0] != "claude-3-5-haiku" || models[1] != "claude-sonnet-4-5" {
		t.Fatalf("unexpected models: %+v", models)
	}
}

func TestFetchAvailableModelsGemini(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1beta/models" {
			t.Fatalf("unexpected path: %s", r.URL.Path)
		}
		if r.URL.Query().Get("key") != "gem-test-key" {
			t.Fatalf("missing key query param")
		}
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"models": []map[string]interface{}{
				{"name": "models/gemini-2.5-pro", "supportedGenerationMethods": []string{"generateContent"}},
				{"name": "models/text-embedding-004", "supportedGenerationMethods": []string{"embedContent"}},
				{"name": "models/gemini-2.5-flash", "supportedGenerationMethods": []string{"generateContent", "countTokens"}},
			},
		})
	}))
	defer srv.Close()

	models, err := FetchAvailableModels(context.Background(), "gemini", "gem-test-key", srv.URL)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(models) != 2 || models[0] != "gemini-2.5-flash" || models[1] != "gemini-2.5-pro" {
		t.Fatalf("unexpected models: %+v", models)
	}
}

func TestFetchAvailableModelsOpenAICompatible(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/models" {
			t.Fatalf("unexpected path: %s", r.URL.Path)
		}
		if r.Header.Get("Authorization") != "Bearer or-key" {
			t.Fatalf("missing auth header")
		}
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"data": []map[string]string{
				{"id": "openai/gpt-4.1"},
				{"id": "anthropic/claude-sonnet-4"},
			},
		})
	}))
	defer srv.Close()

	models, err := FetchAvailableModels(context.Background(), "openrouter", "or-key", srv.URL)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(models) != 2 || models[0] != "anthropic/claude-sonnet-4" || models[1] != "openai/gpt-4.1" {
		t.Fatalf("unexpected models: %+v", models)
	}
}

func TestResolveBaseURLCustomMissing(t *testing.T) {
	if _, err := resolveBaseURL("custom", ""); err == nil {
		t.Fatalf("expected error when custom base URL is empty")
	}
}
