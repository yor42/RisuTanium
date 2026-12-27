# #3001 stage 4 implementation checklist

These items win over `PLAN.md` where they differ.

1. Q1 of the plan is closed by MC-17154, option A. The mechanism of the plan does not change.
2. The PR text and the release note name both ways back for a Custom server that cannot stream with tools: "Simplified tool usage" on, or Response streaming off for all chats.
3. A plain JSON answer to a streamed first request shows the raw answer as the error. A server that streams tool calls badly may show no error. Both are known limitations.

From Gate 1 round 1 (`GATE1.md`, `[EDITORIAL]`, all accepted):

4. (E1) A received call is a flat entry (`id`, `name`, `args`, `extras`, extras of `function`), and the tail copy shares no object with the committed state that a later piece can change. T10 also uses one indexed call whose arguments come in at least two pieces.
5. (E2) `reasoning_details` go back unchanged, also text entries without a signature. This follows the ticket and OpenRouter's documentation. That OpenRouter's own client drops such entries for Claude and Gemini goes into release check 4, with Gemini 2.5 as well as 3.
6. (E3) A call id is a non-empty string; `''` counts as no id. T12 gets a row with two whole calls that both have `id: ''`.
7. (E4) The normal-chat row of T17 has one tool round and no reported usage.
8. (E5) T8 also runs without `liveRunStream`.
9. (E6) The T6 row with `reasoning_content: ''` has answer text in the round.
10. (E7) I2 excepts a JSON extraction in the normal chat; T7 or T9 has one such row. On the base the tool usually does not run there.
11. (E7) The repeated piece of T12 has an id. A whole call repeated without `index` and without id counts as a second call: known limitation.
12. (E7) The header comment of `usageCapture.ts` follows the new rule for failed attempts.
13. Known limitation: a part that holds only line breaks is not empty, so it still shows as blank lines.
