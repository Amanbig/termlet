# Termlet v0.10.5 🚀

Termlet **v0.10.5** introduces a real-time **Live Remote Log Tailer (`tail -f`)**, resolves **Snap Store version detection**, and updates core Go and frontend dependencies from Dependabot.

---

### ✨ What's New & Highlights

#### 📜 Live Remote Log Tailer (`tail -F`)
- **Real-Time Log Streaming**:
  - Right-click any remote file in the Explorer and select **Tail Live Logs...**, or click the **Tail Live Remote Log** button in the Explorer toolbar to stream any custom path (e.g. `/var/log/syslog`, nginx/app logs).
  - Powered by an isolated SSH `tail -n <lines> -F` stream with safe shell-argument quoting and automatic cleanup on close or disconnect.
- **Interactive Filtering & Highlighting**:
  - Instant text and **Regex (`.*`)** filtering with live **ERR / WARN / INFO** severity pills and counters.
  - Colorized severity rows, line numbers, **Pause / Resume** (with incoming line buffering), **Auto-follow** toggle, **Copy**, and **Download `.log`** export.

#### 🛠️ Snapcraft Packaging Reliability
- Updated `snap/snapcraft.yaml` to check `git describe --exact-match --tags` and fall back to `internal/version/version.go`, preventing untagged `main` builds from picking up an older version tag.

#### 📦 Core Dependency Updates (Dependabot)
- **Go Backend**:
  - `github.com/pkg/sftp`: `1.13.12` &rarr; `1.13.13`
- **Frontend & Tooling**:
  - `vite`: `8.3.8` &rarr; `8.4.0`
  - `shadcn`: `4.23.0` &rarr; `4.23.1`
  - `@uiw/codemirror-themes`, `@uiw/react-codemirror`, and theme packages: `4.25.12` &rarr; `4.25.13`
  - `lucide-react`: `1.78.0` &rarr; `1.84.0`
  - `marked`: `18.2.1` &rarr; `18.3.0`
  - `@types/node`: `26.6.6` &rarr; `26.6.11`
  - `@types/react`: `19.3.0` &rarr; `19.3.3`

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
