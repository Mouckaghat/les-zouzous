# Action 016 — Aurora Communicator visual harmonisation

User-approved 23 December 2026: preserve the Aurora concept rather than reinterpret it. The shared presentation has the compact logo and navigation, centered flag language selectors and circular swap, blue–mint ring with three concentric outlines and nine gradient bars, large translated caption, smaller original speech, and minimal matching controls. Text contrast is explicitly corrected from the preview. The waveform is an activity animation based on the existing session state, not a measured audio-level display.

- Live Listening: existing browser recognition, phrase translation, graceful stop/swap, retry, replay, history, preferred voice and caption-only controls retained. Voice settings are in a disclosure below the main view. No sample captions or simulated controls are shipped.
- Conversation: shared Aurora heading, pair selector and orb; most recent result is shown in the Aurora caption, with both existing typing, speech, photo stations and replay/log functions retained.
- Interpreter: shared Aurora heading, pair, orb and captions. Automatic/direct modes, access code, consent, optional voice likeness, duration limit, graceful stop/cancel and history are retained. Setup controls remain visible immediately below the primary view.
- Translator, Academy, Usage and Lili Visual keep their original feature screens. No changes to APIs, providers, credentials, cost controls or persisted preferences. The original build commit footer remains.

Qualification: TypeScript and production build; existing seven tests plus Aurora markup/control regression tests. Device microphone/voice, visual acceptance at different viewport sizes, and real DeepL streaming remain user acceptance checks.
