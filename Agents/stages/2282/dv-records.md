CLAIMS: 22 checked, 20 VERIFIED, 2 need correction (1 WRONG minor count, 1 UNVERIFIABLE)

## DOCUMENTS
Agents/mc/xcomp.md, Agents/stages/2282/STAGE_HANDOFF.md, REPORT.md rev 2 (incl. final "Maintainer rulings"), checked against REPORT.md, SIZING.md, g1-r1..r3.md, dv-r0.md, Agents/mc/{sched2194,n1feas,bgdir,subrun}.md, Maintainer-Context.md (MC-12894 heading). Read-only; no commands run beyond Read/Grep. Worktree xcomp, base 24e49c2d1.

## CLAIMS CHECKED (22: 20 VERIFIED, 1 WRONG, 1 UNVERIFIABLE)

Required corrections
- C1 WRONG (minor count). STAGE_HANDOFF "Key evidence": "E-B needed jsdom, 4 vi.mocks and a matchMedia shim (685 to 741 modules)". SIZING.md:149 B1 (tool-free) = 4 mocks, 685 modules; SIZING.md:150 B2 (real tool loop) = 2 mocks, 741 modules. The 4 belongs only to the 685-module run. Fix: "2 to 4 vi.mocks".
- C2 UNVERIFIABLE. MC-13573 "The orchestrator reconsidered the mechanism at the second rejection". No gate file records it (g1-r2.md section 3 says only that S1 "does not reopen the mechanism"; g1-r3.md says the streak ends 2 of 3). Source is the session's own conduct. Either drop or label "per session".

VERIFIED (source line)
1. Report/handoff: branch/base 24e49c2d1; gate verdicts r1 REJECT, r2 REJECT, r3 APPROVE (g1-r1.md:1, g1-r2.md:1, g1-r3.md:1); fresh opus-reviewer each (agents a63d3ce77d293d18f, aea958d3909441d9e, a58b55feb6e069d20, g1-r1:5, g1-r2:5, g1-r3:5).
2. MC-13573 round 1 findings (channel omitted, A-loop roleplay/upstream cost, Q3 narrowed MC-13541): g1-r1.md:11-13. Round 2 (restore clears side store): g1-r2.md:11. Round 3 no findings: g1-r3.md:13. Streak 2 of 3, so no advisor escalation due: g1-r3.md:9.
3. "Recommendation unchanged by both rounds": REPORT.md:28; g1-r1.md:9; g1-r2.md:9.
4. dv-r0: 15 of 18 verified, 3 count corrections (dv-r0.md:1, :19-21); applied in rev 1 and RESOLVED in round 2 (g1-r2.md:53-55).
5. Handoff: 4 adapters, 7 beginToolRound, 6 callTool (REPORT E1, dv-r0.md:7).
6. Handoff: UC value closure 607 at 24e49c2d1, 592 from older snapshot b832fc921 (SIZING.md:24, :65, :72); toolLoop 18 by value (dv-r0.md:9).
7. Handoff: E-A 0 mocks, 87 modules, Node (SIZING.md:165); "685 to 741" and jsdom/matchMedia (SIZING.md:149-150, :160); only the "4" is wrong (C1).
8. Handoff: marker + side.mcp-tool-calls re-expanded by all 4 adapters; .rtb restore clears; missing entry dropped silently (REPORT E14, E16; g1-r3.md:23).
9. Handoff leftovers 1-6 match REPORT section 8 candidate tickets 1-6 (REPORT.md:217-222); X3 stores-mock silent failure (REPORT X3), X2 parser.svelte.ts $effect error (X2).
10. Handoff: MC-13541/13542 not in repo, wording from brief (REPORT P15; SIZING.md:26, :113); MC-13574..79 unused and block MC-13570..79 not colliding: Grep "MC-1357\d" matches only xcomp.md, STAGE_HANDOFF, REPORT. The block assignment "(lane A)" itself comes from the brief (not checkable in repo; acceptable).
11. Handoff/MC "Q1 B now / Q2 marker spike first / Q3 park consents, code page-only": matches REPORT section 8 Q1-Q3 recommended answers (REPORT.md:225-233) and the given maintainer answers; REPORT "Maintainer rulings" section (:278-284) states the same.
12. MC-13570 does-not-change list: MC-13281 "final for tool-free" (n1feas.md:15; dv-r0.md:15); MC-13414 Option S (sched2194.md:28); MC-13410 "spike is evidence only, E1 first" (sched2194.md:7-10); MC-13207 record-shape (bgdir.md:81; REPORT.md:45); #2277 W-1 listed as untouched in REPORT.md:58. No ruling is misstated or overridden.
13. MC-13570 "MC-13146 item 1 (MC-13410)": MC-13410 relates to item 1 (sched2194.md:9, :11).
14. MC-13570 port list (approve, commit, transport/prepare, lease, notify) matches REPORT seams B-S1,S4,S3,S6 and lease via resolveRequestKey (REPORT.md:130-137, :160). F1-F4 are REPORT section 7 (:201-211).
15. MC-13570 "evidence it rests on": loop recurses in adapters (E1), MC-13207 record-shape, E2 WebView has DOM. Note: "E1 never enters the JS engine" is INHERITED from PLAN 5.5 design text (REPORT P13) and "E2 has a DOM" is INFERRED (I2, P16, no native run); MC-13570 lists them as "Evidence" without those labels. Not a misstatement of a count, but a mild confidence flattening: suggest adding "(inferred/inherited)". Listed under VERIFIED as source-consistent, optional fix.
16. MC-13571 M-resume via existing marker/side.mcp-tool-calls "or a separate record, as the spike decides"; F1 (a)-(d) incl. .rtb restore and silent drop (REPORT.md:201-205); adapter changes decided at Gate 1, roleplay/upstream cost (REPORT.md:207-208, :226).
17. MC-13571 "same loop serves roleplay main send's MCP tools and is upstream code": REPORT E15 (:80), P21, P22.
18. MC-13572 Q3 wording: consent asks park per MC-13541 as worded; code entry page-only, named refusal "signing in needs the app open" (REPORT.md:229-230). Reachability INFERRED, SIZING section 6 item 4 (SIZING.md:110, :115). "MC-12894" related entry exists (Maintainer-Context.md:53886, "never auto-approve").
19. MC-13572 claims "no auto-approval": REPORT.md:231 (parking still waits for the user).
20. Section header: MC "Report ... revision 2, Gate 1 round 3 [APPROVE]" and records g1-r1..r3, dv-r0 names: files exist in folder (dir listing).
21. Handoff "Status: docs only, no application code or test changed": REPORT Artifacts (:275-276), git status in brief (only untracked Agents files).
22. REPORT "Maintainer rulings" section: no confidence upgrade; the rulings are restated as in section 8 and MC entries; no INFERRED item is called established.

## OMISSIONS
None safety-relevant. Optional: the handoff "Unresolved" list omits the REPORT open items (Android backend of the localforage instance; clearing paths outside src/ts/drive; REPORT.md:267-270) that MC-13571's spike should inherit; the MC-13571 text names the restore question but not those two TODO(evidence) items.
