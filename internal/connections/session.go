package connections

import (
	"context"
	"fmt"
	"io"
	"path/filepath"
	"strings"
	"sync"
	"termlet/internal/models"
	"termlet/internal/sftpclient"
	"time"

	"golang.org/x/crypto/ssh"
)

// DisconnectCallback is invoked when a session disconnects unexpectedly.
type DisconnectCallback func(sessionID string, reason error)

var interactiveCommands = map[string]string{
	"vim":   "text editor",
	"vi":    "text editor",
	"nvim":  "text editor",
	"nano":  "text editor",
	"pico":  "text editor",
	"emacs": "text editor",
	"top":   "interactive process monitor",
	"htop":  "interactive process monitor",
	"btop":  "interactive process monitor",
	"less":  "interactive pager",
	"more":  "interactive pager",
	"man":   "interactive manual pager",
	"watch": "interactive display monitor",
}

// TerminalInstance represents an independent terminal tab/instance on a remote session.
type TerminalInstance struct {
	mu         sync.Mutex
	Cwd        string
	ActiveSess *ssh.Session
	Stdin      io.WriteCloser
	Running    bool
}

// Session represents an active connection to an SSH server with an SFTP subsystem.
type Session struct {
	mu              sync.RWMutex
	ID              string
	Profile         Profile
	SSH             *ssh.Client
	SFTP            *sftpclient.Client
	ConnectedAt     time.Time
	LastActive      time.Time
	closed          bool
	dropped         bool
	cachedSecret    string
	cancelKeepAlive context.CancelFunc
	onDisconnect    DisconnectCallback
	bastionSSH      *ssh.Client
	jumpHostName    string

	// Multi-terminal execution tracking
	terminals   map[string]*TerminalInstance
	terminalsMu sync.RWMutex

	// Live log tailer sessions
	logTails   map[string]*ssh.Session
	logTailsMu sync.Mutex
}

// SessionSummary provides a view of an active session suitable for UI presentation.
type SessionSummary struct {
	ID             string `json:"id"`
	ProfileID      string `json:"profile_id"`
	ProfileName    string `json:"profile_name"`
	Host           string `json:"host"`
	Port           int    `json:"port"`
	Username       string `json:"username"`
	ConnectedAt    int64  `json:"connected_at"`
	StartDirectory string `json:"start_directory"`
	IsAlive        bool   `json:"is_alive"`
	Status         string `json:"status"` // "connected" | "disconnected" | "dropped"
	AutoReconnect  bool   `json:"auto_reconnect"`
	JumpHostName   string `json:"jump_host_name,omitempty"`
}

// NewSession creates a new initialized Session.
func NewSession(id string, profile Profile, sshClient *ssh.Client, sftpClient *sftpclient.Client) *Session {
	now := time.Now()
	startDir := profile.StartDirectory
	if startDir == "" || startDir == "." {
		startDir = "~"
	}
	s := &Session{
		ID:          id,
		Profile:     profile,
		SSH:         sshClient,
		SFTP:        sftpClient,
		ConnectedAt: now,
		LastActive:  now,
		terminals:   make(map[string]*TerminalInstance),
		logTails:    make(map[string]*ssh.Session),
	}
	s.terminals["default"] = &TerminalInstance{
		Cwd: startDir,
	}
	return s
}

func (s *Session) getOrCreateTerminal(termID string) *TerminalInstance {
	if termID == "" {
		termID = "default"
	}
	s.terminalsMu.Lock()
	defer s.terminalsMu.Unlock()
	if s.terminals == nil {
		s.terminals = make(map[string]*TerminalInstance)
	}
	if term, exists := s.terminals[termID]; exists && term != nil {
		return term
	}
	startDir := s.Profile.StartDirectory
	if startDir == "" || startDir == "." {
		startDir = "~"
	}
	term := &TerminalInstance{
		Cwd: startDir,
	}
	s.terminals[termID] = term
	return term
}

// GetRemoteCwd returns the tracked remote working directory for a given terminal.
func (s *Session) GetRemoteCwd(termIDs ...string) string {
	termID := "default"
	if len(termIDs) > 0 && termIDs[0] != "" {
		termID = termIDs[0]
	}
	term := s.getOrCreateTerminal(termID)
	term.mu.Lock()
	defer term.mu.Unlock()
	if term.Cwd == "" {
		return "~"
	}
	return term.Cwd
}

