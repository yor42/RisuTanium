# #1266 (T3) stage S1 handoff

Stage S1 covers format, codec, the kept role, import, `.bin` and `.rtb` backup, and the limits model. Branch `claude/1266-s1`, one commit on origin/main 055d4101d, PR body "Refs #1266". The plan is `PLAN.md` (v4), and the evidence is `EVIDENCE.md`. Rulings are MC-7200..7208 (`Agents/mc/1266-plan.md`). This stage's MC file is `Agents/mc/1266-s1.md` (MC-7400; 7401-7409 unused).

## What S1 delivers
- Format:
  - store2 types 31 `utilityConversationPage`, 32 `utilityConversationRecord` and 33 `utilityTurnChunk`;
  - the req token `utility-conversations`;
  - the manifest field `fixed.utilityConversations` (written only when non-empty, and listed in KNOWN_FIELDS);
  - three REFS rows, golden vectors, DESCENT, PATH_TYPES and TREE_READ_TYPES.
  - The codec is `store2/codec/conversations.ts`: chunk seal at 128 KiB, pages of 64 entries or 256 KiB, `putParent`, and a reader that assumes no split.
- Kept role: a damaged record or chunk boots `ok` with `read.kept`, asks no question and becomes a placeholder (`cause: 'damaged'`). A repeated id becomes `'duplicate'`, and damaged takes precedence over duplicate (R3-E6). A placeholder is carried from its stored entry Refs, so its keys survive passes, GC and a `.bin` import (MC-7208).
- Import: a `.bin` import keeps the device's conversations and limits, and re-points placeholders at the base manifest (MC-7205a, MC-7207b).
- Backup:
  - The `.bin` export deletes both fields and names them in the leave-out sheet and confirm (X2).
  - The full `.rtb` leaves an unreadable conversation out through OMITTABLE_ROWS. The confirm (`drive/exportConversations.ts`) is asked after the key confirm and before the writer opens, and Cancel writes nothing. The restore drops the whole entry, and the closure check counts type-33 chunks. The late-damage notice counts distinct conversations.
  - Settings-only excludes both fields. The Everything scope radio has the MC-7206 help hint.
- Limits model: `process/utility/conversations/conversationLimits.ts`, with per-key integers, 0 = off, clamping, and a setter that refuses out-of-range values (X1). The constants, tiers and pure turn-bounding functions are in `conversationModel.ts`. HARD_UNIT_BYTES is 4 MiB (E2).
- Strings: 7 new en keys with all 7 locales. The Korean strings are provisional and listed in the PR body.

## Gates and tests
- Gate 1 was accepted on v4 (round 3 [EDITORIAL]).
- Gate 2 (opus-reviewer):
  - Round 1 [REJECT] had one SUBSTANTIVE finding, G2-1: nothing tested the live confirm name source. It was fixed with tests, and the mutant is killed.
  - Round 2 [EDITORIAL] found R2-E1 (a dedup test, added as "T42 (e) count") and R2-E2 (a comment wrap, left as is).
  - Reports: `%TEMP%/risu-b715/1266s1/gate2-opus-r1.md`, `gate2-opus-r2.md`.
- Mutants:
  - Plan S1 list: 56 killed, 10 survived, 3 not applicable in S1 (writer-side), and 1 equivalent (F16b, the post-loop MAX_PAGES backstop).
  - The 10 survivors were then killed with assertion-level tests (`tw-report.md`).
  - The reviewer's own mutants: M1 (G2-1) killed after the fix, M4 killed, M5 killed by the added count test.
- Reproducers red on base 87f9dc38a: T12a (`.bin` import keeps the page's conversations, 10/10 red), T8a (`.bin` export drops both fields, 4/5 red), and T12b and T40 (relabelled R).
- Verification on the rebased tree: see the PR body (svelte-check, the touched suites and the source-scan tests).

## Carried to S2 (checklist)
- E5 (Gate 2 r1): a skipped item with scope `conversations` falls through to the plugin-data label in `globalApi.svelte.ts` `unsavableItemNotice`. Add a conversation label.
- E6 (Gate 2 r1): `emitConversations` drops a readable conversation past MAX_PAGES under `skipItems` (`saved: false`), so GC later collects its units. Carry the previous entry, or make the case unreachable, and test it.
- ENTRY_MAX_BYTES has no consumer yet. The S2 writer owes the entry guard (T37 writer half).
- R3-E5: Continue's "conversation is not full" check counts the capped pair's bytes. State the rule and test it.
- E12: the stored-error scrub needs the plan's own `Bearer\s+\S+` rule. `fetchLogRedactor` does not remove free-text Bearer tokens (T32).
- E13: OpenAI-format requests keep two user turns in a row, while Anthropic and Google join them. The interrupted-turn prompt is safe.
- Q7 wording (`deviceOnlyNote`, `workspaces.intro`) waits for the maintainer.

## Known limitations (also in the PR body)
- R3-E2: a kept unreadable conversation unit permanently invalidates every later in-app recovery candidate.
- R3-E4: a restore of a file that left a conversation out loses it on the restored device, including when that device is the source.
- A peer page change parks with the generic peer-conflict dialog (E4).
- A reverse proxy in front of a self-hosted Node server may set a body limit below HARD_UNIT_BYTES (E2).
- E8: an empty conversation id from a foreign or edited body reads as a conversation, and the next save pass then throws. That stops saving loudly (MC-011).
- Deviation from the plan: a placeholder's `storedEntry` keeps only `id`, `record` and `chunks`, because entry fields are writer-owned. Placeholders are keyed by unit key, not by id.

## Device rows (MC-2713, from the actual diff)
- S1-D1 Note 9, synthetic profile: Settings > Data > backup chooser, with the Everything scope hint at phone width (wrap, no clipping). A look only.
- D6 (`.rtb` round trip with synthetic conversations) moves to S2. S1 has no writer, and device app state is never hand-edited.

## Next stage
S2 adds keyed conversations, the writer (dirty tracking, opus-reviewer), the History UI and footer, the limits UI and persisted Continue. It reads PLAN.md, this file and the S2 checklist above. It starts only after the maintainer is asked (MC-3621/3622). Leftover scratch: `%TEMP%/risu-b715/1266s1/{base-scratch,mut,g2scratch,g2r2scratch}`, each with a node_modules junction. The cleanup is left to the maintainer: remove the junction alone, then the directory.
