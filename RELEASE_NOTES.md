# Termlet v0.11.0 🚀

Termlet **v0.11.0** introduces a built-in **Model Context Protocol (MCP) Server** for external coding agents (**Claude Code**, **Codex**, **Cursor**), a **VS Code-style AI Assistant Sidepanel** with multi-provider model selection, and consolidated Dependabot updates across Go and NPM.

---

### ✨ What's New & Highlights

#### 🔌 Built-in MCP Server (HTTP & `termlet mcp` stdio)
- **Connect External AI Agents Directly to Your SSH Servers**:
  - Local loopback HTTP MCP server (`http://127.0.0.1:4747/mcp`) running inside Termlet with optional Bearer token authentication.
  - Headless `termlet mcp` stdio subcommand that automatically proxies to the running Termlet desktop instance so **Claude Code**, **Codex**, and **Cursor** can interact with your live authenticated SSH sessions (including Jump Hosts).
- **8 Exposed MCP Tools**:
  - `list_profiles`, `list_sessions`, `exec_command`, `list_remote_files`, `read_remote_file`, `write_remote_file`, `get_system_stats`, and `tail_remote_log`.
- **1-Click Setup in Settings**:
  - Toggle the MCP server, configure port/token, and copy ready-to-paste configs for Claude Code (HTTP / stdio) and Codex (`config.toml`).

#### ✨ VS Code-Style AI Assistant Sidepanel (`Ctrl+Shift+L`)
- **Multi-Provider & Any-Model Selector**:
  - Switch seamlessly between **OpenAI** (`gpt-4.1`, `gpt-4o`, `o3-mini`, `o4-mini`), **Anthropic** (`claude-sonnet-4`, `claude-3-7-sonnet`, `claude-3-5-haiku`), **Google Gemini** (`gemini-2.5-flash`, `gemini-2.5-pro`), **Ollama (Local)**, or **any Custom OpenAI-compatible endpoint & model ID**.
  - Live **Refresh Models** discovery and Go-proxied LLM requests (zero CORS issues).
- **Server-Aware & Actionable**:
  - Attach active SSH server context and open remote file context with toggleable chips.
  - 1-click **Run** button on suggested bash code blocks to execute commands directly in your active SSH terminal.

#### 📦 Core Dependency Updates (Dependabot)
- **Go Backend**:
  - `github.com/wailsapp/wails/v2`: `2.17.1` &rarr; `2.17.2`
  - `golang.org/x/crypto`: `0.59.0` &rarr; `0.61.0`
- **Frontend & Tooling**:
  - `vite`: `8.4.0` &rarr; `8.4.4`, `shadcn`: `4.23.1` &rarr; `4.24.1`
  - `@uiw/codemirror-themes`, `@uiw/react-codemirror`, and theme packages: `4.25.12/13` &rarr; `4.25.14`
  - `marked`: `18.3.0` &rarr; `18.4.2`, `lucide-react`: `1.84.0` &rarr; `1.94.0`
  - `@fontsource-variable/jetbrains-mono`: `5.3.0` &rarr; `5.3.1`, `tw-animate-css`: `1.4.0` &rarr; `1.5.0`
  - `@types/node`: `26.6.11` &rarr; `26.6.12`, `@types/react`: `19.3.3` &rarr; `19.3.4`

---

### 📦 Artifacts Included
- **Linux**:
  - `termlet-linux-amd64.deb` (Debian, Ubuntu, Linux Mint, Pop!_OS)
  - `termlet-linux-amd64.rpm` (Fedora, RHEL, CentOS, openSUSE)
  - `termlet-linux-amd64.tar.gz` (Portable Linux archive)
  - Canonical Snap Store: `snap install termlet`
- **Windows**:
  - `termlet-windows-amd64.zip` (Portable 64-bit Windows archive)
- **macOS**:
  - `termlet-darwin-universal.dmg` (Intel & Apple Silicon)
