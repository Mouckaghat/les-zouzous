import { isVoiceLanguage, languageCodes, VOICE_LANGUAGES, type VoiceLanguage } from "./voiceLanguages";
export const VOCAB_KEY="les-zouzous.academy.v1";
export type Word = { id:string; term:string; language:VoiceLanguage; meaning:string; meaningLanguage:VoiceLanguage; note:string; addedAt:number; reviewedAt:number; dueAt:number; stage:number };
export type Draft = Pick<Word,"term"|"language"|"meaning"|"meaningLanguage"|"note">;
export const emptyDraft=(language:VoiceLanguage="ja", meaningLanguage:VoiceLanguage="en"):Draft=>({term:"",language,meaning:"",meaningLanguage,note:""});
export const normalizeTerm=(s:string)=>s.normalize("NFKC").trim().toLocaleLowerCase().replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu,"");
const safeTime=(n:unknown,d:number)=>typeof n==="number"&&Number.isFinite(n)&&n>=0?n:d;
export function sanitizeWords(input:unknown):Word[] {
  if(!Array.isArray(input)) return [];
  const out:Word[]=[]; const seen=new Set<string>();
  for(const raw of input.slice(0,3000)) {
    if(!raw || typeof raw!=="object" || typeof raw.id!=="string" || !raw.id || raw.id.length>100 || seen.has(raw.id) || !isVoiceLanguage(raw.language) || !isVoiceLanguage(raw.meaningLanguage) || typeof raw.term!=="string" || !raw.term.trim() || typeof raw.meaning!=="string" || !raw.meaning.trim())continue;
    seen.add(raw.id);const addedAt=safeTime(raw.addedAt,Date.now());
    out.push({id:raw.id,term:raw.term.trim().slice(0,500),language:raw.language,meaning:raw.meaning.trim().slice(0,3000),meaningLanguage:raw.meaningLanguage,note:typeof raw.note==="string"?raw.note.trim().slice(0,3000):"",addedAt,reviewedAt:safeTime(raw.reviewedAt,0),dueAt:safeTime(raw.dueAt,addedAt),stage:typeof raw.stage==="number"&&Number.isInteger(raw.stage)?Math.max(0,Math.min(5,raw.stage)):0});
  }return out;
}
export function mergeWords(current:Word[],incoming:Word[]):Word[] {
  const map=new Map(current.map(w=>[`${w.language}:${normalizeTerm(w.term)}:${w.meaningLanguage}`,w]));
  // Existing entries win: importing a backup must never silently discard newer edits.
  for(const w of incoming){const k=`${w.language}:${normalizeTerm(w.term)}:${w.meaningLanguage}`;if(!map.has(k)&&![...map.values()].some(x=>x.id===w.id))map.set(k,w);}
  return [...map.values()].slice(0,3000);
}
export function scheduleReview(w:Word,known:boolean,now=Date.now()):Word {
  const stage=known?Math.min(5,w.stage+1):0;
  const days=[0,1,3,7,14,30][stage];
  const delay=known?days*86400000:10*60000;
  return {...w,stage,reviewedAt:now,dueAt:now+delay};
}
export function findWord(words:Word[],query:string):Word|undefined {
  const normalized=normalizeTerm(query);return words.find(w=>normalizeTerm(w.term)===normalized);
}
const aliases:Record<string,VoiceLanguage>={french:"fr",français:"fr",francais:"fr",german:"de",deutsch:"de",allemand:"de",english:"en",anglais:"en",swedish:"sv",sweden:"sv",suédois:"sv",swedisch:"sv",russian:"ru",russe:"ru",russisch:"ru",japanese:"ja",japonais:"ja",japanisch:"ja",korean:"ko",coréen:"ko",coreen:"ko",koreanisch:"ko",spanish:"es",espagnol:"es",spanisch:"es",chinese:"zh",chinois:"zh",chinesisch:"zh",italian:"it",italien:"it",italienisch:"it"};
for(const c of languageCodes) aliases[VOICE_LANGUAGES[c].name.toLowerCase()]=c;
export function parseStudyQuestion(text:string) {
  const clean=text.trim().replace(/^(?:hey|hi|salut|hallo)[,\s]+les\s+zouzous[,\s:]+/iu,"").trim();
  const memory=clean.match(/^(?:what does\s+(.+?)\s+mean|what is\s+(.+?)|que signifie\s+(.+?)|was bedeutet\s+(.+?))\s*[?.!]*$/iu);
  const language=clean.match(/^(?:what is|how do (?:you|i) say|translate|comment (?:dit-on|dire)|wie (?:sagt man|sage ich))\s+(.+?)\s+(?:in|en|auf)\s+(.+?)\s*[?.!]*$/iu);
  if(language){const target=aliases[normalizeTerm(language[2])];if(target)return {phrase:language[1].replace(/^["“«']|["”»']$/gu,"").trim(),target,memoryOnly:false};}
  if(memory)return {phrase:(memory[1]||memory[2]||memory[3]||memory[4]).replace(/^["“«']|["”»']$/gu,"").trim(),target:undefined,memoryOnly:true};
  return {phrase:clean,target:undefined,memoryOnly:false};
}