// SetRemoteCwd explicitly updates the remote working directory for a given terminal.
func (s *Session) SetRemoteCwd(cwd string, termIDs ...string) {
	termID := "default"
	if len(termIDs) > 0 && termIDs[0] != "" {
		termID = termIDs[0]
	}
	term := s.getOrCreateTerminal(termID)
	term.mu.Lock()
	defer term.mu.Unlock()
	term.Cwd = strings.TrimSpace(cwd)
}

// CancelCommand cancels the currently executing command for a given terminal (or all terminals).
func (s *Session) CancelCommand(termIDs ...string) bool {
	termID := ""
	if len(termIDs) > 0 {
		termID = termIDs[0]
	}
	if termID != "" {
		s.terminalsMu.RLock()
		term, exists := s.terminals[termID]
		s.terminalsMu.RUnlock()
		if exists && term != nil {
			term.mu.Lock()
			defer term.mu.Unlock()
			if term.ActiveSess != nil {
				_ = term.ActiveSess.Close()
				term.ActiveSess = nil
				return true
			}
		}
		return false
	}

	cancelled := false
	s.terminalsMu.RLock()
	defer s.terminalsMu.RUnlock()
	for _, term := range s.terminals {
		term.mu.Lock()
		if term.ActiveSess != nil {
			_ = term.ActiveSess.Close()
			term.ActiveSess = nil
			cancelled = true
		}
		term.mu.Unlock()
	}
	return cancelled
}

// StartTerminal starts an interactive PTY session with real-time streaming on the remote SSH server.
func (s *Session) StartTerminal(termID string, rows, cols int, onData func(string), onExit func()) error {
	term := s.getOrCreateTerminal(termID)
	term.mu.Lock()
	defer term.mu.Unlock()

	if term.Running && term.ActiveSess != nil {
		return nil
	}

	s.mu.RLock()
	sshCl := s.SSH
	closed := s.closed || s.dropped
	s.mu.RUnlock()

	if closed || sshCl == nil {
		return fmt.Errorf("session is not connected")
	}

	sshSess, err := sshCl.NewSession()
	if err != nil {
		return fmt.Errorf("failed to open SSH channel: %w", err)
	}

	if rows <= 0 {
		rows = 24
	}
	if cols <= 0 {
		cols = 80
	}

	modes := ssh.TerminalModes{
		ssh.ECHO:          1,
		ssh.TTY_OP_ISPEED: 14400,
		ssh.TTY_OP_OSPEED: 14400,
	}

	if err := sshSess.RequestPty("xterm-256color", rows, cols, modes); err != nil {
		_ = sshSess.Close()
		return fmt.Errorf("failed to request PTY: %w", err)
	}

	stdin, err := sshSess.StdinPipe()
	if err != nil {
		_ = sshSess.Close()
		return fmt.Errorf("failed to open stdin pipe: %w", err)
	}

	stdout, err := sshSess.StdoutPipe()
	if err != nil {
		_ = sshSess.Close()
		return fmt.Errorf("failed to open stdout pipe: %w", err)
	}

	if err := sshSess.Shell(); err != nil {
		_ = sshSess.Close()
		return fmt.Errorf("failed to start remote shell: %w", err)
	}

	term.ActiveSess = sshSess
	term.Stdin = stdin
	term.Running = true

	go func() {
		buf := make([]byte, 4096)
		for {
			n, err := stdout.Read(buf)
			if n > 0 {
				onData(string(buf[:n]))
			}
			if err != nil {
				break
			}
		}

		term.mu.Lock()
		term.Running = false
		term.ActiveSess = nil
		term.Stdin = nil
		term.mu.Unlock()

		if onExit != nil {
			onExit()
		}
	}()

	return nil
}

// SendTerminalInput forwards raw keystrokes/data to the interactive PTY stdin.
func (s *Session) SendTerminalInput(termID string, data string) error {
	term := s.getOrCreateTerminal(termID)
	term.mu.Lock()
	stdin := term.Stdin
	running := term.Running
	term.mu.Unlock()

	if !running || stdin == nil {
		return fmt.Errorf("terminal session %s is not active", termID)
	}

	_, err := stdin.Write([]byte(data))
	return err
}

