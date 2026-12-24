# Stage handoff: luacap (#2845, stage S1 of #2843 part 3)

- Deliverable: PR from `claude/luacap`, base origin/main `cc5e346d6`. Tier 2 (in-memory Lua engine lifecycle; no persisted, `.bin` or `.rtb` change, no setting).
- Decisions, all in `Agents/mc/luacap.md`: MC-16070 (limit 10 s, amends MC-10440), MC-16071 (way back: "Run again" on the notice plus a timed retry of 5, 10, 20, 40, then 60 minutes; supersedes the duration of MC-10731, amends MC-10732, MC-10733 and MC-10445), MC-16072 (count hook cost on a Note 9, answers MC-10443 with synthetic loops), MC-16073 (scope cut: derived defaults and accepted limits). MC-16074 to MC-16079 unused.
- Mechanism: `LUA_CALL_BUDGET_MS` is 10000. The new pure module `src/ts/process/luaStops.ts` keeps, per exact script text, how often it was stopped and until when it stays off, on `performance.now()`, with no timer. `runScripted` asks it at the same places it asked the old set. A call that found the script off at entry stays skipped (otherwise a wait ending before its turn would let it run without a Lua factory). An engine whose own cap tripped is never reused; an untripped engine of the same text in another mode keeps its globals. Each recorded stop posts one action toast through the existing toast host.
- Changed files: `src/ts/process/luaTimeCap.ts`, `luaStops.ts` (new), `scriptings.ts`; tests `luaTimeCap.test.ts`, `luaStops.test.ts` (new), `scriptings.timeCap.test.ts`; `src/lang/en.ts` and the seven locales (4 keys); wiki `Changes-from-upstream.md`.
- Tests: reproducers red on the pre-fix source and green after; all mutants of the plan killed in scratch copies; localeParity 7 of 7; `pnpm check` 0 errors. `tests/triggerNestingLimit.test.ts` needs `--hookTimeout=90000` on the maintainer's laptop, with and without this change.
- PC live check (dev server plus the Node server, headless Chrome at 412 px, Korean UI, a real endless loop): `live-check.md`. A phone run was not needed: nothing in the notice is Android-specific.
- Gates: Gate 1 [EDITORIAL], Gate 2 round 1 [EDITORIAL] with 0 substantive findings. Its wording fixes, three test titles and two small test additions (P3 toast kind, S7) were applied after the review.
- Known limitations: listed in the PR body and MC-16073.
- Leftovers: none filed. #2848 (S4, Lua engines per mode) stays deferred.
- Next: lane A merges. #2843 part 3 then has only #2848 left.
