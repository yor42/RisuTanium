# Device run DQ-R12 findings (2026-12-01)

Note 9 rows for #148 stage B1a (PR #1099, merged `99c16aad3`: D1 delete half, D4) and #708 SC-6 (PR #1104, merged `f25d9ed78`: Studio scripts effect sheet, Chat and Alert forms), run on one Note 9 (SM-N960N, phone 2) on one NORMAL build and judged here by the device session against the PR bodies. `Refs` only (#148, #708); lane A decides closure. Agents/** is not CI-covered, so this PR runs no CI.

Evidence is in `%TEMP%\risu-dq12dev\` (result files `DQ-R12-run1-result.md`, `-run2-`, `-run3-`; folders `run1`..`run3` with CDP frames `s*`/`c-*`, guard frames `g*`, `adb-commands.log`, raw `rec-*.json`) and `%TEMP%\risu-dq12\` (build and install). Nothing there is committed. The device session read all three result files in full and viewed two guard frames itself (`run1\g02-confirm-D-guard.png`: the D4 confirm with the extra line; `run3\g-s1-kbd.png`: the Send chat sheet with the keyboard up). Everything else is the runners' observation; this session did not repeat it on the phone.

## Build, device, lease

- Source `origin/main` `f25d9ed78f4790db173ee32a4e9a5cd1b207f6d9` (contains #1099 and #1104). One NORMAL release build (no measurement flags) in the detached scratch worktree `.claude/worktrees/dq-r12-build` (generated Android files copied in, `node_modules` junction; lane A removes it). `result.json`: verdict pass, `commit.head` equal to that, `dirty=false`. `git status` listed `AndroidManifest.xml` and `gradlew` modified; `git diff --ignore-cr-at-eol --stat` was empty (line endings only). Unsigned sha256 `C861B60D66B2E8541DC0B427969DA4DBE2C0423701D941F6B2A7DF5BD7139C99`; test-key signed sha256 `489352FF42DBB689265BDD3729AC8CDE5D73EEDEB68FD6986D0E08E9E4C01EEE`; test certificate `69c387cd7c3fbc161f5551228da6049d91ef044e347c972e1a84a38b69a29aaf`. `sign-install.ps1` ran with `-RepoRoot` the build worktree and installed over the existing install (data kept).
- Device `base.apk` read back through the guard (`apk-readback`) as the signed sha at the end of runs 1, 2 and 3.
- Leases: `android-build` request `dq-r12-build` (released after the hash was recorded); phone leases `dq-r12-phone2` (run 1), `-phone2b` (run 2), `-phone2c` (run 3); each was granted phone 2 directly. The helper `end` released each phone lease and `lease-status` afterwards read `needsReset: false`; this session did not call `lease-release` on a phone lease, and the runners did not.
- Phone: SM-N960N serial `2ac80128013f7ece`, Chrome/156.0.8078.47 WebView; Fold 7 and Tab S9 not touched. `net-status` read `wifi_enabled=off associated=no validated=no` at the start and end of every run and once more after run 3 (this session). `reverse --list` and `forward --list` empty at the end.
- Run routes: `sonnet-coder` with the written ruling that the `device-runner` role routes to haiku (fails) and the dispatch is registered on the sonnet-coder device route, as DQ-R10 and DQ-R11 did. Dispatches `dq-r12-run1`, `-run2`, `-run3` (and the build dispatch `dq-r12-build`).

## Deviations (stated plainly)

1. No run used `monkey`; the brief gave `am start -n` as the launch form.
2. The phone's viewport is 411 x 773 CSS px, not 360. The SC-6 rows were recorded at the real width and again under CDP `Emulation.setDeviceMetricsOverride` (360 x 740, mobile), cleared afterwards; emulated results are labelled so. The keyboard step ran at the real width only (the real keyboard resizes the real window).
3. Run 2 reported "Impersonate not in the picker": the picker labels `v2Impersonate` "Send chat" (en.ts), and my brief used the code name. The device session found that from source and ran S1 as run 3.
4. The starting active preset was `R10 NAI bare` (index 2), not `R10 plain` as the brief said.
5. Run 1 missed the guard frame at the D1 step 4 confirm (argument order); the CDP frame `s05-confirm-A-classic.png` exists. The D4 guard frame was taken.
6. Run 2's first emulation attempt used a one-shot session and had no effect; superseded by the `emu.mjs` run (files overwritten, stated in the result).
7. No `dq12 trg` script was created: the existing event `E1` ("On chat send": Set variable, Calculate, Comment) was used for all sheets. Save was never tapped; the effect count stayed 3.

## Judgement per row

### #148 B1a

| Row | Verdict | Evidence |
|---|---|---|
| D1 classic delete (non-active) keeps a marker | PASS | Preset A deleted from Settings > Chat Bot > Presets: confirm `Do you really want to remove: New Preset` (no unrecoverable line); a new `v1/del/<A id>` key (v 1, name field, 7650 bytes) in `risuPresetKeep` / `records`. |
| D1 Studio delete, non-active | PASS | Preset B via Studio's Manage presets menu: same confirm, new `v1/del/<B id>` (7650 bytes). |
| D1 Studio delete, active | PASS | C made active ("Use in chats", `botPresetsId` 6), then deleted: same confirm, `v1/del/<C id>` (7801 bytes, larger: the active preset's saved state); afterwards the active index is 0 (`R10 plain`). |
| D1 markers survive force-stop and relaunch | PASS | After `am force-stop` and a relaunch (new pid), all three markers (A, B, C) are present and `botPresets` is unchanged. Read-only IndexedDB reads over CDP. The restore half is stage C, not run. |
| D4 IndexedDB unavailable: warning, delete still works | PASS | `Object.defineProperty(globalThis,'indexedDB',{get(){return undefined}})` via `Page.addScriptToEvaluateOnNewDocument` plus a reload; `typeof indexedDB` was `undefined`; the app loaded normally. Classic delete of D and Studio delete of E: confirm body `Do you really want to remove: New Preset` plus a second line `This preset cannot be recovered after deletion.` (NO / YES); YES removed the preset in both. After the override was removed `typeof indexedDB` is `object` and the marker list has no key for D or E. Frame `g02-confirm-D-guard.png` (viewed). Limit: a CDP-only override, not a real storage failure; the 2000 ms open timeout and the failed-trash second confirm are not covered. |

Observation (not a finding): after the classic delete of A the active index went from 2 to 0 (active preset `R10 NAI bare` became `R10 plain`). Classic remove resetting the active preset to the first looks pre-existing; this run has no before-build baseline.

### #708 SC-6

Common facts: the sheet is a bottom sheet (`role=dialog`, `aria-modal=true`, `max-h-[85dvh] max-w-lg`; the sheet scrolls, the fields part does not), not a full-screen layer; page content stays visible above it. Focus lands on the first select. No horizontal overflow (scrollWidth equals clientWidth) and no element past the right edge or clipped, at 411 px and at emulated 360; every field control is 44 px high; Cancel and Save are inside the viewport without scrolling.

| Row | Verdict | Evidence |
|---|---|---|
| S1 Send chat (Impersonate): role select, value operand, 360 px | PASS | Fields: Role select (User / Character), Value type select, a multiline textarea (80 px) with Find and Edit full screen buttons. Real 411 px and emulated 360: no overflow or clipping, Cancel/Save inside the viewport. The role select opens the native Android option dialog with User and Character (`g-s1-role-open.png`). |
| S1 keyboard: focused value operand, Save/Back reachable | PASS | Textarea focused: the window resizes to 445 px; textarea (302..382) and Cancel/Save (394..438) are all inside the visible area without scrolling (`g-s1-kbd.png`, viewed). |
| S2 QuickSearchChat condition and depth | PASS | Value type, Value, Condition (loose / strict / regex, native dialog), Depth type, Depth ("3"), Output variable; the 549.5 px sheet fits at 411 and at emulated 360 with Cancel/Save at the bottom and no overflow. |
| S2 keyboard: depth input focused | PASS with a note | The keyboard resizes the window to 445 px: the focused depth input (t412 b456) is partly below the visible area and Cancel/Save (t554..598) are off screen until the sheet is scrolled; one touch scroll gesture moved `scrollTop` to 171 and made input, Cancel and Save visible (`c-s2-kbd-scrolled.png`). Both stay reachable by scrolling; the page did not scroll the focused input into view by itself. |
| S3 GetAlertSelect help text | FAIL (no help text shown) | Sheet text is exactly `Get alert select / Alert content / Value / Variable / Options / Value / Variable / Output variable / Cancel / Save`; no help element, no title or aria-describedby. Source check by this session: `triggerV2Specs.ts` gives the value operand `help: 'v2GetAlertSelect'` (en.ts: "Options are separated by \| (pipe) character."), and Calculate has one too, but a grep of `src/lib/Studio` finds no code that reads a field's `help`, so no Studio sheet field renders it. The layout part of S3 (fields, 360 px, Cancel/Save) PASSES like S2. |

## Final phone state

Phone 2: NORMAL signed build installed; synthetic profile with six presets (`R10 plain` active, `R10 NAI`, `R10 NAI bare`, `R10 NovelList`, `R10 tg+nai`, the old extra `New Preset`); `risuPresetKeep` holds three `v1/del/*` markers from D1 (A, B, C) plus `v1/idx`; Studio (preview) on; app open on Studio Scripts, event E1 (3 effects, unchanged). Lease released by the helper; no forwards, reverses or fixtures left.

## For lane A

- #148 D1 (delete half) and D4 PASS on the phone; the restore half waits for stage C.
- #708 SC-6: S1 and S2 layout and keyboard rows PASS; the S3 row FAILS the PR body's "GetAlertSelect help text". Candidate ticket (not filed): the Studio effect sheet never renders an EffectField's `help` (GetAlertSelect, Calculate).
- Candidate observation, not filed: with the keyboard up the effect sheet does not scroll a focused lower field into view (S2 depth; Save and Cancel need a manual scroll).
- The brief template should name picker labels, not type keys ("Send chat" for Impersonate), and note that `--own-ports` takes a comma list and `--out` comes before `--`.
