"use client";

import { useEffect, useRef, useState } from "react";

const LANGUAGES = [
  ["French", "FR", "fr-FR"], ["German", "DE", "de-DE"], ["English", "EN", "en-US"],
  ["Russian", "RU", "ru-RU"], ["Korean", "KO", "ko-KR"], ["Japanese", "JA", "ja-JP"],
  ["Chinese", "ZH", "zh-CN"], ["Swedish", "SV", "sv-SE"]
] as const;

type Phase = "idle" | "starting" | "listening" | "translating" | "speaking";
type Entry = { id: number; original: string; translated: string; from: string; to: string; locale: string };
type Session = { close: () => void; finish: (after?: () => void) => void };

const targetCode = (code: string) => code === "EN" ? "EN-US" : code === "ZH" ? "ZH-HANS" : code;

function playVoice(text: string, locale: string, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!("speechSynthesis" in window)) return reject(new Error("Speech playback is unavailable on this device."));
    if (signal?.aborted) return reject(new Error("Stopped"));
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = locale;
    const voices = window.speechSynthesis.getVoices();
    const voice = voices.find(v => v.lang.toLowerCase() === locale.toLowerCase())
      ?? voices.find(v => v.lang.toLowerCase().startsWith(locale.split("-")[0].toLowerCase()));
    if (voice) utterance.voice = voice;
    const finish = (error?: Error) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      utterance.onend = null;
      utterance.onerror = null;
      if (error) reject(error); else resolve();
    };
    const abort = () => { finish(new Error("Stopped")); window.speechSynthesis.cancel(); };
    const timer = window.setTimeout(() => { finish(new Error("Voice playback timed out. Try captions only.")); window.speechSynthesis.cancel(); }, 60000);
    utterance.onend = () => finish();
    utterance.onerror = () => finish(new Error("Could not play the translated voice. Check your device's speech settings."));
    signal?.addEventListener("abort", abort, { once: true });
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  });
}

