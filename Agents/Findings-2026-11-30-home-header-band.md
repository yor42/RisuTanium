# Home header band on the phone layout (#1074), 2026-11-30

Read-only investigation of the "squeezed" Home header seen in Device run DQ-R8 (`Agents/Findings-2026-11-30-device-run-dq-r8.md`, deviation 6). No application code changed. Refs #1074.

**Headline: NEEDS DEVICE.** At the same layout widths the PC shows a normal, undistorted header, 168 CSS px tall, with 44 px tap targets. The DQ-R8 frames show the same layout positions (the first content row sits at the same CSS y) but the header's *paint* is flattened to about a quarter of its height. A paint-only difference cannot be produced or measured on the PC; one read-only Note 9 row (below) settles it. No defect is claimed from the PC data.

## Which element

- The band is `HomeTopBar.svelte` (`<header data-part="home-topbar" data-seasonal-anchor>`, `src/lib/UI/Home/HomeTopBar.svelte`), rendered by `HomeShell.svelte` as the first child of `[data-part=home-landing]`. Phone band (`data-layout=phone`): `pt-3 pb-2 pl-4 pr-4`, `flex flex-col gap-2`; row 1 holds the menu button, the brand (mark and wordmark), the Tasks button and the compact persona chip; row 2 is `HomeModeSwitcher` (three radio tiles).
- No theme-pack CSS touches it: `home.css` of Elemental Ivory (extracted from `src/ts/themePack/bundled/elemental-ivory.risutheme`) names only `home-network`, `home-greeting*`, `home-heading`, `home-eyebrow`, `home-char-card`, `home-story`, `home-avatar` and shelf parts. That matches the runner's observation that both themes look the same.
- Source search: no `transform`, `scale`, `zoom`, `contain`, `content-visibility` or `will-change` rule applies to the bar, the switcher or the wordmark (`src/lib/UI/Home`, `HomeTopBar.svelte`, `src/lib/UI/Seasonal`, `src/styles.css`, `src/styles/*.css`). The only transforms below it are inside the 32 px brand mark (`src/lib/Nexus/brand/nexus-mark.css`, for example `.nm-fill-a { transform: scale(1, 0.6) }`), which cannot flatten the whole band. Seasonal scenes use the `data-seasonal-*` hooks, but the calendar (`src/ts/seasonal/calendar.ts`) has no scene on 2026-11-30 (the nearest, `thanksgiving`, is `en` on the fourth Thursday, 2026-11-26).

## PC measurements

Build: production `vite build` of `origin/main` `5109fd83e` in this worktree (no source change), served by the Node server (`server/node/server.cjs`, 127.0.0.1:6611, scratch cwd, empty synthetic profile, throwaway password), Chrome 157 headed through `launch-chrome.mjs` (CDP 9611, host-block flags plus the loopback-only proxy; `proxy-refusals.jsonl` held only Chrome background hosts, `openrouter.ai` and `raw.githubusercontent.com`; no RisuAI, Realm or Discord host), mobile emulation with touch. UI language Korean (fresh-profile default); the DQ-R8 frames are English, a confound for text width only (both wrap to the same three tiles over two rows). The dev server was not used. Hardware: desktop PC, so these are layout numbers, not Android WebView numbers. The empty profile has no library, so the "Characters (1) / RisuRealm" jump row of the DQ-R8 frame is absent; the band does not depend on it.

| Viewport (CSS px, DPR) | Band | Header h | Row 1 | Switcher | Padding top / bottom / left / right | Buttons | Wordmark |
|---|---|---|---|---|---|---|---|
| 360 x 740, 2.8125 | phone | **168** | 44 | 96 (tile rows at y 64 and y 116) | 12 / 8 / 16 / 16 | 44 x 44 (menu, Tasks, persona) | 20 px |
| 411 x 773, 2.625 (DQ-R8 phone) | phone | **168** | 44 | 96 | 12 / 8 / 16 / 16 | 44 x 44 | 20 px |
| 768 x 1024, 2 | mid | 122 | 44 | one row, 44 | 12 / 8 / 56 / 16 | 44 x 44, persona 180 x 50 | 24 px |
| 1280 x 800, 1 | wide | 122 | 44 | one row, 44 | 12 / 8 / 56 / 16 | 44 x 44, persona 180 x 50 | 24 px |

