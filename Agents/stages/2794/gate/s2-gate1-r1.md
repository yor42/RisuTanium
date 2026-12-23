[EDITORIAL]

# Gate 1 review, round 1: RapidCBS S2 plan v1 (#2812)

Reviewer: opus-reviewer (fresh, independent; not the designer). Plan: `C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbs2/plan-v1.md`. Code: worktree `C:/Projects/RisuAI/.claude/worktrees/rcbs2` at 286b3e12a, `git status --short` empty before and after this review. Changed critical contract: save-format (`.bin` export shape; settings-only `.rtb` allowlist). Rulings checked: MC-15703, MC-15704, MC-15707 (all `Kind: product ruling`, Agents/mc/rcbssize.md:25-63); MC-175, MC-223, MC-350, MC-774.

## Summary

The plan is sound on all four failure scenarios in the brief. I checked each against primary source and ran three of them in scratch:
- (a) `.bin` leak. Every `.bin` writer goes through `exportCopyOf`, and T6a fails on 286b3e12a at the intended assertion (executed).
- (b) Settings-only `.rtb`. The key is dropped on write (allowlist), on read (rule map) and again at apply (`CARRIED_FIELDS`). The read side was executed.
- (c) Absent field. It reads off, with no default and no migration.
- (d) Upstream `.bin` import. It ends with the key absent: the page held `true` before the import (asserted) and the key was absent after it, in both arms (executed).

The help-link mechanics also work as claimed. In jsdom with the real sanitizer, the proposed English help text rendered one anchor to the GitHub URL with `target="_blank"`, and a relative href was blanked (executed).

There is no SUBSTANTIVE finding. The findings are four EDITORIAL items for the MC-329 checklist:
- F1: one T5c table cell contradicts the planned row code. A test written as specified would fail against the planned implementation.
- F2: the `.bin` writer enumeration is incomplete. Coverage still holds.
- F3: the fork-to-fork sync path is missing from the plan's path survey. It behaves like `irisEnabled`.
- F4: the predicate collision O1 anticipated has already happened. S3 plan v1 defines `isRcbsEffective` in loader.ts, so the planned JSDoc "read only through `rapidCbsEngineOn`" would be false unless the orchestrator settles which predicate is the single one.

There are no Maintainer questions and no new-risk holds.

## Findings

### F1 EDITORIAL: T5c asserts that the row's condition is false for `useExperimental: 'true'`, but the planned row condition returns `'true'` (truthy)
- Claim. In the plan's T5c row, the test asserts "condition false for undefined/false/'true' and true for true". Step 3 specifies `condition: (ctx) => ctx.db.useExperimental`, copied from `adv.exp.cachePoint`.
- Evidence (executed, scratch `md/payload.test.ts.done`, run5.log: 2 passed). The `adv.exp.cachePoint` condition evaluated over `undefined`, `false`, `'true'` and `true` returns `[undefined, false, 'true', true]`. A T5c written as the table states therefore fails on the plan's own implementation:
  - with `toBe(false)`, it fails on both `undefined` and `'true'`;
  - with `toBeFalsy()`, it fails on `'true'`.

  Source: src/ts/setting/advancedSettingsData.ts:162-163. The shell section is strict: `when: (db) => db.useExperimental === true` (src/ts/setting/advancedShellSettingsData.ts:190).
- Why EDITORIAL and not SUBSTANTIVE:
  - The accepted behaviour is understood: the row shows while "Use experimental" is on (MC-15703), like its sibling rows.
  - The contract is unaffected. `rapidCbsEngineOn` is strict, and the shell section hides the row unless `useExperimental === true`.
  - T5c's purpose is intact. The M6d kill (missing condition, or a condition that is true for `false`) and the M6e kill (section) do not depend on the `'true'` cell.
  - The coder would otherwise meet the contradiction as a red test and have to choose silently.
- Required change (checklist item). Fix the cell one of two ways, and say which in the hand-back:
  - (a) keep the sibling-row condition, and have T5c assert falsy for `undefined` and `false` and truthy for `true`, with no `'true'` case; or
  - (b) use `condition: (ctx) => ctx.db.useExperimental === true`, which matches the section's `when` and the predicate, and keep the table as written.

  Either way, M6d stays killed. (a) is the smaller diff and matches the existing rows.

