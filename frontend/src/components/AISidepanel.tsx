import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Sparkles,
  X,
  ArrowUp,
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
  Plug,
  ChevronRight,
  ChevronDown,
  Wrench,
  Bot,
  AlertCircle,
  History,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { marked } from 'marked';
import {
  GetAIConfig,
  SaveAIConfig,
  StartAIAgentStream,
  CancelAIAgentStream,
  ResolveAIToolApproval,
  FetchAIModels,
  GetMCPStatus,
} from '../../wailsjs/go/main/App';
import { ai, mcp } from '../../wailsjs/go/models';
import { ClipboardSetText, EventsOn, EventsOff } from '../../wailsjs/runtime/runtime';
import { SessionSummary } from '../types/remote';
import { AI_PROVIDERS, getAIProvider } from '../lib/aiProviders';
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
  variant?: 'panel' | 'sidebar';
}

interface ToolCallItem {
  id: string;
  name: string;
  args: string;
  output?: string;
  isError?: boolean;
  status: 'awaiting_approval' | 'running' | 'done';
}

interface ChatThread {
  id: string;
  title: string;
  updatedAt: number;
  messages: UIMessage[];
}

const THREADS_STORAGE_KEY = 'termlet_ai_threads_v1';

interface UIMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  content: string;
  thought?: string;
  tools?: ToolCallItem[];
  elapsedMs?: number;
  model?: string;
  isStreaming?: boolean;
}

interface AIStreamEvent {
  type: string;
  delta?: string;
  tool_id?: string;
  tool_name?: string;
  tool_args?: string;
  tool_output?: string;
  tool_error?: boolean;
  elapsed_ms?: number;
  error?: string;
}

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

function renderSafeMarkdown(text: string): string {
  const escaped = text.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  try {
    return marked.parse(escaped, { gfm: true, breaks: true }) as string;
  } catch {
    return escaped;
  }
}

function formatToolSummary(name: string, rawArgs: string): string {
  try {
    const parsed = JSON.parse(rawArgs || '{}');
    if (parsed.command) return String(parsed.command);
    if (parsed.path) return String(parsed.path);
  } catch {}
  return rawArgs || name;
}

