# Hybrid Assistant v2 campaign map (tickets, dependencies, acceptance ownership)

Status date 2026-12-18 (refreshed by section 0a; charter v1.2 rulings and the state refresh in section 0c are newer). Tracker: #2150. Spec: `Agents/RisuTanium-Hybrid-Assistant-v2.md` (sections 9 to 11). Sources read for this map: the spec sections 9 and 10, `ASSIST-SIZING.md` 1.5/3.6/4/5, `FOLDERS-SIZING.md` 1.3/2.3/3.3/4/5, `MEMQC-SIZING.md` 5/7.6/8, `D1-DESIGN.md` section 13, `A1-PLAN.md`, the lane A handoff `Agents/Handoffs/laneA-2026-12-17.md` (section 3 and UPDATE block), folded entries MC-12700 to MC-12703, and `gh issue view` for #2167, #2168, #2174, #2177 and #2178 plus `gh pr view 2164` on 2026-12-18. Not re-read here: `RECON.md` in full, `C0-SPIKE.md`, `B1.0-BENCH.md`, `M1-PROVENANCE-EVAL.md` bodies (their results are taken from the handoff and the sizing docs; UNKNOWN where only those were read).

**Every default in the spec is a proposal, not an MC decision.** Only the maintainer rulings in the issue #2150 preamble, MC-12700 to MC-12703 and the D-01..D-29 answers recorded in `D1-DESIGN.md` are decided. Ticket stages below marked "not staged" have no issue or PR yet; their dependencies come from the sizing documents and may change at their own Gate 1. The "Owns" column for V-IDs is this map's assignment from the spec section 10 labels and the sizing documents' stage rows; it is INFERRED, not a ruling.

**Reconciliation (2026-12-18):** every spec section, default and V-ID is classified against the primary records in `SPEC-RECONCILIATION.md`, applying the 2026-12-18 rulings recorded by recfold3 (MC-12895 to MC-12899). Rows below tagged *[R ...]* were amended by it; its appendix A holds the remaining questions (QA-2 to QA-6 and QA-8; QA-1 and QA-7 withdrawn) for lane A's waves.

## 0a. Addendum 2026-12-18: lane A decisions and state refresh (rec1218)

