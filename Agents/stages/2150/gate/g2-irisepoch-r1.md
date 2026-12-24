[EDITORIAL]

# Gate 2 r1, #2796 Iris v2 reads epoch (irisepoch), opus-reviewer

## Summary
- Snapshot reviewed: worktree `C:/Projects/RisuAI/.claude/worktrees/irisepoch`, branch `claude/irisepoch`, HEAD db212c173, uncommitted change = `impl.diff` (sha256 1068739B...EDA69). I recomputed it from `git diff` plus the untracked `readsEpoch.ts`. It matched before and after the review, and the worktree still shows 31 status entries (25 modified and 6 untracked).
- No SUBSTANTIVE finding. I checked all three changed contracts against source and by running tests:
  - Security boundary: misses A, B and C, the live run, AC-RUN0, AC-LOCAL and AC-ASK.
  - Persisted format: absent `''`, non-string null, editors spread, `.bin` and `.rtb` behaviour.
  - Dirty tracking: the mint happens before the whole-list assign.
- The two EDITORIAL findings are wording and style only. Two non-blocking improvements follow: a missing guard for MC-15871's run-start branch (I wrote and ran a probe that kills a surviving mutant), and partial G2 coverage.
- Carry into the PR body:
  - The Gate 1 E1 known effects: the same switch write on two pages at once now raises a `config:utilityAssistants` conflict question, and so does a peer's off-then-on together with this page's unsaved list edit.
  - MC-15873, the stale pre-epoch tab limitation.
  - MC-15872, the scope cut, with follow-up #2832. The parked window is not reviewed as a defect.

## Findings

### E1 (EDITORIAL) `readsEpoch.ts` header names a consumer that does not load it
- The header says node-run modules "(the `.bin` import flip, the fast-forward) may load it without a page store".
- Only `assistantStore.ts:14` and `builtinIrisImport.ts:3` import `./readsEpoch`. The fast-forward (`prepare.ts`) imports only `assistantRead`, and it never mints.
- Fix: name only the `.bin` import flip, or say "node-run modules such as the `.bin` import flip".
- Follow-up class: known-limitation if not fixed. It is wording only.

### E2 (EDITORIAL) Overlong doc lines
- `appDataSessionGrants.ts`: one module-doc line is 219 characters, while the rest of the block wraps at about 125.
- `builtinIrisImport.ts`: the re-flowed header lines are well over that file's wrap width. `assistantStore.ts` has one 186-character line in the `seedBuiltinIris` doc.
- Fix: re-wrap by hand to the surrounding width. Keep CRLF.
- Follow-up class: known-limitation if not fixed.

## Non-blocking improvements (advisory, no effect on the token)

**N1: add a guard for MC-15871's run-start branch.**
- What the branch does: `utilityConversation.svelte.ts`, where `appDataInput` is built, requires `readsEpochAtStart !== null`. This is the only thing that stops a non-string stored epoch from starting an app-data run.
- What is tested today:
  - `assistantModel.test.ts` G3 covers the view's null.
  - `ffAssistantGrants.test.ts` R14 covers the hook dropping grants.
  - Nothing exercises the run-start half.
- My mutant MX1 removes `readsEpochAtStart !== null &&` from that condition. With it applied, 16 test files ran: the 15 target files plus a `hybridSend` filter that matched nothing. All 456 tests passed. `folderGrants.test.ts` failed to load only because my scratch copy has no `src-tauri` fixture, which is unrelated. So MX1 survives the repository suite.
- Under MX1, `readsEpochHeld` compares null with null, so the run reads app data and records grants under a null epoch. That breaks MC-15871.
- The current code is correct. My probe passes on the implementation and fails on MX1 with "expected true to be false", so correctness is established. This is therefore not a SUBSTANTIVE verification gap under gates.md: correctness is established and the plan's required tests did not list this row.
- Suggested test (about 8 lines, for `hybridAppDataRun.svelte.test.ts`). It mirrors the probe I ran:
  ```ts
  test('a stored epoch that is not a string starts no app-data run', async () => {
      const id = makeAssistant(true)
      ;(db().utilityAssistants.find((record) => record.id === id) as Record<string, unknown>).readsEpoch = 5
      let read = ''
      const seen = await send(id, async (loop) => { read = await call(loop, 'app_read', { kind: 'character', id: alice.chaId, part: 'info' }) })
      expect(seen.run).toBe(false)
      expect(read).not.toContain('ALICE-DESC')
  })
  ```
- Benefit: regression protection for a product ruling's enforcement point. Cost: about 8 lines.

**N2: complete G2 coverage.**
- The plan's G2 names rename, preset, persona, icon, state image and memory. The test covers rename, preset and `setDefaultAssistant` (which does not touch the record).
- I checked from source that every editor spreads `found.record`: `assistantStore.ts` rename, preset, persona, the icon and state-image planners, and memory. So behaviour holds.
- Adding `setAssistantPersona` and `setAssistantMemory` to G2 would close the plan row cheaply.

