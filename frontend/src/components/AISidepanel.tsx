import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Sparkles,
  X,
  Send,
  Plus,
  Settings2,
  RefreshCw,
  Play,
  Copy,
  Check,
  Server,
  FileCode2,
  Loader2,
  Eye,
  EyeOff,
  Cpu,
  Terminal,
  Plug,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  GetAIConfig,
  SaveAIConfig,
  SendAIChat,
  FetchAIModels,
  GetMCPStatus,
} from '../../wailsjs/go/main/App';
import { ai, mcp } from '../../wailsjs/go/models';
import { ClipboardSetText } from '../../wailsjs/runtime/runtime';
import { SessionSummary } from '../types/remote';
import { Button } from './ui/button';

interface ActiveEditorFile {
  path: string;
  name: string;
  content?: string;
  is_dir?: boolean;
}

interface AISidepanelProps {
  isOpen: boolean;
  onClose: () => void;
  currentSession: SessionSummary | null;
  activeFile: ActiveEditorFile | null;
  onRunCommandInTerminal: (command: string) => void;
  onOpenMCPSettings?: () => void;
}

interface UIMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  content: string;
  model?: string;
}

const PROVIDER_PRESETS: Record<string, { label: string; models: string[]; defaultBaseURL?: string }> = {
  openai: {
    label: 'OpenAI',
    models: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'o3-mini', 'o4-mini'],
  },
  anthropic: {
    label: 'Anthropic',
    models: [
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-20250219',
      'claude-3-5-haiku-20241022',
      'claude-opus-4-20250514',
    ],
  },
  gemini: {
    label: 'Google Gemini',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
  },
  ollama: {
    label: 'Ollama (Local)',
    models: ['llama3.2', 'qwen2.5-coder', 'deepseek-r1', 'codellama', 'mistral'],
    defaultBaseURL: 'http://127.0.0.1:11434/v1',
  },
  custom: {
    label: 'Custom (OpenAI-compat)',
    models: ['gpt-4.1', 'deepseek-chat', 'claude-sonnet-4'],
  },
};

function parseMessageSegments(content: string): Array<{ type: 'text' | 'code'; lang?: string; text: string }> {
  const segments: Array<{ type: 'text' | 'code'; lang?: string; text: string }> = [];
  const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', text: content.slice(lastIndex, match.index) });
    }
    segments.push({
      type: 'code',
      lang: match[1] || 'text',
      text: match[2].replace(/\n$/, ''),
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < content.length) {
    segments.push({ type: 'text', text: content.slice(lastIndex) });
  }
  return segments;
}

