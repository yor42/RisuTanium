STATUS: PLAN READY

# #2879 revision r2

Precedence: this file, then `addendum.md`, then `plan-r1.md`. Only changes are described, except in sections "Readme", "Expected files", "Required tests" and "Mutants to kill": those are complete and replace the earlier versions.
Base de795f4d7, worktree undoenv. F/ = `src/ts/process/mcp/folder/`. I read source and ran one pure Node script (`r2-probe.mjs`, this folder). No server, build or repository test was run. Every "red on base" is DESIGNED, NOT DEMONSTRATED.

## Summary
- F1: a byte limit written as digits, 5242880 or more, is always accepted. Above 9007199254740991 the server uses 9007199254740991, which no Undo history can reach.
- F2: `nodeListPrefix.test.ts` is added. My own search finds exactly three comparisons that the change breaks, and no fourth.
- F3: the readme now says that the schedule runner's own page never applies the limit in days.
- F4: the cost statement is corrected: the first Undo list on a page can make up to one request per listed change.
- Both advisory items are adopted. `src/ts/bootstrap.ts` joins the files, for one comment.
- No product question is open.

## Requirements and scope
Unchanged, with one correction: MC-16201 says bytes have no upper limit, so the plan no longer has one. Out of scope stays as it was.

## Approach and stages (changes)

### 1. Parser rule (replaces the rule and the log line in plan section 1)

| Variable | Field | Lowest | Highest | Above the highest | Default |
|---|---|---|---|---|---|
| `RISU_WORKSPACE_UNDO_MAX_CHANGES` | `changes` | 1 | 500 | invalid | 50 |
| `RISU_WORKSPACE_UNDO_MAX_BYTES` | `bytes` | 5242880 | none | accepted, used as 9007199254740991 | 52428800 |
| `RISU_WORKSPACE_UNDO_MAX_DAYS` | `days` | 1 | 3650 | invalid | 30 |

In `UNDO_LIMIT_RULES` the bytes rule has `max: null`. Steps for each variable, independent of the other two:
1. Trim. Unset or empty: the default, no log line.
2. Not `/^\d+$/`: invalid.
3. `n = Number(text)`. Invalid if `n` is below the lowest value, or if the rule has a highest value and `n` is above it.
4. Otherwise the limit is `Math.min(n, Number.MAX_SAFE_INTEGER)`, with no log line.

Invalid means: the default for that limit and one log line.

A long digit string is safe:
- `Number` of a very long digit string is `Infinity`. For bytes, step 4 turns it into 9007199254740991. For changes and days, step 3 refuses it.
- So `resolveUndoLimits` never returns `Infinity`, `NaN` or an unsafe integer.
- 9007199254740991 survives JSON exactly, and the page's safe-integer check accepts it.
- Without the cap, `Infinity` would be sent as `null`, and 9007199254740992 would fail the page's check. The page would then treat all three limits as unknown. The probe shows both.
- Changes and days still apply when bytes are capped.

### 2. Log lines (exact)

| Case | Line |
|---|---|
| Changes invalid | `[Workspace] RISU_WORKSPACE_UNDO_MAX_CHANGES is not a whole number from 1 to 500. Using the default, 50.` |
| Bytes invalid | `[Workspace] RISU_WORKSPACE_UNDO_MAX_BYTES is not a whole number of at least 5242880. Using the default, 52428800.` |
| Days invalid | `[Workspace] RISU_WORKSPACE_UNDO_MAX_DAYS is not a whole number from 1 to 3650. Using the default, 30.` |
| Start line, defaults | `[Workspace] Undo limits: 50 changes, 52428800 bytes, 30 days` |
| Start line, only bytes set, to sixteen nines | `[Workspace] Undo limits: 50 changes, 9007199254740991 bytes, 30 days` |

The start line prints the limit in use, not the text the operator wrote. A capped value gets no extra line, because it is not invalid. The readme explains the different number.

