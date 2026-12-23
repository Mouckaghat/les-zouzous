import { NextRequest } from "next/server";
import { authorizeVoice, deeplVoiceFetch, upstreamError, voiceJson } from "../../../../lib/voiceAccess";
export const runtime = "nodejs";
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const denied = authorizeVoice(req, body?.accessCode);
    if (denied) return denied;
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    const from = body?.source;
    if (!text || text.length > 3000 || (from !== "fr" && from !== "de")) return voiceJson({ error: "Invalid French/German phrase." }, 400);
    const response = await deeplVoiceFetch("/v2/translate", { text: [text], source_lang: from.toUpperCase(), target_lang: from === "fr" ? "DE" : "FR" });
    if (!response.ok) return upstreamError(response.status);
    const data = await response.json();
    const translated = data?.translations?.[0]?.text;
    if (typeof translated !== "string" || !translated.trim()) return voiceJson({ error: "DeepL returned no translation." }, 502);
    return voiceJson({ translated });
  } catch { return voiceJson({ error: "Voice translation failed." }, 502); }
}
