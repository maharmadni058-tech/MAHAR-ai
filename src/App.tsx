import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Menu,
  MessageSquare,
  Mic,
  Monitor,
  Phone,
  Search,
  Settings,
  Volume2,
  X,
} from 'lucide-react';
import {
  type BuddySettings,
  type ChatMessage,
  DEFAULT_SETTINGS,
  DEFAULT_VOICE_COMMANDS,
  type ImaginationConcept,
  type MissionNote,
  type ThemeMode,
  type VoiceClip,
  type VoiceCommandRule,
  type WorkspaceTab,
} from './types';
import { buildAudioDataUrl } from './utils/audio';
import { apiPostJson } from './utils/api';
import { playHudChime } from './utils/chimes';
import { CommandHub } from './components/CommandHub';
import { CommandPalette } from './components/CommandPalette';
import { TextCommandView } from './components/TextCommandView';
import { VoiceStudioView } from './components/VoiceStudioView';
import { ImaginationStudioView } from './components/ImaginationStudioView';
import { LiveVoiceView } from './components/LiveVoiceView';
import { SettingsModal } from './components/SettingsModal';

const STORAGE_KEYS = {
  settings: 'atlas_buddy_settings_v1',
  commands: 'atlas_buddy_commands_v1',
  messages: 'atlas_buddy_messages_v1',
  concepts: 'atlas_buddy_concepts_v1',
  notes: 'atlas_buddy_notes_v1',
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string; icon: typeof Mic }> = [
  { id: 'hub', label: 'Command Hub', icon: Mic },
  { id: 'live', label: 'Live Voice', icon: Phone },
  { id: 'text', label: 'Text Command', icon: MessageSquare },
  { id: 'voice', label: 'Voice Studio', icon: Volume2 },
  { id: 'imagine', label: 'Imagination', icon: ImageIcon },
];

