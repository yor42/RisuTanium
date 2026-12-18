# MC entries from bgdir (background and scheduled runs: maintainer product direction, #2150)

Block MC-13200..MC-13229 (lane A); this file uses MC-13200 to MC-13212, the rest of the block is unused. Lane A folds these into Maintainer-Context. Planning consequences: `Agents/stages/hybrid-v2/BACKGROUND-DIRECTION.md`; stage handoff: `Agents/stages/bgdir/STAGE_HANDOFF.md`.

**Source for every entry below.** The maintainer's written product direction, relayed by lane A on 2026-12-18 as a file (`risu-b715\bgdir\direction.md` in lane A's scratch folder, not in the repository), answering lane A's report "Background and scheduled runs: current plan, gaps and decisions" (2026-12-18, same scratch folder). Quoted text is verbatim from the direction. Each entry is tagged **maintainer ruling (product direction)**: binding as product direction. The direction's own scope limit applies to every entry: "I am approving the product direction. I am not pre-approving a specific headless runtime, new permission implementation, dependency, storage format or architectural rewrite." and "Technical implementation choices remain open unless explicitly stated otherwise." Text outside quotation marks is the records session's restatement; where it reads more than the words say, it is labelled "records reading".

### MC-13200 — Background and scheduled runs: product goal, scope limit, and final requirements kept apart from milestones, 2026-12-18

- Tag: **maintainer ruling (product direction)**. Related: MC-12892, MC-12894, #2150, #2192, #2194.

**Goal, verbatim.** "My primary goal is to build a genuinely useful personal AI assistant that can perform explicitly authorized tasks without requiring the user to repeatedly open the application or intervene in routine operations."

**Scope limit, verbatim.** "Please record the following as my product direction. Technical implementation choices remain open unless explicitly stated otherwise." ... "I am approving the product direction. I am not pre-approving a specific headless runtime, new permission implementation, dependency, storage format or architectural rewrite."

**Planning rule, verbatim.** "Please distinguish final product requirements from intermediate implementation milestones. A smaller implementation may be delivered first when justified by technical complexity, but it must not silently redefine the intended final behavior."

**Effect.** Every design or stage for background work names which final requirement it serves and whether it is the final behavior or an intermediate milestone. Each new runtime, permission implementation, dependency, storage format or rewrite still goes through its own Gate 1 and, where the approval matrix requires it, its own maintainer question.

### MC-13201 — Q1 reminder delivery: C (native notification) with A (in-app due list) as fallback; reboot persistence; inexact scheduling accepted; exact scheduling to be investigated; calendar export optional, 2026-12-18

- Tag: **maintainer ruling (product direction)**. Answers report Q1 and its sub-question Q1a in part. Related: #2192, MC-12892 ("Not decided": exact-alarm and boot-receiver permissions), `SUBAGENTS-RESEARCH.md` slice S1.

**Answer, verbatim.** "Choose C with A as the fallback. I want native notifications, an in-app reminder list, and persistence across device reboots where supported. Inexact scheduling is acceptable for ordinary reminders and background tasks that tolerate delays. Please investigate optional exact scheduling for time-sensitive reminders where supported by Android and applicable distribution policies. Calendar export may be offered as an optional integration, but it must not be a prerequisite for using the reminder functionality."

Options as the report proposed them: A in-app due list; B in-app list plus `.ics`; C native notification at due time; D web push. The report recommended "C with inexact alarms and a boot receiver, plus A as the always-correct fallback list inside the app".

**Decided.** Native notification at due time plus an in-app reminder list; reminders persist across device reboots where the platform supports it; inexact scheduling is acceptable for ordinary reminders and delay-tolerant background tasks.

**Left open.** Exact scheduling is to be investigated, optional and only for time-sensitive reminders, subject to Android support and applicable distribution policies (which channels apply is not established here); it is not approved as a manifest change by this entry. Calendar export may be offered, optional, never a prerequisite. The re-arm mechanism (a boot receiver, WorkManager or another) and its manifest permission are #2192 Gate 1 choices; MC-12892's "not decided: boot-receiver permission" is now answered at the requirement level (reboot persistence where supported), but no permission is pre-approved (MC-13200). D (web push) was not chosen.