// ResizeTerminal handles PTY window size adjustments from the UI.
func (s *Session) ResizeTerminal(termID string, rows, cols int) error {
	term := s.getOrCreateTerminal(termID)
	term.mu.Lock()
	sess := term.ActiveSess
	running := term.Running
	term.mu.Unlock()

	if !running || sess == nil {
		return nil
	}

	if rows <= 0 {
		rows = 24
	}
	if cols <= 0 {
		cols = 80
	}
	return sess.WindowChange(rows, cols)
}

// CloseTerminal terminates and cleans up an individual terminal instance.
func (s *Session) CloseTerminal(termID string) {
	if termID == "" {
		return
	}
	s.terminalsMu.Lock()
	defer s.terminalsMu.Unlock()
	if term, exists := s.terminals[termID]; exists && term != nil {
		term.mu.Lock()
		if term.Stdin != nil {
			_ = term.Stdin.Close()
			term.Stdin = nil
		}
		if term.ActiveSess != nil {
			_ = term.ActiveSess.Close()
			term.ActiveSess = nil
		}
		term.Running = false
		term.mu.Unlock()
		delete(s.terminals, termID)
	}
}

// ExecCommand executes a shell command on the remote SSH server while maintaining stateful cwd.
func (s *Session) ExecCommand(ctx context.Context, command string, termIDs ...string) (*models.RemoteExecResult, error) {
	termID := "default"
	if len(termIDs) > 0 && termIDs[0] != "" {
		termID = termIDs[0]
	}
	term := s.getOrCreateTerminal(termID)

	trimmed := strings.TrimSpace(command)
	if trimmed == "" {
		return &models.RemoteExecResult{
			Cwd:      s.GetRemoteCwd(termID),
			ExitCode: 0,
		}, nil
	}

	if trimmed == "clear" {
		return &models.RemoteExecResult{
			Cwd:      s.GetRemoteCwd(termID),
			ExitCode: 0,
		}, nil
	}

	// Intercept known full-screen interactive TTY applications that cannot run without a PTY
	fields := strings.Fields(trimmed)
	if len(fields) > 0 {
		baseCmd := strings.ToLower(filepath.Base(fields[0]))
		if desc, isInteractive := interactiveCommands[baseCmd]; isInteractive {
			currentCwd := s.GetRemoteCwd(termID)
			arg := ""
			if len(fields) > 1 {
				arg = fields[1]
			}
			hint := ""
			switch baseCmd {
			case "vim", "vi", "nvim", "nano", "pico", "emacs":
				if arg != "" {
					hint = fmt.Sprintf("\nTip: Termlet includes a built-in graphical code editor! Double-click '%s' in the Explorer or use Quick Open (Ctrl+P) to view and edit files directly, or use 'cat %s' to view contents.", arg, arg)
				} else {
					hint = "\nTip: Termlet includes a built-in graphical code editor! Double-click any file in the Explorer or use Quick Open (Ctrl+P) to edit files."
				}
			case "top", "htop", "btop":
				hint = "\nTip: For non-interactive process status, use 'ps aux' or 'top -b -n 1'."
			case "less", "more", "man":
				if arg != "" {
					hint = fmt.Sprintf("\nTip: View complete text non-interactively using 'cat %s'.", arg)
				} else {
					hint = "\nTip: Use 'cat <file>' to display text without an interactive pager."
				}
			}
			return &models.RemoteExecResult{
				Cwd:      currentCwd,
				ExitCode: 1,
				Error:    fmt.Sprintf("'%s' is an %s requiring an interactive TTY and cannot run inside an inline subshell.%s", baseCmd, desc, hint),
			}, nil
		}
	}

	s.mu.RLock()
	sshCl := s.SSH
	closed := s.closed || s.dropped
	s.mu.RUnlock()

	if closed || sshCl == nil {
		return nil, fmt.Errorf("session is not connected")
	}

	sshSess, err := sshCl.NewSession()
	if err != nil {
		return nil, fmt.Errorf("failed to open SSH channel: %w", err)
	}
	defer sshSess.Close()

	term.mu.Lock()
	term.ActiveSess = sshSess
	term.mu.Unlock()

	defer func() {
		term.mu.Lock()
		term.ActiveSess = nil
		term.mu.Unlock()
	}()

	done := make(chan struct{})
	defer close(done)

	go func() {
		select {
		case <-ctx.Done():
			_ = sshSess.Close()
		case <-done:
		}
	}()

	currentCwd := s.GetRemoteCwd(termID)
	cdPrefix := ""
	if currentCwd != "" && currentCwd != "~" {
		cdPrefix = fmt.Sprintf("cd %q 2>/dev/null || cd ~;\n", currentCwd)
	} else {
		cdPrefix = "cd ~ 2>/dev/null || true;\n"
	}

	wrapperScript := fmt.Sprintf("%s%s\n__TERMLET_STATUS__=$?\nprintf \"\\n__TERMLET_CWD__:%%s\\n\" \"$(pwd -P 2>/dev/null || pwd)\"\nexit $__TERMLET_STATUS__", cdPrefix, trimmed)

	outBytes, execErr := sshSess.CombinedOutput(wrapperScript)

	rawOutput := string(outBytes)
	cwdMarker := "__TERMLET_CWD__:"
	newCwd := currentCwd
	cleanOutput := rawOutput
	exitCode := 0

	if idx := strings.LastIndex(rawOutput, cwdMarker); idx != -1 {
		cleanOutput = strings.TrimRight(rawOutput[:idx], "\r\n")
		cwdPart := strings.TrimSpace(rawOutput[idx+len(cwdMarker):])
		if lines := strings.Split(cwdPart, "\n"); len(lines) > 0 {
			extractedCwd := strings.TrimSpace(lines[0])
			if extractedCwd != "" {
				newCwd = extractedCwd
				s.SetRemoteCwd(newCwd, termID)
			}
		}
	}

	var errMsg string
	if execErr != nil {
		if exitErr, ok := execErr.(*ssh.ExitError); ok {
			exitCode = exitErr.ExitStatus()
		} else {
			exitCode = 1
			if ctx != nil && ctx.Err() != nil {
				errMsg = "command cancelled or timed out"
			} else {
				errMsg = execErr.Error()
			}
		}
	}

	s.mu.Lock()
	s.LastActive = time.Now()
	s.mu.Unlock()

	return &models.RemoteExecResult{
		Output:   cleanOutput,
		Cwd:      newCwd,
		ExitCode: exitCode,
		Error:    errMsg,
	}, nil
}