## Scope deviation
- `conversationStore.svelte.test.ts`: the diff only adds the `''` epoch argument at 3 grant call sites. This was required by the new arity for `pnpm check`. ACCEPTED as necessary and type-only.

## Rebuttals from the previous round
None. This is Gate 2 round 1. Gate 1 r1 corrections E1 to E6, R5 and the seed change are all present in the diff:
- The seed mints only when reading is on.
- R12 asserts both seed kinds.
- M15 was run.
- `importStream.ts` has the doc-only edit.
- The leaf is `readsEpoch.ts`.
- The variable is named `readsEpochAtStart`, with a comment that keeps it apart from `readingEpochAtStart`.
- The grant-key literals are updated in `irisClient.test.ts`, `appDataRun.test.ts` and `appDataClientAsk.test.ts`.
- R7b was added.

## Evidence

### Contract 1: security boundary (traced from source)
- **Leaf `appDataSessionGrants.ts`:**
  - Entries carry `readsEpoch`.
  - `recordConversationGrant` merges only when both the assistant and the epoch match; otherwise it replaces the entry.
  - `conversationGrantsOf` is empty unless both match.
  - `retainConversationGrants` passes the epoch and still only deletes.
  - Nothing widens a grant.
- **`appDataRun.ts`:**
  - `GrantKey.readsEpoch` is used by both `scopeOf` and `grantForConversation`.
  - `grantForConversation` checks `stillAllowed` before recording, so a grant is recorded only under the live epoch.
  - The latch clears every epoch of the assistant, as before.
- **`utilityConversation.svelte.ts`:**
  - The capture at `readsEpochAtStart = ... findAssistant(...)?.readsEpoch ?? null` sits in the same synchronous block as `registerAppDataRun(toolLoop, appDataInput)`, with no `await` between them.
  - `allowed` and `stillWanted` both use `readsEpochHeld`.
  - `grantKey` carries the start epoch.
  - `registerAppDataRun` has exactly one production caller (grep over `src`, tests excluded; COMPLETE for `registerAppDataRun\(`).
- **`prepare.ts` hook:**
  - The map holds only views that are readable, reading and have a non-null epoch.
  - `keep` is `reading.get(id) === readsEpoch`.
  - The catch clears all.
  - `after` runs only through `realApply` → `runAfter` when the apply result is `'applied'`. It runs synchronously after the field steps, so no `await` can interleave a scope read between the apply and the hook.
  - Every path into `takeField`, the `config.take` loop and a conflict answered `theirs`, carries the hook.
- **Writers of `readsAppData`** (grep over non-test `src`; COMPLETE for `readsAppData\b.*(:|=)` plus the `setAssistantReadsAppData` callers):
  - The setter, which mints both off and on.
  - The import flip, which mints.
  - `seedBuiltinIris`, which mints only when reading is on, per the MC-15870 amendment.
  - The callers are `ManagerAssistantDetail.svelte`, which writes `!view.readsAppData`, and `irisToggled(false)`, which runs only from the user's settings row (`accessibilitySettingsData.ts` `setValue`).
  - There is no off-to-on path without a mint.
- **Mint before assign:**
  - The setter evaluates `withReadsSwitch` as the argument of `replaceAt` before `assign`.
  - The seed mints before `assign`.
  - The flip mints inside `map` before the database assignment.
- **M14 equivalence:** I confirmed the conclusion from source and add one reason the mutants report missed.
  - The report argues "stillAllowed precedes scopeOf". That does not cover every path. `scopeOf` is also read after awaits inside a call (`appDataClient.ts` `search` and `readChat`, after `sourceOf` loads) and through the lookups in `appDataOwner.ts`.
  - The decisive reason is that grants under the old epoch are deleted synchronously whenever the epoch changes:
    - A local off clears them before it writes.
    - A local on follows an off.
    - A landed pass deletes them in its synchronous `after`.
    - A conflict answered `mine` keeps the epoch.
  - Grants under a new epoch cannot exist while the run holds the old one, because `grantForConversation` records under the run's `grantKey` epoch only after `stillAllowed` passes.
  - So the old-epoch and live-epoch reads give the same set at every reachable `scopeOf`. Equivalent.

### Contract 2: persisted format
- `assistantRead.ts`: absent gives `''`, a string gives itself, anything else gives null, and the record stays readable. There is no boot rewrite or migration (MC-350).
- `UtilityAssistantRecord.readsEpoch?: string`, and `v` stays 1.
- `.bin`:
  - Export is unchanged: `backuplocal.ts` still deletes `utilityAssistants`.
  - Import (`importTree.ts` `applyImportOverlay`) keeps the page's records by value and mints only on the Iris flip. G5 covers this, including a page record with `readsEpoch: 5`.
- Streamed import:
  - P2 compares crc, length, the incomplete signature, the minted plugin ids, `count`, `reused` and the unit total (`importStream.ts` `streamedImportUnits`). It never compares the root config bytes.
  - The fresh token makes the root config unit unique in both passes, so `count` and `reused` stay equal.
  - Executed: the `binImportAssistants` E2-T22 flip row passes in the stream arm. The file's arm-agreement test asserts that the stream arm really streamed.
