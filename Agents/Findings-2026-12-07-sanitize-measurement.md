# Findings 2026-12-07: `trimMarkdown` (DOMPurify) calls per source measured (#1467)

#1467 asked to remove a second sanitize from each chat row. Sizing showed the premise is wrong (MC-8660), so the ticket became a measure-only PR: a measure-build counter of `trimMarkdown` calls and time per source, run on the #1462 PC fixture. All numbers come from best-case hardware: Intel Core i9-13900KF, Windows 11 Pro 10.0.26300. Perf bars are soft (MC-7895). Confidence labels (TRACED, INFERRED, NOT investigated) are the evidence's own.

## Verdict

1. **The "sanitized twice per row" premise is wrong for ordinary rows (TRACED in source).** `ChatBody`'s `markParsing` calls `ParseMarkdown` in `'notrim'` mode, which returns before `trimMarkdown`. So `ChatBody`'s own `trimMarkdown` is the only sanitize an untranslated row or a legacy-translated row gets. The non-legacy translation path (`'pretranslate'`) is sanitized once before translation and again in `ChatBody`. That second pass is required, because the translator's output is untrusted. Removing the `ChatBody` sanitize, as the ticket proposed, would leave chat rows unsanitized.
2. **A send's sanitize cost is the streaming row re-sanitized once per streamed chunk.** A send makes about 1,000 sanitize calls (one per 4-byte mock chunk), almost all from the `row-run` source on a growing string. They are 94 % (heavy card) and 99.9 % (light card) of sanitize ms, and none of them repeats an earlier input. That these calls belong to the streaming row, and not to the other 29 mounted rows, is INFERRED from the count (about the chunk count) and from no other source being present; per-row identity was not recorded.
3. **A memo of identical inputs only pays on remounts.** Repeat share x ms (INFERRED, lower bounds, assuming a repeat costs the average call): settings remount about 82 %, heavy character switch about 25-30 %, send about 2 % on heavy and about 0 % on light.
4. **The risu-style DOM path matters only on remounts.** It is the `parse` source only. Share of sanitize ms: 32-44 % on the heavy remount rows, 5 % on a heavy send, 0 % on a light send.
5. **The counter agrees with the CPU profile within 2 %.** On this run's profiled rep, dompurify self time was 9.2 % (heavy) and 10.3 % (light) of send busy time.

## Correction to #1462

`Agents/Findings-2026-12-07-heavy-profile.md` said DOMPurify ran twice per row, and gave 4.5 % (heavy) and 11.3 % (light) of busy time. Those percentages were the `Jt` plus `clone` frames only, and the "twice per row" line cited no code path; no second sanitize exists (Verdict 1). Counting every dompurify frame, this run gives 9.2 % (heavy) and 10.3 % (light). The two runs differ in profile sampling overhead, so compare shapes, not digits.

## Method

