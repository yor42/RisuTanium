# Lane A handoff (current)

Last updated: 2026-11-24, after merging PR 769 (#438 W3-3). Main is at `7374a3b9a`. No lane A PR open. **Weekly quota reached (resets 2026-11-28 11:00 KST).** The #438 (W3-4 Gate 1), #685 S7-1 (stage 1b coder) and #681 S3b (coder) sessions stopped on the limit mid-step. The maintainer said not to resume them until told. On resume, read each session card first, then message each session to continue. Usage review: `Agents/Handoffs/usage-efficiency-2026-11-24.md`.

2026-11-27: the maintainer updated the phone MVP to main `7374a3b9a` (APK sha256 `0455ddae…790285`, built in `C:\Projects\Risu-Build\RisuTanium`); it works without major issues. **Work resumes on another account; sessions do not carry over.** The tracked, authoritative handoff for the pause is `Agents/Lanes/laneA-2026-11-27.md` (records PR 799, merged 2026-11-27 as `2af1272ff`; worktree `records-1127` still to remove): paused tickets, restart staging prompts, snapshots in `%TEMP%\risu-b715\paused-1127\`. Read it first; this file is the older working copy.

## Resumed 2026-11-27 (fresh account, fresh quota)

- Lane A resumed. Tracked handoff `Agents/Lanes/laneA-2026-11-27.md` is on origin/main only (this checkout is behind). Paused tickets #438 W3-4, #685 S7-1, #681 S3b were given staging prompts; #438 W3-4 is already back as PR 800.
- **Merged this session:** PR 793 (#595, `1d180a601`), PR 797 (#700, `108352a5c`), PR 796 (#671, `5779935c6`). Each at the exact reviewed head, green CI, remerge diff empty. Checks in `%TEMP%\risu-b715\b61\pr<N>\lane-a-check.md`.
- **PR 800 (#438 W3-4, head fbba0a99b):** code identical to the Gate 2 reviewed diff; waiting for CI, then merge and remove worktree `438-w3-4` (rmdir the node_modules junction first). Tell the #438 session when merged (W3-5 next). Owed in records: correct the MC-4169 wording (lost when 438-wrapup.md was folded; Maintainer-Context still has "MC-4175 and MC-4183").
- **PRs 794 (#730) and 795 (#729) PARKED (maintainer, 2026-11-27):** Opus check [REJECT] F1: a second history path on the same property (`lowLevelAccess`/`lowLevelAccessFix`, `bias`/`biasFix`) breaks restore-to-visit-start (ok result, wrong value, false changed-elsewhere, wrong risky confirm). Reports `b61\pr794\` and `pr795\`. Plan: wait for #681 S3b to merge, then one session fixes the shared cause (paths of one property share one restore slot), reworks both PRs on top, re-gates. Second one must rebase onto the first (6 files conflict: fieldRegistry.ts plus 5 tests).
- **PR 798 (#240):** CI red only on `nexusCss.test.ts` (fixture baseline and BASE_STYLES_BLOB not re-baselined). Diagnosis `b61\pr798\diagnosis.md`; staging prompt given to the maintainer.
- **Staged, new tickets (maintainer choice 2026-11-27):** #590 S2 (MC-4230..4239, Opus), #751 (MC-4240..4249, Opus), #508 (MC-4250..4259, Sonnet). **Next free session block: MC-4260.** #684 S6 is NOT startable: S6a edits history-core files and serializes with S7-1 and S3b; S6d needs S6a.
- **History-core queue after S3b:** #794/#795 rework, #708 SC-0, #684 S6a, #686 S8 (ask the maintainer who takes the slot).
- Optional follow-up not filed: Note 9 timing of the boot temp sweep on a reload with a large synthetic inlay set (PR 796 review note 3).

## Lane model since 2026-11-27 (MC-4187..4189)

- **Lane A = project manager.** It recommends the next tickets (AskUserQuestion, multiSelect) and writes one paste-ready **staging prompt** per ticket. The maintainer starts each ticket in a `claude -rc` session. Lane A does not start sessions itself.
- **Staging settles everything that crosses tickets:** file overlaps with other in-flight tickets, history-core slot ownership, merge order ("second to merge merges main first"), the model (Sonnet default; Opus only with a named trigger), the MC block and the device rows.
- **Ticket sessions are self-contained:** they run sizing, gates, build, tests, commit, push and PR, and ask the maintainer their own questions with AskUserQuestion. They keep their own resume card. They send lane A **exactly one** message, when the PR is open and Gate 2 has passed: PR number, head SHA and gate report path (MC-4188). They may end after that.
- **Lane A at merge:** run the merge recipe below. Then remove the worktree (MC-4189): `cmd /c rmdir <wt>\node_modules`, then `git worktree remove <wt>`, then `git branch -d <branch>`. Log it and archive the session if it is linked.
- **Transition:** #438, #685 S7-1 and #681 S3b were started under the old model. On resume, tell each one the new rules: one ready message, and lane A cleans up.

### Staging prompt template

> You are the ticket session for #N (yor42/RisuTanium): <title>. Model: <Sonnet|Opus, trigger>. Work only in a new worktree `claude/<ticket>` from `origin/main` (create it first; the write guard follows your cwd, #763). Follow AGENTS.md, CLAUDE.md and the `campaign-workflow` skill end to end: sizing (Tier <0/1/2>), Gate 1, build, tests and mutants, Gate 2, commit, push, PR with "<Closes|Refs> #N", Auto-fix on. Ask the maintainer every decision yourself with AskUserQuestion. Your MC block is MC-<a>..<b>, written to `Agents/mc/<ticket>.md`. Relevant decisions: <MC IDs>. Inputs: <files, specs, notes>. Do not edit: <files owned by other in-flight tickets / the history-core slot unless granted>. Merge order: <if overlapping, who merges main first>. Keep your resume card at `%TEMP%\risu-b715\handoffs\sessions\<ticket>.md`, updated after every step. When the PR is open and Gate 2 has passed, send lane A (`<lane A session id>`) ONE message: PR number, head SHA and Gate 2 report path. Send nothing else to lane A unless you need a lane A decision. Lane A merges on green CI and removes your worktree; do not merge yourself.

## Resume prompt (paste into a new lane A session)

> You are lane A, the RisuTanium orchestrator (yor42/RisuTanium). Read `C:\Projects\RisuAI\Agents\Handoffs\README.md`, then `Agents/Handoffs/laneA.md` and every file in `Agents/Handoffs/sessions/`, then each session's own card in `C:\Users\yor42\AppData\Local\Temp\risu-b715\handoffs\sessions\`, then the tail of `C:\Users\yor42\AppData\Local\Temp\risu-b715\b61\decisions-2026-11-22.md`. Work laneA.md's "Owed by lane A" list. The PR check template is `Agents/Handoffs/lane-a-pr-check.template.js`. Run `mcp__ccd_session_mgmt__list_sessions` and `gh pr list --repo yor42/RisuTanium --state open`. Continue: independently check each PR and post-gate delta (ultracode is on: a Workflow with opus-reviewer lenses and adversarial-reviewer refuters, evidence in `b61\prNNN\`); merge on green CI when the head matches the reviewed commit plus main; stage tickets with the staging prompt template (the maintainer starts them in claude -rc; ticket sessions send one ready message) and remove each worktree after merging (MC-4187..4189); file follow-ups to board 1; archive finished sessions unasked; keep these handoff files current after every event; ask the maintainer only through AskUserQuestion. Lane A was `local_82bfb88b-3952-4435-a0b2-cf8b910f33c0`. Sessions started by it report to that id. If it is gone, tell each live session your new id with SendMessage.

## Live sessions (detail in sessions/*.md)

| Ticket / stage | Session | State | Next lane A action |
|---|---|---|---|
| #681 S3b portrait (Opus) | local_ab2c23cf-06ac-4866-a38d-a21d82a9424c (681-s3b) | Designer writing the plan delta. Holds the **history-core slot**. MC-4200..4209. | Check its PR. Told to add an overlap-with-S7-1 section. |
| #685 S7-1 lore list (Opus) | local_1d1ada54-339f-4d95-ac28-73be32cfddef (685-s7-1) | Gate 1 passed in round 5 (after an advisor escalation at round 3). Building stage 1a (Sonnet coder); then 1b-1d, translator, Opus Gate 2. MC-4190..4199. Must not edit history-core. | Check its PR. |
| #438 theme packs W3 | local_d77d0d55-231f-4eac-841a-7f6f98d0857e (438-s3c-b) | W3-3 (Realm family) passed Gate 1 round 2 and is being built by a Sonnet coder. Then W3-4, then W3-5, one at a time (all edit registries/popups.ts). | Check each W3 PR. W3-5 is cleared for Studio overlap. |
| #708 Studio scripts | local_f6b79986-2a17-47ff-aa6a-4ef806e8ffd9 (708-scripts-spec) | Idle. SC-1 is merged. The next buildable stage is SC-0 (history-core, Opus), queued behind #681 S3b. SC-2b and SC-3 come after SC-0. | When S3b merges, ask the maintainer whether SC-0 starts (fresh session or this one). |

## History-core slot (one build at a time)

Files: fieldRegistry.ts, historyModel.ts, ownerHistory.svelte.ts, studioSetters.ts, objectLists.ts, objectListOps.ts, studioHistoryService.svelte.ts.
Holder: #681 S3b (MC-4186). Queue: #708 SC-0. After each merge, ask the maintainer who takes the slot next.

## Merge recipe (every PR)

1. Compare the reviewed snapshot or patch with the commit. Compare src only if the patch omits records, after normalizing trailing whitespace.
2. Run a lane A check workflow. Template: `Agents/Handoffs/lane-a-pr-check.template.js`. Edit CTX and LENSES, then pass it as the Workflow `script`. Copy the task output to `b61\prNNN\lane-a-check.json`.
3. `git merge-tree --write-tree --name-only <head> origin/main` must be clean. Check closing keywords in the body (Refs vs Closes).
4. CI green on the exact head.
5. `gh pr merge N --repo yor42/RisuTanium --merge --match-head-commit <sha>` (merge commit, never squash).
6. `git show --remerge-diff --format= <merge>` must be empty.
7. Log the merge and tell the session.
8. A records-only fix uses a PR body edit (no push), so CI does not restart.

## Owed by lane A / leftovers

- **Records PR (next batch):**
  - Fold the lane A MC entries: MC-3878, MC-3879 and MC-4170..4186 (texts in the live log). Cross-reference the session duplicates: #438's MC-4165 = MC-4175, MC-4167 = MC-4180, MC-4168 = MC-4182, MC-4169 = MC-4183.
  - Fold the merged `Agents/mc/*.md` since PR 738.
  - Add the parked auth note (`b61\records-next\parked-auth-decoupling.md`, MC-4185).
  - Move the tracked old handoffs (`Agents/Handoff-2026-10-19..10-23*.md`, `Agents/Phase2-Handoff.md`) to `Agents/Archive/`. Keep the main checkout's uncommitted edit to `Handoff-2026-10-23-laneA.md` (a copy is in `Handoffs/archive/`).
  - Regenerate Decision-Index and run a doc-verifier check before the commit.
- Lane A MC block 4180..4189 is used up (MC-4187..4189 = the lane model, 2026-11-27). Current lane A block: **MC-4220..4229, next ID MC-4220**. Granted: MC-4210..4219 to #438 (2026-11-24). Next free block for sessions: **MC-4230**.
- **Records PR also carries:** MC-4187..4189 into docs/workflow (routing.md session model, records.md reporting rule, ownership.md cleanup), the campaign-workflow skill, and the staging prompt template; and the new MVP baseline in Live-State once the maintainer gives the build commit and sha256.
- #349 tracker comment (accepted NOT-RUN rows).
- 44 `running` rows in Agents/Workflow-State.json: check each owner before finishing any.
- Stray untracked `docs/design/studio/SCRIPTS_SPEC.md` in the main checkout (SHA 0C16A150...). The spec is merged through PR 744. Ask before deleting it (destructive cleanup).
- Worktree `records-1124` (PR 738 merged): remove it with `cmd /c rmdir` on its node_modules junction first, then `git worktree remove`.
- Held tickets #686 and #688. #654 waits for #438 and #751.
- The main checkout is at `e9c732067`, 235 commits behind origin/main. Do not trust its working tree for src facts. Use `git show origin/main:<path>` or a scratch archive.

## Backlog filed 2026-11-24 (after MVP blockers and performance work, MC-4185)

#767 (Vertex preview mints a token), #768 (Vertex token service, blocked by #767), plus audit notes on #540, #153 and #152. #762 (flaky packSafeOrder), #763 (write-guard cwd), #764 (HypaV3 pill covers the save-problem button), #752, #753, #754.

## Maintainer rulings today (all in the live log)

MC-4170..4186. The ones that matter for current work:
- MC-4179: S7-1 runs as a fresh Opus session.
- MC-4180: no parts on the shared panels.
- MC-4181: SC-1 took the history-core slot.
- MC-4182: no parts on RealmLicense.
- MC-4183: DV-W33-6 is test-only.
- MC-4184: the token chip on the 배경 HTML form is an accepted spec deviation.
- MC-4185: auth follow-ups go to the backlog.
- MC-4186: S3b, Opus, holds the slot.
- #685 S7-1 recorded its own maintainer answer as MC-4192.

## Standing rules that bit today

- **Handoff upkeep (maintainer, 2026-11-24):** update this file and `sessions/*.md` in the same turn as every log entry. Every new session brief says: "keep your resume card at `%TEMP%\risu-b715\handoffs\sessions\<name>.md`, updated after every step". All four live sessions were told on 2026-11-24.

- Sessions must run inside their own worktree, or the write guard refuses their coders (#763). Sessions grant exact files when it happens.
- `start_session` fails while the maintainer is on Remote Control. Ask them to switch to desktop.
- The `session` field of an archive call must be passed exactly as quoted. Remove the node_modules junction with `cmd /c rmdir` first.
- Log MC IDs only from lane A's own block. Never reuse a session's block.

## Update 2026-11-27 (later)
- Merged: #800, #798 fix, #802 (#637 Kotlin CodeQL, merge 146282f72; #637 stays open: maintainer dispatches CodeQL once on main, then lane A triages Kotlin alerts).
- #801 (#681 S3b): REJECT round sent (test-only: two tests, X1/X1b red, DV-B1 Note 9, CI green). Waiting for the session's ONE message with new head SHA; then delta re-check and merge, remove worktree .claude/worktrees/681-s3b-5dc4ff, branch claude/681-s3b; then ask who takes the history-core slot.
- #452 closed as shipped; remainders split to #803 (paper texture) and #804 (Node release at ~80%). MC-4280..4289 unused.
- Briefs for external sessions in %TEMP%\risu-b715\b61\briefs-1127ext (#637 done, #591, #452 item now obsolete).
- Next free MC session block: MC-4290.

## Update 2026-11-27 (evening)
- Merged: #801 (#681 S3b, d2a7b089e), worktree git entry removed; empty dir .claude/worktrees/681-s3b-5dc4ff held open by a process, delete later.
- CodeQL manual run on 146282f72 green, 0 java-kotlin alerts; Kotlin extraction count unproven (follow-up: fail the job if extracted Kotlin files = 0). #637 stays open, closing is the maintainer's call.
- History-core slot: held by the #794/#795 rework session (MC-4290..4299). Order: shared restore-slot PR (branch claude/794-795-restore-slot), then 794, then 795. Prompt: %TEMP%\risu-b715\b61\briefs-1127ext\stage-794-795-rework.md. Other history-core queue: #708 SC-0, #684 S6a, #686 S8 (held).
- PR 805 (#591, Antigravity): maintainer chose scrim ~70% instead of 90%; waiting for new head SHA, then delta check and CI; Note 9 home-500 row owed; Closes #591 is the maintainer's call.
- Next free MC session block: MC-4300.
- Standing preference: every brief/staging prompt is also pasted inline in chat, copy-ready.

## Update 2026-11-27 (night)
- Merged: #805 (#591, 1eee192ef, scrim kept at 90% by maintainer, AA measured; Note 9 home-500 row owed; #591 open), #806 (#438 W3-5, 63f72b3d7).
- Staged by maintainer: #598 (MC-4300..), #221 (MC-4310..), #721 (MC-4320..), #616 (MC-4330..), #688 ChroMemory S3 (MC-4340..4349; hold lifted by maintainer; sizing checks overlap with #153/#540 and #616 send path). Next free MC block: MC-4350.
- #798 and S3b sessions archived. Empty dir .claude/worktrees/681-s3b-5dc4ff still held by a process; retry delete later.
- ChroMemory remainder: S5 notes (ltmData v1) and gated S6/S7 have no issue; file only if maintainer wants.

## Update 2026-11-27 (late night)
- Merged: #807 (#221, 928173aef), #808 (#598, 88d7ffb00, closed #598), #809 (shared restore slot, c00876139; #730/#729 open), #811 (#616, 41ee73703; Note 9 row D-1 owed; #616 open).
- Running sessions: #794/#795 rework (rebasing 794 then 795, history-core slot), #688 S3 (MC-4340..), #721 (stopped for maintainer decisions, MC-4320..), #438 W3-6, and three new: #804 (MC-4350..), #768 (MC-4360..), #770 (MC-4370..). Next free MC block: MC-4380.
- Archived by maintainer: #598, #221, #616, #591/#637 Antigravity, #798, S3b sessions.
- Owed Note 9 rows: #591 home-500, #598 redraw survival, #221 3000-row open time, #616 D-1.
