[REJECT]

# Gate 1, round 1: #2879 operator-settable Undo limits

Reviewed: `plan-r1.md` + `addendum.md` (the addendum wins), against source at de795f4d7 (`claude/undoenv`; the only untracked file is `Agents/mc/undoenv.md`).

## Summary
- The mechanism holds. I found no page path that deletes by limits it does not know, no journal reorder and no deadlock. Desktop and Android stay as they are.
- Two small SUBSTANTIVE defects block. Both can be fixed in the plan text without a design change:
  - F1: a very large byte limit is refused and falls back to 50 MiB. MC-16201 says bytes have no upper limit.
  - F2: a third test compares the caps answer exactly. The plan says there are two, so CI would be red.
- Two EDITORIAL findings: one readme statement and one cost claim.
- No new-risk hold and no Maintainer question.
- Executed: two pure Node scripts and searches. Everything else is source reading. No server, vitest, `pnpm check` or build was run (per the brief), so the red-on-base and mutant results below are reasoned.

## Findings

### F1. SUBSTANTIVE, `defect`, fix-in-this-PR: a byte limit above 9007199254740991 becomes 50 MiB
- Contract: MC-16201 (product ruling), "Bytes have no upper limit". MC-16202 gives the default only for a typo, a zero or a number outside the range. Changed contract: which persisted copies are deleted.
- Input: `RISU_WORKSPACE_UNDO_MAX_BYTES=9999999999999999` (sixteen nines), a natural way to write "no limit".
- Expected: accepted, so bytes never cause a removal.
- Predicted: plan section 1 treats it as invalid and uses 52428800. The next page load, or the next file change on a page loaded after the start, permanently removes every assistant's copies above 50 MiB. That is the brief's failure scenario.
- The planned readme gives no warning. It says "at least `5242880`" and names no maximum, so the value meets the written rule and still gets the default.
- Scope: the bytes variable only. U1, U3 and M12 would pin the wrong behavior (`9007199254740992` is listed as invalid).
- Evidence: `g1-probe.mjs` runs the planned rule. `9007199254740992`, 16 nines, 20 nines and 400 nines all give 52428800. "Not a product limit" is the plan's own reading; the "safe integer" bound appears in the sizing packet, not in an MC entry.
- Closure: every digits-only byte value of at least 5242880 is accepted with no invalid-value line, and the limit used is that value or `Number.MAX_SAFE_INTEGER`, whichever is smaller (or another number no journal can reach). A U row covers `9007199254740992` and a much longer digit string, and the caps answer still carries a number the page's parser accepts.
- Advisory fix: cap the value at `Number.MAX_SAFE_INTEGER` instead of refusing it, and word the byte log line "of at least 5242880".

### F2. SUBSTANTIVE, `defect`, fix-in-this-PR: `nodeListPrefix.test.ts` also compares `/api/caps` exactly
- Contract: the plan's compatibility claim, "Two existing tests compare the caps answer exactly and must be updated", listed under Premises as REOPENED; and green PR CI.
- State: any default start, because `workspaceUndo` is always sent when the engine runs.
- Expected: every exact comparison is listed and updated.
- Predicted: `src/ts/storage/tests/nodeListPrefix.test.ts:139` fails. It is a full `toEqual` of the raw server answer with `workspace: 1` and no `workspaceUndo`.
- Scope: one test file, missing from Expected files. The plan's two are `nodeCaps.test.ts:62` (the page object) and `nodeGuardedRoutes.test.ts:152`.
- Evidence: a search for exact comparisons that contain `checkOnly` finds only these two on the raw server answer. The others (`nodeHttpStoreGuarded`, `nodeHttpStoreUpload`, `nodeSemanticStore`) compare the store's reduced probe. `nodeScheduleRoutes` and `nodeExportRoutes` use `toMatchObject` or `not.toHaveProperty`. `docker-check.yml` checks only the status.
- Closure: the file is in Expected files with its expectation gaining the default `workspaceUndo`, and it is in the targeted test list.

### F3. EDITORIAL: "The limit in days is applied only when a page loads" leaves out the schedule runner's page
- `folderJournalAtBoot` returns at once on a runner page, and `selectTrim` runs only there. The runner's page applies changes and bytes after a write, never days, however often it restarts.
- The readme bullet before it includes scheduled runs, and the next one says the runner "keeps the limits it loaded with". An operator of an always-on server that nobody opens would expect a runner restart to apply the days.
- Correction: add that the schedule runner's own page does not count. The same exception belongs to "The next page that loads removes what is over the new limits".

### F4. EDITORIAL: plan section 8, "only a raised byte limit makes it heavier than today", is false
- `listedItems` awaits `listedBlobOk` once per live effect with a copy, one after another. The first listing in a page's life makes up to one request per listed change. Raising changes from 50 to 500 allows ten times as many requests, even when the bytes stay small.
- In a chat, `ToolStepList` waits for the whole listing before any step's Undo button appears.
- MC-16201 accepts the range and the readme already says high limits slow the Undo list, so nothing changes in the design. Only the cost statement needs correcting.

