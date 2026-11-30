# Device run DQ-R2 findings (2026-11-30)

Judgment of the DQ-R2 observations (brief `Agents/device-briefs/dq-r2-theme-packs.md`, rows A to J) against the owning PRs' own acceptance. Issues are not closed here; lane A closes with the maintainer's approval. Refs #969, refs #654 (K2 #997, K3 #1004, K5 #1006, K4 #1013).

## Evidence

- Build: APK-N, not rebuilt. NORMAL release build of `origin/main` `2ee7e839ac623d7244ab932cd8a1b8dc5f6c5179`, test-key signed sha256 `CA9C7697F512D564370A9515334CF8FA1E637055CF0DB78B594D9E32047F5E7A` (verified by this session before the run); device `base.apk` readback `match=yes` (runner log, `apk-readback`). `git merge-base --is-ancestor` shows `28f903d4b` (#1038), `d84bc5963` (K3), `0b04c6fb7` (K5), `c564a0ba1` (K2) and `07dab5bcb` (K4 #1013) are all ancestors of `2ee7e839a`, so no fix after that commit was needed.
- Banana Cocoa archive the build bundles: `src/ts/themePack/bundled/banana-cocoa.risutheme` at `2ee7e839a` is 176,371 B, sha256 `d3e1b0b7602d3a2e74474ac1c153340383c28b9a6d75149dd553fde17e1f8b14`, equal to the brief's pin. The archive pushed and installed in row G was extracted from that commit with `git show`, same size and hash (device copy verified equal).
- Phone: Note 9 phone 2 (serial `2ac80128013f7ece`, model `SM-N960N`, Exynos 9810, Android 10), WebView Chrome 156.0.8078.47, CSS viewport 411 x 773, dpr 2.625. Lease `dq-r2-device`; helper `start` and `end` both `ok`, end census equal to the start census, released clean. Wi-Fi off (`wifi_enabled=off associated=no`) at start, before each launch and at the end (guard log 04:03:11Z); `reverse --list` empty at start and end; the devtools forward `tcp:6310` was removed. Battery 31.1 to 32.1 C in every timed window (the 1.0 C tolerance was at its edge in the Aqua Halo and Elemental Ivory windows; no waits were needed or taken). Animation scales 1, 1, 1 at start and end; `wm density` untouched.
- Raw observations: `%TEMP%\risu-dqr2dev\dqr2-result.md` (all numbers below are copied from it), screenshots, per-window gfxinfo/meminfo under `win\`, guard log `adb-commands.log`. Screenshots viewed by this session: `b1-scratch-latin-hangul.png`, `i3-tasks.png`, `g6-mina.png`.
- Routing: one device-runner dispatch on the policy's `devicePrimary` sonnet route (`dq-r2-run1`), with a written ruling that the Note 9 profile is full control through the guard. Fixtures went to the app's external files dir (the app cannot read `/sdcard/Download`); the CDP `file-chooser` verb imported the seed and the Banana Cocoa archive; no native picker was touched. The runner's `forward` of the devtools socket replaces the brief's word "reverse" (the guard offers `forward`).
- Fixtures: `k4-seed.bin` 2,590 B (device sha256 equal to host); a 200-message synthetic chat (80 Hangul = 40 percent, each ending U+B620, 120 Latin) written into `DBState.db` through the page module over CDP and kept across a force-stop; 4 synthetic HypaV3 summaries built the same way.

Scope limit. The timed scroll windows run a CDP-touch script on a 200-message chat, so absolute janky percentages (55 to 91 percent here, also on the Default theme) describe this script on this phone, not normal use; only the pack-versus-default difference inside one comparison is informative. All performance numbers are Note 9 / Exynos 9810 / Android 10.

## DQ-R2-A control row (plain launch applies the installed pack)

Observed for Scratch White, Aqua Halo, Elemental Ivory (at first apply) and Banana Cocoa (row F): after `force-stop` and a plain `am start`, `--color-bgcolor` and the body background equal the pack's value (Scratch White `#fdfdfa`, Aqua Halo `#bce2f5`, Elemental Ivory `#12152a`, Banana Cocoa `#bccedd`) and the pack fonts are present.

Judgment: the control holds; a plain launch applies the installed pack. This closes the "pack never applies passes every safety row" gap for these packs.

## K3 Scratch White (PR #1004), rows B and C

Row B (observed): `pack-nanumpen` is in `document.fonts` and `loaded`; its source is `url("blob:http://tauri.localhost/<uuid>") format("truetype")`; the message text computes `pack-nanumpen, sans-serif` for a Latin and a Hangul message; `CSS.getPlatformFontsForNode` returns Nanum Pen (custom) for both (122 and 57 glyphs, one font each). The screenshot shows both messages in the pen face with the red margin line and a faint grain. The grain is `[data-part="chat-shell"]::before { position: absolute; inset: 0; pointer-events: none; background-image: blob url; background-size: 256px 256px }`, the same size as the shell (411.4 x 773.7 px), z-index auto. The font entry appeared only once the chat was visible: with Settings covering the chat there was no pack entry for about 32 s; 608 ms from the chat becoming visible to `loaded` (one sample).

Row C (observed, A pack / B default, alternated A B A B A B; `gfxinfo reset` between windows):

| window | state | total frames | janky (percent) | 50/90/95/99th ms | Graphics PSS before to after (KB) | total PSS before to after (KB) |
|---|---|---|---|---|---|---|
| 1 | pack | 246 | 185 (75.2) | 19/29/38/53 | 85708 to 96841 | 227054 to 239553 |
| 2 | default | 426 | 249 (58.5) | 17/27/29/40 | 72515 to 83117 | 213790 to 222549 |
| 3 | pack | 426 | 324 (76.1) | 19/27/32/48 | 90318 to 96569 | 236560 to 240207 |
| 4 | default | 429 | 264 (61.5) | 17/25/29/34 | 73073 to 78835 | 214259 to 219454 |
| 5 | pack | 428 | 299 (69.9) | 19/26/29/42 | 90397 to 88252 | 240803 to 233273 |
| 6 | default | 431 | 273 (63.3) | 17/25/29/34 | 73218 to 78948 | 217018 to 220344 |

Computed here: pack minus default before-window Graphics PSS is 13.2, 17.2 and 17.2 MB (windows 1/2, 3/4, 5/6), total PSS 13.3, 22.3 and 23.8 MB; 50th-percentile frame time 19 versus 17 ms; janky share 70 to 76 percent versus 58 to 63 percent. Window 1 shows 246 frames against 426 to 431 elsewhere and was not investigated. Distinct long tasks per window were 3 to 6 on both sides, about 50 to 119 ms each (the first runs registered duplicate observers; the runner derived the distinct values).

Judgment against the PR's acceptance (font load and render; scroll jank and layer memory with and without the pack; fallback "drop the `::before` rule if costly"):
- Font load and render, Latin and Hangul: met on this phone.
- Scroll cost: the pack was slower than Default in all three pairs (50th percentile +2 ms, janky share +6.5 to +16.8 points) and held about 13 to 17 MB more Graphics PSS. The design report's grain estimate was about 9.6 MB at FHD+ (this phone's wm size is 1080 x 2220); the measured difference includes the font and the pack's other layers, so it is not a pure grain figure. No pack-without-grain window was run, so the share of the cost due to the `::before` is undecided.
- Whether the measured cost is "costly" enough to apply the fallback is the maintainer's call; not decided here.

