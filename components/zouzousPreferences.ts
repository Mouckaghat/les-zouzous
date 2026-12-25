import { isVoiceLanguage, type VoiceLanguage } from "../lib/voiceLanguages";
// Device-local settings only. Never store transcripts, recordings or credentials.
export type Preferences = {
  uiLang: "en" | "fr" | "de" | null;
  mode: "translator" | "communicator" | "lili_visual" | "academy" | "usage";
  autoSource: VoiceLanguage;
  autoTarget: VoiceLanguage;
  communicatorView: "conversation" | "live" | "auto" | "ninja";
  ninjaTarget: VoiceLanguage;
  ninjaSource: "auto" | VoiceLanguage;
  ninjaProfile: "conversation" | "immersion";
  conversationSource: string;
  conversationTarget: string;
  conversationVoice: boolean;
  liveSource: string;
  liveTarget: string;
  liveVoice: boolean;
  voices: Record<string, string>;
};
const KEY = "les-zouzous.preferences.v1";
const LIVE_LANGUAGES = ["French", "German", "English", "Russian", "Korean", "Japanese", "Chinese", "Swedish", "Spanish"];
const CONVERSATION_LANGUAGES = [...LIVE_LANGUAGES, "Italian", "Auto-detect"];
const VOICE_LOCALES = ["fr-FR", "de-DE", "en-US", "ru-RU", "ko-KR", "ja-JP", "zh-CN", "sv-SE", "it-IT", "es-ES"];
const defaults = (): Preferences => ({
  uiLang: null, mode: "translator", communicatorView: "conversation",
  autoSource:"fr", autoTarget:"de", ninjaTarget:"fr", ninjaSource:"auto", ninjaProfile:"conversation",
  conversationSource: "French", conversationTarget: "German", conversationVoice: true,
  liveSource: "French", liveTarget: "German", liveVoice: true, voices: {}
});

export function sanitizePreferences(input: unknown): Preferences {
  const result = defaults();
  if (!input || typeof input !== "object" || Array.isArray(input)) return result;
  const raw = input as Record<string, unknown>;
  if (raw.uiLang === "en" || raw.uiLang === "fr" || raw.uiLang === "de") result.uiLang = raw.uiLang;
  if (raw.mode === "translator" || raw.mode === "communicator" || raw.mode === "lili_visual" || raw.mode === "academy" || raw.mode === "usage") result.mode = raw.mode;
  if (isVoiceLanguage(raw.autoSource) && isVoiceLanguage(raw.autoTarget) && raw.autoSource!==raw.autoTarget) {result.autoSource=raw.autoSource;result.autoTarget=raw.autoTarget;}
  if (raw.communicatorView === "conversation" || raw.communicatorView === "live" || raw.communicatorView === "auto" || raw.communicatorView === "ninja") result.communicatorView = raw.communicatorView;
  if (isVoiceLanguage(raw.ninjaTarget)) result.ninjaTarget=raw.ninjaTarget;
  if (raw.ninjaProfile==="conversation"||raw.ninjaProfile==="immersion") result.ninjaProfile=raw.ninjaProfile;
  if (raw.ninjaSource==="auto" || isVoiceLanguage(raw.ninjaSource)) result.ninjaSource=raw.ninjaSource;
  for (const field of ["conversationSource", "conversationTarget"] as const) {
    if (typeof raw[field] === "string" && CONVERSATION_LANGUAGES.includes(raw[field])) result[field] = raw[field];
  }
  for (const field of ["liveSource", "liveTarget"] as const) {
    if (typeof raw[field] === "string" && LIVE_LANGUAGES.includes(raw[field])) result[field] = raw[field];
  }
  if (typeof raw.conversationVoice === "boolean") result.conversationVoice = raw.conversationVoice;
  if (typeof raw.liveVoice === "boolean") result.liveVoice = raw.liveVoice;
  if (raw.voices && typeof raw.voices === "object" && !Array.isArray(raw.voices)) {
    const voices = raw.voices as Record<string, unknown>;
    for (const locale of VOICE_LOCALES) {
      const value = voices[locale];
      if (typeof value === "string" && value.length <= 500 && value !== "") result.voices[locale] = value;
    }
  }
  return result;
}

export function readPreferences(): Preferences {
  try {
    if (typeof window !== "undefined") {
      const stored = window.localStorage.getItem(KEY);
      if (stored) return sanitizePreferences(JSON.parse(stored));
    }
  } catch { /* private browsing, blocked storage or malformed values */ }
  return defaults();
}

export function savePreferences(patch: Partial<Preferences>): void {
  try {
    if (typeof window !== "undefined") {
      const value = sanitizePreferences({ ...readPreferences(), ...patch });
      window.localStorage.setItem(KEY, JSON.stringify(value));
    }
  } catch { /* the application works without persistent storage */ }
}

export function chooseSpeechVoice(voices: SpeechSynthesisVoice[], locale: string, preferred?: string): SpeechSynthesisVoice | undefined {
  const normal = (value: string) => value.toLowerCase().replace(/_/g, "-");
  const matching = voices.filter(v => normal(v.lang).split("-")[0] === normal(locale).split("-")[0]);
  return matching.find(v => v.voiceURI === preferred)
    ?? matching.find(v => v.localService && normal(v.lang) === normal(locale))
    ?? matching.find(v => v.localService)
    ?? matching.find(v => normal(v.lang) === normal(locale))
    ?? matching[0];
}

