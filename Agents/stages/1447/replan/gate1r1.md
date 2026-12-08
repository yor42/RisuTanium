[REJECT]

# #1447 Gate 1 round 1 (opus-reviewer, fresh): plan1b.md

## Summary
The plan is sound in mechanism: the gate analysis, the dispatch branch placement, the restore-clear ordering on both paths, the `scripts` format rules S-a..S-d and the sandbox allowlist all check out against source at 8ababbf11, and the cited lines I opened are accurate. It is rejected on four SUBSTANTIVE, small, plan-level defects:
1. The settled maintainer decisions O-1..O-4 (MC-9738, MC-9739) were never carried into the plan body: there is no mechanism, stage owner, test or mutant for "Reset script approvals" (corrupt-only, never over a newer file), the script-wins name clash, "Revoke all leaves scripts", or the confirm before removing a readable script.
2. The memory-cap fixtures are wrong under the 32 MiB cap, which I checked by running them: `string.rep('x', 24 MiB)` and even 16 MiB fail with `not enough memory`, so the A4 "24 MiB string -> ok" leg cannot pass. The D4 device row (24 MiB ballast "under the cap", then a hang) would end at once with memory-cap and never reach the hang it is meant to kill.
3. The kill-latency heartbeat cannot reach the harness through the specified seam: `ScriptRunRequest` has no `heartbeatMs`, and the host drops unknown messages. P1/P2/D3 therefore cannot run "heartbeat at 50 ms" against the real built Worker as written.
4. Format contract: a reserved built-in tool name makes an entry *corrupt*. The reserved set grows from build to build, so a later build would class a valid older script as damage and offer its removal. That contradicts the plan's own "corrupt = written by no build" rule (S-b).

None of these needs a mechanism change. Ten non-blocking findings follow.

## Findings

### F1 SUBSTANTIVE, blocking, fix-in-this-PR, plan-level: yes (Requirements, sections 2, 5, 6, Required tests, Mutants)
Settled decisions MC-9738/MC-9739 are recorded only in Open items (plan1b.md:307-311); the body and test table do not implement them.
- O-1 / MC-9738: section 2 (plan1b.md:66-73) lists `approveScript`, `revokeScriptApproval`, `removeWorkspaceScriptApprovals` and `clearScriptApprovalsForRestore`, but no reset writer. Lines 71 and 307 are the only mentions. MC-9738 requires the reset for a corrupt file only, behind a confirm, with a newer file kept. A reset that overwrote a newer file would destroy data a newer build wrote (MC-350, MC-9738). Nothing in the plan pins that.
- O-2 / MC-9739 item 1: section 5 (plan1b.md:122) and stage C1 (runServerTools.ts) mention the clash, but no test row checks that a server tool with a script's name is skipped and counted in `skippedTools` while the script stays offered.
- O-3 / MC-9739 item 2: no row checks that the settings "revoke all" leaves `consent/script-approvals.json` byte-equal.
- O-4 / MC-9739 item 3: U1 (plan1b.md:212) asks for `alertConfirm` only for corrupt removal. Removing a readable script also needs a confirm whose cancel writes nothing.
Smallest fix:
- B gets `resetCorruptScriptApprovals()`. It re-reads the file on the chain and writes an empty v1 file only when the file decodes as corrupt: not absent, not ok, not `v` > 1. It is refused while sealed and returns `newer` / `not-corrupt` refusals.
- Add test B13 (corrupt -> empty v1; newer, ok and absent -> refused with the bytes unchanged; sealed -> refused).
- Add a C1 test for the clash, a C2 CG for revoke-all and a U1 leg for readable-removal confirm and cancel.
- Add mutants: reset over a newer file; server tool kept on a clash; revoke-all clears script approvals; readable removal without a confirm.

### F2 SUBSTANTIVE, blocking, fix-in-this-PR, plan-level: yes (Required tests A4; Device rows D4; Risks)
Executed (q1.mjs, wasmoon 1.16.0, `setMemoryMax(32 MiB)`, allocator tap as in the plan):

