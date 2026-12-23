import { useCallback, useEffect, useRef, useState } from 'react';
import { type BuddySettings, type VoiceCommandRule } from '../types';

export type LiveConnectionState = 'idle' | 'connecting' | 'live' | 'error';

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

const BAR_COUNT = 28;

export function useLiveVoice({ settings, commands, onToolAction }: UseLiveVoiceOptions) {
  const [status, setStatus] = useState<LiveConnectionState>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [isModelSpeaking, setIsModelSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [captions, setCaptions] = useState<LiveCaptionEntry[]>([]);
  const [callSeconds, setCallSeconds] = useState(0);
  const [micBars, setMicBars] = useState<number[]>(() => Array(BAR_COUNT).fill(0.1));
  const [outputLevel, setOutputLevel] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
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
  const onToolActionRef = useRef(onToolAction);
  onToolActionRef.current = onToolAction;

  const stopPlayback = useCallback(() => {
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

  const cleanupResources = useCallback(() => {
    if (callTimerRef.current !== null) {
      window.clearInterval(callTimerRef.current);
      callTimerRef.current = null;
    }
    stopPlayback();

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
    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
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
    }
    setMicBars(Array(BAR_COUNT).fill(0.1));
    setCallSeconds(0);
    setOutputLevel(0);
    setIsModelSpeaking(false);
  }, [stopPlayback]);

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

    // Quick RMS output amplitude for visual indicator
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

  const startLive = useCallback(async () => {
    cleanupResources();
    setError(null);
    setNotice(null);
    setStatus('connecting');
    isMutedRef.current = false;
    setIsMuted(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone access is not supported in this browser.');
      setStatus('error');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const inputCtx = new AudioCtx({ sampleRate: 16000 });
      const outputCtx = new AudioCtx({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/api/live`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'start',
            config: {
              voice: settings.liveVoice || settings.defaultVoice || 'Zephyr',
              buddyName: settings.buddyName,
              persona: settings.persona,
              responseStyle: settings.responseStyle,
              language: settings.defaultLanguage,
              liveMode: settings.liveLanguageMode,
              commands: commands.map((c) => ({
                phrase: c.phrase,
                label: c.label,
                actionType: c.actionType,
              })),
            },
          })
        );
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data as string) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.type === 'status') {
          if (msg.status === 'live') {
            setStatus('live');
            if (callTimerRef.current === null) {
              callStartedAtRef.current = Date.now();
              callTimerRef.current = window.setInterval(() => {
                setCallSeconds(Math.floor((Date.now() - callStartedAtRef.current) / 1000));
              }, 1000);
            }
          } else if (msg.status === 'closed') {
            cleanupResources();
            setStatus('idle');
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
          setNotice(msg.message);
          setTimeout(() => setNotice(null), 2600);
          return;
        }

        if (msg.type === 'error' && typeof msg.error === 'string') {
          setError(msg.error);
          setStatus('error');
        }
      };

      ws.onerror = () => {
        setError('Could not establish live voice WebSocket connection.');
        setStatus('error');
      };

      ws.onclose = () => {
        setStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
      };

      // Wire 16kHz PCM mic stream into WebSocket
      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      sourceRef.current = source;
      processorRef.current = processor;

      source.connect(processor);
      processor.connect(inputCtx.destination);

      processor.onaudioprocess = (e) => {
        const inputData = e.inputBuffer.getChannelData(0);

        // Build waveform bars
        const bucket = Math.floor(inputData.length / BAR_COUNT);
        const bars: number[] = [];
        for (let i = 0; i < BAR_COUNT; i++) {
          let peak = 0;
          const start = i * bucket;
          for (let j = start; j < start + bucket; j += 4) {
            const amp = Math.abs(inputData[j] ?? 0);
            if (amp > peak) peak = amp;
          }
          bars.push(isMutedRef.current ? 0.08 : Math.max(0.08, Math.min(1, peak * 3.2)));
        }
        setMicBars(bars);

        if (isMutedRef.current) return;
        const activeWs = wsRef.current;
        if (!activeWs || activeWs.readyState !== WebSocket.OPEN) return;

        const pcm16 = downsampleTo16kPcm(inputData, inputCtx.sampleRate);
        const base64 = int16ToBase64(pcm16);
        activeWs.send(JSON.stringify({ type: 'audio', data: base64 }));
      };
    } catch (err) {
      cleanupResources();
      setStatus('error');
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setError('Microphone permission denied. Please allow microphone access to talk live.');
      } else {
        setError('Failed to start live voice session. Check your microphone device.');
      }
    }
  }, [appendCaption, cleanupResources, commands, playPcmChunk, settings, stopPlayback]);

  const stopLive = useCallback(() => {
    cleanupResources();
    setStatus('idle');
  }, [cleanupResources]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      isMutedRef.current = next;
      return next;
    });
  }, []);

  const sendLiveText = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'text', text: clean }));
    appendCaption('user', clean);
  }, [appendCaption]);

  const pushLiveInstruction = useCallback((systemInstruction: string) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'updatePersona', systemInstruction }));
  }, []);

  const clearCaptions = useCallback(() => {
    setCaptions([]);
  }, []);

  return {
    status,
    isMuted,
    isModelSpeaking,
    error,
    notice,
    captions,
    callSeconds,
    micBars,
    outputLevel,
    startLive,
    stopLive,
    toggleMute,
    sendLiveText,
    pushLiveInstruction,
    clearCaptions,
    clearError: () => setError(null),
  };
}
