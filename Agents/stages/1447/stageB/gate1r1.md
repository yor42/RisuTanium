[REJECT]

# Gate 1 round 1: #1447 Stage B plan (opus-reviewer, [workflow-dispatch:1447b-g1r1])

## Summary
- Under review: `C:\Users\yor42\AppData\Local\Temp\risu-b715\1447b\stageB-plan.md`, sha256 B358D111E1CFE32003173AC3D03CF574F204D37D7A74B456373C61A75E187277 (re-hashed, matches). Source: worktree `C:/Projects/RisuAI/.claude/worktrees/1447-stage-b`, HEAD 597f4c670, `git status --short` empty.
- The design holds against source on every critical contract I attacked: restore order, stop, seal and release on both `.rtb` paths; the store's guarded writes and the newer/corrupt rules; the Worker closure; the format rules S-a to S-e; the forward-compatibility table. The golden hash re-executes with the repository encoder.
- Three SUBSTANTIVE findings, all small and all in the test design or the reader's decision table. None is plan-level in the sense of a mechanism change:
  - S1: B10 sits in the RR file but needs `approveScript`. Under happy-dom, any import of a missing module fails the whole file at transform, so B8/B9 cannot fail by assertion on 597f4c670 with the final file (executed).
  - S2: the designated killer of M70, which is on the must-run list, does not kill it (executed on a model of the plan text).
  - S3: the reader's corrupt list leaves out a non-string parameter description and a non-object `input`/`properties`, so a mistyped entry reads `ok` and is hashable.
- 7 EDITORIAL items. None of C-1 to C-12 needs the maintainer. No previous round, so there are no rebuttals to answer.

## Findings

### S1 SUBSTANTIVE (fix-in-this-PR): B10 in the RR file makes B8/B9 unrunnable on the base
- Plan section 9 rule: "RR files must not import scriptApprovals.ts or scriptRecords.ts, statically or in their `load()`, so the base failure is the byte assertion." But the plan places B8, B9 (RR) and B10 (NM) in the same file, `restoreClearsScriptApprovals.test.ts`. B10 needs `approveScript` in four legs: "`approveScript` ok", "landed -> `approveScript` returns `sealed`", and the boot legs.
- The harness it copies is `// @vitest-environment happy-dom` (restoreClearsFolderConsent.test.ts:1). I executed a probe under the repository's vitest 4.1.12 and vite 8.3.5 (g1scratch/dynimp/run.out). In a happy-dom file, even a dynamic `await import('./missingModule')` inside one test fails the whole file at transform: "Failed to resolve import ... Does the file exist? Plugin: vite:import-analysis". The file's other test, which fails only by assertion, never runs. In a node-environment file, only the importing test fails.
- Consequence: the procedure "write B8, B9 ... first and run them on the unchanged source" works only on an intermediate version of the file. With the final file, Gate 2 cannot re-run B8/B9 against 597f4c670 and see the intended byte failure, which MC-329 and the brief require.
- Correction: keep B8/B9 alone in `restoreClearsScriptApprovals.test.ts`, with no import of the new modules anywhere in it. Move B10 to its own NM file (for example `restoreScriptClearOrder.test.ts`) on the same harness. State in section 9 that the RR file never imports a new module in any form, and add the new file to section 2.

### S2 SUBSTANTIVE (fix-in-this-PR): B7's "synchronous lookup" leg does not kill M70
- M70 ("seal set inside the chain step instead of before the first await") is on the must-run list, and its only killer is "B7 synchronous lookup leg": the clear is called without await, then a lookup of a seeded approval must return false.
- The plan also requires the lookup to return "false if sealed after the read" (section 5; this is what M76 tests). Under the M70 mutant, the clear's step starts one microtask after `chain.then` because the chain is idle, and it sets `sealed` before the lookup's `await import(appStore)` and `store.read` return. The lookup's post-read check then returns false, so the mutant survives.
- Executed on my own model of the section 5 text (g1scratch/m70.mjs, m70.out):

  | Variant | Leg as written | Held-chain leg |
  |---|---|---|
  | Correct code | false | false |
  | M70 mutant | false (survives) | true (killed) |

  The held-chain leg starts an approve whose store write is held, calls the clear without await, then runs the lookup.
