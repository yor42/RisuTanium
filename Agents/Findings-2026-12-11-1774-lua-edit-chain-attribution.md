# #1774 phase 1: what the existing MEASURE hooks say about the streamed-reply Lua edit chains (2026-12-11)

Measurement-only, docs-only. No application code, no device run (reason in "Why no new device run"). Parent: #1715; premise: `Agents/Findings-2026-12-11-1772-lua-edit-calls.md` (per stream write, not per message) and `Agents/Findings-2026-12-11-1715-lua-memory.md` (the L1 rows). Perf bars are soft (MC-7895).

## Source of the numbers
The raw per-send file of the #1715 TL-1 run (Note 9, MEASURE release APK, HEAVY1462, 400 messages, 18 heavy sends: 3 reps x cold, warm1-3, post-release 1-2; mock reply 4,000 B in 4-byte chunks 5 ms apart): `%TEMP%\risu-b715\1715\run\sends.jsonl` (scratch, not in the repository). Each record carries the `__risuChatPhases` Lua ring totals (`count`, summed `ms`, `maxMs` per entry) and the page long-task list (`s` = page clock, `d` = ms). The ring has no per-call timestamps. Derived columns below are arithmetic on those fields (n = 18; ranges are min-max over the 18 sends unless noted; the file has 21 `l1` records, the 3 tagged `release` carry no send and are excluded; the long-task list is capped at 40 entries per send, so the tail of a send's long tasks can be cut off).

## Quantified chain (per send)
| quantity | value |
|---|---|
| `editOutput` calls | 1,408-1,692 (median 1,618) = about 352-423 passes at 4 triggers per pass (inferred S = 4, see #1772) |
| `editDisplay` calls | 1,788-2,072 = about 447-518 passes; ratio to output passes 1.22-1.30 |
| mean `editOutput` call | 4.45-5.35 ms (per-pass chain of 4 calls: about 18-21 ms) |
| longest single `editOutput` call | 30-42 ms |
| mean `editDisplay` call | 0.56-0.79 ms; longest 17-49 ms |
| summed `editOutput` | 7.3-8.1 s; `editDisplay` 1.1-1.6 s; stringify + parse about 40 ms |
| `listen:lua:*` summed vs `mode:*` summed | identical per mode (the ring's mode entry is the listen call), so the Lua edit work is about 8.5-9.2 s of a 60-66 s send window (about 13-15 %) |
| per streamed chunk | about 1,000 chunks arrive, about 352-423 passes run: Lua edit cost is about 8.5-9.2 s / 1,000 chunks = 8.5-9.2 ms per chunk, about 21-25 ms per pass including its display pass (arithmetic; wall time includes awaits, so an upper bound on main-thread time) |

Longest possible chain without a yield: one output pass is 4 sequential calls, so 4 x 42 ms = about 170 ms worst case, mean about 19 ms. In stream mode `off` (the assumed mode) the streaming loop yields (`MessageChannel`) after every pass; the coalescing branch uses a timer flush with no `yieldTask`, so the yield claim holds for `off` only (`index.svelte.ts` streaming loop, per #1772 section 3), so passes do not chain into one task. Display passes run per `ChatBody` instance through the per-mode FIFO mutex and also resume through microtasks, but each Lua call is at most 49 ms (`editDisplay`, one outlier) and the mean is under 1 ms.

## Long tasks versus the chain
Every heavy send has the same first two long tasks of about 1 s: two of 0.93-1.33 s separated by 1.29-2.24 s (median about 1.75 s), then, in 13 sends, one of 0.71-0.84 s about 16.8-17.0 s after the second (the other lists end before that point because of the 40-entry cap, so its absence there is not shown; in the first cold send the third entry over 300 ms is a 1.11 s task 2.2 s after the second). The gap is start to start. The 1.1 s longest task (range 0.93-1.33 s) repeats at nearly fixed positions regardless of how many edit passes ran (1,408-1,692 calls), and no ring entry has a call above 210 ms (`mode:input`, a first send after a release). A chain of Lua edit calls cannot make a 1 s task unless about 50 passes ran back to back without a macrotask yield, which the loop prevents.

## Verdict
1. **The existing hooks do not show a Lua edit chain that blocks the main thread beyond any soft bar.** Per-pass chain about 19-21 ms (worst about 170 ms), per-call maxima 30-49 ms, a yield already after every pass in mode `off`. Total Lua edit time is real (about 13-15 % of the window; 1,400-2,100 calls per send) but it is spread as thousands of short tasks, not as the 1 s blocks.
2. **The 1.1 s tasks are not attributed.** Nothing in the ring is time-stamped, so the long-task page clock cannot be aligned with a Lua call; the evidence only rules the edit chain out by size (above). Attribution needs a timeline hook (see below), which is application code.
3. **No yield or batch fix is proposed.** A yield between the 4 triggers of one pass is an ordering change for scripts with side effects (#1772 section 3) and the measurement gives no reason to take it. Pass-count reduction (125 ms coalescing in `balanced`/`strong`) is a product choice the existing counters cannot decide either; the cost it would save is the 8.5-9.2 s above.

## Why no new device run
The ticket's part 1 asks for aligned clocks and a per-chat counter, which are new code in a MEASURE build; this phase is read-only and uses existing hooks, and a device run on those hooks would return the same totals as the 18 sends above with no timeline. The Note 9 lease was therefore not taken.

## Open option (maintainer's, not started)
A small MEASURE-only code ticket (Tier 1): stamp each ring record with `performance.now()` start and duration and mark long-task `startTime` on the same clock, so the three 1 s tasks can be laid over the Lua, display, stream-write and tokenizer entries. Worth doing only if the maintainer still wants the 1.1 s tasks attributed; the Lua edit chain is unlikely to be their cause by the sizes above.

## Limits
Totals only, no timeline; S = 4 and stream mode `off` are #1772 inferences; one phone, n = 18 sends from one fixture with a mock reply; ring `ms` includes awaits; the 40-entry long-task list cap hides any third task in the shorter lists.
