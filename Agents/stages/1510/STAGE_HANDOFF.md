# Stage handoff: #1510 composer autosize

## Completed
Branch `claude/1510-composer`: `src/ts/composerAutosize.ts` (+ test), `DefaultChatScreen.svelte` `updateInputSize`/`updateInputTranslateSize` call it. MC-9040 in `Agents/mc/1510-composer.md`.

## Verification
- Unit: `composerAutosize.test.ts` 7 tests; DefaultChatScreen, ChatScreen, ChatShell scan tests, localeParity, areaParts, StudioPresetAdvancedForm.provider, fieldRegistry all pass; svelte-check 0 errors.
- Synthetic Chrome harness (CDP, 30 rows in a flex column, 200 inserted characters, final height 200 px in both variants): handler-to-rAF p50 at 1x 0.5-0.6 ms (old) vs 0.2-0.3 ms (new); at 4x throttle p50 and p95 unchanged (6 vs 6 ms, 14 vs 14 ms). The harness does NOT reproduce the app's 4x p95 of 56-86 ms, so the F8 payoff is NOT confirmed.

## Owed
- pcA R2 4x rows on the app with the Heavy Bench fixture, and the Note 9 typing row (both Note 9s leased elsewhere). If 4x p95 stays above the soft 50 ms target, the next candidate is containment on the message list (see MC-9040).

## Gate 2
r1 REJECT (width change with no text change left a stale tall box): fixed by recording `clientWidth` with the sized text (MC-9040 behaviour unchanged otherwise). r2 APPROVE. Reports in the maintainer scratch folder `%TEMP%\risu-b715\1510\` (gate2.md, gate2-r2.md). The test count is 8.
