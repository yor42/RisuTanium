[REJECT]

# #2603 sizing, re-check, round 2 (desktools-sec-r2)

Snapshot: worktree desktools, HEAD 160e51bcb, untracked `Agents/stages/2603/`, `Agents/mc/desktools.md`, and the four drafts in the temp folder. Source trace only; nothing built or run.
Paths: M = `src/ts/process/mcp`, U = `src/ts/process/utility`, S = `U/schedules`.

## Summary

- F1 to F9 of round 1 are all closed against source.
- One new point blocks: stage A leaves out a settled ruling (MC-16196) whose code is Node-only today. It is a text fix in SIZING.md and issue-A.
- Three EDITORIAL points. No genuine danger or data-loss problem found.

## Round 1 findings

| Finding | State | Checked against |
|---|---|---|
| F1 files bound and Undo | closed | M/toolAuthorize.ts: auto-create branch returns before `reserveFolderCover`; M/folder/folderGrants.ts `FOLDER_AUTO_CREATE_MAX` 50, `OPEN_GRANTS_MAX` 32; M/folder/folderUndoPlan.ts caps 50 / 50 MiB / 30 days; M/folder/folderUndo.ts `capsOf` (whole journal unless shared). SIZING row and comment-2679 state both counts, the case without "Always" and the true Undo limits. "Third day" is right (60 > 50) |
| F2 programs | closed | M/stdioApproval.ts owner `ws:<id>`; S/scheduledRun.ts skips a workspace conversation (both places); S/unattendedRun.ts `workspaceId: null`; M/workspaceStdio.ts refuses a call with no bound workspace. The tick is now the yes (MC-17054); SIZING D, issue-D and the ruling agree |
| F3 log | closed | `if(!capabilityFlags(cap).prompt) return GO` has no log entry; sections 2, 3 and 4 say so |
| F4 web search | closed | `web_search_preview` in openAI/responses.ts; row, ruling and comment-2679 warn for server or search |
| F5 project files | closed | in the Files row |
| F6 toast in tray | closed | stage A row, `runNotices.ts` in its list, issue-A bullet, handoff note |
| F7 rulings | closed for what round 1 named | MC-15072, 16190, 16191, 16192, 16193, 16194, 16195 read; each says what SIZING claims. MC-13572 (12-19) is earlier than MC-16192 (12-24). See N1 for MC-16196 |
| F8 home network | closed | U/runServerTools.ts `getAllowPrivate() \|\| hasServerLanConsent`; `admitServerUrl` exempts loopback |
| F9 stage contents | closed | all listed items are in SIZING section 5; B estimate is now 450 to 800 |

No rebuttals were made in round 1's follow-up, so there is none to accept or refuse.

## Findings

### N1 SUBSTANTIVE: stage A drops the notice after a quit or crash (MC-16196)

- Class: defect (breach of a settled ruling; missing build prerequisite). Follow-up: fix-in-this-PR. Plan-level: yes (SIZING.md section 3, quit row, and section 5, stage A; issue-A.md:5 and :11).
- Contract: MC-16196: when no summary was written, the notice lists which servers and tools were called and says the results and amount sent are not known.
- Drafts: issue-A says the Node rules "apply unchanged" and cites "MC-16190 to MC-16195". SIZING lists MC-16193 and MC-16195 only. For quit/crash it asks for less: "the failure line should point to the log".
- Source: the desktop already reaches `reportRunServers` (resolveAbandonedClaims, then `outcomes`, then S/runNotices.ts `serversOf` for `interrupted`), but S/scheduleToolReport.ts `reportRunServers` returns at `if (!isNodeServer)`. So connecting the loop does not bring the notice. Traced, not run.
- How a user gets there: the app is quit, crashes or the PC shuts down while a run with a ticked server works. Occasional on a PC.
- Loss: no saved data. The user is not told which servers and tools an unattended run already called, including ones that send or delete.
- Closure: stage A and issue-A name MC-16196 and the Node-only gate in `reportRunServers`; the section 3 row no longer offers a pointer to the log in its place. Cite MC-16197 with it (every ticked server appears in the summary).

### N2 EDITORIAL: stage B makes a shipped sentence false and no draft says so

- MC-14949 made the manager state "Folder access works in chats only." (`helpChatsOnly`, src/lang/en.ts; shown in ManagerAssistantFolders.svelte).
- After stage B, desktop schedules use these folders. SIZING stage B and comment-2679 "To solve" omit the string and its 7 locales.
- Closure: one line in comment-2679.

### N3 EDITORIAL: issue-A points at the Node notification rulings

- MC-14697 sends "notify" to a browser notification on the next open page (MC-14696). The desktop "Windows notice" rests on MC-14281, and keeping a report taken while hidden on MC-14040. issue-A cites neither.
- Closure: add MC-14281 and MC-14040 to the Rulings line.

### N4 EDITORIAL: an inference is written as fact in the handoff

- STAGE_HANDOFF.md "toasts are lost" in the tray. INV-host.md line 33 marks "toast unseen" INFERRED ("likely expires unseen"), and no scheduled run was measured there.
- Closure: "are likely lost (inferred)". The stage A check on Windows covers the rest.

## Other sentences and agreement

- SIZING, handoff, MC-17050 to MC-17057 and the drafts agree on stage order, waits, line ranges, tiers and scope. SIZING's "Decisions" paragraph covers the older "if built" wording of section 4.
- MC IDs in the drafts that check out: MC-13512, 14241, 14242, 14281 (not cited, see N3), 14693, 14697, 14707, 14949, 15072, 16190 to 16195, 16896.
- issue-A, C, D: the other prerequisites are true: `seams.nodeRunner` covers tools, delivery and pause; only file changes pause (`isPausableReason`); `Agents/stages/2323/g1-r1.md` holds G1-3 and G1-4.
- "A and B add no new shape": the `external` member on a turn already exists in v0.1.5 (`scheduleIntake.ts`).

## Non-blocking improvements

- Live-State plans "#2613 and #2679" as one batch. The comment on #2679 could tell that session that its desktop schedule half now waits for STAGE_A. Benefit: avoids a stalled batch; no user cost.

## Limitations

- No runtime evidence. Tray, minimised, sleep, macOS and Linux unmeasured.
- The overlap with #2611 and #2570 was taken from the worktree list and Live-State; the schedsteps worktree's diff was not read, and no issue state was queried (no network).
- MC-2745 and MC-17057's "usual limit" read in Maintainer-Context only; the maintainer's quoted answers were not judged.
- Main has moved past 160e51bcb (records fold, #3044); it was not re-read.

## Artifacts

This file only. No repository file written.