// SetCachedSecret stores the credentials in memory for the session lifespan to allow reconnecting.
func (s *Session) SetCachedSecret(secret string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.cachedSecret = secret
}

// GetCachedSecret retrieves the in-memory cached credentials.
func (s *Session) GetCachedSecret() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.cachedSecret
}

// StartKeepAlive initiates a background keepalive goroutine using OpenSSH global requests.
func (s *Session) StartKeepAlive(interval time.Duration, timeout time.Duration, onDisconnect DisconnectCallback) {
	s.mu.Lock()
	if s.cancelKeepAlive != nil {
		s.cancelKeepAlive()
	}
	ctx, cancel := context.WithCancel(context.Background())
	s.cancelKeepAlive = cancel
	s.onDisconnect = onDisconnect
	s.mu.Unlock()

	if interval <= 0 {
		interval = 20 * time.Second
	}
	if timeout <= 0 {
		timeout = 5 * time.Second
	}

	go s.keepAliveLoop(ctx, interval, timeout)
}

// StopKeepAlive stops the periodic keepalive loop.
func (s *Session) StopKeepAlive() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cancelKeepAlive != nil {
		s.cancelKeepAlive()
		s.cancelKeepAlive = nil
	}
}

func (s *Session) keepAliveLoop(ctx context.Context, interval time.Duration, timeout time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	missedCount := 0
	const maxMissed = 3

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.mu.RLock()
			isDone := s.closed || s.dropped
			client := s.SSH
			s.mu.RUnlock()

			if isDone || client == nil {
				return
			}

			// OpenSSH keepalive request
			errCh := make(chan error, 1)
			go func() {
				// keepalive@openssh.com expects a reply. If connection is alive, it returns nil or rejection with err=nil.
				_, _, err := client.SendRequest("keepalive@openssh.com", true, nil)
				errCh <- err
			}()

			var probeErr error
			select {
			case probeErr = <-errCh:
			case <-time.After(timeout):
				probeErr = fmt.Errorf("keepalive request timed out after %v", timeout)
			case <-ctx.Done():
				return
			}

			if probeErr != nil {
				missedCount++
				if missedCount >= maxMissed {
					s.MarkDropped(probeErr)
					return
				}
			} else {
				missedCount = 0
				s.mu.Lock()
				s.LastActive = time.Now()
				s.mu.Unlock()
			}
		}
	}
}

