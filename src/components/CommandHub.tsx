import React, { useState } from 'react';
import {
  ArrowUpRight,
  Clock,
  Mic,
  MicOff,
  Phone,
  Play,
  Plus,
  Search,
  Send,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  type BuddySettings,
  type MissionNote,
  STUDIO_IMAGES,
  type VoiceCommandRule,
  type WorkspaceTab,
} from '../types';
import { useVoiceCapture } from '../hooks/useVoiceCapture';
import { playHudChime } from '../utils/chimes';
import { JarvisToolsPanel } from './JarvisToolsPanel';

interface CommandHubProps {
  settings: BuddySettings;
  commands: VoiceCommandRule[];
  notes: MissionNote[];
  externalTimerTrigger: { minutes: number; nonce: number } | null;
  isProcessing: boolean;
  isSpeaking: boolean;
  error: string | null;
  onClearError: () => void;
  lastReply: { title: string; text: string; intent: string; timestamp: number } | null;
  onDispatchCommand: (text: string, source: 'voice' | 'text', matchedRule?: VoiceCommandRule) => void;
  onSpeakText: (text: string) => void;
  onAddCommand: (rule: Omit<VoiceCommandRule, 'id'>) => void;
  onDeleteCommand: (id: string) => void;
  onToggleCommandAutoSpeak: (id: string) => void;
  onAddNote: (text: string) => void;
  onDeleteNote: (id: string) => void;
  onStartTimer: (minutes: number) => void;
  onOpenPalette: () => void;
  onNavigate: (tab: WorkspaceTab) => void;
  onOpenSettings: () => void;
}

