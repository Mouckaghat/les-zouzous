import { makeSegmentDeduper } from "./interpreterSession";
import { normalizeVoiceLanguage, type VoiceLanguage } from "./voiceLanguages";

export type NinjaSource = "auto" | VoiceLanguage;
export type NinjaCaption = {
  id: number; source?: VoiceLanguage; target: VoiceLanguage; original: string;
  status: "pending" | "ready" | "same" | "unavailable"; translated?: string; reason?: string;
};
type Segment = { language?: string; text?: string; start_time?: number; end_time?: number };
export const NINJA_HISTORY_LIMIT = 120;
export const NINJA_QUEUE_LIMIT = 18;
export const NINJA_CONCURRENCY = 2;

export function captionFeed(source: NinjaSource, target: VoiceLanguage, nextId: () => number) {
  const fresh = makeSegmentDeduper();
  return (update: { concluded?: Segment[]; tentative?: Segment[] }) => {
    const rows: NinjaCaption[] = [];
    for (const segment of Array.isArray(update.concluded) ? update.concluded : []) {
      if (!segment || typeof segment.text !== "string" || !segment.text.trim() || !fresh(segment)) continue;
      const language = normalizeVoiceLanguage(segment.language) ?? (source === "auto" ? undefined : source);
      // Keep even unexpected long segments, splitting without breaking a Unicode code point.
      const chars = Array.from(segment.text.trim());
      let part = "";
      const append = () => {
        if (!part.trim()) return;
        rows.push({id:nextId(),source:language,target,original:part,status:!language?"unavailable":language===target?"same":"pending",...(!language?{reason:"Source language not identified. Select a fixed source in settings."}:{})});
        part="";
      };
      for (const c of chars) { if (part.length+c.length>3000) append(); part+=c; }
      append();
    }
    const tentative = Array.isArray(update.tentative) ? update.tentative.filter(s=>s && typeof s.text==="string") : [];
    const draft = tentative.map(s=>s.text).join(" ").replace(/\s+([,.!?;:])/g,"$1").trim();
    const draftLanguage = normalizeVoiceLanguage(tentative[tentative.length-1]?.language) ?? (source==="auto"?undefined:source);
    return {rows,draft,draftLanguage};
  };
}

export function microphoneLevel(frame: ArrayBuffer) {
  if (frame.byteLength < 2) return 0;
  const view = new DataView(frame);
  let sum = 0;
  for(let i=0;i+1<frame.byteLength;i+=2){const s=view.getInt16(i,true)/32768;sum+=s*s;}
  return Math.min(1,Math.sqrt(sum/Math.floor(frame.byteLength/2))*8);
}
export const replaceCaption = (rows:NinjaCaption[], id:number, patch:Partial<Pick<NinjaCaption,"status"|"translated"|"reason">>) =>
  rows.map(row=>row.id===id?{...row,...patch}:row);

// The setup checklist must be visible before the user tries to start listening.
export function ninjaStartBlocker(configured: boolean | null, code: string, consent: boolean): "checking" | "configuration" | "code" | "consent" | null {
  if (configured === null) return "checking";
  if (!configured) return "configuration";
  if (!code.trim()) return "code";
  if (!consent) return "consent";
  return null;
}
