# Maintainer Product Direction Amendment: Autonomous Execution, Delegated Authority and Human Intervention

Received from the maintainer 2026-12-21 (pasted into lane A; text kept as given). Status: maintainer direction, to be reconciled with the MC log (reconciliation: Agents/Findings-2026-12-21-autonomy-reconciliation.md). Kind: product ruling (direction), not a scope cut.

## 1. Purpose

Clarify the intended product behavior of Scheduled Runs, Always-on Agents, background agents and future autonomous assistant capabilities. Proposals have repeatedly introduced mandatory human intervention during tool execution, even where the feature is meant for autonomous and unattended operation: a possible mismatch between intended capability and implementation. Incorporate this clarification into the existing product direction and reconcile it with applicable maintainer decisions.

## 2. Definition of Autonomous Execution

An assistant can independently perform authorized work from initiation through completion without the user remaining present or answering routine approval requests. This includes: start authorized tasks; evaluate task requirements; select authorized tools; execute authorized operations; perform multiple consecutive tool calls; adapt the execution plan within delegated authority; delegate authorized subtasks; record progress and results; complete the task while the user is absent; report outcomes to the user. Unattended completion of delegated work is an intended product capability. An implementation that routinely requires user intervention during otherwise authorized operations does not satisfy that capability.

## 3. Authorization and Interactive Approval

Distinguish: authorization; interactive approval; persistent delegated authority; task-scoped authority; schedule-scoped authority; workspace-scoped authority; assistant-scoped authority. All operations respect applicable authorization. Authorization may be established in advance through user-configured permissions and delegation policies. Interactive approval is one available mechanism. It must not become a universal prerequisite for every tool invocation or every future execution of an authorized task. An operation already covered by valid delegated authority executes without requesting the same authorization again.

## 4. Scheduled Runs

Scheduled Runs support genuine unattended execution, including authorized tool-bearing tasks. Examples: personalized daily briefings; reading authorized information sources; organizing files within designated folders; creating reports and summaries; maintaining assistant-managed notes; updating authorized task records; recurring administrative work. When creating or configuring a schedule the user should be able to establish the authority required for future executions, including operations on future inputs that do not yet exist (a daily file organization task may be authorized to organize files that arrive tomorrow; approving every future movement would prevent autonomy). The initial tool-free implementation may proceed as planned; tool-free execution is an intermediate capability within the broader roadmap.

## 5. Node Always-on Agents

The intended experience includes server-side execution without an active browser session, a connected client or a continuously available operator. An assistant may be assigned a dedicated server-side workspace and explicitly delegated authority within it. Subject to user configuration it should be able to: read and organize files; create and update assistant-managed documents; maintain task lists and schedules; perform delegated administrative work; execute authorized recurring workflows; coordinate with authorized assistants and subagents; maintain activity records; deliver results when the user reconnects. A disconnected browser or absent user is an expected operating condition. Do not make an active browser connection or interactive approval channel a general prerequisite for autonomous server-side work.

## 6. Configurability First

Apply the existing Configurability First principle to assistant autonomy and tool execution. Users select their preferred level of automation; support conservative interactive workflows and explicitly delegated autonomous workflows. Design dimensions for investigation (not a prescribed schema, no independent setting required for each): assistant identity; execution environment; workspace boundaries; authorized tools; authorized operation classes; schedule or task scope; permission lifetime; file operation restrictions; external communication permissions; resource budgets; model usage budgets; subagent delegation; failure handling; notification preferences; recovery and undo behavior. Optional autonomous capabilities may default to disabled until enabled. Once configured, the application honors the selected authority without silently reverting to mandatory interactive approval.

## 7. Exceptional Operations

Operations outside delegated authority follow the user-configured exception policy. Possible outcomes: deny; skip and continue; defer the affected operation; pause the affected task; notify the user; request additional authorization. The absence of a user response must never implicitly expand authority. Where practical an exceptional operation does not prevent independent authorized portions of a task from completing. Existing restrictions on destructive operations, external transfers and other sensitive capabilities must be reconciled explicitly where this direction requires a policy change. Do not infer blanket authorization for such operations from the existence of autonomous execution.

## 8. Delegation and Subagents

Autonomous execution supports delegation within the authority the user established. A delegated agent may perform authorized work without a separate human approval for every subtask. Delegation must not independently expand the parent task's authority. The initial read-only subagent implementation remains an acceptable milestone. Preserve the future capability of scoped, write-capable delegation for separate design and authorization decisions.

## 9. Implementation and Security Review

Security and data integrity remain important. Distinguish: enforcing user-defined authority; preventing unauthorized privilege expansion; preventing duplicate external effects; maintaining recoverability; providing auditability; requiring human intervention. Human intervention must not be treated as the only acceptable mitigation for an engineering risk. When a proposed mitigation adds mandatory human intervention, document: (1) the concrete failure or threat addressed; (2) the affected product capability; (3) why existing delegated authority cannot cover it; (4) alternative mitigations considered; (5) whether the restriction is externally imposed, temporary, or a proposed product policy; (6) whether the workflow can still complete while the user is absent. Reviewers may reject defective implementations. A proposed change to the intended level of product autonomy requires a maintainer decision.

## 10. Reconciliation of Existing Decisions

Review decisions concerning: per-operation approvals; workspace permissions; file mutations; hidden approval waits; automatic approval judges; unattended reads; scheduled execution; persistent permissions; Node operation; subagent authorization. Distinguish deterministic enforcement of previously delegated authority from model-based automatic approval of an otherwise unauthorized operation. A prohibition on automatic approval is not a prohibition on persistent user-granted authority. An existing interactive approval workflow is not a universal rule for autonomous execution environments. Identify actual conflicts with existing MC rulings. Where a ruling explicitly prohibits behavior this direction requires, return the specific ruling, original scope and proposed amendment to the maintainer. Reuse compatible decisions without reopening them.

## 11. Acceptance Scenarios (target capabilities)

- A, overnight file organization: the user configures a recurring file organization task, grants permission for specified file operations within a designated folder and sleeps. New files arrive after the schedule was created. The assistant organizes authorized files, handles conflicts per policy and reports the outcome without the user approving individual movements.
- B, server-side assistant: the user assigns work to an assistant on a self-hosted Node server and disconnects the browser. The assistant keeps working, creates authorized documents within its workspace and stores the result. The user reconnects later and reviews the completed work.
- C, unattended exception: an autonomous task meets an operation outside its delegated authority. The assistant follows the configured exception policy, preserves the authority boundary and completes independent authorized work where possible.
- D, permission revocation: the user withdraws previously delegated authority. Future operations honor the revocation, including operations belonging to existing schedules and delegated tasks.

## 12. Development Continuity

This establishes intended product direction. It does not require immediate implementation of every autonomous capability, nor authorize a wholesale permission-system rewrite, a new execution host, or changes to unrelated Roleplay behavior. Continue approved development work and staging. Preserve intermediate milestones while tracking the gap between current implementation and the intended final capabilities. Provide a concise reconciliation of existing rulings, current designs and any genuine product decisions still outstanding. Do not initiate another broad audit unless a specific unresolved dependency makes one necessary.
