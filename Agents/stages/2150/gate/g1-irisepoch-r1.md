[EDITORIAL]

# Gate 1 r1: #2796 reads epoch (irisepoch), plan `Agents/stages/2150/PLAN-irisepoch.md`

Reviewer: opus-reviewer (fresh, Gate 1). Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/irisepoch`, branch `claude/irisepoch` at db212c173. Untracked when I read it: `Agents/stages/2150/PLAN-irisepoch.md` (the plan) and `Agents/mc/irisepoch.md` (MC-15870..15872; it appeared during the review and was not written by me). Read-only: I wrote no repository files.

## Summary

The mechanism is sound for the changed contracts. A random token is stored on the record by every switch write. A grant and a run count only under the token they were made under. The hook runs only on a landed pass, and keeps a grant only when the landed record is readable, reading and has the same token. Together these close misses A, B and C and the live-run case, on every path I traced: a direct take, a conflict answered `theirs`, an oracle or defer park followed by a later landing, and a local off-then-on.

The format change is additive and stays v1. Existing writers spread the record and `duplicateAssistant` copies only named keys, so no writer drops the key in a way that matters. `.bin` and `.rtb` neither lose nor invent the key: `.bin` export deletes the list, `.bin` import keeps the page's list by value, and a full `.rtb` carries the tree. Restore and import cannot bring an old token back into live grants, because the importing page reloads and peers stop as `tree-replaced`.

All the findings are EDITORIAL. The plan should be corrected before implementation. None of them invalidates the mechanism or a reproducer's base failure.

The maintainer has already answered PQ-1, PQ-2 and PQ-3 with the recommended options (MC-15871, MC-15872 `Kind: scope cut` with follow-up #2832, and MC-15870). I reviewed against those answers. PQ-1 option C would change my verdict to [REJECT]. Option B would need the run-side check restated (see Options).

## Findings

### E1 (EDITORIAL): Risks does not name a new sync side effect of random tokens
Two pages that make the same switch write at the same time, or two pages that both boot-seed the built-in Iris, used to converge silently. Today they store identical records, so `threeWay` gives `mine == theirs` and the result is `keep` (`fastForward/delta.ts:29-40`). With a fresh uuid on each write, the records differ, so the field parks with `both-changed`. The user then gets a `config:utilityAssistants` conflict question (`prepare.ts:691-695`, a setting-level row with no diff shown).

A related change: a peer's off-then-on of X, combined with this page's own unsaved edit to the list, now raises the same question, where before this page's list was kept silently. That one is the intended visibility of the change.

This is not data loss, and it is rare. A boot seed needs `irisEnabled` true with the built-in absent. `irisEnabled` is opt-in (`accessibilitySettingsData.ts:242`), and a `.bin` import never carries it (`importTree.ts:305`). MC-15870 rules that the seed mints, so this is not a finding against the mechanism.
- Closure: one Risks bullet that names both effects, carried into the PR body as a known limitation.

### E2 (EDITORIAL): the streamed `.bin` import's doc invariant becomes incomplete
`importStream.ts` runs `applyImportOverlay`, and with it the Iris flip, in both passes: in P1b (`importStream.ts:235`) and again in P2 (`:324`). The module header lists every per-pass random value (`importStream.ts:44-46`: "entity ids, repaired chat ids, the placeholder chat's id and time, the manifest's `createdAt`"). The flip's new token becomes one more such value, and the plan never mentions this module.

I checked P2's comparisons against P1b (`importStream.ts:318-347`): CRC and length of the bytes read, minted plugin ids, the incomplete-items signature, `count` and `reused`. The root config unit carries a fresh 36-character uuid in both passes, so the content index can never hold it (`baseContent.ts:12-19` indexes units by digest), and `count` and `reused` stay equal. So this is correct behaviour (reasoned, not executed).
- Closure: the plan names `importStream.ts` as a doc-only edit that adds the flip's token to that list, and Premises carries the reasoning above. A whole-versus-streamed row is optional.

### E3 (EDITORIAL): the test enumeration misses grant-key literals
`grantKey` gains a member, so pnpm check will flag every literal `{ conversationId, assistantId }` that lacks it:
- `src/ts/process/mcp/tests/irisClient.test.ts:306`
- `src/ts/process/mcp/appdata/tests/appDataRun.test.ts:153-155,200`
- `src/ts/process/mcp/appdata/tests/appDataClientAsk.test.ts:209,224`

`irisClient.test.ts` is also outside the rerun list (`src/ts/process/mcp/tests` is not in it). The plan marks the enumeration PARTIAL and relies on pnpm check, so this is a gap in the plan text, not in the safety net.
- Closure: add these files to the expected test edits and `src/ts/process/mcp/tests/irisClient.test.ts` to the rerun list.

### E4 (EDITORIAL): R7 does not kill M13
`stillWanted` reaches `alertConfirm` (`alert.ts:572-574`). It is read only when a queued prompt reaches its turn (`alertPrompts.test.ts:327`), not while a prompt is on screen. R7 answers a question that is already on screen, so M13 survives R7. The plan half-concedes this ("may be equivalent").
- Closure: either list M13 as killed by nothing in the table, with the reason, or add an R7b where the app-data question is queued behind another prompt when the produced list lands, and assert that it is never shown.

### E5 (EDITORIAL): where the producer lives
The header of `assistantRead.ts` says "Nothing here throws ... and nothing here writes" (`assistantRead.ts:2-7`). `withReadsSwitch` builds records to write. The plan allows "or a sibling leaf", so choose the sibling leaf: it imports only `uuid`, and `builtinIrisImport.ts` imports it. The import-graph premises from #2640 (builtinIrisImport → assistantRead + builtinIris → builtinIrisVoice, with no `stores.svelte`) then stay true.
- Closure: the plan names the file and its imports.

### E6 (EDITORIAL): naming collision
`utilityConversation.svelte.ts` already has `readingEpoch` and `readingEpochAtStart` (`:2171`) for the screen-binding latch. The new `readsEpoch` and `epochAtStart` sit in the same statement.
- Closure: name the new local `readsEpochAtStart`, or similar, and keep the two concepts apart in the comment.

## Maintainer questions
- MQ-1 (policy-conflict, non-blocking): a mixed-build page that does both the off and the on with a pre-epoch bundle, such as a stale hosted-Node tab, still leaves another page's grants live. No ruling records acceptance of this residual. MC-15872 covers only the parked window. The plan lists the residual under Out of scope and Risks, and nothing in this design can close it: a new-build page cannot see an old-build page's writes. Minting on "on" narrows it; I checked both orders. An old off followed by a new on mints (R13). A new off followed by an old on keeps the new token. So only old-off plus old-on misses.
  - Ask for, or record, acceptance as a known limitation in the PR body.

## Non-blocking improvements
- Boot seed. A seed with reads off holds no grants until a later "on" mints. A boot seed without a token would keep concurrent boot seeds convergent (E1) and lose nothing. Only the toggle seed (reads on) needs a token. MC-15870 rules "every built-in Iris seed", so this needs a maintainer re-ask. Benefit: no spurious conflict question. Cost: one more asymmetry in I2.
- PQ-1 A side effect. For a non-string token, the reading chips (`UtilityScreen.svelte:876`, `SideChatReadingChip.svelte:18`) still show the assistant as reading while runs read nothing. MC-15871 accepts "the switch still shows the stored on/off". The chips could use the same predicate as the run. Benefit is small and the case is corruption-only.

## Verdict on the attack list (brief)

| Attack | Result | Evidence |
|---|---|---|
| A: off then on inside one pass | closed | The setter mints on both writes (S2), so the landed record differs and `classifyConfig` takes it. The hook's token map drops the grant. Base: D1 `ffAssistantGrants.test.ts:152-161` passes today (executed, see Evidence), which confirms the miss |
| B: the same plus another list edit | closed | The hook already runs on base, and only the token check differs (R2) |
| C: off parks, defers or waits, then the on arrives | closed once a pass lands; the pre-landing window is MC-15872 (scope cut, #2832) | The base stays at A's last landed tree (`index.ts:339-400` returns before apply). The later landed list carries the new token, so the grant drops. A conflict answered `theirs` goes through `takeField` (`prepare.ts:1032-1034`). `mine` and `both` keep A's own list, token and grants (F-MINE, inherited C2) |
| Live run started before | closed | `allowed` compares the live token with the one captured at the synchronous registration step (`utilityConversation.svelte.ts:2164-2188`). `stillAllowed` runs before every scope read (`appDataClient.ts:198`), before every grant (`appDataRun.ts:242`, `appDataClient.ts:270`), in `irisclient.ts:199` and in the card sink (`:2199`) |
| Token collisions | none with uuid; a counter collides (R9, M10) | `uuid` 11.1.1 `v4`: `randomUUID`, falling back to `getRandomValues` (`node_modules/uuid/dist/esm-browser/v4.js`, read) |
| Backup restore or import bringing back an old token | cannot re-match | The importing or restoring page reloads. Peers stop as `tree-replaced` and never fast-forward (`saveLoop.ts:1028-1033`, read) |
| Conflict `mine` / `theirs` | `theirs` drops; `mine` keeps, consistent with the kept state | `prepare.ts:1024-1042` |
| Older-build pages that spread but do not mint | residual only for old-off plus old-on | MQ-1 |
| A writer that drops the key | none for an existing id | Writers of `utilityAssistants` outside tests: `assistantStore.ts:45` (`assign`) and `importTree.ts:382,386`. Every `replaceAt` caller spreads. `duplicateAssistant` and `buildRecord` produce new ids, and `seedBuiltinIris` writes only when the id is absent. Grep `readsAppData` outside tests: 2 writes plus the seed, matching the plan's survey (COMPLETE for that pattern) |
| The hook on a pass that does not land | never runs | `runAfter` runs only after apply, the oracle check and `encoder.fastForward`, and only when `options.apply === undefined` (`index.ts:401-428`). Production passes no `apply` (`bootDispatch.ts:448`) |
| Mint failure ordering | loud, with no half write | The mint comes before `assign`. An "off" whose mint throws has already run the local clear (fail-safe) |
| Node-run modules | safe if E5 is followed | `uuid` imports no page store and no `platform.ts`. `prepare.ts` needs no mint |
| Dirty tracking | unchanged | The key rides in the whole-list `assign` (`assistantStore.ts:44-46`) and in the import commit |

## Premises checked
- P1 CONFIRMED: grep of the grant leaf's callers outside tests. Matches the plan: `appDataRun.ts`, `assistantStore.ts:344,415`, `conversationStore.ts:710,723,742,760`, `prepare.ts:1015,1017`. Tests: `accessibilitySettingsData.irisEnabled.test.ts:88-92`.
- P2 CONFIRMED (re-read `index.ts:339-430`).
- P3 CONFIRMED (`assistantStore.ts` read in full).
- P4 CONFIRMED (`utilityConversation.svelte.ts:1801-1803,2164-2188`). `registerAppDataRun` has one production caller (`:2188`).
- P5: `importTree.ts:378-388` CONFIRMED. I did not open `storeImport.ts:847,966` or `backuplocal.ts:433`: the delete and the warning are unchanged by this plan.
- P6 CONFIRMED for peers (`saveLoop.ts:1028-1033`). The importing page's reload is inherited and I did not re-open it.
- P8 CONFIRMED (resolved `uuid` 11.1.1 source).
- P9 CONFIRMED: `builtinIrisReconcile.ts:104-117`. `irisToggled` is called only from `accessibilitySettingsData.ts:244`, the UI setter, not from every page that receives the synced value.
- P12 CONFIRMED (the `appDataClient.ts` and `appDataRun.ts` call sites above).
- REOPENED by me: `ffAssistantGrants.test.ts` mocks `stores.svelte` with a plain `DBState.db`, so the real setter loads there in the node environment. The import graph, `assistantStore` → `assistantModel`/`builtinIris` → `builtinIrisVoice`, reaches no unmocked page store. `ffFixtures.ts:928-954` (`scheduledImporter`) already shows the swap-`DBState.db`-and-restore pattern that R1, R3 and R13 need. So R1, R3 and R13 fail on the base on an assertion, not on an import (reasoned).

## Reproducers (Gate 1 read)
- R1, R2, R3, R13 and R14 fail on the base on the grant assertion: off-then-on produces a record deep-equal to the base (`setAssistantReadsAppData` spreads, and key order is kept), and `threeWay` keeps it. D1 is executed proof of that. Using the real setter with a scratch DB avoids the shared-memory trap the plan names.
- R4 to R7: on the base the produced list deep-equals the snapshot, so the base run reads on. That is the intended failure. R5 needs the list assigned after the capture step and before the first tool call. The E9 scripted model allows that, so the plan should say where.
- R8 to R12: the extra trailing argument or a missing field gives an assertion failure, not a load failure.
- Mutant table: meaningful, except M13 (E4). M14 is plausibly equivalent: a token mismatch latches in `stillAllowed` before `scopeOf` reads grants, and `appDataOwner.ts:25,53` is reached only through `irisclient.ts:199`'s `stillAllowed`. The plan already records that outcome.

## Options (PQs)
- PQ-1: A (answered) holds. B would let a run whose token is `null` compare `null === null`, so a later build's token change would not latch run-only grants. Choosing B would require `allowed` to compare raw stored values. C (fail open) re-matches `''` grants after a later build's write, which reopens the miss, so I would [REJECT].
- PQ-2: build later (answered, MC-15872) is consistent with the #2755 floor (PLAN.md:52,177). Including it would not change my verdict.
- PQ-3: A (answered). B, the separate field, would bring the two-field landing split the plan describes, so I would ask for a new plan.

## Simpler path (MC-777, advisory)
None found that removes the failure class. A net-no-change write is invisible to a value-based three-way merge, so only a persisted per-write token can make it visible. Any memory-only or hook-only rule either misses A or clears on every peer commit. The token on the record is already the smallest form: no new field, no new dirty dependency, no new fast-forward step. The only trim available is the boot-seed token (Non-blocking improvements).

## Rebuttals from the previous round
None (round 1).

## Evidence
- Executed: `node node_modules/vitest/vitest.mjs run src/ts/storage/tests/store2/ffAssistantGrants.test.ts src/ts/process/mcp/appdata/tests/appDataSessionGrants.test.ts` in the worktree at db212c173. Exit 0, 2 files and 17 tests passed, including D1 (the known miss holds on the base). Node on Windows 11, vitest 4.1.12. Log: `C:\Users\yor42\AppData\Local\Temp\irisepoch\g1-vitest-base.txt`. `git status --short` afterwards showed only the two untracked files listed above.
- Everything else is reasoning from source read at db212c173. Files: `appDataSessionGrants.ts`, `appDataRun.ts`, `assistantRead.ts`, `assistantModel.ts`, `assistantStore.ts`, `builtinIrisImport.ts`, `builtinIrisReconcile.ts`, `prepare.ts:960-1050,691-696`, `delta.ts:29-68`, `index.ts:330-433`, `importTree.ts:296-395,530-570`, `importStream.ts:1-60,160-350`, `baseContent.ts:12-29`, `saveLoop.ts:1011-1040`, `utilityConversation.svelte.ts:1780-1816,2100-2210`, `appDataClient.ts:190-290`, `ffAssistantGrants.test.ts`, `ffFixtures.ts:915-955`, `accessibilitySettingsData.ts:241-246`, `node_modules/uuid/dist/esm-browser/v4.js`.
- Issue #2796 body and its 2026-12-24 comment (`gh issue view`).

## Artifacts
- `C:\Users\yor42\AppData\Local\Temp\irisepoch\g1-r1.md` (this file)
- `C:\Users\yor42\AppData\Local\Temp\irisepoch\g1-vitest-base.txt`
