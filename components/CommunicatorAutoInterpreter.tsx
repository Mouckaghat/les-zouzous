"use client";

import { useEffect, useRef, useState } from "react";
import { chooseSpeechVoice, readPreferences } from "./zouzousPreferences";

type Mode = "auto" | "fr-de" | "de-fr";
type Language = "fr" | "de";
type Entry = { id: number; source: Language; original: string; translated: string };
type Segment = { language?: string; text?: string; start_time?: number; end_time?: number };
type Phase = "idle" | "connecting" | "listening" | "speaking" | "finishing";
const name = (l: Language) => l === "fr" ? "French" : "German";
const opposite = (l: Language): Language => l === "fr" ? "de" : "fr";
const locale = (l: Language) => l === "fr" ? "fr-FR" : "de-DE";
const normalize = (l: unknown): Language | undefined => typeof l === "string" && ["fr", "de"].includes(l.toLowerCase().split("-")[0]) ? l.toLowerCase().split("-")[0] as Language : undefined;
const join = (parts: Segment[]) => parts.map(s => typeof s.text === "string" ? s.text : "").join(" ").replace(/\s+([,.!?;:])/g, "$1").trim();
const MAX_SESSION_MS = 15 * 60 * 1000;

async function request(path: string, body: unknown, signal: AbortSignal) {
  const result = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store", signal });
  const data = await result.json();
  if (!result.ok) throw new Error(typeof data.error === "string" ? data.error : "Voice request failed.");
  return data;
}
function base64(bytes: ArrayBuffer) { let result = ""; for (const byte of new Uint8Array(bytes)) result += String.fromCharCode(byte); return btoa(result); }
function playBrowserVoice(text: string, lang: Language, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error("Playback stopped."));
    if (!("speechSynthesis" in window)) return reject(new Error("Browser voice unavailable. Captions are still available."));
    const synth = window.speechSynthesis;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = locale(lang);
    const voices = synth.getVoices();
    const preferred = readPreferences().voices[u.lang];
    const voice = chooseSpeechVoice(voices, u.lang, preferred);
    if (voice) u.voice = voice;
    let settled = false;
    let startTimer = 0, endTimer = 0;
    function done(error?: Error) {
      if (settled) return; settled = true;
      clearTimeout(startTimer); clearTimeout(endTimer); signal.removeEventListener("abort", cancel);
      u.onstart = null; u.onend = null; u.onerror = null;
      if (error) reject(error); else resolve();
    }
    function cancel() { done(new Error("Playback stopped.")); synth.cancel(); }
    signal.addEventListener("abort", cancel, {once:true});
    u.onstart = () => clearTimeout(startTimer);
    u.onend = () => done();
    u.onerror = e => done(new Error(`Voice playback failed (${e.error}).`));
    startTimer = window.setTimeout(() => { done(new Error("Browser voice did not start. Try captions only or check audio output.")); synth.cancel(); }, 6000);
    endTimer = window.setTimeout(() => { done(new Error("Voice playback timed out.")); synth.cancel(); }, 60000);
    // Retain the utterance via event callbacks until playback completes.
    try { synth.resume(); synth.speak(u); } catch { done(new Error("Browser voice unavailable.")); }
  });
}

