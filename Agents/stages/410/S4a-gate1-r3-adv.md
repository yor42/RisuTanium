[REJECT]

# Gate 1 r3 (adversarial): PLAN-S4a r6, #2583 / #410 S4a

Reviewer: independent, read-only. Only this report was written. No tests were run (Gate 1 on a plan). Static review of /home/yor42/Projects/RisuTanium-sync4a, HEAD ab25a6f20, untracked plan, rulings and prior verdicts only.

## Summary

One SUBSTANTIVE finding (verification-gap: the `damaged` outcome of the frame check on fetched leaves and parents has no row and no mutant). Three EDITORIAL. All four r2 substantive findings (G2o N1, N2; G2a F1; the E-series) are closed in the plan and hold against source. r5 was never reviewed; its mechanisms (pending-state gate placement, key-set check) and r6's probe (MC-15346) are reviewed here for the first time and hold, except for the one gap. This is the third consecutive substantive reject round if the token stands: AGENTS.md requires advisor escalation before a fourth revision. The finding is small and needs no new mechanism, so the orchestrator may judge whether escalation is warranted, but the rule applies by count.

## Evidence checked

- Plan r6 in full (1220 lines); Agents/mc/sync4a.md (MC-15345..15347 read; 15340..15344 via the plan's quotations); DESIGN 5.2 (D:374-382), 5.3 (D:384-400), rows S4a/S4b (D:477-481), S4-* rows (D:614-639); all four prior reports.
- Source: syncPush.ts:240-262 (recoverPending), 355-440 (pushInSession order: look, base-damaged, precondition 1, recoverPending, precondition 2 publishCheck, precondition 4); baseRecord.ts:12-100 (PendingSummary, parsePending); base.rs:205-240 (begin_push clobbers non-push pending); push.rs:797-821 (asset_path, AssetEnv), 1585-1625 (run_recover keeps pending.kind=="push" only); asset_batch.rs:135-170 (guarded_asset_path); durable_write.rs:43-75 (key_violation); app_fs.rs:1-60 (exists_key, remove_key never recursive, a folder removed only when empty); tauriFilesStore.ts:140-176 (collect: files only, recurses, skips temps, lists a resolving symlink); sink_desktop.rs:105-125 (free_bytes_of); frame.ts:15-110 (decodeFrame statuses); keyRules.ts (no total-key length cap, segment cap 255 bytes).
- Commands: grep/sed reads only. Mutant coverage checked by enumeration: MA1-MA71 each appear in exactly one commit's list (1: MA1,2,9,10,15,19,20,21,23,24,27,29,31,39,40,43,49,66,68,69; the rest in 2); each has a killing row.

## Prior-round closure (verified against source)

| Finding | Plan closure | Check |
|---|---|---|
| G2o N1 / G2a F1 (pull-pending stop after precondition 2 is dead) | gate after `recoverPending`, before precondition 2; reachable fixture; S4a-PUSHAFTERPULL; MA39 widened | closed. Source order confirmed (syncPush.ts:395-402). A pull pending exists only with its target tip not the base, so `publishCheck` fails there; the gate now precedes it. The fixture builds the state through `pullBegin` over a folder holding the target tip. |
| G2o N2 (file versus folder keys) | step 1.6a rules 3-5, P17/P18, S4a-KEYSET/KEYFOLDER, MA56-MA59, MA67-MA71 | closed for target-target, target-local and the unlisted folder (probe). `has` false for a folder and `collect` listing files only are confirmed (tauriFilesStore.ts:152-176). |
| G2o E1-E4, G2a E1-E4 | applied (step 3.2(a) size rule, MA60-MA66, size reconciled) | closed |

## Findings

### F1 SUBSTANTIVE (verification-gap; follow-up: fix-in-this-PR; plan-level). The `damaged` frame outcomes of step 1.3 and 1.8 have no test row and no mutant

Contract: DESIGN 5.2.2 ("every fetched leaf goes through `decodeFrame`") and the plan's own security invariant (Invariants, "Checks: `decodeFrame` or `frameHeaderStatus` on leaves, frame status on parents"). Step 1.8: a leaf at or below `READ_OBJECT_CAP` is decoded and "`damaged` -> stop `damaged`/`invalid`". Step 1.3: "Other non-ok parent frames: `damaged`/`invalid`". Above the cap: `frameHeaderStatus(head)`, damaged answer likewise.
Why this check matters: for a leaf at or below the cap this is the only frame check S4a or S4b runs before the commit (B2 defers the full check to leaves above the cap only). A damaged frame that passes it is staged or carried and reaches the S4b commit.
Observed in the plan: every frame row asserts only the `too-new` answer. S4-TOONEW (rows and MA14, MA33, MA42, MA47, MA60) are all too-new or "skipped". S4a-BIND/-SIZEKIND test bucket size, kind and inlay id. S4-DAMAGED flips envelope bytes, which fails at the oid or envelope check, never at the frame. No row seals an authentic envelope whose plaintext is a damaged frame (bad magic, bad header CRC, length mismatch, payload CRC mismatch; frame.ts:55-107).
Failure scenario (mutant that survives): step 1.8 maps frame `damaged` to ok (or only branches on `too-new`). A lying or buggy root names a leaf whose envelope is authentic and oid-correct but whose frame has a bad payload CRC; its size matches the index. Every listed row stays green. S4a stages it, S4b commits it into the local store2. The same holds for a parent frame that is damaged but not too-new (step 1.3) and for the above-cap header-damaged route (header CRC or magic wrong, `frameHeaderStatus` damaged).
MA42 ("`decodeFrame` skipped") and MA33 ("header check skipped") kill only whole-call removal, not a wrong status mapping.
Closure condition: add arms to S4a-SIZEKIND (or S4-TOONEW) that hand-seal, through the real encoder, (a) a leaf at or below the cap with a bad payload CRC, (b) a leaf above the cap with a bad header CRC (and one with a bad magic), (c) a parent whose frame is damaged but not too-new, each asserting stop `damaged`/`invalid`, record, stage and store unchanged. Add a mutant "frame `damaged` treated as ok (leaf at or below cap, leaf above cap, parent)" red on those arms. No new mechanism.
Classification: verification-gap.

### E1 EDITORIAL. Probe key cap is stricter than rule 1
The Rust probe refuses any key over `KEY_CAP` (4,096 bytes) with `bad-request`, which the pull maps to `internal` (plan, rule 5). Rule 1 (`tauriAddressableViolation ?? tauriCreatableViolation`) caps each segment at 255 bytes but sets no total-key cap (keyRules.ts:140-141). A target key of many segments totalling over 4,096 bytes passes rule 1, is probed, and stops the pull `internal` instead of `damaged`/`key` naming it. Fail-safe (before any write) and not reachable from honest data, so editorial: either add the 4,096-byte cap to rule 1 (reason `store`) or say the stop is `internal` by design.

### E2 EDITORIAL. Low-space "never misses one" holds only when both directories read
Risks says the smaller-of-two `free` "never misses" a short volume. When one directory read is `null` (for example `free_bytes_of` fails on a path that does not exist) only the other volume is compared, so a short stage volume is missed. The plan already accepts "null on both: no ask" (O-6); reword the claim to "when both read".

### E3 EDITORIAL. No cross-language check of the probe request body
The probe body (`u32le len | UTF-8 key` per key) is built in TS and parsed in Rust; S4a-PROBE builds its request in Rust and the TS rows run against the fake. A byte-order or length-prefix drift passes both suites and shows only on a device. Name one shared vector (a fixed body bytes literal asserted by both the wrapper test and S4a-PROBE).

## Other lens results (no finding)

- Races with app writes in the additive phase: asset write is `noteAndSettleAssetWrite`, absence re-check, same-folder writer, `finish` keeping an existing value; route (b) post-write hash for literals; inlays under `withInlayLock` with a meta re-check and the legacy listing; moved items stage then append. A folder or file appearing after the probe is B7 (stop `io`, pending kept, S4b resume stops `damaged`/`key`), a narrow window accepted by the plan; MC-15346's rejected option named a known limitation for the main case, which the probe closes.
- Push stop: source order verified; recovery returns `none` over a pull pending (push.rs:1607 filters kind push), so the gate sees the pre-recovery read correctly; stage cleanup still runs first.
- S4a/S4b boundary: `committing`/`landed`/`sideStarted` written false or null; no hold, base advance or replacing write; B1-B8 recorded. Step-1 replacing classes enter the pending at `pull_begin` (record format lists `replacing`); only moved items use `pull_add_replacing`. No scope error against D:479-480.
- Rules honoured: MC-15340 (ask last, `discard` on Cancel, record refusals first, MA50), MC-15341/15347 (two commits, own Gate 2, 1.5x triggers on the ruled 3,850/5,150), MC-15342 to MC-15346 (key-set stop, whole-key NFC+lower fold with no OS input, file/folder pairs incl. local keys, probe before `pull_begin`). Omitted refs in the key set and probe is the orchestrator's reading (OI-1), not a finding.
- INV-REF: MA41 and MA64 with S4a-INVREF cover class/outcome keyed by oid, equal-vs-absent and both-absent sharing arms, and sides sharing the empty-side oid.
- Sizing: bottom-up 9,235 against the ruled 9,000; per-commit 4,010/5,225 within 1.04/1.01 of the ruled figures; the 480-line r3 residue is stated as unreconstructed, which is honest.
- Fold residue (U+017F, U+0131), Windows reserved names, symlink-to-file listed as a key: stated UNCERTAIN or accepted limitations, not findings.

## Maintainer questions (no label)

None.

## Non-blocking improvements (advisory)

- The dirty-record precondition for the key-set and probe rows needs a tree object with two locations. State in the fixtures section how `pushWorld` produces a second location for a tree object (a second pack), since a plain single push dedupes.

## Rebuttals from the previous round

None filed; every r2 finding was answered by revision. NOT APPLICABLE for ACCEPTED/NOT ACCEPTED.

## Simpler path (MC-777, advisory)

None found. The probe and key-set check are already one structural pass; the size comes from two-language parity and per-ref crash rows, bounded by the two-commit split.

## Limitations

Static review; no Rust or TS test run. Windows rename, NTFS fold and `ErrorKind::NotADirectory` toolchain availability are UNCERTAIN as the plan states. The wire parity of TS and Rust for the probe is untested by construction until E3 is applied.