| chunk | result | tap trips |
|---|---|---|
| `string.rep('x', 24 MiB)` | `not enough memory` | 2 |
| `string.rep('x', 16 MiB)` | `not enough memory` | 2 |
| 15 MiB | ok | 0 |
| 12 MiB | ok | 0 |

`string.rep` builds its result in a buffer and then copies it, so its peak is about twice the result size. A table.concat of 192 x 64 KiB pieces (12 MiB result) also fails.

Consequences:
- A4's "24 MiB string -> ok" (plan1b.md:179) cannot pass. An implementer who meets the red leg may "fix" the tap or the cap instead of the fixture, and the tap is the security bound.
- D4 (plan1b.md:265) copies the spike's 24 MiB ballast, which the spike ran with no cap. Under the cap each cycle ends with memory-cap, so the kill-cycle leak row never measures a killed hang.
- The approval text "up to ... 32 MiB" (plan1b.md:127) holds as a heap figure, but the largest single string is about 15 MiB.

Smallest fix:
- A4 ok leg: 12 MiB, with an explicit comment that peak is about 2x.
- D4: 12 MiB ballast, or let the D4 harness pass `heapBytes` explicitly and state the choice. The sensitivity check stays.
- Add one Risks line on the 2x peak.

### F3 SUBSTANTIVE, blocking, fix-in-this-PR, plan-level: yes (section 4; P1, P2, D3)
The plan's own text shows the gap:
- The Worker accepts `heartbeatMs` (plan1b.md:108).
- `ScriptHost.run(req)` takes `ScriptRunRequest = {source, args, caps:{timeMs, heapBytes, resultBytes}}` and has no heartbeat or diagnostic field (plan1b.md:110).
- `run` ignores and only counts every message other than `done`/`fail`/`ready`/`mem-trip` (plan1b.md:112).

P1 is specified as "entry importing the real scriptHost ... heartbeat at 50 ms" (plan1b.md:187), and D3 relies on it (plan1b.md:264). As written, the harness can neither ask for heartbeats nor see them.

Even if it could, D3 admits that messages after `terminate()` are discarded, so heartbeats cannot date the stop. The spike's owed observation (Findings-2026-12-07 lines 106, 122) stays unmet.

Smallest fix:
- Add a diagnostic-only option to the host, for example `run(req, signal, diag?: {heartbeatMs, onMessage})`. `scriptTool.ts` never passes it, and a C9-style scan pins that.
- Alternatively, state that P1/D3 post `run` directly to the built worker asset.
- For the PC row, specify a direct run-on observation. The P1 loopback server can send COOP/COEP, so a SharedArrayBuffer counter that the count hook bumps can be read by the page after `terminate()`. Keep CPU windows for the device.

### F4 SUBSTANTIVE, blocking, fix-in-this-PR, plan-level: yes (section 1 per-entry rules; B1/B2)
plan1b.md:33 reserves WORKSPACE_TOOLS, READ_SKILL_TOOL, FOLDER_READ_TOOLS and FOLDER_WRITE_TOOLS names. plan1b.md:57 classes "a reserved name" as **corrupt**. Corrupt is removable through `removeUnreadableScripts` and shown as "can't be read" (plan1b.md:61, :125).

The reserved set is code (advertisedFor.ts:2-3, :34-38) and grows when a build adds a built-in tool. A script that is valid today would then read as damage on the next build, and the UI would invite deleting its source.

The plan's own rule set treats corrupt as "a known key with a value no build writes". This is a value a previous build did write.

Smallest fix: a reserved-name clash is its own state, `name-clash`. It is kept, never offered and never approved, and can be edited (rename) and removed like an ok entry. Add a B1 row: a name that is reserved in this build but was valid in the build that wrote it gives `name-clash`, not corrupt. A block-internal duplicate stays corrupt (no build writes one).

