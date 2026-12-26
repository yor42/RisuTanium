# #2385 stage handoff

## Done
- Rulings MC-16740 to MC-16745 in `Agents/mc/vnemotion.md`. Sizing, grilling, plan r3 and Gate 1 (r1 [REJECT], r2 [EDITORIAL]) in this folder.
- PR #3009: code, tests and seven locales.
- Gate 2: round 1 [REJECT] (a guard test, red CI), round 2 [APPROVE]; reports `gate/g2-r1.md`, `gate/g2-r2.md`.
- Note 9 run with the real local model: N1 to N5 passed on the APK of 062ac6d34 (`gate/note9-n1-n5.md`). The phone was reset and its lease released.
- After round 2: the on-device method embeds emotion names in lower case. Reason and numbers: `measure/`. Its delta review: round 3 [EDITORIAL] on d72a0de0c, `gate/g2-r3.md`; its one point is a known limit in the PR body.

## Decisions in the code
- `emotionMethod` is an optional key on the assistant record. Absent or unknown reads as off, and an unknown value is kept.
- The pick starts from the final-reply event and has no path back to the reply, tools or approvals.
- `transformers.ts` counts uses: a model is disposed only when no call uses it.
- `utilityCallerScan.test.ts` allows the emotion pick as the one model caller besides `requestWithPreset`.

## Open
- Nothing is filed as a follow-up. Known limits are in the PR body.
- Not run: the real OpenRouter decision service.

## Next
Lane A merges PR #3009 on green CI and removes the worktree.
