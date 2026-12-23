import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Image as ImageIcon,
  Mic,
  MicOff,
  Send,
  Trash2,
  Volume2,
} from 'lucide-react';
import { type BuddySettings, type ChatMessage } from '../types';
import { useVoiceCapture } from '../hooks/useVoiceCapture';
import { formatClockTime } from '../utils/audio';

interface TextCommandViewProps {
  settings: BuddySettings;
  messages: ChatMessage[];
  isProcessing: boolean;
  isSpeaking: boolean;
  error: string | null;
  onClearError: () => void;
  onSendMessage: (text: string, source: 'text' | 'voice') => void;
  onSpeakText: (text: string) => void;
  onSendToImagine: (prompt: string) => void;
  onSendToVoice: (script: string) => void;
  onClearHistory: () => void;
}

const SUGGESTED_COMMANDS = [
  'Plan a productive 3-hour study block with short breaks',
  'Draft a clear email asking to reschedule a Friday meeting',
  'Imagine a peaceful rooftop reading lounge at sunset',
  'Write a short welcoming voiceover script for a product demo',
];

export const TextCommandView: React.FC<TextCommandViewProps> = ({
  settings,
  messages,
  isProcessing,
  isSpeaking,
  error,
  onClearError,
  onSendMessage,
  onSpeakText,
  onSendToImagine,
  onSendToVoice,
  onClearHistory,
}) => {
  const [input, setInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const voice = useVoiceCapture({
    useServerTranscribe: settings.useServerTranscribe,
    language: settings.defaultLanguage,
    onTranscript: (text) => {
      onSendMessage(text, 'voice');
    },
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isProcessing]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isProcessing) return;
    setInput('');
    onSendMessage(trimmed, 'text');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-128px)] min-h-[540px] rounded-xl border border-[var(--border-line)] bg-[var(--bg-surface)] overflow-hidden">
      {/* Compact Workspace Sub-Header */}
      <div className="px-6 py-4 border-b border-[var(--border-line)] flex items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-[var(--ink-primary)] truncate">
            {settings.buddyName} Command Thread
          </h2>
          <p className="text-xs text-[var(--ink-muted)]">
            Style: <span className="capitalize">{settings.responseStyle}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            Voice: {settings.defaultVoice}
            <span className="mx-1.5" aria-hidden="true">·</span>
            Auto-speak: {settings.autoSpeak ? 'On' : 'Off'}
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--ink-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Thread
          </button>
        )}
      </div>

      {/* Scrollable Conversation Area */}
      <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-xl mx-auto py-8">
            <h3 className="text-xl font-semibold text-[var(--ink-primary)]">
              Ready for your next command
            </h3>
            <p className="text-sm text-[var(--ink-muted)] mt-2 leading-relaxed">
              Type a question, draft request, or planning task below—or click the microphone button to speak directly to {settings.buddyName}.
            </p>
            <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3 w-full text-left">
              {SUGGESTED_COMMANDS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => onSendMessage(suggestion, 'text')}
                  className="p-3.5 rounded-lg border border-[var(--border-line)] bg-[var(--bg-input)] hover:border-[var(--accent-border)] text-xs text-[var(--ink-secondary)] leading-relaxed transition-colors cursor-pointer"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-3xl w-full sm:w-auto ${
                  msg.role === 'user'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] font-medium rounded-xl px-4 py-3'
                    : 'bg-[var(--bg-input)] border border-[var(--border-line)] text-[var(--ink-primary)] rounded-xl px-5 py-4'
                }`}
              >
                <div
                  className={`flex items-center gap-2 text-xs mb-1.5 ${
                    msg.role === 'user' ? 'text-[var(--accent-contrast)]/80' : 'text-[var(--ink-muted)]'
                  }`}
                >
                  <span className="font-medium">
                    {msg.role === 'user' ? 'You' : msg.title || settings.buddyName}
                  </span>
                  {msg.source === 'voice' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Voice input</span>
                    </>
                  )}
                  {msg.intent && msg.role === 'assistant' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{msg.intent}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatClockTime(msg.timestamp)}</span>
                </div>

                <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.text}</p>

                {msg.role === 'assistant' && (
                  <div className="mt-3 pt-3 border-t border-[var(--border-line)] flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSpeakText(msg.text)}
                      disabled={isSpeaking}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Speak Reply
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(msg.id, msg.text)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                    >
                      {copiedId === msg.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedId === msg.id ? 'Copied' : 'Copy'}
                    </button>
                    {msg.intent === 'imagine' && msg.actionPrompt && (
                      <button
                        type="button"
                        onClick={() => onSendToImagine(msg.actionPrompt || msg.text)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--accent-text)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        Open in Imagination
                      </button>
                    )}
                    {msg.intent === 'speak' && msg.actionPrompt && (
                      <button
                        type="button"
                        onClick={() => onSendToVoice(msg.actionPrompt || msg.text)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--accent-text)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        Open in Voice Studio
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))
        )}

        {isProcessing && (
          <div className="flex justify-start">
            <div className="rounded-xl border border-[var(--border-line)] bg-[var(--bg-input)] px-5 py-4 space-y-2 w-72">
              <div className="text-xs text-[var(--ink-muted)]">{settings.buddyName} is working...</div>
              <div className="h-3 rounded bg-[var(--bg-hover)] animate-pulse w-full" />
              <div className="h-3 rounded bg-[var(--bg-hover)] animate-pulse w-4/5" />
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Inline Error Banner */}
      {(error || voice.error) && (
        <div className="mx-6 mb-3 px-4 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{error || voice.error}</span>
          <button
            type="button"
            onClick={() => {
              onClearError();
              voice.clearError();
            }}
            className="font-medium underline cursor-pointer whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="px-6 py-4 border-t border-[var(--border-line)] bg-[var(--bg-input)] flex items-end gap-3 shrink-0"
      >
        <button
          type="button"
          onClick={voice.toggleRecording}
          disabled={voice.isTranscribing || isProcessing}
          className={`h-11 px-3.5 rounded-lg border text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
            voice.isRecording
              ? 'bg-red-600 border-red-600 text-white hover:bg-red-700'
              : 'bg-[var(--bg-surface)] border-[var(--border-line)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]'
          }`}
          title="Dictate voice command"
          aria-label="Dictate voice command"
        >
          {voice.isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          <span className="hidden sm:inline">
            {voice.isRecording ? 'Stop' : voice.isTranscribing ? 'Working' : 'Speak'}
          </span>
        </button>

        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={1}
          placeholder={`Write a command for ${settings.buddyName}... (Enter to send, Shift+Enter for new line)`}
          className="flex-1 min-w-0 min-h-[44px] max-h-36 py-2.5 px-3.5 rounded-lg border border-[var(--border-line)] bg-[var(--bg-surface)] text-sm text-[var(--ink-primary)] placeholder-[var(--ink-muted)] resize-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
        />

        <button
          type="submit"
          disabled={!input.trim() || isProcessing}
          className="h-11 px-5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] font-semibold text-sm font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Send className="w-4 h-4" />
          Send
        </button>
      </form>
    </div>
  );
};
