# MC entries from sched2194 (#2194 scheduled runs B-2 design, #2277 hidden-run waiting)

Block MC-13410..MC-13419 (lane A); this file uses MC-13410 to MC-13418, MC-13419 is unused. Lane A folds these into Maintainer-Context. Plan: `Agents/stages/2194/PLAN.md`; sizing: `Agents/stages/2194/SIZING.md`; stage handoff: `Agents/stages/2194/STAGE_HANDOFF.md`.

**Sources.** MC-13410 was relayed by lane A on 2026-12-18 from its own AskUserQuestion to the maintainer. MC-13411 to MC-13417 are the maintainer's answers to this session's AskUserQuestion prompts on 2026-12-18; the option the maintainer picked is quoted verbatim, followed by the prompt's description of that option. MC-13418 is the ruling quoted in issue #2277. Each entry is tagged **maintainer ruling**. Text outside quotation marks restates the ruling; where it reads more than the words say, it is labelled "records reading".

### MC-13410 — Headless-page spike is evidence only; E1 first, 2026-12-18

- Tag: **maintainer ruling** (relayed by lane A; confirmed by this session's prompt answer "E1 first, spike later"). Related: MC-13146 item 1, MC-13281, #2258, #2194.
- Lane A relayed it as "Spike is evidence only". E1 (the native prepared-request executor plus outbox) stays final for tool-free Android runs (MC-13281). Any E2 headless-page spike comes after E1. It only informs the later decision on tool-bearing and live-context runs, together with the bounded-extraction comparison that is filed after the B-2 design. A spike that boots successfully never commits anyone to building E2.
- Records reading: MC-13146 item 1 ("spike a headless page first") is satisfied for tool-free runs by E1 and no longer orders the work.

### MC-13411 — Android scheduled runs use the same missed-run grace, 2026-12-18

- Tag: **maintainer ruling**. Related: MC-13144, MC-13146 item 1, MC-13204, MC-13230.
- Answer: "Same 15-min grace". The adjustable 15-minute grace (MC-13230) also applies on Android. A run that starts later than the grace shows once as missed with Run now (MC-13144). The UI says runs may be late, and history records the actual start time.

### MC-13412 — A run that started within grace delivers its reply, 2026-12-18

- Tag: **maintainer ruling**. Related: MC-13411, MC-13142.
- Answer: "Merge it". Grace applies only to when a run starts. A run that started in time imports its reply exactly once, even when the reply finishes after the grace has ended.

### MC-13413 — E1 supports key-based providers only, 2026-12-18

- Tag: **maintainer ruling** (security surface). Related: MC-13281, MC-123.
- Answer: "Key providers only". Unattended native runs support providers whose credential is a Bearer token, a named header or a URL query key. Confirming a schedule refuses the others with a named reason: Bedrock SigV4, Vertex OAuth, `${NAME}` environment references and rotated multi-key fields. No derived credential is ever written to a file.

### MC-13414 — Android: the page runs visible schedules (Option S), 2026-12-18

- Tag: **maintainer ruling**. Related: MC-13142 addendum, MC-13281.
- Answer: "S: page runs when visible". After E1 ships, a schedule that comes due while the app is visible runs in the page and streams live into the open chat with live context, as stage 1 does. The native job runs it only while the app is hidden. Both take one shared native claim.

### MC-13415 — #2277: both auto-No questions wait, 2026-12-18

- Tag: **maintainer ruling**. Related: MC-13418, MC-10639.
- Answer: "Both questions wait". In the hidden state, the token-cap question and the delete-oldest question both pause and wait, so nothing is deleted or stopped unasked. The tool-round cap keeps its current behavior: the turn ends with a Continue button. Tool approvals keep their current behavior: they already wait.

### MC-13416 — #2277: a paused run has no timeout, 2026-12-18

- Tag: **maintainer ruling**. Related: MC-12894, MC-13418.
- Answer: "No timeout". A paused hidden run waits until it is answered, stopped or its process dies. It never continues on its own. If the process dies, the turn ends as interrupted. The wait lives in memory only.

### MC-13417 — #2277: three notification surfaces, 2026-12-18

- Tag: **maintainer ruling**. Related: MC-13418, MC-12894.
- Answer, multi-select: "Home badge", "Desktop notification" and "Pill in roleplay chat". Every platform gets a badge on Home or its entry point, and the existing Android needs-you notice is kept. Desktop also shows a system notification, which asks for notification permission the first time. The roleplay chat header gets a small non-modal indicator, which is not a popup.

### MC-13418 — #2277: a hidden Hybrid run waits instead of answering No, 2026-12-18

- Tag: **maintainer ruling** (as quoted in issue #2277; it supersedes MC-10639's auto-No default for hidden runs). Related: MC-10639, MC-13340, MC-13341, #2263, PR #2272.
- Quoted: "when a roleplay chat is open and no Home or Utility screen is mounted, a Hybrid run that reaches a tool-round cap or approval question pauses and waits, and the user is notified (notification or Home badge); no popup over roleplay."
- Which questions this covers is settled by MC-13415.
