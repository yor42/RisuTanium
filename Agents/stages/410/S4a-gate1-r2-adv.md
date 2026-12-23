[REJECT]

# Gate 1 r2 (adversarial): PLAN-S4a r4, #2583 / #410 S4a

Reviewer: independent, read-only. Only this report was written. No tests were run (Gate 1 on a plan); every check is source reading plus grep, on /home/yor42/Projects/RisuTanium-sync4a, HEAD ab25a6f20, untracked plan, rulings and verdicts only.

## Summary

One SUBSTANTIVE finding (the `pull-pending` push stop is placed where a real pull pending never reaches it), four EDITORIAL. Every substantive r1 finding of G1o (S1-S6) and G1a (F1-F4) is closed in the plan and holds against source (table below). MC-15340 to MC-15343 are honoured. The fixes are small and need no new mechanism.

## Evidence checked

- Plan r4 in full; Agents/mc/sync4a.md (MC-15340..15343); DESIGN rows S4a/S4b (D:477-481), 5.2, 5.3 (D:375-400), mutant list (D:684-788); both r1 reports.
- syncPush.ts:265-305 (pushSnapshot, stopOf), 355-440 (pushInSession: precondition 1, recoverPending, precondition 2 `publishCheck`, precondition 4), 485-573 (buildAll); tips.ts:63-70 (publishCheck); baseRecord.ts:15-100.
- base.rs:120-160, 205-240 (begin_push, Pending `rest`); session.rs:240-262; push.rs:1585-1600 (run_recover cleanup site); sink_desktop.rs:100-125, free_space.rs:1-50, view.rs:36-48.
- buckets.ts:30-77 (HASH_NAMED, assetOidFromName); frame.ts:15-110; keyRules.ts:128-145, 219-240; tauriFilesStore.ts:115-130; inlayKeys.ts:1-85 (NODE_MAX_WRITE_KEY_BYTES 117 < TAURI 255, so a meta-key pass implies the body key fits); inlayStore.ts:300-355; contract.ts:70-100 (finish keeps an existing value silently); globalApi.svelte.ts:570-600; busyActions.ts:180-250; rtbRestoreHold.ts:150-158; commit.ts seq lines.

## Round-1 closure check (verified against source, not by the plan's say-so)

| r1 finding | Plan closure | Source check |
|---|---|---|
| G1o S1 / G1a F3c moved asset | step 3.2 routes (a),(b), stage then append, MA36, S4a-MOVEASSET | closed; finish keeps existing value silently (contract.ts:86-92), so route (b) is sound |
| G1o S2 / G1a F1 nested writer | writer opened in key's folder, MA37, folder-rule wrapper in fixtures | closed |
| G1o S3 / G1a F2 hash binding | step 1.6b, MA38, S4a-HASHBIND | closed; HASH_NAMED accepts upper-case hex, same name oid, and MC-15343's fold catches such pairs |
| G1o S4 dirty record | precondition named per row | closed |
| G1o S5 push `internal` | STOP_CODES + early stop | code mapping closed, placement NOT closed: see F1 |
| G1o S6 orphan stage | run_recover cleanup, MA40 | closed |
| G1a F3a INV-REF | S4a-INVREF, MA41 | closed (see E3 for a residual angle) |
| G1a F3b/d, F4 | MA42, MA43, full-listing A-1, MA44 | closed |
| O-5 (unit refs out of pre.omitted) | B3 | verified: every store2 commit is `seq+1` and `checkAuthoritativeBase` compares `seq` (rtbRestoreHold.ts:150-158); accepted |

## Findings

### F1 SUBSTANTIVE (defect; follow-up: fix-in-this-PR; plan-level). The `pull-pending` early push stop sits after precondition 2, so a real pull pending never reaches it

