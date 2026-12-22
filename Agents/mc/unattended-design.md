# Unattended tool-bearing runs design (#2323, #2322), 2026-12-22

Source: design session `claude/unattended-design` (Agents/stages/2323). Rulings asked with AskUserQuestion on 2026-12-22 after the spike (`Agents/stages/2323/SPIKE.md`); the maintainer chose the recommended option in each. MC block 14700..14709.

### MC-14700 — Durable pause is designed now and built after Node S3b merges, 2026-12-22

Kind: scope cut

- Question: when to build durable pause, given that MC-14242 makes deny-continue-report the default and "pause" only one per-schedule `onException` choice.
- Ruling (maintainer, "Not in this ticket, build later"): #2323 delivers the design only. The build tickets start after S3b (#2454) merges. Until then the schedule card does not offer "pause" as an `onException` choice; nothing is refused by a guard because of it.
- Deferred part: the durable-pause build (`Agents/stages/2323/DESIGN.md` build tickets). Follow-up: the build tickets named there, filed by lane A; #2323 stays the umbrella until they are filed.

### MC-14701 — A paused unattended tool call resumes by re-asking the model and matching the call, 2026-12-22

Kind: product ruling

- Question: how a paused run continues after the user answers.
- Ruling (maintainer): a resume is a fresh run from the saved turns plus a record of the calls this turn already completed. The user's answer applies only if the model asks again for the same tool on the same server with the same arguments (snapshot match); otherwise the call is asked again or handled by the schedule's exception policy. The run is never frozen and thawed, and the provider adapters' tool loop (upstream code, roleplay path, MC-2341) is not changed for it (answers #2282 F1 without flipping to A-loop, MC-13571).
- Amended by MC-14708 the same day: the matching rule is replaced by running the approved call as recorded.

### MC-14702 — A paused run has an adjustable expiry, default 24 hours, after which it counts as deny; a restore discards it with a notice, 2026-12-22

Kind: product ruling

- Ruling (maintainer): a paused unattended run waits for an answer for an adjustable time, default 24 hours. On expiry the paused call counts as deny and the outcome is reported once (MC-14242: absence of an answer never expands authority). A `.rtb` restore discards every paused run with a notice, following MC-14632.

### MC-14704 — Revoking authority voids a saved, not-yet-used pause answer, 2026-12-22

Kind: product ruling

- Ruling (maintainer, recommended option): a revoke of the tool, of the server in that workspace, or revoke-all after the user answered a paused call voids that answer; the resumed call is asked again or handled by the schedule's exception policy (extends MC-14243 to saved pause answers).

### MC-14705 — Paused-run expiry is a per-schedule field, 1 hour to 7 days, default 24 hours, 2026-12-22

Kind: product ruling

- Ruling (maintainer, recommended option): the expiry of MC-14702 is set on the schedule card next to the exception policy, shown only when "pause" is chosen; range 1 hour to 7 days; absent means 24 hours.

### MC-14706 — Later runs of a schedule with a paused run run normally and may pause too, 2026-12-22

Kind: product ruling

- Ruling (maintainer, chose "Run normally" over the recommended "skip until resolved"): while one run of a schedule waits for an answer, that schedule's later due runs run as usual and each may pause. The bound is the design's cap on waiting pauses (8 entries); a pause beyond it is not possible and counts as deny, reported once.

### MC-14707 — A pause posts one system notification; amends MC-14040 for "pause", 2026-12-22

Kind: product ruling

- Ruling (maintainer, chose "Yes, one per pause" over the recommended in-app only): when an unattended run pauses for an answer, one system notification is posted for that pause, in addition to the in-app badge and last-outcome line. Amends MC-14040 ("no system notification") for the pause outcome, as MC-14281 did for "notify". Not repeated on resume or expiry. Node web push stays #2459.

### MC-14703 — #2322 approve hook is unparked as an S3b prerequisite, 2026-12-22

Kind: product ruling

- Ruling (maintainer): the `approve` hook with root resolution on ToolLoopState (#2322, B-S1) is built as its own small ticket before the S3b plan (#2454), so that S3b plugs its authority source (MC-14240) and `onException` (MC-14242) into it. Default behaviour stays the normal approval dialog (`askToolApproval`).

### MC-14708 — An approved paused call runs exactly as recorded, then the task continues; amends MC-14701, 2026-12-22

Kind: product ruling

- Question (after the senior-advisor challenge, `Agents/stages/2323/ADVISOR.md` C1): a re-sampled model rarely repeats a call byte for byte when its arguments are generated, so MC-14701's "applies only if the model asks again identically" would make approvals silently miss.
- Ruling (maintainer, recommended option): at resume, after the normal run setup and before the first model request, the run submits the recorded call itself through the normal tool path. The saved answer is consumed for that submission (durably, before dispatch). Every check still applies: revocation (MC-14704), server change, covers and the recomputed view. Then the model continues with a note of what was already done. Replaces MC-14701's matching rule; the rest of MC-14701 (fresh run, no freeze, no adapter change) stands.

### MC-14709 — A resumed run lands its prompt and reply together at the conversation tail, 2026-12-22

Kind: product ruling

- Question (ADVISOR.md C4): with later runs running during a pause (MC-14706), the paused run's scheduled turn is usually no longer last at resume.
- Ruling (maintainer, recommended option): nothing of a paused run stays in the conversation as an unanswered turn. On resume, its prompt and reply are added together at the end of the conversation as it is then (the Node runner's shape, D0 D-5/D-8), on every host.

### unattended-design-P1 (pending ID; lane A assigns at fold) — #2322 builds the tool-approval ask only; the spawn-consent kind waits for a desktop unattended tool host, 2026-12-22

Kind: scope cut

- Question (ADVISOR.md C7): stdio spawn is desktop-only (`stdioSpawn.ts` refuses off Tauri and on Android) and #2454 plans "Node tool loop, Tauri skip", so a spawn kind in the hook would ship unreachable.
- Ruling (maintainer, recommended option): #2322 builds the `approve` hook for the tool-approval ask only; its ask type stays a union so the spawn kind is additive. MC-13572 stands.
- Deferred part: the spawn-consent kind of the hook (DESIGN A, tests H8-H10, mutants M6-M7). Follow-up: the ticket that first gives desktop Tauri a tool-bearing unattended run (named in DESIGN section H; filed by this session with the build tickets).
### unattended-design-P2 (pending ID) — A saved deny of a paused call is never submitted to the approval gate at resume, 2026-12-22

Kind: product ruling

- Ruling (maintainer, recommended option; DESIGN r2 OQ-1): at resume, a saved deny (the user's, or one from expiry) is reported as a `denied` step and the run continues or finishes. It is not sent through the gate, so a grant created during the pause can never turn a deny into a run.

### unattended-design-P3 (pending ID) — Without continuation, the resumed run lands the scheduled prompt and a no-text assistant turn carrying the call's step, 2026-12-22

Kind: product ruling

- Ruling (maintainer, recommended option; DESIGN r2 OQ-2): when the approved call runs as recorded and the run finishes without asking the model again (before B3 ships, or for a format that fails P0), the scheduled prompt plus an assistant turn with no text that carries the recorded call's step land together at the conversation tail (MC-14709).
