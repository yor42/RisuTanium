[EDITORIAL]

# Gate 1 review round 2: Agents/stages/2260/INVESTIGATION.md (#2260 / N5)

Reviewer: adversarial-reviewer (fresh, native). Worktree node2260, base bc637622b. Read-only: source reads only; no commands that execute code, no scratch written beyond this report.

## Summary
F1-F10 are resolved in the text. No substantive error found in the revision (H2b, H4a/H4b, table, N-5, Q3, Q5). One citation path is wrong (E1). Nothing selects an architecture or presumes a ruling.

## Round-1 findings, resolution check
- F1 RESOLVED. Section 2 "Store selection" row (line 36) matches appStore.ts 62-80 (isTauri always creates the Tauri files store; only isNodeServer gets the Node HTTP store; verified by read). H4 split into H4a/H4b (130-147); table (158-173) omits H4a with a stated reason; H4b rulings = MC-3370.
- F2 RESOLVED. Lines 18, 57, 119-128, 183-184, 222 scope duplicate execution to several runners on one Node tree; no remaining claim that desktop plus Android need it without Node.
- F3 RESOLVED. N-5 (i) cites the sched marker and spend caveat; DESIGN.md 130 and 143 (read) say the append carries `sched:{id, slot}` and settle requires the stored last turn to be that turn. Section 7 row 2 says cost it first.
- F4 RESOLVED. /api/env-secret exposure stated in section 2, N-7, N-9, Q3. Verified server.cjs 829-834 and 1640-1656: any authenticated caller gets the value of any RISU_*_KEY/_TOKEN (or RISU_ALLOWED_ENV) name. No "(Recommended)" tag remains (line 236 states why). Section 1 says "one candidate".
- F5 RESOLVED. H2b added, H2 says in-process; H2b statements (client, not a second process on save/, keys out of the web process) are consistent with the compaction assumption row at line 31.
- F6 RESOLVED (N-6 says "eligible", slot inert, MC-3371 grant caveat).
- F7 RESOLVED (N-4 T; N-10 POL plus OS/RT, T conditions).
- F8 RESOLVED (Q5; section 7 closing sentence now names N-5 (i) and runners as writer-adding, H5 as not).
- F9 RESOLVED (commit-charge, thread count, stock Chrome, setup-screen caveats; N-10 "not shown to fit").
- F10 RESOLVED (src/ts/secretRef.ts path; option D called an analogy; H5 scope on Node pages stated).

## Findings
### E1 EDITORIAL (known-limitation, fix now is trivial): wrong path for the Node test fixture
Lines 35, 113 and 222 cite `tests/nodeServerFixture.ts` (35 with lines 307-331). The file is `src/ts/storage/tests/nodeServerFixture.ts`; the enrolment call `POST /api/login` is at line 331 there (Glob and Grep). Correct the path in the three places.

### E2 EDITORIAL: minor wording
Line 87 "FR-8 is a later decision anyway" is unexplained in this document (FR numbers are only defined by reference to bgdir). Either gloss it or drop it. No effect on the verdict.

## New-error check (primary source)
- H4b/H3 wake-target text: consistent with appStore.ts; the claim that a Tauri app cannot be a client of the Node tree holds.
- Comparison table: "New storage writer kind" for H2b ("no new protocol, but a new non-page writer") and for H3 ("a claim may write") are consistent with N-5 and section 7.
- Q3 and Q5 text accurately reflect env-secret behaviour and #2235 L1-L4 (Agents/stages/2235 text was verified round 1). Options carry no recommendation.
- Scope line 4 and section 8 preamble: no ruling is assumed; Q1's "Not yet" option keeps non-page paths open.

## Rebuttals from previous round
None filed; the orchestrator's dispositions were all applied (see resolution check). ACCEPTED for each of F1-F10 as resolved.

## Simpler path (advisory, MC-777)
None beyond round 1's: cost the sched-marker-through-CAS claim first (now in section 7 row 2). None found otherwise.

## Limitations
Source reads only; probe not re-run; line numbers other than those listed above were not re-read this round because the revision did not change those claims.
