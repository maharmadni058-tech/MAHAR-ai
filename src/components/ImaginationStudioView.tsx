import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Trash2,
  Volume2,
} from 'lucide-react';
import { type ImaginationConcept } from '../types';
import {
  downloadSvgAsPng,
  downloadSvgFile,
  slugifyFilename,
  svgToDataUrl,
} from '../utils/audio';

interface ImaginationStudioViewProps {
  prefilledPrompt: string;
  onConsumePrefill: () => void;
  concepts: ImaginationConcept[];
  isSpeaking: boolean;
  onSaveConcept: (concept: ImaginationConcept) => void;
  onDeleteConcept: (id: string) => void;
  onSpeakText: (text: string) => void;
}

const STYLE_OPTIONS = [
  'Architectural Editorial',
  'Minimalist Vector',
  'Botanical Illustration',
  'Isometric Workspace',
  'Geometric Poster',
  'Atmospheric Landscape',
];

const MOOD_OPTIONS = [
  'Calm Morning Light',
  'Golden Hour Warmth',
  'Overcast Studio Softness',
  'Deep Evening Slate',
  'Crisp Daylight Clarity',
];

const ASPECT_OPTIONS: Array<'16:9' | '4:3' | '1:1' | '3:4'> = ['16:9', '4:3', '1:1', '3:4'];

const SAMPLE_PROMPTS = [
  'Quiet rooftop conservatory overlooking a coastal town at dawn with glass arches and ferns',
  'Modern architectural desk lamp casting warm light over a walnut table and sketchbooks',
  'Peaceful mountain train crossing a stone viaduct above misty pine valleys',
  'Calm circular reading courtyard with a reflecting pool and soft afternoon shadows',
];

