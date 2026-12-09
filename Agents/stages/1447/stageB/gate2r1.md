[EDITORIAL]

# Gate 2 round 1: #1447 Stage B implementation (opus-reviewer, [workflow-dispatch:1447b-g2r1])

## Summary
- **Snapshot reviewed.** Worktree `C:/Projects/RisuAI/.claude/worktrees/1447-stage-b`, HEAD 597f4c67089af71eef05da4bb5dff3f77d3af96f, uncommitted.
  - `git status --short`: 32 lines (17 modified, 15 untracked entries).
  - `git diff` is byte-identical to `stageB-tracked.diff` (`cmp`).
  - All 36 files in `stageB-hashes.txt` match by SHA-256, checked at the start and again at the end.
  - I made no repository write. All execution ran on scratch copies.
- **Contracts attacked.** I found no SUBSTANTIVE defect in any of these:
  - save format: the `scripts` key, S-a to S-e, approvals file v1, A-f;
  - persisted read/write/GC: the fourth clear on both `.rtb` paths, seal and release, the revokes on workspace delete, `removeScript` and `updateScript`;
  - security boundary: the Worker closure, and that nothing honours an approval from memory, while sealed, or from a newer or corrupt file.
- **RR re-executed on the base.** B8 and B9 fail on 597f4c670 by the byte assertion: 4 of 4, with `landed` and `installed` reached first. The CG files B3, B4, B14, B15a and B16 leg 1 pass on the base. B16 leg 2 fails there only by `ENOENT`.
- **Mutants.** I ran 26 of my own plus the critical must-runs again on a scratch copy of the change, against the real tests:
  - 22 killed;
  - 4 survived: 2 equivalent (in-step seal checks), 2 test gaps that are not blocking (E3, E7).
  - `svelte-check` exits 0 on the scratch copy, with 0 errors and the same 6 warnings as the session's pre-push run.
- **Seven EDITORIAL findings, no SUBSTANTIVE finding.**
  - Wording that overclaims: E1 and E2 are test titles; E4 is MC-9903 text.
  - Small known limitations: E3 and E7 are test gaps; E5 is indentation; E6 is a top-level `__proto__` key lost on rewrite.

## Findings

### E1 EDITORIAL (class: known-limitation; wording correction)
- **Where:** `src/ts/process/utility/workspace/tests/scriptMutators.svelte.test.ts:271`.
- **Problem:** the case is titled "a bidi control in a parameter description", but its value is `a${LINE_SEPARATOR}b`, which is U+2028 (Zl), not a bidi control. The bidi case is covered on the description, at :263. The assertion is right; the title misnames the class it pins.
- **Correction:** retitle it "a line separator in a parameter description", or use `BIDI` in the value.

### E2 EDITORIAL (class: known-limitation; wording correction)
- **Where:** `src/ts/drive/tests/scriptsNotExported.test.ts`.
- **Title overclaims (:232).** The title says no `.bin` entry holds "the script id", but `absent` (:236) is `['script-approvals', WORKSPACE_ID, SOURCE_MARKER, result.hash]`. `result.scriptId` is returned (:228) and never asserted.
  - Correction: add `result.scriptId` to `absent`, or drop "the script id" from the title.
- **Header names a stage (:8).** The header says "it imports the Stage B script modules". That is a plan label, not an invariant (gates.md comment rule).
  - Correction: "it imports the script modules".
- **No final newline.** The file ends without one (last byte `)`). Its source harness, `grantsNotExported.test.ts`, ends with CRLF.

