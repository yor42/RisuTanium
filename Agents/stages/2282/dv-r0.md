CLAIMS: 18 checked, 15 VERIFIED, 3 need correction (all minor, none changes the recommendation)

## DOCUMENTS
REPORT.md (Agents/stages/2282). SIZING.md not read in full; claims from it re-run at source. Worktree C:\Projects\RisuAI\.claude\worktrees\xcomp, HEAD 24e49c2d1. Commands: git grep, Get-Content, node closure.mjs (read-only).

## CLAIMS CHECKED (18: 15 VERIFIED, 3 need correction)
1. VERIFIED. git grep -n beginToolRound|callTool( in process/request, excluding imports and the toolLoop.ts definition (toolLoop.ts:358): anthropic 1155 / 1188; google 808,1048 / 856,1105; requests 809,1084 / 846,1142; responses 458,546 / 384. That is 7 beginToolRound and 6 callTool, with the exact line numbers in E1. toolLoop.ts has the state and gate helpers (not a loop).
2. VERIFIED. askToolApproval non-test caller is only toolAuthorize.ts:719; toolApproval.ts:124/135 routes to alertToolApproval/alertConfirm (alert store). utilityParkedQuestions.svelte.ts holds only kind 'cap' and 'delete' (:9-10).
3. VERIFIED. closure.mjs against the worktree: UC value=607 files, toolLoop value=18, toolLoop all=901. toolLoop.ts:8 is `import type {...} from './request'`.
4. VERIFIED. SCHEDULE_ACTIONS (scheduleActions.ts:33) is Object.freeze of an empty null-prototype object ("empty in the foundation"). Grep for scheduleRunner|scheduleOutbox|outbox in src and src-tauri/src finds only plugins/apiV3 (unrelated). No E1 sender found (absence within that query only).
5. VERIFIED. previewBody non-test matches: anthropic 3, google 4, requests 5, responses 1, request.ts 11, secretKey 5 = 29 in 6 files.
6. VERIFIED for leaseArgKey: 5 sites in request.ts (719, 726, 1425, 1432, 1439). The adapters' "18" matches only with a broad helper set (sendArgKey|sendKeyLine|leaseArgKey|leaseRequestKey|resolveRequestKey|slotHasKey|readKeyField) = 18; the narrower set without slotHasKey/readKeyField gives 16. The helper set behind "18" is not named in the report (see correction C2).
7. VERIFIED. toolLoop.ts:82 onStep, :87 onUserWait, :92 budget, :98 dispatchGate; :409 area `rootOf(loop).budget` (sub-task asks root). B-S1 "2 app files" is a plan estimate (one type, one site at toolAuthorize.ts:719), consistent.
8. VERIFIED. sendUtility: 45 test files plus 3 non-test = 48 in src (71 repo-wide, including non-src). 25 files under process/utility/tests match vi.mock of the request module. Also 50 files vi.mock toolApproval (verified, P8), globalApi.svelte.ts 3967 lines with globalFetch :1841, fetchNative :3100, UC 2355 lines, 208 `utilityConversation.` lines by git grep -c (see C3).
9. VERIFIED. MC-13207 (Agents/mc/bgdir.md:81-91): tool-free first, scoped read access direction, no authorization model decided, "a schedule record never carries a grant, handle or approval" is a records reading of D1 :312. MC-13281 (n1feas.md:15): "Final for tool-free". MC-13414 (sched2194.md:28): page runs when visible. MC-13146 item 1: sched2194.md:10-11 "spike is evidence only", E2 spike after E1. REPORT represents them accurately.
10. Sampled 9 further: E3 hooks (VERIFIED), E4 onUserWait observe-only at toolAuthorize.ts:710-724 (VERIFIED), E7 definitions (VERIFIED), P8 mock counts (VERIFIED 50), UC 2355 lines (VERIFIED), E10 six provider alert* sites (6 VERIFIED), E9 provider getDatabase/DBState 44 in 8 files (NOT re-verified; non-test per-file counts seen: 3,4,6,12 for the 4 adapters only), E7 "31 calls in 6 files" (see C1), SCHEDULE_ACTIONS. X1-X5 EXEC claims not re-run (UNVERIFIABLE here, Node/jsdom scratch).

## Required corrections (minor)
- C1. E7/P10 "31 globalFetch/fetchNative calls in 6 files": non-test, non-import word matches in process/request = 31 but across 8 files (anthropic 9, bodyInterceptors 1, google 4, interceptorSuppression 1, requests 6, responses 4, request.ts 9, vertexToken 2; some may be comments or type refs). The "6 files" and "providers" scope is loose; the table's 31 call sites is OVERSTATED as call sites (call-syntax `globalFetch(|fetchNative(` gives 27).
- C2. E8/P10 "18 lease-helper matches in adapters": name the helper set (needs slotHasKey/readKeyField to reach 18; the five lease/send helpers alone give 16).
- C3. E9 "229 references in UC": my git grep -c counts lines (208); 229 may be occurrences. Method differs; state counting unit. Not decision-relevant.

## Optional notes
- The 71 vs 45 sendUtility gap is only scope (repo-wide vs src); report's 45 is test files in src.
- P15 (MC-13541/13542 not in repo) not rechecked.

## OMISSIONS
None found that would change the recommendation. Absence claims (no runner/outbox/E1 sender) rest on one grep query.
