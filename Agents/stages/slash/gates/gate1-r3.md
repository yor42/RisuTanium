[EDITORIAL]

# Gate 1 round 3, #1386 slash command engine, plan v4, opus-reviewer, 2026-12-05

## Summary

Plan v4 resolves N1 (the only round-2 SUBSTANTIVE finding), N2..N7 and the R31 fold-in. I checked each against source. The new `RunShared` object is the right shape for the round-2 structural seam. Every ask now tests `shared.origin`, the outermost run's origin, which matches R12. The plan goes beyond the round-2 suggestion (`ctx.origin`) in the right direction: `/trigger` starts nested runs with `origin: subject.origin` (`command.ts:358`), so after a composer `/new` a nested run's own origin is the new chat. The extra mutant M3b.19 and the third T3b.16 row cover this.

The revision introduces no SUBSTANTIVE defect. Three EDITORIAL findings follow, all wording or carry-over gaps:
- E1: the ask-memo key (`source\0line`) does not say which "line" it means. Check 3 also does not exclude `askEach` entries. Under a whole-effect-line reading, a repeated `/persona x | /new` line would create chats on one yes, which defeats R31. The plan's own structures and I6 point to the safe reading, so this is a wording pin plus one test row.
- E2: the condensed S5 share list dropped `recursion`, which v3 had and round 2 accepted.
- E3: I10's "never before its posting run returns" is wider than the mechanism provides.