### 3. Cost of the Undo list (replaces the last bullet of plan section 8)
- `listFolderUndo` checks each listed change that has a copy by reading that copy, one after another. A page remembers the result, so each copy is checked once per page life.
- The first list for an assistant therefore makes up to one request per listed change. With 500 changes that is ten times as many requests as with 50, even when the copies are small.
- At an assumed 5 ms per request, 500 requests take about 2.5 s instead of 0.25 s (estimate).
- The byte limit bounds how much is downloaded: at most 50 MiB by default. With a high byte limit, 500 copies of 5 MiB would be about 2.4 GiB.
- In a chat, `ToolStepList` shows no step's Undo button until the whole list is ready.
- No design change. MC-16201 accepts the range, and the readme names the effect.

### 4. Comments (advisory item 2)
Comment only, no code:
- `src/ts/bootstrap.ts`, above `folderJournalAtBoot()`: "the 30-day trim" becomes "the age trim".
- `F/folderUndo.ts`, above `folderJournalAtBoot`: the same words.
- `F/folderUndoPlan.ts`, above `selectTrim`: already in the plan; use the same term.

Keep the comment in `bootstrap.ts` in its place with the same number of lines. `src/lang/index.lazy.test.ts` reads that file's source; it looks only at the language-loading calls, so it stays green.

### 5. Readme (complete, replaces plan section 9 and addendum section C)
`server/node/readme.md`, CRLF and ASCII only.

New bullet after `RISU_WORKSPACE_MAX_BYTES` and `RISU_WORKSPACE_MAX_FILES`:

> - `RISU_WORKSPACE_UNDO_MAX_CHANGES`, `RISU_WORKSPACE_UNDO_MAX_BYTES` and `RISU_WORKSPACE_UNDO_MAX_DAYS`: how much Undo history each assistant workspace keeps. Changes: default `50`, from 1 to 500. Bytes of Undo copies: default `52428800` (50 MiB), at least `5242880` (5 MiB), with no upper limit. Days: default `30`, from 1 to 3650. Write digits only, without a unit. Unset or blank, the default applies. Any other value also gives the default, and a log line at start names the variable. Lowering a limit removes Undo history for good: read "Undo history" below first.

New subsection at the end of "Assistant workspaces":

> ### Undo history
>
> Before an assistant changes a file, the page saves a copy of the old content in the `save` folder, so the change can be undone. A file larger than 5 MiB gets no copy, so that change cannot be undone. When a workspace goes over a limit, its oldest changes leave the Undo history first. The workspace files themselves are not touched. The limits count for each assistant; there is no limit for all assistants together.
>
> At every start the server logs the limits in use, for example `[Workspace] Undo limits: 50 changes, 52428800 bytes, 30 days`. After you change a limit, check this line before you open a page. If it does not show your numbers, stop the server and fix the variable first. One difference is normal: a byte limit above `9007199254740991` is shown and used as that number. A misspelled variable name gives no other message. Docker passes a variable on only when you give it to the container, in your compose file or with `docker run -e`.
>
> - Lowering a limit, or removing a variable that raised it, cannot be reversed. The next time someone opens the app, the page removes what is over the new limits, for every assistant. The next file change does the same for changes and bytes, also when a scheduled run makes it. A typo in a raised limit has the same effect, because the default then applies.
> - The limit in days is applied only when someone opens or reloads the app in a browser. A page that stays open keeps older changes until it is reloaded. The schedule runner's own page never applies this limit, not even after a restart. If nobody opens the app, older changes stay until the limits for changes or bytes remove them.
> - A page keeps the limits it loaded with, and so does the schedule runner. Before you raise a limit, close every open page of this server and stop a schedule runner you started yourself. Start them again after the server has restarted. Otherwise they can still remove changes by the old limits, for every assistant. The Docker runner restarts with its container.
> - When one reply makes more changes than the limits keep, its first changes can no longer be undone. "Undo this reply" then restores only the changes that are still kept, and the app does not say that the rest was not undone. Check the files after you undo a long reply.
> - High limits use more disk space and make file changes and the Undo list slower. The list is slowest the first time a page shows it.

