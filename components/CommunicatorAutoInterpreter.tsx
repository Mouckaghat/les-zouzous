"use client";

import { useEffect, useRef, useState } from "react";
import { AuroraHeading, AuroraPair, AuroraOrb, AuroraCaption, AuroraFoot } from "./Aurora";
import { readPreferences, savePreferences } from "./zouzousPreferences";
import { DEFAULT_SESSION_MINUTES, SESSION_MINUTES, IDLE_LIMIT_MS, MAX_RECONNECTS, MAX_QUEUED_PHRASES, makeSegmentDeduper, idleDue, pcmSeconds, phraseComplete, turnTiming, type SessionMinutes, type TableMode } from "../lib/interpreterSession";
import { VOICE_LANGUAGES, languageCodes, languageName as name, normalizeVoiceLanguage as normalize, otherLanguage, type VoiceLanguage as Language } from "../lib/voiceLanguages";
import { playBrowserVoice } from "./browserVoice";

type Mode = "auto" | "direct";
type Entry = { id: number; source: Language; target: Language; original: string; translated: string };
type Segment = { language?: string; text?: string; start_time?: number; end_time?: number };
type Phase = "idle" | "connecting" | "reconnecting" | "listening" | "translating" | "speaking" | "cooldown" | "finishing";
type FinishReason = "stop" | "pause" | "idle" | "limit" | "interrupted";
class VoiceRequestError extends Error { constructor(message: string, public status: number) { super(message); } }
const join = (parts: Segment[]) => parts.map(s => typeof s.text === "string" ? s.text : "").join(" ").replace(/\s+([,.!?;:])/g, "$1").trim();
const clockText = (seconds: number) => `${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,"0")}`;

async function request(path: string, body: unknown, signal: AbortSignal) {
  const result = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store", signal });
  const data = await result.json();
  if (!result.ok) throw new VoiceRequestError(typeof data.error === "string" ? data.error : "Voice request failed.", result.status);
  return data;
}
function base64(bytes: ArrayBuffer) { let result = ""; for (const byte of new Uint8Array(bytes)) result += String.fromCharCode(byte); return btoa(result); }

