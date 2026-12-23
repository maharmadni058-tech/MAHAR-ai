import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  Phone,
  Search,
  Settings,
  Volume2,
  X,
} from 'lucide-react';
import { type ThemeMode, type VoiceCommandRule, type WorkspaceTab } from '../types';

interface CommandPaletteProps {
  isOpen: boolean;
  buddyName: string;
  commands: VoiceCommandRule[];
  onClose: () => void;
  onNavigate: (tab: WorkspaceTab) => void;
  onRunCommand: (rule: VoiceCommandRule) => void;
  onStartTimer: (minutes: number) => void;
  onSwitchTheme: (theme: ThemeMode) => void;
  onOpenSettings: () => void;
}

interface PaletteItem {
  id: string;
  label: string;
  category: string;
  icon: typeof Mic;
  action: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  buddyName,
  commands,
  onClose,
  onNavigate,
  onRunCommand,
  onStartTimer,
  onSwitchTheme,
  onOpenSettings,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [isOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    const base: PaletteItem[] = [
      { id: 'nav-live', label: `Open Live Voice Call with ${buddyName}`, category: 'Navigation', icon: Phone, action: () => onNavigate('live') },
      { id: 'nav-hub', label: 'Open Command Hub', category: 'Navigation', icon: Mic, action: () => onNavigate('hub') },
      { id: 'nav-text', label: 'Open Text Command Thread', category: 'Navigation', icon: MessageSquare, action: () => onNavigate('text') },
      { id: 'nav-voice', label: 'Open Voice Generation Studio', category: 'Navigation', icon: Volume2, action: () => onNavigate('voice') },
      { id: 'nav-imagine', label: 'Open Imagination Studio', category: 'Navigation', icon: ImageIcon, action: () => onNavigate('imagine') },
      { id: 'timer-25', label: 'Start 25-Minute Focus Protocol', category: 'Protocol', icon: Clock, action: () => { onNavigate('hub'); onStartTimer(25); } },
      { id: 'timer-15', label: 'Start 15-Minute Sprint Timer', category: 'Protocol', icon: Clock, action: () => { onNavigate('hub'); onStartTimer(15); } },
      { id: 'theme-jarvis', label: 'Switch Theme to Jarvis HUD', category: 'Theme', icon: Settings, action: () => onSwitchTheme('jarvis') },
      { id: 'theme-cyber', label: 'Switch Theme to Cyber Emerald', category: 'Theme', icon: Settings, action: () => onSwitchTheme('cyber') },
      { id: 'theme-light', label: 'Switch Theme to Daylight', category: 'Theme', icon: Settings, action: () => onSwitchTheme('light') },
      { id: 'open-settings', label: `Open ${buddyName} Setup Preferences`, category: 'System', icon: Settings, action: onOpenSettings },
    ];

    const triggers: PaletteItem[] = commands.map((rule) => ({
      id: `trig-${rule.id}`,
      label: `Run Trigger: ${rule.label} ("${rule.phrase}")`,
      category: 'Voice Trigger',
      icon: Mic,
      action: () => onRunCommand(rule),
    }));

    return [...base, ...triggers];
  }, [buddyName, commands, onNavigate, onOpenSettings, onRunCommand, onStartTimer, onSwitchTheme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || item.category.toLowerCase().includes(q)
    );
  }, [items, query]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] p-4 bg-black/70 backdrop-blur-[3px]"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Command Palette"
      onClick={onClose}
    >
      <div
        className="hud-panel w-full max-w-xl rounded-xl border border-[var(--accent-border)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3.5 border-b border-[var(--border-line)] flex items-center gap-3">
          <Search className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && filtered[0]) {
                filtered[0].action();
                onClose();
              }
            }}
            placeholder={`Search ${buddyName} actions, protocols, or voice triggers...`}
            className="flex-1 min-w-0 bg-transparent text-sm text-[var(--ink-primary)] placeholder-[var(--ink-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            aria-label="Close command palette"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto py-2">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--ink-muted)]">
              No matching commands found.
            </div>
          ) : (
            filtered.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    item.action();
                    onClose();
                  }}
                  className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                    <span className="text-sm text-[var(--ink-primary)] truncate">{item.label}</span>
                  </div>
                  <span className="text-[11px] console-mono text-[var(--ink-muted)] shrink-0">
                    {item.category}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