## #969 hover and press under Scratch White (PR #1038), row D

Observed: `(hover: hover)` false, `(any-hover: hover)` false, `(pointer: coarse)` true. Elements carrying `risu-hover-on-borderc` that were reachable: the HypaV3 summary item's "+ Tag" button, the "Convert to V3" modal button (shown only for a chat with `hypaV2Data`), and the classic chat "Send" and "Menu" buttons. The abort button needs a running reply (not measured); no sidebar button with the class was found in this build. Idle `color` rgb(59, 62, 68) on all. With a CDP `touchStart` held, `:hover` and `:active` stayed false (the page saw pointerdown, then pointercancel). With a real touch held through `input motionevent DOWN` (400 ms, then MOVE and UP outside the element; no action fired), `:hover` and `:active` were true, yet `color` stayed rgb(59, 62, 68) and `background-color` stayed at the idle value (no `#ffffff` text, no `borderc` `#1f4aa8` fill). `:hover` can stay true after the release at the same point (sticky hover noted for Convert to V3).

Judgment: on a touch phone the hover-media gate holds, so the on-borderc text rule never matches and, equally, no borderc hover fill appears (the background did not change); the 1.33:1 text-on-fill problem the PR fixes is not reachable by touch here. Consistent with the PR's design. The look under a real pointer is a PC check. Undecided: the HypaV3 modal's other buttons, the chat abort button and the "2 sidebar buttons" the PR names (not found, not measured).

