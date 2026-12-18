> INPUT, not an MC decision: maintainer-supplied document of 2026-12-18, kept byte-for-byte below this header line; nothing in it is a recorded maintainer ruling or an approved plan. Answers are in `Agents/Maintainer-Context.md` (MC-12890 to MC-12899). Authority: see `Agents/README.md`.

# RisuTanium governance and Hybrid Assistant policy revision

**For Lane A, Master Orchestrator · 18 December 2026 · Proposal 1**

## Maintainer brief

I want RisuTanium to support a personal assistant that can remember my preferences, carry out an authorized task and return to casual conversation in the same thread. I also want independent reviewers to keep finding real defects. When several implementations satisfy the agreed safety requirements, I want the usability trade-offs presented to me explicitly.

Please reconcile this proposal with the current repository and prepare a decision packet. I endorse the direction. The individual defaults, exceptions and workflow changes below remain proposals. Record my actual answers separately. Do not cite this document as an approved MC, a new rejection criterion or permission to change runtime behavior.

**First response requested.** Give me the affected active tickets, the decisions already settled by primary records, the smallest remaining set of questions, and your recommended first change. Keep unaffected work moving. Use the current approval matrix for repository actions.

## 1. Evidence and limits

The starting point is *RisuTanium — Product Constraints, Agent Autonomy and Memory Policy Audit*, 18 December 2026, snapshot `4de9325ef`. Use the audit IDs below to locate evidence. Verify the live issue, source, original MC wording and later amendments before changing a contract. The audit was static, sampled verification covered only part of the report, and many complete review verdicts were unavailable.

The audit found no documented rejection based solely on disagreement with an approved product choice. It did find ambiguous decision provenance, missing records, and a proposal described as a hard constraint. Gate 1 also caught a design that conflated retrieval and extraction. Preserve that useful scrutiny. The aim is to make the basis of each blocking decision visible.

| Evidence | Interpretation for planning |
|---|---|
| MC-8040, AUD-116 | Weigh the loss of legitimate workflows when adding user-visible restrictions. Check the original workspace scope before generalizing this principle. |
| MC-3638/3639, audit §§20–22 | The theme-pack process offers a precedent for bounded review. Extending it to other domains requires an explicit ruling. |
| MC-3337, AUD-001–006 | Read-only and mutating calls already have different rules. Several scoped exceptions exist. Verify each capability and transport separately. |
| MC-7191, MC-10740, AUD-003 | Undo shipped. This triggers reconsideration of real-folder write approvals. It does not authorize automatic writes. |
| MC-12540–12545, AUD-016 | Separate the maintainer's grant choices from implementation defaults. Remembered access and permission to mutate are distinct. |
| MC-7881, MC-12701, MC-12780, AUD-046–056 | Earlier LTM deferral, subsequent recall decisions and reply marking concern different questions. Verify the exact scope of each. |
| MC-12700, audit §§1, 14, 15.4 | Original Q1–Q8 and R1–R10 text was missing from the audited records. Preserve uncertainty. Request confirmation only where the missing wording changes a live decision. |

## 2. Governance amendment

### 2.1 Authority and provenance

Keep the existing repository hierarchy. For new records, separate **maintainer ruling**, **design choice**, **review finding**, **orchestrator disposition** and **unconfirmed proposal**. A mixed MC entry may contain several categories. Quote the decisive answer with its question and material caveats, or label a paraphrase. Preserve append-only history through corrective entries and explicit supersession links.

Every proposed product restriction should identify its scope, authority, protected asset, concrete failure, affected normal workflow and least restrictive viable alternative. For a routine implementation detail, one sentence is enough. A reviewer recommendation, default in a specification, test expectation or earlier implementation cannot independently settle product policy.

When asking me to choose, show the existing behavior, the actual consequence of each choice, and which option preserves the current scope. Keep distinct decisions separate. For example, the ability to search past messages and permission to extract durable facts require separate answers.

### 2.2 Gate 1 and Gate 2

Retain the repository's existing verdict vocabulary and escalation counters. Add the following **finding classifications** to review reports. Avoid changing parser-facing tokens until their consumers have been checked.

