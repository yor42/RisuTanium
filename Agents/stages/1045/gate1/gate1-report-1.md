[REJECT]

# Gate 1 review, #1045 plan r1 (opus-reviewer, round 1)

## Summary
- The main mechanism is sound and I could not break it from source. It moves the open, identity check and listing to where the walk runs now, builds the index from the listing, runs a targeted header check, falls back to the JS route with a walk, and closes the job in an outer finally. What I checked: the listing index gives the same entries and names as `indexBackupEntries` on accepted files (headerLength, the <=64-byte name subset, BOM decode, empty file, truncated tail, long names); every L-step comes before `lockCancel` and `assetDeletionSettled`; and Rust `read_page` matches the End/Truncated/overBound/sourceRead claims.
- Blocking: (1) one pre-PONR fallback path is missing from the plan. When the plan call refuses after a ready listing, the JS pass runs over the index built from the listing, with no walk. That contradicts the plan's own "any refusal ... full walk" claim and the MC-6450 wording. (2) The required tests cannot show what the mutant table says they show. vectors.bin has 13 entries, so the targeted set covers every entry, and M6, M7, M8 and M13 survive. T5's decode case cannot reach a ready job. Notes are only recorded under MEASURE, and that collides with the plan's choice of release mode for the route tests.
- Rebuttals from a previous round: none (round 1).
- Token note: the brief says `[ACCEPT]`, but the review-change doctrine names `[APPROVE]`. This report uses the doctrine's token set.

## Findings

### F1 SUBSTANTIVE: a plan refusal after a ready listing runs the JS pass with no walk; the plan does not name or test this
- Follow-up class: fix-in-this-PR.
- Source. Today, when `planNativeImport` returns `fallback`, `nativePlanned` stays null (backuplocal.ts:2572-2590) and the JS pass runs over `backupEntries` (backuplocal.ts:2605 onward; its loop is `for (const entry of backupEntries)`, about line 2676). Under the plan, `backupEntries`, `backupNames`, `scan.index` and `store2Import.entry` all come from the listing on a ready route. `planNativeImport` refuses with `overBound` (the Rust plan memory bound, native_import.rs:490-492), `badKey`, `badOrdinal` or `badState`, and closes the job itself (nativeImport.ts:489-495, 524-526).
- What goes wrong. On this path the JS route runs **without** the full walk. That contradicts the Summary ("Any disagreement or refusal closes the job and runs today's JS route over the same file: full walk"), MC-6450 ("full walk and JS copy") and the brief's scenario (4) (stale native-attempt state reused by the fallback). Its safety equals the native route's (listing plus targeted check), so this is not a new MC-081 hole by itself. The outcome differs from today, though. If a listing framing error survives the check (the residual the plan accepts), the JS pass's per-entry header re-check stops with the changed-file message after it has already written the earlier entries' assets. With today's walk-built index, the same file is restored, or refused before any write.
- Needed in the plan: a row in the failure table and an explicit rule. Recommended rule: on a plan fallback after a ready listing, run `indexBackupEntries` and require its entries and names to equal the listing-derived ones before the JS pass. Nothing has been written yet. If they differ, refuse before any write, or rebuild scan and database from the walk and re-run the decode. Alternative: an explicit statement that this path accepts the listing index under MC-6451. That alternative needs a session ruling, because MC-6450's text says "full walk". Add a route test either way: fake `refuse.set('native_import_plan', 'overBound')` after a ready listing, assert the walk count, the JS commit and no `copy started` note. Add a mutant to match.