## K5 Aqua Halo and Elemental Ivory (PR #1006), row E

Aqua Halo, observed: SUIT (`pack-suit`, 4 entries w400/w700) loaded; computed on chat text, name, header, Home headings and Settings headings; `getPlatformFontsForNode` returns SUIT (custom) for the Latin and the Hangul chat lines, the Home Hangul line and Settings H1 (one font each). Right after a relaunch two of four entries read `unloaded`, later all `loaded`.

Elemental Ivory, observed: `pack-philosopher` w400/w700 loaded; message name and header title Philosopher; Settings H1 Philosopher-Bold; the chat message text (Latin Roboto, Hangul SamsungKorean_v2.0 plus Roboto) is the system font, as MC-5151 and the PR text state. On Home, only `HEADER[home-greeting]` and `P[home-eyebrow]` computed the pack family; the H1 "Good afternoon" and the H2 headings computed `Arial, sans-serif` and rendered in Roboto-Bold. Screenshots `e2-ivory-home.png`, `e2-ivory-chat.png`, `e2-ivory-settings.png`, `e1-aqua-*.png`.

Scroll cost, pack vs default (A B A B A B, same script; 31.1 to 32.1 C):

| pack | janky percent, pack windows | janky percent, default windows | 50th percentile ms pack / default | Graphics PSS before window, pack vs default (KB) |
|---|---|---|---|---|
| Aqua Halo | 55.1, 73.1, 70.5 | 62.9, 65.2, 67.9 | 17 to 19 / 18 to 19 | 76086, 79280, 79269 vs 67439, 66138, 67431 |
| Elemental Ivory | 87.6, 89.3, 90.9 | 68.2, 65.8, 65.7 | 22 to 23 / 18 to 19 | 86478, 94245, 83489 vs 68317, 67399, 67431 |

Computed: Aqua Halo pack minus default is +8.6 to +13.1 MB Graphics PSS and a mixed janky difference (-7.8, +7.9, +2.6 points; 95th percentile 48 versus 34 ms in the windows 3/4 and 5/6 pairs); Elemental Ivory about +16 to +27 MB and +19 to +25 points, 50th percentile +3 to +5 ms. Home idle: `gfxinfo` after 10 s shows 0 frames and 0 janky for all twelve idle windows (both packs and both defaults), so no continuous paint on Home; Graphics PSS after the idle windows 75.0 to 75.3 MB (Aqua) and 69.1 to 73.9 MB (Ivory) versus 59.4 to 60.7 MB default. In the Aqua pack windows the scroller clientHeight was 661 px (window 1) and 687 px (windows 3 and 5), scrollHeight 10538, against scrollHeight 10151 for default, so the two states did not scroll identical content.

Judgment against the PR (fonts, ornament scroll cost, reduced motion, turn-off recovery): fonts load and Hangul behaves as designed for both packs (SUIT covers Hangul; Ivory falls back to the system face by design). Elemental Ivory's scroll cost is clearly above Default on this phone; Aqua Halo's janky difference is mixed in sign, with a higher 95th percentile and +9 to +13 MB Graphics PSS. Whether the Ivory cost is acceptable is the maintainer's call, undecided here. Open question: Home H1/H2 headings not using Philosopher under Elemental Ivory (whether the sheet intends only the greeting header and eyebrow); not decided here.

## DQ-R2-F reduced motion and K2 D2

Observed: original scales 1, 1, 1. With scales at 1, `prefers-reduced-motion: reduce` is false and `document.getAnimations().length` is 0 in the chat, 0 on Home and 1 with the header menu open (`sheet-in`, 0 running) for all three packs. With the three scales set to 0 and a force-stop and relaunch per pack, `prefers-reduced-motion: reduce` is true and the counts are the same except that the open menu's one animation is `sheet-fade` (0 running). Scales restored and read back 1, 1, 1. Deviation: set once, relaunched per pack, restored once; the first F1 pass was superseded (the Ivory and Banana `setpack` calls reported `norow`) and repeated.

Judgment: under reduced motion no animation is running on Home, in the chat or in the menu for any of the three packs, and the sheet switches from slide to fade. Home registered no animation objects at the read time even at scale 1, so no Home ornament animation was registered at read time (observation, not a defect).

## K2 Banana Cocoa D1 (PR #997, MC-5120), row G

