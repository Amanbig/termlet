<p align="center">
  <img src="build/appicon.png" alt="Termlet logo" width="120" />
</p>

<h1 align="center">Termlet</h1>

<p align="center">
  A fast, cross-platform desktop <b>SSH client</b> with a built-in <b>SFTP file browser</b>,
  <b>remote code editor</b>, and <b>port forwarding</b> manager.
</p>

<p align="center">
  <a href="https://github.com/Amanbig/termlet/releases/latest"><img src="https://img.shields.io/github/v/release/Amanbig/termlet?label=release" alt="Latest release" /></a>
  <a href="https://snapcraft.io/termlet"><img src="https://snapcraft.io/termlet/badge.svg" alt="Snap Status" /></a>
  <a href="https://github.com/Amanbig/termlet/actions/workflows/ci.yml"><img src="https://github.com/Amanbig/termlet/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-blue.svg" alt="License: Apache 2.0" /></a>
  <a href="https://github.com/Amanbig/termlet/issues"><img src="https://img.shields.io/github/issues/Amanbig/termlet" alt="Open issues" /></a>
  <a href="https://github.com/Amanbig/termlet/discussions"><img src="https://img.shields.io/github/discussions/Amanbig/termlet" alt="GitHub Discussions" /></a>
  <a href="https://github.com/sponsors/Amanbig"><img src="https://img.shields.io/badge/Sponsor-%E2%99%A5-ea4aaa.svg" alt="Sponsor" /></a>
  <img src="https://img.shields.io/badge/Platform-Linux%20%7C%20Windows%20%7C%20macOS-lightgrey" alt="Platforms" />
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#features">Features</a> ·
  <a href="#ai-assistant--mcp-server">MCP &amp; AI</a> ·
  <a href="#build-from-source">Build</a> ·
  <a href="CONTRIBUTING.md">Contribute</a> ·
  <a href="https://github.com/Amanbig/termlet/discussions">Discussions</a> ·
  <a href="https://github.com/Amanbig/termlet/issues/new/choose">Report a bug</a>
</p>

<p align="center">
  <img src="docs/screenshot.png" alt="Termlet screenshot" width="800" />
</p>

## Why Termlet?

Managing a remote server usually means juggling a terminal, an SFTP client, a text editor, and a pile of `ssh -L` commands. Termlet puts them in one lightweight native window: connect once, then browse files, edit them in place, and tunnel ports without leaving the app.

