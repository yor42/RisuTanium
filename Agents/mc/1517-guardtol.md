# MC entries, #1517 device guard viewport tolerance, 2026-12-07 (block 9080..9089)

### MC-9080 — #1517: locate-css tolerates 1 CSS px beyond the viewport edge, 2026-12-07

`locate-css` (and so `swipe` and `hold`, which use its locate) accepts an element whose box leaves the viewport by at most 1 CSS px per edge, because a layout width such as 411.4 against an integer `innerWidth` of 411 exceeds one device pixel (0.38 CSS px at dpr 2.625). The element's centre must still lie inside the viewport and be on top; a box 1.01 px out, mostly clipped or outside is still exit 6. The recorded bounds are the real box, not clamped. `file-chooser` keeps its exact check and no other guard check changed. Test: `Agents/Tools/device-guard/test/locate-css-tol.test.ps1` (fake CDP evaluating the real expression; 7 rows fail on the pre-fix guard).