### F2 SUBSTANTIVE: the fixtures make the targeted set equal every entry, so M6, M7, M8 and M13 survive the listed tests
- Follow-up class: fix-in-this-PR.
- Evidence (executed): I parsed `src/ts/drive/tests/binGoldens/native-copy/vectors.bin` read-only with node. It has 13 entries, size 1,050,007, end == size. Ordinal 0 is a 68-byte asset name. Ordinal 2 is the 82-byte inlay part. Ordinals 3-9 and 11 are short (<=64). Ordinal 12 is `database.risudat`, the **last** entry. Only ordinals 1 and 10 fall outside (a), (b) and (c). The plan's set: (a) 0 and 12, (b) short names, (c) inlay 2, (d) "16 random ... when fewer remain, all are taken". So every ordinal is checked on vectors.bin and on "vectors + one hand-placed entry".
- Consequences for the mutant table:
  - M7 (database left out) cannot fail T6: the database is also the last entry, (a).
  - M6 (short entries left out) cannot fail T8: the marker entry is taken by (d).
  - M8 (inlay left out) cannot fail T7: (d) again.
  - M13 (MEASURE cross-check skipped) cannot fail T13: an "unsampled asset" does not exist in this fixture, so the release header check catches the compensated nameLength+1/dataLength-1 first, with or without M13.
- The route tests also cannot set the sample: `random` is injected into `openNativeImport`, but `restoreFile` passes the default, so padding the fixture alone would make set membership non-deterministic in route tests.
- Needed: a test seam for the route level (for example a `overrideNativeHeaderSamplesForTests(count, random)`, or (d) taking its count from a test-overridable constant). Also a padded fixture: more than 16 + k filler entries with names over 64 bytes and not inlay-shaped, with every target placed away from first and last and outside the injected picks. Restate each mutant's killing test against that fixture.

