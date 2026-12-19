import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Profile, SessionSummary, RemoteFile } from './types/remote';
import {
  ListProfiles,
  ListActiveSessions,
  Disconnect,
  DeleteProfile,
  Connect,
  Reconnect,
  CheckForUpdates,
  GetAppVersion,
  GetInitialProfileID,
  OpenNewWindow,
  ListSnippets,
  SaveSnippet,
  DeleteSnippet,
  ResetDefaultSnippets,
  SendTerminalInput,
} from '../wailsjs/go/main/App';
import { EventsOn } from '../wailsjs/runtime/runtime';
import { updater, models } from '../wailsjs/go/models';
import { ActivityBar, ActivityView } from './components/ActivityBar';
import { ConnectionSidebar } from './components/ConnectionSidebar';
import { RemoteFileTree } from './components/RemoteFileTree';
import { EditorTabs } from './components/EditorTabs';
import { CodeEditor } from './components/CodeEditor';
import { ConnectDialog } from './components/ConnectDialog';
import { SettingsView } from './components/SettingsView';
import { ReleaseNotesView } from './components/ReleaseNotesView';
import { KnownHostsView } from './components/KnownHostsView';
import { SSHKeysView } from './components/SSHKeysView';
import { SSHKeyModal } from './components/SSHKeyModal';
import { PortForwardView } from './components/PortForwardView';
import { DiagnosticsView } from './components/DiagnosticsView';
import { WelcomeScreen } from './components/WelcomeScreen';
import { TitleBar } from './components/TitleBar';
import { QuickOpenModal } from './components/QuickOpenModal';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { ImportSSHConfigModal } from './components/ImportSSHConfigModal';
import { ReconnectBanner, DroppedSessionInfo } from './components/ReconnectBanner';
import { TransferDrawer } from './components/TransferDrawer';
import { RemoteTerminalDrawer } from './components/RemoteTerminalDrawer';
import { AISidepanel } from './components/AISidepanel';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useRemoteFiles } from './hooks/useRemoteFiles';
import { useSettings } from './hooks/useSettings';
import { useConfirm } from './context/ConfirmContext';
import { Toaster } from './components/ui/sonner';
import { toast } from 'sonner';
import { Power, Sparkles, X, Radio, ArrowUpDown, ShieldCheck, KeyRound, Terminal, ScrollText } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './components/ui/dropdown-menu';

const SETTINGS_TAB_PATH = 'termlet://settings';
const RELEASE_NOTES_TAB_PATH = 'termlet://release-notes';
const KNOWN_HOSTS_TAB_PATH = 'termlet://known-hosts';
const SSH_KEYS_TAB_PATH = 'termlet://ssh-keys';

