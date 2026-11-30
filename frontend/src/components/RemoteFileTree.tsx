import React, { useState, useEffect, useCallback, useRef } from 'react';
import { RemoteFile, TreeItem } from '../types/remote';
import {
  ListRemoteFiles,
  CreateRemoteFile,
  CreateRemoteDirectory,
  DeleteRemotePath,
  RenameRemotePath,
  UploadFileContent,
  DownloadRemotePath,
} from '../../wailsjs/go/main/App';
import {
  Folder,
  FolderOpen,
  File,
  FileCode,
  FileText,
  FileArchive,
  FileImage,
  RefreshCw,
  Plus,
  FolderPlus,
  Upload,
  Trash2,
  Edit2,
  ChevronRight,
  ChevronDown,
  Loader2,
  AlertTriangle,
  Download,
  Shield,
  Copy,
  Power,
  FolderSync,
  ScrollText,
} from 'lucide-react';
import { DirectoryCompareModal } from './DirectoryCompareModal';
import { LogTailerModal } from './LogTailerModal';
import { Button } from './ui/button';
import { Input } from './ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { toast } from 'sonner';
import { formatErrorMessage, FormattedError } from '../utils/errors';
import { useConfirm } from '../context/ConfirmContext';
import { ChmodModal } from './ChmodModal';

import { SessionSummary } from '../types/remote';

interface RemoteFileTreeProps {
  sessionId: string | null;
  sessionSummary?: SessionSummary | null;
  startDirectory?: string;
  onOpenFile: (sessionId: string, file: RemoteFile) => void;
  activeFilePath?: string | null;
  onDisconnect?: (sessionId: string) => void;
  onOpenProfiles?: () => void;
  refreshTrigger?: number;
}

