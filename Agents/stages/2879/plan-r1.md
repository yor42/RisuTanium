STATUS: PLAN READY

# #2879 plan: Undo limits a Node server operator can set

Base de795f4d7, worktree undoenv. F/ = `src/ts/process/mcp/folder/`. I read and traced source and ran one pure timing script (`caps-timing.mjs`, this folder). No server, build or test was run. Every "red on base" below is DESIGNED, NOT DEMONSTRATED.

## Summary
- The server reads three environment variables, checks them at start, and sends the resulting limits in `/api/caps` as `workspaceUndo`.
- The page passes those limits to the existing selectors. The selection rules do not change; only the numbers do.
- A page that cannot tell the limits removes no Undo copy. A server that sends no `workspaceUndo` at all is an older one, so the fixed 50 / 50 MiB / 30 days apply.
- Desktop and Android never ask and keep the fixed limits.
- The sizing missed one thing: the Undo list shows at most 50 changes. Without a fix, a limit of 200 would keep copies the list never offers. The plan makes the list follow the limit.
- Two existing tests compare the caps answer exactly and must be updated.
- No file on the do-not-edit list is touched. No string changes. No blocking maintainer question.

## Requirements and scope
In scope:

| Requirement | Authority |
|---|---|
| Changes, bytes and days are each settable | MC-16200 |
| 1 to 500 changes; at least 5 MiB; 1 to 3650 days | MC-16201 |
| An invalid value uses that limit's default, and the log names the variable at start | MC-16202 |
| A lowered limit removes the oldest copies of every assistant | MC-16203 |
| Defaults 50 changes, 50 MiB, 30 days, per assistant; no total limit | MC-16150, MC-16151 |
| Desktop and Android limits stay | MC-16200 |

Derived, not ruled:
- Unset or blank is not invalid and logs nothing.
- The Undo list shows every change the limit keeps. This holds today because both numbers are 50. MC-16200 exists so that older changes can be undone, and the Undo button of a single change is offered only from this list.

Out of scope: a settings screen, a total limit, the 5 MiB size limit of one copy, the one-hour sweep of stray copies, the per-reply change limit, any text in `src/lang`.

## Approach and stages
One stage, one PR.

### 1. Server: `server/node/undoLimits.cjs` (new)
`resolveUndoLimits(env, log)` returns `{ changes, bytes, days }`. It also exports the rule table `UNDO_LIMIT_RULES`, so a test can compare it with the page's constants.

| Variable | Field | Range | Default |
|---|---|---|---|
| `RISU_WORKSPACE_UNDO_MAX_CHANGES` | `changes` | 1 to 500 | 50 |
| `RISU_WORKSPACE_UNDO_MAX_BYTES` | `bytes` | 5242880 to 9007199254740991 | 52428800 |
| `RISU_WORKSPACE_UNDO_MAX_DAYS` | `days` | 1 to 3650 | 30 |

Parser rules, per variable and independent of the other two:
- Trim the value. Unset or empty after trimming: the default, no log line.
- Accepted: ASCII digits only (`/^\d+$/`), then `Number(...)`, then the range check. Leading zeros are fine (`0050` is 50).
- Everything else is invalid: `0`, `-1`, `+5`, `1.5`, `1e2`, `0x10`, `1,000`, `50 MiB`, `2OO`, and a value with quote marks left in it.
- The byte maximum is the largest whole number JavaScript holds exactly. It is not a product limit.

Log line for an invalid value, once per variable at start:

`[Workspace] RISU_WORKSPACE_UNDO_MAX_CHANGES is not a whole number from 1 to 500. Using the default, 50.`

The same form serves all three with their own range and default. The value itself is not printed, so a secret pasted into the wrong variable does not reach the log.

`positiveIntegerFromEnv` is not reused: it ignores a bad value silently and accepts `1e2` and `0x10`.

