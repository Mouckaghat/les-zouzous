import { NextRequest } from "next/server";
import { authorizeVoice, deeplVoiceFetch, upstreamError, voiceJson } from "../../../../lib/voiceAccess";
import { isVoiceLanguage, VOICE_LANGUAGES } from "../../../../lib/voiceLanguages";
export const runtime = "nodejs";
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const denied = authorizeVoice(req, body?.accessCode);
    if (denied) return denied;
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    const from = body?.source;
    const target = body?.target ?? (from === "fr" ? "de" : from === "de" ? "fr" : undefined);
    if (!text || text.length > 3000 || !isVoiceLanguage(from) || !isVoiceLanguage(target) || from === target) return voiceJson({ error: "Choose two different supported languages and enter a phrase (max 3000 characters)." }, 400);
    const response = await deeplVoiceFetch("/v2/translate", { text: [text], source_lang: from.toUpperCase(), target_lang: VOICE_LANGUAGES[target].textTarget });
    if (!response.ok) return upstreamError(response.status);
    const data = await response.json();
    const translated = data?.translations?.[0]?.text;
    if (typeof translated !== "string" || !translated.trim()) return voiceJson({ error: "DeepL returned no translation." }, 502);
    return voiceJson({ translated });
  } catch { return voiceJson({ error: "Voice translation failed." }, 502); }
}