### F5 non-blocking, EDITORIAL, known-limitation
S3 is unreachable. `classifyConfig` returns `unreadable` for any `v !== 1` (workspacePolicy.ts:47-49), so S2 matches first for config `v` > 1 (plan1b.md:48-49, "first match wins"). Both fail closed; only the shown status differs. Fix: put S3 before S2 if "needs a newer version" is the wanted status, else delete S3.

### F6 non-blocking, EDITORIAL, fix-in-this-PR (sandbox defence in depth)
`thread.loadString` calls `luaL_loadbufferx(..., mode = null)`, which accepts binary chunks (wasmoon dist/index.js:101-107). The plan's "no bytecode" (plan1b.md:11, :91, :99) holds today for two reasons:
- The reader and mutators refuse C0 controls, including ESC.
- `stringToUTF8` cannot produce the Lua 5.4 header byte 0x93 alone. Executed: a header-shaped string gives `bad binary format`.

The sandbox module itself does not enforce it. Fix: load with `luaL_loadbufferx(L, buf, size, '=script', 't')` through the raw module export, and add an A2 leg where a source starting with ESC `Lua` gives lua-error. The fixed chunk name also stops the whole source from becoming the chunkname, which wasmoon does when no name is given (index.js:107).

### F7 non-blocking, fix-in-this-PR
Bound the error-message read the same way as the result. wasmoon's error path converts the whole error string with a `'string'`-typed `lua_tolstring` cwrap (index.js:368, :1480). `error(string.rep('x', 15 MiB))` is converted in full in Worker JS before the 1000-point clip (plan1b.md:105). This is bounded by the heap cap but sits outside it. Read at most about 4 KiB through raw `_lua_tolstring` with a length pointer, as for results.

### F8 non-blocking, fix-in-this-PR
Test-coverage gaps for claimed invariants:
- (a) AC1 has no test row. Add a CG: a workspace without `scripts` gives a byte-identical `advertisedFor` output and makes no consent read.
- (b) I8 ".rtb/.bin never carry approvals" has no guard. Follow TS-8/F16 and extend grantsNotExported.test.ts with a seeded `consent/script-approvals.json`.
- (c) A10 lacks "abort while queued: no spawn, `stopped`".
- (d) B8/B9 name the generic install/boot harnesses. `src/ts/drive/tests/restoreClearsFolderConsent.test.ts` is the direct precedent: default clear dependency, `getAppStore` mocked to an in-memory store, both paths. Using it makes the seeded-bytes RR trivially valid at 8ababbf11.
- (e) C9's "`run(` only in scriptTool.ts" is too broad a regex. Name a distinctive identifier.

### F9 non-blocking, fix-in-this-PR
Tag the ok result `tagged(capResult(...), 'ran')`. Otherwise `dispatchOutcome` judges a script's own text: a script returning `Stopped before <name> ran.` reads as `stopped` (mcp.ts:494), and one returning `Error...` or `{"error":...}` reads as `error` (mcp.ts:474-481). This only affects the step outcome, but the result is script-controlled text.

### F10 non-blocking, known-limitation (record it)
The restore clear writes an empty v1 file over a **newer** approvals file (plan1b.md:72). That follows the grants and folder precedents (toolGrants.ts:421-440; restoreClearsFolderConsent M91), not the stdio one (`stdioKept`, rtbRestoreInstall.ts:320). It is also a deliberate exception to MC-9738's "newer kept", and the plan should say so as a derived rule under MC-3415/MC-8522. If the orchestrator reads MC-9738 as covering the restore clear too, it is a maintainer question.

### F11 non-blocking, known-limitation
The memory tap trips on refusals that Lua's emergency GC recovers. Executed (q2.mjs): a 12 MiB string built by `..` concatenation finished in Lua (`12582912`) after 35 refused-then-retried requests (`refuse ... n=8519697` followed by `next-ok ... n=8519697`). Under the plan it reports memory-cap. The plan already calls this conservative (plan1b.md:103, :274). A refinement that trips only when the identical retry is refused too would miss single-refusal errors (Lua's `tryagain` path when it cannot collect), so keeping it conservative is defensible.

