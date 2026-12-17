# Termlet v0.11.0 🚀

Termlet **v0.11.0** introduces a built-in **Model Context Protocol (MCP) Server** for external coding agents (**Claude Code**, **Codex**, **Cursor**), a **Kiro-style Streaming AI Agent Sidepanel** with multi-step tool execution, **Supervised / Autopilot** safety controls, **`.env` Secret Redaction**, and consolidated Dependabot updates across Go and NPM.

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

#### ✨ Kiro-Style Streaming AI Agent Sidepanel (`Ctrl+Shift+L`)
- **Real SSE Streaming & Autonomous Tool Execution**:
  - Live token-by-token streaming across **OpenAI**, **Anthropic Claude**, **Google Gemini** (with full `thoughtSignature` multi-turn support), **Ollama (Local)**, and **Custom OpenAI-compatible** endpoints.
  - Collapsible **`Thought complete`** reasoning accordions, live **`Running tool`** spinner cards, expandable tool call outputs, and a **`Working | Cancel`** status bar.
- **Supervised & Autopilot Safety Modes**:
  - In **Supervised** mode (default), mutating tools (`exec_command`, `write_remote_file`) pause for an inline **Allow / Deny** confirmation while read-only tools run automatically.
- **Persistent Chat Threads & Settings Management**:
  - Save and switch between multiple AI chat threads via the **History** menu.
  - Configure default providers, models, API keys, and custom base URLs directly in **Settings &rarr; AI Assistant Provider & Keys** with live sidepanel sync.

#### 🛡️ `.env` & Secret Redaction
- Automatically masks variable values (`KEY=[REDACTED]`) while keeping variable names visible whenever `.env` files are read via AI/MCP tools, attached from the editor, or dumped via `cat .env` / `printenv`.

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
