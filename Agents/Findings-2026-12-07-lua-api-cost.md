# Findings 2026-12-07: Lua API cost on a heavy card (#1464 step 1)

Follow-up of [the heavy-card profile](Findings-2026-12-07-heavy-profile.md) (#1462). Step 1 of #1464 adds measure-build-only counters and measures where Lua time goes on the same synthetic heavy card. Step 2 (giving Lua the chat without the json.lua decode) is not implemented here.

## Verdict

1. **The json.lua decode behind `getFullChat` dominates the once-per-send handlers, not Lua time as a whole.**
   - On the PC (1x, warm, n = 3, median), decode plus the wasmoon string crossing is 1,120 ms per send: 16.4 % of Lua handler time and 7.7 % of busy main-thread time.
   - Inside `onStart`, `onInput` and `onOutput` (1,342 ms together), the decode is about 83 %. `onInput` runs before the user message is appended. The counters do not split the decode by mode, but by arithmetic `onInput`'s 4 `getFullChat` calls take about 376 ms of its 510 ms (an estimate of about 77 %). That puts the decode in the send-spinner window on this fixture, next to `editInput`, CBS and the regex scripts.
   - At CDP 4x CPU throttling, the decode is 43.8 % of Lua time and 23.9 % of busy time (6,629 ms of 27,786 ms). It grows faster than the throttle (5.9x the 1x time), so on a slow core it takes a larger share. This is a throttled PC, not a phone.
2. **The JSON work on the JS side is negligible.** `JSON.stringify` in `getFullChatMain`, `getRecentChatsMain` and `getChatMain` is 23 ms per send (0.3 % of Lua time). The stringify and parse around `callListenMain` take 24 ms together (0.3 %).
3. **Most Lua time on this fixture is the script's own work.** The script's own work, outside the API wrappers, is 83 % of Lua time at 1x. Of that, the fixture's `editOutput` listener alone accounts for 74 % of Lua time (3,956 calls, about 1.3 ms each), because it runs once per streamed chunk for each script copy. The heavy fixture's script makes that cost, so a real card may cost more or less there; no API change touches it.
4. **Recommendation for step 2: do it.** Build the getFullChat table on the JS side and hand it to Lua through a wasmoon JS-to-Lua conversion, without the json.lua decode, keeping the exact table shape. Do the same for `getRecentChats` and `getChat`, which use the same path (small here, but the same code). The expected saving on this fixture is up to the decode figures above: about 1.1 s of a 14.6 s busy send at 1x on the PC, and much more of the pre-append window and on a slower core. The test is the issue's: compare the returned table with the current decode for the same input. That means array order, the fields `role`, `data` and `time` (default 0, integer-valued), `chatId` present only when truthy, and `getChat` returning nil for a missing index. Compare these against the current decode for a synthetic chat, plus a measure-build PC row before and after on this fixture. Without the decode, the conversion itself still costs time; step 2's before/after row measures it.

## Counters (measure build only)

`__risuChatPhases.snapshot()` now also returns records `{ kind: 'lua', entry, count, ms, chars }`, cumulative since the last `reset()` and outside the 2,000-entry ring, like the `cbs` records of #1457. `chars` is the UTF-16 length of the JSON crossing the boundary, where there is one. Entries:

| entry | what it times |
|---|---|
| `getFullChatMain`, `getRecentChatsMain`, `getChatMain` | JS side: building and `JSON.stringify` of the result |
| `getFullChat`, `getRecentChats`, `getChat` | Lua wrapper total: the JS main call plus the json.lua decode. The decode is the wrapper total minus its `...Main` entry; the two counts are equal. |
| `listen:stringify`, `listen:lua:<mode>`, `listen:parse` | the `JSON.stringify` of value and meta, the Lua `callListenMain` call and the `JSON.parse` of its result, for the edit modes |
| `mode:<mode>` | wall time of each Lua handler call that ran (including awaits inside it); for edit modes it equals `listen:lua:<mode>` |
| `engine:create` | creating a Lua engine and loading the wrapped code |

A call that throws is not counted and its exception passes through unchanged. A normal build folds every branch away: the plain reader text in `luaCodeWrapper` is unchanged, and a production build without `VITE_RISU_MEASURE` contained none of the counter's identifiers or strings in its 623 JS files.

## Rows (PC)

Build: this branch's counters on base 4b82271e3, `VITE_RISU_MEASURE=1`, source maps. Fixture: the #1462 file `heavy1462.bin` unchanged (seed 1462, SHA-256 BA3FE7D195F0A904F3022361F4C207B975057C8F936EA619221A806351942CAD), served through the Node server. Chrome 158 with a phone viewport (360x740) and the legacy chat screen. Hardware: i9-13900KF, 64 GB, Windows 10.0.26300. That is best-case hardware, so the shares and ratios matter more than the ms. The session that ran these rows is `%TEMP%\risu-b715\1464\pc-result.md`.

### HEAVY send, 1x, warm (n = 3, median (min-max))

| component | ms | % of Lua handler time | % of busy |
|---|---|---|---|
| Lua handler wall total (sum of `mode:*`) | 6,970 (6,747-7,647) | 100 | 47.9 (47.0-48.2) |
| JS stringify (`...Main`) | 23 (22-33) | 0.3 | 0.2 |
| json.lua decode and crossing | 1,120 (1,104-1,376) | 16.4 (16.1-18.0) | 7.7 (7.7-8.7) |
| `callListenMain` stringify / parse | 15.5 / 8.8 | 0.2 / 0.1 | 0.1 / 0.1 |
| rest of the scripts' Lua work | 5,826 (5,621-6,238) | 83.3 | 39.3 |

- Busy (CDP TaskDuration delta) is 14,558 ms. From click to the user message being visible takes 623 ms (607-795).
- There are 12 `getFullChat` calls per send. Each of `onStart`, `onInput` and `onOutput` calls it once, and each of those handlers ran 4 times: the fixture attaches the same script to 4 `triggerlua` triggers. Each call decodes the whole chat, about 1.5 MB of JSON: about 1.9 ms of JS stringify and 94 ms of decode.
- The handler totals are `mode:input` 510 ms, `mode:output` 448 ms and `mode:start` 384 ms; the decode is 1,120 ms of their 1,342 ms. `mode:editOutput` takes 5,141 ms over 3,956 calls, and `mode:editDisplay` 479 ms over 4,324 calls.
- The CPU profile of one repetition puts the Lua phase at 49.3 % of busy time. In the same repetition, the counters' handler total is 95 % of the profile's Lua phase, so the two agree. The wasm is not symbolized, so the profile alone cannot split out the decode; the counters do.
- In the cold repetition (first send after page load), `engine:create` totals 17 ms over 6 engines. The cold-versus-warm gap of about 105 ms seen in #1462 is therefore mostly not engine creation as timed here.

### HEAVY send at CDP 4x (n = 2)

| component | ms | % of Lua handler time | % of busy |
|---|---|---|---|
| Lua handler wall total | 15,129 | 100 | 54.4 |
| json.lua decode and crossing | 6,629 (6,584-6,674) | 43.8 (43.6-44.0) | 23.9 (23.8-24.0) |
| rest of the scripts' Lua work | 8,404 | 55.5 | 30.2 |

From click to visible takes 3,593 ms. Each `getFullChat` takes 556 ms here, against 94 ms at 1x. `mode:editOutput` drops to 900 calls, because the stream is paced by the mock and the slowed main thread falls behind. Why the decode slows 5.9x under a 4x throttle was not investigated.

### HEAVY chat open (warm, n = 3)

Only `editDisplay` runs: 248 calls and 158 ms. That is 26-33 % of busy time per repetition (median 32 %; busy time is 485-618 ms). There is no `getFullChat` call on open, so the decode share there is 0.

### LIGHT send (n = 3)

There are no `lua` records. The counters stay quiet when no Lua runs.

## Limits

- One synthetic card, with its script attached 4 times. How much time the decode takes scales with chat size times the number of `getFullChat` calls a card makes per send. A card that never reads the full history pays nothing for it.
- PC only. The 4x row is a throttled PC, not a phone. There is no Note 9 row (see Device rows owed).
- `mode:*` is wall time across awaits. The 95 % agreement with the CPU profile suggests little non-Lua work is inside it here.
- A counterfactual with fewer `getFullChat` calls was not run, because it needs a regenerated fixture. By arithmetic, removing all 12 decodes would save about 1,120 ms at 1x and about 6,630 ms at 4x; these are estimates, not measurements.
- Another PC session ran rows on the same machine at the same time. The totals agree with #1462 (busy 14.6 s against 13.5 s; visible 623 ms against 559 ms), but contention is not excluded.

## Device rows owed

- Note 9, measure APK, the HEAVY send row with `__risuChatPhases.snapshot()` (n = 3): the decode share on a real phone. Not required for the step 2 decision, which the PC rows already support. Useful as the before row of step 2's before/after comparison.