### 2. Server: `server/node/server.cjs`
- Require the module. After `workspaceLog` is defined, add `const WORKSPACE_UNDO_LIMITS = resolveUndoLimits(process.env, workspaceLog)`. It runs even when the workspace root is refused, so a typo is always logged.
- In `GET /api/caps`, change the workspace part to `workspaceEngine ? { workspace: 1, workspaceUndo: WORKSPACE_UNDO_LIMITS } : {}`. Default values are sent too.

Wire shape: `"workspaceUndo": { "changes": 50, "bytes": 52428800, "days": 30 }`

### 3. Page: `src/ts/storage/nodeStorage.ts`
- `export type NodeUndoLimits = { readonly changes: number, readonly bytes: number, readonly days: number }`
- New field on `NodeCaps`: `readonly workspaceUndo: NodeUndoLimits | 'default' | null`
- `NO_CAPS` gets `workspaceUndo: null`.
- Private `parseWorkspaceUndo(value: unknown): NodeUndoLimits | 'default' | null`

| `/api/caps` answer | `workspaceUndo` | Effect |
|---|---|---|
| Read failed, refused, or not an object | `null` | Nothing is evicted or trimmed |
| Usable, field missing | `'default'` | 50 / 50 MiB / 30 days |
| All three are safe integers of at least 1 | the three numbers | Those limits |
| Field present, but a number is missing or any is malformed | `null` | Nothing is evicted or trimmed |
| Extra unknown keys inside the field | ignored | The three numbers apply |

- Missing means default because a server without the field cannot have other limits. It also keeps the many existing test stubs of the form `{ workspace: 1, now }` valid.
- A partial answer means unknown because only a server that has the setting sends the field. The missing number could be a raised one, and guessing 50 could delete copies.
- The page does not repeat the ranges. The server owns them, and a second copy could disagree later.

### 4. Pure selectors: `F/folderUndoPlan.ts`
- `export type FolderUndoLimits = { entries: number, bytes: number, days: number }`
- `selectCaps(index, protectedIds, limits: FolderUndoLimits = FOLDER_UNDO_CAPS): string[]`
- `selectWorkspaceCaps(index, protectedIds, limits: FolderUndoLimits = FOLDER_UNDO_CAPS): string[]`, which passes `limits` to `selectCaps` for each group
- `selectTrim(index, now, protectedIds, limits: FolderUndoLimits = FOLDER_UNDO_CAPS): string[]`
- `selectSweep` is unchanged; `sweepMs` is not settable.
- Comments: `FOLDER_UNDO_CAPS` holds the fixed limits, and the defaults of a Node server. `selectTrim` no longer says "30-day".

The default parameter keeps the existing desktop guards unedited. Its risk is a caller that forgets the argument; M1 to M4 cover that.

### 5. Journal: `F/folderUndo.ts`
- New private `undoLimitsOf(store: ByteStore): Promise<FolderUndoLimits | null>`:
  - not a shared journal: `FOLDER_UNDO_CAPS`, without calling `nodeCaps`
  - shared: `(await nodeCaps()).workspaceUndo`; `'default'` becomes `FOLDER_UNDO_CAPS`, the numbers are mapped (`changes` to `entries`), `null` stays `null`
- `capsOf(store, index, guard, limits)` passes the limits on.
- `capsLink`: read the limits after `getAppStore()`. When `null`, return with no read and no write. The selection stays inside `retryOnConflict`, and `protectedNow()` is still read inside the attempt.
- `folderJournalAtBoot`: read the limits before the first link. When `null`, skip the trim and the caps but still return `true`, so the sweep and the pending resolution run. The sweep only removes copies no entry names, so it does not depend on the limits.
- `listFolderUndo(ws, canon, limit?: number)`: without `limit`, use `(await undoLimitsOf(store))?.entries ?? FOLDER_UNDO_CAPS.entries`, inside the existing `try`. Its three callers pass no limit, so none of them changes. `listGrantFolderUndo` is desktop only and stays at 50.

### 6. Can a page with a failed caps read reach `capsLink`?
Not in normal use. `nodeCaps` keeps one answer for the page's life, and `getFolderConsent` needs `workspace` from that same answer. With a failed read the assistant has no folder, so there is no write and no undo, and the boot does no work. The `null` branch is still needed because the function must answer something, and any other answer deletes. Weighed against MC-8040: it restricts nothing the user or the operator can do.

