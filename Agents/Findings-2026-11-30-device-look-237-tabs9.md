# Tab S9 Ultra look for #237 (2026-11-30)

Observations of the Home Realm card and the library Trash tab on the maintainer's Tab S9 Ultra (SM-X916N) at the system default font and at the largest system font, on a build that contains PR #1063. Nothing is closed here and no row is judged PASS or FAIL: lane A and the maintainer judge. Refs #237.

Evidence lives in `%TEMP%\risu-237\` (result files `t237-run1-result.md`, `t237-run1b-result.md`, `t237-run2-result.md`; per-run folders `t237-run1`, `t237-run1b`, `t237-run2` with measurement JSON, screenshots, the scope-file copy and `adb-commands.log`). The device session read all three result files. Every measurement below is the runner's reading; an independent doc-verifier checks the consequential claims against those files.

## Evidence: build, device, authority

- Source: `origin/main` `c2378c1277a14e7253faefb1de918bb8777b3188` (contains #1063, merge `31c8e6c62`), built in the detached scratch worktree `.claude/worktrees/237-build` (only gitignored generated Android files copied in); `result.json` read `verdict pass`, `commit.head` equal to that, `dirty=false`. A later `git status` in that worktree listed `AndroidManifest.xml` and `gradlew` as modified; `git diff --ignore-cr-at-eol --stat` for them is empty (line endings only).
- NORMAL build, unsigned sha256 `430AF8BAFE009AD525FA3362BACFB5742E6C5C6487B9A7B42B45E09481530340`; test-key signed (zipalign, then `apksigner` with the persistent test keystore; signed in the findings session, not through `sign-install.ps1`, because that script installs through plain adb) sha256 `2ECFD6CCD8F659E1C9A261D708AA5EF67EE935095E3EA6034126C1C820C71346`, certificate SHA-256 `69c387cd7c3fbc161f5551228da6049d91ef044e347c972e1a84a38b69a29aaf`. The device `base.apk` read back through the guard equals that signed sha (runs 1b and 2). The `android-build` lease (`t237-build`) was released after signing.
- Device: Galaxy Tab S9 Ultra, serial `R54WA00L3WH`, model read through the guard `SM-X916N` before any write; Android 16 (`Build/BP4A.251205.006`); WebView `Chrome/157.0.8103.50` (from `navigator.userAgent`; `cdp.mjs` does not expose `Browser.getVersion`). The Fold 7 and the Note 9s were not touched.
- Authority: maintainer answer through lane A 2026-11-30 (MC-5979): scope file `scope-tabs9.json` for this serial, classes `tap`, `keyevent`, `am-start`, `install`; guard code unchanged, serial stays restricted; sha256 of the copy used in every run `cd7c190c4ef8acea4ff2c1c2139b7ff390d252d0d09be19c0c6b160f31e8af47` (identical to lane A's file). There is no Tab S9 lease (the tablet is in no pool), so none was acquired, renewed or released. The maintainer was asked before touching the tablet (answer "Go now"), set Wi-Fi off, Do Not Disturb on, portrait and the system font by hand, and restored them by hand.
- Runner route: `sonnet-coder` with the written ruling "maintainer ruling: Tab S9 Ultra permitted for this run only; guard is full control for this run" and the brief's limit that the scope-file forms are the only ones allowed; brief at `%TEMP%\risu-237\brief-237.md`. Three dispatches registered with workflow-control (`t237-run1`, `t237-run1b`, `t237-run2`; run1 finished `partial`), each with resource `device:R54WA00L3WH`.

## Deviations (stated plainly)

1. Run `t237-run1` stopped at `install -r`: `Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Existing package io.github.yor42.risutanium signatures do not match newer version; ignoring!]`. A RisuTanium build signed with another key was already on the tablet (its `pm path` base.apk path differs from the later install's). No uninstall was tried. The maintainer chose (AskUserQuestion) to uninstall it by hand, which deletes that app's data on the tablet; the data was not inspected and its content is unknown. Run `t237-run1b` then installed the test build.
2. The Realm card was not in an "offline placeholder" state: in all runs it showed the consent gate (text below) and was never tapped. `navigator.onLine` was `true` throughout although Wi-Fi was reported off by the maintainer; the runners made no request and did not inspect the network.
3. The CSS viewport width is 1213, not the expected about 924 (item 1 below).
4. The tablet's first-run language is Korean; the page text below is Korean.
5. Item 4 (app font scale): no global app font-scale control exists; Settings > Sound and Display > "Size and speed" has per-area sliders only. None was changed. In run 2 they were not re-read.
6. At the "default" setting the root font size computed to `18.4px`, not 16px; the maintainer's answer was that the slider was at its default. Why 18.4 is not traced.
7. Guard calls: `reverse --list` was refused once with exit 95 (expected on a restricted serial); a screencap call with `--out` after `--` was refused with exit 2 (no adb call) in runs 1b and 2 and retried; run 2 also had a second exit 2 (a `locate-css` refused until the WebView screen offset was recorded with `offset`, no adb call; resolved with offset x=0 y=45). No exit 89, 90, 92, 93, 97 or 99 occurred. No `input` text, `settings`, `pm clear` or `uninstall` was sent.
8. Trash is empty on the new profile, so there was no sample row; the empty-state line and the 30-day note span were measured instead. No data was created. The Trash screenshots are full frames that were not viewed or cropped (the Home card crops were viewed).

## Observations

### Viewport and fonts (evidence `t237-run1b\m-home-default.json`, `t237-run2\m-home-large.json`, `m-vp-trash-*.json`)

| Reading | Default font | Largest font |
|---|---|---|
| innerWidth x innerHeight | 1213 x 1943 | 1213 x 1943 |
| devicePixelRatio, visualViewport.width / scale | 1.5, 1213.33 / 1 | 1.5, 1213.33 / 1 |
| screen.width x height | 1232 x 1974 | 1232 x 1974 |
| portrait media query | true | true |
| `documentElement` computed font-size | 18.4px | 32px |
| `documentElement.style.fontSize` | "" | "" |
| app process id | 31030 | 31030 (not restarted by the font change) |

### Home Realm card (`[data-part="home-realm"]`, 1 match; body `[data-part="home-realm-body"]`, 1 match)

| Reading | Default font | Largest font |
|---|---|---|
| card rect left / right | 889.33 / 1189.33 | 889.33 / 1189.33 |
| right minus innerWidth | -23.67 | -23.67 |
| card top / bottom / height | 558.94 / 876.15 / 317.21 | 820.93 / 1401.26 / 580.33 |
| html and body scrollWidth vs innerWidth | 1213 and 1213 vs 1213 | 1213 and 1213 vs 1213 |
| card scrollHeight / clientHeight; scrollWidth / clientWidth | 315/315; 300/300 | 578/578; 300/300 |
| body rect width x height | 260 x 162.375 | 260 x 344 |
| body scroll/client height; width | 162/162; 260/260 | 344/344; 260/260 |
| body font-size / line-height | 18.4px / 27.6px | 32px / 48px |
| status text client rects (widths) | 4 (187, 220, 220, 84), plus the button text (99) | 6 (208, 237, 256, 146, 228, 146), plus the button text (173) |
| heading + tag height; subtitle (2 lines) height | 44; 44.83 | 92.33; 78 |

Computed `overflow` visible, `white-space` normal, `text-overflow` clip on the card and the body at both sizes. Status text (verbatim, Korean): "Realm 콘텐츠는 업스트림 RisuAI가 운영하는 서비스에서 제공됩니다. 표시하려면 약관에 동의하세요." plus the button "동의하고 보기". Screenshots: `t237-run1b\s01-home.png` (full frame, not viewed) and `s01-home-realmcard-crop.png` (viewed: title, 2-line subtitle, 4-line consent text, button, no clipping seen); `t237-run2\s01-home.png` and `s01-home-realmcard-crop.png` (viewed: title, tag, 2-line subtitle, 6-line consent text, button, bottom border visible, no clipping seen).

### Trash tab (Menu > Characters > Trash)

| Reading | Default font | Largest font |
|---|---|---|
| search field (`input[type=text]`) rect left / right / width / height | 310.67 / 950.67 / 640 / 57.52 | 310.67 / 950.67 / 640 / 81.33 |
| right minus innerWidth | -262.33 | -262.33 |
| search field scrollWidth / clientWidth | 591 / 591 | 591 / 591 |
| html and body scrollWidth vs innerWidth | 1213 and 1213 vs 1213 | 1213 and 1213 vs 1213 |
| empty-state `p[data-part=trash-empty]` | width 720, 1 line, text width 151 | width 720, 1 line, text width 262 |
| 30-day note span | 2 lines (widths 719, 466); line 1 ends "…30일간 보관", the next starts "된 뒤 자동으로…" (a break inside a Korean word) | 3 lines (widths 706, 696, 646), line breaks at spaces |

Search placeholder: "검색" in both runs (the run 1b result prose says "Search"; its measurement JSON `m-trash-default.json` reads "검색"). Trash screenshots: `t237-run1b\s02-trash.png`, `t237-run2\s02-trash.png` (full frames, not viewed).

### App font scale

Run 1b listed the "Size and speed" sliders as found (label, value, min..max; values and ranges match `m-sliders-default.json`, the label names rest on the run 1b result file only): Chat text size 100 (50..200), Line spacing 1.25 (0.5..3), Icon size 100 (50..200), Textarea size Default (0, -5..5), Textarea text size Default (0, 0..3), Sidebar size Default (0, 0..3), Asset width Unlimited (-1, -1..40), Animation speed 0.40 (0..1), Settings close button size 24 (16..48). The Accessibility tab has checkboxes only. Nothing was changed or restored because nothing was set.

## State left behind

- The test build (signed sha above) stays installed on the tablet; the maintainer may remove it by hand. The maintainer's previous RisuTanium install and its data were removed by hand (deviation 1).
- The guard's `forward tcp:6340` was removed at the end of run 2 (it was left active after run 1b and removed first thing in run 2). `reverse` was never used.
- System font, Wi-Fi, Do Not Disturb and rotation lock were restored by the maintainer by hand (their answer to the closing question); the guard cannot read them on this serial, so no `net-status` reading exists for the Tab.
- Lease state: no Tab S9 lease exists. The `android-build` lease `t237-build` is released.

## For lane A

- The expected 924 px portrait width did not hold: the tablet's CSS viewport is 1213 px, so the PR's 800 x 1280 to 1280 x 800 matrix did not include this width.
- The Realm card was in its consent gate, not the offline placeholder the row names. Whether the placeholder state needs an offline profile or a refused consent is for lane A.
- Worktrees to remove: `.claude/worktrees/237-build` (has the `libalib.so` jniLibs symlink: delete only the link first) and `.claude/worktrees/237-tabs9-findings`.