- Correction: in B7, hold the chain before calling the clear. Use a pending `approveScript` whose `store.write` waits on a deferred; the precedent is folderConsent.test.ts "a bind queued behind a running step when the seal is set". Then call the clear without await, run the lookup and assert false. Name that leg as M70's killer.

### S3 SUBSTANTIVE (fix-in-this-PR): the reader's corrupt list is incomplete for the schema
- The plan's corrupt (structure) list in section 3.3 names: wrong `type`; property not an object; property `type` outside the four; key not matching; `required` not an array of unique listed keys. It does not name:
  - a parameter `description` that is present but not a string;
  - `input` that is not a plain object;
  - `properties` that is missing or not a plain object.
- None of these is newer: the size check guards its own type. None is held either. I executed the predicate in g1scratch/hash.out: `forbiddenCharIn(5)` returns false and does not throw. An entry such as `{type:'number', description: 5}` therefore reads `ok`. The repository `encodeCanonicalJson` hashes it without complaint (hash.out: `numeric-param-desc-hash 91db4e43...`), so it is approvable and, in C1, advertisable.
- Stage A's `ScriptArgSchema` types the property as `description?: string` (scriptSandbox.ts:26-30). By S-d, a changed value type needs a raised `scripts.v`, so this build must read it as structurally corrupt, not `ok`. The plan's type-only B1 check cannot catch a runtime mistype.
- Correction:
  - Add these items to the section 3.3 list: `input` not a plain object; `properties` missing or not a plain object; a property `description` present and not a string.
  - Add a B1 leg for each, expecting `corrupt`.
  - Add a mutant ("non-string parameter description read ok") killed by that leg.

### E1 EDITORIAL: the boot path does not keep the script seal on a landed recovery exit
- The section 6 table says "landed restore, install or boot: ... seal kept until reload (lookups false, approve `sealed`)". On the boot path the `finally` releases every seal unless `handedOff` (rtbBootRestore.ts:448-463). `handedOff` is set only on the first-life reload (:411). An `installed` result with `entry: 'exit'` (:398-400), which is the folder harness's `bootRig` shape (restoreClearsFolderConsent.test.ts:333-341), releases the seals the same way as for the other three clears.
- B10's "landed -> `approveScript` returns `sealed`" is listed after the boot items and could be read as applying to the boot path, where it would fail.
- Correction:
  - Scope that leg and the table row to the install path and to the boot first-life reload.
  - Say that the boot recovery exit releases the seal as it does for grants, stdio and folder; the file is already empty at that point.
  - While editing, note that the boot header comment (:38-43) names only the tool approvals today. The plan's "Header comment names it" should list all four clears.

### E2 EDITORIAL: an edit that is reverted revives the approval; say so or revoke on update
- `updateScript` keeps `id` and never revokes (section 3.4). Only `removeScript` revokes. The approval for the old hash therefore stays in the file. If the script is edited and then edited back, or an earlier saved version of the profile with the old content is restored (a restore point, not a `.rtb`, so no clear runs), the old approval matches again without a new Approve.
- This is consistent with content-hash binding, and every call still asks (MC-9735), so there is no consent escape. But it is not the literal reading of MC-9736 ("any change voids the approval"), and the plan is silent on it.
- Correction, either:
  - (a) state it as the accepted reading in section 4 or MC-9902: an approval binds `(workspace, id, content)`, and returning to approved content is approved; or
  - (b) have `updateScript` fire `void revokeScriptApproval(ws, id)` when any hashed field changes, as `removeScript` does, compared synchronously by `sameValue` so no hash is needed. Add a B2 leg for it.
- (b) is cheap and makes the MC wording literally true in the ordinary case. Neither needs the maintainer.

### E3 EDITORIAL: T6 (#1630) also edits en.ts and the 7 locales
- The T6 plan (`.claude/worktrees/1630-t6/Agents/stages/1630/PLAN.md`, "Changed": "`src/lang/en.ts`, plus the 7 locales from the translator") adds `savingStoppedStoredUnreadableMessage` near en.ts:5041. Stage B adds its key after :5216 in the same 8 files.
- The anchors differ, so a textual merge should succeed. Still, "Not changed: ... the T6 #1630 files" should name this shared-file overlap so that the second PR to merge rebases and re-runs localeParity. Stage B touches none of T6's boot files (bootDispatch.ts, bootstrap.ts, saveLoop.ts, residency.ts, globalApi.svelte.ts, saveActive.ts, SavePopupIcon.svelte); verified against that list.