### F2 EDITORIAL: the `.bin` writer enumeration leaves out the native writer
- Claim. Step 5 lists "SaveLocalBackup :1861, SavePartialLocalBackup :2284, exportThisTabBackup :2315" as the paths covered.
- Evidence. `exportCopyOf` has exactly one caller, `encodeDatabaseWithLateColdStorage` (backuplocal.ts:128). That function has three callers: :1734 (`writeNativeBackup`, :1687), :2152 (full) and :2539 (partial). All three therefore receive the deletion, and so does the V0 block-format branch (`planRisuSaveV0(dbWithoutAccount, ...)`, :146-148), because it encodes the same copied tree. The plan's coverage conclusion is right, but the enumeration omits the native (Android) writer, which is the one that matters most for this fork.
- Required change (checklist item). The hand-back and PR text name the native writer as covered, or state only the single-caller argument.

### F3 EDITORIAL: the path survey does not mention fork-to-fork sync
- Claim. The registry check covers `.bin`, both `.rtb` kinds and storeImport, and marks coverage PARTIAL. It does not mention `src/ts/drive/sync`.
- Evidence. The sync portable form runs the `.rtb` `exportClosure` and restore rules (src/ts/drive/sync/portable.ts:16-24). The store2 config root holds "every field outside `CONFIG_PARTITIONED_FIELDS`, unknown fields included" (src/ts/storage/store2/codec/split.ts:63-64). Sync therefore carries `rapidCbsEngine` exactly as it carries `irisEnabled`, the parity MC-15704 rules ("like irisEnabled"). This is not a contract breach: sync is fork to fork and behaves like a full `.rtb`.
- Required change (checklist item). One line in the PR's compatibility notes: "fork-to-fork sync carries the key, like `irisEnabled` and a full `.rtb`". No code or test change.

### F4 EDITORIAL: the O1 collision has happened, so the planned JSDoc "read only through `rapidCbsEngineOn`" would be false
- Claim. Step 1's JSDoc says the field is "read only through `rapidCbsEngineOn`". O1 says that if S3 defines its own predicate, S2 imports that one instead.
- Evidence. S3 plan v1 (`C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbs3/plan-v1.md:53`, dated 2026-12-23 23:08) already defines `isRcbsEffective(view) = view.useExperimental === true && view.rapidCbsEngine === true` in `src/ts/parser/rcbs/loader.ts`, over a structural `RcbsSettingView`. Its semantics match `rapidCbsEngineOn`. S2 and S3 run in parallel from the same base (DESIGN.md:358), so as written both PRs would ship a predicate. There is no file collision, but there would be two definitions, and the S2 JSDoc would name only one.
- Required change (checklist item, orchestrator decision before coding). Pick one single predicate:
  - S2 keeps `rapidCbsEngineOn` and S3 imports it. The S2 file has only a type import, so S3's loader stays import-pure.
  - Or S2 drops its file, T5b moves to S3's T9 family, and M6's "ungated" half is killed at the row by M6d/M6e (T5c). In that case the JSDoc says "effective only together with `useExperimental === true`" without naming a function.

  See also "Simpler path".

## Coordination (not findings; for the orchestrator)
- C1. The two plans conflict on who adds `setValue` -> `sync()` to the row:
  - S2 O3 says "S3 adds `setValue` -> `sync()`", as DESIGN.md:358 says.
  - S3 plan v1 O2 (rcbs3/plan-v1.md:204, :237) declines it per its brief and recommends S4.

  Neither plan adds it. S2 needs no change, because DESIGN puts the call outside S2 when S2 lands first. The orchestrator should record which stage owns it.
- C2. S3 plan v1 also puts `THIRD_PARTY_NOTICES.md` at the repo root and ships it to `dist/` (rcbs3/plan-v1.md:99). That agrees with S2's O2 path. An in-app relative link would not work: the sanitizer blanks any non-http(s) href (parser.svelte.ts:182-188; executed control below). The absolute GitHub URL therefore remains the working target.

## Verification of the brief's specific questions

