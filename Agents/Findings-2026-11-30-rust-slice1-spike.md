# Findings 2026-11-30: #1033 Rust slice 1 spike (SP1 chooser capture, SP2 copy rate, SP3 walk cost)

Ticket #1033, plan `Agents/stages/1033/PLAN.md` section "Spike (r3; MC-5489)". The probe code lives on `claude/1033-spike` and never merges. This file is the deliverable. Rulings: MC-5571 (plan approved), MC-5572 (adb touch on the native picker allowed for Note 9 rows). Synthetic data only; no external service was contacted; Wi-Fi was off for every row.

## Summary of branches

| Spike | Branch reached | Basis |
|---|---|---|
| SP1 chooser capture | **SP1-pass** (n=10 GET_CONTENT picks, 2 providers; n=1 for the save picker) | every launch came after its arm, 10 of 10 paired, URI present, bytes matched |
| SP2 copy rate | **below ~3x** (native 17.3 MB/s vs JS 18.3 MB/s; ratio about 0.9 to 1.0) | native Rust copy does not beat the JS import: plan says add workers routed by fold-group id |
| SP3 walk cost | **over ~10 %** (walk about 35.8 s against about 90 s of copy for this file, about 40 %) | plan says schedule page-walk removal as a follow-up; the 32 GiB figure is an estimate |

n is stated per arm below. Nothing is extrapolated except where a row is labelled E (estimate).

## Conditions

- Device: Samsung Galaxy Note 9 SM-N960N (phone 2, serial identified by model), Android 10, USB attached to the PC, battery not instrumented. WebView Chrome/156.0.8078.47.
- Build: probe commit `5434c65f0` on `claude/1033-spike` (Slice 0 probe `42a046ee3`, spike probe `46d5fc454`, real Load Backup entry `5434c65f0`). Signed APK sha256 `D7F0DE66F4E7E7D1C177F249DD7BD9F104B557DB003B514C41BB16BB08402A16`; unsigned APK sha256 `65c373308ed367c3432d581c29b19239a154b6b06dd91581fba409cf1cbbae03`.
- Resolved versions from the APK build's `src-tauri/Cargo.lock`: tauri 2.12.1, tauri-runtime-wry 2.12.1, wry 0.57.1, tauri-plugin-fs 2.6.0, tauri-plugin-dialog 2.8.1, sha2 0.10.9.
- Fixture: synthetic `.bin` from `Agents/Tools/save-gen/synth-bin-gen.mjs --scale spike` (seed 1337): 17,076 entries, 17,070 assets, 1,563,824,386 bytes (1.456 GiB), 17,000 "additional" assets of about 48 to 130 KiB. SP1 used two 50,331,648-byte (48 MiB) files, one in Download (downloads provider) and one in Documents/risu1033 (external storage provider).
- Method caveats: the picker was opened by a CDP-triggered `input.click()` with a user-gesture flag, not a real finger tap; the picker rows were then tapped with adb. The picker needed "Show internal storage" before an Internal storage root appeared. The request code was the same value (1570398751) on every launch, so pairing by request code does not distinguish two overlapping picks (the probe never overlapped them).

## SP1: chooser capture ordering

Hook: a `startActivityForResult(intent, requestCode, options)` override in `MainActivity`, logging with `SystemClock.elapsedRealtimeNanos()`. Page flow: `arm(token)` through the JavaScript interface, `input.click()` in the same turn, `take(token)` after the change event.

Observed over the whole run (event ring, 54 events): arm-bridge 11, arm-main 11, launch 11, bind 10, result 11. The 11 launches are 10 `GET_CONTENT` and 1 `CREATE_DOCUMENT` (the export save picker).

- Order: no `launch-before-arm` event occurred. All launches ran on the main thread after the arm was posted to it. The arm to launch bind delta was 3.6 ms to 10.5 ms (n=10).
- Orphan arm: of the 11 arms, one (the run where the runner used a CDP call without the user-gesture flag, so no chooser opened) had no launch, bind or result; it binds nothing. The other 10 arms each have a launch.
- Pairing: 10 of 10 `GET_CONTENT` launches bound to their arm by request code; the result event carried the same code each time.
- URI: present on every pick (`data.data`); no clip-item case was needed.
- Bytes: for every one of the 10 picks, eight 4,096-byte windows read through `diag1033_sample` on the captured `content://` URI hashed equal to the page's `File.slice` windows (`bytesMatch` true 10 of 10). Providers: `com.android.providers.downloads.documents` (5 picks) and `com.android.externalstorage.documents` (5 picks).
- Reopen after a page reload: the stored URI string opened again on both providers (`openMs` 46 and 50, sample read ok); the reopen compared no bytes against the page, only that the read succeeded.
- Save picker: one launch seen (`CREATE_DOCUMENT`), backed out; no write.