### E3 EDITORIAL (class: known-limitation; test title overclaims; optional extra leg)
- **Where:** `scriptMutators.svelte.test.ts:429`, "a refused update revokes nothing and writes nothing".
- **Problem:** the test pins only a `duplicate` refusal, which `updateScript` returns before the revoke site. My mutant R-X14 changes `if (result.ok && changed && ...)` to `if (changed && ...)` (workspaceConfig.ts, `updateScript`). Every B2 and B11 file passes with it (SURVIVED, 60/60).
- **Rule left unpinned:** a refusal from `writeScripts` (`scripts-too-large`, `config-too-large`, `config-unreadable`) would then revoke the approval of unchanged content. That violates plan section 3.4: "A refusal assigns nothing and revokes nothing."
- **Current code is correct.** The failure direction is fail-safe: re-approval is needed and there is no consent escape.
- **Correction:** either retitle the test "an update refused as a duplicate ..." or add one leg that kills R-X14. For that leg, approve a script, then make an update whose growth gives `scripts-too-large`, flush, and assert the bytes are unchanged and the `writes.slice(n)` has no approvals key.

### E4 EDITORIAL (class: known-limitation; MC text incomplete)
- **Where:** `Agents/mc/1447-b.md`, MC-9903 (line 20).
- **Problem:** it says "Each read decides one state: absent, ok, newer ... or corrupt". The code has a fifth outcome: a read that throws.
  - `readScriptApprovalsStatus` returns `'read-failed'` (scriptApprovals.ts:224-238).
  - The ordinary write step returns `write-failed` and writes nothing (:166-168).
  - The lookup returns false (:126-128).
  - The plan (section 5, C-8) names this state.
- **Correction:** add "or the read fails, which approves nothing and writes nothing (status `read-failed`)".
- **Other MC claims:** every other factual claim in MC-9900 to MC-9906 matches the code (see "MC entries" below). MC-9907's quoted answer cannot be checked from the sources I can reach (see Open items).

### E5 EDITORIAL (class: known-limitation; style)
- **Where:** `src/ts/drive/tests/rtbRestoreSweepNode.svelte.test.ts:440`.
- **Problem:** the added `clearScriptApprovals` line is indented 8 spaces; its sibling keys at :438-439 and :441 are indented 12. This breaks the "match surrounding style" rule in AGENTS.md.
- **Correction:** re-indent that one line.

### E6 EDITORIAL (class: known-limitation; forward-compat edge, one-line hardening optional)
- **Where:** `src/ts/process/mcp/scriptApprovals.ts:77-80`.
- **Problem:** `decode` copies the other top-level keys into `const extra: Record<string, unknown> = {}` by assignment. A top-level key literally named `__proto__` in an ok v1 file therefore hits the prototype setter. It is not an own key, so `encode`'s `...extra` drops it on the next ordinary write.
- **Executed:** a node probe of the same three lines turns `{"v":1,"approvals":{},"__proto__":{"a":1},"later":2}` into `{"v":1,"approvals":{},"later":2}`.
- **Why not SUBSTANTIVE:** no build writes such a key (A-f limits the file to approval state), and no prototype is polluted, because the spread copies own keys only. Plan section 5 ("any other top-level keys of a read `ok` file kept") holds for every other key.
- **Correction (optional):** `const extra = emptyMap<unknown>()`, matching the null-prototype maps the module already uses.

### E7 EDITORIAL (class: known-limitation; test gap)
- **Problem:** `decode` treats `v` below 1 as corrupt (scriptApprovals.ts:61), as plan section 5 requires. No B6 or B13 fixture has `v: 0` or a negative `v`, so mutant R-X37 (drop `|| data.v < 1`) survives 41/41.
  - With R-X37, a hand-made `{"v":0,...}` file would be honoured and writable.
  - No build writes such a file.
- **Correction (optional):** add `['v below 1', '{"v":0,"approvals":{}}']` to `CORRUPT` in `scriptApprovals.test.ts`.

## Rebuttals from the previous round
None. This is Gate 2 round 1. The Gate 1 rounds are closed: round 3 was `[EDITORIAL]`, and its checklist item R3-E1 is verified below.

## Attack results (brief items 1 to 7)

### 1. Restore paths
- **Install path** (rtbRestoreInstall.ts:337-344):
  - The script clear runs right after `folderSeal = folder.release` and before the installing wait, `stageConnectionKeys` and `clearPluginGrants`.
  - A failure calls `keptStop('nothing-replaced', 'script-approvals-unwritable', ...)`.
  - The stopped branch releases `scriptSeal` after `folderSeal` (:390-395).
  - `landed` and `unconfirmed` release nothing.
