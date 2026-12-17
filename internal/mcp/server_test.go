package mcp

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestMCPInitializeAndToolsList(t *testing.T) {
	srv := NewServer(nil, nil)

	initReq := `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05"}}`
	resp := srv.HandleJSONRPC(context.Background(), []byte(initReq))
	if resp == nil || resp.Error != nil {
		t.Fatalf("expected clean initialize response, got %+v", resp)
	}

	listReq := `{"jsonrpc":"2.0","id":2,"method":"tools/list"}`
	listResp := srv.HandleJSONRPC(context.Background(), []byte(listReq))
	if listResp == nil || listResp.Error != nil {
		t.Fatalf("expected clean tools/list response, got %+v", listResp)
	}

	b, _ := json.Marshal(listResp.Result)
	if !strings.Contains(string(b), "exec_command") || !strings.Contains(string(b), "tail_remote_log") {
		t.Fatalf("expected exec_command and tail_remote_log in tools list, got %s", string(b))
	}
}

func TestMCPHTTPAuthAndNotification(t *testing.T) {
	srv := NewServer(nil, nil)
	srv.authToken = "secret-token"

	// Unauthorized request
	req := httptest.NewRequest(http.MethodPost, "/mcp", bytes.NewBufferString(`{"jsonrpc":"2.0","id":1,"method":"ping"}`))
	w := httptest.NewRecorder()
	srv.handleHTTP(w, req)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 Unauthorized, got %d", w.Code)
	}

	// Authorized ping
	req2 := httptest.NewRequest(http.MethodPost, "/mcp", bytes.NewBufferString(`{"jsonrpc":"2.0","id":1,"method":"ping"}`))
	req2.Header.Set("Authorization", "Bearer secret-token")
	w2 := httptest.NewRecorder()
	srv.handleHTTP(w2, req2)
	if w2.Code != http.StatusOK {
		t.Fatalf("expected 200 OK, got %d", w2.Code)
	}

	// Notification returns 202 Accepted
	req3 := httptest.NewRequest(http.MethodPost, "/mcp", bytes.NewBufferString(`{"jsonrpc":"2.0","method":"notifications/initialized"}`))
	req3.Header.Set("Authorization", "Bearer secret-token")
	w3 := httptest.NewRecorder()
	srv.handleHTTP(w3, req3)
	if w3.Code != http.StatusAccepted {
		t.Fatalf("expected 202 Accepted for notification, got %d", w3.Code)
	}
}
