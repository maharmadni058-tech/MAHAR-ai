import React from 'react';
import { X } from 'lucide-react';
import {
  type BuddySettings,
  LANGUAGE_OPTIONS,
  type ResponseStyle,
  type ThemeMode,
  VOICE_PROFILES,
  type VoiceName,
} from '../types';

interface SettingsModalProps {
  isOpen: boolean;
  settings: BuddySettings;
  onUpdate: (patch: Partial<BuddySettings>) => void;
  onClose: () => void;
}

const THEME_OPTIONS: Array<{ id: ThemeMode; label: string; desc: string }> = [
  { id: 'jarvis', label: 'Jarvis HUD', desc: 'Midnight arc-blue console' },
  { id: 'cyber', label: 'Cyber Emerald', desc: 'Obsidian green terminal' },
  { id: 'light', label: 'Daylight', desc: 'Clean bright workspace' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  settings,
  onUpdate,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Assistant Setup Settings"
    >
      <div className="w-full max-w-lg rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[var(--border-line)] flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink-primary)]">
              Buddy Assistant Setup
            </h2>
            <p className="text-xs text-[var(--ink-muted)]">
              Theme and voice preferences save automatically in your browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          <div>
            <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-2">
              Workspace Theme
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {THEME_OPTIONS.map((opt) => {
                const active = settings.theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ theme: opt.id })}
                    className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                        : 'bg-[var(--bg-input)] border-[var(--border-line)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div
                      className={`text-xs font-semibold console-mono ${
                        active ? 'text-[var(--accent-text)]' : 'text-[var(--ink-primary)]'
                      }`}
                    >
                      {opt.label}
                    </div>
                    <div className="text-[11px] text-[var(--ink-muted)] mt-0.5">
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-[var(--ink-muted)]">
                Quickly apply classic British butler Jarvis settings.
              </p>
              <button
                type="button"
                onClick={() =>
                  onUpdate({
                    buddyName: 'Jarvis',
                    wakePhrase: 'Hey Jarvis',
                    persona:
                      'Composed, razor-sharp, polite desktop assistant styled after a classic British AI butler. Speaks concisely and gets things done immediately.',
                    defaultVoice: 'Charon',
                    liveVoice: 'Charon',
                    autoSpeak: true,
                    chimesEnabled: true,
                    theme: 'jarvis',
                  })
                }
                className="hud-btn-accent px-3 py-1.5 rounded-lg text-[11px] font-medium console-mono whitespace-nowrap shrink-0 cursor-pointer"
              >
                Apply Jarvis Preset
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                Assistant Name
              </label>
              <input
                type="text"
                value={settings.buddyName}
                onChange={(e) => onUpdate({ buddyName: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                Wake Phrase Label
              </label>
              <input
                type="text"
                value={settings.wakePhrase}
                onChange={(e) => onUpdate({ wakePhrase: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
              Personality &amp; Behavior
            </label>
            <textarea
              rows={2}
              value={settings.persona}
              onChange={(e) => onUpdate({ persona: e.target.value })}
              className="w-full p-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                Default Voice
              </label>
              <select
                value={settings.defaultVoice}
                onChange={(e) => onUpdate({ defaultVoice: e.target.value as VoiceName })}
                className="w-full h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)]"
              >
                {VOICE_PROFILES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} — {v.tone}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                Default Language
              </label>
              <select
                value={settings.defaultLanguage}
                onChange={(e) => onUpdate({ defaultLanguage: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)]"
              >
                {LANGUAGE_OPTIONS.map((lang) => (
                  <option key={lang.code} value={lang.code}>{lang.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                Live Call Language
              </label>
              <select
                value={settings.liveLanguageMode}
                onChange={(e) => onUpdate({ liveLanguageMode: e.target.value as BuddySettings['liveLanguageMode'] })}
                className="w-full h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)]"
              >
                <option value="auto">Auto-Mirror (English / Urdu / Hindi)</option>
                <option value="hinglish">Hinglish (Mixed Hindi/Urdu + English)</option>
                <option value="urdu">Urdu</option>
                <option value="hindi">Hindi</option>
                <option value="english">English</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                Live Call Voice
              </label>
              <select
                value={settings.liveVoice}
                onChange={(e) => onUpdate({ liveVoice: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)]"
              >
                {VOICE_PROFILES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} — {v.tone}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
              Reply Style
            </label>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[var(--bg-input)] border border-[var(--border-line)]">
              {(['brief', 'balanced', 'detailed'] as ResponseStyle[]).map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => onUpdate({ responseStyle: style })}
                  className={`py-2 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                    settings.responseStyle === style
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {style}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 pt-1">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.autoSpeak}
                onChange={(e) => onUpdate({ autoSpeak: e.target.checked })}
                className="mt-0.5 rounded accent-[var(--accent)]"
              />
              <div>
                <div className="text-xs font-medium text-[var(--ink-primary)]">
                  Auto-speak assistant replies
                </div>
                <div className="text-[11px] text-[var(--ink-muted)]">
                  Automatically synthesize and play speech after each voice or text response.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.chimesEnabled}
                onChange={(e) => onUpdate({ chimesEnabled: e.target.checked })}
                className="mt-0.5 rounded accent-[var(--accent)]"
              />
              <div>
                <div className="text-xs font-medium text-[var(--ink-primary)]">
                  HUD acoustic chimes
                </div>
                <div className="text-[11px] text-[var(--ink-muted)]">
                  Play subtle confirmation chimes when activating commands or completing timers.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.handsFreeWake}
                onChange={(e) => onUpdate({ handsFreeWake: e.target.checked })}
                className="mt-0.5 rounded accent-[var(--accent)]"
              />
              <div>
                <div className="text-xs font-medium text-[var(--ink-primary)]">
                  Hands-free wake phrase listener
                </div>
                <div className="text-[11px] text-[var(--ink-muted)]">
                  Continuously listen for &ldquo;{settings.wakePhrase}&rdquo; using browser speech recognition when supported.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.useServerTranscribe}
                onChange={(e) => onUpdate({ useServerTranscribe: e.target.checked })}
                className="mt-0.5 rounded accent-[var(--accent)]"
              />
              <div>
                <div className="text-xs font-medium text-[var(--ink-primary)]">
                  High-accuracy studio transcription
                </div>
                <div className="text-[11px] text-[var(--ink-muted)]">
                  Process recorded audio on the server for stronger noise resilience and multilingual accuracy.
                </div>
              </div>
            </label>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-[var(--border-line)] bg-[var(--bg-input)] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