### 7. Pages opened before a change
A page, and the runner page of a separately started supervisor, keeps the limits it loaded with. After a raise it can still trim to the old limit until it is reloaded. This follows MC-16153, which accepted the same effect for an old tab after an update. The readme says how to avoid it.

Considered and not chosen: ask the server for the limits again before each removal. At a full limit every change removes something, so this adds a request inside the journal queue to every change, for a case that exists only between a server restart and a reload.

### 8. Cost
Measured with the copied `selectCaps` on this PC (Node, synthetic entries of 558 bytes):

| Case | Time |
|---|---|
| One assistant, 500 to 1 | 24 ms |
| Ten assistants, 500 to 1 | 216 ms |
| 100 assistants, 500 to 1 | 2.3 s, once, in one block |
| 100 assistants, one change over 500 each | 38 ms |

- No change to `selectCaps` is needed. A normal lowering costs milliseconds. The 2.3 s case needs 100 full assistants and happens once.
- Removing the copies takes longer than selecting them: `deleteBlobs` sends one request per copy, in order, inside the journal queue. A file change on that page waits for it. At an assumed 5 ms per request, 750 copies take about 4 s and 49,900 about 4 minutes (estimates).
- The index is written before any copy is removed. If the page closes midway, the leftover copies are stray and a later page load sweeps them.
- Index size at 500 x 100 entries: about 28 MB from the measured entry size, under the 100 MiB body limit. The limit would need an average of about 2,100 bytes per entry. Then an append fails and a change that promised an Undo copy is refused, as any failed append is today.
- `listFolderUndo` reads each listed copy once per page life to check it. That is bounded by the byte limit, so only a raised byte limit makes it heavier than today.

### 9. Readme text (`server/node/readme.md`)
New bullet after `RISU_WORKSPACE_MAX_BYTES` and `RISU_WORKSPACE_MAX_FILES`:

> - `RISU_WORKSPACE_UNDO_MAX_CHANGES`, `RISU_WORKSPACE_UNDO_MAX_BYTES` and `RISU_WORKSPACE_UNDO_MAX_DAYS`: how much Undo history each assistant workspace keeps. Changes: default `50`, from 1 to 500. Bytes of Undo copies: default `52428800` (50 MiB), at least `5242880` (5 MiB). Days: default `30`, from 1 to 3650. Write digits only, without a unit. Unset or blank, the default applies. Any other value also gives the default, and a log line at start names the variable. Lowering a limit removes Undo history for good: read "Undo history" below first.

New subsection at the end of "Assistant workspaces":

> ### Undo history
>
> Before an assistant changes a file, the page saves a copy of the old content in the `save` folder, so the change can be undone. When a workspace goes over a limit, its oldest changes leave the Undo history first. The workspace files themselves are not touched. The limits count for each assistant; there is no limit for all assistants together.
>
> - Lowering a limit, or removing a variable that raised it, cannot be reversed. The next page that loads removes what is over the new limits, for every assistant. A typo in a raised limit does the same, because the default then applies. After a change, check the server's log before you open a page.
> - A page keeps the limits it loaded with, and so does the schedule runner. Before you raise a limit, close every open page of this server and stop a schedule runner you started yourself. Start them again after the server has restarted. Otherwise they can still remove changes by the old limits. The Docker runner restarts with its container.
> - When one reply makes more changes than the limit, only its newest changes can be undone.
> - High limits use more disk space and make file changes and the Undo list slower.

### 10. Release note (PR body)
"Self-hosted servers: you can now set how much Undo history each assistant workspace keeps, with `RISU_WORKSPACE_UNDO_MAX_CHANGES`, `RISU_WORKSPACE_UNDO_MAX_BYTES` and `RISU_WORKSPACE_UNDO_MAX_DAYS`. The defaults stay 50 changes, 50 MiB and 30 days. Lowering a limit removes older Undo history for good. Reload open tabs after updating or changing a limit. Details are in the server readme."