Branch: **SP1-pass**. Limits: n=10 across two providers on one device; no concurrent picks; no real-finger run; a new request code each launch was not observed because the code is fixed by the wry launcher.

## SP2: copy rate

Native arm: the Slice 0 probe copying 4,000 ranges (about 92 KB each, 368,121,585 bytes per loop) from the picked downloads URI into app files, per loop. Raw `copyMs` per loop:

- With temp write, `sync_all` and rename (`tempRename` true; n=5 loops): 20,154, 21,600, 22,053, 21,518, 21,310 ms. Total 106,635 ms for 1,840,607,925 bytes = 17.3 MB/s (16.5 MiB/s); mean 5.3 ms per file (per loop 5.04, 5.40, 5.51, 5.38, 5.33).
- Without temp rename (n=3 loops): 19,127, 20,053, 20,873 ms. Total 60,053 ms for 1,104,364,755 bytes = 18.4 MB/s; mean 4.8 to 5.2 ms per file.

JS arm: the real Load Backup route (mode off, measure flag on) importing the same `.bin` once (n=1). The app asked a confirm ("17076 files, about 10 minutes, about 2.3 GB free needed"), one YES tap. Phase ring (page ms): held listing 72,804; copy 5000 of 17076 at 96,897; 10000 at 121,966; 15000 at 146,944; assets copied 158,061. Copy phase from held listing to assets copied: 85.3 s for 17,076 entries (1,563,824,386 bytes) = 18.3 MB/s, about 5.0 ms per entry. Between the 5,000 marks: 25.1 s, 25.0 s, then 11.1 s for the last 2,076.

Ratio native to JS: about 0.94 (tempRename arm) to about 1.0 (no temp arm). It is far below 3x. Branch: **below ~3x**; the plan's consequence is to add copy workers routed by fold-group id rather than stay sequential.

Limits: the arms differ (4,000 ranges of one source with repeated loops versus one full import of 17,076 entries, whose phase may include work beyond the byte copy); n=1 for the JS arm; the loop copies overwrote the same files; the CPU was not pinned and the phone was on USB. Both rates sit near 17 to 18 MB/s, which points at the storage or provider read path rather than the copy language, but this spike did not isolate that.

## SP3: page walk cost

Ring: `store2 clean-up done` at 17,020 ms, `walked, 17076 entries` at 52,836 ms, `scanned` 52,867, `database decoded` 72,798. The walk start is not stamped, so the walk is at most 35.8 s for this file (an upper bound; n=1).

Comparison: 35.8 s against about 85 s of JS copy, or about 90 s native copy for this file at the measured native rate, is about 40 %.

E (estimate, not measured): scaling the file by size to 32 GiB (about 22 times this fixture) gives a native wall time of about 1,990 s (33 min) at 17.3 MB/s and a walk of about 790 s (13 min) if the walk scales with entries or bytes. That is about 40 %, well over 10 %. The scaling assumption is unverified: no 32 GiB file was run.

Branch: **over ~10 %**; the plan says to schedule removal of the page walk as a follow-up.

## Not run, and open

- Opened-file route (`am start -a VIEW`): NOT RUN, by decision, because it would start a second multi-minute import and needs another confirm tap; the real-pick route covers SP2 and SP3.
- The spike did not run the Tab S9 or Fold 7 (policy).
- Run folder (not in the repo): `%TEMP%\risu-1033s\run-1` holds raw JSON, ring snapshots and screenshots.
- Device cleanup: the three fixtures were removed by exact name and `ls` confirmed each absent, `diag1011_cleanup` returned removed false, the measure flag and the own CDP forward were removed, Wi-Fi stayed off, the reset helper `end` released clean (needsReset false) and the note9 lease was released. No maintainer ruling was needed, so there is no `Agents/mc/1033-spike.md`.
- The app was left with its "keep memory use low" notice open (not tapped).