### MC-13202 — Q2 option E: genuine unattended scheduled execution is a product requirement; mechanism open, 2026-12-18

- Tag: **maintainer ruling (product direction)**; a new option (E) the maintainer proposed, not one of the report's options A to D. Related: #2194, MC-12892, report Q2.

**Answer, verbatim.** "I propose an additional option E. Commit to genuine unattended scheduled execution as a product requirement while leaving the implementation mechanism open for technical investigation. The intended experience is that an explicitly scheduled task can start, execute, persist its result and notify the user without requiring the application UI to be open or the user to tap a notification. This includes situations where the application's previous process has been reclaimed by Android, subject to supported OS behavior, device restrictions, credentials and execution conditions."

**Decided.** The final requirement for scheduled model runs: an explicitly scheduled task starts, runs, persists its result and notifies, without the UI open and without a tap, including after Android reclaimed the previous process, subject to supported OS behavior, device restrictions, credentials and execution conditions.

**Left open.** The mechanism (service-hosted headless WebView, native run loop, WorkManager-hosted work or another). MC-12892's "tool-free" scope remains the first stage's scope (see MC-13207); this entry does not widen what a scheduled run may access.

### MC-13203 — Q2: options A and B are intermediate or degraded modes only; the feature is not complete on a notification that asks the user to start it; investigate C, D and others, 2026-12-18

- Tag: **maintainer ruling (product direction)**. Related: MC-13202, #2194, MC-2747 (COMPLETE).

**Answer, verbatim.** "Options A and B are acceptable as intermediate implementation stages, fallback behavior, or degraded operation under platform restrictions. However, they do not independently satisfy the final unattended scheduled execution requirement. Do not mark the scheduled execution feature complete solely because a notification asks the user to open the application and manually initiate the task. Please investigate options C, D, and other feasible approaches without committing prematurely to a particular runtime architecture. Prioritize reuse of existing infrastructure."

**Analysis rule, verbatim.** "Distinguish: Android platform restrictions. Existing RisuTanium architectural limitations. Implementation complexity. Product policy decisions. Temporary implementation compromises. A limitation of the current architecture should not automatically become a permanent product restriction."

Report options as proposed: A run only while the app process is alive (catch-up on open); B alarm, notification, tap opens the app, which runs the missed schedule; C service-hosted headless WebView; D native (Rust) run loop.

**Effect.** A stage that ships A or B is recorded as a milestone; no issue, campaign record or release note calls the scheduled-execution feature complete until the MC-13202 requirement is met. A milestone or design ticket closes on its own scope. The report's recommendation ("ship A or B first as the product") is not adopted as the product; A or B first as a milestone is allowed.

### MC-13204 — Q2: what unattended execution does not have to guarantee, 2026-12-18

- Tag: **maintainer ruling (product direction)**. Related: MC-13202.

**Answer, verbatim.** "I accept reasonable execution delays caused by Android power management for non-time-critical scheduled model runs. I do not require an always-running Android process, exact execution under all conditions, or execution after an explicit OS-level force-stop. The requirement is reliable best-effort unattended execution using supported platform mechanisms."

**Effect.** Not required: an always-running process, exact timing under all conditions, execution after a force-stop. Required: reliable best-effort execution through supported platform mechanisms. Records reading: "supported platform mechanisms" excludes workarounds outside documented Android behavior; it does not by itself rule on any particular permission (for example a battery-optimization exemption request), which stays a design question.

### MC-13205 — Q3 desktop: optional tray residency with a close setting, optional launch at login, explicit Quit; not gated on Android, 2026-12-18

