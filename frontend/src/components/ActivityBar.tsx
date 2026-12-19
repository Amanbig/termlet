import React from 'react';
import { Files, Server, Plus, HardDrive, Settings, Radio, Activity, Sparkles } from 'lucide-react';

export type ActivityView = 'explorer' | 'connections' | 'ports' | 'diagnostics' | 'ai';

interface ActivityBarProps {
  activeView: ActivityView;
  onSelectView: (view: ActivityView) => void;
  onNewConnection: () => void;
  onOpenSettings: () => void;
  hasActiveSession: boolean;
  activePortsCount?: number;
  showAISidebarIcon?: boolean;
}

export const ActivityBar: React.FC<ActivityBarProps> = ({
  activeView,
  onSelectView,
  onNewConnection,
  onOpenSettings,
  hasActiveSession,
  activePortsCount = 0,
  showAISidebarIcon = false,
}) => {
  return (
    <div className="w-12 bg-zinc-100 dark:bg-zinc-950 border-r border-zinc-200 dark:border-zinc-800/80 flex flex-col justify-between items-center py-2 select-none shrink-0 z-20">
      {/* Top Section */}
      <div className="flex flex-col items-center gap-1 w-full">
        {/* Termlet Logo icon */}
        <div className="w-8 h-8 rounded flex items-center justify-center text-blue-500 mb-2">
          <HardDrive className="w-5 h-5" />
        </div>

        {/* Remote Profiles / Connections Button */}
        <button
          onClick={() => onSelectView('connections')}
          title="Remote Profiles & Sessions"
          className={`relative w-full h-10 flex items-center justify-center transition-colors cursor-pointer ${
            activeView === 'connections'
              ? 'text-zinc-900 dark:text-zinc-100'
              : 'text-zinc-400 hover:text-zinc-800 dark:text-zinc-500 dark:hover:text-zinc-200'
          }`}
        >
          {activeView === 'connections' && (
            <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-blue-500 rounded-r" />
          )}
          <Server className="w-5 h-5 stroke-[1.6]" />
        </button>

        {/* Explorer Button (Files) */}
        <button
          onClick={() => onSelectView('explorer')}
          title="Explorer (Files)"
          className={`relative w-full h-10 flex items-center justify-center transition-colors cursor-pointer ${
            activeView === 'explorer'
              ? 'text-zinc-900 dark:text-zinc-100'
              : 'text-zinc-400 hover:text-zinc-800 dark:text-zinc-500 dark:hover:text-zinc-200'
          }`}
        >
          {activeView === 'explorer' && (
            <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-blue-500 rounded-r" />
          )}
          <Files className="w-5 h-5 stroke-[1.6]" />
        </button>

        {/* Port Forwarding / Tunnels Button */}
        <button
          onClick={() => onSelectView('ports')}
          title="Port Forwarding & Tunnels"
          className={`relative w-full h-10 flex items-center justify-center transition-colors cursor-pointer ${
            activeView === 'ports'
              ? 'text-zinc-900 dark:text-zinc-100'
              : 'text-zinc-400 hover:text-zinc-800 dark:text-zinc-500 dark:hover:text-zinc-200'
          }`}
        >
          {activeView === 'ports' && (
            <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-blue-500 rounded-r" />
          )}
          <Radio className="w-5 h-5 stroke-[1.6]" />
          {activePortsCount > 0 && (
            <span className="absolute top-1.5 right-1.5 w-3.5 h-3.5 bg-blue-600 text-white text-[9px] font-bold rounded-full flex items-center justify-center shadow-xs">
              {activePortsCount > 9 ? '9+' : activePortsCount}
            </span>
          )}
        </button>

        {/* Server Diagnostics & Network Tools */}
        <button
          onClick={() => onSelectView('diagnostics')}
          title="Server Diagnostics & Network Tools"
          className={`relative w-full h-10 flex items-center justify-center transition-colors cursor-pointer ${
            activeView === 'diagnostics'
              ? 'text-zinc-900 dark:text-zinc-100'
              : 'text-zinc-400 hover:text-zinc-800 dark:text-zinc-500 dark:hover:text-zinc-200'
          }`}
        >
          {activeView === 'diagnostics' && (
            <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-blue-500 rounded-r" />
          )}
          <Activity className="w-5 h-5 stroke-[1.6]" />
        </button>

        {/* Termlet AI Agent Button (shown when AI layout is set to Sidebar) */}
        {showAISidebarIcon && (
          <button
            onClick={() => onSelectView('ai')}
            title="Termlet AI Agent (Ctrl+Shift+L)"
            className={`relative w-full h-10 flex items-center justify-center transition-colors cursor-pointer ${
              activeView === 'ai'
                ? 'text-zinc-900 dark:text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-800 dark:text-zinc-500 dark:hover:text-zinc-200'
            }`}
          >
            {activeView === 'ai' && (
              <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-blue-500 rounded-r" />
            )}
            <Sparkles className="w-5 h-5 stroke-[1.6]" />
          </button>
        )}
      </div>

      {/* Bottom Section */}
      <div className="flex flex-col items-center gap-1 w-full">
        <button
          onClick={onNewConnection}
          title="New SSH Connection"
          className="w-full h-10 flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors cursor-pointer"
        >
          <Plus className="w-5 h-5 stroke-[1.8]" />
        </button>

        {/* Settings Button */}
        <button
          onClick={onOpenSettings}
          title="Settings (Themes & Preferences)"
          className="w-full h-10 flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors cursor-pointer"
        >
          <Settings className="w-5 h-5 stroke-[1.6]" />
        </button>
      </div>
    </div>
  );
};
