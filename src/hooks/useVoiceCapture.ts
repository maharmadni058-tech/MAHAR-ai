import { useCallback, useEffect, useRef, useState } from 'react';
import { blobToBase64 } from '../utils/audio';
import { apiPostJson } from '../utils/api';

interface UseVoiceCaptureOptions {
  useServerTranscribe: boolean;
  language: string;
  onTranscript: (text: string) => void;
}

interface UseVoiceCaptureReturn {
  isRecording: boolean;
  isTranscribing: boolean;
  audioLevel: number;
  levels: number[];
  elapsedSeconds: number;
  error: string | null;
  clearError: () => void;
  startRecording: () => Promise<void>;
  stopRecording: () => void;
  toggleRecording: () => Promise<void>;
}

const BAR_COUNT = 28;

export function useVoiceCapture({
  useServerTranscribe,
  language,
  onTranscript,
}: UseVoiceCaptureOptions): UseVoiceCaptureReturn {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(BAR_COUNT).fill(0.08));
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const shouldProcessRef = useRef<boolean>(true);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null);
  const browserTranscriptRef = useRef<string>('');

  const cleanupMedia = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors
      }
      recognitionRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    setAudioLevel(0);
    setLevels(Array(BAR_COUNT).fill(0.08));
  }, []);

  useEffect(() => {
    return () => {
      shouldProcessRef.current = false;
      cleanupMedia();
    };
  }, [cleanupMedia]);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      cleanupMedia();
      setIsRecording(false);
    }
  }, [cleanupMedia]);

  const startRecording = useCallback(async () => {
    setError(null);
    browserTranscriptRef.current = '';

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone capture is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      // Setup live waveform analyser
      const AudioContextClass =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioContextClass();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);
      analyserRef.current = analyser;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const animateLevels = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteFrequencyData(dataArray);
        let sum = 0;
        const nextBars: number[] = [];
        for (let i = 0; i < BAR_COUNT; i++) {
          const binIndex = Math.floor((i / BAR_COUNT) * dataArray.length);
          const value = (dataArray[binIndex] ?? 0) / 255;
          sum += value;
          nextBars.push(Math.max(0.08, value));
        }
        setAudioLevel(sum / BAR_COUNT);
        setLevels(nextBars);
        rafRef.current = requestAnimationFrame(animateLevels);
      };
      rafRef.current = requestAnimationFrame(animateLevels);

      // Optional browser SpeechRecognition live fallback
      const w = window as unknown as {
        SpeechRecognition?: new () => unknown;
        webkitSpeechRecognition?: new () => unknown;
      };
      const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
      if (SpeechRec) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const recognition = new SpeechRec() as any;
          recognition.lang = language || 'en-US';
          recognition.continuous = true;
          recognition.interimResults = false;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          recognition.onresult = (event: any) => {
            let finalChunk = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
              if (event.results[i].isFinal) {
                finalChunk += event.results[i][0].transcript + ' ';
              }
            }
            if (finalChunk.trim()) {
              browserTranscriptRef.current = `${browserTranscriptRef.current} ${finalChunk}`.trim();
            }
          };
          recognition.onerror = () => {
            // Ignore browser SpeechRecognition network/service errors; MediaRecorder handles transcription
          };
          recognition.start();
          recognitionRef.current = recognition;
        } catch {
          // continue silently with MediaRecorder
        }
      }

      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const chosenMime = preferredTypes.find((type) => MediaRecorder.isTypeSupported(type)) || '';
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      shouldProcessRef.current = true;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const mimeType = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const fallbackBrowserText = browserTranscriptRef.current.trim();
        cleanupMedia();
        setIsRecording(false);
        setElapsedSeconds(0);

        if (!shouldProcessRef.current) return;

        if (!useServerTranscribe && fallbackBrowserText) {
          onTranscript(fallbackBrowserText);
          return;
        }

        if (blob.size < 800) {
          if (fallbackBrowserText) {
            onTranscript(fallbackBrowserText);
          } else {
            setError('Recording was too short. Hold and speak a full command.');
          }
          return;
        }

        setIsTranscribing(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const result = await apiPostJson<{ transcript?: string }>(
            '/api/transcribe',
            { audioBase64, mimeType },
            { timeoutMs: 45000, retries: 1 }
          );
          if (!result.ok) {
            if (fallbackBrowserText) {
              onTranscript(fallbackBrowserText);
            } else {
              setError(result.error || 'Could not transcribe audio.');
            }
            return;
          }
          const finalTranscript = String(result.data?.transcript || '').trim() || fallbackBrowserText;
          if (finalTranscript) {
            onTranscript(finalTranscript);
          } else {
            setError('No speech detected. Try moving closer to your microphone.');
          }
        } catch {
          if (fallbackBrowserText) {
            onTranscript(fallbackBrowserText);
          } else {
            setError('Could not process recorded audio. Please try again.');
          }
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(200);
      setIsRecording(true);
      startTimeRef.current = Date.now();
      setElapsedSeconds(0);
      timerRef.current = window.setInterval(() => {
        setElapsedSeconds(Math.floor((Date.now() - startTimeRef.current) / 1000));
      }, 250);
    } catch (err) {
      cleanupMedia();
      setIsRecording(false);
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setError('Microphone permission denied. Allow microphone access in your browser settings.');
      } else {
        setError('Could not access microphone. Verify an input device is connected.');
      }
    }
  }, [cleanupMedia, language, onTranscript, useServerTranscribe]);

  const toggleRecording = useCallback(async () => {
    if (isRecording) {
      stopRecording();
    } else {
      await startRecording();
    }
  }, [isRecording, startRecording, stopRecording]);

  return {
    isRecording,
    isTranscribing,
    audioLevel,
    levels,
    elapsedSeconds,
    error,
    clearError: () => setError(null),
    startRecording,
    stopRecording,
    toggleRecording,
  };
}
