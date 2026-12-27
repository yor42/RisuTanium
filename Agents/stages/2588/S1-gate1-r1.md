[EDITORIAL]

# Gate 1, round 1: #3095 (stage 1 of #2588), plan-r1.md

Snapshot: worktree `C:/Projects/RisuTanium/.claude/worktrees/syncsaf`, HEAD 3fc3b7c04, untracked `Agents/mc/syncsaf.md` and `Agents/stages/2588/PLAN-S1.md` (byte-equal to plan-r1.md). Everything below is source reading; nothing was compiled or run. Rust paths are under `src-tauri/src`.

## Summary

- The design holds. I found no order of lost replies, kills or second devices that loses, replaces or tears a pack, index or sync, or that reports a false success. No path uploads from a phone.
- Seven EDITORIAL findings: claims that say more than the source shows, two outcomes the plan leaves open or describes wrongly, and test fixtures that FakeProvider cannot produce today. None reaches saved data, a key or a stuck app. They become checklist items (gates.md "Who revises"); the plan needs no new round.
- One Maintainer question: the plan skips a name without a text form, the issue says such a name stops the run.

The three questions of the core rule: saved data at risk, no. Key leak or outsider, no. App stuck, no.

## Findings

### E1. EDITORIAL, fix-in-this-PR: "a dead folder cannot answer the same way" is too strong
- Source: a query by id goes through `isChildDocument` and `getFileForDocId`, which end in `File.exists()` (esp.java `buildFile`). `exists()` is false for every failed stat, not only for a missing file. So "not found" also means "could not look".
- Where it matters: a root folder whose own row still answers while its contents cannot be read gives an empty list, five times "not found", and a good own row. The plan then calls it empty.
- Steps, likelihood, loss: a storage card failing or being pulled during set-up; rare; nothing lost. The next step is a create on the same storage, which fails or meets the taken name (`createDocument` uses `buildUniqueFile`, then `mkdir` or `createNewFile`; neither replaces a file).
- What the check does catch: the provider being out of file handles, a lost permission to list, a short outage. Those are the likelier causes, so it is worth having.
- The same holds for `read_range`: "only a truly absent file gives `NotFound`" is false when the storage goes away between the list and the read. `read_marker` then answers "absent" (slots.rs). No write follows, because `init_commit` lists again first.
- Correct: the Summary line for A, the "Empty root" text, the "Reads" text and invariant 5. Say "narrows", and name this case beside the sub folder gap.
- Optional and cheap: when the confirming query says "not found", also ask for the root's own row before answering `NotFound`. The plan already treats "not found" as `Io` for a listed sub folder for this very reason.

### E2. EDITORIAL, fix-in-this-PR: "all or nothing per folder, so a non-empty answer is trusted" is not proven by the cited source
- fsp.java shows only `FileUtils.listFilesOrEmpty(parent)`. Whether a read error in the middle of a folder gives a short list is decided in Android's core library, which is not in `src-aosp`. From memory, its native list loop does not check for an error after the last entry, so a short list would be possible. UNCERTAIN; the premise row should not say REOPENED for it.
- Also, `includeFile` takes the type from `isDirectory()` and the size from `length()`. Both answer "no" and 0 when the stat fails. So this provider never leaves a size out, but it can report 0 for a file that vanished during the listing. The "missing size" rule does not cover that.
- Consequence checked: a missing row acts like a row of the plan's gap table. A false size of 0 makes a key, marker or sync look damaged for that one run (`classify_slot`, `parse_marker`, `open_root`). `slots_prune` never touches a damaged key, and `delete_if_size` does not match a size of 0. A root list without the marker row but with sync data answers `leftoverData`, which writes nothing.
- Rare, no loss: known-limitation. Correct the sentence and the premise row.

### E3. EDITORIAL, fix-in-this-PR: the gap table leaves out three engine steps
- **Verify after a push** (`run_verify_with`, push.rs): it lists again. A wrongly empty shard or `snapshots/` makes the verify fail and records the phone's own good sync as verify-failed for good (`fail_verify`). The next Sync publishes a new one that supersedes it. Cost: a second upload.
- **Recover** (`run_recover_at`): an empty `snapshots/` answers `absent` for a pending push that did land. The next push carries its packs. No loss.
- **Check and repair** (check.rs): objects count as missing and are uploaded again.
- The cause is also described too narrowly. "A storage fault on one sub folder" should include the provider failing to open that one folder, for example when it is out of file handles.
- "Loses no saved data" holds for all rows, these three included. See question 1.

