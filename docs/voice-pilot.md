# Action 010 — DeepL Voice family pilot

## Operation

- Keep `DEEPL_API_KEY` and the existing Translator, Conversation and Live Listening routes unchanged.
- Store the paid API key in Vercel as `DEEPL_VOICE_API_KEY` and set `LES_ZOUZOUS_VOICE_ACCESS_CODE` to a strong random passphrase (at least 12 characters). Neither is bundled in the browser. Configure the paid DeepL key's usage limits in the DeepL dashboard before inviting family; verify the plan's included minutes and overage policy. Environment variables require deployment/redeployment.
- Auto Interpreter mode uses DeepL's automatic streaming speech transcription; concluded French/German phrases are sent to DeepL text translation with the opposite target. The chosen saved browser speech-synthesis voice reads them if enabled. This is not automatic native speech-to-speech; translation may be delayed by upstream finalization, network, or queue.
- Direct DeepL modes use fixed `fr`→`de` or `de`→`fr`, streamed text and PCM translated audio. Optional speaker match requests `target_media_voice: match` after explicit participant consent; the actual returned model is displayed. The provider may fall back from Aure v2. Native speech has one target per session.
- Sessions are limited to 15 minutes in the normal client; this is not a server-enforced monetary spending cap. A valid session token is single-use and can be used directly against DeepL. Use the provider-level key limits for cost protection. Access code only stays in memory. Access code is required for each new session and paid text request; no saved conversation content. Mic frames are replaced with silence during translation playback to reduce feedback; speech during that period may be missed. Do not speak over translation. Only open a mic with consent.
- A disconnect produces a visible error; user can start a new session. Refreshing or switching mode stops a session; no automatic reconnection yet. Original and translated text are transient. Browser voices depend on the device.

## Verification matrix

| Check | Acceptance criterion | State |
|---|---|---|
| TypeScript and build | No errors | Local checked; Vercel build and deploy verify separately |
| PCM encoder | 16/44.1/48kHz input -> 16kHz 16-bit mono, 100ms packets | Offline checked |
| Authentication | Key stays server-side; missing config fails closed; wrong access code receives 401 | Local negative tests required |
| DeepL entitlement | Authorised streaming session opens | Pending owner access code / production testing |
| Auto FR↔DE | 20 alternating turns correctly routed, no manual swap | Pending live test |
| Voice output | Audible and correct target; test browser and direct DeepL | Pending live test |
| Latency | Record phrase-end to captions and speech; median text target <=3s | Pending measurement |
| Consent, interruption | No capture after cancel/leave; microphone paused during output | Pending device test |
| Stability | 10 min alternating dialogue, then longer and six-person tests | Pending; client cap 15 min until qualified |
| Budget | DeepL provider key limits verified and usage reviewed | Pending owner verification |

API references: https://developers.deepl.com/api-reference/voice/request-session and https://developers.deepl.com/api-reference/voice/websocket-streaming ; https://developers.deepl.com/docs/voice/voice-api-requirements .
