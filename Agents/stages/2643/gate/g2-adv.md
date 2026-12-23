[EDITORIAL]

# #2643 Iris v2 E5 Gate 2 adversarial review (irise5-g2-adv2)

## Summary
No substantive defect found. Every race, identity, limit, compatibility and input scenario in the brief was traced to source, and the ones that could break the change were run as tests or mutants. 18 scratch mutants, 17 killed and 1 weak mutant corrected and then killed. One EDITORIAL copy finding, below.

Snapshot: worktree C:\Projects\RisuAI\.claude\worktrees\irise5, base 00b360957 plus uncommitted changes (55 status entries). I read the frozen diff g2-input.diff, then the current source of irisCardApply, irisLifecycleTools, irisLifecycleProposal, irisCardLive, irisCardSink, characters.ts, appDataOwner and IrisTurnCards.

## Commands and results (executed)
- Lifecycle files: irisLifecycleApply.svelte, irisLifecycleProposal, irisCardSink, irisCardApplyLoad, irisClient. 5 files, 85 tests, all passed.
- 13 drive, storage, iris, mcp, utility and Svelte test paths, with the whole `src/ts/iris` folder. 47 files, 882 tests, all passed.
- `src/lang`, which holds localeParity. 17 files, 356 tests, all passed.
- `pnpm check` with an 8 GB heap: 12414 files, 0 errors, 9 warnings, all of them pre-existing Svelte and tsconfig notices.

## Mutants (scratch copy only; the worktree was never touched)
Each mutant was applied to a copy under g2a-scratch\copy, the targeted rows were run, and the original was restored. Results are in mut1.txt and mut2.txt.

| mutant | killed by |
|---|---|
| M1 createCharacterFrom ignores commit false | T18a |
| M2 trashCharacterBySlot ignores commit false | T18b and "false commit trashes nothing" |
| M3 create skips markCharacterForSave | T5 |
| M4 loreAddValues drops the secondkey key check | T19 |
| M5 generic sink admits a lifecycle tool | T14 |
| M6 deletableSlot allows a hidden character | irisClient T4 |
| M7 trash drops the twin check | not-trashable row |
| M8 lifecycle cards not counted toward the card limit | T6b (2 rows) |
| M9 delete applies when not selected | T12 and T16 |
| M10 fingerprint compare skipped | "fp other reads changed" |
| M11 readTarget accepts new-character for a delete (first version, which required an id, was weak and survived) | the corrected version, which accepts a bare new-character, fails the "reads unknown" row and irisCardsCompat |
| M12 `{@html}` on the create description | T17 |
| M13 .bin export keeps the delete key | T8b |
| M14 IRIS_FIELDS drops the create key | T8c |
| M15 pageIrisLimits drops the create key | T8 (whole and stream arms) |
| M16 higher-limits toggle ignored for the delete limit | T6 (2 rows) |
| M17 `created` dropped from `parts` | T5, T11, T18c |
| M18 stored-by-tool count zeroed | T10 |

## Scenarios traced (the brief's list)
- **Double tap, Apply during a run, Apply then Discard.** The `applying` key is taken before the first await (irisCardApply.ts, applyLifecycle). `isLive` re-checks the key, the run and the stored JSON after the awaits. Discard re-checks `applying` after its read. T18d runs two taps started together and gets one character. Reasoned and tested.
- **Read-only or deleted conversation mid-apply.** `decide` is the commit callback. A refused write returns false, so the library op writes nothing, which T18a and T18b prove and M1 and M2 confirm. A deleted conversation makes `storedItemJson` null, so `isLive` is false and the result is `ignored`.
- **Selection switch during the awaits.** The delete re-reads `deletableHolderOf` and `selected` inside the same synchronous block as the commit. T16c covers it and M9 breaks it.
- **Outcome-first order and reload between the two writes.** There is no await between `commit` and the library write (createCharacterFrom, trashCharacterBySlot), so no other writer can interleave. A throw after the commit leaves a decided card and an unchanged library, which is the accepted R1 direction. Reasoned.
- **Same-character cards, rename, folder move, hide, trash, restore, duplicate.** The stored id is the `chaId`. Apply re-resolves it through `holderOf`, `listable` and `trashCharacterBySlot` (by identity, untrashed, visible, sole holder). A twin, a trashed or a hidden character settles `unusable`. A second card for the same character reads `gone` once the first is applied. A rename shows at the next read, because lifecycle reads are uncached (T15). Tested.
- **S15 and out-of-scope ids.** The propose path checks `admitItem` with the run scope plus `deletableSlot`, so a group, a twin, a trashed, a hidden or an out-of-scope id is refused. A model `id` is never stored, because the target comes from the slot. A name collision on create is allowed, which is accepted behaviour. Tested.
- **Limits.** The readers clamp junk, 0, non-integers and values above 10. Above 1 needs the toggle exactly `true`, and switching it off keeps the stored number (M16, T6). Lifecycle cards count toward the card limit (M8). Pending counts cover stored plus this run (M18). Decided cards free their slot, because `pendingCountOf` counts only pending items. Tested.
- **Model-controlled input.** Any top-level key outside `name`, `description`, `greeting` and `lorebook` is refused. A seed entry key outside `LORE_VALUE_ARGS` is refused, so `__proto__`, `op`, `folder` and `ref` all fail. More than 10 entries is refused. The same parse and `loreAddValues` run at propose, in the reader and in Apply. Field lengths are bounded by IRIS_MAX_CHARS. Proposed text reaches only Svelte text nodes (M12, T17), and no ParseMarkdown, CBS, regex or Lua path is reached before Apply. Tested.
- **Compatibility.** An older build reads `k:'new-character'` or the new tools as `unknown`, read-only, and carries them byte-equal (D-1, `irisLifecycleCodec.test`). A delete item with a `new-character` target reads `unknown` (M11). The two keys are removed from the .bin, named in the existing irisLimits warning, kept by .bin import in both arms, and carried by the settings-only .rtb. I grepped every non-test use of `irisCardLimit` and found no I9 site left out. The created and trashed characters keep upstream's shape (T5 rest-of-blank equality, T7).
- **Plugin-added providers (MC-14640).** The diff adds no provider or plugin refusal.
- **N1 and I7.** The node-load test passes. `characters.ts` is loaded only by a dynamic import inside applyLifecycle (E5-T21).

## Findings
1. **EDITORIAL, known-limitation.** The settings labels read "Deletes waiting at once" and "New characters waiting at once", while the tool, the card and the note all say "move to the trash". The plan itself deferred this wording to the Gate 2 copy review (R8). A maintainer decision on "Deletes" versus "Moves to trash" is enough. It touches the 8 locales and blocks nothing. Not reproduced, and not a behaviour finding.

No SUBSTANTIVE finding.

## Test quality
I reverted at least 18 hunks in scratch, and all but one first-draft mutant (M11) were killed by their named rows. The T18 rows are real reproducers: M1 and M2 turn (a) and (b) red.

## Limitations
- I did not run the full suite (CI does) or any device or live check.
- The claim that a save pass cannot snapshot between the outcome write and the library write was reasoned from the synchronous block, not executed against the real save loop. The plan's R1 accepts the direction of failure either way.
- The R7 behaviour (a silent Apply in a read-only conversation) is existing E3b behaviour and is not re-reported.

## Maintainer questions
None.

## Simpler path
None found. The commit-callback pattern is already the simplest mechanism that gives one commit point per tap.

## Scratch artifacts
All under C:\Users\yor42\AppData\Local\Temp\risu-irise5\g2a-scratch: copy\ (a source copy with its junctions removed), mut1.txt, mut2.txt.
