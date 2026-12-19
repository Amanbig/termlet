# Termlet v0.12.0 🚀

Termlet **v0.12.0** adds **built-in Image, SVG, and PDF previewing**, **live model fetching across 12 AI providers**, a **Panel vs. Sidebar AI layout mode**, a **compact Kiro-style AI composer**, and a **UI polish pass** across the entire workspace.

---

### ✨ What's New & Highlights

#### 🖼️ Direct Image, SVG & PDF Previewing
- Added binary-safe remote preview loading (`ReadRemoteFilePreview`, up to 20 MB base64 with MIME metadata) so images and PDFs are no longer corrupted by UTF-8 conversion or blocked with "Binary File Detected".
- **Image Viewer** (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.bmp`, `.ico`, `.avif`): zoom in/out, fit-to-viewport, actual size reset, transparency checkerboard toggle, dimensions & file size metadata, and **Download**.
- **SVG Preview Toggle**: switch between source code editing and live rendered preview inside the status bar (rendered safely via `<img>` blob URL).
- **PDF Viewer**: inline `<iframe />` preview backed by a `Blob` URL with a **Download** fallback.
- **Other Binaries**: upgraded fallback card with a **Download File** action.

#### 🤖 AI Agent & Multi-Provider Upgrade
- **Live model fetching for every provider** (no more hardcoded model lists):
  - **Anthropic**: queries `GET /v1/models` with `x-api-key` & `anthropic-version`.
  - **Google Gemini**: queries `GET /v1beta/models`, filters to `generateContent`-capable models, and strips `models/`.
  - **OpenAI-compatible providers**: queries `GET /models` with optional Bearer auth.
  - Auto-fetches when opening the model picker, switching providers, or entering an API key, with custom `base_url` support across both chat and streaming agent modes.
- **Expanded provider list (12 total)**: OpenAI, Anthropic Claude, Google Gemini, OpenRouter, Groq, DeepSeek, Mistral AI, xAI (Grok), Together AI, Ollama (Local), LM Studio (Local), and Custom (OpenAI-compatible).
- **Simplified Settings UI**: replaced separate per-provider API key inputs with a clean 2×2 **Provider / Model / Base URL / API Key** form (keys remain saved per provider under the hood).
- **AI Layout Mode (`Panel` vs. `Sidebar`)**: choose in Settings whether Termlet AI opens in the right-hand panel or adds a dedicated icon to the left Activity Bar (and opens inside the left sidebar while preserving stream state across tabs). `Ctrl+Shift+L` adapts to the selected mode.
- **Compact Kiro-Style Composer & Theme Alignment**: streamlined the bottom composer into a single unified auto-growing input bar, lowered the default AI panel width (`390px` → `320px`, min `260px`), and replaced custom hex colors with Termlet's **Zinc** dark/light palette.
- **Cleaner Startup Layout**: on launch, Panel mode now starts with the left profiles sidebar closed (since Recent Profiles are already on the Home screen) and Termlet AI open; Sidebar mode opens directly to Termlet AI.

#### 🎨 Workspace UI Polish
- **Server Diagnostics**: single-line tabs (`Overview`, `Network`, `Sockets`), fixed Memory/Disk text overlap with `G`/`M` formatting and `tabular-nums`, aligned `CPU` / `MEM` column headers for Top Processes, and full command/kernel tooltips on hover.
- **Snippets (`Ctrl+K` Palette & Editor)**: matched Zinc dark/light palette, fixed squished `py-0.2` badge/keycap padding, revealed Edit/Delete on keyboard selection, replaced native `confirm()` dialogs with Termlet's `useConfirm()` modal, and added `Escape` + backdrop dismissal to the snippet editor.
- **Known Hosts & SSH Keys**: fixed `py-0.2` badge padding, vertically centered input/eye icons, tightened header/card layouts so they stay crisp beside open side panels, hid redundant search/New controls on the Generate tab, and shortened action button labels (`Clear Cache`, `Revoke`, `Copy`, `Install`).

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