### E4. EDITORIAL, fix-in-this-PR: a lost reply while creating a marker or key is described wrongly and has no test
- The plan says `Exists` is answered "only when a listing really shows that name or a case variant". After a lost `createFile` reply the listing shows exactly that name: the sink's own empty file. Read literally, `init_commit` would then remove its key and answer `joinExisting` (another device set this up), which is false. The Risks section says it answers an error. The rule needs one more sentence: a create whose reply was lost or could not be read answers `Io`, whatever the listing shows.
- The limitation says the folder "then has a marker and no key file". In the usual case the marker is empty, because the write comes after the create. Every device then sees a damaged marker, not a good one without a key. The way out is the same, and the folder is new, so nothing is lost.
- The same limitation applies to a key at a password change: an empty key file stays, which no build removes (`slots_prune` skips damaged files). The old password keeps working and the change reports an error.
- Missing from the known limitations: a kill or an unproven undo after Android made `risutanium-sync (1).json` leaves a marker copy, and every PC then stops with `set-up-twice` (`hands_off`, gc.rs). It needs a lost set-up race plus a failure, so it is a known-limitation of one line.
- T19 needs the row "create reply lost, file made: `Io`, never `Exists`", with a mutant that answers `Exists`.

### E5. EDITORIAL, fix-in-this-PR: FakeProvider cannot produce some planned rows
Stage 1's list of FakeProvider additions should also name these. All are in `saf_tree/fake_provider.rs`, which the plan already changes.
- **T7, "grant gone: `RootMissing`".** `persisted` always answers the grant and ignores scripted failures. A `Security` failure therefore becomes `Denied`, which the plan maps to `Io`.
- **The root's own row.** `rootInfo` always answers a good folder and ignores scripts too. So the plan's rule "all five not found: the root's own row must then be a directory" has no test and no mutant. Add both.
- **T19 and M21, "failed write leaves no file".** The fake hands out a working descriptor on a scratch file. A failed `openWrite` does not reach the write step. It needs a descriptor that refuses writes.
- **T16 and M18, "a target of another length".** A target that is there beforehand is caught by the check before the move, so the test would pass without the length rule. The file in `tmp/` must change its length between `sync_all` and `publish`, and the move must be applied with its reply lost.
- **Move onto a taken name.** The fake adds a suffix; Android refuses, and Kotlin reports `uncertain`. Add one scripted row: a rival appears after the check, `uncertain`, the source still in place. Expected `Io`, both files unchanged.

### E6. EDITORIAL, fix-in-this-PR: two outcomes of a lost reply are not stated
- A rename whose reply was lost but which was applied: the table's one look is written for the target folder. Say whether `publish` goes on to the move or answers `Io`, and give T17 that expected answer. Both are safe.
- A call that timed out can still land later (`bounded`, plugin.rs; the wait is 30 s). A sync can then appear in `snapshots/` after the push reported a failure. `recover` finds it as `present` when no new push has begun; otherwise two lines stand and the devices ask. No loss. One line under Risks.

### E7. EDITORIAL, fix-in-this-PR: the plan departs from the issue without saying so
- #3095 says that a missing size, a name without a text form or an unreadable folder "stops the run and is never guessed". The plan skips the name, ignores a missing size on foreign top-level files, and accepts the gap for sub folders. Open items says "No product question is open".
- The last two are sound and need only be named as departures. The first is the Maintainer question below.

## Maintainer questions

**Q1 (policy-conflict): a file whose name has no text form.** The issue says it stops the run; the plan skips it and counts the folder as not empty.
- Skipping is safe for saved data. The sync's own names are plain ASCII, so such a file is never one of them, and a phone deletes neither it nor anything because of it.
- It is close to what a PC does. `classify` (sink.rs) ignores such a name at the top level and lists it as an unused file inside the sync's own folders; a PC never stops for it. The phone would not show it.
- It is almost unreachable: only an unpaired surrogate or more than 8,192 characters has no text form (`asciiEscape`, SafTreePolicy.kt).
- Options: (a) skip, as planned; (b) stop, as the issue says, so that one odd file blocks Sync on the phone until it is removed.
- Recommended: (a). (b) protects nothing and can get Sync stuck.

## The seven questions

**1. Listings.** The table is right for the steps it names, with E1 to E3.
- Set-up: the marker and the key are made with a create that never replaces a file.
- Push with a base and an empty `snapshots/`: `preconditions` finds no tip and answers `not-fast-forward`.
- Push of a new device: a second line; PCs then see two tips, also `not-fast-forward`, and ask.
- Pull: any object that is not in the folder stops it before a write (syncPull.ts).
- Prune: refuses when the file to keep is not listed. A listing that misses a newer key still deletes only keys older than, or replaced by, the one kept, so a key always stays.
- Ages: used only by the sweep and the clean-up, which a phone does not run.
- The sub folder gap is rightly a known limitation: rare, no saved data lost, and the listed alternatives write to the folder or stop healthy ones.

