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
