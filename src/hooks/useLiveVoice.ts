import { useCallback, useEffect, useRef, useState } from 'react';
import { type BuddySettings, type VoiceCommandRule } from '../types';

export type LiveConnectionState = 'idle' | 'connecting' | 'live' | 'error';
export type LiveCallMode = 'realtime' | 'turn';

export interface LiveCaptionEntry {
  id: string;
  role: 'user' | 'assistant' | 'action';
  text: string;
  timestamp: number;
}

interface UseLiveVoiceOptions {
  settings: BuddySettings;
  commands: VoiceCommandRule[];
  onToolAction: (name: string, args: Record<string, unknown>) => void;
}

const STANDARD_TTS_VOICES = new Set([
  'Puck',
  'Charon',
  'Kore',
  'Fenrir',
  'Zephyr',
  'Aoede',
  'Orus',
  'Leda',
]);

const BAR_COUNT = 28;
const WS_CONNECT_TIMEOUT_MS = 5500;
const TURN_SPEECH_THRESHOLD = 0.024;
const TURN_SILENCE_STOP_MS = 1350;
const TURN_MIN_SPEECH_MS = 160;
const TURN_MAX_DURATION_MS = 18000;

function downsampleTo16kPcm(input: Float32Array, inputSampleRate: number): Int16Array {
  const targetRate = 16000;
  if (inputSampleRate === targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / targetRate;
  const newLength = Math.round(input.length / ratio);
  const out = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < out.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < input.length; i++) {
      accum += input[i];
      count++;
    }
    const sample = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }

  return out;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function base64ToFloat32Pcm(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function mapMicError(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Microphone permission denied. Please allow microphone access in your browser settings to talk live.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone detected. Please connect a microphone or headset and try again.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your microphone is busy in another app or tab. Close it and try again.';
  }
  return 'Failed to start live voice session. Please check your microphone device and try again.';
}

async function acquireMicrophoneStream(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      throw err;
    }
    return await navigator.mediaDevices.getUserMedia({ audio: true });
  }
}

