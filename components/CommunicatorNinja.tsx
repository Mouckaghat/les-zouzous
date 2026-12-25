"use client";
import { useEffect, useRef, useState } from "react";
import { AuroraHeading, AuroraFoot } from "./Aurora";
import { readPreferences, savePreferences } from "./zouzousPreferences";
import { languageCodes, languageName, VOICE_LANGUAGES, type VoiceLanguage } from "../lib/voiceLanguages";
import { SESSION_MINUTES, IDLE_LIMIT_MS, MAX_RECONNECTS, pcmSeconds, type SessionMinutes } from "../lib/interpreterSession";
import { captionFeed, microphoneLevel, replaceCaption, ninjaStartBlocker, NINJA_HISTORY_LIMIT, NINJA_QUEUE_LIMIT, NINJA_CONCURRENCY, type NinjaSource, type NinjaCaption } from "../lib/ninjaCaptions";

type Phase = "idle" | "connecting" | "listening" | "reconnecting" | "finishing";
class RequestError extends Error { constructor(message: string, public status: number) { super(message); } }
async function request(path:string,body:unknown,signal:AbortSignal) {
  const res=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",signal});
  const data=await res.json();
  if(!res.ok)throw new RequestError(typeof data.error==="string"?data.error:"Voice request failed.",res.status);
  return data;
}
function base64(bytes:ArrayBuffer){let s="";for(const b of new Uint8Array(bytes))s+=String.fromCharCode(b);return btoa(s);}
const clock=(s:number)=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,"0")}`;
const name=(v?:VoiceLanguage)=>v?languageName(v):"Original speech";

export default function CommunicatorNinja({code,setCode}:{code:string;setCode:(v:string)=>void}) {
  const [configured,setConfigured]=useState<boolean|null>(null);
  const [source,setSource]=useState<NinjaSource>("auto"),[target,setTarget]=useState<VoiceLanguage>("fr");
  const [duration,setDuration]=useState<SessionMinutes>(15),[size,setSize]=useState(24);
  const [consent,setConsent]=useState(false),[phase,setPhase]=useState<Phase>("idle");
  const [error,setError]=useState(""),[notice,setNotice]=useState(""),[warning,setWarning]=useState("");
  const [connectionStep,setConnectionStep]=useState("Requesting microphone access…");
  const [rows,setRows]=useState<NinjaCaption[]>([]),[draft,setDraft]=useState(""),[draftLanguage,setDraftLanguage]=useState<VoiceLanguage>();
  const [level,setLevel]=useState(0),[micOn,setMicOn]=useState(false),[sent,setSent]=useState(0),[elapsed,setElapsed]=useState(0),[limit,setLimit]=useState(900);
  const [recognized,setRecognized]=useState(false),[follow,setFollow]=useState(true);
  const scroll=useRef<HTMLDivElement>(null), sequence=useRef(0), running=useRef<{close:()=>void;finish:(reason?:string)=>void;cancel:()=>void}|null>(null);
  const active=phase!=="idle";
  const blocker=ninjaStartBlocker(configured,code,consent);
  const blockerText=blocker==="checking"?"Checking the DeepL connection…":blocker==="configuration"?"DeepL Voice is unavailable. Refresh the page to retry.":blocker==="code"?"Enter your private access code to start.":blocker==="consent"?"Confirm everyone agrees before starting.":"Ready to start.";
  useEffect(()=>{
    const p=readPreferences();setSource(p.ninjaSource);setTarget(p.ninjaTarget);
    const ctrl=new AbortController();
    let disposed=false;
    const timeout=window.setTimeout(()=>{if(!disposed){setConfigured(false);ctrl.abort();}},12000);
    fetch("/api/voice/session",{cache:"no-store",signal:ctrl.signal}).then(r=>r.json()).then(d=>{if(!disposed)setConfigured(d.configured===true);}).catch(()=>{if(!disposed)setConfigured(false);}).finally(()=>clearTimeout(timeout));
    return()=>{disposed=true;clearTimeout(timeout);ctrl.abort();running.current?.close();};
  },[]);
  useEffect(()=>{if(follow&&scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;},[rows,draft,follow,size]);
  useEffect(()=>{const stop=()=>running.current?.cancel();window.addEventListener("pagehide",stop);return()=>window.removeEventListener("pagehide",stop);},[]);

  function start(){
    if(running.current)return;
    if(blocker){
      if(blocker==="code")document.getElementById("ninja-code")?.focus();
      if(blocker==="consent")document.getElementById("ninja-consent")?.focus();
      setError(blockerText);return;
    }
    setConnectionStep("Requesting microphone access…");
    setError("");setNotice("");setWarning("");setDraft("");setDraftLanguage(undefined);setLevel(0);setSent(0);setElapsed(0);setRecognized(false);setLimit(duration*60);setPhase("connecting");setFollow(true);
    const controller=new AbortController(), accessCode=code.trim();
    const feed=captionFeed(source,target,()=>++sequence.current);
    let ctx:AudioContext|undefined,stream:MediaStream|undefined,node:AudioWorkletNode|undefined,mic:MediaStreamAudioSourceNode|undefined,sink:GainNode|undefined,ws:WebSocket|undefined;
    let startupTimer:number|undefined,interval:number|undefined,connectTimer:number|undefined,reconnectTimer:number|undefined,finishTimer:number|undefined,drainTimer:number|undefined;
    let stopped=false,finishing=false,ended=false,translationAvailable=true;
    let maxSeconds=duration*60,sentBytes=0,firstOpen=0,lastSpeech=Date.now(),lastLevel=0,lastDraft="",latestToken="",reconnects=0,inFlight=0;
    const queue:NinjaCaption[]=[];
    function detach(){const old=ws;ws=undefined;clearTimeout(connectTimer);if(old){old.onclose=null;old.onerror=null;old.onopen=null;old.onmessage=null;try{old.close();}catch{}}}
    function releaseMic(){
      if(node){node.port.onmessage=null;try{node.disconnect();}catch{}node=undefined;}
      try{mic?.disconnect();sink?.disconnect();}catch{}
      stream?.getTracks().forEach(t=>{t.onended=null;t.stop();});stream=undefined;
      if(ctx&&ctx.state!=="closed")void ctx.close().catch(()=>{});
    }
    function close(){
      if(stopped)return;stopped=true;controller.abort();releaseMic();detach();
      clearInterval(interval);clearTimeout(startupTimer);clearTimeout(reconnectTimer);clearTimeout(finishTimer);clearTimeout(drainTimer);
      if(running.current?.close===close)running.current=null;
    }
    function end(reason?:string){
      if(stopped)return;close();setMicOn(false);setLevel(0);setPhase("idle");
      setRows(prev=>prev.map(row=>row.status==="pending"?{...row,status:"unavailable",reason:"Translation did not finish. Original retained."}:row));
      if(reason)setNotice(reason);
    }
    function patch(row:NinjaCaption,status:NinjaCaption["status"],reason?:string,translated?:string){
      if(!stopped)setRows(prev=>replaceCaption(prev,row.id,{status,reason,translated}));
    }
    function pump(){
      if(stopped)return;
      while(queue.length&&inFlight<NINJA_CONCURRENCY){
        const row=queue.shift()!;
        if(!translationAvailable){patch(row,"unavailable","Translation unavailable. Original retained.");continue;}
        ++inFlight;
        void request("/api/voice/translate",{accessCode,source:row.source,target:row.target,text:row.original},controller.signal)
          .then(data=>{if(typeof data.translated!=="string"||!data.translated.trim())throw new Error("No translation returned.");patch(row,"ready",undefined,data.translated);})
          .catch(e=>{if(stopped)return;patch(row,"unavailable",e instanceof Error?e.message:"Translation failed.");if(e instanceof RequestError&&[401,403,456].includes(e.status)){translationAvailable=false;setWarning("Translation is unavailable. Original captions continue.");}})
          .finally(()=>{--inFlight;pump();});
      }
      if(ended&&!queue.length&&!inFlight)end();
    }
    function receive(event:MessageEvent){
      if(stopped||ended)return;
      try{
        const msg=JSON.parse(event.data);
        if(msg.error){interrupt(`DeepL streaming error (${String(msg.error.error_code??"unknown")}).`);return;}
        if(msg.source_transcript_update){
          const next=feed(msg.source_transcript_update);
          if(next.rows.length||(next.draft&&next.draft!==lastDraft)){lastSpeech=Date.now();setRecognized(true);}
          lastDraft=next.draft;setDraft(next.draft);setDraftLanguage(next.draftLanguage);
          const batch=next.rows.map(row=>{
            if(row.status!=="pending")return row;
            if(!translationAvailable)return {...row,status:"unavailable" as const,reason:"Translation unavailable. Original retained."};
            if(queue.length+inFlight>=NINJA_QUEUE_LIMIT)return {...row,status:"unavailable" as const,reason:"Translation backlog exceeded. Original retained."};
            queue.push(row);return row;
          });
          if(batch.length)setRows(prev=>[...prev,...batch].slice(-NINJA_HISTORY_LIMIT));
          pump();
        }
        if(Object.prototype.hasOwnProperty.call(msg,"end_of_stream")){
          if(!finishing)setNotice("Provider ended the stream. Start again to continue.");drain();
        }
      }catch{interrupt("Unable to read the streaming response. Completed captions retained.");}
    }
    function drain(){
      if(stopped||ended)return;finishing=true;ended=true;clearTimeout(finishTimer);clearTimeout(reconnectTimer);
      releaseMic();setMicOn(false);setLevel(0);detach();setPhase("finishing");
      drainTimer=window.setTimeout(()=>end("Microphone off. Unfinished translations were stopped."),18000);
      pump();
    }
    function finish(reason="Microphone off. Captions retained."){
      if(stopped||finishing)return;finishing=true;setNotice(reason);setPhase("finishing");releaseMic();setMicOn(false);setLevel(0);clearTimeout(reconnectTimer);
      if(ws?.readyState!==WebSocket.OPEN){drain();return;}
      try{ws.send(JSON.stringify({end_of_source_media:{}}));}catch{drain();return;}
      finishTimer=window.setTimeout(drain,8000);
    }
    function interrupt(message:string){if(stopped)return;setError(message);drain();}
    function reconnect(message:string){
      if(stopped||ended)return;
      if(finishing){drain();return;}
      detach();clearTimeout(reconnectTimer);
      if(!latestToken||reconnects>=MAX_RECONNECTS){interrupt(message+" Start again to continue.");return;}
      ++reconnects;setPhase("reconnecting");setNotice(`Connection interrupted. Pause speaking while reconnecting (${reconnects}/${MAX_RECONNECTS}).`);
      reconnectTimer=window.setTimeout(async()=>{
        try{const next=await request("/api/voice/session",{accessCode,reconnectToken:latestToken},controller.signal);if(!stopped&&!finishing)openSocket(next);}
        catch(e){if(!stopped&&!finishing){if(e instanceof RequestError&&[400,401,403,456].includes(e.status))interrupt(e.message);else reconnect(message);}}
      },reconnects*700);
    }
    function openSocket(session:{streamingUrl:string;token:string}){
      if(stopped||finishing)return;
      latestToken=session.token;const url=new URL(session.streamingUrl);url.searchParams.set("token",latestToken);
      const socket=new WebSocket(url.toString());ws=socket;
      connectTimer=window.setTimeout(()=>{if(ws===socket)reconnect("DeepL connection timed out.");},15000);
      socket.onopen=()=>{if(stopped||finishing||ws!==socket)return;clearTimeout(startupTimer);clearTimeout(connectTimer);if(!firstOpen){firstOpen=Date.now();lastSpeech=firstOpen;}else setNotice("Connection restored. Repeat anything spoken during the interruption.");setPhase("listening");};
      socket.onmessage=e=>{if(ws===socket)receive(e);};socket.onerror=()=>{if(ws===socket)reconnect("DeepL connection failed.");};socket.onclose=()=>{if(ws===socket)reconnect("DeepL connection closed.");};
    }
    running.current={close,finish,cancel:()=>end("Microphone off. Session cancelled.")};
    startupTimer=window.setTimeout(()=>{if(!stopped&&!finishing&&!firstOpen){setError("Could not start audio streaming. Check microphone permission and network, then retry.");end();}},45000);
    void(async()=>{
      try{
        if(!navigator.mediaDevices?.getUserMedia||!window.AudioContext||!window.AudioWorkletNode)throw new Error("Streaming audio is not supported by this browser. Try current Chrome or Edge.");
        ctx=new AudioContext();await ctx.resume();if(stopped)return;
        const captured=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
        if(stopped||finishing){captured.getTracks().forEach(t=>t.stop());return;}stream=captured;setMicOn(true);setConnectionStep("Preparing microphone audio…");
        stream.getAudioTracks().forEach(t=>{t.onended=()=>{if(!stopped&&!finishing)interrupt("Microphone disconnected.");};});
        await ctx.audioWorklet.addModule("/zouzous-pcm-worklet.js");if(stopped||finishing)return;
        mic=ctx.createMediaStreamSource(stream);node=new AudioWorkletNode(ctx,"zouzous-pcm-capture",{numberOfInputs:1,numberOfOutputs:1,channelCount:1,channelCountMode:"explicit"});sink=ctx.createGain();sink.gain.value=0;mic.connect(node);node.connect(sink);sink.connect(ctx.destination);
        node.onprocessorerror=()=>interrupt("Microphone audio processing failed. Start again.");
        node.port.onmessage=e=>{
          if(stopped||finishing||!(e.data instanceof ArrayBuffer)||!e.data.byteLength)return;
          const frame:ArrayBuffer=e.data,now=Date.now();
          if(now-lastLevel>=150){lastLevel=now;setLevel(microphoneLevel(frame));}
          if(ws?.readyState!==WebSocket.OPEN)return;
          if(ws.bufferedAmount>128000){reconnect("Network too slow for live audio.");return;}
          if(pcmSeconds(sentBytes+frame.byteLength)>maxSeconds){finish("Session allowance reached. Review Usage to continue.");return;}
          try{ws.send(JSON.stringify({source_media_chunk:{data:base64(frame)}}));sentBytes+=frame.byteLength;}catch{reconnect("Audio connection interrupted.");}
        };
        setConnectionStep("Checking access and DeepL allowance…");
        const session=await request("/api/voice/session",{accessCode,mode:"ninja",source,target,durationMinutes:duration},controller.signal);
        if(stopped||finishing)return;
        maxSeconds=Math.min(maxSeconds,typeof session.maxSeconds==="number"&&Number.isFinite(session.maxSeconds)&&session.maxSeconds>0?Math.floor(session.maxSeconds):900);setLimit(maxSeconds);
        translationAvailable=session.translationAvailable!==false;setWarning(typeof session.usageWarning==="string"?session.usageWarning:"");
        setConnectionStep("Connecting to DeepL…");openSocket(session);
        interval=window.setInterval(()=>{
          if(stopped||finishing||!firstOpen)return;
          const now=Date.now(),seconds=Math.floor((now-firstOpen)/1000);setSent(pcmSeconds(sentBytes));setElapsed(seconds);
          if(seconds>=maxSeconds)finish("Session allowance reached. Review Usage to continue.");
          else if(now-lastSpeech>=IDLE_LIMIT_MS)finish("Paused after 3 minutes without recognised speech. Start again when ready.");
        },1000);
      }catch(e){if(!stopped&&!finishing){setError(e instanceof Error&&e.name==="NotAllowedError"?"Microphone permission denied. Allow microphone access for Les Zouzous in Chrome, then try again.":e instanceof Error?e.message:"Unable to start Ninja.");end();}}
    })();
  }
  const status=phase==="connecting"?connectionStep:phase==="reconnecting"?"Reconnecting · pause speaking":phase==="listening"?"Listening":phase==="finishing"?"Microphone off · finishing captions":"Microphone off";
  return <section className="aurora-panel aurora-ninja" aria-label="Ninja live captions">
    <AuroraHeading title="Ninja" subtitle="Follow the conversation without interrupting." status={status} active={active&&phase!=="finishing"}/>
    <div className="ninja-toolbar">
      <div><label htmlFor="ninja-target">Read in</label><select id="ninja-target" value={target} disabled={active} onChange={e=>{const v=e.target.value as VoiceLanguage;setTarget(v);savePreferences({ninjaTarget:v});setRows([]);setDraft("");}}>{languageCodes.map(l=><option key={l} value={l}>{VOICE_LANGUAGES[l].flag} {languageName(l)}</option>)}</select></div>
      <div className="ninja-meter"><label htmlFor="ninja-level">Microphone signal</label><meter id="ninja-level" min={0} max={1} value={level}/><small>{!micOn?"Off":level>.025?"Audio detected":"Quiet · microphone on"}</small></div>
    </div>
    {!active&&<div className="ninja-start-setup">
      <label htmlFor="ninja-code">Private access code</label><input id="ninja-code" type="password" autoComplete="off" maxLength={256} placeholder="Your existing Voice access code" value={code} onChange={e=>{setCode(e.target.value);setError("");}}/>
      <label className="aurora-check"><input id="ninja-consent" type="checkbox" checked={consent} onChange={e=>{setConsent(e.target.checked);setError("");}}/> Everyone agrees to audio streaming to DeepL. Captions are temporary.</label>
      <p className={blocker?"ninja-setup-hint":"ninja-setup-ready"} id="ninja-start-hint" role="status">{blockerText}</p>
    </div>}
    <div className="ninja-controls"><button className="primary-btn" disabled={phase==="finishing"} aria-describedby={!active?"ninja-start-hint":undefined} onClick={()=>active?running.current?.finish():start()}>{phase==="finishing"?"Finishing…":active?"■ Stop listening":"Start listening"}</button><button className="secondary-btn" disabled={active} onClick={()=>{setRows([]);setDraft("");setError("");setNotice("");}}>Clear</button>{phase==="finishing"&&<button className="secondary-btn" onClick={()=>running.current?.cancel()}>Cancel immediately</button>}</div>
    {error&&<div className="aurora-error" role="alert">{error}</div>}
    {notice&&<p className="aurora-audio-status" role="status">{notice}</p>}
    {warning&&<p className="aurora-audio-status" role="status">{warning}</p>}
    
    {active&&<p className="ninja-stream-status">{clock(sent)} audio streamed · {clock(elapsed)} / {clock(limit)}{phase==="listening"&&sent>=2&&!recognized?" · Waiting for recognition":""}</p>}
    {phase==="listening"&&sent>=10&&!recognized&&<p className="aurora-audio-status">Audio is being sent, but no speech has been recognised yet. Speak near the phone. If it continues, stop and choose the spoken language in Listening settings.</p>}
    <div className="ninja-caption-heading"><span>Live captions</span><label><input type="checkbox" checked={follow} onChange={e=>setFollow(e.target.checked)}/> Follow live</label></div>
    <div className="ninja-feed" ref={scroll} style={{fontSize:size}} onScroll={()=>{const el=scroll.current;if(el&&follow&&el.scrollHeight-el.scrollTop-el.clientHeight>70)setFollow(false);}} tabIndex={0} aria-label="Bilingual caption history">
      {!rows.length&&!draft&&<div className="ninja-empty"><span className="ninja-empty-dot"/><p>{phase==="connecting"?connectionStep:active?"Waiting for speech…":blocker?"Complete setup above":"Ready to listen"}</p><small>Original speech first. Translation below.</small></div>}
      {rows.map(row=><article className="ninja-line" key={row.id}><small>{name(row.source)}</small><p className="ninja-original">{row.original}</p>{row.status==="ready"?<><small>{languageName(row.target)}</small><p className="ninja-translation">{row.translated}</p></>:row.status==="same"?<small>Already in {languageName(row.target)}</small>:<p className="ninja-pending">{row.status==="pending"?`Translating to ${languageName(row.target)}…`:row.reason||"Translation unavailable"}</p>}</article>)}
      {draft&&<article className="ninja-line ninja-draft"><small>{name(draftLanguage)} · {active&&phase!=="finishing"?"Transcribing…":"Unconfirmed speech"}</small><p className="ninja-original">{draft}</p><p className="ninja-pending">Translation follows the confirmed phrase.</p></article>}
    </div>
    <div className="ninja-size"><label htmlFor="ninja-size">Caption size</label><input id="ninja-size" type="range" min={18} max={36} step={2} value={size} onChange={e=>setSize(Number(e.target.value))}/></div>
    <AuroraFoot voice="Silent · captions only" note="DeepL Voice · temporary captions"/>
    <div className="aurora-interpreter-settings">
      <details><summary>Listening settings</summary><div className="grid-2 form-top-gap"><div><label htmlFor="ninja-source">Spoken language</label><select id="ninja-source" disabled={active} value={source} onChange={e=>{const v=e.target.value as NinjaSource;setSource(v);savePreferences({ninjaSource:v});}}><option value="auto">Automatic detection</option>{languageCodes.map(l=><option key={l} value={l}>{languageName(l)}</option>)}</select></div><div><label htmlFor="ninja-duration">Session limit</label><select id="ninja-duration" disabled={active} value={duration} onChange={e=>setDuration(Number(e.target.value) as SessionMinutes)}>{SESSION_MINUTES.map(m=><option key={m} value={m}>{m} minutes</option>)}</select></div></div></details>
      <p className="aurora-privacy">Original speech streams as it is recognised; translation follows confirmed segments. Take turns when possible: overlapping voices and speaker identification are not supported. Last {NINJA_HISTORY_LIMIT} captions remain on this page only. Keep the page open.</p>
    </div>
  </section>;
}