export const AISidepanel: React.FC<AISidepanelProps> = ({
  isOpen,
  onClose,
  currentSession,
  activeFile,
  onRunCommandInTerminal,
  onOpenMCPSettings,
}) => {
  const [width, setWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('termlet_ai_panel_width');
      if (saved) {
        const val = parseInt(saved, 10);
        if (!isNaN(val) && val >= 280 && val <= 680) return val;
      }
    } catch {}
    return 360;
  });
  const [isResizing, setIsResizing] = useState(false);
  const isResizingRef = useRef(false);

  const [config, setConfig] = useState<ai.Config>(() =>
    ai.Config.createFrom({
      provider: 'openai',
      model: 'gpt-4.1',
      base_url: '',
      api_keys: {},
      mcp_enabled: true,
      mcp_port: 4747,
    })
  );
  const [mcpStatus, setMcpStatus] = useState<mcp.Status | null>(null);
  const [showConfigDrawer, setShowConfigDrawer] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>(PROVIDER_PRESETS.openai.models);
  const [customModelMode, setCustomModelMode] = useState(false);
  const [isFetchingModels, setIsFetchingModels] = useState(false);

  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [includeServerCtx, setIncludeServerCtx] = useState(true);
  const [includeFileCtx, setIncludeFileCtx] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    GetAIConfig()
      .then((loaded) => {
        setConfig(loaded);
        const preset = PROVIDER_PRESETS[loaded.provider] || PROVIDER_PRESETS.openai;
        setAvailableModels(preset.models);
        if (loaded.model && !preset.models.includes(loaded.model)) {
          setCustomModelMode(true);
        }
      })
      .catch(() => {});

    GetMCPStatus()
      .then(setMcpStatus)
      .catch(() => {});
  }, [isOpen]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isSending]);

  const handleMouseDownResize = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      isResizingRef.current = true;
      setIsResizing(true);
      const startX = e.clientX;
      const startW = width;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMove = (ev: MouseEvent) => {
        if (!isResizingRef.current) return;
        const delta = startX - ev.clientX;
        const next = Math.max(280, Math.min(startW + delta, Math.min(680, window.innerWidth * 0.55)));
        setWidth(next);
      };

      const onUp = (ev: MouseEvent) => {
        isResizingRef.current = false;
        setIsResizing(false);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        const delta = startX - ev.clientX;
        const finalW = Math.max(280, Math.min(startW + delta, Math.min(680, window.innerWidth * 0.55)));
        setWidth(finalW);
        try {
          localStorage.setItem('termlet_ai_panel_width', String(finalW));
        } catch {}
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [width]
  );

  const persistConfig = async (next: ai.Config) => {
    setConfig(next);
    try {
      await SaveAIConfig(next);
    } catch (err) {
      toast.error(`Failed to save AI config: ${err}`);
    }
  };

  const handleProviderChange = (provider: string) => {
    const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.openai;
    const next = ai.Config.createFrom({
      ...config,
      provider,
      model: preset.models[0] || config.model,
      base_url: preset.defaultBaseURL || (provider === 'custom' ? config.base_url : ''),
    });
    setAvailableModels(preset.models);
    setCustomModelMode(false);
    persistConfig(next);
  };

  const handleModelChange = (model: string) => {
    const next = ai.Config.createFrom({ ...config, model });
    persistConfig(next);
  };

  const handleRefreshModels = async () => {
    setIsFetchingModels(true);
    try {
      const key = config.api_keys?.[config.provider] || '';
      const fetched = await FetchAIModels(config.provider, key, config.base_url || '');
      if (fetched && fetched.length > 0) {
        setAvailableModels(fetched);
        toast.success(`Loaded ${fetched.length} models for ${config.provider}`);
      } else {
        toast.info('No models returned; using preset list');
      }
    } catch (err) {
      toast.error(`Could not fetch models: ${err}`);
    } finally {
      setIsFetchingModels(false);
    }
  };

  const buildSystemPrompt = () => {
    const parts: string[] = [
      'You are Termlet AI, an expert Linux, DevOps, SSH, and Systems Engineering assistant embedded inside the Termlet SSH & SFTP workspace.',
      'Provide concise, accurate answers. When suggesting shell commands, format them in ```bash fenced code blocks so the user can run them directly in their active SSH terminal.',
    ];
    if (includeServerCtx && currentSession) {
      parts.push(
        `Active SSH Server: ${currentSession.profile_name} (${currentSession.username}@${currentSession.host}:${currentSession.port}, status: ${currentSession.status}).`
      );
    }
    if (includeFileCtx && activeFile && !activeFile.is_dir) {
      const snippet = (activeFile.content || '').slice(0, 6000);
      parts.push(`Currently Open Remote File: ${activeFile.path}\n\`\`\`\n${snippet}\n\`\`\``);
    }
    return parts.join('\n\n');
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || isSending) return;

    const apiKey = config.api_keys?.[config.provider] || '';
    if (config.provider !== 'ollama' && !apiKey.trim()) {
      setShowConfigDrawer(true);
      toast.error(`Please enter your ${PROVIDER_PRESETS[config.provider]?.label || config.provider} API key first.`);
      return;
    }

    const userMsg: UIMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!overrideText) setInput('');
    setIsSending(true);

    try {
      const historyPayload = nextMessages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) =>
          ai.ChatMessage.createFrom({
            role: m.role,
            content: m.content,
          })
        );

      const resp = await SendAIChat(
        ai.ChatRequest.createFrom({
          provider: config.provider,
          model: config.model,
          api_key: apiKey,
          base_url: config.base_url || '',
          system: buildSystemPrompt(),
          messages: historyPayload,
        })
      );

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: resp.content,
          model: resp.model || config.model,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'error',
          content: String(err),
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const handleCopyText = async (id: string, text: string) => {
    try {
      await ClipboardSetText(text);
    } catch {
      await navigator.clipboard?.writeText(text).catch(() => {});
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  if (!isOpen) return null;

  const currentApiKey = config.api_keys?.[config.provider] || '';

  return (
    <aside
      style={{
        width: `${width}px`,
        transition: isResizing ? 'none' : 'width 120ms ease-out',
      }}
      className="relative h-full bg-zinc-50 dark:bg-[#141417] border-l border-zinc-200 dark:border-zinc-800/90 flex flex-col shrink-0 select-text z-20"
    >
      {/* Left Drag-to-Resize Handle */}
      <div
        onMouseDown={handleMouseDownResize}
        className="absolute top-0 bottom-0 -left-1 w-2 cursor-col-resize z-30 group flex items-center justify-center select-none"
        title="Drag to resize AI panel"
      >
        <div
          className={`w-0.5 h-full transition-colors ${
            isResizing ? 'bg-blue-500' : 'bg-transparent group-hover:bg-blue-500/70'
          }`}
        />
      </div>

      {/* Header */}
      <div className="h-9 px-3 border-b border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between shrink-0 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-blue-500 shrink-0" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-800 dark:text-zinc-200 truncate">
            AI Assistant
          </span>
          {mcpStatus?.running && (
            <button
              onClick={onOpenMCPSettings}
              title={`MCP Server active at ${mcpStatus.url} — click to configure Claude Code / Codex`}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[9px] font-mono cursor-pointer hover:bg-emerald-500/20 transition-colors"
            >
              <Plug className="w-2.5 h-2.5" />
              <span>MCP :{mcpStatus.port}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            onClick={() => setMessages([])}
            className="p-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
            title="New Chat"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setShowConfigDrawer((v) => !v)}
            className={`p-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 cursor-pointer ${
              showConfigDrawer ? 'text-blue-500 bg-zinc-200/70 dark:bg-zinc-800' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
            title="AI Provider & API Key Settings"
          >
            <Settings2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
            title="Close AI Sidepanel"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Collapsible Provider / API Key Config Drawer */}
      {showConfigDrawer && (
        <div className="p-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-100/70 dark:bg-zinc-900/70 space-y-2.5 text-xs shrink-0">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-zinc-800 dark:text-zinc-200 text-[11px] uppercase tracking-wider">
              Provider Credentials
            </span>
            {onOpenMCPSettings && (
              <button
                onClick={onOpenMCPSettings}
                className="text-[11px] text-blue-500 hover:underline cursor-pointer"
              >
                MCP Setup &rarr;
              </button>
            )}
          </div>

          {config.provider !== 'ollama' && (
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                {PROVIDER_PRESETS[config.provider]?.label || config.provider} API Key
              </label>
              <div className="relative flex items-center">
                <input
                  type={showApiKey ? 'text' : 'password'}
                  value={currentApiKey}
                  onChange={(e) => {
                    const nextKeys = { ...(config.api_keys || {}), [config.provider]: e.target.value };
                    setConfig(ai.Config.createFrom({ ...config, api_keys: nextKeys }));
                  }}
                  onBlur={() => persistConfig(config)}
                  placeholder="sk-..."
                  className="w-full bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 rounded px-2.5 py-1 pr-7 text-xs font-mono outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  className="absolute right-2 text-zinc-400 hover:text-zinc-200 cursor-pointer"
                >
                  {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          )}

          {(config.provider === 'ollama' || config.provider === 'custom' || config.provider === 'openai') && (
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Base URL (optional)
              </label>
              <input
                type="text"
                value={config.base_url || ''}
                onChange={(e) => setConfig(ai.Config.createFrom({ ...config, base_url: e.target.value }))}
                onBlur={() => persistConfig(config)}
                placeholder={
                  config.provider === 'ollama'
                    ? 'http://127.0.0.1:11434/v1'
                    : 'https://api.openai.com/v1'
                }
                className="w-full bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 rounded px-2.5 py-1 text-xs font-mono outline-none focus:border-blue-500"
              />
            </div>
          )}

          <div className="flex justify-end">
            <Button
              size="sm"
              onClick={() => {
                persistConfig(config);
                setShowConfigDrawer(false);
                toast.success('AI settings saved');
              }}
              className="h-6 px-2.5 text-[11px] bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
            >
              Done
            </Button>
          </div>
        </div>
      )}

      {/* Messages Viewport */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 text-xs">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col justify-center items-center text-center px-3 space-y-4">
            <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-500">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Ask Termlet AI
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                Select any model below. Run generated commands directly in your SSH terminal or connect external agents via MCP.
              </p>
            </div>
            <div className="w-full space-y-1.5">
              {[
                'Diagnose high CPU, RAM, and disk usage on this server',
                'Check recent nginx or systemd errors with journalctl',
                'Review the currently open file for bugs or security issues',
              ].map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => handleSend(prompt)}
                  className="w-full text-left px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 hover:border-blue-500/50 text-[11px] text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-lg p-2.5 ${
                msg.role === 'user'
                  ? 'bg-blue-600/10 border border-blue-500/20 text-zinc-900 dark:text-zinc-100 ml-4'
                  : msg.role === 'error'
                  ? 'bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-300'
                  : 'bg-white dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200'
              }`}
            >
              <div className="flex items-center justify-between mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                <span>
                  {msg.role === 'user' ? 'You' : msg.role === 'error' ? 'Error' : msg.model || 'Assistant'}
                </span>
              </div>
              <div className="space-y-2 leading-relaxed whitespace-pre-wrap break-words">
                {parseMessageSegments(msg.content).map((seg, idx) =>
                  seg.type === 'text' ? (
                    <span key={idx}>{seg.text}</span>
                  ) : (
                    <div
                      key={idx}
                      className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-950 text-zinc-100 overflow-hidden my-1"
                    >
                      <div className="px-2 py-1 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between text-[10px] font-mono text-zinc-400">
                        <span>{seg.lang || 'shell'}</span>
                        <div className="flex items-center gap-1">
                          {currentSession && (
                            <button
                              onClick={() => onRunCommandInTerminal(seg.text)}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 cursor-pointer transition-colors"
                              title="Run in active SSH terminal"
                            >
                              <Play className="w-2.5 h-2.5" />
                              <span>Run</span>
                            </button>
                          )}
                          <button
                            onClick={() => handleCopyText(`${msg.id}-${idx}`, seg.text)}
                            className="p-0.5 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
                            title="Copy code"
                          >
                            {copiedId === `${msg.id}-${idx}` ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </div>
                      <pre className="p-2 text-[11px] font-mono overflow-x-auto">{seg.text}</pre>
                    </div>
                  )
                )}
              </div>
            </div>
          ))
        )}
        {isSending && (
          <div className="flex items-center gap-2 text-xs text-zinc-500 px-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
            <span>Thinking with {config.model}...</span>
          </div>
        )}
      </div>

      {/* Bottom Composer & Model Selector */}
      <div className="p-2.5 border-t border-zinc-200 dark:border-zinc-800/80 bg-zinc-100/50 dark:bg-zinc-900/40 space-y-2 shrink-0">
        {/* Context Chips */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {currentSession && (
            <button
              onClick={() => setIncludeServerCtx((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] border cursor-pointer transition-colors ${
                includeServerCtx
                  ? 'bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400'
                  : 'bg-zinc-200/60 dark:bg-zinc-800/60 border-transparent text-zinc-500'
              }`}
              title="Include active SSH server details in prompt"
            >
              <Server className="w-2.5 h-2.5" />
              <span className="truncate max-w-[110px]">{currentSession.host}</span>
            </button>
          )}
          {activeFile && !activeFile.is_dir && (
            <button
              onClick={() => setIncludeFileCtx((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] border cursor-pointer transition-colors ${
                includeFileCtx
                  ? 'bg-purple-500/10 border-purple-500/30 text-purple-600 dark:text-purple-400'
                  : 'bg-zinc-200/60 dark:bg-zinc-800/60 border-transparent text-zinc-500'
              }`}
              title={`Include ${activeFile.name} contents in prompt`}
            >
              <FileCode2 className="w-2.5 h-2.5" />
              <span className="truncate max-w-[110px]">{activeFile.name}</span>
            </button>
          )}
        </div>

        {/* Input Box */}
        <div className="relative rounded-lg border border-zinc-300 dark:border-zinc-700/80 bg-white dark:bg-zinc-950 focus-within:border-blue-500 transition-colors">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Ask AI or request a server command... (Enter to send)"
            className="w-full bg-transparent px-2.5 py-2 pr-9 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 outline-none resize-none"
          />
          <button
            onClick={() => handleSend()}
            disabled={!input.trim() || isSending}
            className="absolute right-2 bottom-2 p-1.5 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white cursor-pointer transition-colors"
            title="Send message"
          >
            <Send className="w-3 h-3" />
          </button>
        </div>

        {/* VS Code Style Provider & Model Picker Footer */}
        <div className="flex items-center gap-1.5 text-[11px]">
          <select
            value={config.provider}
            onChange={(e) => handleProviderChange(e.target.value)}
            className="bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded px-1.5 py-1 text-[11px] text-zinc-700 dark:text-zinc-300 outline-none cursor-pointer max-w-[105px]"
            title="Select AI Provider"
          >
            {Object.entries(PROVIDER_PRESETS).map(([id, p]) => (
              <option key={id} value={id}>
                {p.label}
              </option>
            ))}
          </select>

          {customModelMode ? (
            <input
              type="text"
              value={config.model}
              onChange={(e) => setConfig(ai.Config.createFrom({ ...config, model: e.target.value }))}
              onBlur={() => persistConfig(config)}
              placeholder="Enter any model ID..."
              className="flex-1 min-w-0 bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded px-2 py-1 text-[11px] font-mono text-zinc-800 dark:text-zinc-200 outline-none focus:border-blue-500"
            />
          ) : (
            <select
              value={availableModels.includes(config.model) ? config.model : '__custom__'}
              onChange={(e) => {
                if (e.target.value === '__custom__') {
                  setCustomModelMode(true);
                } else {
                  handleModelChange(e.target.value);
                }
              }}
              className="flex-1 min-w-0 bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded px-1.5 py-1 text-[11px] font-mono text-zinc-800 dark:text-zinc-200 outline-none cursor-pointer"
              title="Select Model"
            >
              {availableModels.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
              <option value="__custom__">Custom model ID...</option>
            </select>
          )}

          <button
            onClick={() => setCustomModelMode((v) => !v)}
            className="p-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer shrink-0"
            title={customModelMode ? 'Switch to model dropdown' : 'Type any custom model ID'}
          >
            <Terminal className="w-3 h-3" />
          </button>

          <button
            onClick={handleRefreshModels}
            disabled={isFetchingModels}
            className="p-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer shrink-0"
            title="Fetch available models from provider"
          >
            <RefreshCw className={`w-3 h-3 ${isFetchingModels ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>
    </aside>
  );
};