### F12 non-blocking, EDITORIAL
- Audit entries for script calls carry `ws: null`: `derivedWs` covers only workspace and folder URLs (toolAudit.ts:239). If the log should name the workspace, extend `derivedWs`.
- The `Agents/Tools/lua-worker/` harness (plan1b.md:140) is not in Stage A's file list (plan1b.md:132).

## Spot-checks of REOPENED premises (source at 8ababbf11, worktree .claude/worktrees/1447-replan)

| Premise | Result | Evidence |
|---|---|---|
| P-2 | CONFIRMED | toolCapability.ts:54, :68, :94-188, :191-213; tests :176-192, :364-367 |
| P-3 | CONFIRMED | toolAuthorize.ts:403-680, including :416-433, :446-470, :523, :526, :533-556, :576, :588, :598, :606, :678. `auditRequired` is read only at :538 (grep, non-test). |
| P-4 | CONFIRMED | mcp.ts:397-435, :467-486, :510-513, :520-557, :563-568, :595-608; gateBypassInventory.test.ts:38-47 |
| P-7 | CONFIRMED | rtbRestoreInstall.ts:86-111, :198-200, :304-339, :375-379, :399-406; rtbBootRestore.ts:75-80, :147-149, :220-226, :326-356, :449-473. The fourth clear slots in after :329 (install) and between :351 and :352 (boot), with no stage between. |
| Other restore paths | CONFIRMED none carries workspaces | rtbSettingsRestore excludes `utilityWorkspaces` (settingsExcludesWorkspaces.test.ts:27-41); `.bin` deletes it (backuplocal.ts:299). |
| P-10 | CONFIRMED | workspaceConfig.ts:21-30, :49-58, :290-376; HOOKS_BYTES_MAX = 24 KiB at hookRules.ts:39 |
| P-11 | CONFIRMED by my own execution | q1/q2: wasmoon 1.16.0; one `'iiiii'` capture per engine; `getmetatable('').__index` is writable. Engine globals: `_G _VERSION assert collectgarbage coroutine debug dofile error getmetatable io ipairs load loadfile math next os package pairs pcall print rawequal rawget rawlen rawset require select setmetatable string table tonumber tostring type utf8 warn xpcall`, so no wasmoon-injected global. |
| P-12 | CONFIRMED | No playwright in package.json, `node_modules/playwright` False, `%LOCALAPPDATA%/ms-playwright` False. `Agents/Tools/chatshell-cdp/launch-chrome.mjs` exists and is the spike's launcher, so it is workable. |
| P-13 | CONFIRMED | hookEngine.ts:17-19; hook `classes` admits `code-run` via `isCapabilityClass` (hookRules.ts:301) |
| P-15 | CONFIRMED | vite.config.ts:74 `worker:`; vitest.setup.ts:9-11 maps the glue URL |
| toolApproval | CONFIRMED | Server labels are hard-coded English (toolApproval.ts:40-94), so the "workspace script" label has no locale obligation by precedent; the no-view path is `alertConfirm` once/deny (:122-125). |

## Stage split and dormancy
- A: dormant. No app importer, tests only.
- B: live in the restore paths, which gain a fourth write and stop. Otherwise there is no UI caller, so it is safely dormant.
- C1: dormant on devices because no approval writer exists. Device rows must drive the built worker asset directly; the plan should say so (see F3).
- C2: carries the UI.
The order and the A/B parallelism hold (disjoint files).

## F-a..F-d and `scripts` forward compatibility
- `hooks` is untouched; B2/B3 guard it.
- S-a..S-d mirror F-a..F-d correctly.
- Every mutator spreads (`baseOf`, workspaceConfig.ts:374-376), so older T4+ builds keep `scripts`.
- Only F4 (reserved names) breaks the newer-versus-corrupt discipline.

