# Stage handoff: rcbssize (#2794, sizing and design of the opt-in RapidCBS engine)

- Deliverable: PR from `claude/rcbssize` (Closes #2794, Refs #2725, does not close #2725). Docs only (`Agents/**`): `Agents/stages/2794/DESIGN.md` (the Gate 1-passed design, v8), `Agents/stages/2794/gate/*.md` (sizing packet, grilling list, every Gate 1 verdict, the senior-advisor escalation, both doc-verifier reports), `Agents/mc/rcbssize.md` (MC-15700..15709, MC-15780..15783) and this file. Base: origin/main 7dfc6d03f. No application code.
- Stage issues filed (project board 1): S1 #2811 parser dispatcher seam; S2 #2812 setting, persistence and backup rules; S3 #2813 pinned wasm dependency, dist integrity check, notices file, lazy loader; S4 #2814 display engine, routing tiers, kept-tag backstop, cache, breaker, differentials; S5 #2815 prompt engine, pending writes, hidden-message rules; S6 #2816 PC and Note 9 rows. Order: #2811, #2812 and #2813 in parallel, then #2814, then #2815, then #2816. Each issue carries Depends, Tier, route, critical contracts, Gate 2 reviewer and acceptance.

## Decisions (all Kind: product ruling, maintainer answers 2026-12-23)
- MC-15700 opt-in experiment wanted, off by default, JS parser default and all-or-nothing fallback, no dependency on panpka/rapidcbs#40.
- MC-15701 prompt builds and chat display (including display-mode regex `<cbs>`) use the engine; MC-15702 v3 plugin and Lua parses always JS.
- MC-15703 one checkbox in Advanced > Experimental; MC-15704 silent `.bin` leave-out, full `.rtb` carries, not in SETTINGS_FIELDS; MC-15705 64 MiB budget; MC-15706 in-memory negative cache and session breaker, silent; MC-15707 new third-party notices file, Legal.svelte untouched; MC-15708 kill rules (output difference routing cannot cover; upstream abandoned or relicensed).
- MC-15709 (text rules for render-time-assembled CBS) is superseded by MC-15780: keep the Grayhall speed-up; every date-family evaluation goes to JS at evaluation time; literal comments go to JS; render-time-assembled comments are a recorded known limitation (Tier C). MC-15782 and MC-15783 extend that limitation to values derived from such comments and to a consumed render-time date with a non-finite or out-of-range timestamp.
- MC-15781: the upstream hook request is drafted in DESIGN.md ("Upstream request draft for panpka/rapidcbs") for the maintainer or lane A to post; no session posts it; nothing depends on it.

## Gate record
- Sizing (investigator), grilling (adversarial-reviewer), designer plan v1-v8, Gate 1 by fresh opus-reviewers: r1 REJECT (F1 host strings unscanned, F2 non-string input), r2 REJECT (N1 render-time assembly via `#each`), r3 REJECT (N2 `{#` opener, N3 `#each` in host text). Three-reject escalation to senior-advisor: a static text router cannot close the class without routing Grayhall to JS; mechanism changed to three tiers (evaluation-time refusals, literal rows, recorded limitation) after maintainer ruling MC-15780; streak reset.
- Fresh Gate 1 on v5: REJECT (D-5 non-finite date timestamps; ruled MC-15783). Re-check on v6: [EDITORIAL] (E1-E4), applied in v7 and closed by doc-verifier (22 source claims verified, 0 wrong). Orchestrator source check after Gate 1 found symbol-named CBS aliases; v8 adds SYMBOL_NAMES, checked by doc-verifier (PASS); the single-colon wording note was applied as an orchestrator editorial disposition.
- Critical contracts carried into the stages: save-format (S2), security-boundary and asset-lifecycle (S3), durability-commit-order and dirty-dependencies (S5). S3 needs a senior-advisor challenge of its plan before implementation.

## Evidence and limits
- Every gate's engine probes ran on SDK 0.3.2 with synthetic hosts, no network; the probes stayed in session scratch (`%TEMP%/risu-b715/rcbssize/`), not in the repository. Fork columns in the probes were mostly reasoned from source; S4 acceptance requires executed fork columns for every probe vector.
- Not measured: the real app, renderer memory on the phone, WebView 156 phone 1, Grayhall through the real router (S4/S6 acceptance).

## Leftovers
- `update-decision-index.ps1 -Check` fails on origin/main because `Agents/mc/iriui1.md` has no heading in the expected shape (not touched here); `Agents/mc/rcbssize.md` headings match the pattern. Lane A to fix in the next fold.
- The MC-15781 upstream request awaits the maintainer.

## Next
- Lane A merges this PR (Closes #2794), then offers #2811, #2812 and #2813 as parallel candidates. Each stage session reads DESIGN.md, this file and its issue; S3 starts with a senior-advisor challenge.
