import React, { useEffect, useState } from 'react';
import {
  Download,
  Play,
  Plus,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  type BuddySettings,
  LANGUAGE_OPTIONS,
  VOICE_PROFILES,
  type VoiceClip,
  type VoiceName,
} from '../types';
import {
  buildAudioDataUrl,
  downloadDataUrl,
  formatClockTime,
  slugifyFilename,
} from '../utils/audio';

interface VoiceStudioViewProps {
  settings: BuddySettings;
  prefilledScript: string;
  onConsumePrefill: () => void;
  clips: VoiceClip[];
  onSaveClip: (clip: VoiceClip) => void;
  onDeleteClip: (id: string) => void;
}

interface DialogueLine {
  id: string;
  speaker: string;
  style: string;
  text: string;
}

const STYLE_PRESETS = [
  'Calm, clear laptop companion',
  'Warm, professional presenter',
  'Crisp documentary narrator',
  'Cheerful, energetic host',
  'Soft, thoughtful storyteller',
];

export const VoiceStudioView: React.FC<VoiceStudioViewProps> = ({
  settings,
  prefilledScript,
  onConsumePrefill,
  clips,
  onSaveClip,
  onDeleteClip,
}) => {
  const [mode, setMode] = useState<'single' | 'dialogue'>('single');
  const [singleText, setSingleText] = useState(
    'Welcome back to your workspace. Your priorities are organized, and I am ready to help you draft, plan, or create whenever you speak.'
  );
  const [selectedVoice, setSelectedVoice] = useState<VoiceName>(settings.defaultVoice);
  const [selectedLanguage, setSelectedLanguage] = useState(settings.defaultLanguage);
  const [deliveryStyle, setDeliveryStyle] = useState(STYLE_PRESETS[0]);

  // Dual-speaker dialogue state
  const [speakerOneName, setSpeakerOneName] = useState('Atlas');
  const [speakerOneVoice, setSpeakerOneVoice] = useState<VoiceName>('Puck');
  const [speakerTwoName, setSpeakerTwoName] = useState('Maya');
  const [speakerTwoVoice, setSpeakerTwoVoice] = useState<VoiceName>('Kore');
  const [dialogueLines, setDialogueLines] = useState<DialogueLine[]>([
    {
      id: 'ln-1',
      speaker: 'Atlas',
      style: 'Warm, articulate studio host',
      text: 'Morning check-in. <breath> Want to review your three focus blocks for today?',
    },
    {
      id: 'ln-2',
      speaker: 'Maya',
      style: 'Calm, curious partner',
      text: 'Yes, |mhm| let us start with the client proposal and leave design review for this afternoon.',
    },
  ]);

  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeClip, setActiveClip] = useState<VoiceClip | null>(clips[0] ?? null);

  useEffect(() => {
    if (prefilledScript.trim()) {
      setMode('single');
      setSingleText(prefilledScript.trim());
      onConsumePrefill();
    }
  }, [prefilledScript, onConsumePrefill]);

  const handleGenerateSingle = async () => {
    if (!singleText.trim() || isGenerating) return;
    setIsGenerating(true);
    setError(null);
    try {
      const response = await fetch('/api/tts/single', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: singleText.trim(),
          voice: selectedVoice,
          language: selectedLanguage,
          style: deliveryStyle,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data?.error || 'Voice generation failed.');
        return;
      }
      const audioDataUrl = buildAudioDataUrl(data.audioBase64, data.mimeType || 'audio/wav');
      const newClip: VoiceClip = {
        id: `clip-${Date.now()}`,
        label: singleText.trim().slice(0, 38) + (singleText.trim().length > 38 ? '...' : ''),
        textPreview: singleText.trim(),
        mode: 'single',
        voiceLabel: `${selectedVoice} · ${selectedLanguage}`,
        audioDataUrl,
        createdAt: Date.now(),
      };
      onSaveClip(newClip);
      setActiveClip(newClip);
    } catch {
      setError('Network error while generating speech.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerateDialogue = async () => {
    const cleanLines = dialogueLines.filter((l) => l.text.trim());
    if (cleanLines.length === 0 || isGenerating) return;
    setIsGenerating(true);
    setError(null);
    try {
      const response = await fetch('/api/tts/dialogue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          speakers: [
            { speaker: speakerOneName.trim() || 'Speaker 1', voice: speakerOneVoice },
            { speaker: speakerTwoName.trim() || 'Speaker 2', voice: speakerTwoVoice },
          ],
          lines: cleanLines.map((l) => ({
            speaker: l.speaker,
            style: l.style,
            text: l.text,
          })),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data?.error || 'Dialogue generation failed.');
        return;
      }
      const audioDataUrl = buildAudioDataUrl(data.audioBase64, data.mimeType || 'audio/wav');
      const newClip: VoiceClip = {
        id: `clip-${Date.now()}`,
        label: `${speakerOneName} & ${speakerTwoName} Dialogue`,
        textPreview: cleanLines.map((l) => `${l.speaker}: ${l.text}`).join(' '),
        mode: 'dialogue',
        voiceLabel: `${speakerOneVoice} + ${speakerTwoVoice}`,
        audioDataUrl,
        createdAt: Date.now(),
      };
      onSaveClip(newClip);
      setActiveClip(newClip);
    } catch {
      setError('Network error while generating dialogue audio.');
    } finally {
      setIsGenerating(false);
    }
  };

  const addDialogueLine = () => {
    const lastSpeaker = dialogueLines[dialogueLines.length - 1]?.speaker;
    const nextSpeaker = lastSpeaker === speakerOneName ? speakerTwoName : speakerOneName;
    setDialogueLines((prev) => [
      ...prev,
      {
        id: `ln-${Date.now()}`,
        speaker: nextSpeaker,
        style: 'Natural conversational tone',
        text: '',
      },
    ]);
  };

  const updateLine = (id: string, patch: Partial<DialogueLine>) => {
    setDialogueLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const insertCue = (id: string, cue: string) => {
    setDialogueLines((prev) =>
      prev.map((l) => (l.id === id ? { ...l, text: `${l.text}${l.text && !l.text.endsWith(' ') ? ' ' : ''}${cue} ` } : l))
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Voice Generator Controls */}
      <div className="lg:col-span-8 rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-[var(--ink-primary)]">
              Voice Generation Studio
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Synthesize crisp 24kHz WAV narration or direct expressive two-speaker dialogues.
            </p>
          </div>
          <div className="inline-flex items-center p-1 rounded-lg bg-[var(--bg-input)] border border-[var(--border-line)]">
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'single'
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              Single Voice
            </button>
            <button
              type="button"
              onClick={() => setMode('dialogue')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'dialogue'
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              Dialogue &amp; Design
            </button>
          </div>
        </div>

        {mode === 'single' ? (
          <div className="space-y-5">
            {/* Voice Profile Selector */}
            <div>
              <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-2">
                Voice Persona
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                {VOICE_PROFILES.map((voice) => {
                  const active = selectedVoice === voice.id;
                  return (
                    <button
                      key={voice.id}
                      type="button"
                      onClick={() => setSelectedVoice(voice.id)}
                      className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-line)] bg-[var(--bg-input)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className={`text-sm font-semibold ${active ? 'text-[var(--accent-text)]' : 'text-[var(--ink-primary)]'}`}>
                        {voice.name}
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)] mt-0.5 leading-snug">
                        {voice.tone}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                  Delivery Style
                </label>
                <input
                  type="text"
                  value={deliveryStyle}
                  onChange={(e) => setDeliveryStyle(e.target.value)}
                  placeholder="Describe tone, pacing, and mood"
                  className="w-full h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
                />
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--ink-muted)]">
                  {STYLE_PRESETS.slice(0, 3).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setDeliveryStyle(preset)}
                      className="hover:text-[var(--accent-text)] underline decoration-dotted cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                  Language
                </label>
                <select
                  value={selectedLanguage}
                  onChange={(e) => setSelectedLanguage(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
                >
                  {LANGUAGE_OPTIONS.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-[var(--ink-secondary)]">
                  Narration Script
                </label>
                <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                  {singleText.length} / 2500
                </span>
              </div>
              <textarea
                rows={5}
                value={singleText}
                onChange={(e) => setSingleText(e.target.value)}
                maxLength={2500}
                placeholder="Type what your assistant should say..."
                className="w-full p-3.5 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)] leading-relaxed focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
              />
            </div>

            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={handleGenerateSingle}
                disabled={!singleText.trim() || isGenerating}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] font-semibold text-sm font-medium transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Volume2 className="w-4 h-4" />
                {isGenerating ? 'Generating Speech...' : 'Generate WAV Audio'}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Dual Speaker Setup */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg bg-[var(--bg-input)] border border-[var(--border-line)] space-y-2.5">
                <span className="text-xs font-medium text-[var(--ink-muted)]">Speaker 1</span>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={speakerOneName}
                    onChange={(e) => setSpeakerOneName(e.target.value)}
                    className="h-9 px-2.5 rounded-md border border-[var(--border-line)] bg-[var(--bg-surface)] text-sm text-[var(--ink-primary)]"
                  />
                  <select
                    value={speakerOneVoice}
                    onChange={(e) => setSpeakerOneVoice(e.target.value as VoiceName)}
                    className="h-9 px-2.5 rounded-md border border-[var(--border-line)] bg-[var(--bg-surface)] text-sm text-[var(--ink-primary)]"
                  >
                    {VOICE_PROFILES.map((v) => (
                      <option key={v.id} value={v.id}>{v.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="p-4 rounded-lg bg-[var(--bg-input)] border border-[var(--border-line)] space-y-2.5">
                <span className="text-xs font-medium text-[var(--ink-muted)]">Speaker 2</span>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={speakerTwoName}
                    onChange={(e) => setSpeakerTwoName(e.target.value)}
                    className="h-9 px-2.5 rounded-md border border-[var(--border-line)] bg-[var(--bg-surface)] text-sm text-[var(--ink-primary)]"
                  />
                  <select
                    value={speakerTwoVoice}
                    onChange={(e) => setSpeakerTwoVoice(e.target.value as VoiceName)}
                    className="h-9 px-2.5 rounded-md border border-[var(--border-line)] bg-[var(--bg-surface)] text-sm text-[var(--ink-primary)]"
                  >
                    {VOICE_PROFILES.map((v) => (
                      <option key={v.id} value={v.id}>{v.name}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Dialogue Lines */}
            <div className="space-y-3">
              {dialogueLines.map((line, index) => (
                <div
                  key={line.id}
                  className="p-4 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] space-y-3"
                >
                  <div className="flex flex-wrap items-center gap-2 justify-between">
                    <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                      <span className="text-xs font-mono tabular-nums text-[#6B7280] w-5">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <select
                        value={line.speaker}
                        onChange={(e) => updateLine(line.id, { speaker: e.target.value })}
                        className="h-8 px-2.5 rounded-md border border-[var(--border-line)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--ink-primary)]"
                      >
                        <option value={speakerOneName}>{speakerOneName}</option>
                        <option value={speakerTwoName}>{speakerTwoName}</option>
                      </select>
                      <input
                        type="text"
                        value={line.style}
                        onChange={(e) => updateLine(line.id, { style: e.target.value })}
                        placeholder="Delivery direction"
                        className="flex-1 min-w-[120px] h-8 px-2.5 rounded-md border border-[var(--border-line)] bg-[var(--bg-surface)] text-xs text-[var(--ink-secondary)]"
                      />
                    </div>
                    {dialogueLines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setDialogueLines((prev) => prev.filter((l) => l.id !== line.id))}
                        className="p-1.5 rounded-md text-[#6B7280] hover:text-red-600 cursor-pointer"
                        aria-label="Remove line"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    value={line.text}
                    onChange={(e) => updateLine(line.id, { text: e.target.value })}
                    placeholder="Line dialogue..."
                    className="w-full p-2.5 rounded-md border border-[var(--border-line)] bg-[var(--bg-surface)] text-sm text-[var(--ink-primary)]"
                  />
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--ink-muted)]">
                    <span>Insert cue:</span>
                    {['<breath>', '<laugh>', '|mhm|', '|yeah|'].map((cue) => (
                      <button
                        key={cue}
                        type="button"
                        onClick={() => insertCue(line.id, cue)}
                        className="font-mono hover:text-[var(--accent-text)] underline decoration-dotted cursor-pointer"
                      >
                        {cue}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={addDialogueLine}
                disabled={dialogueLines.length >= 12}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[var(--border-line)] text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Line
              </button>
              <button
                type="button"
                onClick={handleGenerateDialogue}
                disabled={isGenerating}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] font-semibold text-sm font-medium transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Volume2 className="w-4 h-4" />
                {isGenerating ? 'Rendering Dialogue...' : 'Generate Dialogue WAV'}
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="px-4 py-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
      </div>

      {/* Right: Player & Recent Voice Clips */}
      <div className="lg:col-span-4 space-y-6">
        <div className="rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] p-6 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
            Active Audio Output
          </h3>
          {activeClip ? (
            <div className="space-y-4">
              <div>
                <div className="text-sm font-medium text-[var(--ink-primary)]">
                  {activeClip.label}
                </div>
                <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                  {activeClip.voiceLabel} · {activeClip.mode === 'dialogue' ? 'Dialogue' : 'Single'}
                </div>
              </div>
              <audio
                key={activeClip.id}
                controls
                src={activeClip.audioDataUrl}
                className="w-full h-10"
              />
              <button
                type="button"
                onClick={() => downloadDataUrl(activeClip.audioDataUrl, `${slugifyFilename(activeClip.label)}.wav`)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-[var(--border-line)] text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download WAV (24kHz)
              </button>
            </div>
          ) : (
            <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
              Generate speech on the left to preview playback and download the finished WAV audio file.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Recent Recordings
            </h3>
            <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
              {clips.length}
            </span>
          </div>
          {clips.length === 0 ? (
            <p className="text-xs text-[var(--ink-muted)]">
              Saved audio renders from this session will appear here.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-line)]">
              {clips.map((clip) => (
                <div
                  key={clip.id}
                  className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => setActiveClip(clip)}
                    className="min-w-0 flex-1 text-left cursor-pointer group"
                  >
                    <div
                      className={`text-xs font-medium truncate ${
                        activeClip?.id === clip.id
                          ? 'text-[var(--accent-text)]'
                          : 'text-[var(--ink-primary)] group-hover:text-[var(--accent-text)]'
                      }`}
                    >
                      {clip.label}
                    </div>
                    <div className="text-[11px] text-[var(--ink-muted)] font-mono tabular-nums mt-0.5">
                      {clip.voiceLabel} · {formatClockTime(clip.createdAt)}
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveClip(clip)}
                      className="p-1.5 rounded-md text-[#6B7280] hover:text-[var(--accent-text)] cursor-pointer"
                      aria-label={`Play ${clip.label}`}
                    >
                      <Play className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeClip?.id === clip.id) setActiveClip(null);
                        onDeleteClip(clip.id);
                      }}
                      className="p-1.5 rounded-md text-[#6B7280] hover:text-red-600 cursor-pointer"
                      aria-label={`Delete ${clip.label}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
