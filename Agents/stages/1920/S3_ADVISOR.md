BOTTOM LINE: PROCEED WITH AMENDMENTS A1-A10. No stop. A1, A2, A3 and A4 change plan text or tests and must land in the plan before code; A5, A6 and A9 each need one maintainer answer; A7, A8 and A10 add evidence rows.

# #2591 (#1920 S3) senior-advisor challenge: Rule W, settle signature, saf: write advertising, caps, createDir

[workflow-dispatch:saf3-adv-2]. Trigger: standing use (expensive-to-reverse plan before implementation). Plan attacked: `Agents/stages/1920/S3_PLAN.md` r2 in worktree `saf3`.

## Summary

- The design is sound in its main line: the page journal already orders copy, pending entry, native call (`folderUndo.ts:553-611`), and an unknown outcome must leave Rust as a non-code. The plan's key finding is confirmed: `tree_err_code` maps `Unknown` to `Io` (`tree_io.rs:79-80`), the page treats any code as definite (`folderBackend.ts:315`) and then removes the entry and its copy (`folderUndo.ts:608-611`).
- Two findings contradict the plan as written and would mislead a coder:
  1. **Rule W is stated three incompatible ways** inside the plan (A1). The blanket "after `issued`, never a definite code" contradicts the plan's own rows T-S3-R2 (first leg) and T-S3-R6, PLAN r4 N2 and MC-14130.
  2. **A no-copy overwrite is not reachable through the gate** (A2). `folder_write` and `folder_edit` refuse an existing file over 1 MiB before any card (`folderGate.ts:74`, `:223-225`); `noCopy` is set only for delete and move (`:279`). Scenario 12, T-S3-P8 (a), M112, the D-16 `big.txt` leg, S3P19 and S3a.3 row 1 are built on a path that answers "too large" today. The likely coder reaction, lifting the 1 MiB refusal for `saf:`, is an unruled product change.
- The settle signature change as written cannot keep the desktop record rows unchanged (A4); a wrapper gives the same guarantee with zero desktop edits.
- Nothing here overturns MC-15030..15033.

## Scope and evidence

- Read at 7b9454ab6 (worktree `C:\Projects\RisuAI\.claude\worktrees\saf3`, `git rev-parse HEAD` = 7b9454ab654022f8c3516bb814c2d743f240f135; untracked there: `Agents/mc/saf3.md`, `Agents/stages/1920/S3_PLAN.md`).
- Method: source reading only. No test, build, mutant or device run. Every claim below is TRACED from the cited lines unless marked INFERRED or RECALLED.
- Not read: `S1B_PLAN.md`, `S2_PLAN.md`, the gate files, `fake_provider.rs`, `write.rs`, `walk.rs`, the undo classifier, `writeChunked`. Claims that depend on them are marked.
- No repository file was written.

## ROOT CAUSE (where the cost of reversal really sits)