Built with [Wails v2](https://wails.io) (Go) and React 19 + TypeScript, so it ships as a small native binary instead of an Electron bundle.

## Features

- **SSH terminal and profiles**: save servers, use passwords, private keys (with passphrases), or your SSH agent. Host keys are verified, with a warning when a key changes.
- **Multi-tab interactive remote terminal**: VS Code-style panel (`PROBLEMS`, `OUTPUT`, `TERMINAL`, `PORTS`), horizontal & vertical split panes, session recording & export (`.cast`, `.txt`, `.html`), and interactive TTY support (`htop`, `vim`, `docker exec -it`, `sudo`).
- **SFTP file browser & Directory Sync**: browse, create, rename, delete, upload, compare & sync local/remote directories (`Pull`, `Push`, `Mirror`), and **Live Log Tailer** (`tail -F` with regex & severity filtering).
- **Remote code editor**: CodeMirror 6 with syntax highlighting, multiple tabs, 14 themes, and <kbd>Ctrl</kbd>+<kbd>S</kbd> to save straight to the server. Binary files are detected and not opened.
- **Port forwarding** (`ssh -L`, `-D`, `-R`): Local, Dynamic SOCKS5, and Remote Reverse port forwarding saved with profiles, with live health checks and one-click "open in browser".
- **Server Diagnostics & Network Toolkit**: instant CPU, RAM, Swap, Disk, Uptime, top processes, plus `ping`, DNS lookup, port probe, listening sockets, and `traceroute`.
- **AI Agent Sidepanel & Built-in MCP Server**: streaming AI assistant (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd>) with Supervised tool approval, plus a local MCP server for Claude Code, Codex, and Cursor.
- **Auto-update**: checks GitHub Releases and installs updates in place (`.deb`, `.rpm`, Windows installer, or portable binary).
- **Polished UI**: frameless window, resizable sidebars and terminal drawer, light and dark themes, and readable error messages with troubleshooting hints.

## AI Assistant & MCP Server

Termlet includes a built-in **Model Context Protocol (MCP) Server** and an embedded **AI Agent Sidepanel** so both external coding agents and the in-app assistant can safely interact with your active SSH sessions (including Jump Hosts).

### Connecting External Agents (Claude Code, Codex, Cursor)

Termlet runs a local loopback HTTP MCP server at `http://127.0.0.1:4747/mcp` while the app is open, and also provides a headless `termlet mcp` stdio bridge (which proxies to the running desktop instance automatically):

- **Claude Code (HTTP — recommended when Termlet is open)**:
  ```bash
  claude mcp add --transport http termlet http://127.0.0.1:4747/mcp
  ```
- **Claude Code (stdio)**:
  ```bash
  claude mcp add termlet -- termlet mcp
  ```
- **Codex (`~/.codex/config.toml`)**:
  ```toml
  [mcp_servers.termlet]
  command = "termlet"
  args = ["mcp"]
  ```

You can toggle the MCP server, change the port, set an optional Bearer token, and copy these commands directly from **Settings &rarr; MCP Server & AI Agents**.

### Exposed MCP Tools

| Tool | Description |
| :--- | :--- |
| `list_profiles` | List saved SSH server profiles (secrets are never exposed) |
| `list_sessions` | List active SSH connections and their status |
| `exec_command` | Execute a shell command on an active SSH session |
| `list_remote_files` | List files and directories via SFTP |
| `read_remote_file` | Read remote file contents via SFTP (`.env` values are automatically redacted) |
| `write_remote_file` | Write or update a remote file via SFTP |
| `get_system_stats` | Collect CPU, RAM, Swap, Disk, Uptime, and top processes |
| `tail_remote_log` | Read the last *N* lines of a remote log file |

### Security & Secret Protection

- **`.env` Redaction**: Whenever `.env` files (e.g. `.env`, `.env.local`, `.env.production`) are read via `read_remote_file`, attached in the AI sidepanel, or inspected via `cat .env` / `printenv`, Termlet masks values as `KEY=[REDACTED]` while keeping variable names visible.
- **Supervised Mode**: In the AI Sidepanel (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd>), mutating tools (`exec_command`, `write_remote_file`) prompt for **Allow / Deny** approval by default before running.
- **Local Loopback Only**: The HTTP MCP server binds strictly to `127.0.0.1` and supports optional Bearer token authentication.

## Install

### Snap Store (Linux)

Install directly from the Ubuntu Snap Store:

```bash
sudo snap install termlet
sudo snap connect termlet:ssh-keys  # Grants access to ~/.ssh private keys
```

### GitHub Releases

Download the latest build for your platform from the [Releases page](https://github.com/Amanbig/termlet/releases/latest):

| Platform | Packages |
| :--- | :--- |
| **Linux (Snap)** | `sudo snap install termlet` |
| **Linux (amd64)** | `.deb`, `.rpm`, `.tar.gz`, `.snap` |
| **Windows (amd64)** | Installer `.exe`, portable `.zip` |
| **macOS (Universal)** | `.dmg`, `.zip` |

On Linux, Termlet needs GTK 3 and WebKitGTK 4.1 at runtime (installed automatically by the `.deb` and `.rpm` packages).

## Build from source

### Prerequisites

- [Go](https://go.dev/dl/) (version in [`go.mod`](go.mod))
- [Node.js](https://nodejs.org/) 20+ and npm
- [Wails CLI](https://wails.io/docs/gettingstarted/installation) v2.9+:
  `go install github.com/wailsapp/wails/v2/cmd/wails@latest`
- **Linux only**, GTK and WebKit headers:

  ```bash
  # Debian / Ubuntu / Mint
  sudo apt-get install -y build-essential pkg-config libgtk-3-dev libwebkit2gtk-4.1-dev

  # Fedora / RHEL
  sudo dnf install -y gtk3-devel webkit2gtk4.1-devel
  ```

### Run in development

```bash
git clone https://github.com/Amanbig/termlet.git
cd termlet
(cd frontend && npm install)
wails dev -tags webkit2_41      # drop "-tags webkit2_41" on Windows/macOS
```

### Production build

```bash
wails build -tags webkit2_41    # output: build/bin/termlet
```

### Tests

```bash
go test ./internal/...
cd frontend && npx tsc --noEmit
```

## Project layout

```
termlet/
├── app.go, main.go        # Wails entrypoint and Go ↔ frontend bindings
├── internal/
│   ├── ai/                # Streaming AI agent loop, provider clients, .env redaction
│   ├── mcp/               # Built-in MCP server (HTTP + stdio)
│   ├── diagnostics/       # Server system stats & network toolkit
│   ├── syncdir/           # SFTP directory compare & sync engine
│   ├── sshclient/         # SSH client, PTY sessions, authentication
│   ├── sftpclient/        # SFTP file operations
│   ├── tunnel/            # Local port forwarding manager
│   ├── connections/       # Connection manager and sessions
│   ├── storage/           # Profile and settings persistence
│   ├── models/            # Shared data types
│   ├── updater/           # GitHub release check and installer
│   └── version/           # Version constant
├── frontend/              # React + TypeScript + Tailwind CSS v4 UI
├── build/                 # Icons and packaging (Linux, Windows, macOS)
└── .github/               # CI, release workflow, issue/PR templates
```

## Contributing

Contributions of all sizes are welcome: bug reports, feature ideas, docs, and code.

1. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the dev setup and PR process.
2. Look for issues labeled [`good first issue`](https://github.com/Amanbig/termlet/labels/good%20first%20issue) or [`help wanted`](https://github.com/Amanbig/termlet/labels/help%20wanted).
3. Please follow our [Code of Conduct](CODE_OF_CONDUCT.md).

Found a security problem? Don't open a public issue; see [SECURITY.md](SECURITY.md).

## Support

If you find Termlet useful, consider [sponsoring the project on GitHub Sponsors](https://github.com/sponsors/Amanbig) to support ongoing development! 💖

## Changelog

See [RELEASE_NOTES.md](RELEASE_NOTES.md) for the current release and [releases/](releases/) for the full history.

## License

Licensed under the [Apache License 2.0](LICENSE).
