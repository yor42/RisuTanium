# Lane A decisions, 2026-12-11 (MC block 10710..10719)

Pending entries for `Maintainer-Context.md`; lane A folds them (MC-3044).

## MC-10710 — Device sessions may use CDP without a per-run ask (2026-12-11)
Maintainer: "notice to all subagents: agents are now allowed to use CDP on each device session without asking my approval every time." Standing from 2026-12-11. Covers CDP on leased phones and the CDP file-chooser intercept or an in-page `File` for synthetic imports. It replaces the earlier per-run rulings (live-checks "ruled per run, not standing policy"). Unchanged: leases, never the Fold 7, synthetic data only, no secret fields, never hand-edit app state, OS input only on the PC with the maintainer's "I'm away".

## MC-10711 — 0.1.0 is the next release target; no hard deadline (2026-12-11)
Maintainer: "we are now slowly moving toward 0.1.0 release. Create roadmap and start staging the ticket accordingly. Still, there is no hard deadline but sooner the better. I'd like to fix as much of the currently open issues as possible before release." Roadmap: `Agents/Roadmap-0.1.0.md`.

## MC-10712 — 0.1.0 ships on Android and desktop (2026-12-11)
Maintainer chose "Android + desktop". Both the release-signed Android APK and the first desktop release gate 0.1.0 (#515).

## MC-10713 — The whole Utility and Hybrid epic is in 0.1.0 (2026-12-11)
Maintainer chose "Everything": #1265, #1266, #1267, #1268, #1269 and #1271 ship before release.

## MC-10714 — Deferred past 0.1.0: #410 and #1651 (2026-12-11)
Maintainer chose to defer the .rtb sync folder (#410) and the native out-of-process Lua host (#1651, with #1717). Everything else open stays in scope. #1716 continues as already started.

## MC-10715 — Performance bars stay soft for 0.1.0 (2026-12-11)
Maintainer chose soft bars (MC-7895 continues): only correctness, safety and data-integrity bars block release.

## MC-10716 — The first public release is 0.1.1 (2026-12-11)
Maintainer chose "0.1.1" for D1 of the readiness audit: every version string was already 0.1.0 and the MVP (versionCode 1000) is 0.1.0, so a 0.1.0 build would not be offered in-app to the MVP phone. Release version 0.1.1 with a versionCode above 1000 (#1830, merged #1846). The roadmap's "0.1.0" means this release.

## MC-10717 — Upstream-base suffix follows the current upstream base (2026-12-11)
Maintainer chose to refresh the displayed `-up…` suffix to the current upstream base. Applied by #1830: upstream's newest commit still carries 2026.10.295, so the suffix stays `up2026.10.295` (MC-10774).

## MC-10718 — Cargo.lock is tracked for the release (2026-12-11)
Maintainer chose to track `src-tauri/Cargo.lock` so release builds are reproducible. Done in #1846; one-time proof builds passed on Linux x86_64/aarch64, Windows x64/arm64 and Android; macOS proof builds were cancelled twice for lack of a runner and move to release time (#1855).

## MC-10719 — Standing CDP ruling is MC-10710 (2026-12-11)
Cross-reference for entries that recorded the ruling without an ID (for example the #1581 S6 entry in `Agents/mc/1581-s6.md`): the maintainer's standing CDP-on-device-sessions ruling is MC-10710.

## Lane A rulings of 2026-12-11 not folded elsewhere
- Post-0.1.1 list approved (all): TalkBack rows, rows needing a second app or cloud provider, S13-1/S13-3, S14a D5, S14b D10/D11, #262, #209, parked #206 rows (`Agents/Findings-2026-12-11-349-triage.md`).
- AppImage MIME: fix before release (#1850; merged #1856 registers the types for integrated AppImages only; first-run self-registration is an open decision).
- Desktop smoke findings ticketed: #1851 (restore keeps old assets), #1852 (botPresets slot compat), #1853 (silent cancel), #1854 (native updater traffic).
- Utility/Hybrid epic status 2026-12-11: #1265, #1267, #1268, #1269 and #1271 already have merged stages (T2 S5, T4 S5, T5 S5, T6-4, Hybrid S2); #1266's plan and S1-S4 were merged and PR #1836 closes it out. Remaining work in those tickets is stage-level, not new tickets.