- **Boot path** (rtbBootRestore.ts:359-365):
  - The clear runs inside `beforeFirstWrite`, after `folderSeal`, before `deps.clearGrants` and `stageKeys`. A failure sets `grantsText` and returns `false`, which gives `not-started` and then `CANCELLED`.
  - `finally` releases `scriptSeal` in its own try, inside `if (!handedOff)` (:478-482). So it is released on the recovery exit, on `reclassify`, on `blocked`, on the gate throw and on cancel, and held on the first-life reload (`handedOff = true`, :425).
- **Seal on a failed clear:** a failed clear releases its own seal (scriptApprovals.ts:296-298), so a stop leaves nothing sealed.
- **Stale approvals and replaced data:** none. The clear writes the empty v1 file `'unconditional'` without reading (:286-287), so newer and corrupt files are replaced (F10). The seal is set synchronously as the first statement (:282), before `chain.then`.
- **Other callers:** `ForRestore` has no caller outside these two files and the consent modules (Grep over `src`, excluding tests: 4 definitions and 8 wiring or call lines, COMPLETE).
- **Executed:** B8, B9 and B10 pass on the change. Mutants M16, M17, M18b, M70, M78a, M78b, M84 and X35 (clear moved after staging) are all killed (see Evidence).

### 2. Consent material on the Worker side
- **Imports:** no file under `src/ts/process/mcp/script/**` mentions `scriptApprovals`, `scriptRecords` or `consent/` (Grep: 0 matches).
- **B16 leg 1:** it walks value imports transitively from `script.worker.ts`. My mutant X19 adds `import '../scriptApprovals'` to `scriptSandbox.ts`, and the leg kills it.
- **Store module imports:** `scriptApprovals.ts` has only type imports (`ByteStore`, `ToolGrantsClear`). It loads the app store through `await import(...)` inside calls (:25-27).
- **Runtime:** nothing in Stage B sends approvals to a Worker. No dispatch exists yet, and no app code calls `lookupScriptApproval`, `approveScript`, `readScripts` or `scriptHash` (Grep over `src` excluding tests: only the three new or changed modules define or use them; the other hits are unrelated names in apiV3 and StudioRegexPane).

### 3. Forward compatibility
- **Scripts block:**
  - A newer block is refused (`scripts-newer`).
  - Newer and corrupt entries are carried as the stored elements: `oldEntries` holds the live values, and `{...oldScripts, entries}` keeps the block keys and their order.
  - The other config mutators spread `baseOf` (B3 CG passes on the base and after).
  - store2 and `.rtb` carry the record whole (B4 CG).
- **Approvals file:**
  - `writeApprovals` refuses newer (`newer`) and corrupt (`unreadable`) before writing (:155-160).
  - The reset writes only over corrupt.
  - Only the clear writes over anything.
  - S-M53 (drop the newer and corrupt guards) is killed by 21 tests in B6, B2 (f) and B11.
- **Lookups:** every lookup does exactly one `store.read` (B6 read count, raw-write flip). X36 and M76 are killed.
- **While sealed:** lookups return false at both checks. Approve, revoke, workspace removal and reset are refused `sealed` before enqueue. Status returns `sealed`.
- **In-step seal checks:** X7 and X8 remove them, and both survive. They are equivalent: a step enqueued before the seal always runs before the clear's step, and that step then overwrites the file. Only the return value differs.
- **Residuals:** E6 and E7.

