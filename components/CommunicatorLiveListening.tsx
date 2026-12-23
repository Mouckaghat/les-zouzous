"use client";

import { useEffect, useRef, useState } from "react";
import { AuroraHeading, AuroraPair, AuroraOrb, AuroraCaption, AuroraFoot, auroraFlags } from "./Aurora";
import { chooseSpeechVoice, readPreferences, savePreferences } from "./zouzousPreferences";

const LANGUAGES = [
  ["French", "FR", "fr-FR"], ["German", "DE", "de-DE"], ["English", "EN", "en-US"],
  ["Russian", "RU", "ru-RU"], ["Korean", "KO", "ko-KR"], ["Japanese", "JA", "ja-JP"],
  ["Chinese", "ZH", "zh-CN"], ["Swedish", "SV", "sv-SE"], ["Spanish", "ES", "es-ES"]
] as const;

type Phase = "idle" | "starting" | "listening" | "translating" | "speaking";
type Entry = { id: number; original: string; translated: string; from: string; to: string; locale: string };
type Session = { close: () => void; finish: (after?: () => void) => void };

const targetCode = (code: string) => code === "EN" ? "EN-US" : code === "ZH" ? "ZH-HANS" : code;

// Chromium/WebKit may drop an utterance that has no live JS reference.
let retainedUtterance: SpeechSynthesisUtterance | null = null;
let cancelCurrentPlayback: (() => void) | null = null;

function playVoice(text: string, locale: string, signal?: AbortSignal, onStart?: () => void, preferredVoice?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!("speechSynthesis" in window)) return reject(new Error("Speech playback is unavailable on this device."));
    if (signal?.aborted) return reject(new Error("Playback stopped."));
    const synth = window.speechSynthesis;
    // Stop only a previous playback; avoid cancelling an idle synthesizer just
    // before speak(), which can leave some browser implementations silent.
    cancelCurrentPlayback?.();
    if (synth.speaking || synth.pending) synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = locale;
    utterance.volume = 1;
    utterance.rate = 1;
    const voice = chooseSpeechVoice(synth.getVoices(), locale, preferredVoice);
    if (voice) utterance.voice = voice;
    retainedUtterance = utterance;
    let started = false;
    let settled = false;
    let startTimer: number | undefined;
    let endTimer: number | undefined;

    function finish(error?: Error) {
      if (settled) return;
      settled = true;
      window.clearTimeout(startTimer);
      window.clearTimeout(endTimer);
      signal?.removeEventListener("abort", abort);
      utterance.onstart = null;
      utterance.onend = null;
      utterance.onerror = null;
      if (retainedUtterance === utterance) {
        retainedUtterance = null;
        cancelCurrentPlayback = null;
      }
      if (error) reject(error); else resolve();
    }
    function abort() {
      finish(new Error("Playback stopped."));
      synth.cancel();
    }
    cancelCurrentPlayback = abort;
    signal?.addEventListener("abort", abort, { once: true });
    utterance.onstart = () => {
      started = true;
      window.clearTimeout(startTimer);
      onStart?.();
    };
    utterance.onend = () => finish(started ? undefined : new Error("The browser ended playback without starting audio. Try another voice."));
    utterance.onerror = event => finish(new Error("Voice playback failed (" + event.error + "). Try another installed voice or check browser audio."));
    // A missing onstart must be visible promptly rather than an apparent dead button.
    startTimer = window.setTimeout(() => {
      finish(new Error("Voice did not start. Try another installed voice, check browser audio and macOS sound output, then retry."));
      synth.cancel();
    }, 5500);
    endTimer = window.setTimeout(() => {
      finish(new Error("Voice playback timed out. Try again."));
      synth.cancel();
    }, 60000);
    try {
      synth.resume();
      synth.speak(utterance);
    } catch {
      finish(new Error("Unable to start voice playback. Check browser audio and try again."));
    }
  });
}

