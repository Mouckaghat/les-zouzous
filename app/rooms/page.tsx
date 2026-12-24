"use client";
import {useEffect,useRef,useState} from "react";
import {AuroraHeading,AuroraOrb} from "../../components/Aurora";
import {AuroraBrand,AuroraNavigation,AuroraFooter,productHref,type InterfaceLanguage} from "../../components/AuroraShell";
import {readPreferences} from "../../components/zouzousPreferences";
import {playBrowserVoice} from "../../components/browserVoice";
import {languageCodes,VOICE_LANGUAGES,type VoiceLanguage} from "../../lib/voiceLanguages";
import {ROOM_DURATIONS,ROOM_MAX_CHARS,ROOM_MAX_MESSAGES,ROOM_MAX_PHRASE,ROOM_MAX_MEMBERS,roomCaption,roomTargetLanguages,roomTranslationCost,type RoomMode,type RoomCredentials,type RoomMessage,type RoomView} from "../../lib/roomTypes";

const CACHE="les-zouzous.room.session.v1";
const nativeNames:Record<VoiceLanguage,string>={en:"English",de:"Deutsch",fr:"Français",sv:"Svenska",ru:"Русский",ja:"日本語",ko:"한국어",es:"Español",zh:"中文",it:"Italiano"};
const name=(v:VoiceLanguage)=>VOICE_LANGUAGES[v].flag+" "+nativeNames[v];
const newId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,"0")).join("");
const newToken=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const caption=roomCaption;
const unavailable=(m:RoomMessage,l:VoiceLanguage)=>m.failedTargets?.includes(l)?"Translation unavailable · original below":"Your language was not requested for this earlier phrase.";
type Recognition={lang:string;continuous:boolean;interimResults:boolean;onresult:((e:any)=>void)|null;onerror:((e:any)=>void)|null;onend:(()=>void)|null;start:()=>void;stop:()=>void;abort:()=>void};
type ApiResult={ok:boolean;status:number;data:any};
async function api(body:Record<string,unknown>,signal?:AbortSignal):Promise<ApiResult>{
  try{const r=await fetch("/api/rooms",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:signal??AbortSignal.timeout(30000)});return{ok:r.ok,status:r.status,data:await r.json()};}
  catch{return{ok:false,status:0,data:{error:"Connection interrupted. Please try again."}};}
}
function readSession():RoomCredentials|null{try{const v=JSON.parse(sessionStorage.getItem(CACHE)||"null");return v&&typeof v.id==="string"&&typeof v.token==="string"?v:null;}catch{return null;}}
function saveSession(c:RoomCredentials|null){try{if(c)sessionStorage.setItem(CACHE,JSON.stringify(c));else sessionStorage.removeItem(CACHE);}catch{/* optional per-tab recovery */}}
export default function SharedRooms(){
  const [shellLanguage,setShellLanguage]=useState<InterfaceLanguage>("en");
  useEffect(()=>{setShellLanguage(readPreferences().uiLang??"en");},[]);
  const [configured,setConfigured]=useState<boolean|null>(null),[invitation,setInvitation]=useState<{id:string;invite:string}|null>(null),[pair,setPair]=useState<[VoiceLanguage,VoiceLanguage]>(["en","de"]),[roomMode,setRoomMode]=useState<RoomMode>("multi"),[allowedLanguages,setAllowedLanguages]=useState<VoiceLanguage[]>([]),[language,setLanguage]=useState<VoiceLanguage>("en");
  const [displayName,setDisplayName]=useState(""),[accessCode,setAccessCode]=useState(""),[duration,setDuration]=useState(30),[consent,setConsent]=useState(false);
  const [room,setRoom]=useState<RoomView|null>(null),[credentials,setCredentials]=useState<RoomCredentials|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState(""),[draft,setDraft]=useState(""),[recording,setRecording]=useState(false),[audio,setAudio]=useState(false),[speaking,setSpeaking]=useState(false),[supported,setSupported]=useState(false),[clock,setClock]=useState(0),[copied,setCopied]=useState(false);
  const active=useRef<RoomCredentials|null>(null),roomRef=useRef<RoomView|null>(null),seen=useRef(new Set<string>()),audioRef=useRef(false),voiceQueue=useRef<RoomMessage[]>([]),playing=useRef<AbortController|null>(null),rec=useRef<Recognition|null>(null),recordingRef=useRef(false),sending=useRef(false),retryMessage=useRef<{text:string;id:string}|null>(null),mounted=useRef(false);
  // All messages and credentials stay out of persistent browser storage; session credentials are tab-local only.
  function stopVoice(){voiceQueue.current=[];playing.current?.abort();playing.current=null;if(mounted.current)setSpeaking(false);}
  function stopMic(){const r=rec.current;rec.current=null;recordingRef.current=false;if(r){r.onend=null;r.onresult=null;r.onerror=null;try{r.abort();}catch{}}if(mounted.current)setRecording(false);}
  function playQueue(){
    if(playing.current||!audioRef.current||recordingRef.current||!roomRef.current)return;
    const message=voiceQueue.current.shift();if(!message)return;
    const translation=caption(message,roomRef.current.me.language);if(!translation){playQueue();return;}
    const controller=new AbortController();playing.current=controller;setSpeaking(true);
    playBrowserVoice(translation,roomRef.current.me.language,controller.signal).catch(()=>{
      if(!controller.signal.aborted&&mounted.current)setStatus("Voice playback unavailable. Captions are still visible.");
    }).finally(()=>{if(playing.current===controller){playing.current=null;if(mounted.current){setSpeaking(false);playQueue();}}});
  }
  function applyRoom(next:RoomView,initial=false){
    if(!mounted.current||active.current?.id!==next.id)return;
    if(roomRef.current&&next.version<roomRef.current.version)return;
    roomRef.current=next;setRoom(next);setClock(Date.now());
    for(const m of next.messages){if(m.status!=="ready"||seen.current.has(m.id))continue;seen.current.add(m.id);
      if(!initial&&m.sender!==next.me.id&&caption(m,next.me.language)&&audioRef.current&&!recordingRef.current){voiceQueue.current.push(m);if(voiceQueue.current.length>8)voiceQueue.current.shift();}
    }
    playQueue();
  }
  function enter(c:RoomCredentials,r:RoomView){active.current=c;roomRef.current=null;seen.current.clear();saveSession(c);setCredentials(c);setInvitation(null);history.replaceState(null,"",location.pathname);applyRoom(r,true);setAccessCode("");setError("");setStatus("");}
  function reset(message:string){stopMic();stopVoice();active.current=null;roomRef.current=null;saveSession(null);retryMessage.current=null;seen.current.clear();setCredentials(null);setRoom(null);setInvitation(null);setDraft("");setAudio(false);audioRef.current=false;setConsent(false);setStatus(message);}
  useEffect(()=>{
    mounted.current=true;const controller=new AbortController();setClock(Date.now());
    setSupported(Boolean((window as any).SpeechRecognition||(window as any).webkitSpeechRecognition));
    fetch("/api/rooms",{cache:"no-store",signal:controller.signal}).then(r=>r.json()).then(r=>{if(mounted.current)setConfigured(Boolean(r.configured));}).catch(()=>{if(mounted.current)setConfigured(false);});
    const p=new URLSearchParams(location.hash.slice(1)),id=p.get("room"),invite=p.get("invite");
    const previous=readSession();
    if(id&&invite){
      if(previous?.id===id){active.current=previous;api({action:"poll",id:previous.id,token:previous.token},controller.signal).then(x=>{if(!mounted.current)return;if(x.ok)enter(previous,x.data.room);else if(x.status===403||x.status===410){saveSession(null);loadInvite(id,invite,controller.signal);}else setError(x.data.error);});}
      else loadInvite(id,invite,controller.signal);
    }else if(previous){active.current=previous;api({action:"poll",id:previous.id,token:previous.token},controller.signal).then(x=>{if(!mounted.current)return;if(x.ok)enter(previous,x.data.room);else if(x.status===403||x.status===410)reset(x.data.error);else setError(x.data.error);});}
    const timer=window.setInterval(()=>setClock(Date.now()),1000);
    return()=>{mounted.current=false;controller.abort();clearInterval(timer);stopMic();stopVoice();};
  },[]);
  function loadInvite(id:string,invite:string,signal:AbortSignal){setInvitation({id,invite});setAllowedLanguages([]);api({action:"inspect",id,invite},signal).then(x=>{if(!mounted.current)return;if(x.ok){setRoomMode(x.data.mode==="multi"?"multi":"pair");setAllowedLanguages(x.data.languages);setLanguage(x.data.languages.includes("en")?"en":x.data.languages[0]);setStatus("");}else setError(x.data.error);});}
  useEffect(()=>{
    if(!credentials)return;
    let disposed=false,timer:number;
    const c=credentials;
    const poll=async()=>{
      if(disposed||active.current?.token!==c.token)return;
      if(document.hidden){timer=window.setTimeout(poll,10000);return;}
      const x=await api({action:"poll",id:c.id,token:c.token});
      if(disposed||active.current?.token!==c.token)return;
      if(x.ok){applyRoom(x.data.room);setStatus(s=>s==="Connection interrupted. Reconnecting…"? "":s);}
      else if(x.status===403||x.status===410){reset(x.data.error);return;}
      else setStatus("Connection interrupted. Reconnecting…");
      timer=window.setTimeout(poll,x.ok?3000:7000);
    };
    timer=window.setTimeout(poll,2500);
    return()=>{disposed=true;clearTimeout(timer);};
  },[credentials]);
  useEffect(()=>{if(room&&clock>=room.expiresAt)reset("This room expired. Start a new conversation.");},[clock,room?.expiresAt]);
  async function submitForm(e:React.FormEvent){
    e.preventDefault();if(busy||!configured)return;setBusy(true);setError("");
    try{
      if(invitation){const c={id:invitation.id,token:newToken()};const x=await api({action:"join",...c,invite:invitation.invite,name:displayName,language,consent});if(x.ok)enter(c,x.data.room);else setError(x.data.error);}
      else{const x=await api({action:"create",mode:roomMode,source:pair[0],target:pair[1],language,name:displayName,duration,accessCode,consent});if(x.ok)enter(x.data.credentials,x.data.room);else setError(x.data.error);}
    }finally{setBusy(false);}
  }
  async function send(value:string){
    const c=active.current,r=roomRef.current;const text=value.trim().slice(0,ROOM_MAX_PHRASE);
    if(!c||!r||!text||sending.current)return;
    sending.current=true;setBusy(true);setError("");
    const messageId=retryMessage.current?.text===text?retryMessage.current.id:newId();retryMessage.current={text,id:messageId};
    try{const x=await api({action:"send",id:c.id,token:c.token,messageId,text});
      if(active.current?.token!==c.token)return;
      if(x.data.room)applyRoom(x.data.room);
      if(x.ok){setDraft("");retryMessage.current=null;if(x.data.warning)setStatus(x.data.warning);}else{if(x.status!==0&&x.status!==503&&x.status!==409)retryMessage.current=null;setDraft(text);setError(x.data.error);if(x.status===410||x.status===403)reset(x.data.error);}
    }finally{sending.current=false;if(mounted.current)setBusy(false);}
  }
  function listen(){
    if(recordingRef.current){try{rec.current?.stop();}catch{}return;}
    const Constructor=(window as any).SpeechRecognition||(window as any).webkitSpeechRecognition;
    if(!Constructor||!roomRef.current||sending.current)return;
    stopVoice();setError("");setStatus("");let result="",failed=false;
    const r:Recognition=new Constructor();rec.current=r;r.lang=VOICE_LANGUAGES[roomRef.current.me.language].locale;r.interimResults=false;r.continuous=false;
    r.onresult=e=>{for(let i=e.resultIndex;i<e.results.length;i++)if(e.results[i].isFinal)result+=e.results[i][0].transcript+" ";};
    r.onerror=e=>{failed=true;setError(e.error==="not-allowed"?"Allow microphone access in your browser.":"Could not recognise speech. You can type instead.");};
    r.onend=()=>{if(rec.current!==r)return;rec.current=null;recordingRef.current=false;setRecording(false);if(!failed&&result.trim()){setDraft(result.trim().slice(0,ROOM_MAX_PHRASE));void send(result);}else if(!failed)setStatus("No phrase detected. Try again.");};
    try{recordingRef.current=true;setRecording(true);r.start();}catch{stopMic();setError("Microphone unavailable. You can type instead.");}
  }
  async function leave(close:boolean){
    const c=active.current;if(!c||busy)return;
    stopMic();stopVoice();setBusy(true);setError("");
    const x=await api({action:close?"close":"leave",id:c.id,token:c.token});
    if(x.ok||x.status===410||x.status===403)reset(close?"Room closed. Conversation cleared.":"You left the room.");
    else setError(x.data.error);
    setBusy(false);
  }
  const inviteLink=credentials?.invite&&typeof window!=="undefined"?`${location.origin}/rooms#room=${credentials.id}&invite=${credentials.invite}`:"";
  async function copyLink(){try{await navigator.clipboard.writeText(inviteLink);setCopied(true);setTimeout(()=>setCopied(false),2500);}catch{setStatus("Copy the invitation link from the field below.");}}
  function enableVoice(){if(audio){audioRef.current=false;setAudio(false);stopVoice();return;}if(!("speechSynthesis" in window)){setStatus("Voice playback is not available in this browser.");return;}window.speechSynthesis.resume();audioRef.current=true;setAudio(true);setStatus("Voice enabled. New incoming phrases will be read aloud.");}
  function replay(m:RoomMessage){const text=room&&caption(m,room.me.language);if(!text||!room)return;stopVoice();const c=new AbortController();playing.current=c;setSpeaking(true);playBrowserVoice(text,room.me.language,c.signal).catch(()=>{if(!c.signal.aborted)setStatus("Voice playback unavailable. Captions remain visible.");}).finally(()=>{if(playing.current===c){playing.current=null;if(mounted.current){setSpeaking(false);playQueue();}}});}
  const last=room?.messages.filter(m=>m.status==="ready").at(-1),seconds=room?Math.max(0,Math.ceil((room.expiresAt-clock)/1000)):0,remaining=room?Math.max(0,ROOM_MAX_MESSAGES-room.usedMessages):0;
  const joinLanguages=invitation?allowedLanguages:roomMode==="multi"?languageCodes:pair;
  const activeLanguages=room?[...new Set(room.members.map(m=>m.language))]:[];
  const targets=room?roomTargetLanguages(room.mode,room.languages,room.members,room.me.language):[];
  const estimatedCost=roomTranslationCost(draft.trim(),targets);
  const charsRemaining=room?Math.max(0,ROOM_MAX_CHARS-room.usedChars):0;
  const fmt=(s:number)=>`${Math.floor(s/60)}:${String(s%60).padStart(2,"0")}`;
  return <main className="page page-aurora rooms-page">
    <AuroraBrand language={shellLanguage} homeHref={productHref("communicator")} actions={<a className="aurora-text-button" href={productHref("communicator")}>{shellLanguage==="fr"?"← Communicateur":shellLanguage==="de"?"← Kommunikator":"← Back to Communicator"}</a>}/>
    <AuroraNavigation mode="communicator" language={shellLanguage}/>
    <nav className="aurora-subnav" aria-label="Communicator experience"><a href={productHref("communicator")}>{shellLanguage==="fr"?"Communicateur":shellLanguage==="de"?"Kommunikator":"Communicator"}</a><span className="active" aria-current="page">{shellLanguage==="fr"?"Salons":shellLanguage==="de"?"Räume":"Shared rooms"}</span></nav>
    <section className="aurora-panel room-panel">
      <AuroraHeading title={room?"Your conversation room":invitation?"Join a conversation":"Shared conversation rooms"} subtitle={room?"Speak your language. Everyone receives the phrase in theirs.":invitation?"Choose your language to join the private room.":"Invite family and friends with one private link."} status={room?recording?"Listening":speaking?"Speaking":busy?"Translating":"Room open":configured===null?"Connecting":configured?"Private invitation":"Unavailable"} active={Boolean(room)}/>
      {error&&<p className="aurora-error" role="alert">{error}</p>}{status&&<p className="room-notice" role="status">{status}</p>}
      {!room?<form className="room-form" onSubmit={submitForm}>
        <AuroraOrb phase={busy?"connecting":"idle"}/>
        {configured===false&&<p className="aurora-error">Room storage is not configured. The existing Interpreter is still available.</p>}
        {!invitation&&<div className="room-mode-select" role="group" aria-label="Room language mode">
          <button type="button" className={roomMode==="multi"?"selected":""} aria-pressed={roomMode==="multi"} onClick={()=>setRoomMode("multi")}><strong>Multilingual room</strong><span>Everyone chooses their own language</span></button>
          <button type="button" className={roomMode==="pair"?"selected":""} aria-pressed={roomMode==="pair"} onClick={()=>{setRoomMode("pair");if(!pair.includes(language))setLanguage(pair[0]);}}><strong>Two-language room</strong><span>Keep a fixed language pair</span></button>
        </div>}
        {!invitation&&roomMode==="pair"&&<div className="room-grid"><label>First language<select value={pair[0]} onChange={e=>{const v=e.target.value as VoiceLanguage;setPair([v,pair[1]]);setLanguage(v);}}>{languageCodes.map(v=><option value={v} key={v} disabled={v===pair[1]}>{name(v)}</option>)}</select></label><label>Second language<select value={pair[1]} onChange={e=>{const v=e.target.value as VoiceLanguage;setPair([pair[0],v]);if(language===pair[1])setLanguage(v);}}>{languageCodes.map(v=><option key={v} value={v} disabled={v===pair[0]}>{name(v)}</option>)}</select></label></div>}
        <div className="room-grid"><label>Your name<input required maxLength={40} value={displayName} autoComplete="given-name" onChange={e=>setDisplayName(e.target.value)} placeholder="First name or nickname"/></label><label>My language<select value={language} onChange={e=>setLanguage(e.target.value as VoiceLanguage)}>{joinLanguages.map(v=><option key={v} value={v}>{name(v)}</option>)}</select></label></div>
        {!invitation&&<div className="room-grid"><label>Session duration<select value={duration} onChange={e=>setDuration(Number(e.target.value))}>{ROOM_DURATIONS.map(v=><option key={v} value={v}>{v} minutes</option>)}</select></label><label>Private owner access code<input type="password" required value={accessCode} onChange={e=>setAccessCode(e.target.value)} autoComplete="off" placeholder="Your existing voice code"/></label></div>}
        <p className="aurora-privacy">Up to {ROOM_MAX_MEMBERS} participants including the host. Multilingual rooms translate each phrase once per distinct joined language; a new language only receives translations from the moment it joins. The room shares text with participants and DeepL; speech recognition may process audio externally via your browser. No audio is stored by Les Zouzous. Rooms expire and conversation text is deleted automatically within 24 hours of the last update, or cleared when the host closes the room. Anyone with the invitation link can join until the room closes.</p>
        <label className="aurora-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} required/> I agree to share the phrases I send with this room and the translation provider.</label>
        <div className="aurora-actions"><button className="primary-btn" disabled={busy||!configured||!consent||!displayName.trim()||!joinLanguages.includes(language)||(!invitation&&!accessCode)} type="submit">{busy?"Connecting…":invitation?"Join private room":"Create private room"}</button>{invitation&&<button type="button" className="secondary-btn" onClick={()=>{setInvitation(null);setRoomMode("multi");history.replaceState(null,"",location.pathname);setError("");}}>Cancel invitation</button>}</div>
      </form>:<>
        <div className="room-overview"><span>{room.mode==="multi"?"Multilingual · "+activeLanguages.length+" active "+(activeLanguages.length===1?"language":"languages") : name(room.languages[0])+" ⇄ "+name(room.languages[1])}</span><span>{room.members.length}/{ROOM_MAX_MEMBERS} joined</span><span>{fmt(seconds)} remaining</span></div>
        <div className="room-people">{room.members.map(m=><span key={m.id} className="room-person"><span className="room-person-avatar">{m.name.slice(0,1).toUpperCase()}</span>{m.name} {VOICE_LANGUAGES[m.language].flag}{m.host?" · host":""}{m.id===room.me.id?" · you":""}</span>)}</div>
        {inviteLink&&<div className="room-invite"><div><strong>Invite your family</strong><p>Invite up to {ROOM_MAX_MEMBERS-1} guests; they do not need your owner access code.</p></div><button className="secondary-btn" onClick={copyLink}>{copied?"Copied ✓":"Copy invitation link"}</button><input aria-label="Private invitation link" readOnly value={inviteLink} onFocus={e=>e.target.select()}/></div>}
        <AuroraOrb phase={recording?"listening":speaking?"speaking":busy?"translating":"idle"}/>
        <div className="aurora-caption"><div className="aurora-caption-label"><span/>{name(room.me.language)} · Your language</div><p className="aurora-translation">{last?(caption(last,room.me.language)??unavailable(last,room.me.language)):"Ready for the first phrase"}</p>{last&&<div className="aurora-original"><span>{last.name} · {name(last.source)}</span><p>{last.original}</p></div>}</div>
        <div className="aurora-actions"><button className={recording?"stop-btn":"primary-btn"} disabled={!supported||busy||remaining===0||(!recording&&targets.length>0&&charsRemaining<targets.length)} onClick={listen}>{recording?"■ Finish phrase":"🎙 Speak & send"}</button><button className="secondary-btn" onClick={enableVoice}>{audio?"🔊 Voice enabled":"🔇 Enable voice"}</button>{speaking&&<button className="secondary-btn" onClick={stopVoice}>Stop voice</button>}</div>
        {!supported&&<p className="aurora-privacy">Speech recognition is unavailable in this browser. Type your phrase instead.</p>}
        <form className="room-compose" onSubmit={e=>{e.preventDefault();void send(draft);}}><label htmlFor="phrase">Or type a phrase</label><textarea id="phrase" value={draft} onChange={e=>setDraft(e.target.value)} maxLength={ROOM_MAX_PHRASE} rows={2} placeholder="Write a message in your language…"/><button type="submit" className="secondary-btn" disabled={!draft.trim()||busy||recording||remaining===0||estimatedCost>charsRemaining}>Send phrase →</button></form>
        <div className="aurora-session-meter"><div className="aurora-session-meter-label"><span>{remaining} phrases remaining</span><span>{charsRemaining.toLocaleString()} translation characters remaining</span></div><div className="aurora-session-track"><div style={{width:`${Math.min(100,Math.max(room.usedMessages/ROOM_MAX_MESSAGES,room.usedChars/ROOM_MAX_CHARS)*100)}%`}}/></div><small>{targets.length?targets.length+" distinct target "+(targets.length===1?"language":"languages")+" per phrase":"No other language joined yet; phrases are sent as original text"}. {draft.trim()?estimatedCost+" characters estimated for this phrase. ":""}Room allowance is separate from your DeepL quota. Captions update every few seconds.</small></div>
        <div className="aurora-history"><h3>Conversation <span>· {room.messages.length} phrases</span></h3><div className="aurora-history-list">{[...room.messages].reverse().map(m=><article className="aurora-history-entry" key={m.id}><small>{m.name} · {name(m.source)} · {new Date(m.time).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</small><p>{m.original}</p>{m.status==="ready"?<><strong>{caption(m,room.me.language)??unavailable(m,room.me.language)}</strong>{caption(m,room.me.language)&&<div><button className="secondary-btn" disabled={recording} onClick={()=>replay(m)}>🔊 Replay</button></div>}{m.sender===room.me.id&&Boolean(m.failedTargets?.length)&&<small>Could not translate into {m.failedTargets!.map(name).join(", ")}.</small>}</>:<small>{m.status==="failed"?"Translation failed": "Translating…"}</small>}</article>)}</div></div>
        <p className="aurora-privacy">Take turns and use headphones when practical. The room sends completed phrases, not continuous live audio. Participant count represents joined seats, not online presence. Voice depends on your device.</p>
        <div className="aurora-actions"><button className={room.me.host?"stop-btn":"secondary-btn"} disabled={busy} onClick={()=>{if(!room.me.host||confirm("Close this room for everyone and clear its conversation?"))void leave(room.me.host);}}>{room.me.host?"Close room for everyone":"Leave room"}</button></div>
      </>}
    </section>
    <AuroraFooter text={shellLanguage==="fr"?"© Lobster Inc. / Jura Technology. Tous droits réservés.":shellLanguage==="de"?"© Lobster Inc. / Jura Technology. Alle Rechte vorbehalten.":"© Lobster Inc. / Jura Technology. All rights reserved."}/>
  </main>;
}
