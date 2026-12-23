import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Send,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  type BuddySettings,
  type LiveLanguageMode,
  type ResponseStyle,
  STUDIO_IMAGES,
  type VoiceCommandRule,
  type WorkspaceTab,
} from '../types';
import { useLiveVoice } from '../hooks/useLiveVoice';
import { formatClockTime } from '../utils/audio';

interface LiveVoiceViewProps {
  settings: BuddySettings;
  commands: VoiceCommandRule[];
  onUpdateSettings: (patch: Partial<BuddySettings>) => void;
  onNavigate: (tab: WorkspaceTab) => void;
  onSendToImagine: (prompt: string) => void;
  onSendToVoice: (script: string) => void;
}

interface LiveVoiceOption {
  id: string;
  display_name: string;
  description?: string;
}

const FALLBACK_VOICES: LiveVoiceOption[] = [
  { id: 'Zephyr', display_name: 'Zephyr', description: 'Crisp, agile companion voice' },
  { id: 'Kore', display_name: 'Kore', description: 'Balanced, clear studio voice' },
  { id: 'Puck', display_name: 'Puck', description: 'Bright, friendly conversational voice' },
  { id: 'Charon', display_name: 'Charon', description: 'Calm, measured narrator voice' },
  { id: 'Fenrir', display_name: 'Fenrir', description: 'Warm, grounded desktop voice' },
];

const LANGUAGE_MODES: Array<{ id: LiveLanguageMode; label: string }> = [
  { id: 'auto', label: 'Auto-Mirror' },
  { id: 'hinglish', label: 'Hinglish' },
  { id: 'urdu', label: 'Urdu' },
  { id: 'hindi', label: 'Hindi' },
  { id: 'english', label: 'English' },
];