export default function CommunicatorLiveListening() {
  const [source, setSource] = useState("French");
  const [target, setTarget] = useState("German");
  const [active, setActive] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [finishing, setFinishing] = useState(false);
  const [latest, setLatest] = useState<Entry | null>(null);
  const [heard, setHeard] = useState("");
  const [history, setHistory] = useState<Entry[]>([]);
  const [error, setError] = useState("");
  const [voice, setVoice] = useState(true);
  const session = useRef<Session | null>(null);
  const nextId = useRef(0);

  function stop() {
    session.current?.close();
    session.current = null;
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    setActive(false);
    setFinishing(false);
    setPhase("idle");
  }

  useEffect(() => () => {
    session.current?.close();
    session.current = null;
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, []);

  function start(retryText?: string) {
    stop();
    setError("");
    if (source === target) return setError("Choose two different languages.");
    // Use the existing shared SpeechRecognition declaration in app/page.tsx.
    const Recognizer = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Recognizer && !retryText) return setError("Browser speech recognition is unavailable. Open Les Zouzous in Chrome or Edge and allow microphone access.");
    if (voice && !("speechSynthesis" in window)) return setError("Voice playback is unavailable. Switch off spoken translations for captions only.");

    const from = LANGUAGES.find(item => item[0] === source) ?? LANGUAGES[0];
    const to = LANGUAGES.find(item => item[0] === target) ?? LANGUAGES[1];
    const controller = new AbortController();
    let recognizer: SpeechRecognition | null = null;
    let restartTimer: number | undefined;
    let requestTimer: number | undefined;
    let processing = false;
    let shouldListen = !retryText;
    let finishTimer: number | undefined;
    let afterFinish: (() => void) | undefined;
    const queue: string[] = [];
    const current = () => !controller.signal.aborted && session.current === thisSession;

    function releaseRecognizer() {
      window.clearTimeout(restartTimer);
      window.clearTimeout(finishTimer);
      if (!recognizer) return;
      const instance = recognizer;
      recognizer = null;
      instance.onresult = null;
      instance.onerror = null;
      instance.onend = null;
      try { instance.stop(); } catch { /* already stopped */ }
    }

    // Stop capture immediately, but let recognized phrases finish translating and playing.
    // Only Clear, navigation/unmount or an error cancels work already in the queue.
    function completeIfFinished() {
      if (!current() || shouldListen || processing || queue.length || recognizer) return;
      const callback = afterFinish;
      stop();
      callback?.();
    }

    const thisSession: Session = {
      close: () => {
        controller.abort();
        releaseRecognizer();
        window.clearTimeout(requestTimer);
        window.clearTimeout(finishTimer);
        queue.length = 0;
      },
      finish: after => {
        if (!current()) return;
        shouldListen = false;
        afterFinish = after;
        setFinishing(true);
        window.clearTimeout(restartTimer);
        if (recognizer) {
          // Keep onresult installed until onend: stop() may deliver a final result.
          try { recognizer.stop(); } catch { releaseRecognizer(); }
          if (recognizer) finishTimer = window.setTimeout(() => { releaseRecognizer(); completeIfFinished(); }, 2500);
        }
        completeIfFinished();
      }
    };

    function fail(message: string) {
      if (!current()) return;
      setError(message);
      stop();
    }

    function scheduleRestart() {
      if (!current() || !shouldListen || (voice && processing)) return;
      window.clearTimeout(restartTimer);
      restartTimer = window.setTimeout(() => {
        if (current() && shouldListen && !recognizer && !(voice && processing)) beginRecognition();
      }, 450);
    }

    async function drain() {
      if (processing || !current()) return;
      processing = true;
      if (voice) releaseRecognizer(); // Do not transcribe our own synthesized voice.
      try {
        while (queue.length && current()) {
          const phrase = queue.shift()!;
          setHeard(phrase);
          setLatest(null);
          setPhase("translating");
          requestTimer = window.setTimeout(() => fail("Translation timed out. Use Translate captured phrase to retry."), 20000);
          const response = await fetch("/api/translate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: phrase, source: from[1], target: targetCode(to[1]) }),
            signal: controller.signal
          });
          const payload = await response.json();
          window.clearTimeout(requestTimer);
          if (!current()) return;
          if (!response.ok || typeof payload.translated !== "string" || !payload.translated.trim()) {
            throw new Error("Translation service unavailable. Check your connection or try again.");
          }
          const translated = payload.translated.trim();
          const entry: Entry = { id: ++nextId.current, original: phrase, translated, from: from[0], to: to[0], locale: to[2] };
          setLatest(entry);
          setHistory(items => [...items, entry].slice(-40));
          if (voice) {
            setPhase("speaking");
            await playVoice(translated, to[2], controller.signal);
          }
        }
      } catch (cause) {
        fail(cause instanceof Error ? cause.message : "Translation failed.");
      } finally {
        window.clearTimeout(requestTimer);
        processing = false;
        if (current()) {
          if (shouldListen) {
            setPhase("listening");
            if (!recognizer) scheduleRestart();
          } else {
            // A graceful finish can still be waiting for the recognition onend event.
            completeIfFinished();
          }
        }
      }
    }

    function beginRecognition() {
      if (!current() || !shouldListen || !Recognizer) return;
      const instance = new Recognizer();
      recognizer = instance;
      instance.lang = from[2];
      instance.continuous = true;
      instance.interimResults = false;
      instance.maxAlternatives = 1;
      let seen = 0;
      instance.onresult = event => {
        if (!current() || recognizer !== instance) return;
        const phrases: string[] = [];
        for (let i = seen; i < event.results.length; i++) {
          const phrase = event.results[i]?.[0]?.transcript?.trim();
          if (phrase) phrases.push(phrase);
        }
        seen = event.results.length;
        if (!phrases.length) return;
        if (queue.length + phrases.length > 20) return fail("Translation cannot keep up. Pause and restart listening.");
        queue.push(...phrases);
        void drain();
      };
      instance.onerror = event => {
        if (!current() || recognizer !== instance) return;
        if (!shouldListen && (event.error === "aborted" || event.error === "no-speech")) return;
        if (event.error === "no-speech") return; // Natural timeout; onend resumes the session.
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          fail("Microphone permission or speech service access was denied. Check browser settings.");
        } else {
          fail("Speech recognition stopped: " + event.error + ". Check your connection and try again.");
        }
      };
      instance.onend = () => {
        if (!current() || recognizer !== instance) return;
        recognizer = null;
        window.clearTimeout(finishTimer);
        if (shouldListen) scheduleRestart(); else completeIfFinished();
      };
      try {
        instance.start();
        setPhase("listening");
      } catch {
        fail("Unable to start speech recognition. Wait a moment and retry.");
      }
    }

    session.current = thisSession;
    setActive(true);
    setLatest(null);
    if (retryText) {
      setFinishing(true);
      setHeard(retryText);
      queue.push(retryText);
      void drain();
    } else {
      setPhase("starting");
      setHeard("");
      beginRecognition();
    }
  }

  function swap() {
    const apply = () => {
      setSource(target);
      setTarget(source);
      setHeard("");
      setLatest(null);
      setError("");
    };
    if (session.current) session.current.finish(apply); else apply();
  }

  function resetPhrase() {
    setHeard("");
    setLatest(null);
    setError("");
  }
  const status = { idle: "Microphone is off", starting: "Starting microphone…", listening: "Listening for speech…", translating: "Translating…", speaking: "Playing translation · microphone paused" }[phase];

  return (
    <section className="card spacious-card" aria-label="Communicator live listening">
      <div className="section-badge">LIVE LISTENING</div>
      <div className="section-title large-title">Follow a conversation</div>
      <p className="section-note">Choose the spoken language and translation language. Switch direction when the other person speaks. This browser-based pilot translates completed phrases, not overlapping speech. Speech services may process audio externally; all captions here are temporary.</p>
      <div className="grid-2 form-top-gap">
        <div><label htmlFor="live-source">Spoken language</label><select id="live-source" value={source} disabled={active} onChange={event => { setSource(event.target.value); resetPhrase(); }}>{LANGUAGES.map(lang => <option key={lang[1]}>{lang[0]}</option>)}</select></div>
        <div><label htmlFor="live-target">Translate into</label><select id="live-target" value={target} disabled={active} onChange={event => { setTarget(event.target.value); resetPhrase(); }}>{LANGUAGES.map(lang => <option key={lang[1]}>{lang[0]}</option>)}</select></div>
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12 }}><input type="checkbox" checked={voice} disabled={active} onChange={event => setVoice(event.target.checked)} /> Read translations aloud</label>
      <p className="section-note">For voice mode, wait until the spoken translation finishes before continuing. Stop or swap direction anytime; captured phrases will finish translating. For uninterrupted captions, switch voice off before starting.</p>
      <div className="actions actions-large form-top-gap">
        <button className="primary-btn" disabled={finishing || (!active && source === target)} onClick={() => active ? session.current?.finish() : start()}>{finishing ? "Finishing…" : active ? "■ Stop listening" : "🎤 Start listening"}</button>
        <button className="secondary-btn" disabled={finishing} onClick={swap}>⇄ Swap direction</button>
        <button className="secondary-btn" onClick={() => { stop(); setHistory([]); resetPhrase(); }}>Clear</button>
        {!active && heard && !latest && source !== target && <button className="secondary-btn" onClick={() => start(heard)}>↻ Translate captured phrase</button>}
      </div>
      <p role="status" style={{ fontWeight: 600 }}>{finishing ? (phase === "speaking" ? "Finishing spoken translation · microphone off" : "Finishing captured phrase…") : status}</p>
      {error && <p role="alert" style={{ color: "#b45309" }}>{error}</p>}
      <div className="grid-2 form-top-gap">
        <div><strong>Original · {source}</strong><p aria-live="polite">{heard || "Waiting for speech…"}</p></div>
        <div><strong>Latest translation</strong><p aria-live="polite">{latest ? latest.to + ": " + latest.translated : (active && heard ? "Translation in progress…" : heard ? "No translation yet. Select Translate captured phrase to retry." : "Translation appears here…")}</p></div>
      </div>
      {history.length > 0 && <div className="form-top-gap">
        <strong>Session history · last 40 phrases</strong>
        <div style={{ maxHeight: 320, overflowY: "auto", marginTop: 8 }}>
          {[...history].reverse().map(entry => <div className="result" key={entry.id} style={{ marginBottom: 8 }}>
            <small>{entry.from} → {entry.to}</small>
            <p>{entry.original}</p><p><strong>{entry.translated}</strong></p>
            <button className="secondary-btn" disabled={active} onClick={() => { setError(""); void playVoice(entry.translated, entry.locale).catch(cause => setError(cause.message)); }}>🔊 Replay</button>
          </div>)}
        </div>
      </div>}
    </section>
  );
}