// MarkDropped flags the session as unexpectedly lost, closes client resources, and triggers onDisconnect.
func (s *Session) MarkDropped(reason error) {
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return
	}
	s.closed = true
	s.dropped = true
	if s.cancelKeepAlive != nil {
		s.cancelKeepAlive()
		s.cancelKeepAlive = nil
	}
	cb := s.onDisconnect
	s.mu.Unlock()

	if s.SFTP != nil {
		_ = s.SFTP.Close()
	}
	if s.SSH != nil {
		_ = s.SSH.Close()
	}

	if cb != nil {
		cb(s.ID, reason)
	}
}

// UpdateConnection updates active SSH and SFTP handles upon reconnect.
// SetBastion associates an active bastion SSH client and jump host name with this session.
func (s *Session) SetBastion(bastion *ssh.Client, jumpHostName string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.bastionSSH = bastion
	s.jumpHostName = jumpHostName
}

// UpdateConnection updates the underlying SSH and SFTP clients after reconnection.
func (s *Session) UpdateConnection(sshClient *ssh.Client, sftpClient *sftpclient.Client, newBastion ...*ssh.Client) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.SFTP != nil {
		_ = s.SFTP.Close()
	}
	if s.SSH != nil {
		_ = s.SSH.Close()
	}
	if len(newBastion) > 0 && newBastion[0] != nil {
		if s.bastionSSH != nil {
			_ = s.bastionSSH.Close()
		}
		s.bastionSSH = newBastion[0]
	}

	s.SSH = sshClient
	s.SFTP = sftpClient
	s.closed = false
	s.dropped = false
	s.ConnectedAt = time.Now()
	s.LastActive = time.Now()
}

// Close safely shuts down the SFTP and SSH clients cleanly.
func (s *Session) Close() error {
	s.CancelCommand()
	s.stopAllLogTails()

	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return nil
	}
	s.closed = true
	if s.cancelKeepAlive != nil {
		s.cancelKeepAlive()
		s.cancelKeepAlive = nil
	}
	s.mu.Unlock()

	var errs []error
	if s.SFTP != nil {
		if err := s.SFTP.Close(); err != nil {
			errs = append(errs, err)
		}
	}
	if s.SSH != nil {
		if err := s.SSH.Close(); err != nil {
			errs = append(errs, err)
		}
	}
	if s.bastionSSH != nil {
		if err := s.bastionSSH.Close(); err != nil {
			errs = append(errs, err)
		}
	}

	if len(errs) > 0 {
		return fmt.Errorf("errors closing session: %v", errs)
	}
	return nil
}

// IsAlive checks if both SSH and SFTP layers are still responsive.
func (s *Session) IsAlive() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()

	if s.closed || s.dropped || s.SSH == nil || s.SFTP == nil {
		return false
	}

	// Quick check using SFTP alive check
	return s.SFTP.IsAlive()
}

// IsDropped checks whether the session was terminated due to a network drop.
func (s *Session) IsDropped() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.dropped
}

// GetSFTP returns the active SFTP client, or an error if the session is closed.
func (s *Session) GetSFTP() (*sftpclient.Client, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	if s.closed || s.dropped || s.SFTP == nil {
		return nil, fmt.Errorf("session %s is closed or disconnected", s.ID)
	}

	s.LastActive = time.Now()
	return s.SFTP, nil
}

// Summary returns a lightweight representation for the UI.
func (s *Session) Summary() SessionSummary {
	s.mu.RLock()
	defer s.mu.RUnlock()

	isAlive := !s.closed && !s.dropped && s.SFTP != nil && s.SFTP.IsAlive()
	status := "connected"
	if s.dropped {
		status = "dropped"
	} else if s.closed || !isAlive {
		status = "disconnected"
	}

	return SessionSummary{
		ID:             s.ID,
		ProfileID:      s.Profile.ID,
		ProfileName:    s.Profile.Name,
		Host:           s.Profile.Host,
		Port:           s.Profile.Port,
		Username:       s.Profile.Username,
		ConnectedAt:    s.ConnectedAt.Unix(),
		StartDirectory: s.Profile.StartDirectory,
		IsAlive:        isAlive,
		Status:         status,
		AutoReconnect:  s.Profile.AutoReconnect,
		JumpHostName:   s.jumpHostName,
	}
}

