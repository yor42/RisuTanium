# #1464 stage handoff: step 1 done, step 2 next

## Completed
Step 1 (measure build only), branch `claude/1464-lua-measure`, PR body `Refs #1464` (the issue stays open).

- `src/ts/process/chatPhaseRing.ts`: record kind `lua` (cumulative per entry, outside the ring).
- `src/ts/process/scriptings.ts`: measure-only timing of the `...Main` APIs, the Lua `getChat`/`getRecentChats`/`getFullChat` wrappers, the `callListenMain` stringify, call and parse, `mode:<mode>` handler time and `engine:create`. `luaCodeWrapper` is exported as a test seam; its plain reader text is unchanged.
- Tests: `src/ts/process/tests/chatPhaseRing.test.ts` (lua totals) and `src/ts/process/tests/scriptings.luaMeasure.test.ts` (7 tests with a real wasmoon engine, including measured and plain readers returning the same tables).
- Findings and recommendation: `Agents/Findings-2026-12-07-lua-api-cost.md`.

## Decisions
- The decode is reported as two entries (the wrapper total and the `...Main` entry) and the reader subtracts them; no derived entry. Reason: the ring stays ignorant of API names.
- A throwing call is not counted; no try/finally, so the normal path is unchanged.

## Result
On the #1462 fixture (PC), the decode is 16 % of Lua time at 1x and 44 % at 4x throttle. It is about 83 % of `onStart`/`onInput`/`onOutput` together; about 77 % of `onInput` alone is an arithmetic estimate. Step 2 is recommended.

## Unresolved
- Gate 2 editorial note: no test that a throwing Lua API or handler passes through uncounted. Low risk; add it in step 2 if convenient.
- Note 9 measure row not run (owed; see findings).

## Step 2 instructions
- Replace `json.decode(getFullChatMain(id))` (and the `getChat`/`getRecentChats` equivalents) in `luaCodeWrapper` with a table built through wasmoon's JS-to-Lua conversion, keeping exactly today's table shape. That shape is `role`, `data`, `time` (default 0) and `chatId` only when truthy (`v.chatId ?`), as an array in message order, matching json.lua's decode of the same JSON (MC-175). `getChat` returns nil for a missing index (`getChatMain` sends JSON `null`), not an empty table. `getRecentChats` clamps the count with `Math.max(0, Math.floor(count || 0))`.
- Check how wasmoon converts JS arrays and objects (1-based Lua arrays, nested tables, `null`) against what json.lua produces. With `injectObjects: true` and `enableProxy: false` set in `createEngine`, a plain JS object may arrive as a table copy or as userdata. Trace this first.
- Test: a table comparison between the new path and the current decode, covering array order, field values and types, and `math.type` of `time`. wasmoon pushes integer-valued numbers as Lua integers; assert that this matches json.lua. Run the comparison on synthetic chats, including empty chat, missing `chatId`, unicode and large data. Then run the measure-build PC row before and after on `heavy1462.bin`, using the tooling in `%TEMP%\risu-b715\1464\pc` (copied from #1462).
- Critical-contract check: this is Lua-visible API shape (upstream card compatibility), so Gate 1 and Gate 2 should name MC-175 and use Opus where the routing rules require it.

# #1464 step 2 handoff: done (PR body `Closes #1464`)

## Completed
Branch `claude/1464-lua-tables`. `getFullChat`, `getRecentChats` and `getChat` no longer decode JSON in json.lua: a hidden Lua-only rows API (`__risuChatRowsAt/Recent/Full`, captured and nil'ed before card code) returns flat rows, and a Lua builder makes each message table with json.lua's `parse_object` operation order. A call falls back to the literal `json.decode(<X>Main(...))` for values wasmoon cannot push identically (NUL, lone surrogate, non-safe or non-finite time, non-string fields, null or hole entries) or when the card replaced `json`, `json.decode` or the reader's Main (MC-8810). `...Main` outputs and the Python API set are unchanged.

## Decisions
- MC-8810 (identity guard of json, json.decode and the three Mains; std-lib unguarded), MC-8811 (Lua error line numbers shift), both in `Agents/mc/1464-s2.md`.
- Direct wasmoon object push was rejected: it changes pairs() order on some Lua hash seeds and differs on 15 value classes (designer experiments).
- Measure builds add `getChatRows`/`getRecentChatsRows`/`getFullChatRows`; after the change the `...Main` entries count only fallbacks and direct card calls.

## Changed files
`src/ts/process/scriptings.ts`, `src/ts/process/chatPhaseRing.ts` (comment), `src/ts/process/tests/scriptings.luaMeasure.test.ts`, new `src/ts/process/tests/scriptings.chatReaders.test.ts`, `Agents/mc/1464-s2.md`.

## Tests and results
- 87 tests in the two Lua test files (golden comparison with the old decode over 32 hash seeds with an insertion-order sensitivity check; fallback and fast-path counters; selection edges; fresh tables; overrides; hidden globals). The fast-path counter test fails on b45141ca1 (`getFullChatRows: expected undefined to be 1`). 21 of 22 mutants killed; the survivor (Rows timing outside MEASURE) is runtime-equivalent and covered by the dist grep.
- svelte-check 0 errors; normal build: 0 hits for `__risuMeasure` and the Rows entry names.
- PC measure row (heavy1462.bin, i9-13900KF, best case, MC-7895 soft): reader totals 1822 -> 226 ms per send at 1x (8.1x), 10661 -> 1286 ms at 4x (8.3x); onInput+onOutput+onStart 4.1x / 4.3x; no fallback on the fixture. Report kept in scratch `%TEMP%\risu-b715\1464s2\pc-result.md`.

## Unresolved
- Note 9 measure row (owed since step 1) not run.
- Known limitations: one odd message sends the whole call to the old path (slower, never different); the reader functions' upvalues are reachable through `debug.getupvalue`.
