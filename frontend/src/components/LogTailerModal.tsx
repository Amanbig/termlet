import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  X,
  Play,
  Pause,
  Trash2,
  Copy,
  Download,
  Search,
  ArrowDownToLine,
  RotateCw,
  ScrollText,
  AlertCircle,
  Check,
  Regex,
} from 'lucide-react';
import { toast } from 'sonner';
import { StartLogTail, StopLogTail } from '../../wailsjs/go/main/App';
import { EventsOn, EventsOff, ClipboardSetText } from '../../wailsjs/runtime/runtime';
import { Button } from './ui/button';

interface LogTailerModalProps {
  isOpen: boolean;
  onClose: () => void;
  sessionId: string;
  initialPath: string;
}

type LogLevel = 'all' | 'error' | 'warn' | 'info';

const MAX_LOG_LINES = 10000;

function detectLogLevel(line: string): 'error' | 'warn' | 'info' | 'default' {
  if (/\b(ERROR|FATAL|CRITICAL|PANIC|EXCEPTION|ERR|FAIL(?:ED)?)\b/i.test(line)) {
    return 'error';
  }
  if (/\b(WARN(?:ING)?)\b/i.test(line)) {
    return 'warn';
  }
  if (/\b(INFO|DEBUG|TRACE|NOTICE)\b/i.test(line)) {
    return 'info';
  }
  return 'default';
}

