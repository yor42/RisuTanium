[EDITORIAL]

CLAIMS: 18 checked, 16 VERIFIED, 2 need correction (both editorial: E1, E2). One closing-rule item is pending because no PR exists yet.

## Summary
F1 to F4 and the optional omission are closed, and the corrections hold against source and Maintainer-Context. The test counts match the log. Issues #2984 to #2986 and MC-16670 to MC-16672 agree with groups A, B and C. Source and log reading only; nothing was run.

## DOCUMENTS
`Agents/stages/2621/SIZING.md`, `Agents/mc/nodesize.md` (both untracked), issues #2984, #2985, #2986; base 18d2b3955. `git status` shows only these two paths. Line-ending churn: none (no tracked file modified; both new files are LF).

## Findings

E1 EDITORIAL (OVERSTATED). SIZING N4 ("No reminders in phone browsers, and none while no page is open. This is ruled behaviour") and #2986 ("Phone browsers get none ... That was the ruling of 2026-12-18") attribute the phone exclusion to the maintainer. The MC-13294 amendment says "browser notification while the tab is open and the page is secure" and does not mention phones; MC-13201 only did not choose web push. The phone exclusion comes from the #2192 design (`Agents/stages/2192/SIZING.md` S14, "mobile browsers list-only"; `PLAN.md` `canNotify()` `!isMobile`; `pageCanNotify.ts:52`). MC-16672 covers phones either way, so no decision changes.
Smallest correction: in N4, "The page-open limit is ruled behaviour; leaving phone browsers out was the #2192 design's way of applying it." In #2986, attribute only the page-open limit and the absence of web push to the rulings.

E2 EDITORIAL (INCOMPLETE). "What was not checked" says "Works" for rows 1, 2, 6, 7, 8, 11 and 12 is a source and test result, not an observed run. Row 4 is also marked "Works" (in chats) and was not observed either.
Smallest correction: add 4 to the list.

## Closure of check1
- F1 closed. N4 and group C cite the MC-13294 amendment and MC-13201, state that web push needs a new decision (now MC-16672) and that #2459 authorises nothing for reminders; MC-14858 scope is as stated ("web push for waiting Node approvals", scope cut). N3 cites the amendment; its plain-http statement matches the question context. Residue: E1.
- F2 closed ("did not account for speech servers").
- F3 closed. Row 4 cites `folderDeleteSwitch.ts:160` only; row 8 cites the module comment and `ChatUnitIndex`, both present in `memoryRecall.ts`.
- F4 closed. N2 cites MC-12892 and #2192 (both say the notification opens the conversation); "remaining stages Android only" and the Windows-only click match #2934; #2192 is in "Close by".
- Optional omissions closed. `scheduleToolReport.ts:122` posts with no click handler; the permission requirement is in N3.

## Tests run
VERIFIED against `tests.txt`: batch A 5 files/113, batch B 5/52, batch C 5/250, total 15/415, all passed, Vitest 4.1.12. All 15 test files exist. The batch A pins exist (utilityWaitingNotice "off the desktop app (Android, Node, web)"; pageCanNotify "a phone browser"; transport.redirect page branch). No batch C file sets up a Node page (the two that mock the platform set `isNodeServer: false`). Not verifiable from the log: `--maxWorkers=2` and the 4.5 GB free-commit figure.

## Issues
VERIFIED: #2984, #2985, #2986 are open and match groups A, B, C, their tiers, order and the MC entries. Code statements in them agree with the source read (`transport.ts` page branch is a direct fetch; `utilityWaitingNotice.ts` is desktop only; no click handler in `reminderTimer.ts` or `scheduleToolReport.ts`; `server/node/readme.md` has no reminder or notification text). Exception: the #2986 wording in E1. PR #2975 is open and changes `reminderTimer.ts`.

## MC entries
VERIFIED: heading shape, one `Kind: product ruling` line each, ids and issue numbers consistent with the report table. MC-16671 matches the quoted option text. MC-16672 records the non-recommended choice, and its supersession is limited to Node-server pages once #2986 is built; the report claims no more. MC-13417, MC-13418, MC-12892, MC-13850 items 2 and 5 are cited correctly. The offered option lists and answers themselves cannot be verified here.

## Closing rule (MC-14770)
Stage issues are filed. No PR exists yet for `claude/nodesize`, so the other half is pending: the PR body must list #2984, #2985, #2986 and carry `Closes #2621`.

## Optional notes
- #2985 "Order" says PR #2975 changes `reminderTimer.ts`; it also changes `scheduleToolReport.ts` and `pageCanNotify.ts`, and #2985 edits the former.
- "A voice chosen on a PC usually fails on a phone" (SIZING V2, #2984) is an inference about engine voice ids, not an observed result.
- AGENTS.md asks for `Agents/stages/<issue>/STAGE_HANDOFF.md` at a PR stage boundary; none is in `Agents/stages/2621/` yet.

## OMISSIONS
None that affects a decision or safety.
