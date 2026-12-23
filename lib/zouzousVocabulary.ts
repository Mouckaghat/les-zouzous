import { isVoiceLanguage, languageCodes, VOICE_LANGUAGES, type VoiceLanguage } from "./voiceLanguages";
export const VOCAB_KEY="les-zouzous.academy.v1";
export type Word = { id:string; term:string; language:VoiceLanguage; meaning:string; meaningLanguage:VoiceLanguage; note:string; aliases?:string[]; addedAt:number; reviewedAt:number; dueAt:number; stage:number };
export type Draft = Pick<Word,"term"|"language"|"meaning"|"meaningLanguage"|"note"|"aliases">;
export const emptyDraft=(language:VoiceLanguage="ja", meaningLanguage:VoiceLanguage="en"):Draft=>({term:"",language,meaning:"",meaningLanguage,note:"",aliases:[]});
export const normalizeTerm=(s:string)=>s.normalize("NFKC").trim().toLocaleLowerCase().replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu,"");
export function sanitizeAliases(value:unknown):string[]{
  if(!Array.isArray(value))return [];
  const result:string[]=[];const keys=new Set<string>();
  for(const raw of value){if(typeof raw!=="string")continue;const alias=raw.trim().slice(0,120);const key=normalizeTerm(alias);if(key&&!keys.has(key)){keys.add(key);result.push(alias);}if(result.length>=10)break;}
  return result;
}
const safeTime=(n:unknown,d:number)=>typeof n==="number"&&Number.isFinite(n)&&n>=0?n:d;
export function sanitizeWords(input:unknown):Word[] {
  if(!Array.isArray(input)) return [];
  const out:Word[]=[]; const seen=new Set<string>();
  for(const raw of input.slice(0,3000)) {
    if(!raw || typeof raw!=="object" || typeof raw.id!=="string" || !raw.id || raw.id.length>100 || seen.has(raw.id) || !isVoiceLanguage(raw.language) || !isVoiceLanguage(raw.meaningLanguage) || typeof raw.term!=="string" || !raw.term.trim() || typeof raw.meaning!=="string" || !raw.meaning.trim())continue;
    seen.add(raw.id);const addedAt=safeTime(raw.addedAt,Date.now());
    out.push({id:raw.id,term:raw.term.trim().slice(0,500),language:raw.language,meaning:raw.meaning.trim().slice(0,3000),meaningLanguage:raw.meaningLanguage,note:typeof raw.note==="string"?raw.note.trim().slice(0,3000):"",aliases:sanitizeAliases(raw.aliases),addedAt,reviewedAt:safeTime(raw.reviewedAt,0),dueAt:safeTime(raw.dueAt,addedAt),stage:typeof raw.stage==="number"&&Number.isInteger(raw.stage)?Math.max(0,Math.min(5,raw.stage)):0});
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
const latinAccentKey=(s:string)=>{const n=normalizeTerm(s);return /\p{Script=Latin}/u.test(n)&&![...n].some(c=>/\p{L}/u.test(c)&&!/\p{Script=Latin}/u.test(c))?n.normalize("NFD").replace(/\p{M}/gu,""):null;};
export function findWord(words:Word[],query:string,preferredMeaning?:VoiceLanguage):Word|undefined {
  const normalized=normalizeTerm(query);if(!normalized)return undefined;
  const unique=(candidates:Word[])=>{const preferred=preferredMeaning?candidates.filter(w=>w.meaningLanguage===preferredMeaning):[];const pool=preferred.length?preferred:candidates;return pool.length===1?pool[0]:undefined;};
  const exact=words.filter(w=>normalizeTerm(w.term)===normalized);
  if(exact.length)return unique(exact);
  const aliases=words.filter(w=>w.aliases?.some(a=>normalizeTerm(a)===normalized));if(aliases.length)return unique(aliases);
  const key=latinAccentKey(query);if(!key)return undefined;
  return unique(words.filter(w=>[w.term,...(w.aliases??[])].some(a=>latinAccentKey(a)===key)));
}
const cleanQuestion=(text:string)=>text.trim().replace(/^(?:(?:hey|hi|salut|hallo)[,\s]+)?les\s+zouzous[,\s:]+/iu,"").trim();
export function parseTeachingQuestion(text:string):{term:string;meaning:string}|null{
  const clean=cleanQuestion(text);
  const match=clean.match(/^(?:remember(?: that)?|learn|teach(?: les zouzous)?|souviens-toi(?: que)?|mémorise|memorise|merke dir)\s+(.+?)\s*(?:\s+means\s+|\s+signifie\s+|\s+bedeutet\s+|:\s*)(.+)$/iu);
  if(!match)return null;
  const term=match[1].replace(/^["“«']|["”»']$/gu,"").trim(),meaning=match[2].trim();
  return term&&meaning?{term:term.slice(0,500),meaning:meaning.slice(0,3000)}:null;
}
const aliases:Record<string,VoiceLanguage>={french:"fr",français:"fr",francais:"fr",german:"de",deutsch:"de",allemand:"de",english:"en",anglais:"en",swedish:"sv",sweden:"sv",suédois:"sv",swedisch:"sv",russian:"ru",russe:"ru",russisch:"ru",japanese:"ja",japonais:"ja",japanisch:"ja",korean:"ko",coréen:"ko",coreen:"ko",koreanisch:"ko",spanish:"es",espagnol:"es",spanisch:"es",chinese:"zh",chinois:"zh",chinesisch:"zh",italian:"it",italien:"it",italienisch:"it"};
for(const c of languageCodes) aliases[VOICE_LANGUAGES[c].name.toLowerCase()]=c;
export function parseStudyQuestion(text:string) {
  const clean=cleanQuestion(text).replace(/^do you remember what\s+(.+?)\s+means?[?.!]*$/iu,"what does $1 mean");
  const memory=clean.match(/^(?:what does\s+(.+?)\s+mean|what is\s+(.+?)|que signifie\s+(.+?)|was bedeutet\s+(.+?)|do you remember\s+(.+?)|que veut dire\s+(.+?)|was ist\s+(.+?))\s*[?.!]*$/iu);
  const language=clean.match(/^(?:what is|how do (?:you|i) say|translate|comment (?:dit-on|dire)|wie (?:sagt man|sage ich))\s+(.+?)\s+(?:in|en|auf)\s+(.+?)\s*[?.!]*$/iu);
  if(language){const target=aliases[normalizeTerm(language[2])];if(target)return {phrase:language[1].replace(/^["“«']|["”»']$/gu,"").trim(),target,memoryOnly:false};}
  if(memory)return {phrase:(memory[1]||memory[2]||memory[3]||memory[4]||memory[5]||memory[6]||memory[7]).replace(/^["“«']|["”»']$/gu,"").trim(),target:undefined,memoryOnly:true};
  return {phrase:clean,target:undefined,memoryOnly:false};
}
