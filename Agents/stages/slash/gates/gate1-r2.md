[REJECT]

# Gate 1 round 2, #1386 slash command engine, plan v3, opus-reviewer, 2026-12-05

## Summary

Plan v3 resolves all five round-1 SUBSTANTIVE findings (F1..F5) and all five advisor plan-blockers (PB1..PB5) in substance. I checked each against source; see the disposition tables. R31 fits the memo mechanism with a small, local change.

The revision introduces one new SUBSTANTIVE defect:
- N1, S3b ask check 4. The on-screen test reads `line.subject.origin`. After `/new` or `/chat` in a trigger line, the subject is by construction a chat that is not shown (I8). So every asking command after `/new` or `/chat` in a trigger line is auto-denied, with a toast that names the wrong chat. R12 ties the auto-deny to the origin chat.

The fix is one sentence plus one test row and one mutant. The mechanism does not need to change.

Six EDITORIAL findings follow:
- N2: the M3a.7/M3a.9 kill rationale is wrong; both mutants are probably equivalent as designed.
- N3: the `recursion` object is not shared across `/trigger`, so the S5 budget and the S3b memo need carrying by reference, and S5's file list lacks `triggers.ts`.
- N4: follow the `EXCLUDED_BY_NAME` house convention.
- N5: premises are stale against current origin/main.
- N6: make the `src/lib` `chatPage` survey an S3b entry condition.
- N7: state the R21 reading for `/new | /foo`, plus two small edge notes.

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\slash-plan`, HEAD 2c4aa3001, `git status --short` empty. Drift was checked against origin/main e0f89959b. All findings come from reading source. Nothing was executed: no tests, no mutants, no scratch probes.

## Findings

### N1 SUBSTANTIVE, fix-in-this-PR. Plan S3b "Trigger ask" check 4, I6, A9, T3b.10
Check 4 reads `!isChatOnScreen(line.subject.origin)`. Three facts make this a dead path:
- S3b `/new` and `/chat` move `line.subject` to the created or picked chat.
- I8 says the shown chat never moves mid-line. The switch happens only at line end.
- `RunSubject.origin` is the subject's own origin (`chatOrigin.ts:342-343`), and `isChatOnScreen` compares against the shown chat (`chatOnScreen.svelte.ts:61-65`).

So after a trigger-run `/new` or `/chat`, check 4 is always true for any later asking command in the same line. Examples: `/new | /persona Bob`, `/chat b | /model x`, `/new | /new` (relevant under R31).

Consequences:
- The command is auto-denied without a prompt.
- R23's toast names the new chat as "not on screen" while the user is looking at the origin chat.
- R25 means nothing is remembered.
- The line returns `false`, so R21 skips the switch. The new chat exists but is never shown.

R12 says "If the origin chat is not on screen or the app is hidden: auto-deny". `/model`, `/preset` and `/persona` are not tied to any chat.

Required plan edit:
- Test the trigger's origin chat (`ctx.origin`, the chat the run fired in) for check 4, and name that chat in the toast.
- The prompt template may also name the subject chat when it differs.
- Add a T3b.10 sibling: trigger `/new | /persona x` with the origin on screen asks, and off-screen auto-denies.
- Add a mutant "on-screen test reads `line.subject`" that the sibling kills.

If the designer intends the stricter subject test, that narrows R12 and R14 for triggers. It then becomes a maintainer question, not a silent default.

### N2 EDITORIAL, fix-in-this-PR. Plan S3a Wake, T3a.9, M3a.7, M3a.9, F5 disposition
The rationale behind the "correction to Gate 1's simpler path" and the two mutant kills relies on a gate that does not exist:
- `drainFollowUp` checks `starterRefusalIn`. That reads `activeUnits`, `nativeReplyRunsInNow` and `composerWindowFor` only, and never registrations or `isBusyIn` (`sendAdmission.ts:36-59`).
- `regenerate` is gated by `enterTree`, which uses `starterRefusalIn` and `beginWork`. `beginWork` does not refuse on a live registration (`composerActions.svelte.ts:594-618`, `chatOrigin.ts:965-990`).
- In `sendChat`'s `finally`, the unit is released at `index.svelte.ts:512`, before `rerunDeferredApply` (`:514`) and `settleSendChatCall` (`:519`). Everything runs synchronously from `:476` to `:529`.

Consequences:
- A microtask queued at the `rerunDeferredApply` site runs after `settleSendChatCall` anyway. M3a.7 (wake at that site, microtask kept) behaves the same as the plan's placement.
- M3a.9 (synchronous drain) is said to fail because "the closer's registration is still open, so the action is refused and the slot spent". But registrations are not read, and the plan's own drain keeps the slot on refusal (E7).

The placement after `settleSendChatCall` is fine. Only the reason and the kill claims are wrong.

Required plan edit:
- Replace the T3a.9 assertions with ones that discriminate.
  - For M3a.9, one option is that the follow-up's generation starts only after `announceReply` (`:524`). The source comment there requires the chat to no longer read as writing when the chip appears. Another option is that a release from inside a tracked context leaves no dependency.
  - Otherwise, drop M3a.7 and M3a.9 as equivalent mutants.
- Remove "while `isBusyIn` is still true" as the reason.

### N3 EDITORIAL, fix-in-this-PR. Plan S5 Expansion "Limits", S5 Files, T5.5, M5.4. Also S3b memo "shared into nested runs like `recursion`"
`recursion` is shared by reference only within one run:
- `commandContext()` builds a fresh `{get count, set count}` over `arg.recursiveCount` for each effect (`triggers.ts:1205-1219`).
- `/trigger` passes `recursiveCount: recursion.count` by value into the nested `runTrigger` (`command.ts:349-362`).

So "counted on the shared `recursion`, so `/trigger` nesting shares the budget" does not hold as written. T5.5's "shared through `/trigger`" cannot pass unless the budget is carried on `RunTriggerArg` through `/trigger`, `runtrigger` and `v2RunTrigger`. S5's expected files omit `triggers.ts`.

The same holds for the S3b ask memo. "Like `recursion`" would copy it; R26's "denies the rest of that run" needs one object by reference. S3b does list `triggers.ts`, and T3b.9 with M3b.11 would catch a copy.

Recommended edit: one run-shared object (`{ asks, expansions, depth }`) carried by reference on `RunTriggerArg`, added in S3b, with S5 drawing its budget from it. Termination does not depend on this: depth and the trigger nesting limits still bound the work.

### N4 EDITORIAL, fix-in-this-PR. Plan S5 "Unchanged: ... `settingsFields.ts`", T5.12
The allowlist does exclude the field on both sides (`settingsFields.ts:6-10`). But fork-only fields are also listed by name in `EXCLUDED_BY_NAME`:
- `chatDrafts`, `utilityConversations` and `utilityLibrary` (`settingsFields.ts:189-213`);
- `utilityMcpServers`, added on origin/main by #1392.

Tests pin those names (`settingsExcludesSkillLibrary.test.ts:32-33`, `chatDraftsRtb.test.ts:67`). Add `slashCommands` there, and have T5.12 assert `EXCLUDED_FIELDS` contains it. This is documentation and a test pin, not a behaviour change.

### N5 EDITORIAL, known-limitation (stage briefs). Plan Premises P1 and P2, S4 and S5 file lists
origin/main moved from 2c4aa3001 to e0f89959b (#1392):
- `confirmForkOnlyLeaveOut` now has fourteen per-kind steps, the last being `confirmOmitMcpServers`.
- `BinLeaveOutEntry` gains `mcpServers`.
- The `applyImportOverlay`, `prepareImport` and `StreamPrepareRequest` Pick lists gain `utilityMcpServers`.
- S4's `utilityConversation.svelte.ts` (+129 lines) and `workspaceclient.ts` changed. `runSkillCandidates`, `resolveRunSkill` and `readSkillTool` still exist (`git grep` on origin/main).

The plan already says each stage's base is origin/main at stage start, so stage coders must re-read these premises there.

Informational: for the analogous config-root field `utilityMcpServers`, #1392 added a REQ token and a presence check (`split.ts` `mcpServersPresent`), so older builds open the store read-only. R9 rules no token for `slashCommands`, and R-h records the downgrade consequence. That is consistent with the ruling, and no action is needed unless the maintainer wants the two fields to match.

### N6 EDITORIAL, fix-in-this-PR. Plan Open items "Optionally, a `src/lib` survey", P10 PARTIAL, T3b.14
Make the `src/lib` survey of `chatPage` numeric indices held across an `await` an S3b entry condition rather than optional. The advisor put investigation 2 before S3b.

`keepChatPageOf` keeps `chats[chatPage]` correct for live readers. It does not protect a caller that cached the index before an await, and a trigger `/new` can unshift during one.

If any holder is found, apply the advisor's fallback: refuse trigger `/new` during that holder, or re-resolve by identity.

### N7 EDITORIAL, fix-in-this-PR or known-limitation. Plan S3b switch rule, T3b.6, I9, S3b trigger follow-ups
- **R21 reading.** For `/new | /foo` (an unknown name, so `failedAt` is not set), T3b.6 puts back `''` through the existing `record.wrote` rule. Literal R21 ("the typed line goes back"), with R28, would put back `/foo`. A typo such as `/new | /sned hi` loses the typed tail. State this reading in Risks; ask the maintainer only if a different outcome is wanted.
- **Trigger follow-up with nothing busy.** A trigger follow-up posted with nothing busy drains at once. Example: a manual trigger from a button that holds no unit or window. The regenerate then runs while the same trigger run is still executing later effects. R17 speaks of "when that chat's current send ends". Note this as a limitation, or drain only after the top-level run returns.
- **Non-string `description`.** Help tail and autocomplete should read `description` only when it is a string, because readability checks only `name` and `expansion`.

## Round-1 Gate 1 findings: disposition check

| item | plan v3 claim | verdict | evidence |
|---|---|---|---|
| F1 | `confirmOmitSlashCommands` in `perKind`, summary kind with unreadable count, T5.9 three paths, M5.8-M5.10 | RESOLVED | Both exporters call `confirmForkOnlyLeaveOut` (`backuplocal.ts:1740`, `:2141`). A single `exportCopyOf` holds the deletes (`:273-342`). The MCP precedent on origin/main has the same shape. |
| F2 | non-array container kept, read-only editor, field-preserving edit, rename writes `name` only (R30), M5.12-M5.16 | RESOLVED | The overlay precedent keeps verbatim (`importTree.ts:304-311`). R30 confirms rename. |
| F3 | 10 plus `setinput`, `noteWrite` before first await, reproducers per new writer, M1.5, M3a.4, M3b.7 | RESOLVED | `noteWrite` sits before dispatch and before any await (`command.ts:123-127`). The composer consume rule is at `composerActions.svelte.ts:380`. |
| F4 | read `chats[chatPage]` just before the unshift, `keepChatPageOf` for every owner, T3b.2, M3b.3, M3b.4 | RESOLVED | `chatOpen.ts:65-72`. Same pattern in `chatOrder.ts:231-235`. `createNewChat` unshifts on the same proxy (`characters.ts:86-110`). |
| F5 | no effect; release listener, then `queueMicrotask` drain | RESOLVED in mechanism. Rationale and kill claims wrong (N2). | `generationOwnership.svelte.ts` imports nothing (`:1-14`). The composer `finally` ends with `lock.release(); window.close()` and nothing after it (`composerActions.svelte.ts:485-512`), so the microtask runs after the closer's `finally`. |
| E1 | status, switch rule, R22 path | RESOLVED except that line 1 still reads "OPEN PRODUCT QUESTIONS". NQ1 and NQ2 are now answered by R30 and R31; the orchestrator's amendment covers this. | plan line 1 |
| E2 | keys | RESOLVED | |
| E3 | template with caps | RESOLVED | |
| E4 | R-h | RESOLVED | |
| E5 | shared splitter, T2.7, M2.5 | RESOLVED | splitter at `command.ts:72-94` |
| E6 | `allowedDbKeys` unchanged, duplicates, T5.20 | RESOLVED | |
| E7 | drain re-check keeps the slot, R-e | RESOLVED. Recovered-apply release sites exist (`index.svelte.ts` `applyRecoveredReply` `finally` blocks). | |
| E8 | declined, R-j | ACCEPTED (was EDITORIAL with a known-limitation option) | |
| E9 | D5 soft measurement | RESOLVED | |
| E10 | M3b.8, M3b.11, M3b.12, key drift moot | RESOLVED | |

## Advisor items: disposition check

| item | verdict | note |
|---|---|---|
| PB1a | RESOLVED | S4 cut, reused by S5 slots, T4.8 |
| PB1b | RESOLVED | split first, then fill inside the segment; T5.3, M5.5 |
| PB1c | RESOLVED | kind decided on the stored text; T5.4, M5.6 |
| PB1d | RESOLVED | container and record rules; T5.10, T5.11 |
| PB1e | RESOLVED | `surfaces` reserved, absent means chat; T5.18 |
| PB2 | RESOLVED in principle | Action-point ask, per-line yes. The on-screen check is defective (N1) and the memo carriage is imprecise (N3). |
| PB3 | RESOLVED by R27 | T3b.11, M3b.14 |
| PB4 | RESOLVED by R29 | `slashed` flag; T1.4 corpus includes slashless lines; T3a.10, T3b.15, T5.17 |
| PB5 | RESOLVED | S3a/S3b split, each with an opus Gate 2 and named contracts |
| OP1 | partly adopted; the reason given is acceptable | |
| OP2..OP10 | adopted as stated. OP10's sharing claim is wrong as written (N3). | |
| Investigations 1-4 | 1, 3, 4 done. 2 PARTIAL (N6). | |

## Rebuttals from the previous round
- **F5 disposition, "Correction to Gate 1's simpler path: `rerunDeferredApply` runs before `settleSendChatCall`, so the wake goes after it".** ACCEPTED as a placement: waking after `settleSendChatCall` is correct and harmless. NOT ACCEPTED as a correction, because placement at the `rerunDeferredApply` site plus a microtask is equivalent. The drain reads `starterRefusalIn`, not registrations, and the whole `finally` is synchronous (N2).
- **E8 declined as a fix.** ACCEPTED. R-j records it.
- **E3 "covers more" moot under R26.** ACCEPTED. R31 tightens `/new` further.
- **E10 key drift moot (keys are per source and per line).** ACCEPTED.

## R31 fit (orchestrator's S3b amendment)
R31 fits the memo mechanism. Check 3 already keys a yes by `source\0line`. For `/new`, the yes is consumed by the creation (not stored, or stored and deleted at the unshift), so a repeated `/new` in the run reaches check 4 or 5 again.

What the amendment needs:
- A T3b.9 case: a second `/new` in one run asks again.
- A mutant "the `/new` yes stays in the memo".
- Replacing R-m and NQ2 in the plan text.

Interaction with N1: under the plan's current check 4, a second `/new` in the same line is auto-denied, not asked. With N1 fixed, it asks, and R14 reuses the still-empty new chat if the user says yes.

## Evidence (source reading at 2c4aa3001 unless marked; nothing executed)
- Engine: `src/ts/process/command.ts:22-66` (context, `WRITING_COMMANDS`), `:68-109` (splitter, trimmed segments, `subject`, `recursion`), `:112-127` (`noteWrite` before the first await), `:172-175` (`setinput` false), `:345-362` (`/trigger` copies `recursion.count` by value).
- Composer: `src/ts/process/composerActions.svelte.ts:112-133`, `:257-395` (peek, `refuseGeneration` skipped for `/`, take, module wait, slash branch, consume rule), `:485-512` (`finally` order), `:594-618` (`enterTree` gate), `:749-793` (`regenerate`, `regenerateNewest`).
- Admission: `src/ts/process/sendAdmission.ts:36-59` (no registration read).
- Ownership: `src/ts/process/generationOwnership.svelte.ts:1-65`.
- Send `finally`: `src/ts/process/index.svelte.ts:476-530`, `:610-614`. The recovered-apply `finally` blocks precede `:738` and `:914`.
- Subjects: `src/ts/process/chatOrigin.ts:342-353` (`RunSubject.origin`), `:965-990` (`beginWork`), `:1149-1151` (`isBusyIn`). `src/ts/process/chatOnScreen.svelte.ts:61-66`.
- Triggers: `src/ts/process/triggers.ts:1128-1142` (trigger copies, module concat), `:1205-1219` (per-effect `recursion` object), `:1549-1556`, `:2057-2063`.
- Chat page: `src/ts/chatShell/chatOpen.ts:5-72`, `src/ts/chatShell/chatOrder.ts:231-237`, `src/ts/characters.ts:86-110`, `:1781-1788`.
- `.bin`: `src/ts/drive/backuplocal.ts:273-342`, `:1209`, `:1740`, `:2141`.
- Settings-only `.rtb`: `src/ts/drive/rtb/settingsFields.ts:6-10`, `:184-223`. Tests `settingsExcludesSkillLibrary.test.ts:32-33`, `chatDraftsRtb.test.ts:67`.
- Drift (origin/main e0f89959b): `git diff --stat 2c4aa3001 origin/main -- src` (67 files). Path-scoped diffs of `backuplocal.ts`, `binLeaveOut.ts`, `dataLeaveOutSheet.ts`, `split.ts`, `importTree.ts`, `importStream.ts`. `git grep` for `runSkillCandidates`, `resolveRunSkill`, `readSkillTool`, `compactNow` on origin/main: all present.

## Simpler path (advisory, MC-777)
- **N1 and N3:** the complexity comes from carrying ask state across nested runs and line-level subject switches. One run-shared object on `RunTriggerArg` (asks memo, denial, expansion budget), plus a rule that every ask tests the run's origin chat, removes both defects with less mechanism than the plan describes. No rewrite is needed.
- **Follow-ups:** the release-listener and microtask design is already the simple form.
- **Persistence:** config-root carriage plus the existing delete, overlay and allowlist trio is minimal. None simpler found.

## Open items
- None for the maintainer, unless the designer keeps the subject-based on-screen test (N1). That would need a ruling narrowing R12 for lines after `/new` or `/chat`.
- The revision count continues. This is the second consecutive SUBSTANTIVE rejection. The mechanism does not need reconsidering; N1 is a one-line rule correction.

## Artifacts
- This file only. No repository writes, no scratch probes, no git or index operations beyond read-only `git diff`, `git grep`, `git log` and `git status`.