- Tag: **maintainer ruling (product direction)**. Answers report Q3 (desktop) against its recommendation ("keep today's model"). Related: MC-12892 ("Not decided": desktop tray or autostart), spec line 112 ("Tray behavior and launch at login remain separate decisions"), C1 (#2198), C2 (#2239).

**Answer, verbatim.** "I want optional system tray residency. The user should be able to configure whether closing the main window exits the application or minimizes it to the tray. Optional launch at login, background execution, scheduled tasks and Quick Chat should be considered part of the desktop assistant direction. Explicit Quit must remain available. Please do not make completion of the Android background runtime a prerequisite for desktop tray functionality unless a genuine technical dependency exists."

**Decided.** Tray residency is optional; a user setting chooses whether closing the main window exits or goes to the tray; launch at login is optional; an explicit Quit stays; background execution, scheduled tasks and Quick Chat belong to the desktop assistant direction. Desktop tray work does not wait for the Android runtime unless a genuine technical dependency is shown.

**Left open.** The defaults (close-to-tray on or off; launch at login on or off), the tray menu, and the mechanism (plugins or crates). Spec line 112's "Do not change normal exit semantics" now reads: the default close behavior is not changed silently; a user setting may change it (records reading).

### MC-13206 — Q3 Node: the self-hosted always-on assistant stays under independent architectural investigation; no new storage writers that depend on #2235 until it is resolved, 2026-12-18

- Tag: **maintainer ruling (product direction)**. Related: #2235, MC-3370, AUD-090, `Agents/Findings-2026-12-18-always-on-assistant-review.md`, `Agents/Findings-2026-12-18-always-on-experiment.md`.

**Answer, verbatim.** "Keep the self-hosted always-on assistant direction under independent architectural investigation. The Node server is a natural candidate for persistent execution, scheduled tasks, and remote assistant access. Existing data-integrity issues, including #2235, should be addressed before introducing additional storage writers that depend on their resolution. However, independent feasibility research and architecture planning may continue."

**Decided.** Node always-on is an independent architectural investigation (records reading: it does not wait for the Android track). Additional storage writers that depend on the resolution of #2235 (or similar data-integrity issues) wait for it; research and architecture planning may proceed now.

**Left open.** Whether and how MC-3370 ("Web and Node-hosted stay hidden until a later decision") is revisited; any server-side runner. MC-3370 and MC-9732 are not amended by this entry.

### MC-13207 — Unattended access: tool-free first; explicitly authorized unattended read access is a supported direction; scoped, never unrestricted; deterministic pre-authorization is separate from an LLM approval judge; mutations evaluated separately, 2026-12-18

- Tag: **maintainer ruling (product direction)**. Answers the MC-12892 "Not decided" item "unattended runs with read access (the 'allowed unattended' level)" as a direction, not a design. Related: MC-7980, MC-7197, MC-12540, MC-12894 (never auto-approve), D1 (`D1-DESIGN.md` section 15 and line 312).

**Answer, verbatim.** "Tool-free scheduled execution is an acceptable first implementation stage. I also want explicitly authorized unattended read access as a supported product direction. Users should eventually be able to authorize scheduled tasks to read selected resources without providing the same approval on every execution. Evaluate scoped authorization for: Selected folders and documents. User-approved personal memory. Conversation history. Calendar and task information. Explicitly authorized tools. Future scoped file creation, organization and other mutations may be evaluated separately. Do not interpret this decision as unrestricted filesystem access, automatic approval of arbitrary model-generated actions, or permission to bypass existing security boundaries. Pre-authorized deterministic permissions and an LLM-based automatic approval judge are separate concepts."

**Decided.** Tool-free scheduled runs are an acceptable first implementation stage (MC-12892's ruled scope), not the final scope. Scoped unattended read authorization is a supported direction for the five listed resource classes, to be evaluated.

**Not decided.** Any authorization model, storage location, duration, revocation or UI. Mutations (create, organize, other) are a separate later evaluation. The inert auto-approve slot (MC-7980) and its kill switch (MC-7197) are not activated by this entry. Records reading: "pre-authorized deterministic permissions" means a scope the user sets in advance and the code enforces mechanically; "an LLM-based automatic approval judge" means a model deciding approvals; this entry approves evaluating the first and does not approve the second.

**Still stands.** MC-12894 "never auto-approve"; existing security boundaries; D1 "Grants, claims and handles are never in the database, `.rtb` or `.bin`" (`D1-DESIGN.md:312`), so a schedule record never carries a grant, handle or approval, and any unattended authorization is designed separately (records reading of how the two fit; a design that needs to change the D1 rule asks the maintainer).

### MC-13208 — Subagents inside the background architecture: delegation within approved scope without repeated foreground approval; no privilege expansion, 2026-12-18

- Tag: **maintainer ruling (product direction)**. Related: MC-12893 (Q-S1 to Q-S4), #2193, `SUBAGENTS-RESEARCH.md` section 4.1.

**Answer, verbatim.** "Subagents should be evaluated as part of the background execution architecture. A parent run should be able to delegate authorized subtasks without requiring repeated user intervention when those subtasks remain within an explicitly approved scope. Subagents must not independently expand permissions, bypass authorization boundaries, or obtain authority that the parent run cannot delegate. Evaluate shared execution budgets, cancellation, failure isolation, task ownership and recoverability. Do not assume every subagent operation requires a separate foreground approval merely because it is performed by a child run."

**Effect.** Background designs evaluate sub-runs with shared budgets, cancellation, failure isolation, ownership and recoverability. A child never holds more authority than the parent can delegate. A child operation inside the parent's approved scope does not need its own foreground approval merely because a child performs it.

**Still stands.** MC-12893 for the first sub-run slice (#2193): no grants for the child, child tokens count toward the parent's cap and 25 rounds, specialists with preset and model only. This entry does not widen S2.

### MC-13209 — Assistant-initiated messages: an optional Hybrid feature under user-set limits; never when disabled, 2026-12-18

- Tag: **maintainer ruling (product direction)**. Answers the MC-12892 "Not decided" item "assistant-initiated first messages" as a direction. Related: #2150.

**Answer, verbatim.** "I want assistant-initiated messages as an optional Hybrid feature. The user should be able to explicitly enable proactive assistant behavior and define appropriate limits, including frequency, quiet hours, allowed triggers and resource usage. An assistant-initiated message within a previously authorized policy should be treated as a requested feature. This does not authorize unsolicited messages when the feature is disabled."

**Decided.** Optional, Hybrid only, explicitly enabled by the user, with user-set limits (frequency, quiet hours, allowed triggers, resource usage). A message inside that policy counts as requested. With the feature disabled, no assistant-initiated message.

**Left open.** The trigger list, defaults and delivery path; this needs a design (policy track).

### MC-13210 — Resource limits and failure handling for background work, 2026-12-18

- Tag: **maintainer ruling (product direction)**. Related: `SUBAGENTS-RESEARCH.md` sections 3 (B3) and 4.1, MC-12894.

**Answer, verbatim.** "I support configurable execution budgets, cancellation, task history, notification controls and a global background-execution kill switch. Evaluate bounded retries for transient failures, particularly for read-only and tool-free operations. Prevent duplicate execution and unintended repeated mutations. If additional user approval is required, the task may pause and notify the user. Routine execution within an already authorized scope should not require unnecessary interaction."

**Decided.** Configurable budgets, cancellation, task history, notification controls and one global kill switch for background execution. No duplicate execution and no unintended repeated mutations. A task that needs further approval may pause and notify. Routine execution inside an authorized scope avoids unnecessary interaction.

**Refines a proposal (records reading).** The research proposal "a missed or failed run is reported once, never retried in a loop" (`SUBAGENTS-RESEARCH.md` B3) is refined: bounded retries for transient failures are to be evaluated, especially for read-only and tool-free work; unbounded retry loops stay excluded (records reading: "bounded" excludes a loop).

**Left open.** The kill switch's default state; budget units and defaults; the retry bound; the missed-run (catch-up) rule.

### MC-13211 — Spec lines 50 and 111 are not permanent prohibitions on authorized background execution; reconciled with MC-12892 and MC-12894, 2026-12-18

- Tag: **maintainer ruling (product direction)** for the clarification; the per-line meaning below is the records session's reconciliation of that ruling with existing entries (labelled). Related: `Agents/RisuTanium-Hybrid-Assistant-v2.md:50` (SR-13) and `:111` (SR-27), `SPEC-RECONCILIATION.md`, MC-12892, MC-12894, MC-123, MC-12743, MC-12745, A3 (#2238).

**Answer, verbatim.** "The following statements in the earlier third-party Hybrid Assistant v2 specification must not be treated as permanent prohibitions on explicitly authorized background execution: No background network services. No background consent or automatic execution on resume. Their original scope concerned unnecessary external dependencies and unintended execution during ordinary application startup or UI restoration. Explicitly configured scheduled tasks and authorized background execution are separate product behaviors. Reconcile those statements with MC-12892, MC-12894 and the current product direction."

**What each line now means (records reconciliation).**

- Line 50, "Do not add silent provider fallback, background network services or new cloud dependencies": an explicitly configured scheduled task or authorized background run may call the user's configured provider (BYOK) while the app is not in the foreground. What still stands: no silent provider fallback (MC-123); no hidden network service the user did not configure; no unnecessary new external dependency. A new external dependency or cloud delivery channel (for example a push service) is not approved by this direction and needs its own maintainer decision (MC-13200). The cloud-dependency part was already superseded in part for web search by MC-12745 and MC-12743.
- Line 111, "No background consent or automatic execution on resume": what still stands: (1) no unintended execution during ordinary application startup, resume or UI restoration: restoring the UI never starts a turn on its own (A3, #2238, never auto-runs a model turn at launch). The catch-up of an explicitly configured schedule that comes due or was missed is scheduled-task behavior governed by its own rule (remaining question Q-R1 in `BACKGROUND-DIRECTION.md`), not by this line; (2) no consent given in the background: a model-generated action is never auto-approved (MC-12894 Q-B2); an LLM approval judge is a separate concept not approved by this direction (records reading, MC-13207). Not covered by the line: an explicitly configured scheduled task firing at its time, and work inside a scope the user authorized beforehand (MC-13207), both separate product behaviors.
- Reconciliation with MC-12892: it said it "amends them only for tool-free scheduled runs and the reminder". Now: the lines yield to all explicitly authorized background execution in this direction (scheduled runs including future scoped read access, sub-runs inside approved scope, proactive messages inside an enabled policy). MC-12892's tool-free scheduled runs remain the first stage.
- Reconciliation with MC-12894: it stands unchanged: keep-alive for the whole run; when approval is needed while hidden, release the keep-alive after a short bound, post a "needs you" notification, never auto-approve; Quick Chat inline reply only into a live process. That last item is not amended by this direction (records reading; a background reply without a live process stays "not decided", MC-12894).
- Records reading: research proposals "a restored or imported schedule never fires until re-confirmed on this device" and "schedules cannot create schedules" are untouched by the direction and remain design defaults, not rulings.

### MC-13212 — How a proposed restriction on background work must be argued; existing invariants preserved, 2026-12-18

- Tag: **maintainer ruling (product direction)**; a review rule for background designs. Related: MC-12896 (governance section 2.1, "least restrictive alternative"), `BACKGROUND-DIRECTION.md` section 3.

**Answer, verbatim.** "If a proposed restriction would prevent a legitimate assistant workflow, identify: 1. The concrete failure scenario. 2. Whether the limitation is imposed by the OS, the current architecture, or product policy. 3. Possible alternative mitigations. 4. The functionality and usability cost. 5. Whether the restriction is temporary or permanent. Preserve existing data-integrity and security invariants while investigating less restrictive ways to satisfy them."

**Effect.** Every background design's Gate 1 packet states these five fields for each restriction it keeps or adds that would prevent a legitimate assistant workflow. Existing data-integrity and security invariants stay in force while less restrictive ways to meet them are investigated. The first table of this kind is `BACKGROUND-DIRECTION.md` section 3.
