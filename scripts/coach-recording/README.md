# Coach recordings for the keyless copy

The keyless copy (`VITE_COACH_MODE=recorded`) has no Gemini key and calls no model. Its coach panel replays answers recorded once from Gemini Live, with the words and the screen actions keyed to the audio clock.

How the 24 answers in `client/public/coach/` were made, on 5 December 2026:

1. `recordCoach.mts` put each stage's three starter questions to Gemini Live (`gemini-4-live`, voice Aoede), three takes each. It uses this build's own server config (`buildLiveConnectConfig`: system instruction, the 12 tools, audio only, transcription on), the same context message the client sends, and the same tool replies `executeToolCall` returns. The key is read only through `server/src/env.ts` and never printed.

   ```
   npx tsx recordCoach.mts --dry
   npx tsx recordCoach.mts --takes 3 --concurrency 3
   ```

2. Each take was read and heard side by side, and one take per question was picked. Takes were passed over for wrong physics, giving the answer away, reading a tool name aloud, repeating a sentence, or LaTeX in the speech.

3. `buildMoments.mjs` turned the picked takes into `client/public/coach/<id>.m4a` and `moments.json`. Gemini's words are changed only in punctuation (a missing space after a full stop, and dashes).

   ```
   MIM_RAW=out MIM_REVIEW=review node buildMoments.mjs picks.json
   ```

`record_assessment_signal` calls and calls the app refused (its stay-on-stage rule) are not replayed.
