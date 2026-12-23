# Stage handoff: #2804 (port T4 from triage #2800)

- PR: claude/port2804 (see PR body; closes #2804). Hand-port of upstream 72a9644f5 and efce99c81 (same patch as 3bf07ec45).
- Changed: `src/ts/translator/bergamotTranslator.ts` (typed `ModelFiles`, `files.config` gemm-precision for intgemm8 models), `src/ts/process/tts.ts` (`encodeURIComponent(jpText)` in the VOICEVOX audio_query URL, directFetch path).
- Tests (new): `src/ts/translator/bergamotRegistry.test.ts`, `src/ts/process/tts.voicevoxQuery.test.ts`. Red on the pre-fix base (2 fail), green after; existing `src/ts/process/tts*` and `src/ts/translator` tests pass (26 files, 282 tests).
- Evidence limits: the intgemm8 effect is inferred from library source only; no model download, no external requests.
- No `.bin`/`.rtb`/locale change. MC-15770 in `Agents/mc/port2804.md`.
- Owed rows: none.
