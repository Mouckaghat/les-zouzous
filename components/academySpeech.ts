import {VOICE_LANGUAGES,type VoiceLanguage} from "../lib/voiceLanguages";
import {playBrowserVoice} from "./browserVoice";
export const speechAvailable=()=>typeof window!=="undefined"&&!!(window.SpeechRecognition??window.webkitSpeechRecognition)&&"speechSynthesis" in window;
export function recognizeOnce(lang:VoiceLanguage,signal:AbortSignal,control?:{stop?:()=>void}):Promise<string>{
 return new Promise((resolve,reject)=>{
   if(signal.aborted){reject(new Error("Session stopped."));return;}
   const Constructor=window.SpeechRecognition??window.webkitSpeechRecognition;
   if(!Constructor){reject(new Error("Speech recognition is not available in this browser. Try Chrome or use Ask & translate."));return;}
   const r=new Constructor();r.lang=VOICE_LANGUAGES[lang].locale;r.continuous=false;r.interimResults=false;r.maxAlternatives=1;
   let text="",settled=false,stopping=false,error:Error|undefined;
   // Wait for onend to ensure the microphone is released before playback. If
   // the browser does not acknowledge stop, fail closed rather than speaking.
   let idleTimer=0,endTimer=0;
   function cleanup(){if(control)control.stop=undefined;clearTimeout(idleTimer);clearTimeout(endTimer);r.onresult=null;r.onerror=null;r.onend=null;signal.removeEventListener("abort",cancel);}
   function finish(err?:Error){if(settled)return;settled=true;cleanup();if(err)reject(err);else resolve(text);}
   function stop(){if(settled||stopping)return;stopping=true;try{r.stop();}catch{finish(new Error("The microphone could not be released."));return;}clearTimeout(idleTimer);if(!settled)endTimer=window.setTimeout(()=>finish(new Error("The microphone did not close. Start a new session when ready.")),3000);}
   function cancel(){if(settled)return;try{r.stop();}catch{}finish(new Error("Session stopped."));}
   r.onresult=e=>{if(settled)return;text=Array.from({length:e.results.length},(_,i)=>e.results[i][0].transcript).join(" ").trim();stop();};
   r.onerror=e=>{if(settled)return;if(e.error!=="no-speech"&&!(stopping&&e.error==="aborted"))error=new Error("Microphone: "+e.error+". Check permission or use typed questions.");stop();};
   r.onend=()=>finish(error);
   signal.addEventListener("abort",cancel,{once:true});if(control)control.stop=stop;
   try{r.start();if(!settled)idleTimer=window.setTimeout(stop,15000);}catch{finish(new Error("Unable to begin speech recognition. Check your microphone permission."));}
 });
}
function pause(ms:number,signal:AbortSignal){return new Promise<void>((resolve,reject)=>{
 if(signal.aborted){reject(new Error("Session stopped."));return;}
 const abort=()=>{clearTimeout(t);reject(new Error("Session stopped."));};const t=window.setTimeout(()=>{signal.removeEventListener("abort",abort);resolve();},ms);
 signal.addEventListener("abort",abort,{once:true});
});}
export async function academySpeak(text:string,lang:VoiceLanguage,signal:AbortSignal,rate:number){
 // A fully populated voice list without the requested language is not an
 // acceptable pronunciation model. Do not substitute a different language.
 const voices=window.speechSynthesis.getVoices();const prefix=VOICE_LANGUAGES[lang].locale.split("-")[0].toLowerCase();
 if(voices.length&&!voices.some(v=>v.lang.toLowerCase().split(/[-_]/)[0]===prefix))throw new Error("No browser voice is installed for this language. Install a suitable voice or use captions.");
 await playBrowserVoice(text,lang,signal,rate);
 await pause(350,signal);
}