| Question | Result | How |
|---|---|---|
| Every `.bin` export goes through `exportCopyOf` | CONFIRMED | Grep over src for `encodeDatabaseWithLateColdStorage`, `startDatabaseGzip(` and `startV0Gzip(` outside tests: only backuplocal.ts:127-148, called at :1734, :2152 and :2539. `bootstrap.ts:329` encodes `{}` (a first-run empty save, not an export). See F2. |
| Another export, sync or portable path carries the key contrary to MC-15704 | NONE contrary | storeImport carry list (storeImport.ts:1021, :1061) has no `irisEnabled` and must not gain this key. importTree keeps the `.bin`'s own database tree apart from the listed carries (importTree.ts:309-432). Sync carries it like a full `.rtb` (F3), which is consistent with the ruling. The server store and Node server have no export of their own (serverExportWriter is a sink). |
| Settings-only `.rtb` drops unknown keys on write and read | CONFIRMED (read side executed) | Write: `buildSettingsRecords` iterates only `SETTINGS_FIELDS` (settingsPayload.ts:445). Read: `FIELD_RULES` comes from `SETTINGS_FIELD_RULES` (:165), and an unknown key gives `dropped++` (:586-590). Apply: `writeMerged` writes only `CARRIED_FIELDS = new Set(SETTINGS_FIELDS)` (rtbSettingsRestore.ts:85, :93-96), a second filter. `useExperimental` is not in the allowlist either (settingsFields.ts:82 is `useExperimentalGoogleTranslator`). Executed: `readSettingsPayload({values:[{key:'rapidCbsEngine',value:true}]})` gives no field and `dropped === 1`. |
| Absent field reads off; no migration or default | CONFIRMED (source) | `prepareDatabase` (database.svelte.ts:96-) has no `useExperimental`/`irisEnabled` default; the only `useExperimental*` default is :683 (`useExperimentalGoogleTranslator`). `setDatabase` is `prepareDatabase` then `setDatabaseLite` (:810-813). There is no Database-key registry forcing classification (grep `Record<keyof Database`, `in keyof Database]`: modelGrid type helper and DISPLAY_DEFAULTS only). |
| Reproducers fail on their named mutants | T6a EXECUTED red on base; others by reasoning | Details under Evidence below. |
| Help-link approach works | CONFIRMED (executed, jsdom, real sanitizer) | Help.svelte calls `alertMd(language.help[key])`. AlertComp renders `ParseMarkdown(a.msg)` (AlertComp.svelte:571-576). markdown-it has `linkify:false` (parserRender.ts:16). The trim purifier allows `a`, and the href hook keeps http(s) with `_blank` and blanks the rest (parser.svelte.ts:182-188, :975-978). The shell row renders `SettingCheck` (ShellSectionsPage -> ShellSettingRow -> settingRegistry), which renders the Help button (SettingCheck.svelte:37-38). ParseMarkdown with no character runs no CBS pass (parser.svelte.ts:931-940). |
| New predicate file in scope | In scope as a technical prerequisite (MC-091), but see F4 | DESIGN S2 (:117) defines "effective on" and M6 names "ungated". The file is not in DESIGN's S2 list (:364); the plan names the widening. The collision with S3's `isRcbsEffective` is real (F4). |
| Copy against ui-copy | Acceptable for Gate 2 copy review; advisory notes below | The label is in sentence case, names the engine and says experimental (MC-15703). The help text states the outcome, uses the established term "CBS" (en.ts has 8 uses, e.g. :1576, :2099) and narrates no safeguard. Neither string has `{`/`}`; productName's `/risu ?ai/gi` does not match "RisuTanium". |

## Evidence (executed)

Every run used `node node_modules/vitest/vitest.mjs run --config <scratch>/vitest.scratch.config.ts` from the worktree. The scratch config merges the worktree's `vitest.config.ts` (root = worktree, `cacheDir` and `test.dir` in scratch). Vitest 4.1.12, svelte 5.61.1 (the worktree's resolved `node_modules`, a junction to `C:/Projects/RisuAI/node_modules`). Snapshot: 286b3e12a, unmodified. Test files lived only in scratch.

1. Mount write-back diagnostic (run2/run3; `mountWrite.svelte.test.ts.done`, happy-dom, real SettingCheck and CheckInput). Hypothesis tested: Svelte's `bind_checked` sets `false` when `get() == null` (svelte/src/internal/client/dom/elements/bindings/input.js:230-238), so rendering the row could write `rapidCbsEngine:false` and falsify R5. Result: REFUTED.
   - Rendering `adv.exp.cachePoint` and the planned row shape over a db without the key left the key absent.
   - Checking the box wrote `true` (a positive control on the same harness).

   R5 holds: rendering writes nothing.
2. Help text through ParseMarkdown (run4; `md/helpLink.test.ts.done`, jsdom, real sanitizer, mocks as in anchorRelSanitize.test.ts). Result: PASS.
   - The proposed English help text gives exactly `[[URL, '_blank', 'third-party notices']]`, and the text contains GPL-3.0-or-later.
   - Control: `[n](THIRD_PARTY_NOTICES.md)` does not keep its relative href.

   This is a diagnostic, not a sanitizer-output test proposal, so MC-239 identity falsification does not apply. The relative-href control shows the hook ran.
3. Settings payload and condition shapes (run5; `md/payload.test.ts.done`, happy-dom). Result: PASS.
   - An unlisted key is dropped and counted.
   - The cachePoint condition returns `[undefined, false, 'true', true]` (F1).
