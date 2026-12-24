import type { VoiceLanguage } from "./voiceLanguages";
export const ROOM_DURATIONS = [15,30,60] as const;
export const ROOM_MAX_MEMBERS = 8;
export const ROOM_MAX_MESSAGES = 150;
// Reserved source characters, multiplied by the number of distinct translated targets.
export const ROOM_MAX_CHARS = 20000;
export const ROOM_MAX_PHRASE = 600;
export type RoomMode = "pair"|"multi";
export type RoomMember = {id:string; name:string; language:VoiceLanguage; host:boolean};
export type RoomMessage = {id:string; sender:string; name:string; source:VoiceLanguage; target?:VoiceLanguage; original:string; translated:string; targets?:VoiceLanguage[]; translations?:Partial<Record<VoiceLanguage,string>>; failedTargets?:VoiceLanguage[]; time:number; status:"pending"|"ready"|"failed"};
export type RoomView = {id:string; mode?:RoomMode; languages:VoiceLanguage[]; expiresAt:number; members:RoomMember[]; messages:RoomMessage[]; usedChars:number; usedMessages:number; me:RoomMember; version:number};
export type RoomCredentials = {id:string; token:string; invite?:string};
/** Never label a translation into one language as another. Legacy bilingual messages still work. */
export function roomCaption(m:RoomMessage,l:VoiceLanguage):string|null{
  if(m.status!=="ready")return null;
  if(l===m.source)return m.original;
  const translated=m.translations?.[l];
  if(typeof translated==="string"&&translated.trim())return translated;
  return m.target===l&&m.translated.trim()?m.translated:null;
}
export function roomTargetLanguages(mode:RoomMode|undefined,languages:VoiceLanguage[],members:RoomMember[],source:VoiceLanguage):VoiceLanguage[]{
  const candidates=mode==="multi"?members.map(m=>m.language):languages;
  return [...new Set(candidates.filter(l=>l!==source))];
}
export function roomTranslationCost(text:string,targets:VoiceLanguage[]):number{
  // UTF-16 length conservatively reserves at least the provider's Unicode source character count.
  return text.length*new Set(targets).size;
}