Contract: G1o S5 closure and the plan's own Reachability / Summary claim: "a pending pull from S4a blocks ... the next push with `pull-pending`"; S4a-PUSHSTOP and P13 ("a push over a pull pending stops `pull-pending` before its build"); MA39 ("no early stop before the build").
Plan text: the early stop goes "beside precondition 4 (syncPush.ts:399-402)".
Source: in `pushInSession`, precondition 2 `publishCheck(base?.snapId, view.roots, verifyFailed)` runs at syncPush.ts:395-398, before precondition 4. `publishCheck` is ok only when the single ok tip equals the base (tips.ts:63-70; with no base, only when no other root exists).
State: a pull pending exists only because the target root T is a tip that is not the base (a fast-forward pull, or a join with base null and roots present). So `publishCheck` fails.
Predicted outcome: the push returns `not-fast-forward` with `divergenceCase(...)` and never reaches the `pull-pending` check. The code is dead in every state S4a can create. The `push_begin` refusal is likewise reached only through a later choice flow.
Test consequence: S4a-PUSHSTOP can pass only with a contrived fake (base equal to the sole tip while a pull pending exists), a state production never builds. MA39's "no early stop" half is then killed only in that artificial state; moving the check after precondition 2 in the real state leaves every listed row green.
Wrong outcome: S5's case dialogs would read `not-fast-forward` for a PC that has a half-done pull, and the plan's claim that a pull pending blocks the push with its own code is false.
Closure condition: the plan places the check before precondition 2 (immediately after the record read and `newer` check, before or after `recoverPending`, designer's choice), and S4a-PUSHSTOP uses a real state (target tip not the base, `pull` pending) asserting `pull-pending` and not `not-fast-forward`, with a mutant "check after precondition 2" red. Classification: defect.

### E1 EDITORIAL. Stage-then-append order has no named mutant
The header names "stage synced before its append" a critical contract. S4a-STAGEORDER covers Rust (`sync_file` < publish < reply) and S4a-ORDER covers pending-before-writes. The TS order "stage reply, then `pull_add_replacing`" is only implied by the K9 crash row. Name a mutant "append before stage" (red at K9: appended, not staged). Known-limitation if left.

### E2 EDITORIAL. Inlay present at its re-check with the target's own oid
Step 3.3 "Present" always stages and appends. Step 3.2 says equal assets are skipped. State the same for an inlay whose `inlayPlainOf` already equals `targetOid`, otherwise a `replacing` entry has `preOid == targetOid`, which the S4b predicate (preOid vs targetOid) cannot tell apart. Also say whether staging runs inside `withInlayLock` (a multi-hundred-MB envelope would hold the lock).

### E3 EDITORIAL. S4a-INVREF does not cover two ABSENT refs with one oid
The fixture has K1 equal, K2 absent. An implementation that writes once per unique oid (dedupe in the write loop) writes only one of two absent literal assets sharing bytes, and MA41 does not describe it. Add the arm "K1, K2 both absent, one oid: both written" (P15's second sentence does not cover it).

### E4 EDITORIAL. Scope of the MC-15342 store rule over `omittedList` refs, and size bookkeeping
- Step 1.6a applies the store rule to "every target asset key" but the case-fold set explicitly includes `omittedList` asset refs; whether an omitted ref that fails the store rule stops the pull is unstated (P11, S4a-KEYS do not say). One sentence.
- Size: MC-15341 was ruled at about 6,950. The plan says r3 added about 970 and removed about 150, r4 added 200, giving 7,970 from 6,950, but states 8,450. Name the 480-line step (r2?) so the maintainer-visible total reconciles; the per-commit 1.5x check is the guard either way.

## Other lens results (no finding)

- Races with app writes: asset writes noted, absence re-checked, `finish` keeps an existing value; inlay writes under `withInlayLock` with a meta re-check; busy stops this page's sweeps. A case-insensitive alias of a local key (target `assets/Pic.png`, local `assets/pic.png`) is absent from the exact-key listing but present at the `has` re-check, so route (a) moves it to replacing; correct. MC-15343 rules on target keys only; the aliased-local case is not covered and not required.
- S4a/S4b boundary: `committing`/`landed` written false, no hold, no replacing write, B1-B5 recorded; no scope error against D:479-480.
- Low-space: last pre-check, Cancel closes with `discard`, `free` is the smaller known value, null on both means no ask (precedent syncPush.ts:1007, appFreeSpace). Free bytes under `app_data_dir` and `app_local_data_dir` via `free_bytes_of` (sink_desktop.rs:112-125) as claimed; `app_data_free_bytes` non-unix error confirmed (free_space.rs:34-37).
- MC-15342 key check: create rule equals the writer route's rule; inlay meta key passing implies body key fits (117 < 255).
- MC-15343 case fold: `toLowerCase` on the full key, bucket plus omitted refs, no platform input; mutants MA51-55 cover skip, platform gate, partial naming, last-segment fold and omitted set. Fold residue (U+017F, U+0131) is a stated UNCERTAIN known limitation, not a finding.
- Mutant coverage: MA1-MA55 each appear in exactly one commit list (checked by enumeration); decodeFrame is covered by MA42, MA33, MA47 and shared-code S4a-FRAMEHEAD; INV-REF by MA41; the stage and record rows have mutants in commit 1.
- Two-commit split: sizes sum (3,750 + 4,700 = 8,450; Risks lines agree); S4a-1 is self-contained (wrappers, fake, push stop); commit-2 rows rely on commit-1 fake features that commit 1 lists.

## Maintainer questions (no label)

None. (Advisory, not a question: the MC-15340 ask can wait on the user while saves move `seq`, so S4b may stop with "saved changes while syncing" after a long dialog; the design accepts this for the additive phase already.)

## Rebuttals from the previous round

None filed; r1 findings were answered by revision, not rebutted.

## Simpler path (MC-777, advisory)

None found. The size comes from two-language parity and per-ref crash rows; the split bounds it.

## Limitations

Static review; no Rust or TS test run; Windows rename and NTFS fold behaviour UNCERTAIN as the plan states.