1. **The knowledge "nothing changed" lives inside the `TreeIo` verbs, not in the caller.** S1b already encodes it: `write_open` lists first (`tree_write.rs:198-202`), then for `wt` maps a pre-call Kotlin refusal and a security rejection to definite errors and everything else to `Unknown` (`tree_write.rs:111-125`, `:204-205`; MC-14130 "a refusal raised before the provider call ... security is definite"). A caller-side `issued` flag set before `open_write` cannot see which of those happened, so it must either throw away S1b's proof (everything becomes unknown) or contradict itself. The plan does both in different places.
2. **The one seam map collapses the distinction the journal depends on.** `tree_err_code` is documented as "the one map from the seam's errors to the wire" and its comment says "the consumer keeps the entry pending" (`tree_io.rs:70-80`), which is false for the page (`folderBackend.ts:315`). Any write consumer that reaches for it (S3 by mistake, #410 later) deletes the only copy. A debug assertion does not run in the release APK the device rows and the phone use.
3. **On Android the undo copy changes role.** On desktop a replace is temp plus rename, so the copy only serves Undo. With `wt` the copy is the only recovery from a torn file. Rules that were harmless for Undo-only data (caps eviction, MC-9441's unflushed journal write, a `done` state with no "unverified" mark) now decide file content.

## MISSED INSIGHT

### M1. Rule W contradicts itself (A1)

- S3a.2: `issued=true` is set before `open_write(Replace)`, and "after `issued` ... any `TreeErr` becomes `Unknown` or `Unverified`".
- T-S3-R2 first leg: "wt `refused` pre-call -> definite". That refusal is raised inside `open_write`, after `issued`.
- T-S3-R6: "post-call failure with source listed -> `io`". PLAN r4 N2 (`PLAN.md:82`): after a successful rollback "answer step 2's code, with the entry settled as not applied". MC-14130: "the mapped code is answered only if the exact source name and id are still present". All three are definite codes after a mutating call, which Rule W ("never a definite code") forbids.
- Create: `create_dir_exact` calls run before `issued` (S3a.2 Create), so a definite code after directories were made is allowed (desktop parity) while Rule W's wording and the planned debug assertion say otherwise.
- M97 ("`Revoked` after `issued` answered `root-revoked`" must fail) enshrines the blanket reading and conflicts with MC-14130's "security is definite".
- Consequence of the blanket reading: a grant revoked before the open (a listing or a `SecurityException`, nothing touched) answers outcome-unknown. The entry and a copy of up to 5 MiB then stay pending until a re-pick (`resolveHeld` aborts on `root-revoked`, `folderUndo.ts:361`, `:438-440`), and after MC-15032 they are never evicted. That is the main feeder of the over-cap case in A5.

### M2. The no-copy overwrite of MC-15030 is not reachable (A2)

- `PREVIEW_TEXT_MAX = 1024 * 1024` (`folderGate.ts:74`). For `folder_write`/`folder_edit` an existing file over it returns `FOLDER_TOO_LARGE_TEXT` (`:223-225`) and the body is capped the same way (`:253-255`). A replace always carries `preImage = read.bytes` (`:235`).
- `noCopy = true` exists only in the delete/move branch (`:262-280`); `journalMode` is `off` only when the index is unreadable or newer (`:293-294`).
- So a `saf:` replace is `keep` or `off`, never `no-copy`. The in-place "No undo" card is reachable only with a disabled journal. The undo engine's own no-copy path (`folderUndo.ts:1113`, `:1129`) cannot produce a large in-place overwrite either, because model bodies are at most 1 MiB (INFERRED from the same cap).
- Affected plan text: Requirements 2, S3a.3 row 1 ("larger -> mode `no-copy`, `folderGate.ts:271-294`" cites the delete/move branch), scenario 12, T-S3-P8 (a), M112, D-16 (`big.txt` "refused -> FAIL" would fail on correct code), S3P19, risk "No-copy overwrite", S4 doc line "'No undo' for a phone file over 5 MiB".
- MC-15030 stays valid for the journal-off case. Its "file over the 5 MiB copy limit" leg describes delete and move only, which are not in-place writes.

### M3. A panic in the write body can become a definite `io` (A3)

- `settle_write` maps a join error to `outcome-unknown` (`commands.rs:724-726`) and the record's unwind guard does the same (`write_record.rs:59-74`). Correct.
- The S2 read helper maps a join error to `Code::Io` (`plugin.rs:537-549`). The plan says the Android branches follow "as S2 did for reads". A write body routed through `saf::read`/`blocking` from inside `settle_write` turns a panic after the `wt` open into a definite code. No test or mutant in the plan covers it.

### M4. The settle change is not "desktop unchanged" (A4)

- `settle` takes `impl FnOnce() -> FResult<WriteReply>` (`write_record.rs:116`). 32 call sites match `\.settle(|settle_write(` under `src-tauri/src` (27 of them the record's; 5 are `fake_provider.rs` and unrelated). `write_tests.rs:1075` passes `|_, _| Err(super::Code::Changed)`, and several rows pass `|| Ok(flushed())` (`write_tests.rs:905`, `:914`, `:956`, `:1021`).
- With the body type changed to `Result<WriteReply, WriteFail>`, `Err(Code::Changed)` no longer type-checks. Made generic over `E: Into<WriteFail>`, `|| Ok(flushed())` no longer infers `E`. Either way the CG claim "every existing `write_record`/`command_tests` row passes unchanged" is false (INFERRED from the signatures; not compiled).

### M5. A timed-out call still runs (A7)

- Every provider verb runs on one Kotlin worker thread (`SafTreePlugin.kt:26-28`, `:116-120`). Rust stops waiting after 30 s (`plugin.rs:59`, `:99-101`) and "the call may still complete later" (`wire.rs:45`).
- A hung or queued `openWrite wt` therefore truncates the file after Rust has answered outcome-unknown, and the descriptor is then closed with nothing written (`plugin.rs:78-81`, `SafTreeOps.kt:148-152`): the file ends empty with no writer. Rule W keeps the copy, and boot resolution lists the entry (`folderUndo.ts:444`), so nothing is lost with a copy. With the journal off it is the MC-15030 case.
- The single FIFO worker is what makes this safe within a launch: a later preview or hash queues behind the late call and so observes its effect. That property is load-bearing for S3 and is recorded nowhere as an invariant. A worker pool (a likely #410 throughput change) would let a late truncate land after a later verified write.

### M6. Unverified-as-done and the caps interact (A5)

- A `done` entry is evictable; a `pending` one is not (MC-15032). An unverified entry holds the only good copy exactly like a pending one, but format v1 has no mark for it, so the caps treat it as ordinary history.
- `selectCaps` counts every non-mark entry toward both caps, pending and protected included (`folderUndoPlan.ts:534-539`). With the `pending` tier removed, pending entries that alone reach 50 entries or 50 MiB make every unprotected `done` entry a victim on each append (`capsLink`, `folderUndo.ts:307-326`) without ever bringing the index within the caps. T-S3-P9's second leg ("51 pending + 1 done -> the done id") asserts exactly that futile eviction.
- Combined: with stuck pending entries over the caps, the copy of a file just reported as "did not read back as written" is deleted by the next approved write.

### M7. MC-9441's residual no longer holds on `saf:` (A6)

- `putKey` accepts `flushed === false` (`folderUndo.ts:187-193`) under MC-9441, whose stated residual is "losing an undo entry on a power cut, never file content". The file bytes are always synced before the rename; only the directory flush can be missing (`durable_write.rs:421-467`).
- For an in-place overwrite the residual becomes file content: a power cut after an unflushed journal rename and during the write loses both. Probability on app-private storage is very low, but the recorded rationale is now wrong for `saf:`, and S3-I2 ("durable before the native call") silently depends on it. S3P16 is still INHERITED.

## RECOMMENDED STRATEGY (per challenged item)

### 1. Rule W and unverified settled as done

- Verdict: keep both. Settling `verified:false` as `done` introduces no new journal state: it is what boot resolution produces for a file that is neither pre nor post (`folderUndo.ts:444`), one launch earlier, which MC-13151 asks for.
- Cheaper or safer alternative: none for the rule; a safer shape for enforcing it.
  - **A1.** Replace the `issued` flag prose with one outcome table: operation x step x verb answer -> wire answer -> journal effect. State the rule on journaled paths: a definite code is answered only when `rel` (and `to`) are proven at their pre state, meaning no mutating verb on them was called, or the verb answered a non-`Unknown` error under MC-14130, or a rollback was confirmed. Directory creates are outside the rule. Derive "issued" from verb results (Ok or `Unknown`), not from a flag set before the call. Decide the `SecurityException`-on-`wt` row explicitly (MC-14130 says definite) and re-scope M97 to "after a mutating verb returned Ok or `Unknown`". Say what a verified body followed by a failed recheck answers, and what `flushed` is when `sync` failed.
  - **A3.** Make a post-mutation code unrepresentable instead of asserted: split the Android write body into a pre-check phase that may return a `Code` and a commit phase whose error type has no general `Code` variant (a state-checked "unchanged" result being the only way to produce one). Keep write results away from `tree_err_code` by type, and correct its comment. Add a row and a mutant: a panic inside the Android write body answers `outcome-unknown` (kills "body routed through `saf::blocking`").
- What breaks later if wrong: a definite code after truncation deletes the only copy of a user file; this is silent and not recoverable. The opposite error (too many unknowns) only strands pending entries.
- Evidence to add before code: the A1 table in the plan; T-S3-R2 and T-S3-R9 rewritten from it; the A3 panic row; a T-S3-P3 leg with an empty pre-image (the one case where an unverified file can equal its pre state).

### 2. `WriteFail` and the settle signature

- **A4.** Keep `settle` and `settle_write` with their current signatures as thin wrappers over one new entry that takes the `WriteFail` body. One implementation, exercised by every existing desktop row, no desktop call site or test edited. Same guarantee, and the CG claim becomes true. If the plan keeps the signature change, it must list each edited desktop row and Gate 2 must re-check their equivalence.
- `WriteReply::Written` as a new untagged variant is fine: the type only derives `Serialize` (`write_record.rs:28-33`), so variant order cannot mis-parse.
- What breaks later if wrong: little; this is the cheapest item to reverse. The cost is review surface on a desktop critical-contract suite inside an Android PR.

### 3. Write advertising for `saf:`

- Verdict: proceed after A1-A4. The switch is one line on the page (`advertisedFor.ts:59-61`, the only `saf:` write special case under `src/ts` and `src/lib`) plus the native platform gate (`commands.rs:683`, `:700`), so the code is trivially reversible. Damage is bounded by "every write asks" and by the copy.
- **A2.** Correct the no-copy premise (M2). Reword scenario 12, T-S3-P8 (a), M112 and D-16 to the reachable cases: journal off -> replace with "No undo" plus the in-place line; delete or move of a file over 5 MiB -> `no-copy` as on desktop. Tell the maintainer that MC-15030's size leg does not apply to overwrites. Replacing files over 1 MiB on the phone would be new scope and a new question.
- **A8.** Demonstrate the recovery path, not only the forward path. Undo's restore is itself an in-place `wt` (`folderUndo.ts:1155-1159`). Add: a test where the undo write answers `verified:false` and a follow-up sequence returns either version byte-exact (T-S3-P10 only asserts the stop reason); a device leg D-19 (c), kill during an Undo restore using the same hold.
- **A9.** State the device coverage honestly. All rows run on Note 9 (Android 10). MC-14130 itself notes different name handling on Android 11+, and the daily phone is newer. The design fails safe there (unverified or unknown), but could report every write as unverified. Either ask the maintainer for a Tab S9 smoke (D-15, D-16, D-19 with synthetic data; personal device, always asked) or list Android 11+ under "What is not verified" in the S4 docs.
- What breaks later if wrong: damaged user files on the phone. Not reversible by a code revert.

### 4. Caps never evict pending (MC-15032, implementation only)

- Implementation as planned is correct and minimal (drop the tier at `folderUndoPlan.ts:540`); both callers stay (`folderUndo.ts:315`, `:1311`). At boot the caps run before resolution (`:1311` before `:1339-1343`), which is exactly where base could evict a kill-window entry, so the ruling fixes a real hole.
- **A5.** The over-cap behaviour is undecided and MC-15032's word "skip" is ambiguous: do pending entries count toward the totals? Counting them (the plan's reading, matching the protected-entry precedent at `folderUndoPlan.test.ts:372-376`) lets stuck pending entries erase all Undo history device-wide and, with M6, the copy of an unverified write. Not counting them keeps history and costs disk bounded by the 30-day trim. Recommendation: caps computed over non-pending entries. This is a user-visible trade-off, so one maintainer confirm; then T-S3-P9's second leg asserts the chosen behaviour and a new leg covers "pending bytes over the cap plus one fresh unverified done entry".
- What breaks later if wrong: evicted copies cannot be brought back; the function itself is a pure selector with no format change and is cheap to reverse.

### 5. Kotlin `createDir` in the frozen primitive

- Verdict: proceed. Additive verb; three implementors today (`plugin.rs:319`, `fake.rs:174`, `tests_read.rs:22`) and no `TreeIo` consumer outside `saf_tree` (grep of `src-tauri/src`), so a required trait method is cheap now and better than a default that answers `Unsupported` silently. "Stray directory -> `Unknown`, never deleted" is safe whatever the provider answers.
- The grammar already refuses the characters externalstorage would rewrite (`grammar.rs:48-66`), so a sanitised stray name is not reachable (RECALLED provider behaviour; see Uncertainty).
- **A10.** S3P17 was measured for files (SIZING N-5, N-6); for directories it is inferred. Add a measure-only probe leg: fresh name returns exactly `<parent id>/<name>`; an exact and a case-variant collision; record what comes back. Clean the fixture with adb. Put the directory rows (failure of level 2 after level 1 was made; a definite code with directories left behind) into the A1 table. Note for #410 in the handoff: a stray directory can never be removed by the app (I-7).
- What breaks later if wrong: undeletable stray folders in user storage, one per approved attempt. Annoying, not destructive.

### Cross-cutting

- **A6.** Trace S3P16 on the Android route (every Android body goes through `writeChunked(key, bytes, true)`, `tauriDurableWrite.ts:66-68`; not read here) and record that MC-9441's residual changes for `saf:` overwrites. Maintainer choice, recommended default first: accept an unflushed journal write as today with the corrected residual recorded, or treat it as `copy-failed` for `saf:` replaces.
- **A7.** Record the single FIFO Kotlin worker as an S3 invariant (plan, Kotlin comment, handoff note for #410 and LO-1). Add a fake-provider row: `wt` times out, the truncate lands late, the reply is outcome-unknown, the entry stays pending, and boot resolution lists it with Undo restoring the pre bytes.

## NEXT INVESTIGATION (decidable branches)

1. Security on a `wt` open. If the plan trusts MC-14130 (definite): the pre-mutation revoke answers `root-revoked` and removes the entry; M97 is re-scoped. If it chooses the conservative reading: say so, accept stuck pending entries on revoked roots, and A5 becomes more important.
2. Compile check of the settle change in a scratch copy (`cargo test --lib folder_fs --no-run`). If the desktop rows compile unchanged, A4 is optional; if not (expected), take the wrapper.
3. A scratch vitest row calling the gate with a 6 MiB existing file on a fake backend. Expected: `FOLDER_TOO_LARGE_TEXT`, no card. If a card is returned instead, M2 is wrong and A2 is withdrawn.
4. `writeChunked` durable path. If it syncs the file before the rename like `write_durable`: S3P16 becomes TRACED and only the MC-9441 note remains. If not: stop, S3-I2 does not hold on Android.
5. createDir probe (A10). Exact id on a fresh name: proceed. Any other id shape: `leaf_of` (`tree_write.rs:139-142`) answers `Unknown` for every directory create; re-plan the verb before D-15.
6. D-19 or D-20 answering a definite code, or a lost copy: stop (the plan already says so).

## DO NOT

- Do not lift or bypass the 1 MiB preview refusal to make T-S3-P8 (a) or D-16 pass. It is an unruled product change (a large overwrite with no diff shown) and it creates the dangerous no-copy in-place path that today cannot occur.
- Do not route the Android write body through `saf::read` or `saf::blocking`. Their join-error mapping is `Code::Io` (`plugin.rs:548`).
- Do not apply `tree_err_code` to any result of a mutating verb, and do not rely on a debug assertion to prevent it: the device and phone builds are release builds.
- Do not turn every post-`issued` error into unknown as a shortcut. It discards the S1b proofs, contradicts T-S3-R6 and N2, and fills the journal with pending entries that MC-15032 now keeps.
- Do not replace the single Kotlin worker with a pool, or add a second route to the provider, without re-deriving the late-landing analysis (M5).
- Do not add a journal field to mark unverified entries in this PR. It is a persisted-format change (MC-350 migration) for a case A5 can cover without one.
- Do not delete a stray directory, or add a directory delete to "clean up" (I-7).
- Do not write the S4 doc sentence about files over 5 MiB being overwritten with "No undo"; it describes behaviour that does not exist.

## UNCERTAINTY

- Provider behaviour (externalstorage creating `name (1)` for a taken directory name, rewriting invalid characters, a `SecurityException` always preceding the truncate) is RECALLED from AOSP and from SIZING's file measurements, not verified in this session or on a device for directories.
- M4 is inferred from signatures; not compiled. M2 is a direct read of the gate; not executed.
- I did not read the undo classifier. The claim that a torn `done` entry is offered as a conflict with "restore anyway" rests on MC-8008(2) and the plan, and A8 exists to demonstrate it.
- Whether `fsync` and the verify read behave the same on Android 11+ external storage is unknown (A9). P-3 (free space on a held descriptor) is still unconfirmed (`tree_write.rs:25-26`), so a free-space check before the truncate is not proposed here; it would be a worthwhile follow-up once P-3 is measured, since a full disk is the most likely real cause of a torn write.
- Maintainer questions raised, none blocking the plan revision itself: A5 (do pending entries count toward the caps), A6 (unflushed journal write before an in-place overwrite), A9 (Tab S9 smoke or a "not verified" doc line), plus an information note for A2 (MC-15030's size leg does not apply to overwrites).

## Amendment list

| Id | Amendment | Before code | Needs maintainer |
|---|---|---|---|
| A1 | Outcome table replaces the `issued` prose; Rule W restated on journaled paths; three contradictions resolved; M97 re-scoped | yes | no |
| A2 | No-copy overwrite premise corrected in scenario 12, T-S3-P8 (a), M112, D-16, S3P19, S3a.3 row 1, S4 docs | yes | inform only |
| A3 | Post-mutation code unrepresentable by type; write path kept off `tree_err_code`; panic row and mutant | yes | no |
| A4 | `settle`/`settle_write` kept as wrappers over one new `WriteFail` entry | yes | no |
| A5 | Over-cap behaviour decided and tested (pending counted or not) | before S3b item 7 | yes |
| A6 | S3P16 traced on the Android chunked route; MC-9441 residual recorded for `saf:` | before Gate 1 verdict | yes |
| A7 | Single FIFO worker recorded as an invariant; late-truncate row | with S3a tests | no |
| A8 | Undo's own in-place write: unverified and kill legs (test and D-19 (c)) | with S3b tests and device rows | no |
| A9 | Android 11+ coverage: Tab S9 smoke or "not verified" doc line | before merge | yes |
| A10 | createDir probe leg; directory rows in the A1 table; #410 note | probe before D-15 | no |
