import { NextRequest } from "next/server";
import { authorizeVoice, deeplVoiceFetch, deeplVoiceReconnect, deeplVoiceUsage, upstreamError, voiceConfigured, voiceJson } from "../../../../lib/voiceAccess";
import { parseVoiceUsage } from "../../../../lib/voiceUsage";
import { sessionBudget, sessionMinutes } from "../../../../lib/interpreterSession";

import { isVoiceLanguage, VOICE_LANGUAGES } from "../../../../lib/voiceLanguages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET() { return voiceJson({ configured: voiceConfigured() }); }
async function sessionResponse(response: Response, extras: Record<string, unknown> = {}) {
  if (!response.ok) return upstreamError(response.status);
  const result = await response.json();
  if (typeof result.token !== "string" || typeof result.streaming_url !== "string") return voiceJson({ error: "Invalid DeepL session response." }, 502);
  const url = new URL(result.streaming_url);
  if (url.protocol !== "wss:" || !(url.hostname === "deepl.com" || url.hostname.endsWith(".deepl.com"))) return voiceJson({ error: "Unexpected DeepL streaming address." }, 502);
  return voiceJson({ streamingUrl: url.toString(), token: result.token, ...extras });
}
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const denied = authorizeVoice(req, body?.accessCode);
    if (denied) return denied;
    // Reconnect to the same provider stream using a fresh, one-use token.
    if (body?.reconnectToken !== undefined) {
      if (typeof body.reconnectToken !== "string" || !body.reconnectToken.trim() || body.reconnectToken.length > 8192) return voiceJson({ error: "Invalid reconnection token." }, 400);
      return await sessionResponse(await deeplVoiceReconnect(body.reconnectToken));
    }
    // Older cached clients use fr-de/de-fr; keep those valid during upgrades.
    const mode = body?.mode;
    if (!["auto", "direct", "fr-de", "de-fr", "ninja", "immersion"].includes(mode)) return voiceJson({ error: "Unsupported Voice mode." }, 400);
    const captionsOnly = mode === "ninja" || mode === "immersion";
    const source = mode === "fr-de" ? "fr" : mode === "de-fr" ? "de" : body.source ?? (captionsOnly ? "auto" : "fr");
    const targetCode = mode === "fr-de" ? "de" : mode === "de-fr" ? "fr" : body.target ?? (captionsOnly ? "fr" : "de");
    if (!isVoiceLanguage(targetCode) || (captionsOnly ? !(source === "auto" || isVoiceLanguage(source)) : (!isVoiceLanguage(source) || source === targetCode))) return voiceJson({ error: "Choose two different supported languages." }, 400);
    let extras: Record<string, unknown> = {};
    if (captionsOnly || body?.durationMinutes !== undefined) {
      const duration = sessionMinutes(body.durationMinutes);
      if (!duration) return voiceJson({ error: "Choose a session of 15, 30, 60 or 120 minutes." }, 400);
      let usage = null;
      try {
        const check = await deeplVoiceUsage();
        if (check.ok) usage = parseVoiceUsage(await check.json());
        else if (check.status === 456) return upstreamError(456);
      } catch { /* bounded fallback is available for 15 minutes only */ }
      const budget = sessionBudget(usage, mode === "immersion" ? "captions" : mode === "auto" || mode === "ninja" ? "auto" : "direct", duration, !captionsOnly);
      if (!budget.allowed) return voiceJson({ error: budget.warning }, usage ? 456 : 503);
      extras = { maxSeconds: budget.maxSeconds, remainingMinutes: budget.remainingMinutes, usageWarning: budget.warning, ...(mode === "ninja" ? { translationAvailable: budget.translationAvailable !== false } : {}) };
    }
    const target = VOICE_LANGUAGES[targetCode].voiceTarget;
    const params = captionsOnly ? {
      source_media_content_type: "audio/pcm;encoding=s16le;rate=16000",
      source_language_mode: source === "auto" ? "auto" : "fixed", ...(source === "auto" ? {} : { source_language: source }),
      ...(mode === "immersion" && source !== targetCode ? { target_languages: [target] } : {}), message_format: "json",
    } : mode === "auto" ? {
      source_media_content_type: "audio/pcm;encoding=s16le;rate=16000",
      source_language_mode: "auto", message_format: "json",
    } : {
      source_media_content_type: "audio/pcm;encoding=s16le;rate=16000", source_language_mode: "fixed", source_language: source,
      target_languages: [target], target_media_languages: [target], ...(body?.matchVoice === true ? { target_media_voice: "match" } : {}), target_media_content_type: "audio/pcm;encoding=s16le;rate=24000", message_format: "json",
    };
    return await sessionResponse(await deeplVoiceFetch("/v3/voice/realtime", params), extras);
  } catch { return voiceJson({ error: "Unable to create the DeepL Voice session." }, 502); }
}