## Challenges that did not break the plan

1. **Every eviction path.** `FOLDER_UNDO_CAPS` is read in `selectCaps`, `selectTrim`, `selectSweep` and the desktop-only `autoUndo` line. The fixed 50 is also in the two listing defaults. `capsOf` has two callers, `capsLink` and the boot link, and the plan covers both. Removal by owner, resolution of pending entries and the sweep do not use the limits. Pins and in-flight ids are read inside each attempt.
2. **Unknown, missing or partial caps.**
   - A failed read gives `workspace: false`, so `getFolderConsent` answers null for an assistant scope and boot returns early. Section 6 of the plan is right: normal use cannot reach `capsLink` in that state.
   - New page with an older server: that server had only the fixed limits, so "missing means default" is right.
   - Old page with a new server: MC-16153 covers it, and the release note says to reload.
   - Refused engine: no `workspace`, so there is no write and no boot trim.
   - The app registers no service worker of its own (a search finds only the StreamSaver download helper), and the caps read uses `cache: 'no-store'`.
   - A partial answer removes nothing, which is the safe direction.
3. **Timing.**
   - `nodeCaps` never enters the journal queue, so awaiting it in a link cannot deadlock. `resolveHeld` already does this through `journalNow`.
   - The read is memoized, and normally settled before a write by the consent check and the entry's time stamp.
   - Link order is fixed when the link is queued. An entry leaves `inFlight` only after the awaited `capsLink`, so the write that was just made stays protected.
4. **500 changes or 3650 days.**
   - The per-reply limit is at most 50. The schedule reports use `replyUndoState` and `runJournalCounts`, which read the whole index.
   - 50,000 entries at the measured 558 bytes are about 28 MB, under the 100 MiB body limit.
   - Timing rerun on this PC: 100 assistants from 500 to 1 took 2.7 s (the plan says 2.3 s), steady state 40 ms. The conclusion stands.
5. **Desktop and Android.** `tauriFilesStore` has `conditionalWrites: false`, so they take the fixed branch without a caps read. G1 and J2 guard it. `ManagerAssistantFolders.svelte` keeps the fixed value.
6. **Parser and log.** Apart from F1 they match MC-16201, MC-16202 and MC-16207. `workspaceLog` exists before the root is checked, so both kinds of line can print with a refused root, in the stated order. I agree with the addendum's conclusion for the tests I opened (`nodeWorkspaceRoot`, the fixture); I did not reopen every test in its output table.
7. **Tests and mutants.** By reading:
   - T1 to T7 and T9 are red on the base for the stated reason. T8 and G1 are green on the base. S3, C1 and C2 are red.
   - I checked each C2 word in the 7 locales: it is in the delete note and not in the changes note.
   - Each mutant changes an assertion of its named test. M12 needs the byte upper bound dropped after F1.
8. **Readme and consent sentence.** The new sentence follows MC-16204 and matches the delete note's form. The readme carries the MC-16205 and MC-16206 warnings. Its remaining defects are F1 (no maximum named) and F3.

## Accepted limitations checked
- MC-16206: a page or runner left open across a raise trims by the old limits. The readme and the release note both carry the warning.
- MC-16205 (scope cut for this ticket): "Undo this reply" does not say part was not undone. The readme names it; follow-up #2888.
- MC-16202: a mistyped raise falls back to the default and removes copies. Logged and in the readme. F1 is outside this, because its value is inside the ruled range.

## Non-blocking improvements (advisory)
- The readme could say that a file over 5 MiB gets no Undo copy. Benefit: "so the change can be undone" is then exact. Cost: one clause.
- The comment above `folderJournalAtBoot()` in `src/ts/bootstrap.ts` says "the 30-day trim". It is no longer always 30 days on a Node page, and the file is not in Expected files. The same words in the function's own comment in `folderUndo.ts` should go with the planned comment edits.

## Simpler path (MC-777, advisory)
None found. The change is one value passed to existing selectors plus one caps field, and neither blocking finding comes from the structure. Having the server do the eviction would remove the stale-page class (MC-16206), but it moves the journal's ownership to the server and is far larger than this ticket.

## Evidence and artifacts
- `g1-probe.mjs` (this folder, new): the planned byte rule over six values.
- `caps-timing.mjs` (existing): rerun unchanged.
- Read in the worktree: `folderUndo.ts`, `folderUndoPlan.ts`, `nodeStorage.ts`, `folderConsent.ts`, `folderBackendNode.ts`, `ToolStepList.svelte`, `ToolApprovalPrompt.svelte`, `server.cjs` (caps, workspace, start), `readme.md`, the journal, caps and root tests, the server fixture, and the note strings in all 8 languages. Large files were read in the relevant parts.
- No repository file was changed.