export default function CommunicatorAutoInterpreter() {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [mode, setMode] = useState<Mode>("auto");
  const [code, setCode] = useState("");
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
  const running = useRef<{ close: () => void; finish: () => void } | null>(null);
  const replayAbort = useRef<AbortController | null>(null);
  const nextId = useRef(0);
  const active = phase !== "idle";

  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/voice/session", {cache:"no-store", signal: ctrl.signal}).then(r=>r.json()).then(d=>setConfigured(d.configured === true)).catch(()=>{if (!ctrl.signal.aborted) setConfigured(false);});
    return () => { ctrl.abort(); running.current?.close(); replayAbort.current?.abort(); };
  }, []);

  function start() {
    if (running.current || !configured || !code || !consent) return;
    replayAbort.current?.abort();
    setError(""); setNotice(""); setSourceText(""); setTranslation(""); setDetected(undefined); setTranslatedLanguage(undefined); setModel(""); setElapsed(0);
    setPhase("connecting");
    const controller = new AbortController();
    let ctx: AudioContext | undefined;
    let stream: MediaStream | undefined;
    let node: AudioWorkletNode | undefined;
    let mic: MediaStreamAudioSourceNode | undefined;
    let sink: GainNode | undefined;
    let ws: WebSocket | undefined;
    let timer: number | undefined, interval: number | undefined, groupTimer: number | undefined, finishTimer: number | undefined, connectTimer: number | undefined;
    let stopped = false, finishing = false, speaking = false, serverEnded = false;
    let quietUntil = 0, playbackEnd = 0;
    const playbackNodes = new Set<AudioBufferSourceNode>();
    let pending: { lang: Language; text: string } | undefined;
    let queue = Promise.resolve();
    let sourceFinal: Segment[] = [], targetFinal: Segment[] = [];
    let audible = false;
    const submittedMode = mode;
    const useVoice = readAloud;
    const accessCode = code;
    const sessionStarted = Date.now();
    const status = (p: Phase) => { if (!stopped) setPhase(p); };
    function releaseMic() {
      if (node) { node.port.onmessage = null; node.disconnect(); }
      mic?.disconnect(); sink?.disconnect(); stream?.getTracks().forEach(t=>t.stop());
    }
    function close() {
      if (stopped) return; stopped = true;
      controller.abort(); clearTimeout(timer); clearInterval(interval); clearTimeout(groupTimer); clearTimeout(finishTimer); clearTimeout(connectTimer);
      releaseMic();
      if (ws) { ws.onopen = null; ws.onmessage = null; ws.onerror = null; ws.onclose = null; ws.close(); }
      for (const b of playbackNodes) { try { b.stop(); } catch {} }
      if (ctx && ctx.state !== "closed") void ctx.close().catch(()=>{});
      if (running.current?.close === close) running.current = null;
    }
    function end(message?: string) { close(); setPhase("idle"); if (message) setError(message); }
    function flush() {
      clearTimeout(groupTimer);
      const phrase = pending; pending = undefined;
      if (!phrase || !phrase.text.trim()) return;
      queue = queue.then(async () => {
        if (stopped) return;
        try {
          const original = phrase.text.trim();
          const data = await request("/api/voice/translate", { accessCode, source: phrase.lang, text: original }, controller.signal);
          if (stopped) return;
          const text = String(data.translated);
          setTranslation(text); setTranslatedLanguage(opposite(phrase.lang)); setHistory(prev => [...prev, { id: ++nextId.current, source: phrase.lang, original, translated: text }].slice(-40));
          if (useVoice) {
            speaking = true; status("speaking");
            try { await playBrowserVoice(text, opposite(phrase.lang), controller.signal); }
            catch (e) { if (!stopped) setError(e instanceof Error ? e.message : "Voice playback failed."); }
            finally { speaking = false; quietUntil = Date.now() + 300; status(finishing ? "finishing" : "listening"); }
          }
        } catch (e) { if (!stopped) setError(e instanceof Error ? e.message : "Translation failed."); }
      });
    }
    function append(s: Segment) {
      const lang = normalize(s.language);
      const text = typeof s.text === "string" ? s.text.trim() : "";
      if (!text) return;
      if (!lang) { setNotice("Only French and German are translated in automatic mode."); return; }
      setDetected(lang); setNotice("");
      if (pending && (pending.lang !== lang || pending.text.length + text.length > 2500)) flush();
      pending = { lang, text: pending ? `${pending.text} ${text}` : text };
      setSourceText(pending.text);
      clearTimeout(groupTimer);
      if (/[.!?…]$/.test(text)) flush();
      else groupTimer = window.setTimeout(flush, 650);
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
        const source = ctx.createBufferSource(); source.buffer = buffer; source.connect(ctx.destination);
        playbackNodes.add(source);
        source.onended = () => { playbackNodes.delete(source); source.disconnect(); if (!stopped && playbackNodes.size === 0) { audible = false; quietUntil = Date.now() + 300; status(finishing ? "finishing" : "listening"); if (serverEnded) end(); } };
        playbackEnd = Math.max(ctx.currentTime + .045, playbackEnd);
        source.start(playbackEnd); playbackEnd += buffer.duration;
        audible = true; status("speaking");
      }
    }
    function finish() {
      if (stopped || finishing) return;
      if (ws?.readyState !== WebSocket.OPEN) { end(); return; }
      finishing = true; status("finishing"); releaseMic();
      try { ws.send(JSON.stringify({ end_of_source_media: {} })); } catch { end(); return; }
      finishTimer = window.setTimeout(() => { flush(); void queue.finally(()=>end()); }, 12000);
    }
    running.current = {close, finish};
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext || !window.AudioWorkletNode) throw new Error("This browser does not support streaming audio. Try current Chrome or Edge.");
        ctx = new AudioContext(); await ctx.resume(); if (stopped) { void ctx.close(); return; }
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
        if (stopped) { stream.getTracks().forEach(t=>t.stop()); return; }
        await ctx.audioWorklet.addModule("/zouzous-pcm-worklet.js"); if (stopped) return;
        const session = await request("/api/voice/session", {accessCode, mode: submittedMode, matchVoice: submittedMode !== "auto" && matchVoice}, controller.signal);
        if (stopped) return;
        const url = new URL(session.streamingUrl); url.searchParams.set("token", session.token);
        ws = new WebSocket(url.toString());
        connectTimer = window.setTimeout(() => end("DeepL connection timed out. Retry."), 15000);
        ws.onopen = () => {
          clearTimeout(connectTimer); if (stopped || !ctx || !stream || !ws) return;
          mic = ctx.createMediaStreamSource(stream); node = new AudioWorkletNode(ctx,"zouzous-pcm-capture",{numberOfInputs:1,numberOfOutputs:1,channelCount:1,channelCountMode:"explicit"});
          sink = ctx.createGain(); sink.gain.value = 0;
          mic.connect(node); node.connect(sink); sink.connect(ctx.destination);
          node.port.onmessage = event => {
            if (stopped || finishing || ws?.readyState !== WebSocket.OPEN) return;
            if (ws.bufferedAmount > 128000) { end("Network is too slow for live audio. Retry on a stable connection."); return; }
            const frame: ArrayBuffer = event.data;
            // Suppress the microphone during local translated audio. Send silence to maintain the session's audio clock.
            const audio = speaking || audible || Date.now() < quietUntil ? new ArrayBuffer(frame.byteLength) : frame;
            try { ws.send(JSON.stringify({source_media_chunk:{data:base64(audio)}})); } catch { end("Audio connection was interrupted."); }
          };
          status("listening"); timer = window.setTimeout(()=>{setNotice("15-minute pilot session complete. Start another session to continue.");finish();},MAX_SESSION_MS);
          interval = window.setInterval(()=>setElapsed(Math.floor((Date.now()-sessionStarted)/1000)),1000);
          stream.getAudioTracks().forEach(t=>{ t.onended = () => { if (!stopped && !finishing) end("Microphone disconnected."); }; });
        };
        ws.onmessage = event => {
          if (stopped) return;
          try {
            const msg = JSON.parse(event.data);
            if (msg.error) { end(`DeepL streaming error (${msg.error.error_code ?? "unknown"}). Check access and audio settings.`); return; }
            const src = msg.source_transcript_update;
            if (src) {
              if (typeof src.model_family === "string") setModel(src.model_family);
              const concluded: Segment[] = Array.isArray(src.concluded) ? src.concluded : [];
              const tentative: Segment[] = Array.isArray(src.tentative) ? src.tentative : [];
              if (submittedMode === "auto") {
                for (const s of concluded) append(s);
                if (tentative.length && join(tentative)) {setSourceText([pending?.text,join(tentative)].filter(Boolean).join(" ")); const lang = normalize(tentative[tentative.length-1]?.language); if (lang) setDetected(lang);}
              } else { sourceFinal = [...sourceFinal, ...concluded].slice(-30); setSourceText(join([...sourceFinal,...tentative])); setDetected(submittedMode === "fr-de" ? "fr" : "de"); }
            }
            const target = msg.target_transcript_update;
            if (target && submittedMode !== "auto") {
              if (typeof target.model_family === "string") setModel(target.model_family);
              targetFinal = [...targetFinal, ...(Array.isArray(target.concluded)?target.concluded:[])].slice(-30);
              setTranslation(join([...targetFinal,...(Array.isArray(target.tentative)?target.tentative:[])]));
              setTranslatedLanguage(submittedMode === "fr-de" ? "de" : "fr");
            }
            if (msg.target_media_chunk && submittedMode !== "auto") {
              const chunk = msg.target_media_chunk;
              if (typeof chunk.model_family === "string") setModel(chunk.model_family);
              if (chunk.content_type && !String(chunk.content_type).includes("s16le")) { end("DeepL returned an unexpected audio format."); return; }
              playPcm(chunk.data);
            }
            if (Object.prototype.hasOwnProperty.call(msg,"end_of_stream")) {
              serverEnded = true; clearTimeout(finishTimer);
              flush(); void queue.finally(()=>{ if (!playbackNodes.size) end(); });
            }
          } catch { end("Unable to decode the DeepL streaming response."); }
        };
        ws.onerror = () => end("DeepL WebSocket connection failed. Retry.");
        ws.onclose = () => { if (!stopped && !serverEnded) { flush(); void queue.finally(()=>end(finishing ? undefined : "DeepL ended the session. Start again to continue.")); } };
      } catch (e) { if (!stopped) end(e instanceof Error ? e.message : "Unable to start Voice."); }
    })();
  }
  const status = phase === "connecting" ? "Connecting securely…" : phase === "speaking" ? "Playing translation · microphone paused" : phase === "listening" ? "Listening · microphone on" : phase === "finishing" ? "Finishing the last translation…" : "Microphone is off";
  const clock = `${Math.floor(elapsed/60)}:${String(elapsed%60).padStart(2,"0")}`;
  return <section className="card spacious-card" aria-label="Auto Interpreter">
    <div className="section-badge">DEEPL VOICE · FAMILY PILOT</div>
    <div className="section-title large-title">Auto Interpreter</div>
    <p className="section-note">Speak French or German. Automatic mode detects the spoken language and reads the translated phrase in the other language. Direct DeepL voice mode uses one fixed direction. Take turns and pause while translated audio plays; overlapping speech is not supported.</p>
    {configured === false && <div className="result" role="status">Voice is locked until the owner configures the server key and a private access code of at least 12 characters.</div>}
    <div className="grid-2 form-top-gap">
      <div><label htmlFor="auto-interpreter-mode">Interpretation mode</label><select id="auto-interpreter-mode" disabled={active} value={mode} onChange={e=>{setMode(e.target.value as Mode);setConsent(false);setMatchVoice(false);}}><option value="auto">Automatic · French ↔ German</option><option value="fr-de">Direct DeepL voice · French → German</option><option value="de-fr">Direct DeepL voice · German → French</option></select></div>
      <div><label htmlFor="voice-access">Private access code</label><input id="voice-access" type="password" maxLength={256} autoComplete="off" value={code} disabled={active} onChange={e=>setCode(e.target.value)} /></div>
    </div>
    {mode === "auto" && <label className="form-top-gap" style={{display:"flex",alignItems:"center",gap:8}}><input type="checkbox" checked={readAloud} disabled={active} onChange={e=>setReadAloud(e.target.checked)} style={{width:"auto"}}/> Read translations aloud using preferred browser voices</label>}
    {mode !== "auto" && <label className="form-top-gap" style={{display:"flex",alignItems:"flex-start",gap:8}}><input type="checkbox" checked={matchVoice} disabled={active} onChange={e=>{setMatchVoice(e.target.checked);setConsent(false);}} style={{width:"auto",marginTop:3}}/> Match the speaker’s voice for Aure when eligible (requires their agreement to voice likeness).</label>}
    <label className="form-top-gap" style={{display:"flex",alignItems:"flex-start",gap:8}}><input type="checkbox" checked={consent} disabled={active} onChange={e=>setConsent(e.target.checked)} style={{width:"auto",marginTop:3}}/> Everyone agrees to microphone audio being streamed to DeepL{mode !== "auto" && matchVoice ? " and translated speech resembling their voice" : ""}. Captions remain temporary on this device.</label>
    <div className="actions actions-large form-top-gap">
      <button className="primary-btn" disabled={!active && (!configured || !code || !consent)} onClick={()=>active ? running.current?.finish() : start()}>{active ? "■ Stop listening" : "🎙 Start interpreter"}</button>
      {active && <button className="secondary-btn" onClick={()=>{running.current?.close();setPhase("idle");}}>Cancel immediately</button>}
      <button className="secondary-btn" disabled={active} onClick={()=>{replayAbort.current?.abort();setHistory([]);setSourceText("");setTranslation("");setError("");setNotice("");setDetected(undefined);setTranslatedLanguage(undefined);setModel("");}}>Clear</button>
    </div>
    <p aria-live="polite"><b>{status}</b>{active ? ` · ${clock} / 15:00` : ""}</p>
    {model && <p className="section-note">DeepL model: {model}</p>}
    {error && <div role="alert" className="result">{error}</div>}
    {notice && <p className="section-note" role="status">{notice}</p>}
    <div className="grid-2 form-top-gap">
      <div><b>Original{detected ? ` · ${name(detected)}` : ""}</b><p style={{overflowWrap:"anywhere"}}>{sourceText || "Speech appears here…"}</p></div>
      <div><b>Translation{translatedLanguage ? ` · ${name(translatedLanguage)}` : ""}</b><p style={{overflowWrap:"anywhere"}}>{translation || "Translation appears here…"}</p></div>
    </div>
    {history.length > 0 && <div className="form-top-gap"><b>Session history · last 40 phrases</b>{[...history].reverse().map(e=><div className="result" key={e.id} style={{marginBottom:8}}><small>{name(e.source)} → {name(opposite(e.source))}</small><p>{e.original}</p><p><strong>{e.translated}</strong></p><button className="secondary-btn" disabled={active} onClick={()=>{replayAbort.current?.abort(); const ctrl = new AbortController(); replayAbort.current = ctrl; void playBrowserVoice(e.translated,opposite(e.source),ctrl.signal).catch(x=>{if(!ctrl.signal.aborted)setError(x.message);});}}>🔊 Replay</button></div>)}</div>}
  </section>;
}