## Expected files

| File | Change |
|---|---|
| `server/node/undoLimits.cjs` | New |
| `server/node/server.cjs` | One require, one constant, the caps field |
| `server/node/readme.md` | The text above |
| `src/ts/storage/nodeStorage.ts` | Type, field, parser |
| `F/folderUndoPlan.ts` | Type, three parameters, comments |
| `F/folderUndo.ts` | Helper, two links, list default, comments |
| `src/ts/storage/tests/nodeUndoLimits.test.ts` | New: U1 to U4, S1 |
| `src/ts/storage/tests/nodeCaps.test.ts` | N1, N2; the exact `toEqual` of a failed read gains `workspaceUndo: null` |
| `src/ts/storage/tests/nodeGuardedRoutes.test.ts` | The exact `toEqual` of `/api/caps` gains the default `workspaceUndo` |
| `src/ts/storage/tests/nodeWorkspaceRoot.test.ts` | S2: one assertion |
| `F/tests/folderUndoPlan.test.ts` | P1 to P3 |
| `F/tests/folderUndoShared.test.ts` | T1 to T9 |
| `F/tests/folderJournalBootNode.test.ts` | G1 |
| `Agents/mc/undoenv.md`, `Agents/stages/2879/STAGE_HANDOFF.md` | Records |

The five existing source and readme files are CRLF. Keep that, and write the new `.cjs` as CRLF like its neighbours. The Dockerfile copies the whole `server` folder, so it needs no edit.

## Invariants and compatibility
- I1: a page that does not know the operator's limits removes no entry and no copy because of a limit.
- I2: a store without conditional writes uses exactly `FOLDER_UNDO_CAPS` and never reads `/api/caps` for it.
- I3: with no variable set, every selection equals today's.
- I4: protected, pending, undo-entry and mark rules, the grouping by `ws`, and "index first, then copies" are unchanged.
- I5: an unreadable or newer index is never written (MC-350).
- I6: one bad variable never changes the other two limits.
- The index format, `.bin` and `.rtb` are untouched. Older pages ignore the new caps field.
- Going back to an older build trims to 50 / 50 MiB / 30 days, as MC-16153 already accepts for an old tab.

## Acceptance scenarios
- A1: with 60 changes set, the 61st change removes one entry, not eleven.
- A2: with raised limits, a page load removes nothing that is inside them.
- A3: with 20 changes set, one page load, or one file change by any assistant, brings every assistant to its newest 20.
- A4: the day limit follows the setting in both directions.
- A5: the byte limit follows the setting.
- A6: a typo gives the default for that limit only, and one log line names the variable.
- A7: an unknown or partial answer removes nothing; a missing field gives the defaults.
- A8: with 60 set and 60 kept, the Undo list shows 60.
- A9: desktop and Android stay at 50 / 50 MiB / 30 days.

Precision on A3 and A4: the day limit is applied only at page load, because `selectTrim` runs only there. This is how it works today, and MC-16203 keeps that.

## Required tests
RR = regression reproducer, red on de795f4d7 through its own assertion. CG = compatibility guard, green before and after. NEW = new-rule test; the module or field does not exist on the base, so its proof is the mutant.

Fixture for T rows: the real server of `folderUndoShared.test.ts`. `fixture.restart({ env })` sets the variables and keeps the port and login. Restore with `restart({ env: {} })` afterwards, also when a row fails. Use the existing `planted`, `withCopy`, `plantEntries` and `plantOrphan` helpers, with `at` near server time.