### F3 SUBSTANTIVE: T5's "decode throws" case cannot reach a ready listing
- Follow-up class: fix-in-this-PR.
- Evidence (executed parse, above): ordinals 2-12 all lie inside [1,045,911, 1,050,007), which is the last identity window (`sampleOffsets`, nativeImport.ts:295-297: the last window is the file's final 4096 bytes). The database is 64 bytes at offset 1,049,919. T5 tampers "the database body in the page File only". The 8-window identity check (nativeImport.ts:407-419) then sees a sample mismatch and falls back before `ready`, so the test exercises the fallback walk, not "decode failure after ready closes the job". The fake keeps its own `sources` map, separate from the page File (nativeImportFake.ts:110-113).
- Needed: tamper the same database bytes in both the fake source and the page File, so identity agrees and decode fails page-side. Or use a fixture whose database sits outside every window. Then assert slot `none`, flag false and 0 writes.

### F4 SUBSTANTIVE: notes need MEASURE, but the route tests run in release mode; the MEASURE walk hides release-check mutants, and M9/M10 are hidden by later checks
- Follow-up class: fix-in-this-PR.
- Source: `noteImportPhase` -> `noteMeasurePhase` returns at once when `!MEASURE` (importPhaseRing.ts:64-67). The route file's existing note assertions (`notes()` at nativeImportRoute.svelte.test.ts:916, 1068, 1297; for example lines 1020, 1029, 1047, 1252, 1271, 1430) depend on MEASURE being true, which vitest's DEV gives today (measureFlag.ts, `import.meta.env.DEV`).
- Conflicts in the plan:
  1. "hoisted `measureFlag` mock (default false)" removes every note from the route tests, including the existing ones (T18). T11/T13 note distinctions would then be unobservable.
  2. With MEASURE true, the plan's full walk and cross-check run inside the route. That hides release-check mutants: in T8 the walk finds the marker whatever the header set holds.
  3. M9 (end == size dropped) is hidden by the no-database fallback whenever `endEarly` drops the last entry, because the database is last. M10 (`truncated` treated as `end`) is hidden by the end == size check. T9 asserts only "fallback then today's message", so both mutants survive.
- Needed: say which route tests run MEASURE false (walk counter, slot, flag, writes: T1, T2, T3, T4) and which run MEASURE true with the `nowalk` knob (release-check logic with note assertions: T6-T9, T11). Make `endEarly` drop a non-database tail entry. Have T9 and T11 assert the specific notes (`listing ends early`, `listing truncated`).

### F5 EDITORIAL: the shared-file section misstates #1131's files
- Follow-up class: known-limitation (plan text).
- Agents/stages/1131/PLAN.md (in the 1045-plan worktree), lines 75-90. Stage A edits `bootstrap.ts` (a boot follow beside `nativeImportAtBoot`), `store2/maintenance.ts` (its flag joins `shouldStop`), `lib.rs`, `asset_batch.rs` and `native_import.rs` (`pub(crate)` on `file_id`/`meta_of`). Stage B edits "URI arm, lib.rs, eligibility". It lists `nativeImport.ts` as not edited and does not name `checkReleaseDist.mjs`. #1045 says "#1131 A edits backuplocal.ts (export region only) and checkReleaseDist.mjs likely; #1131 B none expected". The only edited file the two share is still `backuplocal.ts`, so the merge rule stands. But P5 (the boot close, `maintenance.ts:92`, the `lib.rs` sweep hold) rests on lines #1131 A changes, so whichever PR merges second must re-verify P5 on rebase, not only re-run tests.

### F6 EDITORIAL: the window for a file that changes during the dialogs gets wider; name it in Risks
- Follow-up class: known-limitation.
- Today the Rust open and identity check come after the scale and left-out questions (backuplocal.ts:2550-2552). Under the plan, the last page-side read before the PONR is the database decode (backuplocal.ts:2469). A file changed in place while the left-out question is open is then caught only by Rust's fstat every 256 entries, or by the commit's `openedFileChanged`, which is after the PONR and after some assets are written. Today the post-dialog identity check would usually fall back, or fail, before any write. This is the same class as a change during the copy (MC-5410 accepts assets before the commit). A cheap option: re-run the 8-window sample, or `openedFileChanged()`, just before `planNativeImport`.

### F7 EDITORIAL: small mapping notes
- Follow-up class: known-limitation (plan text).
- (a) The plan says that after the inner finally's close "the outer finally does nothing then". That holds only after a `closed` answer. After `busy` or a throw, `nativeJob` stays set and the outer finally closes again. That is harmless, but say so.
- (b) A Cancel during the MEASURE walk inside `openNativeImport` would surface as `ExportCancelledError`. The current catch maps any throw through `refusalOf` to `fallback` (nativeImport.ts:449-451), not `canceled`. Map it explicitly to `canceled`.
- (c) After the no-database close, null `nativeJob`, so the walk and the JS route do not carry a closed token.

### F8 EDITORIAL: the plan's two open checks, answered
- `crypto.getRandomValues` is not restricted to secure contexts, and it exists in Node 19+ and in vitest. This is reasoning, not executed.
- The "exactly one message" contract (backuplocal.ts:2519-2525): the outer finally adds no message, and on Tauri routes no exclusive hold exists between `ready` and the inner try (the hold is `!isTauri` only, backuplocal.ts:2496). The inner finally still closes the job first. A throw between `ready` and the inner try propagates to the wrapper's single `backupRestoreFailed` on the `input === null` path (backuplocal.ts:3150-3154), or to the rejected `onchange` handler, the same as today.

## Scenario falsification (brief items)
1. Write before marker-free proof. REFUTED for the planned order (reasoning from source): every listing, streaming, header and database step comes before `lockCancel` (backuplocal.ts:2594) and `assetDeletionSettled` (2603). `saveFirst` (2332) is the current-state save and is unchanged. The plan-fallback path is under F1 (no write before the PONR, but no walk either).
2. Index equivalence. Not refuted for accepted files.
   - headerLength = 8 + nameLength matches `parseBackupEntryHeader` (backupContainer.ts:148-167).
   - The names subset matches the walk's names, <=64 (backupContainer.ts:365-369), and `routingName` uses the same `TextDecoder` decode, BOM stripped (nativeImport.ts:300-304; backupContainer.ts:117-119, 165).
   - Truncated tail: Rust returns `Truncated` -> fallback (native_import.rs:919-962).
   - Names over 64 KiB: `overBound` -> fallback, and the walk accepts them.
   - Empty file: `End` with 0 rows -> no database -> walk -> `backupRestoreFailed` (backuplocal.ts:2401-2403).
   - Off Node, `oversizeBodyBytes` is unused (`nodeRestoreAssetLimit` returns null, backuplocal.ts:651-657; the native gate requires a `tauri` store, 573-588).
3. Job lifecycle. Not refuted:
   - Rust `install` replaces a job that is not copying and refuses `busy` only while copying (native_import.rs:357-364).
   - Boot closes `opened|listed|planned` (nativeImport.ts:683-687).
   - The flag is read only by maintenance `shouldStop` (maintenance.ts:92). The sweep holds while the slot holds a job (lib.rs:393-395).
   - Keep-alive keys on `copying` (native_import.rs:288-296).
   - The `backupLoad` busy entry ends after `restoreSelectedFile` returns (backuplocal.ts:3146-3158, 3164-3173), so the outer finally's close runs before another restore can start.
4. Stale fallback state. F1 covers it. The MEASURE walk reuse is fine: it reads the page File.
5. Desktop arm. No difference found in the plan's mechanism. Header-check slices on the desktop go through `binFileOfSource` reads, so their cost is IPC per slice or cluster, which DV and PC rows should measure.
6. Tests and mutants. F2, F3 and F4. T1, T3 and T4 do fail on the base for the intended reason (the walk is called once, and the open comes after the scale question at backuplocal.ts:2421 vs 2552).

## Simpler path (advisory, MC-777)
- Instead of a new outer `try/finally`, consider moving the existing inner `try` start up to step 3. Its finally already closes `nativeJob` first (backuplocal.ts:3129-3133), and its catch already gives exactly one message for throws. Check that its `restoreInstalled` and `bootEnd` branches stay inert before the PONR. This removes a second close site and the double-close in F7(a).
- The F1 rule ("plan fallback re-walks and compares") is the cheapest way to keep "every JS fallback is walk-backed" true by structure.
- Otherwise none found: the residual (a contiguous, compensated Rust framing error at an unsampled long-named entry) comes from MC-6451's own trade-off, not from the subsystem's structure.

## Evidence
- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1045-plan` at 2cd9cd5ef (`git log -1`). Its only change is untracked `Agents/mc/1045.md`.
- Plan: `C:\Users\yor42\AppData\Local\Temp\risu-b715\1045\PLAN-r1.md` (26,808 B).
- Rulings read: MC-6450..6453 (Agents/mc/1045.md).
- Source reopened:
  - backuplocal.ts: 2280-2620, 3040-3189, 560-600, 640-660
  - nativeImport.ts: whole file
  - backupContainer.ts: 20-434
  - native_import.rs: 330-530, 840-967, 280-306
  - lib.rs: 375-402
  - storeImport.ts: 115-140, 290-325
  - binReader.ts: 100-165
  - importPhaseRing.ts: 64-76
  - measureFlag.ts
  - nativeImportFake.ts: 1-130, 230-250
  - nativeCopyVectors.ts: 80-137
  - nativeImport.test.ts: 175-185, 420-432
  - nativeImportRoute.svelte.test.ts: setup at 740-800 and test names
  - util/checkReleaseDist.mjs: 14
  - Agents/stages/1131/PLAN.md: 70-95
- Executed: a node one-liner (read-only) framing vectors.bin. Output: 13 entries, offsets and lengths as cited in F2/F3, `size 1050007 end 1050007`.
- Not run: vitest, `pnpm check`, cargo. This is a plan gate and no implementation exists. Everything else above is reasoning from the cited source.

## Open items
- F1 needs a designer rule. If it chooses to accept the listing index on a plan fallback, it also needs a session ruling against MC-6450's wording.
- Q1 is resolved by MC-6453 (session reading). I did not re-open it.

## Artifacts
- This file only. No scratch scripts were written. The node parse was inline and read-only.
