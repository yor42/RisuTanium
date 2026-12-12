# #1664 stage handoff: implemented, Gate 2 passed, Note 9 row passed, PR #1951 open (2026-12-12)

## Completed

- Measurement (the issue's first step). Fixture: a sandboxed `srcdoc` iframe (`allow-scripts`, as the V3 bridge) receives a 13.9 MiB synthetic result in the #1660 library shape (500 characters, 2 chats × 20 messages × 600 B, about 60 keys per character) by `window.postMessage`, once as one message and once as 13 character-array slices with a turn between posts. A third mode has the frame acknowledge each piece before the next is sent. Scratch evidence, outside the repository: `%TEMP%\risu-b715\1664\` (`fixture.html`, `drive-inject.mjs`, `dev2\result.md`, `dev2\phone-results.json` SHA-256 `7146553BC332DAC5D6BA5F40A0F4DA6BCC8D90E4811A2A4C7981ECD6B86BB60E`).
- MEASURED, Note 9 phone 1 (SM-N960N), Android System WebView 156.0.8078.47. The fixture ran inside the app's idle page over CDP. The app's WebView refuses cleartext `http://127.0.0.1` pages (`net::ERR_CLEARTEXT_NOT_PERMITTED`, run `dev1`), so the fixture was evaluated in place. Wi-Fi off, the census matched the baseline and the lease was released clean. 5 rounds per mode:

| Mode | Host `postMessage` | Frame read of `event.data` | Worst frame gap |
|---|---|---|---|
| One message | 157–166 ms | 538–1064 ms, one task | 536–1074 ms |
| 13 pieces | 11–28 ms each | 20–61 ms each, the first 104–139 ms | 100–117 ms |
| 13 pieces, acknowledged | 16–28 ms each | similar, one outlier 278 ms | 100–267 ms |

- Read: the second long task of a whole `getDatabase` (#1660: 314–640 ms) is deserialisation in the plugin frame. Piece-wise delivery splits it into tasks near 50 ms. Pacing by acknowledgement adds nothing on this placement.
- PC (i9, desktop Chrome 158, out-of-process sandboxed iframe, diagnostic only): whole read 80–115 ms, pieces 9–14 ms.
- Maintainer rulings MC-11270 (build it) and MC-11271 (keep one synchronous snapshot; only the clone and send are split) in [mc/1664.md](../../mc/1664.md).

- Maintainer rulings MC-11272 (a later call may resolve before a split result) and MC-11273 (the per-character and per-chat getters split too, each only with a source copy proof).
- Plan [PLAN.md](PLAN.md) (round 3, SHA-256 `3B5323E4…D730`). Gate 1 (opus-reviewer):
  - round 1 [REJECT] (`gate1-r1.md`, `412533F4…AE1F`);
  - senior-advisor challenge, proceed with named changes (`advisor.md`, `894AFC55…2F60`): a two-level path-addressed split and a separate private-copy mark;
  - round 2 [REJECT] (`gate1-r2.md`, `3004F012…0D5A`): an object reached twice lost its identity;
  - round 3 [EDITORIAL] (`gate1-r3.md`, `CAC2B2C7…F64A`): items R3-E1 to R3-E5, applied during implementation.
  - The reports are outside the repository, in `%TEMP%\risu-b715\1664\`.

- Implementation (native Sonnet coder). Gate 2 (opus-reviewer):
  - round 1 [REJECT] (`gate2.md`): a split transfer kept the whole host copy alive until END through three references, so the per-piece drop freed nothing. A GC diagnostic proved it. Two guest checks had no killing test.
  - remediation: drop the references, plus the T17 GC regression test (fails on the round-1 source and on each reference mutant), T9b and T8i;
  - round 2 [EDITORIAL] (`gate2-r2.md`, `55C57C0F…815D`): two test-style nits, applied by the session.
  - The Gate 2 round-1 reviewer wrote a scratch file by shell after the write hook refused it. That was outside the repository and the ticket diff is unchanged, but it was reported to the maintainer as a guard workaround.

## Architectural decisions

- Host (`SandboxHost`, `factory.ts`): a result marked as a private copy (`getDatabase` through `markPlainResult`; `getCharacterFromIndex` on its live branch, `getChatFromIndex` and `getChar` through `markPrivateCopy`, `pluginCopy.svelte.ts`) is walked once for ownership and size. It is split only if no object is reached twice across pieces and the estimate is at least 2 MiB. Splitting goes two levels deep, with pieces addressed by path, at most 1 MiB each. Everything else stays one RESPONSE, unchanged.
- Wire: `RESULT_BEGIN` (layout and shells), `RESULT_PIECE` and `RESULT_END`, host to guest only, with one `pluginWriteYield()` turn between posts. `terminate()` cancels; a post failure sends the same error RESPONSE as today.
- Guest: validates order, slots and counts, rebuilds with `defineProperty` and resolves through the same `deserializeResult(reconstructStreamsFromPorts(...))` call. A malformed transfer rejects with `Malformed result transfer`.
- The `pluginBridge` choke point ends before delivery. Posted items are released as they go (T17).

## Changed files

- `src/ts/plugins/apiV3/factory.ts`, `pluginCopy.svelte.ts`, `v3.svelte.ts`, `src/ts/plugins/pluginWriteTurns.ts` (comment only).
- Tests: `factory.result.test.ts` (new), `factory.bridge.test.ts`, `tests/v3ResultSplit.svelte.test.ts` (new), `src/ts/plugins/tests/pluginCostMeter.svelte.test.ts`.

## Tests

- Targeted files green (198 tests, the session's re-run). The coder ran 120 importer files: 2542 tests green, `pnpm check` 0 errors.
- The reproducers fail on `b90a6cef1`, and the plan's mutants are killed, except M21, which the plan classes as equivalent. The reports are in `%TEMP%\risu-b715\1664\` (`impl.md`, `remed1.md`).
- D1 (PC): the walk costs 0.22× the single clone on uniform data and 0.42× on skewed data.

## Note 9 device row (PLAN.md section 6), 2026-12-12

**Setup**
- Builds:
  - MEASURE release (`VITE_RISU_MEASURE=1`) of the base `b90a6cef1`, unsigned sha256 `F9564F0A…D6B31`;
  - the fix `2fecdd8e6`, unsigned `03A491BD…2F95B`.
  - Both were re-signed with the test key. The source diff ignoring CR was empty for both.
- Devices: the base ran on Note 9 phone 1, the fix on phone 2; same model, WebView 156.0.8078.47, Wi-Fi off.
- Data: synthetic libraries of 500 characters, imported through the app.
  - Uniform: 13.9 MiB; largest character 0.31 MiB.
  - Skewed: 13.9 MiB, with one character holding a 6.9 MiB chat.
- Plugin: a synthetic V3 plugin calls each getter 5 times, plus two concurrent `getDatabase` calls.
- Raw runs: `%TEMP%\risu-b715\1664\dev3-base\result.md` and `dev3-fix\result.md` (not committed).

**Binding: pass**
- Every result hash, key count and item count on the fix equals the base, for all getters on both libraries.
- Every call resolved, with no error lines.
- Unloading the plugin about 300 ms into a split `getDatabase` gave no `Malformed`, `Uncaught` or unhandled line.
- Sending the app to the background (HOME) during a split transfer and returning: all five calls resolved with the base hash.

**Soft bars (MC-7895)**

Worst host frame gap during the call (rAF), base → fix:

| Getter | Uniform | Skewed |
|---|---|---|
| `getDatabase` ×5 | 853 → 234 ms | 752 → 200 ms |
| `getCharacterFromIndex` | small, not split | 200 → 100 ms |
| `getChatFromIndex` | small, not split | 200 → 84 ms |
| two concurrent `getDatabase` | 772 → 217 ms | 384 → 167 ms |

- The remaining `getDatabase` gap is mostly the host copy: `snapshotMs` 93–229 ms, kept as one task by MC-11271. The delivery-only gap is not separated from it. The base's long tasks were 500–840 ms, the fix's at most 162 ms apart from the first copy.
- `resultPlanMs` against the copy:
  - uniform: 6.5–21.8 ms against 115–229 ms, about 5–10 %;
  - skewed: 6–29 ms against 93–171 ms. Median about 8 %; one call reached 27 %.
- Peak `JSHeapUsedSize` for two concurrent `getDatabase` calls:
  - uniform: +37 MiB on the fix (base flat at about 149 MiB, with a GC in between);
  - skewed: +44 MiB on the base, +46 MiB on the fix.
  - Neither build uses more than the other.
- The whole `getDatabase` call is now at worst about 0.23 s on the Note 9, not the expected 0.5 s. The base's single long task was the copy and the plugin frame's read together.

**Deviations**
- The base used `getChatFromIndex` for the unload test, the fix used `getDatabase`. The unload toggle landed 579 ms after the call on the base and 300 ms on the fix, not 150 ms.
- The base's HOME key came 1.9 s after the tap, the fix's 0.65 s.
- Files went in through the in-page File route: the guard's file-chooser verb hit `NotReadableError` on a cleared app.

## Unresolved

- The host copy of `getDatabase` (about 0.1–0.23 s per call on this run) stays one task by MC-11271.
- Auto-fix could not be turned on from this session: the repository is not attached to the session's PR-activity tool. Lane A or the maintainer turns it on.
