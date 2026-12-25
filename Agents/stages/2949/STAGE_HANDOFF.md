# #2949 stage handoff: folders that stop answering no longer block the Node server

Date: 2026-12-25. Session: deadfolders. Branch `claude/deadfolders`, PR #2967 (`Closes #2949`), main merged at 899e7474d. Decisions: MC-16500 and MC-16530 to MC-16539 (`Agents/mc/deadfolders.md`). The block 16530 to 16539 is fully used.

## Completed

- **Server** (`server/node/workspaceFs.cjs`): every file call on an assistant folder passes one gate, at most two calls out for all folders together and one per folder. A call out for 15 s blocks its folder until it returns; two such calls refuse all folder work. A refused call answers `io`, takes no thread and never runs later. An operation whose own call is out waits for its real result.
- **Threads** (`server/node/server.cjs`): 8 worker threads unless the operator set `UV_THREADPOOL_SIZE`.
- **Log**: three lines name a folder that hangs, its recovery and the refusal of all folder work.
- **Assistant text**: a root check that fails without saying that the folder is gone answers "this workspace's folder can't be opened right now". Removed access gets the same sentence.
- **Schedule report**: a run that may use files and got no folder adds one `folder-missing` row, unless the server says that the assistant's switch is off.
- **Texts, 8 languages**: "the workspace folder isn't available", "folder unavailable", and for Undo "The folder can't be opened right now. Try again later."

No saved or sent value is new. `folder-unopened` and `root-unopened` exist only in memory; the saved reason stays `folder-missing`, so 0.1.4 reads every record.

## Facts for #2600

- **The start row is added in `unattendedLoopFor`, once per call.** `loopFor` is asked once per run today, so retries do not repeat it. A resumed run that builds the loop again can add one row of its own.
- **Request counts of a loop build that got no folder:** three requests when the folder check fails (`bound`, `check`, `bound`), two when `bound` does not answer. With #2940's limit of 30 s each, a silent `bound` costs up to about 60 s. The budget rows and the counts in #2600's plan need this.
- **The planned mark in `folderConsent.ts`, `nodeWorkspace.ts` and `runScope.ts` does not exist.** The rule is one block in `unattendedRun.ts`; those three files are unchanged.
- **`folder-unopened` must stay refused.** The gate in `toolAuthorize.ts` lists refusals by name and lets everything else through.

## Test results

- Linux (CI, Ubuntu, Node 24): the real-server tests with held threads passed 7 of 7, the engine tests 152 with 1 skipped.
- The new tests fail on the code before the fix. 42 mutants of the engine, 5 of the server tests and 15 of the texts, the report and Undo are killed.

## Gate 2

`opus-reviewer`, round 1, on ad067518c: `[EDITORIAL]`, no substantive finding. Its own stress test ran 709 random sequences of folder work with held, late and failing calls: no wrong answer and never more than two calls out. E1 (merge base in this file), E2 (the listing exception, now also in the header of `workspaceFs.cjs`) and E3 (a location reported as not existing) are corrected in the text. No behavior changed after the review.

## Known limitations

- With two stuck calls healthy folders are refused too, and an assistant deleted meanwhile keeps its files on the server without a message (MC-16531).
- A workspace location that is already dead when the server starts can still stop the start. The cleanup at the start can take up to 15 s for each folder that does not answer.
- An operator who sets `UV_THREADPOOL_SIZE` to 1 or 2 loses the protection.
- Counting files in several large folders at once is slower (about 2.4 times for four folders in one measurement).
- A mount that returns late errors again and again can alternate the "not answered" and "answered again" log lines.
- With a refused workspace location, a schedule that may use files also reports when its assistant's switch is off.
- Undo's "Try again later" also appears for a workspace inside the sync folder on desktop.
- The Workspace section on desktop and Android still says "can't be found" for an internal `io`. Undo says "not linked on this device" when the switch read itself fails. A grant's Undo that cannot open its folder at all says "Nothing was restored."
- A location that the system reports as not existing still reads as missing, as before: the assistant hears "can't be found", and deleting an assistant there succeeds while its files stay on the drive.
- Listing a directory that holds a name that is not valid text can start more calls than the limit, on a mount that reports no entry types (as before).
- Folders whose calls are slow but return can hold both places in turns, so other folders wait without being refused.
- If the server process or the PC stands still for 15 s during a folder call, that folder is logged as hung and recovers at once; waiting work there answers `io`.
- No real dead network drive was tested; the tests hold real worker threads.

## Unresolved

- **Release:** MC-16500 wants this in the same release as #2940, which is on main and not in 0.1.5.
- **Tests against earlier server builds do not run anywhere now** (`nodeLiveServer.test.ts`, "the protocol against earlier server builds"). CI skips them because its checkout lacks the old commits. On a PC with the full history they fail, because those servers need `node-html-parser`, which main no longer installs. Not caused by this PR.
- `server/node/readme.md` does not mention `UV_THREADPOOL_SIZE`.

## Next stage

Lane A merges the PR. #2600 merges main afterwards and uses the facts above.
