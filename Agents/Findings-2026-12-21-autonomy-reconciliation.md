STATUS: COMPLETE (reading reconciliation; no source execution)

# Autonomy direction vs MC log and designs, reconciliation (2026-12-21)

## Summary

- Only a few rulings actually prohibit what the direction requires. NEEDS-AMENDMENT: MC-12922 (moves), MC-7191 (deletes, only if deletes are wanted), MC-14040 (system notification, only for a "notify" exception outcome). Everything else is compatible, a scope cut, or untagged-but-harmless.
- The most important finding is a DESIGN-CONFLICT, not an MC conflict: Agents/stages/2395/D0-DESIGN.md section 5b makes a person's live answer the only way an unattended Node run gets authority it does not already hold, and fixes the exception outcome to "wait, then deny at the minutes limit". There is no schedule-time authority source and no exception policy.
- MC-13207 already draws the exact distinction section 10 asks for (deterministic pre-authorization vs LLM judge). Reuse it; do not reopen.
- Several caller premises are refuted (see below).

Search scope: Agents/Decision-Index.md; Agents/Maintainer-Context.md (read each cited entry at its heading); every Agents/mc/*.md (27 files listed); Agents/stages/2395, 2377, 2374, hybrid-v2/BACKGROUND-DIRECTION.md, D1-DESIGN.md; Agents/Findings-2026-12-20-mc-scope-cut-audit-hybrid-v2.md; the charter; gh issue bodies #2411 #2412 #2414 #2428 #2436 #2346 #2426 #2433 #2372 #2415 #2322 #2323 #2374-2377. Grep over Agents/ (all subfolders) for the anchor IDs: 169 hits in 53 files; I opened the entries, not the hits. Not read: source code (toolAuthorize.ts etc., D0 line cites taken from D0-DESIGN.md, UNVERIFIED against source); hvvoiceui.md (0 hits for approv/unattended, treated not relevant); Hybrid-Voice-Proposal.md (only grep for approval terms).

## REFUTED PREMISES

1. "Agents/mc/schedui.md" does not exist (Glob of Agents/**/*schedui*: 0 files). MC-13674 is only in Maintainer-Context.md (heading at line 56029). It is about Run now / Done by you being out of #2318, and says nothing about approvals.
2. The direction names a reconciliation file Agents/Findings-2026-12-21-autonomy-reconciliation.md; it does not exist yet (only Findings-2026-12-21-2396-rtbaudible-device.md exists for that date).
3. MC-13895, MC-13230, MC-13332, MC-13674, MC-14045 and MC-14050..14055 are not approval rulings. MC-13895 (configurable limits) and MC-13230 (adjustable defaults) support Configurability First. MC-13332 is about where keys come from. MC-13674/14050..55 are Run now. MC-14045 is a toast rule. None prohibits anything the direction needs.
4. MC-13893 is not a prohibition: it was relaxed by MC-14080 row 10 (the tick is enough for every markup class). It is a per-apply user tick on a card, which is an Iris foreground concern.
5. d0design-P1 is not itself a prohibition of unattended authority. It says reads run without asking and saved grants, including "always for this workspace", apply to a scheduled Node run. So persistent user-granted workspace authority already reaches unattended runs. The gap is how that authority is established and what happens outside it (DESIGN-CONFLICT below).
6. MC-12894 "never auto-approve" is not a prohibition on persistent grants. Its Q-B2 scope is a hidden attended run on Android. It rejected "auto-deny on timeout" only for that case.
7. MC-12898 and MC-12920 are no longer binding on the modification and delete questions: MC-14080 rows 1 and 2 (2026-12-20) tag both scope cut ("saved always wanted for modification and creation", "deletes not excluded permanently"). The caller's brief lists them as anchors for #2411; #2411 is already the follow-up.

## FINDINGS

Legend: Kind as recorded. "untagged" = no Kind and pre-2026-12-20, so it keeps its force under MC-14060 item 1 until tagged; "default scope cut" = recorded 2026-12-20 or later with no Kind, which MC-14060 item 1 treats as a scope cut.