*[Stale on ticket state: D1-1c (#2229), A3 (#2238), #2218 and #2235 are now CLOSED; see section 0c.]*

Sources: `gh pr list --state merged` and `gh pr list --state open` (read 2026-12-18; `origin/main` was `8b8335347` when reading began and `1d2886da5` after #2240), `gh issue view` for each issue named, folded entries MC-12920 to MC-12929 (batch grant), MC-12930 to MC-12936 (D2 boundary), MC-13000 and MC-13001 (W2-pre), `BATCH-GRANT-DESIGN.md` 4.1. The stage layering below is lane A's decision of 2026-12-18 as relayed to the records session; it matches MC-12927 (design choice, recorded in `BATCH-GRANT-DESIGN.md`), but this map did not receive the maintainer's wording and does not upgrade it to a maintainer ruling. Where this addendum disagrees with a table row below, this addendum is newer.

**Stage layering for batch approval and auto-create (MC-12927; amends the section 1 table and the section 2 graph):**

- **BG-1** (native ledger and allowance) runs after D1-1c and after D1-3's binding shape is fixed, and before D3-1. D1-1b owns the `auto` field on a grant (store and load only, honours nothing).
- **BG-2** (plan tool, preview, executor) is the plan tool and executor and **absorbs D3-3** (multi-item plans); D3-3 is no longer a separate stage.
- **BG-3** (opt-in and gate skip) is the opt-in control inside the D1-4 manager, so it comes after D1-4.
- **D3-1** (native `folder_copy`) adds a `copy` kind with `plan`/`item` from birth and needs BG-1 first. **D3-2** is TS only (through BG-2). D3-4 is unchanged; D3-0 adds single-copy plans and the delete confirmation.
- Planned order for the folder chain: D1-1c -> D1-2 -> D1-3 (binding shape) -> BG-1 -> D3-1; D1-4 -> BG-3; BG-2 after BG-1, D1-3 and D2-1 (`BATCH-GRANT-DESIGN.md` 4.1); BG-3 after BG-1, D1-3 and D1-4; D3-2 after D3-1 and BG-2.

### Ticket and state refresh (merged since the section 1 table was written; state as read 2026-12-18)

| Stage | Ticket / PR | State | Note |
|---|---|---|---|
| D1-1b-pre | #2185, PR #2189 | MERGED 2026-12-17 | `held_file.rs` extracted from `roots.rs`, no behaviour change |
| D1-1a | #2191, PR #2209 | MERGED 2026-12-18 | native memory authority, claims, overlap; MC-12800 to MC-12802 |
| D1-1b | #2214, PR #2224 | MERGED 2026-12-18 | grant persistence and identity; MC-12940 to MC-12945 |
| W2-pre | PR #2226 (docs only) | MERGED 2026-12-18 | rows 1-5 diagnostic on this PC, results in `W2-PRE-RESULTS.md` and MC-13000; folder-mount rows not run (needs elevation) |
| D1-1c | #2229, PR #2236 | OPEN (PR head `b12d48034`, not merged at read) | network-share lift; session "D1-1c" listed idle |
| D2-0 | #2222, PR #2225 | MERGED 2026-12-18 | `turnScope` seam for Utility/Hybrid turns, no behaviour change (MC-12990 to MC-12992) |
| D2 boundary sizing | PR #2216 (docs only) | MERGED 2026-12-18 | per-turn authorized request boundary; MC-12930 to MC-12936 |
| PT-1 | #2204, PR #2217 | MERGED 2026-12-18 | pure built-in tools for workspace-free turns; MC-12880 to MC-12882. PT-0 amendments to `ASSIST-SIZING.md` line 164 and `PURETOOLS-SIZING.md` section 8 applied in this records PR |
| S0 | #2195, PRs #2205 (plan) and #2220 (implementation) | MERGED | Android keep-alive for Hybrid/Utility runs; follow-ups #2218 (hidden non-streamed stall, MC-12838) and #2219 (Home run card) open |
| #2211 checklist tool | #2211, design PR #2223, implementation PR #2232 | MERGED 2026-12-18 | `update_checklist`; MC-12980 to MC-12986, MC-13020 to MC-13023 |
| M1 | PR #2200 (reader and classifier), re-size PR #2190 | MERGED | file text never a retrieval source; the M1-W stub (section 1 table) is still not filed |
| A2 | PR #2199 | MERGED 2026-12-17 | A1 leftovers |
| C1 | #2198, PR #2212 | MERGED 2026-12-18 | Quick Chat global shortcut and window activation; MC-12850 to MC-12856 |
| Batch-grant design | PR #2221 (docs only) | MERGED 2026-12-18 | `BATCH-GRANT-DESIGN.md`; MC-12920 to MC-12929 (BG-1..BG-3 above) |
| C2 | #2239 | FILED, session "C2" listed busy | compact Quick Chat presentation |
| A3 | #2238 | FILED, session "A3" listed busy | opt-in startup resume |
| Sub-run | #2193 | FILED; worktree `subrun` exists on disk (UNKNOWN whether a session is running it) | read-only sub-run |

Also merged 2026-12-18 and relevant to the campaign: PR #2208 (recfold3 records), #2210 (spec reconciliation), #2213 (govrev governance), #2215 and #2227 (MC heading fixes), #2228 and #2234 (always-on feasibility and experiment findings, docs), #2231 (#410 sync folder design, docs), #2230 and #2233 (#2111 E3 kit and Fold 7 50k findings). Not verified from this PR's sources: any code detail of the above beyond PR titles, issue states and the folded MC entries.

Open PR at read: #2236 (D1-1c); #2240 (upstream merge `-s ours`) merged at 15:28 +09:00 and is the `origin/main` head `1d2886da5`. Open campaign issues: #2150, #2192, #2193, #2194 (design), #2174, #2218, #2219, #2229, #2238, #2239; also #2235 (parked tab lets Utility/Hybrid Send run), #2237 (CI macOS job), #2241 (CI unit shard hit the 25-minute limit on #2220 and #2236), #2111, #1920, #410.

Ruling 2026-12-18 (MC-13335, `Agents/mc/n5rulings.md`): a waiting Hybrid question appears over Home as Utility's does (MC-10639); follow-up ticket #2263. The #2260 Node rulings are MC-13330..MC-13334 in the same file.

## 0b. Addendum 2026-12-18: background and scheduled runs (bgdir)

Source: the maintainer's product direction of 2026-12-18, recorded as MC-13200 to MC-13212 (`Agents/mc/bgdir.md`, pending fold); detail in `BACKGROUND-DIRECTION.md`. Where this addendum disagrees with sections 0a to 4, this addendum is newer. It records direction and planning only; no runtime, permission implementation, dependency, storage format or rewrite is approved by it (MC-13200).

**Final requirements are kept apart from milestones** (`BACKGROUND-DIRECTION.md` section 1). FR-1 reminders (native notification, in-app list, reboot persistence where supported, inexact OK; exact scheduling investigated, optional), FR-2 genuine unattended scheduled runs on Android (best effort; options A and B are milestones or degraded modes only and never complete the feature), FR-3 explicitly authorized scoped unattended read access (tool-free an acceptable first stage; candidate scopes to evaluate), FR-4 subagents evaluated inside the background architecture, FR-5 optional assistant-initiated messages, FR-6 controls (budgets, cancellation, history, notification controls, kill switch, no duplicates; bounded retries to be evaluated), FR-7 desktop tray residency, FR-8 Node always-on investigation.

**Proposed stage order** (planning, not a ruling; replaces the sequencing of the S5 row of `SUBAGENTS-RESEARCH.md` 5.1): S0 (merged); S1 reminders (#2192); S2 sub-run (#2193); S3 Quick Chat inline reply into a live process (not an S5 prerequisite); S5 headless: S5-0 Android runner feasibility after S0 only, #2194 design after S0 and the #2192 design, milestone S5-a only if the design wants one, then S5-b, the unattended runner (the final requirement). Each item keeps its own dependencies; this is not a serial chain. In parallel, each its own track: desktop tray, Node investigation, unattended-read-access design, proactive-message policy design. S4 and B4 are not re-ordered. Affected tickets and the new tickets lane A should file: `BACKGROUND-DIRECTION.md` sections 4 and 5. Remaining product questions: section 6 there.

## 0c. Addendum 2026-12-18: charter v1.2 rulings D1 to D6 and state refresh (charterrec2)

Source: the maintainer's answers to the six reconciliation questions D1 to D6 of the charter reconciliation report (section 6.1), recorded as MC-13230 to MC-13235 in `Agents/mc/charterrec2.md` (pending lane A's fold). D1 to D6 are reconciliation question IDs, not the campaign stages D1-x and D2-x in the tables below. Where this addendum disagrees with sections 0a to 4, this addendum is newer. The charter (`Agents/RisuTanium-Product-Vision-and-Capability-Charter-v1.2.md`) is maintainer direction; only the six answers below are rulings.

**Rulings (maintainer; detail and verbatim text in the MC entries).**

| MC | Question | Ruling (short) | Affects |
|---|---|---|---|
| MC-13230 | D1 ruled fixed limits | Amends MC-1010: tool rounds per user turn in Utility and Hybrid default 25, user-adjustable including above 25, persisted, 25 for configs with no saved value, Continue kept at the effective limit, a child draws from the parent turn's remaining budget, no second fixed 25 in a child path; the setting comes with the #2193 implementation. Other PC-2 limits keep their values as defaults and become adjustable as each area is next revised: recall count 8 (MC-12895 item 2), plan size 200 (MC-12925), auto-compaction 80% (MC-7202), missed-run grace 15 minutes (MC-13144); retry limits keep the existing retry rules' scope (MC-13148 addendum). No new retry categories, repeated mutations or standalone settings rewrite | #2193, B1b, BG-2, compaction, #2194 |
| MC-13231 | D2 legacy unmarked Hybrid chats | Ask once when Hybrid memory is first enabled; not ingested until the user chooses inclusion; choice remembered; boundaries (incl. MC-13232) still apply. Answers MC-12897 item 5 (CAND-07, QA-2) | B1b, M1-W |
| MC-13232 | D3 unbound Hybrid chats | Neither query nor feed any assistant's cross-chat memory; never implicitly the default assistant's; own history stays in the chat | B1b |
| MC-13233 | D4 who creates reminders and schedules (Q-R2) | Assistant proposes in chat, user confirms creation on a card; direct user creation stays; scheduled executions cannot create schedules; no tap per due time of an authorized run; tool permissions still apply | #2192, #2194 |
| MC-13234 | D5 Shared Board order | After B1a and B1b; the B1 design accounts for authorship, audience-scoped retrieval and invalidation after edits or removals; assistant-private memory separate from shared notes; user-editable operational handovers first; opt-in social interaction a distinct remaining outcome; the handover board need not wait for unattended execution | B1a, B1b, board stages |
| MC-13235 | D6 chatting while a task runs | Side conversation is a required behavior and acceptance criterion of the capability that lets an assistant launch a background task and wait for its result; no immediate rewrite of the current foreground loop | background-task and delegation design (N9 or a detached task run) |

**Stage order changes (MC-13234).** B1a -> B1b -> Shared Board. The board's first milestone is user-editable operational handovers; opt-in social interaction between assistants is a separate, later, distinct outcome and is not completed by the handover board. The handover board does not wait for unattended execution (S5-b). Board stages have no name or ticket yet (proposed below).

**D6 as a requirement of the background-task and delegation capability (MC-13235).** Whichever stage first lets an assistant dispatch authorized work and wait for its result (N9 or a detached task run; #2193 slice 1's synchronous child is not such a stage, orchestrator reading) carries side conversation in its design and acceptance. Its acceptance includes the maintainer's three checks (verbatim; check 1 is MC-13230's and belongs to #2193):

1. "Test tool-round settings below and above 25, including a child run. Verify persistence, the shared budget and the point where Continue appears."
2. "Hold a background task pending on a controlled external wait. Ask an unrelated question in the same Hybrid chat. Verify an actual reply arrives before releasing the wait. Then complete the task and verify a single attributable result, intact intervening turns and unchanged original instructions."
3. "Repeat with task cancellation and with task completion during an ordinary reply. Verify that neither path overwrites the other turn or replays a completed side effect."

**Final outcomes versus milestones (kept apart).** A milestone never closes the outcome it moves toward (MC-13200, MC-13203). Examples: #2194 stage 1 (app open) is a milestone of unattended scheduled runs; the handover board is a milestone of the Shared Board, whose social exchange stays a separate outcome; #2193 slice 1 (pure-tools child) is a milestone of delegation; enabling typing or queuing messages would fall short of D6 and is not a milestone that closes it.

**Ticket state refresh (`gh issue view`, 2026-12-18, after c3d3fc773).**

| Ticket | State | Replaces in 0a |
|---|---|---|
| #2229 D1-1c | CLOSED | "OPEN (PR head ...)" |
| #2238 A3 | CLOSED | "FILED, session busy" |
| #2218 hidden stall | CLOSED | open follow-up |
| #2235 parked tab | CLOSED (page guard level; see `BACKGROUND-DIRECTION.md` R28) | open |
| #2239 C2 | OPEN | unchanged |
| #2246 D1-2a, #2248 D1-2b | OPEN | new since 0a |
| #2192, #2193, #2194, #2150 | OPEN | unchanged; #2193 and #2194 have a merged design (#2254, `Agents/stages/2193/DESIGN.md`) |

**Unticketed stages (the reconciliation report's count at c3d3fc773: 26 active plus 2 deferred).** No GitHub issue exists for:
- D1: D1-3, D1-4, D1-5.
- D2: D2-1, D2-2, D2-3.
- Batch grant: BG-1, BG-2 (absorbs D3-3), BG-3.
- D3: D3-0, D3-1, D3-2, D3-4.
- D4: D4-0, D4-1, D4-2, D4-3.
- Memory: B1a, B1b, B1c, B2a, B2b.
- Other: C3, M1-W, the Utility parity slice, the V13 integration run.
- Deferred: D3-5, D4-4.

Also unticketed: the six #2167 implementation stages (T, S, F, R, W6, W7 in `WEB-DESIGN.md` section 12) and outcomes from the charter with no stage name yet (Shared Board handover, Shared Board social exchange, configurability settings per area, memory inspect, correct and forget as a charter test, an RP departure register, a Utility persona non-leak test and RP-isolation guard tests).

**Proposed, unfiled tickets N1 to N9** (`BACKGROUND-DIRECTION.md` section 5): N1 Android unattended runner feasibility; N2 optional exact reminders; N3 desktop tray, close setting, login launch and Quit; N4 desktop resident scheduled runner; N5 Node always-on investigation; N6 unattended read authorization; N7 proactive-message policy; N8 background execution controls; N9 sub-runs inside background runs. All proposed, unfiled; lane A files them.

## 1. Ticket and stage table

State legend: MERGED (PR number), FILED (open issue, no PR), NOT STAGED (no issue; named in a sizing document).

### Merged design, spike and bench work

| Stage | Ticket / PR | State | Result carried forward | V-IDs |
|---|---|---|---|---|
| D1-0 native authority design | #2159, PR #2172 | MERGED 2026-12-17 | `D1-DESIGN.md`: D-01..D-29 recorded answers; stage plan D1-1b-pre..D1-5 (section 13); six editorial carry-over items for the D1-1a and D1-1c plan packets | design for V06 |
| A1 assistant data and lifecycle | #2160, PR #2166 | MERGED 2026-12-17 | `A1-PLAN.md`; assistants (preset wins, failure keeps the assistant, cap 100, label name/preset/#n); leftovers for A2: orphans on Home, assistant preset for Compact (F3), idempotent invalidate and init-time registrants, stopped run's own settle still writes (F4), duplicate ids in a corrupt list (F7). No device rows run | V01, V02 (data half) |
| C0 Quick Chat shortcut spike | #2161, PR #2163 | MERGED 2026-12-17 | `C0-SPIKE.md`, `C0-spike.patch`: `tauri-plugin-global-shortcut` 2.4.1 fits tauri 2.12.7 (additive lock, 7 crates). Not run: real hotkey, DPI/IME, Linux/macOS/Android | design for V05 |
| B1.0 recall bench | #2162, PR #2165 | MERGED 2026-12-17 | `B1.0-BENCH.md` and results JSON: the 8-item cap is the binding limit; ChroMemory 2,400-token budget recalls 0.78 to 1.00 against Hybrid limits 0.20 to 0.72 at 5,000 messages. No Note 9 timings, no real Korean text | evidence for V03 |
| M1 provenance evaluation | PR #2164 (no issue) | MERGED 2026-12-17 | `M1-PROVENANCE-EVAL.md`. Its boundary and classifier recommendation is superseded by the maintainer's Ask B1 = YES (MC-12701): only file text is excluded; later raw messages after a file task may be searched cross-chat | design for V11 |

### Filed, not yet started

| Ticket | Title | State | Depends on | V-IDs | Open decisions |
|---|---|---|---|---|---|
| #2167 | Web search, page fetch and browser access design (Tier 2, design-only) | FILED | D1-0 (merged), M1 provenance mark | none in the spec table | Recommendation given: search API or provider-native search first; fetched text carries the M1 provenance mark; network grant separate from folder grants; browser automation out of v1 |
| #2168 | llama.cpp (llama-server) provider | FILED, sizing first; PR #2184 (sizing packet, docs only) was open on 2026-12-18 | none from the campaign | none | first-class catalog entry versus the OpenAI-compatible custom route |
| #2174 | Shell/spawn consent-first hardening (L1 from D1-0) | FILED, low priority, sizing first | D1-0 | none | MC-12702: consent over blocking, best-effort disclosure, never break genuine MCP/tool stdio use |
| #2177 | Research: missing built-in agent tools (timer, wake-up alarm, others), read-only | FILED | #2178 | none | none recorded |
| #2178 | Research: subagents and background tasks (run model, grants, wake-up), read-only | FILED | none; needs an `opus-reviewer` or `senior-advisor` challenge (handoff) | none | none recorded |

Heavy work on #2167 and #2168 was deferred past the 2026-12-18 01:00 local quota reset (MC-12703). An idea recorded as a comment on #2150: Android Quick Chat as a persistent notification with an inline-reply mini composer and/or a home-screen widget (not ticketed; the spec's C is desktop only).

### Not staged (named in the sizing documents; no issue yet, except D1-1b-pre which has #2185)

| Stage | Content (source) | Depends on | V-IDs | Tier / review (as sized) |
|---|---|---|---|---|
| M1 revision and re-size | Pure reader plus classifier plus `retrievalSources` plus tests; boundary revised per MC-12701; the turn-level `fileCtx` note ('task' or 'ctx'); writes move to D2-1 with obligations O1-O8 and tests D-01..D-13 (handoff section 3) | none technically (`ASSIST-SIZING.md` section 4); shares `conversationStore.ts` with A1 | V11 (marker half), V02 | Tier 2; critical contract (`opus-reviewer`) per `ASSIST-SIZING.md` |
| D1-1b-pre (#2185, FILED 2026-12-17T20:29Z, no PR on 2026-12-18) | extract `held_file.rs` from `roots.rs`, no behaviour change | Gate 1 | V06 | critical; `opus-reviewer`; Windows evidence |
| D1-1a | native memory authority (Session, Once), claims, string overlap, nine codes, TS twin | D1-1b-pre | V06 | critical (security) |
| D1-1b | persistence and identity (`dir_ident`, drive type, chains, revalidation) | D1-1a | V06 | critical (persisted lifecycle) |
| W2-pre | this-PC probes, rows 1-5, diagnostic only; result goes into D1-1c's plan packet | D1-1b merged | none | diagnostic |
| D1-1c | network-share lift (share key, overlap against every root, three codes, workspace texts) | D1-1b, W2-pre | V06 | critical (security); translator |
| D1-2 | TS grant store, `page_reset`, A1 cascade hook, consent clear, notices | D1-1a (Remember needs D1-1b), A1 | V06, V02 | critical (consent lifecycle) |
| D1-3 | gate, tools, undo, audit: `ToolLoopGrants`, aliases, binding gains alias and handle | D1-2 | V06, V12 | `opus-reviewer` for gate, binding, undo |
| D1-4 | per-assistant access manager UI and indicator | D1-2, D1-1b (strings after D1-3) | V06 (UI entry), V12 | Tier 1-2; ui-copy, translator, frontend-design |
| D1-5 | PC rows P1-P17, W2-char, run rows with D2-1's model rows | D1-4, D1-1c, D2-1 | V06 | device-runner; docs PR |
| D2-1 | workspace-free tool-enabled non-streamed turn, grant-keyed `ToolLoopFolder`, Attach-folder plus file-task turn, file-context marker writes | D1-3, M1 | V07, V11 | Tier 2, critical |
| D2-2 | request-access tool, picker/approval prompt (full and compact), nonce binding, denial, continuation (Design X or Y), invalidation | D2-1 | V07, V08 | Tier 2, critical; adversarial review |
| D2-3 | streaming policy by provider format, non-streamed fallback and return to streaming, PC rows with a real provider | D2-1 (can parallel D2-2 after shared `UC` edits) | V07 | Tier 1 to 2; device rows |
| D3-0 | decisions plus `senior-advisor` challenge of commit, verify, remove ordering | D1-1/2 settled, D2 | V09 | Tier 2 plan; `opus-reviewer` |
| D3-1 | native `folder_copy` (single regular file, two roots, hash verify, create-new, no overwrite, cancel) | D1-1 | V09 | Tier 2, critical |
| D3-2 | TS single-item plan, preview card, per-plan approval binding, journal entry, `folder_copy` tool (copy only) | D3-1, D2 | V09 | Tier 2 |
| D3-3 | multi-item plans (deselect, partial results, bounded journal, cancel, restart) | D3-2 | V09 | Tier 2 |
| D3-4 | cross-root move: copy, then verified source removal with Delete right | D3-3 and the source-removal decision | V09 | Tier 2, critical (destructive) |
| D3-5 | recursive directories | deferred; not sized | none | not sized |
| D4-0 | decisions plus Windows API choice (crate feature versus FFI) | none for the native part | V10 | Tier 2 as sized, critical reviewer for traversal and privacy limits |
| D4-1 | smallest slice: volume list and capacity only (opaque ids, no walk, no payload to the provider), desktop gated | none (UI waits on D2 consent UI) | V10 | as above |
| D4-2 | aggregate scan: bounded walk to per-directory totals, protected names filtered first, reparse/cloud skip, cancel, partial-coverage flags | D4-1; serialized after D3-1 on native files | V10 | critical-adjacent as sized (`FOLDERS-SIZING.md`) |
| D4-3 | UI: volume/scope chooser, progress, results, separate provider-send gate | D4-2, D2 consent UI | V10 | Tier 1-2 |
| D4-4 | file-name search (separate consent) | D4-3 and a decision | V10 (names only after consent) | deferred |
| B1a notes store | assistant-scoped notes (create, edit, delete, disable, clear), suppression set, settings field, backup allowlist, `.bin` leave-out warning, locales; no marker dependency | A, the storage-route decision | V02, V04 | Tier 2, design first |
| B1b adapter and recall | Hybrid adapter over `lexical.ts`/`units.ts`/`pack.ts`/`chatIndex.ts`; lazy bounded index over notes and, after M1, over eligible conversation text; block assembly in `utilityPrompt.ts`; budget recomputation | B1a, M1 for conversation text | V03, V04, V11 | Tier 2 |
| B1c UI | notes manager, per-assistant enable, origin and recall-reason display | B1a, B1b | V03, V04 | Tier 1 or 2; ui-copy, translator |
| B2a extraction (opt-in) | queue, configured model, validated output, reviewable candidates with source turn ids and hashes, commit-time revalidation, cancel | B1a, B1b, the marker; Ask B2 = YES with approval and source shown | V04, V11 | Tier 2 with `senior-advisor` challenge |
| B2b embeddings (opt-in) | reuse `chroMemoryEmbedder` and the dense store for notes, provider disclosure UI, keyword fallback | B1a, B1b | V04 | Tier 2 |
| C1 shortcut and activation | device-local setting, Rust command, show/unminimize/focus handler, conflict reporting, unregister on disable and exit, robust single-instance callback | A, C0 | V05 | Tier 2 |
| C2 compact presentation | window-bounds controller, maximize ordering, minimum-size change, compact Svelte layout | C1 | V05 | Tier 2 |
| C3 approval hand-off | on any approval, folder picker or preview request, reveal full UI for the same conversation; cancel on lost context | C2; D1/D2 prompts exist | V05, V12 | Tier 2, `opus-reviewer` (single owner, run lifecycle) |
| A2 Hybrid Home UI | assistant chips/rows replace persona chips, Set/Clear default, New chat, assistant picker; A1 leftovers | A1 | V01 | Tier 1 |
| A3 opt-in startup resume | preference plus launch path with never-ask confirm and guards | A1, A2 | V01 | Tier 1 to 2; Tier 2 plan recommended |
| Utility slice | Utility parity (explicit temporary access only, no persistent assistant identity per the spec default); maintainer included it (Q8) though it was not the recommendation | D1/D2 as sized | V12 | not sized as a stage here |
| Integration run | Spec section 1.2 acceptance story with a deterministic mock, then the real local model on synthetic data | the user-visible chain below | V13 | no stage or ticket exists (see section 3) |
| M1-W workspace-scoped eligibility (stub; lane A files it) | replace `memoryEligibility.ts` precedence step 1 (all workspace chats excluded) with a project-local scope predicate plus explicit crossing control (MC-12897 item 2; `SPEC-RECONCILIATION.md` section 6) | B1b query scope; a reply-mark producer for workspace runs; CAND-07 answered (QA-2) | V03, V11 | Tier 2; critical contract (`opus-reviewer`), about 30 to 60 LOC (INFERRED) |

## 2. Dependency graph

```mermaid
flowchart TD
  D10["D1-0 design (merged #2172)"] --> D1b0["D1-1b-pre"]
  D1b0 --> D11a["D1-1a"] --> D11b["D1-1b"] --> W2["W2-pre"] --> D11c["D1-1c"]
  A1["A1 (merged #2166)"] --> D12["D1-2"]
  D11a --> D12
  D11b -. "Remember" .-> D12
  D12 --> D13["D1-3"] --> D21["D2-1"]
  D12 --> D14["D1-4"]
  D11b --> D14
  D14 --> D15["D1-5 PC rows"]
  D11c --> D15
  D21 --> D15
  M1["M1 revision (re-size)"] --> D21
  M1 --> B1b
  D21 --> D22["D2-2"]
  D21 --> D23["D2-3"]
  D21 --> D30["D3-0"] --> D31["D3-1"]
  D11a --> D31
  D31 --> D32["D3-2"] --> D33["D3-3"] --> D34["D3-4"]
  D22 --> D43
  D41["D4-1"] --> D42["D4-2"] --> D43["D4-3"]
  D31 -. "native file order" .-> D42
  A1 --> B1a --> B1b --> B1c
  B1a --> B2a
  B1b --> B2a
  B1b --> B2b
  A1 --> C1 --> C2 --> C3
  D22 --> C3
  C0["C0 spike (merged #2163)"] --> C1
  A1 --> A2 --> A3
  A1 --> B1a
  D10 --> W167["#2167 web design"]
  M1 --> W167
  D10 --> L1["#2174 shell hardening"]
  R78["#2178 subagents research"] --> R77["#2177 built-in tools research"]
```

Plain-text edge list (A -> B means B needs A first):

- D1-0 -> D1-1b-pre -> D1-1a -> D1-1b -> W2-pre -> D1-1c (serialized on `roots.rs`; D1 is not complete until D1-1c lands).
- A1 + D1-1a -> D1-2 (Remember also needs D1-1b) -> D1-3 -> D2-1.
- D1-2 + D1-1b -> D1-4 (strings after D1-3) -> D1-5 (also needs D1-1c and D2-1).
- M1 revision has no technical prerequisite; M1 revision -> D2-1 (marker writes) and -> B1b (conversation text only).
- D2-1 -> D2-2, D2-3 (parallel after the shared `UC` edits), D3-0.
- D3-0 -> D3-1 (also needs D1-1) -> D3-2 -> D3-3 -> D3-4.
- D4-1 (no dependency) -> D4-2 -> D4-3 (needs D2 consent UI) -> D4-4 (deferred).
- Native file order: D1-1 -> D3-1 -> D4-2, with D4-1 free to run in parallel (new module).
- A1 -> B1a -> B1b -> B1c; B1a + B1b -> B2a, B2b.
- A1 + C0 -> C1 -> C2 -> C3 (C3 also needs the D1/D2 prompts).
- A1 -> A2 -> A3 (off the critical path).
- D1-0 -> #2167 and #2174; M1 -> #2167; #2178 -> #2177.

Critical path to the user-visible goal (spec 1.2, the same-conversation file task): A1 (done), with the M1 revision in parallel, then D1-1b-pre -> D1-1a -> D1-1b -> D1-2 -> D1-3 -> D2-1 -> D2-2 and D2-3, and D1-4 -> D1-5. D1-1c (network folders) is inside D1 per the D-answers but is not on the chain to the first file task. Shared-file collisions to serialize: `folderConsent.ts`, `folderGate.ts`, `folderApproval.ts`, `folderclient.ts`, `toolAuthorize.ts`, `advertisedFor.ts`, the `N/` native files and `lib.rs`, `UtilityScreen.svelte`, `bootstrap.ts`, `src/lang/*` and `localeParity` (sources: `FOLDERS-SIZING.md` section 4, `MEMQC-SIZING.md` 7.6, `D1-DESIGN.md` section 13).

## 3. Acceptance IDs V01 to V13 (spec section 10)

| ID | Spec test (short) | Owner stage(s) in this map | Status and gaps |
|---|---|---|---|
| V01 · A | restart, rename, model change, duplication, deletion, missing preset; stable identity; no copied grants, crossed memories or auto-send | A1 (data, merged), A2 (Home UI), A3 (resume) | A1 ran no device rows. Copied grants and crossed memories need D1-2 and B1a; A1 only defines the cascade hook |
| V02 · A/B1 | old profile, unknown fields, read-only records, interrupted commit, tombstones, full and settings restore, `.bin` omission, GC, ID collision | A1 (assistant list), B1a (notes store), D1-2 (consent restore order) | Split across three stages; no single owner, so each stage's plan must list its half |
| V03 · B1 | Korean and English preference recall across eligible chats with source links; canaries stay out of other assistants, RP, Utility, workspace, unbound and unsaved histories | B1b, B1c | B1.0 supplied lexical numbers only; V03 needs a new Hybrid-shaped Korean and English fixture (`MEMQC-SIZING.md` line 41); no real Korean text so far *[R MC-12897 item 2: workspace canary recalled only inside the same workspace unless the user enables crossing (SPEC-RECONCILIATION section 2)]* |
| V04 · B1/B2 | disable, clear, edit, suppress, evict, delete, restore, late async completion; no stale recall; empty memory leaves golden requests unchanged; tight budgets drop memory first | B1a, B1b, B1c; B2a and B2b for the async parts | The item cap and context-fusion decisions (MC-12571) are open *[R cap 8 and fusion settled by MC-12895 item 2 ("keep cap 8 limit visible"; add a row that the 8-item limit is visible to the user); MC-12897 item 1: memory present in tool-capable requests; MEMQC section 6 "no block" contract reversed]* |
| V05 · C | Windows hotkey conflict, rebind, IME, focus, DPI, monitor removal, draft, Escape, Stop, full view; one logical run and one saved turn | C1, C2, C3 | Real hotkey, IME and DPI rows need OS input or hardware and may stay NOT RUN (`MEMQC-SIZING.md` 7.7); C0 did not run them *[R #2198: default Ctrl+Shift+Space, off by default]* |
| V06 · D1 | two disjoint grants with different rights; reject unknown handles, other subjects, revoked rights, protected roots, overlapping bindings, changed path identities; native and UI entry points | D1-1a, D1-1b, D1-1c, D1-2, D1-3, D1-4, D1-5 | Rows P1-P17 are defined in `D1-DESIGN.md`; nothing implemented yet *[R MC-12898 (j): opt-in scoped Create (no overwrite, cap) and plan-scoped batch rows; Once unchanged (MC-12541)]* |
| V07 · D2 | streamed chat without tools; attach a folder, deny once, approve a new request; provider payload and advertised keys match; one transcript entry; non-streamed fallback and return to streaming | D2-1, D2-2, D2-3 | Needs a real provider row on a PC; continuation Design X or Y is undecided *[R MC-12840 (tools switch off for the streamed baseline), MC-12898 (k) (per-turn boundary in D2, sizing first)]* |
| V08 · D2 | revoke or switch profile during picker, preview, queued operation and execution; no pending mutation starts after invalidation | D2-2 (with D1-2 invalidation) | Depends on the D1-2 invalidation contract |
| V09 · D3 | two-volume PDF transfer, partial selection, existing destination, changed source, disk full, cancel, crash between copy and removal, restart, Undo conflict | D3-1 to D3-4 | The 5 MiB native cap versus the PDF fixture size is undecided (`FOLDERS-SIZING.md` decision 8); source removal needs its decision *[R MC-12898 (j) batch binding; D3 expectations wait on QA-5]* |
| V10 · D4 | aggregate synthetic drive scan with protected names, link loops, inaccessible items, timeout and cancel; no hidden names or bytes in payloads; no access conferred | D4-1 to D4-3 | Windows API choice open (D4-0); file-name search (D4-4) deferred |
| V11 · B1/D2 | unique marker inside a test document, quoted in a reply, chat continues, compact, reopen, another chat; marker absent from notes, indices, recall and unrelated prompts | M1 revision (marker, eligibility), D2-1 (marker writes), B1b (recall exclusion) | Ask B1 = YES changes the boundary: raw later messages may be searched; only file text is excluded. The test must be rewritten for that boundary before M1 is staged *[R rewritten for MC-12701/MC-12780/MC-12897 item 2 in SPEC-RECONCILIATION section 2; the "must be rewritten" gap is closed there]* |
| V12 · All | existing approval, deny, folder diff, Undo, plugin suppression, run caps, workspace locks, localization; Android and unsupported-platform gating | every stage as a regression guard; D1-3, D1-4, C3 and the Utility slice carry the most | No single owner; each stage's Gate 2 lists it *[R add MC-12840 non-streamed grant-free turns to the regression list]* |
| V13 · Integration | spec section 1.2 with a deterministic mock, then the real local model on synthetic data; record TTFT, recall latency, prompt size, UI responsiveness | none | **Unowned.** No stage or issue exists; it should be filed after D1-5 and D2-3 (a lane A decision, not made here). Real-model rows fall under the device and personal-data rules (RECON item 15; UNKNOWN beyond that note) |

## 3a. Proposal section 6 verification scenarios (added 2026-12-18)

From *Proposal 1* section 6 (a maintainer working file, not an MC). Each row tests approved rulings; detail in `SPEC-RECONCILIATION.md` section 3.

| Row | Scenario | Owner stage(s) | Acceptance test | Rulings |
|---|---|---|---|---|
| P6-1 | governance dry run: permitted create, unauthorized overwrite, new background caller, optional extra warning | governance docs PR of the govrev session (MC-12896 scope limits) | dry-run classification table in the governance PR, doc-verifier checked | MC-12896 (proposal section 2 adopted) |
| P6-2 | memory continuity: two preferences around a file task; marker excluded from recall, embedding input and extracted notes | B1b, D2-1, B2a, B2b | Vitest canary on a synthetic Korean and English history plus a PC mock-provider row | MC-12701, MC-12780, MC-12897 item 1 |
| P6-3 | preference-aware file task; permissions unchanged; tool arguments inspected | B1b with D2-1 | request capture: memory block present, advertised keys and grants equal to the no-memory turn, no ungranted path in arguments | MC-12897 item 1, MC-12540 |
| P6-4 | batch of 100 previewed files, two deselected, one destination changed, revoke mid-run | D3-3, D2-2, D1-3 | native plus TS test: deselected and changed items never run, nothing starts after revoke, exact committed report, Undo per MC-12541 | MC-12898 (j), MC-12541, MC-12544 |
| P6-5 | restart, deletion, legacy records, restore, stale async jobs; RP, Utility, Android unchanged | A2/A3, B1a, D1-2; every stage for V12 | V02 and V12 rows per stage; legacy rows wait on QA-2 | MC-12540, MC-12544, MC-350 |

## 4. Maintainer decision waves still open

Decided so far: campaign Q1-Q8 (MC-12700; Q3 Remember in v1 and Q8 Utility included were not the recommendations), A1 rulings, D-01..D-29, M1 Ask A, B1 and B2 (MC-12701), L1 (MC-12702; the D1-0 shell/spawn L1, not M1-RESIZE's legacy-chat L1, which stays open as CAND-07). Added 2026-12-18: MC-12895 (C1 shortcut, B1 cap 8 and fusion, M1 re-size, D1 order), MC-12896 (governance section 2), MC-12897 (memory items 1 to 4; item 5 legacy chats OPEN), MC-12898 (scoped Create, plan-scoped batch, Once unchanged; same-chat boundary design owed). Remaining questions: `SPEC-RECONCILIATION.md` appendix A. Still open, to be asked with AskUserQuestion in waves with recommendations (handoff section 3):

| Wave | Questions | Raised in |
|---|---|---|
| D3 | cross-root move source-removal permission (Delete versus Move), Undo semantics, file size cap for cross-root copy, whether D3 ships copy first | `FOLDERS-SIZING.md` section 5 (items 5, 6, 8), D3-0 *[R QA-5]* |
| D4 *[R QA-8]* | consent model (aggregate first, names only with separate consent), Windows API choice, second volume | `FOLDERS-SIZING.md` section 5, D4-0 |
| Quick Chat | default shortcut (not Ctrl+Alt+Space per the handoff), approval hand-off, second window, whether to keep `minHeight`, Rust versus JS route | C0 findings, `MEMQC-SIZING.md` 7.6 and 8 *[R shortcut settled by #2198]* |
| B1 | item cap and context fusion (MC-12571), budget, legacy turns, platform, settings-only notes | B1.0 results, `MEMQC-SIZING.md` section 5 *[R cap 8 and fusion settled (MC-12895 item 2); legacy turns: QA-2 (CAND-07); rest: QA-6]* *[legacy turns ruled by MC-13231 (ask once at first enablement); unbound chats by MC-13232; cap 8 is a default, adjustable when next revised (MC-13230)]* |
| Handle trust boundary | whether the page's TS gate is the trusted backend for handle resolution | `FOLDERS-SIZING.md` decision 4; settled in part by D1-0 (the D-answers; check `D1-DESIGN.md`) |
| Release placement | which release carries which stages | spec section 9 |
| MC-902 confirmation conflict | named in the handoff; text of the conflict not re-read here (UNKNOWN) | handoff section 3 *[R resolved by MC-12897 item 3: approval only for post-file extraction]* |
| Utility slice | how Utility parity is staged after Q8 | spec section 9 |
| Staging order | which stage to start next; heavy work is after the 2026-12-18 quota reset | lane A |

## 5. Preserved separations

Assistant (stable id, task-preset link, memory prefs), Conversation, Workspace, Folder grant, Run and Quick Chat stay separate objects. Grants are native, per-run capability handles (rights Discover/Read/Create/Modify/Move/Delete; durations Once/Session/Remember). BYOK routing, workspace locks, native root exclusions and the approval matrix are unchanged. Grants, claims and handles are never in the database, `.rtb` or `.bin`; the ruled `.bin` leave-out is the assistant list only (`D1-DESIGN.md` section 15).
