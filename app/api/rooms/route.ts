import {NextRequest} from "next/server";
import {authorizeVoice,voiceConfigured,voiceJson,deeplVoiceFetch} from "../../../lib/voiceAccess";
import {roomsConfigured,roomStore} from "../../../lib/roomStorage";
import {roomAction,inspectInvitation} from "../../../lib/roomService";
import {VOICE_LANGUAGES} from "../../../lib/voiceLanguages";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=30;
export function GET(){return voiceJson({configured:roomsConfigured()&&voiceConfigured()});}
export async function POST(req:NextRequest){
  if(!roomsConfigured()||!voiceConfigured())return voiceJson({error:"Shared rooms aren't configured yet. Contact the owner."},503);
  try {
    const origin=req.headers.get("origin");
    if(origin&&new URL(origin).host!==req.headers.get("host"))return voiceJson({error:"Invalid request origin."},403);
    if(Number(req.headers.get("content-length"))>16000)return voiceJson({error:"Request too large."},413);
    const raw=await req.text();if(raw.length>16000)return voiceJson({error:"Request too large."},413);
    const body=JSON.parse(raw);
    let authorized=false;
    if(body?.action==="create"){const denied=authorizeVoice(req,body?.accessCode);if(denied)return denied;authorized=true;}
    const store=roomStore();
    const result=body?.action==="inspect"?await inspectInvitation(body?.id,body?.invite,store):await roomAction(body,{store,translate:async(text,source,target)=>{
      const res=await deeplVoiceFetch("/v2/translate",{text:[text],source_lang:source.toUpperCase(),target_lang:VOICE_LANGUAGES[target].textTarget});
      if(!res.ok)throw new Error("Translation failed.");
      const result=await res.json(),translated=result?.translations?.[0]?.text;
      if(typeof translated!=="string"||!translated.trim())throw new Error("Translation failed.");
      return translated;
    }},authorized);
    return voiceJson(result.body,result.status);
  }catch{return voiceJson({error:"Shared room service unavailable. Try again shortly."},503);}
}
