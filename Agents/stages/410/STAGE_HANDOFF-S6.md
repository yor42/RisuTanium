# #410 stage handoff: S6 (retention, clean-up, Check and repair)

For the orchestrator of S6 PR 2 (#2586), and after it S7 (#2587) (MC-3621). Read this file, `PLAN-S6.md` (r4 with its corrections), `Agents/mc/sync6.md`, and `DESIGN.md` by section. Do not read earlier transcripts.

**Until PR 2 puts the text into it, sections 0.2 and 6 of `DESIGN.md` are amended by `PLAN-S6.md` ("DESIGN amendments"). The plan wins where they differ.**

## State

- PR 1 (#2993, `Closes #2908`): the native half: root body check, the fix for a damaged unfinished push, ages, sweep, clean-up, local list, page wrappers, fake and vectors.
- The app calls none of it, except that `sync_folder_recover` now takes and gives ages at the start of a Sync. Nothing is deleted or moved before PR 2 attaches the sweep.
- `.bin`, `.rtb` and store2 are unchanged. No release has the sync folder.

## Where things are

| File in `src-tauri/src/sync_folder` | Holds |
|---|---|
| `gc.rs` | `take`, `give`, `may_count`; `look_and_take`, the one caller of the walk; `first_look`; the sweep, its gate and every unlink |
| `gc/mark.rs` | the walk of the trees, and what is live, unknown, newer or missing |
| `retention.rs` | which roots a sweep lets go (pure) |
| `clean.rs` | the list and the confirmed deletes and moves |
| `removed.rs` | the local list `sync-base-<folderId>-removed.log` |
| `sink_desktop.rs` | `set_aside`, the move that never replaces a file |
| `session.rs`, `base.rs` | `published`, `due`, `gave`; the one writer of the record, which remembers a failed write |

On the page: `sweep`, `cleanList` and `cleanApply` in `syncNative.ts`, with closed unions of the stop codes. The fake answers all three from scripted replies; only Rust holds the rules.

## Binding for later builds

Invariants S6-I11 to S6-I16 of the plan. In short: every walk takes before anything is unlinked, moved or answered; only `recover` gives, once per session and only under COUNT; a loss is on disk first; after a failed record write nothing more goes in that session; a build raises `DELETE_RULES` when an older one could delete what it needs, and raises `rts` or `max` when an S6 build would refuse its root (I11 to I13 say when, and what it may delete then).

A new caller of a walk goes through `look_and_take`. A new begin clears `published`.

## For PR 2 (stages 2a to 2c of the plan)

1. Check and repair (`check.rs`, `syncCheck.ts`), the bound of `bad`, `folder` free bytes.
2. The attach point in `syncRun.ts`: one `sweep` call for a `done` result whose action is not `pulled`; any `SyncNativeError` becomes `did.sweep = { stop: 'io' }`.
3. `syncClean.ts`, the sandbox entries, the DESIGN text, `S6-dispositions.md`, and the S7 obligations of the plan's "Open items".
4. PC rows D6, D14, D15 (the retention half) and D13; DIAG-4 (the cost of the walk at each Sync).

## Evidence

- Gate 1 r1 to r4: REJECT three times (advisor: patch, no rewrite), then EDITORIAL. Gate 2 r1: EDITORIAL on `0e0c155d7` (`S6-gate2-1-r1.md`); its four comment corrections are `9d4d9191b`.
- CI on `0e0c155d7`: all green; Rust 2,261 passed on Linux.
- Mutants: `S6-mutants-1.md`.
- **Owed:** a run of the `sync_folder` tests on Windows. It also settles the S5 test fix `8970f14aa`. No build slot with 14 GB of free memory has come up yet.

## Commands

- Rust: the PR's Rust check, or locally the test binary with the filter `sync_folder` (a heavy job).
- Vectors: when a `rust` section differs, the failing Rust test prints the built section as `SYNC_VECTORS_RUST <section>`; put that into `syncVectors.json` (CRLF).
- Page: `src/ts/drive/sync/tests`.