### E4 EDITORIAL: B15 changed class from the accepted CG without listing the change
- plan2 B15 was a CG that "passes before and after": a raw seeded file, with no new import. The plan makes it an NM guard that uses `addScript`/`approveScript`, statically imported into the existing grantsNotExported.test.ts, so it can no longer run on the base. The writer-built fixture is a reasonable choice under MC-329.
- Correction: record the change in the C-table, or keep one raw-bytes leg that runs on the base.

### E5 EDITORIAL: approve into a workspace value that is not honoured is unspecified
- Section 5 says a workspace value that is not a plain object "is not honoured and is written back as parsed", and that "approve replaces the entry of that key". What `approveScript(ws, ...)` does when `approvals[ws]` itself is malformed (for example a string) is not stated: refuse `unreadable`, or replace the workspace value.
- Correction: pick one and add a B6 leg.

### E6 EDITORIAL (known-limitation, for C2): the `.bin` leave-out line does not name scripts
- `settingsShellDataLeaveOutWorkspacesConfigured` (en.ts:407) lists "skills, MCP servers, deny rules, a preset or a linked folder". Hooks are already missing from it. The workspace itself is named before export (backuplocal.ts:1024-1031), so MC-223 is met.
- Once C2 lets a user create scripts, consider adding scripts (and hooks) to that line. Nothing to do in B, which stays dormant.

### E7 EDITORIAL (guidance for C2, optional): the hash source
- Section 3.5 should say that an approval's hash is computed from the stored entry as `readScripts` returns it at approval time, never from a UI draft. Otherwise a `cleanScriptDraft` normalisation (for example dropping an empty `required`) would approve a hash that no stored entry has.

## Attack results (brief items 1-7)
1. Restore. Both paths today clear grants, then stdio, then folder (install: rtbRestoreInstall.ts:304-329; boot: rtbBootRestore.ts:330-351). The planned fourth clear goes after the folder clear and before the installing wait, staging and plugin grants (install :331-339) or before `deps.clearGrants(plan)` (boot :352). The stop goes through `keptStop('nothing-replaced', ...)` on install, or through `grantsText` plus `return false`, giving `not-started` and then cancelled, on boot (:359-362). Release runs in the stopped branch (install :375-379) and in the not-handed-off `finally` (boot :448-463). A clear that fails releases its own seal (pattern at toolGrants.ts:444-447 and folderConsent.ts:448-451). The audit keys on `grantsSeal` and is unchanged.
   - The only clear call sites are these two files: a grep for `ForRestore` outside the consent modules and tests returns 6 import or wiring lines, COMPLETE.
   - A newer or corrupt file is overwritten (F10 rule, A-f). No defect found beyond E1.
2. Worker boundary.
   - scriptFolderScan.test.ts (e) pins the closure as exactly `./scriptSandbox`, the glue `?url`, `../serverToolText`, `./scriptPrelude` and `wasmoon`.
   - serverToolText.ts imports only a type (:1).
   - None of script.worker.ts, scriptSandbox.ts, scriptPrelude.ts or serverToolText.ts contains `consent/` (grep, exit 1), so B16 leg 1 passes on the base.
   - scriptApprovals.ts's only planned imports are types plus a dynamic appStore import inside calls.
   - No finding.
3. Format.
   - Every config mutator spreads `baseOf` (workspaceConfig.ts:374-376), and `writeHooks` spreads too (:801-812).
   - `classifyConfig` ignores unknown keys (workspacePolicy.ts:40-60).
   - `.bin` deletes `utilityWorkspaces` (backuplocal.ts:298-299).
   - The newer judgement comes before corrupt at both block and entry, and script mutators refuse `scripts-newer`.
   - Approvals: newer is replaced only by the restore clear (I12).
   - Lookups re-read (B6 read-count and raw-write legs kill M14).
   - The only gap is S3.
4. Hash. Re-executed with the repository canonicalJson.ts (g1scratch/hash.out):
   - golden `931b725c...a82f` matches;
   - property key order does not change the hash; `required` order does; NFC and NFD differ (fail closed);
   - a plain Proxy hashes equal (C-11 is safe either way);
   - `undefined` is refused.
   - The encoder is injective on plain JSON, and the `k` tag separates domains. The edit gap is not canonicalisation but E2 (approved content returning).