- The 360 px default-theme run and the 360 px and 411 px Elemental Ivory runs gave the same boxes. For Ivory at 360 px the header `transform`, `zoom` and body `transform` were `none`/`1` at 0.4, 0.9, 1.5, 2.5, 4 and 8 s after load, so no entrance animation could be caught mid-flight. The default theme at 411 px was not run separately.
- Tap targets: all four row-1 controls are 44 x 44 and the radio tiles 44 high, at the 44 px floor the code sets (`h-11 min-h-11`). Font size: 16 px base, wordmark 20 px on the phone band.
- Safe-area inset: the page reads no `env(safe-area-inset-top)` for the Home bar. On Android `MainActivity.kt` (`enableEdgeToEdge`, `ViewCompat.setOnApplyWindowInsetsListener`) pads the native content view by the system-bar and cutout insets and gives the WebView reduced insets, so the page starts below the status bar. This is by source; no device value was read.
- No clipping or overlap in the PC screenshots (`phone360-default.png`, `ivory360-8000.png` in `%TEMP%\risu-1074\out`). The switcher wraps to a second row because the Hybrid and Utility tiles carry "coming later" chips; the DQ-R8 English frame wraps the same way (Roleplay and Hybrid on one row, Utility on the next).

## The DQ-R8 frames

`s05-after-import.png` (default theme) and `v-a-home.png` (Ivory) in `%TEMP%\risu-dqr8dev`: the "Roleplay" eyebrow sits at y 517 px and 532 px in a 1082 px wide capture, about 197 and 203 CSS px at DPR 2.625. The PC puts the same line at about 201 CSS px (566 px at 2.8125), so the layout box of the band matches the PC. The painted band in the frames is only about 110 px (42 CSS px) tall: the menu, Tasks and persona buttons are about 18 px high, the three switcher rows are about 26 px apart, and glyphs are flattened vertically and stretched horizontally. Everything below the band is drawn at normal scale. These frames are CDP page captures (runner deviation 5), not guard screencaps.

So the band is laid out correctly but drawn squashed in the capture. Candidate causes the PC cannot separate: a WebView paint or compositing fault on the Note 9 (Exynos 9810, WebView 156), a `Page.captureScreenshot` artifact on Android, or a transient state at capture time. I found nothing in the source that explains a vertical scale.

## Defect or design

- Design: the phone band's structure (menu, brand, Tasks, persona on row 1; switcher on row 2) follows MC-1345 (top bar contents) and MC-1145 item 2 (the switcher shows held modes as inert "coming later"). MC-1346 and DD-208 put the menu button on the phone bar. MC-1440 chose a two-row wrap for long-label languages on the wider layouts and keeps en and ko on one row there, so it does not cover en or ko wrapping at phone width; no MC found states a height for the phone band. At 168 of 740 CSS px (23 percent of the viewport) it is tall because the switcher wraps to two rows in ko and en at 360 and 411 px. Whether that is acceptable is a product question I have not answered (MC-5871); it is separate from the squash.
- The squash itself matches no decision and is not a design.

## Proposed Note 9 row (lane A owns the device slot; not run here)

One read-only device-runner row on the DQ-R8 build, default theme, Home open on the phone layout, same fixture: (1) a CDP read of `[data-part=home-topbar]`, its children and the first content row: `getBoundingClientRect`, `getComputedStyle` `transform`, `zoom`, `will-change`, `contain`, the `document.getAnimations()` count, `visualViewport` scale and size, `devicePixelRatio`; (2) in the same moment a CDP `Page.captureScreenshot` and a guard `screencap` of the frame, compared. Reading the outcomes: rects about 168 CSS px and a normal guard screencap mean a CDP capture artifact (no defect); rects about 168 and a squashed guard screencap mean a WebView paint fault to chase with layer or `will-change` toggles; rects about 42 px mean the layout itself is squeezed on the device by a CSS cause the PC does not show.

## Cleanup

Chrome PID 10416 and the Node server on port 6611 were stopped and the scratch `dist` junction removed. The worktree `node_modules` junction points at the main checkout and was left in place. Heavy-job slot A was held for the one `vite build` and released.
