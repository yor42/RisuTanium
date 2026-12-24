STATUS: PLAN READY

# #2879 addendum to plan-r1.md

Read together with `plan-r1.md`. Where the two disagree, this file wins. Everything not named here stands.
Base de795f4d7, worktree undoenv. I read source only. No server, build or test was run. "Red on base" below is DESIGNED, NOT DEMONSTRATED.

## Summary
- One text changes: the approval note of a Node assistant folder, in English and 7 locales (MC-16204).
- The server prints one line with the Undo limits at every start, also when the workspace root is refused (MC-16207).
- The readme text and the release note are replaced. The plan's release note missed a part MC-16206 requires.
- No existing test pins the old note text, and none counts server lines in a way the new line breaks.
- `localeParity` would not notice a locale left on the old text, so the plan adds a small test for that.
- Both open items of the plan are closed. No open question remains.

## Requirements and scope
Added:

| Requirement | Authority |
|---|---|
| The Node assistant's note says a change can be undone while its Undo copy is kept; English and 7 locales | MC-16204 |
| One line with the limits in use at every start | MC-16207 |
| The readme says a long reply is only partly undone and the app does not say so | MC-16205 (scope cut, follow-up #2888; only the readme line is in this ticket) |
| The readme and the release note say: before raising a limit, close open tabs and stop a separately started runner | MC-16206 |

These sentences of plan-r1 no longer hold:
- Summary, "No string changes", and Scope, "any text in `src/lang`" is out of scope. The ban is lifted for `toolApprovalAssistantChangesNote` only.
- Derived, "Unset or blank ... logs nothing". Read it as: no invalid-value line. The start line is always printed.
- Section 7, "This follows MC-16153". The authority is now MC-16206.
- Risks, the bullet about the untrue approval note. MC-16204 fixes it.

## Approach

### A. The approval note (MC-16204)
New English value of `toolApprovalAssistantChangesNote` in `src/lang/en.ts`:

```
Allowed changes run without asking, up to ${limit} per reply, and each can be undone from the steps while its Undo copy is kept. Runnable files, instruction files and changes without an Undo copy still ask. "Always" lasts until you turn it off in this assistant's settings or turn off its workspace folder.
```

- Only ` while its Undo copy is kept` is added. The key, the `limit` parameter and the other sentences stay.
- Match with the delete note: it says "Undo in the steps can restore a deleted file while its copy is kept". The new clause has the same form. It says "Undo copy" because MC-16204 rules that wording and the note's next sentence already uses the term.
- `toolApprovalFileChangesNote` and `toolApprovalGrantChangesNote` hold the same old clause. They are desktop and Android texts and are not edited.
- `ToolApprovalPrompt.svelte` needs no change. The note is plain text that wraps.

The coder edits `en.ts`. The translator edits the 7 locales (MC-058). Meaning to keep:
- Each single change can be undone, but only as long as the copy of that change is still kept.
- "While" is a condition. It names no time and does not promise that the copy is kept.
- The condition belongs to undoing only. It does not limit "run without asking" or "Always".
- "Its" is the change, not the reply and not the file.

Use the wording each locale already has:

| Locale | "while its copy is kept" in the delete note | "Undo copy" in this note |
|---|---|---|
| de | `solange ihre Kopie aufbewahrt wird` | `Rückgängig-Kopie` |
| es | `mientras se conserve su copia` | `copia para deshacer` |
| ja | `コピーが保持されている間は` | `元に戻すコピー` |
| ko | `사본이 보관되어 있는 동안에는` | `실행 취소용 사본` |
| vi | `khi bản sao còn được giữ` | `bản sao hoàn tác` |
| cn | `在保留其副本期间` | `撤销副本` |
| zh-Hant | `在保留其副本期間` | `復原副本` |

These are references, not finished sentences. All eight files are CRLF.

Tests that pin the old text: none.
- `toolApprovalFileChanges.svelte.test.ts` (T3b-33) compares with `language.toolApprovalAssistantChangesNote(12)`. It is green before and after and needs no edit.
- I searched `src` and `docs` for the English clause and for the clause of each locale. Only the language files contain them.
- `localeParity.test.ts` checks only that the entry is a function with one parameter. It cannot see a stale translation.

Overlap: none. #2850 edits `en.ts` near line 4648; the note is at 4817. In each locale the two places are also 172 lines apart. No other current worktree of the five I compared (schedmcp, onbundo, cbspass, rcbsrows, sync5) touches this key.

### B. The start line (MC-16207)
Exact line with the defaults:

`[Workspace] Undo limits: 50 changes, 52428800 bytes, 30 days`

- The form is the one shown to the maintainer, with no full stop. It stays the same for the value 1 ("1 changes"), so it can be searched for.
- It prints the resolved values, the same object `/api/caps` sends.
- Code: directly after `WORKSPACE_UNDO_LIMITS` is set in `server.cjs`, one `workspaceLog` call. `resolveUndoLimits` itself still logs only invalid values, so U1 and U2 keep their "no log" checks.

When it is printed: once per process start, always, also with no variable set and also when the workspace root is refused.
- MC-16207 says "at every start".
- With a refused root the limits have no effect in that run. The line is still useful: it shows whether the variables arrived. The refusal line, which follows it, says that the workspace is missing.
- Leaving it out there would make a missing line mean two things.
- A server that stops earlier (for example at an unreadable revision log) prints nothing. A server that then fails to get its port has already printed it. Both are fine.

Order:
1. One invalid-value line per bad variable, in the order changes, bytes, days.
2. The start line.
3. `Workspace root refused ...`, if it applies.
4. `HTTP server is running.`

Lines 1 to 3 all use `workspaceLog`, so they go to stderr and keep their order. Line 4 goes to stdout. A test must not compare the order of line 4 with the others, and must wait for the start line, because it can arrive after the ready line.

Existing tests that read the server output, all checked in source:

| Test | Effect |
|---|---|
| `nodeWorkspaceRoot` | Counts only lines with `Workspace root refused`. Safe |
| `nodeRunnerSecretRefusal`, `nodeRunnerBackstop`, `assetSweepNodeChain`, `autoGcNodeChain` | Count their own marker. Safe |
| `nodeEnvSecret`, `nodeEnvSecretSubstitution`, `nodeOAuthRoundTrip`, `nodeAuthRoutes` | Check that certain texts are absent. The new line has none of them. Safe |
| `nodeErrorAnswers`, `nodeTokenLifetime` | Look for a text after a point in time. The new line does not contain `Error`. Safe |
| `nodeExportRoutes`, "within rejects a step" | Compares the output with itself, read twice within 50 ms, long after the start. Safe |
| `nodeServerFixture` | Waits for `HTTP server is running`. Safe |
| CI boot check, `docker-check.yml` | Search for their own patterns only. Safe |

So no existing test needs an edit for this line.

### C. Readme (replaces plan section 9)
`server/node/readme.md`, CRLF and ASCII only.

New bullet after `RISU_WORKSPACE_MAX_BYTES` and `RISU_WORKSPACE_MAX_FILES`:

> - `RISU_WORKSPACE_UNDO_MAX_CHANGES`, `RISU_WORKSPACE_UNDO_MAX_BYTES` and `RISU_WORKSPACE_UNDO_MAX_DAYS`: how much Undo history each assistant workspace keeps. Changes: default `50`, from 1 to 500. Bytes of Undo copies: default `52428800` (50 MiB), at least `5242880` (5 MiB). Days: default `30`, from 1 to 3650. Write digits only, without a unit. Unset or blank, the default applies. Any other value also gives the default, and a log line at start names the variable. Lowering a limit removes Undo history for good: read "Undo history" below first.

New subsection at the end of "Assistant workspaces":

> ### Undo history
>
> Before an assistant changes a file, the page saves a copy of the old content in the `save` folder, so the change can be undone. When a workspace goes over a limit, its oldest changes leave the Undo history first. The workspace files themselves are not touched. The limits count for each assistant; there is no limit for all assistants together.
>
> At every start the server logs the limits in use, for example `[Workspace] Undo limits: 50 changes, 52428800 bytes, 30 days`. After you change a limit, check this line before you open a page. If it does not show your numbers, stop the server and fix the variable first. A misspelled variable name gives no other message. Docker passes a variable on only when you give it to the container, in your compose file or with `docker run -e`.
>
> - Lowering a limit, or removing a variable that raised it, cannot be reversed. The next page that loads removes what is over the new limits, for every assistant. The next file change does the same for changes and bytes, also when a scheduled run makes it. A typo in a raised limit has the same effect, because the default then applies.
> - The limit in days is applied only when a page loads. A page that stays open keeps older changes until the next page load.
> - A page keeps the limits it loaded with, and so does the schedule runner. Before you raise a limit, close every open page of this server and stop a schedule runner you started yourself. Start them again after the server has restarted. Otherwise they can still remove changes by the old limits, for every assistant. The Docker runner restarts with its container.
> - When one reply makes more changes than the limits keep, its first changes can no longer be undone. "Undo this reply" then restores only the changes that are still kept, and the app does not say that the rest was not undone. Check the files after you undo a long reply.
> - High limits use more disk space and make file changes and the Undo list slower.

### D. Release note (replaces plan section 10)
"Self-hosted servers: you can now set how much Undo history each assistant workspace keeps, with `RISU_WORKSPACE_UNDO_MAX_CHANGES`, `RISU_WORKSPACE_UNDO_MAX_BYTES` and `RISU_WORKSPACE_UNDO_MAX_DAYS`. The defaults stay 50 changes, 50 MiB and 30 days. The server logs the limits in use at every start. Lowering a limit removes older Undo history for good. Reload open tabs after updating. Before you raise a limit, close open tabs and stop a schedule runner you started yourself. Details are in the server readme."

## Expected files (changes to the plan's list)

| File | Change |
|---|---|
| `server/node/server.cjs` | Also the start line |
| `src/lang/en.ts` | One value |
| `src/lang/cn.ts`, `de.ts`, `es.ts`, `ja.ts`, `ko.ts`, `vi.ts`, `zh-Hant.ts` | One value each, by the translator |
| `src/lang/assistantChangesNote.test.ts` | New: C1, C2 |
| `src/ts/storage/tests/nodeUndoLimits.test.ts` | Also S3 |
| `src/ts/storage/tests/nodeWorkspaceRoot.test.ts` | S2 has two assertions |

## Acceptance scenarios (added)
- A10: every start prints the limits in use exactly once, after any invalid-value line, also with a refused root.
- A11: the approval card of a Node assistant folder says the change can be undone while its Undo copy is kept, in all 8 languages. The desktop, Android and delete notes are unchanged (checked in the diff).

## Required tests (added or changed)

| Id | Scenario | Class | Base result | Fixture and assertion |
|---|---|---|---|---|
| S1 (changed) | A6, A10 | NEW | n/a | Same start as in the plan: changes `60`, bytes `10MB`, days ` 45 `. Wait for the start line. The output lines that contain `RISU_WORKSPACE_UNDO_` or `Undo limits:` equal, in order: the bytes line, then `[Workspace] Undo limits: 60 changes, 52428800 bytes, 45 days`. Caps carry the same three numbers |
| S2 (changed) | wire, A10 | NEW | n/a | In `expectRefused`: no `workspaceUndo` in caps, and the default start line exactly once |
| S3 | A10 | RR | No such line: the filtered list is empty | Real server without the variables. Wait, with a time limit that ends in the assertion. The same filter gives exactly the default start line |
| C1 | A11 | RR | The old sentence is returned | `languageEnglish.toolApprovalAssistantChangesNote(12)` equals the full new text |
| C2 | A11 | RR | The word is missing in all 7 notes | One row per locale module, imported directly as in `localeParity`. This note and `toolApprovalFileDeletesNote` both contain the locale's word for "kept": de `aufbewahrt`, es `conserve`, ja `保持されて`, ko `보관`, vi `còn được giữ`, cn `保留`, zh-Hant `保留`. The note also contains `12` |

- On the base, each C2 word is in that locale's delete note and in none of the 7 changes notes (checked by search).
- If the translator has a good reason for another word, the C2 row changes with it, and the reason goes in the PR.
- Also run all of `src/lang`, `toolApprovalFileChanges.svelte.test.ts` and the output-reading tests in section B.

## Mutants to kill (added)

| Id | Change | Must fail |
|---|---|---|
| M19 | The start line is dropped | S1, S2, S3 |
| M20 | It is printed only when the workspace engine runs | S2 |
| M21 | It is printed only when a variable is set | S3 |
| M22 | It prints the defaults instead of the resolved values | S1 |
| M23 | It is printed before the limits are checked (order swapped) | S1 |
| M24 | The English note keeps the old clause | C1 |
| M25 | One locale keeps the old clause (each in turn) | C2 |

M15 (the invalid-value line is dropped) still fails U3 and S1.

## Live checks (changes)

| Row | Change |
|---|---|
| L1 | Also: the log shows `Undo limits: 60 changes, 52428800 bytes, 30 days`. On the first approval card, read the new note in English and once in German; it wraps and nothing is cut off |
| L2 | Expect the invalid-value line, then the start line with 50 |
| L4 | Expect the start line with 20 |
| L5 | "No log line" becomes: no invalid-value line; the start line shows the defaults |
| L6 | Expect the start line with 60, then with 100 after the restart |
| L7 (new) | Start with a misspelled name, `RISU_WORKSPACE_UNDO_MAX_CHANGE=200`. Expect no invalid-value line and a start line with 50. No page is opened |

## Risks and trade-offs (added)
- A wrong name is seen only by an operator who reads the start line. MC-16207 accepts that.
- With the Docker runner, a scheduled run can change a file soon after the start, before the operator reads the log. A typo in a raised limit can then already remove copies. This follows from MC-16202 and MC-16203. The readme names it.
- The note is longer by six words. The card has no fixed height for it.

## Finding dispositions (grill-result.md)
1. Approval note: ADDRESSED, section A (MC-16204).
2. "Undo this reply": ADDRESSED in the readme; the app notice is deferred to #2888 (MC-16205).
3. Page left open across a raise: ADDRESSED, readme and release note (MC-16206).
4. Silent wrong name: ADDRESSED, section B (MC-16207).
5. Undo list length: ADDRESSED in the plan; the list follows the limit.
6. What a user sees when Undo is gone: ADDRESSED, no change.
7. Text naming 50 changes or 30 days: ADDRESSED, no change.
8. When days apply: ADDRESSED, readme.

## Premises
REOPENED in source:
- The four change and delete notes in all 8 language files, their use in `ToolApprovalPrompt.svelte`, and the parity test's rules.
- The workspace block and `startServer` in `server.cjs`; the refusal line in `workspaceState.cjs`.
- The server fixture and every test that reads `output()`.
- `folderJournalAtBoot` returns before any trim when caps have no `workspace`. So a refused root never applies the default limits to a raised history.
- `docker-compose.yml` (it passes no variable on) and the log searches in `ci.yml` and `docker-check.yml`.

INHERITED FROM plan-r1 and the grilling: everything else.

## Open items
None.
- Plan open item 1 is closed: the Undo list shows every change the limit keeps. This is derived from MC-16200.
- Plan open item 2 is closed: an open page across a raise is accepted (MC-16206).

For the Orchestrator: the translator runs after the coder's `en.ts` edit, as the only writer at that time. The new release note goes into the PR body and to lane A.
