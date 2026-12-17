# #2185 stage handoff: D1-1b-pre, `held_file.rs` extracted from `roots.rs` (no behaviour change)

Campaign: Hybrid Assistant v2 (#2150), D1 stage table in `Agents/stages/hybrid-v2/D1-DESIGN.md`. Next stage: D1-1a. It starts only after this PR merges (serialized on `roots.rs`) and after the maintainer is asked (MC-3621, MC-3622).

## Completed
- PR from `claude/d11bpre`, closes #2185, refs #2150. The PR records its number and head SHA.
- The Windows hold and the durable write moved from `src-tauri/src/folder_fs/roots.rs` into the new `src-tauri/src/folder_fs/held_file.rs`. The move is generic over the file and takes only a temp-name rule (`TempNames`) and a log label. Roots passes `ROOTS_TEMPS` (prefix `.folder-roots-`) and the label `"roots"`, so its temp names, its sweep and its stderr text are byte-identical to the base.
- The design cites `roots.rs:113-191`, but the code that moved was base lines 40-48, 62-78, 146-191 and 332-559. `release_for_exit`, `hold_plugin`, `FileState`, the `held` field and every NotHeld transition stay in `roots.rs`.

## Architecture
- `held_file.rs`: `TempNames` (`name`, `matches`), `write_durable` (Windows: the hold-preserving A/B rename with rollback; elsewhere: a rename by name), and `open_or_create_held` on Windows, which returns `Held { Opened { file, bytes }, Created(Option<File>), NotHeld }`. That covers the error-32 ladder (50/100/200/400 ms) and a NotFound creation whose temp is the hold from birth. The helpers are private.
- `roots.rs`: `FolderRoots::open_held` maps `Held` the same way base did. Parsed bytes are `Loaded`. Unparsable bytes or a read error are `Unreadable`, still held. A creation is `Loaded`. Anything else is `NotHeld`.

## Binding for D1-1a / D1-1b (the grants store)
Caller duties the module states in its doc, which roots meets today:
1. On Windows, refuse every write while `held` is None, except the start-up creation inside `open_or_create_held`.
2. After a write `Err`, map `held.is_none()` to NotHeld.
3. The exit release drops the hold and leaves NotHeld, never empty.

The grants temp prefix `.folder-roots-grants-` and the roots rule never match each other's names. The new guard tests pin both directions, plus `.folder-roots.json` and `.folder-roots.grants.json`. Gate 1 advised that a `HeldFile` type owning the hold would make duties 1 and 2 structural for both files; weigh it in D1-1a's plan.

## Tests and evidence (Windows 11 26300, rustc 1.98.1)
- `cargo test --lib -- folder_fs durable_write`: base 162 passed; branch 165 passed (3 new compatibility guards), 0 failed.
- `cargo check --all-targets`: only the two base warnings (`app_fs.rs` `sweep_write_temps`, `fake.rs` `Mark`).
- Moved-body equivalence check (the primary evidence, a scratch script): comments stripped, the declared substitution map applied, 0 unclassified leftover lines. The `open_held` split is mapped statement by statement.
- Mutants X1-X23 were run on scratch copies of base and branch. Every mutant killed on base is killed on branch. X2 (`sync_all`), X15 (read error mapped to Loaded), X19b (ladder reordered), X20 (rename without retry) and X23 (sweep after temp creation) survive on both sides. These are pre-existing test gaps, covered here only by the equivalence check.
- Linux and macOS: not compiled locally. Linux CI is the first non-Windows compile. No Android or macOS claim.

## Leftovers
- Pre-existing test gaps: no test observes `sync_all` on the roots temp, a read error through the hold, the order of the retry ladder, the rename retry wrapper (the Recorder injects only `ErrorKind::Other`), or a sweep after temp creation (X23).