The release note of addendum section D stands.

## Search for exact caps comparisons (F2)
Commands, all with `git grep` over tracked files without Markdown:
- `api/caps|[nN]odeCaps`: 63 files, 48 of them `.test.ts`. In the test files and `Agents/Tools` I then listed every deep-equality, snapshot or `Object.keys` check within six lines after a read.
- The answer's own keys (`checkOnly`, `libraryProxy`, `scheduleOutbox`, `scheduleLock: 1`, `exportStreamVersion`, `serverClockOffset`), at any distance from a read. An exact comparison of the full answer must name them.
- Snapshot files: one in the repository, for another feature.

COMPLETE for these patterns.

| Place | What it compares | Verdict |
|---|---|---|
| `storage/tests/nodeGuardedRoutes.test.ts:152` | Full raw answer, `toEqual` | **Breaks. Update** |
| `storage/tests/nodeListPrefix.test.ts:139` | Full raw answer, `toEqual` | **Breaks. Update** |
| `storage/tests/nodeCaps.test.ts:62` | Full page object after a failed read, `toEqual` | **Breaks. Update** |
| `storage/tests/nodeHttpStoreGuarded.test.ts:119`, `:379`; `nodeHttpStoreUpload.test.ts:1060`; `store2/replay/nodeSemanticStore.test.ts:324` | The store's `probe()`, which returns only `checkOnly`, `retire` and `pieces` | Safe |
| `schedules/tests/scheduleStateNodeServer.test.ts:390`, `scheduledRunBoot.test.ts:99`, `scheduledRunBootNode.test.ts:157` | Lists of request paths | Safe |
| `nodeLoginKeyWrite.test.ts:37`, `nodeScheduleRunnerRoutes.test.ts:202`, `:262` | The error body of a refused request | Safe |
| `nodeCaps.test.ts:38`, `:44`; `nodeProxyPolicy.test.ts:245`, `:246`; `nodeScheduleRoutes.test.ts:110`, `:118`; `nodeScheduleRunnerRoutes.test.ts:102`, `:320`, `:359`, `:376`; `nodeExportRoutes.test.ts:726`; `nodeUploadRoutes.test.ts:779`; `nodeWorkspaceRoot.test.ts:374`, `:376`, `:391`, `:403`, `:412` | `toMatchObject` | Safe |
| `nodeExportRoutes.test.ts:734`, `:735`; `nodeWorkspaceRoot.test.ts:339`, `:421`; `nodeWorkspaceRoutes.test.ts:730` | `not.toHaveProperty` of `workspace` or the export fields | Safe |
| `drive/tests/backupServerStream.test.ts:413` to `:421`, `Agents/Tools/node-scale/c807-export.mjs:735` to `:750` | Change or remove export fields and pass the rest on. The tool records the key names but compares them with nothing | Safe |
| `.github/workflows/docker-check.yml` | Probes the route; no comparison of the body found | Safe |

Tests that replace `nodeCaps` with their own object without `workspaceUndo` do not name the `NodeCaps` type, and some already leave out `scheduleRunner`. I expect no type error; `pnpm check` confirms it.

## Invariants and compatibility
I1 to I6 stand. New:
- I7: every byte value of digits only, 5242880 or more, is accepted, and `resolveUndoLimits` returns only safe integers.

## Acceptance scenarios (all)
- A1: with 60 changes set, the 61st change removes one entry, not eleven.
- A2: with raised limits, a page load removes nothing that is inside them.
- A3: with 20 changes set, one page load, or one file change by any assistant, brings every assistant to its newest 20.
- A4: the day limit follows the setting in both directions, at page load only.
- A5: the byte limit follows the setting.
- A6: an invalid value gives the default for that limit only, and one log line names the variable.
- A7: an unknown or partial answer removes nothing; a missing field gives the defaults.
- A8: with 60 set and 60 kept, the Undo list shows 60.
- A9: desktop and Android stay at 50 changes, 50 MiB and 30 days.
- A10: every start prints the limits in use exactly once, after any invalid-value line, also with a refused root.
- A11: the approval card of a Node assistant folder says the change can be undone while its Undo copy is kept, in all 8 languages.
- A12 (new): a byte limit of any size from 5242880 up is accepted without an invalid-value line, and the page can read it.

