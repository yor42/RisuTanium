# #1920 S0 / #2126: Note 9 SAF tree spike, findings (2026-12-16)

Refs #2126 #1920 #410. Tier 1 measurement; no application code, no manifest change. Throwaway harness: `Agents/Tools/saf-spike/` (opt-in test tool, standalone package `dev.risu.safspike`, plain javac/d8, never the RisuTanium app). Raw run records (not committed): `%TEMP%\risu-b715\saf2126\run1..run4\run*-result.md`, `run3\results-full.txt`, `run4\results-after-plan4.txt`, guard logs `run*\adb-commands.log`, lease end evidence `end\reset-end-evidence.md`.

## 0. Setup and caveats (apply to every row)

- Device: Samsung Galaxy Note 9 **SM-N960N, phone 1 (serial 29f3cde9193f7ece), Android 10 (SDK 29), security patch 2022-07-01, build QP1A.190711.020.N960NKSU3FVG4**, Korean UI. `ro.build.version.sem_platform_int` empty. `df /sdcard` read 117,712,248 KiB total and 101,946,624 KiB available (about 112.3 GiB total, 97.2 GiB free). The sizing's "unverified Android 10" is now **measured**.
- Harness builds (debug, targetSdk 30, minSdk 26, scratch key, installed as `dev.risu.safspike` only): `6DE1E554E68EC97A9C8922A39C5AE868CF5F9D1B813B9F5F847E48D0129BF7B9` (runs 1 to 3), `25705FA5E501DB0AD3EAB900775BCD6DBB572F8B921269DE01C37A18B562189D` (run 4; adds the `case` probe). Source commit base: origin/main `1b6805c03`.
- Provider: local `com.android.externalstorage.documents`, internal storage (`primary`). Raw `DocumentsContract`/`ContentResolver` calls from the app process (what a native module would use), not DocumentFile/androidx.
- Synthetic data only (zero-pattern and counter bytes in a throwaway folder `SAFSpikeRoot`). Wi-Fi off read back at start and end of runs 1 to 4 (`wifi_enabled=off associated=no validated=no`); no reverses existed or were created; Fold 7 and Tab S9 never touched.
- Each timing row is **one run on one phone** (n = number of calls inside it); there is no repeat across runs, no thermal control, and the phone was awake and otherwise idle. These are best-case-for-this-device numbers, not a spread. Latency is wall time in the app process including the Binder hop to the provider.
- Candidate state: the phone's installed `io.github.yor42.risutanium` was never installed over, cleared by the runs, or force-stopped; `apk-readback` at the end of run 4 read `0021772f52719965a672b187fe91f467c6039eaead08408920769e18dca00ab8` (unchanged draft 0.1.1). The lease end helper then ran its standard `pm clear` of that package (synthetic data only; the APK is unchanged, not re-read after that clear). Phone 1 was rebooted once (run 4 step 5). `/sdcard/SAFSpikeRoot` was created and removed (`rm -rf` exit 0; the removal was not read back).
- Picker driving: the guard `pick` verbs could not locate the confirm button (Korean text; `android:id/button1` is accepted only on save screens), so run 1 hit PICK-LOCK and stopped. Run 2 used the dump-then-tap-bounds recipe of `import-bin.ps1`, as the maintainer ruled on 2026-12-16 for the Note 9. Taps were limited to the confirm button and the system allow dialog naming `SAFSpikeRoot`; the volume-root and Download confirm buttons were **not pressed**, so no broad grant was ever taken.

## 1. Rows

Notation: **M** measured on the device in this spike, **I** inferred (no device read). Times in ms.

### 1.1 Picker, grant, persistence