5. C-1 to C-12. All checked against source; none is a product or format choice that needs the maintainer.
   - C-1: en.ts:6484-6502 `satisfies Record<ConfigRefusal, string>`, plus four components typing `refusalText(reason: ConfigRefusal)`.
   - C-3: the arithmetic holds; 16 x 512 code points can pass 16 KiB.
   - C-5: folderclient.ts imports `src/lang` (:1) and toolLoop (:5).
   - C-6: the fakes are at rtbBootRestore.test.ts:156-158 and rtbRestoreSweepNode.svelte.test.ts:251 and :438. The other restore tests either mock appStore or already run the real clears unmocked.
   - C-7: en.ts:5216.
   - The 8 KiB schema cap, `ScriptRefusal`, `read-failed` and `invalid` are internal, derived limits. C2 owes their copy.
6. Tests. B8/B9 fail for the intended reason only once S1 is fixed. M70 is not killed (S2). The other must-run mutants have killers consistent with the design: M14, M16, M17, M18, M19, M20, M22, M23, M41, M43, M53, M71, M76 and M78 (install path; see E1). B3, B4, B14 and B16 leg 1 are correctly named CGs.
7. Scope. No Stage A file is touched (`src/ts/process/mcp/script/**`). Of T6's files, only the shared locale files overlap (E3). Nothing lists, advertises or runs a script.

## Simpler path (advisory, MC-777)
None found. The complexity comes from the accepted forward-compatibility contract (newer, corrupt, held, and the version rules) and from following the three existing consent stores. Reusing `liveTarget`, `commitConfig` and the hook-mutator shape, plus the toolGrants store shape, is already the smallest coherent mechanism.

## Evidence
- Reads, with sections:
  - Authority: PLAN.md :1-34 and :106-165; replan/plan1b.md :28-81; plan2.md :30-76 and its B rows; plan3.md :28-42 and the B6, B11 and M53 rows; STAGE_REPLAN_HANDOFF.md; Agents/mc/1447-replan.md; the Stage B lines of STAGE_A_HANDOFF.md.
  - Source: rtbRestoreInstall.ts (whole), rtbBootRestore.ts (whole), toolGrants.ts :1-60 and :280-459, folderConsent.ts :410-460, workspaceConfig.ts :11-60, :285-400, :750-815, :920-980 and :1068-1105, workspaceModel.svelte.ts :1-50 and :180-260, workspacePolicy.ts :25-62, canonicalJson.ts, assetHash.ts :145-170, serverToolText.ts :10-20, scriptSandbox.ts :1-60.
  - Tests: scriptFolderScan.test.ts, restoreClearsFolderConsent.test.ts :1-210 and :320-463, workspaceDeleteGrants.test.ts, hookMutators.svelte.test.ts :1-45, workspaceConfigTravel.test.ts.
  - Strings and cites: en.ts :407, :5205-5218 and :6478-6504; the `restoreFolderClearFailed` anchors in the 7 locales (all match the plan); backuplocal.ts :293-303 and :1000-1040.
  - The T6 plan's file list.
- Executed (Node v24.19.0, vitest 4.1.12, vite 8.3.5; repository files imported read-only, nothing written in any repository):
  - `g1scratch/dynimp/` (rr.test.ts, rrnode.test.ts, vitest.config.mjs, run.out): happy-dom fails the whole file on a missing dynamic import; node fails only the importing test.
  - `g1scratch/hash.mjs` and hash.out: golden hash and the canonicalisation properties.
  - `g1scratch/m70.mjs` and m70.out: the M70 kill model.
- Enumerations:
  - Restore tests that call `installRtbRestore`/`runRtbBootRestore`: 13 files found, 13 checked, COMPLETE for that grep.
  - `ForRestore` call sites outside the consent modules and tests: COMPLETE.

## Open items
- None for the maintainer.
- For the designer: S1 to S3 and E1 to E7.
- O-1 (coder model) is the orchestrator's.

## Artifacts
Everything is under `C:\Users\yor42\AppData\Local\Temp\risu-b715\1447b\g1scratch\`:
- `dynimp\` (vitest.config.mjs, rr.test.ts, rrnode.test.ts, run.out, the `.cache` directory vitest wrote, and a `node_modules` junction to `C:\Projects\RisuAI\node_modules`; remove only the link, never recursively);
- `hash.mjs`, `hash.out`, `m70.mjs`, `m70.out`.

No repository or index writes.