export const AISidepanel: React.FC<AISidepanelProps> = ({
  isOpen,
  onClose,
  currentSession,
  activeFile,
  onRunCommandInTerminal,
  onOpenMCPSettings,
  variant = 'panel',
}) => {
  const [width, setWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('termlet_ai_panel_width');
      if (saved) {
        const val = parseInt(saved, 10);
        if (!isNaN(val) && val >= 260 && val <= 720) return val;
      }
    } catch {}
    return 320;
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
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [customModelInput, setCustomModelInput] = useState('');
  const [isFetchingModels, setIsFetchingModels] = useState(false);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [threads, setThreads] = useState<ChatThread[]>(() => {
    try {
      const raw = localStorage.getItem(THREADS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });
  const [activeThreadId, setActiveThreadId] = useState<string>(() => `thread-${Date.now()}`);
  const [showHistory, setShowHistory] = useState(false);

  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [enableAgentTools, setEnableAgentTools] = useState(true);
  const [requireApproval, setRequireApproval] = useState(true);
  const [includeServerCtx, setIncludeServerCtx] = useState(true);
  const [includeFileCtx, setIncludeFileCtx] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedThoughts, setExpandedThoughts] = useState<Record<string, boolean>>({});
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});

  // Persist current thread messages into localStorage
  useEffect(() => {
    if (messages.length === 0) return;
    const firstUser = messages.find((m) => m.role === 'user');
    const title = (firstUser?.content || 'New Chat').slice(0, 48);
    const cleanMessages = messages.map((m) => ({
      ...m,
      isStreaming: false,
    }));

    setThreads((prev) => {
      const idx = prev.findIndex((t) => t.id === activeThreadId);
      const updated: ChatThread = {
        id: activeThreadId,
        title,
        updatedAt: Date.now(),
        messages: cleanMessages,
      };
      const next = idx >= 0 ? prev.map((t, i) => (i === idx ? updated : t)) : [updated, ...prev];
      const capped = next.slice(0, 25);
      try {
        localStorage.setItem(THREADS_STORAGE_KEY, JSON.stringify(capped));
      } catch {}
      return capped;
    });
  }, [messages, activeThreadId]);

  const activeStreamIdRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const loadCfg = () => {
      GetAIConfig()
        .then((loaded) => {
          setConfig(loaded);
          setAvailableModels([]);
          setModelsError(null);
        })
        .catch(() => {});

      GetMCPStatus().then(setMcpStatus).catch(() => {});
    };

    if (isOpen) {
      loadCfg();
    }
    window.addEventListener('termlet:ai-config-updated', loadCfg);
    return () => window.removeEventListener('termlet:ai-config-updated', loadCfg);
  }, [isOpen]);

  // Close model popover on outside click
  useEffect(() => {
    if (!showModelMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setShowModelMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showModelMenu]);

  // Auto-resize composer textarea cleanly between 1 line and ~5 lines
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [input, isOpen]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isStreaming]);

  useEffect(() => {
    return () => {
      if (activeStreamIdRef.current) {
        const sid = activeStreamIdRef.current;
        EventsOff(`ai:stream:${sid}`);
        CancelAIAgentStream(sid).catch(() => {});
      }
    };
  }, []);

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
        const next = Math.max(260, Math.min(startW + delta, Math.min(720, window.innerWidth * 0.6)));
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
        const finalW = Math.max(260, Math.min(startW + delta, Math.min(720, window.innerWidth * 0.6)));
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

  const fetchModelsForConfig = useCallback(async (target: ai.Config, silent = false) => {
    const def = getAIProvider(target.provider);
    const key = target.api_keys?.[target.provider] || '';
    const url = (target.base_url || '').trim() || def.defaultBaseURL;
    if (def.requiresKey && !key.trim()) {
      setAvailableModels([]);
      setModelsError(`Enter your ${def.label} API key in Settings to fetch models.`);
      return;
    }
    if (!url) {
      setAvailableModels([]);
      setModelsError('Set a Base URL in Settings to fetch models.');
      return;
    }
    setIsFetchingModels(true);
    setModelsError(null);
    try {
      const fetched = await FetchAIModels(target.provider, key, url);
      const list = Array.isArray(fetched) ? fetched : [];
      setAvailableModels(list);
      if (list.length === 0) {
        setModelsError('No models returned by this endpoint.');
      } else if (!target.model?.trim()) {
        const updated = ai.Config.createFrom({ ...target, model: list[0] });
        setConfig(updated);
        SaveAIConfig(updated).catch(() => {});
      }
      if (!silent && list.length > 0) {
        toast.success(`Loaded ${list.length} models`);
      }
    } catch (err) {
      setAvailableModels([]);
      const msg = String(err);
      setModelsError(msg);
      if (!silent) toast.error(`Could not fetch models: ${msg}`);
    } finally {
      setIsFetchingModels(false);
    }
  }, []);

  const handleProviderChange = (provider: string) => {
    const def = getAIProvider(provider);
    const next = ai.Config.createFrom({
      ...config,
      provider,
      model: '',
      base_url: def.defaultBaseURL,
    });
    setAvailableModels([]);
    setModelsError(null);
    persistConfig(next);
    fetchModelsForConfig(next, true);
  };

  const handleRefreshModels = async () => {
    await fetchModelsForConfig(config, false);
  };

  const buildSystemPrompt = () => {
    const parts: string[] = [
      'You are Termlet AI, an expert autonomous SSH, Linux, DevOps, and systems engineering agent.',
      enableAgentTools && currentSession
        ? 'You have live tools (exec_command, list_remote_files, read_remote_file, write_remote_file, get_system_stats, tail_remote_log) to inspect and interact with the connected remote server directly. Use tools proactively when investigating server issues, logs, or files.'
        : 'Format any shell commands in ```bash fenced code blocks.',
    ];
    if (includeServerCtx && currentSession) {
      parts.push(
        `Active SSH Server: ${currentSession.profile_name} (${currentSession.username}@${currentSession.host}:${currentSession.port}, status: ${currentSession.status}).`
      );
    }
    if (includeFileCtx && activeFile && !activeFile.is_dir) {
      let fileContent = (activeFile.content || '').slice(0, 6000);
      const lowerName = activeFile.name.toLowerCase();
      const isEnv =
        lowerName !== '.env.example' &&
        lowerName !== '.env.sample' &&
        lowerName !== '.env.template' &&
        (lowerName === '.env' || lowerName.startsWith('.env.') || lowerName.endsWith('.env'));
      if (isEnv) {
        fileContent = fileContent
          .split(/\r?\n/)
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) return line;
            const eqIdx = line.indexOf('=');
            if (eqIdx <= 0) return line;
            const val = line.slice(eqIdx + 1).trim();
            if (!val || val === '""' || val === "''") return `${line.slice(0, eqIdx)}=`;
            return `${line.slice(0, eqIdx)}=[REDACTED]`;
          })
          .join('\n');
      }
      parts.push(`Open Remote File: ${activeFile.path}\n\`\`\`\n${fileContent}\n\`\`\``);
    }
    return parts.join('\n\n');
  };

  const handleCancelStream = () => {
    const sid = activeStreamIdRef.current;
    if (sid) {
      CancelAIAgentStream(sid).catch(() => {});
      EventsOff(`ai:stream:${sid}`);
      activeStreamIdRef.current = null;
    }
    setIsStreaming(false);
    setMessages((prev) =>
      prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m))
    );
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || isStreaming) return;

    const def = getAIProvider(config.provider);
    const apiKey = config.api_keys?.[config.provider] || '';
    if (def.requiresKey && !apiKey.trim()) {
      setShowConfigDrawer(true);
      toast.error(`Please enter your ${def.label} API key first.`);
      return;
    }
    if (!config.model?.trim()) {
      setShowModelMenu(true);
      fetchModelsForConfig(config, true);
      toast.error('Please select or enter a model ID first.');
      return;
    }

    const userMsg: UIMessage = { id: `u-${Date.now()}`, role: 'user', content: text };
    const assistantMsgId = `a-${Date.now() + 1}`;
    const assistantPlaceholder: UIMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      thought: '',
      tools: [],
      model: config.model,
      isStreaming: true,
    };

    const historyForModel = [...messages, userMsg]
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim() !== '')
      .map((m) => ai.ChatMessage.createFrom({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    if (!overrideText) setInput('');
    setIsStreaming(true);

    const streamId = `stream-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    activeStreamIdRef.current = streamId;
    const eventName = `ai:stream:${streamId}`;

    EventsOn(eventName, (ev: AIStreamEvent) => {
      if (activeStreamIdRef.current !== streamId) return;

      if (ev.type === 'thought_delta' && ev.delta) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, thought: (m.thought || '') + ev.delta } : m
          )
        );
      } else if (ev.type === 'text_delta' && ev.delta) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, content: m.content + ev.delta } : m
          )
        );
      } else if (ev.type === 'tool_approval_required') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  tools: [
                    ...(m.tools || []),
                    {
                      id: ev.tool_id || `t-${Date.now()}`,
                      name: ev.tool_name || 'tool',
                      args: ev.tool_args || '',
                      status: 'awaiting_approval',
                    },
                  ],
                }
              : m
          )
        );
      } else if (ev.type === 'tool_start') {
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== assistantMsgId) return m;
            const existing = (m.tools || []).find((t) => t.id === ev.tool_id);
            if (existing) {
              return {
                ...m,
                tools: (m.tools || []).map((t) =>
                  t.id === ev.tool_id ? { ...t, status: 'running' } : t
                ),
              };
            }
            return {
              ...m,
              tools: [
                ...(m.tools || []),
                {
                  id: ev.tool_id || `t-${Date.now()}`,
                  name: ev.tool_name || 'tool',
                  args: ev.tool_args || '',
                  status: 'running',
                },
              ],
            };
          })
        );
      } else if (ev.type === 'tool_result') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  tools: (m.tools || []).map((t) =>
                    t.id === ev.tool_id
                      ? {
                          ...t,
                          output: ev.tool_output,
                          isError: ev.tool_error,
                          status: 'done',
                        }
                      : t
                  ),
                }
              : m
          )
        );
      } else if (ev.type === 'error') {
        EventsOff(eventName);
        activeStreamIdRef.current = null;
        setIsStreaming(false);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  role: m.content ? 'assistant' : 'error',
                  content: m.content ? `${m.content}\n\nError: ${ev.error}` : ev.error || 'Unknown error',
                  elapsedMs: ev.elapsed_ms,
                  isStreaming: false,
                }
              : m
          )
        );
      } else if (ev.type === 'done') {
        EventsOff(eventName);
        activeStreamIdRef.current = null;
        setIsStreaming(false);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, elapsedMs: ev.elapsed_ms, isStreaming: false }
              : m
          )
        );
      }
    });

    try {
      await StartAIAgentStream(
        streamId,
        currentSession?.id || '',
        ai.AgentRequest.createFrom({
          provider: config.provider,
          model: config.model,
          api_key: apiKey,
          base_url: config.base_url || '',
          system: buildSystemPrompt(),
          messages: historyForModel,
          enable_tools: enableAgentTools && !!currentSession,
          require_tool_approval: requireApproval,
        })
      );
    } catch (err) {
      EventsOff(eventName);
      activeStreamIdRef.current = null;
      setIsStreaming(false);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? { ...m, role: 'error', content: String(err), isStreaming: false }
            : m
        )
      );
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

  if (variant === 'panel' && !isOpen) return null;

  const isSidebar = variant === 'sidebar';
  const currentApiKey = config.api_keys?.[config.provider] || '';

  return (
    <aside
      style={
        isSidebar
          ? undefined
          : {
              width: `${width}px`,
              transition: isResizing ? 'none' : 'width 120ms ease-out',
            }
      }
      className={
        isSidebar
          ? 'relative w-full h-full min-w-0 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-200 flex flex-col select-text'
          : 'relative h-full bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-200 border-l border-zinc-200 dark:border-zinc-800/80 flex flex-col shrink-0 select-text z-20'
      }
    >
      {/* Left Drag-to-Resize Handle (Panel mode only; Sidebar mode uses the sidebar handle) */}
      {!isSidebar && (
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
      )}

      {/* Kiro-Style Header Bar */}
      <div className="h-9 px-3 border-b border-zinc-200 dark:border-zinc-800/80 bg-zinc-50 dark:bg-zinc-950 flex items-center justify-between shrink-0 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400 shrink-0" />
          <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
            {currentSession ? `${currentSession.profile_name}` : 'Termlet AI'}
          </span>
          {mcpStatus?.running && (
            <button
              onClick={onOpenMCPSettings}
              title={`MCP Server active at ${mcpStatus.url}`}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[9px] font-mono cursor-pointer hover:bg-emerald-500/20"
            >
              <Plug className="w-2.5 h-2.5" />
              <span>:{mcpStatus.port}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <div className="relative">
            <button
              onClick={() => setShowHistory((v) => !v)}
              className={`p-1 rounded hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer ${
                showHistory
                  ? 'text-blue-600 dark:text-blue-400 bg-zinc-200/70 dark:bg-zinc-800'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
              title="Chat History"
            >
              <History className="w-3.5 h-3.5" />
            </button>
            {showHistory && (
              <div className="absolute right-0 top-full mt-1 w-64 max-h-72 overflow-y-auto bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg shadow-2xl p-1.5 z-50 space-y-0.5">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Recent Chats ({threads.length})
                </div>
                {threads.length === 0 ? (
                  <div className="px-2 py-3 text-center text-[11px] text-zinc-500">
                    No saved chat history yet.
                  </div>
                ) : (
                  threads.map((th) => (
                    <div
                      key={th.id}
                      onClick={() => {
                        handleCancelStream();
                        setActiveThreadId(th.id);
                        setMessages(th.messages || []);
                        setShowHistory(false);
                      }}
                      className={`group flex items-center justify-between gap-2 px-2 py-1.5 rounded text-xs cursor-pointer ${
                        th.id === activeThreadId
                          ? 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-medium'
                          : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/50 hover:text-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      <span className="truncate flex-1">{th.title}</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setThreads((prev) => {
                            const next = prev.filter((x) => x.id !== th.id);
                            try {
                              localStorage.setItem(THREADS_STORAGE_KEY, JSON.stringify(next));
                            } catch {}
                            return next;
                          });
                        }}
                        className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-500 dark:text-zinc-400 hover:text-rose-500 dark:hover:text-rose-400 cursor-pointer"
                        title="Delete thread"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
          <button
            onClick={() => {
              handleCancelStream();
              setActiveThreadId(`thread-${Date.now()}`);
              setMessages([]);
            }}
            className="p-1 rounded hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
            title="New Chat"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              if (onOpenMCPSettings) {
                onOpenMCPSettings();
              } else {
                setShowConfigDrawer((v) => !v);
              }
            }}
            className="p-1 rounded hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
            title="Open AI Provider, Keys & MCP Settings"
          >
            <Settings2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
            title={isSidebar ? 'Close AI Sidebar' : 'Close AI Sidepanel'}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Collapsible Credentials Drawer */}
      {showConfigDrawer && (
        <div className="p-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-100/80 dark:bg-zinc-900/80 space-y-2.5 text-xs shrink-0">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-zinc-700 dark:text-zinc-300 text-[11px] uppercase tracking-wider">
              Provider Credentials
            </span>
            {onOpenMCPSettings && (
              <button
                onClick={onOpenMCPSettings}
                className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                MCP Setup &rarr;
              </button>
            )}
          </div>

          <div>
            <label className="block text-[11px] text-zinc-600 dark:text-zinc-400 mb-1">
              Base URL
            </label>
            <input
              type="text"
              value={config.base_url ?? getAIProvider(config.provider).defaultBaseURL}
              onChange={(e) => setConfig(ai.Config.createFrom({ ...config, base_url: e.target.value }))}
              onBlur={() => persistConfig(config)}
              placeholder={getAIProvider(config.provider).urlPlaceholder}
              className="w-full bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 rounded px-2.5 py-1 text-xs font-mono text-zinc-900 dark:text-zinc-100 outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-[11px] text-zinc-600 dark:text-zinc-400 mb-1">
              API Key {!getAIProvider(config.provider).requiresKey && <span className="text-zinc-500">(optional)</span>}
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
                placeholder={getAIProvider(config.provider).keyPlaceholder}
                className="w-full bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 rounded px-2.5 py-1 pr-7 text-xs font-mono text-zinc-900 dark:text-zinc-100 outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowApiKey((v) => !v)}
                className="absolute right-2 text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
              >
                {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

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

      {/* Kiro-Style Timeline Message Stream */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 space-y-4 text-[12.5px]">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col justify-center items-center text-center px-3 space-y-4">
            <div className="w-10 h-10 rounded-full bg-zinc-200/80 dark:bg-zinc-800/80 border border-zinc-300 dark:border-zinc-700/80 flex items-center justify-center text-zinc-800 dark:text-zinc-100">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Termlet AI Agent</h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                {currentSession
                  ? `Connected to ${currentSession.host}. Agent mode can inspect files, tail logs, and run diagnostics autonomously.`
                  : 'Connect to an SSH server to unlock autonomous server tools, or ask any question.'}
              </p>
            </div>
            <div className="w-full space-y-1.5">
              {[
                'Check CPU, memory, disk usage, and top processes on this server',
                'Check recent system and service errors in logs',
                'List files in the current directory and inspect configuration',
              ].map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => handleSend(prompt)}
                  className="w-full text-left px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 hover:bg-zinc-100/80 dark:hover:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700 text-[11.5px] text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[92%] bg-blue-50 dark:bg-zinc-900 border border-blue-200/80 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 rounded-lg px-3 py-2 leading-relaxed whitespace-pre-wrap break-words">
                    {msg.content}
                  </div>
                </div>
              );
            }

            if (msg.role === 'error') {
              return (
                <div
                  key={msg.id}
                  className="rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 p-2.5 text-xs flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words">{msg.content}</span>
                </div>
              );
            }

            const pendingApprovalTools = (msg.tools || []).filter((t) => t.status === 'awaiting_approval');
            const runningTools = (msg.tools || []).filter((t) => t.status === 'running');
            const doneTools = (msg.tools || []).filter((t) => t.status === 'done');
            const isThoughtOpen = !!expandedThoughts[msg.id];
            const isToolsOpen = !!expandedTools[msg.id];

            return (
              <div key={msg.id} className="space-y-2">
                {/* Kiro Avatar + Agent Name */}
                <div className="flex items-center gap-2 select-none">
                  <div className="w-5 h-5 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 flex items-center justify-center shrink-0">
                    <Sparkles className="w-3 h-3" />
                  </div>
                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">Termlet AI</span>
                </div>

                {/* Collapsible Thought Step */}
                {msg.thought && msg.thought.trim() !== '' && (
                  <div>
                    <button
                      onClick={() =>
                        setExpandedThoughts((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                      }
                      className="flex items-center gap-1.5 text-[11.5px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer py-0.5 select-none"
                    >
                      {isThoughtOpen ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                      <span>{msg.isStreaming && !msg.content ? 'Thinking...' : 'Thought complete'}</span>
                    </button>
                    {isThoughtOpen && (
                      <div className="mt-1 ml-2 pl-2.5 border-l border-zinc-300 dark:border-zinc-700/70 text-[11px] text-zinc-600 dark:text-zinc-400 whitespace-pre-wrap leading-relaxed">
                        {msg.thought}
                      </div>
                    )}
                  </div>
                )}

                {/* Completed Tool Calls Accordion */}
                {doneTools.length > 0 && (
                  <div>
                    <button
                      onClick={() =>
                        setExpandedTools((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                      }
                      className="flex items-center gap-1.5 text-[11.5px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer py-0.5 select-none"
                    >
                      {isToolsOpen ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {doneTools.length} {doneTools.length === 1 ? 'tool call' : 'tool calls'}
                      </span>
                    </button>
                    {isToolsOpen && (
                      <div className="mt-1.5 space-y-2">
                        {doneTools.map((tc) => (
                          <div
                            key={tc.id}
                            className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2 text-[11px] font-mono space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-zinc-700 dark:text-zinc-300">
                              <span className="flex items-center gap-1.5 font-semibold">
                                <Wrench className="w-3 h-3 text-emerald-500 dark:text-emerald-400" />
                                <span>{tc.name}</span>
                              </span>
                              <span
                                className={`text-[10px] px-1.5 py-0.2 rounded ${
                                  tc.isError
                                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                    : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                {tc.isError ? 'error' : 'ok'}
                              </span>
                            </div>
                            <div className="text-zinc-500 dark:text-zinc-400 truncate">
                              {formatToolSummary(tc.name, tc.args)}
                            </div>
                            {tc.output && (
                              <pre className="max-h-36 overflow-y-auto bg-zinc-100 dark:bg-zinc-950/90 border border-zinc-200 dark:border-zinc-800/80 rounded p-2 text-[10.5px] text-zinc-800 dark:text-zinc-300 whitespace-pre-wrap break-all">
                                {tc.output.slice(0, 2500)}
                              </pre>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Supervised Mode Tool Approval Prompt */}
                {pendingApprovalTools.length > 0 && (
                  <div className="space-y-1.5">
                    {pendingApprovalTools.map((tc) => (
                      <div
                        key={tc.id}
                        className="rounded-lg border border-amber-500/40 bg-amber-500/[0.08] p-2.5 space-y-2"
                      >
                        <div className="flex items-center justify-between text-[11px] font-mono">
                          <span className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Approve {tc.name}?</span>
                          </span>
                        </div>
                        <div className="bg-white dark:bg-zinc-950/90 border border-zinc-200 dark:border-zinc-800 rounded px-2.5 py-1.5 font-mono text-[11px] text-zinc-800 dark:text-zinc-200 break-all">
                          {formatToolSummary(tc.name, tc.args)}
                        </div>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => {
                              ResolveAIToolApproval(tc.id, false).catch(() => {});
                              setMessages((prev) =>
                                prev.map((m) =>
                                  m.id === msg.id
                                    ? {
                                        ...m,
                                        tools: (m.tools || []).map((t) =>
                                          t.id === tc.id ? { ...t, status: 'done', isError: true, output: 'Denied by user' } : t
                                        ),
                                      }
                                    : m
                                )
                              );
                            }}
                            className="px-2.5 py-1 rounded border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-[11px] font-medium cursor-pointer"
                          >
                            Deny
                          </button>
                          <button
                            onClick={() => {
                              ResolveAIToolApproval(tc.id, true).catch(() => {});
                              setMessages((prev) =>
                                prev.map((m) =>
                                  m.id === msg.id
                                    ? {
                                        ...m,
                                        tools: (m.tools || []).map((t) =>
                                          t.id === tc.id ? { ...t, status: 'running' } : t
                                        ),
                                      }
                                    : m
                                )
                              );
                            }}
                            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium cursor-pointer"
                          >
                            Allow
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Running Tool Live Card (Kiro style) */}
                {runningTools.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11.5px] text-zinc-700 dark:text-zinc-300 py-0.5 select-none">
                      <ChevronDown className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                      <span>
                        Running {runningTools.length} {runningTools.length === 1 ? 'tool' : 'tools'}
                      </span>
                    </div>
                    {runningTools.map((tc) => (
                      <div
                        key={tc.id}
                        className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2.5 space-y-2"
                      >
                        <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-700 dark:text-zinc-300">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-500 dark:text-purple-400 shrink-0" />
                          <span className="font-semibold text-zinc-900 dark:text-zinc-200">{tc.name}</span>
                        </div>
                        <div className="bg-zinc-100 dark:bg-zinc-950/80 border border-zinc-200 dark:border-zinc-800/80 rounded px-2.5 py-1.5 font-mono text-[11px] text-zinc-800 dark:text-zinc-300 break-all">
                          {formatToolSummary(tc.name, tc.args)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Streamed Assistant Response Content */}
                {msg.content && (
                  <div className="text-zinc-800 dark:text-zinc-200 leading-relaxed break-words space-y-2">
                    {parseMessageSegments(msg.content).map((seg, idx) =>
                      seg.type === 'text' ? (
                        <div
                          key={idx}
                          className="space-y-1.5 [&_strong]:text-zinc-950 dark:[&_strong]:text-zinc-100 [&_strong]:font-semibold [&_em]:italic [&_code]:bg-zinc-200/80 dark:[&_code]:bg-zinc-800/80 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_code]:font-mono [&_code]:text-[11px] [&_code]:text-emerald-700 dark:[&_code]:text-emerald-300 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5 [&_p]:my-1 [&_h1]:text-sm [&_h1]:font-bold [&_h1]:text-zinc-950 dark:[&_h1]:text-zinc-100 [&_h2]:text-[13px] [&_h2]:font-bold [&_h2]:text-zinc-950 dark:[&_h2]:text-zinc-100 [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:text-zinc-950 dark:[&_h3]:text-zinc-100 [&_a]:text-blue-600 dark:[&_a]:text-blue-400 [&_a]:underline [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-zinc-300 dark:[&_th]:border-zinc-700 [&_th]:px-2 [&_th]:py-1 [&_th]:bg-zinc-100 dark:[&_th]:bg-zinc-800/60 [&_th]:text-left [&_td]:border [&_td]:border-zinc-200 dark:[&_td]:border-zinc-800 [&_td]:px-2 [&_td]:py-1"
                          dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(seg.text) }}
                        />
                      ) : (
                        <div
                          key={idx}
                          className="rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-100 overflow-hidden my-1.5"
                        >
                          <div className="px-2.5 py-1 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between text-[10px] font-mono text-zinc-400">
                            <span>{seg.lang || 'shell'}</span>
                            <div className="flex items-center gap-1.5">
                              {currentSession && (
                                <button
                                  onClick={() => onRunCommandInTerminal(seg.text)}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 cursor-pointer"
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
                          <pre className="p-2.5 text-[11px] font-mono overflow-x-auto">{seg.text}</pre>
                        </div>
                      )
                    )}
                  </div>
                )}

                {/* Response Metadata Footer */}
                {!msg.isStreaming && (msg.content || doneTools.length > 0) && (
                  <div className="flex items-center justify-between pt-1 text-[10.5px] text-zinc-500 select-none">
                    <span>
                      {msg.elapsedMs !== undefined
                        ? `Elapsed time: ${(msg.elapsedMs / 1000).toFixed(1)}s`
                        : ''}
                    </span>
                    <button
                      onClick={() => handleCopyText(msg.id, msg.content)}
                      className="p-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300 cursor-pointer"
                      title="Copy response"
                    >
                      {copiedId === msg.id ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Kiro-Style Working / Cancel Status Bar */}
      {isStreaming && (
        <div className="mx-3 mb-2 px-3 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs shrink-0">
          <div className="flex items-center gap-2 text-zinc-700 dark:text-zinc-300">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-500 dark:text-zinc-400" />
            <span>Working</span>
          </div>
          <button
            onClick={handleCancelStream}
            className="px-2 py-0.5 rounded border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-[11px] font-medium cursor-pointer transition-colors"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Compact Kiro-Style Unified Composer */}
      <div className="px-2.5 pb-2.5 pt-1 shrink-0">
        <div className="rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900 focus-within:border-blue-500 dark:focus-within:border-zinc-600 transition-colors px-2.5 pt-2 pb-1.5">
          {/* Row 1: Single-line auto-growing input + inline send button */}
          <div className="flex items-end gap-1.5">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Ask a question or describe a task..."
              className="flex-1 min-w-0 min-h-[22px] max-h-[120px] overflow-y-auto bg-transparent py-0.5 text-xs leading-snug text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 outline-none resize-none"
            />
            <button
              onClick={() => handleSend()}
              disabled={!input.trim() || isStreaming}
              className="w-6 h-6 shrink-0 rounded-md bg-blue-600 dark:bg-zinc-700 hover:bg-blue-500 dark:hover:bg-zinc-600 disabled:opacity-40 text-white dark:text-zinc-100 flex items-center justify-center cursor-pointer transition-colors"
              title="Send (Enter)"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Row 2: Compact inline context icons, model picker popover, and mode toggles */}
          <div className="flex items-center justify-between gap-1 mt-1.5 text-[11px] select-none">
            <div className="flex items-center gap-0.5 min-w-0">
              {currentSession && (
                <button
                  type="button"
                  onClick={() => setIncludeServerCtx((v) => !v)}
                  className={`p-1 rounded cursor-pointer transition-colors shrink-0 ${
                    includeServerCtx
                      ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20'
                      : 'text-zinc-400 dark:text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-700 dark:hover:text-zinc-300'
                  }`}
                  title={`Server context ${includeServerCtx ? 'attached' : 'off'}: ${currentSession.host}`}
                >
                  <Server className="w-3 h-3" />
                </button>
              )}
              {activeFile && !activeFile.is_dir && (
                <button
                  type="button"
                  onClick={() => setIncludeFileCtx((v) => !v)}
                  className={`p-1 rounded cursor-pointer transition-colors shrink-0 ${
                    includeFileCtx
                      ? 'text-blue-600 dark:text-blue-400 bg-blue-500/10 hover:bg-blue-500/20'
                      : 'text-zinc-400 dark:text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-700 dark:hover:text-zinc-300'
                  }`}
                  title={`File context ${includeFileCtx ? 'attached' : 'off'}: ${activeFile.name}`}
                >
                  <FileCode2 className="w-3 h-3" />
                </button>
              )}

              {/* Compact Model & Provider Picker Popover */}
              <div ref={modelMenuRef} className="relative min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setCustomModelInput('');
                    const nextOpen = !showModelMenu;
                    setShowModelMenu(nextOpen);
                    if (nextOpen && availableModels.length === 0 && !isFetchingModels) {
                      fetchModelsForConfig(config, true);
                    }
                  }}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 cursor-pointer transition-colors max-w-full"
                  title={`${getAIProvider(config.provider).label} / ${config.model || 'Select model'}`}
                >
                  <span className="truncate font-mono text-[10.5px]">{config.model || 'Select model'}</span>
                  <ChevronDown className="w-3 h-3 text-zinc-400 shrink-0" />
                </button>

                {showModelMenu && (
                  <div className="absolute bottom-full left-0 mb-1.5 w-64 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl p-2 z-50 space-y-2 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <select
                        value={config.provider}
                        onChange={(e) => handleProviderChange(e.target.value)}
                        className="flex-1 min-w-0 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded px-1.5 py-1 text-[11px] text-zinc-800 dark:text-zinc-200 outline-none cursor-pointer"
                        title="AI Provider"
                      >
                        {AI_PROVIDERS.map((p) => (
                          <option key={p.id} value={p.id} className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100">
                            {p.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleRefreshModels}
                        disabled={isFetchingModels}
                        className="p-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer shrink-0"
                        title="Refresh available models"
                      >
                        <RefreshCw className={`w-3 h-3 ${isFetchingModels ? 'animate-spin' : ''}`} />
                      </button>
                    </div>

                    <div className="max-h-44 overflow-y-auto space-y-0.5">
                      {isFetchingModels ? (
                        <div className="px-2 py-3 text-center text-[11px] text-zinc-500 flex items-center justify-center gap-1.5">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>Loading models...</span>
                        </div>
                      ) : availableModels.length > 0 ? (
                        availableModels.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              persistConfig(ai.Config.createFrom({ ...config, model: m }));
                              setShowModelMenu(false);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded text-left font-mono text-[11px] cursor-pointer transition-colors ${
                              m === config.model
                                ? 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-medium'
                                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/60 hover:text-zinc-900 dark:hover:text-zinc-200'
                            }`}
                          >
                            <span className="truncate">{m}</span>
                            {m === config.model && <Check className="w-3 h-3 text-emerald-500 shrink-0" />}
                          </button>
                        ))
                      ) : (
                        <div className="px-2 py-2.5 text-[11px] text-zinc-500 break-words leading-relaxed">
                          {modelsError || 'No models loaded yet. Click refresh or enter a custom model ID below.'}
                        </div>
                      )}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = customModelInput.trim();
                        if (!trimmed) return;
                        persistConfig(ai.Config.createFrom({ ...config, model: trimmed }));
                        setCustomModelInput('');
                        setShowModelMenu(false);
                      }}
                      className="flex items-center gap-1 pt-1.5 border-t border-zinc-200 dark:border-zinc-800"
                    >
                      <input
                        type="text"
                        value={customModelInput}
                        onChange={(e) => setCustomModelInput(e.target.value)}
                        placeholder="Custom model ID..."
                        className="flex-1 min-w-0 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 rounded px-2 py-1 text-[11px] font-mono text-zinc-900 dark:text-zinc-200 outline-none focus:border-blue-500"
                      />
                      <button
                        type="submit"
                        disabled={!customModelInput.trim()}
                        className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-[10.5px] font-medium cursor-pointer shrink-0"
                      >
                        Use
                      </button>
                    </form>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              {enableAgentTools && (
                <button
                  type="button"
                  onClick={() => setRequireApproval((v) => !v)}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer transition-colors text-[10.5px] ${
                    requireApproval
                      ? 'text-amber-600 dark:text-amber-400 hover:bg-amber-500/10'
                      : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                  title={
                    requireApproval
                      ? 'Supervised: asks before exec_command / write_remote_file (click for Autopilot)'
                      : 'Autopilot: runs all tools automatically (click for Supervised)'
                  }
                >
                  <ShieldCheck className="w-3 h-3" />
                  <span>{requireApproval ? 'Supervised' : 'Autopilot'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setEnableAgentTools((v) => !v)}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer shrink-0 transition-colors text-[10.5px] ${
                  enableAgentTools
                    ? 'text-purple-600 dark:text-purple-300 hover:bg-purple-500/10'
                    : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
                title={
                  enableAgentTools
                    ? 'Agent Mode: AI can use SSH & SFTP tools (click for Chat only)'
                    : 'Chat Mode: no tool execution (click for Agent mode)'
                }
              >
                <Wrench className="w-3 h-3" />
                <span>{enableAgentTools ? 'Agent' : 'Chat'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
};