| Finding | Disposition proposed for approval |
|---|---|
| Correctness, security boundary or data integrity defect | Block under the existing rules. Identify the violated contract and a concrete failure. |
| Material verification gap | Block when required evidence is missing and correctness or safety cannot be established. Name the smallest decisive check. |
| Material new risk | Escalate the affected behavior pending assessment. Describe the new evidence and the change from the previously accepted exposure. |
| Product policy conflict | Route the unresolved choice to the maintainer. Hold only work whose acceptance depends on the answer. |
| Additional hardening or usability improvement | Advisory unless a separate blocking criterion is demonstrated. State benefit and user cost. |
| Previously accepted limitation within scope | Reference its record and verify its invariants. Do not reopen solely because a stricter option exists. |

**Gate 1** should record the expected user workflow, boundaries, acceptance checks and known limitations before implementation. **Gate 2** should compare the actual diff with those requirements and inspect newly introduced behavior. If the implementation reveals a new issue, classify it on the evidence. Preserve existing escalation for repeated substantive rejections. A changed finding label alone cannot reset the history of the same unresolved issue.

For a blocking finding, record the governing contract, input or reachable state, expected and observed or predicted outcome, affected scope, supporting evidence, and a testable closure condition. Permit any fix satisfying that condition. For a proposed new prerequisite, explain why the next stage cannot safely proceed independently.

### 2.3 Accepted risks and temporary restrictions

Use a short record for consequential trade-offs. Reuse an existing MC entry when it already contains these facts.

| Field | What to record |
|---|---|
| Decision and owner | Exact maintainer answer, source, date and scope |
| Intended behavior | User workflow, relevant mode, operation, platform and trust assumptions |
| Residual risk | What can still happen and why the trade-off was accepted |
| Invariants | Conditions that must hold and how they are tested |
| Reopen triggers | New reachable failure, changed trust boundary, expanded authority, materially greater impact, broken invariant or maintainer request |
| Review trigger | For temporary limits, the event and owner responsible for reconsideration |

A new ticket may cite the same risk without reopening it. A materially changed risk must be raised even after prior approval. A prerequisite becoming true triggers review, with the existing behavior retained until a change is authorized.

**Example.** If I approve creation of new files inside a selected directory, a reviewer may still block an overwrite or an escape from the directory. A request to confirm every permitted creation is advisory while the accepted assumptions hold. Evidence that a newly added background process can create files without the agreed user initiation reopens the risk.

## 3. Hybrid memory amendment

Reconcile v2 §§5 and 10, especially V11, with the later decisions. Preserve the objective of excluding file-derived material from unrelated automatic memory. Retire the blanket remainder-of-conversation rule wherever the later ruling supersedes it. Keep the following decisions independent.

| Operation | Proposed behavior |
|---|---|
| Raw retention and manual search | Respect existing retention, profile access and deletion. Allow the user to search their saved history where supported. Treat manual search as a separate feature if absent. |
| Keyword and vector indexing for automatic recall | Filter eligible sources before indexing. Apply equivalent controls during retrieval and index rebuild. Do not automatically embed a manual-search corpus. |
| User messages after a file task | Preserve eligibility for later recall under MC-12701. For post-boundary durable extraction, isolate eligible user text, show the source and require the recorded approval. |
| Assistant replies after exposure | Preserve the current approved marker semantics while identifying the precise authority for sticky exclusion. Evaluate narrower provenance-based eligibility only if file-derived paraphrases can be reliably excluded. |
| Personal LTM in a tool-capable request | Remove the proposed blanket omission in AUD-051. Allow relevant, eligible preferences when LTM is enabled. Advertising a tool alone does not change source eligibility. |
| Workspace conversations | Put W1 to a decision. Recommend project-local recall by default, with explicit user control over personal context entering a workspace and separate consent for information leaving it. |
| Manual notes and automatic extraction | Keep deliberate notes available. Resolve general confirmation requirements separately from the specific post-file approval rule. Do not assume MC-902 covers every Hybrid case. |
| Compaction | Preserve source markers across compaction, save, restore and Continue. Never promote a mixed summary to an independent durable fact. |

Personal preferences may guide a plan but cannot constitute consent. Verify the flow from model context into tool arguments. Show relevant destinations and payloads for sensitive external actions. A model that receives memory can repeat it. Source filtering alone cannot guarantee isolation or detect every user-pasted quotation.

**Release dependency.** Before enabling automatic recall over file-capable histories, demonstrate that producers mark every affected reply and readers preserve the classification through save-whole, continuation, compaction and restore. If coverage is incomplete, hold the affected ingestion path while allowing unrelated features to proceed. Decide legacy unmarked history separately.

