import { NextRequest } from "next/server";
import { authorizeVoice, deeplVoiceUsage, upstreamError, voiceJson } from "../../../../lib/voiceAccess";
import { parseVoiceUsage } from "../../../../lib/voiceUsage";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(req: NextRequest) {
  try {
    const body = await req.json(); const denied=authorizeVoice(req,body?.accessCode); if(denied) return denied;
    const response=await deeplVoiceUsage(); if(!response.ok) return upstreamError(response.status);
    return voiceJson(parseVoiceUsage(await response.json()));
  } catch { return voiceJson({error:"Unable to retrieve DeepL usage right now."},502); }
}