// BuildTailCommand constructs a shell-safe tail -F command for the given remote path and line count.
func BuildTailCommand(remotePath string, lines int) (string, error) {
	trimmed := strings.TrimSpace(remotePath)
	if trimmed == "" {
		return "", fmt.Errorf("remote file path cannot be empty")
	}
	if lines <= 0 {
		lines = 100
	}
	if lines > 5000 {
		lines = 5000
	}
	escaped := "'" + strings.ReplaceAll(trimmed, "'", "'\\''") + "'"
	return fmt.Sprintf("tail -n %d -F %s", lines, escaped), nil
}

// StartLogTail streams live log output from a remote file via `tail -n <lines> -F` until stopped or closed.
func (s *Session) StartLogTail(streamID string, remotePath string, lines int, onData func(string), onExit func(error)) error {
	s.mu.RLock()
	sshClient := s.SSH
	closed := s.closed || s.dropped
	s.mu.RUnlock()

	if closed || sshClient == nil {
		return fmt.Errorf("SSH session is not connected")
	}
	if streamID == "" {
		streamID = "default"
	}

	cmd, err := BuildTailCommand(remotePath, lines)
	if err != nil {
		return err
	}

	// Ensure any previous stream with the same ID is stopped cleanly.
	s.StopLogTail(streamID)

	sshSess, err := sshClient.NewSession()
	if err != nil {
		return fmt.Errorf("failed to create SSH session for log tail: %w", err)
	}

	stdout, err := sshSess.StdoutPipe()
	if err != nil {
		sshSess.Close()
		return fmt.Errorf("failed to attach stdout pipe: %w", err)
	}
	stderr, err := sshSess.StderrPipe()
	if err != nil {
		sshSess.Close()
		return fmt.Errorf("failed to attach stderr pipe: %w", err)
	}

	if err := sshSess.Start(cmd); err != nil {
		sshSess.Close()
		return fmt.Errorf("failed to start log tail command: %w", err)
	}

	s.logTailsMu.Lock()
	if s.logTails == nil {
		s.logTails = make(map[string]*ssh.Session)
	}
	s.logTails[streamID] = sshSess
	s.logTailsMu.Unlock()

	var pipeWg sync.WaitGroup
	readStream := func(r io.Reader) {
		defer pipeWg.Done()
		buf := make([]byte, 8192)
		for {
			n, readErr := r.Read(buf)
			if n > 0 && onData != nil {
				onData(string(buf[:n]))
			}
			if readErr != nil {
				return
			}
		}
	}

	pipeWg.Add(2)
	go readStream(stdout)
	go readStream(stderr)

	go func() {
		pipeWg.Wait()
		waitErr := sshSess.Wait()

		s.logTailsMu.Lock()
		if cur, ok := s.logTails[streamID]; ok && cur == sshSess {
			delete(s.logTails, streamID)
		}
		s.logTailsMu.Unlock()

		if onExit != nil {
			onExit(waitErr)
		}
	}()

	return nil
}

// StopLogTail stops an active remote log tail stream by ID.
func (s *Session) StopLogTail(streamID string) {
	if streamID == "" {
		streamID = "default"
	}
	s.logTailsMu.Lock()
	sess, ok := s.logTails[streamID]
	if ok {
		delete(s.logTails, streamID)
	}
	s.logTailsMu.Unlock()

	if ok && sess != nil {
		_ = sess.Signal(ssh.SIGTERM)
		_ = sess.Close()
	}
}

func (s *Session) stopAllLogTails() {
	s.logTailsMu.Lock()
	sessions := make([]*ssh.Session, 0, len(s.logTails))
	for id, sess := range s.logTails {
		if sess != nil {
			sessions = append(sessions, sess)
		}
		delete(s.logTails, id)
	}
	s.logTailsMu.Unlock()

	for _, sess := range sessions {
		_ = sess.Signal(ssh.SIGTERM)
		_ = sess.Close()
	}
}
