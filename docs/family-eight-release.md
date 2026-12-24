# Action 023 — Family Experience: eight seats

- Shared rooms now support eight participants total (one host and up to seven guests), in both fixed two-language and multilingual rooms. The server enforces the seat count atomically; a ninth participant is rejected and a departed guest's seat can be reused.
- Family Table in the single-device Interpreter is offered for three to eight people. It remains turn-taking interpreting between two selected languages, not eight simultaneous speakers or speaker identification.
- Multilingual rooms still translate once per distinct target language, not per recipient. Eight different languages can require seven translations per submitted phrase; eight people using only French and German need one translation per phrase.
- Existing limits (150 phrases, 20,000 weighted translation characters, 15/30/60-minute room duration) and access, privacy, expiry and consent remain unchanged. No new plan or database migration.
- Bounded optimistic retries accommodate eight-seat contention without weakening atomic reservation, deduplication or host permissions.
- Automated qualification: capacity, ninth rejection, seat reuse, concurrent join and send, per-language routing and cost limit. Physical single-device and eight-phone acceptance is still to be done.
