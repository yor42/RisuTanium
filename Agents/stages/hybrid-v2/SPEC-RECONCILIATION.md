# Hybrid Assistant v2: spec reconciliation against primary records

Status date 2026-12-18. Session `specrecon`, branch `claude/specrecon`, rebased onto origin/main `ba3a50864` (after PR #2208, recfold3). Tracker #2150. Docs only; no application code. MC block 12910-12919: the 2026-12-18 maintainer answers were already recorded on main by recfold3 (MC-12895, MC-12897, MC-12898, with corrections in MC-12899), so this session records no ruling; `Agents/mc/specrecon.md` holds only its session disposition (MC-12916) and, its gate disposition (MC-12917). IDs 12910 to 12915 and 12918 to 12919 stay unused.

Inputs read: the spec `Agents/RisuTanium-Hybrid-Assistant-v2.md` (cited `SPEC:<line>`; line numbers are those of the file before this PR's tags, which were appended to existing lines so no line moved), `Agents/Maintainer-Context.md` (`MCX:<line>`) and `Agents/mc/recfold3.md` (MC-12890 to MC-12899, pending fold), the lane A log `Agents/Handoffs/archive/laneA-2026-12-13.md` (`LA:<line>`), the issue bodies of #2150, #2192, #2194, #2195 and #2198 (`gh issue view`, 2026-12-18), and the stage documents in this folder (ASSIST-SIZING `AS`, MEMQC-SIZING `MQ`, M1-RESIZE `MR`, D1-DESIGN `D1`, FOLDERS-SIZING `FS`, PURETOOLS-SIZING, RECON, SUBAGENTS-RESEARCH `SR`, CAMPAIGN-MAP `CMAP`). Two maintainer-supplied inputs, tracked since PR #2208 under `Agents/Audits/`: `RisuTanium-Lane-A-Revision-Proposal.md` (`PROP`; its section 2 was adopted by MC-12896, sections 3 and 4 were answered item by item in MC-12897 and MC-12898, the rest is proposal text) and `RisuTanium-Constraints-Audit.md` (`AUD`, analysis, not a decision).

## 0. Classification legend and authority order

| Class | Meaning |
|---|---|
| APPROVED | A primary maintainer record states it; the MC (or the issue-text or lane A source where no MC exists) is cited and quoted. |
| SUPERSEDED | A later maintainer ruling replaces the spec text; the replacing record is cited. The spec text stays in the file, tagged. |
| UNRATIFIED | Spec proposal with no ruling. Either **design default** (may stay as the stage's default because it adds no restriction beyond current behaviour or is a safety default consistent with existing rulings; the stage's Gate 1 may change it) or **needs ruling** (it changes product scope or adds a user-visible restriction, MC-8040). |
| DESIGN INSTRUCTION | The maintainer ordered a design (MC-12898 (k)); the outcome is not decided and needs that design's approval. |
| CONFLICT | The spec contradicts a standing maintainer ruling and no later ruling resolves it. The standing ruling governs until a new ruling. |
| FACT | A source-map or repository observation, not a decision; recheck against the ticket base. |

Authority order used: a later maintainer ruling wins over an earlier one; MC entries win over lane A paraphrases; lane A paraphrases of AskUserQuestion answers (the campaign Q1-Q8 of 2026-12-17; MC-12700's pointer to them is dangling and their verbatim text is missing, MC-12899 item 1) count as maintainer answers known only by paraphrase and are marked so; the issue-text rulings of #2192 to #2195 and #2198 are recorded as MC-12892 to MC-12895; design documents, reviewer findings and the spec itself settle no product policy (PROP 2.1, adopted by MC-12896).

### 0.1 The 2026-12-18 maintainer rulings this reconciliation applies

Recorded on main by recfold3 (`Agents/mc/recfold3.md`); the same answers reached this session through lane A's staging prompt. Items are cited below as "MC-12897 item N" and "MC-12898 (j)" or "(k)".

| MC | Ruling (as recorded) | Audit candidate | Replaces |
|---|---|---|---|
| MC-12897 item 1 | "Allow eligible personal long-term memory in tool-capable requests. This removes the spec's blanket omission" | CAND-04 | SPEC:91 last-but-one sentence; MC-12842's data-tool exclusion (a records-session reading recorded in the entry itself, see note under appendix A) |
| MC-12897 item 2 | "Workspace conversations use project-local recall by default, with explicit user control over personal context entering a workspace and over anything leaving it. This replaces the M1 exclusion 'W1'" | CAND-05 | M1 W1; SPEC:89 "workspace chats"; AS decision 6 |
| MC-12897 item 3 | "Approval is required only for facts extracted after a file task (MC-12701 Ask B2), not for all durable facts" | CAND-06 | SPEC:89 "Only user-confirmed information qualifies as a durable personal fact" |
| MC-12897 item 4 | "MC-7881 ... is recorded as superseded" | CAND-08 | MC-7881 (deferral) |
| MC-12897 item 5 | Legacy unmarked chats: "OPEN" | CAND-07 | nothing (QA-2) *[answered 2026-12-18 by MC-13231 (charter D2): ask once at first enablement; not ingested until included]* |
| MC-12898 (j) | "An opt-in, scoped Create grant: no overwrite and a finite operation cap"; "A plan-scoped batch approval for an enumerated, previewed selection of operations"; "'Once' stays as MC-12541 defines it"; "Modification of an existing file keeps diff review. Deletion and external transfer keep their own separate approvals" | CAND-01 (in part), CAND-14 | Adds a new opt-in Create scope beside SPEC:131 (Remember alone still approves nothing). Whether a scoped create still shows the D1 R(9) card, and what happens at the cap, are **not** decided: MC-12898 leaves R(9) "Open, to settle in the D1/D2 designs" |
| MC-12898 (k) | Design instruction: "Design a per-turn authorized request boundary in D2, sized first ... The workspace lock after the first turn and the MC-3374 one-or-none rule stay in force until that design is approved" | CAND-02 | nothing yet (design owed) |
| MC-12895 | C1 shortcut (item 1, the #2198 ruling); B1.0 "keep cap 8 limit visible; fuse context; no up-front dialog" (item 2, closes MC-12571's open items); M1 re-size (item 3); D1 stage order (item 4) | n/a | MQ section 9 item 7; SPEC:99 cap question |
| MC-12896 | Proposal section 2 (governance) adopted, vocabulary unchanged | n/a | P6-1 basis |

Left OPEN by the maintainer: legacy unmarked chats (CAND-07; MC-12897 item 5). Earlier rulings stand: MC-12701 (Ask B1), MC-12780, the D1 and A1 rulings (MC-12540 to MC-12558), the MC-12700 to MC-12703 entries, MC-11770.

## 1. Section-by-section classification of the spec

Rows `SR-nn` are tagged in the spec file at the cited lines.

### Sections 1 and 2 (mandate, story, architecture)

| Row | Spec | Statement (short) | Class | Authority and quote |
|---|---|---|---|---|
| SR-01 | SPEC:15-17 | Campaign of A, B1/B2, C, D in one plan; workspace model intact | APPROVED (direction) | LA:335 "maintainer asked: start with section 1.1, sizing + ticket decomposition, no single-PR implementation"; PROP maintainer brief "I endorse the direction" (untracked, not an MC) |
| SR-02 | SPEC:17 | "A dedicated Local-only policy remains out of scope" | UNRATIFIED, design default | No record (AUD-097, RECON 3.1e). Removes nothing; no ruling needed |
| SR-03 | SPEC:17 | Reuse BYOK configuration | UNRATIFIED, design default | Matches existing connection rules (MC-123 fallback order, MC-3074/3076 keys); no new ruling |
| SR-04 | SPEC:19-25 | First orchestration pass | FACT (process) | Governed by AGENTS.md and the lane workflow (MC-4187 to MC-4189), not by the spec |
| SR-05 | SPEC:29-31 | Section 1.2 end-to-end story | APPROVED in part; CONFLICT in part | Same-chat access: MC-12898 (k), design owed. Approving two of three items: MC-12898 (j) "plan-scoped batch approval for an enumerated previewed selection". Later recall without document contents or renewed grant: MC-12701 "Only the file text itself is excluded from other chats' recall", MC-12540 grants never reactivated. **PDF transfer: CONFLICT** with MC-8007 "Real-folder tools are text only ... (binary files are listed with their size but not read or written)" until the D3 wave (QA-5) |
| SR-06 | SPEC:35-42 | Six separate concepts | APPROVED | Assistant: MC-12550 "open-JSON records `{v:1,id,presetId,name?,memory?}`". Folder grant: MC-12540 "folder grants are a separate native authority with per-run capability handles"; durations "Once, Session and Remember-for-this-assistant". Quick Chat presentation: #2198 ruling, recorded as MC-12895 item 1 |
| SR-07 | SPEC:44 | Keep stack; one owner, one request path, one save loop | UNRATIFIED, design default | Repository fact; preserves scope |
| SR-08 | SPEC:45 | Workspace-free chat may use explicitly granted folders; a folder imports no AGENTS.md, skills, hooks, MCP, settings | APPROVED (grants); design default (import exclusion) | MC-12540 "An explicitly user-granted folder gives an assistant file tools". Import exclusion consistent with MC-7213 and MC-3376 (AUD-098); MCP for granted-folder chats is CAND-12, left to separate review (PROP 5) |
| SR-09 | SPEC:46 | Bound conversation does not inherit personal folder grants | APPROVED (paraphrase only) | LA:343 "Q4 reject overlap, no personal grants inside bound workspace"; MC-12540 "Overlap is rejected on both binding paths". No MC states the no-inheritance half (verbatim missing, MC-12899 item 1). Memory crossing into or out of a workspace is a separate ruling, MC-12897 item 2 |
| SR-10 | SPEC:47 | Utility persona-free; temporary folder only in an enabled workspace-free task; no Hybrid grants or memory | APPROVED (inclusion, paraphrase only); design default (details) | LA:345 "Q8 Utility temporary access = INCLUDE (NOT rec; Utility slice after D2 ...)"; D1 R(6) "Utility temporary access later (`utility-task` reserved)". No verbatim MC (MC-12899 item 1). Related: MC-12840 gives workspace-free Utility the pure tools |
| SR-11 | SPEC:48 | RP and Iris gain no access; selection, memory, prompts, imports, shortcuts, tool output never grant authority | UNRATIFIED, design default | Consistent with MC-12540 "the page never supplies a path as proof" and MC-11770 (no model judge). Preserves scope (AUD-101) |
| SR-12 | SPEC:49 | Existing approval, protected-path, deny, audit rules; native enforces root and operation at execution | APPROVED | MC-12540 "Rust checks root and right at execution"; existing MC-8002, MC-8008(4), MC-8863 |
| SR-13 | SPEC:50 | BYOK; disclose receiving model; no silent fallback, no background network services, no new cloud dependencies | Mixed | "No new cloud dependencies": **SUPERSEDED in part** by MC-12745 ("v1 search uses the Brave Search API and/or the user's own SearXNG") under per-assistant opt-in MC-12743. "No silent provider fallback": **CONFLICT in reading** with MC-123 ("Main first, then list") and MC-12840 ("fallback models of another format run tool-free"); this reconciliation reads the spec as forbidding only a *new* hidden fallback, so MC-123 stands and no question is raised. "No background network services": UNRATIFIED; it is not a hard constraint (corrects SR:146, AUD-017). Disclosure of the receiving model: design default |

### Section 3 (source map)

| Row | Spec | Class | Note |
|---|---|---|---|
| SR-14 | SPEC:56-67 | FACT | Drift recorded in RECON section 4. Two rows changed since: `advertisedFor.ts` "A workspace-free run currently offers no folder tools" still holds on main for folder tools, but pure tools (MC-12840, MC-12841) and web tools (MC-12744) will be offered in grant-free chats; `conversationModel.ts` now carries `readFileContextMark` and a new `memoryEligibility.ts` exists (PR #2200, MC-12810) |

### Section 4 (A, Persistent Assistant)

| Row | Spec | Statement | Class | Authority and quote |
|---|---|---|---|---|
| SR-15 | SPEC:73 | Stable assistant id, preset link, optional name and memory flag; id on the conversation; default distinct from last preset | APPROVED | MC-12550 "A conversation record carries an optional `assistantId` extra, written once with the record and only for Hybrid"; default id `defaultUtilityAssistantId`; MC-12554 "the assistant's current `presetId` replaces the Utility screen's preset choice" |
| SR-16 | SPEC:75 | Rename and model change keep identity; duplicate gets a fresh id with no grants or memories; never infer ownership | APPROVED (A1 plan and rulings) | MC-12550..MC-12558 (A1); MC-12540 Remember "never reactivated by restore, import or id collision"; MC-12821 (session ruling) removes duplicate ids |
| SR-17 | SPEC:77 | Home actions; opt-in startup resume; never auto-send, rebind, replay | UNRATIFIED, design default | No ruling (AUD-103). MC-12820: chips, picker and default buttons are a later slice. "Never auto-send ... on launch" adds no restriction to current behaviour; A3's own Gate 1 settles the resume UX |
| SR-18 | SPEC:81 | Existing chats unbound; identity locks after first turn; missing preset needs repair; deletion cascade; orphans never re-resolve | APPROVED | MC-12552 "Existing chats stay unbound: no silent ingestion"; MC-12550 "written once with the record"; MC-12554 "A missing preset refuses the send as `preset-gone` until the assistant is repointed"; MC-12553 delete band 200 for B1, 100 for grants; MC-12555 "a failing delete step stops the delete"; MC-12822 raw history kept; MC-12821 orphan by exact id (session ruling) |

### Section 5 (B, Hybrid LTM)

| Row | Spec | Statement | Class | Authority and quote |
|---|---|---|---|---|
| SR-19 | SPEC:87 | Per-assistant cross-conversation recall; Korean and English keyword retrieval; ChroMemory pure parts behind an adapter; no RP lore | APPROVED (direction); design default (adapter) | MC-12897 item 4 (MC-7881 superseded); MC-12553 "B1 (assistant memory) uses its own new top-level database field"; MC-12550 reserves `memory?`. Keyword-first mirrors MC-2589 (ChroMemory) by analogy |
| SR-20a | SPEC:89 | Same profile and assistant; exclude other modes, unbound, other assistants, unsaved, interrupted, tool traces, credentials, internal instructions; assistant assertions attributed | APPROVED (paraphrase plus implemented plan) | LA:345 Q6 requirements ("exclude tool calls/results/file contents/file-derived summaries/metadata", "keep workspace isolation and assistant scope"); MC-12810 implemented classes (`interrupted`, `pre-assistant` attributed) |
| SR-20b | SPEC:89 | "Exclude ... workspace chats" | SUPERSEDED | MC-12897 item 2: project-local recall by default; personal context entering and anything leaving under explicit user control |
| SR-20c | SPEC:89 | "Only user-confirmed information qualifies as a durable personal fact" | SUPERSEDED | MC-12897 item 3: approval only for post-file extraction (MC-12701 "Ask B2: YES, with user approval and the source shown"); otherwise MC-902 item 3 "other LTM engine does not mandate review but still allows user to review the memory" (MCX:19224) |
| SR-21a | SPEC:91 | Mark an exchange as file-related before storing | APPROVED (modified) | MC-12701 "A turn stores a turn-level `fileCtx` note, `'task'` or `'ctx'`"; MC-12780 "Only on replies" |
| SR-21b | SPEC:91 | Exclude the entire exchange, including answers that quote files | SUPERSEDED for user turns; APPROVED for assistant turns | MC-12701 "Later raw messages after a file task may be searched in other chats' recall ... Only the file text itself is excluded"; assistant replies at or after the boundary never sources (LA:345 "assistant messages after watermark ineligible by default"; MR P5, implemented MC-12810) |
| SR-21c | SPEC:91 | Exclude the remainder of the conversation until a new clean chat | SUPERSEDED for user turns; kept for assistant turns | As SR-21b; MR R-c; AS decision 7 kept for assistant turns by MR O2(3) |
| SR-21d | SPEC:91 | Preserve status across restart and compaction | APPROVED (paraphrase) | LA:345 "compaction preserves provenance, summaries not memory sources" |
| SR-21e | SPEC:91 | Uncertain provenance: omit | APPROVED in part; OPEN in part | Unknown mark values fail closed (MR P8, implemented); LA:345 "ambiguous candidates omitted or need confirm". **Legacy unmarked history: OPEN (CAND-07, QA-2)** |
| SR-21f | SPEC:91 | Manual notes need deliberate entry | APPROVED (paraphrase) | LA:345 "explicit user-approved memory still allowed incl. workspace chats" |
| SR-21g | SPEC:91 | "Do not send personal LTM in a tool-enabled request by default" | SUPERSEDED | Narrowed by MC-12842 ("applies to tools that read or send data ... a request whose only tools are pure and local keeps LTM recall") and removed by MC-12897 item 1 (same day; that it supersedes MC-12842 is the reading recorded in MC-12897 item 1 itself) ("allow eligible personal LTM in tool-capable requests"). Eligibility of sources is unchanged by tool advertisement. Inside a workspace chat, personal LTM still enters only under the explicit control of MC-12897 item 2 |
| SR-21h | SPEC:91 | Explain that history can still contain file text | UNRATIFIED, design default | UI copy (ui-copy rules apply) |
| SR-22 | SPEC:93 | Note create, correct, inspect, delete, suppress, disable, clear; origin, source, recall reason; invalidation; no stale recreation | UNRATIFIED, design default | Consistent with MC-902 item 3 (review available) and MC-2601 by analogy; preserves scope |
| SR-23 | SPEC:97 | Prompt order; labelled, escaped block; memory out of compaction, extraction and tool authorization; size recompute; drop recall first; fallback to base send; empty memory unchanged | UNRATIFIED, design default (safety) | Keeping memory out of tool authorization is consistent with MC-11770 and MC-12540; it matters more now that MC-12897 item 1 admits memory into tool-capable requests (PROP 3: "Personal preferences may guide a plan but cannot constitute consent") |
| SR-24 | SPEC:99 | 8 items, 1,024 tokens, 384 per item; deterministic order | APPROVED (cap and fusion); design default (token budgets) | MC-12895 item 2 (lane-A-relayed paraphrase): "keep cap 8 limit visible; fuse context; no up-front dialog", closing MC-12571's open items. The 1,024 and 384 token budgets have no ruling and stay B1b design defaults |
| SR-25 | SPEC:103 | B2 opt-in extraction; reviewable candidates; configured model; no tools; embeddings with disclosure; no backfill | APPROVED in part; UNRATIFIED in part | Post-file extraction: MC-12701 Ask B2 and MC-12897 item 3 (approval mandatory there only). Opt-in, configured model, keyword fallback, no automatic backfill: design defaults mirroring MC-2589, MC-2601, MC-2814. B2 timing: OPEN (MQ section 9 item 6, B1 wave) |

### Section 6 (C, Quick Chat)

| Row | Spec | Statement | Class | Authority and quote |
|---|---|---|---|---|
| SR-26 | SPEC:107 | Global shortcut while running; Ctrl+Alt+Space opt-in default; main WebView compact first; bounds, DPI, conflict reporting, unregister | SUPERSEDED (chord); APPROVED (route, opt-in); design default (rest) | #2198 ruling, MC-12895 item 1: "Rust route with no capability change for the plugin; default chord Ctrl+Shift+Space, off by default and pre-filled (opt-in); pressing it only reveals the window in C1; dropping `minHeight` belongs to C2.". Recorded as MC-12895 item 1 |
| SR-27 | SPEC:109-112 | Compact UI contents; one run; approvals reveal full UI; no background consent on resume; tray and login separate; no Android or web hotkeys | Mixed (per part, below) | Approvals reveal full UI: UNRATIFIED, design default for C3 (MQ section 9 item 8 recommendation; #2198 lists the hand-off out of C1 scope), settled at C3's Gate 1. "No background consent": APPROVED for hidden runs by #2195 "never auto-approve" (MC-12894). Tray and launch at login: never decided; left to the separate review of PROP 5 candidates (CAND-13), which MC-12896 keeps unchanged; no question here. "Do not ... add Android/web hotkeys": no hotkeys still holds. Android Quick Chat: MC-12894 Q-Q1 rules "Android Quick Chat inline reply only into a live process ... This belongs to slice S3"; the home-screen widget form and any background reply without a live process are "Not decided" (MC-12894). So the spec's desktop-only reading is superseded for the inline-reply form only; #2198 keeps the Android idea out of C1. SPEC:111 is not a hard constraint (corrects SR:146) |

### Section 7 (D, file access)

| Row | Spec | Statement | Class | Authority and quote |
|---|---|---|---|---|
| SR-28 | SPEC:118 | Per-assistant access manager on desktop; picker, label, narrow, revoke, revoke all; indicator; no grant means tool-free and streamed | APPROVED; SUPERSEDED in part | MC-12540 "Rights are narrowed in place only"; "Desktop only (Windows 11)". "With no explicit grant ... ordinary Hybrid remains tool-free and streamed" is **superseded in part**: MC-12840 (pure tools on by default, "every ordinary grant-free chat in both modes stops streaming while tools are advertised") and MC-12744 (web tools when the assistant's switch is on) |
| SR-29 | SPEC:120 | Grant binding fields; backend resolution; run-scoped handles; no absolute path as consent | APPROVED | MC-12540 "Native mints a run-scoped handle per grant; Rust checks root and right at execution and the page never supplies a path as proof" |
| SR-30 | SPEC:122-129 | Rights table | APPROVED | MC-12540 "Rights are Discover, Read, Create, Modify, Move and Delete; Modify, Move and Delete each require Read". Create fails on an existing target, Modify keeps diff review, Delete separate: MC-12898 (j) |
| SR-31 | SPEC:131 | No Execute right; remembering never auto-approves a change; narrowest default; show effective rights | APPROVED as amended | No Execute: design default, consistent with PROP 4 (not ratified) and current scope. "Remembering a folder never means automatically approving a change": still true of Remember alone; MC-12898 (j) adds a **separate opt-in** scoped Create grant (no overwrite, finite cap); whether its creates skip the per-call card is open in the D1/D2 design (MC-12898, D1 R(9)). Narrowest default: D1 D-13 "Look, read" (design) |
| SR-32 | SPEC:135 | Once binds one operation or a frozen batch; expires on completion, refusal, cancel, invalidation, run end | SUPERSEDED | MC-12541 "Once covers looking and reading for the whole run, then the first approved change (the one approved batch from D3) ends it, whether or not that change succeeds"; MC-12898 (j) "Once unchanged" |
| SR-33 | SPEC:136 | Session ends on exit, profile switch, assistant removal, revoke; never survives restart | APPROVED (stricter) | MC-12544 "A window reload ends Session and Once grants and claims"; D1 D-20 |
| SR-34 | SPEC:137 | Remember opt-in, device-local, revalidated, never reactivated | APPROVED | MC-12540 "Remember is device-local, opt-in, revalidated on use ... and never reactivated by restore, import or id collision" |
| SR-35 | SPEC:139 | Root bans; overlap rejection with personal and project roots; native retention | APPROVED | MC-8008 item 4 "The picker refuses drive roots and the user profile folder with no override"; MC-8863 kept; MC-12540 "Overlap is rejected on both binding paths, across assistants and nested inside one assistant's folder"; LA:343 Q4 |
| SR-36 | SPEC:141 | Native recheck of identity, links, mounts, case; fail closed; never follow an alias into another root | APPROVED in part; design default | MC-12543 "Path text decides overlap; a file-identity match only adds refusals and never proves two folders different"; MC-12542 bounds the threat model. The rest is the D1-DESIGN section 6 design (AUD-105) |
| SR-37 | SPEC:145 | Attach folder and single-turn file-task mode; normal turns without tool schemas; request-access tool; router optional | DESIGN INSTRUCTION (transition); SUPERSEDED in part; design default | MC-12898 (k) "Design a per-turn authorized request boundary in D2, sized first". "Proposed baseline keeps normal turns free of tool schemas" is superseded by MC-12840 and MC-12744 for pure and web tools. Attach first: AS decision 8 recommendation, unratified design default |
| SR-38 | SPEC:147-152 | Six-step request flow; same-conversation boundary; streaming for tool turns; invalidation | DESIGN INSTRUCTION (step 4); UNRATIFIED (steps 1-3, 6 design defaults); needs ruling (step 5) | Step 4: MC-12898 (k), design owed; the workspace lock and MC-3374 hold until it is approved. Step 5 "Replace the workspace-only streaming assumption for authorized tool turns": MC-3412 "Non-streamed is fine" ("in this ticket") stands; MC-12744 and MC-12840 accept non-streamed tool replies; streamed tool rounds need a ruling (CAND-03, QA-4) |
| SR-39 | SPEC:154 | Grant, advertisement and per-operation approval are separate; a grant never bypasses the other two | APPROVED as amended | MC-12898 (j): a grant alone still approves nothing; the opt-in Create scope and the plan-scoped batch approval are the user's own approvals, not the grant's |
| SR-40 | SPEC:158 | Plan executor; immutable preview; deselection; approval bound to the final plan and file identities; any change invalidates; reject overwrites | APPROVED | MC-12898 (j) "plan-scoped batch approval for an enumerated previewed selection"; PROP 4 "Bind it to exact operations and both endpoints" (proposal text, consistent) |
| SR-41 | SPEC:160-167 | Entitlement table; Delete on the source for cross-root moves; copy fallback | UNRATIFIED, needs ruling (D3 wave) | CAND-15, FS section 5 item 6. MC-12898 (j) "deletion ... keep[s] separate approvals" bounds the answer (source removal needs its own approval) but does not pick the right (Delete versus Move) |
| SR-42 | SPEC:169 | Cross-volume staging, verify, no atomicity claim, journal, no replayed removal; Undo "cannot overwrite a subsequent edit"; defer recursive moves | CONFLICT (Undo); design default (rest) | MC-8008 item 2 "If any file changed after the model's write, nothing is undone yet: the conflicts are listed with 'restore anyway' (the current content is saved first, so nothing is lost)"; D1 D-10 "Workspace parity". Ruling needed in the D3 wave (QA-5) |
| SR-43 | SPEC:171 | Binary-safe copy; synthetic PDF; no bytes in prompts | CONFLICT | MC-8007 "text only like MC-3372". CAND-16; size cap FS decision 8 (QA-5) |
| SR-44 | SPEC:175-177 | D4 drive metadata scan | APPROVED (drive roots stay ungrantable); UNRATIFIED, needs ruling (rest) | MC-8008 item 4, MC-8863. D4 wave (CAND-19, FS section 5 items 10-12) |

### Sections 8 to 11

| Row | Spec | Statement | Class | Authority and quote |
|---|---|---|---|---|
| SR-45 | SPEC:181 | Approved Store2 owners; no authorization in portable data | APPROVED | MC-12550, MC-12553; MC-12540 grants in "a sibling `.folder-roots.grants.json`" |
| SR-46 | SPEC:185-189 | Backup table | APPROVED in part; design default | Full `.rtb` carries assistants: MC-12551 "the full `.rtb` carries them". Settings-only excludes them: MC-12551. Notes in settings-only `.rtb`: UNRATIFIED (MQ section 9 item 5, B1 wave). `.bin`: MC-12551 "The list is named in the leave-out warning before export starts ... declining writes no file"; notes leave-out wording falls under MC-774 in B1a. Device consent outside backups and cleared on restore: MC-12540, MC-12544. Journal device-local: design default (MC-8001 precedent) |
| SR-47 | SPEC:191 | Android loads in place; desktop gated; verify other desktops before advertising; no Android folder access | APPROVED (grants); CONFLICT (existing folder tools) | MC-350; MC-12540 "Desktop only (Windows 11)" for grants. The general "verify other desktops" line conflicts with MC-8009(11) for existing workspace folder tools, which stay as ruled; no question raised. Android SAF stays later (MC-11171) |
| SR-48 | SPEC:197-208 | Package table and sequencing | FACT (planning) | Marker settled before B1 and D2 (M1 merged, PR #2200). CMAP owns the live ticket map |
| SR-49 | SPEC:212-220 | Decision register | per row | Identity and deletion: APPROVED (MC-12550..12558). File context and LTM: SUPERSEDED (MC-12701, MC-12780, MC-12897 item 1). Workspace interaction: grants APPROVED (LA:343 Q4, MC-12540), memory MC-12897 item 2. Utility parity: APPROVED inclusion (LA:345 Q8). Permissions: Remember opt-in APPROVED (MC-12540), separate destructive approval APPROVED (MC-12898 (j)), "Once by default" design default (D1 D-18). Quick Chat: see SR-26. Cross-volume transfer: OPEN (QA-5). Discovery: OPEN (D4 wave, QA-8). B2 and platform reach: OPEN (B1 wave) |
| SR-50 | SPEC:224-244 | Acceptance IDs and evidence rules | see section 2 | Evidence rules match AGENTS.md "Gates and evidence" |
| SR-51 | SPEC:248 | Ready-to-use dispatch | FACT (process) | Superseded as a process instruction by the lane workflow (MC-4187) |

## 2. Acceptance IDs V01 to V13

Amendments below are written into `CAMPAIGN-MAP.md` section 3 (owner column unchanged unless stated).

| ID | Class | Amendment from this reconciliation |
|---|---|---|
| V01 | APPROVED basis (A1) | None. "No copied grants" proven at D1-2; "crossed memories" at B1a |
| V02 | APPROVED basis | None |
| V03 | AMENDED by MC-12897 item 2 | "Canary facts stay out of ... workspace" becomes: a workspace chat's canary is recalled only inside the same workspace; it stays out of workspace-free recall and other workspaces unless the user enables crossing; a personal canary stays out of workspace chats unless the user enables entry. Other exclusions unchanged. Not testable until stub M1-W and a workspace reply-mark producer exist |
| V04 | AMENDED by MC-12897 item 1 | Add: with LTM enabled and tools advertised (pure, web or file), eligible memory is present in the request; the empty-memory golden stays byte-identical. MQ section 6's contract "tool-enabled request carries no block" is reversed. Cap 8 and context fusion are settled (MC-12895 item 2); add a row that the 8-item limit is visible to the user ("keep cap 8 limit visible") |
| V05 | AMENDED by #2198 (MC-12895 item 1) | Default chord Ctrl+Shift+Space, off by default and pre-filled |
| V06 | AMENDED by MC-12898 (j) | Add: under the opt-in Create scope a create refuses an existing target and the scope stops at its cap; Modify still shows the diff card; Delete still asks separately; Once unchanged. Conditional on the D1/D2 design (MC-12898 leaves it open): whether a scoped create shows the R(9) card, and whether the call after the cap is refused or asks; the test asserts the designed outcome |
| V07 | AMENDED by MC-12840, MC-12898 (k) | "Begin streamed chat without tools" needs the device-local built-in tools switch off or a format with tools off (MC-12840), else grant-free turns are non-streamed. The same-conversation boundary is a design instruction (MC-12898 (k)); the workspace lock and MC-3374 hold until that design is approved; "return to streaming" for tool turns waits on QA-4 |
| V08 | APPROVED basis | None (invalidation per MC-12544) |
| V09 | AMENDED by MC-12898 (j); CONFLICT pending | Add the plan-scoped batch approval binding. "Two-volume PDF transfer" and "Undo conflict" expectations wait on the D3 wave (MC-8007, MC-8008 item 2; QA-5) |
| V10 | UNRATIFIED (D4 wave) | None |
| V11 | AMENDED by MC-12701, MC-12780, MC-12897 item 2 | Rewritten target: a marker that appears only in a test document and in an assistant reply that read it is absent from other chats' recall, from indices built for other chats, from automatic notes and from extraction (assistant turns at or after the boundary are never extraction sources; the B2 approval with the source shown applies to post-boundary user text only, MR B2-2/B2-3); it stays visible in its own conversation's history; a summary is never a source. User-typed text after the file task remains eligible (MC-12701 B1; a user retyping the marker is the accepted T15/T17 residual). For a workspace chat, the same holds inside the project (MC-12897 item 2), which needs the mark producer to cover workspace runs (ticket stub M1-W) |
| V12 | APPROVED basis | Add MC-12840's streaming change (grant-free chats with tools advertised are non-streamed) to the regression list |
| V13 | APPROVED basis | Still unowned (CMAP); file after D1-5 and D2-3 (lane A) |

## 3. Proposal section 6 verification scenarios (acceptance rows)

Added to `CAMPAIGN-MAP.md` as section 3a. PROP is not an MC; the rows test the approved rulings it names.

| Row | Scenario (PROP 6) | Owner stage | Acceptance test | Rulings exercised |
|---|---|---|---|---|
| P6-1 | Governance dry run: permitted create, unauthorized overwrite, new background caller, optional extra warning | Governance docs PR of the govrev session (MC-12896 scope limits) | A dry-run table in the governance PR classifying the four cases under PROP 2.2 classes, with which may block and why; checked by a doc-verifier | MC-12896 (proposal section 2 adopted) |
| P6-2 | Memory continuity: Korean preference, file task, second preference; recall across chats; document marker excluded from recall, embedding inputs and extracted notes; manual search checked separately | B1b (recall), D2-1 (reply marks), B2a (extraction), B2b (embedding inputs); manual search has no owner (no feature; PROP 3 row 1) | Vitest canary over a synthetic Korean and English history: both preferences recalled in a new chat; marker absent from `retrievalSources`, the index, embedding input and extraction candidates; PC row B1-R1 variant with a mock provider | MC-12701, MC-12780, MC-12897 item 1 |
| P6-3 | Preference-aware task: remembered preference reaches the file-task request; permissions unchanged; outbound tool arguments inspected | B1b with D2-1 | Request capture with a scripted mock provider: the memory block is present in the tool-capable request; the advertised keys, the grant set and every gate decision are identical with and without the memory block, including for a scripted tool call naming a path that only the memory mentions (refused the same way) | MC-12897 item 1, MC-12540, SPEC:97 (memory out of authorization) |
| P6-4 | Approval scope: 100 synthetic files previewed, two deselected, one destination changed after approval, access revoked mid-run | D3-3 (plans), D2-2 (invalidation), D1-3 (gate) | Native plus TS test: the two deselected and the changed item never execute; items after revoke never start; the report lists committed items exactly; Undo availability matches MC-12541 (Once changes not undoable) | MC-12898 (j), MC-12541, MC-12544 |
| P6-5 | Persistence and regression: restart, deletion, legacy records, restore, stale async jobs; no restored runtime grants; RP, Utility, Android unchanged | A2/A3, B1a, D1-2 (V02 split); V12 every stage | V02 and V12 rows per stage, with mock, native and real-model evidence kept separate (proposal section 6); legacy-record rows wait on QA-2 | MC-12540, MC-12544, MC-350 |

## 4. Amendments made to the sizing documents

Each document gets inline tags and a dated addendum at its end (so existing line citations stay valid); no text was deleted.

| Document | Item | New status |
|---|---|---|
| ASSIST-SIZING | Decision 5 (watermark plus taint) | SUPERSEDED by MC-12701 Ask A and MC-12780 |
| ASSIST-SIZING | Decision 6 (workspace chats tainted from turn 0) | SUPERSEDED by MC-12897 item 2 |
| ASSIST-SIZING | Decision 7 (tainted stays tainted) | Kept for assistant turns (MR O2(3)); superseded for user turns (MC-12701 B1) |
| ASSIST-SIZING | Decisions 8, 9, 14 | Design defaults; 9 is now the D2 design owed by MC-12898 (k) |
| ASSIST-SIZING | Decision 10 | Needs ruling (QA-4) |
| ASSIST-SIZING | 3.6 D2-1 "calls M1 setter" | Stale (MR line 224); D2-1 writes reply marks (MC-12780) |
| MEMQC-SIZING | Section 3 tool-enabled detection | Detection still feeds budget recompute; it no longer gates memory (MC-12897 item 1) |
| MEMQC-SIZING | Section 4 items 1, 2, 5 | Item 1 replaced by the turn-level note (MC-12701 A, MC-12780); item 2 latch superseded for user turns (MC-12701 B1); item 5 matches LA:345 "summaries not memory sources" |
| MEMQC-SIZING | Section 4 item 3, section 9 item 2 (legacy default) | OPEN (CAND-07, QA-2) |
| MEMQC-SIZING | Section 6 contract "tool-enabled request carries no block" | REVERSED by MC-12897 item 1 |
| MEMQC-SIZING | Section 6 canary "workspace" | AMENDED by MC-12897 item 2 (project-local) |
| MEMQC-SIZING | Section 9 item 7 | Settled by #2198 (MC-12895 item 1) (Ctrl+Shift+Space, opt-in, off) |
| M1-RESIZE | Line 7 and R10 "W1 ... unasked assumption" | SUPERSEDED by MC-12897 item 2; code change is ticket stub M1-W (section 6) |
| M1-RESIZE | B1-2 "SPEC:91 ... stays" | SUPERSEDED by MC-12842 then MC-12897 item 1 |
| M1-RESIZE | L1 (accepted residual 3, line 85) | OPEN (CAND-07). Not the same L1 as CMAP section 4's "L1 (MC-12702)", which is the D1-0 shell/spawn L1 (#2174) and is correctly cited (MC-12899 item 3) |
| M1-RESIZE | R-c | Extended: SPEC:89 "workspace chats" superseded by MC-12897 item 2 |
| CAMPAIGN-MAP | Header, sections 1, 3, 3a, 4 | Pointer to this file; V-ID amendments; P6 rows; M1-W stub; wave updates; the two different L1 labels disambiguated |

## 5. D1 grant-design contract points (for the grant-design session)

Short list; each is a contract point the D1-1a/D1-2/D1-3 plans must restate. D1-DESIGN itself is not edited here.

1. **Create right, opt-in scope (MC-12898 (j)).** A new consent object, separate from the grant: opt-in per grant (or per run, a design choice), Create only, create-new semantics that refuse an existing target (native `rename_noreplace`/create-new paths already exist in `write.rs`), and a finite operation cap (what happens at the cap, refusal or the per-call card, is a design point). D1 R(9) ("every mutation still shows the allow-once/deny card") must be reconciled with this scope in the D1/D2 design (MC-12898: "Open, to settle in the D1/D2 designs"); this reconciliation's recommendation (not a ruling) is to waive the card for Create under the opt-in scope only. Undo of these creates follows MC-12541 (needs a live grant). Open design points: the cap value and unit (per run, per grant), whether the scope may be Remembered, and its audit row.
2. **Once (MC-12541, unchanged).** D-03 and D-24 stand. Design reading (not recorded): a scope-approved create counts as MC-12541's "first approved change", so under a Once grant it ends Once at the first create; so an opt-in Create scope is meaningful only for Session and Remember grants unless the creates come as one plan-scoped batch.
3. **Plan-scoped batch (MC-12898 (j)).** A distinct authorization bound to an enumerated, previewed selection (operation, both endpoints, file identity per item), approved once; each item rechecked at execution; a changed argument, target replacement, revoke or profile change invalidates the affected items (PROP 4). Under Once, the approved batch is "the one approved batch" of MC-12541. D1 has no batch producer today (D1-DESIGN "Once budget rule (D-03)" item 7: "D1 has no batch producer ... no `folder_cap_freeze` in D1"); a native freeze or equivalent is owed by D3-2/D3-3, and D1 must leave room for it.
4. **Remember and the per-mutation card (CAND-14).** Remember alone approves nothing (SR-31). Modify keeps the diff card (MC-12898 (j)). Delete keeps a separate approval. Move and rename have no new ruling: outside a batch they keep today's per-call card (preserves current scope).
5. **External transfer (MC-12898 (j)).** Read here as data leaving the granted roots or the device (network send, another app or assistant); a copy between two granted roots is a D3 plan item, not an external transfer. Confirm in QA-3 before the D2-2 plan freezes.
6. **Memory is not consent.** With MC-12897 item 1 memory reaches tool-capable requests; the gate must not read the memory block, and tool arguments derived from memory carry no authority (SPEC:97, PROP 3).
7. **Workspace real-folder writes (MC-7191).** The opt-in Create scope is read as covering D1 grants only. MC-12898: "Current behaviour (every real-folder write asks, once or deny, with a diff) stays until a ticket is approved and built", so workspace real-folder writes keep the per-call card; extending the scope to them would be a new ticket and its own question.
8. **Same-chat boundary (MC-12898 (k)).** Sized first, no code before approval; the workspace lock and MC-3374 stay until the design is approved, and MC-9281 requires the advertised tool set and the gate to change in one step.

## 6. Ticket stub: M1-W, workspace-scoped memory eligibility (MC-12897 item 2)

Not filed; lane A files it. Small follow-up code change to the M1 classifier, not done here.

- **Change.** `memoryEligibility.ts` precedence step 1 today excludes every turn when `record.workspaceId !== null` (MR "Precedence" item 1; m21). MC-12897 item 2 records that "a small change plus its tests is owed". Replace the all-workspace exclusion with a scope predicate: a source conversation is eligible for a query whose scope equals its own `workspaceId` (null for personal), and across scopes only when the explicit user control of MC-12897 item 2 allows it (personal into workspace, workspace out to personal or another workspace). Role, boundary and unknown-mark rules unchanged.
- **Prerequisites.** (a) The reply-mark producer must cover workspace runs before workspace chats feed recall; today no writer exists anywhere (M1 is read-only; D2-1 owns writes for workspace-free runs), and workspace runs read files routinely. (b) Legacy workspace chats are all unmarked: their treatment is the open CAND-07 (QA-2). Once the producer ships, a new clean workspace chat and a legacy one look the same to the classifier (both `absent`), so either all workspace chats stay out of automatic recall until QA-2 is answered (the default here, holding the ingestion path as MC-12701's file-text exclusion requires), or the stub adds a record-level marker (for example the build or date from which marks were written) to tell them apart; that choice is a Gate 1 item of the stub. (c) The control surface for crossing (per assistant, per workspace) is a design default for B1c.
- **Size and tier (INFERRED).** Classifier and tests: about 30 to 60 LOC plus tests; Tier 2 critical contract (read side, `opus-reviewer`) because it changes which turns are sources. Owner after B1b's query-scope parameter exists; V03 and V11 rows.

## 7. Records gaps (for lane A; no question needed)

- R-1 to R-3 of the first draft are closed on main: the dangling MC-12700 pointer and the missing Q1-Q8 verbatim text (MC-12899 item 1), the issue-text rulings (MC-12892 to MC-12895), and the two "L1" labels (MC-12899 item 3).
- R-4: SUBAGENTS-RESEARCH line 146 labels SPEC:50 and SPEC:111 a hard constraint; both are proposal text (SR-13, SR-27). Not edited here (that document is outside this ticket's amendment list); later briefs cite this file instead. Closed 2026-12-18 (rec1218): SUBAGENTS-RESEARCH line 146 now calls them proposals.

## Appendix A. Minimal questions for the maintainer (for lane A's waves; not asked here)

Each question is one decision; related sub-choices are grouped inside it. "Preserves current scope" names the option that changes today's behaviour least. Numbers are stable (tags in other files cite them); withdrawn numbers say so.

**QA-1. Withdrawn as a question; a confirm-only note.** MC-12897 item 1 already records the reading that the ruling also lifts MC-12842's data-tool exclusion ("that link is not stated in the answer"). This reconciliation applies that reading (V04, P6-3, SR-21g). Lane A may confirm it in passing; no separate decision is needed, since no Hybrid LTM exists today and the relayed wording ("removes the spec's blanket omission") covers every tool-capable request.

**QA-2. Legacy unmarked chats (CAND-07, MC-12897 item 5), now including workspace chats.** *[Answered 2026-12-18 by MC-13231 (charter D2): "When Hybrid memory is first enabled, ask whether eligible older chats without file-context markers may be used"; until the user chooses inclusion these chats are not ingested; the choice is remembered; inclusion stays within the assistant, project and source boundaries. Whether "first enabled" is per assistant or once per profile was not asked (orchestrator disposition, not a ruling: a B1 design item, returned to the maintainer if it is a product choice)]*
- Existing behaviour: no recall exists; every chat saved before the mark writer ships is unmarked. Before MC-12897 item 2 workspace chats were excluded wholesale, so the question covered only workspace-free chats (where no file tools existed, `advertisedFor.ts`); project-local recall makes every legacy workspace chat a candidate, and those often contain replies quoting files.
- (a) L1 as planned: unmarked chats count as clean. Consequence: legacy workspace replies that quoted files become recallable inside their project, against MC-12701's file-text exclusion.
- (b) All unmarked chats are ineligible for automatic recall. Consequence: no history from before the mark writer feeds recall; manual notes unaffected.
- (b2) Variant of (b): only unmarked chats with tool-capable history (MQ: "tool-capable history"; reading every workspace chat as tool-capable is this reconciliation's gloss, for the stage's Gate 1 to confirm) are ineligible; others are clean (MQ section 9 item 2 recommendation). Consequence: older project chats feed no recall; workspace-free history does.
- (c) Ask once per assistant or workspace at first enablement. Consequence: one extra prompt per assistant or workspace; the user decides what their own history means.
- Preserves current scope: (b); (b2) and (c) widen less than (a).

**QA-3. Meaning of "external transfer" in MC-12898 (j).** (confirm a reading)
- Existing behaviour: no cross-root copy exists; network tools ask per site (MC-12742).
- (a) Data leaving the granted roots or the device (network send, another app or assistant) keeps its own approval; a copy between two granted roots is a plan item covered by the plan-scoped batch (this reconciliation's reading).
- (b) Any copy out of a root, including into another granted root, needs its own approval besides the batch.
- Preserves current scope: (b); (a) is what a single batch approval for the section 1.2 story needs.

**QA-4. Streaming for tool turns (CAND-03; MC-3412; spec D2 step 5).** Needed before D2-3.
- Existing behaviour: every tool-advertising run is non-streamed (MC-3412 "in this ticket"; MC-12744, MC-12840 and MC-12891 accepted it for web, pure and read-only built-in tools). The premise "tool loops exist only on the non-streamed path" is outdated for OpenAI-compatible, Google and Responses and still true for Anthropic (AUD 10.3). MC-12898 (k) asks for the boundary design but does not answer streaming.
- (a) Keep non-streamed for any turn with tools advertised. Consequence: with built-in tools on by default (MC-12840), most ordinary chats stay non-streamed.
- (b) Stream tool turns on formats proven by PC rows, non-streamed elsewhere (AS decision 10 recommendation).
- (c) Stream all formats. Consequence: Anthropic needs new request code.
- Preserves current scope: (a).

**QA-5. D3 wave, asked at D3-0 (already open in CMAP section 4).** Four separate decisions:
- **QA-5a. Source removal right for a cross-root move (CAND-15).** Existing behaviour: no cross-root move. Options: (a) Delete on the source root; (b) Move on both roots. MC-12898 (j) already requires a separate approval for deletion either way. Preserves current scope: (a) (the stricter right).
- **QA-5b. Binary-safe copy (CAND-16).** Existing behaviour: real-folder tools are text only (MC-8007). Options: (a) keep text only (the section 1.2 PDF story fails); (b) binary-safe copy without reading bytes into prompts. Preserves current scope: (a).
- **QA-5c. Copy size cap (FS decision 8), asked only if QA-5b is (b).** Existing behaviour: 5 MiB native cap. Options: (a) keep 5 MiB (the PDF fixture may not fit); (b) a separate larger cap for copies. Preserves current scope: (a).
- **QA-5d. Undo over a later edit (SR-42).** Existing behaviour: MC-8008 item 2 lists conflicts with "restore anyway" after saving the current content. Options: (a) keep "restore anyway"; (b) the spec's refusal. Preserves current scope: (a). (Whether D3 ships copy first is a staging choice for lane A, not a product decision.)

**QA-6. B1 wave remainder.** Cap and fusion are closed (MC-12895 item 2). Existing behaviour for all three: no Hybrid recall or notes exist today, so every option widens current scope; the narrowest is named. Each is asked at the named stage's Gate 1.
- **QA-6a. Notes in a settings-only `.rtb` (MQ 9 item 5; B1a).** (a) excluded, like assistants (MC-12551); (b) included. Narrowest: (a).
- **QA-6b. Platform reach of recall (MQ 9 item 3; B1c).** (a) desktop only; (b) wherever Hybrid runs, including Android (MQ recommendation). Consequence of (b): Android rows join V03 and V04. Narrowest: (a).
- **QA-6c. B2 timing (MQ 9 item 6).** (a) B2 after B1 ships and is measured; (b) B2 alongside B1. Narrowest: (a).

**QA-7. Withdrawn as a question; stated policy.** The rows marked "UNRATIFIED, design default" in section 1 (SR-02, SR-03, SR-07, SR-08 import exclusion, SR-11, SR-13 receiving-model disclosure, SR-17, SR-21h, SR-22, SR-23, SR-24 token budgets, SR-27 approval hand-off, SR-31 no Execute, SR-36 rest, SR-37 Attach first, SR-38 steps 1-3 and 6, SR-42 rest, SR-46 journal) are design choices in the sense of MC-12896 (proposal 2.1 adopted): each stage's Gate 1 owns them and may change them; a change that adds a user-visible restriction is asked (MC-8040). Tray and launch at login (CAND-13) stay with the separate review of proposal section 5.

**QA-8. D4 wave, asked at D4-0 (already open in CMAP section 4).** Consent model for drive discovery (aggregate first, names only with separate consent), the Windows API choice (technical, D4-0 decides) and a second volume for tests. Existing behaviour: no discovery; drive roots ungrantable (MC-8008 item 4, MC-8863). Preserves current scope: no discovery.
