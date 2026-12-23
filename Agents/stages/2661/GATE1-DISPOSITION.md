# #2661 Gate 1 disposition

- Round 1 (`GATE1-R1.md`): [REJECT] on F1, F2 and F3 plus E1..E7. All ten points were ADDRESSED in plan revision 2 (`PLAN.md`).
- Round 2 (`GATE1-R2.md`): [EDITORIAL]. Gate 1 passes, and implementation follows `PLAN.md` with the amendments below. The editorial findings don't count toward the reject streak.

## Editorial amendments to PLAN.md (orchestrator)

- **N1, accepted.** A held Gemini line `data: ` (whitespace-only payload) followed by a valid `data:` line now applies the valid line. At 1a581ccc3 the stream halts at the `data: ` line.
  - This follows MC-15530 and MC-15531 literally: the joined text parses.
  - It is outside I1 and I2: the event has two data lines.
  - It counts as an accepted R4 change.
  - Pin it with a row beside T8/T9: record `data: <A>\n\ndata: \ndata: <B>\n\n`, Gemini replay `"AB"`. That way Gate 2 does not read it as a breach of "a malformed line halts".
- **N2, accepted.** `streamReplayParity`, `streamReplayLineSyntax` and `streamReplay` are extended suites. The unchanged-suite list means the other 18 files.
- **Non-blocking improvement, adopted.** T32 also runs `flush` with a recording controller and asserts zero emissions, so the real-controller variant of M28 is killed independently of the `extractJson` rule.
