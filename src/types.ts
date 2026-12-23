export type WorkspaceTab = 'hub' | 'live' | 'text' | 'voice' | 'imagine';

export type VoiceName = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export type LiveLanguageMode = 'auto' | 'english' | 'hinglish' | 'urdu' | 'hindi';

export type ResponseStyle = 'brief' | 'balanced' | 'detailed';

export type ThemeMode = 'jarvis' | 'cyber' | 'light';

export interface VoiceProfile {
  id: VoiceName;
  name: string;
  tone: string;
  bestFor: string;
}

export const VOICE_PROFILES: VoiceProfile[] = [
  { id: 'Kore', name: 'Kore', tone: 'Balanced & poised', bestFor: 'Daily briefings and assistant replies' },
  { id: 'Puck', name: 'Puck', tone: 'Bright & conversational', bestFor: 'Casual companion chat and dialogue' },
  { id: 'Charon', name: 'Charon', tone: 'Calm & measured', bestFor: 'Long-form reading and focus notes' },
  { id: 'Fenrir', name: 'Fenrir', tone: 'Warm & grounded', bestFor: 'Narration and executive summaries' },
  { id: 'Zephyr', name: 'Zephyr', tone: 'Crisp & agile', bestFor: 'Short voice commands and alerts' },
];

export const LANGUAGE_OPTIONS = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'es-ES', label: 'Spanish' },
  { code: 'fr-FR', label: 'French' },
  { code: 'de-DE', label: 'German' },
  { code: 'ur-PK', label: 'Urdu' },
  { code: 'hi-IN', label: 'Hindi' },
  { code: 'ar-SA', label: 'Arabic' },
  { code: 'ja-JP', label: 'Japanese' },
];

export interface VoiceCommandRule {
  id: string;
  phrase: string;
  label: string;
  actionType: 'text' | 'imagine' | 'voice';
  template: string;
  autoSpeak: boolean;
}

export const DEFAULT_VOICE_COMMANDS: VoiceCommandRule[] = [
  {
    id: 'cmd-briefing',
    phrase: 'morning briefing',
    label: 'Morning Briefing',
    actionType: 'text',
    template: 'Give me a crisp three-point plan to structure a focused workday on my laptop.',
    autoSpeak: true,
  },
  {
    id: 'cmd-email',
    phrase: 'draft email',
    label: 'Draft Email',
    actionType: 'text',
    template: 'Help me draft a polite, concise professional follow-up email about project progress.',
    autoSpeak: false,
  },
  {
    id: 'cmd-focus',
    phrase: 'focus sprint',
    label: 'Focus Sprint',
    actionType: 'text',
    template: 'Create a 45-minute deep work sprint checklist with a clear 5-minute break routine.',
    autoSpeak: true,
  },
  {
    id: 'cmd-imagine-desk',
    phrase: 'imagine workspace',
    label: 'Visualize Workspace',
    actionType: 'imagine',
    template: 'A sunlit minimalist architectural studio desk with a laptop, ceramic mug, and botanical window view',
    autoSpeak: false,
  },
  {
    id: 'cmd-voice-intro',
    phrase: 'read greeting',
    label: 'Read Buddy Greeting',
    actionType: 'voice',
    template: 'Good to see you back. Your desk companion is ready whenever you want to speak, plan, or create.',
    autoSpeak: true,
  },
];

export interface BuddySettings {
  buddyName: string;
  wakePhrase: string;
  persona: string;
  responseStyle: ResponseStyle;
  defaultVoice: VoiceName;
  liveVoice: string;
  liveLanguageMode: LiveLanguageMode;
  liveAutoNavigate: boolean;
  defaultLanguage: string;
  autoSpeak: boolean;
  chimesEnabled: boolean;
  handsFreeWake: boolean;
  theme: ThemeMode;
  useServerTranscribe: boolean;
}

export const DEFAULT_SETTINGS: BuddySettings = {
  buddyName: 'Jarvis',
  wakePhrase: 'Hey Jarvis',
  persona: 'Composed, razor-sharp, polite desktop assistant styled after a classic British AI butler. Speaks concisely and gets things done immediately.',
  responseStyle: 'balanced',
  defaultVoice: 'Charon',
  liveVoice: 'Charon',
  liveLanguageMode: 'auto',
  liveAutoNavigate: true,
  defaultLanguage: 'en-US',
  autoSpeak: true,
  chimesEnabled: true,
  handsFreeWake: false,
  theme: 'jarvis',
  useServerTranscribe: true,
};

export interface MissionNote {
  id: string;
  text: string;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  title?: string;
  intent?: 'answer' | 'draft' | 'plan' | 'code' | 'summarize' | 'imagine' | 'speak' | 'command';
  actionPrompt?: string;
  source?: 'text' | 'voice';
  timestamp: number;
}

export interface VoiceClip {
  id: string;
  label: string;
  textPreview: string;
  mode: 'single' | 'dialogue';
  voiceLabel: string;
  audioDataUrl: string;
  createdAt: number;
}

export interface PaletteColor {
  name: string;
  hex: string;
  role: string;
}

export interface PromptVariation {
  label: string;
  prompt: string;
}

export interface ImaginationConcept {
  id: string;
  prompt: string;
  style: string;
  mood: string;
  aspectRatio: '16:9' | '4:3' | '1:1' | '3:4';
  title: string;
  summary: string;
  composition: string;
  lighting: string;
  palette: PaletteColor[];
  promptVariations: PromptVariation[];
  svgScene: string;
  createdAt: number;
}

export const STUDIO_IMAGES = {
  emblem: '/src/assets/images/buddy_studio_emblem_1798030535296.jpg',
  desk: '/src/assets/images/imagination_preview_desk_1798030532660.jpg',
};