## Expected files (complete)

| File | Change | Who |
|---|---|---|
| `server/node/undoLimits.cjs` | New: `resolveUndoLimits(env, log)`, `UNDO_LIMIT_RULES` | Coder |
| `server/node/server.cjs` | One require; `WORKSPACE_UNDO_LIMITS` after `workspaceLog`; the start line; `workspaceUndo` next to `workspace` in `/api/caps` | Coder |
| `server/node/readme.md` | Section 5 above | Coder |
| `src/ts/storage/nodeStorage.ts` | `NodeUndoLimits`, the `workspaceUndo` field, its parser, `NO_CAPS` | Coder |
| `F/folderUndoPlan.ts` | `FolderUndoLimits`, three `limits` parameters, comments | Coder |
| `F/folderUndo.ts` | `undoLimitsOf`, `capsOf`, `capsLink`, the boot link, the `listFolderUndo` default, comments | Coder |
| `src/ts/bootstrap.ts` | One comment | Coder |
| `src/lang/en.ts` | The value of `toolApprovalAssistantChangesNote` | Coder |
| `src/lang/cn.ts`, `de.ts`, `es.ts`, `ja.ts`, `ko.ts`, `vi.ts`, `zh-Hant.ts` | The same value in each language | Translator, after the coder |
| `src/ts/storage/tests/nodeUndoLimits.test.ts` | New: U1 to U4, S1, S3 | Coder |
| `src/ts/storage/tests/nodeCaps.test.ts` | N1, N2, U5, E1 | Coder |
| `src/ts/storage/tests/nodeGuardedRoutes.test.ts` | E2 | Coder |
| `src/ts/storage/tests/nodeListPrefix.test.ts` | E3 | Coder |
| `src/ts/storage/tests/nodeWorkspaceRoot.test.ts` | S2 | Coder |
| `F/tests/folderUndoPlan.test.ts` | P1 to P3 | Coder |
| `F/tests/folderUndoShared.test.ts` | T1 to T9 | Coder |
| `F/tests/folderJournalBootNode.test.ts` | G1 | Coder |
| `src/lang/assistantChangesNote.test.ts` | New: C1, C2 | Coder |
| `Agents/mc/undoenv.md`, `Agents/stages/2879/STAGE_HANDOFF.md` | Records | Orchestrator |

- All existing source, language, test and readme files above are CRLF in the worktree. Keep that, and write the new files as CRLF.
- The coder writes C2 before the translator runs, so C2 stays red until the 7 languages are done.
- Three other worktrees edit `en.ts` (slownotice at line 2476, onbundo at 4645, schedmcp at 5172). None is near this note at 4817. I compared all worktrees for the server, readme, `bootstrap.ts`, `nodeStorage.ts`, the two folder files and the four storage tests; none of them edits those.

## Required tests (complete)
Classes: RR = regression reproducer, red on de795f4d7 through its own assertion. CG = compatibility guard, green before and after. NEW = the module or field does not exist on the base, so its proof is the mutant. UPD = an existing exact expectation that changes with the contract.

Fixture for the T rows: the real server of `folderUndoShared.test.ts`. `fixture.restart({ env })` sets the variables and keeps the port and login. Restore with `restart({ env: {} })` afterwards, also when a row fails. Use the existing `planted`, `withCopy`, `plantEntries` and `plantOrphan` helpers, with `at` near server time. The T, U and S rows use the short names changes, bytes and days for the three variables.

