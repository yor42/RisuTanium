# MC entries from the govrev session (governance revision: decision provenance, finding classifications, accepted-risk records)

Session block MC-12900..MC-12909, granted by lane A. The adoption of proposal section 2 is lane A's record MC-12896; these entries record only what MC-12896 does not hold. Inputs: `Agents/Audits/RisuTanium-Lane-A-Revision-Proposal.md` section 2 and `Agents/Audits/RisuTanium-Constraints-Audit.md` (sections 10, 16-22, candidates G-1..G-11). Related: #2150. Each statement is tagged by kind (MC-12904).

### MC-12900 — govrev: audit candidates G-7, G-8 and G-10 adopted alongside MC-12896; prior approval never suppresses a security finding; MC-11770 stays closed, 2026-12-18

- Tag: maintainer ruling. Source: AskUserQuestion in the govrev session, 2026-12-18. Exact time: UNKNOWN. These items were first relayed in lane A's staging prompt for this session and are not in MC-12896.
- Question (verbatim): "govrev governance PR: lane A's merged record MC-12896 says you adopted proposal section 2 only. Lane A's brief to this session said you also adopted audit items G-7 (proposals are tagged and never cited as hard constraints), G-8 (designs that add a restriction state how they were weighed against MC-8040 'warn rather than restrict') and G-10 (rulings given in issues get MC entries; wrong MC pointers are fixed by a corrective entry from a records session), plus 'prior approval never suppresses a security finding' and 'MC-11770 stays closed'. The draft writes all of these into gates.md and records.md. Is that right?"
- Answer: "Yes, all adopted (Recommended)". The option text read: "Keep G-7, G-8, G-10, the security rule and MC-11770 in the docs; MC-12900 records your answer here as the source." The recommended label was written by this session. Not chosen: "Only section 2"; "Some of them".
- Maintainer ruling (relayed by lane A in the same staging prompt, paraphrase, not re-asked): parser-facing tokens are not changed, and their consumers are checked first.
- Session evidence (observation, not a ruling or choice): on 2026-12-18 searches of `.claude/scripts`, `.claude/settings*.json`, `.claude/workflow-policy.json`, `.claude/rules`, `.github` and the tracked `Agents/` tree found these consumers: `workflow-control.mjs` and its test use the escalation kind `three-reject` (unchanged); `.github/ISSUE_TEMPLATE/follow-up.yml` names blocks-merge in prose; the archived `Agents/Handoffs/archive/lane-a-pr-check.template.js` reads the three verdict tokens and a SUBSTANTIVE/EDITORIAL `severity` per finding. `.claude/hooks` does not exist.
- G-10 repairs of existing pointers are left to a records session; MC-12899 already corrected the MC-12700 pointer; this PR changes no existing entry.

### MC-12901 — govrev: six finding classifications map onto the unchanged review labels, 2026-12-18

- Tag: design choice (this session), implementing MC-12896. Where: `docs/workflow/gates.md` "Finding classifications".
- Design choice: report names `defect`, `verification-gap`, `new-risk`, `policy-conflict`, `advisory` and `accepted-limitation`. The first three classify SUBSTANTIVE findings; `defect` covers every existing SUBSTANTIVE ground that is not a gap or a new risk, including a breach of a settled ruling. An EDITORIAL finding keeps its label and takes no classification.
- Design choice: `new-risk` keeps the `[REJECT]` token and counts toward the streak; unaffected work continues in the worktree, but the change does not commit or merge while the affected behavior is reachable.
- Design choice: `policy-conflict` means an unresolved choice and is listed under "Maintainer questions", unlabelled, so it neither sets the token nor counts toward the streak, as MC-778 says for a product question the grilling missed; applying that at Gate 2 too is this session's choice. A PR whose diff contains the questioned behavior does not commit or merge until the answer is recorded. `advisory` is listed under non-blocking improvements, as the existing `[APPROVE]` wording does.
- Design choice: an accepted limitation whose invariants hold and whose reopen triggers have not fired yields no finding. Theme-pack capabilities keep the MC-3638 report form (EDITORIAL) and, like any EDITORIAL item, take no classification.
- Design choice: the commit row of the approval matrix and the pre-merge checklist name the open holds.

### MC-12902 — govrev: blocking record, Gate 1 and Gate 2 records, prerequisites and label history, 2026-12-18

- Tag: design choice (this session), implementing MC-12896 (proposal 2.2).
- Design choice: every SUBSTANTIVE finding records contract, input or reachable state, expected and observed or predicted outcome, scope, evidence and a testable closure condition. A missing field is completed, never grounds for dismissal; a fix closes the finding when the condition is met and the contract then holds.
- Design choice: the Gate 1 workflow, boundaries, acceptance checks and known limitations live in the designer's existing Requirements and scope, Acceptance scenarios and Risks and trade-offs sections; `.claude/agents/designer.md` is unchanged, and the Tier 2 designer brief carries the restriction fields. For Tier 0 and Tier 1, Gate 2 compares with the in-session plan or the issue's acceptance text.
- Design choice: a changed label or classification does not reset the round count, the reject streak or the history of the same unresolved issue; moving an open SUBSTANTIVE finding to a non-blocking class states what evidence changed, and a disputed classification takes the arbiter route.

### MC-12903 — govrev: the governance dry run is the worked example in gates.md, 2026-12-18

- Tag: design choice (this session). Three of the four cases come from the adopted proposal 2.3 example; the dry-run framing is proposal section 6 item 1, which stays an unconfirmed proposal.
- Design choice: a permitted create is `accepted-limitation` and cannot block; an unauthorized overwrite breaks an invariant and is a `defect`; a new background caller leaves the invariants intact but breaks the trust assumption and expands authority, so it is `new-risk` and the change does not merge while that path is reachable; an optional extra warning is `advisory`.

### MC-12904 — govrev: where decision provenance, product-restriction fields, the MC-8040 check and the choice-question rule are written, 2026-12-18

- Tag: design choice (this session) on placement and wording; the rules are MC-12896 (proposal 2.1) and MC-12900 (G-7, G-8, G-10).
- Design choice: provenance goes in `docs/workflow/records.md` "Decision provenance"; restriction fields, the MC-8040 check and the question rule go in `docs/workflow/gates.md` "Before Gate 1".
- Design choice: a restriction's authority names its kind; a design choice recorded in an MC entry does not settle product policy. G-7 forbids citing a proposal as a hard constraint or as the authority for an acceptance or rejection criterion; a plan may take an item as a tagged design choice.
- Design choice: MC-8040's ruling text is about workspace security (#1269 T6-G). The check weighs it everywhere, not as a ban (the maintainer kept hard restrictions after weighing it: MC-8861, MC-8863), and it never weighs against enforcing the user's own rules or closing a `defect`.

### MC-12905 — govrev: accepted-risk record fields and reopen rules, 2026-12-18

- Tag: design choice (this session) on placement; the fields and rules are MC-12896 (proposal 2.3, which includes the substance of audit candidates G-1 and G-5).
- Design choice: the record normally lives inside the ruling's MC entry, reusing an existing entry that holds the facts. The fields apply to acceptances recorded from now on; earlier recorded acceptances stay valid as recorded, and a missing field is a records gap, not a finding.
- Design choice: a record covers only the residual risk it names; a security or data-integrity failure it does not name is `defect` or `new-risk` even inside the behavior it covers (MC-12900).