## 4. Tool and filesystem authorization amendment

Keep deterministic authorization under user control. MC-11770 closed the separate model-as-approval-judge approach. This proposal does not reopen it.

| Action | Recommended decision |
|---|---|
| Trusted built-in listing, search and reading | Within an explicit applicable grant, follow the existing read policy. Do not trust third-party read-only annotations as proof. |
| New file or folder | Offer opt-in, scoped Create with no overwrite and a finite operation cap. Preserve the current prompt behavior until approved and implemented. |
| Multi-file organization | Allow one user approval for an enumerated, previewed selection. Bind it to exact operations and both endpoints. |
| Existing-file modification | Keep diff review or an explicitly approved, bounded plan. Remembering a root alone never approves a modification. |
| Deletion, external transfer and arbitrary execution | Keep applicable separate approvals. Folder consent does not confer these powers. |
| Cross-volume move | Verify the destination before removing the source. If removal is unauthorized or fails, report a copy and retain the source. |

Apply existing protected-path and native consent checks at execution. Invalidate relevant approvals after revocation, changed arguments, target replacement or profile change. Recheck each item in a batch. Stop new work on cancellation, report committed effects and never retry a completed mutation automatically.

**Resolve Once before proposing batch approval.** MC-12541 currently ends Once at the first approved change and requires a live grant for Undo. A single approval for several changes needs a distinct plan-scoped authorization or an explicit amendment. Show recovery limits before approval. Do not promise Undo after expiry. A binary-safe cross-root transfer also needs separate sizing under MC-8007.

Keep the same conversation when requesting temporary access. Rebuild advertised tools and gate keys together at an authorized request boundary. Preserve workspace locks, existing approval guards and provider-specific streaming behavior. Test the transition back to ordinary chat.

## 5. Lane A decision queue

| Priority | Audit candidates | Requested disposition |
|---|---|---|
| First | G-1, G-3, G-4, G-7, G-8, G-10 | Draft provenance, rejection and reopening rules. Repair misleading pointers by addendum. |
| First | CAND-04–08, 24 | Reconcile B1, M1 and v2 tests with actual rulings before new assumptions become acceptance criteria. |
| First | CAND-01, 02, 14 | Resolve real-folder widening, same-chat access, Remember and batch semantics before affected D1/D2 contracts freeze. |
| Next | CAND-03, 15, 16, 19, 20 | Size streaming, cross-root permissions, binary-safe copy, metadata-only discovery and configurable bounded loops. |
| Separate review | CAND-09–13, 17, 18, 21–23 | Leave plugin trust, MCP, web tools, background autonomy, links, secret exclusions, shell, Iris and CSP unchanged in this revision. |

Apply G-5 to temporary restrictions as they arise. Define materiality and the relevant threat assumptions in each decision. Retain concise evidence for contested rulings without committing private transcripts. Avoid a broad retrospective rewrite of the MC log.

## 6. Verification and handoff

1. **Governance dry run.** Classify a permitted create, an unauthorized overwrite, a new background caller and an optional extra warning. Explain which can block and why.
2. **Memory continuity.** A Korean user states a preference, runs a file task, then states a second independent preference. Verify eligible recall across chats. Seed a unique document marker and confirm its exclusion from unrelated automatic recall, embedding inputs and extracted notes. Check manual search independently.
3. **Preference-aware task.** Ask the assistant to organize files using a remembered preference. Verify the preference reaches the intended model request and the permissions remain unchanged. Inspect actual outbound tool arguments.
4. **Approval scope.** Preview 100 synthetic files, deselect two, change one destination after approval and revoke access mid-run. Confirm that excluded, stale and revoked items cannot execute. Verify accurate partial results and actual Undo availability.
5. **Persistence and regression.** Test restart, deletion, legacy records, restore and stale asynchronous jobs. No restored runtime grants. Preserve RP, Utility, Android and unrelated workflow behavior. Separate mock, native and real-model evidence.

Return a concise table mapping each proposed change to its current authority, affected tickets, exact policy delta, user benefit, residual risk, decision needed and acceptance test. Flag any candidate already resolved on current main. Carry approved changes into design documents, review briefs and tests together. Keep existing repository gates, ticket ownership and merge procedures in force until formally amended.