| Id | Scenario | Class | Base result | Fixture and assertion | Mutants |
|---|---|---|---|---|---|
| U1 | A6, A12 | NEW | n/a | Accepted, no log. Changes `1`, `500`, ` 200 `, `0050` (50). Bytes `5242880`, `9007199254740991`; and `9007199254740992`, sixteen nines and 400 nines, each giving exactly 9007199254740991. Days `1`, `3650` | M12, M26, M27 |
| U2 | A6 | NEW | n/a | Unset, empty, spaces: the defaults, no log | M14 |
| U3 | A6, I6 | NEW | n/a | For each variable: `0`, `-1`, `+5`, `1.5`, `1e2`, `0x10`, `1,000`, `50 MiB`, `2OO`, a value in quote marks. Changes also `501` and 400 nines; days also `3651` and 400 nines; bytes also `5242879`, `1e20` and `Infinity`. The exact line of section 2, once. The other two limits keep their valid non-default values | M11, M12, M13, M15, M28, M29 |
| U4 | I3 | NEW | n/a | Server defaults equal `FOLDER_UNDO_CAPS`; the lowest byte value equals `FOLDER_UNDO_BLOB_MAX`; the bytes rule has no highest value | M18 |
| U5 | A12 | NEW | n/a | In `nodeCaps.test.ts`: load `undoLimits.cjs`, resolve changes `200`, bytes 400 nines, days `60`, and answer the caps read with that object as JSON. `nodeCaps()` gives 200, 9007199254740991 and 60, not `null`. A second row uses `9007199254740992` | M26, M27, M30 |
| S1 | A6, A10 | NEW | n/a | Real server: changes `60`, bytes `10MB`, days ` 45 `. Wait for the start line. The output lines that contain `RISU_WORKSPACE_UNDO_` or `Undo limits:` equal, in order: the bytes line of section 2, then `[Workspace] Undo limits: 60 changes, 52428800 bytes, 45 days`. Caps carry 60, 52428800, 45 | M15, M19, M22, M23, M29 |
| S2 | wire, A10 | NEW | n/a | In `expectRefused`: no `workspaceUndo` in caps, and, after waiting for it, the default start line exactly once | M17, M19, M20 |
| S3 | A10 | RR | The filtered list is empty | Real server without the variables. Wait, with a time limit that ends in the assertion. The filter of S1 gives exactly the default start line | M19, M21 |
| E1 | A7 | UPD | Green with the old expectation | `nodeCaps.test.ts`, the failed read: the expected object gains `workspaceUndo: null` | M32 |
| E2 | wire | UPD | Green with the old expectation | `nodeGuardedRoutes.test.ts`: the expected answer gains `workspaceUndo: { changes: 50, bytes: 52428800, days: 30 }` | M31 |
| E3 | wire | UPD | Green with the old expectation | `nodeListPrefix.test.ts`: the same addition | M31 |
| N1 | A7, A12 | NEW | n/a | Valid; valid with bytes 9007199254740991; missing gives `'default'`; an extra key is ignored. `null` for: `null`, `[]`, `'x'`, `{}`, each number missing in turn, `'200'`, `0`, `-1`, `1.5`, `1e20` | M7, M8, M30 |
| N2 | A7 | NEW | n/a | A thrown read, a 401 and a non-object body give `null` | M32 |
| P1 | A1, A5 | NEW | n/a | `selectCaps` with small and with raised `entries` and `bytes`, each limit alone being the cause. With bytes 9007199254740991 only the entry count evicts | M5 |
| P2 | A3 | NEW | n/a | `selectWorkspaceCaps` with limit 2 on two interleaved groups | M4 |
| P3 | A4 | NEW | n/a | `selectTrim` with 10 and with 60 days, on either side of the edge | M33 |
| T1 | A1 | RR | 50 entries remain, not 60 | Changes 60. Plant 60 done entries of one workspace, the two oldest with copies, then one real write. 60 remain; only the oldest is gone, with its copy | M1, M4 |
| T2 | A2 | RR | 10 entries are evicted | Changes 60. Plant 60 and an old orphan copy. Boot. The index bytes are identical and the orphan is swept, which shows the boot ran | M2 |
| T3 | A3 | RR | Nothing is evicted | Changes 20. X has 30, Y has 25. Boot. Each keeps its newest 20; an evicted copy is gone and a kept one stays | M2 |
| T4 | A3 | RR | Nothing is evicted | The planting of T3, but one real write in X instead of a boot. Y is at 20 too | M1 |
| T5 | A4 | RR | Days 60: the 40-day entry is removed. Days 10: the 20-day entry stays | Days 60: 40 days old stays, 61 goes. Days 10: 20 days old goes, 9 stays. Boot | M3 |
| T6 | A5 | RR | Both entries stay | Bytes 5242880. Two entries of 3 MiB (`size` only, small real copies). Boot. The older one goes | M5 |
| T7 | A7 | RR | Entries are evicted | Row 1: the page's caps source fails. Plant 52, one real write: all 53 stay. Row 2: caps `{ workspace: 1, workspaceUndo: { changes: 200 } }`, 52 entries, one of them 40 days old. Boot: the index is unchanged and the orphan is swept | M6, M7, M10 |
| T8 | A7 | CG | Green | Caps `{ workspace: 1, now }` without the field. Plant 52. Boot. 50 stay | M8 |
| T9 | A8 | RR | 50 items | Changes 60, Node page, switch on as in W2-T10. Plant 60 done entries with the real `folderRootKey`. `listFolderUndo` returns 60 | M16 |
| G1 | A9 | CG | Green | Memory store, `desktop: () => true`, the caps source is a spy that answers 200 changes and 365 days. 51 fresh entries and one 31 days old. Boot leaves 50 and the spy is not called | M9 |
| C1 | A11 | RR | The old sentence is returned | `languageEnglish.toolApprovalAssistantChangesNote(12)` equals the full new text (addendum section A) | M24 |
| C2 | A11 | RR | The word is missing in all 7 notes | One row per language module, imported directly as in `localeParity`. This note and `toolApprovalFileDeletesNote` both contain the word for "kept": de `aufbewahrt`, es `conserve`, ja `保持されて`, ko `보관`, vi `còn được giữ`, cn `保留`, zh-Hant `保留`. The note also contains `12` | M25 |