### 4. Hash and binding
- **Hashed content:** `scriptHash` hashes `{k:'risu-script/1', name, description, input, source}` (scriptRecords.ts:422-425).
- **Plain inputs only:** the input is the reader's plain copy. `copyScript` (:244-268) builds `properties` with a null prototype and `setOwn`, rebuilds each property as `{type, description?}`, and copies `required`. So no `$state` proxy reaches `encodeCanonicalJson`. The B2 approval legs hash entries read from a `$state` database, and their lookups match.
- **Encoding:** `canonicalJson` sorts keys and accepts null-prototype objects (canonicalJson.ts:84-94). Lone surrogates are escaped by `JSON.stringify` and are never normalised.
- **Fields:** the B5 legs (name, description, parameter description and type, `required` order, source) kill X34 (description omitted).
- **`changed` versus the hash:** in `updateScript`, `changed` uses `sameValue`, which compares objects by key set (as the canonical hash does) and arrays in order (as the hash does). So `changed` is false only when the hash is equal. The possible error is an extra revoke, never a missed one.
- **Revokes:**
  - X28 (input ignored) is killed.
  - Revoke on remove: X32/M25 is killed.
  - Revoke on update: M81 and M82, coder-run.
- **Write chain order:**
  - `writeApprovals` enqueues synchronously (:143-172).
  - `removeWorkspaceScriptApprovals` is `async`, but it calls `writeApprovals` before its first await.
  - X23 delays the revoke's enqueue by one microtask. B11's ok `removeScript` leg kills it.
  - Note: the B2 (a) to (c) legs alone would tolerate X23, because their first post-flush assertion is a lookup, which yields first. This is not a finding, since B11 pins the rule.

### 5. Plan conformance
- **Sections 3 to 6 checked rule by rule against source:**
  - the reader's block rows S1-S10;
  - the per-entry order newer, corrupt, held, ok, each check guarding its own type;
  - the duplicate rules, with newer entries counted;
  - the write caps and read ceilings: `SCRIPT_LIMITS`; 24 KiB `SCRIPTS_BYTES_MAX`, growth only; 64 KiB `CONFIG_LIMITS.configBytes`, unchanged; 8 KiB `schemaWriteBytes`;
  - the refusal types: `ScriptRefusal = ConfigRefusal | 'scripts-newer'`, `scripts-too-large` with `usedBytes` and `limitBytes`, and `ConfigRefusal` unchanged;
  - `cleanScriptDraft`, the mutators, the store API and its states, the clears and the delete call.
- **One deviation:** E6.
- **Checklist R3-E1 (M78):** executed in both forms.
  - The first-life form puts `scriptSeal?.()` before `await held.release(true)`. The B10 first-life leg kills it.
  - The install-landed form puts `scriptSeal?.()` in `case 'committed'`. The B10 landed leg kills it.
  - No `finally` form was run, so no false "survived" is recorded.

### 6. Test meaningfulness
- **RR re-run on the base (scratch `git archive 597f4c670` extraction):**
  - B8 ok: Received is the golden bytes.
  - B8 newer: Received is the `v:2` bytes.
  - B9 ok and B9 newer: the same.
  - Each fails at the `stored()` assertion after `end.kind === 'landed'` and `run() === INSTALLED` passed. That is the intended defect.
- **CG on the base:** B3, B4, B14, B15a and B16 leg 1 pass (12/12 apart from B16 leg 2, which fails with `ENOENT`).
- **Fixtures:**
  - B2 builds its golden block with `addScript`.
  - B6 builds its golden bytes with `approveScript`.
  - B15b builds through `addScript`, `readScripts`, `scriptHash` and `approveScript`.
  - Base-run files seed raw bytes and copy the golden literals.
- **Base-run imports:** no base-run file imports a new module in any form.
- **Comments:**
  - A grep of the added lines for `round|MAJOR|MINOR|mutant|brief|first implementation|previously|no longer|used to`, plus plan IDs, found no history.
  - One plan label: E2 ("Stage B").
  - Test titles carry B-ids, as `F15 / F39` already do in the repository.
- **Session edit to `workspaceDeleteFolder.svelte.test.ts:111`:** the android leg now asserts that `FOLDER_CONSENT_KEY` is never read. That still pins the leg's invariant (android makes no folder-consent read). The wider "no read at all" would now fail for a legitimate reason: delete reads the script approvals file (plan section 5, B11).

### 7. Scope
- **Changed paths:**
  - 8 locale files;
  - `rtbBootRestore.ts`, `rtbRestoreInstall.ts`, `workspaceConfig.ts`, `workspaceModel.svelte.ts` (a module, not a component);
  - 2 new source modules;
  - tests;
  - `Agents/mc/1447-b.md`;
  - `Agents/stages/1447/stageB/`.