| ID | What / command / source | Result | n | Type |
|---|---|---|---|---|
| F-1 | `ACTION_OPEN_DOCUMENT_TREE` (read+write+persistable+prefix flags) with `EXTRA_INITIAL_URI` = `primary:SAFSpikeRoot` | System picker (`com.android.documentsui`) opened at SAFSpikeRoot; honoured the initial URI for root, Download and the folder. Confirm button text names the folder (`'SAFSPIKEROOT'에 액세스하도록 허용`); after it, a **second system dialog** ("allow access to files stored here and future content", buttons 취소/허용) must be allowed. Result code -1, URI `content://com.android.externalstorage.documents/tree/primary%3ASAFSpikeRoot`, returned intent flags 195 (read 1 + write 2 + persistable 64 + prefix 128), `treeDocId=primary:SAFSpikeRoot`. Two taps drove it. | 1 | M |
| F-2 | `takePersistableUriPermission(read|write)` then `getPersistedUriPermissions()` | `take ok`; persisted=1, r=true w=true, persistedTime 1797430444322 | 1 | M |
| F-3 | `am force-stop` the app, relaunch, `status` | persisted=1, same persistedTime, root listing works | 1 | M |
| F-4 | `install -r` of a rebuilt APK with the same signing key (app update) | persisted=1 kept, same persistedTime, root listing works | 1 | M |
| F-5 | `adb reboot` (no unlock needed: plain swipe lock screen, no credential), relaunch, `status` | persisted=1, same persistedTime, root listing works without opening the lock screen | 1 | M |
| F-6 | `releasePersistableUriPermission`, then list | persisted=0; both the status root query and a later list fail with `SecurityException: Permission Denial ... requires that you obtain access using ACTION_OPEN_DOCUMENT` | 1 | M |
| F-7 | Uninstall + reinstall of the harness | persisted=0, stored tree null (grant was already released in F-6; revocation by uninstall alone was **not** tested) | 1 | M (partial) |
| F-8 | Maximum persisted grants | Not tested (needs many picks). AOSP's limit for Android 10 is believed 128 per app; unverified here | 0 | I (unsourced) |
| F-9 | Revoke from Settings > Apps | Not tested (Settings is out of bounds for the agent rules) | 0 | not run |

### 1.2 Bind refusals of this Android version

| ID | What | Result | n | Type |
|---|---|---|---|---|
| B-1 | Picker opened at the internal-storage volume root | Confirm button `'백의 GALAXY NOTE9'에 액세스하도록 허용` is **enabled and clickable**; no warning or disabled state (dump: `android:id/button1`, enabled=true, clickable=true). Not pressed. | 2 (runs 1, 2) | M |
| B-2 | Picker opened at Download | Confirm `'DOWNLOAD'에 액세스하도록 허용` **enabled**, no message element in the dump. Not pressed. | 1 | M |
| B-3 | Android 11 and later block volume roots and Download in the picker | Not this device; from AOSP/platform docs, not re-checked | 0 | I |

