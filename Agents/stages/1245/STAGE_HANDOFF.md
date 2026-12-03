# #1245 Iris I3 stage handoff

Stage I3 of the Iris side chat (parent #1208, findings `Agents/Findings-2026-12-02-iris-side-chat.md`). Branch `claude/1245-i3`, base origin/main `44e9d0db8` (I4 #1246 merged, PR #1257). Decisions: MC-7060..7069 in `Agents/mc/1245-i3.md`.

## What shipped

- **Propose.** Three new tools on the `internal:iris` client, classified `free`: `iris-propose-lorebook-edit`, `iris-propose-regex-edit`, `iris-propose-greeting-edit`; and one read, `iris-read-lorebook-entries` (MC-7068), bound to the open character. They write nothing. A proposal changes one list (the character lorebook, the regex scripts or the alternate greetings), at most 10 changes (MC-7061), and is refused whole when any part is invalid: regex type, flags and a compiling pattern; lorebook keys, activation mode, insert order and regex keys (MC-7063); greeting text and the list shape. Folders are out (#1253): no folder field is written and a move stays inside the entry's shown container.
- **Card (MC-7060, MC-7062, MC-7064, MC-7069).** `IrisListChangeRows.svelte` inside `IrisProposalCard.svelte`: one row per change, starting with the operation and the entry name; change rows show Before/After of changed settings only; delete rows are marked and show the old entry collapsed under the size line; move rows show old and new position. Regex After text is never collapsed; a per-card total bound on never-collapsed text (row names included) refuses a larger proposal. The MC-6967 link warning covers lorebook content (MC-7067), greetings and the regex replacement.
- **Apply.** `irisListApply.ts`, reached from `applyIrisProposal` through one positive branch after the shared preamble (live card, bound character, editable owner). A dry run on a copy gives each write its exact target and the expected final list. Each change is one Studio History step (`objEdit` with a null coalesce key, or the greeting service methods; `closeOpenStep` runs before a greeting edit so a user's open typing step is never merged or undone). Every write goes through `runIrisTransaction`; a refusal, throw, `unchanged` result or a failed verify step undoes the landed steps; the outcome comes from the read-back, and `applied` requires the transaction to succeed.
- **Identity.** Lore: the tracked row object, else an id, else the only equal row when the read list held no twin of it (stricter than the plan's D1, Gate 2 ED1/ED-D). Regex: Studio's own `targetOf` with its twin count (now exported from `regexListOps.ts`, no behaviour change). Greetings: the index, checked against the snapshot text at write time.
- **Prompt.** One sentence in the rules block (shared with I4's clause) names the tools and the one-list, 10-change rule. Golden hashes `bound`, `afterCap` and `skills` were re-pinned on purpose from computed values.

## Structure I4 and later stages keep

- `IrisAnyProposal` in `irisProposal.ts` is the union of the I2 field proposal, `IrisListProposal` (`irisListKind.ts`, id prefix `iris-list-`) and I4's script proposal. Dispatch in `applyIrisProposal` and in the card is positive per kind; test X1 pins that a list proposal never reaches the script apply and the reverse.
- New strings: 10 keys in `language.iris` after `proposalLinks`; the Korean values are provisional proposals for the maintainer (MC-058).

## Known limitations (also in the PR body)

- MC-6968 rollback effects (Redo cleared, restore point replaced) and the MC-7069 cap eviction: a rolled-back Apply while Studio History is at its step limit may drop the oldest steps; values are unchanged.
- An id-less lorebook entry that had an exact duplicate when Iris read it is refused as stale once it has left its index.
- The move-target container check is defence in depth: no test isolates it (Gate 2 ED-C).
- Studio History step titles are generic ("Changed Lorebook of X", "1 first messages added"); follow-up candidate.
- The regex tool text says "at most 100000 characters", while the bound counts escaped characters; the refusal gives the real count.
- The graph guard test walks the static source import graph instead of counting loads with module mocks.

## Device rows owed (Note 9 at 360 CSS px; synthetic data; not run; no Tab S9, no Fold 7)

- **I3-1 card readability, worst case:** a regex card at the bound (one add whose find and replacement total 100,000 characters with one 5,000-character unbroken line, 9 deletes of scripts whose replacement is 100,000 characters, one row with a 5,000-character name); a lorebook card and a greeting card of 10 rows with 100,000-character texts (collapsed). Record time from the propose result to the painted card, scrolling, and that Apply and Discard are reachable without horizontal scrolling. Screenshot.
- **I3-2 Apply and Undo round trip:** with Studio open on Lorebook, Apply a card that deletes, changes and moves id-less entries; open Studio > History, one step per change; Undo each and the exact old list returns, nothing left in Recently Deleted. Repeat with Studio off and check the outcome names Settings > Display & Audio.
- **I3-3 timing:** propose and Apply with a 500-entry lorebook.
- **I3-4 keyboard and labels:** with a pending card, the soft keyboard up does not cover Apply/Discard once scrolled; in plain mode the card title and rows show no "Iris".

## Next

- #1253: lorebook folder edits (create, move in/out, reorder across folders).
- I5 (optional): modules.