None of these needs a fifth plan revision. Each can go as one line into the S3b or S5 stage brief, as N5 did. There is no SUBSTANTIVE finding in this round, so the substantive-reject streak stops at two and no advisor escalation is due.

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\slash-plan`, HEAD 2c4aa300128b, `git status --short` shows 0 entries. Drift: origin/main is now a197f7f64 (#1393 Lore Plus). Since e0f89959b, its `src` diff touches lore, ChroMemory UI and locales. In `index.svelte.ts` it changes only the lore-recall gate in `sendChatBody`, not the `sendChat` `finally`. No plan premise is affected. All findings come from reading source and from a v3/v4 text diff. No tests, mutants or probes were executed.

## Findings

### E1 EDITORIAL, known-limitation (carry into the S3b brief). Plan S3b "Trigger ask" checks 3 and Yes; I6; T3b.17; M3b.20
**What the plan says:**
- The yes is stored as `source\0line` unless the entry has `askEach`.
- Check 3 ("`shared.asks` has `source\0line`: true") runs for every asking entry, `/new` included.
- The plan does not define `line`: the asking command's own resolved segment, or the whole effect value.

**Why it matters:** read as the whole effect line, R31 fails.
1. A trigger line `/persona x | /new` runs. The persona prompt gets yes, which stores `source\0/persona x | /new`.
2. `/new` then hits check 3 and creates a chat without asking.
3. When the line repeats in the same run (a loop, or a second effect), both commands are covered again. One yes creates N chats, which is exactly what R31 forbids.

**Why EDITORIAL rather than SUBSTANTIVE:** the plan's structures point to the segment reading, and I6 states the invariant outright ("`/new`: for that one invocation"):
- The handler calls `ctx.ask(entry, resolvedLine)` from inside `processCommand`. That function sees only its trimmed segment (`command.ts:99`, `:112`).
- The `line` object (`subject, hint, ownsWindow, failedAt, ran, switchTo`) carries no whole-line text.
- R26 equates "the command" with "(resolved line)".

**Test gap:** T3b.17 and M3b.20 use two single-`/new` lines, so they would not catch a coder who takes the other reading.

**Brief edit:**
- State that `line` is the asking command's own resolved segment.
- State that an `askEach` entry skips check 3.
- Add a T3b.17 row: a trigger run with `/persona x | /new` twice gives one persona prompt and two `/new` prompts.
- Add a mutant: "check 3 consulted for `askEach`, key = whole effect line".

### E2 EDITORIAL, known-limitation (carry into the S5 brief). Plan S5 "Command expansion", "Limits"
**What changed:** v3 said "The nested line shares `line`, `recursion`, `signal`, `source`, `asks` and the pipe". v4 says "shares `line`, `signal`, `source`, `shared` and the pipe". So `recursion` is gone. `processMultiCommand` defaults to `ctx.recursion ?? { count: 0 }` (`command.ts:97`).

**Consequence:** an expansion line built from this list resets the `/trigger` nesting count. That contradicts I1 ("`recursiveCount` and nesting limits unchanged") and the Limits sentence "trigger nesting limits still bound the work". Termination still holds, because the expansion budget (16 per outermost run, depth 3) caps it. So this is a lost guard, not a hang.

**Brief edit:** restore `recursion` to the share list.

### E3 EDITORIAL, known-limitation. Plan I10, S3b "Trigger follow-ups", M3b.22
I10 says "a trigger follow-up never before its posting run returns". The mechanism only removes the post-time drain. Any other release notification for the same chat key still drains the slot:
1. A manual trigger from a message button holds only a `beginWork` registration. That takes no unit (`activeUnits.ts:3-8`), and `starterRefusalIn` does not read registrations (`sendAdmission.ts:50-59`).
2. So the user can send in that chat while the trigger awaits a later effect.
3. That send's `finally` notifies, and the posted slot runs before the trigger run returns.

This matches R17 ("when that chat's current send ends"), so the behaviour is acceptable.

**Edit:** narrow I10 to "a trigger post never drains by itself; the posting run's creator drains on return, as does any release in that chat". Alternatively, record it as R-p's sibling.

## Round-2 findings: disposition check

| item | plan v4 claim | verdict | evidence |
|---|---|---|---|
| N1 | Check 4 reads `shared.origin`. Toast names the origin chat. Prompt names the subject chat when it differs. T3b.16 has three rows. M3b.18 and M3b.19 added. | RESOLVED | Live trigger runs always carry `origin`: `RunTriggerLiveArg.origin: Origin` (`triggers.ts:1070-1084`). A display run without one gets no command context (`:1205-1208`). So `runTrigger`'s `arg.shared ?? (arg.origin ? createRunShared(arg.origin) : null)` creates one object per outermost live run. Non-test `runTrigger(` callers (13): the outermost ones pass `origin` (`index.svelte.ts:706`, `:871`, `:1988`, `:3377`, `:3561`; `sendCharacterMessage.ts:42`; `messageActions.svelte.ts:190-196`; request runs). The nested ones are `command.ts:355`, `triggers.ts:1568`, `:1989`, all named in the carriage list. The display caller `scripts.ts:454` passes no origin. `isChatOnScreen` covers a hidden page (`chatOnScreen.svelte.ts:49-66`). M3b.19 is killed only by the composer `/new \| /trigger t` row, because in a top-level trigger run `ctx.origin === shared.origin`, and the plan says so. |
| N2 | Rationale rewritten. Notification after `settleSendChatCall`, before `announceReply`. M3a.7 withdrawn. M3a.9 killed by T3a.9(a). | RESOLVED | Finally order (`index.svelte.ts:507`, `:512`, `:514`, `:519`, `:524`): `releaseUnit`, then `active.release`, then `rerunDeferredApply`, then `settleSendChatCall`, then `announceReply`, all synchronous. With `sendChat` called directly (no composer window), a synchronous drain at the notification point would pass `starterRefusalIn` (unit released; `sendAdmission.ts:36-59`) and call `regenerateNewest` before `announceReply`. So T3a.9(a) discriminates, given the fixture does not open a composer window. Stage-brief note: T3a.9(a) needs a selected chat and no composer window for the kill to hold. |
| N3 | One `RunShared` by reference. S5 draws `expansions` and `depth` from it. S5 lists `runShared.ts`, not `triggers.ts`. | RESOLVED, apart from E2 | Nested starts copy `recursiveCount` by value and pass `signal` and `ownsWindow` through (`triggers.ts:1568-1578`, `:1989-1999`; `command.ts:355-362`). Keeping `shared` in a local is justified by `arg.recursiveCount ??= 0` writing to the caller's `arg` (`triggers.ts:1111`). M3b.11 covers "created afresh in a nested run". |
| N4 | `EXCLUDED_BY_NAME` entry, T5.12 pin, M5.23 | RESOLVED | origin/main `settingsFields.ts:189`, `:214` (`utilityMcpServers`), `:224` (`...EXCLUDED_BY_NAME` feeds `EXCLUDED_FIELDS`) |
| N5 | Known limitation per stage brief. P1 and P2 refreshed. Step appended after `confirmOmitMcpServers`. | RESOLVED | origin/main `backuplocal.ts:1160`, `:1267`. Further drift to a197f7f64 is premise-neutral (see Summary). |
| N6 | `src/lib` survey is an S3b entry condition, with fallback and test row | RESOLVED | Plan S3b "Entry condition", Open items. Per the brief, not a blocker for this docs-only PR. |
| N7 | R-m reading. Trigger follow-ups drain when the outermost run returns. String-only `description`. | RESOLVED; see E3 for the I10 wording | `starterRefusalIn` does not read `beginWork` registrations (`chatOrigin.ts:965-1000`, `activeUnits.ts:3-8`). So a button-started trigger with nothing busy drains on its creator's return, and the regenerate is admitted by `enterTree` (`composerActions.svelte.ts:594-618`). M3b.16 and M3b.22 discriminate as stated. Order check: the creator's `finally` queues the microtask before the async return settles. Inside a composer line, the drain therefore runs before the composer's `window.close()` and keeps the slot (`composerWindowFor`), and the close wakes it again. This is correct. |
| R31 | `askEach` on `/new`, T3b.17, M3b.20, M3b.21. Replaces R-m and NQ2. | RESOLVED under the segment reading; see E1 | |
| E1 (round 1) status line | `STATUS: PLAN READY` | RESOLVED | plan line 1 |

## Rebuttals from the previous round
- **N1, "strengthened beyond the verdict's `ctx.origin`".** ACCEPTED. `/trigger` passes `origin: subject.origin` (`command.ts:358`). After a composer `/new` that is the off-screen new chat, so testing the outermost origin is necessary, not just stricter. R12 is not narrowed.
- **F5 "correction" withdrawn.** ACCEPTED. The round-2 NOT ACCEPTED stands, and the v4 rationale now matches source.

## Revision diff check (v3 → v4)
`diff -u plan-v3.md plan-v4.md`: 765 lines, 426 removed and 201 added. Most of the change is condensation: list items folded into sentences. I compared each removed v3 mechanism bullet with its v4 counterpart. Dropped or changed content:
- **S5 nested-line `recursion`: dropped (E2).**
- S5 "inside its segment it is parsed by that command's rules, then CBS": dropped. S1 still says name-taking commands apply CBS after the quote strip, so the order is recoverable. Not raised.
- The v3 validation note on `.` and `:` (advisor M8 rationale) was dropped. The regex is unchanged. Not raised.
- The v3 S1 note that the composer already requires a leading `/` was dropped. It was informational. Not raised.
- D3b "trigger `/model x` asks" was replaced by "trigger `/new | /persona x` asks twice naming the origin chat". T3b.11 still covers the `/model` ask. Not raised.

All accepted sections otherwise keep their mechanism.

## Evidence (source reading; nothing executed)
- Snapshot: `git rev-parse HEAD` gives 2c4aa300128b070a0f152c5667d338c3431a886c, and `git status --short` gives 0 entries (worktree `slash-plan`). `git rev-parse origin/main` gives a197f7f64.
- Drift: `git diff --stat e0f89959b a197f7f64 -- src` covers 21 files. `git diff e0f89959b a197f7f64 -- src/ts/process/index.svelte.ts` changes only the lore-recall gate.
- origin/main: `git grep` for `EXCLUDED_BY_NAME` and `utilityMcpServers` in `settingsFields.ts`, and for `confirmOmitMcpServers` in `backuplocal.ts`.
- Source: `src/ts/process/command.ts:22-127`, `:345-367`; `src/ts/process/triggers.ts:1060-1219`, `:1545-1585`, `:1983-2001`; `src/ts/process/chatOnScreen.svelte.ts:40-66`; `src/ts/process/sendAdmission.ts:1-60`; `src/ts/process/activeUnits.ts:1-97`; `src/ts/process/chatOrigin.ts:955-994`; `src/ts/process/composerActions.svelte.ts:370-376`, `:590-618`; `src/ts/process/index.svelte.ts:472-531`; `src/ts/process/messageActions.svelte.ts:170-209`; `src/ts/process/scripts.ts:448-463`.
- Grep `runTrigger\(` in `src`, excluding tests: 14 matches (13 calls plus the definition), all listed. COMPLETE for that pattern. Grep `processMultiCommand\(`: 3 callers plus the definition, matching P13.
- Plan inputs: `plan-v4.md`, `plan-v3.md`, `gate1-r2-result.md`, `rulings.md`, `advisor-result.md` (M5, PB2 wording), `plan-v2.md:91`.

## Simpler path (advisory, MC-777)
- **E1:** the ambiguity comes from giving `/new` a different memo rule than the other asking commands. The simplest mechanism is one rule: an `askEach` entry neither reads nor writes the memo. With that rule, the key's line granularity no longer matters for `/new`.
- **Otherwise none found.** `RunShared` is already the minimal carriage, and the release listener plus microtask is the simple form.

## Open items
- None for the maintainer.
- For the Orchestrator: put E1 and E2 into the S3b and S5 stage briefs (or a v4.1 touch-up), and E3 as an I10 wording fix. The round count continues. This round has no SUBSTANTIVE finding, so the substantive streak ends at two.

## Artifacts
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\slash\gate1-r3-result.md` (this file)
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\slash\r3-v3v4.diff` (scratch text diff of plan v3 against v4)
- No repository writes. Git use was read-only: `rev-parse`, `status`, `diff`, `grep`.