| Id | Scenario | Class | Base result | Fixture and assertion |
|---|---|---|---|---|
| U1 | A6 | NEW | n/a | Accepted: `1`, `500`, ` 200 `, `0050`; bytes `5242880`, `9007199254740991`; days `1`, `3650`. No log |
| U2 | A6 | NEW | n/a | Unset, empty, spaces: the defaults, no log |
| U3 | A6, I6 | NEW | n/a | Every invalid form in section 1, plus `501`, `5242879`, `9007199254740992`, `3651`. The exact log line, once. The other two limits keep their valid non-default values |
| U4 | I3 | NEW | n/a | Server defaults equal `FOLDER_UNDO_CAPS`; the byte minimum equals `FOLDER_UNDO_BLOB_MAX` |
| S1 | A6 | NEW | n/a | Real server with changes `60`, bytes `10MB`, days ` 45 `. Caps carry 60, 52428800, 45. `output()` names only the bytes variable, once |
| S2 | wire | NEW | n/a | The refused-root row also has no `workspaceUndo` |
| N1 | A7 | NEW | n/a | Valid; missing; extra key; and malformed: `null`, `[]`, `'x'`, `{}`, one number missing, `'200'`, `0`, `-1`, `1.5`, `1e20` |
| N2 | A7 | NEW | n/a | Failed read, 401 and a non-object body give `null` |
| P1 | A1, A5 | NEW | n/a | `selectCaps` with small and with raised `entries` and `bytes`, each limit alone being the cause |
| P2 | A3 | NEW | n/a | `selectWorkspaceCaps` with limit 2 on two interleaved groups |
| P3 | A4 | NEW | n/a | `selectTrim` with 10 and with 60 days, on either side of the edge |
| T1 | A1 | RR | 50 entries remain, not 60 | Changes 60. Plant 60 done entries of one workspace, the two oldest with copies, then one real write. 60 remain; only the oldest is gone, with its copy |
| T2 | A2 | RR | 10 entries are evicted | Changes 60. Plant 60 and an old orphan. Boot. Index bytes identical, orphan swept (shows the boot ran) |
| T3 | A3 | RR | Nothing is evicted | Changes 20. X has 30, Y has 25. Boot. Each keeps its newest 20; an evicted copy is gone and a kept one stays |
| T4 | A3 | RR | Nothing is evicted | Same planting, but one real write in X instead of a boot. Y is at 20 too |
| T5 | A4 | RR | Row 60: the 40-day entry is removed. Row 10: the 20-day entry stays | Days 60: 40 days old stays, 61 goes. Days 10: 20 days old goes, 9 stays. Boot |
| T6 | A5 | RR | Both entries stay | Bytes 5242880. Two entries of 3 MiB (`size` only, small real copies). Boot. The older goes |
| T7 | A7 | RR | Entries are evicted | The page's caps source fails. Plant 52, one real write: all 53 stay. Second row: caps `{ workspace: 1, workspaceUndo: { changes: 200 } }`, 52 entries, one of them 40 days old. Boot: the index is unchanged and the orphan is swept |
| T8 | A7 | CG | Green | Caps `{ workspace: 1, now }` without the field. Plant 52. Boot. 50 stay |
| T9 | A8 | RR | 50 items | Changes 60, Node page, switch on as in W2-T10. Plant 60 done entries with the real `folderRootKey`. `listFolderUndo` returns 60 |
| G1 | A9 | CG | Green | Memory store, `desktop: () => true`, caps source is a spy that answers 200 changes and 365 days. 51 fresh entries and one 31 days old. Boot leaves 50 and the spy is not called |

T7's first row sets up a state normal use does not reach (section 6). It calls `journaledWrite` directly and tests the rule, not a reported fault.

Must stay green unedited: `folderUndoJournal` "the caps (J2)", all existing selector rows in `folderUndoPlan`, "caps per workspace on the shared journal", W2-T21 to W2-T22, and the desktop row in `folderJournalBootNode`. Also run `pnpm check`.

## Mutants to kill