- **Excluded paths:** no Stage A file (`src/ts/process/mcp/script/**`, maintenance.ts, checkReleaseDist.mjs), no T6 (#1630) boot file and no `.svelte` component.
- **Behaviour:** nothing lists, advertises, approves or runs a script.
- **Locales:** all 7 keep `${detail}` and the en.ts meaning. Each says:
  - not restored;
  - script approvals not cleared (detail);
  - why the clear is needed;
  - tool and server approvals and folder links already cleared, and folders may need re-choosing;
  - nothing else changed;
  - try again.
- **Placement and parity:** every locale places the key after `restoreFolderClearFailed`. `localeParity` passes (regression run).

### ui-copy review questions (one new string, `restoreScriptsClearFailed`)
1. The rule is risk proportionality for a critical restore failure. The string keeps the partial-completion and unchanged-data distinctions, matching its siblings `restoreFolderClearFailed` and `mcpStdioApprovalsClearFailed`.
2. The key, the `(detail: string)` signature and `${detail}` are unchanged in all 8 files, and parity passes.
3. Nothing is lost.
4. Call sites: `keptStop(..., withCopiedKept(...))` and `grantsText`, then `withCopiedKept` in the boot path. The text is correct there.
5. Nothing is new beyond what the sibling strings already say. R-5 (it names approvals that have no UI yet) is the plan's accepted limitation.
6. Spelling is American, quotes are straight, and the terminology matches the siblings.
7. No test pins the literal: B10 goes through `language.restoreScriptsClearFailed`.
8. Plain text; it renders the same as its siblings.
- Taste only (no finding): the two "so"s in one sentence.

### MC entries (MC-9900 to MC-9907) against code
- **MC-9900:** matches the module comment, scriptRecords.ts:10-27.
- **MC-9901:** matches `isNewerEntry`, `structureIsCorrupt`, `inputIsCorrupt`, `forbiddenCharIn` and `SCRIPT_LIMITS`. "Never approvable" for `held` is a rule for C2, inherited from replan/plan2.md:59.
- **MC-9902:** matches `scriptHash`.
- **MC-9903:** see E4.
- **MC-9904 and MC-9905:** match the clear and both restore paths, as verified and executed above.
- **MC-9906:** matches `deleteWorkspaceNow`, `removeScript` and `updateScript` (void, best effort).
- **MC-9907:** see Open items.

## Evidence
All scratch runs used the repository's own vitest (`node node_modules/vitest/vitest.mjs`) through a `node_modules` junction to `C:\Projects\RisuAI\node_modules`. The junction was removed after the runs (`rmdir`; the target was checked intact).

| Check | Command / input | Result |
|---|---|---|
| Snapshot | `sha256sum` of the 36 files in `stageB-hashes.txt` (CR-stripped list); `git diff` vs `stageB-tracked.diff` | all match, at the start and the end; `cmp` identical |
| Base scratch | `git archive 597f4c670 -- src vite.config.ts vitest.config.ts vitest.setup.ts tsconfig*.json package.json patches public src-tauri/tests docs/design version.json server theme-packs index.html util`, plus the 6 base-run test files copied from the worktree | `g2scratch/base` |
| RR on base | vitest `restoreClearsScriptApprovals.test.ts` | 4/4 fail by `expected '{"v":1/2,"approvals":{"w1":...' to be '{"v":1,"approvals":{}}'` (`g2scratch/base-rr.out`) |
| CG on base | vitest of B3, B4, B14, B15a (grantsNotExported) and B16 | 12 passed; 1 failed: B16 leg 2 `ENOENT ... scriptApprovals.ts` (`g2scratch/base-cg.out`) |
| Change scratch | robocopy of base, the 30 changed or new `src` files overlaid from the worktree, hash-checked | `g2scratch/cur` |
| Targeted on change | vitest of 15 Stage B files | 15 files, 196 tests passed (`cur-run.out`) |
| Regression set | vitest `--maxWorkers 4`: restoreClears*, restoreAuditEntry, restoreKeepsFolderJournal, rtbRestoreInstall*, rtbBootRestore*, rtbRestoreCard, rtbRestoreSweepNode, restoredKeys, utility/workspace/tests, toolGrants, folderConsent, mcp/script, localeParity, the export tests, workspaceConfigTravel | 52/54 files and 1186/1191 tests on the first run. The 5 failures were load timeouts (20 s and 40 s) while svelte-check ran alongside. Re-run alone, the two files pass 51/51 (`regress.out`, `regress2.out`). The session's full pre-push run passed 543/543 files. |
| svelte-check | `svelte-check --tsconfig ./tsconfig.json --threshold error`, 8 GB heap, on `cur` (plus `src-tauri/tauri.conf.json` and `Agents/Tools/save-gen` from the base) | 0 errors, 6 warnings, exit 0 (`svcheck2.out`). The first attempt showed 4 errors only from files missing in my scratch (`svcheck.out`). |
| Mutants batch 1 | `mut/run.mjs`: 21 mutants, exactly-once find, restore byte-checked | `mut/mutants.out`: KILLED M70, X6, X9 (M85), X12, X23, X17, X2 (M15), X19 (M75), X24 (M45), X26 (M18b), X27 (M84), X28, X32 (M25), X34 (M13), X35, X36 (M76), X38. SURVIVED X7 and X8 (equivalent), X14 (E3), X37 (E7). All restored=true. |
| Mutants batch 2 | `mut/run2.mjs`: 5 mutants | `mut/mutants2.out`: KILLED M78a (first life), M78b (landed), M16, M17, M53 (21 tests). All restored=true. |
| `__proto__` probe | node one-liner replicating the `decode`/`encode` extra-key lines | the `__proto__` key is dropped (E6) |

Execution versus reasoning:
- **Executed:** everything in the table above.
- **Reasoned from source, not executed:** the equivalence of X7 and X8; the cross-check of `sameValue` against the hash; the boot `finally` coverage of `reclassify`, `blocked` and gate-throw ends; Worker-side runtime reachability.
- **Not tested:** mocked stores prove nothing about Tauri or Node store behaviour for `consent/script-approvals.json` (P-8 inherited).

## Open items (not findings)
- **MC-9907 quote:** it quotes "Keep it, fix the test (Recommended)". `designer3-brief.md` quotes "Keep it, fix the test" without "(Recommended)". I cannot see the maintainer's AskUserQuestion record; the session should check the exact answer text.
- **Stage handoff:** `Agents/stages/1447/STAGE_B_HANDOFF.md` (plan section 2, carrying the section 15 C2 notes E6, E7, E-d and the copy owed) is not in this snapshot. It is due at the stage boundary.
- **Multi-page seal (for C2):** the seal is per page. Another page of the same profile (Node server tabs) could approve between the clear and this page's reload. The three existing consent stores have the same property, and Stage B has no approve path, so this is not a Stage B finding. C2 should consider it with E-d.
- **Plan wording carried as-is:** the plan's "a draft at every write maximum" (B2) uses 400-point parameter descriptions, because 16 at 512 points exceed the 8 KiB schema cap. That is correct; it is not a defect.

## Artifacts (scratch only, outside the repository)
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\1447b\g2scratch\base\` (base extraction plus 6 base-run test files; junction removed)
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\1447b\g2scratch\cur\` (change copy plus 2 base files for svelte-check; junction removed)
- `...\g2scratch\mut\run.mjs`, `...\g2scratch\mut\run2.mjs`, `...\g2scratch\mut\mutants.out`, `...\g2scratch\mut\mutants2.out`
- `...\g2scratch\base-run.out`, `base-rr.out`, `base-cg.out`, `cur-run.out`, `regress.out`, `regress2.out`, `svcheck.out`, `svcheck2.out`
- This report: `C:\Users\yor42\AppData\Local\Temp\risu-b715\1447b\gate2r1.md`