export const LiveVoiceView: React.FC<LiveVoiceViewProps> = ({
  settings,
  commands,
  onUpdateSettings,
  onNavigate,
  onSendToImagine,
  onSendToVoice,
}) => {
  const [voiceOptions, setVoiceOptions] = useState<LiveVoiceOption[]>(FALLBACK_VOICES);
  const [liveTextInput, setLiveTextInput] = useState('');
  const [personaDraft, setPersonaDraft] = useState(settings.persona);
  const [emblemFailed, setEmblemFailed] = useState(false);
  const captionsEndRef = useRef<HTMLDivElement | null>(null);

  const handleToolAction = (name: string, args: Record<string, unknown>) => {
    if (!settings.liveAutoNavigate) return;
    if (name === 'open_imagination_studio' && typeof args.prompt === 'string') {
      onSendToImagine(args.prompt);
      return;
    }
    if (name === 'open_voice_studio' && typeof args.script === 'string') {
      onSendToVoice(args.script);
      return;
    }
    if (name === 'switch_workspace_tab' && typeof args.tab === 'string') {
      const validTabs: WorkspaceTab[] = ['hub', 'live', 'text', 'voice', 'imagine'];
      if (validTabs.includes(args.tab as WorkspaceTab)) {
        onNavigate(args.tab as WorkspaceTab);
      }
    }
  };

  const live = useLiveVoice({
    settings,
    commands,
    onToolAction: handleToolAction,
  });

  useEffect(() => {
    let mounted = true;
    fetch('/api/live/voices')
      .then((res) => res.json())
      .then((data) => {
        if (mounted && Array.isArray(data?.voices) && data.voices.length > 0) {
          setVoiceOptions(data.voices);
        }
      })
      .catch(() => {
        // retain curated fallback voices
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    captionsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [live.captions.length]);

  const formatTimer = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const isCallActive = live.status === 'live' || live.status === 'connecting';

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveTextInput.trim()) return;
    live.sendLiveText(liveTextInput);
    setLiveTextInput('');
  };

  const handleApplyLivePersona = () => {
    const clean = personaDraft.trim();
    if (!clean) return;
    onUpdateSettings({ persona: clean });
    if (live.status === 'live') {
      live.pushLiveInstruction(
        `You are ${settings.buddyName}, a real-time laptop buddy assistant. Persona: ${clean}. Respond naturally in ${
          settings.liveLanguageMode === 'auto'
            ? 'the exact language the user speaks'
            : settings.liveLanguageMode
        }.`
      );
    }
  };

  const statusText =
    live.status === 'connecting'
      ? 'Connecting...'
      : live.status === 'live'
      ? live.isMuted
        ? `Muted · ${formatTimer(live.callSeconds)}`
        : live.isThinking
        ? `Thinking · ${formatTimer(live.callSeconds)}`
        : live.isModelSpeaking
        ? `${settings.buddyName} Speaking · ${formatTimer(live.callSeconds)}`
        : `Listening Live · ${formatTimer(live.callSeconds)}`
      : live.status === 'error'
      ? 'Connection Error'
      : 'Ready for Live Call';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Live Bidirectional Voice Call Stage */}
      <div className="lg:col-span-8 space-y-6">
        <div className="rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] p-6 sm:p-8 flex flex-col items-center text-center gap-6">
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-[var(--ink-muted)]">
            <span className="font-medium text-[var(--ink-primary)]">
              {settings.buddyName} Live Voice
            </span>
            <span aria-hidden="true">·</span>
            <span>Voice: {settings.liveVoice}</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{settings.liveLanguageMode === 'auto' ? 'Auto-Mirror Language' : settings.liveLanguageMode}</span>
            <span aria-hidden="true">·</span>
            <span className="text-[var(--accent-text)] font-medium">
              {live.callMode === 'turn' ? 'HTTPS Voice Call' : 'Live Stream'}
            </span>
          </div>

          {/* Interactive Jarvis Arc-HUD Companion Emblem */}
          <div className="relative flex items-center justify-center w-44 h-44">
            <svg
              viewBox="0 0 180 180"
              className="absolute inset-0 w-full h-full animate-hud-spin text-[var(--accent)] opacity-75 pointer-events-none"
              aria-hidden="true"
            >
              <circle
                cx="90"
                cy="90"
                r="84"
                fill="none"
                stroke="currentColor"
                strokeWidth="1"
                strokeDasharray="18 10 4 10"
              />
              <circle
                cx="90"
                cy="90"
                r="74"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeOpacity="0.45"
                strokeDasharray="48 22 12 18"
              />
            </svg>
            <div
              className={`absolute w-32 h-32 rounded-full border transition-transform duration-150 ${
                live.isModelSpeaking
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] hud-ring-glow'
                  : live.status === 'live' && !live.isMuted
                  ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border-line)]'
              }`}
              style={{
                transform: `scale(${
                  live.isModelSpeaking
                    ? 1 + live.outputLevel * 0.24
                    : live.status === 'live'
                    ? 1.04
                    : 1
                })`,
              }}
            />
            <div className="relative w-28 h-28 rounded-full overflow-hidden border border-[var(--accent-border)] bg-[var(--bg-elevated)] hud-ring-glow">
              {!emblemFailed ? (
                <img
                  src={STUDIO_IMAGES.emblem}
                  alt={`${settings.buddyName} live voice companion`}
                  referrerPolicy="no-referrer"
                  onError={() => setEmblemFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[var(--accent-text)]">
                  <Volume2 className="w-8 h-8" />
                </div>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <div
              className={`text-sm font-semibold tabular-nums ${
                live.status === 'live'
                  ? live.isMuted
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-[var(--accent-text)]'
                  : live.status === 'error'
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-[var(--ink-primary)]'
              }`}
            >
              {statusText}
            </div>
            <p className="text-xs text-[var(--ink-muted)] max-w-md">
              Talk naturally in real time—interrupt anytime just like a normal phone call. Speak in English, Hinglish, Urdu, or Hindi.
            </p>
          </div>

          {/* Real-time Mic Waveform */}
          <div
            className="w-full max-w-lg h-12 rounded-lg bg-[var(--bg-input)] border border-[var(--border-line)] px-4 flex items-center justify-between gap-1"
            aria-label="Live microphone input waveform"
          >
            {live.micBars.map((bar, idx) => (
              <div
                key={idx}
                className={`flex-1 rounded-sm transition-transform duration-75 ${
                  live.status === 'live' && !live.isMuted
                    ? 'bg-[var(--bar-active)]'
                    : 'bg-[var(--bar-idle)]'
                }`}
                style={{
                  height: '72%',
                  transform: `scaleY(${bar})`,
                }}
              />
            ))}
          </div>

          {/* Primary Call Controls */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            {!isCallActive ? (
              <button
                type="button"
                onClick={live.startLive}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] font-semibold text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Phone className="w-4 h-4" />
                Start Live Voice Call
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={live.toggleMute}
                  className={`inline-flex items-center gap-2 px-5 py-3 rounded-lg border text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    live.isMuted
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                      : 'bg-[var(--bg-input)] border-[var(--border-line)] text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {live.isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  {live.isMuted ? 'Unmute Mic' : 'Mute Mic'}
                </button>
                {live.callMode === 'turn' && live.status === 'live' && !live.isMuted && !live.isModelSpeaking && !live.isThinking && (
                  <button
                    type="button"
                    onClick={live.finishTurnNow}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    Done Speaking
                  </button>
                )}
                <button
                  type="button"
                  onClick={live.stopLive}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <PhoneOff className="w-4 h-4" />
                  End Call
                </button>
              </>
            )}
          </div>

          {live.error && (
            <div className="w-full max-w-lg px-4 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3 text-left">
              <span>{live.error}</span>
              <button
                type="button"
                onClick={live.clearError}
                className="font-medium underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {live.notice && (
            <div className="text-xs font-medium text-[var(--accent-text)]">
              {live.notice}
            </div>
          )}
        </div>

        {/* Live Transcript & Mid-Call Message Composer */}
        <div className="rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--border-line)] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Live Conversation Captions
            </h3>
            {live.captions.length > 0 && (
              <button
                type="button"
                onClick={live.clearCaptions}
                className="inline-flex items-center gap-1 text-xs text-[#6B7280] hover:text-red-600 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            )}
          </div>

          <div className="p-5 h-60 overflow-y-auto space-y-3">
            {live.captions.length === 0 ? (
              <div className="h-full flex items-center justify-center text-center text-xs text-[var(--ink-muted)]">
                Start the live voice call to see real-time captions of both sides and executed voice commands.
              </div>
            ) : (
              live.captions.map((cap) => (
                <div
                  key={cap.id}
                  className={
                    cap.role === 'action'
                      ? 'text-xs text-[var(--accent-text)] py-1'
                      : 'text-sm leading-relaxed'
                  }
                >
                  {cap.role === 'action' ? (
                    <span className="font-medium">
                      {cap.text} · <span className="font-mono tabular-nums">{formatClockTime(cap.timestamp)}</span>
                    </span>
                  ) : (
                    <div>
                      <div className="text-xs text-[var(--ink-muted)] mb-0.5">
                        <span className="font-medium text-[var(--ink-primary)]">
                          {cap.role === 'user' ? 'You' : settings.buddyName}
                        </span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatClockTime(cap.timestamp)}</span>
                      </div>
                      <p className="text-[var(--ink-secondary)]">{cap.text}</p>
                    </div>
                  )}
                </div>
              ))
            )}
            <div ref={captionsEndRef} />
          </div>

          <form
            onSubmit={handleSendText}
            className="px-5 py-3 border-t border-[var(--border-line)] bg-[var(--bg-input)] flex items-center gap-2"
          >
            <input
              type="text"
              value={liveTextInput}
              onChange={(e) => setLiveTextInput(e.target.value)}
              disabled={live.status !== 'live'}
              placeholder={
                live.status === 'live'
                  ? 'Type a quick prompt mid-call...'
                  : 'Start a live call to send real-time messages'
              }
              className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-surface)] text-sm text-[var(--ink-primary)] disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={live.status !== 'live' || !liveTextInput.trim()}
              className="h-10 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] font-semibold text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              Send
            </button>
          </form>
        </div>
      </div>

      {/* Right: Live Voice Settings & Command Guide */}
      <div className="lg:col-span-4 space-y-6">
        <div className="rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] p-6 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Live Voice Settings
            </h3>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Voice and language changes apply on the next call start.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
              Live Companion Voice
            </label>
            <select
              value={settings.liveVoice}
              onChange={(e) => onUpdateSettings({ liveVoice: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)]"
            >
              {voiceOptions.map((voice) => (
                <option key={voice.id} value={voice.id}>
                  {voice.display_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
              Conversation Language Mode
            </label>
            <div className="flex flex-wrap gap-1.5">
              {LANGUAGE_MODES.map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => onUpdateSettings({ liveLanguageMode: mode.id })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    settings.liveLanguageMode === mode.id
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                      : 'bg-[var(--bg-input)] border-[var(--border-line)] text-[var(--ink-secondary)]'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
              Spoken Reply Pacing
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[var(--bg-input)] border border-[var(--border-line)]">
              {(['brief', 'balanced', 'detailed'] as ResponseStyle[]).map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => onUpdateSettings({ responseStyle: style })}
                  className={`py-1.5 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                    settings.responseStyle === style
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                      : 'text-[var(--ink-muted)]'
                  }`}
                >
                  {style}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-start gap-2.5 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={settings.liveAutoNavigate}
              onChange={(e) => onUpdateSettings({ liveAutoNavigate: e.target.checked })}
              className="mt-0.5 rounded accent-[var(--accent)] focus:ring-[var(--ring-focus)]"
            />
            <div>
              <div className="text-xs font-medium text-[var(--ink-primary)]">
                Execute live navigation commands
              </div>
              <div className="text-[11px] text-[var(--ink-muted)]">
                Allow spoken requests to open Imagination or Voice Studio automatically.
              </div>
            </div>
          </label>

          <div className="pt-2 border-t border-[var(--border-line)] space-y-2.5">
            <label className="block text-xs font-medium text-[var(--ink-secondary)]">
              Live Style Instruction
            </label>
            <textarea
              rows={2}
              value={personaDraft}
              onChange={(e) => setPersonaDraft(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-xs text-[var(--ink-primary)]"
            />
            <button
              type="button"
              onClick={handleApplyLivePersona}
              className="w-full py-2 rounded-lg border border-[var(--border-line)] text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              {live.status === 'live' ? 'Update Live Call Style' : 'Save Style Instruction'}
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] p-6 space-y-3">
          <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
            Live Voice Commands You Can Try
          </h3>
          <ul className="space-y-2 text-xs text-[var(--ink-secondary)] leading-relaxed">
            <li>&ldquo;Salam, aaj mere focus plan mein madad karo.&rdquo;</li>
            <li>&ldquo;Open Imagination and design a quiet studio desk.&rdquo;</li>
            <li>&ldquo;Switch to Voice Studio and prepare a welcome script.&rdquo;</li>
            <li>&ldquo;Summarize what we just discussed in two short sentences.&rdquo;</li>
          </ul>
        </div>
      </div>
    </div>
  );
};
