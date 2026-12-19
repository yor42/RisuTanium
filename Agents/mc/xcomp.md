# MC entries from xcomp (#2282: bounded-extraction comparison of the agent execution boundary, design only)

Block MC-13570..MC-13579 (lane A); this file uses MC-13570 to MC-13573, the rest of the block is unused. Lane A folds these into Maintainer-Context. Report: `Agents/stages/2282/REPORT.md` (revision 2, Gate 1 round 3 [APPROVE]); stage handoff: `Agents/stages/2282/STAGE_HANDOFF.md`.

**Source for MC-13570 to MC-13572.** The maintainer's answers on 2026-12-19 to three AskUserQuestion questions from the #2282 session, each choosing the option marked recommended. The question text summarised REPORT.md section 8 (Q1 to Q3). MC-13573 is a session record, not a ruling.

### MC-13570 — #2282 Q1: execution boundary direction is B now (incremental seams named after A's ports), no engine extraction now, 2026-12-19

- Tag: **maintainer ruling (direction; evidence input only)**. Related: MC-697, MC-777, MC-13146 item 1 (MC-13410), MC-13281, MC-13414, #2282.
- Ruling: the input to the later tool/live-context host decision is "B now": do not extract a run-parameterized engine with ports (option A) now. Continue small host-neutral seams, each named and typed after the A port it would become (approve, commit, transport/prepare, lease, notify), starting with an `approve` hook on `ToolLoopState` when the first unattended tool-approval design opens. Re-run the comparison when a flip condition F1 to F4 of REPORT.md section 7 is observed.
- Evidence it rests on (REPORT.md sections 2 to 7): the tool loop recurses inside the four provider adapters, not in `toolLoop.ts`; E1 never enters the JS engine; the MC-13207 rule is a record-shape rule; an E2 headless WebView has a DOM.
- Does not change: MC-13281 (E1 final for tool-free Android scheduled runs), MC-13414 (Option S), MC-13410 (E2 spike is evidence only, after E1), MC-13207, #2277 W-1.

### MC-13571 — #2282 Q2: the durable pause (MC-13541) tests M-resume through the existing tool-call marker first; any adapter tool-loop change is decided at that ticket's Gate 1, 2026-12-19

- Tag: **maintainer ruling (design order)**. Related: MC-13541, MC-2341, MC-350, #2282.
- Ruling: when MC-13541's durable paused state is designed, it first spikes "M-resume": at resume, run the approved pending call, encode it with the existing `<tool_call>` marker and `side.mcp-tool-calls` channel (or a separate record, as the spike decides), and resend the extended transcript through the unchanged adapters. Changing the adapters' tool loop (lifting it out, "A-loop", or per-adapter resume) is not authorized now; it is decided with the maintainer at that ticket's Gate 1 and counted as a roleplay-path and upstream-port-surface cost, because the same loop serves the roleplay main send's MCP tools and is upstream code.
- The spike's questions are REPORT.md F1 (a) to (d), including a park or resume that spans an `.rtb` restore (which clears and replaces the side store) and the silent drop of a marker whose entry is missing.

### MC-13572 — #2282 Q3: in an unattended or parked run, the stdio spawn and MCP OAuth consent asks park like tool approvals; OAuth code entry stays page-only, 2026-12-19

- Tag: **maintainer ruling (product behavior)**. Related: MC-13541, MC-12894, MC-13207, #2282.
- Ruling: the stdio spawn consent and the MCP OAuth helper consent reached during an unattended or parked Hybrid run park through the same path as tool approvals: the run parks, sends a needs-you notice and waits for the user (MC-13541 as worded; no auto-approval). The OAuth authorization-code entry needs typed input a notification cannot provide, so it stays page-only: in a page-hosted run it parks with a needs-you notice and is answered in the app; in a host with no page it is refused with a named reason ("signing in needs the app open").
- Reachability of these asks from a Hybrid run is INFERRED (SIZING.md Part 1 section 6, item 4), to be traced when the design that implements them opens.

### MC-13573 — #2282 process record: Gate 1 took three rounds; no senior-advisor escalation was needed, 2026-12-19

- Tag: **session record**. Related: MC-777, #2282.
- Rounds 1 and 2 were [REJECT] with narrow factual findings (round 1: an existing tool-call channel omitted, A-loop's roleplay and upstream cost, a Q3 answer that narrowed MC-13541; round 2: the side store is cleared on `.rtb` restore). The orchestrator reconsidered the mechanism at the second rejection (its own judgement in this session, not recorded in a gate record): the recommendation was unchanged by both rounds, so revision continued. Round 3 [APPROVE] with no findings. Records: `Agents/stages/2282/g1-r1.md` to `g1-r3.md`, doc-verifier `dv-r0.md`.
