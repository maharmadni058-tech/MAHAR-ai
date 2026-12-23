import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  type FunctionDeclaration,
  GoogleGenAI,
  type LiveServerMessage,
  Modality,
  Type,
} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 3000);

app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: '25mb' }));

// Shared server-side Gemini clients
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

// Dedicated v1beta client for transcription & TTS models
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

// Dedicated v1beta client for Live API (BidiGenerateContent) & /voices
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const ALLOWED_VOICES = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr', 'Aoede', 'Orus', 'Leda']);

const LIVE_WORKSPACE_TOOLS: FunctionDeclaration[] = [
  {
    name: 'open_imagination_studio',
    description: 'Opens the Imagination Studio workspace in Atlas Buddy and prefills a visual concept prompt when the user asks to imagine, draw, design, or visualize something.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        prompt: { type: Type.STRING, description: 'Clear visual scene description to prefill.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'open_voice_studio',
    description: 'Opens the Voice Studio workspace in Atlas Buddy and prefills a narration script when the user asks to generate or save a downloadable voice recording.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        script: { type: Type.STRING, description: 'Clean script text to place inside Voice Studio.' },
      },
      required: ['script'],
    },
  },
  {
    name: 'switch_workspace_tab',
    description: 'Switches the active workspace tab in Atlas Buddy when the user asks to open Command Hub, Text Command, Voice Studio, or Imagination.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        tab: { type: Type.STRING, enum: ['hub', 'text', 'voice', 'imagine'] },
      },
      required: ['tab'],
    },
  },
];

function extractErrorMessage(err: unknown): { status: number; message: string } {
  const fallback = { status: 500, message: 'Unexpected server error while contacting the AI service.' };
  if (!err || typeof err !== 'object') return fallback;
  const e = err as { status?: number; code?: number; message?: string };
  const status = typeof e.status === 'number' ? e.status : typeof e.code === 'number' ? e.code : 500;
  const raw = typeof e.message === 'string' ? e.message : fallback.message;

  if (status === 403 || raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'API key permission error. Please verify your Gemini API key in Settings > Secrets.',
    };
  }
  if (status === 429 || raw.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Rate limit or quota reached. Please wait a moment and try again, or upgrade your API tier in Settings > Secrets.',
    };
  }
  return { status: status >= 400 && status < 600 ? status : 500, message: raw };
}

function sanitizeSvg(rawSvg: string, aspectRatio: string): string {
  const defaultDims: Record<string, string> = {
    '16:9': '0 0 800 450',
    '4:3': '0 0 800 600',
    '1:1': '0 0 600 600',
    '3:4': '0 0 600 800',
  };
  const fallbackViewBox = defaultDims[aspectRatio] ?? '0 0 800 450';

  let svg = rawSvg.trim();
  const match = svg.match(/<svg[\s\S]*?<\/svg>/i);
  if (match) {
    svg = match[0];
  } else {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${fallbackViewBox}"><rect width="100%" height="100%" fill="#1e293b"/></svg>`;
  }

  // Strip potentially unsafe elements and attributes
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*("|\')\s*(?:https?:|javascript:|data:text\/html)[^"']*\1/gi, '')
    .replace(/url\(\s*['"]?\s*https?:[^)]*\)/gi, 'none');

  if (!/xmlns\s*=/i.test(svg)) {
    svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/viewBox\s*=/i.test(svg)) {
    svg = svg.replace(/<svg/i, `<svg viewBox="${fallbackViewBox}"`);
  }
  return svg;
}

function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (fenced) {
      try {
        return JSON.parse(fenced[1]) as T;
      } catch {
        // continue to brace match
      }
    }
    const braced = trimmed.match(/(\{[\s\S]*\})/);
    if (braced) {
      try {
        return JSON.parse(braced[1]) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, hasKey: Boolean(process.env.GEMINI_API_KEY) });
});

app.get('/api/live/status', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    hasKey: Boolean(process.env.GEMINI_API_KEY),
    wsPath: '/api/live',
    fallbackEndpoints: {
      transcribe: '/api/transcribe',
      command: '/api/command',
      tts: '/api/tts/single',
    },
  });
});