- T7 row 1 sets up a state that normal use does not reach (plan section 6). It tests the rule, not a reported fault.
- If the translator has a good reason for another word, the C2 row changes with it, and the reason goes in the PR.

Targeted run:
- `src/ts/storage/tests/`: `nodeUndoLimits`, `nodeCaps`, `nodeGuardedRoutes`, `nodeListPrefix`, `nodeWorkspaceRoot`.
- `F/tests/`: `folderUndoPlan`, `folderUndoShared`, `folderJournalBootNode`, `folderUndoJournal`. These must stay green unedited: "the caps (J2)", every existing selector row, "caps per workspace on the shared journal", W2-T21, W2-T22, and the desktop and runner-page rows of the boot test.
- All of `src/lang`, and `src/lib/Others/tests/toolApprovalFileChanges.svelte.test.ts`.
- The tests that read the server's output (addendum section B): `nodeRunnerSecretRefusal`, `nodeRunnerBackstop`, `assetSweepNodeChain`, `autoGcNodeChain`, `nodeEnvSecret`, `nodeEnvSecretSubstitution`, `nodeOAuthRoundTrip`, `nodeAuthRoutes`, `nodeErrorAnswers`, `nodeTokenLifetime`, `nodeExportRoutes`.
- `pnpm check`.

