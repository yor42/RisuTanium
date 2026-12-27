# #2588 sizing: the sync folder on Android

Session syncandroid, 2026-12-27, base `eb553ba26`. Sizing only: no application code was written. The maintainer answered on 2026-12-28 (MC-17280 to MC-17282): build in 3 PRs, phones never delete packs, keys go sealed into the folder, MEGA first. Code facts are as of the base; #2806 was merged after it (PR #3092).

Labels: **MEASURED** (this session, or an earlier report that is named), **SOURCE** (read in our code or in public Android or app source), **LISTED** (an app's own store page, help page or release notes), **ASSUMED** (not checked).

## 1. Short answer

- **It can be built.** Android's folder access can do what the engine needs, with two gaps: it cannot flush a directory, and create and rename never refuse a taken name (they pick another name), which the sink has to detect. It is slower than plain files; the folder calls look fast enough (scratch app, not the real app).
- **Many people could probably not use it as they are** (LISTED, not tested). For the official Google Drive, Dropbox and OneDrive apps we found no way to keep a real two-way folder on the phone. It needs an app that does: MEGA, Syncthing-Fork, FolderSync or an Autosync app.
- **Recommendation:** build it in three PRs through the folder picker, off by default, with one clear warning, and leave every delete of packs and old syncs to the PCs in the first version.
- **Must be solved before a phone may upload: connection keys.** Built as it is, a phone's upload would replace the saved keys on the PCs with values that no PC can read (section 6, item 5).
- **Riskiest part of the folder access:** Android can report a folder that it cannot read as empty, with no error. The clean-up must never act on that.

## 2. What Android's folder access can do

Phone: Note 9 `29f3cde9193f7ece`, Android 10, scratch app `dev.risu.syncprobe`, made-up files, 300 pack folders with 2 files each. "Picker" is the Storage Access Framework (SAF). "Plain" is ordinary file calls in `Android/media/<app>`.

| Need of the engine | Picker | Plain | Evidence |
|---|---|---|---|
| Make a pack (folder, 2 small files, flush) | 87 ms mean, 142 ms p95 | 6 ms | MEASURED; the picker run writes under the final name, the plain run also renames |
| List everything (about 300 folders, 600 pack files) | 0.8 to 1.2 s | 0.05 s | MEASURED, 3 runs each |
| Sizes in a listing | yes, from this provider | yes | SOURCE and #1920 spike R-4 for the picker; this run for plain files; another provider may leave a size out |
| Read 4 KiB, opening each time | 1.7 ms | 0.07 ms | MEASURED, n = 1,000 |
| Read 4 KiB from a file kept open | 0.02 ms | not run | MEASURED, n = 1,000 |
| Write and flush a 256 MiB file | 1.7 s (312 MiB written, with one cut) | 1.4 s (256 MiB written) | MEASURED, one run each |
| Cut a part-written file back | yes; the size after the cut was not read in this run | not run | MEASURED: call only here; sizes checked in #1920 probe P-2 |
| Move and rename a finished file | 67 ms together | included above | MEASURED, one file |
| Delete | 17 ms mean (n = 20); 65 ms in the #1920 spike | not run | MEASURED |
| Never replace an existing file | rename and create do not refuse: each picks another name, ignoring case, so the sink must compare the returned name and undo; move refuses (SOURCE) | exclusive create refuses; hard links refused | MEASURED (#1920 spike for the picker; this run for plain files) |
| Flush a directory | no call for it | works | SOURCE; MEASURED |
| Access given up by the app | list and create failed at once with `SecurityException`; open files not tested | not applicable | MEASURED |
| App ended while writing | a part-written file stays | the same | MEASURED: 370,147,328 and 369,868,800 bytes were left |

What follows for the engine:

- **Rename exists.** The issue expected a sink without it; on this provider a finished file can be moved and renamed. The engine's rules for half files (random names, a pack counts only with its index and exact size) still carry the safety.
- **No directory flush.** After a power cut a finished file may be missing. The engine already treats this flush as best effort (`sync_dir_soft`). Not tested: a real power cut.
- **A missing size must stop the run.** Today `saf_tree/wire.rs` turns a missing size into 0, and the listing drops names that have no text form without a word. The sync sink must refuse a missing size; a name without a text form is skipped (MC-17321).
- **An unreadable folder looks empty.** Android's provider lists through `listFilesOrEmpty` (SOURCE, Android 14). The engine has other brakes (missing-root checks, ages of 7 and 8 days), but none was written for this.
- **A large library:** about 620 packs would list in roughly 2 s if each had its own folder; they share folders, so it may be less. CALCULATED, not measured. A Sync lists several times.
- **Newer Android is not measured.** It may be slower (ASSUMED).

## 3. How a phone gets the files

| App | A real folder on the phone, both ways | Evidence |
|---|---|---|
| MEGA | yes, has two-way sync with a device folder | SOURCE (its public Android code). Whether free accounts have it: not found |
| Syncthing-Fork | yes | SOURCE |
| FolderSync, Autosync apps | yes | LISTED |
| Google Drive, Dropbox, OneDrive (official) | none found | LISTED; not proof that there is none |

No sync app was run on a phone. The desktop version was tested with MEGA only (MC-17172), and the automatic delete of packs with no real sync app at all (MC-17173).

The phone also needs room for the folder's copy besides the app's own data, so a large library takes its space about twice (ASSUMED from the layout).

## 4. Ways to reach the folder

| Way | For | Against |
|---|---|---|
| **A. Folder picker** | No new permission; #1920 built the base; the folder survives an uninstall (ASSUMED: it is ordinary shared storage); fits MC-199 item 3 | Slower; needs a new sink; newer Android refuses the storage root and Download itself |
| B. "All files access", switched on by the user | Faster on small files (ASSUMED; measured only in the app's own folder, about 14 times for making a pack); the desktop sink could mostly be reused (ASSUMED) | **Against the standing ruling MC-199 item 3, "no all-files permission"**; lets the app read all shared files; Android 10 and older need another permission |
| C. The app's own `Android/media` folder | No permission, fast | **Unsafe, rejected.** Android deletes it on uninstall (MEASURED, seen in the session; the listing was not saved; SOURCE agrees). The system service can also delete it when app data is cleared (SOURCE for the service, not for the Settings button). A sync app could carry that delete to the PCs |
| D. Leave it | Free | A phone moves data only by `.rtb` or `.bin` backup, by hand, as today |

A is recommended. Its speed is enough: the slow part is the number of files, and packs keep that low.

## 5. Memory, time and a killed app

- Memory on a phone is **not measured**. On a Windows PC the test process for the folder walk peaked at 392 MB with 450,000 made-up assets, set-up included (`Agents/stages/2884/SIZING.md`). The page sends its upload in batches of about 4 MiB. A phone with little memory may end the app in the middle.
- The first upload on a phone is **not measured**. Folder calls cost about 0.1 to 0.2 s per pack (CALCULATED); reading, encrypting and writing the data come on top.
- **After an interrupted pull the next pull flushes every asset again.** With 450,000 made-up assets this took 525 s on a Windows PC before #2884 and 43 to 44 s after it (PR #3029). The quick way is for Windows only; elsewhere each file is still flushed on its own. A phone is interrupted more often than a PC, so a large library could wait for minutes. Not measured on a phone; PR 2 has to measure it.
- An app that is hidden may be stopped by Android. A sync run already counts as busy work, which starts the keep-alive service on Android (SOURCE, not run on a phone). The plan must check that this is enough for a long run.
- **Browser-side stores after a kill** (MEASURED in the scratch app's own web view, 4 rounds with `am force-stop`, about 9 writes per second):

| Round | Last write | IndexedDB, `strict` | localStorage | Receipt in localStorage |
|---|---|---|---|---|
| 1 | 36 | 36 | 29 | 29 |
| 2 | 41 | 41 | 35 | 35 |
| 3 | 49 | 49 | 43 | 43 |
| 4 | 57 | 57 | 51 | 51 |

`localStorage` lost under about a second of writes; IndexedDB lost none. The receipt never got ahead of the value. This does not prove a power cut. **What follows:** if the app is ended soon after a pull, old `localStorage` values can come back. At the base the next Sync uploaded them; #2806 (merged after the base, PR #3092) makes it ask first, with known limits listed in that PR. A phone is ended more often than a PC, so the check has to be tried on a phone before a phone may upload. Sent to the #2806 session.

## 6. What is reused and what is new

Reused unchanged: folder format, encryption, packs, views, pull and push logic, pages and questions. The engine's functions already work over the `SyncSink` trait.

New or changed:

1. A picker-backed sink, with strict listings.
2. `session.rs`, `slots.rs` and `push.rs` name the desktop sink directly, and `pull.rs` takes its free-space function; they need one per platform.
3. The folder record gets `kind: "saf"`. Older builds read an unknown kind as "not honoured" and do not use it, so this is a safe forward step (MC-350). Older Android builds refuse the sync commands, so they never rewrite it.
4. The desktop-only gates (Rust commands and the Settings row), the folder pick, and rules for a tree that is also a #1920 folder: the two uses share one grant.
5. **Connection keys.** The upload has no key step at all. On a phone with the Keystore a saved key is an envelope with an empty plain key, and it travels as it is, inside the settings. A PC cannot read any of them, and a pull would replace the PC's own keys with them (SOURCE, traced twice, not run). It concerns all keys, not only those that the phone can no longer decrypt; the secrets of MCP servers have the same shape. The maintainer ruled on 2026-12-28 (MC-17281): the phone unlocks its keys and puts them into the sealed folder, as a PC's upload does. This amends the second half of MC-12979 item 7 for the sync folder. Stage 2 (#3096) builds it, with a test for the pull from phone to PC. **Open for the stage 2 plan:** a key that the phone cannot unlock must not blank a working key on a PC. Writing it empty under MC-3074/3076 does that, unless the pull keeps the PC's key. The plan settles this, asking the maintainer if it is a product choice, before a phone may upload. **Until then a phone must not upload.**
6. The device record must not travel in an Android backup to a second phone, or two devices share one tag. ASSUMED from the manifest, which does not switch backup off; the no-backup directory avoids it.
7. Wording: 121 lines in the `syncFolder` section of `en.ts` contain "PC"; 8 languages.

## 7. Size and stages (estimates)

| PR | Content | Code / tests, lines | Shown to users |
|---|---|---|---|
| 1 (#3095) | Sink, strict listing, one type per platform; desktop unchanged | 900 / 1,200 | no |
| 2 (#3096) | Folder pick, record, revoked access, **connection keys**, check of the keep-alive, flush after an interrupted pull | 900 / 1,200 | no |
| 3 (#3097) | Row, warning, wording in 8 languages, phone rows with a real sync app, including a half-arrived folder and a carried delete | 500 / 300 | yes |

For scale: the desktop sink is 677 lines, its tests 1,037. Every PR is Tier 2 and critical, with a designer plan, Gate 1 and a fresh opus review.

## 8. Risk to data

- **To the PCs, saved keys:** see section 6, item 5. Has to be solved, not accepted.
- **To the PCs, deletes:** a phone that deletes packs by mistake, because a sync app carries deletes everywhere. If the phone runs no clean-up, no removal of old syncs and no sweep, it deletes no pack and no old sync. Its own temp files are still removed. (Corrected in #3095: only the clean-up moves damaged files, no repair does, so a phone moves none. By MC-17320 it does delete the old key file after a password change.) The PCs keep cleaning up. Cost: with phones only, old packs stay.
- **To the phone and the PCs, after a kill:** old browser-side values can return; the #2806 check asks before uploading them, with known limits, and is not tried on a phone.
- **To the phone:** a pull replaces the phone's data, as on a PC, with the same questions and undo rules.
- **Desktop:** PR 1 touches shared code. Existing desktop tests must pass unchanged.

## 9. Cheaper ways

- Leave every delete of packs to the PCs (in the recommendation).
- A phone that only takes data and never uploads. It closes every risk to the folder, but changes made on the phone stay there. Whether the engine allows a device without its own snapshot was not checked.
- Do nothing and use `.rtb` backups.

## 10. Not checked

A real sync app on a phone; Android 11 and later; an SD card or cloud provider; a real power cut; memory and time with a large profile; the real app instead of the scratch app; which driver localforage picks on a phone.

## 11. The phone run

Lease `syncandroid-p1`, returned with status ok and a baseline equal to the start. The scratch app and the test folder were removed. Two slips, neither changed anything on the phone: the first calls had their paths rewritten by the shell and failed, so the first folder pick was refused before a press; and the closing network check was refused by the guard because it was called in the wrong form. Wi-Fi was off at the start and this run never switched it; its state at the end was not read separately. The standard reset at the end also cleared the data of the RisuTanium test app on this test phone.
