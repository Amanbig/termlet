# 📦 Termlet Releases & Changelog Archive

This directory maintains the historical archive of release notes for all published versions of Termlet.

For the active release currently being compiled or deployed, refer to the root [RELEASE_NOTES.md](../RELEASE_NOTES.md).

---

### 📋 Release History

| Version | Release Date / Milestone | Highlights | Release Notes |
| :--- | :--- | :--- | :---: |
| **v0.12.1** | *Current* | Maintenance release updating Go (`wails/v2`, `go-keyring`, `x/crypto`, `x/net`) and frontend (`marked`, `lucide-react`, `@uiw/codemirror-theme-dracula`, `typescript`) dependencies | [v0.12.1.md](v0.12.1.md) |
| **v0.12.0** | Minor Release | Image/SVG/PDF previewer, live model fetching for 12 AI providers, AI Panel vs. Sidebar mode, compact composer, Zinc theme alignment, and Diagnostics/Snippets/Keys UI polish | [v0.12.0.md](v0.12.0.md) |
| **v0.11.1** | Patch Release | Light & Dark theme support for AI Sidepanel, README MCP Server docs, and refreshed workspace screenshot | [v0.11.1.md](v0.11.1.md) |
| **v0.11.0** | Minor Release | Built-in MCP Server (HTTP & `termlet mcp` stdio) for Claude Code/Codex, Kiro-style streaming AI Agent Sidepanel with Supervised/Autopilot approval, `.env` redaction, and Go/NPM Dependabot updates | [v0.11.0.md](v0.11.0.md) |
| **v0.10.5** | Minor Release | Live Remote Log Tailer (`tail -F` with regex & severity filtering), Snapcraft exact-tag version fix, and Go/NPM Dependabot updates (`pkg/sftp`, `vite`, `shadcn`, CodeMirror, `lucide-react`, `marked`) | [v0.10.5.md](v0.10.5.md) |
| **v0.10.4** | Patch Release | Maintenance and security release updating `marked` (18.2.1) and `lucide-react` (1.78.0) via Dependabot, alongside build stability improvements | [v0.10.4.md](v0.10.4.md) |
| **v0.10.3** | Minor Release | Remote Reverse Port Forwarding (`ssh -R`), Terminal Split Panes, Session Recording (`.cast`/`.txt`/`.html`), Server Diagnostics & Network Toolkit, SFTP Directory Sync, and VS Code Terminal with resizable tabs | [v0.10.3.md](v0.10.3.md) |
| **v0.10.0** | Minor Release | SSH Jump Host & Bastion (ProxyJump) tunneling, Command Snippets & Quick Actions Palette (`Ctrl+K`/`Cmd+K`), select dark/light theme polish, viewport-bounded dialogs, and core dependencies updates | [v0.10.0.md](v0.10.0.md) |
| **v0.9.5** | Minor Release | Non-intrusive port forwarding (eliminated unsolicited HTTP GET probes), fixed React polling spin loop, Ubuntu USN-8975-1 security resolution for Snap, and full dependency updates across Go/Node/CI | [v0.9.5.md](v0.9.5.md) |
| **v0.9.4** | Minor Release | Real-Time Interactive PTY Terminal (`@xterm/xterm`, `htop`, `vim`, `docker pull`), empty folder safety `(empty folder)`, persistent tree expansion on reload, native Wails OS clipboard, and instant right-click copy with toast notifications | [v0.9.4.md](v0.9.4.md) |
| **v0.9.3** | Minor Release | Multi-Window Connection Architecture, CLI `--profile` launcher, native Private Key file picker, Snapcraft core24 & GPU modernization, and connection concurrency safeguards | [v0.9.3.md](v0.9.3.md) |
| **v0.9.0** | Minor Release | Multi-tab line-based terminal emulator, multi-line command continuation (`\` & Shift+Enter), VS Code drag-to-resize drawer & sidepanel, unified panel width, ActivityBar reorder, tab rename/duplicate, and stable port list | [v0.9.0.md](v0.9.0.md) |
| **v0.8.0** | Minor Release | Interactive Remote SSH Command Runner & Terminal Drawer, stateful remote CWD tracking (`cd` persistence), live SFTP tree synchronization, interactive TTY interception & tips, and instant Ctrl+C cancellation | [v0.8.0.md](v0.8.0.md) |
| **v0.7.8** | Minor Release | In-app SSH Key Pair Generator (Ed25519, RSA, ECDSA), AES-256 passphrase encryption, OpenSSH Drunken Bishop randomart, dedicated SSH Keys tab (`termlet://ssh-keys`), and 1-click remote server deploy (`ssh-copy-id`) | [v0.7.8.md](v0.7.8.md) |
| **v0.7.7** | Patch Release | SSH Host Key Verification & MitM protection, interactive Trust On First Use modal, dedicated Known Hosts manager tab (`termlet://known-hosts`), hashed hostname privacy support, and TypeScript 7.0 & bundler resolution migration | [v0.7.7.md](v0.7.7.md) |
| **v0.7.6** | Patch Release | SFTP Transfer Queue & Live Progress Drawer, proactive SSH Keep-Alive & Auto-Reconnect engine, instant 0ms workspace search caching, non-blocking SFTP I/O, file tree context menu fix, and Vite 8 build speedups | [v0.7.6.md](v0.7.6.md) |
| **v0.7.0** | Minor Release | Fast Remote File Quick Open (Ctrl+P), 1-click OpenSSH ~/.ssh/config importer, remote file & zip directory download, interactive chmod permissions modal, port forwarding live health badges, and floating code editor find & replace toolbar (Ctrl+F/H) | [v0.7.0.md](v0.7.0.md) |
| **v0.6.0** | Minor Release | Integrated SSH Local Port Forwarding & Tunneling engine, 1-click browser launcher, live status tracking, profile-persisted port forwards, native in-app modal confirmation dialogs, and interactive Ports management view | [v0.6.0.md](v0.6.0.md) |
| **v0.5.3** | Minor Release | Tab bar scrollbar with smooth mouse wheel navigation, overflow chevrons, auto-scroll to active tab, bulk tab actions ("Close Others", "Close Saved"), expanded 14 editor themes, theme-synchronized toast UI | [v0.5.3.md](v0.5.3.md) |
| **v0.5.2** | Minor Release | Comprehensive fault-tolerant error handling (`ErrorBoundary`, 13 formatted error categories, inline dialog alerts, retry recovery), backend nil safety, streamlined in-settings automatic updater & installer | [v0.5.2.md](v0.5.2.md) |
| **v0.5.1** | Minor Release | In-app automatic update installation & management (Dockit parity: deb, rpm, zip, selfupdate, restart), Windows multi-resolution icon (`icon.ico` 16–256px), webview favicons, full light mode theme overhaul | [v0.5.1.md](v0.5.1.md) |
| **v0.5.0** | Initial Public Release | Major milestone: Frameless modern window with integrated controls, SSH terminal tabs & profiles, dual-pane SFTP remote browser, inline code editor, dark/light theme polish with custom steppers, GitHub auto-updater, multi-platform CI/CD packages (Deb, Rpm, Tar.gz, Windows Zip, macOS DMG) | [v0.5.0.md](v0.5.0.md) |