export function useLiveVoice({ settings, commands, onToolAction }: UseLiveVoiceOptions) {
  const [status, setStatus] = useState<LiveConnectionState>('idle');
  const [callMode, setCallMode] = useState<LiveCallMode>('realtime');
  const [isMuted, setIsMuted] = useState(false);
  const [isModelSpeaking, setIsModelSpeaking] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [captions, setCaptions] = useState<LiveCaptionEntry[]>([]);
  const [callSeconds, setCallSeconds] = useState(0);
  const [micBars, setMicBars] = useState<number[]>(() => Array(BAR_COUNT).fill(0.1));
  const [outputLevel, setOutputLevel] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const wsTimeoutRef = useRef<number | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);
  const isMutedRef = useRef(false);
  const callTimerRef = useRef<number | null>(null);
  const callStartedAtRef = useRef<number>(0);
  const sessionIdRef = useRef<number>(0);
  const callModeRef = useRef<LiveCallMode>('realtime');
  const captionsRef = useRef<LiveCaptionEntry[]>([]);
  captionsRef.current = captions;

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const commandsRef = useRef(commands);
  commandsRef.current = commands;
  const onToolActionRef = useRef(onToolAction);
  onToolActionRef.current = onToolAction;

  // HTTPS turn-by-turn fallback refs
  const turnActiveRef = useRef(false);
  const turnRecorderRef = useRef<MediaRecorder | null>(null);
  const turnChunksRef = useRef<Blob[]>([]);
  const turnHasSpeechRef = useRef(false);
  const turnSpeechStartedAtRef = useRef(0);
  const turnLastSpeechAtRef = useRef(0);
  const turnStartedAtRef = useRef(0);
  const turnDiscardRef = useRef(false);
  const isProcessingTurnRef = useRef(false);
  const isSpeakingFallbackRef = useRef(false);
  const fallbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const pulseTimerRef = useRef<number | null>(null);

  const showTransientNotice = useCallback((text: string, durationMs = 3400) => {
    setNotice(text);
    window.setTimeout(() => {
      setNotice((curr) => (curr === text ? null : curr));
    }, durationMs);
  }, []);

  const clearWsTimer = useCallback(() => {
    if (wsTimeoutRef.current !== null) {
      window.clearTimeout(wsTimeoutRef.current);
      wsTimeoutRef.current = null;
    }
  }, []);

  const startCallTimer = useCallback(() => {
    if (callTimerRef.current !== null) return;
    callStartedAtRef.current = Date.now();
    callTimerRef.current = window.setInterval(() => {
      setCallSeconds(Math.floor((Date.now() - callStartedAtRef.current) / 1000));
    }, 1000);
  }, []);

  const stopPlayback = useCallback(() => {
    if (pulseTimerRef.current !== null) {
      window.clearInterval(pulseTimerRef.current);
      pulseTimerRef.current = null;
    }
    if (fallbackAudioRef.current) {
      try {
        fallbackAudioRef.current.pause();
        fallbackAudioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
      fallbackAudioRef.current = null;
    }
    isSpeakingFallbackRef.current = false;

    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore stop errors
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
    setIsModelSpeaking(false);
    setOutputLevel(0);
  }, []);

  const stopTurnRecorder = useCallback((discard: boolean) => {
    const rec = turnRecorderRef.current;
    if (!rec) return;
    turnDiscardRef.current = discard;
    turnRecorderRef.current = null;
    if (rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
  }, []);

  const closeActiveWs = useCallback(() => {
    clearWsTimer();
    if (!wsRef.current) return;
    const ws = wsRef.current;
    wsRef.current = null;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'stop' }));
      } catch {
        // ignore
      }
    }
    try {
      ws.close();
    } catch {
      // ignore
    }
  }, [clearWsTimer]);

  const cleanupResources = useCallback(() => {
    sessionIdRef.current += 1;
    turnActiveRef.current = false;
    isProcessingTurnRef.current = false;
    stopTurnRecorder(true);
    clearWsTimer();

    if (callTimerRef.current !== null) {
      window.clearInterval(callTimerRef.current);
      callTimerRef.current = null;
    }
    stopPlayback();
    closeActiveWs();

    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (sourceRef.current) {
      try {
        sourceRef.current.disconnect();
      } catch {
        // ignore
      }
      sourceRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }

    setMicBars(Array(BAR_COUNT).fill(0.1));
    setCallSeconds(0);
    setOutputLevel(0);
    setIsModelSpeaking(false);
    setIsThinking(false);
  }, [clearWsTimer, closeActiveWs, stopPlayback, stopTurnRecorder]);

  useEffect(() => {
    return () => {
      cleanupResources();
    };
  }, [cleanupResources]);

  const appendCaption = useCallback((role: 'user' | 'assistant' | 'action', text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setCaptions((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role && role !== 'action' && Date.now() - last.timestamp < 4500) {
        return [
          ...prev.slice(0, -1),
          {
            ...last,
            text: `${last.text} ${clean}`.replace(/\s+/g, ' ').trim(),
            timestamp: Date.now(),
          },
        ];
      }
      return [
        ...prev.slice(-49),
        {
          id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role,
          text: clean,
          timestamp: Date.now(),
        },
      ];
    });
  }, []);

  const playPcmChunk = useCallback((base64: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const float32 = base64ToFloat32Pcm(base64);
    if (float32.length === 0) return;

    let sq = 0;
    const step = Math.max(1, Math.floor(float32.length / 64));
    let count = 0;
    for (let i = 0; i < float32.length; i += step) {
      sq += float32[i] * float32[i];
      count++;
    }
    const rms = count > 0 ? Math.sqrt(sq / count) : 0;
    setOutputLevel(Math.min(1, rms * 3.5));

    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(new Float32Array(float32), 0);

    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.02, nextStartTimeRef.current);
    nextStartTimeRef.current = startAt + audioBuffer.duration;

    activeSourcesRef.current.add(src);
    setIsModelSpeaking(true);

    src.onended = () => {
      activeSourcesRef.current.delete(src);
      if (activeSourcesRef.current.size === 0) {
        setIsModelSpeaking(false);
        setOutputLevel(0);
      }
    };

    src.start(startAt);
  }, []);

  const playFallbackAudioUrl = useCallback((dataUrl: string, activeSessionId: number): Promise<void> => {
    return new Promise((resolve) => {
      if (sessionIdRef.current !== activeSessionId) {
        resolve();
        return;
      }
      const audio = new Audio(dataUrl);
      fallbackAudioRef.current = audio;
      isSpeakingFallbackRef.current = true;
      setIsModelSpeaking(true);

      let tick = 0;
      pulseTimerRef.current = window.setInterval(() => {
        tick += 0.35;
        setOutputLevel(0.28 + Math.abs(Math.sin(tick)) * 0.55);
      }, 90);

      const finish = () => {
        if (pulseTimerRef.current !== null) {
          window.clearInterval(pulseTimerRef.current);
          pulseTimerRef.current = null;
        }
        if (fallbackAudioRef.current === audio) {
          fallbackAudioRef.current = null;
        }
        isSpeakingFallbackRef.current = false;
        setIsModelSpeaking(false);
        setOutputLevel(0);
        resolve();
      };

      audio.onended = finish;
      audio.onerror = finish;
      audio.play().catch(finish);
    });
  }, []);

  const startTurnRecorderRef = useRef<(activeSessionId: number) => void>(() => {});

  const processTurnText = useCallback(
    async (transcript: string, activeSessionId: number) => {
      const clean = transcript.trim();
      if (!clean || sessionIdRef.current !== activeSessionId) return;

      const s = settingsRef.current;
      appendCaption('user', clean);

      const langNote =
        s.liveLanguageMode === 'hinglish'
          ? 'Reply naturally in conversational Hinglish.'
          : s.liveLanguageMode === 'urdu'
          ? 'Reply warmly in natural spoken Urdu.'
          : s.liveLanguageMode === 'hindi'
          ? 'Reply warmly in natural spoken Hindi.'
          : s.liveLanguageMode === 'english'
          ? 'Reply clearly in natural spoken English.'
          : 'Reply in the same language the user just spoke.';

      const history = captionsRef.current
        .filter((c) => c.role === 'user' || c.role === 'assistant')
        .slice(-8)
        .map((c) => ({ role: c.role, text: c.text }));

      const cmdRes = await fetch('/api/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: clean,
          history,
          buddyName: s.buddyName,
          persona: `${s.persona} ${langNote}`,
          responseStyle: s.responseStyle === 'detailed' ? 'balanced' : 'brief',
          source: 'voice',
        }),
      });
      const cmdData = await cmdRes.json().catch(() => ({}));
      if (sessionIdRef.current !== activeSessionId) return;
      if (!cmdRes.ok || typeof cmdData.reply !== 'string') {
        throw new Error(cmdData.error || 'Could not generate a live reply.');
      }

      appendCaption('assistant', cmdData.reply);

      if (cmdData.intent === 'imagine' && cmdData.actionPrompt) {
        appendCaption('action', 'Opened Imagination Studio');
        onToolActionRef.current('open_imagination_studio', { prompt: String(cmdData.actionPrompt) });
      } else if (cmdData.intent === 'speak' && cmdData.actionPrompt) {
        appendCaption('action', 'Opened Voice Studio');
        onToolActionRef.current('open_voice_studio', { script: String(cmdData.actionPrompt) });
      }

      const preferredVoice = STANDARD_TTS_VOICES.has(s.liveVoice)
        ? s.liveVoice
        : STANDARD_TTS_VOICES.has(s.defaultVoice)
        ? s.defaultVoice
        : 'Charon';

      const ttsRes = await fetch('/api/tts/single', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: cmdData.reply,
          voice: preferredVoice,
          language: s.defaultLanguage || 'en-US',
          style: 'Natural warm conversational voice call',
        }),
      });
      const ttsData = await ttsRes.json().catch(() => ({}));
      if (sessionIdRef.current !== activeSessionId) return;

      if (ttsRes.ok && typeof ttsData.audioBase64 === 'string') {
        const mime = typeof ttsData.mimeType === 'string' ? ttsData.mimeType : 'audio/wav';
        await playFallbackAudioUrl(`data:${mime};base64,${ttsData.audioBase64}`, activeSessionId);
      }
    },
    [appendCaption, playFallbackAudioUrl]
  );

  const startTurnRecorder = useCallback(
    (activeSessionId: number) => {
      if (
        !turnActiveRef.current ||
        sessionIdRef.current !== activeSessionId ||
        isMutedRef.current ||
        isProcessingTurnRef.current ||
        isSpeakingFallbackRef.current
      ) {
        return;
      }
      const stream = streamRef.current;
      if (!stream || typeof MediaRecorder === 'undefined') return;

      stopTurnRecorder(true);
      turnChunksRef.current = [];
      turnHasSpeechRef.current = false;
      turnSpeechStartedAtRef.current = 0;
      turnLastSpeechAtRef.current = 0;
      turnStartedAtRef.current = Date.now();
      turnDiscardRef.current = false;

      const mimeType = pickRecorderMimeType();
      let recorder: MediaRecorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);
      } catch {
        recorder = new MediaRecorder(stream);
      }

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          turnChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const shouldDiscard = turnDiscardRef.current;
        const hadSpeech = turnHasSpeechRef.current;
        const chunks = turnChunksRef.current;
        turnChunksRef.current = [];
        turnHasSpeechRef.current = false;
        turnDiscardRef.current = false;

        if (
          shouldDiscard ||
          !hadSpeech ||
          chunks.length === 0 ||
          sessionIdRef.current !== activeSessionId ||
          !turnActiveRef.current
        ) {
          if (turnActiveRef.current && sessionIdRef.current === activeSessionId && !isMutedRef.current && !isProcessingTurnRef.current) {
            window.setTimeout(() => startTurnRecorderRef.current(activeSessionId), 120);
          }
          return;
        }

        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 800) {
          window.setTimeout(() => startTurnRecorderRef.current(activeSessionId), 120);
          return;
        }

        isProcessingTurnRef.current = true;
        setIsThinking(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const transRes = await fetch('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audioBase64,
              mimeType: blob.type || 'audio/webm',
            }),
          });
          const transData = await transRes.json().catch(() => ({}));
          if (sessionIdRef.current !== activeSessionId) return;
          if (!transRes.ok) {
            throw new Error(transData.error || 'Could not transcribe spoken turn.');
          }
          const transcript = String(transData.transcript || '').trim();
          if (transcript) {
            await processTurnText(transcript, activeSessionId);
          }
        } catch (err) {
          if (sessionIdRef.current === activeSessionId) {
            setError(err instanceof Error ? err.message : 'Voice turn failed.');
          }
        } finally {
          if (sessionIdRef.current === activeSessionId) {
            isProcessingTurnRef.current = false;
            setIsThinking(false);
            if (turnActiveRef.current && !isMutedRef.current) {
              window.setTimeout(() => startTurnRecorderRef.current(activeSessionId), 140);
            }
          }
        }
      };

      try {
        recorder.start(250);
        turnRecorderRef.current = recorder;
      } catch {
        setError('Could not start audio capture for HTTPS voice mode.');
      }
    },
    [processTurnText, stopTurnRecorder]
  );

  startTurnRecorderRef.current = startTurnRecorder;

  const activateHttpsTurnMode = useCallback(
    (activeSessionId: number, reasonText: string) => {
      if (sessionIdRef.current !== activeSessionId) return;
      closeActiveWs();
      callModeRef.current = 'turn';
      setCallMode('turn');
      turnActiveRef.current = true;
      setError(null);
      setStatus('live');
      startCallTimer();
      showTransientNotice(reasonText, 4500);
      startTurnRecorder(activeSessionId);
    },
    [closeActiveWs, showTransientNotice, startCallTimer, startTurnRecorder]
  );

  const connectWebSocketAttempt = useCallback(
    (activeSessionId: number, attempt: number) => {
      if (sessionIdRef.current !== activeSessionId) return;
      closeActiveWs();

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      let ws: WebSocket;
      try {
        ws = new WebSocket(`${protocol}//${window.location.host}/api/live`);
      } catch {
        activateHttpsTurnMode(
          activeSessionId,
          'Switched to HTTPS Voice Call mode automatically.'
        );
        return;
      }

      wsRef.current = ws;
      let reachedLive = false;
      let handedOff = false;

      const handleTransportFailure = () => {
        if (handedOff || sessionIdRef.current !== activeSessionId || reachedLive) return;
        handedOff = true;
        clearWsTimer();
        closeActiveWs();

        if (attempt < 1) {
          showTransientNotice('Reconnecting live stream...', 2000);
          window.setTimeout(() => {
            connectWebSocketAttempt(activeSessionId, attempt + 1);
          }, 600);
        } else {
          activateHttpsTurnMode(
            activeSessionId,
            'Live stream blocked by network — switched to HTTPS Voice Call.'
          );
        }
      };

      wsTimeoutRef.current = window.setTimeout(() => {
        if (!reachedLive) {
          handleTransportFailure();
        }
      }, WS_CONNECT_TIMEOUT_MS);

      ws.onopen = () => {
        if (sessionIdRef.current !== activeSessionId || wsRef.current !== ws) return;
        const s = settingsRef.current;
        try {
          ws.send(
            JSON.stringify({
              type: 'start',
              config: {
                voice: s.liveVoice || s.defaultVoice || 'Charon',
                buddyName: s.buddyName,
                persona: s.persona,
                responseStyle: s.responseStyle,
                language: s.defaultLanguage,
                liveMode: s.liveLanguageMode,
                commands: commandsRef.current.map((c) => ({
                  phrase: c.phrase,
                  label: c.label,
                  actionType: c.actionType,
                })),
              },
            })
          );
        } catch {
          handleTransportFailure();
        }
      };

      ws.onmessage = (event) => {
        if (sessionIdRef.current !== activeSessionId || wsRef.current !== ws) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data as string) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.type === 'status') {
          if (msg.status === 'live') {
            reachedLive = true;
            clearWsTimer();
            callModeRef.current = 'realtime';
            setCallMode('realtime');
            setError(null);
            setStatus('live');
            startCallTimer();
          } else if (msg.status === 'closed') {
            if (!reachedLive) {
              handleTransportFailure();
            } else {
              cleanupResources();
              setStatus('idle');
            }
          }
          return;
        }

        if (msg.type === 'audio' && typeof msg.data === 'string') {
          playPcmChunk(msg.data);
          return;
        }

        if (msg.type === 'interrupted') {
          stopPlayback();
          return;
        }

        if (msg.type === 'inputTranscript' && typeof msg.text === 'string') {
          appendCaption('user', msg.text);
          return;
        }

        if (msg.type === 'outputTranscript' && typeof msg.text === 'string') {
          appendCaption('assistant', msg.text);
          return;
        }

        if (msg.type === 'toolAction' && typeof msg.name === 'string') {
          const args = (msg.args ?? {}) as Record<string, unknown>;
          appendCaption('action', `Executed live command: ${msg.name.replace(/_/g, ' ')}`);
          onToolActionRef.current(msg.name, args);
          return;
        }

        if (msg.type === 'notice' && typeof msg.message === 'string') {
          showTransientNotice(msg.message, 3200);
          return;
        }

        if (msg.type === 'error' && typeof msg.error === 'string') {
          if (!reachedLive) {
            handleTransportFailure();
          } else {
            setError(msg.error);
            setStatus('error');
          }
        }
      };

      ws.onerror = () => {
        if (!reachedLive) {
          handleTransportFailure();
        }
      };

      ws.onclose = () => {
        if (sessionIdRef.current !== activeSessionId || wsRef.current !== ws) return;
        if (!reachedLive) {
          handleTransportFailure();
        } else {
          setStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
        }
      };
    },
    [
      activateHttpsTurnMode,
      appendCaption,
      cleanupResources,
      clearWsTimer,
      closeActiveWs,
      playPcmChunk,
      showTransientNotice,
      startCallTimer,
      stopPlayback,
    ]
  );

  const startLive = useCallback(async () => {
    cleanupResources();
    const activeSessionId = sessionIdRef.current;
    setError(null);
    setNotice(null);
    setCallMode('realtime');
    callModeRef.current = 'realtime';
    setStatus('connecting');
    isMutedRef.current = false;
    setIsMuted(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone access is not supported in this browser.');
      setStatus('error');
      return;
    }

    try {
      const stream = await acquireMicrophoneStream();
      if (sessionIdRef.current !== activeSessionId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

      // Use native hardware sample rate for input (downsampleTo16kPcm handles conversion)
      const inputCtx = new AudioCtx();
      let outputCtx: AudioContext;
      try {
        outputCtx = new AudioCtx({ sampleRate: 24000 });
      } catch {
        outputCtx = new AudioCtx();
      }
      await inputCtx.resume().catch(() => {});
      await outputCtx.resume().catch(() => {});

      if (sessionIdRef.current !== activeSessionId) {
        inputCtx.close().catch(() => {});
        outputCtx.close().catch(() => {});
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      sourceRef.current = source;
      processorRef.current = processor;

      source.connect(processor);
      processor.connect(inputCtx.destination);

      processor.onaudioprocess = (e) => {
        if (sessionIdRef.current !== activeSessionId) return;
        const inputData = e.inputBuffer.getChannelData(0);

        let sq = 0;
        const bucket = Math.floor(inputData.length / BAR_COUNT);
        const bars: number[] = [];
        for (let i = 0; i < BAR_COUNT; i++) {
          let peak = 0;
          const start = i * bucket;
          for (let j = start; j < start + bucket; j += 4) {
            const val = inputData[j] ?? 0;
            const amp = Math.abs(val);
            if (amp > peak) peak = amp;
            sq += val * val;
          }
          bars.push(isMutedRef.current ? 0.08 : Math.max(0.08, Math.min(1, peak * 3.2)));
        }
        setMicBars(bars);

        if (isMutedRef.current) return;

        // Realtime WebSocket PCM streaming
        if (callModeRef.current === 'realtime') {
          const activeWs = wsRef.current;
          if (!activeWs || activeWs.readyState !== WebSocket.OPEN) return;
          try {
            const pcm16 = downsampleTo16kPcm(inputData, inputCtx.sampleRate);
            const base64 = int16ToBase64(pcm16);
            activeWs.send(JSON.stringify({ type: 'audio', data: base64 }));
          } catch {
            // ignore transient send errors
          }
          return;
        }

        // HTTPS Turn-by-Turn VAD silence detection
        if (
          callModeRef.current === 'turn' &&
          turnActiveRef.current &&
          !isProcessingTurnRef.current &&
          !isSpeakingFallbackRef.current &&
          turnRecorderRef.current?.state === 'recording'
        ) {
          const sampleCount = Math.max(1, Math.floor(inputData.length / 4));
          const rms = Math.sqrt(sq / sampleCount);
          const now = Date.now();

          if (rms > TURN_SPEECH_THRESHOLD) {
            if (turnSpeechStartedAtRef.current === 0) {
              turnSpeechStartedAtRef.current = now;
            }
            if (now - turnSpeechStartedAtRef.current >= TURN_MIN_SPEECH_MS) {
              turnHasSpeechRef.current = true;
            }
            turnLastSpeechAtRef.current = now;
          } else {
            if (!turnHasSpeechRef.current) {
              turnSpeechStartedAtRef.current = 0;
            }
            if (
              turnHasSpeechRef.current &&
              turnLastSpeechAtRef.current > 0 &&
              now - turnLastSpeechAtRef.current >= TURN_SILENCE_STOP_MS
            ) {
              stopTurnRecorder(false);
            }
          }

          if (now - turnStartedAtRef.current >= TURN_MAX_DURATION_MS) {
            stopTurnRecorder(!turnHasSpeechRef.current);
          }
        }
      };

      connectWebSocketAttempt(activeSessionId, 0);
    } catch (err) {
      cleanupResources();
      setStatus('error');
      setError(mapMicError(err));
    }
  }, [cleanupResources, connectWebSocketAttempt, stopTurnRecorder]);

  const stopLive = useCallback(() => {
    cleanupResources();
    setStatus('idle');
  }, [cleanupResources]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      isMutedRef.current = next;
      if (callModeRef.current === 'turn' && turnActiveRef.current) {
        if (next) {
          stopTurnRecorder(true);
        } else if (!isProcessingTurnRef.current && !isSpeakingFallbackRef.current) {
          window.setTimeout(() => startTurnRecorderRef.current(sessionIdRef.current), 100);
        }
      }
      return next;
    });
  }, [stopTurnRecorder]);

  const finishTurnNow = useCallback(() => {
    if (callModeRef.current !== 'turn' || !turnActiveRef.current) return;
    if (turnRecorderRef.current?.state === 'recording') {
      turnHasSpeechRef.current = true;
      stopTurnRecorder(false);
    }
  }, [stopTurnRecorder]);

  const sendLiveText = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;

      if (callModeRef.current === 'realtime') {
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
        try {
          wsRef.current.send(JSON.stringify({ type: 'text', text: clean }));
          appendCaption('user', clean);
        } catch {
          setError('Could not send message over the active call.');
        }
        return;
      }

      if (turnActiveRef.current && !isProcessingTurnRef.current) {
        const activeSessionId = sessionIdRef.current;
        stopTurnRecorder(true);
        stopPlayback();
        isProcessingTurnRef.current = true;
        setIsThinking(true);
        try {
          await processTurnText(clean, activeSessionId);
        } catch (err) {
          if (sessionIdRef.current === activeSessionId) {
            setError(err instanceof Error ? err.message : 'Could not send message.');
          }
        } finally {
          if (sessionIdRef.current === activeSessionId) {
            isProcessingTurnRef.current = false;
            setIsThinking(false);
            if (turnActiveRef.current && !isMutedRef.current) {
              window.setTimeout(() => startTurnRecorderRef.current(activeSessionId), 120);
            }
          }
        }
      }
    },
    [appendCaption, processTurnText, stopPlayback, stopTurnRecorder]
  );

  const pushLiveInstruction = useCallback((systemInstruction: string) => {
    if (callModeRef.current === 'realtime' && wsRef.current?.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ type: 'updatePersona', systemInstruction }));
      } catch {
        // ignore
      }
    } else if (callModeRef.current === 'turn') {
      showTransientNotice('Live instructions updated for next turn.', 2400);
    }
  }, [showTransientNotice]);

  const clearCaptions = useCallback(() => {
    setCaptions([]);
  }, []);

  return {
    status,
    callMode,
    isMuted,
    isModelSpeaking,
    isThinking,
    error,
    notice,
    captions,
    callSeconds,
    micBars,
    outputLevel,
    startLive,
    stopLive,
    toggleMute,
    finishTurnNow,
    sendLiveText,
    pushLiveInstruction,
    clearCaptions,
    clearError: () => setError(null),
  };
}