- Measure build: `VITE_RISU_MEASURE=1`. A counter in `src/ts/parser/sanitizeMeasure.ts` records every `trimMarkdown` call with a `measureSource` label (`row-run`, `row-pending`, `row-spinner`, `row-empty`, `parse`, `stream`, `other`; `row-spinner` and `other` counted 0 in every row), its time, its input length and whether the same input was seen before (a repeat). The repeat detector keeps at most 2,000 inputs and 4,000,000 characters (Gate 2 fix for a memory finding); an input over the cap is counted but not stored. `__risuSanitize` exposes `reset()` and a snapshot to the driver.
- Normal build: checked by the session. A production build without `VITE_RISU_MEASURE` compiles `trimMarkdown` identically to before (no timing, no counter, no `__risuSanitize`). The only residue is the inert `measureSource` key in three option-object literals.
- Rows (as #1462): legacy chat screen, phone viewport 360x740 at DPR 2.8125 with touch, 1x CPU, 30 mounted `.chattext` rows, synthetic fixture `heavy1462.bin` (seed 1462, SHA-256 `BA3FE7D1…1942CAD`, matches #1462) with heavy and light cards. Mock reply 4,000 B in 4-byte chunks at 5 ms. Rows: send (heavy, light), character switch (heavy, light), settings open/close ("menu settingsvibrate", heavy). Median of 3 warm reps; rep 1 follows page load with no cold send first.
- CPU profile: one profiled rep per send row at 100 us sampling, source-mapped.
- Node server on 127.0.0.1:6671, CDP 6672, mock on 6633, Chrome behind a proxy that allows only 127.0.0.1 and `mock.test`.
- Source base: worktree HEAD `4b82271e3` (origin/main) plus the uncommitted measure diff.

## Results

Repeat ms is INFERRED as repeat share x source ms. `ms share` is the source's share of that row's sanitize ms. Each cell is the median of that metric over the 3 warm reps, taken per source and per metric, so the source rows need not add up exactly to the total row (send heavy: the sources sum to 1733.1 ms against a 1731.4 ms total).

| row | source | count | ms | ms share % | repeat n (% calls) | repeat ms (INFERRED) | risu-style n / ms |
|---|---|---|---|---|---|---|---|
| send heavy | row-run | 978 | 1635.8 | 94 | 0 (0) | 0 | 0 |
| send heavy | parse | 3 | 93.7 | 5.4 | 1 (33) | about 31 | 3 / 93.7 |
| send heavy | row-pending | 1 | 3.6 | 0.2 | 1 (100) | 3.6 | 0 |
| send heavy | row-empty | 2 | 0 | 0 | 1 | 0 | 0 |
| **send heavy total** | | 984 | 1731.4 | 100 | 3 (0.3) | about 34 (2 %) | 3 / 93.7 (5.4 %) |
| send light | row-run | 1001 | 340.3 | 99.9 | 0 (0) | 0 | 0 |
| send light | row-pending, row-empty | 1 + 2 | 0.3 | 0.1 | 2 | 0.3 | 0 |
| **send light total** | | 1004 | 340.6 | 100 | 2 (0.2) | 0.3 (0.1 %) | 0 |
| charswitch heavy | row-run | 30 | 150.8 | 55.5 | 4 (13) | about 20 | 0 |
| charswitch heavy | parse | 2 | 120.9 | 44.5 | 1 (50) | about 60 | 2 / 120.9 |
| charswitch heavy | row-empty | 60 | 0 | 0 | 59 (98) | 0 | 0 |
| **charswitch heavy total** | | 92 | 271.8 | 100 | 64 (70) | about 81 (30 %; per rep 25-30 %) | 2 / 120.9 (44 %) |
| charswitch light | row-run | 30 | 18.3 | 100 | 3 (10) | 1.8 | 0 |
| charswitch light | row-empty | 60 | 0 | 0 | 59 (98) | 0 | 0 |
| **charswitch light total** | | 90 | 18.3 | 100 | 62 (69) | 1.8 (10 %) | 0 |
| menu settingsvibrate heavy | row-pending | 150 | 360.6 | 68 | 124 (83) | about 298 | 0 |
| menu settingsvibrate heavy | parse | 5 | 167.6 | 32 | 4 (80) | about 134 | 5 / 167.6 |
| **menu settingsvibrate heavy total** | | 155 | 528.2 | 100 | 128 (83) | about 432 (82 %) | 5 / 167.6 (32 %) |

The `stream` source count is 0 on this screen. The `row-empty` calls on a character switch (2 per row, 98 % repeats, 0 ms) are the empty string.

Per mounted row (30 rows each):

| row | calls per row | ms per row |
|---|---|---|
| send heavy | 33 | 57.7 |
| send light | 33 | 11.4 |
| charswitch heavy | 3.1 | 9.1 |
| charswitch light | 3.0 | 0.6 |
| menu settingsvibrate heavy | 5.2 | 17.6 |

Spread over the 3 warm reps: send heavy total 1626-1850 ms, light 304-463 ms; charswitch heavy 226-420 ms (row-run 125-292), light 15-18 ms; menu 477-544 ms. Average input per send call: heavy about 5.3 KB (growing), light about 2.0 KB. A risu-style `parse` call takes inputs of about 160 KB; on repeated `parse` inputs, 1 of 2 (charswitch) and 4 of 5 (menu) are repeats.

CPU profile versus counter (profiled rep 4):

| row | busy ms | counter ms | `trimMarkdown` subtree ms (% busy) | dompurify self ms (% busy) | top dompurify frames (ms) |
|---|---|---|---|---|---|
| send heavy | 15,466 | 1,907.3 | 1,890.2 (12.2 %) | 1,420.4 (9.2 %) | Jt 414.8, anon 198.2, clone 181.1, zt 178.7, yt 134.3, sanitize 89.5, Ut 76.5, tn 65.7 |
| send light | 4,763 | 560.5 | 564.4 (11.9 %) | 489.3 (10.3 %) | clone 345.5, sanitize 42.7, Jt 37.2, yt 18.0 |

All dompurify self time sits under `trimMarkdown`; the rest of the subtree is non-dompurify work inside it.

Send timing sanity (median and range of 3 warm reps; different base commit and a counter present, so this is not a regression test):

| config | this build visible ms | #1462 visible | this build request at mock | #1462 | this build total | #1462 total |
|---|---|---|---|---|---|---|
| heavy 1x | 688.6 (624-845) | 558.7 (532-570) | 1581 (1337-1646) | 1173 | 17,241 (16,978-17,275) | 16,809 |
| light 1x | 8.7 (7.1-10.6) | 5.5 (5.4-6.3) | 49 (38-245) | 36 | 15,687 (15,655-15,879) | 15,690 |

Heavy visible and request times are about 20-35 % above #1462. Cause: NOT investigated (counter overhead, the base commit and first-send placement are candidates; rep 1 had no cold send before it). Totals are mock-paced (about 15.6 s stream) and match.

## Follow-up options (for the maintainer to choose; no decision made)

Each option changes where the sanitizer is enforced, so each is Tier 2 with an `opus-reviewer` Gate 2 (MC-912) and a jsdom identity-sanitizer proof (MC-239). Output must stay byte-identical (MC-2335).

- **(a) Sanitize the streaming row at a lower cadence** (for example once per animation frame or within a time budget) instead of once per chunk, and keep the final render sanitized. Measured ceiling: up to about 94 % (heavy) and 99.9 % (light) of a send's sanitize ms, which is 1.5-1.7 s heavy and 0.3-0.5 s light per send on the PC. This is a ceiling, not a forecast.
- **(b) A bounded memo of sanitized output**, keyed by the input plus the hook flags (`hideAllImages`, the defer flag), for remounts. Measured ceiling (INFERRED, lower bounds): settings remount about 82 %, heavy character switch about 25-30 %, send about 2 % of sanitize ms. It does nothing for the send's per-chunk calls, which never repeat.
- **(c) Leave as is.** Sanitize is about 9-10 % of send busy time on the PC (this run), the stream is mock-paced, and perf bars are soft.

## Limits

- PC best-case hardware (i9-13900KF); no Note 9 rows. A phone factor is not measured.
- One synthetic fixture (seed 1462) and one reply shape; n = 3 warm reps per row.
- Legacy chat screen only. The `stream` source never fired there, so the chat shell streaming view (`createToSafeHtml`, one sanitize per update) is unmeasured.
- Repeat counts are lower bounds: rep 1 of each row reset the counter immediately before the action, so strings seen before the reset are not known to the detector, and the detector has a window and a character cap. Charswitch and menu remount strings sanitized before the reset.
- Repeat ms is repeat share x source ms (INFERRED), not a timed repeat.
- Heavy send visible and request times ran 20-35 % above #1462; cause NOT investigated.
- Profile sampling overhead differs between runs, so profile percentages are comparable in shape only.
- The attribution of `row-run` calls to the streaming row is INFERRED from counts.
- Not run: cold rep, trace rep, throttled rows, a charswitch CPU profile.
- Deviations from the brief: mock on port 6633 instead of 6673 (the fixture's saved API URL names 6633 and must not be edited); no netlog preflight (host check from the proxy refusal log and mock log instead).
- Network: the proxy refused one app-originated request each to `openrouter.ai` and `raw.githubusercontent.com` during the run (cause NOT investigated). No RisuAI, Realm or Discord host appeared. The other 234 refusals (236 in total) were Chrome background services.
- Gate 2 notes kept as known limitations: the throw test checks that a throwing sanitize still throws (it cannot observe the defer-flag restore); the char-cap test catches one mutant by hanging rather than by assertion.
- Device rows owed: none for this measure-only PR (no behaviour change in a normal build). A Note 9 measure-build row is optional for the follow-up.

## Evidence (scratch, not committed)

All under `%TEMP%\risu-b715\1467\`:
- `pc-result.md`: the PC rows. `pc\out\sanitize-tables.md` (per-rep tables), `pc\out\rows\*.json` (raw rows with `sanitize` snapshots), `pc\out\rows\send-*-4-prof.cpuprofile`, `pc\out\matrix.log`, `pc\out\chrome\` (launch readback, proxy refusals), `pc\meas.mjs`, `pc\sumsan.mjs`, `pc\dompurify-prof.mjs`.
- `size-result.md`: the premise refutation (sizing, source trace).
- `g2-result.md`: Gate 2 [EDITORIAL] (F1-F3). `rc-result.md`: re-check [APPROVE]. `code-result.md`, `fix-result.md`: test runs.
- Tests: new `src/ts/parser/tests/sanitizeMeasure.test.ts` (jsdom); an identity-sanitizer mutant failed 2 of 10 tests.
