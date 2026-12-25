# 026 — Ninja Immersion
## Scope
A distinct, silent listening profile under Communicator → Ninja. Conversation remains the default and keeps its existing streaming-original plus finalized-text-translation path. Immersion uses DeepL Voice's native source and target transcript updates, including tentative text, with estimated input-stream millisecond timestamps. It requests one text target and no synthesized audio; this draws on the speech-to-text allowance with provider-side native text translation, not separate text translation calls. Fixed source equal to target requests transcription only.
 
## Capture and display
- Mobile/desktop microphone media profile requests disabled echo cancellation, noise suppression, and automatic gain control; actual hardware/browser constraints vary. A supported desktop browser can instead share audio from a user-selected tab (browser permission, audio track required); no display video reaches the audio graph or DeepL. All tracks released on stop, cancellation, navigation, or disconnect.
- Select original audio language (automatic or fixed) and preferred reading language. Known source is recommended for recordings and songs.
- Native source and target segments are aligned into cues by overlapping estimated input-stream time spans. Independent nonoverlapping or untimed captions remain separate. Drafts are replaced, not duplicated. Same-language captions are not unnecessarily translated.
- Caption focus displays recent cues and keeps the latest earlier translated cue visible when new originals are ahead. History, size, actual audio level, and estimated stream-relative original/translation lag are available.
- Existing code/consent checks, idle timeout, bounded duration, usage preflight and reconnection limits remain. No audio, captions or code persisted. Browser tab input is not persisted.
 
## Acceptance
Use only audio you may play and stream. Test a spoken Swedish sample first, then your own playback of music or film. Verify original and target appear progressively, align by approximate time, and stop releases audio. Verify microphone on Android; tab audio on desktop Chrome/Edge with audio sharing enabled. Singing on instrumental background, exact timing, latency and auto-detection quality are not yet established. No lyric retrieval or preloaded lyrics, no song identification, no beat matching or vocal synthesis.
 
## References
- https://developers.deepl.com/api-reference/voice/request-session
- https://github.com/DeepL/openapi/blob/main/voice.asyncapi.yaml
- https://support.deepl.com/hc/en-us/articles/360020685720-Usage-count-and-billing-in-DeepL-API
- https://developer.mozilla.org/en-US/docs/Web/API/Screen_Capture_API/Using_Screen_Capture
