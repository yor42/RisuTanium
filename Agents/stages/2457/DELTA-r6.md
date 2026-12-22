# DESIGN r5 -> r6 delta (for a targeted delta review)

Inputs: g1-r3.md (E1-E5, EDITORIAL); S3b plan r4 "Requests to other sessions" R-1..R-8 (copy = `ff732c2ff:Agents/stages/2454/PLAN-S3b-S4a.md`, 0 line differences); nodews-design-P4. No other section changed in substance.

## Changed sections

- **Header:** r6 inputs; rulings add P4, nodes3b4a-P2/P7; "S3b-1" defined as the S3b plan's S3b-1b.
- **Summary:** server bullet (epoch, resolution errors); Undo bullet (global caps, P4/F6); tier bullet (epoch replaces `gen`; R-2, R-8); MCP bullet (R-4); totals 1,360-2,080 / 2,510-3,550.
- **Gate 1 r2 dispositions:** N2 row says "a server without W1b" (E4 wording).
- **New "Gate 1 r3 dispositions":** E1-E5 ADDRESSED (E5 with the reviewer's first option); the `(dev, ino)` backstop not taken, with the reviewer's own limits as reason; non-blocking items not applied.
- **New "Requests from S3b/S4a (PR #2614)":** R-1..R-8 all ADOPTED (R-7 as an option for W2a's Gate 1; R-8 in its "accepts S3b-1b's call" form, so W2b itself calls the existing `removeFolderTierGrant` after a saved off). Notes: MC-14694's location is superseded by MC-14760; QW-1 is withdrawn for MC-14764 (lane A confirms).
- **Requirements and scope:** In adds the epoch, P4 and R-2; Out adds per-workspace caps (F6) and HTTP MCP for scheduled runs; `gen` is replaced by epoch-stamped rows.
- **Section 1:** "Run folder" is now called from the assembly. New "Run-scope assembly (R-2)" bullet: `assembleRunScope` in new `U/runScope.ts`; `resolveRunFolder` moves there and is re-exported. "Advertisement" bullet gets the R-5 order. Consent seam: `fs/bound` carries `epochs`, which the seam does not judge. Table C7 (R-6) and C9 (moved body). "Tier sequencing": `nodeTierOpen` stays one function (R-8); `gen` replaced by epoch.
- **Section 2 W1b:**
  - "Root": E1 (resolution errors refuse, never throw; dangling link; second-check error), E2 item 3 (boundary at a filesystem root), E3 (folding sentence); `lstat` added to the signature.
  - "Root availability": E4 wording.
  - "State": E5 (DELETE writes only when it holds an on row) and R-1 (epoch mint/keep/drop, load-time mint, answered only after it is saved, memory changes only after the write).
  - Route table: `fs/bound`, PUT, DELETE and `restore-clear` rows.
  - Docker/docs line: E2 items 1-2.
- **Section 3:**
  - Journal item 6: P4.
  - "Switch UI": the P4 description line, and the off-time take-back (R-8).
  - Restore 404 bullet: E4.
  - Interfaces paragraph: N-3, N-4, N-7, N-9, N-12, N-14 and R-8.
- **Section 4:** "Runner page" (R-4).
- **Failure scenarios:** WF13-WF16 added.
- **Readiness:** the unattended row (R-4).
- **Expected files:** W1b (epochs); W2a `U/runScope.ts`; W2b `U/nodeWorkspace/nodeWorkspace.ts`.
- **Invariants:** I14 (E5) and I15 (E1, E2) edited; I16 added (epoch).
- **Acceptance:** A6, A9 and A12 edited; A15 (R-1) and A16 (R-8, R-2/R-5) added.
- **Required tests:**
  - Fixture sentence: state files are written by W1b's writer.
  - Edited rows: W1-T6 (E5), W1-T15 (E1, E2 rows), W2-T3 (R-5), W2-T5 (R-8 stub), W2-T16 (`epochs`).
  - New rows: W1-T17 (epochs), W2-T25 (P4), W2-T26 (R-2), W2-T27 (R-8).
- **Mutants:**
  - W1-T6 (E5).
  - W1-T15 (separator, resolution error, dangling link).
  - New W1-T17 epoch mutants.
  - W2-T3 (R-5), W2-T5 (inlined predicate), W2-T16 (`epochs`).
  - New W2-T25, W2-T26, W2-T27.
- **Risks:**
  - Journal caps row (P4/F6).
  - Two new rows for E2 items 1-2.
  - Case-fold row rewritten (E3).
  - Newer-state row extended (E4 downgrade, E5 leftover row).
  - New rows for the load-time epoch failure and the R-2 move.
  - Critical-contracts line adds the epoch and the take-back.
- **Build tickets:**
  - W1b 260-390 / 420-600 (+R-1).
  - W2a 380-570 / 730-1,020 (+R-2; R-7 option +30-50 / +60-90, INFERRED).
  - W2b 170-280 / 320-460 (+R-8, P4 line).
  - The S3b row is now S3b-1a/1b/2 and depends on W1b.
- **Follow-ups:** F4 loses the "revisit global caps" clause; F6 added (P4).
- **Premises:**
  - Updated: the realpath premise is now CONFIRMED on Windows by Gate 1 r3's probe.
  - Added: the glibc premise (INFERRED), the r6 source premises (REOPENED) and the S3b plan r4 and nodes3b4a premises (REOPENED).
- **Open items:** the three coordination bullets are rewritten to match the S3b plan r4 (rows, off-time take-back, N-table done).

## Points a delta reviewer may want to check

1. E5: DELETE with an unreadable or newer state writes nothing but still removes the folder. On a newer file the row survives; the risk row accepts this.
2. R-1:
   - If the load-time write fails, nothing is minted, so the id stays on with no epoch. This fails closed.
   - An epoch is answered only after its write is saved.
   - The in-memory state changes only after its write. This is a precision added for the epoch, not a new rule elsewhere.
3. R-8: W2b performs the take-back itself (rows exist only when planted before S3b-1b). It also ends this-reply allowances on off, through `removeFolderTierGrant`'s own `endAllowancesFor`.
4. R-2: skills, scripts and servers stay listed by the owner and are passed in. Only the gates, the folder resolution and the `buildTurnScope` input move.
5. R-4: nodes3b4a-P2 is a scope cut, read as the current bound rather than as a spec (MC-14060).
