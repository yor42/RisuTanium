# Device batch P1b: phone 1 verdicts, 2026-12-08

Branch `claude/dev-p1b-1208`, base `a5a589405` (origin/main with #1506 stage 2 and #1574). Phone 1 only (Samsung Note 9, `29f3cde9193f7ece`), synthetic data, Wi-Fi off. Raw per-run results: [Findings-2026-12-08-dev-p1b-raw.md](Findings-2026-12-08-dev-p1b-raw.md). Earlier batch: [Findings-2026-12-08-dev-p1.md](Findings-2026-12-08-dev-p1.md). Perf numbers are soft targets (MC-7895); correctness rows are binding. Each row below is an observation by a device runner, checked by the orchestrator against the runner's result file; nothing here is a product decision.

## Builds and lease

- Normal release build of `a5a589405`, test-key re-signed: unsigned sha256 `4C10639B70458D5B22CB08323F0631C4550C4448697681E435F849CA8161579E`. Used for the #1574, #274, R6, R7 and #372 runs.
- Measurement build (`build-apk.ps1 -Kind release -Measure`, `VITE_RISU_MEASURE=1`), unsigned sha256 `EF575CC270E239095E1DFC92C93E9235DAC4216B739D45E9D754B800BD41A6CC`, same source revision, `git diff --ignore-cr-at-eol --stat` empty after the build (the build result reports a dirty tree from only the `AndroidManifest.xml` and `gradlew` line-ending churn). Used for R1 only, because `window.__risuSweepDryRun` exists only in measurement builds. A first attempt passing `VITE_RISU_MEASURE` through the environment without `-Measure` was refused by the release dist check; the refusal is correct behavior, not a defect.
- The three NOT RUN rows DV-S13-1, S14a D5 and S14b D10 carry their reasons forward from [Findings-2026-12-08-dev-p1.md](Findings-2026-12-08-dev-p1.md) and the import inventory; this batch did not re-run them. R1 additionally: one `run()` probe after the import and before any boot returned an absent `ageRecord`, and the counted boot 0 started with an age of about 212 s.

Phone 1 arrived with `needsReset: true`. It was cleared through `workflow-device-reset.mjs start` (census taken, no stranded packages, no helpers) before the first run. The lease was taken several times (the build lock order forces a release before the build slot); each end ran through `workflow-device-reset.mjs end`. The last end reported `released`, `needsReset: false`, no helpers left. The orchestrator's own end `net-status` call failed on a syntax error before release, so the end reading for the last stretch is the runner's (`wifi_enabled=off associated=no validated=no`, R1 result file). Every earlier run recorded its own start and end `net-status` with the same reading.

## Verdicts

| Row | Verdict | Evidence |
|---|---|---|
| #1574 sanity: a save whose personas lack ids boots and keeps the selected persona | PASS (run 2) | `run/persona2` |
| R1 boot 2 (h) | PASS | `run/r1` |
| R1 25 h | NOT RUN | a lease cannot be held 25 h by design |
| R6 second arms (B2, A2) | DONE, measured, no verdict (soft bars) | `run/r6` |
| R7 matched control | DONE, measured, no verdict | `run/r7b` |
| #205 D1 momentum continues past the old top | FAIL (observation) | `run/r7a` |
| #205 D2 no pull-back | PASS | `run/r7a` |
| #205 D3 compositor offset at stall start | NOT RUN | not readable from the sampler |
| #205 D4 slow reader loads about a screen early | FAIL against the stated expectation (observation) | `run/r7a` |
| #205 D5 one fling across several loads | INCONCLUSIVE | not reachable with `input swipe` |
| #205 D6 very fast fling near the top | NOT RUN as specified (the fling started 2,067 px below the old top; a start within a few hundred px was not run) | `run/r7a` |
| #205 D7 jump near the window top keeps its 1 s hold | NOT RUN | no tap route to the jump sheet |
| #205 low-power pass | NOT RUN | time |
| #274 clipboard rows (label and clipboard image count) | DONE | `run/r274c` |
| #274 paste half | NOT RUN, no route | no second app that keeps `data:` images was opened |
| #372 slower import | INCONCLUSIVE | harness caveat below |
| DV-S13-1 | NOT RUN | needs a real provider share; maintainer by hand (inventory row) |
| S14a D5 | NOT RUN | needs a cloud provider; network is off by rule |
| S14b D10 | NOT RUN | needs a debug APK with the boot-offer state placed; this batch installed release builds only |

### #1574 persona sanity

Fixture `p1b-persona-noid.bin` (sha256 `92ec58c0…5984`) was built from synthetic data with the repository's scratch fixture generator (scratch copy, three personas without ids, `selectedPersona: 1`, user-name mirror equal to that entry), then imported through Welcome, "Restore a backup". Result: no error dialog; the header persona button read "P1B Beta" before any tile was touched, after a cold boot, and after a tile round trip; the Persona page listed Alpha, Beta, Gamma with Beta pressed; the editor showed Beta's name, note and description. Run 1 is superseded: its fixture was wrong: the settings spread reset `selectedPersona` to 0 while the user-name mirror held Beta, and the first tile write replaced the Alpha entry with Beta (Alpha disappeared, Beta appeared twice). The orchestrator's reading of `personaList.ts` (`adoptMirror` copies a mirror that leads the entry into `personas[selectedPersona]`) explains this as the intended mirror rule, but that is a source reading, not a device observation, and the runner did not test whether a boot alone is clean. Only run 2 counts. Unexplained, not investigated: Home shows "Characters (5)" for the fixture.

### R1 boot 2

Fixture `assets20k.bin` (20 characters, 20,026 assets) imported once; three boots (force-stop, `am start`), each read at T+60, T+120 and T+180 s. All nine reads: `status` done, `count` 20026, `listed` 20026, `limit` 50000, `auto` true, `limitReason` within-limit, `cand` 0, `ageRecord` ok, items 0, stillCandidates 0, `at` 1796716293577 unchanged across the boots, Home "Characters (20)" at every read. PSS after T+180: boot 0 app 205,602 KiB and sandbox 186,237 KiB; boot 2 app 201,477 KiB and sandbox 183,656 KiB. Battery 31.8 and 31.4 C. Caveats: boot 0 is a relaunch after the import (a first boot-0 pass lost its later reads to a runner script bug and was redone in full; the superseded file is kept); `ageRecord.at` was written before the counted boot 0 started, so it records the import-time sweep, not the first counted boot; the 25 h leg is not run.

### R6 second arms

`cssheavy.bin`, chat open with the chat list panel open over it, 240 s per arm.

| Arm | Battery C start/end | App CPU s/min | Renderer CPU s/min | Running animations | PSS app / sandbox KiB, start to end |
|---|---|---|---|---|---|
| B2 (Reduce card effects ON) | 31.8 / 31.6 | 1.39 | 1.23 | 0 in all 13 samples | 224,928 / 291,817 to 221,721 / 277,096 |
| A2 (OFF) | 31.6 / 32.6 | 3.98 | 51.78 | 96 in all 13 samples | 222,619 / 645,749 to 222,711 / 651,502 |

B2 reproduces the earlier B1 (0 animations). A2 reproduces the earlier A1 on CPU (51.78 against 54.49 s/min renderer) but not on the animation count (96 against 2,688); the cause was not investigated. Between the arms renderer CPU differs by a factor of about 42 and sandbox PSS by about 374,000 KiB, each from a single run; battery stayed at 100% on USB, so drain is unreadable, and the A2 end CPU zone read 40.0 C. A1 and A2 differ in an uncontrolled way (animation count), so the comparison is indicative only. Settings restored (Reduce card effects OFF, new settings preview OFF).

### R7 matched control and #205

Control (`run/r7b`): the same swipe schedule on `C664 N600 Prose` and `C664 N600`, 160 swipes each over 240 s. App CPU 32.0 against 32.1 s/min, renderer 20.1 against 19.7 s/min, long tasks 1 (163 ms) against 2 (64 and 237 ms), battery rise 0.3 against 0.2 C. In this one pair (Prose first, then N600; battery rose 32.4 to 33.0 C across both, so order was not counterbalanced; probes ran on a non-measurement build) the warmth does not look specific to the heavy markup. An earlier N600 arm had 5 long tasks (longest 517 ms) against 2 here. The mounted-row window reached 120 on the prose chat and 75 on the other, so the window is not capped at 100 here. The Prose arm lost its start PSS to a runner script bug (end value recorded).

#205 (`run/r7a`, scroll sampler about every 32 ms, five older-loads L1-L5 observed): at every fling-triggered load `scrollTop` stopped at the old top and stayed there until the next swipe (D1 FAIL, 4 of 4 flings); no step toward newer after any load (D2 PASS); the main-thread gap at each load was 263-350 ms, beginning 102-201 px short of the old top. D1 and D4 are deviations from the stated expectations; they carry two caveats the runner recorded: swipes come from `input swipe` (the OS, not a real finger) and the sampler runs on the main thread, so the compositor position is not read. Scroller `clientHeight` was 726 (the brief said 773), and the first two sampler runs have no swipe-time file, so L1 rests on `scrollTop` alone. Whether either is a defect is for the ticket owner to judge.

### #274 clipboard

Fixture `c68-fixture.bin` (41,161,146 B). The per-message menu lacked "Copy as card" until "Use Chat Message Copy" was enabled through Settings (Display & Audio, Others); it was restored OFF. Copy as card, with an in-page label poller and a pass-through wrapper on `navigator.clipboard.write` that only counted images:

| Message | Source | Label sequence | `text/html` bytes | `data:image` count |
|---|---|---|---|---|
| M2 | inlay 10 MiB | Loading, Copied (+581 ms) | 16,192 | 1 |
| M4 | asset 9 MiB | Loading, Copied (+449 ms) | 17,856 | 1 |
| M5 | two small | Loading, Copied (+420 ms) | 28,835 | 2 |
| M3 control | inlay 18 MiB | Copied (simple card) (0 ms) | 1,112 | 0 |
| M6 control | text only | Loading, Copied (+120 ms) | 1,161 | 0 |
| M1 control | inlay 2 MiB | Loading, Copied (+152 ms) | 15,295 | 1 |

No failure label appeared. Embedded images are 13-17 KB data URIs from sources of 2-10 MiB. Whether a receiving app keeps `data:` images was not tested.

### #372 slower import

Gate passed: after TalkBack was bound, `tb.mjs focus` returned a non-null node on Home. Two reps imported a 60 MB card: accessibility focus was null at every post-pick sample (0 of 145 in each rep) and never reached Cancel; input focus went from "Import Character" to the card heading to "Imported 1 item". The pending card with Cancel was visible: rep 1 pending window about 8.9 s with Cancel seen in a screenshot; rep 2 Cancel in five samples from +207 to +1456 ms. The result is INCONCLUSIVE: the guard's `pick` takes a UI dump that unbinds and rebinds TalkBack ("Voice Assistant 꺼짐/켜짐" in the speech log), which resets accessibility focus before the sampled window. The UI language was English (the control was "Cancel", not the Korean label), the library was not empty (6 characters, so the picker was reached through Characters, Add Character, Import Character rather than the empty-Home control), each rep was sampled for 45 s, and rep 1's poller matched only the Korean label, so its Cancel visibility rests on one screenshot. The import was undone through the app's Undo; two synthetic cards sit in the app Trash.

## Leftovers

- #205 D1 and D4: ticket owner to judge the two deviations; D3, D5, D7 and the low-power pass need a route the guard does not offer (compositor read, a multi-load fling, a tap route to the jump sheet).
- #372: needs a pick path that does not disturb TalkBack; the harness path cannot produce a clean reading.
- #274 paste half and S14b D10 (debug APK), DV-S13-1 and S14a D5 (real providers), R1 25 h: not runnable under this batch's rules.
- A2 animation count 96 against 2,688 in A1: cause not investigated.
