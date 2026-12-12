# smallfix stage handoff (2026-12-12)

Batch: #1863, #1869, #1727, #1762. MC block 11410..11419 (`Agents/mc/smallfix.md`, MC-11410..11413 used).

| Ticket | State |
|---|---|
| #1863 | Already fixed by merged PR #1873 (4d4ed59d6); closed by hand with the maintainer's OK (MC-11413). |
| #1869 | PR #1953 open: mock-openai `--drop-after-bytes` / `--fail-delay-ms`, text-free native-post `Log.i`. Gate 2 adversarial reviewer [EDITORIAL], fixed. D5's claim that the delay applies after the failure is wrong at base (`--delay-ms` already runs first); `--fail-delay-ms` still delays only the failure. Native post line not built on a device. |
| #1727 | Branch `claude/smallfix-1727`, plan `PLAN.md` (+ Revision 1 after Gate 1 [REJECT]), Gate 2 round 1 [REJECT] (retention test gap, wording), round 2 [APPROVE] (opus-reviewer). Kotlin tests run in a scratch copy: 140 tests, 1 failure (below). **Owed: device row D1 on a Note 9** (wiring `RendererStallClient`, `installStallClient`, `ExitRecorder.stall` has no JVM seam). Both phones were leased by other sessions when the PR opened. |
| #1762 | Field and recipe shipped in PR #1822; only device row D4 owed (MC-11412): one `FORCE_LEGACY_BRIDGES` cold start expecting `bm=G`, one plain start expecting `bm=L`. Reuse the #1727 debug APK and lease. Docs-only PR; close #1762 only if D4 passes. |

## Known red test, not caused by this work
`RendererLossTest.theClientDeclaresEveryOverrideOfWrysClient` expects 5 overrides and finds 6 (fails the same on base). Cause (Gate 2 verified): wry 0.57.3+ added `doUpdateVisitedHistory` in `RustWebViewClient`, which `RendererLossClient` does not forward; `WryActivity.onWebViewHistoryChanged` is an empty hook today, so no functional effect. CI runs no Gradle unit tests, so main shows no red. Not the generated file being stale (an implementer claim that Gate 2 refuted). Follow-up ticket proposed, not filed.

## Instructions for the next step
1. Take the `android-build` lease, build a debug APK of `claude/smallfix-1727`, take a `note9` lease, run D1 (CDP busy loop 20 s plus one tap; expect `k=0 n=1` then `k=1 n>=1` in `stalls.cur`; then repeat with the forced-legacy launch) through one device-runner subagent, then D4 (#1762) on the same install. Record APK commit and `git status`.
2. Fold D1 evidence into the #1727 PR, mark it ready; open the docs-only #1762 PR with the D4 result.