Observed: the archive installs through the app's confirm (YES by CDP): status `Installed "Banana Cocoa".`, a second "Banana Cocoa" radio appears. `document.fonts` holds two `pack-gowun` entries (one unloaded, one loaded at read time); every `@font-face` rule for it uses a `blob:` source (`format(woff2)`). The message name and header title compute `pack-gowun, ui-sans-serif, system-ui, sans-serif` and render in Gowun Dodum (custom). The first message body and the first button read `Arial, sans-serif` (not the pack stack; the PR text says the sheet sets no font on message text). The text node containing U+B620 renders in SamsungKorean_v2.0 and Roboto (system fallback), drawn as a normal glyph, no tofu (`g6-mina.png`). Installed archive 176,371 B, sha256 equal to the pin. The synthetic character "Mina (test)" was built as a clone of the synthetic character in the page, so a first message "Hello." also appears.

Judgment: D1 met as the brief states it: `blob:` source, pack font on name and title, U+B620 falls back without tofu. Open: which "styled button" the brief meant; the first button seen did not use the pack font (undecided).

## K2 selected-state revisit, row H

Observed (Banana Cocoa installed; values only): the drawer `chat-row` current item has `aria-selected`, `aria-current=page`, `data-current`: bg rgb(255, 255, 255), color rgb(59, 42, 32), box-shadow none, border 0; an unselected row bg transparent, color rgb(79, 66, 57). The strip avatar with `aria-current` draws a dark ring (child span shadow list). In Display & reading, the checked "Standard chat theme" wrapper has bg rgb(236, 236, 233), border 0.76 px solid rgb(102, 91, 83), the unselected neighbour transparent with border rgb(226, 226, 223); No limit / Follow system selected rows bg rgb(236, 236, 233). The Settings index page had no element with a selected or current marker, and there is no Settings tab bar.

Judgment: the selected chat row and option rows are distinguishable by background; the pack card is distinguished by an outline instead. The new Settings index showed no current-item marker on this phone layout, which may simply be a single-pane screen with nothing current; whether a marker is expected there is not decided here.

## K4 #1013 markers under Terran Eclipse (PR #1013), row I

Observed: `forced-colors: active` false (`none` true). Tasks active tab (`home-task-tab`, `data-selected`, 182 x 44): box-shadow `rgb(92, 225, 255) 0px 3px 0px 0px inset`, bg rgb(38, 58, 82); the unselected tab has no shadow and bg rgb(25, 28, 31). Display segment (`studio-segment`, `data-selected`, 77 x 44): the same 3 px top inset shadow. Studio tree row (`studio-row`, `data-selected`) and drawer `chat-row` (`data-current`): `rgb(92, 225, 255) 3px 0px 0px 0px inset` start bar; others none. `::before` and `::after` content `none` on all, so the markers are plain box-shadows, as the PR describes. Not exercised: `settings-index-entry` and `home-drawer-item` markers, the Studio toggle-preview `[data-current]` row (no preset with toggles seeded), the Home display-mode segment (no `data-selected` on this build). Screenshot `i3-tasks.png` shows the top line on the Replies tab.

Judgment: tab, segment and the current-item bar match the PR's description on the phone; forced-colors not exercised (false). The unexercised elements are undecided.

## DQ-R2-J pack off recovery

Observed for Terran Eclipse, Scratch White, Aqua Halo, Elemental Ivory and Banana Cocoa (built-in and installed): after "None" through the app and with no restart, body bg rgb(21, 24, 54), `--color-bgcolor` `#151836`, zero `pack-*` font entries and `Arial, sans-serif` on one node each in Settings, chat, Home and Studio. The first Terran attempt of the script was repeated (a helper-name clash lost the ON reading).

Judgment: turn-off recovery holds for every pack tested.

## Summary

- Control row, reduced motion, D1, #1013 markers and turn-off recovery: observed as the owning PRs describe.
- #969: touch phone shows no hover fill and no text change, consistent with the hover gate; PC hover look unchecked; a few listed elements not reachable.
- Decisions left to the maintainer: Scratch White grain cost (+13 to +17 MB Graphics PSS, +2 ms 50th percentile; no no-grain window run) and the drop-the-`::before` fallback; Elemental Ivory scroll cost (+19 to +25 janky points); Elemental Ivory Home headings not in Philosopher; Settings index with no current marker; which button row G meant.
- Not run or undecided: pack-without-grain window, abort button, sidebar buttons, `settings-index-entry`/`home-drawer-item` markers, Studio toggle-preview row, forced-colors active.
