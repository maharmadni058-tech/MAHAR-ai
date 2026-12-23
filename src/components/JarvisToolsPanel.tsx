import React, { useEffect, useState } from 'react';
import {
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Volume2,
} from 'lucide-react';
import { type MissionNote } from '../types';
import { playHudChime } from '../utils/chimes';

interface JarvisToolsPanelProps {
  buddyName: string;
  chimesEnabled: boolean;
  isSpeaking: boolean;
  notes: MissionNote[];
  externalTimerTrigger?: { minutes: number; nonce: number } | null;
  onAddNote: (text: string) => void;
  onDeleteNote: (id: string) => void;
  onSpeakText: (text: string) => void;
  onSendNoteToCommand: (text: string) => void;
}

interface BatteryInfo {
  level: number;
  charging: boolean;
}

export const JarvisToolsPanel: React.FC<JarvisToolsPanelProps> = ({
  buddyName,
  chimesEnabled,
  isSpeaking,
  notes,
  externalTimerTrigger,
  onAddNote,
  onDeleteNote,
  onSpeakText,
  onSendNoteToCommand,
}) => {
  // Real Device Readout (browser APIs only)
  const [now, setNow] = useState(() => new Date());
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [battery, setBattery] = useState<BatteryInfo | null>(null);

  // Real Focus Protocol Timer
  const [totalSeconds, setTotalSeconds] = useState(25 * 60);
  const [remainingSeconds, setRemainingSeconds] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  // Mission Notes
  const [noteInput, setNoteInput] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener: (ev: string, cb: () => void) => void;
        removeEventListener: (ev: string, cb: () => void) => void;
      }>;
    };
    if (!nav.getBattery) return;
    let mounted = true;
    let manager: Awaited<ReturnType<NonNullable<typeof nav.getBattery>>> | null = null;
    const sync = () => {
      if (!manager || !mounted) return;
      setBattery({ level: Math.round(manager.level * 100), charging: manager.charging });
    };
    nav
      .getBattery()
      .then((bat) => {
        if (!mounted) return;
        manager = bat;
        sync();
        bat.addEventListener('levelchange', sync);
        bat.addEventListener('chargingchange', sync);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      if (manager) {
        manager.removeEventListener('levelchange', sync);
        manager.removeEventListener('chargingchange', sync);
      }
    };
  }, []);

  // External protocol launch (e.g. "Focus 25m" button or Ctrl+K)
  useEffect(() => {
    if (!externalTimerTrigger) return;
    const secs = externalTimerTrigger.minutes * 60;
    setTotalSeconds(secs);
    setRemainingSeconds(secs);
    setTimerRunning(true);
    playHudChime('activate', chimesEnabled);
  }, [externalTimerTrigger, chimesEnabled]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          playHudChime('complete', chimesEnabled);
          onSpeakText(`${buddyName} reporting. Your focus timer is complete. Good work.`);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, buddyName, chimesEnabled, onSpeakText]);

  const selectPresetMinutes = (mins: number) => {
    const secs = mins * 60;
    setTimerRunning(false);
    setTotalSeconds(secs);
    setRemainingSeconds(secs);
  };

  const handleToggleTimer = () => {
    if (remainingSeconds === 0) {
      setRemainingSeconds(totalSeconds);
    }
    setTimerRunning((prev) => !prev);
  };

  const handleSpeakDeviceBrief = () => {
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    const batPart = battery
      ? ` Laptop battery is at ${battery.level} percent${battery.charging ? ' and charging' : ''}.`
      : '';
    const netPart = isOnline ? ' Network connection is online.' : ' You are currently offline.';
    const notePart =
      notes.length > 0
        ? ` You have ${notes.length} saved mission note${notes.length === 1 ? '' : 's'}.`
        : '';
    onSpeakText(`It is ${timeStr} on ${dateStr}.${batPart}${netPart}${notePart} All systems are standing by.`);
  };

  const handleAddNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = noteInput.trim();
    if (!trimmed) return;
    onAddNote(trimmed);
    setNoteInput('');
    playHudChime('confirm', chimesEnabled);
  };

  const mins = Math.floor(remainingSeconds / 60);
  const secs = remainingSeconds % 60;
  const formattedTimer = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const progress = totalSeconds > 0 ? remainingSeconds / totalSeconds : 0;
  const circumference = 2 * Math.PI * 38;
  const strokeDashoffset = circumference * (1 - progress);

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      {/* 1. Real Laptop Device & Clock Briefing */}
      <div className="lg:col-span-4 hud-panel rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] p-6 flex flex-col justify-between gap-5">
        <div className="space-y-1">
          <div className="text-xs font-medium text-[var(--accent-text)] console-mono">
            Local Briefing
          </div>
          <div className="text-3xl font-semibold tracking-tight text-[var(--ink-primary)] console-mono tabular-nums">
            {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </div>
          <div className="text-xs text-[var(--ink-muted)]">
            {now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
          </div>
        </div>

        <div className="divide-y divide-[var(--border-line)] text-xs">
          <div className="py-2 flex items-center justify-between">
            <span className="text-[var(--ink-muted)]">Network</span>
            <span className={`font-medium console-mono ${isOnline ? 'text-[var(--accent-text)]' : 'text-red-400'}`}>
              {isOnline ? 'Connected' : 'Offline'}
            </span>
          </div>
          {battery && (
            <div className="py-2 flex items-center justify-between">
              <span className="text-[var(--ink-muted)]">Battery</span>
              <span className="font-medium console-mono tabular-nums text-[var(--ink-primary)]">
                {battery.level}%{battery.charging ? ' · Charging' : ''}
              </span>
            </div>
          )}
          <div className="py-2 flex items-center justify-between">
            <span className="text-[var(--ink-muted)]">Viewport</span>
            <span className="font-medium console-mono tabular-nums text-[var(--ink-primary)]">
              {typeof window !== 'undefined' ? `${window.innerWidth} × ${window.innerHeight}` : '—'}
            </span>
          </div>
          <div className="py-2 flex items-center justify-between">
            <span className="text-[var(--ink-muted)]">Locale</span>
            <span className="font-medium console-mono text-[var(--ink-primary)]">
              {typeof navigator !== 'undefined' ? navigator.language : 'en-US'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSpeakDeviceBrief}
          disabled={isSpeaking}
          className="hud-btn-accent w-full py-2.5 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <Volume2 className="w-3.5 h-3.5" />
          {isSpeaking ? 'Speaking Briefing...' : 'Read Local Briefing'}
        </button>
      </div>

      {/* 2. Focus Protocol Countdown Timer */}
      <div className="lg:col-span-4 hud-panel rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] p-6 flex flex-col justify-between gap-5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-[var(--accent-text)] console-mono">
              Focus Protocol
            </div>
            <div className="text-xs text-[var(--ink-muted)] mt-0.5">
              Chimes and speaks when complete
            </div>
          </div>
        </div>

        <div className="flex items-center justify-center gap-5">
          <div className="relative w-24 h-24 flex items-center justify-center shrink-0">
            <svg viewBox="0 0 92 92" className="w-full h-full -rotate-90" aria-hidden="true">
              <circle
                cx="46"
                cy="46"
                r="38"
                fill="none"
                stroke="var(--border-line)"
                strokeWidth="5"
              />
              <circle
                cx="46"
                cy="46"
                r="38"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                className="transition-all duration-300"
              />
            </svg>
            <span className="absolute text-base font-semibold console-mono tabular-nums text-[var(--ink-primary)]">
              {formattedTimer}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 flex-1">
            {[5, 15, 25, 45].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => selectPresetMinutes(m)}
                className={`py-2 rounded-lg text-xs font-medium console-mono border transition-colors cursor-pointer ${
                  totalSeconds === m * 60 && !timerRunning
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                    : 'bg-[var(--bg-input)] border-[var(--border-line)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                }`}
              >
                {m}m
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleTimer}
            className="flex-1 py-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {timerRunning ? 'Pause Timer' : 'Start Timer'}
          </button>
          <button
            type="button"
            onClick={() => {
              setTimerRunning(false);
              setRemainingSeconds(totalSeconds);
            }}
            className="h-[38px] px-3 rounded-lg border border-[var(--border-line)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            aria-label="Reset timer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 3. Mission Notes Scratchpad */}
      <div className="lg:col-span-4 hud-panel rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-[var(--accent-text)] console-mono">
              Mission Notes
            </div>
            <div className="text-xs text-[var(--ink-muted)] mt-0.5">
              Saved locally in your browser
            </div>
          </div>
          <span className="text-xs console-mono tabular-nums text-[var(--ink-muted)]">
            {notes.length}
          </span>
        </div>

        <form onSubmit={handleAddNoteSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder="Quick note or reminder..."
            className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-xs text-[var(--ink-primary)] placeholder-[var(--ink-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
          />
          <button
            type="submit"
            disabled={!noteInput.trim()}
            className="h-9 px-3 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add
          </button>
        </form>

        <div className="flex-1 max-h-40 overflow-y-auto divide-y divide-[var(--border-line)]">
          {notes.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--ink-muted)]">
              Capture quick reminders here. Ask {buddyName} to read or expand them anytime.
            </div>
          ) : (
            notes.map((note) => (
              <div key={note.id} className="py-2.5 flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSendNoteToCommand(`Help me act on or expand this note: "${note.text}"`)}
                  className="text-left text-xs text-[var(--ink-secondary)] hover:text-[var(--accent-text)] leading-relaxed flex-1 min-w-0 cursor-pointer"
                  title="Send to Text Command"
                >
                  {note.text}
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSpeakText(note.text)}
                    className="p-1 text-[var(--ink-muted)] hover:text-[var(--accent-text)] cursor-pointer"
                    aria-label="Read note aloud"
                  >
                    <Volume2 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteNote(note.id)}
                    className="p-1 text-[var(--ink-muted)] hover:text-red-400 cursor-pointer"
                    aria-label="Delete note"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
};
