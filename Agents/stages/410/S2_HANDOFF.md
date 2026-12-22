# #410 stage handoff: S2 (crypto, envelope, pack format)

Written 2026-12-22 for the next stage's orchestrator (MC-3621). Read this file, `Agents/stages/410/PLAN-S2.md`, `Agents/stages/410/DESIGN.md` (by section), the earlier handoffs (`STAGE_HANDOFF.md` for S0, `S1_HANDOFF.md`) and the repository, not earlier transcripts.

## Completed

- Stage **S2**, built in two reviewed parts on branch `claude/s2sync` (base origin/main 8262c0059), one PR (`Closes #410`; the later stages are tracked as issues #2582-#2588).
  - Plan commit: `PLAN-S2.md` r3, Gate 1 reports and rulings MC-14740..14747.
  - **S2a** (format core): ids, the key schedule, both envelope forms, pack, index, complete pair, root checks, the TS opener and `syncVectors.json`.
  - **S2b** (keys and slots): key holder and crossing, marker, `create_exclusive`, slots v1, init, unlock, publish and prune, plus five slot commands.
- The S2b commands are registered in `lib.rs`, desktop-gated and bound-folder only. They have no page caller until S7.
- The session was staged as a design session. The maintainer redirected it to S2 because S0 and S1 were already merged (AskUserQuestion, 2026-12-22, asked twice).

## Architectural decisions

- Maintainer rulings, all `Kind: product ruling`, in `Agents/mc/s2sync.md`:

  | Ruling | Effect |
  |---|---|
  | MC-14740 | The PC that loses the init race joins the other PC's folder. |
  | MC-14741 | A damaged marker stops, with ways out. Its copy is amended by MC-14744 and MC-14746. |
  | MC-14742 | The old password works until the new one unlocks once. |
  | MC-14743 | Objects inside a pack carry no plaintext header. |
  | MC-14744 | Starting over means emptying the folder. "Sync data, no marker" is its own stop. |
  | MC-14745 | One password per folder. |
  | MC-14746 | The wait-for-sync-client advice comes first. |
  | MC-14747 | The newest change wins a password-change race. A prune never deletes a newer slot, and the folder never ends with no slot. |
- **Format freeze (advisor C2):** the v1 bytes freeze at S7's merge, not at S2's. Until then S3-S6 may amend an S2 layout in place by regenerating `syncVectors.json`, with a one-line format-change note in their handoff. S7's Gate 1 re-reads the final format table once.
- **Crypto split:** the password KDF (Argon2id) and the folder-key unwrap run only in the page (TS). Rust never sees a password; it holds `K_id || K_enc` as a raw body and wipes it with `Zeroizing`. There is no new crate or npm dependency.
- **Moved to S3 (advisor C6):** install, the key session, the root-to-folderId binding (`folders[folderId]`) and the reload wipe.

## Changed files

- **Rust, under `src-tauri/src/sync_folder/`:**
  - New: `ids.rs`, `keys.rs`, `envelope.rs`, `pack.rs`, `slots.rs`, `test_mem_sink.rs`, `tests_envelope.rs`, `tests_pack.rs`, `tests_vectors.rs`, `tests_slots.rs`, `tests_keys.rs`.
  - Changed: `mod.rs`, `sink.rs` (`create_exclusive`), `sink_desktop.rs`, `tests_sink.rs`.
- **Other Rust:** `src-tauri/src/lib.rs`, for command registration.
- **TS, under `src/ts/drive/sync/`:** `objectIds.ts`, `syncKeys.ts`, `syncNative.ts`, `tests/envelopeOpen.ts`, `tests/syncVectors.json`, `tests/syncVectors.test.ts`, `tests/syncKeys.test.ts`.
- **CI:** `.github/workflows/rust-check.yml` (both path lists name `syncVectors.json`) and `util/buildPipelineWorkflows.test.ts`.
- **Docs:** `Agents/stages/410/{PLAN-S2.md, S2-*.md, S2_HANDOFF.md}` and `Agents/mc/s2sync.md`.
- **Size:** about 6,900 added lines, against the plan's 2,900-3,500. The excess is test depth, the TS oracle and the vector data. S2a's Gate 2 (E3) found no code outside its scope.

## Test results

- Run locally on Windows by the implementer and re-run by the Gate 2 reviewers:
  - `cargo test --lib --locked sync_folder`: 129 passed.
  - vitest on `src/ts/drive/sync` and `util/buildPipelineWorkflows.test.ts`: 54 passed.
  - svelte-check: 0 errors.
- S2-WIN (`create_exclusive` on NTFS) passed through the real `DesktopSink` row on Windows.
- Mutants:
  - S2a: 15 of 16 killed. The survivor, X-longer, is a redundant guard that Gate 2 accepted as equivalent.
  - S2b: all of the implementer's mutants killed. The reviewer mutants R4 and T1 were killed after remediation. R2 and T2 survive as advisory items; see below.
- Gate records:

  | Gate | Report | Result |
  |---|---|---|
  | Gate 1 r1 | `S2-gate1-r1.md` | [REJECT] |
  | Advisor challenge | `S2-advisor-r1.md` | Challenges C1-C10 |
  | Gate 1 r2 | `S2-gate1-r2.md` | [REJECT] |
  | Gate 1 r3 | `S2-gate1-r3.md` | [EDITORIAL] |
  | S2a Gate 2 | `S2-gate2-a.md` | [REJECT]: control bytes in a doc comment, fixed before commit |
  | S2b Gate 2 | `S2-gate2-b.md` | [REJECT]: F1 and F2 were test gaps |
  | S2b Gate 2 recheck | `S2-gate2-b2.md` | [EDITORIAL]: E5 comment wording, applied |
- PR CI is the full run.

## Unresolved issues (leftovers, disposition: S3 #2582 unless noted)

1. **Run lock (S3 obligation):** the slot commands do not take the S1 run lock. S3 takes it, or checks `running()`, around them, so a pick or forget cannot rebind the folder mid-operation.
2. **R2 (advisory test, S3):** add a skew row. keep=A over {A(created 10), B(created 5) replaces A} must answer `keep-named`. This pins MC-14742/14747 for a replacer that orders below its target.
3. **T2 (advisory test, S3):** unlock precedence. A v2 slot beside a v1 slot whose commitment fails answers `newer`.
4. **`initFolder` FK wipe (S3):** `syncKeys.ts` does not wipe the fresh FK when `buildSlotWith` or `verifySlot` throws, or when `initCommit` rejects. Add `try/catch` with `fk.fill(0)`. The JS heap wipe is best-effort under MC-698.
5. **`DesktopSink::create_exclusive` (tidy, S3):** move `path_of` before `create_temp`, so an error cannot leave a temp behind. It is unreachable for the fixed names used today.
6. **S7 copy:** the marker holds no key, so cards must not call it the "key file" (Gate 1 r1 note). A password change does not revoke a PC that already unlocked the folder (MC-14745 fact). The wait-first copy of MC-14746 also lands in S7.
7. **S3 size signal:** S2 came in at about twice its plan estimate. Expect the same ratio for S3 (#2582) unless its designer argues otherwise.

## Next stage: S3 (snapshot build and push), issue #2582

Starts only after the maintainer is asked (MC-3621, MC-3622). Tier 2: a designer plan, then Gate 1 by opus-reviewer (format, durability order), then implementation, then Gate 2. Use the `SyncSink` trait and the S2 types (`Sealer`, `PackWriter`, the index, the key holder). Format code never reaches `std::fs`. Take the S2 leftovers above. Lane A assigns a new MC block.
