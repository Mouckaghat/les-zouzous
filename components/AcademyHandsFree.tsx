"use client";
import {useEffect,useRef,useState} from "react";
import {AuroraHeading,AuroraOrb,AuroraFoot} from "./Aurora";
import {academySpeak,recognizeOnce,speechAvailable} from "./academySpeech";
import {ACADEMY_MAX_TURNS,ACADEMY_SESSION_MS,coachLanguage,ratingCommand,runAcademySession,type LessonMode,type LessonState,type Rating} from "../lib/academyVoiceSession";
import {VOICE_LANGUAGES,languageCodes,languageName,type VoiceLanguage} from "../lib/voiceLanguages";
import {scheduleReview,type Draft,type Word} from "../lib/zouzousVocabulary";
import type {useMemoryNotebook} from "./useMemoryNotebook";

type Props={source:VoiceLanguage;target:VoiceLanguage;setSource:(v:VoiceLanguage)=>void;setTarget:(v:VoiceLanguage)=>void;code:string;setCode:(v:string)=>void;rate:number;memory:ReturnType<typeof useMemoryNotebook>;onTeach:(draft:Draft)=>void};
const initial:LessonState={phase:"idle",status:"Ready",turns:0};
const languageOptions=()=>languageCodes.map(l=><option key={l} value={l}>{VOICE_LANGUAGES[l].flag} {languageName(l)}</option>);
const clock=(seconds:number)=>`${Math.floor(seconds/60).toString().padStart(2,"0")}:${(seconds%60).toString().padStart(2,"0")}`;
const ratingLabels={en:"I knew it · Again · Skip · Stop session",fr:"Je savais · Encore · Passer · Arrêter la session",de:"Ich wusste es · Nochmal · Überspringen · Sitzung beenden"};
export default function AcademyHandsFree(props:Props){
 const latest=useRef(props);latest.current=props;
 const [mode,setMode]=useState<LessonMode>("ask");
 const [phase,setPhase]=useState<LessonState>(initial);
 const [active,setActive]=useState(false),[supported,setSupported]=useState<boolean|null>(null),[elapsed,setElapsed]=useState(0),[error,setError]=useState("");
 const controller=useRef<AbortController|null>(null),mounted=useRef(false);
 const manualChoice=useRef<((rating:Rating)=>void)|null>(null);
 const startedAt=useRef(0);
 useEffect(()=>{
   mounted.current=true;setSupported(speechAvailable());
   function hidden(){if(document.hidden)end("Session paused because the page is hidden.");}
   function pagehide(){end("Session paused.");}
   document.addEventListener("visibilitychange",hidden);window.addEventListener("pagehide",pagehide);
   return()=>{mounted.current=false;controller.current?.abort();controller.current=null;manualChoice.current=null;document.removeEventListener("visibilitychange",hidden);window.removeEventListener("pagehide",pagehide);};
 },[]);
 useEffect(()=>{if(!active)return;const timer=window.setInterval(()=>setElapsed(Math.min(600,Math.floor((Date.now()-startedAt.current)/1000))),1000);return()=>clearInterval(timer);},[active]);
 function end(message="Session stopped."){
   const c=controller.current;if(!c)return;controller.current=null;c.abort();manualChoice.current=null;
   if(mounted.current){setActive(false);setPhase(p=>({...p,phase:"paused",status:message}));}
 }
 async function choose(lang:VoiceLanguage,signal:AbortSignal):Promise<Rating|null>{
   for(let attempt=0;attempt<2;attempt++){
     if(signal.aborted)throw new Error("Session stopped.");
     const control:{stop?:()=>void}={};let picked:Rating|null=null;
     // A manual choice releases the active recognition turn and waits for
     // its end event before allowing another spoken prompt.
     manualChoice.current=(rating)=>{picked=rating;control.stop?.();};
     try{
       const spoken=await recognizeOnce(lang,signal,control);
       if(signal.aborted)throw new Error("Session stopped.");
       const rating=picked??ratingCommand(spoken);
       if(rating)return rating;
     }finally{manualChoice.current=null;}
   }
   return null;
 }
 async function start(){
   if(controller.current||!props.memory.ready||props.memory.busy||!supported)return;
   const c=new AbortController();controller.current=c;startedAt.current=Date.now();
   setActive(true);setElapsed(0);setError("");setPhase({...initial,phase:"listening",status:"Starting voice session"});
   const timer=window.setTimeout(()=>{if(controller.current===c)end("Ten-minute session limit reached.");},ACADEMY_SESSION_MS);
   try{
     await runAcademySession({mode,source:props.source,target:props.target},{
       listen:recognizeOnce,
       speak:(part,signal)=>academySpeak(part.text,part.lang,signal,latest.current.rate),
       getWords:async(refresh,signal)=>{
         const memory=latest.current.memory;
         const words=refresh&&memory.version!==null?await memory.refresh():memory.words;
         if(signal.aborted)throw new Error("Session stopped.");
         if(!words)throw new Error("Notebook could not be refreshed. Reconnect before continuing.");
         return words;
       },
       translate:async(text,source,target,signal)=>{
         const accessCode=latest.current.code;
         if(!accessCode.trim())throw new Error("Enter the private access code for DeepL translation, then restart. Saved-word recall does not require the code.");
         const response=await fetch("/api/voice/translate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({accessCode,text,source,target}),cache:"no-store",signal});
         const data=await response.json();
         if(!response.ok||typeof data.translated!=="string"||!data.translated.trim())throw new Error(data.error??"Translation unavailable.");
         return data.translated;
       },
       teach:draft=>{if(!c.signal.aborted)latest.current.onTeach(draft);},
       rate:async(word,choice,signal)=>{
         if(signal.aborted)return false;
         const memory=latest.current.memory;
         const current=memory.words.find(w=>w.id===word.id);
         // Never update a word that changed after the model was presented.
         if(!current||current.term!==word.term||current.language!==word.language||current.meaning!==word.meaning||current.meaningLanguage!==word.meaningLanguage||current.stage!==word.stage||current.dueAt!==word.dueAt||current.reviewedAt!==word.reviewedAt)return false;
         return memory.persist(memory.words.map(w=>w.id===word.id?scheduleReview(w,choice==="known"):w));
       },
       chooseRating:choose,
       state:patch=>{if(controller.current===c&&mounted.current)setPhase(prev=>({...prev,...patch}));}
     },c.signal);
   }catch(e){
     if(!c.signal.aborted&&mounted.current&&controller.current===c){setError(e instanceof Error?e.message:"Voice session failed.");setPhase(prev=>({...prev,phase:"paused",status:"Session paused"}));}
   }finally{
     clearTimeout(timer);
     if(controller.current===c){controller.current=null;manualChoice.current=null;if(mounted.current)setActive(false);}
   }
 }
 function selectSource(v:VoiceLanguage){props.setSource(v);if(v===props.target)props.setTarget(props.source);}
 function selectTarget(v:VoiceLanguage){props.setTarget(v);if(v===props.source)props.setSource(props.target);}
 const coach=coachLanguage(props.source);
 return <div className="academy-voice aurora-panel" aria-label="Hands-free Academy">
   <AuroraHeading title="Hands-free Academy" subtitle={mode==="ask"?"Ask questions, hear the answer, and continue talking.":"Hear a model word, repeat it, and compare what the browser recognized."} status={supported===null?"Checking browser voice":phase.status} active={active}/>
   <div className="academy-voice-modes" aria-label="Voice lesson type">
     <button className={mode==="ask"?"active":""} aria-pressed={mode==="ask"} disabled={active} onClick={()=>{setMode("ask");setPhase(initial);setError("");}}>Ask & learn</button>
     <button className={mode==="practice"?"active":""} aria-pressed={mode==="practice"} disabled={active} onClick={()=>{setMode("practice");setPhase(initial);setError("");}}>Pronunciation practice</button>
   </div>
   <div className="academy-voice-langs">
     <div><label htmlFor="voice-academy-source">Question language</label><select id="voice-academy-source" value={props.source} onChange={e=>selectSource(e.target.value as VoiceLanguage)} disabled={active}>{languageOptions()}</select></div>
     <div><label htmlFor="voice-academy-target">Study language</label><select id="voice-academy-target" value={props.target} onChange={e=>selectTarget(e.target.value as VoiceLanguage)} disabled={active}>{languageOptions()}</select></div>
   </div>
   {mode==="ask"&&<details className="academy-voice-code"><summary>Private access code {props.code?"· entered":"· required for translation"}</summary><label htmlFor="voice-academy-code">Private access code</label><input id="voice-academy-code" type="password" autoComplete="off" value={props.code} maxLength={256} onChange={e=>props.setCode(e.target.value)} disabled={active}/><p className="section-note">Saved vocabulary is available without a translation request.</p></details>}
   <AuroraOrb phase={active?(phase.phase==="review"?"listening":phase.phase):"idle"}/>
   <div className="academy-voice-caption" aria-live="polite">
     <div className="aurora-caption-label"><span/>{mode==="practice"?"Model word":phase.answerLanguage?languageName(phase.answerLanguage)+" answer":"Spoken answer"}</div>
     <p className="aurora-translation">{phase.answer|| (mode==="ask"?"What would you like to learn?":"Ready to practise")}</p>
     {phase.meaning&&<p className="academy-voice-meaning">{phase.meaning}</p>}
     {phase.heard&&<div className="aurora-original"><span>{mode==="practice"?"Recognized text":"Your question"}</span><p>{phase.heard}</p></div>}
     {phase.comparison&&<p className="academy-voice-comparison">{phase.comparison} <span>Text recognition is not pronunciation scoring.</span></p>}
   </div>
   {phase.phase==="review"&&active&&<div className="academy-voice-review"><p className="section-note">Say: {ratingLabels[coach]}</p><div className="aurora-actions"><button className="secondary-btn" onClick={()=>manualChoice.current?.("again")}>Again</button><button className="primary-btn" onClick={()=>manualChoice.current?.("known")}>I knew it</button><button className="secondary-btn" onClick={()=>manualChoice.current?.("skip")}>Skip</button></div></div>}
   <div className="aurora-actions">
     {active?<button className="stop-btn" onClick={()=>end()}>■ Stop session</button>:<button className="primary-btn" disabled={!supported||!props.memory.ready||props.memory.busy} onClick={()=>void start()}>🎙 Start voice session</button>}
   </div>
   <div className="aurora-session-meter"><div className="aurora-session-meter-label"><span>{clock(elapsed)} / 10:00</span><span>{phase.turns??0} / {ACADEMY_MAX_TURNS} turns</span></div><div className="aurora-session-track" role="progressbar" aria-label="Session time" aria-valuenow={elapsed} aria-valuemax={600} aria-valuemin={0}><div style={{width:`${elapsed/6}%`}}/></div></div>
   {supported===false&&<p className="aurora-error" role="alert">Voice sessions are unavailable in this browser. Try Chrome or use Ask & translate and Practice.</p>}
   {error&&<p className="aurora-error" role="alert">{error}</p>}
   {!active&&<p className="section-note">{mode==="ask"?"Try “How do you say rendez-vous in Japanese?” or “What does Attiéké mean?” Say “Repeat answer” or “Stop session” (French and German equivalents are also supported). Teaching opens a draft for explicit confirmation.":"Choose the study language. Due words come first. Rate yourself by voice or with the buttons; only an explicit rating changes your review schedule."}</p>}
   <p className="aurora-privacy">Microphone is active only during listening turns, not while the answer plays. Speech recognition may be processed by your browser’s service; DeepL receives translation text only. Session captions are temporary. {props.memory.version!==null?"Private cloud notebook connected.":"Local vocabulary on this device."} Stop, leave the page, or switch tabs to end listening.</p>
   <AuroraFoot voice="Browser voice + captions" note="10-minute session limit"/>
 </div>;
}