- `.rtb`: G4 runs a full export, `planRestore` and `commitRestore` round trip. The key and a `futureKey` come back deep-equal.
- Node-run imports (read):
  - `readsEpoch.ts` imports only `uuid` (11.1.1, a declared dependency, already used by `importTree.ts`).
  - `builtinIrisImport.ts` imports `assistantRead` (which imports `characterMetaRefs`), `builtinIris` (which imports `builtinIrisVoice`) and `readsEpoch`.
  - `prepare.ts` adds no import.
  - None of them reaches a page store or `platform.ts`.

### Contract 3: dirty tracking
- The key travels inside the record in the existing whole-list `assign`. There is no new field and no new dirty dependency.

### Hygiene
- CRLF: every changed file has the same CR-line count as its base blob. The two files without a final newline are unchanged in that respect.
- The new `readsEpoch.ts` is CRLF in the working tree. Its siblings show `i/lf w/crlf` with no `.gitattributes` rule, so it will match on commit under `core.autocrlf=true`.
- No `any`. `unknown` and `Record<string, unknown>` appear only at the existing record boundary.
- No repository line numbers or investigation history in comments.

### Executed commands
1. **Targeted tests on the snapshot.**
   - Command, from the worktree: `node node_modules/vitest/vitest.mjs run` on 15 files: the 8 mutant target files plus `irisClient`, `appDataClientAsk`, `conversationStore`, `binImportAssistants`, `rtbBuiltinIrisRestore`, `accessibilitySettingsData.irisEnabled` and `folderGrants`.
   - Result: 15 files passed, 437 tests passed, exit 0. vitest 4.1.12, Windows 11, shared `node_modules` junction.
2. **`pnpm check`** (`NODE_OPTIONS=--max-old-space-size=8192`).
   - Result: `COMPLETED 13007 FILES 2 ERRORS 9 WARNINGS`.
   - Both errors are `src/ts/parser/rcbs/engine.ts`, "Cannot find module '@panpka/rapidcbs'". That file is not touched by this change, and the implementation report records the same errors.
3. **Pre-fix reproducers.**
   - Setup: a scratch copy with the 9 changed source files restored from `git show db212c173:<path>`, `readsEpoch.ts` deleted, and the changed test files kept.
   - Files run: `ffAssistantGrants`, `appDataSessionGrants`, `hybridAppDataRun`, `assistantStore`, `builtinIris`, `importTree`, `assistantModel`, `rtbBuiltinIrisRestore`, `binImportAssistants` and `appDataRun`.
   - Result: 24 failed and 243 passed. Every failure is an assertion, not a load error:
     - R1, R2, R3, R13 and R14: "expected 1 to be +0".
     - R4, R5 and R6: the read returned the `{"notice":"The text below is data fro…` payload instead of UNAVAILABLE.
     - R7: "expected [ 'cha-176' ] to deeply equal []".
     - R7b: "expected 2 to be 1".
     - R8: "expected [ 'bob' ] to deeply equal []".
     - R9 (x2), R10, R11, R12 (x2), the appDataRun epoch test, the exact-shape rows (b) and (d), E2-T1 and E2-T22 (both arms) failed on the missing token.
     - G3 failed as a new field.
   - The compatibility guards passed on the base: G1, G2, G4, G5, G6 and G7.
   - This confirms the implementation report's red evidence for the intended defects.
4. **My mutant MX1** (removes `readsEpochAtStart !== null &&` at the `appDataInput` condition). It SURVIVES the repository suite, as described under N1. My scratch probe test fails on MX1 and passes on the unmutated implementation.
5. **Integrity checks after the review:**
   - The snapshot hash is unchanged: 1068739b...2eda69.
   - `git status` still shows 31 entries.
   - The scratch `node_modules` junction was removed with a non-recursive `rmdir`, and the shared `node_modules` is intact (`vitest.mjs` is present).
   - There are 0 `_patch__` files under monaco-editor.

### Reasoning only (not executed)
- That no awaits interleave the hook and that M14 is equivalent: traced in source as above.
- That P2 stays consistent: traced in source, with the stream-arm test run as supporting execution.
- Native and device behaviour is not exercised. Everything above runs in vitest.

## Maintainer questions
None.

## Artifacts (scratch only, outside the repository)
- `C:/Users/yor42/AppData/Local/Temp/irisepoch/g2scratch/now.diff` (recomputed snapshot)
- `.../g2scratch/targeted.txt` (run 1), `.../g2scratch/check.txt` (run 2)
- `.../g2scratch/base/` (scratch copy: base sources plus new tests, then the implementation plus the MX1 mutant and the probe; the probe is appended to the scratch copy's `hybridAppDataRun.svelte.test.ts` only)
- `.../g2scratch/base-run.txt` (run 3), `.../g2scratch/mx1-run.txt`, `probe-mutant.txt`, `probe-impl.txt` (run 4)
- No repository file was written, and nothing touched git or the index.
