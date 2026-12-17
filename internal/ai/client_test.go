package ai

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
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