export default function CommunicatorAutoInterpreter({code,setCode}:{code:string;setCode:(v:string)=>void}) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [mode, setMode] = useState<Mode>("auto");
  const [source, setSource] = useState<Language>("fr");
  const [target, setTarget] = useState<Language>("de");
  const [pairReady, setPairReady] = useState(false);
  const [readAloud, setReadAloud] = useState(true);
  const [matchVoice, setMatchVoice] = useState(false);
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sourceText, setSourceText] = useState("");
  const [translation, setTranslation] = useState("");
  const [detected, setDetected] = useState<Language | undefined>();
  const [translatedLanguage, setTranslatedLanguage] = useState<Language | undefined>();
  const [history, setHistory] = useState<Entry[]>([]);
  const [model, setModel] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [streamedSeconds, setStreamedSeconds] = useState(0);
  const [duration, setDuration] = useState<SessionMinutes>(DEFAULT_SESSION_MINUTES);
  const [limitSeconds, setLimitSeconds] = useState(DEFAULT_SESSION_MINUTES * 60);
  const [tableMode, setTableMode] = useState<TableMode>("pair");
  const [paused, setPaused] = useState(false);
  const [usageWarning, setUsageWarning] = useState("");
  const [incoming, setIncoming] = useState("");
  const [incomingLang, setIncomingLang] = useState<Language | undefined>();
  const [captionDelay, setCaptionDelay] = useState<number | null>(null);
  const [voiceOptions, setVoiceOptions] = useState<SpeechSynthesisVoice[]>([]);
  const [preferredVoices, setPreferredVoices] = useState<Record<string, string>>({});
  const [voiceRate, setVoiceRate] = useState(1);
  const [voiceFallback, setVoiceFallback] = useState(false);
  const [testingVoice, setTestingVoice] = useState<Language | null>(null);
  const running = useRef<{ close: () => void; finish: (reason?: FinishReason) => void } | null>(null);
  const replayAbort = useRef<AbortController | null>(null);
  const nextId = useRef(0);
  const active = phase !== "idle";

  useEffect(() => {
    const stored=readPreferences();setSource(stored.autoSource);setTarget(stored.autoTarget);setPairReady(true);
    const ctrl = new AbortController();
    fetch("/api/voice/session", {cache:"no-store", signal: ctrl.signal}).then(r=>r.json()).then(d=>setConfigured(d.configured === true)).catch(()=>{if (!ctrl.signal.aborted) setConfigured(false);});
    return () => { ctrl.abort(); running.current?.close(); replayAbort.current?.abort(); };
  }, []);

  useEffect(()=>{if(pairReady)savePreferences({autoSource:source,autoTarget:target});},[pairReady,source,target]);
  useEffect(()=>{
    setPreferredVoices(readPreferences().voices);
    if (!("speechSynthesis" in window)) return;
    const sync = () => setVoiceOptions(window.speechSynthesis.getVoices());
    sync();
    window.speechSynthesis.addEventListener("voiceschanged",sync);
    return () => window.speechSynthesis.removeEventListener("voiceschanged",sync);
  },[]);

  function chooseVoice(lang: Language, value: string) {
    const voices = {...preferredVoices,[VOICE_LANGUAGES[lang].locale]:value};
    setPreferredVoices(voices); savePreferences({voices});
  }
  function previewVoice(lang: Language) {
    replayAbort.current?.abort();
    if (testingVoice === lang) {setTestingVoice(null);return;}
    const ctrl = new AbortController(); replayAbort.current = ctrl; setTestingVoice(lang); setError("");
    const examples: Record<Language,string> = {en:"Hello, this is your interpreter.",de:"Hallo, das ist dein Dolmetscher.",fr:"Bonjour, voici votre interprète.",sv:"Hej, det här är din tolk.",ru:"Здравствуйте, это ваш переводчик.",ja:"こんにちは、通訳です。",ko:"안녕하세요, 통역사입니다.",es:"Hola, este es tu intérprete.",zh:"你好，这是你的口译员。",it:"Ciao, sono il tuo interprete."};
    void playBrowserVoice(examples[lang],lang,ctrl.signal,voiceRate)
      .catch(e=>{if(!ctrl.signal.aborted)setError(e.message);})
      .finally(()=>{if(replayAbort.current===ctrl)setTestingVoice(null);});
  }

  function start() {
    if (running.current || !configured || !code || !consent || source===target) return;
    replayAbort.current?.abort(); setTestingVoice(null);
    setError(""); setNotice(""); setUsageWarning(""); setIncoming(""); setIncomingLang(undefined); setCaptionDelay(null);setVoiceFallback(false);
    if (!paused || mode === "direct") {setSourceText(""); setTranslation(""); setDetected(undefined); setTranslatedLanguage(undefined);}
    setPaused(false); setModel(""); setElapsed(0); setStreamedSeconds(0); setLimitSeconds(duration * 60);
    setPhase("connecting");
    const controller = new AbortController();
    let ctx: AudioContext | undefined;
    let stream: MediaStream | undefined;
    let node: AudioWorkletNode | undefined;
    let mic: MediaStreamAudioSourceNode | undefined;
    let sink: GainNode | undefined;
    let ws: WebSocket | undefined;
    let interval: number | undefined, groupTimer: number | undefined, finishTimer: number | undefined, connectTimer: number | undefined, reconnectTimer: number | undefined, quietTimer: number | undefined;
    let stopped = false, finishing = false, speaking = false, serverEnded = false, reconnecting = false;
    let reason: FinishReason = "stop", finalError: string | undefined;
    let quietUntil = 0, playbackEnd = 0, sentBytes = 0, reconnects = 0, firstOpen = 0, lastSpeech = Date.now(), lastTentative = "";
    let maxSeconds = duration * 60;
    let latestToken = "", outstanding = 0;
    const playbackNodes = new Set<AudioBufferSourceNode>();
    let pending: { lang: Language; text: string; lastAt: number } | undefined;
    let queue = Promise.resolve();
    let sourceFinal: Segment[] = [], targetFinal: Segment[] = [];
    let audible = false;
    const submittedMode = mode;
    const selectedSource=source, selectedTarget=target;
    const opposite=(lang:Language)=>otherLanguage(lang,selectedSource,selectedTarget);
    let useVoice = readAloud, fatalTranslation = false;
    const accessCode = code, rate = voiceRate, timing = turnTiming(tableMode);
    const isNewSourceSegment = makeSegmentDeduper(), isNewTargetSegment = makeSegmentDeduper();
    const status = (p: Phase) => { if (!stopped) setPhase(p); };
    function refreshPhase() {
      if (stopped) return;
      if (finishing) return status("finishing");
      if (reconnecting) return status("reconnecting");
      if (speaking || audible) return status("speaking");
      if (Date.now() < quietUntil) return status("cooldown");
      if (outstanding) return status("translating");
      status(firstOpen ? "listening" : "connecting");
    }
    function echoGuard() {
      quietUntil = Date.now() + timing.echoMs;
      lastSpeech = Date.now();
      clearTimeout(quietTimer);
      quietTimer = window.setTimeout(refreshPhase, timing.echoMs + 10);
      refreshPhase();
    }
    function releaseMic() {
      if (node) { node.port.onmessage = null; try { node.disconnect(); } catch {} node=undefined; }
      try { mic?.disconnect(); } catch {} mic=undefined;
      try { sink?.disconnect(); } catch {} sink=undefined;
      stream?.getTracks().forEach(t=>{t.onended=null;t.stop();});
    }
    function detachSocket() {
      const socket=ws; ws=undefined;
      clearTimeout(connectTimer);
      if (socket) { socket.onopen=null;socket.onmessage=null;socket.onerror=null;socket.onclose=null;try {socket.close();}catch{} }
    }
    function close() {
      if (stopped) return; stopped = true;
      controller.abort(); clearInterval(interval); clearTimeout(groupTimer); clearTimeout(finishTimer); clearTimeout(connectTimer);clearTimeout(reconnectTimer);clearTimeout(quietTimer);
      releaseMic(); detachSocket();
      for (const b of playbackNodes) { b.onended=null;try { b.stop(); } catch {} }
      playbackNodes.clear();
      if (ctx && ctx.state !== "closed") void ctx.close().catch(()=>{});
      if (running.current?.close === close) running.current = null;
    }
    function end(message?: string) {
      if (stopped) return;
      const preserve=reason!=="stop" || Boolean(message);
      setStreamedSeconds(Math.floor(pcmSeconds(sentBytes)));
      close(); setPhase("idle");setPaused(preserve);setIncoming("");setIncomingLang(undefined);
      if (message) setError(message);
      if (reason==="pause") setNotice("Session paused. No audio is being sent. Resume when everyone is ready.");
      if (reason==="idle") setNotice("Paused after 3 minutes without recognised speech. Resume when the conversation continues.");
      if (reason==="limit") setNotice("Session time limit reached. Review Usage and resume only if you want another session.");
    }
    function flush() {
      clearTimeout(groupTimer);
      const phrase = pending; pending = undefined;
      if (!phrase || !phrase.text.trim() || stopped || fatalTranslation) return;
      if (outstanding >= MAX_QUEUED_PHRASES) {
        finalError="Translation could not keep up. Pause between speakers and resume.";
        finish("interrupted");return;
      }
      outstanding += 1; refreshPhase();
      queue = queue.then(async () => {
        if (stopped || fatalTranslation) { outstanding=Math.max(0,outstanding-1);return; }
        try {
          const original = phrase.text.trim();
          const data = await request("/api/voice/translate", { accessCode, source: phrase.lang, target: opposite(phrase.lang), text: original }, controller.signal);
          if (stopped) return;
          const text = String(data.translated);
          // Commit both captions together; incoming speech is shown separately.
          setSourceText(original);setDetected(phrase.lang);setTranslation(text);setTranslatedLanguage(opposite(phrase.lang));
          setIncoming(previous=>previous===original?"":previous);
          setCaptionDelay(Math.max(0,Date.now()-phrase.lastAt));
          setHistory(prev => [...prev, { id: ++nextId.current, source: phrase.lang, target: opposite(phrase.lang), original, translated: text }].slice(-40));
          if (useVoice) {
            speaking = true; refreshPhase();
            try { await playBrowserVoice(text, opposite(phrase.lang), controller.signal, rate); }
            catch (e) { if (!stopped) { useVoice=false;setVoiceFallback(true);setError((e instanceof Error ? e.message : "Voice playback failed.")+" Captions continue; restart to retry voice."); } }
            finally { speaking = false; if (!stopped) echoGuard(); }
          }
        } catch (e) {
          if (!stopped) {
            setError(e instanceof Error ? e.message : "Translation failed.");
            if (e instanceof VoiceRequestError && [401,403,456].includes(e.status)) {fatalTranslation=true;finalError=e.message;finish("interrupted");}
          }
        } finally {outstanding=Math.max(0,outstanding-1);if(!stopped){lastSpeech=Date.now();refreshPhase();}}
      });
    }
    function append(s: Segment) {
      if (!isNewSourceSegment(s)) return;
      const lang = normalize(s.language);
      const text = typeof s.text === "string" ? s.text.trim() : "";
      if (!text) return;
      lastSpeech=Date.now();
      if (!lang || (lang!==selectedSource && lang!==selectedTarget)) { setNotice(`Only ${name(selectedSource)} and ${name(selectedTarget)} are translated in this session.`); return; }
      setNotice("");
      if (pending && (pending.lang !== lang || pending.text.length + text.length > 2500)) flush();
      if (stopped || serverEnded) return;
      pending = { lang, text: pending ? `${pending.text} ${text}` : text, lastAt:Date.now() };
      setIncoming(pending.text);setIncomingLang(lang);
      clearTimeout(groupTimer);
      if (phraseComplete(text)) flush();
      else groupTimer = window.setTimeout(flush, timing.groupMs);
    }
    function playPcm(data: unknown) {
      if (!ctx || !Array.isArray(data)) return;
      for (const chunk of data) {
        if (typeof chunk !== "string") continue;
        const decoded = atob(chunk);
        if (decoded.length % 2 || decoded.length === 0) continue;
        const buffer = ctx.createBuffer(1, decoded.length / 2, 24000);
        const pcm = buffer.getChannelData(0);
        for (let i = 0; i < pcm.length; i++) {
          const n = decoded.charCodeAt(i*2) | (decoded.charCodeAt(i*2+1) << 8);
          pcm[i] = (n >= 32768 ? n - 65536 : n) / 32768;
        }
        const audio = ctx.createBufferSource(); audio.buffer=buffer;audio.connect(ctx.destination);
        playbackNodes.add(audio);
        audio.onended=()=>{playbackNodes.delete(audio);audio.disconnect();if(!stopped&&playbackNodes.size===0){audible=false;echoGuard();if(serverEnded)void queue.finally(()=>end(finalError));}};
        playbackEnd=Math.max(ctx.currentTime+.045,playbackEnd);
        audio.start(playbackEnd);playbackEnd+=buffer.duration;
        audible=true;refreshPhase();
      }
    }
    function drainAfterStream(message?: string) {
      if (stopped || serverEnded) return;
      serverEnded=true;finishing=true;clearTimeout(finishTimer);clearTimeout(reconnectTimer);
      releaseMic();detachSocket();refreshPhase();
      if (message) finalError=message;
      flush();void queue.finally(()=>{if(!playbackNodes.size)end(finalError);});
    }
    function finish(why: FinishReason = "stop") {
      if (stopped || finishing) return;
      reason=why;finishing=true;refreshPhase();clearTimeout(reconnectTimer);releaseMic();
      if(ws?.readyState!==WebSocket.OPEN){drainAfterStream();return;}
      try {ws.send(JSON.stringify({end_of_source_media:{}}));}catch{drainAfterStream();return;}
      finishTimer=window.setTimeout(()=>drainAfterStream("The provider did not confirm the stream ending in time. Completed captions are retained."),15000);
    }
    function interrupted(message: string) {
      if (stopped) return;
      reason="interrupted";drainAfterStream(message);
    }
    function scheduleReconnect(message: string) {
      if (stopped || serverEnded || finishing) {if(!stopped&&!serverEnded)drainAfterStream("Connection closed before the final provider confirmation. Completed captions are retained.");return;}
      detachSocket();clearTimeout(reconnectTimer);
      if (!latestToken || reconnects>=MAX_RECONNECTS) {interrupted(message+" Please resume and repeat anything missed.");return;}
      reconnecting=true;refreshPhase();reconnects+=1;
      setNotice(`Connection interrupted. Reconnecting (${reconnects}/${MAX_RECONNECTS}) — please pause speaking.`);
      reconnectTimer=window.setTimeout(()=>{
        void (async()=>{
          try {
            const next=await request("/api/voice/session",{accessCode,reconnectToken:latestToken},controller.signal);
            if(stopped||finishing)return;
            openSocket(next);
          }catch(e){
            if(stopped||finishing)return;
            if(e instanceof VoiceRequestError&&[400,401,403,456].includes(e.status)){interrupted(e.message);return;}
            scheduleReconnect(message);
          }
        })();
      },reconnects*700);
    }
    function receive(event: MessageEvent) {
      if(stopped || serverEnded)return;
      try {
        const msg=JSON.parse(event.data);
        if(msg.error){interrupted(`DeepL streaming error (${msg.error.error_code??"unknown"}). Check access and audio settings.`);return;}
        const src=msg.source_transcript_update;
        if(src){
          if(typeof src.model_family==="string")setModel(src.model_family);
          const concluded:Segment[]=Array.isArray(src.concluded)?src.concluded:[];
          const tentative:Segment[]=Array.isArray(src.tentative)?src.tentative:[];
          const draft=join(tentative);
          if(draft&&draft!==lastTentative){lastSpeech=Date.now();lastTentative=draft;}
          if(submittedMode==="auto"){
            for(const segment of concluded)append(segment);
            const lang=normalize(tentative[tentative.length-1]?.language);
            if(draft&&(lang===selectedSource||lang===selectedTarget)){
              setIncoming([pending?.text,draft].filter(Boolean).join(" "));setIncomingLang(lang);
            } else if(!pending&&concluded.length===0){setIncoming("");}
          }else{
            const fresh=concluded.filter(isNewSourceSegment);if(fresh.length)lastSpeech=Date.now();
            sourceFinal=[...sourceFinal,...fresh].slice(-30);setSourceText(join([...sourceFinal,...tentative]));setDetected(selectedSource);
          }
        }
        const dst=msg.target_transcript_update;
        if(dst&&submittedMode!=="auto"){
          if(typeof dst.model_family==="string")setModel(dst.model_family);
          const done:Segment[]=Array.isArray(dst.concluded)?dst.concluded:[];
          targetFinal=[...targetFinal,...done.filter(isNewTargetSegment)].slice(-30);
          setTranslation(join([...targetFinal,...(Array.isArray(dst.tentative)?dst.tentative:[])]));setTranslatedLanguage(selectedTarget);
        }
        if(msg.target_media_chunk&&submittedMode!=="auto"){
          const chunk=msg.target_media_chunk;
          if(typeof chunk.model_family==="string")setModel(chunk.model_family);
          if(chunk.content_type&&!String(chunk.content_type).includes("s16le")){interrupted("DeepL returned an unexpected audio format.");return;}
          playPcm(chunk.data);
        }
        if(Object.prototype.hasOwnProperty.call(msg,"end_of_stream")){
          if(!finishing){reason="interrupted";finalError="The provider ended its stream. Resume to continue.";}
          drainAfterStream();
        }
      } catch {interrupted("Unable to decode the DeepL streaming response.");}
    }
    function openSocket(session: {streamingUrl:string;token:string}) {
      if(stopped||finishing)return;
      if(typeof session.token!=="string"||typeof session.streamingUrl!=="string")throw new Error("Invalid Voice session.");
      latestToken=session.token;
      const url=new URL(session.streamingUrl);url.searchParams.set("token",latestToken);
      const socket=new WebSocket(url.toString());ws=socket;
      connectTimer=window.setTimeout(()=>{if(ws===socket)scheduleReconnect("DeepL connection timed out.");},15000);
      socket.onopen=()=>{
        if(stopped||finishing||ws!==socket)return;
        clearTimeout(connectTimer);
        if(!firstOpen){firstOpen=Date.now();lastSpeech=firstOpen;startClock();}
        else setNotice("Connection restored. Please repeat any words spoken during the interruption.");
        reconnecting=false;refreshPhase();
      };
      socket.onmessage=e=>{if(ws===socket)receive(e);};
      socket.onerror=()=>{if(ws===socket)scheduleReconnect("DeepL WebSocket connection failed.");};
      socket.onclose=()=>{if(ws===socket)scheduleReconnect("DeepL connection closed.");};
    }
    function startClock(){
      interval=window.setInterval(()=>{
        if(stopped||finishing)return;
        const now=Date.now(),seconds=Math.floor((now-firstOpen)/1000);
        setElapsed(seconds);setStreamedSeconds(Math.floor(pcmSeconds(sentBytes)));
        if(seconds>=maxSeconds||pcmSeconds(sentBytes)>=maxSeconds){finish("limit");return;}
        if(idleDue(now,lastSpeech,Boolean(outstanding||speaking||audible||pending||reconnecting))){finish("idle");}
      },1000);
    }
    running.current={close,finish};
    void (async()=>{
      try {
        if(!navigator.mediaDevices?.getUserMedia||!window.AudioContext||!window.AudioWorkletNode)throw new Error("This browser does not support streaming audio. Try current Chrome or Edge.");
        ctx=new AudioContext();await ctx.resume();if(stopped){void ctx.close();return;}
        // Device echo cancellation and noise suppression stay on; no aggressive speech gate clips quiet speakers.
        stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
        if(stopped){stream.getTracks().forEach(t=>t.stop());return;}
        await ctx.audioWorklet.addModule("/zouzous-pcm-worklet.js");if(stopped)return;
        const session=await request("/api/voice/session",{accessCode,mode:submittedMode,source:selectedSource,target:selectedTarget,matchVoice:submittedMode!=="auto"&&matchVoice,durationMinutes:duration},controller.signal);
        if(stopped)return;
        if(typeof session.maxSeconds==="number"&&Number.isFinite(session.maxSeconds)&&session.maxSeconds>=1){
          maxSeconds=Math.min(maxSeconds,Math.floor(session.maxSeconds));setLimitSeconds(maxSeconds);setUsageWarning(typeof session.usageWarning==="string"?session.usageWarning:"");
        }else{
          maxSeconds=Math.min(maxSeconds,900);setLimitSeconds(maxSeconds);setUsageWarning("Session quota was not confirmed. Limited to 15 minutes.");
        }
        mic=ctx.createMediaStreamSource(stream);node=new AudioWorkletNode(ctx,"zouzous-pcm-capture",{numberOfInputs:1,numberOfOutputs:1,channelCount:1,channelCountMode:"explicit"});
        sink=ctx.createGain();sink.gain.value=0;mic.connect(node);node.connect(sink);sink.connect(ctx.destination);
        node.port.onmessage=event=>{
          if(stopped||finishing||reconnecting||ws?.readyState!==WebSocket.OPEN)return;
          if(ws.bufferedAmount>128000){scheduleReconnect("Network is too slow for live audio.");return;}
          const frame:ArrayBuffer=event.data;
          if(!(frame instanceof ArrayBuffer)||frame.byteLength===0)return;
          if(pcmSeconds(sentBytes+frame.byteLength)>maxSeconds){finish("limit");return;}
          // Continue the provider audio clock with silence during spoken output and the echo tail.
          // Pause ends the stream entirely, so breaks do not send billed silence.
          const audio=speaking||audible||Date.now()<quietUntil?new ArrayBuffer(frame.byteLength):frame;
          try{ws.send(JSON.stringify({source_media_chunk:{data:base64(audio)}}));sentBytes+=audio.byteLength;}
          catch{scheduleReconnect("Audio connection was interrupted.");}
        };
        stream.getAudioTracks().forEach(t=>{t.onended=()=>{if(!stopped&&!finishing)interrupted("Microphone disconnected.");};});
        openSocket(session);
      }catch(e){if(!stopped){reason="interrupted";end(e instanceof Error?e.message:"Unable to start Voice.");}}
    })();
  }
  const status = phase === "connecting" ? "Connecting securely…" : phase === "reconnecting" ? "Reconnecting · pause speaking" : phase === "speaking" ? "Playing translation · wait" : phase === "cooldown" ? "Preparing microphone…" : phase === "translating" ? "Translating…" : phase === "listening" ? "Listening · your turn" : phase === "finishing" ? "Finishing the last translation…" : paused ? "Paused · microphone off" : "Microphone is off";
  const clock = clockText(elapsed);
  return <section className="aurora-panel aurora-interpreter" aria-label="Auto Interpreter">
    <AuroraHeading title="Interpreter" subtitle={mode==="auto"?"Speak naturally, in either language.":"Listen to translated speech in one fixed direction."} status={active ? `${status} · ${clock} / ${clockText(limitSeconds)}` : status} active={active} />
    <AuroraPair disabled={active} swapLabel="Swap languages" swap={()=>{setSource(target);setTarget(source);setConsent(false);setMatchVoice(false);}}>
      <select aria-label={mode==="auto"?"Language A":"Spoken language"} id="auto-src" value={source} disabled={active} onChange={e=>{const v=e.target.value as Language;setSource(v);if(v===target)setTarget(source);setConsent(false);setMatchVoice(false);}}>{languageCodes.map(l=><option key={l} value={l}>{VOICE_LANGUAGES[l].flag} {name(l)}</option>)}</select>
      <select aria-label={mode==="auto"?"Language B":"Translate into"} id="auto-dst" value={target} disabled={active} onChange={e=>{const v=e.target.value as Language;setTarget(v);if(v===source)setSource(target);setConsent(false);setMatchVoice(false);}}>{languageCodes.map(l=><option key={l} value={l}>{VOICE_LANGUAGES[l].flag} {name(l)}</option>)}</select>
    </AuroraPair>
    <AuroraOrb phase={phase} />
    <AuroraCaption target={translatedLanguage ? name(translatedLanguage)+" translation" : mode==="auto" ? "Translation" : name(target)+" translation"} source={detected ? name(detected)+" original" : incomingLang ? name(incomingLang)+" original" : mode==="auto" ? "Original speech" : name(source)+" original"} translation={translation} original={sourceText || incoming} />
    {mode==="auto"&&incoming&&sourceText&&incoming!==sourceText&&<p className="aurora-audio-status" aria-live="off">{incomingLang?name(incomingLang)+" · ":""}Incoming: {incoming}</p>}
    <div className="aurora-actions">
      <button className="primary-btn" disabled={!active && (!configured || !code || !consent || !pairReady || source===target)} onClick={()=>active ? running.current?.finish() : start()}>{active ? "■ Stop listening" : paused ? "🎧 Resume interpreter" : "🎧 Start interpreter"}</button>
      {active && phase!=="finishing" && <button className="secondary-btn" onClick={()=>running.current?.finish("pause")}>Pause session</button>}
      {active && <button className="secondary-btn" onClick={()=>{running.current?.close();setPhase("idle");setPaused(true);setIncoming("");setNotice("Session cancelled. Microphone off.");}}>Cancel immediately</button>}
      <button className="secondary-btn" disabled={active} onClick={()=>{replayAbort.current?.abort();setHistory([]);setSourceText("");setTranslation("");setError("");setNotice("");setDetected(undefined);setTranslatedLanguage(undefined);setModel("");setIncoming("");setCaptionDelay(null);setUsageWarning("");setPaused(false);}}>Clear</button>
    </div>
    {!active && configured && (!code || !consent) && <p className="aurora-audio-status">Enter your private access code and confirm microphone consent below to start.</p>}
    {configured === false && <div className="aurora-error" role="status">Voice is locked until the owner configures the server key and a private access code of at least 12 characters.</div>}
    {error && <div role="alert" className="aurora-error">{error}</div>}
    {notice && <p className="aurora-audio-status" role="status">{notice}</p>}
    {usageWarning && <p className="aurora-audio-status" role="status">{usageWarning}</p>}
    {(active||elapsed>0||streamedSeconds>0) && <div className="aurora-session-meter"><div className="aurora-session-meter-label"><span>Audio streamed · {clockText(streamedSeconds)}</span><span>Session · {clockText(elapsed)} / {clockText(limitSeconds)}</span></div><div className="aurora-session-track"><div style={{width:`${Math.min(100,Math.round(elapsed/Math.max(1,limitSeconds)*100))}%`}}/></div>{captionDelay!==null && <small>Last caption: {(captionDelay/1000).toFixed(1)} s after the final speech segment</small>}</div>}
    <AuroraFoot voice={mode==="auto"&&voiceFallback?"Captions only · voice unavailable":mode==="auto"&&!readAloud?"Captions only":"🎧 Voice + captions"} note={model ? "DeepL · "+model : "DeepL Voice · temporary captions"} />
    <div className="aurora-interpreter-settings">
      <div className="grid-2">
        <div><label htmlFor="auto-interpreter-mode">Interpretation mode</label><select id="auto-interpreter-mode" disabled={active} value={mode} onChange={e=>{setMode(e.target.value as Mode);setConsent(false);setMatchVoice(false);}}><option value="auto">Automatic · two-way interpreter</option><option value="direct">Direct DeepL voice · one direction</option></select></div>
        <div><label htmlFor="voice-access">Private access code</label><input id="voice-access" type="password" maxLength={256} autoComplete="off" value={code} disabled={active} onChange={e=>setCode(e.target.value)} /></div>
      </div>
      <div className="grid-2 form-top-gap">
      <div><label htmlFor="interpreter-duration">Session duration</label><select id="interpreter-duration" disabled={active} value={duration} onChange={e=>{setDuration(Number(e.target.value) as SessionMinutes);setPaused(false);}}>{SESSION_MINUTES.map(m=><option key={m} value={m}>{m===120?"2 hours":m===60?"1 hour":m+" minutes"}</option>)}</select></div>
      <div><label htmlFor="interpreter-room">Conversation setting</label><select id="interpreter-room" disabled={active} value={tableMode} onChange={e=>setTableMode(e.target.value as TableMode)}><option value="pair">Two people</option><option value="family">Family table · 3–6 people</option></select></div>
    </div>
    {mode === "auto" && <label className="aurora-check"><input type="checkbox" checked={readAloud} disabled={active} onChange={e=>setReadAloud(e.target.checked)}/> Read translations aloud using preferred browser voices</label>}
      {mode !== "auto" && <label className="aurora-check"><input type="checkbox" checked={matchVoice} disabled={active} onChange={e=>{setMatchVoice(e.target.checked);setConsent(false);}}/> Match the speaker’s voice (requires their agreement to voice likeness). {VOICE_LANGUAGES[source].aure && VOICE_LANGUAGES[target].aure ? "Aure may be available for this pair." : "Standard DeepL voice; this pair is not Aure v2 eligible."}</label>}
      <label className="aurora-check"><input type="checkbox" checked={consent} disabled={active} onChange={e=>setConsent(e.target.checked)}/> Everyone agrees to microphone audio being streamed to DeepL{mode !== "auto" && matchVoice ? " and translated speech resembling their voice" : ""}. Captions remain temporary on this device.</label>
      <p className="aurora-privacy">Automatic mode translates between the selected two languages. Family table uses a longer echo-recovery interval after voice playback. Everyone takes turns; overlapping speech or individual speaker identification is not supported. Sessions pause after 3 minutes without recognised speech. Audio time includes transmitted silence; pause during breaks. DeepL account limits remain authoritative.</p>
    {mode==="auto" && <details className="aurora-settings">
      <summary>Interpreter voice settings</summary>
      <div className="grid-2">
        {[source,target].map(lang=>{const locale=VOICE_LANGUAGES[lang].locale;const options=voiceOptions.filter(v=>v.lang.toLowerCase().split(/[-_]/)[0]===locale.toLowerCase().split("-")[0]);const chosen=options.some(v=>v.voiceURI===preferredVoices[locale])?preferredVoices[locale]:"";return <div key={lang}><label htmlFor={"interpreter-voice-"+lang}>Voice for {name(lang)}</label><select id={"interpreter-voice-"+lang} disabled={active||testingVoice!==null} value={chosen} onChange={e=>chooseVoice(lang,e.target.value)}><option value="">Automatic · prefer device voice</option>{options.map((v,i)=><option key={v.voiceURI+i} value={v.voiceURI}>{v.name}{v.localService?" · device":""}</option>)}</select><div className="actions"><button className="secondary-btn" disabled={active} onClick={()=>previewVoice(lang)}>{testingVoice===lang?"■ Stop test":"🔊 Test "+name(lang)+" voice"}</button></div></div>;})}
      </div>
      <div className="form-top-gap"><label htmlFor="interpreter-speed">Speaking speed · {voiceRate.toFixed(1)}×</label><input id="interpreter-speed" type="range" min="0.7" max="1.2" step="0.1" value={voiceRate} disabled={active||testingVoice!==null} onChange={e=>setVoiceRate(Number(e.target.value))}/></div>
    </details>}
    </div>
    {history.length > 0 && <div className="aurora-history"><h3>Session history <span>· last 40 phrases</span></h3><div className="aurora-history-list">{[...history].reverse().map(e=><div className="aurora-history-entry" key={e.id}><small>{name(e.source)} → {name(e.target)}</small><p>{e.original}</p><p><strong>{e.translated}</strong></p><button className="secondary-btn" disabled={active} onClick={()=>{replayAbort.current?.abort(); const ctrl = new AbortController(); replayAbort.current = ctrl; void playBrowserVoice(e.translated,e.target,ctrl.signal,voiceRate).catch(x=>{if(!ctrl.signal.aborted)setError(x.message);});}}>🔊 Replay</button></div>)}</div></div>}
  </section>;
}
