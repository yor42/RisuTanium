# Stage handoff: #2423 + #2439 (device guard follow-ups)

Branch claude/guard-fu, base 441e20a1c. One batch (MC-14550): Gate 1 (plan, three rejects, then advisor escalation and a narrowed plan), one implementation, Gate 2 [EDITORIAL] (wording fixes applied).

## Decisions
MC-14610..14615 in Agents/mc/guard-fu.md: import-bin ported in this batch, sendevent not gated, two ConfirmTap taps kept, MC-2273 narrowed (swipe/hold on non-pick locates over a picker refused), compound shell strings an accepted residual, #2423 hint leaves exit 7 and counting unchanged. Maintainer note: the Note 9s are empty playground phones; the guard is an honest-agent gate, not failproof.

## Changes
- adbg.mjs: r26 coordinate-input gate on the two Note 9 serials (plain `input` pointer commands; verbs tap/tap-home/swipe/hold on non-pick locates) while a picker is visible: 93, unreadable probe 90. file-chooser exit 7 on a /sdcard/Download read-back rejection names the app files directory.
- import-bin.ps1/lib.ps1: picker step through guard `pick --name` + `tap`.
- Tests: new test/picker-coord.test.ps1, FC-36 in file-chooser.test.ps1, six existing fakes updated, Test-Runner IB rows. Docs: live-checks.md, device-guard README, device README, BRIEF-TEMPLATE.

## Test results
All device-guard test/*.test.ps1, device-kit.accept.mjs, Test-Runner.ps1 (528 PASS), pss-sampler and meminfo-snapshot accept scripts pass. picker-coord is red on base (34 FAIL). 5 mutants killed.

## Owed (not run)
- DR-IB: import-bin on a leased Note 9 with a synthetic fixture (picker settle, duplicate dump rows, locate age).
- DR-R26: DocumentsUI adj right after the picker closes.
- #2423: push to the app files dir, then file-chooser exit 0 (and Download exit 7 with the hint).
