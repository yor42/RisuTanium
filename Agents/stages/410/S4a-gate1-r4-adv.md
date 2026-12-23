[REJECT]

# Gate 1 r4 (adversarial): PLAN-S4a r7, #2583 / #410 S4a

## Summary

- Static review of /home/yor42/Projects/RisuTanium-sync4a, branch claude/sync4a, base ab25a6f20. Only this report was written. No test, mutant or `pnpm check` was run (Gate 1 on a plan).
- Every r3 substantive finding (G3o S1, G3a F1) and every advisor direction (R1-R4, C1-C3, W1-W7) is closed in r7 and holds against source. Details are in "Closure check".
- One new SUBSTANTIVE finding, small, verification-gap (F1). It is one more instance of the status-complete class (PR2) that the advisor named. Two status-returning sources the pull reads have no mapped outcome, row or mutant: `stage_read` (and the writer's `abort`), and the TS mapping of `leaf_head` replies.
- Three EDITORIAL findings. No Maintainer question.
- Streak: rounds 1-3 were substantive rejects, and the advisor escalation was done before r7. This is round 4, so a revision after this verdict needs no further escalation by count. The closure is a handful of table rows, two row arms and mutants, and no new mechanism.

## Closure check (prior findings, against source)

| Finding | Plan closure | Source check | Result |
|---|---|---|---|
| G3o S1: `run_recover` filter widened | N3, T16, S4a-RECOVERPULL, MA72, fake `recover` mirror, MA24 withdrawn, S6 obligation | push.rs:1607 still filters `kind == "push"` and answers `none` before the packs count (push.rs:1603-1612). `recoverPending` acts only on `present` (syncPush.ts:249-256). The recover call is unconditional (syncPush.ts:249), so orphan-stage cleanup (N9) runs on every push run. | CLOSED |
| G3a F1: `damaged` frame outcomes | T3/T7/T8 mapping tables, S4a-FRAME (a)-(d), MA73-MA75, MA92, MA8/33/42 redefined | frame.ts:50-91: `damaged` at the header-length, magic, header CRC, fmt 0, length and payload CRC sites; `too-new` at the fmt, codec, reserved and type sites. The large-leaf route can reach only header reasons, as the plan says (T8). | CLOSED |
| G3o E1-E3, G3a E1-E3 | B7 reworded; `KEY_CAP` inside rule 1 (N13, MA82); S4a-PUSHSTOP no-verify assertion; "when both read"; probe and body vectors | Risks "Key-set residues" (2) matches keyRules.ts:109-111. `free_bytes_of` exists for unix and windows (sink_desktop.rs:106-125). | CLOSED |
| ADV R1-R4, C1-C3 | PR1-PR4, N1-N14, T0-T16, premise check, `pullBeginRefusal`, close assertions | N6 cites tests_session.rs:463-478 and :480-498. I opened them: both dirty the record through a damaged root's `seen`, and the second asserts `discard` writes nothing and an ordinary close writes. | APPLIED |
| ADV W1-W7 | per the plan's disposition list | W2 (T1 arms), W4 (N4/N5), W5, W7 (S5 obligation) verified. W6's arms were listed as examples, "PARTIAL" in the advisor's own words (see F1). | CLOSED except F1 |

Rulings checked: MC-15340 (ask last, discard on Cancel, MA50), MC-15341/15347 (two commits, triggers on the ruled 5,775 / 7,725), MC-15342 to MC-15346 (key-set stop, whole-key NFC+lower fold with no OS input, file/folder pairs incl. local keys, probe before `pull_begin`). No contradiction found. S4a/S4b boundary: `committing`/`landed`/`sideStarted` are written `false`/null, no hold, no base advance, no replacing write; `pull_add_replacing` appends only moved items, as D:396-397 requires. No scope error against DESIGN rows S4a/S4b (D:479-480).

## Findings

### F1 - SUBSTANTIVE (verification-gap; follow-up: fix-in-this-PR; plan-level: "Status tables" T8/T15, "Step 3" stage route, S4a-BIG, S4-MISS/S4-DAMAGED, "Mutants to kill")

- **Governing contract.** The plan's own PR2 ("Status tables lists, for every status-returning source the pull reads, each status with its outcome, its close, the row arm and the mutant ... an arm left out carries its reason") and F23 ("a non-ok status mapped to ok while every 'skipped' mutant dies"). The advisor's W6 sweep named its arm list as examples (PARTIAL), not complete.
- **Sources with no arm or mutant.**
  1. `stage_read` (N8, step 3.2 and 3.3, any additive asset or inlay above `READ_OBJECT_CAP`). It returns one authenticated chunk at a time. It can fail on authentication (stage bit rot), on a missing or truncated stage file, or on `io`. T15 lists `read_objects`, `stage_objects`, writer failures and `pull_add_replacing`, but not `stage_read`. No row asserts a failing `stage_read`. S4a-STAGE and S4a-BIG cover the happy stream and a non-canonical head only. No mutant names it.
  2. The writer's lifecycle on that failure. The plan says only "`finish` runs only after the last chunk opens" (step 3.2). `PieceWriter.abort()` exists for exactly this case: "Discards an unfinished write" (src/ts/storage/store/contract.ts:86-92 area, the `abort` member). Nothing says the pull calls it. The writer's temp is `risu-write-<16 hex>.tmp` in the key's folder and the listing hides it (N12). I grepped src-tauri/src and src/ts: no sweep removes `risu-write-*.tmp` under `assets/`.
  3. T8's first row (leaf above the cap: `leaf_head` missing, or damaged at every location). Its only mutant is MA27, which is Rust-side ("returns the head before the whole oid is checked"). The TS mapping of the `leaf_head` reply to `missing` versus `damaged`/`unreadable` has no TS arm. S4-MISS is "missing leaf, bucket and asset" and S4-DAMAGED is generic, and neither names an arm above the cap.
- **Failure scenarios (predicted from source, not executed).**
  - (a) A 300 MB additive asset above the cap is staged. A later chunk of its stage file fails to authenticate. `stage_read` rejects mid-stream. The plan names no stop code, no cleanup and no row. A coder who lets the exception propagate leaves the open writer unaborted: a hidden, never-swept temp as large as the streamed bytes, and an unspecified stop value (`internal` or a thrown error instead of a named stop). With the pending pull durable, the user sees an unexplained failure. Every listed row stays green.
  - (b) A mutant "the `leaf_head` reply for a missing pack is passed to `frameHeaderStatus` as an empty head" returns `damaged`/`invalid` (frame.ts:50-52, `bytes.length < 16`) where the contract is `missing` with the device named. Every listed row stays green, because no TS row uses a leaf above the cap with a removed pack.
- **Expected.** One outcome per status, and each is tested.
  - `stage_read` `missing` -> `missing`; authentication failure -> `damaged`/`unreadable`; `io` -> `io`; each with the key or id named, the pending kept, the writer aborted, nothing `finish`ed, later keys not written (the T15 write-failure shape).
  - T8 row 1 has a TS arm per status.
- **Closure condition.**
  - T15 gains a `stage_read` row (missing / damaged / io) with outcome, close (ordinary), row arm and mutant, and a sentence in step 3.2 that every writer is `abort()`ed on any failure before the stop.
  - S4a-BIG (or S4-PRECHECK) gains an arm: above-cap asset whose stage file chunk is flipped (and one with the stage file removed) after `stage_objects`. Assertions: the named stop; the store wrapper's writer log shows `abort` and no `finish`; the asset key and its folder listing are unchanged; the pending is durable.
  - S4-MISS and S4-DAMAGED gain a leaf-above-cap arm (pack removed; every location flipped), asserting `missing` and `damaged`/`unreadable` respectively, with `bad` recorded for the latter.
  - New mutants, killed by those arms: "`stage_read` failure mapped to ok or to `internal`", "writer not aborted on a failed stream", "`leaf_head` missing/damaged reply mapped to the other code or to `invalid`".
  - Commit placement: the TS mapping arms are commit 2; the `stage_read` Rust failure shapes belong to S4a-STAGE in commit 1 (S4a-VEC covers the reply shape).

### E1 - EDITORIAL: request batching for the new oid-list commands is unstated

N7/N8 commands take oid lists, and the Rust parser caps a request at `MAX_REQUEST_OIDS` 65,536 (view.rs:588). Only the probe has a batching rule and a row (S4a-REPLY). `locate`, `leaf_head` and `stage_objects` run over every non-carried leaf, asset and inlay. On the maintainer's library (about 451k bucket items, D:923) a join would exceed one request. Over-cap fails safe (`bad-request` -> `internal`, before any write), and the S3 callers batch at 512 (syncView.ts:36, syncPush.ts:207). State a batch constant in N7/N8 and add it to the S4a-REPLY batching arm, so a join over 65,536 oids is a tested path.

### E2 - EDITORIAL: S4a-KEYS length wording is ambiguous

"an asset key of 17 segments of 240 bytes (over `KEY_CAP`, each segment within 255)": if the 17 segments include `assets`, the key is about 3,860 bytes and is under the cap. State the exact construction ("`assets/` plus 17 segments of 240 bytes, 4,103 bytes") so the row is red under MA82.

### E3 - EDITORIAL: sizing headroom, already disclosed

r7's own bottom-up is 5,065 for S4a-1 against a 5,775 trigger (1.14 headroom). S3 landed at 1.46-1.9 times its plan (Risks "Size"). S4a-1's Gate 2 size ask is therefore the expected outcome, not a risk to MC-15347. The plan says so in Open items. No finding; recorded so that the orchestrator does not read a Gate 2 ask as a regression. Also, the advisor file named in the brief is absent from the repository tree (read from session scratch, as the plan's Open items records); the orchestrator places it beside the gate reports.

## Lens results with no finding

- **Races and interleaves.** Additive phase: `noteAndSettleAssetWrite`, absence re-check, same-folder writer, `finish` that never replaces; route (b) post-write hash for literals; inlays under `withInlayLock`; moved items staged and then appended. A folder appearing after the probe is B7 (stop `io`, pending kept), a narrow window, named. Push over a pull pending: the gate sits after `recoverPending` and its reread and before `publishCheck` (syncPush.ts:376-402 order verified); `run_recover` answers `none` (N3).
- **Key-set edge cases (MC-15342..46).** Fold on the whole key creates or removes no `/`. File/folder pairs include local keys (L from the full listing). The probe set is rule-1-passing keys not in L, so the probe never sees a key rule 1 refuses. `NotADirectory` and `NotFound` answer `absent`. Residues are named under PR4.
- **Low space (MC-15340).** Ask is the last step-1 check, Cancel discards, one-null and both-null arms and rows exist (T13, S4a-LOWSPACE, MA25/26/28/32/50).
- **Commit split.** MA lists per commit are consistent with the Expected files lists (commit 1: MA1,2,9,10,15,19-21,23,27,29,31,39,40,43,49,66,68,69,72,76-83,86; commit 2 the rest). Each mutant has a named killing row.
- **Fake/Rust parity.** N1-N14 each carry a shared case; S4a-VEC runs both suites. The one seam behaviour with no vector is the writer abort (F1).

## Maintainer questions (no label)

None.

## Non-blocking improvements (advisory)

- The probe reports on the path the OS resolves through ancestor links, one status byte to the page; Security already states this. A one-line probe row on a Windows junction is optional (UNCERTAIN, not traced).
- Rust `io::ErrorKind::NotADirectory` is stable since 1.83 and CI uses `stable` (the plan cites rust-check.yml:66); no `rust-version` is pinned in the repository, so a local older toolchain fails to compile. Optional: add `rust-version` or leave as is.

## Rebuttals from the previous round

None filed. NOT APPLICABLE.

## Simpler path (MC-777, advisory)

None found. F1 comes from a table row that was omitted, not from structure.

## Limitations

Static review against the plan, the rulings, the r1-r3 reports, the advisor report and source at the lines cited. No test or build was run. Windows probe behaviour for `ERROR_DIRECTORY` and rename-over semantics stay UNCERTAIN as the plan states.

## Evidence

- Plan r7 read (sections: Summary, Plan rules, Requirements, Approach steps 0-3, N1-N14, T0-T16, Stop reachability, Expected files, Persisted format, K table, Invariants, Acceptance P1-P20, Required tests, Mutants, Risks, Open items, dispositions); Agents/mc/sync4a.md MC-15340..15347; S4a-gate1-r3-opus.md and -adv.md in full; the advisor report (session scratch copy) in full; DESIGN.md:374-382, :393-398, :476-482.
- Source opened: syncPush.ts:236-270, :360-404; push.rs:1560-1612; tests_session.rs:460-500; syncNativeFake.ts:130-137, :328-336; frame.ts:40-112; sink_desktop.rs:100-135; contract.ts PieceWriter; grep for `risu-write`, `MAX_REQUEST_OIDS`, batch constants.
- Commands: `sed`, `grep`, `cat` reads only; `git status --short` showed untracked rulings, plan and reports only. Artifacts outside the repository: none written.
