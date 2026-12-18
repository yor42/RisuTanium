# charterrec2 stage handoff: charter v1.2 rulings D1 to D6 recorded (docs only)

- Session: `charterrec2`, worktree `.claude/worktrees/charterrec2`, branch `claude/charterrec2`, base `origin/main` c3d3fc773 (merge of #2253). Refs #2150, #2193, #2194. Docs only; CI skips these paths, and no CI-covered file imports any of them.
- Inputs: the maintainer's verbatim answer (`%TEMP%\risu-b715\charter\decisions-D1-D6.md`), the reconciliation report it answers (`%USERPROFILE%\Documents\risutanium-charter-reconciliation\charter-reconciliation-report.md`, sections 2 to 6, and its appendix F section 4 for the unticketed-stage list), the charter (read only, untracked, unmodified).

## What this PR did

1. **MC entries** `Agents/mc/charterrec2.md`, MC-13230 to MC-13235, one per decision, each tagged maintainer ruling with the question as asked and the maintainer's words verbatim:
   - MC-13230 D1: amends MC-1010 (supersedes it in part: "fixed, not a setting" replaced; 25 kept as the default; shared budget kept). Same rule for recall count 8 (MC-12895 item 2), plan size 200 (MC-12925), compaction 80% (MC-7202), missed-run grace 15 minutes (MC-13144) and, from the report's PC-2 list, the narrow retries (MC-13148 addendum, scope preserved). No new retry categories, repeated mutations or standalone settings rewrite.
   - MC-13231 D2 (answers MC-12897 item 5), MC-13232 D3, MC-13233 D4 (answers Q-R2), MC-13234 D5, MC-13235 D6 (with the three acceptance checks).
   - Unused IDs: MC-13236 to MC-13249 (free for lane A or a later corrective entry).
2. **MC-1010 forward note: not added.** `docs/workflow/records.md` (Decision provenance) says the log is append-only, "a replaced decision gets a new entry that says 'supersedes MC-NNN'", and "Old entries are never edited"; MC-1010 lives in `Agents/Maintainer-Context.md`, which ticket sessions never write. The superseding link is MC-13230's "Supersedes MC-1010 in part" line; after lane A folds MC-13230, the Decision-Index lists both.
3. **Design and tracking edits** (each marked with its MC ID; nothing deleted):
   - `Agents/stages/2193/DESIGN.md`: Summary (persisted rounds setting), A3.2 amendment block (MC-13230), AS-A7 and a D6 scope note (MC-13230, MC-13235), B1 "Not planned" tags (MC-13233, MC-13230), B13 grace row, Dependencies Q-R2 line.
   - `Agents/stages/hybrid-v2/BACKGROUND-DIRECTION.md`: section 1 addition (MC-13235 for FR-4 and any background-task capability; MC-13230), R23 tag, #2192/#2193/#2194 rows in section 4, section 6 status block (Q-R1 default grace, Q-R2 ruled, Q-R3 ruled, Q-R4 not ruled, Q-R5 stage 1 only).
   - `MEMQC-SIZING.md`, `M1-RESIZE.md`, `SPEC-RECONCILIATION.md`: legacy-chat tags (MC-13231), unbound-chat tags (MC-13232), a charter addendum in MEMQC-SIZING (MC-13231, MC-13232, MC-13234 board reuse requirements, MC-13230 recall cap).
   - `BATCH-GRANT-DESIGN.md`: plan size 200 is the default (MC-13230).
   - `CAMPAIGN-MAP.md`: 0a marked stale; new section 0c (rulings table, stage order Shared Board after B1a/B1b with handovers first and social a distinct later outcome, D6 requirement with the three checks, outcomes versus milestones, ticket-state refresh, the 26 + 2 unticketed stages, N1 to N9 proposed and unfiled); B1 wave row tag.
4. No GitHub issue was filed or edited. No Live-State or freeze entry (the maintainer said none is wanted). No other MC entry was altered; no other charter proposal was turned into a ruling.

## For lane A: issue edits and new tickets (not done here)

- **#2193** body: add the MC-13230 rounds setting to the implementation scope (persisted setting for tool rounds per user turn in Utility and Hybrid; default 25; above 25 allowed; 25 for configs with no saved value; honored in execution; Continue kept at the effective limit; child draws from the remaining configured budget of the originating turn; no second fixed 25 in a child path) and acceptance check 1 (AS-A7). Note it is now a persisted-format change (opus-reviewer). Add: MC-13235 does not apply to slice 1 (synchronous child) (orchestrator reading, not the maintainer's words).
- **#2194** title re-scope (still owed from `BACKGROUND-DIRECTION.md` section 4), for example "Hybrid v2: unattended scheduled model runs (FR-2) design; stage 1 tool-free, app open"; body gains MC-13233 (assistant proposals created only by a confirm card, stage 1 user-created, scheduled executions cannot create schedules, no tap per due time) and "15-minute grace is a default, adjustable when next revised (MC-13230)".
- **#2192** body: MC-13233 creation path (assistant proposes, confirm card creates; direct user creation stays; scheduled executions cannot create further schedules; no tap per due time once authorized; tool permissions still apply).
- **#2150** body: add MC-13230 to MC-13235 to the ruling list; Shared Board after B1a/B1b; handovers first; social a distinct outcome; D6 requirement on the background-task capability.
- **New tickets to propose to the maintainer** (lane A files): B1a, B1b (design must cover MC-13231, MC-13232 and MC-13234's authorship, audience-scoped retrieval and invalidation), Shared Board handover (after B1b), Shared Board social exchange (distinct later outcome), the background-task/detached-run capability with MC-13235's side-conversation acceptance (could fold into N9), and N1 to N9; plus the other unticketed stages listed in CAMPAIGN-MAP 0c.
- **Fold**: MC-13230 to MC-13235 into `Agents/Maintainer-Context.md` and the Decision-Index.

## Gates

- Gate 2, fresh `opus-reviewer` (route approved by the maintainer through AskUserQuestion in this session): **[EDITORIAL]**, 0 substantive, 6 editorial (E1 to E6), all applied. 17/17 quoted lines and 6/6 question strings matched the sources exactly. Report: `%TEMP%\risu-b715\charterrec2\g2-r1.md`.
- doc-verifier existence check: 66 claims, 66 CONFIRMED; its one optional note (MC-12820's subject label) was applied. Report: `%TEMP%\risu-b715\charterrec2\dv-r1.md`.
- `update-decision-index.ps1 -Check`: current; MC-13230 to MC-13235 listed as pending.

## Unresolved

- Whether "first enabled" in MC-13231 is per assistant or once per profile: not asked. Orchestrator disposition: a B1 design item, and if it turns out to be a product choice it goes back to the maintainer.
- Upper and lower bound and settings surface of the rounds setting (values below 3 interact with the wind-down and reserved round of DESIGN A3.2): #2193 implementation Gate 1.
- The ticket that first carries MC-13235 (N9 or a detached task run): lane A.
