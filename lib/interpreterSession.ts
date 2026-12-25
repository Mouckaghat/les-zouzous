import type { Metric, Usage } from "./voiceUsage";

export const SESSION_MINUTES = [15, 30, 60, 120] as const;
export type SessionMinutes = typeof SESSION_MINUTES[number];
export type TableMode = "pair" | "family";
export const DEFAULT_SESSION_MINUTES: SessionMinutes = 30;
export const IDLE_LIMIT_MS = 3 * 60 * 1000;
export const MAX_RECONNECTS = 2;
export const PCM_BYTES_PER_SECOND = 16000 * 2;
export const MAX_QUEUED_PHRASES = 12;

export function sessionMinutes(value: unknown): SessionMinutes | null {
  return SESSION_MINUTES.includes(value as SessionMinutes) ? value as SessionMinutes : null;
}

export const turnTiming = (table: TableMode) => ({
  groupMs: table === "family" ? 450 : 300,
  echoMs: table === "family" ? 850 : 550,
});

export const phraseComplete = (text: string) => /[.!?…。！？؟।][”’"'»）)]*\s*$/.test(text);
export const pcmSeconds = (bytes: number) => Math.max(0, bytes) / PCM_BYTES_PER_SECOND;
export const idleDue = (now: number, lastSpeech: number, busy: boolean) => !busy && now - lastSpeech >= IDLE_LIMIT_MS;

function remaining(metric: Metric): number | null {
  const totals = metric.count !== null && metric.limit !== null ? Math.max(0, metric.limit - metric.count) : null;
  const key = metric.keyCount != null && metric.keyLimit != null ? Math.max(0, metric.keyLimit - metric.keyCount) : null;
  return totals === null ? key : key === null ? totals : Math.min(totals, key);
}

export function sessionBudget(usage: Usage | null, mode: "auto" | "direct" | "captions", minutes: SessionMinutes, requireTextTranslation = true) {
  if (!usage) {
    return minutes === 15
      ? { allowed: true, maxSeconds: 900, remainingMinutes: null, translationAvailable: true, warning: "Usage check unavailable. Limited to a 15-minute session; your DeepL account controls still apply." }
      : { allowed: false, maxSeconds: 0, remainingMinutes: null, translationAvailable: false, warning: "Usage check unavailable. Retry, or choose 15 minutes." };
  }
  const available = remaining(mode === "direct" ? usage.speechToSpeech : usage.speechToText);
  const translationAvailable = remaining(usage.characters) !== 0;
  if (mode === "auto" && requireTextTranslation && !translationAvailable) {
    return { allowed: false, maxSeconds: 0, remainingMinutes: available, translationAvailable, warning: "DeepL text translation limit reached; automatic interpreting is unavailable." };
  }
  if (available !== null && available < 1) {
    return { allowed: false, maxSeconds: 0, remainingMinutes: available, translationAvailable, warning: "DeepL speech usage limit reached. Check Usage and your DeepL account." };
  }
  const maxSeconds = available === null ? minutes * 60 : Math.min(minutes * 60, Math.floor(available * 60));
  return {
    allowed: maxSeconds > 0, maxSeconds, remainingMinutes: available, translationAvailable,
    warning: mode === "auto" && !requireTextTranslation && !translationAvailable ? "Text translation limit reached. Original speech captions remain available." : available === null ? "DeepL did not report a finite speech limit. Your selected session timer still applies." :
      maxSeconds < minutes * 60 ? "Session shortened to the remaining reported speech allowance." : "",
  };
}

type TimedSegment = { text?: string; language?: string; start_time?: number; end_time?: number };
export function makeSegmentDeduper(maxEntries = 1500) {
  const seen = new Set<string>();
  return (s: TimedSegment) => {
    if (!Number.isFinite(s.start_time) || !Number.isFinite(s.end_time)) return true;
    const key = JSON.stringify([s.start_time, s.end_time, s.language ?? "", s.text ?? ""]);
    if (seen.has(key)) return false;
    seen.add(key);
    if (seen.size > maxEntries) seen.delete(seen.values().next().value!);
    return true;
  };
}
