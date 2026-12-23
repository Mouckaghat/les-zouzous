export type Metric = { count: number | null; limit: number | null; keyCount?: number | null; keyLimit?: number | null };
export type Usage = { characters: Metric; speechToText: Metric; speechToSpeech: Metric; start: string | null; end: string | null; fetchedAt: string };
const count = (v: unknown): number | null => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
// DeepL documents 10^12 as its unlimited character sentinel. Apply the same
// conservative interpretation to huge minute quotas so they never look included.
const limit = (v: unknown): number | null => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v < 1e12 ? v : null;
const date = (v: unknown): string | null => typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;
export function parseVoiceUsage(raw: unknown, now = new Date()): Usage {
  const r = raw && typeof raw === "object" ? raw as Record<string,unknown> : {};
  return {
    characters: {count:count(r.character_count),limit:limit(r.character_limit),keyCount:count(r.api_key_character_count),keyLimit:limit(r.api_key_character_limit)},
    speechToText: {count:count(r.speech_to_text_minutes_count),limit:limit(r.speech_to_text_minutes_limit)},
    speechToSpeech: {count:count(r.speech_to_speech_minutes_count),limit:limit(r.speech_to_speech_minutes_limit)},
    start:date(r.start_time),end:date(r.end_time),fetchedAt:now.toISOString(),
  };
}
export function gauge(metric: Metric) {
  if (metric.count === null || metric.limit === null) return {percent:null,remaining:null,level:"unknown"} as const;
  const percent=metric.limit===0?100:Math.round(metric.count/metric.limit*100);
  return {percent,remaining:Math.max(0,metric.limit-metric.count),level:percent>=95?"critical":percent>=80?"warning":"normal"} as const;
}
