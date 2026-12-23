export const VOICE_LANGUAGES = {
  fr: { name: "French", flag: "🇫🇷", locale: "fr-FR", voiceTarget: "fr", textTarget: "FR", aure: true },
  de: { name: "German", flag: "🇩🇪", locale: "de-DE", voiceTarget: "de", textTarget: "DE", aure: true },
  en: { name: "English", flag: "🇬🇧", locale: "en-US", voiceTarget: "en-US", textTarget: "EN-US", aure: true },
  sv: { name: "Swedish", flag: "🇸🇪", locale: "sv-SE", voiceTarget: "sv", textTarget: "SV", aure: false },
  ru: { name: "Russian", flag: "🇷🇺", locale: "ru-RU", voiceTarget: "ru", textTarget: "RU", aure: false },
  ja: { name: "Japanese", flag: "🇯🇵", locale: "ja-JP", voiceTarget: "ja", textTarget: "JA", aure: true },
  ko: { name: "Korean", flag: "🇰🇷", locale: "ko-KR", voiceTarget: "ko", textTarget: "KO", aure: true },
  es: { name: "Spanish", flag: "🇪🇸", locale: "es-ES", voiceTarget: "es", textTarget: "ES", aure: true },
  zh: { name: "Chinese (Simplified)", flag: "🇨🇳", locale: "zh-CN", voiceTarget: "zh-HANS", textTarget: "ZH-HANS", aure: false },
  it: { name: "Italian", flag: "🇮🇹", locale: "it-IT", voiceTarget: "it", textTarget: "IT", aure: false },
} as const;
export type VoiceLanguage = keyof typeof VOICE_LANGUAGES;
export const languageCodes = Object.keys(VOICE_LANGUAGES) as VoiceLanguage[];
export const isVoiceLanguage = (v: unknown): v is VoiceLanguage => typeof v === "string" && Object.prototype.hasOwnProperty.call(VOICE_LANGUAGES,v);
export function normalizeVoiceLanguage(v: unknown): VoiceLanguage | undefined {const l=typeof v === "string" ? v.toLowerCase().split("-")[0] : "";return isVoiceLanguage(l)?l:undefined;}
export const otherLanguage = (v: VoiceLanguage, a: VoiceLanguage, b: VoiceLanguage) => v === a ? b : a;
export function validPair(a: unknown,b: unknown): a is VoiceLanguage {return isVoiceLanguage(a)&&isVoiceLanguage(b)&&a!==b;}
export const languageName = (v: VoiceLanguage) => VOICE_LANGUAGES[v].name;
