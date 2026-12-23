import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

const noStore = { "Cache-Control": "no-store" };
export const voiceJson = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });
export function voiceConfigured() {
  return Boolean(process.env.DEEPL_VOICE_API_KEY && (process.env.LES_ZOUZOUS_VOICE_ACCESS_CODE?.length ?? 0) >= 12);
}
export function authorizeVoice(req: NextRequest, supplied: unknown): NextResponse | null {
  if (!voiceConfigured()) return voiceJson({ error: "Voice pilot is not configured yet. Contact the Les Zouzous owner." }, 503);
  const origin = req.headers.get("origin");
  if (origin) {
    try { if (new URL(origin).host !== req.headers.get("host")) return voiceJson({ error: "Invalid request origin." }, 403); }
    catch { return voiceJson({ error: "Invalid request origin." }, 403); }
  }
  const code = process.env.LES_ZOUZOUS_VOICE_ACCESS_CODE!;
  if (typeof supplied !== "string" || supplied.length > 256) return voiceJson({ error: "Enter your private Voice access code." }, 401);
  const digest = (v: string) => createHash("sha256").update(v).digest();
  if (!timingSafeEqual(digest(code), digest(supplied))) return voiceJson({ error: "Incorrect Voice access code." }, 401);
  return null;
}
export async function deeplVoiceUsage() {
  return fetch("https://api.deepl.com/v2/usage", { method: "GET", cache: "no-store", signal: AbortSignal.timeout(15000), headers: { Authorization: `DeepL-Auth-Key ${process.env.DEEPL_VOICE_API_KEY!}` } });
}
export async function deeplVoiceFetch(path: string, body: unknown) {
  return fetch(`https://api.deepl.com${path}`, {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(15000),
    headers: { Authorization: `DeepL-Auth-Key ${process.env.DEEPL_VOICE_API_KEY!}`, "Content-Type": "application/json", "X-DeepL-Reporting-Tag": "Les-Zouzous-Voice" },
    body: JSON.stringify(body),
  });
}
export async function deeplVoiceReconnect(token: string) {
  const url = new URL("https://api.deepl.com/v3/voice/realtime");
  url.searchParams.set("token", token);
  return fetch(url, { method: "GET", cache: "no-store", signal: AbortSignal.timeout(12000),
    headers: { Authorization: `DeepL-Auth-Key ${process.env.DEEPL_VOICE_API_KEY!}` } });
}
export function upstreamError(status: number) {
  const error = status === 401 || status === 403 ? "DeepL rejected the Voice request. Check API key entitlement and requested mode." : status === 456 ? "DeepL usage limit reached. Contact the owner." : status === 429 ? "DeepL is busy or rate limited. Try again shortly." : "DeepL Voice request failed. Try again later.";
  return voiceJson({ error }, status >= 400 && status < 500 ? status : 502);
}
