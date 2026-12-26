# #2961 stage handoff: PR 1 (reader) done, PR 2 (writer) next, 2026-12-26

## State

- PR 1 is #3011, branch `claude/rerollmem`. Gate 2 read a94e9c3d3 and gave `[EDITORIAL]` with no code change (`PR1-GATE2.md`). CI passed on that commit. Later commits on the branch change only files under `Agents/`.
- PR 1 reads the shared form and survives damage to it. No product code writes the form, and today's bytes are unchanged.
- Issue #2961 stays open until PR 2, which closes it.
- Both PRs must be in the same release (MC-16681, MC-16684). Lane A has been asked to cut no release between the two merges.

## Decisions

- Maintainer: MC-16680 to MC-16684 in `Agents/mc/rerollmem.md`. Next free ID: 16685.
- Format, damage rules, writer rules and tests: `PLAN.md`, amended by `GATE1-CHECKLIST.md`. The checklist wins.
- The format is fixed by PR 1. PR 2 may not edit a golden vector or `sharedAltFixture.ts`. If the writer disagrees with them, stop and report.

## Changed files in PR 1

`format/versions.ts`, `format/types.ts`, `format/schema.ts`, `codec/altMemory.ts` (new), `codec/chat.ts`, `codec/assemble.ts`, `codec/index.ts`, `treeBytes.ts`, `leafFallback.ts`, `rtb/referencedSet.ts`, `rtb/unitCheck.ts`, `ui/bootText.ts` (all under `src/ts/storage/store2/`), `src/ts/process/coldCharacterRestore.ts`, `src/lang/*.ts`, and tests.

## Tests

- R1 to R17 pass. 24 planned mutants and 3 added ones (36 with variants) are killed: `PR1-MUTANTS.md`.
- Not checked: a device or a browser, a two-page fast forward over the new form (W15b), read time and memory in very large chats (D1), and whether a sync pull compares counts.

## Instructions for PR 2 (writer)

1. Start after PR 1 has merged, and after the maintainer has been asked (MC-3621, MC-3622). Branch from the then current main.
2. Before building, re-check `PLAN.md` section 4 against main. #2939 (d1de8a63f) changed `codec/split.ts`, `codec/scoped.ts`, `codec/types.ts`, `saveEncoder.ts`, `previousOfTree.ts` and `fastForward/**` after Gate 1. The plan names one place that carries a chat's `alt` Refs without encoding them, `emitCarriedChat`. A second one now builds an entry from `held.alt` in `codec/split.ts`. Every such place must set the token `chat-alt-shared` when a carried Ref has count 0 (N9, W16). If the re-check changes the mechanism, it goes back to a designer and Gate 1.
3. Carry `GATE1-CHECKLIST.md` items 7 and 8: 64 bytes per key for objects with more than 1,000 keys in the memory charge, and stop at the first list that qualifies.
4. From Gate 2 of PR 1, optional and one line: in `leafFallback.ts`, also skip a unit with an `altMemory` flag whose bytes are not in the source (finding E3). No way to reach it in the app is known.
5. Show each reproducer (W1 to W4) failing on the base first. D1 must reach at least 75 % in the small chat and 90 % in the others. Below that, stop and report. A one-time conversion write well above 1 MB (heavy) or 6 MB (extreme) goes back to the maintainer (MC-16683).
6. The PR body carries the release note text of MC-16681 and `Closes #2961`.
7. Every reviewer and designer brief names lane A's review rule of 2026-12-26 (`REVIEW-RULE.md`, or the governance PR that replaces it).

## Leftovers

None that needs an issue. The known limitations are in the body of PR #3011.
