# #1246 Iris I4 stage handoff

Stage I4 of the Iris side chat (parent #1208, findings `Agents/Findings-2026-12-02-iris-side-chat.md`). Branch `claude/1246-i4`, base origin/main `eab5d5fe7` (I0, I1, I1b, I2, the design pass and the persona stage merged; I3 #1245 not yet). Decisions: MC-7070..7079 in `Agents/mc/1246-i4.md`.

## What shipped

- **Propose.** New script tools on the `internal:iris` client (`irisScriptTools.ts`, registered in `irisclient.ts` and classified in `toolPermission.ts`): read the open character's trigger list, and propose Lua code, V1/V2 row edits, appends and deletes. They write nothing. A proposal holds at most 5 operations (MC-7077). Ids use their own `iris-script-N` namespace.
- **Validation (findings D8).** `irisScriptValidate.ts` checks new or changed conditions and effects against the known types; stored elements carry over exactly, in order, never duplicated, and no new code head can be made (`triggerlua`, `triggercode` or `v2Header` at `effect[0]`). Refused: an empty list (MC-7075), an add to a Lua list (MC-7076 amendment), a mode change, a V2 rename whose callers the card does not also edit or delete (MC-7077, MC-7079).
- **Card (MC-7070, MC-7071, MC-7074).** `IrisScriptChanges.svelte` and `IrisCodeChange.svelte` show the changed lines with 2 lines of context (a bounded line diff in `irisLineDiff.ts`, self-verified at snapshot, falling back to the whole changed middle), the size, "Show full code" in a height-limited scroll box, and the Low Level Access line. The checkbox "I have read this code; it runs in chats." enables Apply; for a long change it unlocks only after the full code was opened. No hard-coded assistant name (plain mode works).
- **Confirmation guard.** `irisScriptReview.svelte.ts` keeps a module-private WeakMap keyed by the frozen proposal, set only by the card's open and tick actions; `irisScriptApply.ts` reads and consumes it in the synchronous block before the first write (the `approvalBinding.ts` precedent). The history service's risky-flag gate does not cover code, so this record is the guard; Iris never passes `confirmed`, and no caller-supplied option can stand in for the record.
- **Apply.** Through the I2 `runIrisTransaction` (`irisApply.ts` branches to `applyScriptProposal` after the shared preamble): one `objEdit` History step per operation, via the existing `buildLuaEdit` and delete builders and three additive builders in `triggerOps.ts`. Stale (row text, index, mode, Low Level Access), wrong-character and partial-apply rules as in MC-6960..6969; a refusal midway undoes the landed steps and leaves the deleted items as they were.

## Shared files touched (merge points with I3 #1245)

`irisProposal.ts` (the `IrisAnyProposal` union, I3's revision-2 shape), `irisApply.ts` (one branch, a fail-closed non-field arm), `irisSession.svelte.ts` and `irisProposalSink.ts` (types), `IrisProposalCard.svelte` (one arm), `irisclient.ts`, `toolPermission.ts`, `iris.ts` (prompt sentence), `en.ts` plus 7 locales, and the tests `irisPromptGolden`, `irisPrompt`, `irisClient`, `toolPermission`, `IrisModal.request`, `irisChromeTokens`, `irisGate`. The second lander merges the prompt sentence, the golden hashes, the tool lists and the union.

## Known limitations

- One Undo per operation; History steps carry no assistant label; rollback side effects as in MC-6962 and MC-6968.
- A row deleted from a Lua list is undone through History, not listed in Restore (MC-7078).
- The `lua` argument is the whole script, so a small fix to a long script is rewritten whole, and scripts over the Iris text cap are refused. Follow-up candidate: an exact-match replace argument resolving to the same frozen code.
- Display and diff caps (`irisScriptCaps.ts`: 40 lines / 3,000 characters shown by default, diff at most 400 edits over a 4,000-line middle). The Gate 2 reviewer timed the diff on the i9 host at 6 ms at most, which is best-case hardware; the Note 9 timing is owed below.
- The display character cap counts raw characters, not escaped ones; it bounds display size only, not the unlock rule.
- A field that differs from the stored one only in key order is shown as removed and added lines but not written: the card shows more than is written, never less.
- A refusal sent to the model about an oversized change embeds the UI-language trigger label in an English sentence.
- An add's label in outcome messages and note lines uses position 0; no locale shows `{position}` for an add today.
- The rename check covers V2 Run Trigger callers only: V1 `runtrigger` callers, button or HTML references and Lua by-name references are not checked, and neither is a rename onto a name existing callers already target.

## Device rows owed (Note 9 at 360 CSS px; synthetic character, no real key; not run)

- **I4-1 long Lua card:** a synthetic character in Lua mode with a ~2,000-line script; ask for a three-line change. The card shows the changed lines with context, the size line, the Low Level Access line; "Show full code" opens the scroll box, scrolls on its own, and the checkbox and buttons stay right below it. Time to open the full code. Screenshot.
- **I4-2 confirmation:** before opening the full code the checkbox is locked with "Open the full code to confirm."; after opening it unlocks; Apply stays disabled until ticked.
- **I4-3 Apply then Undo:** Apply a mixed card (one V2 edit, one append, one delete); Studio > History shows one step per operation; Undo each and the list returns exactly; the deleted V2 row is also listed in Restore.
- **I4-4 keyboard up:** with a pending code card, tap the composer; the keyboard does not cover the checkbox or the buttons once scrolled.
- **I4-5 Studio open during Apply:** with the Studio scripts form open on the same character, Apply a card; the form's next action on a changed row is refused as changed elsewhere and never writes over the applied row.
- **I4-6 diff timing:** time the card's diff for the I4-1 script; over about 200 ms, lower the caps in `irisScriptCaps.ts`.
- **I4-7 Lua-list delete then Undo:** delete a non-code row of a Lua list through a card; Undo in History puts it back exactly (it is not listed in Restore, MC-7078).
- **I4-8 plain-mode labels:** with the plain assistant personality, the card's title and labels name no assistant.
