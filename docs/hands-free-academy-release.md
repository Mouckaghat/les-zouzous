# Action 021 — Hands-free Language Academy
23 December 2026

## Purpose
Add an optional hands-free session in Academy while keeping Ask & translate, Vocabulary and Practice available. Reuse the approved Aurora state ring rather than redesign other products. No new cloud provider, dependency, credential, database migration or subscription.

## Use
1. Academy → Hands-free → Ask & learn. Choose a spoken question language and study language. Enter the existing private Voice access code if translating.
2. Start voice session. Ask a translation question (e.g. “How do you say rendez-vous in Japanese?”), or recall a saved word (“Do you remember what Attiéké means?”). The answer plays automatically in the appropriate language, followed by another microphone turn. “Repeat answer” plays the previous response without another translation request. “Stop session” ends the session; French/German commands also work.
3. Spoken teaching opens an editable vocabulary draft; no automatic save.
4. Pronunciation practice: choose a study language with saved vocabulary. Due words come first. Hear a model word, repeat it, compare the recognized text, and say or choose “I knew it”, “Again”, “Skip” or “Stop session”. The recognition compares orthography (ignoring spaces/punctuation/case), not accent or phonetic accuracy. Only explicit self-ratings change spaced-practice scheduling; skipped words remain unchanged. French/German/English review commands are supported; other question languages use English for coaching/commands in practice.
5. Stop explicitly or leave the tab. The session expires after 10 minutes or 30 turns; two silent recognition turns pause it. Repeated speech recognition and browser text-to-speech depend on browser support, permissions and installed/available voices. Browser voice preferences are reused; no new speech API. No wake-word listener or background capture. Captions remain in session apart from explicit vocabulary or practice saves.

## Technical boundaries
Recognition is sequential and waits for its end event before playback. A microphone release timeout pauses the session; output playback and a brief echo guard complete before reopening capture. Abort signals stop session work and prevent late network results from triggering playback or a new listen. Switching Academy tabs/unmounting, hiding the page and reaching the time/turn limit abort active work. Existing memory version checks prevent stale review writes. Explicitly rated words may finish saving if their request was already dispatched when stopped. DeepL still receives only text for translation; browser speech processing may be external. No automatic storage of conversation transcripts/audio.

## Verification
Automated controller tests simulate capture and playback, translation and memory recall, repeat without duplicate request, teaching handoff, review scoring boundaries, silence/turn limits, failure and cancellation, language and command selection, and existing functionality. Physical browser microphone/voice quality and permission behavior require acceptance on the user's devices.
