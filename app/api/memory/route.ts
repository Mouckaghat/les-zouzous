import {NextRequest} from "next/server";
import {voiceJson,authorizeVoice} from "../../../lib/voiceAccess";
import {memoryAction,MEMORY_COOKIE} from "../../../lib/memoryService";
import {memoryStore,memoryStorageConfigured} from "../../../lib/memoryStorage";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=30;
export function GET(){return voiceJson({configured:memoryStorageConfigured()});}
export async function POST(req:NextRequest){
  try{
    const origin=req.headers.get("origin");
    if(origin&&new URL(origin).host!==req.headers.get("host"))return voiceJson({error:"Invalid request origin."},403);
    if(Number(req.headers.get("content-length"))>1100000)return voiceJson({error:"Notebook request too large."},413);
    const raw=await req.text();if(Buffer.byteLength(raw,"utf8")>1100000)return voiceJson({error:"Notebook request too large."},413);
    const body=JSON.parse(raw);
    if(body?.action==="disconnect"){
      const r=voiceJson({connected:false});r.cookies.set(MEMORY_COOKIE,"",{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"strict",path:"/api/memory",maxAge:0});return r;
    }
    if(!memoryStorageConfigured())return voiceJson({error:"Cloud memory is not configured yet."},503);
    let authorized=false;
    if(body?.action==="create"){const denied=authorizeVoice(req,body.accessCode);if(denied)return denied;authorized=true;}
    const result=await memoryAction(body,req.cookies.get(MEMORY_COOKIE)?.value,memoryStore(),authorized);
    const r=voiceJson(result.body,result.status);
    if(result.session!==undefined)r.cookies.set(MEMORY_COOKIE,result.session??"",{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"strict",path:"/api/memory",maxAge:result.session?30*86400:0});
    return r;
  }catch{return voiceJson({error:"Cloud memory unavailable. Your saved notebook has not been intentionally changed; refresh and try again."},503);}
}
