# Action 017 — Hands-Free Family Interpreter

Preserves the approved Aurora interface. Automatic mode still streams speech recognition to DeepL, translates finished phrases via DeepL text, then speaks in the opposite language using the selected browser voice. Direct DeepL speech-to-speech mode remains a fixed direction; Aure model/voice matching eligibility is unchanged.

## Changes
- Make a single mic serve two or three to six people sharing two selected spoken languages. Family Table chooses a longer echo tail (850 ms rather than 550 ms) and groups concluded text for up to 450 ms (pair mode 300 ms; previously both 650 ms). Device echo cancellation, noise suppression and automatic gain remain enabled. No speaker ID, remote rooms, simultaneous-speaking support, or noise-cancelling performance claim.
- Pair captions at completion. Incoming speech is separate from the last original/translation pair. Show observed time from final segment arrival to caption, not full microphone-to-voice latency.
- Select 15, 30 (default), 60 or 120 minutes. Check authenticated DeepL quota before minting a session. Known remaining speech allowance reduces the timer; exhausted speech or text quota blocks automatic mode. Unknown finite allowance is labeled; an unavailable quota check permits only the 15-minute option. Meter actual PCM audio seconds sent, including silent intervals; wall-clock and audio caps are enforced by the app client. The cap, delayed provider snapshot and shared access code are not a global/server-side spending guarantee. Configure actual limits in the DeepL account. No extra provider or subscription.
- Pause/stop sends end-of-input and releases microphone immediately; finish received phrases and playback where possible. Auto-pause after three minutes without recognised speech and no active translation/audio or reconnect. Resume explicitly starts a fresh quota-checked stream while preserving automatic-mode history; no background reactivation.
- Up to two reconnect attempts use DeepL's documented reconnect endpoint with a new one-use token for the same stream. Do not send or buffer disconnected audio. Show an interruption cue; repeat anything missed. Failed reconnection stops and releases microphone. Completed phrases are deduplicated by timestamp/text/language. No guarantee of gapless reconnection.
- Browser voice selection and playback-speed adjustment for both languages, with preview and persistent preferred voice settings. No voice matching without existing consent.

## Qualification
Run TypeScript, Next build and automated tests (including simulated authenticated upstream no-charge session, quota and reconnect). Real-device latency, pronunciation, echo/noise and 2–6-person acceptance remain field tests. No live billed audio used by automated checks.

Provider references: https://developers.deepl.com/docs/voice/voice-api-requirements , https://developers.deepl.com/api-reference/voice/reconnect-session , https://developers.deepl.com/api-reference/usage-and-quota/check-usage-and-limits , https://support.deepl.com/hc/en-us/articles/360020685720-Usage-count-and-billing-in-DeepL-API .