**2. Name without a text form.** Safe; see Q1.

**3. publish and create_exclusive.**
- Rename then move is the right order. `offer` (clean.rs) holds back only strays in `snapshots/`, so a leftover in `tmp/` is offered once due, and strays do not appear in `gate` (gc.rs), so they do not stop a sweep. CONFIRMED.
- A kill leaves only `tmp/<tag>-<id>.part` or `tmp/<final name>`. Today's builds take the first as a temp and the second as a stray.
- Success is claimed only when the exact name and length are at the target and the source is gone. Names are random, so no other file fits.
- Android's move checks and then renames. Replacing a file would need the same 26-character id in the same moment. The marker and keys never go through a move.
- A sync app can carry a marker or key while it is still empty. That is the torn state MC-14741 already accepts.
- Left open: E4 and E6.

**4. Delete guard.** It cannot be gone round from the engine: sweep, clean-up, own temps, `init_commit` and `slots_prune` all delete through the sink, and `publish` never replaces. It blocks nothing the phone needs:
- own temps carry the session's own tag (`cleanup_own_temps`);
- the undo of a failed set-up and `slots_prune` name a `Slot`, which is allowed (MC-17320);
- the removal of a half-made marker happens inside `create_exclusive`, not through `delete_if_size`.

**5. Desktop and page code.**
- Every place that names the concrete sink is in session.rs, slots.rs and push.rs; the other users are generic. Tests that name `DesktopSink` build their own, and `refuse_targets` is called only on such a sink. The closures passed to `run_on_bound_sink` infer their type. So the tests should compile unedited; not compiled here.
- `run_sweep` answering `phone`: `sweepLine` finds no text and returns null, because a stop is present. Quiet.
- `run_apply` answering `phone`: `cleanStopText` falls back to the general error text. Both safe, and unreachable in this stage.

**6. Upload.** Impossible in this stage. I scanned all 53 commands: each reaches its platform gate before it spawns work or touches the app state. The record honours only `kind: "path"` (record.rs). The self-test builds the sink without a session or real data.

**7. Tests and mutants.** Each mutant is killed by a named test, except as E4 and E5 say. The unix-only tests need a Linux run, as the plan's open item 1 states.

## Simpler path (advisory)

- Writing packs directly under their final name would remove the rename, the move and the settling. Not recommended: a killed phone would leave half-written syncs in `snapshots/`, which PCs read as damaged and which stop their sweep.
- One real saving: drop the rename back after a failed move. The trait asks for it, but its result is best effort anyway, a taken random name does not happen in practice, and a PC already handles the leftover. It would remove one undo branch, part of T15 and M15. Cost: up to one pack left behind after a failed move, where today the next Sync removes it. Either choice is fine.
- No rewrite would remove the class of doubtful listings; it comes from Android's provider.

## Non-blocking improvements (advisory)

- T3 or a new row: after a failed write, `append` and `sync_all` answer `io` until a cut (trait promise in sink.rs). Benefit: a full phone is a normal case. Cost to the user: none.
- Let `create_temp` also forget the remembered `tmp` folder when it fails, not only `publish`. Otherwise it stays wrong until the session closes.

## Rebuttals from the previous round

None; this is round 1.

## Evidence and limits

- Read: the plan, packet, ambiguity report, issue #3095, MC-17280 to 17282, MC-17320, MC-14741, MC-14744 to 14747, SIZING sections 2 and 8, gates.md.
- Rust: sink.rs, sink_desktop.rs, clean.rs and slots.rs whole or nearly whole; the relevant parts of session.rs, push.rs, gc.rs, view.rs, pack.rs, record.rs and base.rs; saf_tree wire.rs, tree_io.rs, tree_write.rs, plugin.rs (first half) and fake_provider.rs.
- Kotlin and page: SafTreeOps.kt, SafTreePolicy.kt; parts of texts.ts, syncRun.ts and syncPull.ts.
- AOSP: fsp.java and esp.java for create, rename, move, both queries, open and id resolution. Neither sets loading or error extras on a child listing. CONFIRMED.
- Command scan: a read-only inline script found 53 `#[tauri::command]` functions, none with a spawn or an app access before its gate. COMPLETE for `sync_folder/*.rs`.
- Not checked: Android's core library and `FileUtils` source, `DocumentsProvider` itself, compilation, any run, and Android 10's exact version of these classes. Rows G1 to G8 cover the last on the device.
- Artifacts: this file only. Nothing in the repository was changed.
