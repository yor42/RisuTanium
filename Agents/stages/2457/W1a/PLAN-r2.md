# W1a plan r2: revisions after Gate 1 r1 (`[REJECT]`, F1 F2 substantive, E1-E11 editorial)

Read with `PLAN.md` (r1). Where this file disagrees, r2 wins. Gate 1 r1 report: scratch `g1-r1.md` (findings quoted below by id).

## F1 (post-commit errors never produce a code)

- `syncDir(full)` answers `false` on ANY error (no rethrow); it never throws.
- Everything after the commit `rename`/`unlink` (tally update, every `syncDir`, logging) runs inside one `afterCommit(fn)` guard that catches all errors, logs, and can only set `flushed:false`. A write op that reached its commit always answers `{ok:true, flushed}`.
- New W1-T14 rows: directory open/`fsync` faults `EIO` and `EOPNOTSUPP` after the commit give `{ok:true, flushed:false}` with the new bytes (or the removal) on disk, for write (create and replace), move, delete, removeTemp. A tally that throws after the rename (injected) gives the same.
- New mutant M37: `syncDir` rethrows a code outside `EISDIR/EPERM/EINVAL`; killed by that row. M38: drop the `afterCommit` guard around the tally; killed by the throwing-tally row.

## F2 (mutant and row corrections)

- M1 becomes: `validSegment` returns `true` for `'..'` before any other test (the `ends_with('.')` rule would otherwise make the drop equivalent).
- `classify` is 4-way: `dir | file | link | other` (`other` = FIFO, socket, device: refused as `link` by every op, SKIPPED in `list` and `walk`, as `walk.rs:444-452`). `isSymbolicLink()` is tested first and explicitly; the "non-file non-dir" fallback yields `other`, not `link`, so M7 (delete the `isSymbolicLink()` branch) turns a symlink into `other`, which `list` skips instead of marking `link:true`; W1-T2's listing assertion kills it. A W1-T2 row with an injected `lstat` reporting a FIFO covers `other` on every host.
- W1-T4: the planting hook fires on the SECOND `lstat(target)` (after the temp is closed, before `rename`), asserting `changed`, planted bytes intact, temp gone; it names M15 as its kill. The create-over-existing precheck row stays for M18.

## Editorial dispositions

- E1 ADOPTED: `stage` requires `lstat(tmp)` = `ENOENT` before the open (an existing entry of that name: `io`, name never removed) and, after the open, `fs.promises.realpath` of the temp path must equal `parent + sep + tmp` (else close, `changed`, remove nothing it did not create). Row in W1-T13: a pre-planted dangling link at the temp name leaves the outside target uncreated; mutant M39 drops both checks.
- E2 ADOPTED: sync set = every directory whose entry list changed (deepest pre-existing ancestor, each made level, the parent; move: both sides).
- E3 ADOPTED: `removeWorkspace` rename errors map by `codeOf` (`EPERM`/`EBUSY` `in-use`, `EACCES`/`EROFS` `read-only`, else `io`); W1b maps any code to `{folder:'kept'}` with a 2xx (I14). Row in W1-T7e.
- E4 ADOPTED: a malformed rel inside `readMany` fails only its entry (`invalid`), keeping index alignment (desktop parity); only `rels.length`/type errors fail the call.
- E5 ADOPTED: the pre-`mkdir` `realpath` check on the deepest existing parent runs as DESIGN says, then again on the final parent.
- E6 ADOPTED: `recount` is its own traversal (no `.git`/`node_modules` skip, no walk caps, links not followed, temps not counted); W1-T5 row: creates under `.git/` reach the cap.
- E7 ADOPTED as a recorded deliberate deviation: hash/read of a directory answers `invalid` (desktop `not-found`); page outcomes coincide.
- E8 ADOPTED: one shared `checkToken` called by the three ops; M4 deletes that single call-site line in each of three mutants M4a-c, or the shared function body.
- E9 ADOPTED: `mkdir` `EEXIST` in the parent walk answers `changed`.
- E10 ADOPTED: only `fs.promises.realpath` (native) is used; the engine must not call `fs.realpath` or `fs.realpathSync`. Test: the recording fs fails the test if either is called.
- E11 ACCEPTED (list as W-D1 observation).
- Non-blocking: cap check before `mkdir` ADOPTED (deltas known up front; one reorder, log-order row updated); `O_NONBLOCK` on read opens ADOPTED where defined; re-walk rate limit NOT applied (private server, a few-second guard is W1b's decision if ever needed).

Size estimate after r2: engine 480-580 lines, tests 750-950.

## r2.1: Gate 1 r2 `[EDITORIAL]` fixes (E-A..E-I), all adopted

- E-A: `afterCommit` guards each step separately (tally, then each `syncDir`), so one fault never skips the rest. M37 killed by a row with a create that makes levels: a sync fault on the first directory still attempts every changed directory (log), and `usage` counts the new file. M38 restated: "`afterCommit` does not catch a throwing step", killed by the same row under a double mutant (M37 + M38) stated as such; the factory takes an optional test-only `hooks.afterRename` seam is NOT added.
- E-B: M33 splits. M33a skips the pre-`mkdir` check (clause: `d` exists, create `d/e/x`, hook before the first `realpath(d)` swaps `d` for an outside link; expect `link`, outside tree unchanged, directories included). M33b skips the final-parent check (clause: `e` missing, create `e/x`, hook after `e`'s `mkdir`+`lstat` and before `realpath(e)` swaps it).
- E-C: M39 splits: M39a no `lstat(tmp)`, M39b no temp `realpath`. Rows: injected `realpath` of the temp pointing elsewhere gives `changed` with no `rename` logged; the log shows no temp `open` after a non-`ENOENT` `lstat(tmp)`. Both killable on Linux.
- E-D: one rule: a non-file non-directory is `link` everywhere including removeTemp (DESIGN Resolution bullet); recorded deviation from desktop `invalid`, next to E7.
- E-E: M4a-c carry unique surrounding context; W1-T1 has a bad-token row per move, delete, removeTemp.
- E-F: readMany grammar rows assert a per-entry `invalid` at the right index (the call reaches the queue); a bad entry is never resolved (no `lstat` of its path). Zero-call assertions apply to all other ops.
- E-G: create order: 1 lstat workspace; 2 lstat each existing parent; 3 realpath deepest existing parent + `checkReal`; 4 lstat(target) ENOENT (when the parent exists); 5 `checkCap(+1,+len)`; 6 mkdir+lstat each missing level; 7 realpath final parent + `checkReal`; 8 lstat(tmp) ENOENT; 9 open temp, then realpath(tmp); 10 write, fchmod, sync, close; 11 lstat(target) ENOENT; 12 rename; 13 afterCommit. The log-order row pre-warms the tally with one `usage` call. M18 dies by the log-order row (no temp open when the target exists), not by the create-over-existing answer.
- E-H: the `afterCommit` catch deletes the workspace's tally entry so the next `checkCap` recounts.
- E-I: `removeTree` unlinks every non-directory (`other` included).
