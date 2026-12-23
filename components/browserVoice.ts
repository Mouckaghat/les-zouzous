import { chooseSpeechVoice, readPreferences } from "./zouzousPreferences";
import { VOICE_LANGUAGES, type VoiceLanguage } from "../lib/voiceLanguages";

// Chromium and WebKit can garbage-collect an utterance that has no external
// reference. Retain the active utterance and allow a new request to stop it.
let retainedUtterance: SpeechSynthesisUtterance | null = null;
let cancelCurrentPlayback: (() => void) | null = null;
export function playBrowserVoice(text: string, lang: VoiceLanguage, signal: AbortSignal, rate=1): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error("Playback stopped."));
    if (!("speechSynthesis" in window)) return reject(new Error("Browser voice unavailable. Captions are still available."));
    const synth = window.speechSynthesis;
    cancelCurrentPlayback?.();
    if (synth.speaking || synth.pending) synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = VOICE_LANGUAGES[lang].locale;
    u.rate = Math.max(0.5,Math.min(2,rate));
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
      if (retainedUtterance === u) { retainedUtterance = null; cancelCurrentPlayback = null; }
      if (error) reject(error); else resolve();
    }
    function cancel() { done(new Error("Playback stopped.")); synth.cancel(); }
    signal.addEventListener("abort", cancel, {once:true});
    retainedUtterance = u; cancelCurrentPlayback = cancel;
    u.onstart = () => clearTimeout(startTimer);
    u.onend = () => done();
    u.onerror = e => done(new Error(`Voice playback failed (${e.error}).`));
    startTimer = window.setTimeout(() => { done(new Error("Browser voice did not start. Try captions only or check audio output.")); synth.cancel(); }, 6000);
    endTimer = window.setTimeout(() => { done(new Error("Voice playback timed out.")); synth.cancel(); }, 60000);
    try { synth.resume(); synth.speak(u); } catch { done(new Error("Browser voice unavailable.")); }
  });
}

