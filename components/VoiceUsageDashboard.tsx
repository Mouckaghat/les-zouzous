"use client";
import { useEffect, useRef, useState } from "react";
import { AuroraHeading } from "./Aurora";
import { gauge, type Metric, type Usage } from "../lib/voiceUsage";
const number = (n:number) => n.toLocaleString();
const amount=(n:number|null,minutes:boolean)=>n===null?"Not reported":minutes?`${number(n)} min (${(n/60).toFixed(1)} h)`:number(n);
function UsageGauge({title,metric,minutes=false}:{title:string;metric:Metric;minutes?:boolean}) {
  const g=gauge(metric);
  const color=g.level==="critical"?"#f47272":g.level==="warning"?"#f3be58":"#48c99d";
  return <div className="zouzous-metric"><div className="zouzous-metric-head"><strong>{title}</strong><span style={{color}}>{g.percent===null?"—":`${g.percent}%`}</span></div><div className="zouzous-amount">{amount(metric.count,minutes)}</div><p className="section-note">{metric.limit===null?"No finite limit reported by DeepL":`Reported limit: ${amount(metric.limit,minutes)}`}</p>
    <div className="zouzous-bar" role={g.percent===null?undefined:"progressbar"} aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={g.percent===null?undefined:Math.min(100,g.percent)}><div style={{width:g.percent===null?"0%":`${Math.min(100,g.percent)}%`,background:color}}/></div>
    <p className="section-note">{g.remaining===null?"Set or verify a cost/usage cap in the DeepL account.":`Remaining before reported limit: ${amount(g.remaining,minutes)}`}</p>
    {metric.keyCount!==undefined && metric.keyCount!==null && <p className="section-note">This API key: {number(metric.keyCount)} characters{metric.keyLimit!==null&&metric.keyLimit!==undefined?` / ${number(metric.keyLimit)} configured limit`:""}</p>}
  </div>;
}
export default function VoiceUsageDashboard({code,setCode}:{code:string;setCode:(v:string)=>void}) {
  const [usage,setUsage]=useState<Usage|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const ctrl=useRef<AbortController|null>(null);
  useEffect(()=>()=>ctrl.current?.abort(),[]);
  async function refresh(){
    if(!code.trim()||busy)return;ctrl.current?.abort();const c=new AbortController();ctrl.current=c;setBusy(true);setError("");
    try{const r=await fetch("/api/voice/usage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({accessCode:code}),cache:"no-store",signal:c.signal});const d=await r.json();if(!r.ok)throw Error(d.error||"Unable to fetch usage.");if(!c.signal.aborted)setUsage(d);}
    catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Usage unavailable.");}finally{if(!c.signal.aborted)setBusy(false);}
  }
  const format=(v:string|null)=>v?new Date(v).toLocaleDateString():"Not reported";
  return <section className="aurora-panel aurora-product aurora-usage" aria-label="Usage monitor"><AuroraHeading title="Usage" subtitle="Actual DeepL provider counters for your current billing period." status={busy?"Retrieving…":usage?"Usage retrieved":"Not loaded"} active={Boolean(usage)||busy}/><p className="section-note">Gauges compare account consumption with the limits returned by DeepL, not the included subscription allowance or an invoice. Usage can lag by a few minutes.</p>
    <div className="aurora-workspace-card usage-controls"><div><label htmlFor="usage-code">Private access code</label><input className="zouzous-input" type="password" id="usage-code" value={code} autoComplete="off" maxLength={256} disabled={busy} onChange={e=>{setCode(e.target.value);setUsage(null);setError("");}}/></div><div className="actions"><button className="primary-btn" disabled={busy||!code} onClick={refresh}>{busy?"Retrieving…":usage?"↻ Refresh usage":"Load actual usage"}</button><a className="secondary-btn" href="https://www.deepl.com/account" target="_blank" rel="noreferrer">Manage DeepL limits ↗</a></div></div>
    {error && <p className="aurora-error" role="alert">{error}</p>}
    {usage ? <><div className="zouzous-status-line"><span>Billing period: {format(usage.start)} – {format(usage.end)}</span><span>Retrieved {new Date(usage.fetchedAt).toLocaleTimeString()}</span></div><div className="zouzous-metric-grid"><UsageGauge title="Speech-to-speech" metric={usage.speechToSpeech} minutes/><UsageGauge title="Speech-to-text" metric={usage.speechToText} minutes/><UsageGauge title="Text translation" metric={usage.characters}/></div><p className="section-note">Usage is account-wide unless explicitly identified as this key. Missing counters or limits are displayed as unknown. This dashboard is informational; hard spending enforcement belongs in DeepL API Keys &amp; Limits.</p></>:<div className="aurora-empty-panel"><p>Enter your private access code and load actual usage to display the gauges.</p></div>}
    {usage&&<div className="zouzous-legend"><span><i style={{background:"#48c99d"}}/> Below 80%</span><span><i style={{background:"#f3be58"}}/> 80–94%</span><span><i style={{background:"#f47272"}}/> 95% or more</span></div>}
  </section>;
}