## Locales (MC-058)
- B: `restoreScriptsClearFailed` in 8 files by the translator, with localeParity in the same PR.
- C2: about 20-25 keys, plus the F1 reset copy ("Reset script approvals", "update the app") in 8 files.
- C1's model-facing texts are English like the existing tool texts.
This is adequate once F1 adds the reset strings to C2's key list.

## Simpler path (advisory, MC-777)
None found. The complexity comes from the binding decisions: per-call Worker (MC-8520/9737), allocator cap with pcall (MC-9731), device-local hash consent with restore clear (MC-8522/9733). The plan already reuses `capResult`, the consent-store and restore-clear shapes, and the wsmcp gate pattern. F4's fix removes a rule rather than adding one.

## Rebuttals from a previous round
None (round 1).

## Commands run
- PowerShell: listing of %TEMP%/risu-b715/1447r; `git -C <worktree> log --oneline -3` (8ababbf11 HEAD); `git status --short` (`?? Agents/mc/1447-replan.md`); size of `Agents/mc/1447-replan.md`; wasmoon resolution (junction -> .pnpm/wasmoon@1.16.0, package.json version 1.16.0); `Select-String` of package.json, vite.config.ts and vitest.setup.ts; Test-Path for playwright; launch-chrome.mjs header; MC-3415 body line.
- Read: plan1b.md (whole); Agents/mc/1447-replan.md; 1270 PLAN.md :376-411; spike findings (whole); wasmoon dist/index.js :95-124, :395-534; toolAuthorize.ts :395-694; toolCapability.ts :40-239; toolCapability.test.ts :95-194, :355-374; toolPermission.test.ts :30-84; mcp.ts :395-609; toolApproval.ts :40-127; rtbRestoreInstall.ts :40-114, :190-411; rtbBootRestore.ts :318-362, :440-479; rtbSettingsRestore.ts :1-50; settingsFields.ts :195-224; workspaceConfig.ts :15-69, :286-380; workspaceModel.svelte.ts :125-224; advertisedFor.ts; utilityConversation.svelte.ts :1280-1349; toolAudit.ts :155-244; canonicalJson.ts; toolGrants.ts :410-459; gateBypassInventory.test.ts; rtbRestoreInstall.svelte.test.ts :1-80, :240-269.
- Grep: hookWorkspaceIdOf; clear/seal lines in src/ts/drive; utilityWorkspaces in drive; restoreClearsFolderConsent tests; isToolClassified/classifiedInternalUrls/mayHoldAlwaysGrant; auditRequired (non-test); classifyConfig; DENY_TOOL_PATTERN; hookRules constants and `classes`; classifyTool; serverToolText imports; encodeCanonicalJson/sha256Hex; wasmoon luawasm.d.ts/thread.d.ts/index.js for sethook/tolstring/loadString/loadbufferx; workspaceZip config (0 matches); `consent/` across the worktree (first 30 of more, PARTIAL, leads only); config-travel test files (workspaceConfigTravel.test.ts exists).
- Execution (scratch, outside the repository): `node %TEMP%/risu-b715/1447r/g1scratch/q1.mjs <worktree>/node_modules/wasmoon` and `node .../q2.mjs <same>`, both exit 0, on Node v24.19.0 / Windows and wasmoon 1.16.0. Outputs are quoted in F2, F6, F11 and P-11. This is Node V8, not WebView, and no Worker was exercised.

## Artifacts
- C:/Users/yor42/AppData/Local/Temp/risu-b715/1447r/g1scratch/q1.mjs (memory-cap fixtures, binary chunk, string metatable, pcall)
- C:/Users/yor42/AppData/Local/Temp/risu-b715/1447r/g1scratch/q2.mjs (global list, string metatable keys, package.loaded, emergency-GC retry trace)
- This file. No repository writes.
