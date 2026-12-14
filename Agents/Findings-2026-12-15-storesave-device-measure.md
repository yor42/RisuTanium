# Findings 2026-12-15: do #2085, #2086 and #2073 remove the whole encodes on a Note 9, and what do #2087 and #2088 still cost? (storemeasure)

Question: do #2071 (PR #2085, saveLoop hold of the verdict-point turn), #2072 (PR #2086, give-back of re-proved view bases at the unchanged exit of a tainted pass) and #2030 (PR #2073, quiet put-back) remove the whole encodes of wide characters on a Note 9, and how often do the two leftovers still cost whole encodes in realistic use: #2087 (a tainted pass that commits drops the bases of carried residents) and #2088 (the restore grant overwritten at acknowledge)? Perf bars are soft (MC-7895): numbers and hardware are reported, not pass or fail on time. Correctness (no data loss) was not in question in any row; no row compared saved state with an expected state, so "no loss" is not a measured claim here. Nothing was edited by hand.

Raw runner results: `Agents/Findings-2026-12-15-storesave-device-measure-raw.md` (verbatim; per-rep JSON stayed in scratch `%TEMP%\risu-b715\storemeasure\p*\raw`).

## Verdicts (summary)

| Item | Observed on the Note 9? | Frequency and cost | Recommendation | Confidence |
|---|---|---|---|---|
| #2030 + #2071 put-back then re-entry of a wide character | **Not observed.** After a put-back swap, the re-entered Wide Chats A got no whole encode in 5 of 5 reps | none for A. One other effect, see Side findings S1 | Keep the fixes; no work needed for the put-back re-entry on this evidence (the C0 control and S1 below are separate) | Medium (the swap is inferred from a counter, see Limits) |
| #2072 unchanged tainted pass drops bases | **Not found reachable from the UI in a source trace (not run)**; not observed | The meter tally stayed `settles 1, taken 0, givenBack 0` in every rep (a boot-time settle that held no basis) | Keep #2072 closed; no work | Medium (source trace plus the tally; no run) |
| #2087 tainted pass that commits drops carried residents' bases | **Observed after "Create from Scratch"**, 5 of 5 reps: 3 whole encodes of the wide carried resident per rep, 2.4-3.1 s each, 7.4-8.1 s of whole encodes in the revisit windows after a create (not proven to be #2087's cost). The same revisit windows in 5 controls without a create held 0-1 per rep | Per create (a realistic, occasional action) about 7.4-8.1 s of whole encodes of one wide resident in the revisit windows on this phone; the pre-create windows held 1-4 such encodes too. Attribution to #2087's mechanism is not clean, see Limits | **Implement** (the issue's own first step, a counter on the commit path, is the cheap start; then plan and gates), as a separate ticket. Not a release gate | Medium-low on the mechanism, medium on the cost |
| #2088 restore grant overwritten at acknowledge | **Not observed**: 0 of 5 reps with an overlapping restore showed a whole encode of the re-entered wide character | none | **Keep as a known limit** (close with a note), re-open only if a timed overlap is shown | Low-medium (the reps never proved that the restore landed between a plan's pass and its acknowledge) |

## Hardware, build and fixture