export const LogTailerModal: React.FC<LogTailerModalProps> = ({
  isOpen,
  onClose,
  sessionId,
  initialPath,
}) => {
  const [logPath, setLogPath] = useState(initialPath);
  const [pathInput, setPathInput] = useState(initialPath);
  const [initialLinesCount, setInitialLinesCount] = useState<number>(200);
  const [lines, setLines] = useState<string[]>([]);
  const [bufferedLines, setBufferedLines] = useState<string[]>([]);
  const [isPaused, setIsPaused] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [status, setStatus] = useState<'connecting' | 'streaming' | 'stopped' | 'error'>('connecting');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');
  const [useRegex, setUseRegex] = useState(false);
  const [levelFilter, setLevelFilter] = useState<LogLevel>('all');
  const [copied, setCopied] = useState(false);
  const [restartSeq, setRestartSeq] = useState(0);

  const streamIdRef = useRef<string>(`tail-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const partialLineRef = useRef<string>('');
  const isPausedRef = useRef(isPaused);
  isPausedRef.current = isPaused;
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLogPath(initialPath);
    setPathInput(initialPath);
  }, [initialPath]);

  // Start and manage live tail stream
  useEffect(() => {
    if (!isOpen || !sessionId || !logPath.trim()) return;

    const streamId = streamIdRef.current;
    const dataEvent = `logtail:data:${sessionId}:${streamId}`;
    const exitEvent = `logtail:exit:${sessionId}:${streamId}`;

    let cancelled = false;
    partialLineRef.current = '';
    setLines([]);
    setBufferedLines([]);
    setErrorMsg(null);
    setStatus('connecting');

    const unsubData = EventsOn(dataEvent, (chunk: string) => {
      if (cancelled || !chunk) return;
      const combined = partialLineRef.current + chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      const parts = combined.split('\n');
      partialLineRef.current = parts.pop() ?? '';

      if (parts.length === 0) return;

      if (isPausedRef.current) {
        setBufferedLines((prev) => [...prev, ...parts].slice(-MAX_LOG_LINES));
      } else {
        setLines((prev) => [...prev, ...parts].slice(-MAX_LOG_LINES));
      }
      setStatus('streaming');
    });

    const unsubExit = EventsOn(exitEvent, (errStr: string) => {
      if (cancelled) return;
      if (partialLineRef.current) {
        const rem = partialLineRef.current;
        partialLineRef.current = '';
        setLines((prev) => [...prev, rem].slice(-MAX_LOG_LINES));
      }
      if (errStr && !errStr.includes('signal: terminated') && !errStr.includes('EOF')) {
        setStatus('error');
        setErrorMsg(errStr);
      } else {
        setStatus('stopped');
      }
    });

    StartLogTail(sessionId, streamId, logPath.trim(), initialLinesCount)
      .then(() => {
        if (!cancelled) {
          setStatus('streaming');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(String(err));
        }
      });

    return () => {
      cancelled = true;
      unsubData();
      unsubExit();
      EventsOff(dataEvent);
      EventsOff(exitEvent);
      StopLogTail(sessionId, streamId).catch(() => {});
    };
  }, [isOpen, sessionId, logPath, initialLinesCount, restartSeq]);

  // Flush buffered lines on resume
  const handleTogglePause = useCallback(() => {
    setIsPaused((prev) => {
      if (prev && bufferedLines.length > 0) {
        setLines((cur) => [...cur, ...bufferedLines].slice(-MAX_LOG_LINES));
        setBufferedLines([]);
      }
      return !prev;
    });
  }, [bufferedLines]);

  // Auto-scroll to bottom when new lines arrive
  useEffect(() => {
    if (autoScroll && !isPaused && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
  }, [lines, autoScroll, isPaused]);

  const compiledRegex = useMemo(() => {
    if (!filterText.trim() || !useRegex) return null;
    try {
      return new RegExp(filterText, 'i');
    } catch {
      return null;
    }
  }, [filterText, useRegex]);

  const regexInvalid = Boolean(filterText.trim() && useRegex && !compiledRegex);

  const counts = useMemo(() => {
    let error = 0;
    let warn = 0;
    let info = 0;
    for (const line of lines) {
      const lvl = detectLogLevel(line);
      if (lvl === 'error') error++;
      else if (lvl === 'warn') warn++;
      else if (lvl === 'info') info++;
    }
    return { total: lines.length, error, warn, info };
  }, [lines]);

  const filteredLines = useMemo(() => {
    const query = filterText.trim().toLowerCase();
    return lines.filter((line) => {
      if (levelFilter !== 'all') {
        const lvl = detectLogLevel(line);
        if (lvl !== levelFilter) return false;
      }
      if (!query) return true;
      if (useRegex) {
        return compiledRegex ? compiledRegex.test(line) : true;
      }
      return line.toLowerCase().includes(query);
    });
  }, [lines, levelFilter, filterText, useRegex, compiledRegex]);

  const handleCopyLogs = async () => {
    const content = filteredLines.join('\n');
    if (!content) {
      toast.info('No log lines to copy');
      return;
    }
    try {
      await ClipboardSetText(content);
    } catch {
      await navigator.clipboard?.writeText(content).catch(() => {});
    }
    setCopied(true);
    toast.success(`Copied ${filteredLines.length} log line(s)`);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadLogs = () => {
    const content = filteredLines.join('\n');
    if (!content) {
      toast.info('No log lines to download');
      return;
    }
    const baseName = logPath.split('/').pop() || 'remote.log';
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseName.replace(/\.log$/i, '')}-tail.log`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Log file downloaded');
  };

  const handlePathSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pathInput.trim();
    if (!trimmed) return;
    if (trimmed === logPath) {
      setRestartSeq((s) => s + 1);
    } else {
      setLogPath(trimmed);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl h-[82vh] bg-zinc-950 border border-zinc-800 rounded-xl shadow-2xl flex flex-col overflow-hidden text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-2.5 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
              <ScrollText className="w-4 h-4" />
            </div>
            <span className="font-semibold text-sm text-zinc-100 shrink-0">Live Log Tailer</span>

            {/* Status Badge */}
            {status === 'streaming' && !isPaused && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[10px] font-mono font-bold shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                LIVE
              </span>
            )}
            {isPaused && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[10px] font-mono font-bold shrink-0">
                PAUSED {bufferedLines.length > 0 ? `(+${bufferedLines.length})` : ''}
              </span>
            )}
            {status === 'connecting' && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400 border border-blue-500/30 text-[10px] font-mono shrink-0">
                CONNECTING...
              </span>
            )}
            {(status === 'stopped' || status === 'error') && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400 border border-zinc-700 text-[10px] font-mono shrink-0">
                {status.toUpperCase()}
              </span>
            )}
          </div>

          {/* Path Form + Initial Lines + Close */}
          <form onSubmit={handlePathSubmit} className="flex items-center gap-1.5 flex-1 max-w-xl">
            <input
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder="/var/log/syslog"
              className="flex-1 bg-zinc-950 border border-zinc-800 focus:border-blue-500 rounded-md px-2.5 py-1 text-xs font-mono text-zinc-200 outline-none"
            />
            <select
              value={initialLinesCount}
              onChange={(e) => setInitialLinesCount(Number(e.target.value))}
              className="bg-zinc-950 border border-zinc-800 rounded-md px-2 py-1 text-xs font-mono text-zinc-300 outline-none cursor-pointer"
              title="Initial tail lines"
            >
              <option value={100}>100 lines</option>
              <option value={200}>200 lines</option>
              <option value={500}>500 lines</option>
              <option value={1000}>1000 lines</option>
            </select>
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              className="h-7 px-2.5 text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-100 cursor-pointer"
              title="Restart tail stream"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </Button>
          </form>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer shrink-0"
            title="Close Log Tailer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter & Controls Toolbar */}
        <div className="px-4 py-2 bg-zinc-900/60 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
          {/* Left: Filter Input + Level Pills */}
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 pointer-events-none" />
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder={useRegex ? 'Filter regex...' : 'Filter logs...'}
                className={`bg-zinc-950 border rounded-md pl-8 pr-7 py-1 text-xs font-mono text-zinc-200 outline-none w-56 ${
                  regexInvalid ? 'border-rose-500' : 'border-zinc-800 focus:border-blue-500'
                }`}
              />
              <button
                type="button"
                onClick={() => setUseRegex((v) => !v)}
                className={`absolute right-1.5 p-0.5 rounded transition-colors cursor-pointer ${
                  useRegex ? 'bg-blue-500/20 text-blue-400' : 'text-zinc-500 hover:text-zinc-300'
                }`}
                title="Toggle Regular Expression"
              >
                <Regex className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1 bg-zinc-950 p-0.5 rounded-md border border-zinc-800">
              {(
                [
                  { id: 'all', label: `All (${counts.total})`, activeCls: 'bg-zinc-800 text-zinc-100' },
                  { id: 'error', label: `ERR (${counts.error})`, activeCls: 'bg-rose-500/20 text-rose-300' },
                  { id: 'warn', label: `WARN (${counts.warn})`, activeCls: 'bg-amber-500/20 text-amber-300' },
                  { id: 'info', label: `INFO (${counts.info})`, activeCls: 'bg-blue-500/20 text-blue-300' },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  onClick={() => setLevelFilter(pill.id)}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors cursor-pointer ${
                    levelFilter === pill.id
                      ? pill.activeCls
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {/* Right: Stream Actions */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={handleTogglePause}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs transition-colors cursor-pointer ${
                isPaused
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-300 hover:bg-amber-500/25'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
              }`}
              title={isPaused ? 'Resume live stream' : 'Pause live stream'}
            >
              {isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
              <span>{isPaused ? 'Resume' : 'Pause'}</span>
            </button>

            <button
              onClick={() => setAutoScroll((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs transition-colors cursor-pointer ${
                autoScroll
                  ? 'bg-blue-500/15 border-blue-500/30 text-blue-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
              title="Toggle auto-scroll to latest lines"
            >
              <ArrowDownToLine className="w-3 h-3" />
              <span>Follow</span>
            </button>

            <button
              onClick={handleCopyLogs}
              className="p-1.5 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-300 hover:bg-zinc-800 transition-colors cursor-pointer"
              title="Copy visible log lines"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>

            <button
              onClick={handleDownloadLogs}
              className="p-1.5 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-300 hover:bg-zinc-800 transition-colors cursor-pointer"
              title="Download visible logs as .log"
            >
              <Download className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => {
                setLines([]);
                setBufferedLines([]);
              }}
              className="p-1.5 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-rose-300 hover:bg-zinc-800 transition-colors cursor-pointer"
              title="Clear log buffer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Error Banner */}
        {errorMsg && (
          <div className="px-4 py-2 bg-rose-500/10 border-b border-rose-500/20 text-rose-300 text-xs font-mono flex items-center gap-2 shrink-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">{errorMsg}</span>
          </div>
        )}

        {/* Log Output Viewport */}
        <div
          ref={scrollContainerRef}
          className="flex-1 min-h-0 overflow-y-auto bg-[#0b0b0e] font-mono text-[12px] leading-relaxed p-3 select-text"
        >
          {filteredLines.length === 0 ? (
            <div className="h-full flex items-center justify-center text-zinc-500 text-xs">
              {lines.length === 0
                ? status === 'connecting'
                  ? `Starting tail -n ${initialLinesCount} -F ${logPath}...`
                  : 'Waiting for log entries...'
                : 'No log lines match the current filter.'}
            </div>
          ) : (
            filteredLines.map((line, idx) => {
              const lvl = detectLogLevel(line);
              const rowClass =
                lvl === 'error'
                  ? 'text-rose-300 bg-rose-500/[0.06]'
                  : lvl === 'warn'
                  ? 'text-amber-300 bg-amber-500/[0.04]'
                  : lvl === 'info'
                  ? 'text-sky-200/90'
                  : 'text-zinc-300';

              return (
                <div
                  key={idx}
                  className={`flex items-start gap-3 px-2 py-0.5 rounded-xs hover:bg-white/[0.03] whitespace-pre-wrap break-all ${rowClass}`}
                >
                  <span className="text-zinc-600 select-none text-right w-10 shrink-0 text-[11px]">
                    {idx + 1}
                  </span>
                  <span className="flex-1 min-w-0">{line}</span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