So on this OS the picker refuses nothing: the app must refuse a volume-root or Download tree itself, after the result returns, and release the grant (the sizing's INF is confirmed as a requirement). What `treeDocId` the root and Download picks would return (`primary:` and `primary:Download` are the expected values) was not observed, because pressing would have granted broad access (stop condition, not asked).

### 1.3 Rates and latency (provider `externalstorage`, internal storage)

| ID | Operation | Result | n | Type |
|---|---|---|---|---|
| R-1 | `createDocument` (`application/octet-stream`, 1 KiB write after) into a fresh dir, `d1k` | create mean 15.7, p50 13.9, p95 26.8, p99 49.4, max 66.4; write 1 KiB mean 3.45, p50 2.81, p95 6.9; create+write about **19.2 ms/file**, 15.7 s of create calls for 1000 files (19.2 s with the writes) | 1000 | M |
| R-2 | Same, second fresh dir `d1kb` after `d10k` existed (10,000 entries elsewhere) | create mean 15.1, p50 13.2; write 3.3; chunk mean 18.4 | 1000 | M |
| R-3 | Empty-file `createDocument` only, one dir grown to 10,000 entries | mean 18.0, p50 16.1, p95 32.4, max 80.6; total 180.3 s. Per-1000 chunk mean: 9.7, 11.6, 13.3, 15.2, 16.6, 18.4, 20.3, 22.3, 25.2, **27.6** | 10000 | M |
| R-4 | `queryChildDocuments` full projection (id, name, mime, size, mtime, flags), 1000 entries | query 72.8 to 113 (5 reps, cold first), full iteration 79.6 to 129.9, about 80 to 130 us/entry; id-only projection 37.7 | 5 + 1 | M |
| R-5 | Same, 10,000 entries | query 746 to 775, full iteration 795 to 871 (about 80 us/entry); id-only 429 | 5 + 1 | M |
| R-6 | Single-document query by id (name, size) | mean 2.32, p50 2.24, p95 2.68, p99 4.19 | 1000 | M |
| R-7 | Read a 1 KiB file: `openInputStream` + read | mean 1.83, p50 1.80, p95 2.03 | 1000 | M |
| R-8 | Same via `openFileDescriptor("r")` + FileInputStream | mean 2.02, p50 1.93, p95 2.53 | 1000 | M |
| R-9 | `renameDocument` (in the 1000-entry dir, 500 files) | mean 31.7, p50 26.8, p95 57.6, max 80.2 | 500 | M |
| R-10 | `deleteDocument` per file | mean 64.9, p50 61.8, p95 90.4, max 163 (the first 500 listed rows of `d1k`, which then held 1001 entries because the case probe had added one; 501 remained) | 500 | M |
| R-11 | `deleteDocument` of a directory (result true with children inside, so the provider deletes recursively; inferred from result and timing) | 10,000 children 11,623 ms (1.16 ms/child); 1000 children 1,567; 501 children 832; 2 children 185 | 4 | M |
| R-12 | Large file write, `openFileDescriptor("w")`, 1 MiB buffer, then `fd.sync()` | 256 MiB: 1,289 ms total including sync 281 ms = **198.5 MB/s**; reported size exact | 1 | M |
| R-13 | Same, 64 KiB buffer, 32 MiB, sync | 226 ms total, sync 151 ms = 141.4 MB/s | 1 | M |
| R-14 | Same, 1 MiB buffer, 64 MiB, **no** sync | 202 ms = 316.2 MB/s (data may not be durable) | 1 | M |
| R-15 | Read back the same large files (CRC32 equal to what was written in all three) | 256 MiB 627 MB/s, 32 MiB 1,119 MB/s, 64 MiB 596 MB/s; likely page-cache reads of just-written data (inferred), so an upper bound, not cold throughput | 3 | M |
| R-16 | Baseline: `java.io` create + write 1 KiB in the app's own external files dir | mean 0.372, p95 0.47; list 1000 entries 2.9 ms | 1000 | M |

Derived (arithmetic on the rows above, not separate measurements): SAF small-file create+write is about 52 times the direct cost (19.2 vs 0.37 ms) and a 1000-entry listing about 25 times (73 vs 2.9 ms, best rep). Per-file work is dominated by the provider IPC, not by the bytes: a 256 MiB write is 1.3 s but 1000 small files take 15.7 s.

**Extrapolation to the 450,000-entry restore case (I, from R-1, R-3):** the per-directory create cost rises about linearly with the entries already in that directory (9.7 to 27.6 ms over 10,000), and a fresh sibling directory returned to the small-directory cost (R-2). Creating 450,000 files in a single directory would extrapolate to several hundred milliseconds per create (hours to days); sharded into directories of at most about 1000 entries the measured create+write cost is 18.4 to 19.2 ms per file (R-1 and R-2), i.e. **about 2.3 to 2.4 hours** for 450,000 files on this phone, before listing and verification. A lower figure would need the 9.7 ms empty-create cost of a fresh directory (R-3, first chunk, no write) plus the 3.4 ms write, about 13 ms and 1.6 hours; that combination was not measured together and is not claimed. Linear growth is an extrapolation past 10,000 and was not measured. The cause of R-1's higher create mean than R-3's first chunk (15.7 vs 9.7 ms; R-1 has a write after every create, R-3 none) was not established.

### 1.4 Resolve and exact names

| ID | What | Result | n | Type |
|---|---|---|---|---|
| N-1 | Per-segment resolve by listing each level and matching the display name (`safspike/d1k/f000500.dat`) | 124.7 ms with a 1000-entry leaf dir; 853.7 ms with a 10,000-entry leaf dir (cost is the listing, O(entries)) | 1 + 1 | M |
| N-2 | Direct document id built from the path (`primary:SAFSpikeRoot/safspike/d1k/f000500.dat`, externalstorage ids are relative paths) then one query | mean 2.30 (1000-entry dir), 3.27 (10,000-entry dir); found | 20 + 20 | M |
| N-3 | Query of an id that does not exist (run 4 `case` probe: six ids; the first is the exact well-formed path of a file that had been renamed away, two are casing variants, three are malformed forms `/`-suffix, `//`, `/./`) | all six threw `IllegalArgumentException` (cause message not logged), including the well-formed absent one; no empty cursor was seen for a missing id, so error mapping is needed | 6 | M |
| N-4 | Case variant of a direct id | **Not conclusively measured**: the run 3 probe upper-cased the volume name too (error is the volume lookup), and the run 4 probe targeted renamed files (not found); the run 3 error text was `No root for PRIMARY`, a volume lookup. See N-6 for the create-side behaviour | 0 | not run |
| N-5 | Duplicate-name create: `dup.dat` twice, a directory named `dup.dat` | second becomes `dup (1).dat`; the directory becomes `dup.dat (1)`. No error, no overwrite | 3 | M |
| N-6 | Case-only collision: `Case.dat` then `case.dat` | second becomes `case (1).dat`: the provider treats names as **case-insensitive on create** (reason, such as the volume's case folding, inferred and not read). A later create of `F000500.DAT` beside `f000500.dat`'s renamed sibling was accepted because the original had been renamed, so it does not add evidence | 2 | M |
| N-7 | `renameDocument` onto an existing name | returns a new doc named `rn2 (1).dat`; no overwrite, no error | 1 | M |
| N-8 | MIME-driven extension | `text/plain` with name `noext` becomes `noext.txt`; with `application/octet-stream` names stay as given | 2 | M |
| N-9 | Name sanitisation | `/`, `:` and `?` become `_` (`a/b.dat` -> `a_b.dat`, `a:b.dat` -> `a_b (1).dat`, `q?.dat` -> `q_.dat`); trailing dot dropped (`x.dat.` -> `x.dat`); `..` yields a document named `(invalid)`; spaces, Hangul and emoji kept; 254 chars kept, 304 chars cut to 255 | 11 | M |
| N-10 | Flags of a created file / directory | file 0x146 (write, delete, rename, move); directory 0x414c (create, delete, rename, move, metadata) | 2 | M |
| N-11 | `moveDocument` inside the tree | works (file moved into a sub directory) | 1 | M |

Consequence for the exact-name rule: after every create or rename, compare the returned document's display name with the requested name; any difference (an auto-rename, sanitised name, a case-insensitive collision) is a refusal to handle, and the stray document must be deleted. A case-folded sibling is a collision that the provider will resolve by renaming rather than failing.

### 1.5 Overwrite and write modes

| ID | What | Result | n | Type |
|---|---|---|---|---|
| W-1 | Write 100 bytes, then open `"w"` and write 10 bytes | size stays **100**: `"w"` does **not truncate** on this provider | 1 | M |
| W-2 | Open `"wt"`, write 100, then `"wt"`, write 10 | size 10: `"wt"` truncates | 1 | M |
| W-3 | `"wa"` append 5; `"rw"` write 3 at offset 0 | `wa`: size 15; `rw`: size stays 15 (in-place) | 1 + 1 | M |
| W-4 | Atomic replace (rename part M, conclusion I) | `renameDocument` onto an existing name never overwrites (N-7, measured); overwrite by `moveDocument`, copy or create-temp-then-swap was **not** tested, so atomic replace is not shown impossible, only not found. In-place `"wt"` is the only overwrite measured; a crash mid-write was not simulated here (earlier repo evidence: CHORE-841 truncated SAF export) | 0 | I |

### 1.6 What the grant gives and does not give

All probes ran with the tree `primary:SAFSpikeRoot` granted, from the app process.

| ID | Probe | Result | n | Type |
|---|---|---|---|---|
| G-1 | Query or list `primary:` (volume root), `primary:Download`, `primary:Android`, `primary:DCIM` through the tree URI form | all `SecurityException`; the app cannot enumerate or read outside the tree | 8 | M |
| G-2 | `primary:SAFSpikeRoot/..` (parent of the tree root) and `primary:SAFSpikeRoot/safspike/../../Download` (traversal) | both `SecurityException` | 4 | M |
| G-3 | `primary:SAFSpikeRoot/safspike/..` (a `..` that lands inside the tree) | **resolves**: returns a directory row (display name `..`), child count 1 (the tree root's contents). The provider canonicalises ids and checks containment, so dot segments are not an escape, but a display-name check alone would see `..` | 2 | M |
| G-4 | Raw document URI without the tree path for a document inside the tree (`/document/primary%3A...`) | `SecurityException`: the persisted grant covers only the tree-form URIs | 1 | M |
| G-5 | `createDocument` under `primary:Download` through the tree | `SecurityException` | 1 | M |
| G-6 | Secondary volume id `secondary:` | `IllegalArgumentException` (no such root) | 2 | M |
| G-7 | `java.io.File("/sdcard/safspike").list()` with no storage permission | returns null. **Uninformative row**: null cannot tell denial from a path that does not exist, and this path is not inside the tree (the data directory is `/sdcard/SAFSpikeRoot/safspike`) and never existed. It shows nothing about permission; the claim that the tree grant is not a path grant is **not** established here | 1 | M (no conclusion) |
| G-8 | Child-document grants | descendants are reachable through the tree URI form (every R and W row above), not through raw document URIs (G-4). No separate child-grant probe was run | n/a | I (derived from G-4 and the rows) |

### 1.7 Not measured, and other caveats

Also: the phone has no credential lock (F-5 rebooted to a plain swipe lock screen); behaviour with a secure lock screen (credential-encrypted storage before first unlock) is untested. All 12,000 creates reported the requested id/name for the first three and last file checked per run (`idNameMismatch=0`), not for every file. After the reboot the device clock showed a 78 s gap that the run 4 record flags as odd; boot was confirmed by `sys.boot_completed`. Three picks (one in run 1, two in run 2) were cancelled before the good pick.

JNI list/read round trip versus a JS bridge (S0's sizing item): not measured. The provider hop costs 2 to 3 ms (R-6, R-7) and a directory listing 80 us/entry (R-4), so a bridge cost in the tens of microseconds is below the noise of any rate here (**I**, not measured), and the P-versus-Q choice is not decided by rate. Also not measured: a non-externalstorage provider (Drive and similar), an SD card or secondary volume, concurrent calls from two threads, cold large-file reads, thermal or battery behaviour, a mid-write kill, revocation from Settings, uninstall-only revocation, the max persisted grant count.

## 2. Go / no-go for S1 (shared native tree primitive, #1920 S1, #410 S2)

**GO**, with these numbers and constraints as inputs to the S1 design (all single-device, Android 10; re-check on any other OS version):

1. **Grant model works.** Pick, take, persist, restart, app update and reboot all kept the grant (F-1 to F-5); release revokes at once (F-6). The primitive can record the allow set natively and re-check `getPersistedUriPermissions()` at run start.
2. **The OS will not refuse bad trees on Android 10** (B-1, B-2): after the picker result, refuse any tree whose `treeDocId` is a volume root (`primary:` or any `<volume>:` id with an empty path) or the Download directory, refuse trees whose authority is not `com.android.externalstorage.documents`, then call `releasePersistableUriPermission` and take no allow-set entry. Expected ids for root and Download were not observed (section 1.2).
3. **Confinement is provider-enforced** (G-1 to G-6). The native layer should still reject `.`, `..`, empty and `/`-bearing segments itself (G-3 shows a dot segment inside the tree resolves), and build every URI in tree form (G-4).
4. **Cost model.** Per-call 2 to 3 ms for reads and stats, 18 to 19 ms per small file (create + 1 KiB write; 9.7 ms for an empty create in a fresh directory), 32 ms rename, 65 ms delete, 80 us per listed entry, 140 to 200 MB/s for large writes with fsync. For #410 snapshots (few large files) this is ample. For #1920 tools, list with the cursor columns (size, mtime, flags come free; per-file stat adds 2.3 ms) and treat the 5000 entries / 5 s walk budget as about 0.4 s of listing per 5000-entry directory plus per-directory IPC; no deep-tree walk was measured, and the 5000 entries / 5 s budget comes from the sizing, not from this spike.
5. **Do not plan per-file SAF restore of the 450,000-entry store.** About 2.3 to 2.4 hours on the measured 18.4 to 19.2 ms per file (inferred), and a single directory's create cost grows with its size (R-3). Any bulk write path must shard to directories of about 1000 entries or fewer, or pack many entries per file.
6. **Writes need care** (S3, outside S1): `"wt"` never `"w"` (W-1); no atomic replace found (N-7 measured for rename; other swaps untested, W-4); verify returned display name after every create or rename (N-5 to N-9); verify size after write. Resolve parent chains with direct path ids only when the authority is `externalstorage` (N-2), otherwise list per segment (N-1, O(entries)); nonexistent ids throw `IllegalArgumentException` (N-3), so map it to `folder-missing`/not-found.
7. **Picker flow** is two taps on this Samsung build (confirm, then system allow). The agent drive path for device rows is the dump-and-tap recipe, because the guard `pick` forms cannot locate the Korean `android:id/button1` (see section 0).

Does this answer every acceptance line of #2126? The issue body names tree pick, persisted grant, rates and per-call cost, bind refusals, and the Android version: those are answered above. The S0 row of the sizing also names the JNI-versus-JS round trip, max persisted grants and revoke from Settings: these were **not** measured (section 1.7), so this PR uses `Refs #2126`, not a closing keyword; whether to close #2126 with those three recorded as not measured is the maintainer's call.

## 3. Device rows (MC-2713)

All rows: phone 1, Android 10, Note 9 playground, non-gating (findings only; nothing merges that depends on them), harness builds as in section 0.

| Row | Gating | Steps (executed) | Result |
|---|---|---|---|
| DV-2126-1 | non-gating | Install harness, `info`, read build and storage facts, candidate `apk-readback` | PASS (facts recorded; candidate hash read back 0021772f..., unchanged) |
| DV-2126-2 | non-gating | Picker at volume root and at Download, observe confirm state, no press | PASS (observation: both enabled) |
| DV-2126-3 | non-gating | Pick `SAFSpikeRoot`, two taps, persisted grant recorded | PASS |
| DV-2126-4 | non-gating | Force-stop, app update, reboot persistence | PASS (grant and persistedTime unchanged each time) |
| DV-2126-5 | non-gating | Phases base, fill, list, read, stat, resolve, rename, sem, probe, large, deletes | PASS (all exit 0; numbers in section 1) |
| DV-2126-6 | non-gating | Release, then access | PASS (SecurityException as expected) |
| DV-2126-7 | non-gating | Max persisted grants; Settings revoke; uninstall-only revoke; JNI vs JS | NOT RUN |

Retained evidence: the run folders and logs named at the top (scratch, not committed). Independent check: see the Gate 2 record in the PR.
