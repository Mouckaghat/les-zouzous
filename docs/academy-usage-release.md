# Actions 011–014 — Usage, multilingual interpreter, Academy and vocabulary

## User experience
- **Usage**: authenticated, manually refreshed DeepL `/v2/usage` with account counts and provider-reported limits for characters, speech-to-text and speech-to-speech. Account usage can take minutes to update; a missing/sentinel limit is displayed as unknown, not an invented included allowance. Account metrics can be seen by anyone holding the shared Voice access code. This is monitoring, not a hard cost cap. Configure the DeepL account's real cost/usage controls before widening access.
- **Communicator → Auto Interpreter**: languages A/B can be selected and swapped. Default FR/DE retained. Supported pairs use FR, DE, EN, SV, RU, JA, KO, ES, ZH (simplified), IT. Automatic mode streams transcription with DeepL auto-identification, filters final segments to the selected pair, translates concluded phrases in the opposite direction and plays browser TTS if enabled. Direct mode fixes the source and requests translated audio in one target. Aure v2 model family is returned by DeepL (where eligible, including optional voice matching). Existing live listening and Translator additionally offer Spanish.
- **Academy**: type or dictate a question (browser recognition requires permission), select the source and study languages, use protected DeepL text translation and listen with adjustable browser voice speed. Recognizes simple “How do you say … in Japanese?” / “What does … mean?” commands. No general AI-generated definitions or grammar tutor: a remembered explanation is exactly the user's saved content; otherwise the app asks the user to provide one. DeepL translations can be saved as vocabulary. No new paid providers.
- **Vocabulary**: explicitly save a word, exact spelling, explanation, language, example or note; edit, search, filter, delete, and recall by term. Device-local browser storage only, survives normal refresh but may be lost if browser data is cleared, and shared browser profiles share memory. Transfer by manual validated JSON export/import, merging without overwriting existing words. No implicit saving of conversation history. Practice is self-assessed and schedules review in 10 min (again) or 1/3/7/14/30 days (known). No cross-device cloud sync or pronunciation scoring yet.

## Qualification and status
| ID | Gate | Evidence / acceptance |
|---|---|---|
| 010 | FR/DE live audio | Still awaiting user qualification, no claim of live streaming pass |
| 011 | Correct usage | Mocked `/usage` counters and limits, no invented limits, wrong-code denial; confirm actual account values against DeepL |
| 012 | Language routing | Unit/mocked tests for JA→SV direct, RU↔ES automatic, FR→ZH-HANS, and legacy FR→DE mode; test real mic/audio for each pair |
| 013 | Study | Parser handles request and memory wording, test physical voice/translation/voice speed in browser |
| 014 | Vocabulary | Test serialization, duplicate merge, lookup and scheduling; confirm saved term after reload and manual cross-device backup import |
| Release | Build | `node --test tests/voice-pcm.test.cjs tests/academy-usage.test.cjs` and `npm run build`; internal Vercel preview then production smoke checks |

All paid routes still require the sensitive DeepL key and the private access code; no credentials stored in localStorage. The 15-minute pilot session cap is client-side only. Provider-level quota remains the authoritative cost control. Manual browser tests still necessary. No changes to the original free DeepL route or key.

References: https://developers.deepl.com/api-reference/usage-and-quota/check-usage-and-limits ; https://developers.deepl.com/docs/voice/supported-voice-languages ; https://developers.deepl.com/docs/voice/voice-api-requirements .