### Distinction the direction needs (already ruled)

MC-13207 (2026-12-18 untagged on the core; mutations and read-model parts tagged scope cut by MC-14070). Quote: "Pre-authorized deterministic permissions and an LLM-based automatic approval judge are separate concepts." Records reading in the same entry: the first "means a scope the user sets in advance and the code enforces mechanically"; this entry "approves evaluating the first and does not approve the second." Verdict COMPATIBLE. Its "Still stands" paragraph is a design constraint, not a conflict: D1 "Grants, claims and handles are never in the database, .rtb or .bin", so "a schedule record never carries a grant, handle or approval, and any unattended authorization is designed separately". A schedule-scoped authority must therefore live in device-local grant storage, with the schedule record holding at most a non-secret reference or capability flag.
MC-11770 (closes auto-approve judge, "No auto-approve ships"), MC-7980/7981/7982 (inert slot, judge may never widen), MC-12900 ("MC-11770 stays closed"): all about a model judge. COMPATIBLE; direction section 10 agrees, no reopening.

### Verdicts, per ruling

| ID | Original scope (one line) | Kind | Verdict |
|---|---|---|---|
| MC-13207 | Unattended access: tool-free first; scoped read authorization supported; deterministic vs judge | untagged core; mutations and "tool-free first" rows scope cut (MC-14070) | COMPATIBLE. Mutations were "a separate later evaluation": the direction is that evaluation request. Charter v1.2 lines 148, 163-164 already say the same ("Unattended mutations need a separate ruling") |
| MC-13202 / 13203 / 13204 | Genuine unattended scheduled execution is a requirement; options A/B are milestones; best-effort OS limits | product direction (MC-13202 row scope cut for "beyond tool-free" only) | COMPATIBLE. 13203 "A limitation of the current architecture should not automatically become a permanent product restriction" matches direction |
| MC-13281, MC-13541, MC-13705, MC-13149(1), MC-13141 | Tool-free E1 final for tool-free; tool-bearing unattended run "parks and notifies"; any MCP/tool refuses `needs-tools`; workspace conversations excluded; hidden fire waits | scope cut (kindtags rows); MC-13705 is an orchestrator record, not a ruling | SCOPE-CUT-ONLY. Deferred: tool-bearing and workspace unattended runs (#2322, #2323 open, parked). "Parks and notifies" is one exception outcome, not the rule. MC-13705 says "Reopen if the maintainer prefers the narrower reading." |
| MC-12894 Q-B2 | Hidden attended run: "needs you" notice, never auto-approve | ruling, untagged | COMPATIBLE. Prohibits approval by timeout, which the direction (section 7) also refuses |
| MC-13415/13416/13418 (#2277) | Hidden attended Hybrid run waits, no timeout, "never continues on its own" | ruling, untagged | COMPATIBLE, scope-limited to attended roleplay-open runs. Not a rule for scheduled runs (D0 P2 uses the run's minutes limit) |
| MC-12540 (D1) | Folder grants: Once/Session/Remember per assistant and folder, device-local, desktop only; widening = pick again | product ruling, untagged | COMPATIBLE as the standing-authority pattern (assistant-scoped, revalidated on use, invalidated by revocation). Gap, not conflict: "Desktop only (Windows 11); Android and web are unchanged", so no real-folder authority exists on Node. BACKGROUND-DIRECTION line 42: "D1 grants are desktop-only today" |
| MC-12541 | "Once" ends at the first approved change | product ruling | COMPATIBLE; Once is a per-reply authority, not a schedule one |
| MC-12898(j) | Opt-in scoped Create; plan-scoped batch approval; "Modification of an existing file keeps diff review. Deletion and external transfer keep their own separate approvals; folder consent does not confer them." | scope cut (MC-14080 row 1, #2411) | SCOPE-CUT-ONLY for modification. The "external transfer ... separate approvals" sentence stays in force and agrees with direction section 7 |
| MC-12920 | Batch plan "bound to exact operations and BOTH endpoints"; "remembering a root never approves a modification; deletion, external transfer and arbitrary execution keep their separate approvals"; "Personal preferences ... never constitute consent" | scope cut (MC-14080 row 2, deletes only; entry otherwise untagged) | SCOPE-CUT-ONLY for deletes. A plan enumerates items, so it cannot cover "files that arrive tomorrow": that is a scope of this mechanism, not a rule against standing authority. External transfer, arbitrary execution and "preferences never constitute consent" remain and are consistent with direction |
| MC-12922 | "Modifications, moves and deletes keep their cards or a bounded plan, and Remember never approves a modification." | untagged (not in MC-14070 or MC-14080 tables; pre-12-20) | NEEDS-AMENDMENT (moves; modification part is overtaken by MC-14080 row 1). Scenario A is moves. Proposed text: "Moves and modifications may run without a per-operation card when the grant carries the matching right and, for a schedule, the user set that right on the schedule's authority at set time; deletes, external transfer and execution keep their own approvals unless separately ruled." |
| MC-7191 | "Real-folder deletes never get "always" or "this reply"." Writes ask each time until undo (undo shipped, #2293) | untagged (pre-era, outside MC-14070 range) | NEEDS-AMENDMENT only if deletes must run unattended. Scenario A does not need deletes. Recommend no amendment now; ask only if the maintainer wants a delete class (see question 2). The first sentences (write prompts until undo) are overtaken by MC-12898 and #2411 |
| MC-12923 | Opt-in auto-create "Saved with Remember", 20 per reply, runnables always carded | product ruling (maintainer answers Q-A1, Q-A2) | COMPATIBLE and already standing create authority. "per reply" cap needs a definition for a scheduled run (UNVERIFIED how a scheduled run counts a reply) |
| MC-7194, MC-7195, MC-3415 | Approval audit log; stale saved grants listed; restore clears tool grants (stops if it cannot) | untagged | COMPATIBLE: auditability and revocation already exist. Restore clears grants, so a restore revokes unattended authority too (should be stated to the maintainer under scenario D) |
| MC-13208 | Subagents: "delegate authorized subtasks without requiring repeated user intervention"; no privilege expansion | product direction (MC-13208 row scope cut for S2 limits) | COMPATIBLE; direction section 8 restates it |
| MC-12893 Q-S2, MC-13140 | First sub-run: "The child gets no grants" (read-only, no card, switch off) | MC-12893 untagged; MC-13208 and MC-13140 rows scope cut | SCOPE-CUT-ONLY. Deferred: child with workspace reads, scoped write-capable children (direction section 8 keeps this future) |
| MC-3375 | Nested AI call and web search run without a prompt | untagged | COMPATIBLE |
| MC-13230, MC-13148, MC-14080 row 11, MC-14190, MC-14191 | Adjustable defaults; spend caps "fixed default, configurable"; Iris loop limits configurable, risky values behind one opt-in toggle | MC-13230 (a) product ruling (row 11); MC-14190/14191 product ruling | COMPATIBLE. Reuse "one toggle above default" as the template for optional autonomy defaulting to disabled. MC-13230(d) ("does not authorize new retry categories, repeated mutations or a standalone settings rewrite") limits that entry only |
| MC-13330, 13331, 13332, 13333, 13206, 13676 | Node: hidden until a runner exists; headless Chromium counts as a page; keys from enrolled page's saved settings; no new storage writers depending on #2235; "final goal is node getting their own always on agents" | MC-13332 product ruling (MC-14080 row 6); 13330/13331/13333/13206/13676 scope cut | COMPATIBLE. MC-13676 is direction section 5 in the maintainer's own words |
| MC-14210..14219, d0design-P2..P8 | D0: runner shape, claim, keys, supervisor, per-run "may use tools" | MC-14210 and P4 scope cut; others product ruling | COMPATIBLE, with the P1 design conflict below |
| d0design-P1 | NQ1/3/4: unattended Node run asks "exactly as an attended run does"; "Full answers, any page" including "always for this workspace" | product ruling | COMPATIBLE as a ruling (persistent grants apply). DESIGN-CONFLICT in the D0 design built on it, below |
| d0design-P2 | An approval waits until the run's own minutes limit (1-15); tool use is a per-run "may use tools" confirmed at set time | product ruling | COMPATIBLE as a capability flag; limits "pause" to a short wait. See D0 change list |
| d0design-P4 | No notification for a waiting approval; web push later | scope cut | SCOPE-CUT-ONLY. Web push is deferred and may be built without reversal |
| MC-14216 | Unattended Node runs use profile keys only; `${NAME}` references refused; #2414 narrows /api/env-secret where a runner is paired | product ruling | COMPATIBLE: keys are credentials, not authority. Practical limit: a Docker/env-key-only server cannot run unattended until a profile key is saved by a page (UNVERIFIED how common) |
| MC-13890 (Q17), MC-13892 (Q5) | Iris: "Runs started by a schedule or sub-task never advertise app-data write tools (only reads, if granted)"; "app-data writes never get "always", elevation, or the auto-approve slot; every apply is a user tap" | no Kind line; dated 2026-12-20, so default scope cut under MC-14060 item 1; lane A lists the Kind tags as owed before E3 (laneA-2026-12-20.md line 190) | COMPATIBLE for now. The direction does not require unattended edits to characters or settings (section 4 examples are files, notes, task records, reports). If the maintainer later wants unattended Iris app-data writes, both sentences above need a separate ruling. Also note option (b) "cards queued until the user returns" was in SIZING Q17 and not chosen |
| MC-13883, MC-13891 (Q2, Q3), MC-13896 | Iris on Hybrid engine: edits "propose-then-apply; creating or deleting a character also needs user approval"; per-assistant read scope grant "once/session/remembered" | untagged / owed | COMPATIBLE. Q2's remembered read grant is the pattern for unattended reads. Deferral: sessions/remembered durations and the asker are MC-14103 scope cut (#2375 UI-2) |
| MC-14040 | "No system notification (MC-13590 stays)" for failed/skipped/missed scheduled outcomes | product ruling | NEEDS-AMENDMENT, narrow: the direction lists "notify the user" as an exception outcome and scenario C reports to an absent user. Proposed text: "Scheduled-run outcomes show as an in-app toast plus the last-outcome line by default; a schedule whose exception policy is set to notify may post one system notification per outcome." Not urgent: no schedule has an exception policy yet |
| MC-14042 | Turning the Scheduled runs switch on confirms every time; off does not | product ruling | COMPATIBLE. It is the user setting authority once for a switch, not a per-run approval. Keep it |
| MC-14045, MC-14041, MC-14044, MC-14046, MC-14047 | Toast/status details of the #2393 switch UI | product ruling | COMPATIBLE |
| MC-13674, MC-14050..14055 | Run now and Done (by you) | MC-13674 scope cut; MC-14050..53,55 product ruling; MC-14054 mixed (Node/web part scope cut) | COMPATIBLE. Human recovery for missed slots, never a prerequisite. "Node and a plain browser have no Run now" is a scope cut |
| MC-13930..13937 (schedeng) | Notice at-least-once; only failed/skipped/missed reported; runner status | MC-13930..13936 untagged pre-fold; MC-13934 D8 scope cut | COMPATIBLE |
| MC-13895, MC-13190-series Iris limits | Card-flood limits configurable | scope cut for details only (MC-14070); "configurable" is the ruling | COMPATIBLE |

### DESIGN-CONFLICT: Agents/stages/2395/D0-DESIGN.md section 5b and its stage list

Quoted rows (section 5b table):
- "What is asked (P1): Exactly what an attended run asks: reads run without asking, and saved grants and allowances apply."
- "Where answers land (P1): ... `always`: `addToolGrant` ... into `consent/workspace-tool-grants.json` ... It is never part of a schedule record (MC-13207)."
- "Runner wait (P2): The runner polls every 2 s. A 404, an abort or the minutes cap gives `deny`."
- "Tools member (P2): Per run 'may use tools' ... It is a capability, not a grant (MC-13207)."
- "Who sees it ... L-h (P4): only open pages see a waiting approval."
- D0 line 20: "Absent people are not notified."

Effect: for every operation not already covered by a saved attended grant, an unattended tool run does nothing useful unless a person is on an open page within at most 15 minutes, then denies. Authority can be created only at the moment of the question or earlier by an attended session. There is no schedule-time authority, no future-input authority and no configurable exception outcome. This is "mandatory human intervention during otherwise authorized operations" for anything not pre-granted.

Changes needed (design, not decision):
1. Add an authority source consulted by authorizeToolCall before the asker for scheduled Node runs: device-local grant rows (server grants file, never the schedule record) keyed to assistant plus schedule id, created at set time on the set-time card or in a grant manager. The "may use tools" member should become an additive reference or ceiling.
2. Add an additive `onException` member to the schedule definition (deny, skip-and-continue, pause, notify). D0 already says the arm hash covers every member, so runs without the member keep their hashes (line 257), so the addition is backward compatible.
3. Keep the S3b asker as an optional escalation channel ("request additional authorization"), not the only path.
4. Revocation: D0 obligations C6/T3b-10/T3b-11 (revoke lost to a racing write; restoreGen re-check) already point the right way; scenario D needs a stated rule for a running task (question 4).
5. Nothing in S0..S4a changes. The gate stays closed until S3b (P5), so changes land at S3b sizing.

## BLAST RADIUS

Rulings with explicit prohibitive words that matter: 3 (MC-12922, MC-7191, MC-14040), of which 1 (MC-12922) is needed for scenario A. Count command: manual read of ~45 entries listed in the table; the search surfaced 53 files with the anchor IDs (Grep count, 169 occurrences). The audit/kindtags tables (about 187 tagged rows) were used to find scope cuts rather than re-read.
Designs affected: D0-DESIGN section 5b and stage S3b; parked #2322 and #2323; sizing of #2411.

## LOAD-BEARING RISKS

- Authority-record placement: MC-13207 "Still stands" plus D1 "never in .bin" means a schedule that travels in .bin/.rtb must not carry its own grants. Any design that stores authority in the schedule record needs the maintainer to amend that rule.
- Restore semantics (MC-3415): a restore clears tool grants, so unattended authority disappears after restore and the schedule will skip or ask. State this in the set-time copy; scenario D "future operations honor revocation" is satisfied by restore, but a user may read it as a surprise.
- Future files (scenario A): MC-12920's batch plan binds "exact operations and BOTH endpoints"; MC-12923 auto-create is capped per reply. Standing authority for future inputs needs a rights-and-folder scope, not a plan. That is new design; no existing mechanism covers move/modify for unseen files.
- Node has no real-folder grants (MC-12540 desktop only; Node/web answer `folder-unsupported`, UNVERIFIED in source). Scenario B's "dedicated server-side workspace" is not designed anywhere I found.
- Hidden approval waits: MC-13416 ("A paused hidden run waits until it is answered ... never continues on its own") and D0 P2 differ by run class; do not let a reviewer apply the former to scheduled runs.
- Kind-tag debt: MC-13890 Q17, MC-13892 Q5, MC-13891 Q2/Q3, MC-12922, MC-7191, MC-12893 are still untagged. A reviewer could cite them as binding against a later unattended-write ticket. Recommend tagging as part of the maintainer's answer.

## UNCERTAIN / UNVERIFIED

- Whether authorizeToolCall rechecks saved grants on every call (needed for revocation of a running task): taken from D0 text, not source-read.
- How a scheduled run counts a "reply" for MC-12923's per-reply create cap.
- Whether virtual workspaces are usable by file tools on Node pages.
- Hybrid-Voice-Proposal.md: only grepped; lines 276 and 356 treat scheduled/subagent output as silent and not implying consent, consistent with the direction.
- #2411 sizing state: issue body only; no stages/2411 files found (Glob not run beyond the issue body).

## (b) Product decisions still outstanding

1. What is the authority-grant object, called and located? Options: (a) assistant-scoped only: today's D1 Remember grants plus tool grants; every schedule of that assistant inherits. (b) schedule-scoped: a new device-local grant row keyed by schedule id (and workspace), created on the set-time card, revoked with the schedule. (c) both, with the schedule row only able to narrow the assistant's grant. Recommend (c): reuses the existing grants files and keeps MC-13207's rule (the schedule record holds only a reference and onException). Name is the maintainer's; "delegation" is a candidate that does not collide with grants/claims/handles.
2. Do destructive, external-transfer or execution classes need a separate opt-in class? Options: (a) each class opt-in separately, default off; (b) read/create/modify/move one "file operations" tier, delete, external transfer and execution each separate, default off; (c) none, rights as in D1. Recommend (b). It also settles whether MC-7191's delete sentence and MC-12920's external-transfer sentence stay.
3. Exception-policy default for an operation outside delegated authority. Options: (a) deny the operation, continue independent work, report once (today's effective behavior); (b) pause the task (needs durable pause, #2323); (c) ask and wait for an answer (today D0). Recommend (a) as default, with per-schedule choice among deny, skip, pause and notify; (b) after #2323.
4. How revocation reaches a running task? Options: (a) the next tool call is rechecked, the in-flight call finishes, live "this reply" allowances end; (b) abort the run at once; (c) applies from the next run only. Recommend (a); it matches MC-7195 ("revoke-all also ends live allowances") and scenario D.
5. May an exception "notify" outcome use a system notification (amend MC-14040)? Options: (a) yes, per-schedule setting default off; (b) in-app only until web push (d0design-P4). Recommend (a) once an exception policy exists; defer otherwise.
6. Should unattended runs ever apply Iris app-data writes? Options: keep MC-13890 Q17/MC-13892 Q5 as is; allow with queued cards (rejected option b of Q17 earlier). Recommend keep as is; not required by the direction.
7. What is a Node assistant's "dedicated server-side workspace" (virtual store workspace, a server-owned folder, or a granted folder)? Recommend sizing before S3b; otherwise scenario A on Node has no folder to organize.

## (c) In-flight and staged work: what each should be told

- #2414 (/api/env-secret narrowing): unaffected; credentials are not authority. Keep the D0 order (after S4a, before S3b). Note to maintainer: MC-14216 means Docker/env-key servers need a profile key saved by a page before unattended runs work.
- Guard session #2428/#2436: unaffected. The direction is about product behavior; these are device tooling rules and their own maintainer windows stay. No message needed.
- #2346 (Run now): unaffected; keep. Copy must not present Run now as required to finish an authorized run.
- #2426/#2433 (notice copy, toast test): unaffected. Note for #2426 only: a later "notify" exception outcome may add a system notification (MC-14040 amendment), so copy for outcomes should not hard-code "no system notification".
- #2372 (speak answers): unaffected (Hybrid-Voice-Proposal lines 276 and 356 already say scheduled/subagent output is silent by default and does not imply consent).
- Iris E3 (asker, plan Q3, #2374/#2375): continue as planned. MC-13890 Q17 and MC-13892 Q5 stand for foreground cards. The asker seam is attended; E1 has per-run `once` read grants only (MC-14102), and remembered read grants are deferred to #2375 UI-2 (MC-14103). Tell the session that a scheduled Iris run reading data will need those remembered grants, and keep the seam generic.
- #2322 and #2323 (parked): their premise is "an unattended tool run parks, notifies and waits" (MC-13541). Tell them that the first unattended tool-bearing design will begin with standing authority and an exception policy, and that pause is one outcome, not the default.
- #2411 (file modification always/this reply): sizing should state whether saved "always for modification" and move rights apply to scheduled runs and ask the class question (b2). MC-12922's moves sentence is the blocking text for scenario A; it needs the amendment above.
- D0 (#2395): S0 to S4a proceed. Add the section 5b changes to S3b sizing (authority source, onException member, optional asker) before S3b Gate 1; update the "never part of a schedule record" row to say a reference is allowed.
