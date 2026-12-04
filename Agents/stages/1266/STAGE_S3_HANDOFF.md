# #1266 (T3) stage S3 handoff

Stage S3 covers the per-conversation token cap, the usage accumulator and the usage display. Branch `claude/1266-s3`, on origin/main 402c97415, PR body "Refs #1266". The plan is `PLAN.md` (v4, unchanged by S3). Earlier stages: `STAGE_S1_HANDOFF.md`, `STAGE_S2_HANDOFF.md`. Rulings: MC-7200..7208, MC-7500..7503, MC-7196 (#1265), and this stage's `Agents/mc/1266-s3.md`: MC-7610 (stage start). MC-7611..7619 are unused.

## What S3 delivers
- Usage capture (`usage/usageCapture.ts`; type fields in `process/request/request.ts`):
  - `usageSink` on the request. It is called after the ledger write: on the reported path at settle, and on the estimate path after the estimate resolves. It is never called for a failed attempt that has no report. A throwing sink changes nothing.
  - `usageProgress` reports the running reported sum of the attempt, for the in-run gate.
- New `process/utility/conversations/conversationUsage.ts` (pure):
  - Usage rows `{modelKey, i, o, cr, cw, ei, eo}`, at most 16 models plus `'*'`. Keys are cut to MODEL_KEY_MAX (256 code points).
  - `usedTokens` counts every kind.
  - Default cap 500000, and 0 means off.
  - The cap is reached at `used >= limit`, where limit = allowance ?? tokens.
  - Continue sets allowance = used + cap. An edit sets allowance = used + new; an edit to 0 is `{tokens: 0}`.
  - `usageCost` gives "$x", "at least $x" or "price unknown", never $0. It uses the now-exported `resolvePrice` of `usage/usageView.ts`.
- Carry (PLAN Carry levels / Reading tiers; Gate 2 r1 S-1):
  - Unknown members of the usage, of each row and of the cap travel back unchanged.
  - A stored usage or cap that this build cannot interpret is counted in memory only and never written over (`memoryOnly`).
- Engine (`utilityConversation.svelte.ts`):
  - Open-conversation `usage` and `cap`. New resets them, and open loads them.
  - The saved copy is written through the S2 writer `writeRecordField` (copy-on-write; a deleted id is never revived).
  - Usage gathered while unsaved is written when the conversation becomes saved (`persistGathered`).
  - A late sink after New or open-other adds to the saved copy.
  - Send step 5 is the pre-send cap gate. Stop returns `cap-stopped`: input kept, no record, no turn, no request. Continue raises the allowance and the send goes on as a new run. The capped-turn Continue meets the same gate (X10).
  - The in-run budget asks before each tool call. Continue keeps the run and never touches grants. Stop, a dismissed dialog or a throw aborts the run, so the turn is `stopped` and never `capped`. Parallel asks share one dialog.
  - `setUtilityCap` and `getUtilityUsage` serve the screen.
- Gate (X9): `ToolLoopState.budget` and `budgetGate` in `toolLoop.ts` fail closed on a throw. `callMCPTool` in `mcp.ts` asks it before `authorizeToolCall`. A stopped call reaches neither the approval nor a client. Iris and plain chat set no budget (MC-6892).
- Screen (`UtilityScreen.svelte`):
  - The cap dialog is `alertConfirm` with the run signal (Yes = Continue, No = Stop).
  - Usage line `utility-usage` ("~" when estimated; the allowance when set) and cost `utility-usage-cost`.
  - Cap field `utility-cap-input` (0 = off), disabled while read-only or running.
- Strings: 8 new `utility` keys with all 7 locales (translator). The Korean strings are provisional and listed in the PR body.

## Gates and tests
- Gate 1: v4 accepted at the plan stage. S3 did not revise the plan; the coder brief is `%TEMP%/risu-b715/1266s3/coder-brief.md`.
- Gate 2:
  - Round 1, opus-reviewer: [REJECT]. S-1 (carry; the brief had waived it), S-2 (modelKey cut) and S-3 (a non-detecting test) were SUBSTANTIVE; E-1..E-5 were EDITORIAL.
  - Round 2, a fresh opus-reviewer: [EDITORIAL]. Every round 1 item was resolved; E-6..E-10 were EDITORIAL.
  - E-6, E-7, E-8 and E-10 were applied afterwards: behaviour-equivalent hardening plus tests, each proved by a reverting mutant. The orchestrator read the diff.
  - Reject streak: 1.
  - Reports: `%TEMP%/risu-b715/1266s3/gate2-opus-r1.md`, `gate2-opus-r2.md`, `remediate-r1-result.md`, `editorial-result.md`.
- Tests:
  - New: `conversationUsage.test.ts`, `tokenCap.svelte.test.ts`, `usageSink.test.ts`, `budgetGate.test.ts`, `UtilityScreen.cap.svelte.test.ts`.
  - Changed: `UtilityScreen.valueNames.svelte.test.ts` (the new cap control).
  - T16 is a reproducer: the reviewer ran it against the base files, and 4 tests fail by assertion.
- Mutants: the plan's S3 list was killed (coder report), plus the reviewers' M5, M8, N5 and N14 and the remediation's M1-M6.
- Verification on the final tree:
  - svelte-check: 0 errors, 5 pre-existing warnings.
  - Source-scan tests: 174 files, 5971 passed, 3 skipped.
  - Utility, usage, mcp, lang and lib/Utility suites: green.
  - Load timeouts in `frozenReplyFlags`, `utilityOverrides` and `toolPermission` appear only in big parallel runs; each passes alone.

## Known limitations (also in the PR body)
- E-4: a pre-send Continue raises the allowance before step 6. A step-6 refusal then leaves the raised allowance with nothing sent.
- E-5: no direct test drives the capped-turn Continue over the cap. It meets the gate by construction.
- E-9: a known member of the wrong type (for example a string count) is normalised rather than carried. This is the field-level carry rule.
- The usage line updates when an attempt settles, not while a reply is in flight.
- E6 (plan): estimates use the global tokenizer (`db.aiModel`), not the preset's model.
- The in-run gate covers tool rounds only. A reply with no tool call is gated before the send.
- A provider that reports no usage counts 0 in-run until its estimate arrives after settle.
- MC-7196 is read as #1265's grants: the token allowance persists across runs, as the plan's `cap.allowance` and T27 require.
- `readCapField` in `conversationModel.ts` is now unused outside tests and was kept.

## Device rows (MC-2713, from the actual diff)
- APK: a release-kind test build of acad062ac (signed SHA-256 DA9AC086788ED84279D0E8E69ECE66EC19813DC43A24CE24835E77DCEFB6AAF4, test key 69c387cd…29aaf). Phone 2, lease released clean.
  - Run folder: `%TEMP%/risu-b715/1266s3/dev` (`s3-d1-result.md`, screenshots in `shots/`).
  - The mock was a local OpenAI-compatible endpoint, with Wi-Fi off.
- D8: PASS.
  - At 411 and 360 px the usage line reads "16 / 500,000 tokens" and the cost reads "price unknown" (a custom model with no price). The cap field shows 500000.
  - No element is clipped at 360 px.
  - Setting the cap to 10 through the field gives "16 / 26 tokens" (allowance = used + new).
- D4: PASS.
  - With the cap reached, the send asks before any request.
  - With the dialog open: Home, 15 s, then bringing the app back shows the same dialog. No turn was added and no request was sent.
  - No restores the typed text with no request. Yes sends, and the limit becomes used + cap (35 + 10 = 45).
  - A send below the limit ("hello two", 16 < 26) correctly asked nothing.
  - Runner deviations (recorded in the result):
    - the mock was started with Start-Process (one argument string);
    - one screenshot name was overwritten by a retake;
    - the first connection URL needed recreating;
    - the profile held S2 data, left untouched.
- D6 steps 4-7 stay owed. The guard has no `pick` extension for the save-picker filename field.
- D1-D3, D5, D7, D9 and D10 are not touched by S3 and stay owed for the ticket.

## Next stage
S4 adds compaction (`conversations/compaction.ts`, `utilityPrompt.ts`, `utilityConversation.svelte.ts`, UtilityScreen, lang x8, a golden-prompt test). It edits `sendUtility` too, so it starts only after S3 merges and after the maintainer is asked (MC-3621/3622). S4 reads PLAN.md, this file and the S1/S2 handoffs. Compaction's summary request must pass `usageSink` (it is the conversation's own model, MC-7202) so its tokens count toward the cap. Scratch: `%TEMP%/risu-b715/1266s3/` (the reviewer scratch trees under `g2scratch` and `g2r2scratch` may hold node_modules junctions: remove the junction alone, then the directory).
