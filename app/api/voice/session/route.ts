import { NextRequest } from "next/server";
import { authorizeVoice, deeplVoiceFetch, upstreamError, voiceConfigured, voiceJson } from "../../../../lib/voiceAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET() { return voiceJson({ configured: voiceConfigured() }); }
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const denied = authorizeVoice(req, body?.accessCode);
    if (denied) return denied;
    const mode = body?.mode;
    if (mode !== "auto" && mode !== "fr-de" && mode !== "de-fr") return voiceJson({ error: "Unsupported Voice mode." }, 400);
    const source = mode === "fr-de" ? "fr" : "de";
    const target = source === "fr" ? "de" : "fr";
    const params = mode === "auto" ? {
      source_media_content_type: "audio/pcm;encoding=s16le;rate=16000",
      source_language_mode: "auto", message_format: "json",
    } : {
      source_media_content_type: "audio/pcm;encoding=s16le;rate=16000", source_language_mode: "fixed", source_language: source,
      target_languages: [target], target_media_languages: [target], ...(body?.matchVoice === true ? { target_media_voice: "match" } : {}), target_media_content_type: "audio/pcm;encoding=s16le;rate=24000", message_format: "json",
    };
    const response = await deeplVoiceFetch("/v3/voice/realtime", params);
    if (!response.ok) return upstreamError(response.status);
    const result = await response.json();
    if (typeof result.token !== "string" || typeof result.streaming_url !== "string") return voiceJson({ error: "Invalid DeepL session response." }, 502);
    const url = new URL(result.streaming_url);
    if (url.protocol !== "wss:" || !(url.hostname === "deepl.com" || url.hostname.endsWith(".deepl.com"))) return voiceJson({ error: "Unexpected DeepL streaming address." }, 502);
    return voiceJson({ streamingUrl: url.toString(), token: result.token });
  } catch { return voiceJson({ error: "Unable to create the DeepL Voice session." }, 502); }
}
