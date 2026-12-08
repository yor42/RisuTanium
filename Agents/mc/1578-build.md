### MC-9690 — #1578, 2026-12-08: stale drag session is detected by time

A pointerdown with another pointer id resets a leftover touch session only when the session has seen no event for 1000 ms (an implementation of Gate 1 amendment 3 by timing instead of the helper's `stale` flag; the flag stays in `createPillGesture` and is tested). Reason: the component cannot observe that a touch pointer is up without pointer capture. Same-pointer-id reuse after a lost up is not handled (Gate 2 EDITORIAL; no trigger found).

### MC-9691 — #1578, 2026-12-08: darkBase docs-only list follows the runtime tokens

The nine tokens the runtime `home-tokens.css` now declares (`--home-dur-mode-bar`, `--home-mode-gap`, `--home-mode-option-min`, `--home-mode-option-radius`, `--home-mode-pad`, `--home-mode-radius`, `--home-mode-settle`, `--home-radius-8`, `--home-tap-slop`) left `DOCS_ONLY_NAMES.home` in `src/ts/themePack/darkBase.ts`, which `darkBase.test.ts` requires. The plan missed this file; the change is census-only, no behaviour.

### MC-9692 — #1578, 2026-12-08: held-toast copy uses a colon form in all locales

`homeModeHeldToast` reads "{name} is coming later" in en and "{name}: <phrase>" in the seven others (Korean "출시 예정", ja "近日公開", de "Kommt später", es "próximamente", vi "sắp ra mắt", cn "即将推出", zh-Hant "即將推出"; cn and zh-Hant use the full-width colon), so grammar and Korean particles never depend on the mode name. Korean is for maintainer review (MC-9682).
