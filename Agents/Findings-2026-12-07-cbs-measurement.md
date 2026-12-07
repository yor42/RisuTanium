# Findings 2026-12-07: CBS (`risuChatParser`) cost measured (#1457)

Follow-up to #1456 (`Agents/Findings-2026-12-07-rapidcbs-and-rust-candidates.md`, Q1). Steps 1 and 2 of #1457 ran on the PC. Step 3 (a Note 9 row) did not run; see the verdict. All numbers come from best-case hardware: Intel Core i9-13900KF, 63.8 GB RAM, Windows 11 Pro 10.0.26300. The local llama model held 23.7 of the RTX 3090's 24 GB during the PC rows, and the page did not use the GPU. Ratios come first. Perf bars are soft (MC-7895).

## Verdict

- **CBS is not a hotspot on the PC.** Each row's CBS share: 0.4-0.5 % of a cold chat open's wall time, 3.0 % of a warm open, 2.8 % of a send up to the request, and 3.7 % of an edit confirm's 2.7 ms, which is too small to read. A CPU profile of the streamed reply puts parser time at about 2-3 % of main-thread busy time. Parser allocation is 0.6-1.5 % of each row's sampled allocation.
- **Note 9 row (step 3): not worth running.** The issue's threshold is roughly 5 % of PC time. Every row stayed under it, the highest being 3.0 % for a warm open and 3.7 % for an edit confirm, which is timer noise. The parser is pure main-thread JS, like the rest of these rows, so a slower phone CPU (expected 4-6x, from the #303 ratio) should scale CBS and the rest of the row by about the same factor and leave the share about where it is (INFERRED, not measured). A Note 9 row would only be worth it if a phone trace showed CBS above 5 % of a select or send. It would need a `VITE_RISU_MEASURE=1` APK of this branch, a device lease, the same synthetic `.bin` (generator below), and the same four rows read through `__risuChatPhases.snapshot()`: about 30 min plus the build.
- **(a) Removing the doubled history parse in JS: not worth doing for speed.** At steady state the history parses are almost all early returns. The microbenchmark's 1.8 ms per send is an upper bound for a first send over unexpanded macros; the measured send row shows close to 0. See "Why the doubled history parse is nearly free".
- **(b) RapidCBS WASM spike: not worth it now.** With CBS at about 2-3 % of busy time and 94-95 % of calls already taking the early return, a faster full scan would save at most a few percent of a row on the PC. Each call would also have to cross the JS/WASM boundary, and an early return currently costs about 0.4 µs. Revisit only if a phone trace contradicts this.
- **The one visible lever is call volume during streaming.** A 2,000-chunk streamed reply makes 22,069 outermost parses in the new chat shell and 39,056 on the legacy screen, 94-95 % of them early returns. Nearly all of them come from the `script` caller. That cost is 77 ms (new shell) and 159 ms (legacy) over a 31 s stream: real, but small. The legacy screen's 4.3x higher ScriptDuration (3.07 s against 0.71 s) is mostly not CBS. No ticket is proposed from this.

## Step 1: Node microbenchmark (lower bound)

Method: vitest under Node v24.19.0 (V8 13.6), parser from HEAD 6285db882 run on a scratch copy, with the database mocked the way `parserMemberName.test.ts` mocks it. Store reads, `DBState` proxy cost and Svelte reactivity are therefore excluded, which makes this a lower bound. Fixtures were synthetic, generated from seed 1457. Each class got 30 warm-up passes and 300 timed iterations; batch medians are quoted.

| Input | Path | Per call | Allocation per call |
|---|---|---|---|
| Macro-free, 1 KB | early return | 0.44 µs | about 0-180 B (180 B is the harness floor) |
| Macro-free, 5 KB | early return | 1.6 µs | same |
| Macros, 1 KB | full scan | 11.6 µs | 36 KB |
| Macros, 5 KB | full scan | 48 µs | 175 KB |
| Role tags without `{{`, 1.9 KB | full scan | 11.2 µs | 67 KB |

