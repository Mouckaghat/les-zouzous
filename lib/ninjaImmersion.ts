import { makeSegmentDeduper } from "./interpreterSession";
import { normalizeVoiceLanguage, type VoiceLanguage } from "./voiceLanguages";
import type { NinjaSource } from "./ninjaCaptions";

export type CaptureProfile = "conversation" | "immersion";
export type ImmersionInput = "microphone" | "tab";
export type StreamSegment = {text?: string; language?: string; start_time?: number; end_time?: number};
export type StreamUpdate = {concluded?: StreamSegment[]; tentative?: StreamSegment[]; language?: string};
type TimedText = {id:string; text:string; lang?:VoiceLanguage; start?:number; end?:number; provisional:boolean; side:"source"|"target"};
export type ImmersionCue = {key:string; start?:number; end?:number; original:string; translation:string; sourceLanguages:VoiceLanguage[]; originalDraft:boolean; translationDraft:boolean; same:boolean};
const LIMIT=120;
const textOf=(parts:TimedText[])=>parts.map(p=>p.text).join(" ").replace(/\s+([,.!?;:。！？])/g,"$1").trim();
const time=(n:unknown):number|undefined=>typeof n==="number"&&Number.isFinite(n)&&n>=0?n:undefined;

export function microphoneConstraints(profile:CaptureProfile): MediaTrackConstraints {
  // Music and media can be distorted by voice-oriented suppression and echo processing.
  const conversation=profile==="conversation";
  return {channelCount:1,echoCancellation:conversation,noiseSuppression:conversation,autoGainControl:conversation};
}
export function audioOffset(ms:number|undefined) {
  if(ms===undefined)return "—";
  const sec=Math.floor(ms/1000);return `${Math.floor(sec/60)}:${String(sec%60).padStart(2,"0")}`;
}
export function estimatedStreamLag(sentSeconds:number, endMs:number|undefined) {
  return endMs===undefined||!Number.isFinite(sentSeconds)||endMs>sentSeconds*1000+250?undefined:Math.max(0,sentSeconds-endMs/1000);
}
export function immersionTimeline(source:NinjaSource,target:VoiceLanguage){
  const freshSource=makeSegmentDeduper(),freshTarget=makeSegmentDeduper();
  const finals:{source:TimedText[];target:TimedText[]}={source:[],target:[]}, drafts:{source:TimedText[];target:TimedText[]}={source:[],target:[]};
  let seq=0;
  function toText(s:StreamSegment,side:TimedText["side"],provisional:boolean,index:number):TimedText|undefined{
    if(!s||typeof s.text!=="string"||!s.text.trim())return;
    const start=time(s.start_time),end=time(s.end_time);
    const valid=start!==undefined&&end!==undefined&&end>=start;
    return {id:provisional?`draft-${side}-${index}`:`final-${side}-${++seq}`,text:s.text.trim(),lang:side==="target"?target:normalizeVoiceLanguage(s.language)??(source==="auto"?undefined:source),start:valid?start:undefined,end:valid?end:undefined,provisional,side};
  }
  function update(side:TimedText["side"],data:StreamUpdate){
    // Never label a translation from an unexpected language as the chosen language.
    if(side==="target"&&normalizeVoiceLanguage(data.language)!==target)return false;
    const fresh=side==="source"?freshSource:freshTarget;
    const oldDraft=drafts[side].map(x=>x.text).join(" ");
    let changed=false;
    for(const segment of Array.isArray(data.concluded)?data.concluded:[]){
      if(!segment||typeof segment.text!=="string"||!segment.text.trim()||!fresh(segment))continue;
      const item=toText(segment,side,false,0);if(item){finals[side].push(item);changed=true;}
    }
    finals[side]=finals[side].slice(-LIMIT);
    drafts[side]=(Array.isArray(data.tentative)?data.tentative:[]).slice(-LIMIT).map((s,i)=>toText(s,side,true,i)).filter((s):s is TimedText=>!!s);
    return changed||oldDraft!==drafts[side].map(x=>x.text).join(" ");
  }
  function cues():ImmersionCue[]{
    const segments=[...finals.source,...drafts.source,...finals.target,...drafts.target];
    const timed=segments.filter(s=>s.start!==undefined&&s.end!==undefined).sort((a,b)=>a.start!-b.start!||a.end!-b.end!||(a.side===b.side?0:a.side==="source"?-1:1));
    const groups:TimedText[][]=[];let end=-1;
    // Overlapping estimated source/target time spans form a cue. Adjacent spans
    // are not assumed to be translations of each other; no text is duplicated.
    for(const segment of timed){
      const group=groups[groups.length-1];
      if(group&&(end-segment.start!>Math.min(80,Math.max(0,(segment.end!-segment.start!)*.15))||(segment.start===end&&group[0].start===end))){
        group.push(segment);end=Math.max(end,segment.end!);
      }else{groups.push([segment]);end=segment.end!;}
    }
    // Untimed text is kept visible but cannot honestly be paired by time.
    for(const segment of segments.filter(s=>s.start===undefined))groups.push([segment]);
    return groups.slice(-LIMIT).map(group=>{
      const a=group.filter(s=>s.side==="source"),b=group.filter(s=>s.side==="target");
      return {key:a[0]?.id??b[0].id,start:group[0].start,end:group[0].start===undefined?undefined:Math.max(...group.map(s=>s.end!)),original:textOf(a),translation:textOf(b),sourceLanguages:[...new Set(a.flatMap(s=>s.lang?[s.lang]:[]))],originalDraft:a.some(s=>s.provisional),translationDraft:b.some(s=>s.provisional),same:!b.length&&a.length>0&&a.every(s=>s.lang===target)};
    });
  }
  function latestEnd(side:TimedText["side"]){
    const end=[...finals[side],...drafts[side]].flatMap(s=>s.end===undefined?[]:[s.end]);return end.length?Math.max(...end):undefined;
  }
  return {update,cues,latestEnd};
}

// Preserve the latest translated cue even if originals arrive several lines ahead.
export function focusedCues(cues:ImmersionCue[]):ImmersionCue[]{
  const last=cues.slice(-3);
  if(last.some(c=>c.translation||c.same))return last;
  const completed=cues.slice(0,-3).filter(c=>c.translation||c.same);const earlier=completed[completed.length-1];
  return earlier?[earlier,...last]:last;
}