export const ImaginationStudioView: React.FC<ImaginationStudioViewProps> = ({
  prefilledPrompt,
  onConsumePrefill,
  concepts,
  isSpeaking,
  onSaveConcept,
  onDeleteConcept,
  onSpeakText,
}) => {
  const [prompt, setPrompt] = useState(
    'Quiet architectural reading lounge with tall arched windows, indoor olive trees, and soft morning shadows across stone floors'
  );
  const [style, setStyle] = useState(STYLE_OPTIONS[0]);
  const [mood, setMood] = useState(MOOD_OPTIONS[0]);
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '4:3' | '1:1' | '3:4'>('16:9');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeConcept, setActiveConcept] = useState<ImaginationConcept | null>(concepts[0] ?? null);

  useEffect(() => {
    if (prefilledPrompt.trim()) {
      setPrompt(prefilledPrompt.trim());
      onConsumePrefill();
    }
  }, [prefilledPrompt, onConsumePrefill]);

  const handleGenerate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!prompt.trim() || isGenerating) return;
    setIsGenerating(true);
    setError(null);
    try {
      const response = await fetch('/api/imagine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          style,
          mood,
          aspectRatio,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data?.error || 'Could not generate visual concept.');
        return;
      }
      const nextConcept: ImaginationConcept = {
        id: `img-${Date.now()}`,
        prompt: prompt.trim(),
        style,
        mood,
        aspectRatio: data.aspectRatio || aspectRatio,
        title: data.title || 'Visual Concept',
        summary: data.summary || '',
        composition: data.composition || '',
        lighting: data.lighting || mood,
        palette: Array.isArray(data.palette) ? data.palette : [],
        promptVariations: Array.isArray(data.promptVariations) ? data.promptVariations : [],
        svgScene: data.svgScene || '',
        createdAt: Date.now(),
      };
      onSaveConcept(nextConcept);
      setActiveConcept(nextConcept);
    } catch {
      setError('Network error while generating your concept.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleExportPng = async () => {
    if (!activeConcept?.svgScene) return;
    setIsExportingPng(true);
    try {
      await downloadSvgAsPng(
        activeConcept.svgScene,
        activeConcept.aspectRatio,
        slugifyFilename(activeConcept.title)
      );
    } catch {
      setError('Could not rasterize SVG to PNG in this browser.');
    } finally {
      setIsExportingPng(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Controls */}
        <form
          onSubmit={handleGenerate}
          className="lg:col-span-5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] p-6 space-y-5"
        >
          <div>
            <h2 className="text-lg font-semibold text-[var(--ink-primary)]">
              Imagination Studio
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-1 leading-relaxed">
              Generate crisp editable vector scenes, structured art direction, color palettes, and production prompt packs ready for any image tool.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
              Scene Description
            </label>
            <textarea
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              maxLength={1500}
              placeholder="Describe the environment, subject, materials, and atmosphere..."
              className="w-full p-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)] leading-relaxed focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
            />
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--ink-muted)]">
              <span>Try:</span>
              {SAMPLE_PROMPTS.slice(0, 2).map((sample, i) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => setPrompt(sample)}
                  className="hover:text-[var(--accent-text)] underline decoration-dotted cursor-pointer"
                >
                  {i === 0 ? 'Coastal conservatory' : 'Warm desk lamp'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                Visual Style
              </label>
              <select
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)]"
              >
                {STYLE_OPTIONS.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                Lighting &amp; Mood
              </label>
              <select
                value={mood}
                onChange={(e) => setMood(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] text-sm text-[var(--ink-primary)]"
              >
                {MOOD_OPTIONS.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
              Canvas Aspect Ratio
            </label>
            <div className="grid grid-cols-4 gap-1.5 p-1 rounded-lg bg-[var(--bg-input)] border border-[var(--border-line)]">
              {ASPECT_OPTIONS.map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => setAspectRatio(ratio)}
                  className={`py-1.5 rounded-md text-xs font-mono tabular-nums font-medium transition-colors cursor-pointer ${
                    aspectRatio === ratio
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {ratio}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="px-3.5 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={!prompt.trim() || isGenerating}
            className="w-full h-11 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] font-semibold text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <ImageIcon className="w-4 h-4" />
            {isGenerating ? 'Composing Scene & Brief...' : 'Generate Concept & Vector Scene'}
          </button>

          <p className="text-[11px] text-[var(--ink-muted)] leading-relaxed">
            Vector scene illustrations and concept prompt packs run directly without a paid image billing key.
          </p>
        </form>

        {/* Right Canvas & Art Direction */}
        <div className="lg:col-span-7 space-y-6">
          <div className="rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] overflow-hidden">
            {isGenerating ? (
              <div className="aspect-[16/9] bg-[var(--bg-input)] flex flex-col items-center justify-center p-8 text-center gap-3">
                <div className="w-10 h-10 rounded-full border-2 border-[var(--accent-border)] border-t-transparent animate-spin" />
                <div className="text-sm font-medium text-[var(--ink-primary)]">
                  Drawing layered vector scene and art direction...
                </div>
                <p className="text-xs text-[var(--ink-muted)]">
                  Crafting palette, lighting notes, and four prompt variations.
                </p>
              </div>
            ) : activeConcept?.svgScene ? (
              <>
                <div className="bg-[var(--bg-input)] p-4 flex items-center justify-center border-b border-[var(--border-line)]">
                  <img
                    src={svgToDataUrl(activeConcept.svgScene)}
                    alt={activeConcept.title}
                    className="max-h-[420px] w-auto rounded-lg border border-[var(--border-line)] object-contain"
                  />
                </div>
                <div className="p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-lg font-semibold text-[var(--ink-primary)]">
                        {activeConcept.title}
                      </h3>
                      <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                        {activeConcept.style} · {activeConcept.mood} · {activeConcept.aspectRatio}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onSpeakText(`${activeConcept.title}. ${activeConcept.summary}. Lighting direction: ${activeConcept.lighting}.`)
                        }
                        disabled={isSpeaking}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-line)] text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        Read Brief
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadSvgFile(activeConcept.svgScene, slugifyFilename(activeConcept.title))}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-line)] text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        SVG
                      </button>
                      <button
                        type="button"
                        onClick={handleExportPng}
                        disabled={isExportingPng}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--cta-solid)] text-[var(--cta-solid-ink)] text-xs font-medium hover:opacity-90 cursor-pointer disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {isExportingPng ? 'Saving...' : 'PNG'}
                      </button>
                    </div>
                  </div>

                  <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
                    {activeConcept.summary}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[var(--border-line)] text-xs">
                    <div>
                      <span className="font-medium text-[var(--ink-primary)]">Composition</span>
                      <p className="text-[var(--ink-muted)] mt-1 leading-relaxed">
                        {activeConcept.composition}
                      </p>
                    </div>
                    <div>
                      <span className="font-medium text-[var(--ink-primary)]">Lighting Direction</span>
                      <p className="text-[var(--ink-muted)] mt-1 leading-relaxed">
                        {activeConcept.lighting}
                      </p>
                    </div>
                  </div>

                  {/* Color Palette */}
                  {activeConcept.palette.length > 0 && (
                    <div className="space-y-2.5 pt-2 border-t border-[var(--border-line)]">
                      <div className="text-xs font-medium text-[var(--ink-primary)]">
                        Color Palette
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                        {activeConcept.palette.map((swatch, idx) => (
                          <button
                            key={`${swatch.hex}-${idx}`}
                            type="button"
                            onClick={() => handleCopy(`hex-${idx}`, swatch.hex)}
                            className="text-left group cursor-pointer"
                            title={`Copy ${swatch.hex}`}
                          >
                            <div
                              className="h-12 rounded-lg border border-[var(--border-line)]"
                              style={{ backgroundColor: swatch.hex }}
                            />
                            <div className="mt-1.5 text-[11px] font-medium text-[var(--ink-primary)] truncate">
                              {swatch.name}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-[var(--ink-muted)] flex items-center gap-1">
                              <span>{copiedKey === `hex-${idx}` ? 'Copied' : swatch.hex}</span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Production Prompt Variations */}
                  {activeConcept.promptVariations.length > 0 && (
                    <div className="space-y-2.5 pt-2 border-t border-[var(--border-line)]">
                      <div className="text-xs font-medium text-[var(--ink-primary)]">
                        Production Prompt Pack
                      </div>
                      <div className="divide-y divide-[var(--border-line)]">
                        {activeConcept.promptVariations.map((variation, idx) => (
                          <div key={`${variation.label}-${idx}`} className="py-3 first:pt-1 last:pb-0 flex items-start justify-between gap-4">
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-[var(--ink-primary)]">
                                {variation.label}
                              </div>
                              <p className="text-xs text-[var(--ink-muted)] mt-1 leading-relaxed">
                                {variation.prompt}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopy(`var-${idx}`, variation.prompt)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] shrink-0 cursor-pointer"
                            >
                              {copiedKey === `var-${idx}` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              {copiedKey === `var-${idx}` ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="aspect-[16/9] bg-[var(--bg-input)] flex flex-col items-center justify-center p-8 text-center">
                <ImageIcon className="w-8 h-8 text-[#94A3B8] mb-3" />
                <h3 className="text-base font-semibold text-[var(--ink-primary)]">
                  Your visual studio is ready
                </h3>
                <p className="text-xs text-[var(--ink-muted)] mt-1.5 max-w-sm leading-relaxed">
                  Describe any scene on the left and click Generate Concept to create a vector illustration, palette, lighting plan, and prompt pack.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Saved Concepts Strip */}
      {concepts.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Saved Concepts ({concepts.length})
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {concepts.map((item) => (
              <div
                key={item.id}
                className={`rounded-xl border overflow-hidden bg-[var(--bg-surface)] transition-colors ${
                  activeConcept?.id === item.id
                    ? 'border-[var(--accent-border)]'
                    : 'border-[var(--border-line)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveConcept(item)}
                  className="w-full text-left cursor-pointer"
                >
                  <div className="aspect-[16/10] bg-[var(--bg-input)] overflow-hidden border-b border-[var(--border-line)]">
                    <img
                      src={svgToDataUrl(item.svgScene)}
                      alt={item.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-3">
                    <div className="text-xs font-semibold text-[var(--ink-primary)] truncate">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-[var(--ink-muted)] truncate mt-0.5">
                      {item.style} · {item.aspectRatio}
                    </div>
                  </div>
                </button>
                <div className="px-3 pb-2.5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      if (activeConcept?.id === item.id) {
                        const remaining = concepts.filter((c) => c.id !== item.id);
                        setActiveConcept(remaining[0] ?? null);
                      }
                      onDeleteConcept(item.id);
                    }}
                    className="p-1 text-[#6B7280] hover:text-red-600 cursor-pointer"
                    aria-label={`Delete ${item.title}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