4. T6a on 286b3e12a (run7; `t6a/t6a.svelte.test.ts.done` is a scratch copy of exportIrisHistory.svelte.test.ts with one import re-pointed and the plan's T6a appended).
   - Plan's T6a: FAIL at `expect(Object.hasOwn(written,'rapidCbsEngine')).toBe(false)` (received true). The earlier assertions passed first: status `saved`, summary `[]`, no "RapidCBS" prompt, `written.useExperimental === true`.
   - Existing T-X4: PASS (control).

   So T6a is a genuine reproducer on the base, failing on the intended defect and not on setup. The post-fix pass is not demonstrated here: that needs the implementation, and it is the coder's to show.
5. T6b on 286b3e12a (run8; `t6b/t6b.svelte.test.ts` is a scratch copy of binImportAssistants.svelte.test.ts, generated by `mk6b.cjs`, with the plan's T6b plus a precondition). Result: PASS in both arms (4 passed with E2-T22 as control).
   - After `pageHolds(page, {rapidCbsEngine:true, useExperimental:true})`, `storedDatabase(page).rapidCbsEngine === true`: the real save loop with `flushSync` persisted the new root key.
   - After `loadBin(page, binWith(page, {}))`, the key is `undefined` and there was one reload.

Not executed (reasoning from source):
- T5a/M6a: `??= true` makes `Object.hasOwn` true for `{}`.
- T5b/M6b and M6c: truthiness or an ungated predicate flips the table cells.
- T5c/M6d and M6e: see F1 for the one bad cell.
- T5d/M-L: a string pin.
- T7a/M25: listing the key plus a `bool` rule makes records carry it and the read keep it with `dropped 0`; `FIELD_RULES` is built from `SETTINGS_FIELD_RULES`, so M25 must add both, as the plan says.
- T7b: a copy of rtbPersonaRoundTrip.

Each of these mutant kills is direct from the assertions as specified.

## Accepted limitations checked (no finding)
- MC-15704 parity: a crafted `.bin` holding `rapidCbsEngine: true` keeps it on import, as `irisEnabled` does (importTree.ts:385 reads the tree's own `irisEnabled`). The ruling says "like irisEnabled", and fork exports never write the key. Invariants hold.
- Link 404 until S3 merges: DESIGN:762 leaves the target to the coder. The row has no runtime effect before S3/S4 (I1: S2 adds no reader).

## Maintainer questions
None.

## Non-blocking improvements (advisory)
1. T6b: add the precondition I ran (`expect((await storedDatabase(page)).rapidCbsEngine).toBe(true)` before `loadBin`).
   - Benefit: the guard becomes falsifiable without the optional M24i mutant, and it supplies the "storage persist test" evidence DESIGN.md:364 names: the new root key survives the real save loop.
   - Cost: one line. Executed passing above.
2. Copy (for the Gate 2 copy review):
   - "a faster third-party engine" is a performance claim. A2 is a soft bar measured on one card class, and fallbacks run the JS parser. "an alternative third-party engine" avoids promising speed.
   - "Some cards may display differently" covers display. The MC-15782 Tier C case is a written chat-variable value in a prompt render, so "may render differently" would cover both.

   Both are wording only; no ruling is involved.
3. T5d pins `main` in the URL. That is fine for the fork's single-branch model. If the maintainer later wants per-release accuracy of the notice, a tag URL would be needed. Not needed now.

## Simpler path (MC-777, advisory)
The plan carries no structural complexity. Its one avoidable piece is the duplicate predicate (F4). The simpler mechanism is a single "effective" predicate owned by whichever of S2/S3 merges first, imported by the other. S2's version is the more import-pure home (a type-only `Database` import), so making S3 import `rapidCbsEngineOn` removes the meaning-collision class without new files. Otherwise: none found.

## Artifacts (scratch only, outside every repository)
- `C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbs2/g1scratch/vitest.scratch.config.ts`
- `.../g1scratch/mountWrite.svelte.test.ts.done`, `.../g1scratch/md/helpLink.test.ts.done`, `.../g1scratch/md/payload.test.ts.done`
- `.../g1scratch/t6a/t6a.svelte.test.ts.done`, `.../g1scratch/t6b/t6b.svelte.test.ts`, `.../g1scratch/mk6b.cjs`
- `.../g1scratch/run1.log` to `run8.log`
- A temporary junction `.../g1scratch/node_modules`, pointing to the shared node_modules, was created for package resolution and removed with `cmd /c rmdir`, which removes the link only. The shared `node_modules/vitest/package.json` was confirmed present afterwards.

No repository writes, no git or index operations. The worktree's `git status --short` was empty after the runs.