app.get('/api/live/voices', async (_req: Request, res: Response) => {
  const defaultList = [
    { id: 'Zephyr', display_name: 'Zephyr', description: 'Crisp, agile companion voice' },
    { id: 'Kore', display_name: 'Kore', description: 'Balanced, clear studio voice' },
    { id: 'Puck', display_name: 'Puck', description: 'Bright, friendly conversational voice' },
    { id: 'Charon', display_name: 'Charon', description: 'Calm, measured narrator voice' },
    { id: 'Fenrir', display_name: 'Fenrir', description: 'Warm, grounded desktop voice' },
  ];
  try {
    const result = await liveAi.voices.list({
      type: ['prebuilt'],
      page_size: 40,
    });
    const voices = (result.voices ?? []).map((v) => ({
      id: v.id || v.display_name || 'Zephyr',
      display_name: v.display_name || v.id || 'Voice',
      description: [v.gender, v.accent, v.description].filter(Boolean).join(' · ') || 'Preset live voice',
      language_code: v.language_code || '',
    }));
    res.json({ voices: voices.length > 0 ? voices : defaultList });
  } catch {
    res.json({ voices: defaultList });
  }
});

app.post('/api/command', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const { message, history = [], buddyName = 'Atlas', persona = 'Concise, calm, practical laptop assistant', responseStyle = 'balanced', source = 'text' } = req.body ?? {};
    if (typeof message !== 'string' || !message.trim()) {
      res.status(400).json({ error: 'Please provide a command message.' });
      return;
    }

    const safeHistory = Array.isArray(history)
      ? history
          .slice(-8)
          .filter((item): item is { role: string; text: string } => Boolean(item && typeof item.text === 'string' && (item.role === 'user' || item.role === 'assistant')))
          .map((item) => `${item.role === 'user' ? 'User' : buddyName}: ${item.text.slice(0, 600)}`)
          .join('\n')
      : '';

    const lengthGuidance =
      responseStyle === 'brief'
        ? 'Keep replies crisp and spoken-ready (2 to 3 short sentences max).'
        : responseStyle === 'detailed'
        ? 'Provide structured, thorough answers with clear steps when helpful.'
        : 'Give balanced, clear, immediately useful answers suitable for reading or speaking aloud.';

    const systemInstruction = [
      `You are ${buddyName}, a personal laptop buddy assistant.`,
      `Persona: ${String(persona).slice(0, 300)}`,
      lengthGuidance,
      `Input mode: ${source === 'voice' ? 'Spoken voice command (transcribed from microphone)' : 'Typed text command'}.`,
      'Classify the intent cleanly and write a helpful response. If the user asks to imagine, draw, design, or visualize a scene, set intent to "imagine" and populate actionPrompt with a vivid scene prompt so the UI can offer one-click opening in the Imagination Studio. If the user asks to read something aloud, generate speech, or create a voiceover, set intent to "speak" and populate actionPrompt with the clean script to speak. Otherwise keep actionPrompt empty.',
      'Never include fake telemetry, markdown code fences inside spoken replies, or claims that you directly control operating system files outside this web workspace.',
    ].join('\n');

    const promptText = safeHistory
      ? `Recent conversation:\n${safeHistory}\n\nLatest user command:\n${message.trim().slice(0, 4000)}`
      : message.trim().slice(0, 4000);

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: promptText,
      system_instruction: systemInstruction,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            reply: { type: 'string', description: 'Direct helpful reply from the buddy assistant.' },
            intent: {
              type: 'string',
              enum: ['answer', 'draft', 'plan', 'code', 'summarize', 'imagine', 'speak', 'command'],
            },
            title: { type: 'string', description: 'Short 2 to 5 word title summarizing this turn.' },
            actionPrompt: { type: 'string', description: 'Optional clean prompt to send to Imagination Studio or Voice Studio, otherwise empty string.' },
          },
          required: ['reply', 'intent', 'title', 'actionPrompt'],
        },
      },
      store: false,
    });

    const parsed = safeParseJson(interaction.output_text, {
      reply: interaction.output_text?.trim() || 'I received your command but could not generate a reply.',
      intent: 'answer',
      title: 'Command Reply',
      actionPrompt: '',
    });

    res.json({
      reply: parsed.reply,
      intent: parsed.intent,
      title: parsed.title,
      actionPrompt: parsed.actionPrompt || '',
    });
  } catch (err) {
    const info = extractErrorMessage(err);
    console.error('Error in /api/command:', err);
    res.status(info.status).json({ error: info.message });
  }
});

