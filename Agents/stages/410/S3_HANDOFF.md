# #410 stage handoff: S3 (snapshot build and push, desktop first)

Written 2026-12-22 for the next stage's orchestrator (MC-3621). Read this file, `PLAN-S3.md`, `DESIGN.md` (by section), `S2_HANDOFF.md` and the repository, not earlier transcripts.

## Completed

- Stage **S3** (#2582), branch `claude/sync3` (base origin/main 263c540fe), one PR (`Refs #410`, `Closes #2582`), two stage commits plus the plan commit:
  - Plan commit: `PLAN-S3.md` r3 (Gate 1 r1 REJECT, r2 REJECT, r3 EDITORIAL), rulings MC-14970..14972 in `Agents/mc/sync3.md`.
  - **S3a** (pure builders and streamed PackWriter): about 4,100 lines. Portable frames and table, buckets, inlay plaintext, sides, state digest, root body, tips (`ignoredRoots`), local state, `exportClosure` trust hook, `policy.rs`, vectors.
  - **S3b** (session, view, push, verify, adoption, repair, leftovers): about 13,500 lines. Rust `session.rs`, `base.rs`, `view.rs`, `push.rs`; TS `syncNative`, `syncSession`, `syncView`, `baseRecord`, `syncPush`; S2 leftovers.
- Size: about 17,500 added lines against the plan's 9,000-12,000 (itself raised from the issue's 2,550-3,300). The excess is test depth and the three Gate 2 remediation rounds.
- Nothing has a page caller until S7. No UI, no `en.ts` keys, no locale change.

## Maintainer rulings (all `Kind: product ruling`, `Agents/mc/sync3.md`)

| Ruling | Effect |
|---|---|
| MC-14970 | A damaged store2 unit follows the .rtb export rule: omit-able rows are omitted and named `unreadable`; any other damaged unit (including a damaged manifest or commit key) stops with `store-damaged`. |
| MC-14971 | Forget keeps this PC's base files for the folder. |
| MC-14972 | An unreadable base record stops the push with `base-damaged`, keeps the file; the way out is S5's join dialog. |

## Gate record

| Gate | Report | Result |
|---|---|---|
| Gate 1 r1 / r2 / r3 | `S3-gate1-r1.md`, `-r2.md`, `-r3.md` | REJECT (9 findings), REJECT (N1, N2), EDITORIAL |
| S3a Gate 2 | `S3-gate2-a.md` | REJECT F1 (S3-DELTA fixture never crossed a seal), fixed and re-run |
| S3b Gate 2 r1 | `S3-gate2-b1.md` (Rust), `S3-gate2-b2.md` (TS) | REJECT x2 |
| S3b Gate 2 r2 | `S3-gate2-c.md` | REJECT (G2C-1) |
| S3b Gate 2 r3 | `S3-gate2-d.md` | REJECT (G2D-1), third consecutive: advisor escalation |
| Advisor | `S3-advisor-r1.md` | Shared root cause: oid used as ref identity in the seal/put path |
| S3b Gate 2 r4 | `S3-gate2-e.md` | EDITORIAL: class closed, no substantive finding |

Implementation reports: `S3-impl-d1.md` .. `d7`, `S3-impl-fix2.md`, `fix3`, `fix4`, `fix5` (coder reports; not evidence).

## Invariants S4 and later must keep (advisor INV-REF, Gate 2 E-1)

- Content is identified per REF (asset key, side id, inlay id) from build through seal, outcome, final entries, buckets, side map, root and state. An oid is only a pack-level dedupe key after the final oids are known. `put_assets` answers carry the request ordinal (`u32::MAX` = a prior handed back from an abandoned pack); TS settles an asset only from the answer naming it.
- **Accepted limitation:** an unread member of an equal-bytes asset group carries its hash-time value until the next sync. Gate 2 r4 executed it: no loss, no false state, converges (next run pushes the change, the run after is `unchanged`).
- Verify above 256 MiB samples chunk-wise (`open_pack_chunk` in `envelope.rs`); the oid binding is not checked on a sampled chunk (DESIGN D4.9).
- `sync_folder_session_close` takes an optional `discard`: Rust decides `newer` stops itself; the page passes `discard=true` for stops only it can decide.

## Format-change note (freeze at S7)

S3 amends no S2 layout. It adds vectors (root body, bucket, state digest with sentinel and side order, inlay plaintext, portable parent, table bytes) to `syncVectors.json`; S2 vectors are unchanged; `PackWriter` now owns an `Arc` sink handle with byte-identical pack and index output. DOMAIN_STATE is 0x04.

## Tests

- Rust `cargo test --lib --locked sync_folder`: 290 passed. TS vitest `src/ts/drive/sync`: 293 passed (18 files); `src/ts/storage/tests/store2/rtb`: 177 passed. `pnpm check`: 0 errors. All re-run by the Gate 2 r4 reviewer.
- Mutants: each plan mutant was demonstrated red by the implementer and re-checked by reviewers. Survivors accepted: the `takeSealed` last-only mutant (equivalent: same oid means same bytes); the two fix5 survivors named in `S3-impl-fix5.md`.
- PC/device rows: none. S3 is reachable only through the test seam; the dev-only sandbox entry and PC rows are S4a/S4b's (DESIGN section 9).

## Leftovers (disposition)

1. **E-2 (editorial):** no test hands inlays back through the asset put (mutant M15 survives). Cover in S4a's first touch of `syncPush.ts`, or fold into S6.
2. **E-3 (editorial):** one test comment on the "not read changes" case needs rewording.
3. **E-4 (editorial, carried):** earlier editorials E1, E2, E4, E5 of the fix2 report and Gate 1 r3 notes not applied; see `S3-impl-fix2.md` and `S3-gate1-r3.md`. None affects a contract.
4. S2's leftovers 1-5 and 7 are done (L1 run lock, L2/L3 tests, L4 FK wipe, L5 `create_exclusive`, vectors). S2 leftover 6 (S7 copy) is S7's.
5. `base_read` was missing from the Rust command set after part 4 and was added in part 5 (test first).
6. During part 7 the coder converted five files CRLF to LF with `sed` and back before its first guarded write was denied; line counts were verified equal. `tests/syncRecovery.test.ts` is LF while its neighbours are CRLF; normalize it if CI or review objects.
7. `Pair::Short` order: location order is pack-id order with `bad` locations last (no clock source in `Listing`); an app restart re-reads every `.rti` once (A3).

## Next stage: S4a (pull fetch and additive phase)

Starts only after the maintainer is asked (MC-3621, MC-3622). Tier 2: designer plan, Gate 1 by opus-reviewer, then implementation and Gate 2. Reuse `view.rs`, `read_objects`, `syncView.ts` and the S3 per-ref identity rules. Lane A assigns a new MC block.
