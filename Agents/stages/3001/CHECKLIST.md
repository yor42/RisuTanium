# #3001 stage 3 implementation checklist (Gate 1 round 2 and later rulings)

These items win over `PLAN.md` where they differ.

1. Q2 of the plan is closed by MC-16992, option A: a last round with text is finished whatever its finish reason. Nothing changes in the plan's mechanism.
2. T29(b): on the base the request goes to `generateContent` once and the turn has already failed. The row fails on the base only because the request does not go to `streamGenerateContent` (Gate 1 round 2, G1).
3. What is lost by streaming is only the second try after a tool. A first empty Hybrid answer is not tried again today either (G2).
4. Known limitation for the PR: a reply with only thoughts counts as having text (G3).
