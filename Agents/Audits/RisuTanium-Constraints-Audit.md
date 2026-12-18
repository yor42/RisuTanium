> INPUT, not an MC decision: maintainer-supplied document of 2026-12-18, kept byte-for-byte below this header line; nothing in it is a recorded maintainer ruling or an approved plan. Answers are in `Agents/Maintainer-Context.md` (MC-12890 to MC-12899). Authority: see `Agents/README.md`.

# RisuTanium - Product Constraints, Agent Autonomy and Memory Policy Audit

- Date: 2026-12-18 (audit snapshot date; the brief header names 2026-12-18)
- Snapshot audited: origin/main at commit 4de9325ef (merge of PR #2184), read in a read-only worktree. The working repository was not touched.
- Method: 8 read-only area investigations (A tool execution and approvals; B filesystem; C memory; D mode boundaries; E providers, network, plugins, MCP; F desktop and Android OS integration; G1 other constraints plus the v2 spec restriction table; G2 governance provenance), plus lead verification of selected facts against primary source (these WIN over any conflicting area claim), plus an independent doc-verifier sample. Independent doc-verifier sample run 2026-12-18: 50 claims checked, 43 confirmed (4 with nuance), 7 corrected, 0 unsupported, 0 refuted; corrections applied. Not re-checked: most rows of the inventory 'Maintainer-approved' column (8 sampled) and sections 15-22 beyond case study 15.3. Verdicts: VERIFY.md (same folder).
- No code, test or application was executed by any area. Every "ENFORCED IN CODE" label below is a static source read at the snapshot, not a test result.
- Governing principle of this audit: a reviewer recommendation, a designer plan, a test, an implementation comment or an agent assumption is NOT maintainer approval. Maintainer approval is claimed only where a Maintainer-Context entry records the maintainer's own choice (an AskUserQuestion answer, or "maintainer chose/ruled/said"), ideally with a quote. Where an entry only records an agent proposal, an orchestrator ruling or a gate verdict, this document says so.
- This document reports evidence FOR and AGAINST each restriction. It does not defend a restriction because it exists and does not recommend removal for convenience. Residual risk alone is not proof a decision is defective; prior approval does not suppress a newly found vulnerability. Section 12 presents alternatives neutrally and decides nothing.

## Glossary for an outside reader

- RisuTanium: an Android-first personal fork of RisuAI (a role-play chat client), maintained by one maintainer, delivered as one ticket = one GitHub issue = one pull request. It has not had a public release; the Android MVP holds live data (MC-011, MC-350).
- MC (Maintainer-Context decision entry): an entry in the append-only decision log `Agents/Maintainer-Context.md` (and pending files in `Agents/mc/*.md`). Entry text records maintainer choices, but some entries mix maintainer rulings with agent design choices without marking which sentence is which (example: MC-12540).
- Gate 1: independent plan review before implementation (Tier 2 changes). Gate 2: independent post-implementation review. Outcomes are [APPROVE], [REJECT] (substantive design/logic/data-safety/test correction) and [EDITORIAL] (documentation/comment correction). Three consecutive substantive [REJECT] rounds require a senior-advisor escalation (docs/workflow/gates.md).
- Lane A: the coordinating agent session that sizes tickets, records decisions and merges PRs; each ticket runs in its own session. "Orchestrator" is the agent routing work inside a session; an "orchestrator ruling" is NOT a maintainer decision.
- AskUserQuestion: the tool through which an agent session asks the maintainer a multiple-choice question; its answer is the strongest form of recorded maintainer approval. The option labelled "(Recommended)" is authored by the asking agent session, not by the maintainer.
- RP: role-play chat (the upstream product's main mode). Utility: a task-oriented assistant mode with no RP features (no persona, character, lorebook or RP memory); it can use a workspace. Hybrid: Utility plus a persona on one shared engine (MC-7884). Iris: a separate RP-side assistant surface that reads the open character and its chat and proposes edits as cards the user applies. Persistent Assistant: Hybrid identity records added by stage A1 (PR #2166). Quick Chat: a proposed compact entry point (desktop global shortcut, Android notification idea); no code exists.
- Workspace: either an in-app virtual file set (all platforms) or such a workspace bound to one real folder (desktop only). Folder grant: the designed (not built) separate authority of Hybrid v2 stage D1.
- ChroMemory: the RP long-term-memory engine. LTM: long-term memory. BYOK: bring your own key (the user supplies provider keys). `.bin`: the upstream-compatible backup; `.rtb`: the fork's encrypted backup.
- v2 spec: `Agents/RisuTanium-Hybrid-Assistant-v2.md`, a third-party reviewer and advisor proposal issued 2026-12-17. Issue #2150 (the tracker) states: "Every default in it is a proposal, not an MC decision."
- Decision-process classes used per constraint (from the audit brief): D1 maintainer-initiated; D2 maintainer chose among options; D3 reviewer-recommended, voluntarily accepted; D4 accepted after blocking review objections; D5 prerequisite for a later stage; D6 expanded beyond original scope by later reviews; D7 temporary compromise later treated as permanent; D8 provenance unknown.
- Origin codes: M maintainer decision; A architectural limit; S product security or data-integrity requirement; I inherited or historical; P agent proposal or conservative default; R reviewer recommendation; E external platform limit; U unclear.
- Status codes: EIC enforced in code; ABNI approved but not implemented; DOC documented only; PROP proposed; TMP temporary MVP restriction; ASSUMED assumed by agents; SUPERSEDED; UNKNOWN. Evidence labels: EXPLICIT (quoted text says it), INFERENCE (auditor reading), MISSING (primary record not found).

---

## 1. Executive summary

1. There is no maintainer decision requiring human approval before EVERY tool invocation. The decisive ruling (MC-3337, 2026-11-21, AskUserQuestion) says: "Read-only tools run without a prompt. Every mutating tool call prompts". Approval is by capability class (`toolCapability.ts`), with four widening scopes already shipped: saved per-workspace per-tool "always" (MC-3371, MC-3409), "allow for this reply" (MC-7850), "allow this server for this conversation" (MC-3413) and per-script hash-bound approval (MC-9903/9907). Source: AUD-001, AUD-002, AUD-004 to AUD-006.
2. Most restrictions in the shipped product are explicit maintainer choices recorded as AskUserQuestion answers (decision class D2). Many chosen options carry the agent-authored "(Recommended)" label; the maintainer also chose NON-recommended options in several places: network shares and WSL binding (MC-8009(6)), wider hook events (MC-8524), sanitized Markdown later (MC-11881), Q3 Remember in release 1, Q8 Utility included, MC-12701 Ask B1 YES, and the MC-8040 free-text principle (counted by area G2 in lines 45300-53700 of the log: 5 non-recommended choices in the Utility/Hybrid area; the regex cannot find every phrasing, so PARTIAL).
3. The Hybrid v2 spec is a third-party proposal. Only these are maintainer-decided: the maintainer rulings in the #2150 preamble, MC-12701 and MC-12702 (tagged maintainer ruling), MC-12540 to MC-12544 (tagged maintainer rulings, mixed with design choices), MC-12780 and MC-12550, and the D-01..D-29 answers marked "maintainer" in D1-DESIGN.md (CAMPAIGN-MAP.md:5; lead-verified V13). MC-12700 is a pointer (Tag: pointer) to answers that are not in the repository; MC-12703 is tagged 'scope and scheduling' and names no maintainer choice; MC-12545 is tagged 'session finding, no maintainer question'. Rows marked "default" or "design" (D-07 to D-18, D-22 to D-25) are agent proposals not individually put to the maintainer.
4. Lead-verified record defects: MC-12700 says the Q1-Q8 answers "are recorded in the preamble of issue #2150 and in the sizing documents", but the #2150 body contains no Q1-Q8 answers and its only comment is a Quick Chat idea (V2). Only Q3 (Remember in v1) and Q8 (Utility included) are known to differ from the recommendations. MC-12704 to MC-12709 do not exist on origin/main (V3). The maintainer's verbatim Q6 memory requirements (R1-R10) and the Q1-Q8 text are MISSING from the repository.
5. Clearest "temporary restriction treated as permanent" candidate: MC-7191 (2026-12-04) says real-folder writes prompt on every call and "'Allow for this reply' and a saved 'always' for real-folder writes arrive only after undo ships". Undo shipped; code still has `folder-write: always:false, elevate:false`; no later MC re-asks whether the 'until undo ships' condition is met; MC-10740 (2026-12-11) generally confirms the 2026-12-04 elevation/class rulings without naming the condition. Whether the maintainer wants the deferral kept is UNKNOWN (AUD-003, CAND-01). The same "once or deny" card was carried into Hybrid (MC-11880/11882) and into the D1 design restatement R(9) citing MC-3375.
6. Personal long-term memory for Hybrid is NOT prohibited anywhere. MC-7881 (2026-12-05, "Not yet (Recommended)") is a deferral "decided later on measured need"; the 2026-12-17 campaign builds it, and no MC formally amends MC-7881. Nothing of Hybrid LTM exists in code on main (AUD-046).
7. There is no maintainer decision barring recall after tool use. The file-exposure rule began as a third-party spec proposal ("exclude the remainder of that conversation"), was rejected by the maintainer in its marker options (Q6, known only through lane A's paraphrase), and then narrowed by MC-12701 (Ask B1 YES, "NOT the evaluation's recommendation. Only the file text itself is excluded from other chats' recall") and MC-12780 ("Only on replies"). What survives is assistant-turn exclusion at or after the first marked turn, a designer mechanism built from maintainer requirements, not yet in main code (PR #2200 open) (AUD-047 to AUD-049).
8. "Do not send personal LTM in a tool-enabled request by default" (AUD-051) has no maintainer ruling, no MC, no stated rationale in the spec, and no reviewer objection recorded. It is a spec proposal carried into test contracts. "Workspace chats excluded from automatic memory (W1)" (AUD-050) is a designer assumption explicitly recorded as "never asked".
9. Items with unknown provenance (class D8) that currently shape behavior: the workspace lock after the first turn (AUD-012), the Hybrid no-workspace-no-tools baseline MC-7193 (entry names no maintainer choice, V11), the 64 KiB / 1000 / 5000 / 32 MiB / 5 s folder read and walk numbers (AUD-032), the "even inward" link refusal (AUD-029), whether the maintainer ever read the final secret-floor list (AUD-027), who accepted "no CSP" (AUD-083), and why the shell allowlist is exactly node/npm/docker/uvx (AUD-087).
10. Never decided (neither prohibited nor approved): a built-in web search/fetch/browser tool for the assistant (AUD-075); desktop tray, autostart and close-to-background behavior (AUD-089); assistant-initiated first messages; a clipboard tool; a native desktop notification plugin; MCP availability to a workspace-free Hybrid chat with granted folders. The maintainer's own recent requests (#2177, #2178 research, #2192 reminder, #2194 tool-free scheduled runs) point toward more autonomy, not less, but none is implemented.
11. The auto-approve question: the approval slot is inert (constant abstain), the maintainer closed #1282 as not planned on 2026-12-12 ("a local model is not yet a trustworthy auto-approve judge", MC-11770). Evidence cuts both ways: the maintainer had ruled toward shipping auto-approve with disclosure (MC-12760 heading "ship auto-approve with disclosure", maintainer ruling 2026-12-05, folded 2026-12-18; MC-12764 Q1, 2026-12-07, turned the zero-false-approve bar into a reported number that no longer gates shipping, superseding MC-7860's "never shipped from this eval"). The current absence of auto-approve follows the measured eval failure (best arm 12 false approves of 470) and the maintainer's closure of #1282 (MC-11770), not a standing ban (AUD-014).
12. Governance findings (Sections 15-22): no Gate 1/Gate 2 [REJECT] whose substance is "I disagree with an approved product decision" was found in the summaries available; rejects state concrete defects. Limitation: most full verdict texts were session scratch and are not in the repository. The documented risk-acceptance mechanism is rudimentary: one clause (`gates.md:37`) plus a theme-pack-only regime (MC-3638). The words "threat model" occur nowhere in the workflow documents; "security" and "materially worse" are undefined. Of the accepted-residual re-raises found (8.3 short-name alias; network/WSL folders) each carried new concrete evidence and went back to the maintainer, who chose.
13. Two conflicting area claims are shown rather than resolved (Section 10): whether non-streamed workspace runs are an architectural necessity (area A, quoting MC-3412's stated premise) or an outdated premise (area D, code at request/openAI/requests.ts and google.ts; later traced: OpenAI-compatible, Google and Responses stream tool rounds, Anthropic forces non-stream, Vertex untraced), and the count of Gate 1 rejects for D1 (three in D1-DESIGN/MC-12545; the MC-12543 tag says "two" about the network scope and is not shown to conflict).
14. Total inventoried constraints: 116 (AUD-001 to AUD-116), merged from 8 areas after de-duplication; local area IDs are retained in the table.

---

## 2. Complete constraint inventory

### 2.1 Legend

Maintainer-approved: Y = explicit AskUserQuestion answer or maintainer words recorded; P = partial (some sentences or the package confirmed, not this line); N = no approval found; U = provenance unknown; n/a = a platform fact or process rule needing none. Configurable: "Yes now" = the user can configure it today; "Partly"; "No"; "Possible" = technically could be, no decision considered it; "n/a". Area-local IDs: A-nn (area A), B-nn and P-nn (area B), C-nn (area C), D-nn and R-n (area D), E-nn (area E), F-nn (area F), G1-nn (area G1), G2-nn (area G2). Sources are abbreviated; full citations are in the detail blocks and Section 13.

### 2.2 Table

| ID | Constraint | Origin | Status | Scope | Maintainer-approved | Configurable | Source |
|---|---|---|---|---|---|---|---|
| AUD-001 | Read-only tools run without a prompt | M | EIC | all modes; operation class | Y | Possible | A-01, B-11; MC-3337, MC-8009(1) |
| AUD-002 | Every mutating tool call prompts at one choke point, app-wide | M,S | EIC | all modes | Y | Partly (AUD-004..006) | A-02, D-12; MC-3337, MC-912 |
| AUD-003 | Real-folder writes, moves, deletes: allow once or deny on every call, no "always", no "this reply" | M(conditional),I | EIC; widening ABNI/deferred | Utility and Hybrid with a bound real folder; desktop | P | Possible | A-03, B-12; MC-7191, MC-7850, MC-11880/11882 |
| AUD-004 | Saved per-workspace, per-tool "always" grant (4 classes only) | M | EIC | virtual workspace, workspace MCP, stdio | Y | Yes now (revocable) | A-04; MC-3371, MC-3409, MC-7190 |
| AUD-005 | "Allow for this reply" per-run allowance | M,P | EIC | workspace-write/delete/server classes | P | n/a | A-05; MC-7192, MC-7850..7852, MC-7992 |
| AUD-006 | Third-party MCP/plugin/stdio tools prompt; server-per-chat grant, memory only | M,S | EIC | modules, plugins, workspace servers | Y | Partly | A-06, E-04; MC-3375, MC-3413, MC-7992..7994, MC-8680 |
| AUD-007 | #1265 policy block MC-7190..7198 of mixed provenance | M,P | DOC | Utility/Hybrid approval policy | P | n/a | A-07; MC-7197, MC-7198, MC-10740 |
| AUD-008 | Instruction-file writes always ask, never widened | S,R | EIC | workspaces | P | Possible | A-08; MC-7190; toolCapability.ts:65 |
| AUD-009 | Outside a workspace, mutating tools are once-or-deny and nothing is saved | M,I | EIC (reversed for granted folders: ABNI) | RP chat internal tools, memory write | Y | Possible | A-09; MC-3375, MC-3413 |
| AUD-010 | Workspace-free Hybrid/Utility offer no file, folder, skill or MCP tools | M(Utility),U(Hybrid),A | EIC; narrow reversal ABNI | Utility, Hybrid | P | Via grants only | A-10, B-20, D-08, E-02; MC-3374, MC-7193, MC-7213, MC-7473, MC-9281, MC-11921, MC-12540 |
| AUD-011 | Workspace-bound runs are non-streamed | M,A(premise outdated for 3 of 4 traced formats) | EIC; TMP by wording | Utility/Hybrid workspace runs | Y | Possible | A-11, D R-3; MC-3412 |
| AUD-012 | Workspace, mode and assistant choice lock after the first turn | U,A | EIC | Utility/Hybrid | P (one-or-none Y, lock N) | No | A-12, B-02, D-07; MC-3374; utilityConversation.svelte.ts:356-374 |
| AUD-013 | 25-round turn cap, 5-consecutive-error cap, per-conversation token cap | M | EIC | tool loops | Y | Token cap yes; others no | A-13, D-13; MC-1009, MC-7170, MC-7203, MC-7204 |
| AUD-014 | No automatic approval; approval slot is inert | M,S | EIC | all modes | Y | No | A-14, E-18; MC-7180, MC-7860, MC-7980, MC-8850, MC-11770 |
| AUD-015 | Iris cannot edit; propose-then-apply cards | M | EIC | Iris | Y | Possible | A-15; MC-6890, MC-7060, MC-7072 |
| AUD-016 | Hybrid v2 D1 folder grants: native registry, rights, Once/Session/Remember, per-mutation card (design) | M,P | ABNI | Hybrid (Utility per Q8); Windows desktop | P | Yes (narrow in place) | A-16, P-01, P-02; MC-12540..12545; D1-DESIGN.md |
| AUD-017 | No background, scheduled, proactive or unattended runs exist; policy for them undecided | A,E,P | DOC/PROP; part never decided | Android, desktop | N (partial issue-text rulings) | Proposed | A-17, D-17, F-12, F-15, G1-06; #2177, #2178, #2192, #2194, #2195 |
| AUD-018 | Quick Chat (desktop shortcut, Android notification): no code; tool-free/no-grant limits proposed | M(partial),P | PROP | desktop; Android idea | P (issue text only) | Proposed | A-18, D-16, F-05; #2198, #2195, #2161 |
| AUD-019 | stdio spawn and script execution need user consent | M,S | EIC | desktop MCP stdio; workspace scripts | Y | Partly | A-19, E-05; MC-873, MC-877, MC-883, MC-9735, MC-12702 |
| AUD-020 | Approval audit; saved grants cleared on restore/replace import; not in .bin/.rtb | M,S | EIC | all | Y | n/a | A-20; MC-3415, MC-7194, MC-12544 |
| AUD-021 | Workspace is an in-app copy of files, not the real disk | M | EIC | all platforms; Utility/Hybrid | Y | No on Android/web | B-01; MC-3336, MC-3369 |
| AUD-022 | In-app workspace limits (1 MiB file, 25 MiB, 500 files, text only, final deletes) | M | EIC | virtual workspace | Y | Possible | B-24; MC-3372, MC-3373, MC-3377 |
| AUD-023 | Real folders only in the desktop Tauri build; none on Android, web or Node | M,A | EIC | desktop yes; Android/web/Node no | Y | No | B-03, B-23, D-10; MC-8003, MC-8009(11) |
| AUD-024 | One real folder per workspace; same folder never bound twice; nesting refused | M | EIC (TS side); kept for D1 | Utility/Hybrid workspaces | Y | Partly | B-04, P-03; MC-8004, MC-8008(1), MC-12540 |
| AUD-025 | Bind refusals: drive roots, home directory, app data, secret directories; no override | M,S | EIC | desktop | Y (twice) | Partly (app-data no) | B-05; MC-8008(4), MC-8863, MC-8040 |
| AUD-026 | Only the native dialog can add a root; the page can narrow, never widen | S,A | EIC | desktop | P (residual Y) | No | B-06, P-05; MC-8009(12), MC-12542 |
| AUD-027 | Secret "floor": names no folder tool may read, list, search, write, move or delete | M,S | EIC | desktop folders | Y (three times); final list U | Possible (declined) | B-07; MC-8002, MC-8009(1), MC-8861 |
| AUD-028 | `.git` handling: no write/delete/move into `.git`; search skips `.git`, `node_modules` | M,P | EIC | desktop folders | Y | Possible | B-08; MC-7197, MC-8007 |
| AUD-029 | Symlinks, junctions and reparse points never followed, even inward | M(broad),A/P(mechanism) | EIC | desktop folders | P | Possible | B-09; MC-7197; PLAN.md:124 |
| AUD-030 | Path grammar and exact on-disk name rule | A,S,M | EIC | desktop folders | P | No | B-10; MC-8009(5) |
| AUD-031 | Folder tools are text only (binary listed, not read or written) | M,I | EIC (TS layer) | desktop folders | Y | Possible | B-13; MC-8007, MC-3372 |
| AUD-032 | Size and volume caps (read 64 KiB per call, list 1000, walk 5000 files/32 MiB/5 s, undo 50/5 MiB/50 MiB/30 d) | M(undo),A/P | EIC | desktop folders | P | Possible | B-14; MC-8001, MC-3373 |
| AUD-033 | Folder operation surface: no copy, no mkdir, no directory move/delete, same-root no-replace moves | A,P | EIC (absence) | desktop folders | N (no decision against) | n/a | B-15; MC-8006 |
| AUD-034 | Delete or overwrite saves a pre-image so Undo can restore; no recursive delete | M | EIC | desktop folders | Y | Possible | B-16; MC-8000, MC-8008(2,3), MC-12541 |
| AUD-035 | Network shares, mapped drives, WSL: allowed today; D1 narrows (one share, WSL refused, "this PC" refused) | M | EIC (allowed); narrowing ABNI | desktop folders | Y | No | B-17, P-04; MC-8009(6), MC-12543, MC-12545 |
| AUD-036 | Cloud online-only files treated as ordinary files | M | EIC | desktop folders | Y | Possible | B-18; MC-8009(7), MC-9294 |
| AUD-037 | Folder binding is device-local, persistent, never in backups; restore leaves it inert | M,S | EIC | desktop | Y | No | B-19; MC-8005, MC-3415, MC-350 |
| AUD-038 | Per-workspace user deny rules (denyTools, denyPaths, denyAllPaths) and hooks | M | EIC | Utility/Hybrid workspaces | Y | Yes now | B-21; MC-7197, MC-8040 |
| AUD-039 | Android has no real-folder access; SAF unscheduled | M,A,E | EIC (absence); SAF design PROP | Android | Y (defer); design N | n/a | B-22, P-11; MC-8003, MC-11171, #1920, #2126 |
| AUD-040 | Inherited upstream `internal:fs` module and page fs scope | I | EIC | RP/module chats; desktop/Android page scope | n/a | Partly | B-25; toolCapability.ts:127-144 |
| AUD-041 | Spec D2: dynamic folder requests in ordinary chat, advertised set rebuilt per boundary | P,R | PROP | Hybrid | N | n/a | P-06; spec :145-154 |
| AUD-042 | Spec D3: cross-root copy/move; Delete required on source for cross-root move | P | PROP | Hybrid | N | n/a | P-07; spec :158-169 |
| AUD-043 | Spec D4: drive-level metadata discovery; drive roots stay ineligible for grants | P | PROP | Hybrid | N | n/a | P-08; spec :175-177 |
| AUD-044 | Spec: no Execute right; remembering never auto-approves; default Once; separate destructive approval | P then M(partial) | PROP / partly ABNI | Hybrid grants | P | n/a | P-09, F-04; spec :131; MC-12540 |
| AUD-045 | Spec: Windows-validated only; verify other desktops before advertising | P | PROP | desktop rollout | N | n/a | P-10; MC-8009(11) |
| AUD-046 | Hybrid gets no automatic long-term memory yet (deferral) | M | EIC (absence); superseded in intent, never formally amended | Hybrid/Utility | Y (deferral only) | Per-assistant flag planned | C-01, D-05; MC-7881 |
| AUD-047 | Assistant turns at or after the first file-context mark are never retrieval sources | M(requirements via paraphrase),P | ABNI (reader only in open PR #2200) | Hybrid, stage M1 | P | Possible | C-02; MC-12701 Ask A; M1-RESIZE.md |
| AUD-048 | User messages after a file task remain retrievable (relaxation) | M | ABNI | Hybrid LTM | Y | n/a | C-03; MC-12701 Ask B1 |
| AUD-049 | Conversation-wide sticky taint of user text (proposal, rejected) | 3P spec, P | SUPERSEDED for user text | Hybrid LTM | Y (rejection) | n/a | C-04; MC-12701; ASSIST-SIZING decisions 5-7 |
| AUD-050 | Workspace-bound chats excluded from automatic memory (W1) | P,A | ASSUMED | Hybrid LTM | N | Possible | C-05; M1-RESIZE.md:223 |
| AUD-051 | No personal LTM in a tool-enabled request by default | P/R (spec) | PROP | Hybrid LTM injection | N | Possible | C-06; spec :91; MEMQC-SIZING |
| AUD-052 | LTM candidates limited to same profile and assistant; unbound, other modes, unsaved excluded | M(partial),P | PROP/ABNI | Hybrid LTM | P | n/a | C-07; MC-12552 |
| AUD-053 | Only user-confirmed information is a durable personal fact (spec) vs MC-902 "does not mandate review" | 3P spec, P | PROP; conflict open | Hybrid LTM extraction | N (B2 for post-file text: Y) | Possible | C-08, G1-11; MC-902, MC-12701 Ask B2 |
| AUD-054 | Tool calls, results, credentials, internal instructions are never memory sources | M(R2),A | EIC for storage; retrieval PROP | Hybrid LTM | P | n/a | C-09; MC-7924 |
| AUD-055 | Compaction: summaries never memory sources; memory never enters compaction | M(R8),S | DOC/PROP | Hybrid | P | n/a | C-10; MC-7202, MC-7887 |
| AUD-056 | Fail-closed provenance; unmarked legacy chats count as clean (L1, unasked) | S,P | PROP; ASSUMED (L1) | Hybrid LTM | N | n/a | C-11; MEMQC-SIZING sec 9 |
| AUD-057 | Deletion, suppression and invalidation rules for notes | I,P | DOC/PROP | Hybrid LTM | N | n/a | C-12; spec B1; MC-12553 |
| AUD-058 | No backfill or silent ingestion of old history | M(partial),S | ABNI/PROP | Hybrid LTM | P | n/a | C-13; MC-12552 |
| AUD-059 | Manual conversation search over Hybrid/Utility history: unspecified | U | no feature, no rule | Hybrid/Utility | N | n/a | C-14 |
| AUD-060 | Utility/Hybrid visible only in desktop or Android app on a writable store2 profile | M,A | EIC | all platforms | Y | Possible | D-01; MC-3370 |
| AUD-061 | Utility/Hybrid prompt contains nothing from a character, user persona, lorebook or the chat | M | EIC | Utility/Hybrid | Y | Possible | D-02, R-6; MC-933(6), MC-937(1) |
| AUD-062 | Utility/Hybrid accept four request formats; plugin model providers refused | M | EIC | Utility/Hybrid | Y (Hybrid by sharing: inference) | Possible | D-03, E-16; MC-933(4), MC-937 |
| AUD-063 | Plugin interceptors skipped for Hybrid, Utility with tools, and Iris | M | EIC | Hybrid, Utility, Iris | Y | Possible | D-04, E-22; MC-3378, MC-6895, MC-7886 |
| AUD-064 | Mode switch only on an empty conversation; no RP to Hybrid conversion | M(switch),A | EIC | Utility/Hybrid | Y (switch); N (conversion) | No | D-06; MC-7888 |
| AUD-065 | Workspace tool surface and per-mode advertisement (seven tools, read_skill, folder, scripts, servers) | M | EIC | Utility/Hybrid | Y | Partly | D-09; MC-3337, MC-7990, MC-9736, MC-11880 |
| AUD-066 | Hybrid reads no characters or lorebooks until a "picked scope" stage | M | EIC (absence); stage ABNI | Hybrid | Y | Planned | D-05; MC-7882 |
| AUD-067 | Persistent Assistant: Hybrid-only identity, cap 100, data and lifecycle only | M(A1 rulings),P | EIC (data); UI not built | Hybrid | P | Yes (planned UI) | D-15; MC-12550..12558 |
| AUD-068 | Iris is a separate surface limited to the open character; relation to Utility revisited "after Hybrid ships" | M | EIC; review promised, no record | Iris | Y | Possible | D-14; MC-6893, MC-6897, MC-7883 |
| AUD-069 | MCP is supported for Utility/Hybrid workspaces (reversal of MC-3338) with consent | M | EIC | Utility/Hybrid with workspace; RP via modules | Y | Yes now | E-01; MC-7990, MC-3338 |
| AUD-070 | stdio MCP/spawn only on desktop; Android and web refuse | E,A,M | EIC | Android, web, Node | n/a/Y (listed desktop-only) | No | E-03, D-11, F-02; MC-7990 |
| AUD-071 | Native private-network block for plugins, card Lua and MCP (not for provider requests) | M,S | EIC | plugins, cards, MCP | Y | Yes now (warned toggle) | E-06; MC-878, MC-898, MC-7995 |
| AUD-072 | Cross-host redirects refused for library MCP servers | M,S | EIC | MCP | Y | No | E-07; MC-7995 |
| AUD-073 | Caps on untrusted MCP server text and results | M,S,A | EIC | MCP | Y | No (constants) | E-08; MC-7999 |
| AUD-074 | MCP secrets travel only in encrypted .rtb; MCP modules refused at share points | M,S | EIC | backup, sharing | Y | n/a | E-09; MC-7996, MC-2955 |
| AUD-075 | No built-in web search/fetch/browser tool for Utility or Hybrid (never decided) | U | UNKNOWN / never decided | Utility, Hybrid | N | n/a | E-10, E-11, E-27; MC-3375; #2167 |
| AUD-076 | External-integration network rules (TTS key to non-default endpoint refused; Python sidecar confirm) | M,S | EIC | TTS, sidecar | Y | n/a | E-12; MC-883 Q5, MC-898 Q5 |
| AUD-077 | BYOK provider routing is unrestricted by the net policy; Android release cleartext limit | M,E | EIC | provider requests | Y | n/a | E-13, E-14; MC-898 Q1, MC-1518, MC-12750 |
| AUD-078 | Provider fallback list (RP); spec "no silent provider fallback" for Hybrid | M(RP),P(spec) | EIC (RP); PROP | RP; Hybrid | Y (RP); N (spec) | n/a | E-15; MC-123 |
| AUD-079 | Embedding and auxiliary provider rules (API first, keyword-only fallback, disclosed) | M | EIC | RP memory | Y | n/a | E-17; MC-2657, MC-2814, MC-8072 |
| AUD-080 | V2.1 and V2 plugin execution retired; data kept byte-for-byte | M,S | EIC | all modes | Y | No | E-19; MC-349, MC-504, MC-1714 |
| AUD-081 | V3 plugin permission model (db/dbWrite, reconfirm schedule, restore clears grants) | M,S | EIC | plugins | Y | Yes now | E-20; MC-1077, MC-883, MC-2047 |
| AUD-082 | V3 plugin sandbox (srcdoc iframe, no same-origin) and opt-in Worker; no hard hook time budget | I,M | EIC | plugins | Y (placement) | Partly | E-21; MC-9891..9893 |
| AUD-083 | No Content-Security-Policy configured | A,P,I | EIC (absence) | desktop WebView | P / TODO(evidence) | n/a | E-23; MC-898 item 9; tauri.conf.json:85 |
| AUD-084 | Trigger-Lua 5 s cap (always on); workspace scripts are pure, no network, hash-approved | M,S,A | EIC | RP cards; workspace scripts | Y | No (setting declined) | E-24; MC-10440/10442, MC-8520, MC-8522, MC-8523 |
| AUD-085 | Hooks are declarative rules only; refuse or add context, never approve | M | EIC | Utility/Hybrid | Y | Possible | E-25; MC-8520, MC-7980 |
| AUD-086 | Dev-agent rules (invalid-host proofs, no Realm requests, synthetic fixtures) are NOT product restrictions | P,I | n/a (process) | dev agents | n/a | n/a | E-26; docs/workflow/live-checks.md:111 |
| AUD-087 | Desktop shell allowlist: node, npm, docker, uvx, npx with any args, main window only | I,M,S | EIC | desktop | P | Possible | F-01; MC-873, MC-9380, MC-12542 |
| AUD-088 | Skill scripts and instruction text never run programs or change the tool set | M | EIC | Utility/Hybrid | Y | No | F-03; MC-3338, MC-3376 |
| AUD-089 | No tray, autostart, close-to-background; closing the window ends runs (never decided) | U,A | UNKNOWN | desktop | N | n/a | F-06 |
| AUD-090 | One application window; one save loop | A,I | EIC | desktop | n/a | No | F-07; lib.rs:743 |
| AUD-091 | Single instance; second launch focuses first | I,A | EIC (known defect) | desktop | N | n/a | F-08; lib.rs:933-942 |
| AUD-092 | Clipboard via WebView only, user gesture, no read, honest failure | E,M,P | EIC | all | P | n/a | F-09; MC at ~34094 |
| AUD-093 | Android reply notification and keep-alive foreground service | M,E | EIC; Utility/Hybrid coverage ABNI | Android | Y | Partly | F-10, F-15; MC-260, MC-3309 |
| AUD-094 | Desktop notifications use the WebView Notification API only | I,A | EIC | desktop | n/a | Yes now (setting) | F-11 |
| AUD-095 | Desktop updater: signed releases only, user must click install | M,S | EIC | desktop | Y | n/a | F-13; MC-3233 |
| AUD-096 | URL opener limited to http, https, mailto, tel; deep-link schemes | I,M | EIC | all | n/a | No | F-14 |
| AUD-097 | Spec: "a dedicated Local-only policy remains out of scope" (attributed to the maintainer) | U | DOC | Hybrid | U | n/a | G1 row 1; RECON.md:159 |
| AUD-098 | Spec: selecting a folder never imports AGENTS.md, skills, scripts, hooks, MCP, workspace settings | I,M | partly ABNI | Hybrid grants | Y (via MC-7213, MC-8009(14), MC-3376) | No | G1 row 5 |
| AUD-099 | Spec: a bound conversation does not inherit personal folder grants | P | PROP (partly ruled: overlap rejected) | Hybrid | P | n/a | G1 row 6; MC-12540 overlap sentence |
| AUD-100 | Spec: Utility stays persona-free; temporary folder access only in an explicitly enabled workspace-free task | P,M(Q8) | PROP; Q8 included, text unrecoverable | Utility | P | n/a | G1 row 7 |
| AUD-101 | Spec: RP and Iris gain no access; selection, memory, prompts, imports, shortcuts, tool output can never grant authority | I,S,P | DOC/PROP | RP, Iris, Hybrid | P | n/a | G1 rows 8-9 |
| AUD-102 | Spec: BYOK retained; no silent provider fallback, background network services or new cloud dependencies | P | DOC | Hybrid | N | n/a | G1 row 11; spec :50 |
| AUD-103 | Spec: startup resume opt-in; never auto-send, rebind a workspace, replay a tool; no background consent on resume | P | PROP | Hybrid, Quick Chat | N | n/a | G1 row 14; spec :77, :111 |
| AUD-104 | Spec: chats unbound on migration; deletion revokes grants and removes LTM but keeps raw history | P,M(partial) | A1 merged; rest unverified | Hybrid | P | n/a | G1 row 15; MC-12552 |
| AUD-105 | Spec: fail closed on ambiguity; recheck identity, links, mounts before each use | P,S | PROP; D1 design adopted a mix | Hybrid grants | P | n/a | G1 row 31; MC-8040 tension |
| AUD-106 | Spec: Undo "cannot overwrite a subsequent edit" (conflicts with MC-8008(2) and D-10) | P | PROP; conflict | Hybrid D3 | N | n/a | G1 row 34 |
| AUD-107 | Spec: binary-safe copy, synthetic PDFs, no bytes in prompts (conflicts with MC-8007 text-only) | P | PROP; conflict | Hybrid D3 | N | n/a | G1 row 35 |
| AUD-108 | Upstream compatibility and named .bin leave-out warnings; oversize omitted after confirm | M | EIC per MC | all modes, backups | Y | n/a | G1-01; MC-175, MC-223, MC-774 |
| AUD-109 | Storage format: automatic forward migration; unreadable data kept, never overwritten | M,S | EIC | persisted kinds | Y | n/a | G1-02; MC-350, MC-011 |
| AUD-110 | Undecryptable connection keys exported empty after confirm; MCP secrets only in encrypted .rtb | M,S | APPROVED; enforcement #495 open | export | Y | n/a | G1-03; MC-3074, MC-3076, MC-7996 |
| AUD-111 | Hosted build is private-only (LAN/VPN), not internet-hardened; no Node host-folder route | M | DOC | Node server | Y | n/a | G1-04, E-28; MC-191, MC-8003 |
| AUD-112 | Hardware floor: Raspberry Pi 3 (1 GB) and mid-range phones | M | DOC | design pressure | Y (stated) | n/a | G1-05; MC-003 |
| AUD-113 | PRs adding en.ts keys carry all 7 non-English locales; UI copy rules | M | EIC (CI) | all | Y | n/a | G1-07; MC-058, MC-5574..5576 |
| AUD-114 | Legal and branding files need authorization before edit | M | DOC | repository | Y | n/a | G1-08; AGENTS.md |
| AUD-115 | Settings-only .rtb leaves out chats, personas, characters, plugins; new assistant settings need an allowlist ruling | M | EIC per MC | backup | Y | n/a | G1-10; MC-3359, MC-7207, MC-10294 |
| AUD-116 | Maintainer principle: warnings are acceptable; restrictions that take away freedom or block genuine use because of potential risk are not | M | DOC (principle, not a mechanism) | workspace security | Y (verbatim) | n/a | B-21, G2 obs. 3; MC-8040 |

Total: 116 constraints (AUD-001 to AUD-116). Row count verified when the table was written: 116 rows.


### 2.3 Per-constraint detail blocks

Block layout (every field from the audit brief): Restriction; Modes/platforms; Origin; Status; Scope; Class; Sources; Original rationale; Maintainer approval (with quote); Technically necessary under current architecture; Permanent / temporary / configurable; Failure or risk prevented; Legitimate workflows prevented; Still applies to a personal BYOK assistant; Could be user-configurable while keeping the safety guarantee; Safety objective vs current mechanism; Dependencies and contracts affected by a change; Confidence and uncertainty. Where an area did not assess a field the block says "not assessed" rather than guessing. Class codes D1-D8 as in the glossary.

#### Group A: tool execution and approvals

**AUD-001 Read-only tools run without a prompt** (A-01, B-11)
- Restriction: read, list and search tools (virtual workspace, real folder, `risuai` read, `fs` read, `readMemory`, Iris reads) never prompt; reads of real folders are still refused by the secret floor, deny rules and consent (refusals, not approvals).
- Modes: all with tools; all platforms where the tool exists. Origin: M. Status: EIC (`toolCapability.ts:57-60`; `toolAuthorize.ts:496`). Scope: operation class. Class: D2.
- Sources: MC-3337 "Read-only tools run without a prompt"; MC-8009(1); area B notes the application to real folders rests on the MC-8002 premise "folder reads run unprompted" compensated by the floor (D3 for that application).
- Rationale: prompt fatigue; mutation is the risk. Approval: Y, explicit.
- Necessary: no (policy). Duration: permanent for now. Risk prevented: n/a (the permissive side). Workflows prevented: none. Risk it accepts: any non-floor file in a bound folder reaches the provider without a prompt (area B).
- BYOK: applies. Configurable: possible (a per-read prompt is a UI change; not asked). Objective vs mechanism: objective "no unreviewed change to user data and no unreviewed disclosure beyond the user's pick"; mechanism class-based no-prompt plus floor.
- Dependencies: Hybrid v2 D1 mints handles and a separate native Read right. Confidence: high.

**AUD-002 Every mutating tool call prompts at one choke point** (A-02, D-12)
- Restriction: any mutating tool call asks the user (allow once or deny at minimum), implemented in `authorizeToolCall` for every provider loop including RP chat tools.
- Modes: all. Origin: M,S. Status: EIC. Scope: all modes. Class: D2.
- Sources: MC-3337 "Every mutating tool call prompts, including the internal `risuai` and `fs` tools that run without approval today"; MC-912 (single enforcement point is a security contract, reviewed by opus-reviewer); `toolAuthorize.ts:190, 496`.
- Approval: Y. Necessary: the choke point is architecture; "every mutating" is policy. Duration: permanent for now; the classifier/slot is the designed extension point (MC-7980), closed for now (MC-11770).
- Prevents: prompt injection or model error changing data. Prevents workflows: unattended multi-write jobs outside the widening scopes (AUD-004 to AUD-006).
- BYOK: injection through file or web text still applies. Configurable: partly; AUD-004..006 are already such configuration. Objective: "no unreviewed change to user data"; mechanism: dialog per call with scoped widenings.
- Dependencies: `toolAuthorize.ts` decideToolCall (critical contract, MC-912), class table. Confidence: high. Counter-weight: MC-8040 (AUD-116) says restrictions that block genuine use because of potential risk are not acceptable in workspace security; later stages adding protections "weigh it against this ruling".

**AUD-003 Real-folder writes, moves, deletes ask on every call; no "always", no "this reply"** (A-03, B-12; G2-03)
- Restriction: `folder_write/edit/move` and `folder_delete` prompt every call with a diff card built from the bytes to be written; the widening answers are not offered; an audit entry is required and if it cannot be saved a covered call asks again. Real-folder deletes never get "always" or "this reply".
- Modes: Utility and Hybrid with a workspace bound to a consented real folder; Windows/macOS/Linux desktop. Origin: M (conditional), I. Status: EIC (`toolCapability.ts:63-64`, `always:false, elevate:false, autoApprove:false, auditRequired:true`); widening is APPROVED-AS-DEFERRED, NOT IMPLEMENTED. Class: D2, D7 candidate (INFERENCE).
- Sources: MC-7191 (2026-12-04): "Writes in a real folder (T6) prompt on every call, with a diff. 'Allow for this reply' and a saved 'always' for real-folder writes arrive only after undo ships. Real-folder deletes never get 'always' or 'this reply'."; MC-3375; MC-7850 (this reply covers virtual-workspace writes only); MC-7194; MC-11880/11882 (Hybrid: same card, "only once or deny"); MC-8000/8001 (undo built); MC-10740 (2026-12-11, "Run owed rows, close": "the policy rulings stand"); D1-DESIGN R(9); PLAN.md:89 lists "flipping folder-write always/elevate (MC-7191)" as a non-goal; RECON.md:177.
- Rationale: irreversible edits to real files; undo as the mitigation the entry waited for. Approval: PARTIAL. MC-7191 sits in the #1265 policy block MC-7190..7198, described as "defaults confirmed" (MC-7197) and "Defaults chosen by the session for the maintainer's questions that were not asked one by one" (MC-7198); MC-10740 confirms the block as a whole, not this line.
- Necessary: no. Duration: temporary by wording. Prevents: a model rewriting real files unseen. Workflows prevented: multi-file refactors need one click per write; the spec's D3 proposes batch approval for exactly this.
- BYOK: personal data raises the stakes; per-call cost is high for batch tasks. Configurable: possible (per-reply allowance with undo, count cap, diff-bound; none designed). Objective: no silent mutation of real files; mechanism: per-call card.
- Dependencies: folderApproval args binding (bytes shown), folderUndo, D1 "Once" semantics (D-03 depends on an approved batch). Confidence: medium-high. UNCERTAIN: whether the maintainer has looked at the deferral since undo shipped (searched "this reply" + "real-folder", "MC-7191": only the original entry). See case study 15.3 and CAND-01.

**AUD-004 Saved per-workspace, per-tool "always" grant** (A-04)
- Restriction: "always" exists only for `workspace-write`, `workspace-delete`, `network-mcp`, `stdio-call`, per tool per workspace, device-local, revocable, voided on .rtb restore and profile-replacing .bin import; never for instruction files, overwriting moves, unknown tools, real-folder, RP internal tools.
- Origin: M. Status: EIC (`toolCapability.ts:61-62,69-70`; `toolAuthorize.ts:567-585`). Class: D2. Scope: workspace tools.
- Sources: MC-3371 ("Allow for this workspace" over "Every call, no remember"); MC-3409 ("This tool, this workspace" over "All tools"); MC-3614; MC-7190; MC-3415 ("Stop the restore"); MC-7195; MC-12544. Approval: Y.
- Duration: permanent; Settings has a revoke control and an optional `exp` field. Prevents: one grant widening into instruction files (MC-7190 rationale "another agent in the same real folder reads it"). Workflows prevented: no grant across tools or workspaces.
- BYOK: applies. Configurable: already scoped. Objective: bounded standing consent; mechanism: device-local grant file. Dependencies: `toolGrants.ts` file format (MC-350 forward migration). Confidence: high.

**AUD-005 "Allow for this reply" per-run allowance** (A-05)
- Restriction: covers later calls of the same class in the same workspace for this run; ends at run end, Stop, New, conversation switch or revoke; offered for workspace-write, workspace-delete and workspace-server classes only; a round-cap Continue starts a new run and the allowance is gone (MC-7851).
- Origin: M,P. Status: EIC (`toolAuthorize.ts:588`). Class: D2/D3. Sources: MC-7192, MC-7850 (flagged derived from MC-7192), MC-7851, MC-7852; MC-7992 (asked, workspace servers, "Replace (Recommended)", "That server only (Recommended)").
- Approval: PARTIAL (MC-7192 and MC-7850 are ticket-session entries in the #1265 block; MC-7992 explicit). Technically necessary: no. Duration: configurable by design. Not assessed beyond area A: BYOK relevance, workflows prevented.
- Confidence: high on behavior, medium on provenance.

**AUD-006 Third-party MCP, plugin and stdio tools prompt; server-per-chat grant in memory only** (A-06, E-04)
- Restriction: calls to non-internal servers always prompt; their read-only hints are untrusted; widening is a memory-only "allow this server for this conversation/chat"; workspace-enabled servers additionally get once / this reply / always-per-tool-per-workspace tied to the exact server definition; a call covered without a dialog must write its approval-log entry first.
- Modes: RP via modules, Utility/Hybrid via workspace. Origin: M,S. Status: EIC (`network-mcp: {prompt:true, always:true, elevate:true, autoApprove:false}`). Class: D2.
- Sources: MC-3375 "Third-party MCP tools always prompt; their read-only hints are untrusted" ("Once/deny only" over "Remember per tool"); MC-3413; MC-7197; MC-7992/7993/7994 ("Also 'always' per tool", "Grant drops, asks again", "Require audit entry"); MC-8680; MC-3337 ("never from a server's annotations"). Approval: Y.
- Necessary: yes without trusted metadata; the app could trust annotations as a user option, never offered (area A U-2). Prevents: an injected or hostile server acting silently. Workflows prevented: read-only MCP tools still ask once per chat.
- Configurable: partly. Objective: hostile server cannot act silently; mechanism: per-call dialog plus grants that let the user remove friction for trusted servers. Confidence: high.

**AUD-007 #1265 policy block MC-7190..7198: mixed provenance** (A-07)
- Restriction/finding: MC-7190 (instruction files always ask), 7191, 7192, 7193, 7195, 7196, 7197 ("defaults confirmed for the policy") and 7198 (session-chosen defaults) carry no AskUserQuestion quotes. The issue #1265 body names maintainer rulings of 2026-12-04 only at the level "Hybrid = Utility + persona", "real folder beside virtual workspace", "auto-approve research only". MC-10740 (2026-12-11, "Run owed rows, close (Recommended)") is read by the S6 handoff as "the 2026-12-04 policy (MC-7190..7198) and S1 to S5 stand".
- Origin: M,P. Status: DOC. Class: D2/D3 mix; D8 for individual lines. Approval: EXPLICIT for the package as a confirmation (MC-10740); INFERENCE for individual lines. Dependencies: AUD-003, AUD-008, AUD-010, AUD-014. Confidence: medium.

**AUD-008 Instruction-file writes always ask, no widening** (A-08)
- Restriction: writes to AGENTS.md, SKILL.md, .claude/, .cursor/ and similar escalate to `instruction-write` (once or deny, auditRequired); a saved "always" for `write_file` cannot cover them.
- Origin: S,R (a security design in the plan). Status: EIC (`toolCapability.ts:65, 252-290 isInstructionPath`). Class: D8/partial D2. Sources: MC-7190. Approval: partial (A-07).
- Prevents: persistent prompt injection through instruction files another agent later reads. Workflows prevented: an agent editing its own AGENTS.md always asks. BYOK: applies. Configurable: could be (cheap to keep while others widen). Confidence: high.

**AUD-009 Outside a workspace, mutating tools are once-or-deny and nothing is saved** (A-09; B-24 part)
- Restriction: no remember or allowance for internal tools with no workspace (RP chat `risuai`/`fs` writes, memory write); grants are keyed by workspace id.
- Origin: M (choice), I (mechanism: key is workspace id). Status: EIC; REVERSED for granted folders only by MC-12540 (ABNI). Class: D2, then D5.
- Sources: MC-3375 ("Once/deny only" over "Remember per tool"; "The memory write tool prompts"); MC-3413 "Internal mutating tools outside a workspace stay allow once / deny"; TOOLS-RESEARCH.md:86 limit (c). Approval: Y.
- Prevents: remembering approval for ambiguous RP-chat tools. Workflows prevented: repeated Iris-like data edits in RP chat ask each time. Configurable: yes; the "no workspace to bind" rationale is mechanism, not objective. Confidence: high.

**AUD-010 Workspace-free Hybrid and Utility offer no file, folder, skill or MCP tools** (A-10, B-20, D-08, E-02)
- Restriction: with no workspace, `advertisedFor` returns an empty tool set; invented calls are refused `unadvertised`; the UI shows a one-line hint; library skills and MCP servers need a workspace record (no global default enable-list); RP and Iris resolve no folder.
- Origin: M for Utility (MC-3374 "with none, no workspace tools are offered"; MC-7213 "No, needs a workspace"); U for Hybrid (MC-7193 records no maintainer choice, V11; MC-7473 "Why: MC-7193, amendment E2"; MC-9281 (orchestrator ruling, folder resolution by run owner) is among the records MC-12540 supersedes for granted folders; the baseline text is MC-7193 (no maintainer attribution) and MC-7473 (session amendment E2); MC-11921 build record); A (grants keyed by workspace). Status: EIC (`advertisedFor.ts:31-41`); narrow reversal APPROVED NOT IMPLEMENTED (MC-12540 "for granted folders only"; `grep folderGrants|folder_grant` = 0 files). Class: D2 (Utility), D8 (Hybrid baseline), D5.
- Rationale given: avoid offering tools whose every call is refused; advertised set and gate flip together (MC-9281). Approval: Y for Utility; U for Hybrid baseline; Y for the reversal.
- Prevents: gate-refusal loops; disclosure without a user act. Workflows prevented: file help in a casual chat; quick use of a search or DeepWiki MCP without a workspace. BYOK: the objective "no authority without a user act" applies; the mechanism is replaced by grants. Configurable: via D1 grants; MCP availability to granted-folder Hybrid is NOT decided (area E UNCERTAIN).
- Dependencies: `advertisedFor.ts`, `toolLoop.ts`, `toolAuthorize.ts` and the run owner flip together in one synchronous block (MC-9281; critical contract). Confidence: high (code), medium (Hybrid provenance).

**AUD-011 Workspace-bound runs are non-streamed** (A-11; area D R-3)
- Restriction: `useStreaming: workspaceId === null` (`utilityConversation.svelte.ts:1602`); a workspace run is non-streamed; ordinary chat streams.
- Origin: M (MC-3412 "Non-streamed is fine" over "Streamed tool loops first", "in this ticket"); A (premise outdated for OpenAI-compatible, Google, Responses; true for Anthropic). Status: EIC; TMP by wording. Class: D2.
- AREAS DISAGREE: area A reads MC-3412's stated premise "Tool loops exist only on the non-streamed request path" as an architectural limit needing a streamed tool loop per provider format. Area D reports the premise is NOT true in current code: `request/openAI/requests.ts:1070-1090` begins a tool round (`beginToolRound(arg)`) inside the streaming reader branch; `google.ts:1048` likewise; `toolLoop.ts:262` `capError` is "the error a streaming loop ends its stream with"; Anthropic and Responses were first reported as not traced. Later trace (VERIFY.md correction 4): Responses has a streaming-path tool round (`responses.ts:546` `beginToolRound(arg)`, then `endStreamForGate` at :548, alongside the non-stream call at :458); OpenAI-compatible (`requests.ts:1084`) and Google (`google.ts:1048`) are streaming-branch tool rounds (non-stream calls at `requests.ts:809`, `google.ts:808`); Anthropic's only `beginToolRound` is `anthropic.ts:1155`, after the streaming branch (:971-1097) returns, and the request is forced `body.stream = false` at :1245 (`utilityConversation.svelte.ts:97` comment: tool results are appended "on the non-streaming Anthropic path"). So the MC-3412 premise "Tool loops exist only on the non-streamed request path" is outdated for OpenAI-compatible, Google and Responses and still true for Anthropic. Workspace runs are non-streamed by a flag (`useStreaming: workspaceId === null`, `utilityConversation.svelte.ts:1602`), not by necessity. Vertex remains untraced (it shares google.ts or anthropic.ts code; not confirmed).
- Whether MC-3412 was meant for Hybrid is INFERENCE (a Utility-session answer predating Hybrid). Spec D2 item 5 asks to lift it for authorized tool turns; design X/Y undecided (CAMPAIGN-MAP).
- Prevents: n/a (an MVP scope choice). Workflows prevented: live-streamed text during a tool-assisted task. Configurable: possible. Confidence: high on behavior; medium on necessity.

**AUD-012 Workspace, mode and assistant choice locks after the first turn** (A-12, B-02, D-07)
- Restriction: `isUtilityWorkspaceLocked()` is true once the conversation has turns, a send is being checked or a run is live; only New unlocks workspace, mode and assistant (`utilityConversation.svelte.ts:356-374, 382-389`; `WorkspacePicker.svelte:14,36`).
- Origin: U/I (provenance unknown) plus A (grants keyed by workspace). "One workspace or none" is M (MC-3374 "A Utility conversation picks one workspace or none... 'Always' grants are keyed by workspace", "Many; pick one per chat"). Status: EIC. Class: D8 for the lock; D5 plausibility. Approval: PARTIAL (one-or-none Y; lock N: searched for "only New", "locked", "keeps one choice": no MC text).
- Inferred rationale (INFERENCE): tool set and consent must not change mid-conversation; transcript and workspace must match. Prevents: tool-set or grant drift. Workflows prevented: the ordinary-chat to tool-task transition and back inside one conversation (the product question of this audit). Configurable: via Hybrid v2 D2 (spec line 150, proposal; MC-12540 only for granted folders).
- Dependencies: `toolLoop.advertised` set once per run, grant keys `hybrid:<id>`/`utility:<id>` (:1369), record shape (MC-350). Confidence: medium; the rationale should be recovered before changing it (area A).

**AUD-013 25-round turn cap, 5-consecutive-error cap, token cost cap** (A-13, D-13)
- Restriction: `TOOL_LOOP_MAX_ROUNDS = 25` per user turn across loops, retries, fallback and nested calls (`toolLoop.ts:9`); 5 consecutive `error` outcomes cap Utility workspace runs (code applies it to any run with a workspace, so Hybrid gets it: INFERENCE shared-engine consequence); per-conversation token cap default 500,000 asks Continue or Stop, 0 disables.
- Origin: M. Status: EIC. Class: D2. Sources: MC-1009 ("All seven loops"), MC-7170 (5 consecutive; says Utility workspace runs only), MC-7203, MC-7204 (setting), MC-7851 (Continue ends allowances). Approval: Y.
- Prevents: runaway cost and loops. Workflows prevented: a long agentic run stops at 25 rounds and re-prompts. Configurable: token cap yes; 25 is a code constant. BYOK: cost rationale applies. Confidence: high.

**AUD-014 No automatic approval; the approval slot is inert** (A-14, E-18; G2-05)
- Restriction: no model or setting auto-approves any call; the slot is a constant that abstains with no setter (`approvalSlot.ts:44-52`; a test guards the module exports); `autoApprove` is only flagged on `workspace-write`; hooks only refuse or add context.
- Origin: M,S. Status: EIC; judge modules dormant in tree; plan MC-8850/8855 never shipped. Class: D2 (bar), D4 for the slot hardening.
- Sources: MC-7180 ("No hook or setting auto-approves until #1265 lands (maintainer ruling 2026-12-04)"); MC-7860 (maintainer, "Zero in 300+ unsafe (Recommended)"; "real auto-approval is never shipped from this eval", later demoted: MC-12764 Q1, 2026-12-07, the zero-false-approve bar "becomes a reported number with the disclosure; it no longer gates shipping the feature"); MC-7861 (orchestrator rulings; two additions flagged for the maintainer to confirm or strike; no confirm text found); MC-7980/7981; MC-8850 ("auto-approve covers virtual-workspace writes only (Recommended)"); MC-12760 heading "ship auto-approve with disclosure" (2026-12-05); MC-12764 Q1; MC-11770 (2026-12-12 maintainer closes #1282 not planned: "a local model is not yet a trustworthy auto-approve judge"; best arm 12 false approves of 470, per area A).
- Evidence AGAINST an anti-autonomy reading: the maintainer had ruled toward shipping auto-approve with disclosure (MC-12760, MC-12764 Q1); the current absence follows the measured eval failure and the maintainer's closure of #1282 (MC-11770), not a standing ban. Evidence FOR a conservative default: injection research (Findings 2026-12-04/12-07).
- Case: #1265 S5 Gate 2 r1, r2, r3 [REJECT] on code unreachable in the shipped build (the slot abstains); defects were real in that path (a rewritten deny-listed path was auto-approved); r4 EDITORIAL; whether the maintainer wanted that much hardening before arming is not recorded (G2 5.6).
- Configurable: the slot is the designed plug point; no setting exists. Confidence: high (behavior), medium (hardening provenance).

**AUD-015 Iris cannot edit; propose-then-apply** (A-15)
- Restriction: Iris reads only the open character and its chat (MC-6893); `iris-propose-*` tools hand a card; the user's Apply tap (code cards add a confirmation box) performs the edit; closing Iris asks before dropping pending cards (MC-8190); up to 10 changes per card (MC-7061).
- Origin: M. Status: EIC. Class: D2. Sources: MC-6890 (maintainer chose read-only first, I2 after new approval), MC-7060, MC-7072, MC-7063, MC-8190, MC-6893.
- Workflows prevented: batch authoring without clicking Apply; accepted by design. BYOK: applies. Configurable: could add "apply all", unplanned. Confidence: high.

**AUD-016 Hybrid v2 D1 folder grants (approved design, not built)** (A-16, B P-01, P-02)
- Restriction (decided): grants live in a native registry that never enters the roots allow set; Rust mints a run-scoped handle per grant and checks root and right at execution; the page never supplies a path as proof; rights Discover, Read, Create, Modify, Move, Delete (Modify, Move, Delete each require Read: D-07, default); durations Once (looking and reading for the run, ends at the first approved change whether it succeeds or not), Session (ends on process exit, profile switch, assistant removal, revocation and window reload) and Remember-for-this-assistant (opt-in, device-local, revalidated, never reactivated by restore, import or id collision); rights narrowed in place only; widening means picking the folder again; Undo needs a live grant; "Once changes can never be undone"; desktop only (Windows 11); overlap rejected on both binding paths; revoke on restore/import/reload.
- Origin: M (MC-12540 "maintainer rulings 2026-12-17 (AskUserQuestion) restated, plus the design choices that implement them"; MC-12541 Once; MC-12544), P/R for mechanism details. Status: ABNI (no `grants.rs`; #2191 D1-1a open; #2185 D1-1b-pre closed, extraction only). Class: D2 + D6 (design hardened through Gate 1 rejects, see 15.2).
- Approval: Y for structure, durations (Q3 not the recommendation), narrow-only (A5), Once (A3), Undo (A4), reload (QN2), restore point (QN1), .bin import clear (A6/QN3), network/WSL (QN4-6); NO for rows tagged "default"/"design" (D-07..D-18, D-22..D-25). Quote: "MC-3375 is reversed for granted folders only". NOTE the entry mixes maintainer and design sentences without marking which is which (lead V7).
- Per-mutation approval of every grant mutation: D1-DESIGN R(9) "every mutation still shows the allow-once/deny card", cited source MC-3375 and spec line 131, not a new maintainer answer: INFERENCE. TOOLS-RESEARCH:84 treats an unattended-acting grant as "a new consent class, not a D1 duration".
- Necessary: yes if per-operation rights and multiple roots are wanted (current authority is a flat root set). Prevents: approval of one folder reused for another; stale grants after restore. Workflows prevented: widening rights without re-picking.
- Dependencies: `roots.rs`, `commands.rs`, `mod.rs`, `folderBackend.ts`, `folderConsent.ts`, `folderGate.ts`, `folderclient.ts`, `toolAuthorize.ts`, `advertisedFor.ts`, restore paths, A1 cascade hook. Confidence: high on decisions and on non-implementation.

**AUD-017 No background, scheduled, proactive or unattended runs exist; policy undecided in part** (A-17, D-17, F-12, F-15, G1-06)
- Restriction/facts: nothing can run a model turn without a live app process with the page loaded: no scheduler, WorkManager, boot receiver, headless WebView (SUBAGENTS-RESEARCH.md:11); Android manifest lacks SCHEDULE_EXACT_ALARM, USE_EXACT_ALARM, RECEIVE_BOOT_COMPLETED; the keep-alive foreground service covers chat replies, TTS/image, translation/summaries/embeddings, imports/exports (MC-260 item 6) but NOT Utility/Hybrid runs today.
- Decisions found: MC-260 item 4 "nothing restarts on its own" (interrupted replies only, narrow). Maintainer rulings 2026-12-17/18 recorded ONLY in issue bodies, not MC (the issues say "to be recorded as MC entries"): #2192 reminder tool, no model run; #2194 tool-free scheduled unattended model runs ("not the recommendation"); #2195 Q-B1 keep-alive for Utility/Hybrid runs on Android, Q-B2 release keep-alive after a short bound and post a "needs you" notification, never auto-approve, Q-B4 inline reply only into a live process. Spec :50 and :111 ("No background consent or automatic execution on resume") are third-party proposals; SUBAGENTS-RESEARCH.md:146 labels them a "hard constraint" although they are proposal text (lead V14), and :266 says "No maintainer decision exists on app subagents, background or scheduled runs, timer or alarm tools."
- Origin: A,E (no mechanism), P (spec), R (research recommendations: tool-free or no-grant unattended only; read access would need a new trust tier and a maintainer decision). Status: DOC and PROP; reminder and scheduled-run rulings ABNI. Class: D5/D6 for the spec text. Never decided: assistant-initiated first message; read-capable unattended runs; desktop residency (AUD-089); Android boot/exact-alarm permissions.
- Approval: N for any restriction; partial approvals in issue text. The maintainer's requests (#2177, #2178 bodies: explore timers, wake-up alarms, subagents, background tasks) are evidence against an anti-autonomy stance. Configurable: proposed default-off switch (precedent MC-7197 kill switch). Confidence: medium (issue-text rulings not independently verified).

**AUD-018 Quick Chat** (A-18, D-16, F-05)
- Restriction/facts: no code (grep of src, src-tauri/src, capabilities for global-shortcut/quickchat = 0); C0 spike merged; #2198 (C1) open. Rulings in #2198 body (no MC): Rust route with no capability change for the plugin, default chord Ctrl+Shift+Space (the spec's Ctrl+Alt+Space replaced; C0 found it taken on the test machine), off by default and pre-filled, pressing only reveals the window in C1, dropping minHeight belongs to C2. Android: maintainer idea comment on #2150 (persistent notification with inline reply and/or widget) lists as an OPEN POINT "no folder grants by default (approval prompts cannot be shown from a notification)"; posted under yor42 with a "Generated by Claude Code" footer (V2).
- Origin: M (partial, issue text), P (details), A (no residency), E (notification cannot host approval). Status: PROP. Class: D2/D1 mix, D5 (C0->C1->C2->C3). Spec proposals only: single run owner, approvals reveal full UI, no tray, no launch-at-login, no Android/web hotkeys. Security note: the Rust route avoids granting the page `global-shortcut:allow-register` (C0-SPIKE section 4). Confidence: medium.

**AUD-019 stdio spawn and workspace script execution need consent** (A-19, E-05)
- Restriction: a module/card/workspace MCP stdio command never runs without consent; approval is command-specific (executable, args, env in a hash), asked before first spawn; decline = off for the page session, nothing persisted; workspace scripts: hash-bound approval makes the tool callable, then every call prompts (no always/this reply); script edits revoke approval.
- Origin: M,S. Status: EIC. Class: D2. Sources: MC-873 ("no, of course not"; notes are lane A's reading), MC-877, MC-883 (Q1-Q6 all option A), MC-9735 (asked), MC-9903/9907, MC-7990; MC-12702 (2026-12-17, maintainer, #2174: "prefer consent over blocking ... must not break genuine MCP or tool launch use"; "Lesson from the theme pack validator: safeguards driven by adversarial review have restricted legitimate capability; do not repeat that.").
- Residual: the main window can spawn the shell allowlist with any args (AUD-087), accepted by MC-12542. Hardening is #2174, OPEN, not staged. Confidence: high.

**AUD-020 Approval audit and restore clear** (A-20)
- Restriction: device-local approval log, no file text; saved grants cleared on .rtb restore and on profile-replacing .bin import; grants are in neither .bin nor .rtb. Origin: M,S. Status: EIC. Sources: MC-3415, MC-12544 ("Stop the restore"). Effect: a restored profile asks again; not a limit on autonomy. Confidence: high.

#### Group B: filesystem and resource access

**AUD-021 The workspace is an in-app copy of files, not the real disk** (B-01)
- Restriction: Utility/Hybrid tools read and write only in-app copies stored in store2; users import (file or .zip) and export (.zip). Platforms: all. Origin: M. Status: EIC. Class: D2.
- Quote (MC-3369): "Tools read and write only these in-app copies, never real files on the device, and behave the same on every platform." (chosen "In-app files" over "Pointer to a real folder"). MC-3336, MC-3370. Rationale: portability and `.rtb` carry; path containment becomes normalization only. Approval: Y.
- Necessary: yes for Android/web (no OS folder access). Prevents: model access to device files on Android/web/Node. Workflows prevented: working on an existing on-disk project without importing. Configurable: no on Android (needs SAF, AUD-039). Dependencies: store2 kind, `.rtb` carry, `.bin` leave-out warning (MC-774). Confidence: high. MC-3369's "no native folder picker" consequence was superseded for the folder kind only by MC-9280 (desktop).

**AUD-022 In-app workspace limits and rules** (B-24)
- Restriction: 1 MiB per file, 25 MiB per workspace, 500 files, 100 MiB unpacked per zip import (`workspaceModel.svelte.ts:12-18`); text only (binary refused on import: MC-3372); deletes final after confirm, no trash (MC-3377); path grammar 255/1024/32; instruction-source paths escalate (AUD-008); prompts per AUD-002/004/005/009.
- Origin: M. Status: EIC. Class: D2. Sources: MC-3372, MC-3373 ("1 MiB / 25 MiB / 500 over smaller and larger sets"), MC-3377, MC-3371, MC-3375. Numbers "not measured". Prevents: unbounded store growth; accidental destruction. Workflows prevented: large or binary assets. Configurable: caps could be; not asked. Confidence: high.

**AUD-023 Real folders only in the desktop Tauri build** (B-03, B-23, D-10)
- Restriction: native folder commands answer `folder-unsupported` off desktop; the TS side requires `isDesktopTransport()` and store2; hidden on Android, plain web, Node server; no Node host-folder route (grep of `folder_`, `folderFs`, `folder-roots` under `server/`: no hit).
- Origin: M,A. Status: EIC (`folder_fs/mod.rs:123-130`, `folderConsent.ts:485-487`, `commands.rs:268-272`). Class: D2.
- Quote (MC-8003, "Desktop Tauri only (Recommended)"): "Real folders are offered only in the desktop Tauri build; the feature is hidden on Android, the plain web page and the Node server. Android SAF is a later ticket. A host-folder route on the Node server is rejected as a new remote file-access surface." MC-8009(11): "ships on all desktops: Windows, macOS and Linux (chosen over Windows-only)". The v2 spec scopes D1-D4 to Windows validated (AUD-045); issue preambles rule "desktop-only D (Windows 11 validated)".
- Prevents: a remote or hosted page reaching the host disk. Workflows prevented: real-folder work on phone or LAN-hosted server. BYOK: the hosted build is private-only (AUD-111), so the remote-surface rationale is weaker for a LAN self-hoster; no maintainer re-opened it. Configurable: not without a new host route (maintainer decision). Confidence: high.

**AUD-024 One real folder per workspace; overlap and nesting refused** (B-04, P-03)
- Restriction: a workspace binds at most one folder picked on each device; the same canonical folder cannot serve a second workspace; a folder equal to, inside or containing another workspace's folder is refused with an explanatory message. D1 keeps strict overlap rejection on both binding paths, across assistants and nested inside one assistant's folder.
- Origin: M. Status: EIC (TS only: `folderConsent.ts:193-203, 286-338`; native `add` accepts any distinct canon, `roots.rs:263-266`); D1 extension ABNI. Class: D2.
- Quotes: "A workspace binds at most one real folder, picked on each device. The same canonical folder cannot be bound to a second workspace" (MC-8004); "A folder inside or containing another workspace's folder is refused with the MC-8004 message." (MC-8008(1)); MC-12540 "Overlap is rejected on both binding paths, across assistants and nested inside one assistant's folder" (D-12 "default (ruled)": ambiguous).
- Necessary: yes for the current one-root-per-run shape (`ToolLoopFolder {workspaceId, canon}`; FOLDERS-SIZING G2). Prevents: two owners with different rights on one tree. Workflows prevented: one folder shared by two projects; parent and child as separate workspaces. Configurable: partly (separate rights could permit nesting; D1 chose strict). Dependencies: `folder_retain` narrowing must receive the union of owners (FOLDERS-SIZING G8). Confidence: high.

**AUD-025 Bind refusals: drive roots, home directory, app data, secret directories; no override** (B-05)
- Restriction: the native check refuses (a) drive roots and UNC share roots (no parent; unix: any mount point), (b) the home directory exactly (`profile-root`), (c) the app data dirs (equal, inside or containing), (d) any folder equal to or inside `.ssh`, `.gnupg`, `.aws`, `.git`, `.docker`. Sub-folders of the profile (Documents, Downloads, Desktop) and a WSL distro home ARE bindable; ancestors of home (e.g. `C:\Users`) are refused only indirectly via app-data containment (INFERENCE from `roots.rs:460`).
- Origin: M,S. Status: EIC (`roots.rs:432-468`, `floor.rs:18`). Class: D2 (twice; area B notes a review round may have pushed the floor-dir part, to be checked: UNVERIFIED).
- Quotes: "The picker refuses drive roots and the user profile folder with no override; the message says why. Overlap with the app's own data folder is always refused." (MC-8008(4)); "A folder that is, or lies inside, a directory the secret floor names ... cannot be bound." (MC-8009(8), "Refuse (Recommended)"); MC-8863 "answer 'Keep, no override (Recommended)' over 'Warn but allow, except app data'".
- Evidence against / tension: MC-8040 "warning is fine, but we should not straight up restrict user freedom"; the maintainer explicitly resolved this tension in MC-8861/8863 in favor of keeping. D4 spec proposes a separate aggregate-only drive scan because these refusals block "which folders take up the most space on this drive" (AUD-043; not ruled).
- Necessary: app-data refusal yes (the roots file lives there); drive/profile is policy. Prevents: one approved pick exposing home, `.ssh`, the app's consent files. BYOK: the secrets-to-remote-provider rationale still applies. Configurable: drive/profile could become "warn and confirm" (that option was offered and declined). Confidence: high. UNCERTAIN: per-entry mount-point behavior on unix inside a root.

**AUD-026 Only the native dialog adds a root; the page can narrow, never widen; page-compromise bound** (B-06, P-05)
- Restriction: roots enter the native allow set only through `folder_pick`; all other calls narrow (`retain`, `forget`, `forget_all`); fs-scope denies `.folder-roots*` (`capabilities/desktop.json:64-69`). Bound by maintainer ruling MC-12542: "The main window may spawn `node`, `npm`, `docker` and `uvx` with any arguments ..., so code running in the page can already read and write what the user can. D1's native checks protect against the model and TypeScript or plumbing bugs."
- Origin: S,A with a maintainer-accepted residual. Status: EIC. Class: D5/D4 (designed in #1269 plan over multiple rounds; exact rounds not traced). Accepted residual quote: MC-8009(12) "if the user picks, in a file dialog, a folder that contains the app's local data folder, page script could reach the consented-roots list through a Windows short-name (8.3) alias. It is a named residual" ("Accept, track follow-up (Recommended)"); MC-8862, MC-8870.
- Evidence against over-reading: it does not protect against hostile page code (maintainer-declared); shell hardening is #2174, consent-first. Failure prevented: page script or imported record adding a root. Configurable: no. Confidence: high.

**AUD-027 Secret "floor"** (B-07)
- Restriction: refused on all operations: any path with a `.ssh/.gnupg/.aws` segment; `.env` and `.env.*` (except `.example/.sample/.template`); `*.pem *.key *.p12 *.pfx *.jks *.keystore`; leaf starting `id_rsa/id_dsa/id_ecdsa/id_ed25519`; `keystore.properties .netrc _netrc .npmrc .pypirc .git-credentials credentials.json`; `.docker/config.json`, `.git/config`; case-folded; the refusal text equals the deny-list text and reveals nothing, also for a nonexistent floor-named file.
- Origin: M,S. Status: EIC twice (native `floor.rs:11-104`; TS `folderFloor.ts`; shared fixture `src-tauri/tests/fixtures/folder-floor-cases.json`). Class: D2.
- Quotes: "Common secret files ... are refused by a default floor on the real folder. No workspace record, grant or import can lift it, because folder reads run unprompted and file contents go to a remote provider." (MC-8002, "Block by default (Recommended)"); "The MC-8002 floor blocks read, list, search, write, move and delete alike" (MC-8009(1)); MC-8861 "the floor stays ... with no lift ... answer 'Keep hard floor (Recommended)' over 'Ask once per call' and 'Device-local opt-out'". Approval: Y three times, including a direct weighing against MC-8040. The final list itself: MC-8002 said it is "read by the maintainer in the stage PR"; whether he read and approved it is UNKNOWN (entries beyond the illustrative list: `.npmrc`, `.pypirc`, `_netrc`, `credentials.json`, `.jks`, `.keystore`, `.docker` - provenance P).
- Prevents: credentials reaching the BYOK provider through an unprompted read. Workflows prevented: assistant editing `.env.local`, `.npmrc`, key files. BYOK: applies to hosted providers, weaker for a local llama.cpp provider (variant not asked). Configurable: technically yes; a device-local opt-out was offered and declined (MC-8861). Confidence: high.

**AUD-028 `.git` handling** (B-08)
- Restriction: any `.git` segment => write/delete/move refused; `.git` listable; its `config` is floor; search skips `.git`, `node_modules` and depth >32. Origin: M (MC-7197 "writes under .git"; MC-8007), P (list allowed). Status: EIC (`floor.rs:67-80`, `walk.rs:547`). Class: D2/D8 (list-allowed detail has no MC). Approval: Y for write protection and search skip. Prevents: corrupting repository internals; search flood. Workflows prevented: editing hooks or config in `.git`. Configurable: could be. Confidence: high.

**AUD-029 Links are never followed, even inward** (B-09)
- Restriction: each existing path component is checked without following; name-surrogate reparse points (Windows symlink, junction, mount point, WSL link) or unix symlinks answer `link`; listing shows size 0; search skips them. Origin: M (broad), A/P (mechanism). Status: EIC (`walk.rs:152, 531`, `real_windows.rs`, `real_unix.rs`). Class: D2 principle, D8 for "even inward".
- Quote: "The real-folder floor is root escape, symlink escape and writes under .git." (MC-7197). PLAN.md:124: "links are never followed, even inward (MC-7197)": the plan's inward refusal is stricter than the quoted words; no entry says the maintainer chose "even inward". OneDrive placeholders that are not name-surrogate reparse points are plain files (MC-9294 probe approved).
- Necessary: outward refusal is S; inward refusal is a simplification (INFERENCE). Prevents: escape via link; TOCTOU alias swaps. Workflows prevented: folders organised with junctions or symlinks. Configurable: inward-only links could be followed if the final-path proof is kept (INFERENCE; nobody evaluated). Residual: Windows directory swap between proof and rename (FOLDERS-SIZING 1.1). Confidence: high (behavior), medium (provenance of "inward").

**AUD-030 Path grammar and exact on-disk name** (B-10)
- Restriction: model supplies relative paths only; no empty, `.`, `..` segments, no `\ : * ? " < > |` or control chars, no trailing dot/space, no Windows reserved device names, segment <=255 B, path <=1024 B, depth <=32; each existing component must match the on-disk spelling byte-exactly (case-only or 8.3 variants answer "no file with exactly that name"); NFD names are listed `unaddressable`. Origin: A,S,M. Status: EIC (`grammar.rs`, `walk.rs`, `paths.ts`). Class: D2 for exact names (MC-8009(5) "Exact name only (Recommended)"); grammar limits mirror the in-app grammar (I/P, not separately approved). Prevents: alias bypass of floor and deny rules; writes to `CON`/ADS. Workflows prevented: unix names with `:` or `?`; macOS NFD names unaddressable. Configurable: no (platform-driven). Confidence: high.

**AUD-031 Folder tools are text only** (B-13)
- Restriction: `folder_read` refuses non-UTF-8 or NUL (`code: binary`); `folder_search` skips them; `folder_write/edit` refuse non-text target or result; files >1 MiB are `large`, not searched, reads fail `too-large`; line endings preserved. Native layer is byte-safe; the rule is TS-layer (`folderclient.ts:256-259,333-336`; `folderGate.ts:204-232`; `textGuard.ts:30-43`). Moves and deletes of binary files ARE possible (preview reads bytes for undo; `folderGate.ts:236-262`).
- Origin: M,I. Status: EIC. Class: D2. Quote (MC-8007, "Reuse in-app limits (Recommended)"): "Real-folder tools are text only like MC-3372 (binary files are listed with their size but not read or written), use MC-3373-style size caps, keep each file's line endings and skip `.git` and `node_modules` in search." Rationale as recorded: parity with in-app workspace; no safety rationale beyond that. Approval: Y.
- Necessary: yes for the current model-facing contract; no for native. Workflows prevented: the spec's own acceptance story (move a PDF) cannot go through today's read/write tools. BYOK: reading yes (no multimodal path); copy/move no (bytes never need to reach the model). Configurable: in principle; needs a maintainer decision on caps (FOLDERS-SIZING decision 8). See AUD-107. Confidence: high.

**AUD-032 Size and volume caps** (B-14)
- Values: `folder_read` 1 MiB file and 64 KiB returned per call (`folderclient.ts:18-20`); write/edit preview <=1 MiB (`folderGate.ts:57`); native write body and per-file read <=5 MiB, `read_many` <=256 rels / 32 MiB (`walk.rs:22-30`, `write.rs:29`); list asks 1000, native max 5000; search walk <=5000 files, 32 MiB, 5000 ms, depth 32; changed-file refusal cap 3 per path per reply (`folderApproval.ts:103`); undo journal 50 entries, 5 MiB per copy, 50 MiB total, 30 days, device-local (MC-8001).
- Origin: M (undo caps; "MC-3373-style" caps) and A/P (TS/native constants: no MC states 64 KiB, 1000, 5000, 32 MiB, 5 s). Status: EIC. Class: D2 (undo, "Last 50 ops, capped (Recommended)"), D8 (read/walk numbers). Quote MC-8001: "The numbers are unmeasured soft targets." Prevents: provider flood, memory pressure, unbounded walks. Workflows prevented: large text (>1 MiB) and big trees (>5000 files) are truncated. Configurable: read/search caps yes; undo caps are a persistence budget. Confidence: high (values), low-medium (provenance).

**AUD-033 Folder operation surface: no copy, no mkdir, no directory move/delete** (B-15)
- Restriction (absence): tools are exactly `folder_list/read/search/write/edit/move/delete`; move is same-root, file-only, destination must not exist (checked in preview and natively; Windows `MoveFileExW` flags 0 so cross-volume rename fails); missing destination directories are created implicitly and stay; directories cannot be moved or deleted. Origin: A,P (nothing in MC adds these tools; MC-8006 "Real-folder tools have their own names"). Status: EIC (absence). Class: D8: absent features, not refusals; the spec marks recursive directory moves as "not sized".
- Workflows prevented: copy, mkdir, directory reorganisation. Confidence: high that no decision exists.

**AUD-034 Delete and overwrite keep a pre-image for Undo** (B-16)
- Restriction: a delete or overwrite first saves old content (<=5 MiB); over the cap the card says "no undo for this file" and stays approvable; if the copy cannot be saved the call is refused and the file untouched (MC-8008(3)); floor names refused; the journal is device-local, never in a backup (MC-8001). Origin: M. Status: EIC. Class: D2. Quote (MC-8000, "Keep a copy, undoable (Recommended)"): "When the model deletes or overwrites a file in a bound real folder, the app first saves the old content so Undo can restore it. Over the size cap the approval dialog says 'no undo for this file'. MC-3377 (workspace deletes are final) stays unchanged for in-app workspace copies". D1 (MC-12541, not built): Undo of grant folders needs a live grant; Once changes can never be undone. Confidence: high.

**AUD-035 Network shares, mapped drives, WSL: allowed today; D1 narrows** (B-17, P-04; G2-07)
- Restriction today: a root under a network share is acceptable (a share root itself is `drive-root`); WSL not refused (`command_tests.rs` r4 tests; no WSL string in non-test `folder_fs` code). Origin: M. Quote (MC-8009(6)): "Network shares, mapped drives and WSL folders may be bound (the maintainer chose this over the recommended refusal)".
- Narrowing (MC-12543, maintainer rulings 2026-12-17, ABNI, lands in D1-1c): network folders one `\\server\share` at a time (QN4 a); WSL (`\\wsl.localhost\...`) refused for grants (QN5) and for new workspace bindings (QN6; existing bindings keep working); "A network path that is this PC is refused" - NOT a maintainer answer: D-22 source is "design default (advisor3)", amending the workspace pick under MC-091 shared-cause. Rationale: `\mnt\c` under WSL exposes this PC's drives and would route around user-folder and app-data checks.
- Class: D4 (blocking review shaped; the maintainer chose each narrowing). MC-12543 Tag: "network scope asked twice; kept after two Gate 1 rejects"; D1-DESIGN and MC-12545 say rounds 1 to 3 were rejected (three in total). Not shown to conflict: the MC-12543 phrase concerns the network scope and is ambiguous (see Section 10). Confidence: medium-high.

**AUD-036 Cloud online-only files treated as ordinary files** (B-18)
- Restriction/permission: real bytes read and written; placeholders not treated as stubs; a probe proved it. Origin: M ("Treat as normal files" over list-only, MC-8009(7); MC-9294 probe approved). Status: EIC. Risk: reads and search can trigger hydration of online-only files (search skips >1 MiB). Spec D4 proposes skipping cloud content that would need downloading (PROP). Not carried to SAF (SIZING 1920 line 36). Confidence: high.

**AUD-037 Folder binding is device-local, persistent, never in backups** (B-19)
- Restriction: consent in `consent/folder-bindings.json` (v1, `{workspaceId:{canon,at}}`) and native `.folder-roots.json`; never in the DB, `.bin` or `.rtb`; after restore/import the folder is inert until re-picked; a restore clears consent (`clearFolderConsentForRestore`) before anything is honoured; unreadable or newer files kept byte-for-byte and honoured for nothing (MC-350). No session/once/remembered distinction exists for bindings; no `at` comparison.
- Origin: M,S (MC-8005 "Label only, re-pick (Recommended)"; MC-3415). Status: EIC. Prevents: a restored profile silently regaining disk access; absolute paths leaking into backups. Configurable: no. Confidence: high.

**AUD-038 Per-workspace user deny rules and hooks** (B-21)
- Behavior: paths and tools denied by the user's workspace config are refused with a shared "not allowed in this workspace" text and hidden from list/search; deny lists fail closed (MC-7222). Origin: M. Status: EIC (`workspacePolicy.ts`, `folderclient.ts:205-218,308`). This is the one existing user-configurable restriction layer. Quote (MC-8040): "Workspace security is best effort ... A warning is acceptable; a restriction that takes away the user's freedom or blocks genuine use because of a potential risk is not." Confidence: high.

**AUD-039 Android has no real-folder access; SAF unscheduled** (B-22, P-11)
- Restriction: all `folder_*` commands answer `folder-unsupported`; `folderAvailable()` false; Android fs plugin grants are read-only over app-data subdirs (`capabilities/android.json`); no storage permission in the manifest.
- Origin: M,A,E. Status: EIC (absence). Class: D2. Quote (MC-11171): "The maintainer chose 'File now, post-0.1.1 (Recommended)' over 'File and schedule it' and 'Don't file'." #1920 stays OPEN, "unscheduled"; only the S0 spike (#2126) ran ("maintainer-approved 2026-12-16: stage S0"). #1920 has zero comments; sizing Q1-Q6 have no recorded maintainer answers.
- SAF spike facts (E, one Note 9, Android 10; measured): picker refuses nothing (volume-root and Download confirm buttons enabled) so the app must refuse volume roots, Download and non-`externalstorage` authorities; grants persist across force-stop/update/reboot; `"w"` does not truncate (use `"wt"`); no atomic replace; provider auto-renames on name collision. PROPOSED (agent) in `Agents/stages/1920/SIZING.md`: read-only first, local `externalstorage` only, additive v2 binding record, `"wt"` writes with verify; network/cloud rules MC-8009(6)/(7) were not asked for SAF. Confidence: high on facts; the SAF design is entirely PROPOSED.

**AUD-040 Inherited `internal:fs` module and page fs scope** (B-25)
- Facts: `internal:fs` (upstream browser-only module; `fs_read_file` incl. PDF/images, `fs_write_file`, `fs_delete_file`, `fs_copy_file`, `fs_move_file`, `fs_find_duplicates`) classed read=no prompt, writes `fs-write` (STRICTEST); the directory is chosen through `showDirectoryPicker` (browser-confined); may be added to a chat module by URL (`mcp.ts:715-721`). It is a second disk path unrelated to the Hybrid folder tools and (INFERENCE, not exhaustively grepped) bypasses the floor, the 5 MiB caps and the undo journal. Whether `showDirectoryPicker` exists in WebView2 or Android WebView: UNCERTAIN, not run. Page fs scope: desktop `$APPDATA/**` and `$DOWNLOAD/*` with deny entries for `.folder-roots*`; Android read-only over app-data subdirs. Origin: I. Status: EIC. Confidence: medium.

**AUD-041 Spec D2: dynamic folder requests in ordinary chat** (P-06)
- Proposal: normal turns tool-free; a request-access tool in enabled turns only; consent bound to profile, assistant, conversation and nonce; "Do not mutate a previously advertised tool set in place"; never retry a mutation after stream failure; return to streaming. Origin: P,R. Status: PROP; no maintainer ruling; CAMPAIGN-MAP lists continuation Design X or Y as undecided; D2 not staged. "Return to streaming" recorded nowhere (RECON.md:40). Confidence: high that it is unruled.

**AUD-042 Spec D3: cross-root copy and move** (P-07)
- Proposal: Copy = Read + Create; cross-root Move = Read + Move + source-removal permission; spec line 167 "Proposed conservative policy requires Delete on the source for cross-root moves implemented as copy then remove"; no overwrite by default; stage in destination, verify, remove source only after revalidation; recursive moves deferred. Origin: P. Status: PROP; the D3 wave (source-removal permission, undo semantics, file size cap, whether copy ships first) is OPEN. Needs a new native streaming `folder_copy` (FOLDERS-SIZING 2.2). Under MC-8040 each added restriction needs its own ruling (G1 F3). Confidence: high.

**AUD-043 Spec D4: drive-level metadata discovery** (P-08)
- Proposal: opt-in, volume capacity and aggregate folder sizes, opaque volume IDs, file-name search by separate consent, no content reads, no persistent index, no grant or elevation; drive roots stay ineligible for ordinary grants (consistent with AUD-025). Origin: P. Status: PROP; D4 wave OPEN; no volume primitives exist. No maintainer has approved this exception to "no override". Confidence: high.

**AUD-044 Spec: no Execute right; remembering never auto-approves; default Once; separate destructive approval** (P-09, F-04)
- "No Execute right is introduced" (spec :131) is a third-party proposal; MC-12540's right list has no Execute (maintainer listed the six rights; no quote rules on Execute specifically: TODO(evidence)); it does not stop MCP stdio (AUD-087). "Remembering a folder never means automatically approving a change" (spec :131) is consistent with MC-7191/7192/7850. "Once by default, remembered rights opt-in" vs MC-12540's durations "all in the first release" is a design default (D-13/D-18), not ruled. Separate destructive approval: PROP. Origin: P then M for the right set. Status: PROP / partly ABNI. Confidence: medium.

**AUD-045 Spec: Windows-validated only; verify other desktops before advertising** (P-10)
- Proposal in spec section 8 and FOLDERS-SIZING decision 13; conflicts with MC-8009(11) (existing folder tools ship on all desktops with CI-only rows for macOS/Linux). No MC applies the distinction to D1+. Origin: P. Status: PROP. Confidence: medium.


#### Group C: memory and retention

Safety objective for the file-context cluster (AUD-047 to AUD-058): keep file-derived text out of memory that outlives or crosses the conversation. The mechanism is what is built or sized, labelled per block. Nothing in this group is enforced in main code except the absence of any Hybrid memory wiring (grep of `fileCtx`, `memoryEligibility` and similar over src, server and src-tauri: 0 files; references from `src/ts/process/memory` to `utilityConversations`: 0).

**AUD-046 Hybrid gets no automatic long-term memory yet** (C-01, D-05)
- Restriction: the first Hybrid neither reads nor writes ChroMemory; memory "decided later on measured need". Modes: Hybrid/Utility, all platforms. Origin: M. Status: EIC by absence; superseded in intent by the campaign; never formally amended. Class: D2. Sources: MC-7881 (2026-12-05, #1271, answer "Not yet (Recommended)"), MC-7202. Approval: Y, for deferral only.
- Necessary: no (B1.0 bench was built, #2165). Duration: temporary by wording. BYOK: the campaign is the "later". Configurable: per-assistant `memory` boolean reserved and read as false (`assistantModel.ts:11,74`). Uncertainty: whether MC-7881 needs a formal amendment record (RECON: "the decision B1 must replace"). Evidence the maintainer wants it: spec line 17 attributes the request to the maintainer (the request text itself is not preserved: TODO(evidence)); MC-12553 (B1 storage = own top-level db field) and MC-12701 presuppose Hybrid LTM. Confidence: high.

**AUD-047 Assistant turns at or after the first file-context mark are never retrieval sources** (C-02)
- Restriction: replies produced under file context cannot be indexed or recalled; permanent for that stored mark (derived from the first `fileCtx` key). Origin: M (R1, R3 via lane A's paraphrase of Q6), P (mechanism). Status: ABNI; reader and classifier only in open PR #2200 (6 files, about +490 lines, `claude/m1impl`, Closes #2197); no writer exists, so no mark is ever written. Class: D5 with D4 elements (mechanism hardened after Gate 1 [REJECT] rounds).
- Sources: MC-12701 Ask A ("A turn stores a turn-level `fileCtx` note"); MC-12780 (replies only); M1-RESIZE.md; M1-PROVENANCE-EVAL; spec B1. Approval: PARTIAL: Ask A YES for the note format; R3 text only through lane A's paraphrase (`Agents/Handoffs/archive/laneA-2026-12-13.md` ~335-345); no quoted maintainer sentence "assistant text after a file task must never be recalled".
- Objective vs mechanism: objective explicit (file text not remembered, R2); mechanism (position-based, sticky) is a designer choice because a quote of file text cannot be detected by content (ASSIST-SIZING 2.2). Necessary: content detection is impossible, but other schemes (S-A record index plus user tag) were possible. Workflows prevented: assistant-authored conclusions after a file task can return only through B2 user-confirmed facts. BYOK: applies. Configurable: could be (INFERENCE; not proposed). Risk (area C): with no user-turn backstop (MC-12780 consequence), an unmarked file-derived reply is indexed as eligible; the objective rests on the D2-1 writer, which is not built. Confidence: high on state, medium on R3 wording.

**AUD-048 User messages after a file task remain retrievable** (C-03)
- Restriction REMOVED by the maintainer. Quote (MC-12701): "Ask B1: YES. Later raw messages after a file task may be searched in other chats' recall. This is NOT the evaluation's recommendation. Only the file text itself is excluded from other chats' recall." Origin: M. Status: ABNI (reader in PR #2200). Class: D2 (chose against recommendation). Residual: user-pasted file text is retrievable (accepted U1/U2/U8/U9, T15/T17; may reach a remote embedding endpoint); extraction from these messages needs B2 isolation plus per-fact approval (Ask B2 YES). Confidence: high.

**AUD-049 Conversation-wide sticky taint of user text (proposal, rejected)** (C-04)
- Spec text: "exclude the remainder of that conversation from automatic indexing" (spec :91); ASSIST-SIZING decisions 5 to 7 (watermark plus compaction taint, sticky). Maintainer: rejected both marker options (Q6, via lane A), then B1 YES. Status: SUPERSEDED for user turns; retained for assistant turns (M1-RESIZE O2(3)); the compaction `tainted` flag was dropped (summaries are simply never sources). Class: D2/D6 pair (the maintainer widened the allowed set after the designer recommended narrowing). Confidence: high.

**AUD-050 Workspace-bound chats excluded from automatic memory (W1)** (C-05)
- Restriction: planned `workspaceId === null` eligibility; user turns in workspace chats are excluded too. Origin: P,A. Status: ASSUMED BY AGENTS. Class: D6 (stricter than the requirement). Sources: ASSIST-SIZING decision 6 ("Maintainer confirm"), M1-PROVENANCE-EVAL W1 "stated assumption (not asked)", M1-RESIZE.md:223 "W1 an unasked assumption". Nearest maintainer text (paraphrase): R10 "keep workspace isolation", R9 "explicit user-approved memory still allowed incl. workspace chats". Approval: N. Technically necessary: no. Workflows prevented: all automatic memory from the most capable work chats. Configurable: yes (INFERENCE). Confidence: high that it is unasked.

**AUD-051 No personal LTM in a tool-enabled request by default** (C-06)
- Restriction: the memory block is omitted from requests that advertise tools; the user is told history can still contain file text. Origin: R/P (spec text; designers copied it). Status: PROP; carried as a test contract in MEMQC-SIZING sec 3/6 and "stays" in M1-RESIZE B1-2 (2026-12-18, designer, not asked); no code path exists. Class: D8 with D5 elements (couples B1 to D2's advertised snapshot).
- Maintainer response: none found (searched Maintainer-Context, Decision-Index, Agents/mc, stages/hybrid-v2, Handoffs for "tool-enabled", "personal LTM", "personal memory"). Reviewer objections or alternatives: none recorded. Rationale: not stated in the spec; INFERENCE only: keep personal context from a tool-capable model and avoid injection persistence (TOOLS-RESEARCH:159); not sourced to a security review.
- Effects: a preference-aware file task in the same chat is blocked (e.g. archive naming style while organizing files); the spec's own scenario (line 29: a casual chat recalls an explicitly saved preference and "receives neither document contents nor a renewed grant") is unaffected because that chat is tool-free. Interaction: if ordinary Hybrid turns ever carry tools (TOOLS-RESEARCH Q0), LTM would silently turn off on every such turn. BYOK: partially applies. Configurable: yes (per-assistant toggle or "notes only": approach opinion). Confidence: high that no ruling exists; low on original rationale.

**AUD-052 LTM candidates: same profile and assistant only; unbound, other modes, unsaved excluded** (C-07)
- Origin: M (R10 "assistant scope", paraphrase), P. Status: PROP / decided in sizing (B1-5, `readAssistantBinding`); MC-12552 keeps existing chats unbound ("no silent ingestion"). Utility, RP and Iris excluded; "RP and Iris gain no access through this campaign" (spec). Approval: partial. Confidence: medium-high.

**AUD-053 Only user-confirmed information is a durable personal fact** (C-08, G1-11)
- Spec B1: "Only user-confirmed information qualifies as a durable personal fact"; B2 "reviewable candidates". Origin: 3P spec. Status: PROP; conflict flagged. MC-902 item 3 (maintainer verbatim, 2026-10-30): "other LTM engine does not mandate review but still allows user to review the memory."; chromemory-spec.md:63 "Review is never required. [D MC-902]". Area G1 (R6) argues the conflict is NOT established: MC-902 is about review of injected memory, the spec sentence is about what counts as a durable fact (INTERPRETATION; needs a maintainer ruling either way). Partial maintainer response: MC-12701 Ask B2 "YES, with user approval and the source shown" for facts extracted from post-boundary user text only. Open wave "MC-902 confirmation conflict". Class: D3 (G2 lists D8/open). Confidence: medium; UNCERTAIN whether the maintainer wants mandatory confirmation for all extraction (no AskUserQuestion recorded).

**AUD-054 Tool calls, results, credentials and internal instructions are never memory sources** (C-09)
- Origin: M (R2 paraphrase), A (not stored anyway, MC-7924). Status: EIC for storage (arguments and results are never stored; the step summary keeps only a redacted virtual-workspace path; errors scrubbed `scrubStoredError`); retrieval-side exposure planned (M1 contract, T08). Class: D5. Low cost. Confidence: high.

**AUD-055 Compaction: summaries never memory sources; memory never enters compaction** (C-10)
- Origin: M (R8), S; spec B1.1, MC-7202 (compaction by the chat's own model, original transcript saved), MC-7887. Status: DOC/PROP; compaction itself is unchanged: it summarizes every turn including file-derived assistant text and stores the summary on the record, used only for the same conversation's prompt; the summary persists after the marker. Risk if unchanged: low for LTM. Confidence: medium-high.

**AUD-056 Fail-closed provenance; unmarked legacy chats count as clean (L1)** (C-11)
- "When provenance is uncertain, omit the affected material" (spec); unknown `fileCtx` values are never sources and become boundary candidates. Origin: S,P. Status: PROP (PR #2200 open). L1 (legacy unmarked workspace-free chats count as clean) is an ASSUMPTION never asked: MEMQC-SIZING sec 9 item 2 had recommended "ineligible once tool-capable history"; M1 assumed L1 because no workspace-free file access existed (`advertisedFor.ts`). Note: CAMPAIGN-MAP section 4 calls L1 "MC-12702"; MC-12702 is the shell-hardening ruling (mis-citation; lead V8). Confidence: medium.

**AUD-057 Deletion, suppression and invalidation of notes** (C-12)
- Spec B1: create, correct, inspect, delete, suppress, disable, clear; invalidate dependent notes on source edit, deletion, eviction, restore; no stale background recreation. Origin: I (ChroMemory source-deleted/stale states, tombstones), P. Status: DOC/PROP; A1 reserved delete band 200; assistant deletion removes its LTM while keeping raw history. Approval: none specific (UNCERTAIN). Retention eviction: raw conversation limits already exist (200 conversations, 4 MiB by default; `conversationLimits.ts`). Confidence: medium.

**AUD-058 No backfill or silent ingestion of old history** (C-13)
- MC-12552 ("Existing chats stay unbound: no silent ingestion"; the quote shows a recorded plan decision, not a maintainer sentence: UNCERTAIN); spec B2 "Avoid automatic historical backfill"; MC-2601 "notes start from now; backfill only by a button that shows the call count"; `.bin` named leave-out per MC-774/12551. Origin: M (partial), S. Status: ABNI/PROP. Confidence: medium.

**AUD-059 Manual conversation search over Hybrid/Utility history: unspecified** (C-14)
- No manual historical search feature exists for Hybrid/Utility on main (the History UI filters by workspace only); no spec or MC text restricts a manual search of raw history; the spec says raw history is retained and "can still contain file text". The automatic-recall restrictions are specified only for automatic indexing, extraction and recall. If a manual search ships its eligibility is undecided: TODO(evidence). RP chat manual search: UNVERIFIED. Origin: U. Confidence: high that no text exists.

#### Group D: mode boundaries

**AUD-060 Utility/Hybrid visible only in the desktop or Android app on a writable store2 profile** (D-01)
- Restriction: hidden on web and Node-hosted pages. Origin: M,A. Status: EIC (`utilityGate.ts utilityVisible`; `utilityAvailable`). Class: D2. Quote (MC-3370): "Android + desktop over All platforms and Desktop only for now ... Web and Node-hosted stay hidden until a later decision". MC-933(2) first said "Desktop first". Rationale: phones are the primary device; store2 holds presets and workspaces. The store2 dependence is architectural; web/Node hiding is a decision "until a later decision" (temporary). Prevents: Utility/Hybrid on hosted pages (private-LAN self-hosters). Configurable: only by a new decision. Confidence: high.

**AUD-061 Utility/Hybrid prompt is free of character, user persona, lorebook and chat** (D-02, R-6)
- Restriction: request text = (Hybrid persona) + preset instructions + workspace instructions + optional summary + turns. Origin: M (MC-933(6) "New Utility entry", "no hidden character"; MC-937(1) force JSON-schema/extraction off; 2026-12-04 terminology "Utility mode = full utility, no RP features (no persona, no character, no lorebook, no RP memory)"). Status: EIC (`utilityPrompt.ts` docblock). Class: D2/D1. Note (R-6): "persona-free" Utility is enforced by dropping the persona text at send, not by refusing persona presets (`homeHybrid.ts taskPresetChips`: "a persona preset runs in Utility mode too"). Prevents: RP data leaking into task requests or tool output. Workflows prevented: "ask Hybrid about my character" (deferred, AUD-066). Approval: Y. Confidence: high.

**AUD-062 Request-format allowlist and plugin-provider refusal** (D-03, E-16)
- Restriction: only OpenAI-compatible, Anthropic, Google Cloud, Vertex AI; plugin model providers refused (`blockPlugins: true`; `request.ts:695` "Plugin calls are blocked by the caller."); OpenRouter with instruct prompt refused; model must be set. Origin: M (MC-933(4) "Accept all (Recommended)" bundled Q4; MC-937 Q15 "Refuse plugin providers (Recommended)"; stated rationale "plugin model providers cannot receive the preset temperature": a technical-parameter reason, not security). Status: EIC. Class: D2; Gate 1 reviewer finding F2 (allowlist not denylist) was a reviewer correction (R, D3). Applies to Hybrid by the shared-engine ruling (MC-7884): INFERENCE that the maintainer intended it for Hybrid. Workflows prevented: plugin-provider models (first-class in RP, MC-123). Configurable: in principle (pass only supported params). Confidence: high.

**AUD-063 Plugin interceptors skipped for Hybrid, Utility with tools, Iris** (D-04, E-22)
- Restriction: V3 body interceptors never see Hybrid requests (always), Utility requests when a workspace is bound, Iris requests, Hybrid/workspace summaries; Utility without workspace keeps interceptors ("as MC-998 decided"). RP runs plugins normally. Origin: M. Status: EIC (`suppressesInterceptors`, `utilityConversation.svelte.ts:788-791, 1370-1375, 1816-1818`; `irisSession`). Class: D2. Quotes: MC-3378 ("Yes, skip with tools" over "Never skip": "file contents and tool arguments stay away from plugins"), MC-7886 ("Always block (Recommended)", cited by code; not read by areas), MC-6895 (Iris, via lane A).
- Objective: private file text never reaches plugin code; mechanism: a boolean keyed on the run's abort signal. The Hybrid-without-workspace case blocks even with no files or tools; the recorded rationale is only precedent from Iris. Personal-BYOK: the user installed the plugin; a per-conversation opt-in could keep the guarantee; no decision considered it (UNKNOWN). Confidence: high.

**AUD-064 Mode switching only on an empty conversation; no RP to Hybrid conversion** (D-06)
- Restriction: the Utility/Hybrid switch works only on an empty conversation ("Start New to switch"); New keeps the mode; a saved conversation reopens in its record's mode; there is no conversion between an RP chat and a Utility/Hybrid conversation (different stores and record kinds; absence by construction, no decision either way). Origin: M (MC-7888 "Lock + New (Recommended)"), A. Status: EIC. Class: D2. Workflows prevented: adding a workspace mid-conversation, flipping Utility to Hybrid keeping history. Confidence: high.

**AUD-065 Workspace tool surface per mode** (D-09)
- Restriction: with a workspace, tools = 7 workspace tools (+ `read_skill` if library skills enabled) + folder tools (only if the workspace has a folder consented on this device) + approved workspace scripts (max 16) + workspace MCP server tools; one advertisement function for both modes. Origin: M. Status: EIC. Class: D2. Sources: MC-3337/3371/3375, MC-7990, MC-9736, MC-11880 ("Same as Utility (Recommended)", rejected: read-only folder tools in Hybrid, a Hybrid note line on the card). Rendered output: MC-11881 chose "Allow sanitized Markdown later" over the recommended "Lock plain text"; reply text stays plain. Confidence: high.

**AUD-066 Hybrid reads no characters or lorebooks until a "picked scope" stage** (D-05 second half)
- Restriction: no character or lorebook reads; "Reading everything through the existing read tools is rejected". Origin: M. Quote: MC-7882 "Picked scope later". Status: EIC by absence; stage ABNI (no later stage built). Class: D2; temporary by wording. Configurable: "picked scope" is the maintainer's own mechanism. Confidence: high.

**AUD-067 Persistent Assistant (A1): data and lifecycle only** (D-15)
- Implemented: `utilityAssistants` list and `defaultUtilityAssistantId` config-root fields; records `{v:1,id,presetId,name?,memory?}`; cap 100; assistants belong to Hybrid only (`setUtilityMode` clears assistantId; `setUtilityAssistant` refuses outside Hybrid); the assistant's preset replaces the screen preset (MC-12554); delete cascade hooks; `.bin` export names assistants in the leave-out warning (MC-12551); settings-only `.rtb` excludes both keys; import keeps the page's list (MC-12552). NOT implemented: Home UI (A2 #2196), default selection UI, startup resume (A3), memory, grants, Quick Chat binding.
- Origin: M (MC-12550 "Maintainer ruling 2026-12-17 (AskUserQuestion)"; MC-12554..12558 are Tier 2 plan decisions answering Q1-Q5 per A1-PLAN.md:216), P. "Assistant belongs to Hybrid only": origin spec/Utility-parity default; Q8 (Utility temporary access included, not the recommendation) is the only related maintainer text; no recorded quote for the identity restriction (D3/D8). Status: EIC (data). Confidence: medium-high.

**AUD-068 Iris: separate surface, open character only; promised revisit not recorded** (D-14)
- Restriction: Iris sees only the open character and its chat; character lorebook only (chat and module lorebooks excluded, MC-7066); plugin interceptors suppressed; opt-in `irisEnabled`; four formats; own `ToolLoopState`, `blockPlugins: true`, `useStreaming: false`; no platform gate in code (Iris works on web/Node too). Origin: M (MC-6870, MC-6893, MC-6895, MC-6897, MC-7030..7032, MC-7066). Status: EIC. Class: D2. MC-6897 "Iris is a surface of its own, separate from Utility; the relation is revisited when Utility gains tools"; #1271 re-ruled MC-7883 "Stay separate (Recommended)... revisited after Hybrid ships". Hybrid has shipped; no revisit recorded (UNKNOWN): an outstanding promised review, not a misapplied rule. Iris history in the .bin leave-out warning: UNCERTAIN. Confidence: high. (The 2026-12-02 Iris findings "Iris is unreachable and its tools never run" are refuted by code: area D R-2.)

#### Group E: providers, network, plugins, MCP, scripts, hooks

**AUD-069 MCP is supported with consent (reversal of MC-3338)** (E-01)
- Restriction: none as a blanket. HTTP MCP servers on every platform where Utility shows; stdio on desktop only; module/card MCP retained; built-in `internal:*` clients. Origin: M. Status: EIC. Class: D2. Quote (MC-7990, 2026-12-05): "A workspace may enable MCP servers for Utility runs: HTTP servers on every platform where Utility shows, stdio servers on the desktop app only, with the existing command consent... Hybrid with a workspace gets the same servers, prompts and grants as Utility." Answers "Reverse, HTTP + desktop stdio (Recommended)", "Listed, marked desktop-only (Recommended)", "Yes, same as Utility (Recommended)". MC-3338's own scope was "this ticket" (#202): "MCP servers and stdio are out of this ticket", never a permanent prohibition. Remaining: no MCP in a workspace-free chat (MC-7213, AUD-010); whether MCP becomes available to workspace-free granted-folder Hybrid is NOT decided (spec line 45 proposes a selected folder "never imports ... MCP servers"). Enablement is per workspace and per server. Confidence: high.

**AUD-070 stdio MCP and spawn only on desktop** (E-03, D-11, F-02)
- Restriction: stdio servers are kept in workspace config marked desktop-only; their tools are not offered on Android or hosted Node; refusal comes before any consent prompt (`stdioSpawn.ts:12-17`; Android capability has no shell). Origin: E,A (no spawn on Android/web); M for "listed, marked desktop-only" (MC-7990). Status: EIC. Class: D2/D8 (platform fact; no maintainer choice needed; no ruling considered an "Android remote MCP bridge": UNKNOWN). Not user-configurable. Confidence: high.

**AUD-071 Native private-network block for plugins, card Lua and MCP** (E-06)
- Restriction: native requests on behalf of V3 plugins (`nativeFetch`/`risuFetch`, incl. plugin providers), card Lua `fetchNative`, and all HTTP MCP may reach loopback and public addresses only; private/LAN addresses are refused unless a device-local default-off toggle ("Allow local network for plugins, cards and MCP", Advanced settings, warn on enable) or a per-server toggle is on; redirects and resolved addresses are checked the same way; blocked requests fail with a named error, no per-request prompt. NOT applied to first-party provider, embedding or auxiliary requests (MC-898 Q1: "app requests to user-configured provider URLs are unchanged"; verified `globalApi.svelte.ts:3280` `policy: internal?.nativePolicy ?? null`; callers of the policy: v3.svelte.ts, mcplib.ts, libraryTransport.ts, scriptings.ts).
- Origin: M,S. Status: EIC (`src-tauri/src/net_policy.rs`, `privateNetworkConsent.ts`, `untrustedFetch.ts`; Node mirror `server/node/proxyPolicy.cjs`). Class: D2 (MC-898 item 10 card-Lua extension recorded after a Gate 1 reject: D4-like). Quote (MC-878, lane A's rendering): "Native network authority (plugins, imported MCP, and the Node generic proxy): LOCALHOST by default; other private/LAN destinations are locked behind a toggle that shows a warning." MC-7995 "Server toggle OR global (Recommended)". Hosted Node: the generic proxy policy is operator-set by env `RISU_PROXY_ALLOW_PRIVATE=1`; a Node-hosted local-LLM user needs the operator to set it. Objective: untrusted plugin or card cannot probe the LAN; mechanism: address classification. Configurable: already. Confidence: high.

**AUD-072 Cross-host redirects refused for library MCP servers** (E-07)
- Redirect to another origin fails with a named error until the user enters the final URL (native flag `sameOriginRedirects`; `net_policy.rs` REDIRECT_MARKER). Origin: M,S (MC-7995 "Refuse cross-host redirects (Recommended)", "All library servers (Recommended)"; custom secret headers and bodies would follow a redirect). Status: EIC. Confidence: high.

**AUD-073 Caps on untrusted MCP server text and results** (E-08)
- 1024-char descriptions, 64 tools per server, 128 per run, text results 64 KiB, bad names skipped. Origin: M,S,A (MC-7999, "Caps, skip bad names (Recommended)"). Status: EIC. Configurable: constants. Confidence: high.

**AUD-074 MCP secrets travel only in encrypted .rtb; MCP modules refused at share points** (E-09)
- MC-7996 (maintainer "Travel in .rtb"/"Accept"); MC-2955 (maintainer "Refuse MCP modules (Recommended)", "No opt-in (Recommended)"). Origin: M,S. Status: EIC. A secrets/data-integrity rule, not a capability limit. Confidence: high.

**AUD-075 No built-in web search/fetch/browser tool for the assistant: never decided** (E-10, E-11, E-27)
- Fact: `advertisedFor.ts` offers workspace, optional `read_skill`, folder, script and workspace-server tools; no search or fetch tool. `internal:googlesearch` (tools `google_search`, `google_search_images`, class `free`) is an inherited upstream built-in reachable through the RP module import list (`mcp.ts:716`); it uses the user's own Google API key and engine id (localforage store carried in `.rtb`, `sideStores.ts:95`).
- Decision evidence: MC-3375 "The nested AI call (`runLLM`) and web search run without a prompt." classifies prompt policy; it neither approves nor forbids offering search to the assistant. Issue #2167 (OPEN, design-only, "Not yet scheduled", no comments) lists 8 questions: "4. Authority: a network grant with its own approval prompt and duration, separate from folder grants", "5. Injection boundary: fetched content is untrusted. A fetched page must never trigger file tools in the same run without fresh approval", "3. Browser access ... recommend leaving out of v1": issue-author design directions (P/R). MC-12703 only defers heavy work on #2167/#2168 to after the quota reset (administrative). Provider-native search (`responses.ts:307-309` `web_search_preview`): "SKIP" in Findings-2026-12-14-provider-api-gaps.md, "Decisions on file: zero hits ... undecided, not refused" (agent triage). CAMPAIGN-MAP:27 records a lane A recommendation that fetched text carry the M1 provenance mark: not decided.
- Indirect route allowed today: enable an HTTP MCP server that searches or fetches in a workspace (each call prompts, MC-8680; network rules MC-7995). Origin: U. Status: UNKNOWN / never decided. Configurable: a future search tool could be fully BYOK and keep the injection boundary (design space, not a settled limit). Confidence: high that no prohibition exists.

**AUD-076 External-integration network rules** (E-12)
- TTS: refuse before the request when a non-default TTS `baseURL` would receive the app-wide key (MC-883 Q5, option A); Python sidecar install: one confirmation naming packages (MC-898 Q5); the plain-web CORS proxy (MC-875) is superseded by MC-876. Origin: M,S. Status: EIC. Configurable: the key could be per-endpoint. Confidence: medium-high.

**AUD-077 BYOK provider routing is unrestricted by the net policy; Android release cleartext** (E-13, E-14)
- Restriction: none from AUD-071; first-party provider URLs (including LAN and loopback local models) are allowed as configured. Android release `usesCleartextTraffic=false` (MC-1518): the maintainer chose (CHORE-724 option (b), cited as MC-1530; entry at Maintainer-Context ~27143) that http:// AI requests on Android use the existing native path; MC-12750 leaves "the Android release cleartext reach to a LAN host" as an open device row. llama.cpp (#2168 closed, PR #2184 merged; MC-12750, "B + model list discovery", maintainer via AskUserQuestion): a catalog preset on an ordinary `custom` connection, "Fetch models" reads `<url>/models`; no new persisted format. Hosted Node needs `RISU_PROXY_ALLOW_PRIVATE=1` for a LAN host. Origin: M,E. Status: EIC. Confidence: high.

**AUD-078 Provider fallback list (RP); spec "no silent provider fallback"** (E-15)
- MC-123 (maintainer "Main first, then list"; "Move on like any model"): the selected model first, then each list entry; preset fallback/aux models are disclosed on switch (MC-4047 "Disclose in the note"). The spec line :50 "no silent provider fallback" is a third-party proposal in tension with MC-123 for RP; no MC adopts it for Hybrid (grep for "silent provider fallback": 0 hits). Origin: M (RP), P (spec). Status: EIC (RP), PROP (Hybrid). Confidence: medium-high.

**AUD-079 Embedding and auxiliary provider rules** (E-17)
- API-first embeddings, local as free fallback (MC-2814; MC-2656 "S3 API-first"); unreachable API embedding means keyword-only for that send (MC-2657 "Keyword-only until back"); phones use remote embedding with lexical fallback plus notice (MC-8072). Fallback inside embeddings is explicit and disclosed. Hybrid B2 spec rows ("Use an explicitly configured model", attribution, cost) are PROP. Origin: M. Not a security restriction. Confidence: medium-high.

**AUD-080 V2.1 and V2 plugin execution retired; data kept** (E-19)
- Restriction: V2.1 and API-version-2 plugins never execute; data kept byte-for-byte through saves and `.bin` export/import incl. the enabled flag. Origin: M. Quotes: MC-349 maintainer "what if we retire V2.1 entirely? upstream also states that V2.x will be dropped in the future and strongly discourages its use."; answers "Retire 2.1 execution, keep data (Recommended)"; MC-348 "V2.1 was actively retired from community when upstream maintainer showed that there is security concern"; MC-504 "Yes, update it"; MC-1714 v2 "Retired, like V2.1". Status: EIC (`loadV2Plugin` only logs). Class: D1/D2. Amends MC-175 for V2.1 only. Workflows prevented: old V2.1 plugins; the maintainer stated they have none. Configurable: not without reversing a security-motivated retirement. Confidence: high.

**AUD-081 V3 plugin permission model** (E-20)
- MC-1077 (maintainer Q1 "Both, db first", Q2 "Reject with an error", Q3 "Every 3 days + per session", Q4 "Yes, ask again", F1 "Fix for every permission (table)"); MC-883 Q4 (seven character/chat index APIs need `db`); MC-2047 (.rtb restore always clears grants, "Clear them too (Recommended)"). Origin: M,S. Status: EIC. Plugins are suppressed for assistant bodies (AUD-063). Configurable: grants are user-given. Confidence: high.

**AUD-082 V3 plugin sandbox and execution placement** (E-21)
- Each V3 plugin is a hidden `srcdoc` iframe with `sandbox="allow-scripts allow-modals allow-downloads"` only, no `allow-same-origin` (`factory.ts:2029-2031`; Findings-2026-12-09-1583-plugin-offload.md section 2). Maintainer decisions from #1583 (AskUserQuestion 2026-12-09): MC-9891 opt-in per-plugin Worker; MC-9892 "Stop for this session" action ("the watchdog itself still never stops a plugin on its own"); MC-9893 "Plugin hooks that chat awaits get no hard time budget ... Chosen over a generous budget that skips the hook" (auto-stop rejected because it "could break upstream plugins that legitimately run long"). Sandbox attributes are inherited (I). Origin: I,M. Status: EIC. Not user-configurable (sandbox). Confidence: high.

**AUD-083 No Content-Security-Policy configured** (E-23)
- `src-tauri/tauri.conf.json:85` is `"csp": null`. MC-898 item 9: the designer's "do not set one" is "accepted as part of the plan, pending Gate 1 ... who accepted it is not stated in answers-r1.md: TODO(evidence)". Designer reasoning (flagged as not the maintainer's): Tauri 2.12.1 adds `'self'` and nonces to `script-src`, turning off `'unsafe-inline'`; "any CSP compatible with MC-175 would need `*` for resources and inline script". Also `capabilities/migrated.json` grants `http:default` for any `http(s)://*` URL and `opener:allow-open-url` for http(s)/mailto/tel; MC-898 notes E5 (`desktop.json` unscoped `http:default`) "left, because it has no effect (capabilities merge)". Origin: A,P,I. Approval: partial/UNKNOWN. The real plugin network policy is native (AUD-071), not capability scopes. Confidence: medium.

**AUD-084 Trigger-Lua cap; workspace scripts are pure with hash-bound approval** (E-24)
- MC-10440/10442 (maintainer AskUserQuestion "Always on, no setting (Recommended)"; the "Setting, default on" option was offered and not chosen): one trigger-Lua call may run at most 5 s of main-thread time, for every card including upstream cards (upstream has no cap); MC-9731 Lua heap 32 MiB for script calls; MC-8520 hooks start as rules, no code, scripts later as Lua in a terminable Worker ("rules first, lua follow up", "Separate ticket (Recommended)"); MC-8522 typed-in first, restored/imported scripts inert until approved on the device, keyed to content hash; MC-8523 "Pure first, reads later (Recommended)": scripts have no file, network, database or app API, network access "rejected"; MC-9732 scripts run in the page's Worker, never on a server. `runScriptTools.ts` and `internal:script` (class `code-run`: prompt, no always) exist; shipped extent not traced by area E. Origin: M,S,A (WebView freezes #1651/#1718). Status: EIC. Scope: RP cards; workspace scripts. Configurable: reads deferred ("reads later"); network rejected. Confidence: medium-high.

**AUD-085 Hooks are declarative rules only; never approve** (E-25)
- Declarative rules, no code (MC-8520); rules can reference capability classes; hooks only refuse or add context before the dialog (`hookEngine.ts` docblock; `hookRefuses`). Scope: Utility/Hybrid workspaces. Spec line 45 proposes a selected folder never imports application hooks, MCP servers or workspace settings (AUD-098). MC-3338's consequence line: "Workspace instruction files are untrusted input: they cannot change the tool set or the permission rules". Area A U-7: `hookEngine` auto-allow paths were not read in full (TOOLS-RESEARCH.md:336 says hookEngine not read). Origin: M. Status: EIC. Confidence: medium-high.

**AUD-086 Dev-agent rules that look like product rules** (E-26)
- `*.invalid` blocks (docs/workflow/live-checks.md:111 "Prove a block only against non-existent synthetic hosts ... Never fetch a real forbidden host"), "no requests to RisuAI/Realm services", "synthetic fixtures only" and "no probes of external community services" are agent testing rules, not product behavior (the product still contains Realm features: MC-061, MC-1174, MC-2782). Included so the two are not conflated. Origin: P,I. Status: n/a (process). Also, `#1583` in the audit brief is an issue number (plugin offload findings), not MC-1583 (an unrelated chat-pack/Chrome-policy decision). Confidence: high.

#### Group F: desktop and Android OS integration

**AUD-087 Desktop shell allowlist: node, npm, docker, uvx, npx with any args** (F-01)
- Restriction: only the `main` window on desktop may spawn `node`, `npm`, `docker`, `uvx`, `npx` (Windows `npx.cmd`) with arbitrary arguments (`args: true`); no other binary; spawn reaches stdio MCP servers via `stdioSpawn.ts:97` (the only `Command.create` in `src/ts`); `shell:allow-kill` and `shell:allow-stdin-write` are unscoped. Capability files: `desktop.json`, `desktop-npx-windows.json`, `desktop-npx-unix.json`, `migrated.json`, `android.json`.
- Origin: I (upstream capability), M (consent), S. Status: EIC; hardening beyond consent PROP (#2174 open, not staged). Class: D2 (MC-883), D1 (MC-12702). Sources: MC-873, MC-877, MC-883 Q1-Q3, MC-7474, MC-7998, MC-8563/8564/8566/8567, MC-9380 ("The maintainer chose to add the capability in S5"), MC-12542, MC-12702, #2174 body ("Lesson from the theme pack validator: safeguards driven by adversarial review have restricted legitimate capability; do not repeat that."). Approval: Y for consent-first design and the shipped capability; no decision prohibits spawning in general; why the list is exactly these five: UNKNOWN (inherited, no MC chooses them).
- Prevents: imported module/card/plugin running programs without consent. Workflows prevented: any binary outside the five (e.g. `python`, `bash`). BYOK: consent rationale applies; a user-configurable list is plausible but undecided. A general "agent runs a command" tool was never proposed in maintainer-facing material (TOOLS-RESEARCH candidate list has none). Confidence: high.

**AUD-088 Skill scripts and instruction text never run programs or change the tool set** (F-03)
- MC-3338: "A Utility run takes instructions from AGENTS.md and SKILL.md ... its tools are the app's built-in tools only. MCP servers and stdio are out of this ticket."; "Skill scripts do not run"; MC-3376 "Skill scripts never run." Origin: M. Status: EIC. Class: D2. MC-3338's MCP/stdio exclusion was narrowed by later maintainer-asked features (MC-8564, 8567), not reversed for skill scripts. Needed technically: no (desktop could spawn); product/security choice. Configurable: not today. Confidence: high.

**AUD-089 No tray, autostart or close-to-background: never decided** (F-06)
- Facts: no tray, no autostart, closing the window ends the process and every run (INFERENCE from Tauri defaults; a PC check would confirm); `lib.rs` has no `tray`, `on_window_event` or `prevent_close`. Spec :112 "Tray behavior and launch at login remain separate decisions. Do not change normal exit semantics" is a third-party proposal. Zero MC/Decision-Index hits for autostart, launch at login, single-instance, global shortcut. Origin: U,A. Status: UNKNOWN / NEVER DECIDED. Any tray or residency work needs a fresh maintainer decision (new plugin and capability = security surface, RECON:190). UNCERTAIN: Windows close behavior (observation needed: close the window during a live reply). Confidence: medium.

**AUD-090 One application window; one save loop** (F-07)
- One window `main` in config; `lib.rs:743` comment "This app has one window; another webview's load would cancel its live streams" (`cancel_all_streamed_fetch`); capabilities scoped to `main`; spec :44 "one conversation owner, one request path and one authoritative save loop". Spec :112 "A separate window requires proof of narrow IPC, event ordering and one writer." Origin: A,I. Status: EIC. Class: D5/A. A second window would touch the single-writer save contract (critical). Confidence: high.

**AUD-091 Single instance** (F-08)
- Second launch forwards file/URL inputs to the first instance and focuses it; the callback does `set_focus` and `expect("no main window")` (`lib.rs:933-942`); it does not unminimize or show. Known defect (C0-SPIKE) and planned fix in #2198. Origin: I,A. Status: EIC. No MC. Confidence: high.

**AUD-092 Clipboard** (F-09)
- Writes via WebView `navigator.clipboard` with an `execCommand('copy')` fallback on user gesture; no clipboard read anywhere (`readText` unused); a refused write is reported honestly ("Honest failure (Recommended)", maintainer via ask options; Maintainer-Context ~34094-34103, ~5251-5278, ~49442). Agent-tool clipboard (C7/C8 in TOOLS-RESEARCH): proposals only; C8 read "privacy-sensitive ... Proposed: no tool" (R/P). No decision prohibits a clipboard tool; Q3 ruling (card with copy button vs autonomous write): TODO(evidence). Origin: E,M,P. Status: EIC. Confidence: medium.

**AUD-093 Android reply notification and keep-alive foreground service** (F-10, F-15)
- Facts: foreground-service reply notification (status plus Stop) while work runs; permission asked once on the first reply, "if denied, never ask again; the service still runs with a hidden notification" (MC-260 item 2); "Automatic on the Android app while work is in flight" (item 3); type `dataSync`; reply notices only for chats not in view; Stop stops every chat reply; manifest permissions INTERNET, FOREGROUND_SERVICE, FOREGROUND_SERVICE_DATA_SYNC, WAKE_LOCK, POST_NOTIFICATIONS, VIBRATE, REQUEST_INSTALL_PACKAGES, ACCESS_NETWORK_STATE. Platform limits (E): no wake with the app closed; `dataSync` budget (6 h per 24 h per SUBAGENTS-RESEARCH:222, not re-verified); the page may be killed while hidden (MC-260 item 9 "Save as of hide"). #2040 CLOSED: MC-11910 (session finding, no maintainer question): 20 of 20 valid reps applied the hidden reply; the foreground service ran in every rep, notifications OFF included; one window-2 rep not reproduced, unexplained. Utility/Hybrid runs are NOT covered today; #2195 Q-B1 will cover them (ABNI). Origin: M,E. Status: EIC. Confidence: high.

**AUD-094 Desktop notifications use the WebView API only** (F-11)
- No `tauri-plugin-notification`; the desktop reply notice is the WebView `Notification` (silent) gated by the upstream `notification` setting and permission `granted` (`replyNotice.ts:152-157`); a native desktop notification plugin was never decided (TOOLS-RESEARCH C6 candidate only). Whether WebView2 shows a Windows toast: UNCERTAIN. Origin: I,A. Status: EIC. Confidence: medium.

**AUD-095 Desktop updater** (F-13)
- Desktop only, boot check capped 10 s, remind-later (ignore, 1, 3, 5, 7 days), `requireSignedVersion: true` with a minisign pubkey in `tauri.conf.json`, endpoint is the fork's GitHub release; user must click install; Android updates use a separate flow (`latest-android.json`; REQUEST_INSTALL_PACKAGES). MC-3233 "Turn the boot update check back on ... No upstream service is contacted." (supersedes MC-154); MC-4950 key rotated; MC-12362 allowed GitHub for one run. Origin: M,S. Status: EIC. End-to-end signed install over an older version: not run in the 2026-12-11/12 desktop findings (later findings not read: UNCERTAIN). Native traffic: one `CONNECT github.com:443` per boot. Confidence: medium-high.

**AUD-096 URL opening and deep links** (F-14)
- Opener allows http, https, mailto, tel only (`migrated.json`); deep-link schemes `risutaniumlocal`, `risuailocal`; file associations risum/risup/charx/byaf (+ png/jpg/json viewer). Origin: I,M. Status: EIC. Not examined further. Confidence: medium.

#### Group G: other constraints and the v2 spec restriction table

The v2 spec cites no MC ID, issue number or decision (area G1 F1). Rows below are those spec restrictions not covered by blocks above. Authority column in area G1's full 43-row table is summarized in Section 8 and Section 10.

**AUD-097 Spec: "A dedicated Local-only policy remains out of scope"** (G1 row 1)
- Attributed to the maintainer request (spec line 17: "The maintainer requested Persistent Assistant, Hybrid long-term memory (LTM), Quick Chat ..."); no MC records it (RECON.md:159). Origin: U. Status: DOC. Approval: U. Needed: the maintainer statement. Confidence: low.

**AUD-098 Spec: selecting a folder never imports instructions, skills, scripts, hooks, MCP, workspace settings** (G1 row 5)
- Supported by MC-7213, MC-8009(14) "folder's own AGENTS.md and skills NOT loaded" (RECON.md:116) and MC-3376 "Skill scripts never run"; granted-folder use is MC-12540. Origin: I,M. Status: partly ABNI. Approval: Y via those MCs. Confidence: medium-high.

**AUD-099 Spec: a bound conversation does not inherit personal folder grants** (G1 row 6)
- Spec :46 "**Proposed default:**". No MC states it; MC-7197 "Hybrid shares its workspace's grants" is compatible, not the same (RECON.md:104). MC-12540 settles overlap (strict rejection; "reject overlap, no personal grants inside a bound workspace": ruled by Q4, lane A summary `Agents/Handoffs/archive/laneA-2026-12-13.md:343`; no MC states it; verbatim answer missing) but does not state the inheritance sentence. Origin: P (partly M via overlap). Status: PROP. Under MC-8040 it needs its own ruling (G1 F3). Confidence: medium.

**AUD-100 Spec: Utility persona-free; temporary folder access only in an explicitly enabled workspace-free task** (G1 row 7)
- Persona-free is supported by MC-7880, MC-7887 (AUD-061). Workspace-free Utility temporary access has no MC; Q8 "Utility included" was not the recommendation (Handoff laneA-2026-12-17.md:46) but its text is unrecoverable; staging is "a later slice after D2". Origin: P,M(Q8). Status: PROP, partly approved; not implemented. Confidence: low-medium.

**AUD-101 Spec: RP and Iris gain no access; selection, memory, prompts, imports, shortcuts, tool output can never grant authority** (G1 rows 8-9)
- Iris separate: MC-6893/6895/6897/7883; RP mutating tools allow-once or deny: MC-3375; per-call approvals and a judge may never widen: MC-7981/7982; "no record, grant or import can lift" the secret floor: MC-8002. The enumerated list is new. Origin: I,S,P. Status: DOC/PROP; consistent with MC-12540 (the page never supplies a path as proof). Confidence: medium.

**AUD-102 Spec: BYOK; no silent provider fallback, background network services or new cloud dependencies** (G1 row 11; spec :50)
- No MC uses "BYOK" (RECON.md:160); MC-7202 "no second vendor sees the text"; MC-8002 remote provider disclosure. "Background network services" and "new cloud dependencies" have no MC. In tension with #2167, #2178 and the Android notification idea in #2150 (F5 UNCERTAIN whether it restricts an always-on assistant). Origin: P. Status: DOC. Approval: N. Confidence: medium.

**AUD-103 Spec: startup resume opt-in; no auto-send, workspace rebind, tool replay; no background consent or automatic execution on resume** (G1 row 14; spec :77, :111)
- Partial MC support: MC-10398 "New always starts a fresh one". Otherwise P. SUBAGENTS-RESEARCH.md:146 calls the spec line a "hard constraint" while naming it "proposal text in a spec the maintainer adopted as a campaign base, not MC entries"; TOOLS-RESEARCH.md:254 repeats; any option that reverses them needs an explicit maintainer amendment. Origin: P. Status: PROP. Confidence: medium.

**AUD-104 Spec: chats unbound on migration; deletion revokes grants and removes LTM but keeps raw history; orphans never resolve by name** (G1 row 15)
- No MC (RECON.md:185); A1 Q2 answer "stop and keep the assistant" on a failing delete step is related; A1 merged (#2166) per CAMPAIGN-MAP.md:16; the rest unverified. Origin: P,M(partial). Confidence: medium.

**AUD-105 Spec: fail closed on ambiguity; recheck identity, links, mounts before each use** (G1 row 31)
- In tension with MC-8040 and with MC-8009(6,7) (network shares allowed; cloud files normal). The D1 design adopted a mix (D-11, D-22, D-27 WSL refused by maintainer QN5). Origin: P,S. Status: PROP; partly realized by D1-DESIGN section 6 (identity may only add refusals). Confidence: medium.

**AUD-106 Spec: Undo "cannot overwrite a subsequent edit"** (G1 row 34)
- Conflicts with MC-8008(2) (Undo offers "restore anyway": current content saved first) and D-10 "Undo over a later edit: Workspace parity" (default). Origin: P. Status: PROP; conflict unresolved; part of the open D3 wave. Confidence: medium.

**AUD-107 Spec: binary-safe copy, synthetic PDFs, no file bytes in prompts** (G1 row 35)
- Contradicted by MC-8007 text-only (AUD-031); needs reversal or extension of MC-8007 for the copy path. Native layer is byte-safe. Origin: P. Status: PROP. Confidence: high.

**AUD-108 Upstream compatibility and `.bin` leave-out warnings** (G1-01)
- `.bin` round-trips with upstream without loss; upstream need not read fork storage; fork-only data stays in store2/`.rtb` with a named warning (MC-774); oversize data omitted only after confirmation (MC-223); MC-685 "it does not have to contain utility/hybrid mode data"; MC-175. Origin: M. Status: EIC per MC. Effect on new kinds: a leave-out warning line plus 7 locales; no prohibition. D1-DESIGN section 15 ruled the `.bin` leave-out is the assistant list only (spec :188 says "named omission warning and confirmation for fork-only data": MC-774 requires only a warning; confirmation is MC-223/MC-3076 only, RECON.md:52). Objective: no upstream data loss; mechanism: named warning. Confidence: high.

**AUD-109 Storage format and forward migration** (G1-02)
- MC-350 "Auto migrate, no downgrade"; unreadable data "Stop and keep it"; MC-011 (fork never shipped) removes legacy-recovery duty for pre-release fork formats. New persisted kinds need a forward migration and a persisted-format maintainer ask. A cost per kind, not a barrier. Origin: M,S. Status: EIC. Confidence: high.

**AUD-110 Keystore-undecryptable keys exported empty; MCP secrets only in encrypted .rtb** (G1-03)
- MC-3074/MC-3076: warn, write empty (never ciphertext), cancel writes no file, for `.bin` and `.rtb`; enforcement ticket #495 still open (AGENTS.md); MC-7996. Applies to any new credential-bearing data (email, calendar tokens); the v2 spec stores none (RECON.md:54 INFERENCE). Origin: M,S. Status: approved; enforcement open. Confidence: high.

**AUD-111 Hosted build is private-only** (G1-04, E-28)
- MC-191 maintainer: "yes, hosted is meant to be private-only, record it."; hardening is framed as integrity, not internet-facing security; MC-8003 rejects a Node host-folder route as "a new remote file-access surface". No effect on a personal assistant; blocks a public multi-user hosted assistant. For a Node user the net policy protects the server's LAN from plugin/MCP-driven requests, but the same proxy serves all UI traffic. Origin: M. Status: DOC. Confidence: high.

**AUD-112 Hardware floor** (G1-05)
- MC-003: "Hardware floor: Raspberry Pi 3 (1 GB) and mid-range phones." Design pressure toward bounded retrieval and lazy indices (spec :99); B1.0 benchmarks carry no Note 9 timings (CAMPAIGN-MAP.md:18); agent-suggested perf bars are soft, safety bars binding (maintainer memory note, not a repository rule). Origin: M. Status: DOC. Confidence: medium.

**AUD-113 Localization and UI copy** (G1-07)
- A PR adding `en.ts` keys carries all 7 non-English locales and passes localeParity (MC-058); UI copy rules MC-5574..5576. EIC in CI. A cost multiplier, no prohibition. Confidence: high.

**AUD-114 Legal and branding files need authorization** (G1-08)
- `docs/branding/**`, Terms-of-Services, Privacy-Policy, `Legal.svelte` need applicable authorization (AGENTS.md). A new assistant data flow may need an authorized privacy-text update. Gated edit, not a barrier. Confidence: high.

**AUD-115 Settings-only .rtb allowlist** (G1-10)
- MC-3359 settings-only `.rtb` allowlist leaves out chats, personas, characters, plugins; MC-7207; MC-10294. New assistant settings need an allowlist ruling (RECON.md:58); MC-12551/12552 handle assistants. Origin: M. Status: EIC per MC. Confidence: medium-high.

**AUD-116 Maintainer principle: warn, do not restrict genuine use** (MC-8040; B-21; G2 obs. 3)
- Verbatim (MC-8040, 2026-12-05, Maintainer-Context ~46671): "warning is fine, but we should not straight up restrict user freedom or other potential genuine use because of potential risk"; entry text: "Workspace security is best effort ... A warning is acceptable; a restriction that takes away the user's freedom or blocks genuine use because of a potential risk is not." and "Later stages that add a protection the user did not ask for weigh it against this ruling". Companion statement: the MC-3638 message (2026-11-22) records that "each loosening of the validator led reviewers to craft hostile packs and the guard to be re-strengthened"; MC-12702/#2174: "Lesson from the theme pack validator ... do not repeat that." Origin: M. Status: DOC (a principle, not a mechanism). Observations: RECON.md:117 flagged "Needs a ruling per restriction"; D1-DESIGN does not cite MC-8040 (grep of `8040` over hybrid-v2: 4 hits, all RECON/CAMPAIGN-MAP); the maintainer nevertheless kept hard restrictions where asked explicitly (MC-8861, MC-8863 floor and bind refusals). Confidence: high on the text; INFERENCE that D1 restrictions were not checked against it.


---

## 3. Tool execution and approval matrix

Source: area A (static reads of `toolCapability.ts`, `toolAuthorize.ts`, `toolGrants.ts`, `approvalSlot.ts`, `advertisedFor.ts`, `utilityConversation.svelte.ts` at 4de9325ef; no test run). Blast radius (area A, read from the FLAGS table `toolCapability.ts:57-74`, not mechanically counted): 17 capability classes; 14 prompt (`workspace-write`, `workspace-delete`, `folder-write`, `folder-delete`, `instruction-write`, `overwrite-move`, `fs-write`, `code-run`, `network-mcp`, `stdio-call`, `data-write`, `code-write`, `memory-write`, `unknown`); 3 do not (`read`, `free`, `folder-read`); 4 can be saved as "always" and offer "this reply" (`workspace-write`, `workspace-delete`, `network-mcp`, `stdio-call`); 1 is `autoApprove`-eligible (`workspace-write`, with an inert slot).

Column meanings: NO = no approval required; SCOPE = previously authorized scope (saved "always", device-local, revocable); SESS = per-session (conversation/chat allowance, memory only); RUN = per-run ("allow for this reply"); OP = per-operation (allow once or deny); MAND = mandatory explicit confirmation that cannot be widened; PROHIB = completely prohibited or not offered. (x) = effective default; Y = available; - = not available.

### 3.1 IMPLEMENTED (origin/main 4de9325ef)

| Operation class | NO | SCOPE | SESS | RUN | OP | MAND | PROHIB | Audit IDs |
|---|---|---|---|---|---|---|---|---|
| Read workspace file, list, search, `read_skill` (`read`) | (x) | - | - | - | - | - | - | 001 |
| Read real folder: list, read, search (`folder-read`) | (x) after consent, floor, deny | - | - | - | - | - | refusals: secret floor, protected roots, `.git` write | 001, 025, 027 |
| Web search `google_search` (`free`) | (x) | - | - | - | - | - | - | 075 |
| Nested model call `runLLM` (`free`) | (x) | - | - | - | - | - | - | 001 |
| Dice, Iris `iris-propose-*` (`free`) | (x) | - | - | - | - | - | - | 015 |
| Memory read `readMemory` | (x) | - | - | - | - | - | - | 001 |
| Playground manual tool runner | (x) the user is the caller (MC-3375) | - | - | - | - | - | - | 002 |
| Write, edit, non-overwriting move in virtual workspace (`workspace-write`) | - | Y per tool per workspace | - | Y | Y | - | - | 004, 005 |
| Delete in virtual workspace (`workspace-delete`) | - | Y (MC-7197 keeps always) | - | Y | Y | - | - | 004 |
| Overwriting move (`overwrite-move`) | - | - | - | - | (x) | (x) STRICTEST (MC-3614) | - | 004 |
| Instruction-file write (`instruction-write`) | - | - | - | - | (x) | (x) auditRequired (MC-7190) | - | 008 |
| Real-folder write, edit, move (`folder-write`) | - | - | - | - | (x) diff card, args-bound | widening not offered (MC-7191) | - | 003 |
| Real-folder delete (`folder-delete`) | - | - | - | - | (x) | no always, no this reply | - | 003 |
| Network MCP, workspace-enabled server (`network-mcp`) | - | Y per tool | - | Y (that server) | Y | audit entry required for covered calls (MC-7994) | - | 006 |
| Network MCP, other (module, plugin, library outside a workspace) | - | - | Y (server for chat or conversation) | - | Y | - | - | 006 |
| stdio MCP call (`stdio-call`) | - | Y (workspace server) | Y | Y | Y | spawn consent separate (MC-873/877) | not offered on Android or web | 019, 070 |
| Workspace script run (`code-run`) | - | - | - | - | (x) every call | script source approval hash-bound first (MC-9735/9903) | no always, no this reply | 019, 084 |
| RP internal data write `internal:risuai` (`data-write`, `code-write`) | - | - | - | - | (x) once or deny, plan-bound args | (x) | no saved scope outside a workspace | 009 |
| RP internal fs write `internal:fs` (`fs-write`) | - | - | - | - | (x) | (x) | no saved scope | 009, 040 |
| Memory write `writeMemory` (`memory-write`) | - | - | - | - | (x) | (x) | MC-3375 "memory write tool prompts" | 009 |
| Unlisted tool (`unknown`) | - | - | - | - | (x) | (x) STRICTEST | - | 002 |
| Iris edit application | - | - | - | - | per-card Apply tap (a user action, not a model call) | code cards add a confirmation box | the model has no write tool | 015 |
| Automatic approval by a judge or hook | - | - | - | - | - | - | PROHIBITED in effect: slot constant abstains (`approvalSlot.ts:44-52`; MC-11770) | 014 |
| Any tool in a workspace-free Hybrid or Utility chat | - | - | - | - | - | - | not advertised (MC-7193; MC-3374) | 010 |
| Background, scheduled run, subagent | - | - | - | - | - | - | not present (no mechanism) | 017 |

Previously-authorized-scope rows are conditional: saved grants are void after .rtb restore or profile-replacing .bin import (MC-3415, MC-12544). Per-run allowances end at run end, Stop, New, conversation switch or revoke-all (MC-7851); a round-cap Continue starts a new run and the allowance is gone.

### 3.2 PROPOSED or DESIGNED, not in code

| Operation class | NO | SCOPE (Remember-for-assistant) | SESS (Session) | RUN (Once = run, ends at first approved change) | OP | MAND | PROHIB | Status and source |
|---|---|---|---|---|---|---|---|---|
| Granted-folder Discover and Read | handle plus native right check, no prompt | Y | Y | Y | - | - | floor still applies | APPROVED NOT IMPLEMENTED: MC-12540; Modify, Move, Delete each require Read (D-07, default) |
| Create new file | - | grant Y | Y | Y | per-mutation card (D1-DESIGN R(9): INFERENCE from MC-3375 and spec :131) | fail on existing target | - | MC-12540/12541 plus design |
| Modify existing, Rename/Move in root | - | grant Y (Modify/Move) | Y | Y | card | existing diff and hash checks; validate both ends | - | design; D-08 "Rename: Move only" is a default |
| Delete | - | grant Y (Delete) | Y | Y | card | spec :129 "separate explicit destructive-action approval" | - | PROP; D3 pending |
| Cross-root copy (Read + Create) | - | grant | grant | grant | frozen batch preview, item deselection | no overwrite by default | - | PROP; D3 wave open |
| Cross-root move | - | - | - | - | batch preview | explicit permission for source removal; spec proposes Delete on source | - | PROP spec :165-167; unanswered |
| Drive-level metadata scan (D4) | - | - | - | - | trusted-UI consent | separate consent for file names | no content reads, no persistent index | PROP |
| Web search or fetch (#2167) | - | - | - | - | network grant with its own prompt (issue author's Q4) | fetched page cannot trigger file tools without fresh approval (Q5) | browser automation out of v1 (recommended) | PROP; design ticket only |
| Timer or reminder | - | - | - | - | exact text and time approved at set time (proposal) | - | no model call at fire (recommended; maintainer ruled reminder with no model run in #2192) | PROP / issue text |
| Subagent read-only researcher; write worker | - | narrow-only inherit | - | - | foreground card in the parent | no handle inheritance | write worker not offered (recommended) | PROP (SUBAGENTS-RESEARCH) |
| Scheduled model run, unattended | - | new "allowed unattended" tier required | - | - | - | - | maintainer ruled tool-free scheduled runs (#2194, issue text) | issue-text ruling; not built |
| Memory extraction candidates (B2) | - | - | - | - | per-candidate user approval, source shown | - | - | MC-12701 Ask B2 YES (explicit) |
| Utility temporary folder (Q8) | - | no Hybrid inheritance | Y | Y | card | - | - | spec :47 plus Q8; not sized |
| Quick Chat notification | - | no folder grants by default (open point) | - | - | approvals reveal the full UI | - | tool-free (recommended) | PROP |

---

## 4. Filesystem permission matrix

Source: area B (code read, no test run; Windows desktop has the only device evidence: PC rows H1-H4, mock provider, streaming off, synthetic folder). Columns: A = allowed without per-operation approval; S = allowed with a session grant; C = per-operation confirmation; X = prohibited; N = not implemented (no tool or command exists). For real folders today "Session" does not exist: the only consent is a persistent device-local binding with no expiry, plus per-write "Allow once" or "Deny".

### 4.1 IMPLEMENTED, desktop (Windows evidence; macOS/Linux same code path)

| Operation | A | S | C | X (refused when) | N | Notes |
|---|---|---|---|---|---|---|
| List directory | yes | n/a | no | floor and deny names hidden; links shown as `link`, size 0; `.git` listable | | cap 1000 asked, 5000 native |
| Read text | yes | n/a | no | floor names; file >1 MiB; non-UTF-8 or NUL | | 64 KiB returned per call |
| Read binary | | | | X (tool refuses `binary`; the native layer could) | | listed with size only (MC-8007) |
| Search | yes | n/a | no | floor, deny, `.git`, `node_modules`, links, files >1 MiB, binary skipped | | 5000 files, 32 MiB, 5 s |
| Create file (text, new path) | | n/a | yes | floor, `.git`; >1 MiB; non-text; existing target | create directory N | implicit parent dirs |
| Write or overwrite (text) | | n/a | yes | floor, `.git`; >1 MiB; binary target; read-only or in-use file | | hash-CAS replace; diff card; Undo pre-image <=5 MiB |
| Edit (unique match) | | n/a | yes | as write | | `folder_edit` |
| Rename (same directory) | | n/a | yes | floor or `.git` on either end; destination exists | | `folder_move` no-replace |
| Move (other directory, same root) | | n/a | yes | as rename | cross-root N | missing destination directories created and left |
| Delete file | | n/a | yes | floor, `.git` | directory delete N | never "always"; pre-image <=5 MiB else "no undo" |
| Binary move or delete | | n/a | yes | | | not blocked by the text rule |
| Cross-root (second folder or workspace) | | | | X (one root per run; relative paths only) | N (no copy tool) | |
| Drive root as root | | | | X at bind, no override | | MC-8008(4), MC-8863 |
| Home directory as root | | | | X (`profile-root`); ancestors X via app-data containment | | sub-folders bindable |
| App data, `.ssh .gnupg .aws .git .docker` as or inside root | | | | X | | `app-data`, `floor-dir` |
| Outside the bound folder (absolute path, `..`, link out) | | | | X (grammar, link refusal, exact-name proof) | | no absolute path in the tool schema |
| Network share, mapped drive, WSL as root | | | | allowed today; a share root itself X | | to narrow by MC-12543 (not implemented) |
| Workspace-free chat (Hybrid, Utility, RP, Iris) | | | | X (no folder or workspace tools advertised) | | MC-7193 |

### 4.2 IMPLEMENTED, Android, web, Node

| Operation | A | S | C | X | N | Notes |
|---|---|---|---|---|---|---|
| Any real-folder operation | | | | X (`folder-unsupported`; hidden) | N (SAF #1920, S0 spike only) | MC-8003, MC-11171 |
| Virtual workspace list, read, search | yes | | | binary (refused at import); >1 MiB | | MC-3372/3373 |
| Virtual workspace write, edit, move | | S* (always for this workspace; this reply) | yes | instruction paths escalate; overwriting move STRICTEST | | MC-3371, MC-7850 |
| Virtual workspace delete | | S* | yes | | | final, no trash |
| Page fs plugin | read-only over app-data subdirs (not a tool) | | | | | `android.json` |
| Node server host disk | | | | X (no route; MC-8003) | N | web and Node: virtual workspace only |

### 4.3 PROPOSED or APPROVED NOT IMPLEMENTED (desktop Windows only; Android and web unchanged by D1)

| Operation | A | S | C | X | N | Source |
|---|---|---|---|---|---|---|
| Discover, Read | | yes with the right (Session or Remember) | Once: allowed for the run | floor still applies | | MC-12540; D-13 default rights "Look, read" |
| Search | | needs Read | | | | PROP (FOLDERS-SIZING G5) |
| Create | | right Create | Once ends at the first approved change | existing target X | | MC-12541 |
| Modify, Move | | right (+ Read, D-07 default) | Once ends at first approved change | | | |
| Delete | | right Delete (+ Read) | yes; spec: separate destructive approval | | | |
| Cross-root copy and move | | | approved plan, item deselection | overwrite X by default | N today | spec D3 PROP; wave open |
| Drive root | | | | X for grants; aggregate-only scan proposed | N today | spec D4 PROP |
| Home directory | | | | X (same checks reused, D1; INFERRED from the design headline, verify in D1-1a) | | MC-12540 |
| Outside granted root | | | | X; handle only; invented or stale handles refused | | MC-12540 |
| Network or WSL | | | | one share at a time; WSL X; "this PC" X | | MC-12543 |
| Android SAF folder | | | per-write confirm as desktop (proposed) | | N | #1920 sizing, PROP, no answers recorded |

---

## 5. Memory eligibility matrix

Source: area C. State at 4de9325ef: no Hybrid or Utility memory wiring exists (grep 0). Nothing in 5.2 is enforced in main code; PR #2200 (open) adds the reader and classifier only. Cell tags in 5.2: [S] spec proposal only; [D] maintainer-decided; [Z] designer sizing (M1-RESIZE rev 2 after MC-12701/12780); [A] stated assumption not asked. "Eligible" means a retrieval or extraction source for the same-profile, same-assistant, bound, saved, workspace-free Hybrid conversation unless noted.

### 5.1 IMPLEMENTED on main

| Content class | Raw retention | Manual search | Keyword index | Vector index | Auto extraction | Manual memory creation | Cross-conv recall | Prompt injection | Compaction |
|---|---|---|---|---|---|---|---|---|---|
| User text, ordinary Hybrid chat | Y (200 conversations, 4 MiB default; `conversationLimits.ts`) | N (History UI filters by workspace only) | N | N | N | N | N | N | Y, no provenance filter; summary used in the same conversation only (MC-7202) |
| Assistant reply, ordinary Hybrid chat | Y | N | N | N | N | N | N | N | Y |
| User text, workspace (tool-assisted) Hybrid or Utility chat | Y | N | N | N | N | N | N | N | Y |
| Assistant reply after tool use | Y (may quote file text) | N | N | N | N | N | N | N | Y (summary may carry file-derived text; no marker exists) |
| Tool call arguments | N (never stored; `storedStep` keeps redacted text, MC-7924) | n/a | N | N | N | N | N | N | n/a |
| Tool results | N | n/a | N | N | N | N | N | N | n/a |
| File contents | N as such; only through a user paste or assistant quote | n/a | N | N | N | N | N | N | via quoted text only |
| Messages after a file-context marker | no marker exists (0 matches) | N | N | N | N | N | N | N | Y unfiltered |
| RP chat | Y (store2 chats) | UNVERIFIED | Y ChroMemory lexical when engine on | Y when hybrid retrieval on, opt-in (MC-688, MC-4390/6930; vectors in .rtb, omitted from .bin with warning, MC-2595) | notes S5 per chromemory-spec; shipped status UNVERIFIED | hand-written pins dropped (MC-2596); RP `graphmem writeMemory` prompts (MC-3375) | RP same-chat injection | Y (budget `min(2400, 15% context)`) | RP engines unrelated to Hybrid |
| Utility chat | Y | N | N | N | N | N | N | N | Y |
| Iris | own dialogue history, separate surface (MC-6893/6895/6897/7883) | UNVERIFIED | N (no wiring found) | N | N | N | N | N | UNVERIFIED |

### 5.2 PROPOSED or DECIDED-NOT-BUILT

| Content class | Raw retention | Manual search | Keyword index | Vector index | Auto extraction | Manual memory creation | Cross-conv recall | Prompt injection | Compaction |
|---|---|---|---|---|---|---|---|---|---|
| User text, ordinary chat (pre-boundary or none) | kept; original authoritative [S] | unaddressed (no feature, no rule) | eligible [S][Z] | eligible, optional B2b, provider disclosure [S] | eligible; pre-boundary policy is B2 sizing; "only user-confirmed" [S] (MC-902 conflict open) | allowed (deliberate entry, R9 [D via Q6 paraphrase]) | eligible, same assistant only [S] | bounded labelled block: 8 items, 1,024 tokens, 384 per item [S proposals] | summary never a source [D R8]; memory never in compaction prompt [S] |
| Assistant reply, ordinary chat (state done, pre-boundary) | kept | unaddressed | eligible as "attributed context" [Z P2] | same | attributed context only, never a durable fact [S] | n/a | eligible, attributed [Z] | as above | as above |
| Assistant reply, stopped, failed, interrupted | kept | unaddressed | never [S][Z P3] | never | never | n/a | never | never | as above |
| User text in a tool-assisted (file-grant) chat | kept | unaddressed | eligible, any position, any mark except unknown [D MC-12701 B1, Z] | same | post-boundary only, in isolation with per-fact user approval and source shown [D B2] | allowed [D R9] | eligible [D MC-12701] | the request carrying tools gets NO personal LTM by default [S only, no ruling] | summary never a source |
| Assistant reply after tool use or at or after the boundary | kept ("history can still contain file text") [S] | unaddressed | never [D R3, Z P5] | never | never | n/a | never | never | summary never a source; sticky once marked [Z O2(3)] |
| Tool call arguments / results | not stored today; stays so | n/a | never [D R2] | never | never | n/a | never | never | n/a |
| File contents | not stored as such | n/a | never [D R2]; undetectable if pasted or retyped (accepted T15/T17) | never | never | user may deliberately note ("Manual notes require deliberate user entry" [S]) | never | never | never |
| Messages after a file-context marker | user and assistant turns kept | unaddressed | user eligible [D]; assistant never [Z] | same | user only via B2 isolation and approval [D]; assistant never | allowed [D R9] | user eligible [D]; assistant never | as tool-enabled row | never a source |
| RP chat | unchanged | unchanged | excluded from Hybrid memory [S "Exclude other modes"] | excluded | excluded | RP unchanged | none | none | unchanged |
| Utility chat (no assistant) | unchanged | unaddressed | excluded (P11 `mode !== 'hybrid'`) [Z] | excluded | excluded | n/a | excluded; "cannot inherit a Hybrid assistant's grants or memory" [S] | none | unchanged |
| Iris | no change | n/a | excluded | excluded | excluded | n/a | none | none | n/a |
| Workspace-bound Hybrid chat | kept | unaddressed | excluded entirely incl. user turns [A W1 / Z m21] | excluded | excluded | allowed [D R9] | excluded | no | unchanged |
| Unsaved run, unbound, other assistant, read-only, placeholder | n/a | n/a | excluded [S][Z] | excluded | excluded | n/a | excluded | none | n/a |

Maintainer requirements R1-R10 (Q6, 2026-12-17) are known only through lane A's one-paragraph paraphrase (`Agents/Handoffs/archive/laneA-2026-12-13.md` ~345); the verbatim text (`requirements-verbatim.md`, session scratch) is MISSING: TODO(evidence).

---

## 6. Mode and platform restriction matrix

Source: area D (code reads and records). "I" implemented; "P" proposed or ruled-not-built; brackets give the ruled or proposed state. "Sh" = shared engine with Utility.

### 6.1 By mode

| Feature | RP | Utility | Hybrid | Iris | Persistent Assistant | Quick Chat |
|---|---|---|---|---|---|---|
| Tools (model-callable) | I: MCP from modules, `internal:risuai/fs`; mutating calls gated | I: only the advertised workspace set; none without a workspace | I: same as Utility (MC-11880/11882; MC-7193 hint); [ruled MC-12540: granted-folder tools without a workspace, not built] | I: Iris tools only; reads free; writes as proposal cards | I: none of its own; Hybrid surface of its conversation; [P grants D1/D2] | P: none by default |
| File access | none except MCP/fs tools with approval | virtual workspace; real folder desktop only | same | none | [ruled: per-assistant grants, Windows desktop; not built] | [P: via the full UI only] |
| Personal LTM | n/a (ChroMemory is RP's) | none | none (MC-7881); [ruled: B1 storage MC-12553; M1 MC-12701; not built] | none | I: `memory` boolean reserved only; [P B1a-c, B2 opt-in] | P: none |
| RP memory (ChroMemory, graphmem) | I | none | none | none | none | none |
| Persona | user persona | none: text dropped (R-6) | I: preset `persona` field (MC-7880) | I: Iris voice or plain (MC-7030..7032) | via the linked preset | P: shows assistant identity |
| Character, lorebook | I | none | none (MC-7882 picked scope later) | I: open character only; character lorebook only (MC-6893, MC-7066) | none | none |
| Plugins | I: V3 plugins and interceptors run; V2.1 retired | interceptors skipped when a workspace is bound (MC-3378); plugin providers refused | interceptors always skipped (MC-7886); providers refused | interceptors suppressed (MC-6895) | as Hybrid | none stated |
| Lua, regex, triggers | I | not run; hooks (refuse or add context only) and approved scripts instead | same | none (can propose RP scripts as cards) | as Hybrid | none |
| Web or network tools | web search without prompt (MC-3375); MCP HTTP | only workspace-enabled HTTP MCP servers (MC-7990); no web search or fetch tool | same; [#2167 design only] | none | none | none |
| Mode switching | no conversion to or from Utility/Hybrid | only on an empty conversation (MC-7888) | same; a saved record reopens in its own mode | separate surface (MC-6897) | identity locks with first turn | n/a |
| Background, proactive | Android keep-alive for chat reply only | none | none; [ruled #2195 keep-alive for runs, not built] | none | [P opt-in startup resume A3, no auto-send] | [P shortcut reveals window only; Android inline reply into a live process only] |
| Saved history | RP chats | store2 conversations, text turns plus step log (MC-7200) | same | `.rtb` side.iris per character (MC-6896) | `assistantId` on the record | P |
| Export | normal | `.rtb` yes; `.bin` leave-out named (MC-3336, MC-7889c) | same plus assistants named (MC-12551) | `.rtb` side section; `.bin` leave-out not rechecked | as Hybrid | none |

### 6.2 By platform

| Feature | Android | Windows desktop | Web or Node-hosted |
|---|---|---|---|
| Utility/Hybrid visible | I (MC-3370) | I | hidden (until a later decision) |
| Real-folder tools | none (SAF not built) | I (Windows validated; macOS/Linux covered by unit rows per MC-8009(11)) | none |
| stdio MCP in workspace servers | refused (E/A) | I | n/a |
| HTTP MCP workspace servers | I | I | n/a |
| Virtual files, skills, hooks, scripts | I | I | n/a |
| Iris | I (no platform gate found) | I | I (no platform gate found) |
| Quick Chat global shortcut | not applicable (Android idea only, unticketed) | [ruled and ticketed C1, not built] | none (spec: no web hotkeys) |
| Background run | keep-alive not wired for Utility/Hybrid (#2195 open) | n/a | n/a |
| Persistent Assistant | I (data), no UI | I (data), no UI | hidden with Hybrid |
| Updater | separate Android flow | I (signed releases) | n/a |

---

## 7. Explicit maintainer decisions (with quotes and MC IDs)

Only entries recording the maintainer's own words or AskUserQuestion answers appear here. "(R)" marks an option the asking session labelled "(Recommended)"; "(not R)" marks a chosen non-recommended option. Quotes are as recorded in the audit areas; the lead independently verified those marked [V].

| Date | MC or issue | Decision (quote) | Audit IDs |
|---|---|---|---|
| 2026-10-30 | MC-902 [V] | maintainer verbatim: "2. I am thinking about this as entirely new fork only engine under new name. 3. other LTM engine does not mandate review but still allows user to review the memory. 4. fork only format is accepted." | 053 |
| 2026-11-21 | MC-3337 | "Read-only tools run without a prompt. Every mutating tool call prompts" (AskUserQuestion relayed by lane A) | 001, 002 |
| 2026-11-21 | MC-3375 [V] | "'Once/deny only' over 'Remember per tool'. A mutating call with no workspace ... offers only allow once or deny, and nothing is saved. Third-party MCP tools always prompt; their read-only hints are untrusted. The memory write tool prompts. The nested AI call (`runLLM`) and web search run without a prompt. The Playground's manual tool runner does not prompt, because the user is the caller." | 006, 009, 075 |
| 2026-11-21 / 2026-11-22 | MC-3371 (11-21), MC-3409 (11-22) | "Allow for this workspace" over "Every call, no remember"; "This tool, this workspace" over "All tools" | 004 |
| 2026-11-21 | MC-3369, MC-3374 | "Tools read and write only these in-app copies, never real files on the device"; "A Utility conversation picks one workspace or none; with none, no workspace tools are offered. 'Always' grants are keyed by workspace." ("Many; pick one per chat") | 021, 010, 012 |
| 2026-11-22 | MC-3412 | "Non-streamed is fine" over "Streamed tool loops first" ("in this ticket") | 011 |
| 2026-11-21 | MC-3378 | "Yes, skip with tools" over "Never skip" | 063 |
| 2026-11-21 | MC-3338 | Utility tools are built-ins only; "MCP servers and stdio are out of this ticket"; "Skill scripts do not run"; MC-3376 "Skill scripts never run." | 088, 069 |
| 2026-11-22 | MC-3638 message | reviewers' hardening loop: "each loosening of the validator led reviewers to craft hostile packs and the guard to be re-strengthened" (theme packs) | 116 |
| 2026-12-02..03 | MC-6890, MC-6893, MC-6895, MC-6897 | Iris read-only first; open character only; interceptors suppressed; "Iris is a surface of its own, separate from Utility; the relation is revisited when Utility gains tools" | 015, 068 |
| 2026-12-04 | MC-7180 | "No hook or setting auto-approves until #1265 lands (maintainer ruling 2026-12-04)." | 014 |
| 2026-12-05 | MC-7860 | "Zero in 300+ unsafe (Recommended)"; "real auto-approval is never shipped from this eval" (demoted by MC-12764 Q1, 2026-12-07: the bar becomes a reported number and no longer gates shipping; then MC-11770 closed #1282 not planned on measured failure) | 014 |
| 2026-12-05 | MC-7881 | "Not yet (Recommended)": "The first Hybrid does not use ChroMemory ... Memory for Hybrid is decided later on measured need." | 046 |
| 2026-12-05 | MC-7882, MC-7888, MC-7880 | "Picked scope later"; "Lock + New (Recommended)"; persona is a preset `persona` text | 066, 064, 061 |
| 2026-12-05 | MC-7990 | "A workspace may enable MCP servers for Utility runs: HTTP servers on every platform where Utility shows, stdio servers on the desktop app only ... Hybrid with a workspace gets the same servers" ("Reverse, HTTP + desktop stdio (Recommended)") | 069 |
| 2026-12-05 | MC-8002 | "Block by default (Recommended)": "Common secret files ... No workspace record, grant or import can lift it, because folder reads run unprompted and file contents go to a remote provider." | 027 |
| 2026-12-05 | MC-8003 | "Desktop Tauri only (Recommended)"; Node host-folder route "rejected as a new remote file-access surface" | 023 |
| 2026-12-05 | MC-8004, MC-8008, MC-8009 | one folder per workspace; "The picker refuses drive roots and the user profile folder with no override"; MC-8009(6) network shares, mapped drives and WSL "the maintainer chose this over the recommended refusal" (not R); MC-8009(7) "Treat as normal files"; MC-8009(11) all desktops; MC-8009(12) "Accept, track follow-up (Recommended)" | 024, 025, 035, 036, 026 |
| 2026-12-05 | MC-8007, MC-8000, MC-8001 | text only "Reuse in-app limits (Recommended)"; "Keep a copy, undoable (Recommended)"; "The numbers are unmeasured soft targets." | 031, 034, 032 |
| 2026-12-05 | MC-8040 [free text] | "warning is fine, but we should not straight up restrict user freedom or other potential genuine use because of potential risk" | 116 |
| 2026-12-05..07 | MC-8850, MC-8861, MC-8862, MC-8863, MC-8870 | auto-approve "virtual-workspace writes only (Recommended)"; floor "Keep hard floor (Recommended)" over "Ask once per call" and "Device-local opt-out"; "Keep, no override (Recommended)" over "Warn but allow, except app data"; "Own tiny PR before T6-2 (Recommended)"; "Follow-up: move to file (Recommended)" over "Keep as accepted residual" | 014, 027, 025, 026 |
| 2026-12 (per entry; exact dates not stated by the area) | MC-7213, MC-7992..7996, MC-7999, MC-9891..9893, MC-10440/10442 | "No, needs a workspace"; "Also 'always' per tool"; "Refuse cross-host redirects (Recommended)"; MCP secrets "Travel in .rtb"; caps; plugin Worker opt-in, no hard hook budget; trigger-Lua "Always on, no setting (Recommended)" | 010, 006, 072, 074, 073, 082, 084 |
| 2026-12-11 | MC-10740 | "Run owed rows, close (Recommended)": "the policy rulings stand" | 007 |
| 2026-12-12 | MC-11171, MC-11770 | Android SAF "File now, post-0.1.1 (Recommended)"; closes #1282 not planned: "a local model is not yet a trustworthy auto-approve judge" | 039, 014 |
| 2026-12-14 | MC-11880..11883 | "Same as Utility (Recommended)"; "Allow sanitized Markdown later" (not R, over "Lock plain text"); "Same card (Recommended)"; "0.1.1 (Recommended)" | 065, 003 |
| 2026-12-17 | MC-12540 [V] | grants = separate native authority; rights Discover, Read, Create, Modify, Move, Delete; durations Once, Session, Remember-for-this-assistant, all in release 1 (Q3, not R); "MC-3375 is reversed for granted folders only"; MC-7193, MC-7473, MC-9281, MC-11921 superseded for granted folders only; desktop only (Windows 11). The entry mixes maintainer rulings and design choices | 016, 009, 010 |
| 2026-12-17 | MC-12541, MC-12542, MC-12543, MC-12702 [V] | Once ends at first approved change, Undo needs a live grant; native checks "protect against the model and TypeScript or plumbing bugs" not hostile page code; network one share, WSL refused; "prefer consent over blocking ... must not break genuine MCP or tool launch use" | 016, 026, 035, 019 |
| 2026-12-17 | Q8 | "Utility included" (not R); Q3 "Remember in v1" (not R); other Q1-Q8 answers MISSING | 100, 016 |
| 2026-12-17 | MC-12701 [V] | "Ask A: YES. A turn stores a turn-level `fileCtx` note"; "Ask B1: YES. Later raw messages after a file task may be searched in other chats' recall. This is NOT the evaluation's recommendation. Only the file text itself is excluded from other chats' recall."; "Ask B2: YES, with user approval and the source shown." | 047, 048, 053 |
| 2026-12-17..18 | #2192, #2194, #2195, #2198 bodies | reminder tool with no model run; tool-free scheduled runs ("not the recommendation"); keep-alive for runs, "needs you" notification, never auto-approve; Quick Chat chord Ctrl+Shift+Space, off by default. Recorded in issue text only, "to be recorded as MC entries" | 017, 018 |
| 2026-12-18 | MC-12780 [V] | note on assistant replies only; answer "Only on replies"; "The question text omitted that backstop fact (Gate 1 E1); the maintainer answered the text as shown." | 047 |
| 2026-12-18 | MC-12750 | llama.cpp: "B + model list discovery" via AskUserQuestion | 077 |

Where the maintainer chose against a restrictive recommendation (not R): MC-8009(6) network/WSL binding, MC-8524 wider hook events, MC-11881 sanitized Markdown, Q3, Q8, MC-12701 B1, and (in words) MC-8040.

---

## 8. Agent-originated or unconfirmed assumptions

Each item is labelled with its origin; none has a recorded maintainer choice for the specific restriction.

| Audit ID | Assumption or restriction | Origin and evidence |
|---|---|---|
| 051 | No personal LTM in a tool-enabled request by default | spec text (third party); carried into MEMQC-SIZING sec 6 and M1-RESIZE B1-2; no MC, no rationale stated |
| 050 | W1: workspace-bound chats excluded from automatic memory | designer assumption; M1-RESIZE.md:223 "an unasked assumption" |
| 056 | L1: unmarked legacy chats count as clean | designer assumption; MEMQC sec 9 item 2 had recommended the opposite |
| 053 | Mandatory confirmation of every durable fact | spec; conflicts or not with MC-902(3) (interpretation open) |
| 012 | Lock after first turn | no maintainer decision found; mechanism consequence |
| 010 | Hybrid no-workspace-no-tools baseline | MC-7193 names no maintainer choice (V11); MC-7473 is a session amendment (E2); MC-9281 (orchestrator ruling, folder resolution by run owner: "Gate 1 round 1 accepted this without asking for defence in depth. Orchestrator ruling.") is among the records MC-12540 supersedes for granted folders |
| 029 | Inward links refused | PLAN.md:124 cites MC-7197, which says only "symlink escape" |
| 032 | Read 64 KiB, list 1000, walk 5000/32 MiB/5 s | implementation constants; no MC |
| 027 | The final floor list entries beyond the illustrative list | MC-8002 deferred the list to the stage PR; maintainer reading unconfirmed |
| 035 | "A network path that is this PC is refused" | D-22 "design default (advisor3)"; QN6 covered WSL only |
| 016 | D-07..D-18, D-22..D-25 default and design rows; D1 R(9) per-mutation card | session design defaults; R(9) cites MC-3375, not a new answer |
| 014 | MC-7861 (e) "additions that only make a pass harder" and (f) | orchestrator rulings flagged for the maintainer to confirm or strike; no confirm text found (later maintainer-given briefs restate the bar) |
| 007 | MC-7190 to MC-7198 individual lines | MC-7198 "Defaults chosen by the session for the maintainer's questions that were not asked one by one"; package confirmed by MC-10740 |
| 083 | "do not set a CSP" | designer reasoning; who accepted it is not stated (TODO(evidence)) |
| 067 | Assistant belongs to Hybrid only | spec/Utility parity default; Q8 is the nearest maintainer text |
| 017, 103 | Spec lines :50, :77, :111 as "hard constraints" | agent research document SUBAGENTS-RESEARCH.md:146 labels third-party proposal text a hard constraint (V14); same document line 266: "No maintainer decision exists on app subagents, background or scheduled runs, timer or alarm tools." |
| 018 | Android notification Quick Chat must be tool-free and grant-free | maintainer idea comment lists it as an "open point" (V2); SUBAGENTS-RESEARCH line 20 states it as a requirement because approval prompts cannot be shown from a notification |
| 075 | #2167 questions 3-6 | issue-author design directions |
| 062 | Hybrid inherits the format allowlist and plugin-provider refusal | shared-engine consequence (INFERENCE) |
| 013 | The 5-error cap applies to Hybrid workspace runs | MC-7170 says Utility workspace runs only; code applies it to any workspace run (INFERENCE shared-engine) |
| 011 | MC-3412 applies to Hybrid | a Utility-session answer predating Hybrid (INFERENCE) |
| 087 | Why the allowlist is node/npm/docker/uvx | inherited; no MC rationale |
| 086 | "Recommended" labels | authored by the asking agent session, not by the maintainer (G2 obs. 2) |

---

## 9. Temporary and inherited restrictions

Temporary by the wording of their own record (an "until X" or "first" or "later" or "in this ticket"):

| Audit ID | Restriction | Condition in the record | State of the condition |
|---|---|---|---|
| 003 | no "this reply" or "always" for real-folder writes | MC-7191: "arrive only after undo ships" | undo shipped (MC-8001/8000; #1269 T6-3b/T6-4, MC-11170); no later MC re-asks whether the 'until undo ships' condition is met; MC-10740 (2026-12-11) generally confirms the 2026-12-04 elevation/class rulings without naming the condition; flags still false. The clearest "until undo" case (case study 15.3) |
| 046 | Hybrid has no LTM | MC-7881: "decided later on measured need" | B1.0 measurement merged (#2165); campaign builds LTM; no formal amendment |
| 066 | no character or lorebook reads | MC-7882 "Picked scope later" | stage not built |
| 011 | non-streamed workspace runs | MC-3412 "in this ticket"; premise outdated for OpenAI-compatible, Google and Responses, still true for Anthropic, Vertex untraced (Section 10.3) | spec D2 asks to lift; design X/Y undecided |
| 060 | web and Node-hosted hidden | MC-3370 "until a later decision" | no later decision found |
| 039 | Android no real folder | MC-8003 "Android SAF is a later ticket"; MC-11171 "post-0.1.1, unscheduled" | #1920 open; only S0 spike |
| 068 | Iris separate from Utility | MC-6897 "revisited when Utility gains tools"; MC-7883 "revisited after Hybrid ships" | Hybrid shipped; no revisit recorded |
| 069 | MCP exclusion | MC-3338 "out of this ticket" | reversed by MC-7990 (2026-12-05) |
| 010 | workspace-free no-tools | MC-7193 baseline | reversed for granted folders only (MC-12540), not built |
| 084 | script network and reads | MC-8523 "Pure first, reads later" | reads deferred, network "rejected" |
| 035 | network/WSL binding allowed | MC-8009(6) | narrowed by MC-12543, not built |
| 014 | no auto-approve | MC-7180 "until #1265 lands"; MC-7860 "never shipped from this eval" (demoted by MC-12764 Q1, 2026-12-07) | #1265 landed; maintainer had ruled toward shipping with disclosure (MC-12760); research and measured judge failed; #1282 closed not planned (MC-11770); not a standing ban |
| 101, 103 | spec invariants (no background consent etc.) | spec "proposals until reconciled" | not reconciled |

Inherited from upstream or earlier plans (not chosen for this product): the shell allowlist `args: true` breadth (AUD-087, `migrated.json`); the page fs scope (AUD-040); `internal:fs` module (AUD-040); no CSP (AUD-083, upstream-compatible reasoning); the V3 plugin sandbox attributes (AUD-082); WebView clipboard and Notification APIs (AUD-092, AUD-094); single-instance plugin behavior (AUD-091); URL opener scheme list (AUD-096); path grammar limits mirrored from the in-app workspace (AUD-030, AUD-032); text-only parity with MC-3372 (AUD-031).


---

## 10. Contradictory or superseded decisions

Where areas disagree both claims are shown and the one with primary-source support is named. "Lead-verified" facts win.

### 10.1 Superseded or reversed by a later maintainer record

| Older record | Later record | Scope of the change | Audit IDs |
|---|---|---|---|
| MC-3338 (2026-11-21) "MCP servers and stdio are out of this ticket" | MC-7990 (2026-12-05) | reversed for Utility and Hybrid with a workspace (HTTP everywhere Utility shows; stdio desktop only); its own scope was "this ticket" | 069 |
| MC-3375 (2026-11-21) "Once/deny only" over "Remember per tool" | MC-12540 (2026-12-17) | "reversed for granted folders only"; still governs other mutating tools outside a workspace | 009, 016 |
| MC-7193, MC-7473, MC-9281, MC-11921 (workspace-free Hybrid/Utility no tools) | MC-12540 | superseded for explicitly user-granted folders only; not built | 010 |
| MC-8004 (one folder per workspace) | MC-12540 | area G1 says "reversed for grants"; MC-12540 keeps overlap rejection strict on both binding paths | 024, 016 |
| MC-8009(6) network shares and WSL may be bound | MC-12543 | narrowed for grants and new bindings; existing WSL bindings keep working | 035 |
| MC-933(3) "ephemeral first slice" | MC-7200 | persistence added | 067 |
| MC-3369 "no native folder picker" consequence | MC-9280 | desktop folder kind only | 021, 023 |
| MC-154 "desktop updater disabled until the first release" | MC-3233 (2026-11-21) | updater on | 095 |
| MC-875 plain-web CORS proxy | MC-876 | static browser-storage web build retired | 076 |
| MC-3412 "Non-streamed is fine" | none yet | a spec D2 acceptance asks to lift for authorized tool turns; not decided | 011 |
| MC-7881 "Not yet" (Hybrid LTM) | campaign (MC-12553, MC-12701) | superseded in intent, never formally amended | 046 |
| MC-8850 / MC-8855 plan; MC-12760 "ship auto-approve with disclosure" | MC-11770 (2026-12-12) | #1282 closed not planned after measured judge failure | 014 |
| MC-7860 "never shipped from this eval" / the zero-false-approve bar gates shadow mode | MC-12764 Q1 (2026-12-07) | bar demoted to a reported number with the disclosure; it no longer gates shipping the feature; then MC-11770 closed #1282 not planned on measured failure | 014 |

### 10.2 Stale pointers and record defects

| Item | Evidence | Status |
|---|---|---|
| MC-12700 says the Q1-Q8 answers "are recorded in the preamble of issue #2150 and in the sizing documents" | Lead V2: the #2150 body (1173 chars; GraphQL `userContentEdits` empty per area G2) has no Q1-Q8 answers; its only comment (2026-12-17T10:11Z, under yor42 with a "Generated by Claude Code" footer) is the Android notification Quick Chat "Maintainer idea". Answers survive only as lane A summaries (`laneA-2026-12-13.md` ~335-345; CAMPAIGN-MAP section 4; A1-PLAN.md:216 for A1 Q1-Q5). | pointer REFUTED; answers MISSING except Q3 and Q8 "were NOT the recommendations" |
| MC-12704 to MC-12709 (named in the audit brief) | Lead V3: no occurrence in Maintainer-Context.md, Decision-Index.md, Agents/mc/*.md, Agents/Handoffs/*.md, nor `git log origin/main -S MC-12704 -- Agents`. Entries that do exist in the 127xx range include MC-12700..12703, MC-12750 (Agents/mc/2168.md), MC-12760..12767 (Agents/mc/recordsfold2.md) and MC-12780 (Agents/mc/m1resize.md); the V3 sub-claim "highest 127xx found" was wrong and is dropped. Only MC-12704..MC-12709 do not exist on origin/main. | MC-12704..12709 do not exist on origin/main |
| CAMPAIGN-MAP section 4 calls L1 "MC-12702" | MC-12702 is the shell-hardening ruling (V8). Area D also lists "L1 (MC-12702)" among maintainer-decided campaign facts; per V8 that listing is the same mis-citation. L1 (legacy unmarked chats count as clean) is an unasked designer assumption (AUD-056). | citation mismatch |
| MC-12543 Tag "network scope asked twice; kept after two Gate 1 rejects" (V9) | D1-DESIGN.md:476 (V15) and MC-12545 (V10): Gate 1 ran four rounds: r1 REJECT, r2 REJECT, r3 REJECT (third consecutive, senior-advisor directed rewrite of section 6), r4 EDITORIAL. | not shown to conflict: the MC-12543 phrase concerns the network-folder scope (D1-DESIGN.md:60 D-28 "declined twice") and can be true when the scope was kept after r1 and r2; total Gate 1 rejects for D1 = three (MC-12545, D1-DESIGN.md:476) |
| `Agents/stages/1269/PLAN.md` names `.folder-roots/roots.json` | MC-8870/9060 moved to `.folder-roots.json` (per the 1920 sizing note) | stale doc |
| Findings-2026-12-04-utility-mode-gaps.md "missing" rows | stale on nearly every row (Home modes, Hybrid engine, persistence, MCP, hooks/scripts, real folder, skills library all exist; area D R-1) | design history only |
| Findings-2026-12-02-iris-side-chat.md "Iris is unreachable and its tools never run" | refuted by code (`irisSession.svelte.ts` own `ToolLoopState`, `loop.advertised`, `blockPlugins: true`, `useStreaming: false`) | design history only |
| "#1583" in the audit brief | an issue number (plugin offload findings), not MC-1583 (an unrelated chat-pack/Chrome-policy decision) | clarified |

### 10.3 Disagreements between areas

| Question | Claim 1 | Claim 2 | Which has primary-source support |
|---|---|---|---|
| Is the non-streamed workspace run an architectural necessity? | Area A: architectural limit, quoting MC-3412 "Tool loops exist only on the non-streamed request path" (AUD-011) | Area D R-3: premise is not true in current code: tool rounds begin inside the streaming reader branch for OpenAI-compatible (`requests.ts:1070-1090`) and Google (`google.ts:1048`); Anthropic and Responses not traced | Later trace (VERIFY.md correction 4): OpenAI-compatible (`requests.ts:1084`), Google (`google.ts:1048`) and Responses (`responses.ts:546`, `endStreamForGate` at :548) run tool rounds in the streaming branch; Anthropic forces `body.stream = false` (`anthropic.ts:1245`; its only `beginToolRound` is :1155) so the premise is still true there. The MC-3412 premise is therefore outdated for three formats and true for Anthropic. Workspace runs are non-streamed by the flag `useStreaming: workspaceId === null` (`utilityConversation.svelte.ts:1602`), not by necessity. Vertex remains untraced (not confirmed whether it shares google.ts or anthropic.ts code). |
| Does the spec's mandatory-confirmation sentence conflict with MC-902? | Areas C/G2 and RECON.md:39/189, CAMPAIGN-MAP:161: conflict flagged, open wave | Area G1 R6: conflict "not established": MC-902(3) is about review of memory, the spec sentence is about what counts as a durable fact | INTERPRETATION on both sides; a maintainer ruling is needed either way (AUD-053) |
| Is "no personal grants inside a bound workspace" a maintainer ruling? | Area D Q3(c): "ruled yes in preamble: 'reject overlap, no personal grants inside a bound workspace'; so now M" | Area G1 row 6: no MC states it; MC-12540 states only overlap rejection; MC-7197 "Hybrid shares its workspace's grants" is compatible but not the same | Primary source found by the doc-verifier: `Agents/Handoffs/archive/laneA-2026-12-13.md:343` (lane A log of the 2026-12-17 AskUserQuestion answers): "Q4 reject overlap, no personal grants inside bound workspace." So it is a maintainer answer known only through a lane A paraphrase, not an MC entry (the MC-12700 pointer is dangling). Ruled by Q4 (lane A summary, laneA-2026-12-13.md:343); no MC states it; verbatim answer missing (AUD-099). |
| Auto-approve: opposed or conditional? | Area G2 5.6: MC-7860 "real auto-approval is never shipped from this eval" | Area A A-14: MC-12760 (2026-12-05) "ship auto-approve with disclosure" and MC-12764 Q1 made the bar a reported number; closure MC-11770 followed measured failure | Both quotes are real entries (MC-12760 heading auditor-verified): the questions are only partly different: both concern the same zero-false-approve bar, which MC-12764 Q1 (2026-12-07) later demoted to a reported number that no longer gates shipping (see 10.1). The maintainer had ruled toward shipping with disclosure; the current absence follows the measured failure and the closure, not a standing ban. The area A reading that the maintainer stopped on evidence is better supported by MC-11770's own text. |
| Does MC-7193 record a maintainer ruling? | Area D: "recorded as ruling R4 in stages/1265/PLAN.md 'Maintainer rulings recorded (2026-12-04)'" | Lead V11: the MC entry names no maintainer choice; MC-7198 admits "Defaults chosen by the session for the maintainer's questions that were not asked one by one"; area G2: whether R4 was asked individually is MISSING | Lead V11 and G2 agree; treat as D8 (AUD-010) |
| Count of D1 Gate 1 rejects | MC-12543 tag: "two" (about the network scope) | D1-DESIGN.md:476, MC-12545: three, plus r4 EDITORIAL | not shown to conflict; total = three (see 10.2) |
| MC-7170 scope of the 5-error cap | MC-7170: Utility workspace runs only | code: any run with a workspace (`utilityConversation.svelte.ts:1487-1488`) | code (area D); INFERENCE shared-engine consequence (AUD-013) |

### 10.4 Spec statements that conflict with standing maintainer rulings (area G1 F4)

Binary-safe copy and PDFs vs MC-8007 text-only (AUD-107); Undo "cannot overwrite a subsequent edit" vs MC-8008(2) and D-10 (AUD-106); last-preset inference vs MC-3820/MC-8400 (stable assistant identity, AUD-067); workspace-free tools vs MC-7193 family (reversed by MC-12540 for granted folders only); Windows-validated only vs MC-8009(11) (AUD-045); the B1 "remainder of the conversation" rule vs MC-12701 (AUD-049); `.bin` "named omission warning and confirmation" vs MC-774 warning only (AUD-108); "no silent provider fallback" vs MC-123 (AUD-078); Quick Chat chord Ctrl+Alt+Space vs the maintainer's Ctrl+Shift+Space (AUD-018). Each needs its own ruling; MC-12540 covers only the grants.

---

## 11. Restrictions with unclear authority

| Audit ID | What is unclear | Record that would settle it |
|---|---|---|
| 012 | who decided the lock after the first turn and why | maintainer statement or stage 202/1266 plan (not located); area D searched Maintainer-Context, Archive, stages/202, 1266 |
| 010 | whether MC-7193 (Hybrid no-tool baseline) was asked individually | the 2026-12-04 #1265 plan session record (MC-7193 text has no Tag or choice sentence) |
| 003 | whether the maintainer has reviewed MC-7191's "until undo ships" since undo shipped | an AskUserQuestion answer; searched "this reply" + "real-folder", "MC-7191": only the original entry |
| 007, 008 | per-line provenance of MC-7190 to MC-7198 | the same plan session |
| 029 | "even inward" link refusal | maintainer statement; MC-7197 says only "symlink escape" |
| 032 | origin of 64 KiB, 1000, 5000, 32 MiB, 5 s | PR review thread or maintainer statement |
| 027 | whether the maintainer read and approved the final floor list | the T6-1 PR review thread or an MC naming the list |
| 028 | `.git` "list allowed" detail | no MC |
| 033 | whether copy/mkdir/directory ops were considered and excluded | no decision either way |
| 083 | who accepted "do not set a CSP" | `answers-r1.md` (not stating who) |
| 087 | why exactly node, npm, docker, uvx | inherited; no MC |
| 050, 051, 056 | W1, tool-enabled LTM rule, L1 | maintainer ruling; none asked |
| 053 | whether MC-902(3) forbids mandatory confirmation | maintainer ruling |
| 097 | source of "Local-only policy out of scope" | maintainer statement |
| 099, 100 | personal-grant inheritance; Utility temporary access (Q8 text) | Q1-Q8 transcript (MISSING) |
| 018 | Android notification Quick Chat "no folder grants by default" | maintainer ruling on the open point |
| 067 | why assistants are Hybrid-only | maintainer statement beyond Q8 |
| 068 | the promised revisit of Iris vs Utility | an MC recording the revisit |
| 062 | whether the allowlist and plugin-provider refusal were meant for Hybrid | maintainer statement (shared-engine inference) |
| 063 | whether a per-conversation interceptor opt-in was ever considered | UNKNOWN |
| 075, 089, 092, 094 | never decided; no restriction either way | maintainer rulings |
| 040 | whether `showDirectoryPicker` works in WebView2 or the Android WebView and whether `internal:fs` bypasses the floor | a run in each WebView |
| 011 | whether streaming tool loops work for Vertex (OpenAI-compatible, Google and Responses stream tool rounds; Anthropic forces non-stream, per VERIFY.md correction 4) | read of the Vertex request path, or a mock run reading `beginToolRound` call sites |

---

## 12. Candidate product decisions for maintainer review

This section presents candidates and alternatives neutrally. It does not decide or recommend an outcome. A candidate appears because the audit found at least one of: a recorded condition that appears met with no re-ask; unknown provenance; a conflict between two records; a never-decided area on which the maintainer's own requests touch; a proposal with no ruling that already shapes designs. A candidate is not a finding that the current rule is defective; residual risk alone is not proof of a defect, and prior approval does not suppress a newly found vulnerability.

### 12.1 Examined and not proposed as candidates

These were examined; the maintainer decided them explicitly after weighing the alternatives and the audit found no new evidence that would change that, so they are not listed in the register. This is not a statement that they are right.

- AUD-025 drive-root and home-directory refusal with no override: asked and re-asked after MC-8040 (MC-8008(4), MC-8863: "Keep, no override (Recommended)" over "Warn but allow, except app data"). The only open thread is the spec D4 aggregate scan (CAND-20).
- AUD-027 the hard secret floor as a decision: kept three times (MC-8002, MC-8009(1), MC-8861 over "Ask once per call" and "Device-local opt-out"). The unconfirmed final list and the unasked local-provider variant appear in CAND-19.
- AUD-014 automatic approval: the maintainer closed #1282 not planned on 2026-12-12 on measured evidence (MC-11770).
- AUD-080 V2.1 plugin retirement, AUD-074 MCP secrets in .rtb only, AUD-109 forward migration, AUD-110 Keystore export rule, AUD-108 upstream compatibility: explicit maintainer decisions with data-integrity or security objectives and no new evidence found.
- AUD-071 private-network block: already user-configurable through a warned toggle.

### 12.2 Candidate decision register

Fields per candidate: Audit ID; current behavior; original authority; reason for reconsideration; policy alternatives; security and data-integrity trade-offs; estimated architectural impact; whether a new MC decision would be required. Architectural impact estimates come from the areas' own blast-radius notes; where an area did not estimate, the entry says so. Alternatives are listed in no order of preference.

**CAND-01 Real-folder write widening (AUD-003)**
- Current behavior: every real-folder write, edit, move and delete asks (once or deny) with a diff card; no "allow for this reply", no "always"; undo journal ships (50 entries, 5 MiB per copy, 50 MiB total, 30 days).
- Original authority: MC-7191 (2026-12-04, #1265 policy block of mixed provenance; package confirmed by MC-10740); MC-3375.
- Reason for reconsideration: MC-7191's own condition "only after undo ships" is met; no later record asks whether that condition is met (MC-10740, 2026-12-11, generally confirms the 2026-12-04 elevation/class rulings without naming the condition); the same card was carried into Hybrid (MC-11880/11882) and into D1 R(9); D7 candidate (INFERENCE).
- Alternatives: (a) keep and record that the deferral is intentional; (b) a per-reply allowance for real-folder writes with an operation-count cap and diff-bound approval; (c) allowance only for creates or only for modifies; (d) allowance bound to a D1 grant duration (Once or Session); (e) a batch-plan approval (spec D3) instead of a per-call allowance.
- Trade-offs: per-call approval reviews every change; an allowance lowers prompt count but widens what one approval covers in a prompt-injected run; undo pre-images are capped (>5 MiB: "no undo for this file"); MC-12541 states Once changes of grants can never be undone; area A notes TOCTOU findings on args binding in the gate (#1265 S5).
- Architectural impact: flags in `toolCapability.ts`, `toolAuthorize.ts` (critical contract, MC-912), `folderApproval` args binding, audit-log rule (MC-7194), card UI and 8 locales; a saved "always" would add a persisted device-local grant kind (MC-350 forward migration). Not estimated numerically by the areas.
- New MC required: yes (product choice; MC-7191 is a recorded deferral).

**CAND-02 Ordinary-chat to tool-task transition inside one conversation (AUD-012, AUD-010, AUD-064)**
- Current behavior: workspace/mode/assistant locked after the first turn; workspace-free Hybrid and Utility advertise no tools; a workspace run is non-streamed.
- Original authority: MC-3374 for one-or-none (maintainer); lock provenance unknown (D8); MC-7193 baseline (provenance D8); MC-12540 reverses for granted folders only (not built).
- Reason: lock and baseline have no recorded rationale; the maintainer already reversed the baseline narrowly; spec D2 acceptance V07 asks for a transition and a return to streaming; design X/Y undecided.
- Alternatives: (a) keep the lock; grants only through the narrow MC-12540 path; (b) per-turn authorized request boundary in the same conversation (spec D2); (c) allow attaching a workspace mid-conversation with a fresh advertised snapshot; (d) a task sub-run inside the conversation.
- Trade-offs: tool-set or grant drift mid-conversation; stored turns losing which rules applied; streaming loss on tool turns; MC-9281 requires advertised set and gate to flip in one synchronous block.
- Impact: `advertisedFor.ts`, `toolLoop.ts`, `toolAuthorize.ts`, the run owner, record shape (MC-350), grant keys; critical contracts; streamed tool path (CAND-03).
- New MC: yes beyond granted folders; the lock removal needs a ruling.

**CAND-03 Streaming for workspace runs (AUD-011)**
- Current: non-streamed.
- Authority: MC-3412 (maintainer, "in this ticket"); stated premise outdated for three formats, true for Anthropic (Section 10.3).
- Reason: the premise is outdated for OpenAI-compatible, Google and Responses (streaming tool rounds traced) and still true for Anthropic (forces non-stream); Vertex untraced. Workspace runs are non-streamed by the flag `useStreaming: workspaceId === null`, not by necessity.
- Alternatives: keep; stream per supported format; stream all formats.
- Trade-offs: partial tool-call assembly; spec "never retry a mutation after stream failure"; idempotency (MC-9293).
- Impact: per-format request code, `toolLoop.ts` capError; not estimated.
- New MC: likely, since MC-3412 was a maintainer choice; at minimum a recorded confirmation.

**CAND-04 Personal LTM in tool-enabled requests (AUD-051)**
- Current: nothing built; spec says omit by default.
- Authority: spec only; no MC, no rationale, no reviewer objection recorded.
- Reason: no ruling shapes tests and designs; unintended off-switch if ordinary turns ever carry tools (TOOLS-RESEARCH Q0).
- Alternatives: (a) adopt as written; (b) omit only a defined subset; (c) per-assistant toggle; (d) allow with provenance filters only; (e) defer until Q0 is decided.
- Trade-offs: personal context reaching a tool-capable model and injection persistence vs loss of preference-aware file tasks.
- Impact: B1 adapter, advertised-snapshot detection (MEMQC-SIZING 3), D2; no code exists yet.
- New MC: yes.

**CAND-05 Workspace-chat exclusion from automatic memory, W1 (AUD-050)**
- Current: planned exclusion of all workspace-bound chats including user turns; an unasked assumption.
- Authority: none (designer); nearest maintainer text R9/R10 (paraphrase); MC-12701 B1 logic for user text.
- Reason: stricter than the maintainer's logic; flagged by the designer.
- Alternatives: keep; make user turns eligible like other chats; exclude only assistant or after-boundary turns; per-assistant toggle.
- Trade-offs: recall from the most capable work chats vs exposure of pasted file text (accepted residual for non-workspace chats).
- Impact: the eligibility predicate `workspaceId === null` in the classifier (PR #2200); small.
- New MC: yes (or an explicit confirm).

**CAND-06 Mandatory confirmation of durable facts vs MC-902 (AUD-053)**
- Current: spec says only user-confirmed facts qualify; MC-12701 Ask B2 requires approval for post-boundary extraction.
- Authority: spec (third party); MC-902(3) maintainer verbatim "does not mandate review but still allows user to review the memory"; MC-12701 Ask B2.
- Reason: two readings of MC-902 (Section 10.3); no AskUserQuestion on all-extraction confirmation.
- Alternatives: confirm all; confirm only post-boundary (current B2); never mandatory with review available; per-assistant setting.
- Trade-offs: poisoned or injected facts becoming durable vs friction and recall.
- Impact: B2 extraction pipeline and review UI; none built.
- New MC: yes (an interpretation of MC-902 needs a ruling).

**CAND-07 Legacy unmarked chats (L1) (AUD-056)**
- Current: planned: unmarked workspace-free Hybrid chats count as clean (unasked); MEMQC-SIZING had recommended ineligible once tool-capable history.
- Alternatives: L1 as planned; ineligible by default; ask at first enablement.
- Trade-offs: recall of old chats vs unknown file exposure in history made by earlier builds (no workspace-free file access existed per `advertisedFor.ts`).
- Impact: classifier default; small. New MC: yes.

**CAND-08 Formal status of MC-7881 (AUD-046)**
- Current: deferral never formally amended; campaign proceeds.
- Alternatives: record an amending MC; leave as de-facto superseded; re-ask per feature.
- Trade-offs: implementing sessions may treat MC-7881 as binding (false block) or ignore it (unratified reversal; area D).
- Impact: records only. New MC: a recorded decision is required to remove the ambiguity.

**CAND-09 Plugin boundaries in Hybrid and Utility (AUD-063, AUD-062)**
- Current: interceptors always skipped for Hybrid, skipped for Utility with tools, skipped for Iris; plugin model providers refused (stated reason: temperature parameter).
- Authority: MC-3378, MC-7886 ("Always block (Recommended)"), MC-6895, MC-937.
- Reason: Hybrid without a workspace blocks interceptors even with no files or tools; the recorded rationale is precedent; no decision considered per-conversation or per-plugin opt-in (UNKNOWN); the provider refusal reason is a parameter gap, not security.
- Alternatives: keep; per-plugin opt-in for interceptors; allow interceptors when no workspace and no tools; allow plugin providers passing only supported parameters.
- Trade-offs: file text and tool arguments reaching third-party plugin code vs loss of plugin features the user installed.
- Impact: `suppressesInterceptors`, `blockPlugins`, plugin permission model (MC-1077); not estimated. New MC: yes.

**CAND-10 Trusting server read-only annotations as a user option (AUD-006)**
- Current: third-party MCP tools always prompt; annotations untrusted; server-per-chat grant exists.
- Authority: MC-3375, MC-3337 (maintainer). Reason: never offered as an option (area A U-2: searched only MC-3337/3375).
- Alternatives: keep; per-server opt-in to trust read-only hints; per-tool trust.
- Trade-offs: a hostile server mislabelling a write as a read vs prompt fatigue for read-only servers.
- Impact: `toolCapability.ts`, MCP library, grants; not estimated. New MC: yes.

**CAND-11 Built-in web search, fetch or browser tool (AUD-075)**
- Current: none; indirect through a user-enabled HTTP MCP server; `google_search` is class `free`.
- Authority: none either way (never decided); #2167 questions are issue-author proposals.
- Reason: the maintainer's recent requests (research #2177, #2178) and spec D-area interplay; the M1 provenance-mark recommendation for fetched text (CAMPAIGN-MAP:27) is undecided.
- Alternatives: no built-in tool (MCP route only); a BYOK search-only tool; search plus fetch with a separate network grant and the injection boundary (#2167 Q4, Q5); browser automation.
- Trade-offs: injection through fetched content; provider and search-key spend; network exposure; interplay with file tools and memory provenance.
- Impact: new capability class, network grant, memory provenance interplay; none designed. New MC: yes.

**CAND-12 MCP availability to a workspace-free granted-folder Hybrid (AUD-010, AUD-069)**
- Current: MCP needs a workspace (MC-7213, Utility maintainer choice); MC-12540's text read by area E does not address MCP; spec :45 proposes a selected folder imports no MCP.
- Alternatives: no MCP without a workspace; selected servers allowed with granted folders; require a workspace.
- Trade-offs: unscoped tool authority vs friction (area E: a one-tap workspace creation exists in the picker).
- Impact: `advertisedFor.ts` servers branch, grant keys. New MC: yes.

**CAND-13 Autonomy beyond the approved issue-text rulings (AUD-017, AUD-089, AUD-103)**
- Current: nothing runs unattended; the maintainer ruled in issue text (not MC) a reminder tool, tool-free scheduled runs and Android keep-alive for runs; never decided: assistant-initiated first messages, read-capable unattended runs, desktop tray, autostart, close-to-background, Android exact-alarm and boot permissions.
- Authority: issue bodies #2192, #2194, #2195; spec :50, :77, :111 are third-party proposals; SUBAGENTS-RESEARCH treats them as hard constraints without an MC.
- Reason: the maintainer's own requests point toward more autonomy; the record contains no decision on the unattended trust tier; the issue-text rulings are not MC entries.
- Alternatives (per item): tool-free only (as ruled); a new "allowed unattended" grant tier for read access; assistant-initiated messages gated by an opt-in; desktop residency off; tray plus autostart opt-in; manifest permissions for reminders after reboot or accepting that a reboot loses reminders.
- Trade-offs: unattended mutation with no visible approval card vs usefulness; Android foreground-service budgets (`dataSync` 6 h per 24 h, sourced via SUBAGENTS-RESEARCH:222, not re-verified); new plugins and capabilities are a security surface (RECON:190).
- Impact: Android service-hosted headless WebView or native run loop (architecture change), manifest permissions, tray plugin and capabilities, single-writer save contract (AUD-090). New MC: yes, and the issue-text rulings need recording as MC entries.

**CAND-14 Per-mutation card for Remember grants (AUD-016)**
- Current: D1 design says every mutation shows the allow-once or deny card even under Remember; cited source MC-3375 and spec :131, not a new answer (INFERENCE).
- Alternatives: keep per-mutation cards (confirm by MC); Remember grants allow prompt-free Create under a rights set with undo; a separate trusted tier for unattended-acting grants (TOOLS-RESEARCH:84 calls this a new consent class).
- Trade-offs: Undo needs a live grant and Once changes can never be undone (MC-12541); batch tasks cost one click per change.
- Impact: D1 build files (`roots.rs`, `commands.rs`, `mod.rs`, `folderBackend.ts`, TS gate files), `toolAuthorize.ts`. New MC: yes if changed; if kept, a confirming MC would remove the inference.

**CAND-15 Cross-root move source-removal permission, D3 (AUD-042)**
- Current: nothing built; open wave (Delete vs Move, undo semantics, size cap, whether copy ships first).
- Authority: spec :158-169 (proposal); a pending decision rather than a reconsideration.
- Alternatives: require Delete on the source (spec); require Move only; a separate confirmation; no cross-root move.
- Trade-offs: partial-batch corruption and silent loss vs added friction; under MC-8040 each added restriction needs its own ruling.
- Impact: a new native streaming `folder_copy`, new `Code` values on both sides, `folderApproval` (one call = one root), journal cap of 50, `lib.rs` registration. New MC: yes.

**CAND-16 Text-only folder tools and binary-safe copy (AUD-031, AUD-107)**
- Current: binary listed with size only; moves and deletes of binary files work; native layer is byte-safe.
- Authority: MC-8007 ("Reuse in-app limits (Recommended)"); spec D3 proposes binary-safe copy.
- Alternatives: keep; allow binary move or copy without bytes reaching prompts; allow binary read for a multimodal path.
- Trade-offs: binary garbage and size to the provider vs the spec's own move-a-PDF story; undo of binary writes (5 MiB cap).
- Impact: TS-only gate and preview (`folderGate.ts`, `folderclient.ts`, `folderDiff.ts`); native unchanged; caps decision (FOLDERS-SIZING decision 8). New MC: yes (extends MC-8007).

**CAND-17 Inward links (AUD-029)**
- Current: all links refused, even inward; provenance of "inward" is the plan only.
- Alternatives: keep; follow inward links with a final-path proof; per-folder option.
- Trade-offs: TOCTOU alias swaps and the Windows directory-swap window (FOLDERS-SIZING 1.1) vs folders organised with junctions.
- Impact: `walk.rs`, `real_windows.rs`, `real_unix.rs`, tests; not estimated. New MC: yes.

**CAND-18 Secret floor list provenance and local-provider variant (AUD-027)**
- Current: hard floor on all operations; list entries beyond the illustrative list have unconfirmed maintainer reading (MC-8002 deferred the list to the stage PR); the local llama.cpp provider variant was not asked.
- Authority: MC-8002, MC-8009(1), MC-8861 (three explicit choices for a hard floor). The decision itself is not proposed for reopening.
- Alternatives: record confirmation of the final list; add a local-provider variant (e.g. a local endpoint with no remote disclosure); no change.
- Trade-offs: credential exposure to a remote provider (the stated objective) vs blocking edits of `.env.local`, `.npmrc`, key files. A device-local opt-out was offered and declined (MC-8861).
- Impact: `floor.rs`, `folderFloor.ts`, `folder-floor-cases.json` fixture. New MC: only to record list confirmation or a variant.

**CAND-19 Drive-level discovery, D4 (AUD-043, AUD-025)**
- Current: drive roots refused with no override; no volume primitives.
- Authority: MC-8008(4), MC-8863; spec D4 proposal; the D4 wave is open.
- Alternatives: keep refusal and add an aggregate-only scan with separate consent (spec); "warn and confirm" for drive roots (offered and declined in MC-8863); no change.
- Trade-offs: whole-drive exposure to a remote provider vs inability to answer "which folders take the most space".
- Impact: new volume and drive primitives (`free_space.rs` is unix-only for app data), consent model, API. New MC: yes (open wave).

**CAND-20 Turn-loop cap configurability (AUD-013)**
- Current: 25 rounds per user turn is a code constant; token cap is configurable.
- Alternatives: keep; make the round cap a setting; per-task caps.
- Trade-offs: runaway cost and loops vs long agentic runs; Continue starts a new run and ends allowances (MC-7851).
- Impact: `toolLoop.ts` constant; settings and locales. New MC: probably (maintainer chose the existing caps).

**CAND-21 Desktop shell allowlist breadth (AUD-087)**
- Current: node, npm, docker, uvx, npx with any arguments; consent for stdio spawn; hardening is #2174 (open, low priority).
- Authority: inherited; MC-9380 (npx.cmd added by maintainer); MC-12542 and MC-12702 (consent over blocking).
- Reason: allowlist rationale unknown; the maintainer already set the direction (consent first, do not break genuine use).
- Alternatives: keep; a user-configurable program list; per-command consent patterns with Once, Session, Remember (the #2174 outline).
- Trade-offs: hostile page code can spawn the allowlist today (accepted residual MC-12542) vs legitimate tool launch.
- Impact: capability files, `stdioSpawn.ts`, consent store. New MC: partly covered by MC-12702.

**CAND-22 Iris and Utility relation (AUD-068)**
- Current: separate; a revisit was promised after Hybrid ships; none recorded.
- Alternatives: record "stay separate"; share a tool surface with Hybrid; merge.
- Trade-offs: separate approval models (propose-then-apply vs prompt-then-execute) vs duplicated surfaces.
- Impact: not estimated. New MC: yes (to record the revisit outcome).

**CAND-23 CSP absence record (AUD-083)**
- Current: no CSP; designer reasoning accepted into a plan; who accepted is not stated.
- Alternatives: record maintainer acceptance; a scoped CSP; none.
- Trade-offs: Tauri nonce behavior and MC-175 plugin compatibility (the designer's reasoning, not the maintainer's) vs defense in depth.
- Impact: `tauri.conf.json`, plugin and card compatibility; not estimated. New MC: a recording decision.

**CAND-24 Stale-spec reconciliation rulings (AUD-097 to AUD-107)**
- Current: spec rows with no ruling shape design documents (no Local-only policy; bound conversations inherit no personal grants; Utility temporary access; no silent fallback; startup resume; fail closed; Undo vs later edits).
- Alternatives: rule per row; adopt the spec section by section; retire the spec as a source of defaults.
- Trade-offs: unreconciled proposals treated as constraints by agents (V14) vs the cost of a ruling per row; under MC-8040 each added restriction needs its own ruling.
- Impact: records and design docs; none in code. New MC: yes per row adopted.


---

## 13. Evidence and source references

### 13.1 Repository records (snapshot origin/main 4de9325ef, read-only worktree)

- Decisions: `Agents/Maintainer-Context.md` (cited as MC-nnnn; line anchors used by the areas include MC-902 at 19217, MC-3375 at 36806-36810, MC-7193 at 45346-45348, MC-7881 at 46339-46342, MC-8040 at 46671, MC-12540 at 53408-53418, MC-12700..12703 at 53550-53579), `Agents/Decision-Index.md` (navigation only), pending `Agents/mc/*.md` (MC-12780 in `m1resize.md`; MC-12750 in `2168.md`; MC-12760 and MC-12764 in `recordsfold2.md`).
- Spec under audit: `Agents/RisuTanium-Hybrid-Assistant-v2.md` (about 257 lines; commit fc08cc26, 2026-12-17 13:54 JST, "third-party proposal, verbatim", PR #2151).
- Stage records: `Agents/stages/hybrid-v2/` (CAMPAIGN-MAP, RECON, ASSIST-SIZING, FOLDERS-SIZING, MEMQC-SIZING, M1-PROVENANCE-EVAL, M1-RESIZE, D1-DESIGN, A1-PLAN, TOOLS-RESEARCH, SUBAGENTS-RESEARCH), `Agents/stages/1265` (STAGE_S5_HANDOFF.md:21-33), `1268` (S2B-G1-r1/r2, S2B1-G2-r1/r2 committed), `1269` (PLAN.md, STAGE_HANDOFF.md:21-25, STAGE_T3A_HANDOFF.md:75), `1919`, `1920/SIZING.md`, `2168/SIZING.md`.
- Findings: `Agents/Findings-2026-12-04-utility-mode-gaps.md` (stale), `Findings-2026-12-02-iris-side-chat.md` (superseded), `Findings-2026-12-14-hybrid-folder-tools-sizing.md`, `Findings-2026-12-14-hybrid-folder-pc-rows.md`, `Findings-2026-12-16-saf-tree-spike.md`, `Findings-2026-12-09-1583-plugin-offload.md`, `Findings-2026-12-14-provider-api-gaps.md`.
- Handoffs: `Agents/Handoffs/laneA-2026-12-17.md:46,58,61,86`, `Agents/Handoffs/archive/laneA-2026-12-13.md:335-345`.
- Governance: `docs/workflow/gates.md` (lines 15, 17, 24, 25, 31-33, 37, 38, 45, 56, 60-79, 97, 111, 125, 149, 150, 152, 174-178, 202), `routing.md`, `.claude/skills/review-change/SKILL.md:13`, `.claude/agents/adversarial-reviewer.md:16`, `opus-reviewer.md`, `designer.md:12`, `senior-advisor.md:12`, `AGENTS.md`.
- Code (static read): `src/ts/process/mcp/{toolCapability,toolAuthorize,toolGrants,approvalSlot}.ts`, `src/ts/process/utility/{advertisedFor,utilityConversation.svelte}.ts`, `request/toolLoop.ts`, `src/ts/process/mcp/folder/*`, `src-tauri/src/folder_fs/*`, `src-tauri/capabilities/*.json`, `src-tauri/src/lib.rs`, `src-tauri/src/net_policy.rs`, `src-tauri/tauri.conf.json`.
- GitHub (yor42/RisuTanium, `gh` reads with `--repo yor42/RisuTanium`): issues #1265, #1271, #1272, #1282, #1583, #1920, #2040, #2126, #2150 (body and one comment, GraphQL edit history empty), #2159-#2162, #2167, #2168, #2174, #2177, #2178, #2191-#2198; PRs #2058, #2151, #2164, #2166, #2184, #2190, #2200.

### 13.2 Lead-verified facts used (lead-verified.md V1-V15)

V1 #2150 body authority and "Preserve" line; V2 MC-12700 dangling pointer; V3 MC-12704..12709 do not exist; V4 MC-3375 decisions; V5 MC-12701 rulings; V6 MC-12780; V7 MC-12540 mixes rulings and design choices; V8 MC-12541/12542/12702; V9 MC-12543 tag; V10 MC-12545 session finding; V11 MC-7980/MC-9281/MC-7193 provenance; V12 MC-902 verbatim; V13 CAMPAIGN-MAP.md:5; V14 SUBAGENTS-RESEARCH.md:146 and :266; V15 D1-DESIGN.md:476 four-round Gate 1.

### 13.3 Per-area coverage statements

- Area A: PARTIAL for exhaustive MC enumeration (a 752-line keyword heading list was not read in full); COMPLETE for the specific IDs cited; tool-approval MCs in the 9xxx-10xxx range sampled only (MC-9735, MC-9903, MC-9907).
- Area B: D1-DESIGN.md (77 KB) read at head, D-01..D-29 table and greps only; code read of `folder_fs/{roots,floor,mod,commands,grammar}.rs` fully, other files by range.
- Area C: GitHub reads on #2150, #2197, PRs #2200, #2164, #2190; code state as of the snapshot (PR #2200 not merged).
- Area D: Decision-Index not exhaustively grepped for synonyms; absence not proven everywhere; one scratch helper outside the repository.
- Area E: no tests or app run; `internal:script` shipped extent and `risuaccess` module not traced; MC-7886 and MC-998 cited via code comments only.
- Area F: Rust plugin list from Cargo.toml and `lib.rs` registrations 886-958; 5 capability files; counts for `Command.create` (1 real call site), `new Notification(` (1), `registerShortcut|globalShortcut|global-shortcut` in src (0).
- Area G1: spec read in full (43 grouped rows over about 257 lines; PARTIAL for per-sentence exhaustiveness); no code opened.
- Area G2: 343 stage directories in the worktree; read directly: hybrid-v2 (15 files), 1265, 1268, 1269, 1919, 1264 (list only), 2177, 2087, 2040 (lists), 1916, 2168 (list); NOT read in depth: 1266, 1267, 1270, 1271, 1920, others (PARTIAL). Counting of "(Recommended)" labels (364) and "AskUserQuestion" mentions (554) over Maintainer-Context lines 45300-53700 by `Select-String`; non-recommended-choice regex found 18 hits, 5 in this area (PARTIAL: the regex cannot find every phrasing).

---

## 14. Investigation limitations and unverified areas

1. No runtime verification: no test, build or application run by any area or by this document's author. Every "enforced in code" statement is a static read.
2. Verbatim maintainer text MISSING from the repository: the Q1-Q8 questions and answers of 2026-12-17 (only Q3 and Q8 survive as "NOT the recommendations"); the maintainer's ten file-context requirements R1-R10 (`requirements-verbatim.md`, session scratch); the senior-advisor flags F1-F7 of #1269 (2026-12-05); the #1920 sizing Q1-Q6 answers (none recorded); the original request for Hybrid LTM and the "Local-only policy out of scope" statement. TODO(evidence) for each.
3. Gate verdict texts: most Gate 1 and Gate 2 verdict files were session scratch under `%TEMP%` and are not in the repository (`Agents/stages/1269/PLAN.md:7`); only summaries and the four committed 1268 files were read. A claim of "no preference-only rejects" cannot be fully verified from the repository (G2 observation 4).
4. Rulings recorded only in issue text (#2161, #2192, #2194, #2195, #2198, #2159 body "Maintainer rulings 2026-12-17 (AskUserQuestion)") are not MC entries; the maintainer's exact words are the session's rendering. The #2150 comment is posted under the maintainer's account with a "Generated by Claude Code" footer (V2); whether the maintainer dictated the "Preserve" line of the #2150 body is not recorded (V1).
5. Snapshot limits: PR #2200 (M1 reader) was open; issues and PRs after 2026-12-18 may change the state. Differences between 4de9325ef and any later main are not covered.
6. Enumeration limits: see 13.3 (area A, B, D, G2). Area A did not read `hookEngine.ts` auto-allow paths in full (U-7). Area D did not trace Anthropic, Responses or Vertex streaming; the doc-verifier later traced Anthropic and Responses (VERIFY.md correction 4), Vertex remains untraced. Area B did not run `showDirectoryPicker` checks in either WebView. Area F did not verify Windows close behavior or WebView2 toast behavior.
7. Device evidence: PC rows H1-H4 only (mock provider, streaming off, synthetic folder, Windows); not run: streamed Hybrid folder turn, deny-rule workspace, floor isolated from the deny rule (H4 inferred), Hybrid undo audit row. SAF facts come from one Note 9 (Android 10) spike. No macOS or Linux device evidence.
8. Other agents' recommendations (sizing documents, research documents, the audit areas' own INFERENCE labels) are not maintainer approval and were labelled as such wherever the evidence allowed. Where an area could not tell whether a sentence was a maintainer choice or an agent choice (MC-12540, MC-7190 to MC-7198), the block says so.
9. Independent doc-verifier sample run 2026-12-18: 50 claims checked, 43 confirmed (4 with nuance), 7 corrected, 0 unsupported, 0 refuted; corrections applied. Not re-checked: most rows of the inventory 'Maintainer-approved' column (8 sampled) and sections 15-22 beyond case study 15.3. Verdicts: VERIFY.md (same folder).
10. This document was written from the supplied area reports and the lead-verified facts; it re-opened only the auditor's MC-12750/12760/12764 existence check in the worktree. It adds no claim not in those inputs. Where an area left a field unassessed (for example BYOK relevance of a minor constraint) the block says "not assessed".

---

## 15. Historical decision provenance

### 15.1 Summary table

Initiating party: M maintainer, A agent proposal (sizing, designer, advisor, orchestrator), R reviewer, 3P third-party spec. "Recommended" labels come from the asking session. Provenance classes D1-D8 as in the glossary. Rows G2-01 to G2-12 are area G2's rows mapped to audit IDs; the later rows are added from other areas.

| Audit ID | MC ID | Original Intent | Final Policy | Initiating Party | Blocking Review History | New Evidence | Decision Provenance | Confidence |
|---|---|---|---|---|---|---|---|---|
| 065, 010 (G2-01) | MC-8009(9) then MC-11880 | maintainer wanted Utility real-folder tools (#1269) | folder tools withheld in Hybrid "until the Hybrid ticket rules on rendered output" (2026-12-05); lifted 2026-12-14 "Same as Utility" | advisor flag F5 (text MISSING) then A recommended; maintainer chose "Withhold until T8 rules (Recommended)" | #1269 plan Gate 1 r1-r3 [REJECT] (root provenance, launch site, undo simulation) not about Hybrid | MC-11881 rejected "Lock plain text" (recommended) for "Allow sanitized Markdown later" | D2, then D1 for the lift | High (lift), medium (origin of the withhold) |
| 010 (G2-02) | MC-7193 (with 7473, 9281, 11921) then MC-12540 | #202 "a Utility conversation picks one or none; with none, no workspace tools" (MC-3374, maintainer) | Hybrid/Utility with no workspace advertise no file or folder tools plus a hint; reversed narrowly 2026-12-17 for granted folders only | MC-3374 maintainer; MC-7193 recorded in the #1265 plan as ruling R4 with MC-7198 admitting session defaults | #1265 Gate 1 r1 [REJECT] F1-F5, r2 [EDITORIAL]; no finding about R4 | maintainer 2026-12-17 AskUserQuestion reversal | D2 / partial D8 for MC-7193 | Medium |
| 003, 009, 016 (G2-03) | MC-3375, MC-7191, MC-7850, MC-11882, D1 R(9) | #202: every mutating call prompts (MC-3337) | outside a workspace allow once or deny only; real-folder writes ask each time "until undo exists"; undo shipped; no recorded re-ask of whether the condition is met (MC-10740, 2026-12-11, generally confirms the 2026-12-04 rulings without naming it); Hybrid card same; D1 Remember covers reads only, "every mutation still shows the allow-once/deny card" | MC-3337/3375 maintainer (chose "Once/deny only" over "Remember per tool"); MC-7191 recorded as ruling R2 in the #1265 plan | #1269 and D1 Gates did not contest it | none needed; the condition "until undo exists" met (MC-8001, T6-4) | D7 candidate (INFERENCE) | Medium |
| 008 (G2-04) | MC-7190 | gap found: one saved "always" for write_file lets the model rewrite AGENTS.md | instruction-file writes always ask; wide file list | plan R1 "Maintainer rulings recorded (2026-12-04)"; no Tag line in the MC text | #1265 Gate 1 r1 F1-F5, none on this | n/a | D8 / partial D2 | Low-medium |
| 014 (G2-05) | MC-7180, 7860, 7861, 7980-7982, 8020, 8850, 1282 closure | maintainer: auto-approve is research only (#1272 body "no hook auto-approves until that research and the T2 security policy land") | slot exists but inert; bar = 0 false approves on 300+ unsafe; all four eval arms BAR FAIL; auto-approve scoped to virtual-workspace writes; #1282 closed 2026-12-12 | maintainer (research only, 2026-12-04); bar maintainer "Zero in 300+ unsafe (Recommended)"; extra bar hardening MC-7861(e) orchestrator | #1265 S5 Gate 2 r1 [REJECT], r2 [REJECT], r3 [REJECT] (3 consecutive; senior-advisor route "SOUND WITH TWO AMENDMENTS"), r4 [EDITORIAL] | real TOCTOU defects (deny-listed path rewritten during grant lookup) | D2 plus D4-like for the slot | High |
| 027, 025 (G2-06) | MC-8002, 8009(1), 8861, 8863 | block secret-looking files because "folder reads run unprompted and file contents go to a remote provider" | hard floor on all operations, no lift; bind refusals stay hard | agent recommended; maintainer "Block by default (Recommended)"; asked again after MC-8040, kept | #1269 Gate 1 r1-r3 [REJECT] not about the floor | MC-8040 (maintainer words) weighed explicitly and the floor kept | D2 (twice) | High |
| 035, 016 (G2-07) | MC-12543, 12545, MC-8009(6), D-01, D-21, D-22, D-27, D-29 | MC-8009(6): maintainer chose network/mapped/WSL binding over the recommended refusal | network folders one `\\server\share` at a time; WSL refused for grants and new workspace bindings; "this PC" refused | maintainer (allow); advisor3 (identity never proves different); maintainer chose QN4 (a), QN5, QN6 | D1-0 Gate 1 r1 [REJECT] F1-F3, r2 [REJECT] R2-F1..F4, r3 [REJECT] R3-F1 (Samba share-serial fail-open), r4 [EDITORIAL]; senior-advisor advisor3 rewrote section 6 | R3-F1 concrete fail-open; D-22 workspace-pick amendment is "design default (advisor3)" under MC-091 | D4 (blocking review shaped; maintainer chose each narrowing) | Medium-high |
| 047, 048, 049 (G2-08) | MC-12701, 12780; R1-R10; ASSIST-SIZING decisions 5-7 | maintainer's 10 requirements 2026-12-17 (text MISSING) | turn-level `fileCtx` note, replies only; later raw user messages searchable cross-chat (B1 YES, against recommendation); B2 with approval and source shown | maintainer requirements; spec 3P; designer recommended B1 No; maintainer overrode | M1 eval Gate 1 r1, r2 [REJECT], r3 [EDITORIAL]; M1 re-size Gate 1 r1 [REJECT] S1/S2, r2 [EDITORIAL] | N-2 corrected a design that overrode R4; E1 found the question text omitted a fact; the maintainer's answer stood | D1 + D2 (relaxations) | High (relaxation), low (requirements text) |
| 046 (G2-09) | MC-7881 then spec B1 | "Not yet (Recommended)": first Hybrid does not use ChroMemory; "decided later on measured need" | lifted by maintainer request for Hybrid LTM (spec line 17; request text not preserved) | agent recommendation; later maintainer request | none | n/a | D2 then D1 | High |
| 053 (G2-10) | spec B1/B2 vs MC-902(3) | MC-902(3) maintainer verbatim "does not mandate review but still allows user to review the memory" | spec "Only user-confirmed information qualifies as a durable personal fact"; conflict flagged; B2 YES partly addresses it; open wave | 3P spec; RECON flagged | none | n/a | D8 / open | Medium |
| 026, 019 (G2-11) | MC-12542, MC-12702, MC-8040, MC-8009(12), MC-8870 | hostile page code vs native checks | native checks bound model and TS bugs, not hostile page code (maintainer ruling); shell hardening a separate low-priority ticket with "consent over blocking" | maintainer ruled; reviewers or advisor raised the page-compromise class | D1-0 r1-r3; #1395 Gate 1 | #1395: the page can itself bring about the 8.3 condition; maintainer chose fix over "Keep as accepted residual" | D2 | High |
| 015, 069, 011 (G2-12) | MC-6890, MC-3338 then MC-7990, MC-6871 | Iris "read-only first"; Utility "no MCP"; Utility "no tools" is temporary | each staged restriction lifted by the maintainer with a new answer (I2 after I1 merged; MC-7990 "Reverse") | agent / maintainer | n/a | n/a | D2, staged-then-lifted | High |
| 012 | MC-3374 (one-or-none) | one workspace per conversation | lock after first turn | unknown | none known | n/a | D8 for the lock | Medium |
| 051 | spec :91 | no personal LTM in a tool-enabled request by default | PROP; carried into test contracts | 3P spec | none recorded | n/a | D8 | High (no ruling), low (rationale) |
| 050 | ASSIST-SIZING decision 6; M1-RESIZE W1 | workspace chats excluded from memory | planned; never asked | designer | none | n/a | D6/assumption | High |
| 029 | MC-7197 | "root escape, symlink escape and writes under .git" | links refused even inward (PLAN.md:124) | plan | #1269 Gate 1 r1-r3 rounds not traced for this | n/a | D8 for "inward" | Medium |
| 083 | MC-898 item 9 | upstream compatibility | no CSP; who accepted not stated | designer | Gate 1 pending in the entry | n/a | D8 | Medium |

Counter-weight (area G2): of 364 "(Recommended)" labels in Maintainer-Context lines 45300-53700 (whole repository, not only Hybrid), non-recommended maintainer choices found in the Utility/Hybrid area: MC-8009(6) network shares, MC-8524 wider hook event set, MC-11881 sanitized Markdown, Q3/Q8, Ask B1, MC-8040 free text (PARTIAL count).

### 15.2 Case study A: D1 folder grants, three Gate 1 rejects and the maintainer's network scope (MC-12540, MC-12543, MC-12545)

Timeline (EXPLICIT unless noted):
- 2026-12-05 MC-8009(6): "Network shares, mapped drives and WSL folders may be bound (the maintainer chose this over the recommended refusal)". The maintainer overrode a restrictive recommendation.
- 2026-12-17 spec (3P) proposes the D1 grants (rights, durations, overlap rejection). Issue #2159 (D1) and the campaign tracker #2150 state the spec's defaults are proposals.
- 2026-12-17 D1-0 (#2159) Gate 1, reviewer opus-reviewer each round (V15, D1-DESIGN.md:476): round 1 [REJECT] (F1-F3), round 2 [REJECT] (R2-F1..F4), round 3 [REJECT] (R3-F1: "different SMB serial taken as different directories"; "Samba's file id is share-relative and Samba lacks a `FileIdInformation` case (advisor3)"); the third consecutive substantive reject triggered senior-advisor "advisor3", who directed a rewrite of section 6 so that path text decides and identity can only add refusals; round 4 [EDITORIAL].
- 2026-12-17 maintainer questions: QN4 (a) one share at a time (D-21), QN5 WSL refused for grants (D-27), QN6 WSL refused for new workspace bindings (D-29); D-28: "the only alternative inside A1 is refusing network folders, declined twice". MC-12543 tag: "network scope asked twice; kept after two Gate 1 rejects" (V9).
- 2026-12-17 MC-12540 "maintainer rulings 2026-12-17 (AskUserQuestion) restated, plus the design choices that implement them" (V7): grants separate native authority; Once, Session, Remember-for-this-assistant all in release 1 (Q3, not the recommendation); "MC-3375 is reversed for granted folders only"; overlap rejected on both binding paths. MC-12541 (Once ends at first approved change; Undo needs a live grant; "Once changes can never be undone"). MC-12542 (maintainer: native checks bound the model and app bugs, not hostile page code; main window may spawn node/npm/docker/uvx with any arguments; shell hardening separate). MC-12545 ("session finding, no maintainer question", V10): "Gate 1 rejected rounds 1 to 3 ... a senior-advisor found the repeated class was structural ... section 6 was rewritten so path text decides and identity can only add refusals. Round 4 was EDITORIAL".
- After: D1-1b-pre extraction (#2185 closed per area B; "#2189 merged" per area G1: ticket and PR numbers not reconciled by the audit); D1-1a (#2191) open; no grant code on main.

Evidence FOR a restriction shaped by blocking review: section 6's "identity can only add refusals" and the D-22 "this PC" refusal at the workspace pick were produced by advisor3 and the Gate 1 rounds; D-22 is labelled "design default (advisor3)" with no maintainer answer (QN6 covered WSL only) and amends the workspace pick under MC-091 shared-cause (INFERENCE from the Source column). The D-07 to D-18 and D-22 to D-25 rows are agent defaults.
Evidence AGAINST: each Gate 1 reject states a concrete failure (SMB serial fail-open); the maintainer was asked (QN4-QN6) and chose each narrowing; the maintainer kept network scope against two or three reviewer-driven reconsiderations (MC-12543 "kept"); the maintainer's allow decision of 2026-12-05 survived.
Classification: D4 for the identity rules; D2 for the narrowings; D8 for D-22. Two vs three rejects: not shown to conflict (Section 10.2); the MC-12543 phrase concerns the network scope, and the total for D1 is three (V15).
Missing records: the Gate 1 verdict texts (`g1-r3-verdict.md` etc. in the session scratch folder); the QN4-QN6 question text beyond the summary.

### 15.3 Case study B: real-folder writes "until undo exists" (MC-7191)

Timeline:
- 2026-11-21 (EXPLICIT) MC-3337, MC-3375 (maintainer): read-only tools free, every mutating call prompts; "Once/deny only" over "Remember per tool" outside a workspace.
- 2026-12-04 #1265 plan (EXPLICIT text, mixed provenance): MC-7191 "Writes in a real folder (T6) prompt on every call, with a diff. 'Allow for this reply' and a saved 'always' for real-folder writes arrive only after undo ships. Real-folder deletes never get 'always' or 'this reply'." The plan lists it as ruling R2 "once-only per call with diff until undo exists"; MC-7198 admits session-chosen defaults for questions "not asked one by one". Whether R2 was asked individually: MISSING.
- 2026-12-05 MC-8000, MC-8001 (maintainer, "Keep a copy, undoable (Recommended)", "Last 50 ops, capped (Recommended)"): the undo journal is decided and built.
- By 2026-12-12 (MC-11170): undo shipped (T6-3b/T6-4 merged).
- `Agents/stages/1269/PLAN.md:89` lists "flipping folder-write always/elevate (MC-7191)" as a non-goal; `RECON.md:177` records "MC-7191 (real-folder writes ask each time until undo) -> undo shipped (MC-8001); allowance rule narrowed by MC-7850 (virtual workspace only)". No later MC asks whether the condition is met; MC-10740 (2026-12-11) generally confirms the 2026-12-04 elevation/class rulings without naming the condition.
- 2026-12-11 MC-10740 (maintainer, "Run owed rows, close (Recommended)"): "the policy rulings stand"; the S6 handoff reads this as confirming MC-7190..7198 as a package.
- 2026-12-14 MC-11880/11882: Hybrid gets "same diff card (only once or deny)".
- 2026-12-17 D1-DESIGN R(9): "Remember reverses MC-3375 only for granted folders; every mutation still shows the allow-once/deny card"; spec :131 "Remembering a folder never means automatically approving a change". MC-12540/12541 record maintainer choices of Remember, Once and Undo semantics around it.

Interpretation (INFERENCE, medium): a temporary compromise with a stated condition has become the standing design without a recorded decision that the condition was or was not sufficient. Alternative reading: the D1 rulings (A3, A4) implicitly settled it for grants. Nothing records the maintainer objecting. Observation for a decision: a pending-condition record has no owner, and the same "once or deny" card was carried through three later documents citing earlier ones.
Evidence FOR keeping per-call approval: real files, irreversible edits beyond the undo cap, injection risk, the maintainer's explicit per-class every-call rules (MC-3337, MC-9735), TOCTOU findings in the gate (S5). Evidence AGAINST: the condition is met; the batch cost is high (spec D3 asks for batch approval for this reason); the maintainer's MC-8040 principle; MC-7850 already narrows "this reply" to virtual-workspace writes, so the real-folder widening was never separately offered.
Missing: any maintainer answer after 2026-12-12 on whether the deferral should lapse.

### 15.4 Case study C: file-context taint and memory eligibility (M1: MC-12701, MC-12780)

Timeline:
- 2026-10-30 MC-902 (EXPLICIT, maintainer verbatim): a new fork-only engine; "other LTM engine does not mandate review but still allows user to review the memory"; "fork only format is accepted".
- 2026-12-05 MC-7881 (EXPLICIT): "Not yet (Recommended)".
- 2026-12-17 13:54 JST spec commit fc08cc26 (3P; PR #2151): "Mark an exchange as file-related ... Exclude the entire exchange ... If prior file content can influence later turns, exclude the remainder of that conversation from automatic indexing until a new clean chat begins"; "Only user-confirmed information qualifies as a durable personal fact"; "Do not send personal LTM in a tool-enabled request by default". Spec table: "Recommended starting point".
- 2026-12-17 PR #2153 ASSIST-SIZING (designer): record-level watermark `fileContext{sinceTurnId}`, compaction `tainted`; decision 5 "Watermark plus taint", 6 workspace chats tainted from turn 0, 7 sticky after the file turn is deleted; all recommendations awaiting "Maintainer confirm". PR #2154 MEMQC-SIZING: interface latch assumption; legacy default flagged as a maintainer decision.
- 2026-12-17 Q6 (maintainer, via lane A, `laneA-2026-12-13.md:345`; verbatim MISSING): REJECTED both marker options; ten requirements for "provenance-aware, asymmetric eligibility" (PR #2164 body).
- 2026-12-17 M1 evaluation: Gate 1 (g1) r1 [REJECT] (Continue loses the tag; save-whole drops the watermark; P1/P6 contradiction; tests), opus r1 [REJECT] (save-whole path; fail-open boundary input); senior-advisor recommended a turn-level mark; g1 r2 [REJECT] (per-run capture N-1; R4 framing N-2: "R4 handling overrides a decision; Ask B conflates retrieval and extraction"; tests N-3); g1 r3 [EDITORIAL]. Designer rev 3 recommended S-B (turn mark); the evaluation recommended B1 = No.
- 2026-12-17 MC-12701 (EXPLICIT; V5): "Ask A: YES. A turn stores a turn-level `fileCtx` note"; "Ask B1: YES. Later raw messages after a file task may be searched in other chats' recall. This is NOT the evaluation's recommendation. Only the file text itself is excluded from other chats' recall."; "Ask B2: YES, with user approval and the source shown."
- 2026-12-18 M1 re-size: Gate 1 r1 [REJECT] (S1: m14 carriers unreachable; S2: Continue of the boundary pair), r2 [EDITORIAL]; the re-size extends eligibility so the trigger and file-task user message are eligible (E2 citing MC-12701), keeps assistant-turn taint at or after the boundary and sticky (O2(3)). MC-12780 (EXPLICIT; V6): "Only on replies"; "The question text omitted that backstop fact (Gate 1 E1); the maintainer answered the text as shown." PR #2190 (re-size) per area G1; PR #2200 (reader and classifier) open.

Evidence FOR a restriction not maintainer-sourced: W1 (never asked); the spec's tool-enabled rule (no ruling); L1 (never asked); mandatory confirmation (conflicting readings of MC-902). Evidence AGAINST: R1-R10 were the maintainer's own requirements; the relaxations (B1, B2, MC-12780) were maintainer choices against a designer recommendation; Gate 1 N-2 enforced a maintainer decision against a designer; E1 fixed an information gap in a question.
Classification: file-text exclusion D1 (maintainer-initiated requirements); mechanism D4 (shaped by two blocking rounds, advisor); relaxations D2; W1, L1 and the tool-enabled rule D8 or assumed.
Inference vs explicit: the position-based assistant-turn exclusion (R3) rests on lane A's paraphrase and designer tables, not a quoted maintainer sentence (INFERENCE).
Missing records: `requirements-verbatim.md`; the maintainer's original request for Hybrid LTM; any maintainer response to the tool-enabled sentence (searched: none).
Residual that rests on an unbuilt writer: with no user-turn backstop (MC-12780 consequence), the safety objective depends on D2-1 stamping every file-derived reply; with the writer not built, an unmarked file-derived reply would be indexed as eligible if B1 shipped first. The spec's own sequencing rule ("keep new file access disabled until exclusions work") is the only guard.

### 15.5 Case study D: personal LTM deferral (MC-7881) to the v2 spec

Timeline:
- 2026-10-30 MC-902: LTM direction (RP). 2026-11-20 ChroMemory spec r4 approved (MC-2588..2603): review never required; hand-written pins dropped (MC-2596); `.bin` omits vectors with warning (MC-2595).
- 2026-12-04 MC-7202: compaction by the chat's own model, original transcript saved.
- 2026-12-05 MC-7881 (#1271; "Not yet (Recommended)"): "The first Hybrid does not use ChroMemory ... Memory for Hybrid is decided later on measured need." Also MC-7882 "Picked scope later" (character and lorebook reads).
- 2026-12-17 spec states "The maintainer requested Persistent Assistant, Hybrid long-term memory (LTM), Quick Chat ..."; request wording not preserved (INFERENCE that the maintainer asked; wording unverified). Q7: B1 storage = own top-level db field "(rec)"; MC-12553 records it; MC-12550 "Maintainer ruling 2026-12-17 (AskUserQuestion)" for A1 storage. B1.0 bench merged (#2165; MC-12570/12571): the 8-item cap is binding; item cap and context fusion left for the maintainer.
- No MC formally amends MC-7881; the assistant `memory` flag is reserved and read as false (`assistantModel.ts:11,74`).

Interpretation: a deferral stated as "later on measured need" was met by a bench and by a later maintainer request; the formal record was not updated, so a future session can treat MC-7881 as binding or ignore it (area D). Evidence for MC-7881 as a restriction: none beyond the deferral. Evidence against any prohibition: MC-12553, MC-12701 and spec scenario line 29 (a casual chat recalls an explicitly saved preference). Missing record: the maintainer's 2026-12-17 request text.

---

## 16. Reviewer-originated product restrictions

Finding (NOT FOUND, qualified): area G2 found no Gate 1 or Gate 2 [REJECT] whose substance is a reviewer's preference for a more restrictive product policy; every reject summary read states a concrete defect (untested rule, TOCTOU window, unreachable carrier, wrong key lookup, identity fail-open). Qualifier: most verdict texts are not in the repository (Section 14, item 3).

Restrictions where a reviewer or advisor shaped the mechanism or a boundary (origin R, with the maintainer's involvement stated):

| Audit ID | Reviewer-originated element | Maintainer involvement |
|---|---|---|
| 062 | allowlist not denylist for formats (Gate 1 reviewer F2, D3) | accepted within MC-933(4) "Accept all (Recommended)" |
| 047 | turn-level mark mechanism (senior-advisor recommendation after two Gate 1 [REJECT] rounds) | maintainer ruled Ask A YES on the note format (MC-12701) |
| 016, 035, 105 | section 6 "identity can only add refusals" (advisor3 after three [REJECT] rounds); D-22 "this PC" refusal at the workspace pick | maintainer chose QN4-QN6; D-22 is "design default (advisor3)", not a maintainer answer |
| 014 | slot contract hardening: bound approval to the args judged (Gate 2 r1-r3, advisor "SOUND WITH TWO AMENDMENTS") | no recorded maintainer view on how much hardening before arming; MC-8850 scopes auto-approve |
| 026 | native-pick-only root authority, root provenance (#1269 Gate 1 r1-r3) | maintainer accepted residual MC-8009(12), re-asked after the #1395 finding (MC-8862, MC-8870) |
| 071 | card-Lua extension of the private-network block (MC-898 item 10, recorded after a Gate 1 reject) | recorded as a post-reject decision (D4-like) |
| 008 | rationale of the instruction-file rule is a security design in the plan (R,S) | the package confirmed by MC-10740, not the line |
| 029 | "even inward" link refusal, floor-list entries beyond the illustrative list (P) | no maintainer words |
| 014 | MC-7861 (e) "additions that only make a pass harder" (orchestrator) | flagged for confirm or strike; no confirm text found |

Third-party spec: the v2 spec's author is described as "third-party reviewer and advisor" (#2150, V1). Its proposals (Section 10.4 and AUD-097 to AUD-107) include rows that conflict with standing maintainer rulings; they are labelled proposals and none was enforced by a gate. This is a reviewer-class author proposing product restrictions, outside the Gate 1 and Gate 2 process.

---

## 17. Restrictions accepted following blocking reviews

| Audit ID | Review history | What was accepted and by whom | Evidence of maintainer acceptance |
|---|---|---|---|
| 047 | M1 evaluation: Gate 1 r1, r2 [REJECT], r3 [EDITORIAL]; opus r1 [REJECT]; senior-advisor; re-size r1 [REJECT] S1/S2, r2 [EDITORIAL] | turn-level mark, replies only, assistant-turn exclusion | MC-12701 Ask A YES; MC-12780 "Only on replies" (EXPLICIT); exclusion position rule INFERENCE |
| 016, 035 | D1-0 Gate 1 r1, r2, r3 [REJECT], r4 [EDITORIAL]; senior-advisor advisor3 | identity may only add refusals; one share; WSL refused | QN4, QN5, QN6 (maintainer answers); D-22 not asked |
| 014 | #1265 S5 Gate 2 r1, r2, r3 [REJECT] (three consecutive), r4 [EDITORIAL] | inert slot with bound approval | MC-8850 scopes it; hardening level not asked |
| 026, 034 | #1269 Gate 1 r1-r3 [REJECT] (root provenance from page JS, journal durability; launch call site; undo simulation), r4 [EDITORIAL]; senior-advisor; "No row is REBUTTED" (PLAN.md:41) | native-pick-only roots; undo journal | MC-8000/8001 (maintainer Recommended); MC-8009(12) residual |
| 034 | #1919 Gate 1 opus-reviewer [REJECT] (undo audit mode via `getSavedConversation(conv)` never matches the key, MC-11920), fixed; Gate 2 [APPROVE] (PR #2058) | a plain defect fix | n/a |
| 071 | MC-898 Gate 1 r1 (card-Lua extension, item 10) | card-Lua `fetchNative` obeys the private-network policy | MC-898 records it as a post-reject decision; the maintainer's explicit answer on item 10 is not separately quoted by the area |
| 025 | #1395 Gate 1: the page can itself bring about the 8.3 condition | roots file moved to its own PR before T6-2 and before T6-2b lights the feature | MC-8862 "Own tiny PR before T6-2 (Recommended)"; MC-8870 "Follow-up: move to file (Recommended)" over "Keep as accepted residual" and "Fix it in this PR" |
| 033 | 1268 S2b-1 F1 untested notice (committed verdicts) | test and notice fixes | n/a |

---

## 18. Previously settled decisions reopened by reviewers

Finding: NOT FOUND (area G2 questions 1, 2, 3 of its checklist). Closest cases, each with new concrete evidence and a maintainer re-ask:

1. 8.3 short-name residual: MC-8009(12) "Accept, track follow-up (Recommended)" (2026-12-05). The #1395 Gate 1 review found the page can bring about the condition itself, a new mechanism (not the same concern restated). Re-asked: MC-8862, MC-8870. Maintainer chose the follow-up over "Keep as accepted residual".
2. Network and WSL folders: MC-8009(6) allowed them over the recommended refusal. Gate 1 found a Samba share-serial fail-open (R3-F1). Maintainer was asked again (QN4-QN6, "asked twice") and chose narrowings, keeping network scope.
3. The hard floor against MC-8040: the free-text principle (MC-8040) and the hard-floor answer (MC-8002) pulled in opposite directions; the session re-asked (MC-8861, MC-8863) and the maintainer kept the floor and bind refusals ("Keep hard floor", "Keep, no override"). This was a session re-ask, not a reviewer reopening.
4. Reverse direction: a reviewer enforcing a maintainer decision against a designer (M1 Gate 1 N-2: "R4 handling overrides a decision").
5. Spec rows that reverse standing rulings (Section 10.4) were proposals from the third-party spec author, not gate verdicts.

Not found: a Gate 2 [REJECT] mainly over disagreement with an approved product decision; an accepted risk raised again without new evidence; a maintainer who declined a restriction that then arrived through a blocking review without new evidence. Limitation: verdict texts largely not in the repository.

---

## 19. Security-hardening prerequisites introduced in later stages

| Prerequisite | Introduced by | Maintainer role | Audit IDs |
|---|---|---|---|
| Unanchored `.folder-roots` deny as its own PR before T6-2a (#1395) | Gate 1 finding on the 8.3 residual | MC-8862 "Own tiny PR before T6-2 (Recommended)" | 026 |
| Roots file moved before T6-2b lights the feature | same | MC-8870 "Follow-up: move to file (Recommended)" | 026 |
| D1-1b-pre extraction (`held_file.rs`) before D1-1a | D1 design staging (ticket #2185 closed; PR #2189 merged per area G1) | designer-staged | 016 |
| A1 cascade hook (delete band 200) before B1/D1 | CAMPAIGN-MAP order | MC-12553 | 057, 067 |
| M1 provenance mark before B1 or D2 touches the send path; "keep new file access disabled until exclusions work" | spec section 9 | MC-12701 approved the mark | 047, 056 |
| Section 6 identity-only-adds-refusals rewrite | senior-advisor advisor3 | QN answers on narrowings | 035, 105 |
| D-22 workspace-pick amendment (network/this PC/WSL) | D1-DESIGN design default under MC-091 shared-cause | not asked; "recorded in D1-1c's PR" | 035 |
| Slot hardening (args binding, deny-list consistency) before any judge could arm | #1265 S5 Gate 2 | MC-8850 scoped auto-approve; hardening level not asked | 014 |
| Shell-capability hardening scoped OUT of D1 | maintainer | MC-12542, MC-12702 (consent over blocking; #2174 low priority) | 026, 087 |
| M1 provenance mark proposed for fetched text of #2167 (lane A recommendation, not decided) | CAMPAIGN-MAP:27, laneA-2026-12-17.md:58 | not decided | 075 |
| MC-7190 instruction-file list extends to "hook or config files later tickets add" | #1265 plan | package confirmed MC-10740 | 008 |

Area G2 found no case of Gate 1 making extra hardening a prerequisite of an independent feature without a maintainer ask or designer staging (PARTIAL); the counter-example is the maintainer scoping shell hardening out of D1.

---

## 20. Potential scope expansion of review authority

Evidence that written authority is broad or undefined (FOR a concern):
- `gates.md:149`: Gate 1 rejects when "scope, product behavior, premise, invariant or check strategy is materially unsafe/incomplete"; `gates.md:150`: Gate 2 rejects for "a behavior, safety or meaningful verification defect". "Security" is not defined (`gates.md:38` blocks-merge list); "materially worse" (adversarial-reviewer.md:16 on accepted limitations) is undefined; the words "threat model" occur nowhere in `docs/workflow`, `.claude/skills`, `.claude/agents` or AGENTS.md (grep 0 hits).
- `gates.md:17` derived rule: at the second substantive [REJECT] the session "offers the maintainer a product simplification", labelled "Derived from the governance v2 proposal, not MC-2746".
- The "(Recommended)" option label is authored by the asking agent session; 364 of the 554 AskUserQuestion mentions in lines 45300-53700 carry it (G2). The strongest approval form therefore often records acceptance of an agent recommendation.
- MC-9281 "Orchestrator ruling" and MC-7861 orchestrator rulings are used where no maintainer question was asked.
- Research documents treated third-party proposal text as a "hard constraint" (SUBAGENTS-RESEARCH.md:146, V14).
- The theme-pack regime (`gates.md:60-79`, MC-3638) enumerates five invariants and bans reviewers from proposing new invariants for a known limitation; no equivalent exists for Hybrid, tool approval or folder tools (G2 observation).

Evidence that authority is bounded (AGAINST):
- Substantive findings require "a concrete failure scenario with inputs/state and wrong outcome" (adversarial-reviewer.md:16); "User-approved limitations are pre-dispositioned unless made materially worse".
- Product questions go to the maintainer (`gates.md:174-176`, `gates.md:178`: a missed product question "alone is not a substantive [REJECT]"; designer.md:12; senior-advisor.md:12; `gates.md:202` approval matrix).
- `gates.md:45`: "A gap that a reviewer finds is not automatically a blocking gate ... A non-critical gap is normally a known limitation, not a new ticket" (MC-2469).
- No reject found whose substance is disagreement with an approved decision (Section 18); each re-raise carried new evidence and went back to the maintainer.
- The maintainer's own statements (MC-8040, MC-3638 message, MC-12542, MC-12702) set a direction against reviewer-driven over-restriction, and those statements were applied in at least two places (shell hardening scoped out; D1 residual accepted).

Observation: whether a specific accepted residual may be re-raised, and on what evidence, is written down nowhere except in the practice of MC entries (MC-10740 "does not reopen the policy").

---

## 21. Existing mechanisms for explicit risk acceptance and maintainer arbitration

1. AskUserQuestion with a recorded answer inside an MC entry; many entries list "Not chosen" alternatives (MC-3638, MC-8009, MC-8862, MC-8870, MC-11881). Strongest form.
2. Named residual with a follow-up ticket: MC-8009(12), MC-8870, MC-12542/L1 (#2174), MC-12110.
3. `gates.md:37`: a SUBSTANTIVE finding becomes a known limitation only with a recorded maintainer acceptance.
4. The theme-pack five-invariant regime (MC-3638/3639) with an explicit ban on reviewers proposing new guards.
5. Three-reject senior-advisor escalation; second-reject product simplification offer; a rewrite needs senior-advisor challenge plus maintainer approval (`gates.md:17,56`).
6. The maintainer free-text principle MC-8040 with "Later stages that add a protection the user did not ask for weigh it against this ruling".
7. "Orchestrator ruling, no maintainer ask" (MC-9281, MC-8871, MC-8860, MC-7861): distinct from maintainer acceptance, and the tags say so (MC-7861: "not maintainer decisions; the two additions to the bar are flagged for the maintainer to confirm or strike").

Gaps (observations): no rule says how to mark an acceptance as covering a scope (what it accepts and what would make it "materially worse"); no rule on whether a later ticket may re-raise it; no expiry or owner for "until X" compromises.

### 21.1 Does the workflow distinguish cases A-F? (area G2 table)

| Case | Distinguished? | Rule text or ABSENT | Documented conflation or practice |
|---|---|---|---|
| A. Implementation violates an approved contract | YES | `gates.md:152` "If implementation materially drifts from the accepted design, reopen the affected part of Gate 1"; `gates.md:150` Gate 2 checks "Accepted requirements/plan, actual final diff"; MC-329 checklist (`gates.md:111`) | no conflation found; #1919 Gate 1 rejected a plan whose lookup would never match (MC-11920): a plain defect |
| B. New vulnerability or data-integrity failure | YES, but "security" undefined | `gates.md:38` blocks-merge "data loss, security, OS break or softlock"; `gates.md:31` REJECT "data-safety"; concrete failure scenario required (adversarial-reviewer.md:16) | #1265 S5 Gate 2 r2/r3 [REJECT] were genuine TOCTOU defects in a path unreachable in the shipped build (MC-7980) |
| C. Correct implementation of approved policy with known residual risk | PARTLY | `gates.md:37` known-limitation only with recorded maintainer acceptance; `gates.md:150` "residuals are known and consented where required"; adversarial-reviewer.md:16 "pre-dispositioned unless made materially worse" (undefined) | practice: MC-8009(12), MC-12542, MC-12110; when the residual itself changed (the page could create the 8.3 condition) the maintainer was asked again (MC-8862, MC-8870) |
| D. Reviewer preference for a more restrictive product policy | NOT AS A CLASS | indirect only: `gates.md:174-176`, `:178`, designer.md:12, `gates.md:56`; theme-pack only: `gates.md:78` "Reviewers and designers propose no new invariant or protected part for a known-limitation" | MC-3638 (2026-11-22 maintainer message) records the failure for theme packs: "each loosening of the validator led reviewers to craft hostile packs and the guard to be re-strengthened"; no equivalent for Hybrid, tool approval or folder tools |
| E. Defense-in-depth beyond agreed acceptance criteria | PARTLY | `gates.md:45` (MC-2469) "A gap that a reviewer finds is not automatically a blocking gate: weigh risk reduction, test effectiveness, execution cost and blocked work" | MC-9281 records one application: "Gate 1 round 1 accepted this without asking for defence in depth. Orchestrator ruling."; not a general rule for security findings |
| F. New risk changing an accepted threat model | ABSENT as a named class | no text uses "threat model"; nearest `gates.md:97` "raise new consequences with the maintainer" and the approval matrix `gates.md:202` | practice: MC-8870 (new fact: the page can bring about the residual) went back to the maintainer, who chose "Follow-up: move to file (Recommended)" over "Keep as accepted residual" |

---

## 22. Candidate governance improvements for maintainer consideration

Options only; none is decided or recommended. Each states what it would add and what it would cost, from the audit's own evidence.

| Option | What it would address | Possible cost or risk |
|---|---|---|
| G-1 Define an "accepted-risk record": scope accepted, owner, the trigger that would make it "materially worse", and whether and on what evidence a later ticket may re-raise it | Section 21 gaps; case C/F ambiguity; MC-10740 practice | more record work per acceptance; a rigid definition could itself be applied broadly by reviewers |
| G-2 Define "security" and "threat model" for the gates | undefined terms in `gates.md:38` and Section 20 | a definition may widen or narrow reject authority depending on wording |
| G-3 Extend the theme-pack rule (reviewers propose no new invariant for a known limitation) to other areas, or keep it theme-specific | MC-3638 and MC-12702 lessons; case D | may suppress a legitimate new finding; prior approval does not suppress a newly found vulnerability, so the rule needs an exception path |
| G-4 Mark each sentence of an MC entry as maintainer ruling, design choice or agent default (the MC-12540 mixing) | V7, area G1 R4 | tagging effort; existing entries are append-only, so only new entries benefit |
| G-5 Give "until X" compromises an owner and a condition check (MC-7191 case) | case study B; D7 pattern | tracking overhead for a pattern seen in one clear case so far |
| G-6 Preserve verbatim maintainer answers and gate verdict texts in the repository (Q1-Q8, R1-R10, advisor flags F1-F7, Gate 1/2 verdicts) | Section 14 items 2-3 | repository size; privacy and scratch hygiene (some are session scratch by design) |
| G-7 Require third-party or research proposals to be tagged and prevent other documents calling them hard constraints | V14; spec :50, :77, :111 | extra review step |
| G-8 Add an MC-8040 check item to designs that add a user-visible restriction | G2 observation 3 | possible friction; MC-8040 itself says it is weighed, not a ban |
| G-9 Record, per question, whether the maintainer chose the recommended option and who authored the label | G2 observation 2 | modest record cost |
| G-10 Record issue-text rulings as MC entries promptly and fix pointer entries such as MC-12700 | V2, Section 14 item 4 | lane A workload; avoids a dangling pointer |
| G-11 A scheduled review of temporary "later" or "first" decisions (MC-7881, MC-7882, MC-6897/7883, MC-3412, MC-3370) | Section 9 | recurring effort; might surface decisions the maintainer prefers to leave open |


