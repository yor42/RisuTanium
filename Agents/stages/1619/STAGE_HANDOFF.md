# #1619 stage handoff: design and sizing (docs-only PR)

Date 2026-12-08. Base origin/main 8ababbf11. Branch `claude/1619-design`, PR "Refs #1619, refs #1287". No application code changed; the ranked plan is the deliverable. The tickets below are proposals for lane A to file; this session filed none.

## Completed in this stage
- Sizing, two read-only scouts: `gates/sizing-evidence.md` (perf-analyzer: measured costs) and `gates/sizing-inventory.md` (investigator: what runs on the main thread, existing workers and Tauri commands, per-platform options).
- Corrections to the inputs the ticket started from:
  - #827 is merged as PR #881 (2026-11-28). The only Note 9 phase breakdown (about 830 ms module graph, about 520 ms store2 read) is from build 41ee73703, before #881. Post-#881 there are only end-to-end cells (warm 2080 ms, cold ready 3441 ms median, 1000-character shelf library), so the breakdown is stale until T0a.
  - Argon2id runs on the main thread (`src/ts/drive/rtb/sealed/kdf.ts`, hash-wasm). The #931 "worker" result was a measurement probe, not shipped code.
  - `tiktoken-rs` is declared in `src-tauri/Cargo.toml` but unused.
  - Bottleneck-hunt F1, F2, F3 and F6-F8 have already landed. F9 is a chat-open lever, not a Home lever.
- Product decisions: MC-9720..MC-9727 in `Agents/mc/1619.md` (8 AskUserQuestion answers); MC-9728 is an orchestrator ruling leaving D6 and D9 to their ticket sessions. MC-9729 is unused.
- Plan: `PLAN.md` (designer, Opus; revision 3).
- Gate 1:
  - Round 1 [REJECT] (`gates/gate1-r1.md`): T8 changes the persisted-vector write lifecycle and was labelled Tier 1. The orchestrator confirmed this in `chroMemory/shadow.ts`: the release path queues `requestPersist` and then disposes without waiting.
  - Round 2 [EDITORIAL] (`gates/gate1-r2.md`) after the fix: F-1 to F-4 are closed. The two notes it left (N-1, N-2) are listed below for the later designers. Plan accepted.

## Architectural decisions (PLAN.md has the detail)
- Workers first; Rust only where no JS twin is needed (MC-9720). The native Rust candidates are sized in PLAN.md "Native Rust candidates". Only the Tauri asset-compression A/B and the removal of the unused `tiktoken-rs` crate qualify.
- Not recommended:
  - store2 encode in a worker, and boot JSON parse in a worker: the snapshot or result clone costs about as much as the work (INFERENCE).
  - Lorebook scan offload: it reads live state and runs Lua and plugin hooks.
  - DOMPurify in a worker: it needs `window`.
  - Chunk merging (MC-4254).
- #1287 stays parked; its bar is restated from data after S0 and S1 (MC-9721).

## Proposed tickets for lane A (from PLAN.md "Ticket backlog")
| Stage | Ticket | Tier | Session model |
|---|---|---|---|
| S0 | T0a Boot phase breakdown on current main, marks behind MEASURE (MC-9724) | 1 | Sonnet |
| S0 | T0b Cold-gap (about 1.4 s) and idle-task attribution | diagnostic | Opus (cause unclear) |
| S1 | T1 Lazy locale tables (English fallback, MC-9725) | 1 | Sonnet |
| S1 | T2 Lazy Home-unneeded App surfaces (MC-9726) | 1 | Sonnet |
| S1 | T3 F9 scroll-root cache (chat open) | 1 | Sonnet |
| S1 | T4 Argon2id worker through the `Kdf` seam | 2 | Opus (security enforcement) |
| S2 | T5 Boot pass trim (`checkNewFormat`, bootstrap deferral) | 2 | Opus |
| S2 | T6 `previousOfTree` after Home, first save waits (MC-9722) | 2 | Opus |
| S3 | T7 Tokenizer worker with idle termination (MC-9727) | 1 | Sonnet |
| S3 | T8 ChroMemory used-store release after idle (MC-9723) | 2 | Opus |
| S3 | T9 Tauri asset compression A/B, drop `tiktoken-rs` (asks D6) | 2 | Sonnet |
| S4 | T10 Import/export stage split, then workers | 2 | Opus |
| S4 | T11 core-js trim (asks D9) | 1 | Sonnet |

Parallelism:
- S1 tickets touch disjoint files and can run in parallel.
- T5 and T6 both touch boot order: run one after the other.
- T1 and T2 may start before T0a, which then supplies their baseline.

## Next stage
Lane A files the tickets above and offers them to the maintainer. Each ticket session reads `PLAN.md` (its row, invariants, acceptance scenarios and required tests) and runs its own tier's gates. A Tier 2 ticket's designer writes its own plan from that section.

## Unresolved / leftovers
- N-1 (for the T8 designer): `runPersist` in `vectorPersist.ts` returns true for outcomes that wrote nothing (gate skip, foreign head, head-generation mismatch, out-of-range dimension). T8's awaitable persist outcome must distinguish written, nothing to write and not persisted. Otherwise a release can drop live vectors and the next send re-embeds them.
- N-2 (for the T1 designer): list every `setDatabase` caller, including import and restore. A restored database whose saved language differs must await the locale loader, or the UI shows English until the next reload.
- D6 and D9 stay open: the T9 and T11 sessions ask them with their data (MC-9728).
- Device rows owed: none by this PR. Every ticket names its own Note 9 measurement in PLAN.md.