const VOICE_TEST: Record<string, string> = {
  French: "Bonjour, ceci est un test de la voix.",
  German: "Guten Tag, dies ist ein Sprachtest.",
  English: "Hello, this is a voice test.",
  Russian: "Здравствуйте, это проверка голоса.",
  Korean: "안녕하세요. 음성 테스트입니다.",
  Japanese: "こんにちは。音声テストです。",
  Chinese: "你好，这是语音测试。",
  Swedish: "Hej, det här är ett rösttest.",
  Spanish: "Hola, esta es una prueba de voz."
};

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
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voicePreferences, setVoicePreferences] = useState<Record<string, string>>({});
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [audioStatus, setAudioStatus] = useState("");
  const [replaying, setReplaying] = useState<number | null>(null);
  const [lastAudioEntry, setLastAudioEntry] = useState<number | null>(null);
  const replayController = useRef<AbortController | null>(null);
  const session = useRef<Session | null>(null);
  const nextId = useRef(0);

  useEffect(() => {
    const saved = readPreferences();
    setSource(saved.liveSource);
    setTarget(saved.liveTarget);
    setVoice(saved.liveVoice);
    setVoicePreferences(saved.voices);
    setPreferencesReady(true);
  }, []);

  useEffect(() => {
    if (preferencesReady) savePreferences({ liveSource: source, liveTarget: target, liveVoice: voice, voices: voicePreferences });
  }, [preferencesReady, source, target, voice, voicePreferences]);

  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    const update = () => setAvailableVoices(synth.getVoices());
    update();
    synth.addEventListener("voiceschanged", update);
    return () => synth.removeEventListener("voiceschanged", update);
  }, []);

  function stop() {
    replayController.current?.abort();
    replayController.current = null;
    setReplaying(null);
    session.current?.close();
    session.current = null;
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    setActive(false);
    setFinishing(false);
    setPhase("idle");
  }

  useEffect(() => () => {
    replayController.current?.abort();
    replayController.current = null;
    session.current?.close();
    session.current = null;
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, []);

  function start(retryText?: string) {
    stop();
    setError("");
    setAudioStatus("");
    setLastAudioEntry(null);
    if (!preferencesReady) return;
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
    let autoVoice = voice;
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
      if (!current() || !shouldListen || (autoVoice && processing)) return;
      window.clearTimeout(restartTimer);
      restartTimer = window.setTimeout(() => {
        if (current() && shouldListen && !recognizer && !(autoVoice && processing)) beginRecognition();
      }, 450);
    }

    async function drain() {
      if (processing || !current()) return;
      processing = true;
      if (autoVoice) releaseRecognizer(); // Do not transcribe our own synthesized voice.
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
          if (autoVoice) {
            setPhase("speaking");
            setAudioStatus("Starting translated voice…");
            try {
              await playVoice(translated, to[2], controller.signal, () => { if (current()) setAudioStatus("Playing translated voice…"); }, voicePreferences[to[2]]);
              if (current()) setAudioStatus("Voice playback completed.");
            } catch (cause) {
              if (!current()) return;
              // Preserve completed translations even when the local audio engine fails.
              setAudioStatus((cause instanceof Error ? cause.message : "Voice playback failed.") + " Automatic voice paused for this session; your saved choice is unchanged.");
              autoVoice = false;
            }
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

  function replay(text: string, locale: string, id: number) {
    if (active) return;
    if (replaying === id) {
      replayController.current?.abort();
      replayController.current = null;
      setReplaying(null);
      setAudioStatus("Playback stopped.");
      return;
    }
    replayController.current?.abort();
    const controller = new AbortController();
    replayController.current = controller;
    setReplaying(id);
    setLastAudioEntry(id);
    setAudioStatus("Starting voice…");
    void playVoice(text, locale, controller.signal, () => {
      if (replayController.current === controller) setAudioStatus("Playing voice…");
    }, voicePreferences[locale]).then(() => {
      if (replayController.current === controller) setAudioStatus("Playback completed. If you heard nothing, check your device’s volume and output.");
    }).catch(cause => {
      if (replayController.current === controller) setAudioStatus(cause instanceof Error ? cause.message : "Voice playback failed.");
    }).finally(() => {
      if (replayController.current === controller) { replayController.current = null; setReplaying(null); }
    });
  }

  const targetLocale = (LANGUAGES.find(lang => lang[0] === target) ?? LANGUAGES[1])[2];
  const targetVoices = availableVoices.filter(v => v.lang.toLowerCase().replace(/_/g, "-").split("-")[0] === targetLocale.toLowerCase().split("-")[0]);
  const savedVoice = voicePreferences[targetLocale] ?? "";
  const voiceAvailable = targetVoices.some(v => v.voiceURI === savedVoice);

  function resetPhrase() {
    setHeard("");
    setLatest(null);
    setError("");
  }
  const status = { idle: "Microphone is off", starting: "Starting microphone…", listening: "Listening for speech…", translating: "Translating…", speaking: "Playing translation · microphone paused" }[phase];

  const currentStatus = finishing ? (phase === "speaking" ? "Finishing spoken translation · microphone off" : "Finishing captured phrase…") : replaying !== null ? "Playing voice · microphone off" : status;
  return (
    <section className="aurora-panel aurora-live" aria-label="Communicator live listening">
      <AuroraHeading title="Live listening" subtitle="Follow the conversation, in your language." status={currentStatus} active={active || replaying !== null} />
      <AuroraPair swap={swap} disabled={finishing}>
        <select aria-label="Spoken language" id="live-source" value={source} disabled={active} onChange={event => { setSource(event.target.value); resetPhrase(); }}>{LANGUAGES.map(lang => <option key={lang[1]} value={lang[0]}>{auroraFlags[lang[0]]} {lang[0]}</option>)}</select>
        <select aria-label="Translate into" id="live-target" value={target} disabled={active} onChange={event => { setTarget(event.target.value); resetPhrase(); }}>{LANGUAGES.map(lang => <option key={lang[1]} value={lang[0]}>{auroraFlags[lang[0]]} {lang[0]}</option>)}</select>
      </AuroraPair>
      <AuroraOrb phase={replaying !== null ? "speaking" : finishing ? "finishing" : phase} />
      <AuroraCaption target={target + " translation"} source={source + " original"} translation={latest?.translated ?? ""} original={heard} waiting={active && heard ? "Translation in progress…" : heard ? "No translation yet. Retry captured phrase." : "Translation appears here…"} />
      <div className="aurora-actions">
        <button className="primary-btn" disabled={!preferencesReady || finishing || (!active && source === target)} onClick={() => active ? session.current?.finish() : start()}>{finishing ? "Finishing…" : active ? "■ Stop listening" : "🎧 Start listening"}</button>
        {latest && <button className="secondary-btn" disabled={active} onClick={() => replay(latest.translated, latest.locale, latest.id)}>{replaying === latest.id ? "■ Stop audio" : "🔊 Replay"}</button>}
        <button className="secondary-btn" onClick={() => { stop(); setHistory([]); setAudioStatus(""); setLastAudioEntry(null); resetPhrase(); }}>Clear</button>
        {!active && heard && !latest && source !== target && <button className="secondary-btn" onClick={() => start(heard)}>↻ Translate captured phrase</button>}
      </div>
      {error && <p role="alert" className="aurora-error">{error}</p>}
      {audioStatus && <p role="status" className="aurora-audio-status">{audioStatus}</p>}
      <AuroraFoot voice={voice ? "🎧 Voice + captions" : "Captions only"} />
      <details className="aurora-settings">
        <summary>Voice settings</summary>
        <label className="aurora-check"><input type="checkbox" checked={voice} disabled={active} onChange={event => setVoice(event.target.checked)} /> Read translations aloud</label>
        <div className="grid-2 form-top-gap">
          <div><label htmlFor="live-voice">Voice for {target}</label><select id="live-voice" value={voiceAvailable ? savedVoice : ""} disabled={active || replaying !== null} onChange={event => setVoicePreferences(values => ({ ...values, [targetLocale]: event.target.value }))}><option value="">Automatic · prefer device voice</option>{targetVoices.map((v, index) => <option key={v.voiceURI + index} value={v.voiceURI}>{v.name}{v.localService ? " · device" : ""}</option>)}</select>{savedVoice && availableVoices.length > 0 && !voiceAvailable && <p className="section-note">Saved voice unavailable on this browser. Using automatic voice selection.</p>}</div>
          <div className="actions"><button className="secondary-btn" disabled={active} onClick={() => replay(VOICE_TEST[target] ?? VOICE_TEST.English, targetLocale, -1)}>{replaying === -1 ? "■ Stop test" : "🔊 Test voice"}</button></div>
        </div>
        <p className="section-note">For voice mode, wait until the spoken translation finishes before continuing. Stop or swap direction anytime; captured phrases will finish translating. For uninterrupted captions, switch voice off before starting.</p>
      </details>
      <p className="aurora-privacy">Speech services may process audio externally. Completed phrases are translated; overlapping speech is not supported. Captions are temporary.</p>
      {history.length > 0 && <div className="aurora-history">
        <h3>Session history <span>· last 40 phrases</span></h3>
        <div className="aurora-history-list">
          {[...history].reverse().map(entry => <div className="aurora-history-entry" key={entry.id}>
            <small>{entry.from} → {entry.to}</small>
            <p>{entry.original}</p><p><strong>{entry.translated}</strong></p>
            <button className="secondary-btn" disabled={active} onClick={() => replay(entry.translated, entry.locale, entry.id)}>{replaying === entry.id ? "■ Stop audio" : "🔊 Replay"}</button>
            {lastAudioEntry === entry.id && audioStatus && <p role="status">{audioStatus}</p>}
          </div>)}
        </div>
      </div>}
    </section>
  );
}
