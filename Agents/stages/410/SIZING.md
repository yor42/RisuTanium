# #410 sizing: `.rtb` sync folder (folder mode, snapshots, biometrics), 2026-12-16

Refs #410 (no closing keyword). Docs only; no application code. Base: origin/main `c7b5cf164`. Labels: READ (source or record opened), MEASURED (a recorded run), INFERRED (reasoning, not verified). No maintainer decision was taken in this session, so no `Agents/mc/size410.md` exists (block MC-12280..12289 unused). Mechanism reads were done by two native investigators (reports in scratch `%TEMP%\size410\invA.md`, `invB.md`; a handback is not evidence, so every claim used below was cited from source by them and spot-checked in section 8).

## 0. Summary and recommendation

- The ticket is a bundle of four independent things: a folder write target, snapshot retention, encrypted-folder unlock, and Android folder access. The repo has none of the four today (section 2.1), except unused manifest fields.
- Two maintainer decisions and one lane A design input pull against each other once encryption and shared assets are combined (section 2.3): MC-688's shared content-addressed assets (maintainer, recorded as the log's paraphrase), MC-698 items 4-5 (a fresh master key per file and a device-wrapped key that never changes the backup file; maintainer), and whole-file sealing "including assets" (lane A's design input in MC-698 and MC-1096 Q2, accepted through an option label, not a maintainer decision). They cannot all hold; the F2 half can be resolved by amending the lane A input. That is the decision to take before any design.
- Recommendation: **unpark later, in slices, desktop first; drop biometrics and shared-asset snapshots out of #410** (section 6). The Android part waits for one shared SAF primitive with #1920.

## 1. What the ticket promises today

Issue #410 body (READ, `gh issue view 410`): "Folder mode for `.rtb` backups: a sync folder with snapshots, keep-last-N and an Android SAF tree plugin, plus device-local biometrics"; status deferred (MC-2037, MC-1100 O6, MC-688, MC-1096 Q6); "design not started"; labels `size:large`, `status:parked`, `post-0.1.1`. `Agents/stages/2065/RELEASE_PLAN_0.1.2.md:186` lists it parked; `Agents/Roadmap-0.1.0.md:9` defers it past 0.1.0.

| Term | What the records say | Source |
|---|---|---|
| Folder mode | MC-327 item 10: "Pack first, folder later": single-file pack, then folder mode on desktop, the Android folder plugin last; item 9: all platforms from day one for the format, a folder only where the platform allows (the plain-HTTP note is orchestrator option text). Roadmap CHORE-128 "Direction" (labelled maintainer): a sync folder any client mirrors, no provider code; a folder and a single-file pack of the same layout; Android through "a custom folder plugin with a once-per-install tree pick and persisted access, no all-files permission"; devices take turns, a restore replaces the whole state, no merge. MC-1100 O6: no folder mode in the first release | MC-327 items 9-10 (`Maintainer-Context.md:10653`), `Roadmap.md:2289`, MC-1100 O6 (`:22431`) |
| Snapshots | Option 3 of MC-688 (items are "the log's paraphrase" with no quoted maintainer words; the idea was the maintainer's, the folder-mode shape was lane A's recommendation, accepted): snapshots in a folder; assets content-addressed and shared; each snapshot a complete manifest; a snapshot is pruned when "referenced by no remaining snapshot"; a single-file `.rtb` stays self-contained and can be exported from any snapshot; format v1 carries snapshot id, optional parent id, created time, lineage. Older MC-327 item 5 ("one snapshot per backup", a folder backup overwrites the previous state) is not stated by the maintainer to be superseded; the Lane A reading is that it stands for a single-file `.rtb` (INFERRED) | MC-688 (`:15269`), MC-327 note (`:10653` block) |
| Keep-last-N | "Keep last N, auto-prune"; the default N "is asked when the folder stage is designed" | MC-1096 Q6 (`:22365`) |
| Encryption in the folder | "Yes, same scheme" (MC-698 answers; the whole-file sealing and chunked-GCM design are lane A's inputs under that entry): same Argon2id + AES-256-GCM; whether the folder can unlock without retyping the password "is decided in the sync design"; each file has a random master key, mandatory password slot is the only recovery, a password change rewrites only the slot | MC-698 items 3-4 (`:15529`) |
| Biometrics | Device-local, sync folder, later: each device keeps its own wrapped copy of the key in its own key store, and the backup file never changes; designed with the sync folder after a platform availability check (Tauri native key stores first; WebAuthn PRF only where it works). WebAuthn needs a secure context; a feature needing HTTPS may stay if it disables itself with a warning on HTTP (MC-770) | MC-698 item 5, MC-770 (`:15593`) |
| Newer-data marker | Direction listed in the Roadmap; the restore-side check already exists (section 2.1) | `Roadmap.md:2289`, MC-327 item 6, MC-1096 Q5, MC-1100 O1 |
| Deferral | Stays deferred, own parked issue, no work scheduled | MC-2037 (`:30512`), MC-2811 (`:33668`) |

## 2. Mechanism and subsystems

### 2.1 What exists and what does not (READ unless marked)

| Piece | State | Evidence |
|---|---|---|
| Retention, keep-last-N, incremental/base+delta export, folder target, sync-folder concept | Absent. `grep` for `sync folder|syncFolder|autoBackup|scheduledBackup|backupFolder` over `src` (non-lang): 0 matches. "snapshot" in `drive/` means a pre-await key copy, not a backup | invA 1.5 |
| Manifest chain fields | Present, unused: `snapshot = { id, parent|null, lineage[] }`; writer accepts `snapshot?: { parent, lineage }`, lineage capped at 32; the live export never passes it, so every file has parent null and a random 26-char id; nothing on restore reads parent/lineage | `src/ts/drive/rtb/manifest.ts:32`, `rtbWriter.ts:36,120,515-516,335`, `rtbExport.ts:361-406` |
| Export | Full rewrite every time: whole store2 closure, every referenced asset body, no base manifest; asset entry names are content hashes `a/<sha256>` so a name dedup is possible but nothing does it | `rtbExport.ts:313`, `rtbExportSources.ts:133-144`, `rtb/assetName.ts` |
| Output target | Save dialog only (`LocalWriter.init` -> `save()`), so a silent write into a remembered folder has no code path; a picker appears on every export | `rtbExportSources.ts:93-98`, `globalApi.svelte.ts:2596-2622` |
| Write atomicity | None for the final target: writers create/truncate the final path in place, no temp-and-rename of it (`native_export.rs` has `risu-write-*.tmp` staging only for `.bin` database staging); Android document exists from picker return, so a failed export may leave a partial file (desktop `discardFailedExportFile` removes it, Android/web keeps it) | `exportWriters.ts:247-420`, `native_export.rs:182-183`, `exportShell.ts:308-327` |
| File name | `local-YYYYMMDD.rtb`, local date only; `snapshot.id` random, not time-ordered | `rtbExportSources.ts:84-87`, `rtbWriter.ts:335` |
| Newer-data check | Restore-side only: compares the target's base commit time with the file's backup time (`committedAt` when unsaved edits were excluded, else `createdAt`); skipped on the Welcome restore. Device-clock based | `rtbRestorePlan.ts:365-390` |
| Restore | Whole-profile replace of units; assets and inlays are an additive copy with skip-if-present; every restore clears tool approvals, stdio approvals, folder links, script approvals and plugin grants (MC-3415, MC-2252) | `rtbRestoreInstall.ts:25-52`, `rtbAssetPlan.ts:6-9` |
| Restore from any source | `pickedRtbOfSource` takes any `ImportSource`, so restoring one file chosen from a folder reuses the pipeline unchanged | `rtbRestoreEntry.ts:38-40` |
| Sealed RTBX | Fresh random master key 32 B, salt, nonce and file id per file; password slot wraps the master key; slot table supports up to 64 slots and skips unknown types, but a file with no password slot reads as "newer" (H12); Argon2id default 128 MiB, t=3, p=1 (MC-2528) | `rtb/sealed/format.ts:155-216`, `sealWriter.ts:7,24,80-97`, `policy.ts:12-20` |
| Password handling | Typed twice at export, never persisted; restore prompts per file; nothing remembers it | `BackupChooserSheet.svelte`, `rtbSealedOpen.ts:40-110` |
| Biometrics | Absent everywhere: no `androidx.biometric` (`build.gradle.kts:105-113`), no biometric/keyring Tauri plugin (`Cargo.toml:31-37,53,80-81`); the Android Keystore wrapper creates keys without user authentication | invB 1, `KeystoreCipher.kt:22-69`, `VaultPolicy.kt` |
| Android folder access | None: no `ACTION_OPEN_DOCUMENT_TREE`, no `takePersistableUriPermission`, no DocumentFile; Android write-out is one `content://` document from the save dialog through `export_append_b64` (4 MiB chunks); the result filter does not appear to reject a tree URI (fixture, INFERRED for the full policy); the tauri dialog folder picker is `FolderPickerNotImplemented` on mobile (Roadmap, tauri-plugin-dialog 2.7.3, "confirmed" there, not re-checked) | `export_append.rs:1-46`, `MainActivity.kt:305-331`, `Roadmap.md:2290` |
| Desktop folder | A security-reviewed `folder_fs` layer with its own folder picker exists, but it is the #1269 workspace feature: desktop-only, path-based, roots stored in `.folder-roots.json` which the page is denied (`capabilities/desktop.json:64-69`), one root per workspace | `src-tauri/src/folder_fs/commands.rs:250-273`, MC-8003..8005 |
| Node server | No page-selectable folder; export dirs are fixed server paths; `.rtb` on a Node-served page is a browser download; MC-8003 rejects a host-folder route on Node as a new remote file-access surface (its ruling is about #1269; applicability to backups INFERRED) | `server/node/server.cjs:337-338`, `globalApi.svelte.ts:2615`, `Maintainer-Context.md:46563` |

### 2.2 Subsystems a folder mode touches

1. **Write path** (new): choose a target, write a file under a unique name, publish only when complete. Today's writers cannot do this (no temp name, truncate in place). Reuse: the whole `writeExport` pipeline, sealed writer, native Rust route (byte-identical format), busy/shell/cancel/report.
2. **Folder grant and listing/deletion primitive** (new, per platform): desktop path plus a dedicated root record; Android SAF tree URI with persisted permission, list/create/delete/read verbs. Neither exists. Overlaps #1920 (section 5).
3. **Snapshot naming, ordering, retention**: unique time-ordered names; "newest" and keep-last-N from a trustworthy ordering; pruning gated on verification.
4. **Restore from the folder**: list snapshots, pick one, run the existing restore. A sealed file's manifest sits inside the payload, so a list with dates and device labels cannot be built without unlocking each file; only name and mtime are visible (INFERRED from `sealWriter.ts`/`rtbSealedOpen.ts`).
5. **Encrypted folder unlock** (MC-698 items 3-5): prompt per file, or a remembered secret.
6. **Dedup across snapshots** (MC-688 items 1-2): shared assets, GC by reference count. Not required for a first slice (section 3).
7. **Settings and persistence**: a folder binding record per device. Backup-related database fields were not enumerated (invB gap); a new persisted key must follow MC-350 forward migration and carry a label only, never the absolute path (MC-8005 is the nearest precedent, INFERRED to apply).
8. **UI**: the `.rtb` entry points are `DataBackupRow.svelte` and `UserSettings.svelte` -> `startRtbExport` (`rtbExportEntry.ts:176`); the legacy `SettingsExportButtons.svelte` has no `.rtb` references (READ, grep). UI copy follows `docs/workflow/ui-copy.md`; any new `en.ts` key needs all 7 locales and localeParity (MC-058).

### 2.3 Failure scenarios and critical contracts

Critical-contract classes follow AGENTS.md (format, durability/commit order, dirty tracking, persisted read/write/GC/asset lifecycle, migration, security).

| # | Scenario | Contract class | Needed design answer |
|---|---|---|---|
| F1 | **Key model conflict.** MC-698 items 4-5 say every file has a fresh random master key and a device keeps "a wrapped copy of the key" without changing the file. Because the master key is new per file (`sealWriter.ts:7`), a device-wrapped master key opens exactly one snapshot, never the next. A remembered secret would have to be the password (or a KEK input), or the folder would need one shared master key, which reverses "fresh randomness per file". Argon2id also runs per file because the salt is per file. | Security, format | Maintainer decision Q5; format change only if a shared folder key is chosen |
| F2 | **Shared assets versus sealing.** MC-688 shares content-addressed assets across snapshots; lane A's input in MC-698 (accepted via MC-1096 Q2) seals the whole file "including assets" with a per-file key. Assets inside separately keyed files cannot be shared, so encrypted mode and shared-asset mode are mutually exclusive unless assets get a folder-level key and separate encryption. | Format, asset lifecycle | Q2; recommend full-file snapshots first |
| F3 | **Partial snapshot in the folder.** An interrupted write leaves a normally named file (manifest is the last ZIP entry, so a partial plain file has no central directory; a partial sealed file lacks the final chunk flag). Detectable only by opening it. | Durability | Write to a temp name, verify cheaply, then rename/publish; cleanup must not delete good files |
| F4 | **Retention deletes the only good file.** Keep-last-N by name or mtime counts a partial or damaged newest file; pruning before the new file is verified can leave zero valid snapshots. Verifying a sealed file needs the password. | Durability, data loss | Publish, verify, then prune; never prune below one verified file; unattended runs cannot verify sealed files without a secret |
| F5 | **Password change.** Each file has its own slot; a change cannot reach older files (rewriting a 168-byte header in place of a user-visible file is unbuilt). A folder can hold mixed passwords, and retention can remove the only snapshot readable under the old one. | Security | Document as a limit; prune never silently drops last-readable-under-old-password |
| F6 | **Ordering and clocks.** Name has local date only; id is random; `createdAt` is the exporting device's clock. Two exports a day collide; several devices in one folder ("sync") make "newest" ambiguous and the existing newer-data check inherits clock skew. | Durability | Time-ordered unique names; define "devices take turns" and a single writer per folder or a per-device prefix |
| F7 | **Silent overwrite.** Native open is create+truncate; a fixed name replaces the earlier file with no prompt (the save dialog's overwrite confirm is the only guard today). SAF collision behaviour is provider-defined (UNCERTAIN, untested). | Data loss | Never write to an existing name; unique names |
| F8 | **Unattended export vs MC-3074/3076.** The export confirms keys the Keystore cannot decrypt and unreadable conversations before writing; cancel writes nothing. A scheduled or automatic write has no confirm moment. | Security (key handling) | Q4: manual "Back up now" only, or a decision for the unattended case |
| F9 | **Hidden-page stalls.** The restore copy counter stalls with the screen off or app backgrounded (Note 9, n=1, MEASURED in `Findings-2026-12-16-restore-slow-450k.md` section 5); export behaviour when hidden is not measured. A scheduled export while backgrounded may stall; the busy entry `backupSave` blocks other work meanwhile. | Reliability | No scheduler in the first slices |
| F10 | **Space and scale.** A full-file snapshot repeats every referenced asset; the maintainer's real file is 41,578,136,604 bytes (451,832 assets); N snapshots multiply disk N times, and each export re-reads and re-writes every asset (no dedup on export). A failed write on a full disk leaves a partial file (F3). | Capacity | Preflight against free space times the new file; honest N default |
| F11 | **Restore cost.** Only one snapshot is restored at a time, so copy cost does not multiply with N. What multiplies is anything that verifies or lists many: verify reads every unit block of a file plus central-directory sorts; a sealed file adds one Argon2id (128 MiB x 3 passes, about 1.1 s on the slowest phone, INFERRED from `policy.ts` comments and MC-2528's estimate) per file. At the measured Note 9 rate on a synthetic 451,832-asset fixture (one phone, n=1) a restore copy is 6,388 s with the page in front (MEASURED, `Findings-2026-12-16` section 4); the Fold 7 report of 0.2 to 0.8 MiB/s is open as #2111 and is not explained, so the folder's restore time claims must wait for it. | Performance | Do not design a "verify every snapshot" listing for sealed files |
| F12 | **Parent/lineage.** If a delta design uses `snapshot.parent`, retention that deletes a parent breaks the chain, and restore has no parent resolution (nothing reads it). A base+delta design is a bounded subsystem rewrite (MC-697, INFERRED). MC-688 rejected deltas depending on a base, so this is not planned. | Format | Keep full manifests per snapshot |
| F13 | **Restore side effects.** Every restore clears tool, stdio, folder, script approvals and plugin grants (MC-3415, MC-2252); a one-tap restore from a folder makes that more frequent. | UX | Confirm text names it (existing behaviour) |
| F14 | **Connection keys per device.** Keystore-bound keys written empty when unreadable (MC-3076) are therefore machine-specific; an unattended snapshot can silently be missing keys. | Security | Same as F8 |

Critical contracts in this ticket: F1, F2, F3, F4, F5 (format/security/durability), the folder binding persistence (MC-350), and the SAF permission surface (security). They need `opus-reviewer` at Gate 2 and `senior-advisor` challenge of the plan (expensive to reverse).

## 3. Proposed stages (tiers per MC-2746; no token costs)

Every code stage is Tier 2 because each touches a critical contract (format, durability, security) except where noted.

| Stage | Content | Tier | Depends on | Tests and device rows (needs, not estimates) |
|---|---|---|---|---|
| S0 decisions | Answer Q1-Q7 below; designer plan and independent Gate 1; senior-advisor challenge of F1/F2 | Tier 2 plan | maintainer answers | none |
| S1 desktop manual snapshot folder (first shippable slice) | "Back up to folder" button on desktop Tauri: pick a folder once, per-device root record (label only in any backup), unique time-ordered names, write to temp name, verify, rename, then keep-last-N prune with the "never below one verified" guard; each snapshot a full self-contained `.rtb` (plain or sealed, password prompted per use, no remembered secret); restore = pick a file from a list (manifest times for plain files, name/mtime for sealed) through the unchanged restore pipeline; fork-only, nothing touches `.bin` | Tier 2, critical contracts F3/F4/F6/F7 | S0; a desktop folder primitive (generalise `folder_fs` roots or a dedicated narrow writer; its fs scope is static in `desktop.json`, dynamic scope not investigated) | unit tests: naming/ordering, prune guard, partial-file handling, name clash, injected writer seam; compatibility guard that files are ordinary `rtb 1` and open with the existing restore; PC sandbox rows (Tauri on synthetic profile): write, kill mid-write, prune, restore from list. No Note 9 row |
| S2 Android SAF tree primitive | Kotlin tree pick through `onActivityResult`/`checkedActivityResult`, persisted permission and revocation handling, DocumentFile list/create/read/delete verbs; capability design | Tier 2 security, native | shared with #1920; order in section 5 | Kotlin JVM tests like the existing policy tests; Note 9 rows (tree pick, reboot persistence, revoke, large write, delete, provider-appended name on collision); `pnpm check` plus an APK build |
| S3 Android snapshot folder | S1's engine on the S2 primitive; Android sinks need temp+rename equivalent (SAF has rename on DocumentFile, provider-dependent, INFERRED) | Tier 2 | S1, S2 | Note 9 rows: write to a real tree, interrupted write, prune, restore; hidden-page behaviour of export measured (not known today) |
| S4 (optional, probably drop) shared-asset snapshots | content-addressed shared assets and GC by reference (MC-688 items 1-2) | Tier 2 critical, format v2 | decision Q2, a new format version; older builds would classify it "newer" (rtb 1 reader refuses higher versions, `manifest.ts:113-118`) | large; not scoped here |
| S5 (optional, defer) remembered password / biometrics | Android Keystore alias with user authentication plus `androidx.biometric`, remembered secret per Q5 | Tier 2 security | S3, Q5 | Note 9 biometric rows are real-finger rows (maintainer); desktop has no key store plugin, so nothing desktop |

First shippable slice: **S1** on desktop. It reuses the existing writer and restore, adds no format version and no new crypto, and is useful on its own (rolling local copies on the PC). Rough size by stage count: one Tier 2 plan and four to six code PRs for S1 (primitive, writer publish, retention, list UI, copy and locales), then S2/S3 as the Android pair. Nothing in S1 is a phone-floor risk.

## 4. Decision-critical product questions (for the maintainer; none asked in this session)

**Q1. Should #410 be unparked, and in what shape?**
- A. Unpark later, slices S1 then S2/S3, #410 narrowed to folder snapshots (Recommended). Consequence: nothing now; desktop first, matching MC-327 item 10.
- B. Unpark now with the full scope (shared assets, biometrics). Consequence: blocked on Q2/Q5 and #1920; the largest, riskiest design.
- C. Keep parked. Consequence: the single-file `.rtb` stays the only fork backup; the rolling copy stays the user's manual save dialog.
Blocks: everything.

**Q2. Snapshot storage: full self-contained files or shared content-addressed assets (MC-688)?**
- A. Full `.rtb` per snapshot first (Recommended). Each file opens alone, no format change, encryption works per file, retention is deleting a file. Consequence: N times the disk and export time; the 41 GB library makes N=3 about 125 decimal GB (arithmetic from 41,578,136,604 bytes).
- B. Shared assets (MC-688 as written). Consequence: new format version, reference-counted GC (critical contract), and incompatible with per-file sealing (F2) unless assets get a folder key.
Blocks: S1 design (A) or S4 (B); a "no" to B means MC-688 items 1-2 are amended.

**Q3. Platforms** (A narrows MC-327 item 9's "all platforms from day one" for the folder; the format itself stays available everywhere).
- A. Desktop Tauri first, Android after the SAF primitive, none for Node and plain web (Recommended). Consequence: matches MC-327 items 9-10 and MC-8003's stance; no new remote file surface.
- B. Add a Node server folder. Consequence: a new file-access surface and decision; not recommended.
Blocks: S2/S3 (Android order), nothing for S1.

**Q4. How does a snapshot start: a manual button or unattended?**
- A. Manual "Back up now to folder" only (Recommended). Consequence: the MC-3074/3076 confirms still happen (F8); no hidden-page problem (F9).
- B. Automatic (on close, daily, after N saves). Consequence: needs a rule for unreadable keys and conversations with no confirm, a trigger, and measured hidden-page export behaviour.
Blocks: whether S1 stays small.

**Q5. Encrypted snapshots: how is the password handled?**
- A. Prompt per file, nothing remembered (Recommended). Consequence: sealed folders cannot be listed with dates or auto-verified; works everywhere.
- B. Remember the password in the platform key store (Android Keystore), optionally gated by biometrics (MC-698 item 5 as intended). Consequence: Android-only, needs `androidx.biometric` and a user-authenticated key alias; a Keystore invalidation falls back to the prompt (MC-3074); and it remembers the password, not the master key (F1).
- C. One shared folder master key. Consequence: reverses per-file randomness; format and security redesign.
Blocks: S5; whether sealed folders get any automation.

**Q6. Default N and prune rule.**
- A. Default 3, user-adjustable, never prune below one verified file (Recommended; MC-1096 Q6 left N to this stage).
- B. 5 or 10. Consequence: disk (Q2 A makes this expensive).
Blocks: S1 setting design.

**Q7. Biometrics.**
- A. Split out of #410 into its own later ticket (Recommended). The ticket text says "plus device-local biometrics" but MC-698 itself calls it "later"; Q5 B is its prerequisite.
- B. Keep in #410. Consequence: #410 stays blocked behind a platform availability check and an Android-only feature.
- C. Drop. Consequence: MC-698 item 5 amended.

## 5. Overlap and order with #1920

#1920 ("Android: SAF folder workspaces (MC-8003), post-0.1.1 sizing", open, no labels) is an unsized four-line stub: no verbs, no persistence format, no plugin design, no PR, no `Agents/stages/1920` (READ, `gh issue view 1920`, `git ls-tree`). The two share exactly one thing: an Android SAF tree primitive (pick with `ACTION_OPEN_DOCUMENT_TREE`, persisted permission, revocation, list/read/create/delete, behaviour of the binding after a restore on another device). #1920 adds the workspace gate, floor, deny rules and undo journal on top (#1614); #410 needs write-only plus listing and delete for backups. Order (recommendation): size and build the primitive once, whichever of the two is picked first owns it, the other consumes it; the primitive's spec should come from #1920's sizing session or a joint ticket, because designing it twice would repeat the largest native risk. Per MC-8005's precedent the binding must be a label that is re-picked after a restore. **#410's desktop slice S1 does not depend on #1920**, so only S2/S3 wait for it.

## 6. Risks, compatibility and what not to build

- Upstream compatibility: `.bin` is untouched; `.rtb` is fork-only (MC-774). A snapshot is an ordinary `rtb 1` file, so S1 needs no format change and older builds read it. Shared-asset snapshots (S4) or any new required part would be read as "newer" by older builds (`manifest.ts:113-118`).
- MC-350: the folder binding is a new persisted setting; it needs an automatic forward migration, and data a build cannot read is kept, not overwritten. From the first release-signed Android MVP install on, every later build must read saved data in place (AGENTS.md, MC-350); v0.1.1 is published, so the rule is live.
- Hidden-page stalls (F9) argue against any automatic trigger in the first slices.
- #2111 (Fold 7 restore speed) is unresolved: do not promise restore times for folders until it is explained.
- Not to build: provider code (Drive, Dropbox), merge or two-way sync, an all-files permission on Android, a Node host-folder route (MC-8003's stance), a base+delta chain, reuse of the zero-IV helper in `src/ts/util.ts` (CHORE-465, MC-698), a WebAuthn path on plain HTTP (MC-770), "verify every sealed snapshot" listings, an in-place password-change of old files.
- Cost-of-wrong: a pruned only-good snapshot is silent data loss; hence F4 is the first acceptance scenario.

## 7. Recommendation

**Unpark later, narrowed.** Slice S1 (desktop manual snapshot folder, full self-contained files, keep last 3, no remembered secrets) can start as soon as the maintainer answers Q1, Q2 and Q6 and Gate 1 passes; it needs no #1920 and no format change. Hold Android (S2/S3) for the shared SAF primitive. Move biometrics out of #410 (Q7 A) and drop shared-asset snapshots unless the maintainer wants to amend MC-698's per-file sealing (Q2 B / S4). Leave #410 parked until Q1 is answered.

## 8. Evidence and checks

- Investigator reports (scratch, not committed): `%TEMP%\size410\invA.md` (export/restore/credentials, complete), `invB.md` (platform folder/SAF/biometrics/#1920, partial: ImportPickBridge internals, backup settings fields and Cargo.lock versions not read). Both finished through `workflow-control finish`.
- MC entries read directly in this session: MC-327, 687, 688, 698, 770, 1096, 1100, 2037, 2811, 8003-8005; the Roadmap CHORE-128 section (`Roadmap.md:2281-2295`); `Findings-2026-12-16-restore-slow-450k.md` in full.
- Not established: tauri-plugin-dialog behaviour on Android in the pinned lock version; dynamic fs-scope extension on desktop; SAF collision and rename behaviour on real providers; export behaviour with the page hidden; `internalBackup.ts` store2 restore points (an existing rolling copy; whether it overlaps a snapshot folder was not examined); `exportPreflight.ts`. The 4-line #1920 stub also lists open questions (persistence/revocation, undo budget, Note 9 performance, binding after `.rtb` restore).
- Gate 2: fresh `doc-verifier` (41 claims: 33 verified, 8 corrections, all applied here: MC-350 now live after 0.1.1, lane A input vs maintainer decision wording, MC-327/Roadmap attribution, `.tmp` staging nuance, synthetic-fixture label, decimal GB, Q3 vs MC-327 item 9). Line numbers taken from the investigator reports in the code rows were only sampled by the verifier. Encryption (S10/S15) is in main (sealed code under `src/ts/drive/rtb/sealed`); which release first carried it was not checked.
