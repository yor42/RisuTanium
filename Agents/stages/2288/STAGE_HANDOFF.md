# STAGE_HANDOFF: #2288 Manager M2 (preset connection pin, per-preset samplers)

Date 2026-12-19. Branch `claude/m2`, base origin/main 5b6ca3dbd, merged with origin/main 24e49c2d1 before the PR. Refs #2274; closes #2288 only.

## Completed
- Pin per preset: `connectionId` tri-state (`undefined` = global, `''` and other non-string values = refused pin), label, proxy request model and format, pinned connection gate in `request.ts` (two condition lines changed; bodies unchanged).
- Per-preset samplers (`ManagerPresetSamplers.svelte`, `parameterOverrides`/`thinkingOverrides`), applied after the block or global loop.
- Host-neutral resolver `resolvePresetCopy` / `requestWithPreset` in `src/ts/process/utility/utilityConversation.svelte.ts`; pure, key-free exports in `src/ts/process/utility/presetConnection.ts` (`pinOf`, `pinnedEntry`, `pinnedTargetIdentity`, `presetConnectionState`, `effectiveProxyFormat`, `PINNABLE_FORMATS`).
- MC-13480 header filter: a pinned request drops `header::` lines of the global additional parameters and of the pinned custom model's own parameters; body lines are kept.
- Delegate sink: `DelegateSink.request(rest, signal)`; the model argument is removed; `subRun.ts` no longer imports `requestChatDataMain`.
- Usage: local-only token counting for pinned requests (`usageCapture.ts`, `usageModelKey` label).
- en.ts keys and all 7 non-English locales (i18n, i18n2 reports).
- Files: see impl-report.md (CRLF kept; no Agents/** edits in the code session).

## Decisions
- Gate 1 = two opus-reviewer rounds, both [EDITORIAL] (E1-E10, R2-1..R2-4), plus a senior-advisor challenge before implementation. Advisor: KEEP targets 1-4; target 1 CHANGE (absent means `=== undefined`, not `Object.hasOwn`); target 5 CHANGE (key-free identity `pinnedTargetIdentity`, because the `ok` result carries `conn` with its key). Q1 went to the maintainer.
- MC-13480 (maintainer ruling, security; Agents/mc/m2.md): a pinned request still sends the body lines of the global additional parameters but never their `header::` lines. The same applies to a pinned custom model's own parameter lines. No stored format changes. Declined options: send none of the global lines; send all and warn; keep the model's own header lines.
- Session decision: the coder is Sonnet, not Opus as the brief asked, because workflow-control.mjs registers the implement mode only for Sonnet. Recorded here as the session decision.

## Gates
- Gate 1: two [EDITORIAL] rounds (E1-E10 in round 1 fixed in r2 plan; R2-1..R2-4 fixed in r2), plus advisor challenge. No substantive finding.
- Gate 2 round 1 [REJECT]: F1 (proxy request-model and format controls shown only in the `pinned` state, so a non-pinnable global format could not be overridden) and F2 (MC-13480 header filter had no test for the custom-model clause). Both fixed in fix1-report.md: F1 condition changed to `isProxy && selectedId !== ''`, tests T2.17f/g/h; F2 tests T2.30d/e/f plus unpinned guards.
- Gate 2 round 2 (fresh opus-reviewer, `gate2-r2.md`): [EDITORIAL]. F1, F2 verified fixed (MH2 re-killed by the reviewer); R2-1 (a format-only mismatch still says the connection does not fit the model) and R2-2 (no test of the delete-warning composition) are known limitations, listed below.
- Dispositions of round 1 [EDITORIAL] findings:
  - F3 (other-kind connection refuses as `missing`) and F4 (entry-gate refusal text has no button): accepted known limitations, leftovers. F4 is the same accepted limitation as 2274 PLAN F4 (S1, see below).
  - F5 (delete warning lists task-preset names with no outcome): implemented in fix1 (new en key `connectionsTaskPresetsEffect`, line in ConnectionsShellPage.svelte; locales added in i18n2).
  - F6 (new manager components carry no `data-part`, theme-pack coverage): leftover for a later MT follow-up. MANAGER_PART_NAMES (areaParts.ts), MANAGER_REACH and managerParts.test.ts must move together.
  - F7: test-id-to-plan-row mapping below; red-before-green is mutant-evidenced, base run not made.
- svelte-check: 0 errors, 9 warnings in untouched files (before and after the main merge).
- Targeted vitest after the main merge: 9515 passed, 16 environment failures (schemeHostCensus: ENOENT node_modules/@tailwindcss in the worktree; CI runs it). Local failures are environment, not evidence of a regression; CI is the full run.
- localeParity: 7/7 after the locale keys landed (i18n2-report.md, node vitest.mjs run).

## Site table (sites.md, non-test src; file:line as cited in sites.md at the M2 snapshot)
Classes: a = reached under pin with pinned values; b = unreachable under pin (format or model not pinnable); c = global read, result unused under pin; d = global flag applied to pinned host, host unchanged. STOP S1 = accepted known limitation (below).
| area | sites (abridged) | class |
|---|---|---|
| API key | request.ts:723 gate key; openAI/requests.ts:587-591 sendPinnedOr; anthropic.ts:91-93; google.ts:483-485 | a |
| API key | secretKey.ts:56-65 leaseRequestKey/leaseArgKey throw ConnectionPinError under pin (request.ts:684-691 refusal) | b under pin |
| URL | request.ts:722 customURL = conn.url ?? ''; openAI/requests.ts:550-552; anthropic.ts:89; google.ts:487-498 (truthiness), :511-516 default host | a (S1 at google.ts:511-516 for empty URL) |
| URL | openAI/requests.ts:564-579 autofillRequestUrl; anthropic.ts:670-690 claudeBatching; openAI/requests.ts:633-634 local network options | d |
| request model | request.ts:720 target.requestModel; openAI/requests.ts:229-232; anthropic.ts:390; google.ts:493, 512, 515 | a |
| format | request.ts:721 target.format; request.ts:787-832; presetConnection.ts:113 (PINNABLE_FORMATS gate) | a / gate |
| additional parameters | openAI/requests.ts:625, anthropic.ts:440/641, google.ts:522 under the header filter | a (filtered, MC-13480) |
| additional parameters | openAI/requests.ts:1007, openAI/responses.ts:632, request.ts (9 callers) | b |
Enumeration (non-test src): requestChatDataMain 5 raw, 0 in subRun.ts, one reference in requestWithPreset (utilityConversation.svelte.ts:1158); staticModel 1 in requestWithPreset (:1160); PresetCopy literal 1 in resolvePresetCopy (:1138-1149); registerDelegateSink 1 call without model (:1723-1737); connectionPin writers: only :1161. Text scan only; an indirect alias would not appear (noted by sites.md). COMPLETE for the stated patterns.

## Test-id to plan-row mapping (F7; "not mapped" where reports state nothing)
- T2.30, T2.30b, T2.30c: header filter at the three pinnable sites (impl-report).
- T2.30d (pinned custom model own header dropped), T2.30e (Cookie), T2.30f (Anthropic beta kept, custom beta dropped): fix1-report.md; guards for unpinned custom, Anthropic, Google pass before and after.
- T2.17f, T2.17g, T2.17h: proxy controls, F1 fix (ManagerPresetPin.svelte.test.ts).
- T2.26, T2.26b, T2.26c (usageCaptureLocalOnly.test.ts): local-only token counts; plan row mapping not stated in reports.
- T2.13 (taskPresetStore2.test.ts, written by the test-warrior after the coder left it out): codec round trip of the new and unknown keys. The page-level dirty effect is not covered (leftover).
- T2.20c, T2.20c-i (presetPinMemory.svelte.test.ts): T2.20c-i asserts the summary request runs on the pinned target; the `replaced` refusal is covered by T2.6 and T2.15e.
- T2.3b, T2.12e (presetPin.svelte.test.ts, subRun.svelte.test.ts): resolver half and delegate overrides.
- T2.1-T2.7 in presetPinRequest.test.ts are entry-gate rows; the plan's T2.1-T2.7 are sampler/pin/lifecycle rows (gate2-r1 F7). Not mapped row-by-row.
- All other labels: not mapped.
- Red-before-green: mutant-evidenced; no base checkout run. Mutants: 16 by the coder (16 killed); 18 listed by the test-warrior, run as 19 (ids 10 and 16 split; 19 killed); 6 in the round-1 remediation (MH1a/b/c, MH2, MH3, MH4; all killed). 34 ids before the remediation, 40 in all, none surviving.

## Unresolved / for later
- S1 (accepted known limitation, 2274 PLAN F4): a pinned GoogleCloud connection with an empty URL goes to Google's default host with the pinned key (google.ts:511-516; `conn.url ?? ''`). Accepted; not changed.
- F3, F4, F6: leftovers as above.
- Test gaps left after the test-warrior pass (tests-report): the T2.13 page-level dirty effect; a Google fetch-level assertion for A25; no test of the connection delete-warning composition (Gate 2 R2-2). The coder's other omissions (usageCapture local-only, Compact now refusal surface, N1 estimate closure, sub-run pin) were written by the test-warrior.
- Translation confidence (i18n, i18n2): low on ko "Verbosity" (장황도), vi "Độ chi tiết", vi/ko "Reasoning effort", es Enabled/Disabled/Off wording; ja 「」 convention in refusals.
- Copy: an en copy pass under the ui-copy skill changed 7 strings (copy-report.md). Gate 2 R2-1: a format-only mismatch still reads "does not fit this model" (known limitation; a format-specific line is the follow-up).
- Repository-wide: schemeHostCensus and vitest full run are CI-only evidence for this branch.

## Next
- Lane A merges after Gate 2 round 2 passes and CI is green.
- M4 after M3.
- For later tickets: B1b (#2283, merged) and the scheduled-run host (#2193, #2258) send on a preset only through `resolvePresetCopy` and `requestWithPreset`. `pinnedEntry` and the key-free `pinnedTargetIdentity` are pure and exported from src/ts/process/utility/presetConnection.ts for `requestTargetIdentity`. #2193 also edits request.ts near the unpinned blocks; M2 left those textually intact (only two condition lines changed).