app.post('/api/transcribe', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const { audioBase64, mimeType = 'audio/webm' } = req.body ?? {};
    if (typeof audioBase64 !== 'string' || audioBase64.length < 20) {
      res.status(400).json({ error: 'Audio data is missing or too short.' });
      return;
    }

    const normalizedMime = typeof mimeType === 'string' && mimeType.startsWith('audio/')
      ? mimeType.split(';')[0].trim()
      : 'audio/webm';

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: audioBase64,
          mime_type: normalizedMime,
        },
        {
          type: 'text',
          text: 'Transcribe this spoken voice command accurately. Return only the spoken words without extra commentary.',
        },
      ],
      store: false,
    });

    res.json({
      transcript: (interaction.output_text ?? '').trim(),
    });
  } catch (err) {
    const info = extractErrorMessage(err);
    console.error('Error in /api/transcribe:', err);
    res.status(info.status).json({ error: info.message });
  }
});

app.post('/api/tts/single', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const { text, voice = 'Kore', language = 'en-US', style = 'Clear, calm, helpful laptop assistant' } = req.body ?? {};
    if (typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'Please enter text to generate speech.' });
      return;
    }

    const selectedVoice = ALLOWED_VOICES.has(voice) ? voice : 'Kore';
    const cleanText = text.trim().slice(0, 2500);
    const cleanStyle = typeof style === 'string' && style.trim() ? style.trim().slice(0, 180) : 'Clear, natural voice';
    const cleanLang = typeof language === 'string' && language.trim() ? language.trim().slice(0, 16) : 'en-US';

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: cleanText,
          annotations: [
            {
              type: 'speech_metadata',
              style: cleanStyle,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: cleanLang,
            voice: selectedVoice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'No audio output was returned by the voice generator.' });
      return;
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
      voice: selectedVoice,
    });
  } catch (err) {
    const info = extractErrorMessage(err);
    console.error('Error in /api/tts/single:', err);
    res.status(info.status).json({ error: info.message });
  }
});

app.post('/api/tts/dialogue', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const { lines, speakers } = req.body ?? {};
    if (!Array.isArray(lines) || lines.length < 1 || lines.length > 12) {
      res.status(400).json({ error: 'Provide between 1 and 12 dialogue lines.' });
      return;
    }
    if (!Array.isArray(speakers) || speakers.length < 1 || speakers.length > 2) {
      res.status(400).json({ error: 'Provide 1 or 2 speaker voice assignments.' });
      return;
    }

    const validSpeakers = speakers.map((s: { speaker?: string; voice?: string }, idx: number) => ({
      speaker: String(s?.speaker || `Speaker ${idx + 1}`).trim().slice(0, 32),
      voice: ALLOWED_VOICES.has(String(s?.voice)) ? String(s.voice) : idx === 0 ? 'Puck' : 'Kore',
    }));

    const speakerNames = new Set(validSpeakers.map((s) => s.speaker));
    const inputBlocks = lines
      .filter((line: { text?: string }) => typeof line?.text === 'string' && line.text.trim())
      .map((line: { speaker?: string; text: string; style?: string }) => {
        const sp = speakerNames.has(String(line.speaker || '').trim())
          ? String(line.speaker).trim()
          : validSpeakers[0].speaker;
        const text = line.text.trim().slice(0, 600);
        const style = typeof line.style === 'string' && line.style.trim() ? line.style.trim().slice(0, 140) : 'Natural expressive delivery';
        return {
          type: 'text' as const,
          text: `${sp}: ${text}`,
          annotations: [
            {
              type: 'speech_metadata' as const,
              speaker: sp,
              style,
            },
          ],
        };
      });

    if (inputBlocks.length === 0) {
      res.status(400).json({ error: 'Add at least one non-empty dialogue line.' });
      return;
    }

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-tts',
      input: inputBlocks,
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: {
          speakers: validSpeakers,
        },
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'No dialogue audio was returned by the voice generator.' });
      return;
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
    });
  } catch (err) {
    const info = extractErrorMessage(err);
    console.error('Error in /api/tts/dialogue:', err);
    res.status(info.status).json({ error: info.message });
  }
});

