# Ninja — live bilingual captions (025)

- Communicator has a dedicated Ninja tab; other experiences stay unchanged.
- One reading language, automatic source detection by default; fixed source override in Listening settings.
- DeepL Voice streams original tentative speech. Confirmed segments appear in chronological order, with text translation attached independently; no synthesized speech or playback. Out-of-order translation responses never reorder the original.
- Measured PCM microphone signal, audio-sent counter, explicit connection and recognition states. A quiet meter is not a voice detector.
- Private access code, participant consent, 15-minute default session, 15–120-minute caps constrained by reported speech quota, idle pause after three minutes and at most two reconnects. Text quota exhaustion preserves source captions; bounded translation queue retains original text even when translation is unavailable.
- No audio or transcript persistence in Les Zouzous; only device preferences. Last 120 confirmed captions in memory. Stop releases microphone immediately, then drains final provider captions and queued text requests with deadlines.
- No subscription added, but DeepL speech-to-text and text translation usage apply. Simultaneously speaking voices and speaker identity are not supported.
- Acceptance: Android Chrome with four consenting people speaking German in turn; select French, start, confirm microphone signal and audio counter, verify original appears before French, read several consecutive lines without tapping, then stop and check the microphone indicator is off. Repeat with fixed German if auto-detection fails. Physical microphone, actual latency and overlapping speech performance remain to be tested by owner.

## 025 hotfix — mobile Start feedback
- Move code and participant consent above Start, with explicit unmet prerequisite; Start clicks now surface the blocker rather than silently doing nothing.
- Display capture, access/allowance and provider connection steps; bound initial setup to 45 seconds and show guidance when audio is sent but recognition has not started.