export const RemoteFileTree: React.FC<RemoteFileTreeProps> = ({
  sessionId,
  sessionSummary,
  startDirectory = '.',
  onOpenFile,
  activeFilePath,
  onDisconnect,
  onOpenProfiles,
  refreshTrigger,
}) => {
  const confirm = useConfirm();
  const [items, setItems] = useState<TreeItem[]>([]);
  const [currentPath, setCurrentPath] = useState<string>(startDirectory);
  const [isLoading, setIsLoading] = useState(false);
  const [treeError, setTreeError] = useState<FormattedError | null>(null);
  const [newItemType, setNewItemType] = useState<'file' | 'folder' | null>(null);
  const [newItemName, setNewItemName] = useState('');
  const [targetParentPath, setTargetParentPath] = useState<string>('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState<string>('');
  const [chmodTarget, setChmodTarget] = useState<TreeItem | null>(null);
  const [menuOpenPath, setMenuOpenPath] = useState<string | null>(null);
  const [isCompareOpen, setIsCompareOpen] = useState(false);
  const [tailTargetPath, setTailTargetPath] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const openPathsRef = useRef<Set<string>>(new Set());
  const isInitialMount = useRef(true);

  // Recursively fetch directory contents while preserving open state for folders in openPaths
  const loadDirectoryTree = useCallback(
    async (dirPath: string, openPaths: Set<string>): Promise<TreeItem[]> => {
      const files = (await ListRemoteFiles(sessionId!, dirPath)) || [];
      const treeItems: TreeItem[] = await Promise.all(
        files.map(async (f) => {
          if (f.is_dir && openPaths.has(f.path)) {
            try {
              const children = await loadDirectoryTree(f.path, openPaths);
              return {
                ...f,
                isOpen: true,
                isLoading: false,
                isLoaded: true,
                children,
              };
            } catch {
              return {
                ...f,
                isOpen: true,
                isLoading: false,
                isLoaded: false,
                children: [],
              };
            }
          }
          return {
            ...f,
            isOpen: false,
            isLoading: false,
            isLoaded: false,
            children: [],
          };
        })
      );
      return treeItems;
    },
    [sessionId]
  );

  const fetchDirectory = useCallback(
    async (dirPath: string, preserveOpen = true) => {
      if (!sessionId) return;
      setIsLoading(true);
      setTreeError(null);
      try {
        const openPaths = preserveOpen ? openPathsRef.current : new Set<string>();
        const tree = await loadDirectoryTree(dirPath, openPaths);
        setItems(tree);
        setCurrentPath(dirPath);
      } catch (err: any) {
        const formatted = formatErrorMessage(err, 'Directory Listing');
        setTreeError(formatted);
        toast.error(`${formatted.title}: ${formatted.message}`, {
          description: formatted.hint,
        });
      } finally {
        setIsLoading(false);
      }
    },
    [sessionId, loadDirectoryTree]
  );

  useEffect(() => {
    if (sessionId) {
      openPathsRef.current.clear();
      fetchDirectory(startDirectory || '.', false);
    } else {
      openPathsRef.current.clear();
      setItems([]);
      setTreeError(null);
    }
  }, [sessionId, startDirectory, fetchDirectory]);

  // Handle external refresh trigger (e.g. from terminal commands)
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    if (sessionId) {
      fetchDirectory(currentPath, true);
    }
  }, [refreshTrigger]);

  // Recursively toggle or load directory children
  const toggleFolder = async (item: TreeItem) => {
    if (!sessionId) return;

    if (item.isOpen) {
      // Close folder
      openPathsRef.current.delete(item.path);
      setItems((prev) => updateTree(prev, item.path, { isOpen: false }));
      return;
    }

    // Open folder
    openPathsRef.current.add(item.path);
    if (item.isLoaded) {
      setItems((prev) => updateTree(prev, item.path, { isOpen: true }));
      return;
    }

    // Load children
    setItems((prev) => updateTree(prev, item.path, { isLoading: true }));
    try {
      const children = (await ListRemoteFiles(sessionId, item.path)) || [];
      const childItems: TreeItem[] = children.map((c) => ({
        ...c,
        isOpen: openPathsRef.current.has(c.path),
        isLoading: false,
        isLoaded: false,
        children: [],
      }));

      setItems((prev) =>
        updateTree(prev, item.path, {
          isOpen: true,
          isLoading: false,
          isLoaded: true,
          children: childItems,
        })
      );
    } catch (err: any) {
      const formatted = formatErrorMessage(err, 'Directory');
      toast.error(`${formatted.title}: ${formatted.message}`, {
        description: formatted.hint,
      });
      setItems((prev) => updateTree(prev, item.path, { isLoading: false }));
    }
  };

  const handleCreate = async () => {
    if (!sessionId || !newItemName.trim()) {
      setNewItemType(null);
      return;
    }

    const parent = targetParentPath || currentPath;
    const dest = `${parent.replace(/\/$/, '')}/${newItemName.trim()}`;

    try {
      if (newItemType === 'file') {
        await CreateRemoteFile(sessionId, dest);
        toast.success(`Created file ${newItemName}`);
      } else {
        await CreateRemoteDirectory(sessionId, dest);
        toast.success(`Created folder ${newItemName}`);
      }
      if (parent !== currentPath) {
        openPathsRef.current.add(parent);
      }
      await fetchDirectory(currentPath, true);
    } catch (err: any) {
      const formatted = formatErrorMessage(err, 'Create File/Folder');
      toast.error(`${formatted.title}: ${formatted.message}`, {
        description: formatted.hint,
      });
    } finally {
      setNewItemType(null);
      setNewItemName('');
    }
  };

  const handleRename = async (oldPath: string) => {
    if (!sessionId || !renameValue.trim()) {
      setRenamingPath(null);
      return;
    }

    const parentDir = oldPath.substring(0, oldPath.lastIndexOf('/'));
    const newPath = `${parentDir}/${renameValue.trim()}`;

    try {
      await RenameRemotePath(sessionId, oldPath, newPath);
      toast.success('Renamed successfully');
      if (openPathsRef.current.has(oldPath)) {
        openPathsRef.current.delete(oldPath);
        openPathsRef.current.add(newPath);
      }
      await fetchDirectory(currentPath, true);
    } catch (err: any) {
      const formatted = formatErrorMessage(err, 'Rename');
      toast.error(`${formatted.title}: ${formatted.message}`, {
        description: formatted.hint,
      });
    } finally {
      setRenamingPath(null);
      setRenameValue('');
    }
  };

  const handleDelete = async (targetPath: string, isDir: boolean, name: string) => {
    if (!sessionId) return;

    const confirmed = await confirm({
      title: `Delete ${isDir ? 'Folder' : 'File'}`,
      description: `Are you sure you want to delete ${isDir ? 'folder' : 'file'} "${name}"? This action cannot be undone.`,
      confirmText: 'Delete',
      variant: 'destructive',
    });
    if (!confirmed) return;

    try {
      await DeleteRemotePath(sessionId, targetPath, isDir);
      toast.success(`Deleted ${name}`);
      openPathsRef.current.delete(targetPath);
      await fetchDirectory(currentPath, true);
    } catch (err: any) {
      const formatted = formatErrorMessage(err, 'Delete');
      toast.error(`${formatted.title}: ${formatted.message}`, {
        description: formatted.hint,
      });
    }
  };

  const handleDownload = async (item: TreeItem) => {
    if (!sessionId) return;
    try {
      const savedPath = await DownloadRemotePath(sessionId, item.path, item.is_dir);
      if (savedPath) {
        toast.success(`Downloaded ${item.name}`, {
          description: `Saved to ${savedPath}`,
        });
      }
    } catch (err: any) {
      const formatted = formatErrorMessage(err, 'Download');
      toast.error(`${formatted.title}: ${formatted.message}`, {
        description: formatted.hint,
      });
    }
  };

  const handleCopyPath = (targetPath: string) => {
    navigator.clipboard.writeText(targetPath);
    toast.success('Path copied to clipboard');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!sessionId || !file) return;

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const base64 = (reader.result as string).split(',')[1];
        await UploadFileContent(sessionId, currentPath, file.name, base64);
        toast.success(`Uploaded ${file.name}`);
        await fetchDirectory(currentPath, true);
      } catch (err: any) {
        const formatted = formatErrorMessage(err, 'Upload');
        toast.error(`${formatted.title}: ${formatted.message}`, {
          description: formatted.hint,
        });
      }
    };
    reader.readAsDataURL(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const renderFileIcon = (item: TreeItem) => {
    const ext = item.name.split('.').pop()?.toLowerCase();
    switch (ext) {
      case 'ts':
      case 'tsx':
      case 'js':
      case 'jsx':
      case 'go':
      case 'py':
      case 'rs':
      case 'html':
      case 'css':
      case 'json':
      case 'yaml':
      case 'yml':
      case 'sh':
        return <FileCode className="w-4 h-4 text-emerald-400 shrink-0" />;
      case 'md':
      case 'txt':
        return <FileText className="w-4 h-4 text-sky-400 shrink-0" />;
      case 'zip':
      case 'tar':
      case 'gz':
        return <FileArchive className="w-4 h-4 text-amber-400 shrink-0" />;
      case 'png':
      case 'jpg':
      case 'svg':
        return <FileImage className="w-4 h-4 text-violet-400 shrink-0" />;
      default:
        return <File className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />;
    }
  };

  const renderTree = (itemsList: TreeItem[], level = 0) => {
    return itemsList.map((item) => {
      const isSelected = activeFilePath === item.path;

      if (renamingPath === item.path) {
        return (
          <div
            key={item.path}
            style={{ paddingLeft: `${level * 16 + 8}px` }}
            className="flex items-center gap-1.5 py-1 pr-2"
          >
            <Input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleRename(item.path);
                if (e.key === 'Escape') setRenamingPath(null);
              }}
              onBlur={() => handleRename(item.path)}
              className="h-6 text-xs bg-white dark:bg-zinc-900 border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 py-0 px-2"
            />
          </div>
        );
      }

      return (
        <div key={item.path}>
          <div
            style={{ paddingLeft: `${level * 14 + 6}px` }}
            onClick={() => {
              if (item.is_dir) {
                toggleFolder(item);
              } else {
                onOpenFile(sessionId!, item);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenuOpenPath(item.path);
            }}
            className={`group flex items-center justify-between py-1 px-2 text-xs cursor-pointer select-none rounded transition-colors ${
              isSelected
                ? 'bg-blue-100 dark:bg-blue-600/25 text-blue-800 dark:text-blue-200 font-semibold shadow-2xs'
                : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60 hover:text-zinc-950 dark:hover:text-zinc-100'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {item.is_dir ? (
                <>
                  {item.isLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-500 dark:text-zinc-400 shrink-0" />
                  ) : item.isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                  )}
                  {item.isOpen ? (
                    <FolderOpen className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0" />
                  ) : (
                    <Folder className="w-4 h-4 text-amber-500 shrink-0" />
                  )}
                </>
              ) : (
                <>
                  <span className="w-3.5 shrink-0" />
                  {renderFileIcon(item)}
                </>
              )}
              <span className="truncate">{item.name}</span>
            </div>

            {/* Context Dropdown / Actions */}
            <div
              className={`flex items-center shrink-0 ${
                menuOpenPath === item.path ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
              }`}
              onClick={(e) => {
                e.stopPropagation();
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
              }}
            >
              <DropdownMenu
                open={menuOpenPath === item.path}
                onOpenChange={(open) => setMenuOpenPath(open ? item.path : null)}
              >
                <DropdownMenuTrigger
                  className="p-0.5 rounded text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer"
                >
                  <span className="text-xs px-1">•••</span>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs shadow-lg">
                  {item.is_dir && (
                    <>
                      <DropdownMenuItem
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuOpenPath(null);
                          setTargetParentPath(item.path);
                          setNewItemType('file');
                        }}
                      >
                        <Plus className="w-3.5 h-3.5 mr-2" /> New File in Folder
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuOpenPath(null);
                          setTargetParentPath(item.path);
                          setNewItemType('folder');
                        }}
                      >
                        <FolderPlus className="w-3.5 h-3.5 mr-2" /> New Folder in Folder
                      </DropdownMenuItem>
                      <DropdownMenuSeparator className="bg-zinc-200 dark:bg-zinc-800" />
                    </>
                  )}
                  <DropdownMenuItem
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpenPath(null);
                      handleDownload(item);
                    }}
                  >
                    <Download className="w-3.5 h-3.5 mr-2" /> {item.is_dir ? 'Download as ZIP...' : 'Download File...'}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpenPath(null);
                      setChmodTarget(item);
                    }}
                  >
                    <Shield className="w-3.5 h-3.5 mr-2" /> Permissions (chmod)...
                  </DropdownMenuItem>
                  {!item.is_dir && (
                    <DropdownMenuItem
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenuOpenPath(null);
                        setTailTargetPath(item.path);
                      }}
                    >
                      <ScrollText className="w-3.5 h-3.5 mr-2 text-emerald-500" /> Tail Live Logs...
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpenPath(null);
                      handleCopyPath(item.path);
                    }}
                  >
                    <Copy className="w-3.5 h-3.5 mr-2" /> Copy Path
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="bg-zinc-200 dark:bg-zinc-800" />
                  <DropdownMenuItem
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpenPath(null);
                      setRenamingPath(item.path);
                      setRenameValue(item.name);
                    }}
                  >
                    <Edit2 className="w-3.5 h-3.5 mr-2" /> Rename
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpenPath(null);
                      handleDelete(item.path, item.is_dir, item.name);
                    }}
                    className="text-rose-500 dark:text-rose-400 focus:text-rose-600 dark:focus:text-rose-300"
                  >
                    <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {/* Render children if open */}
          {item.is_dir && item.isOpen && item.children && (
            <div>
              {item.children.length === 0 ? (
                <div
                  style={{ paddingLeft: `${(level + 1) * 14 + 18}px` }}
                  className="py-1 px-2 text-[11px] text-zinc-400 dark:text-zinc-500 italic select-none"
                >
                  (empty folder)
                </div>
              ) : (
                renderTree(item.children, level + 1)
              )}
            </div>
          )}
        </div>
      );
    });
  };

  if (!sessionId) {
    return (
      <div className="flex flex-col h-full bg-zinc-50 dark:bg-zinc-950/60 border-r border-zinc-200 dark:border-zinc-800/80 p-4">
        <div className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-4">
          Explorer
        </div>
        <div className="flex-1 flex flex-col items-center justify-center text-center p-2">
          <p className="text-xs text-zinc-700 dark:text-zinc-400 font-medium">No remote folder open</p>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-600 mt-1 mb-4">
            Select a server profile from the welcome screen or profiles view.
          </p>
          {onOpenProfiles && (
            <Button
              size="sm"
              onClick={onOpenProfiles}
              className="h-7 text-xs bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
            >
              Open Profile...
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-zinc-50 dark:bg-zinc-950/60 border-r border-zinc-200 dark:border-zinc-800/80">
      {/* Hidden File Input for Upload */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        className="hidden"
      />

      {/* Explorer Top Toolbar */}
      <div className="px-3 py-2 border-b border-zinc-200 dark:border-zinc-800/80 text-xs text-zinc-600 dark:text-zinc-400">
        <div className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-1 flex items-center justify-between">
          <span>Explorer</span>
          {onDisconnect && (
            <button
              onClick={() => onDisconnect(sessionId)}
              title="Close Remote Connection"
              className="text-[10px] text-zinc-500 hover:text-rose-500 font-normal lowercase tracking-normal cursor-pointer"
            >
              close folder
            </button>
          )}
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1 min-w-0 pr-1">
            <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span
              className="font-bold text-zinc-800 dark:text-zinc-200 uppercase tracking-wide text-xs truncate"
              title={
                sessionSummary
                  ? `${sessionSummary.username}@${sessionSummary.host}:${sessionSummary.port} (${currentPath})`
                  : currentPath
              }
            >
              {sessionSummary?.profile_name || 'REMOTE'}
            </span>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
            title="New File"
            onClick={() => {
              setTargetParentPath(currentPath);
              setNewItemType('file');
            }}
          >
            <Plus className="w-3.5 h-3.5" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
            title="New Folder"
            onClick={() => {
              setTargetParentPath(currentPath);
              setNewItemType('folder');
            }}
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
            title="Upload File"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="w-3.5 h-3.5" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
            title="Compare & Sync Directory with Local Folder"
            onClick={() => setIsCompareOpen(true)}
          >
            <FolderSync className="w-3.5 h-3.5" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-zinc-500 hover:text-emerald-600 dark:text-zinc-400 dark:hover:text-emerald-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
            title="Tail Live Remote Log..."
            onClick={() => setTailTargetPath('/var/log/syslog')}
          >
            <ScrollText className="w-3.5 h-3.5" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
            title="Refresh"
            onClick={() => fetchDirectory(currentPath)}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>
    </div>

      {/* Inline Create Input */}
      {newItemType && (
        <div className="p-2 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900/60 flex items-center gap-1.5">
          {newItemType === 'file' ? (
            <File className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
          ) : (
            <Folder className="w-3.5 h-3.5 text-amber-500" />
          )}
          <Input
            autoFocus
            placeholder={`Enter ${newItemType} name...`}
            value={newItemName}
            onChange={(e) => setNewItemName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCreate();
              if (e.key === 'Escape') setNewItemType(null);
            }}
            className="h-6 text-xs bg-white dark:bg-zinc-950 border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 py-0 px-2"
          />
        </div>
      )}

      {/* Files List View */}
      <div className="flex-1 overflow-y-auto p-1.5">
        {isLoading && items.length === 0 ? (
          <div className="flex items-center justify-center py-8 text-zinc-500">
            <Loader2 className="w-5 h-5 animate-spin mr-2" />
            <span className="text-xs">Loading files...</span>
          </div>
        ) : treeError ? (
          <div className="p-4 text-center select-none">
            <div className="w-8 h-8 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-500 mx-auto flex items-center justify-center mb-2">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <h4 className="text-xs font-semibold text-rose-600 dark:text-rose-400">
              {treeError.title}
            </h4>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 leading-snug">
              {treeError.message}
            </p>
            {treeError.hint && (
              <p className="text-[10px] text-zinc-400 dark:text-zinc-500 mt-1.5 italic">
                {treeError.hint}
              </p>
            )}
            <div className="flex items-center justify-center gap-2 mt-3 flex-wrap">
              <Button
                variant="outline"
                size="sm"
                onClick={() => fetchDirectory(currentPath)}
                className="text-xs h-7 gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </Button>
              {onDisconnect && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onDisconnect(sessionId)}
                  className="text-xs h-7 gap-1.5 text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/10 cursor-pointer"
                >
                  <Power className="w-3 h-3" />
                  <span>Disconnect</span>
                </Button>
              )}
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-8 text-xs text-zinc-500">Directory is empty</div>
        ) : (
          renderTree(items)
        )}
      </div>

      {/* Chmod Permissions Modal */}
      {chmodTarget && (
        <ChmodModal
          open={!!chmodTarget}
          onOpenChange={(open) => {
            if (!open) setChmodTarget(null);
          }}
          sessionId={sessionId}
          itemPath={chmodTarget.path}
          itemName={chmodTarget.name}
          isDir={chmodTarget.is_dir}
          initialPermissions={chmodTarget.permissions}
          onPermissionsUpdated={() => fetchDirectory(currentPath)}
        />
      )}

      {isCompareOpen && sessionId && (
        <DirectoryCompareModal
          isOpen={true}
          onClose={() => setIsCompareOpen(false)}
          sessionId={sessionId}
          initialRemoteDir={currentPath}
          onSyncCompleted={() => fetchDirectory(currentPath, true)}
        />
      )}

      {tailTargetPath !== null && sessionId && (
        <LogTailerModal
          isOpen={true}
          onClose={() => setTailTargetPath(null)}
          sessionId={sessionId}
          initialPath={tailTargetPath}
        />
      )}
    </div>
  );
};

// Helper to update deeply nested tree item
function updateTree(
  list: TreeItem[],
  targetPath: string,
  changes: Partial<TreeItem>
): TreeItem[] {
  return list.map((item) => {
    if (item.path === targetPath) {
      return { ...item, ...changes };
    }
    if (item.children && item.children.length > 0) {
      return {
        ...item,
        children: updateTree(item.children, targetPath, changes),
      };
    }
    return item;
  });
}
