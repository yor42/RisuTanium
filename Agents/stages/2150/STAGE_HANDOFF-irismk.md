# Stage handoff: Iris v2 background markup disclosure list (#2651), branch claude/irismk

## Completed
- One PR, Tier 2 (changed contract: security-boundary, markup approval and disclosure). Plan `Agents/stages/2150/PLAN-irismk.md` (designer, revision 6). Gate reports and advisor directions in `Agents/stages/2150/irismk-gate/`.
- Gate 1: r1 to r5 [REJECT] (r1 `<tool_call>` step and `risu-style` children; r2 frameset placeholder; r3 CBS check order; r4 address leniency, css-tools and SVG style joins, MC-15893 contradiction; r5 CBS in `risu-style` hex). Senior advisor after r3 (`advisor-1.md`: stop modelling the render chain, scan the raw text) and after r4 (`advisor-2.md`: carrier words and presence-only address markers). r6 [EDITORIAL]; orchestrator arbitration of its E1: `<track` lists the style line.
- Implementation by sonnet-coder; translator for 7 locales; scratch mutant run 32/34 killed, M17 re-aimed as M17b (killed), M19 closed by card rows.
- Gate 2 (opus-reviewer): r1 [REJECT] (S1: the lenient slash pattern swallowed a following scheme and dropped hosts the link warning named on origin/main); fixed by running the origin/main pattern and the lenient one as a union. r2 [EDITORIAL]; its E3 (plain pattern first, so origin/main names keep their cap slots) and E4 (comment) folded in and re-checked (r3).
- Rulings: `Agents/mc/irismk.md` MC-15890..15894 (all product rulings).

## Decisions
- `irisMarkup.ts:classifyBackground` is a pure string function over the raw proposed text (imports only `irisLinks` and the `cbsIdentity` leaf). It never runs CBS, scripts, plugins, regex, the sanitizer or any render step (I10). A carrier whose content the scan does not read lists every class its content can carry. The style line shows for any style code (MC-15894); addresses are presence-only markers on a normalized text.
- `IrisMarkupList.svelte` renders language strings only, above the tick on `IrisProposalCard` and `IrisOwnedCard` (module embeddings add the joined line). It never reads or writes the review record; tick, hint and Apply are unchanged.
- `irisLinks.ts`: reference decoding and CSS unescape (MC-15892, MC-15893), lenient slash forms, union with the origin/main pattern so no previously named host is lost.
- `isCbsIdentityText` moved to `src/ts/parser/cbsIdentity.ts`; `parser.svelte.ts` imports it (behaviour-neutral).

## Tests
- Targeted runs: `src/ts/iris` 41 files, 870 tests passed; both card tests and `src/lang` passed (60 files, 1263 tests in the coder's run). Red-before-green for link-warning and card rows; MC-239 identity-sanitizer proof for `backgroundScriptRemoved.test.ts` (4 of 4 fail with an identity DOMPurify).
- `pnpm check`: only the 2 known `rcbs/engine.ts` errors (main's shared node_modules lacks `@panpka/rapidcbs`); `rcbs/tests/pin.test.ts` T11a fails locally for the same reason.

## Known limitations
- The list states what the code contains, not what renders: it over-lists (comments, quoted text, plain links count as addresses) by ruling (MC-15890). What the character's own scripts, plugins, regex and assets add at display time is covered by the fixed note, not modelled.
- With more than 20 distinct authorities in one field the warning names 20 and counts the rest, as on origin/main.

## Owed
- Device: a Note 9 look at the list on a background proposal card (sheet and module card), synthetic data. Not run.

## Next
- Lane A merges on green CI at the reviewed head. No follow-up issue was filed.