- A full scan costs about 19-29 times an early return of the same length (about 9-10 ns per character) and allocates about 35-36 bytes per input character. An early return allocates almost nothing. Allocation was measured with an inspector heap sampling profile (32 B interval), cross-checked against `heapUsed` deltas; the two agree within 1 %.
- Text with role tags but no macros still takes the full scan, because the early return exempts only text without role tags.
- History model: one pass over 200 messages (55 of them with macros, which account for about 93 % of the time) takes 1.79 ms (p95 3.47 ms) and allocates about 6 MB. The call-volume model of #1456 Q1 then gives about 6.5-11 ms of CBS per send and about 1.8 ms per chat open, assuming macros not yet expanded. The PC rows below show that assumption fails at steady state.

## Step 2: measure-build counter and PC rows

**Counter (this PR, measure builds only).** `risuChatParser` now has a measured entry in `src/ts/parser/parser.svelte.ts`. When `MEASURE` is true and no measured parse is already running, it times the call and calls `noteCbsParse` in `src/ts/process/chatPhaseRing.ts`. Totals are cumulative per caller tag, holding count, ms, input characters (UTF-16 code units, used as the "bytes in" proxy), early returns and full scans. They are kept outside the 2000-entry ring, and `__risuChatPhases.snapshot()` appends them as `kind: 'cbs'` records; `reset()` clears both the ring and the totals.

The caller tag comes from the shape of the options object, first match wins:
- `display`: `visualize` is set.
- `chatvar`: `runVar` is set (the variable expansion of the history).
- `script`: `cbsConditions` is set (every `scripts.ts` parse, including the cache-key parse of `<cbs>`-flagged scripts).
- `role-prompt`: `role` and `promptView` are set (the explicit history parse before `editprocess`, and role prompt cards).
- `prompt`: `promptView` is set.
- `other`: anything else.

A depth guard replaces the issue's "`callStack === 1`". Callers that reuse one options object enter with `callStack > 0` and would otherwise be missed. Nested parses (matchers, `call::`) count inside the outer parse's time.

In a normal build `MEASURE` is a constant `false`. A production build of this branch without `VITE_RISU_MEASURE` contained none of the counter's identifiers or strings in its 619 JS chunks. The parser body is unchanged apart from moving the early-return test into the `isCbsIdentityText` helper.

**Method.** The PC run used a production `VITE_RISU_MEASURE=1` web build of this branch (main bundle SHA-256 prefix `B46EA4E7`), served by the Node server on its own ports. Chrome 158 ran with the launch-chrome proxy belt at a 1280x800 desktop viewport, driven by CDP only. A preflight network log showed only the app and the mock as page hosts, and no request reached RisuAI, Realm or Discord.

The fixture was a synthetic `.bin`, restored through the README recipe:
- one character with a 200-message chat, 1-5 KB per message, 28.5 % of messages with macros;
- 50 lorebook entries: 10 always active, 25 with CBS;
- 30 regex scripts across the four modes, 5 of them `<cbs>`-flagged;
- a preset with 10 prompt parts.

Its generator, `gen-fixture.mjs` with seed 1457, is in the run's scratch folder and is not committed.

