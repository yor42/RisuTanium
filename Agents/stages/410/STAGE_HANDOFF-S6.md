# #410 stage handoff: S6 (retention, clean-up, Check and repair)

For the orchestrator of S7 (#2587) (MC-3621). Read this file, `DESIGN.md` by section (its section 6 is the text of S6), `Agents/mc/sync6.md`, and `PLAN-S6.md` where a detail is missing. Do not read earlier transcripts.

## State

- PR 1 (#2993, merged as `d39100fed`, closed #2908): the native half of the deletes, and the fix for a damaged unfinished push.
- PR 2 (#3023, closes #2586): the sweep after a Sync, the clean-up flow, low space, Check and repair, the design text.
- Nothing in the app calls a Sync yet. The development sandbox does (`devSyncSandbox.ts`: `sync`, `cleanList`, `cleanApply`, `check`). A Sync started there now deletes unused files.
- `.bin`, `.rtb` and store2 are unchanged. No release has the sync folder.

## What S7 calls

| Entry | Answers |
|---|---|
| `syncRun` (`syncRun.ts`) | as in S5; `did.sweep` is new: null after a pull, `{ stop: 'io' }` without `retention` when the command failed, else the full reply |
| `syncCleanList`, `syncCleanApply` (`syncClean.ts`) | `unlock`, `stopped` or `done` with Rust's reply. Pass listed items back unchanged |
| `syncCheck` (`syncCheck.ts`) | `unlock`, `stopped` or `done` with `{ checked, total, cancelled, repaired, elsewhere, unrepaired, unchecked, incomplete }`; `onProgress` gets bytes and may answer `cancel` |

All three stop with `restart` in a page that holds a landed pull. `deps.onLowSpace` is asked by a push and by a repair.

## Where things are

| File in `src-tauri/src/sync_folder` | Holds |
|---|---|
| `gc.rs` | `take`, `give`, `may_count`; `look_and_take`, the one caller of the walk; `first_look`; the sweep, its gate and every unlink |
| `gc/mark.rs` | the walk of the trees, and what is live, unknown, newer or missing |
| `retention.rs` | which roots a sweep lets go (pure) |
| `clean.rs`, `removed.rs` | the confirmed clean-up; the local list `sync-base-<folderId>-removed.log` |
| `check.rs` | the list and the steps of a Check |
| `view.rs` (`BadSet`) | places found failing, and the bound of 2,048 |

## Obligations on S7

1. When a result says `incomplete` for this PC's own base root while the page's own walk of that root finds every object, S7 says that data in a workspace looks like a file reference, instead of calling that sync incomplete.
2. **`syncRun` always sweeps and has no switch, so the change that connects it to the app also turns the automatic delete on.** The app wires the automatic delete of objects only after a real-client row has passed with MEGA and one other ruled tool (synthetic data, the maintainer's approval for the account). The row observes: is the set-aside folder sent; is a move sent as a move; in which order do a root and its packs arrive; what happens to a delete made while the client was paused. It also counts, per Sync, walks that ended with `io` or `vanished` and roots that arrived during a session: if both are rare, the two options in the plan's risks are switched on first.
3. Wording (no decision open): the confirm of the clean-up ("This PC cannot read these files. Another PC might. Let your sync app finish first. This changes the folder for every PC. You can undo a move for 7 days."); for `why: 'body'` "written by another version of the app; update this PC first"; "nothing to free yet" from `waiting`; for `absence`, sync first and come back a day later, without a promise that something is free then; for `clock`, the device and time from `by`; one quiet line with the number of old syncs deleted; the full folder with a gap; for `elsewhere`, the way out when that PC is gone (DESIGN 5.2 item 18); `unrepaired` is not "belongs to another PC"; never promise that a losing side can be got back.
4. Decide how a report reaches the user from the local list of deletes.
5. Save first, then Check: a message that is not saved yet is no source for a repair.
6. DIAG-4 is measured (#2884, 2026-12-26, release build, synthetic folder on an NVMe SSD, warm file cache): with 450,000 asset entries and 3 roots, `recover` with its walk takes 2.9 to 3.2 s when the roots share their buckets and 4.6 to 4.9 s when every bucket differs; the first view of the folder before it takes about 2 s. Usable, no change proposed. S7 shows a busy state for it. Not measured: the unit bodies of a library with many chats, a cold cache, a real sync client's folder. Table: `Agents/stages/2884/SIZING.md`.

## Binding for later builds

Invariants S6-I11 to S6-I16 of the plan. In short: every walk takes before anything is unlinked, moved or answered; only `recover` gives, once per session and only under COUNT; a loss is on disk first; after a failed record write nothing more goes in that session; a build raises `DELETE_RULES` when an older one could delete what it needs, and raises `rts` or `max` when an S6 build would refuse its root (I11 to I13 say when, and what it may delete then).

A new caller of a walk goes through `look_and_take`. A new begin clears `published` and drops the list of a Check.

## Evidence

- Gate 1 r1 to r4: REJECT three times (advisor: patch, no rewrite), then EDITORIAL. Gate 2 of PR 1: `S6-gate2-1-r1.md`, EDITORIAL. Gate 2 of PR 2: `S6-gate2-2-r1.md`, EDITORIAL on `146bd8643`; the corrections are in `512bb5bb0`. After it only one test literal (`2e2e0bde6`, a type error) and records changed.
- Mutants: `S6-mutants-1.md`, `S6-mutants-2.md`. Dispositions: `S6-dispositions.md`.
- Windows: the `sync_folder` tests on a Windows runner, 636 passed, 0 failed, 1 ignored, on `0db12cc52`, which contains the S5 test fix `8970f14aa`. On the final native code (`512bb5bb0`): 638 passed, 0 failed, 1 ignored.
- PC rows: `S6-pc-rows.md`: D6, D14 and D15 passed with synthetic data. D13 is owed; DIAG-4 was measured later (obligation 6).

## Commands

- Rust: the PR's Rust check, or locally the test binary with the filter `sync_folder` (a heavy job).
- Vectors: when a `rust` section differs, the failing Rust test prints the built section as `SYNC_VECTORS_RUST <section>`; put that into `syncVectors.json` (CRLF).
- Page: `src/ts/drive/sync/tests`.
