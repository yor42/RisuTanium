# Gate 1 r1 dispositions for PLAN-S3b1a.md (#2607)

Gate 1 r1 verdict: [EDITORIAL] (g1-r1.md). D-1 (`tools-marked` code) and D-2 (async `scheduleToolHost()`) accepted. These dispositions amend the plan; where they disagree with the plan, they win.

## Maintainer rulings (Agents/mc/nodes3b1a.md)

- MC-15310 (QS-1a): the switches show only when the conversation has an assistant. The plan already does this (option a).
- MC-15311 (MQ-1, include in this PR): when an item has `tools: true` and the full controls are NOT shown (a host where `scheduleToolHost()` is false, i.e. Tauri/Android/non-Node; and also a tool host whose conversation has no assistant, closing E5's no-assistant case), the card shows exactly one switch "Use tools", shown on, which can only be turned off (once off, it cannot be turned back on in that card session, except by cancelling). Saving with it off sends an authority that removes `tools` (and `onException`, matching the plan's tools-off write) and writes the arm without `auth`. Saving with it left on keeps today's behaviour (authority undefined: members untouched, arm without `auth`, as the plan's narrowing). The switch never appears for an item without `tools: true`, and the card never offers turning tools on where the full controls are hidden. Add a short note under it that says why (e.g. this device can't run tools, so the run is skipped here until tools are turned off). New en.ts keys as needed; ui-copy rules.

## Findings

- E1: accepted. Risk line becomes "skipped at every slot until tools are turned off on this device (MC-15311), the run is deleted, or it is edited on a Node page". The skip/refusal copy (`outcomeSkippedTools`, `prepareRefusedTools`) names the remedy: turn off "Use tools" for the run (no implication that any other edit helps).
- E2: accepted. T3b-1 asserts: the stored arm `isArmed` against the runner's independent hash of the stored item (readItem input through the harness, then sha256), and the page's `runArmHashOf` of the stored item equals that hash. Not against a value computed in the same call.
- E3: accepted. `cardFilesLimits` branches on `changes === 1` (two keys, singular and plural, or the in-file `limitsInForce` precedent) before the translator dispatch.
- E4: accepted. Avoid starting `cardToolsNote` with "Runs with" (adjacent line already does); name the referent of "a restore turns ... off" (the permissions/switches explicitly). Exception labels as designed: "Skip it and report" / "Skip it without reporting" / "Skip it, report and notify me". `prepareRefusedTools` must read as a different cause from `prepareRefusedGeneric`.
- E5: accepted, smallest fix: Save is disabled until `scheduleToolHost()` has answered (true or false; a throw answers false). The no-assistant case is covered by MC-15311 above.
- E6: accepted. Also touch `ScheduledRunsSection.svelte` editing state type (`:32`) and `openCard`; update hand-written `RunFields` literals in `src/lib/Utility/tests/runNowLeave.svelte.test.ts` and `src/lib/Setting/Pages/ScheduledRunsSection.svelte.test.ts` fixtures if the type needs it (prefer optional members so old literals still type); add `tools-marked` rows to `schedulePrepareRefusals.test.ts` exhaustive list and `runCopy.test.ts` group table. T3b-14 asserts the exact `authority` object including `onException`; add mutant "card always sends deny" and kill it.

## Added tests for MC-15311

- Card on a non-tool host with a `tools: true` item: one "Use tools" switch, on; no "File operations", no exception radios. Turning it off and saving sends authority removing tools; the stored item has no `tools`/`onException`, the arm has no `auth`. Leaving it on sends no authority.
- Card on a non-tool host with an item without `tools`: no switch at all.
- Card on a tool host with no assistant and a `tools: true` item: same one-switch behaviour.
- Mutants: "turn-off switch offered for tools-free item"; "turn-off switch can turn tools on"; "turn-off save keeps tools".
