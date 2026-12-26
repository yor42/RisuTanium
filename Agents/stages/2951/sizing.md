# Sizing packet: batch #2951 + #2938 (orchestrator, 2026-12-25; base 5d45c6e31)

Tier 2, one plan, one Gate 1, one implementation, one Gate 2, one PR. #2951 changes which entries of the persisted Undo journal the limits delete: critical contract "persisted read/write/GC" (device-local journal `consent/folder-undo/`, shared journal on a Node server). #2938 alone would be Tier 0.

"READ" = read in source by the orchestrator. Recheck the load-bearing ones.

## #2951: an open changed-files panel costs another reply its Undo copies
Files: `src/ts/process/mcp/folder/folderUndo.ts`, `folderUndoPlan.ts`, `folderUndoUi.ts`; controller `src/lib/Utility/folderUndoRun.svelte.ts`; panel `FolderUndoPanel.svelte`.

- READ `precheckAt` pins the scope (and undo entries that reverse it) under a token; a `choose` answer keeps the pins and a `TicketState` (scope, entries, observed states) until `executeTicket` or `cancelFolderUndo`.
- READ `protectedNow()` = `inFlight` + all pins. It feeds `capsLink` (after every append and settle) and the boot trim and caps.
- READ `selectCaps` counts protected done entries, but never removes them, and takes the oldest unprotected done entry. With 50 of 50 held, that is the other reply's newest finished change. `selectWorkspaceCaps` does the same per workspace on the shared journal.
- READ the pins also protect a RUNNING undo (`runAction` appends and calls `capsLink`). That protection must stay. `inFlight` also protects an entry from its append to its settle.
- READ the pins live in page memory. On a shared journal another page or a scheduled run does not see them and can evict held entries today.
- READ `removeOwnedEntries` (workspace removal, grant clear) removes pinned entries too.
- READ `executeTicket` does not read the index again. It re-reads the copies, classifies against the OBSERVED states of the pre-check, and `runAction` compares each file with that state right before it writes (a change is a stop). An entry that left the journal meanwhile: a step that needs a copy becomes `unrestorable`, a step without one (undo of a create) still runs. Not executed by a test here.
- READ the `expired` refusal shows "Nothing was restored." (`UNDO_REFUSAL_KEY`).
- READ the older-changes notice (#2888) holds nothing: "Undo the rest" runs the pre-check again.
- Tests that pin today's protection: `folderUndoJournal.test.ts` (d), `folderUndoShared.test.ts` "an entry pinned by an open Undo choice survives...", `folderUndoChain.test.ts` J34 (a) to (d), `folderUndoEngine.test.ts` ticket tests.

### Candidates (neither is decided)
A. The panel holds nothing. The answer checks the journal and the scope again, and says so when the Undo can no longer be done. Cost: the held reply can lose its Undo while the person decides; needs a rule for a scope that shrank, and a decision whether to re-run the pre-check or to stop.
B. The hold stays and room is made: entries held by an open panel do not count toward the limits. Cost: the journal is over its limits (also an operator's `RISU_WORKSPACE_UNDO_MAX_*`, #2879) while a panel is open and until the next caps pass after it. `inFlight` entries must keep counting, or the last append of a reply is never trimmed. Say what bounds the excess, with several panels on several surfaces, and whether anything trims after the panel closes.
C. A mix, or something simpler.

### Requirements
1. No file content is ever lost.
2. The answer never acts on something the panel did not show.
3. An Undo that can no longer be done is said so.
4. While a panel is open on a full history, a reply that makes up to a full limit of changes keeps the Undo of all of them.
5. A running undo stays protected from its own appends.
6. 0.1.3 and 0.1.4 read and keep whatever is written (MC-350). No format change is expected; prove it.

## #2938: texts that describe a computer on Android
### Text for the model
- READ all seven descriptions in `FOLDER_READ_TOOLS` and `FOLDER_WRITE_TOOLS` (`folderclient.ts`) say "the real folder on this computer"; two code comments repeat it. `FOLDER_GRANT_TOOLS` do not.
- READ pinned by `folderclient.test.ts` (contains) and `folderTarget.test.ts` (does not contain, for the grant tools; a changed wording makes that assertion empty, so it must follow). The wiki does not quote it.
- The workspace folder can also be a server folder on a Node page (`folderBackendNode.ts`). Check whether these seven descriptions are sent there: then neither "computer" nor "device" is right.
- READ the same mistake in one more model text: `folderMissingToolContent` (`src/ts/process/request/toolLoop.ts`) says "can't be found on this computer". Pinned by two lines in `src/ts/process/mcp/tests/toolGateFolder.test.ts`. `toolLoop.ts` is being edited by the session of #2600. Plan it as a separable step; the orchestrator asks lane A first.

### Text for the person, a failed pick on Android
`WorkspaceManager.svelte` `pickRefusal` asks `androidPickRefusal` first, then the shared desktop table.
- READ `io` maps to `folderStoreReadRetry` "Couldn't read saved folders. Try again." The native `io` has several causes with one code: the store cannot be read (before the picker opens), the picker could not be opened or gave no usable result (`SafTreePlugin.pick` / `pickResult`, kind `io`), the list of granted folders could not be read, an internal failure. Check what `tree_err_code` and `to_tree_err` make of the other kinds (`security`, `not-found`, a lost transport).
- READ and now traced: `unverifiable` on Android has two causes: the pick came back without read AND write access (`refuse.rs`, last check), or taking the permanent access failed (`authority.rs`, `grants.take`). `androidPickRefusal` has no case for it, so the person sees "Can't confirm which network folder this is. Check that the network location is reachable, then choose it again."
- Pinned by `folderShare.test.ts` and `WorkspaceFolderSection.svelte.test.ts` (T-S2e).
- READ other codes a phone pick can return through the shared table: `floor-dir`, `app-data`, `invalid` and everything else (generic text). Check that none names a computer or a network.
- Changing the text of an existing key or adding keys needs all 7 other locales (translator). Other sessions edit `src/lang` now: late and small.

## Out of scope
The limits themselves, the eviction order inside one reply, the older-changes notice (MC-16310 to MC-16316), native Rust and Kotlin code unless a text cannot be right without it.

## Overlap
`toolLoop.ts`: #2600. `UtilityScreen.svelte`: #2923 (not needed). `docs/wiki`: #2944 (not needed unless a quoted message changes).