export function App() {
  const confirm = useConfirm();
  const { settings, updateSettings, resetSettings } = useSettings();
  const isAISidebarMode = settings.aiDisplayMode === 'sidebar';

  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeSessions, setActiveSessions] = useState<SessionSummary[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [activeActivityView, setActiveActivityView] = useState<ActivityView>(() =>
    isAISidebarMode ? 'ai' : 'connections'
  );
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => isAISidebarMode);
  const DEFAULT_SIDEBAR_WIDTH = 270;
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('termlet_sidebar_width');
      if (saved) {
        const val = parseInt(saved, 10);
        if (!isNaN(val) && val >= 180 && val <= 800) return val;
      }
    } catch {}
    return DEFAULT_SIDEBAR_WIDTH;
  });
  const [isSidebarDragging, setIsSidebarDragging] = useState(false);
  const isSidebarDraggingRef = useRef(false);
  const sidebarRef = useRef<HTMLDivElement>(null);

  const [connectDialogOpen, setConnectDialogOpen] = useState(false);
  const [pendingHostKeyPrompt, setPendingHostKeyPrompt] = useState<models.HostKeyPrompt | null>(null);
  const [quickOpenOpen, setQuickOpenOpen] = useState(false);
  const [importSSHConfigOpen, setImportSSHConfigOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<Profile | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isReleaseNotesOpen, setIsReleaseNotesOpen] = useState(false);
  const [isKnownHostsOpen, setIsKnownHostsOpen] = useState(false);
  const [isSSHKeyModalOpen, setIsSSHKeyModalOpen] = useState(false);
  const [isSSHKeysOpen, setIsSSHKeysOpen] = useState(false);

  const [updateInfo, setUpdateInfo] = useState<updater.UpdateInfo | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [showUpdateToast, setShowUpdateToast] = useState(false);
  const [appVersion, setAppVersion] = useState('0.12.0');
  const [activePortsCount, setActivePortsCount] = useState<number>(0);
  const [droppedSession, setDroppedSession] = useState<DroppedSessionInfo | null>(null);
  const [transferDrawerOpen, setTransferDrawerOpen] = useState(false);
  const [activeTransfersCount, setActiveTransfersCount] = useState<number>(0);
  const [terminalDrawerOpen, setTerminalDrawerOpen] = useState(false);
  const [fileTreeRefreshTrigger, setFileTreeRefreshTrigger] = useState(0);
  const [snippets, setSnippets] = useState<models.Snippet[]>([]);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [aiPanelOpen, setAiPanelOpen] = useState<boolean>(() => !isAISidebarMode);
  const [activeTerminalTabId, setActiveTerminalTabId] = useState<string>('term-1');

  const handleTerminalCommandExecuted = useCallback(() => {
    setFileTreeRefreshTrigger((prev) => prev + 1);
  }, []);
  const initialProfileHandledRef = useRef(false);
  const connectingProfilesRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    GetAppVersion()
      .then((v) => {
        if (v) {
          setAppVersion(v);
          const cleanCurrent = v.replace(/^v/, '');
          const lastSeen = localStorage.getItem('termlet_last_seen_version');
          if (lastSeen) {
            const cleanLastSeen = lastSeen.replace(/^v/, '');
            // If the version has updated, open the Release Notes tab once (like VS Code!)
            if (cleanCurrent !== cleanLastSeen) {
              setIsReleaseNotesOpen(true);
              setActiveFilePath(RELEASE_NOTES_TAB_PATH);
              localStorage.setItem('termlet_last_seen_version', cleanCurrent);
            }
          } else {
            // First install: store current version so subsequent updates trigger the tab
            localStorage.setItem('termlet_last_seen_version', cleanCurrent);
          }
        }
      })
      .catch(() => {});
  }, []);

  const handleCheckForUpdates = useCallback(async () => {
    setIsCheckingUpdate(true);
    try {
      const res = await CheckForUpdates();
      if (res) {
        setUpdateInfo(res);
        if (res.currentVersion || res.current_version) {
          setAppVersion(res.currentVersion || res.current_version || '0.6.0');
        }
        if (res.available) {
          setShowUpdateToast(true);
        }
      }
    } catch (err: any) {
      console.warn('Update check failed:', err);
    } finally {
      setIsCheckingUpdate(false);
    }
  }, []);

  // Background check for updates 3 seconds after app launch
  useEffect(() => {
    const timer = setTimeout(() => {
      handleCheckForUpdates();
    }, 3000);
    return () => clearTimeout(timer);
  }, [handleCheckForUpdates]);

  const {
    openFiles,
    activeFile,
    activeFilePath,
    isSaving,
    setActiveFilePath,
    openRemoteFile,
    updateFileContent,
    saveCurrentFile,
    closeFile,
    closeAllFiles,
    closeOtherFiles,
    closeSavedFiles,
  } = useRemoteFiles();

  const currentSession = activeSessions.find((s) => s.id === currentSessionId) || null;

  // Keep AI panel/sidebar state consistent when switching AI layout mode in Settings
  useEffect(() => {
    if (isAISidebarMode) {
      setAiPanelOpen(false);
    } else if (activeActivityView === 'ai') {
      setActiveActivityView(currentSessionId ? 'explorer' : 'connections');
    }
  }, [isAISidebarMode, activeActivityView, currentSessionId]);

  const handleRunCommandInTerminal = useCallback(
    (cmd: string) => {
      if (!currentSession) {
        toast.info('Connect to a remote server to run commands');
        return;
      }
      if (!terminalDrawerOpen) {
        setTerminalDrawerOpen(true);
      }
      const cleanCmd = cmd.trim();
      if (!cleanCmd) return;
      setTimeout(() => {
        SendTerminalInput(currentSession.id, activeTerminalTabId || 'term-1', cleanCmd + '\n').catch((err) => {
          toast.error(`Failed to send command: ${err}`);
        });
      }, terminalDrawerOpen ? 20 : 250);
    },
    [currentSession, terminalDrawerOpen, activeTerminalTabId]
  );

  const handleOpenNewWindow = useCallback(async (profileId = '') => {
    try {
      await OpenNewWindow(profileId);
    } catch (err: any) {
      toast.error(`Failed to open new window: ${err?.message || err}`);
    }
  }, []);

  // Global Shortcut: Ctrl+P / Cmd+P for Quick Open and Ctrl+` for Remote Terminal, Ctrl+Shift+N for New Window
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        handleOpenNewWindow('');
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p' && !e.shiftKey) {
        e.preventDefault();
        if (currentSessionId) {
          setQuickOpenOpen((prev) => !prev);
        } else {
          toast.info('Connect to a remote server to quick open files');
        }
      }

      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        if (isAISidebarMode) {
          if (activeActivityView === 'ai') {
            setSidebarOpen(!sidebarOpen);
          } else {
            setActiveActivityView('ai');
            setSidebarOpen(true);
          }
        } else {
          setAiPanelOpen((prev) => !prev);
        }
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !e.shiftKey) {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }

      if ((e.ctrlKey || e.metaKey) && (e.key === '`' || e.key === '~')) {
        e.preventDefault();
        if (currentSessionId) {
          setTerminalDrawerOpen((prev) => !prev);
        } else {
          toast.info('Connect to a remote server to open terminal');
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentSessionId, isAISidebarMode, activeActivityView, sidebarOpen]);

  const refreshProfiles = useCallback(async () => {
    try {
      const list = await ListProfiles();
      setProfiles(list || []);
    } catch (err: any) {
      console.error('Failed to load profiles:', err);
    }
  }, []);

  const refreshSessions = useCallback(async () => {
    try {
      const list = await ListActiveSessions();
      setActiveSessions(list || []);
      // If current session is no longer active, select first available or null
      if (currentSessionId && !list.some((s) => s.id === currentSessionId)) {
        setCurrentSessionId(list.length > 0 ? list[0].id : null);
      } else if (!currentSessionId && list.length > 0) {
        setCurrentSessionId(list[0].id);
      }
    } catch (err: any) {
      console.error('Failed to load sessions:', err);
    }
  }, [currentSessionId]);

  useEffect(() => {
    refreshProfiles();
    refreshSessions();
  }, [refreshProfiles, refreshSessions]);

  const refreshSnippets = useCallback(async () => {
    try {
      const list = await ListSnippets();
      setSnippets(list || []);
    } catch (err: any) {
      console.error('Failed to load snippets:', err);
    }
  }, []);

  useEffect(() => {
    refreshSnippets();
  }, [refreshSnippets]);

  const handleSaveSnippet = useCallback(
    async (snippet: models.Snippet) => {
      await SaveSnippet(snippet);
      await refreshSnippets();
    },
    [refreshSnippets]
  );

  const handleDeleteSnippet = useCallback(
    async (id: string) => {
      await DeleteSnippet(id);
      await refreshSnippets();
    },
    [refreshSnippets]
  );

  const handleResetDefaultSnippets = useCallback(async () => {
    await ResetDefaultSnippets();
    await refreshSnippets();
  }, [refreshSnippets]);

  const handleExecuteSnippet = useCallback(
    (snippet: models.Snippet) => {
      if (currentSessionId) {
        setTerminalDrawerOpen(true);
        const tabId = activeTerminalTabId || 'term-1';
        SendTerminalInput(currentSessionId, tabId, snippet.command + '\n')
          .then(() => {
            toast.success(`Executed "${snippet.title}"`);
          })
          .catch((err: any) => {
            toast.error(`Failed to send command to terminal: ${err?.message || err}`);
          });
      } else {
        navigator.clipboard.writeText(snippet.command);
        toast.info(
          `Copied "${snippet.title}" to clipboard. Connect to an SSH session to execute directly.`
        );
      }
    },
    [currentSessionId, activeTerminalTabId]
  );

  // Check if window was launched targeting a specific profile via CLI flag (run once on mount)
  useEffect(() => {
    if (initialProfileHandledRef.current) return;
    initialProfileHandledRef.current = true;

    GetInitialProfileID().then(async (initId) => {
      if (initId) {
        try {
          const profileList = await ListProfiles();
          const target = profileList?.find((p) => p.id === initId);
          if (target) {
            handleConnectProfile(target);
          } else {
            console.warn(`Initial profile with ID "${initId}" not found.`);
          }
        } catch (e: any) {
          console.error('Failed to auto-connect to initial profile:', e);
          toast.error('Failed to load connection profile for this window');
        }
      }
    }).catch((err) => {
      console.error('Failed to get initial profile ID:', err);
    });
  }, []);

  const handleConnected = (sessionId: string) => {
    refreshSessions();
    setCurrentSessionId(sessionId);
    setActiveActivityView('explorer');
    setSidebarOpen(true);
  };

  const handleConnectProfile = async (profile: Profile) => {
    if (connectingProfilesRef.current.has(profile.id)) {
      return;
    }
    connectingProfilesRef.current.add(profile.id);

    try {
      // Query latest sessions from backend to avoid any stale state
      const currentSessions = (await ListActiveSessions().catch(() => null)) || activeSessions;

      // If multi-window setting is enabled and another session is already connected:
      if (settings.openNewWindowForMultipleConnections && currentSessions.length > 0) {
        const existing = currentSessions.find((s) => s.profile_id === profile.id);
        if (existing) {
          setActiveSessions(currentSessions);
          setCurrentSessionId(existing.id);
          setActiveActivityView('explorer');
          setSidebarOpen(true);
          return;
        }
        toast.info(`Opening ${profile.name} in a new window...`);
        handleOpenNewWindow(profile.id);
        return;
      }

      // Check if session already active for this profile
      const existing = currentSessions.find((s) => s.profile_id === profile.id);
      if (existing) {
        setActiveSessions(currentSessions);
        setCurrentSessionId(existing.id);
        setActiveActivityView('explorer');
        setSidebarOpen(true);
        return;
      }

      // Try auto-connecting with saved secret or open dialog
      try {
        const resp = await Connect(profile, '', false);
        if (resp.host_key_prompt) {
          setEditingProfile(profile);
          setPendingHostKeyPrompt(resp.host_key_prompt);
          setConnectDialogOpen(true);
          return;
        }

        if (resp.success && resp.session) {
          toast.success(`Connected to ${profile.name}`);
          await refreshSessions();
          setCurrentSessionId(resp.session.id);
          setActiveActivityView('explorer');
          setSidebarOpen(true);
        } else {
          const err = resp.error || '';
          const isCredRequired =
            err.includes('password is required') ||
            err.includes('passphrase') ||
            err.includes('no valid authentication method');

          if (!isCredRequired && err) {
            toast.error(`Connection failed: ${err}`);
          }

          setEditingProfile(profile);
          setPendingHostKeyPrompt(null);
          setConnectDialogOpen(true);
        }
      } catch (err: any) {
        toast.error(`Connection error: ${err?.message || err}`);
        setEditingProfile(profile);
        setPendingHostKeyPrompt(null);
        setConnectDialogOpen(true);
      }
    } finally {
      connectingProfilesRef.current.delete(profile.id);
    }
  };

  const handleDisconnect = async (sessionId: string) => {
    // Immediately clear currentSessionId & dropped state so the UI is never stuck or trapped
    if (currentSessionId === sessionId) {
      setCurrentSessionId(null);
    }
    if (droppedSession && droppedSession.sessionId === sessionId) {
      setDroppedSession(null);
    }

    try {
      await Disconnect(sessionId);
      toast.info('Closed remote connection');
    } catch (err: any) {
      console.warn('Disconnect completed with cleanup notice:', err);
      toast.info('Closed remote connection');
    } finally {
      await refreshSessions();
    }
  };

  const handleReconnectSession = useCallback(
    async (sessionId: string) => {
      setDroppedSession((prev) => (prev ? { ...prev, isReconnecting: true } : null));
      try {
        const resp = await Reconnect(sessionId);
        if (resp.success && resp.session) {
          toast.success(`Reconnected to ${resp.session.profile_name || resp.session.host}`);
          setDroppedSession(null);
          await refreshSessions();
          return true;
        } else {
          const errText = resp.error || 'Failed to reconnect';
          setDroppedSession((prev) => {
            if (!prev) return null;
            const nextAttempt = prev.attempt + 1;
            const failedPermanently = nextAttempt > prev.maxAttempts;
            const delays = [3, 5, 8, 12, 15];
            const nextSec = delays[Math.min(nextAttempt - 1, delays.length - 1)];
            return {
              ...prev,
              attempt: nextAttempt,
              secondsRemaining: nextSec,
              isReconnecting: false,
              failedPermanently,
              error: errText,
            };
          });
          return false;
        }
      } catch (err: any) {
        setDroppedSession((prev) => {
          if (!prev) return null;
          const nextAttempt = prev.attempt + 1;
          const failedPermanently = nextAttempt > prev.maxAttempts;
          return {
            ...prev,
            attempt: nextAttempt,
            secondsRemaining: 5,
            isReconnecting: false,
            failedPermanently,
            error: err?.message || String(err),
          };
        });
        return false;
      }
    },
    [refreshSessions]
  );

  // Auto-reconnect countdown timer
  useEffect(() => {
    if (!droppedSession || droppedSession.isReconnecting || droppedSession.failedPermanently) {
      return;
    }

    const timer = setInterval(() => {
      setDroppedSession((prev) => {
        if (!prev || prev.isReconnecting || prev.failedPermanently) {
          return prev;
        }
        if (prev.secondsRemaining <= 1) {
          // Trigger reconnect attempt
          handleReconnectSession(prev.sessionId);
          return { ...prev, secondsRemaining: 0, isReconnecting: true };
        }
        return { ...prev, secondsRemaining: prev.secondsRemaining - 1 };
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [droppedSession, handleReconnectSession]);

  // Listen for dropped connections reported by Go keep-alive
  useEffect(() => {
    const unsub = EventsOn('session:dropped', (data: any) => {
      refreshSessions();
      if (!data || !data.sessionId) return;

      const matchedProfile = profiles.find((p) => p.id === data.profileId);
      const shouldAutoReconnect = matchedProfile?.auto_reconnect ?? true;

      setDroppedSession({
        sessionId: data.sessionId,
        profileId: data.profileId,
        profileName: data.profileName || '',
        host: data.host || '',
        port: data.port || 22,
        error: data.error || 'Connection dropped',
        attempt: 1,
        maxAttempts: 5,
        secondsRemaining: 3,
        isReconnecting: false,
        failedPermanently: !shouldAutoReconnect,
      });

      toast.error(`Connection dropped: ${data.profileName || data.host}`);
    });

    return () => {
      unsub();
    };
  }, [profiles, refreshSessions]);

  const handleDeleteProfile = async (id: string) => {
    const ok = await confirm({
      title: 'Delete Connection Profile',
      description: 'Are you sure you want to delete this connection profile? Saved host details and credentials will be removed.',
      confirmText: 'Delete',
      variant: 'destructive',
    });
    if (!ok) return;

    try {
      await DeleteProfile(id);
      toast.success('Profile deleted');
      refreshProfiles();
    } catch (err: any) {
      toast.error(`Failed to delete profile: ${err?.message || err}`);
    }
  };

  const handleOpenFile = (sessionId: string, file: RemoteFile) => {
    openRemoteFile(sessionId, file);
  };

  const handleToggleActivityView = (view: ActivityView) => {
    if (activeActivityView === view) {
      setSidebarOpen(!sidebarOpen);
    } else {
      setActiveActivityView(view);
      setSidebarOpen(true);
    }
  };

  const handleSidebarMouseDownResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isSidebarDraggingRef.current = true;
    setIsSidebarDragging(true);

    const startX = e.clientX;
    const startWidth = sidebarRef.current ? sidebarRef.current.clientWidth : sidebarWidth;

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!isSidebarDraggingRef.current) return;
      const deltaX = moveEvent.clientX - startX;
      const maxAllowed = Math.min(800, Math.max(300, window.innerWidth * 0.6));
      const minAllowed = 180;
      const newW = Math.max(minAllowed, Math.min(startWidth + deltaX, maxAllowed));
      setSidebarWidth(newW);
    };

    const handleMouseUp = (upEvent: MouseEvent) => {
      isSidebarDraggingRef.current = false;
      setIsSidebarDragging(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';

      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);

      const deltaX = upEvent.clientX - startX;
      const maxAllowed = Math.min(800, Math.max(300, window.innerWidth * 0.6));
      const minAllowed = 180;
      const finalW = Math.max(minAllowed, Math.min(startWidth + deltaX, maxAllowed));
      setSidebarWidth(finalW);
      try {
        localStorage.setItem('termlet_sidebar_width', finalW.toString());
      } catch {}
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  }, [sidebarWidth]);

  const handleSidebarDoubleClick = useCallback(() => {
    setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
    try {
      localStorage.setItem('termlet_sidebar_width', DEFAULT_SIDEBAR_WIDTH.toString());
    } catch {}
  }, []);

  const handleOpenSettingsTab = () => {
    setIsSettingsOpen(true);
    setActiveFilePath(SETTINGS_TAB_PATH);
  };

  const handleCloseSettingsTab = () => {
    setIsSettingsOpen(false);
    if (activeFilePath === SETTINGS_TAB_PATH) {
      if (isKnownHostsOpen) {
        setActiveFilePath(KNOWN_HOSTS_TAB_PATH);
      } else if (isReleaseNotesOpen) {
        setActiveFilePath(RELEASE_NOTES_TAB_PATH);
      } else {
        const nextFile = openFiles.length > 0 ? openFiles[openFiles.length - 1] : null;
        setActiveFilePath(nextFile ? nextFile.path : null);
      }
    }
  };

  const handleOpenReleaseNotesTab = () => {
    setIsReleaseNotesOpen(true);
    setActiveFilePath(RELEASE_NOTES_TAB_PATH);
  };

  const handleCloseReleaseNotesTab = () => {
    setIsReleaseNotesOpen(false);
    if (activeFilePath === RELEASE_NOTES_TAB_PATH) {
      if (isKnownHostsOpen) {
        setActiveFilePath(KNOWN_HOSTS_TAB_PATH);
      } else if (isSettingsOpen) {
        setActiveFilePath(SETTINGS_TAB_PATH);
      } else {
        const nextFile = openFiles.length > 0 ? openFiles[openFiles.length - 1] : null;
        setActiveFilePath(nextFile ? nextFile.path : null);
      }
    }
  };

  const handleOpenKnownHostsTab = () => {
    setIsKnownHostsOpen(true);
    setActiveFilePath(KNOWN_HOSTS_TAB_PATH);
  };

  const handleCloseKnownHostsTab = () => {
    setIsKnownHostsOpen(false);
    if (activeFilePath === KNOWN_HOSTS_TAB_PATH) {
      if (isSSHKeysOpen) {
        setActiveFilePath(SSH_KEYS_TAB_PATH);
      } else if (isSettingsOpen) {
        setActiveFilePath(SETTINGS_TAB_PATH);
      } else if (isReleaseNotesOpen) {
        setActiveFilePath(RELEASE_NOTES_TAB_PATH);
      } else {
        const nextFile = openFiles.length > 0 ? openFiles[openFiles.length - 1] : null;
        setActiveFilePath(nextFile ? nextFile.path : null);
      }
    }
  };

  const handleOpenSSHKeysTab = () => {
    setIsSSHKeysOpen(true);
    setActiveFilePath(SSH_KEYS_TAB_PATH);
  };

  const handleCloseSSHKeysTab = () => {
    setIsSSHKeysOpen(false);
    if (activeFilePath === SSH_KEYS_TAB_PATH) {
      if (isKnownHostsOpen) {
        setActiveFilePath(KNOWN_HOSTS_TAB_PATH);
      } else if (isSettingsOpen) {
        setActiveFilePath(SETTINGS_TAB_PATH);
      } else if (isReleaseNotesOpen) {
        setActiveFilePath(RELEASE_NOTES_TAB_PATH);
      } else {
        const nextFile = openFiles.length > 0 ? openFiles[openFiles.length - 1] : null;
        setActiveFilePath(nextFile ? nextFile.path : null);
      }
    }
  };

  const isSettingsActive = isSettingsOpen && activeFilePath === SETTINGS_TAB_PATH;
  const isReleaseNotesActive = isReleaseNotesOpen && activeFilePath === RELEASE_NOTES_TAB_PATH;
  const isKnownHostsActive = isKnownHostsOpen && activeFilePath === KNOWN_HOSTS_TAB_PATH;
  const isSSHKeysActive = isSSHKeysOpen && activeFilePath === SSH_KEYS_TAB_PATH;
  const showWelcome =
    !currentSessionId &&
    openFiles.length === 0 &&
    !isSettingsOpen &&
    !isReleaseNotesOpen &&
    !isKnownHostsOpen &&
    !isSSHKeysOpen;

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-sans antialiased">
      {/* Custom Frameless Window Title Bar */}
      <TitleBar
        currentSession={currentSession}
        activeFilePath={activeFilePath}
        isSettingsOpen={isSettingsOpen}
        onOpenSettings={handleOpenSettingsTab}
        onNewConnection={() => {
          setEditingProfile(null);
          setConnectDialogOpen(true);
        }}
        onOpenProfiles={() => {
          setActiveActivityView('connections');
          setSidebarOpen(true);
        }}
        onQuickOpen={() => setQuickOpenOpen(true)}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onNewWindow={() => handleOpenNewWindow('')}
        isAIPanelOpen={isAISidebarMode ? false : aiPanelOpen}
        onToggleAIPanel={isAISidebarMode ? undefined : () => setAiPanelOpen((prev) => !prev)}
      />

      {/* Reconnect Banner if active session is dropped */}
      {droppedSession && droppedSession.sessionId === currentSessionId && (
        <ReconnectBanner
          info={droppedSession}
          onReconnectNow={() => handleReconnectSession(droppedSession.sessionId)}
          onCancel={() => setDroppedSession(null)}
        />
      )}

      {/* Main Body Area */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* 1. VS Code Style Activity Bar (Slim left strip) */}
        <ActivityBar
          activeView={activeActivityView}
          onSelectView={handleToggleActivityView}
          onNewConnection={() => {
            setEditingProfile(null);
            setConnectDialogOpen(true);
          }}
          onOpenSettings={handleOpenSettingsTab}
          hasActiveSession={!!currentSessionId}
          activePortsCount={activePortsCount}
          showAISidebarIcon={isAISidebarMode}
        />

        {/* 2. Primary Side Panel (Collapsible: Explorer, Connections, or Ports) */}
        {sidebarOpen && (
          <div
            ref={sidebarRef}
            style={{
              width: `${sidebarWidth}px`,
              transition: isSidebarDragging ? 'none' : 'width 150ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
            className="h-full flex flex-col shrink-0 bg-zinc-50 dark:bg-zinc-950/70 border-r border-zinc-200 dark:border-zinc-800/80 relative"
          >
            {/* Draggable Vertical Resize Handle (VS Code style) */}
            <div
              onMouseDown={handleSidebarMouseDownResize}
              onDoubleClick={handleSidebarDoubleClick}
              className="absolute -right-1.5 top-0 bottom-0 w-3 cursor-col-resize z-40 group flex items-center justify-center select-none"
              title="Drag to resize, double-click to reset width"
            >
              <div
                className={`w-0.5 h-full transition-colors ${
                  isSidebarDragging
                    ? 'bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.8)]'
                    : 'bg-transparent group-hover:bg-blue-500/70'
                }`}
              />
            </div>

            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <ErrorBoundary fallbackTitle="Failed to load side panel">
                <div className={activeActivityView === 'explorer' ? 'h-full flex flex-col' : 'hidden'}>
                  <RemoteFileTree
                    sessionId={currentSessionId}
                    sessionSummary={currentSession}
                    startDirectory={currentSession?.start_directory || '.'}
                    onOpenFile={handleOpenFile}
                    activeFilePath={activeFilePath}
                    onDisconnect={handleDisconnect}
                    onOpenProfiles={() => setActiveActivityView('connections')}
                    refreshTrigger={fileTreeRefreshTrigger}
                  />
                </div>

                <div className={activeActivityView === 'ports' ? 'h-full flex flex-col' : 'hidden'}>
                  <PortForwardView
                    sessionId={currentSessionId}
                    activeSession={currentSession}
                    onOpenConnectDialog={() => {
                      setEditingProfile(null);
                      setConnectDialogOpen(true);
                    }}
                    onTunnelsChange={setActivePortsCount}
                  />
                </div>

                <div className={activeActivityView === 'diagnostics' ? 'h-full flex flex-col' : 'hidden'}>
                  <DiagnosticsView
                    sessionId={currentSessionId}
                    activeSession={currentSession}
                    onOpenConnectDialog={() => {
                      setEditingProfile(null);
                      setConnectDialogOpen(true);
                    }}
                  />
                </div>

                <div className={activeActivityView === 'connections' ? 'h-full flex flex-col' : 'hidden'}>
                  <ConnectionSidebar
                    profiles={profiles}
                    activeSessions={activeSessions}
                    currentSessionId={currentSessionId}
                    onSelectSession={(sid) => {
                      setCurrentSessionId(sid);
                      setActiveActivityView('explorer');
                    }}
                    onNewConnection={() => {
                      setEditingProfile(null);
                      setConnectDialogOpen(true);
                    }}
                    onEditProfile={(profile) => {
                      setEditingProfile(profile);
                      setConnectDialogOpen(true);
                    }}
                    onDeleteProfile={handleDeleteProfile}
                    onConnectProfile={handleConnectProfile}
                    onDisconnectSession={handleDisconnect}
                    onReconnectSession={handleReconnectSession}
                    onImportSSHConfig={() => setImportSSHConfigOpen(true)}
                    onOpenInNewWindow={(id) => handleOpenNewWindow(id)}
                  />
                </div>

                {isAISidebarMode && (
                  <div className={activeActivityView === 'ai' ? 'h-full flex flex-col' : 'hidden'}>
                    <AISidepanel
                      variant="sidebar"
                      isOpen={sidebarOpen && activeActivityView === 'ai'}
                      onClose={() => setSidebarOpen(false)}
                      currentSession={currentSession}
                      activeFile={activeFile}
                      onRunCommandInTerminal={handleRunCommandInTerminal}
                      onOpenMCPSettings={handleOpenSettingsTab}
                    />
                  </div>
                )}
              </ErrorBoundary>
            </div>
          </div>
        )}

        {/* 3. Main Center Area: Welcome Screen, Settings Tab, or Code Workspace */}
        <div className="flex-1 flex flex-col h-full min-w-0 bg-zinc-50 dark:bg-zinc-950 overflow-hidden relative">
          <ErrorBoundary fallbackTitle="An unexpected view error occurred">
            {showWelcome ? (
              <WelcomeScreen
                profiles={profiles}
                onOpenProfile={handleConnectProfile}
                onNewConnection={() => {
                  setEditingProfile(null);
                  setConnectDialogOpen(true);
                }}
                onEditProfile={(profile) => {
                  setEditingProfile(profile);
                  setConnectDialogOpen(true);
                }}
                onDeleteProfile={handleDeleteProfile}
              />
            ) : (
              <div className="flex-1 flex flex-col h-full overflow-hidden">
                <EditorTabs
                  files={openFiles}
                  activeFilePath={activeFilePath}
                  isSettingsOpen={isSettingsOpen}
                  onSelect={(path) => setActiveFilePath(path)}
                  onClose={(path) => closeFile(path)}
                  onCloseAll={closeAllFiles}
                  onCloseOthers={(path) => closeOtherFiles(path)}
                  onCloseSaved={closeSavedFiles}
                  onSelectSettings={() => setActiveFilePath(SETTINGS_TAB_PATH)}
                  onCloseSettings={handleCloseSettingsTab}
                  isReleaseNotesOpen={isReleaseNotesOpen}
                  onSelectReleaseNotes={handleOpenReleaseNotesTab}
                  onCloseReleaseNotes={handleCloseReleaseNotesTab}
                  isKnownHostsOpen={isKnownHostsOpen}
                  onSelectKnownHosts={handleOpenKnownHostsTab}
                  onCloseKnownHosts={handleCloseKnownHostsTab}
                  isSSHKeysOpen={isSSHKeysOpen}
                  onSelectSSHKeys={handleOpenSSHKeysTab}
                  onCloseSSHKeys={handleCloseSSHKeysTab}
                />

                <ErrorBoundary fallbackTitle="Failed to render editor content">
                  {isSSHKeysActive ? (
                    <SSHKeysView
                      onClose={handleCloseSSHKeysTab}
                      activeSessionId={currentSession?.id}
                    />
                  ) : isKnownHostsActive ? (
                    <KnownHostsView onClose={handleCloseKnownHostsTab} />
                  ) : isReleaseNotesActive ? (
                    <ReleaseNotesView
                      version={appVersion}
                      onClose={handleCloseReleaseNotesTab}
                    />
                  ) : isSettingsActive ? (
                    <SettingsView
                      settings={settings}
                      onUpdateSettings={updateSettings}
                      onResetSettings={resetSettings}
                      onClose={handleCloseSettingsTab}
                      onOpenReleaseNotes={handleOpenReleaseNotesTab}
                      onOpenKnownHosts={handleOpenKnownHostsTab}
                      onOpenSSHKeys={handleOpenSSHKeysTab}
                      updateInfo={updateInfo}
                      onUpdateInfoChange={setUpdateInfo}
                      isCheckingUpdates={isCheckingUpdate}
                    />
                  ) : (
                    <CodeEditor
                      file={activeFile}
                      onChange={(newContent) => {
                        if (activeFilePath) {
                          updateFileContent(activeFilePath, newContent);
                        }
                      }}
                      onSave={saveCurrentFile}
                      isSaving={isSaving}
                      settings={settings}
                    />
                  )}
                </ErrorBoundary>
              </div>
            )}
          </ErrorBoundary>

          {/* Remote Interactive SSH Terminal Drawer (Scoped to Workspace/Tab area) */}
          <RemoteTerminalDrawer
            isOpen={terminalDrawerOpen}
            onClose={() => setTerminalDrawerOpen(false)}
            currentSession={currentSession}
            onCommandExecuted={handleTerminalCommandExecuted}
            onOpenSnippets={() => setCommandPaletteOpen(true)}
            onActiveTabChange={(tabId) => setActiveTerminalTabId(tabId)}
          />
        </div>

        {/* 4. Right-Hand VS Code Style AI Sidepanel (when AI layout is set to Panel) */}
        {!isAISidebarMode && (
          <AISidepanel
            variant="panel"
            isOpen={aiPanelOpen}
            onClose={() => setAiPanelOpen(false)}
            currentSession={currentSession}
            activeFile={activeFile}
            onRunCommandInTerminal={handleRunCommandInTerminal}
            onOpenMCPSettings={handleOpenSettingsTab}
          />
        )}
      </div>

      {/* 4. Global VS Code Style Bottom Status Bar */}
      <div className="h-6 bg-zinc-50 dark:bg-zinc-950 border-t border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between px-2 text-[11px] text-zinc-600 dark:text-zinc-400 select-none z-30">
        {/* Left: Remote Status Badge (like VS Code '>< SSH: Host') */}
        <div className="flex items-center gap-2">
          {currentSession ? (
            <DropdownMenu>
              <DropdownMenuTrigger className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium text-[11px] cursor-pointer transition-colors">
                <span className="font-mono text-[10px]">&gt;&lt;</span>
                <span>SSH: {currentSession.profile_name}</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="top" className="bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs w-56">
                <DropdownMenuItem
                  onClick={() => setActiveActivityView('connections')}
                  className="cursor-pointer hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  Switch Connection...
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    setEditingProfile(null);
                    setConnectDialogOpen(true);
                  }}
                  className="cursor-pointer hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  New Connection...
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-zinc-200 dark:bg-zinc-800" />
                <DropdownMenuItem
                  onClick={() => handleDisconnect(currentSession.id)}
                  className="text-rose-500 focus:text-rose-500 cursor-pointer hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <Power className="w-3.5 h-3.5 mr-2" /> Close Remote Connection
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <button
              onClick={() => {
                setEditingProfile(null);
                setConnectDialogOpen(true);
              }}
              className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-zinc-200/70 dark:bg-zinc-900 hover:bg-zinc-300/80 dark:hover:bg-zinc-800 border border-zinc-300/60 dark:border-zinc-800 text-zinc-800 dark:text-zinc-300 font-medium text-[11px] cursor-pointer transition-colors shadow-2xs"
            >
              <span className="font-mono text-[10px]">&gt;&lt;</span>
              <span>Open Remote SSH...</span>
            </button>
          )}

          {currentSession && (
            <span className="text-[10px] text-zinc-500 font-mono hidden sm:inline">
              {currentSession.username}@{currentSession.host}:{currentSession.port}
            </span>
          )}

          {currentSession && (
            <button
              onClick={() => {
                setActiveActivityView('ports');
                setSidebarOpen(true);
              }}
              title="Click to view Port Forwarding & Tunnels"
              className={`flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] cursor-pointer transition-colors ${
                activePortsCount > 0
                  ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium border border-blue-200 dark:border-blue-900/60'
                  : 'hover:bg-zinc-200/60 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-400'
              }`}
            >
              <Radio className={`w-3 h-3 ${activePortsCount > 0 ? 'text-blue-500 animate-pulse' : 'text-zinc-400'}`} />
              <span>
                {activePortsCount > 0
                  ? `${activePortsCount} Port${activePortsCount === 1 ? '' : 's'} Forwarded`
                  : 'Ports'}
              </span>
            </button>
          )}

          {/* File Transfers status button */}
          <button
            onClick={() => setTransferDrawerOpen((prev) => !prev)}
            className={`px-2 py-0.5 rounded cursor-pointer transition-colors flex items-center gap-1.5 ${
              activeTransfersCount > 0
                ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium border border-blue-200 dark:border-blue-900/60'
                : transferDrawerOpen
                ? 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-medium'
                : 'hover:bg-zinc-200/60 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-400'
            }`}
            title="Toggle File Transfers Queue"
          >
            <ArrowUpDown
              className={`w-3 h-3 ${activeTransfersCount > 0 ? 'text-blue-500 animate-pulse' : 'text-zinc-400'}`}
            />
            <span>
              {activeTransfersCount > 0
                ? `${activeTransfersCount} Transfer${activeTransfersCount === 1 ? '' : 's'}`
                : 'Transfers'}
            </span>
          </button>

          {/* Remote Terminal status button */}
          <button
            onClick={() => {
              if (currentSessionId) {
                setTerminalDrawerOpen((prev) => !prev);
              } else {
                toast.info('Connect to a remote server to open terminal');
              }
            }}
            className={`px-2 py-0.5 rounded cursor-pointer transition-colors flex items-center gap-1.5 ${
              terminalDrawerOpen
                ? 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-medium'
                : 'hover:bg-zinc-200/60 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-400'
            }`}
            title="Toggle Remote Terminal (Ctrl+`)"
          >
            <Terminal className="w-3 h-3 text-emerald-500" />
            <span>Terminal</span>
          </button>

          {/* Command Snippets button */}
          <button
            onClick={() => setCommandPaletteOpen(true)}
            className="px-2 py-0.5 rounded cursor-pointer transition-colors flex items-center gap-1.5 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-400"
            title="Command Snippets & Palette (Ctrl+K)"
          >
            <ScrollText className="w-3 h-3 text-blue-500" />
            <span>Snippets</span>
          </button>
        </div>

        {/* Right: Quick shortcuts / status info */}
        <div className="flex items-center gap-3 text-[10px] text-zinc-500">
          {currentSession && (
            <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Connected
            </span>
          )}
          <button
            onClick={handleOpenKnownHostsTab}
            className={`hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer transition-colors flex items-center gap-1 ${
              isKnownHostsActive ? 'text-emerald-600 dark:text-emerald-400 font-medium' : ''
            }`}
            title="Open Known Hosts & Security"
          >
            <ShieldCheck className="w-3 h-3 text-emerald-500" />
            <span>Known Hosts</span>
          </button>
          <button
            onClick={handleOpenSSHKeysTab}
            className={`hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer transition-colors flex items-center gap-1 ${
              isSSHKeysActive ? 'text-blue-600 dark:text-blue-400 font-medium' : ''
            }`}
            title="Open SSH Key Manager & Generator"
          >
            <KeyRound className="w-3 h-3 text-blue-500" />
            <span>SSH Keys</span>
          </button>
          <button
            onClick={handleOpenSettingsTab}
            className="hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer transition-colors flex items-center gap-1"
            title="Open Settings & Updates"
          >
            {updateInfo?.available && (
              <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
            )}
            <span>Termlet v{appVersion}</span>
          </button>
        </div>
      </div>

      {/* Connection & Host Key Dialog */}
      <ConnectDialog
        open={connectDialogOpen}
        onOpenChange={(open) => {
          setConnectDialogOpen(open);
          if (!open) setPendingHostKeyPrompt(null);
        }}
        initialProfile={editingProfile}
        initialHostKeyPrompt={pendingHostKeyPrompt}
        existingProfiles={profiles}
        onConnected={handleConnected}
        onProfileSaved={refreshProfiles}
        onImportSSHConfig={() => setImportSSHConfigOpen(true)}
      />

      {/* Import from ~/.ssh/config Modal */}
      <ImportSSHConfigModal
        open={importSSHConfigOpen}
        onOpenChange={setImportSSHConfigOpen}
        existingProfiles={profiles}
        onProfilesImported={refreshProfiles}
      />

      {/* Fast Remote File Quick Open Modal (Ctrl+P / Cmd+P) */}
      <QuickOpenModal
        isOpen={quickOpenOpen}
        onClose={() => setQuickOpenOpen(false)}
        sessionId={currentSessionId}
        startDirectory={currentSession?.start_directory || '.'}
        openFiles={openFiles}
        onOpenFile={handleOpenFile}
      />

      {/* Command Snippets & Quick Actions Palette Modal (Ctrl+K / Cmd+K) */}
      <CommandPaletteModal
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        snippets={snippets}
        onExecuteSnippet={handleExecuteSnippet}
        onSaveSnippet={handleSaveSnippet}
        onDeleteSnippet={handleDeleteSnippet}
        onResetDefaults={handleResetDefaultSnippets}
        hasActiveSession={!!currentSessionId}
      />

      {/* SFTP Transfer Queue & Progress Drawer */}
      <TransferDrawer
        isOpen={transferDrawerOpen}
        onClose={() => setTransferDrawerOpen(false)}
        onActiveCountChange={setActiveTransfersCount}
      />

      {/* Non-intrusive Update Toast Notification */}
      {showUpdateToast && updateInfo?.available && (
        <div className="fixed bottom-8 right-5 z-40 max-w-sm w-full bg-white/95 dark:bg-zinc-900/95 border border-blue-500/40 rounded-xl p-4 shadow-2xl shadow-blue-500/20 backdrop-blur-md animate-in slide-in-from-bottom-5 duration-300 select-none">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                  Termlet Update Available
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60">
                    v{String(updateInfo.latestVersion || updateInfo.latest_version).replace(/^v/, '')}
                  </span>
                </h4>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
                  A newer release is ready with improvements &amp; fixes.
                </p>
              </div>
            </div>
            <button
              onClick={() => setShowUpdateToast(false)}
              className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              onClick={() => setShowUpdateToast(false)}
              className="px-2.5 py-1 text-xs text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200 transition-colors cursor-pointer"
            >
              Dismiss
            </button>
            <button
              onClick={() => {
                setShowUpdateToast(false);
                handleOpenSettingsTab();
              }}
              className="px-3 py-1 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-semibold rounded-lg shadow-sm cursor-pointer transition-all"
            >
              {updateInfo?.installType === 'snap' ? 'View in Settings' : 'Update in Settings'}
            </button>
          </div>
        </div>
      )}

      {/* SSH Key Manager & Generator Modal */}
      <SSHKeyModal
        isOpen={isSSHKeyModalOpen}
        onClose={() => setIsSSHKeyModalOpen(false)}
        activeSessionId={currentSession?.id}
      />

      {/* Notifications */}
      <Toaster theme={settings.uiTheme} position="bottom-right" closeButton richColors />
    </div>
  );
}

export default App;