Each row got 3 timed repetitions, plus one with a heap sampling profile (4 KB interval, attributed to `risuChatParser` and its callees through the build's source maps) and one with a CPU profile for the cross-check. The LLM was a local mock streaming 8,000 bytes in 2,000 chunks.

| Row | Wall (median) | CBS calls (early / full) | CBS ms | % of wall | % of script-pass ms (part of) | % of ScriptDuration | Parser share of allocation |
|---|---|---|---|---|---|---|---|
| Chat open, cold load (auto reopen, includes boot) | 318 ms | 403 (217 / 186) | 1.7 | 0.5 % | 1.2 % | 9.9 % (unreliable: first-load work) | 0.81 % of 60 MB |
| Chat open from Home after load | 299 ms | 155 (62 / 93) | 1.3 | 0.4 % | 1.1 % | 0.5 % | 0.56 % of 130 MB |
| Chat open, warm (other chat and back) | 90 ms | 559 (280 / 279) | 1.9 | 3.0 % | 0.5 % | 3.4 % | 1.46 % of 48 MB |
| Send up to the request reaching the mock | 82 ms | 1,045 (814 / 230) | 2.3 | 2.8 % | 1.8 % | 8.2 % | not isolated (the profile ran through the reply) |
| Streamed reply, new chat shell | 31.3 s (set by the mock's pace) | 22,069 (20,945 / 1,105) | 76.9 | 0.2 % | 9.7 % | 10.9 % | 1.49 % of 341 MB |
| Streamed reply, legacy chat screen | 31.2 s (set by the mock's pace) | 39,056 (33,000 / 6,056) | 159.3 | 0.5 % | 17.5 % | 5.2 % | 1.22 % of 1,349 MB |
| Edit confirm, macro message | 2.7 ms | 17 (8 / 9) | 0.1 | 3.7 % (noise) | n/a | 3.3 % | too small to read |

CPU-profile cross-check (time under the outermost `risuChatParser` over non-idle main-thread time):

| Row | Parser time | Busy time | Share |
|---|---|---|---|
| Streamed reply, new shell | 159 ms | 5,781 ms | 2.8 % |
| Send (window runs through the reply) | 147 ms | 4,946 ms | 3.0 % |
| Streamed reply, legacy screen | 258 ms | 11,821 ms | 2.2 % |
| Chat open, warm | 4.0 ms | 592 ms | 0.7 % |

The counter reads about 25-35 % below the profile in the large rows, and more in the tiny ones. The cause is that `performance.now()` is clamped to about 0.1 ms in a page that is not cross-origin isolated, while an early return takes a few microseconds. Even the profile's higher figures keep CBS at about 2-3 % of busy time.

Callers in the send row (repetition 1):

| Caller | Calls | Early returns | Full scans | Note |
|---|---|---|---|---|
| `script` | 492 | 298 | 194 | |
| `chatvar` | 211 | 211 | 0 | 655,057 characters |
| `role-prompt` | 217 | 211 | 6 | |
| `prompt` | 63 | 31 | 32 | 0.9 ms |
| `display` | 62 | 62 | 0 | |

In both streamed rows almost every full scan comes from the `script` caller: 1,067 of 1,105 in the new shell and 6,020 of 6,056 on the legacy screen. Those are the parses of the `<cbs>`-flagged regex scripts during each streaming script pass.

### Why the doubled history parse is nearly free

`expandChatVariables` (`src/ts/process/index.svelte.ts`) expands the variables of every message and, by its own doc comment, "writes the result back to the message itself". After that, the history texts no longer contain `{{`. The send row agrees: all 211 `chatvar` history parses and 211 of the 217 `role-prompt` parses were early returns, about 0.4 µs each, although 57 messages of the fixture were generated with macros. The run's first send, in the preflight, had already expanded them.

So the second (and third) history parse costs about 200 × 0.4 µs, roughly 0.1 ms per send on the PC, at steady state. The microbenchmark's 1.8 ms figure applies only to text that still holds macros. Text that the variable expansion leaves with `{{` in it (for example macros in a message added after the expansion) was not traced. Status: INFERRED from the doc comment plus the measured early-return counts; the write-back was not traced line by line.

## Limits

- One hardware class, best case. The rows ran on a production web build behind the Node server in desktop Chrome, not on Tauri or Android WebView. The phone factor is extrapolated, not measured.
- n = 3 per row; ranges are min-max. The chat grew from 200 to about 218 messages during the run, because each send adds 2 messages.
- The `kind: 'cbs'` totals have no time gate, so in the cold-load row they cover every parse since page start. A streamed reply makes more than 2,000 script records, so the driver collected the ring every 200 ms.
- The microbenchmark's macro mix is simple. Cards with heavy `#each`, `#func` or large `#if` bodies cost more per character. The macro fixtures' expanded output was not checked against expected strings.
- The microbenchmark does not model the replace-then-reparse calls in `scripts.ts`. The PC rows include them.

## Evidence (scratch, not committed)

All under `%TEMP%\risu-b715\1457\`:
- `bench-report.md` and `bench\out.json`: the microbenchmark.
- `pc-report.md` and `pc\out\` (rows, heap and CPU profiles, `summary.json`): the PC rows.
- `pc\gen-fixture.mjs`: the fixture generator. Fixture SHA-256 `0f62aa81…`.
- `normbuild.log`: the normal build with no counter identifiers.
- `gate2-report.md`: the Gate 2 review.