const TAB_TITLES: Record<WorkspaceTab, { section: string; description: string }> = {
  hub: {
    section: 'Command Hub',
    description: 'Voice setup, triggers, and quick command dispatch',
  },
  live: {
    section: 'Live Voice',
    description: 'Real-time two-way voice conversation and live commands',
  },
  text: {
    section: 'Text Command',
    description: 'Multi-turn conversation with voice dictation and reply speech',
  },
  voice: {
    section: 'Voice Studio',
    description: 'Single-speaker narration and expressive two-speaker scripts',
  },
  imagine: {
    section: 'Imagination',
    description: 'Art direction, color palettes, prompt packs, and vector scenes',
  },
};

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('hub');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [settings, setSettings] = useState<BuddySettings>(() => {
    const saved = readStorage<Partial<BuddySettings> & { theme?: string }>(STORAGE_KEYS.settings, {});
    const rawTheme = saved.theme;
    const isExplicit = localStorage.getItem('atlas_buddy_theme_explicit_v3') === '1';
    const validTheme: ThemeMode =
      isExplicit && (rawTheme === 'jarvis' || rawTheme === 'cyber' || rawTheme === 'light')
        ? rawTheme
        : 'jarvis';
    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      theme: validTheme,
    };
  });
  const [commands, setCommands] = useState<VoiceCommandRule[]>(() =>
    readStorage<VoiceCommandRule[]>(STORAGE_KEYS.commands, DEFAULT_VOICE_COMMANDS)
  );
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    readStorage<ChatMessage[]>(STORAGE_KEYS.messages, [])
  );
  const [concepts, setConcepts] = useState<ImaginationConcept[]>(() =>
    readStorage<ImaginationConcept[]>(STORAGE_KEYS.concepts, [])
  );
  const [notes, setNotes] = useState<MissionNote[]>(() =>
    readStorage<MissionNote[]>(STORAGE_KEYS.notes, [])
  );
  // Keep generated WAV blobs in session memory to avoid exceeding localStorage quota
  const [clips, setClips] = useState<VoiceClip[]>([]);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [externalTimerTrigger, setExternalTimerTrigger] = useState<{ minutes: number; nonce: number } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [prefilledImaginePrompt, setPrefilledImaginePrompt] = useState('');
  const [prefilledVoiceScript, setPrefilledVoiceScript] = useState('');
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  // Sync Tailwind v4 class-based dark mode + tactical data-theme on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', settings.theme);
    if (settings.theme === 'light') {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }
  }, [settings.theme]);

  // Global Ctrl+K / Cmd+K Command Palette shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(notes.slice(0, 50)));
    } catch {
      // ignore storage quota errors
    }
  }, [notes]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    } catch {
      // ignore storage quota errors
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.commands, JSON.stringify(commands));
    } catch {
      // ignore storage quota errors
    }
  }, [commands]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.messages, JSON.stringify(messages.slice(-40)));
    } catch {
      // ignore storage quota errors
    }
  }, [messages]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.concepts, JSON.stringify(concepts.slice(0, 12)));
    } catch {
      // ignore storage quota errors
    }
  }, [concepts]);

  const stopAudio = useCallback(() => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current = null;
    }
    setIsSpeaking(false);
  }, []);

  const speakText = useCallback(
    async (text: string, silentOnError = false) => {
      const clean = text.trim();
      if (!clean) return;
      stopAudio();
      setIsSpeaking(true);
      if (!silentOnError) {
        setCommandError(null);
      }
      try {
        const result = await apiPostJson<{ audioBase64?: string; mimeType?: string }>(
          '/api/tts/single',
          {
            text: clean.slice(0, 1200),
            voice: settings.defaultVoice,
            language: settings.defaultLanguage,
            style: 'Clear, calm, helpful laptop assistant',
          },
          { timeoutMs: 60000, retries: 1 }
        );
        if (!result.ok || !result.data?.audioBase64) {
          if (!silentOnError) {
            setCommandError(result.error || 'Could not play spoken reply.');
          }
          setIsSpeaking(false);
          return;
        }
        const url = buildAudioDataUrl(result.data.audioBase64, result.data.mimeType || 'audio/wav');
        const audio = new Audio(url);
        audioPlayerRef.current = audio;
        audio.onended = () => setIsSpeaking(false);
        audio.onerror = () => setIsSpeaking(false);
        await audio.play();
      } catch {
        setIsSpeaking(false);
      }
    },
    [settings.defaultLanguage, settings.defaultVoice, stopAudio]
  );

  const handleDispatchCommand = useCallback(
    async (text: string, source: 'voice' | 'text', matchedRule?: VoiceCommandRule) => {
      const clean = text.trim();
      if (!clean) return;

      // Direct routing when a trigger targets Imagination or Voice Studio
      if (matchedRule?.actionType === 'imagine') {
        setPrefilledImaginePrompt(clean);
        setActiveTab('imagine');
        return;
      }
      if (matchedRule?.actionType === 'voice') {
        setPrefilledVoiceScript(clean);
        setActiveTab('voice');
        if (matchedRule.autoSpeak) {
          speakText(clean);
        }
        return;
      }

      const userMsg: ChatMessage = {
        id: `msg-u-${Date.now()}`,
        role: 'user',
        text: clean,
        source,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setIsProcessing(true);
      setCommandError(null);

      try {
        const recentHistory = messages.slice(-8).map((m) => ({
          role: m.role,
          text: m.text,
        }));
        const result = await apiPostJson<{
          reply?: string;
          title?: string;
          intent?: ChatMessage['intent'];
          actionPrompt?: string;
        }>(
          '/api/command',
          {
            message: clean,
            history: recentHistory,
            buddyName: settings.buddyName,
            persona: settings.persona,
            responseStyle: settings.responseStyle,
            source,
          },
          { timeoutMs: 45000, retries: 1 }
        );
        if (!result.ok || !result.data) {
          setCommandError(result.error || 'Could not process command.');
          return;
        }
        const data = result.data;
        const assistantMsg: ChatMessage = {
          id: `msg-a-${Date.now()}`,
          role: 'assistant',
          text: data.reply || 'Done.',
          title: data.title || settings.buddyName,
          intent: data.intent || 'answer',
          actionPrompt: data.actionPrompt || '',
          timestamp: Date.now(),
        };
        setMessages((prev) => [...prev, assistantMsg]);

        const shouldSpeak = matchedRule ? matchedRule.autoSpeak : settings.autoSpeak;
        if (shouldSpeak && assistantMsg.text) {
          speakText(assistantMsg.text, true);
        }
      } finally {
        setIsProcessing(false);
      }
    },
    [messages, settings, speakText]
  );

  const triggerFocusTimer = useCallback((minutes: number) => {
    setExternalTimerTrigger({ minutes, nonce: Date.now() });
  }, []);

  // Optional Hands-Free Wake Phrase listener using browser SpeechRecognition
  useEffect(() => {
    if (!settings.handsFreeWake || activeTab === 'live') return;
    const w = window as unknown as {
      SpeechRecognition?: new () => unknown;
      webkitSpeechRecognition?: new () => unknown;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) return;

    let active = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let rec: any = null;
    try {
      rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = false;
      rec.lang = settings.defaultLanguage || 'en-US';
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rec.onresult = (event: any) => {
        const wake = settings.wakePhrase.trim().toLowerCase();
        if (!wake) return;
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (!event.results[i].isFinal) continue;
          const phrase = String(event.results[i][0].transcript || '').trim();
          const idx = phrase.toLowerCase().indexOf(wake);
          if (idx >= 0) {
            const remainder = phrase.slice(idx + wake.length).replace(/^[\s,.:;]+/, '').trim();
            playHudChime('activate', settings.chimesEnabled);
            if (remainder) {
              const lower = remainder.toLowerCase();
              const matched = commands.find((cmd) => lower.includes(cmd.phrase.toLowerCase()));
              handleDispatchCommand(matched ? matched.template : remainder, 'voice', matched);
            } else {
              speakText(`Yes, I am listening.`);
            }
          }
        }
      };
      rec.onerror = (ev: { error?: string }) => {
        if (ev?.error === 'network' || ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
          active = false;
        }
      };
      rec.onend = () => {
        if (active) {
          setTimeout(() => {
            if (active && rec) {
              try {
                rec.start();
              } catch {
                // ignore restart race
              }
            }
          }, 400);
        }
      };
      rec.start();
    } catch {
      // ignore unsupported browser error
    }

    return () => {
      active = false;
      if (rec) {
        try {
          rec.stop();
        } catch {
          // ignore
        }
      }
    };
  }, [activeTab, commands, handleDispatchCommand, settings.chimesEnabled, settings.defaultLanguage, settings.handsFreeWake, settings.wakePhrase, speakText]);

  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === 'assistant');

  const updateSettings = (patch: Partial<BuddySettings>) => {
    if (patch.theme) {
      try {
        localStorage.setItem('atlas_buddy_theme_explicit_v3', '1');
      } catch {
        // ignore
      }
    }
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const handleNavClick = (tab: WorkspaceTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const headerMeta = TAB_TITLES[activeTab];

  return (
    <div className="min-h-screen flex text-[var(--ink-primary)]">
      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Workstation Sidebar (248px) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-[248px] bg-[var(--bg-surface)] border-r border-[var(--border-line)] flex flex-col justify-between transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-5 space-y-6">
          {/* Single-Element Brand Wordmark */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => handleNavClick('hub')}
              className="text-lg font-bold tracking-tight text-[var(--ink-primary)] console-mono whitespace-nowrap shrink-0 cursor-pointer"
            >
              Atlas Buddy
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1.5 rounded-md text-[var(--ink-muted)] hover:bg-[var(--bg-hover)]"
              aria-label="Close navigation"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="space-y-1" aria-label="Primary workspace navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                      : 'border-transparent text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Quiet Controls & Theme Switcher */}
        <div className="p-4 border-t border-[var(--border-line)] space-y-3">
          <div className="space-y-1.5">
            <div className="px-1 flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
              <Monitor className="w-3.5 h-3.5" />
              <span>Theme Mode</span>
            </div>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[var(--bg-input)] border border-[var(--border-line)]">
              {([
                { id: 'jarvis', label: 'Jarvis' },
                { id: 'cyber', label: 'Cyber' },
                { id: 'light', label: 'Light' },
              ] as Array<{ id: ThemeMode; label: string }>).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => updateSettings({ theme: option.id })}
                  className={`py-1.5 rounded-md text-[11px] font-medium console-mono transition-colors cursor-pointer whitespace-nowrap ${
                    settings.theme === option.id
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3">
              <Search className="w-4 h-4 shrink-0" />
              <span>Command Palette</span>
            </span>
            <span className="text-[10px] console-mono text-[var(--ink-muted)]">Ctrl+K</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span>Assistant Setup</span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean One-Row Top Bar */}
        <header className="h-16 px-4 sm:px-8 border-b border-[var(--border-line)] bg-[var(--bg-surface)] flex items-center justify-between gap-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-[var(--ink-muted)] console-mono text-xs hidden sm:inline">Workspace</span>
              <span className="text-[var(--ink-muted)] hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-[var(--ink-primary)] truncate">
                {headerMeta.section}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {isSpeaking ? (
              <button
                type="button"
                onClick={stopAudio}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                Stop Audio
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="px-4 py-2 rounded-lg bg-[var(--cta-solid)] text-[var(--cta-solid-ink)] text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                Setup Preferences
              </button>
            )}
          </div>
        </header>

        {/* Scrollable Workspace Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-[1280px] w-full mx-auto">
          {activeTab === 'hub' && (
            <CommandHub
              settings={settings}
              commands={commands}
              notes={notes}
              externalTimerTrigger={externalTimerTrigger}
              isProcessing={isProcessing}
              isSpeaking={isSpeaking}
              error={commandError}
              onClearError={() => setCommandError(null)}
              lastReply={
                lastAssistantMsg
                  ? {
                      title: lastAssistantMsg.title || settings.buddyName,
                      text: lastAssistantMsg.text,
                      intent: lastAssistantMsg.intent || 'answer',
                      timestamp: lastAssistantMsg.timestamp,
                    }
                  : null
              }
              onDispatchCommand={handleDispatchCommand}
              onSpeakText={speakText}
              onAddCommand={(rule) =>
                setCommands((prev) => [...prev, { ...rule, id: `cmd-${Date.now()}` }])
              }
              onDeleteCommand={(id) =>
                setCommands((prev) => prev.filter((item) => item.id !== id))
              }
              onToggleCommandAutoSpeak={(id) =>
                setCommands((prev) =>
                  prev.map((item) =>
                    item.id === id ? { ...item, autoSpeak: !item.autoSpeak } : item
                  )
                )
              }
              onAddNote={(text) =>
                setNotes((prev) => [{ id: `note-${Date.now()}`, text, createdAt: Date.now() }, ...prev].slice(0, 50))
              }
              onDeleteNote={(id) =>
                setNotes((prev) => prev.filter((n) => n.id !== id))
              }
              onStartTimer={triggerFocusTimer}
              onOpenPalette={() => setPaletteOpen(true)}
              onNavigate={setActiveTab}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          )}

          {activeTab === 'live' && (
            <LiveVoiceView
              settings={settings}
              commands={commands}
              onUpdateSettings={updateSettings}
              onNavigate={setActiveTab}
              onSendToImagine={(prompt) => {
                setPrefilledImaginePrompt(prompt);
                setActiveTab('imagine');
              }}
              onSendToVoice={(script) => {
                setPrefilledVoiceScript(script);
                setActiveTab('voice');
              }}
            />
          )}

          {activeTab === 'text' && (
            <TextCommandView
              settings={settings}
              messages={messages}
              isProcessing={isProcessing}
              isSpeaking={isSpeaking}
              error={commandError}
              onClearError={() => setCommandError(null)}
              onSendMessage={(text, source) => handleDispatchCommand(text, source)}
              onSpeakText={speakText}
              onSendToImagine={(prompt) => {
                setPrefilledImaginePrompt(prompt);
                setActiveTab('imagine');
              }}
              onSendToVoice={(script) => {
                setPrefilledVoiceScript(script);
                setActiveTab('voice');
              }}
              onClearHistory={() => setMessages([])}
            />
          )}

          {activeTab === 'voice' && (
            <VoiceStudioView
              settings={settings}
              prefilledScript={prefilledVoiceScript}
              onConsumePrefill={() => setPrefilledVoiceScript('')}
              clips={clips}
              onSaveClip={(clip) => setClips((prev) => [clip, ...prev].slice(0, 15))}
              onDeleteClip={(id) => setClips((prev) => prev.filter((c) => c.id !== id))}
            />
          )}

          {activeTab === 'imagine' && (
            <ImaginationStudioView
              prefilledPrompt={prefilledImaginePrompt}
              onConsumePrefill={() => setPrefilledImaginePrompt('')}
              concepts={concepts}
              isSpeaking={isSpeaking}
              onSaveConcept={(concept) => setConcepts((prev) => [concept, ...prev].slice(0, 12))}
              onDeleteConcept={(id) => setConcepts((prev) => prev.filter((c) => c.id !== id))}
              onSpeakText={speakText}
            />
          )}
        </main>
      </div>

      <CommandPalette
        isOpen={paletteOpen}
        buddyName={settings.buddyName}
        commands={commands}
        onClose={() => setPaletteOpen(false)}
        onNavigate={setActiveTab}
        onRunCommand={(rule) => handleDispatchCommand(rule.template, 'text', rule)}
        onStartTimer={triggerFocusTimer}
        onSwitchTheme={(theme) => updateSettings({ theme })}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <SettingsModal
        isOpen={settingsOpen}
        settings={settings}
        onUpdate={updateSettings}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