| Id | Change | Must fail |
|---|---|---|
| M1 | `capsLink` does not pass the limits | T1, T4 |
| M2 | The boot link does not pass the limits to the caps | T2, T3 |
| M3 | The boot link does not pass the limits to `selectTrim` | T5 |
| M4 | `selectWorkspaceCaps` does not forward the limits | P2, T1 |
| M5 | `selectCaps` compares bytes with the fixed limit | P1, T6 |
| M6 | `undoLimitsOf` turns `null` into the fixed limits | T7 |
| M7 | The page fills a missing number with its default | N1, T7 row 2 |
| M8 | A missing field gives `null` | N1, T8 |
| M9 | `undoLimitsOf` reads `nodeCaps` on every store | G1, J2 |
| M10 | The boot returns early on `null` and skips the sweep | T7 row 2 |
| M11 | The parser uses `Number(value)` without the digit check | U3 |
| M12 | A bound is off by one (each bound in turn) | U1, U3 |
| M13 | One invalid variable resets all three | U3 |
| M14 | Blank counts as invalid | U2 |
| M15 | The log line is dropped | U3, S1 |
| M16 | `listFolderUndo` keeps the fixed 50 | T9 |
| M17 | `workspaceUndo` is sent without a workspace engine | S2 |
| M18 | A server default differs from the page's | U4 |

## Live checks
Scratch folder as the server's working directory (it reads `dist` and `save` there), free port, `HOST=127.0.0.1`, two synthetic assistants, a local mock model that returns folder tool calls. No runner, no Docker. Stop only that server.

| Row | Steps | Expect |
|---|---|---|
| L1 | Changes `60`. Assistant A makes 55 changes, B makes 30 | A's Undo list shows 55, and undoing the oldest works |
| L2 | Keep a copy of `save`. Restart with `2OO` and read the log before opening a page | The exact log line; `/api/caps` says 50 |
| L3 | Load a page | A lists 50, B lists 30 |
| L4 | On the kept copy, changes `20`, load one page | A and B each list 20; workspace files are unchanged by hash; undoing the newest works |
| L5 | On the kept copy, no variable, load one page (control) | A lists 50, B 30, no log line |
| L6 | Page open at `60` with 60 changes. Restart at `100`, one change on the open page, then reload and one more change | 60 after the first, 61 after the second. This checks the readme's warning |

Not covered live: the day limit (T5 covers it), a paired runner, 100 full assistants.

## Risks and trade-offs
- Deletion cannot be reversed. A typo in a raised limit removes copies beyond the default at the next page load. MC-16202 accepts this; the log line and the readme are the warnings.
- A page left open across a raise trims to its old limit (section 7).
- A changes limit below the per-reply change limit (1 to 50, default 20) makes the approval note "each can be undone from the steps" untrue for a long reply. The strings are closed to this ticket, and the readme names the effect.
- A list of 500 rows is long and is drawn in full. MC-16201 set that maximum.
- Lowering many full assistants makes the first page wait before its next file change (section 8).
- Review route: `opus-reviewer`, because the change decides which persisted copies are deleted.

## Premises
REOPENED in source:
- The three selectors, `capsOf`, `capsLink`, the boot link, `deleteBlobs` and `sharedJournal`.
- `nodeCaps` memoizes a failed read. The consent chain from `getFolderConsent` to `nodeCaps`.
- The `/api/caps` body, `positiveIntegerFromEnv`, the workspace log and start order.
- `listFolderUndo` and its three callers.
- `ManagerAssistantFolders.svelte` uses the fixed 50 for desktop grants only.
- The 100 MiB body limit and the storage limiter (20,000 requests per minute).
- `runnerContainer.cjs` passes the environment to both processes.
- The exact-equality caps tests and the fixture's `restart({ env })`.

INHERITED FROM SIZING: at most 100 assistants; no Node text names a number (I only searched `en.ts` for "30 days", "50 changes" and "Undo cop").

Corrections to the sizing:
- It does not mention the list's own limit of 50.
- "At the next page load or file change" holds for changes and bytes. Days apply at page load only.
- The slow part of a large lowering is the one-by-one removal, not `selectCaps`.

## Open items
No question blocks the work. The plan already follows the recommended option of both. No new MC entry is proposed.
1. Undo list length when the limit is raised. Recommended: show every kept change. Alternative: keep the newest 50 in the list; then older changes can be undone only from their reply in the chat.
2. A page left open across a raise. Recommended: accept it and warn in the readme, like MC-16153. Alternative: ask the server again before each removal, at the cost in section 7.

For the Orchestrator: carry the release note into the PR body and to lane A.