export const CommandHub: React.FC<CommandHubProps> = ({
  settings,
  commands,
  notes,
  externalTimerTrigger,
  isProcessing,
  isSpeaking,
  error,
  onClearError,
  lastReply,
  onDispatchCommand,
  onSpeakText,
  onAddCommand,
  onDeleteCommand,
  onToggleCommandAutoSpeak,
  onAddNote,
  onDeleteNote,
  onStartTimer,
  onOpenPalette,
  onNavigate,
  onOpenSettings,
}) => {
  const [quickText, setQuickText] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newPhrase, setNewPhrase] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newActionType, setNewActionType] = useState<'text' | 'imagine' | 'voice'>('text');
  const [newTemplate, setNewTemplate] = useState('');
  const [newAutoSpeak, setNewAutoSpeak] = useState(true);
  const [emblemFailed, setEmblemFailed] = useState(false);

  const handleVoiceTranscript = (transcript: string) => {
    playHudChime('confirm', settings.chimesEnabled);
    const lower = transcript.toLowerCase();
    const matched = commands.find((cmd) => lower.includes(cmd.phrase.toLowerCase()));
    if (matched) {
      onDispatchCommand(matched.template || transcript, 'voice', matched);
    } else {
      onDispatchCommand(transcript, 'voice');
    }
  };

  const voice = useVoiceCapture({
    useServerTranscribe: settings.useServerTranscribe,
    language: settings.defaultLanguage,
    onTranscript: handleVoiceTranscript,
  });

  const handleCoreClick = () => {
    if (!voice.isRecording) {
      playHudChime('activate', settings.chimesEnabled);
    }
    voice.toggleRecording();
  };

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickText.trim();
    if (!trimmed) return;
    setQuickText('');
    playHudChime('confirm', settings.chimesEnabled);
    const lower = trimmed.toLowerCase();
    const matched = commands.find((cmd) => lower.includes(cmd.phrase.toLowerCase()));
    onDispatchCommand(trimmed, 'text', matched);
  };

  const handleCreateRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPhrase.trim() || !newLabel.trim() || !newTemplate.trim()) return;
    onAddCommand({
      phrase: newPhrase.trim(),
      label: newLabel.trim(),
      actionType: newActionType,
      template: newTemplate.trim(),
      autoSpeak: newAutoSpeak,
    });
    setNewPhrase('');
    setNewLabel('');
    setNewTemplate('');
    setNewActionType('text');
    setNewAutoSpeak(true);
    setShowAddForm(false);
  };

  const handleMorningProtocol = () => {
    playHudChime('activate', settings.chimesEnabled);
    const now = new Date();
    const greeting =
      now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening';
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const prompt = `${greeting}. It is ${timeStr}. Give me a crisp Jarvis-style executive briefing with 3 focused priorities for this session and a brief motivating close.`;
    onDispatchCommand(prompt, 'text');
  };

  const formatTimer = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const coreStateLabel = voice.isRecording
    ? `Listening · ${formatTimer(voice.elapsedSeconds)}`
    : voice.isTranscribing
    ? 'Transcribing'
    : isProcessing
    ? 'Processing'
    : isSpeaking
    ? 'Speaking'
    : 'Standby';

  return (
    <div className="space-y-7">
      {/* Jarvis Main HUD Stage: Interactive Arc-Reactor Core + Protocols */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Arc-Core Command Deck */}
        <div className="lg:col-span-7 hud-panel rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] p-6 sm:p-8 flex flex-col justify-between gap-6 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs console-mono text-[var(--ink-muted)]">
              <span className="text-[var(--accent-text)] font-medium">{settings.buddyName} Console</span>
              <span aria-hidden="true">·</span>
              <span>Wake: &ldquo;{settings.wakePhrase}&rdquo;</span>
              <span aria-hidden="true">·</span>
              <span>Voice: {settings.defaultVoice}</span>
            </div>
            <span
              className={`text-xs font-medium console-mono tabular-nums ${
                voice.isRecording
                  ? 'text-red-400'
                  : voice.isTranscribing || isProcessing || isSpeaking
                  ? 'text-[var(--accent-text)]'
                  : 'text-[var(--ink-muted)]'
              }`}
            >
              {coreStateLabel}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-7">
            {/* Clickable Multi-Ring Jarvis Arc Reactor Core */}
            <button
              type="button"
              onClick={handleCoreClick}
              disabled={voice.isTranscribing || isProcessing}
              aria-label={voice.isRecording ? 'Stop voice command' : 'Activate voice command'}
              className="relative flex items-center justify-center w-44 h-44 shrink-0 cursor-pointer group disabled:opacity-70 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] rounded-full"
            >
              <svg
                viewBox="0 0 200 200"
                className="absolute inset-0 w-full h-full animate-hud-spin text-[var(--accent)] opacity-80"
                aria-hidden="true"
              >
                <circle
                  cx="100"
                  cy="100"
                  r="94"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1"
                  strokeDasharray="24 10 4 10 12 8"
                />
                <circle
                  cx="100"
                  cy="100"
                  r="82"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeOpacity="0.45"
                  strokeDasharray="6 10"
                />
              </svg>
              <svg
                viewBox="0 0 200 200"
                className="absolute inset-0 w-full h-full animate-hud-spin-reverse text-[var(--accent-text)] opacity-60"
                aria-hidden="true"
              >
                <circle
                  cx="100"
                  cy="100"
                  r="72"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeDasharray="34 26 8 22"
                />
              </svg>
              <div
                className={`relative w-28 h-28 rounded-full overflow-hidden border-2 transition-transform duration-150 hud-ring-glow ${
                  voice.isRecording
                    ? 'border-red-500 scale-105'
                    : 'border-[var(--accent)] group-hover:scale-105'
                }`}
                style={
                  voice.isRecording
                    ? { transform: `scale(${1.02 + voice.audioLevel * 0.18})` }
                    : undefined
                }
              >
                {!emblemFailed ? (
                  <img
                    src={STUDIO_IMAGES.emblem}
                    alt={`${settings.buddyName} core`}
                    referrerPolicy="no-referrer"
                    onError={() => setEmblemFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-[var(--bg-elevated)] flex items-center justify-center text-[var(--accent-text)]">
                    <Mic className="w-8 h-8" />
                  </div>
                )}
                <div
                  className={`absolute inset-0 flex flex-col items-center justify-center transition-colors ${
                    voice.isRecording ? 'bg-red-950/60' : 'bg-[#030811]/45 group-hover:bg-[#030811]/30'
                  }`}
                >
                  {voice.isRecording ? (
                    <MicOff className="w-6 h-6 text-white" />
                  ) : (
                    <Mic className="w-6 h-6 text-[var(--accent-text)]" />
                  )}
                  <span className="text-[10px] console-mono font-semibold text-white mt-1">
                    {voice.isRecording ? 'Stop' : 'Speak'}
                  </span>
                </div>
              </div>
            </button>

            <div className="flex-1 text-center sm:text-left space-y-3 min-w-0">
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--ink-primary)]">
                At your service, ready for your command
              </h1>
              <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
                Click the core to issue a voice command, start a real-time Live Voice call, or launch a workspace protocol below.
              </p>

              {/* Quick Protocol Buttons */}
              <div className="pt-1 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate('live')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5" />
                  Live Voice Call
                </button>
                <button
                  type="button"
                  onClick={handleMorningProtocol}
                  disabled={isProcessing}
                  className="hud-btn-accent inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  Daily Briefing
                </button>
                <button
                  type="button"
                  onClick={() => onStartTimer(25)}
                  className="hud-btn-accent inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5" />
                  Focus 25m
                </button>
                <button
                  type="button"
                  onClick={onOpenPalette}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-[var(--border-line)] text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  Ctrl+K
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Waveform & Direct Command Dispatch */}
        <div className="lg:col-span-5 hud-panel rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] p-6 flex flex-col justify-between gap-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                Direct Command Link
              </h2>
              <p className="text-xs text-[var(--ink-muted)] mt-1 leading-relaxed">
                Speak via the Arc Core or type any command, trigger phrase, or question below.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenSettings}
              className="text-xs console-mono text-[var(--accent-text)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Configure
            </button>
          </div>

          {/* Live Microphone Bar Meter */}
          <div
            className="h-20 rounded-lg bg-[var(--bg-input)] border border-[var(--border-line)] px-4 flex items-center justify-between gap-1"
            aria-label="Microphone input level meter"
          >
            {voice.levels.map((level, index) => (
              <div
                key={index}
                className={`flex-1 rounded-sm transition-transform duration-75 ${
                  voice.isRecording ? 'bg-[var(--bar-active)]' : 'bg-[var(--bar-idle)]'
                }`}
                style={{
                  height: '72%',
                  transform: `scaleY(${Math.max(0.12, Math.min(1, level))})`,
                }}
              />
            ))}
          </div>

          {(voice.error || error) && (
            <div className="flex items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-lg px-3 py-2">
              <span>{voice.error || error}</span>
              <button
                type="button"
                onClick={() => {
                  voice.clearError();
                  onClearError();
                }}
                className="font-medium underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          <form onSubmit={handleQuickSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={quickText}
              onChange={(e) => setQuickText(e.target.value)}
              placeholder={`Issue command to ${settings.buddyName}...`}
              className="flex-1 min-w-0 h-11 px-3.5 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)] placeholder-[var(--ink-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
            />
            <button
              type="submit"
              disabled={!quickText.trim() || isProcessing}
              className="h-11 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] font-semibold text-sm inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Run
            </button>
          </form>
        </div>
      </div>

      {/* Latest Buddy Response Strip */}
      {lastReply && (
        <div className="hud-panel rounded-xl border border-[var(--accent-border)] bg-[var(--bg-surface)] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                <span className="font-medium text-[var(--accent-text)]">{lastReply.title}</span>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{lastReply.intent}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {new Date(lastReply.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              <p className="text-sm text-[var(--ink-secondary)] leading-relaxed max-w-4xl">
                {lastReply.text}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onSpeakText(lastReply.text)}
                disabled={isSpeaking}
                className="hud-btn-accent inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <Volume2 className="w-3.5 h-3.5" />
                {isSpeaking ? 'Speaking...' : 'Read Aloud'}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('text')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[var(--accent-text)] hover:bg-[var(--accent-soft)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Thread
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Real Jarvis Tools: Local Briefing + Focus Timer + Mission Notes */}
      <JarvisToolsPanel
        buddyName={settings.buddyName}
        chimesEnabled={settings.chimesEnabled}
        isSpeaking={isSpeaking}
        notes={notes}
        externalTimerTrigger={externalTimerTrigger}
        onAddNote={onAddNote}
        onDeleteNote={onDeleteNote}
        onSpeakText={onSpeakText}
        onSendNoteToCommand={(prompt) => {
          onNavigate('text');
          onDispatchCommand(prompt, 'text');
        }}
      />

      {/* Voice Command Triggers & Setup Table */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-[var(--ink-primary)]">
              Voice Command Triggers
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mt-0.5">
              Spoken phrases automatically match these actions and route directly to text, speech, or visual concepts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="hud-btn-accent inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {showAddForm ? 'Close Form' : 'Add Trigger'}
          </button>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleCreateRule}
            className="hud-panel rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] p-6 grid grid-cols-1 md:grid-cols-12 gap-4"
          >
            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                Spoken Phrase
              </label>
              <input
                type="text"
                required
                value={newPhrase}
                onChange={(e) => setNewPhrase(e.target.value)}
                placeholder="e.g. standup summary"
                className="w-full h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                Display Name
              </label>
              <input
                type="text"
                required
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="e.g. Standup Summary"
                className="w-full h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                Destination
              </label>
              <select
                value={newActionType}
                onChange={(e) => setNewActionType(e.target.value as 'text' | 'imagine' | 'voice')}
                className="w-full h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
              >
                <option value="text">Text Command</option>
                <option value="voice">Voice Studio</option>
                <option value="imagine">Imagination</option>
              </select>
            </div>
            <div className="md:col-span-4">
              <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                Command Template
              </label>
              <input
                type="text"
                required
                value={newTemplate}
                onChange={(e) => setNewTemplate(e.target.value)}
                placeholder="Prompt or script executed when triggered"
                className="w-full h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
              />
            </div>
            <div className="md:col-span-12 flex flex-wrap items-center justify-between gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-[var(--ink-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newAutoSpeak}
                  onChange={(e) => setNewAutoSpeak(e.target.checked)}
                  className="rounded accent-[var(--accent)] focus:ring-[var(--ring-focus)]"
                />
                Automatically speak assistant reply aloud
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-4 py-2 rounded-lg text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] font-semibold text-xs cursor-pointer"
                >
                  Save Trigger
                </button>
              </div>
            </div>
          </form>
        )}

        <div className="hud-panel rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-line)] text-xs font-medium text-[var(--ink-muted)] console-mono">
                  <th className="py-3 px-5">Command</th>
                  <th className="py-3 px-5">Spoken Phrase</th>
                  <th className="py-3 px-5">Destination</th>
                  <th className="py-3 px-5">Auto-Speak</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-line)] text-sm">
                {commands.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 px-5 text-center text-sm text-[var(--ink-muted)]">
                      No voice triggers configured yet. Click &ldquo;Add Trigger&rdquo; to create your first custom command.
                    </td>
                  </tr>
                ) : (
                  commands.map((cmd) => (
                    <tr
                      key={cmd.id}
                      className="hover:bg-[var(--bg-hover)] transition-colors"
                    >
                      <td className="py-3 px-5">
                        <div className="font-medium text-[var(--ink-primary)]">{cmd.label}</div>
                        <div className="text-xs text-[var(--ink-muted)] truncate max-w-xs">
                          {cmd.template}
                        </div>
                      </td>
                      <td className="py-3 px-5 font-mono text-xs text-[var(--accent-text)] whitespace-nowrap">
                        &ldquo;{cmd.phrase}&rdquo;
                      </td>
                      <td className="py-3 px-5 text-xs text-[var(--ink-secondary)] capitalize whitespace-nowrap">
                        {cmd.actionType === 'imagine'
                          ? 'Imagination Studio'
                          : cmd.actionType === 'voice'
                          ? 'Voice Studio'
                          : 'Text Command'}
                      </td>
                      <td className="py-3 px-5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onToggleCommandAutoSpeak(cmd.id)}
                          className={`text-xs font-medium console-mono cursor-pointer transition-colors ${
                            cmd.autoSpeak ? 'text-[var(--accent-text)]' : 'text-[var(--ink-muted)]'
                          }`}
                        >
                          {cmd.autoSpeak ? 'Enabled' : 'Off'}
                        </button>
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onDispatchCommand(cmd.template, 'text', cmd)}
                            disabled={isProcessing}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)] transition-colors cursor-pointer disabled:opacity-50"
                            title={`Run ${cmd.label}`}
                          >
                            <Play className="w-3 h-3" />
                            Run
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteCommand(cmd.id)}
                            className="p-1.5 rounded-md text-[var(--ink-muted)] hover:text-red-400 hover:bg-red-950/30 transition-colors cursor-pointer"
                            title={`Delete ${cmd.label}`}
                            aria-label={`Delete ${cmd.label}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
};