app.post('/api/imagine', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const { prompt, style = 'Architectural Editorial', mood = 'Calm Morning Light', aspectRatio = '16:9' } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'Please describe what you want to imagine.' });
      return;
    }

    const dimensions: Record<string, { w: number; h: number }> = {
      '16:9': { w: 800, h: 450 },
      '4:3': { w: 800, h: 600 },
      '1:1': { w: 600, h: 600 },
      '3:4': { w: 600, h: 800 },
    };
    const dim = dimensions[String(aspectRatio)] ?? dimensions['16:9'];

    const systemInstruction = [
      'You are an executive art director and vector illustrator inside a creative desktop studio.',
      'Produce a polished visual concept package AND a rich, multi-layered custom SVG artwork.',
      `The SVG MUST use viewBox="0 0 ${dim.w} ${dim.h}", include xmlns="http://www.w3.org/2000/svg", use tasteful <defs> linear/radial gradients, atmospheric background layers, crisp geometric forms, foreground detail, shadows, and balanced composition matching the prompt.`,
      'Do NOT include any <script>, <foreignObject>, external image links, or inline event handlers in the SVG. Do NOT put raw gibberish text in the SVG — prefer pure visual illustration.',
      'Craft 4 distinct production-ready prompts (Photorealistic, Editorial, Isometric 3D, Concept Illustration) and 5 cohesive hex colors.',
    ].join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Concept description: ${prompt.trim().slice(0, 1500)}\nVisual style: ${String(style).slice(0, 100)}\nLighting & mood: ${String(mood).slice(0, 100)}\nCanvas aspect ratio: ${aspectRatio} (${dim.w}x${dim.h})`,
      system_instruction: systemInstruction,
      generation_config: {
        thinking_level: 'medium',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            summary: { type: 'string' },
            composition: { type: 'string' },
            lighting: { type: 'string' },
            palette: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  hex: { type: 'string' },
                  role: { type: 'string' },
                },
                required: ['name', 'hex', 'role'],
              },
            },
            promptVariations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  prompt: { type: 'string' },
                },
                required: ['label', 'prompt'],
              },
            },
            svgScene: { type: 'string', description: 'Complete valid standalone SVG illustration matching the exact requested viewBox.' },
          },
          required: ['title', 'summary', 'composition', 'lighting', 'palette', 'promptVariations', 'svgScene'],
        },
      },
      store: false,
    });

    const fallback = {
      title: 'Untitled Concept',
      summary: 'A visual concept generated from your description.',
      composition: 'Centered focal composition with layered foreground and backdrop.',
      lighting: String(mood),
      palette: [
        { name: 'Slate Base', hex: '#1E293B', role: 'Background' },
        { name: 'Cobalt Accent', hex: '#2563EB', role: 'Focal' },
        { name: 'Mist Surface', hex: '#E2E8F0', role: 'Midtone' },
        { name: 'Paper Light', hex: '#F8FAFC', role: 'Highlight' },
        { name: 'Deep Ink', hex: '#0F172A', role: 'Shadow' },
      ],
      promptVariations: [],
      svgScene: '',
    };

    const parsed = safeParseJson(interaction.output_text, fallback);
    const cleanSvg = sanitizeSvg(parsed.svgScene || '', String(aspectRatio));

    res.json({
      title: parsed.title || fallback.title,
      summary: parsed.summary || fallback.summary,
      composition: parsed.composition || fallback.composition,
      lighting: parsed.lighting || fallback.lighting,
      palette: Array.isArray(parsed.palette) ? parsed.palette.slice(0, 6) : fallback.palette,
      promptVariations: Array.isArray(parsed.promptVariations) ? parsed.promptVariations.slice(0, 4) : [],
      svgScene: cleanSvg,
      aspectRatio: String(aspectRatio),
    });
  } catch (err) {
    const info = extractErrorMessage(err);
    console.error('Error in /api/imagine:', err);
    res.status(info.status).json({ error: info.message });
  }
});

// Return JSON errors for unmatched /api/* routes (GET, POST, etc.) and middleware errors
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API route not found.' });
});

app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (!req.path.startsWith('/api/')) {
    next(err);
    return;
  }
  const e = err as { type?: string; status?: number; message?: string };
  if (e?.type === 'entity.too.large' || e?.status === 413) {
    res.status(413).json({ error: 'Uploaded audio or request payload is too large.' });
    return;
  }
  if (e?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON request payload.' });
    return;
  }
  console.error('Unhandled /api error:', err);
  res.status(typeof e?.status === 'number' && e.status >= 400 ? e.status : 500).json({
    error: e?.message || 'Unexpected server error.',
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  wss.on('error', (err) => {
    console.error('Live WebSocketServer error:', err);
  });

  server.on('upgrade', (request, socket, head) => {
    const rawUrl = (request.url || '').split('?')[0];
    const urlPath = rawUrl.length > 1 ? rawUrl.replace(/\/+$/, '') : rawUrl;
    if (urlPath === '/api/live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosing = false;
    let isLiveSent = false;
    let isAlive = true;

    const pingInterval = setInterval(() => {
      if (clientWs.readyState !== 1) return;
      if (!isAlive) {
        try {
          clientWs.terminate();
        } catch {
          // ignore terminate errors
        }
        return;
      }
      isAlive = false;
      try {
        clientWs.ping();
      } catch {
        // ignore ping errors
      }
    }, 20000);

    clientWs.on('pong', () => {
      isAlive = true;
    });

    const sendSafe = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === 1 /* OPEN */) {
        try {
          clientWs.send(JSON.stringify(payload));
        } catch {
          // ignore write errors on closing sockets
        }
      }
    };

    const closeSession = () => {
      if (isClosing) return;
      isClosing = true;
      clearInterval(pingInterval);
      if (session) {
        try {
          session.close();
        } catch {
          // ignore close errors
        }
        session = null;
      }
    };

    clientWs.on('message', async (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'start' && !session) {
        if (!process.env.GEMINI_API_KEY) {
          sendSafe({ type: 'error', error: 'GEMINI_API_KEY is not configured on the server.' });
          return;
        }

        const cfg = (msg.config ?? {}) as {
          voice?: string;
          buddyName?: string;
          persona?: string;
          responseStyle?: string;
          language?: string;
          liveMode?: string;
          commands?: Array<{ phrase: string; label: string; actionType: string }>;
        };

        const buddyName = String(cfg.buddyName || 'Atlas').trim().slice(0, 40);
        const voiceName = String(cfg.voice || 'Zephyr').trim().slice(0, 64) || 'Zephyr';
        const persona = String(cfg.persona || 'Calm, helpful, natural laptop buddy assistant.').slice(0, 400);
        const language = String(cfg.language || 'en-US').slice(0, 40);
        const liveMode = String(cfg.liveMode || 'auto').slice(0, 40);
        const styleRule =
          cfg.responseStyle === 'brief'
            ? 'Speak in crisp, short conversational replies (1 to 2 sentences).'
            : cfg.responseStyle === 'detailed'
            ? 'Give clear, thorough spoken answers without rambling.'
            : 'Speak naturally and concisely like a smart human desk companion.';

        const langInstruction =
          liveMode === 'hinglish'
            ? 'Respond naturally in conversational Hinglish (Hindi/Urdu mixed with English, whichever matches the user).'
            : liveMode === 'urdu'
            ? 'Respond warmly in natural spoken Urdu.'
            : liveMode === 'hindi'
            ? 'Respond warmly in natural spoken Hindi.'
            : liveMode === 'english'
            ? 'Respond clearly in natural spoken English.'
            : `Automatically mirror the exact language the user speaks (English, Urdu, Hindi, Hinglish, etc.). Preferred fallback: ${language}.`;

        const triggerSummary = Array.isArray(cfg.commands) && cfg.commands.length > 0
          ? `User custom triggers available: ${cfg.commands
              .slice(0, 12)
              .map((c) => `"${c.phrase}" -> ${c.label} (${c.actionType})`)
              .join('; ')}.`
          : '';

        const systemInstruction = [
          `You are ${buddyName}, a real-time live voice buddy assistant sitting on the user's laptop.`,
          `Persona: ${persona}`,
          styleRule,
          langInstruction,
          'You are in a live bidirectional voice call. Keep responses warm, spontaneous, and spoken-ready with zero markdown, zero bullet lists, and zero robotic phrasing.',
          'When the user asks to imagine/visualize something, call open_imagination_studio. When they want a downloadable narration/voice clip, call open_voice_studio. When they ask to navigate tabs, call switch_workspace_tab.',
          triggerSummary,
        ]
          .filter(Boolean)
          .join('\n');

        sendSafe({ type: 'status', status: 'connecting' });

        const connectLive = async (selectedVoice: string, includeTools: boolean) => {
          const activeSession = await liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: selectedVoice },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction,
              ...(includeTools ? { tools: [{ functionDeclarations: LIVE_WORKSPACE_TOOLS }] } : {}),
            },
            callbacks: {
              onopen: () => {
                if (!isLiveSent) {
                  isLiveSent = true;
                  sendSafe({ type: 'status', status: 'live', voice: selectedVoice });
                }
              },
              onmessage: (message: LiveServerMessage) => {
                const content = message.serverContent;

                if (content?.inputTranscription?.text) {
                  sendSafe({ type: 'inputTranscript', text: content.inputTranscription.text });
                }
                if (content?.outputTranscription?.text) {
                  sendSafe({ type: 'outputTranscript', text: content.outputTranscription.text });
                }

                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendSafe({ type: 'audio', data: part.inlineData.data });
                  }
                }

                if (content?.interrupted) {
                  sendSafe({ type: 'interrupted' });
                }
                if (content?.turnComplete) {
                  sendSafe({ type: 'turnComplete' });
                }

                for (const call of message.toolCall?.functionCalls ?? []) {
                  const args = (call.args ?? {}) as Record<string, unknown>;
                  sendSafe({
                    type: 'toolAction',
                    name: call.name,
                    args,
                  });
                  try {
                    activeSession.sendToolResponse({
                      functionResponses: [
                        {
                          id: call.id,
                          name: call.name,
                          response: { result: 'Done inside Atlas Buddy workspace.' },
                        },
                      ],
                    });
                  } catch {
                    // ignore response errors if session already closed
                  }
                }
              },
              onerror: (event: { message?: string }) => {
                if (!isClosing) {
                  sendSafe({
                    type: 'error',
                    error: event?.message || 'Live voice connection encountered an error.',
                  });
                }
              },
              onclose: (event: { reason?: string; code?: number }) => {
                if (!isClosing) {
                  sendSafe({
                    type: 'status',
                    status: 'closed',
                    reason: event?.reason || '',
                  });
                }
              },
            },
          });
          return activeSession;
        };

        try {
          let activeVoice = voiceName;
          let activeSession: Awaited<ReturnType<typeof liveAi.live.connect>>;
          try {
            activeSession = await connectLive(voiceName, true);
          } catch (primaryErr) {
            console.warn('Primary Gemini Live connect failed, retrying with safe defaults:', primaryErr);
            activeVoice = 'Charon';
            isLiveSent = false;
            activeSession = await connectLive(activeVoice, false);
            sendSafe({
              type: 'notice',
              message: `Connected using fallback voice ${activeVoice}.`,
            });
          }

          if (isClosing) {
            activeSession.close();
            return;
          }
          session = activeSession;
          if (!isLiveSent) {
            isLiveSent = true;
            sendSafe({ type: 'status', status: 'live', voice: activeVoice });
          }
        } catch (err) {
          const info = extractErrorMessage(err);
          console.error('Error connecting to Gemini Live:', err);
          sendSafe({ type: 'error', error: info.message });
          sendSafe({ type: 'status', status: 'closed' });
        }
        return;
      }

      if (msg.type === 'audio' && typeof msg.data === 'string' && session) {
        try {
          session.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch {
          // ignore transient send errors
        }
        return;
      }

      if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim() && session) {
        try {
          session.sendRealtimeInput({
            text: msg.text.trim().slice(0, 1000),
          });
        } catch {
          // ignore transient send errors
        }
        return;
      }

      if (msg.type === 'updatePersona' && typeof msg.systemInstruction === 'string' && session) {
        try {
          session.sendContextUpdate({
            systemInstruction: msg.systemInstruction.slice(0, 1200),
          });
          sendSafe({ type: 'notice', message: 'Live instructions updated.' });
        } catch {
          // ignore if unsupported mid-turn
        }
        return;
      }

      if (msg.type === 'stop') {
        closeSession();
        sendSafe({ type: 'status', status: 'closed' });
      }
    });

    clientWs.on('close', closeSession);
    clientWs.on('error', closeSession);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Atlas Buddy server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