## Mutants to kill (complete)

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
| M9 | `undoLimitsOf` reads `nodeCaps` on every store | G1, and "the caps (J2)" in `folderUndoJournal` |
| M10 | The boot returns early on `null` and skips the sweep | T7 row 2 |
| M11 | The parser uses `Number(value)` without the digit check | U3 |
| M12 | A bound is off by one: changes 1 and 500, bytes 5242880, days 1 and 3650, each in turn | U1, U3 |
| M13 | One invalid variable resets all three | U3 |
| M14 | Blank counts as invalid | U2 |
| M15 | The invalid-value line is dropped | U3, S1 |
| M16 | `listFolderUndo` keeps the fixed 50 | T9 |
| M17 | `workspaceUndo` is sent without a workspace engine | S2 |
| M18 | A server default differs from the page's | U4 |
| M19 | The start line is dropped | S1, S2, S3 |
| M20 | The start line is printed only when the workspace engine runs | S2 |
| M21 | The start line is printed only when a variable is set | S3 |
| M22 | The start line prints the defaults instead of the limits in use | S1 |
| M23 | The start line is printed before the limits are checked | S1 |
| M24 | The English note keeps the old clause | C1 |
| M25 | One language keeps the old clause, each in turn | C2 |
| M26 (new) | A byte value above 9007199254740991 is invalid, as in plan-r1 | U1, U5 |
| M27 (new) | The cap is dropped and `Number(text)` is returned | U1, U5 |
| M28 (new) | Changes or days above the range are lowered to 500 or 3650 instead of refused | U3 |
| M29 (new) | The bytes line uses the "from ... to ..." form | U3, S1 |
| M30 (new) | The page refuses 9007199254740991 | N1, U5 |
| M31 (new) | The server leaves `workspaceUndo` out when all limits are defaults | E2, E3 |
| M32 (new) | `NO_CAPS` carries `'default'` instead of `null` | N2, E1 |
| M33 (new) | `selectTrim` ignores its `limits` parameter | P3, T5 |

Changed from the earlier tables: M12 has no upper byte bound any more. M32 and M33 cover the N2 and P3 rows, which no earlier mutant isolated.

## Live checks (added)

| Row | Steps | Expect |
|---|---|---|
| L8 | Start with bytes set to sixteen nines. Open no page | No invalid-value line; the start line shows `9007199254740991 bytes`; `/api/caps` carries the same number |

L1 to L7 stand. In L1, expect a short wait before the first list appears.

## Risks and trade-offs (changes)
- With high limits, the first Undo list on a page is slow (section 3). This replaces the claim that only a raised byte limit has a cost.
- An operator who writes a byte limit above 9007199254740991 sees another number in the start line. The readme explains it.
- On a server that only the schedule runner uses, the limit in days never takes effect. This is how the runner's page works today, because it does no journal work at load. The readme says so.

## Finding dispositions (gate1-r1.md)

| Finding | Disposition |
|---|---|
| F1 | ADDRESSED: sections 1 and 2, U1, U3, U5, N1, P1, M12, M26 to M30, L8, readme |
| F2 | ADDRESSED: `nodeListPrefix.test.ts` in the files and the targeted run (E3, M31); own search with every hit listed |
| F3 | ADDRESSED: the first two readme bullets |
| F4 | ADDRESSED: section 3, risks, last readme bullet |
| Advisory: files over 5 MiB | ADOPTED: readme, first paragraph |
| Advisory: "30-day trim" comments | ADOPTED: section 4; `src/ts/bootstrap.ts` added |

## Premises
REOPENED in source for this revision:
- `folderJournalAtBoot` returns at once on a runner page, `selectTrim` is called only there, and `capsLink` runs after every write with no runner check.
- `listedItems`, `listedBlobOk` and its memory, and `refreshListing` in `ToolStepList.svelte`.
- The copy limit in `folderGate.ts`: a file of exactly 5 MiB still gets a copy, a larger one does not.
- The `/api/caps` body, `NO_CAPS`, `readNodeCaps`, and the store's `probe()` with its three fields.
- The fixture starts `output()` afresh at each restart, so "exactly once" in S2 counts one run.

Executed: `r2-probe.mjs` runs the rule over 27 values and sends each result through JSON and a safe-integer check. All match section 1.

INHERITED: everything else from `plan-r1.md` and `addendum.md`, including the parts Gate 1 confirmed.

## Open items
None. No new MC entry is proposed.

For the Orchestrator: the review route stays `opus-reviewer`, because the change decides which saved copies are deleted.
