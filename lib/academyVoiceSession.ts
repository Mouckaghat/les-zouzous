import {emptyDraft,findWord,normalizeTerm,parseStudyQuestion,parseTeachingQuestion,type Draft,type Word} from "./zouzousVocabulary";
import {type VoiceLanguage} from "./voiceLanguages";
export const ACADEMY_SESSION_MS=10*60*1000;
export const ACADEMY_MAX_TURNS=30;
export type AcademyPhase="idle"|"listening"|"translating"|"speaking"|"review"|"paused"|"finished";
export type LessonMode="ask"|"practice";
export type SpeechPart={text:string;lang:VoiceLanguage};
export type Rating="known"|"again"|"skip"|"stop";
export type LessonState={phase:AcademyPhase;status:string;heard?:string;answer?:string;answerLanguage?:VoiceLanguage;expected?:string;meaning?:string;comparison?:string;turns?:number};
export type SessionConfig={mode:LessonMode;source:VoiceLanguage;target:VoiceLanguage};
export type VoiceDeps={
  listen(lang:VoiceLanguage,signal:AbortSignal):Promise<string>;
  speak(part:SpeechPart,signal:AbortSignal):Promise<void>;
  getWords(refresh:boolean,signal:AbortSignal):Promise<Word[]>;
  translate(text:string,from:VoiceLanguage,to:VoiceLanguage,signal:AbortSignal):Promise<string>;
  teach(draft:Draft):void;
  rate(word:Word,rating:"known"|"again",signal:AbortSignal):Promise<boolean>;
  chooseRating(lang:VoiceLanguage,signal:AbortSignal):Promise<Rating|null>;
  state(patch:LessonState):void;
};
export const coachLanguage=(lang:VoiceLanguage):"en"|"fr"|"de"=>lang==="fr"||lang==="de"?lang:"en";
const prompts={
 en:{missing:"This word is not in your notebook yet.",repeat:"Repeat the word.",match:"The recognized text matches.",different:"The recognized text differs. Listen again if you like.",none:"No speech was recognized.",rating:"Say I knew it, again, skip, or stop session.",noWords:"There are no words in this study language. Add vocabulary first."},
 fr:{missing:"Ce mot ne figure pas encore dans ton carnet.",repeat:"Répète le mot.",match:"Le texte reconnu correspond.",different:"Le texte reconnu est différent. Réécoute si tu veux.",none:"Aucune parole reconnue.",rating:"Dis je savais, encore, passer, ou arrêter la session.",noWords:"Il n’y a aucun mot dans cette langue. Ajoute du vocabulaire."},
 de:{missing:"Dieses Wort steht noch nicht in deinem Vokabelheft.",repeat:"Wiederhole das Wort.",match:"Der erkannte Text stimmt überein.",different:"Der erkannte Text ist anders. Höre es dir noch einmal an.",none:"Keine Sprache erkannt.",rating:"Sage ich wusste es, nochmal, überspringen oder Sitzung beenden.",noWords:"Es gibt keine Wörter in dieser Lernsprache. Füge zuerst Vokabeln hinzu."}
};
const cleanCommand=(text:string)=>normalizeTerm(text).replace(/^(?:(?:hey|hi|salut|hallo)[,\s]+)?les\s+zouzous[,\s:]+/iu,"").replace(/[’']/g,"'").replace(/\s+/g," ");
export function voiceCommand(text:string):"stop"|"repeat"|null{
 const n=cleanCommand(text);
 if(["stop session","end session","stop listening","arrêter la session","arreter la session","arrête la session","sitzung beenden","stoppe die sitzung"].includes(n))return "stop";
 if(["repeat answer","repeat the answer","répète la réponse","repete la reponse","antwort wiederholen","wiederhole die antwort"].includes(n))return "repeat";
 return null;
}
export function ratingCommand(text:string):Rating|null{
 if(voiceCommand(text)==="stop")return "stop";
 const n=cleanCommand(text);
 if(["i knew it","i know it","je savais","je le savais","ich wusste es","ich weiß es","ich weiss es"].includes(n))return "known";
 if(["again","try again","encore","réessayer","nochmal","noch mal","noch einmal","erneut"].includes(n))return "again";
 if(["skip","next word","passer","mot suivant","überspringen","nächstes wort"].includes(n))return "skip";
 return null;
}
// Recognition provides orthographic evidence, not phonetic or accent scoring.
export function recognizedTextMatches(expected:string,heard:string):boolean{
 const normalize=(s:string)=>s.normalize("NFKC").toLocaleLowerCase().replace(/[\s\p{P}\p{Z}]+/gu,"");
 const a=normalize(expected),b=normalize(heard);
 return !!a&&a===b;
}
export function studyWords(words:Word[],lang:VoiceLanguage,now=Date.now()):Word[]{
 return words.filter(w=>w.language===lang).sort((a,b)=>Number(b.dueAt<=now)-Number(a.dueAt<=now)||a.dueAt-b.dueAt);
}
const check=(s:AbortSignal)=>{if(s.aborted)throw new Error("Session stopped.");};
export async function runAcademySession(config:SessionConfig,deps:VoiceDeps,signal:AbortSignal){
 const coach=coachLanguage(config.source), strings=prompts[coach];
 let turns=0;
 const state=(patch:LessonState)=>{check(signal);deps.state({...patch,turns});};
 async function say(parts:SpeechPart[],status:string){
   for(const part of parts){check(signal);state({phase:"speaking",status});await deps.speak(part,signal);check(signal);}
 }
 async function listen(lang:VoiceLanguage,status:string){
   state({phase:"listening",status});const heard=(await deps.listen(lang,signal)).trim().slice(0,3000);check(signal);return heard;
 }
 if(config.mode==="ask"){
   let silence=0,last:SpeechPart[]=[];
   while(turns<ACADEMY_MAX_TURNS){
     const heard=await listen(config.source,"Listening for your question");
     if(!heard){if(++silence>=2){state({phase:"paused",status:"No speech detected. Start again when ready."});return;}continue;}
     silence=0;
     if(voiceCommand(heard)==="stop"){state({phase:"finished",status:"Session stopped.",heard});return;}
     turns++;
     if(voiceCommand(heard)==="repeat"){
       if(last.length)await say(last,"Repeating last answer");
       else state({phase:"translating",status:"No answer to repeat yet.",heard});
       continue;
     }
     state({phase:"translating",status:"Preparing your answer",heard,answer:"",expected:"",meaning:"",comparison:""});
     const teaching=parseTeachingQuestion(heard);
     if(teaching){check(signal);deps.teach({...emptyDraft(config.source,config.source),...teaching});return;}
     const question=parseStudyQuestion(heard);
     const words=await deps.getWords(true,signal);check(signal);
     const known=findWord(words,question.phrase,question.target??config.source);
     let answer:string,lang:VoiceLanguage;
     if(known&&(!question.target||known.meaningLanguage===question.target)){
       answer=known.meaning;lang=known.meaningLanguage;
       last=[{text:known.term,lang:known.language},{text:known.meaning,lang},...(known.note?[{text:known.note,lang}]:[])];
     }else if(question.memoryOnly){
       answer=strings.missing;lang=coach;last=[{text:answer,lang}];
     }else{
       const to=question.target??config.target;
       if(to===config.source){state({phase:"paused",status:"Choose a different target language.",heard});return;}
       answer=await deps.translate(question.phrase,config.source,to,signal);check(signal);lang=to;last=[{text:answer,lang}];
     }
     state({phase:"speaking",status:"Answer",heard,answer,answerLanguage:lang});
     await say(last,"Reading your answer");
   }
 }else{
   state({phase:"translating",status:"Loading your vocabulary"});
   const words=studyWords(await deps.getWords(true,signal),config.target);check(signal);
   if(!words.length){
     state({phase:"finished",status:strings.noWords,answer:strings.noWords,answerLanguage:coach});return;
   }
   for(const word of words){
     if(turns>=ACADEMY_MAX_TURNS)break;
     turns++;
     state({phase:"speaking",status:"Listen to the model word",expected:word.term,meaning:word.meaning,answer:word.term,answerLanguage:word.language,heard:"",comparison:""});
     await say([{text:word.term,lang:word.language},{text:strings.repeat,lang:coach}],"Listen, then repeat");
     const heard=await listen(word.language,"Your turn · repeat the word");
     const comparison=!heard?strings.none:recognizedTextMatches(word.term,heard)?strings.match:strings.different;
     state({phase:"speaking",status:"Compare the recognized text",heard,comparison});
     await say([{text:comparison,lang:coach},{text:strings.rating,lang:coach}],"Review your attempt");
     state({phase:"review",status:"Say or choose a review result",heard,comparison});
     const rating=await deps.chooseRating(coach,signal);check(signal);
     if(rating==="stop"||rating===null){state({phase:"paused",status:"Practice ended. Only explicitly rated words were updated."});return;}
     if(rating!=="skip"){
       const saved=await deps.rate(word,rating,signal);check(signal);
       if(!saved){state({phase:"paused",status:"Review was not saved. Refresh your notebook and try again."});return;}
     }
   }
 }
 state({phase:"finished",status:turns>=ACADEMY_MAX_TURNS?"Session turn limit reached. Start another when ready.":"Practice complete."});
}