- Phone: Note 9 **phone 2** (SM-N960N, Android 10, serial `2ac80128013f7ece`), not phone 1 as briefed: phone 1 was leased to another session (holder `tbfocus`) for the whole window. Same model. WebView `Chrome/156.0.8078.47`. Battery 28.9-33.9 C during the reps, never near the 40 C pause. Wi-Fi off, read back with `net-status` at start and end of every phase.
- Build: production **MEASURE release** APK (`build-apk.ps1 -Kind release -Measure`, `VITE_RISU_MEASURE=1`) of origin/main **1330a9029** (merge of #2086, includes #2085 and #2073), made in an isolated detached checkout `%TEMP%\risu-b715\storemeasure\apk\src` with a `node_modules` junction, generated Android files copied only, pre-build `git status` clean, post-build status shows `AndroidManifest.xml` and `gradlew` modified with an empty `git diff --ignore-cr-at-eol --stat` (line endings only). Unsigned APK SHA-256 `29BD943D5F231CA02DA0A2CB19A614EBB5E4A77209E9CA5AEEAF6FEFFAC1208F`; re-signed with the persistent test key by `sign-install.ps1` (signed APK SHA-256 `089FF5DFBA911A39072337107D21F1353059DF61FAC2F7BF565FF891E9F0FF42`, test-key SHA-256 `69c387cd...29aaf`). Build exit 0, 436 s, JDK 21 pinned by the script.
- Fixture: `wide-n9.bin` (200,036,378 B, SHA-256 `A79A16081BC912C05567A3238620B6906CBC9B39C280A08C5B7F698A4440882F`, synthetic: 500 characters plus Heavy Bench, Wide Chats A (200 chats x 200 messages), Wide Chats B (50 x 1,000), 164 modules). Imported through the app's own Load Backup Locally flow (CDP chooser intercept, finger taps for the confirmations): "Characters (505)". The first import from `/sdcard/Download` ended "file was unreadable"; the copy under the app's own `files/` directory imported. Import took 6-11 min (the exact first-Home instant is not known).
- Meter: `localStorage risu-measure-savepass=on`, `window.__risuSavePassMeter` and `__risuPutBackMeasure` read through CDP `Runtime.evaluate` only. No source overlay was used, so the per-character stub state is not readable (no global exposes it).
- Not compared against a base build before #2073: the production MEASURE build of the merge parent would have cost a second 7 min build plus a re-import (about 30 min on the lease) and the questions here are about the current build; no cheap equivalent exists. The earlier PC rows (#2030 s2, #2071 pc) hold the base numbers on a PC.

## Method (what the rows are)

Selection by DOM `element.click()` on Home "Continue your story" cards (`button[data-cha-id]`) or rail entries (`[data-rail-entry]`, zero-size on this layout but clickable), page-side times from the meter's own `at` (`performance.now()`), meter never reset, the whole library carried between reps (no `pm clear` between reps). A "whole encode" is a pass with `characters > 0` naming the character (`split.characters[]`); a view-only pass has `characters 0`.

Cases (source trace `trace.md`, in the raw file): C0 control, C1 put-back then re-entry (#2030/#2071), C3 committing taint (#2087), C4 restore overlapping a commit (#2088). C2 (#2072) was not run: the trace shows no UI action taints the save marks without changing content (only `placed`, `listShape`, `listWhole`, `root`, `fallback` taint; settings, theme, persona and rename are `setting` or `owner` marks), so it needs a source overlay.

## Results

### C0 control and the #2071 race on a resident re-selection (P2a C0 n=5, P2b CTL n=3, P2c CTL n=2)

Wide Chats A, 8 s, Wide Chats B, 8 s, re-select A (resident, nothing put back), observe 10-12 s.

- A whole-encoded by a `tick` pass in **4 of 10** control reps: P2a C0-1 (2,265 ms, +1.6 s after the click), C0-3 (1,763 ms, +1.4 s), P2b CTL-2 (2,550 ms, +1.7 s), P2c CTL-5 (2,279 ms, +1.3 s). In C0-1 and C0-3 A's idle-net slot ended `verdictDirty` 1.4-1.6 s after the click (selection settle 1.4-1.6 s) and the next pass was that tick; 0 of the other six reps had a whole encode of A.
- P2a C0-4 (re-selection of A, settle 8.45 s) showed two whole `edit` passes naming B (4,277 ms at +1.0 s and 3,343 ms at +9.7 s), none naming A.
- This is the **#2071 failure mode 1** (a verdict slot falling right at the selection, whole tick of the re-entered character) seen on a device on a resident re-selection, 4 of 10. #2071's hold (`markHeld`) was written for the put-back re-entry; this control shows the race on a resident re-selection as well. It was not traced here whether the hold's conditions exclude this case (stage 2071 handoff lists them); see S2.

### C1 put-back then re-entry (P2a, n=5) — #2030 / #2071

A 8 s, B 8 s, Heavy Bench, no input events (DOM clicks fire no `pointerdown`), poll `__risuPutBackMeasure` `counters.clean` every 5 s; a rise of the counter was taken as the swap (seen 9.2, 9.3, 11.3, 11.4, 12.2 s after the Heavy Bench click, 5 s resolution); 5 s later re-enter A, observe 20 s.

| rep | click-to-settle ms | passes naming A after re-entry | other whole passes after re-entry |
|---|---|---|---|
| C1-1 | 4,780 | 0 | Heavy Bench edit 637 ms (+5.7 s) |
| C1-2 | 4,143 | 0 | Heavy Bench edit 631 ms (+4.8 s) |
| C1-3 | 3,960 | 0 | Heavy Bench edit 619 ms (+4.6 s) |
| C1-4 | 5,058 | 0 | Heavy Bench edit 1,092 ms (+0.9 s) and 1,226 ms (+6.2 s) |
| C1-5 | 3,355 | 0 | Heavy Bench edit 1,071 ms (+4.4 s) |

Re-entry: 0 of 5 whole encodes of A (all view-only `edit` passes of 49-107 ms at the click, then ticks of 0 characters). The slot for A in the re-entry window ended `verdictSkipped`/`verdictClean`, never dirty. The base measurements on the PC were a whole re-entry (1.1-1.4 s, #2071 issue); here the tick path did not encode A. Interpretation limits in Limits.

### C3 create a character, then visit carried residents (P2b n=2, P2c n=3) — #2087

A 8 s, B 8 s, Home, "Add Character" > "Create from Scratch" (selects the new "Unnamed" character; its own commit is a 1-character pass of 101-167 ms), observe 10 s, revisit A (10-14 s), revisit B (10-14 s). Whole encodes naming A (B was never named):

| rep | A revisit window | B revisit window (names A) | whole-encode ms | per-rep sum |
|---|---|---|---|---|
| C3-1 | 1 (2,644) | 2 (2,766; 2,385) | 3 | 7.8 s |
| C3-2 | 1 (2,631) | 2 (2,709; 2,380) | 3 | 7.7 s |
| C3-3 | 1 (3,074) | 2 (2,520; 2,510) | 3 | 8.1 s |
| C3-4 | 1 (2,478) | 2 (2,491; 2,468) | 3 | 7.4 s |
| C3-5 | 1 (2,598; tick) | 2 (2,450; 2,871) | 3 | 7.9 s |

- 5 of 5 reps: exactly 3 whole encodes of A after the create, none in the create window itself, none naming B. The revisit B window's own settle took 6.3-7.7 s in every C3 rep against 1.3-1.5 s in P2b's controls (the cold restore of B).
- Controls (CTL, same steps without the create, n=5 across P2b and P2c): revisit windows held 0, 1, 0, 0 and 1 whole encodes (the CTL-2 and CTL-5 ticks), so 0-1 per rep against 3.
- Comparison inside P2b and P2c: the "pre" windows of P2b held 1-4 whole encodes of A (CTL-1 4, CTL-2 1, CTL-3 2, C3-1 2, C3-2 3) and P2a C0-1 showed three whole passes naming A while B was selected. In P2c all five reps' "pre" windows (the first selection of A and B at the rep start, before any create) held 2-3 whole encodes of A as well (2.4-3.6 s each), in the controls too. So whole encodes of A are not unique to the post-create windows; see Limits.

### C4 restore overlapping a commit (P2d n=5, P2e control n=5, P2b n=1) — #2088

P2d: A 8 s, B 8 s, a small character; wait for a put-back swap (5.0-10.6 s after the click); Home; click A (restore of the put-back stub) at tA and a fresh small stub character Y1 (rail entry) d later (d 0.5, 1.0 s and the actual gaps 3.71, 3.78 and 4.52 s for the 2.0, 3.0 and 4.5 s targets, the in-page timer ran late while the page was busy).

- A was named by **no** pass in any of the 5 reps (0 of 5 whole encodes of the re-entered wide character), so no click can be placed inside an A pass.
- Y1 was whole-encoded once in each rep (1 character, 67-198 ms, +2.0 to +5.8 s after tA, `ack` naming Y1 at +2.6 to +6.7 s). The P2e control (plain restore of a stub small character from Home, nothing in flight, n=5) also whole-encodes the clicked character once in 5 of 5 reps (168-193 ms, +1.7 to +2.9 s, ack +2.0 to +3.2 s). So a first whole pass after the restore of a small character is the normal path on this build; it is not a #2088 effect (and it costs about 0.2 s).
- P2b's single C4A rep (B then a Synthetic click after 1.08 s): a 2-character pass (a character, 123+153 ms, and B, 2,343+879 ms, 3.6 s) started 3.1 s after the click; the characters named were not verified (one id was read from a wrong source), so it is not used.

## Side findings (not asked, not investigated)

- **S1: Heavy Bench whole `edit` pass after every put-back re-entry of A.** In C1 5 of 5 reps one pass named Heavy Bench (the previous selection) 0.9-6.2 s after the click on A, 619-1,226 ms (a second one in C1-4). No explanation was established. It is a whole encode of a wide character the user did not touch in that moment, on the path #2030/#2071 target. Source trace did not predict it.
- **S2: #2071's race is not closed for resident re-selection** (C0 above, 4 of 10, 1.8-2.6 s). Whether the hold's conditions (stage 2071 handoff: backstop on, page visible, not backed off, hook trusted, no taint, view evidence, no owed whole turn) exclude this case, or something else, was not traced.
- **S3: small characters always take one whole pass after a restore** (P2d, P2e, 10 of 10, 0.07-0.2 s). Cheap; noted for the record.

## Limits

- **Stub state is inferred, not read.** No global exposes it. "A was put back" rests on the `counters.clean` rise in the 5 s poll (cumulative over every swap; not tied to A). In P2d the rise was seen before every re-entry, in P2e it did not change (the clicked characters were assumed to be stubs: at boot all characters are stubs and the N chosen were never selected).
- **The library state carried across reps and cases** (no `pm clear`, no meter `reset()`): resident sets, created "Unnamed" characters (6 or more left in the playground library), cumulative counters. The order of reps was interleaved in P2c to spread this, but it is not a clean A/B.
- **#2087 attribution.** The create's taint-and-commit is followed in 5 of 5 reps by 3 whole encodes of A, against 0-1 in 5 controls, which fits "carried residents lose their basis" for the first one (A at its revisit). The two further whole encodes of A while B is the selected character (about 8 s apart) are not what the #2087 text predicts (the carried resident is encoded whole once, then holds a basis again); their cause was not found. The same count (2-3) appears in the "pre" windows without any create, so the n=5 contrast is partly confounded by what the first selections of A and B do on this build. Do not read 7.4-8.1 s as the proven cost of #2087.
- **C1 reading.** The 0 of 5 for A could also mean A was not a stub at the click (it is inferred). The C0 control shows the opposite outcome on a resident re-selection (4 of 10 whole), so the hold or the put-back path changes something; the data cannot say which.
- **#2088 not exercised.** The reps did not produce an A pass for the second restore to land in. The test of the premise (grant lost only when the restore lands between a plan's pass over the stub slot and its acknowledge) is therefore not made; the 0 of 5 is "not shown", not "shown absent".
- **#2072 not run.** Reachability was settled from source, not by trying a UI route.
- **Hardware.** One Note 9 (SM-N960N, Android 10), thermal 29-34 C (cool), release build with the meter on (the meter adds a small overhead; `ms` is the wall time of the whole planning pass, yields included). 1x only. n=5 per case. Numbers are lower bounds for a phone that is hot or under load.
- The meter counts passes by `at` from `performance.now()`; times are quantised by the polls (5 s for the swap).

## Recommendations (maintainer's to decide)

1. **#2087: implement**, as its own ticket, starting with the counter on the commit path the issue names (cheap), then plan and gates. Evidence: a real action (create, probably also duplicate and import) was followed by 7.4-8.1 s of whole encodes of one wide resident in 5 of 5 reps on a Note 9, 0-1 per rep without it; the mechanism is partly unexplained (Limits), so the counter should come first and its numbers should decide whether to re-mint bases. Not a release gate.
2. **#2088: keep as a known limit**, close with a note pointing to this file. Not observed (0 of 5, premise not exercised); a timed overlap on a stub wide character would be the only way to show it, and the premise was not exercised, so this is a statement about this evidence only.
3. **#2072: no work**; stay closed.
4. **S2 and S1** are new observations worth a look before any more storesave mechanism work: the #2071 race on resident re-selection (4 of 10) and the Heavy Bench pass after every re-entry. If the maintainer wants them tracked, they need their own tickets (not filed here).

## Process notes

- Phone 2, not phone 1 (see above). `android-build` lease `sm-build-1` and `note9` lease `sm-phone-1` held and released; the reset helper `start` ran at the P1 start and `end` at the end (baseline equal, released clean, `pm clear` of the app: the synthetic library is gone from the phone). `device-prep` was applied in P1 and reverted at the end.
- One mistaken guard form in P1 (`screencap --out` after `--`, nothing sent) and one in P2a (exit 2, nothing sent): disclosed in the raw file.
- The runners wrote nothing in the repository; this document and the raw file were written by the orchestrator from the runners' result files.
