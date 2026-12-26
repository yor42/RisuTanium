[EDITORIAL]

# Re-check of PR #3018 (#2961 part 2): fix commit and merge of main

Commit read: 26d5fbccbb573dd09a2c49f774ad72e78fb2c0c2 (first parent b96f6480d, second parent d62b8090d = origin/main at the time of the check). PR head on GitHub is the same commit; OPEN, MERGEABLE. `git status --porcelain` was empty after the test run.

## Summary

No SUBSTANTIVE finding in the fix commit or the merge. One EDITORIAL item is still open from Gate 2 round 1 (the PR body). CI was not checked.

## Findings

### E1 (carried from gate2-r1.md): EDITORIAL, before merge. The PR body is still the draft

`gh pr view 3018` still says "Draft for CI. Work in progress, not reviewed. Four guards of the reader ... fail on this commit". That is no longer true, and the list of what the body lacks in gate2-r1.md E1 applies (release note MC-16681, damage risk MC-16684, `Closes #2961`, limitations, the D1 cost figures). No effect on behaviour.

gate2-r1.md E2 (three comment and export points) is fixed by b96f6480d.

## Question 1: the fix commit (`git diff abd9f2a6d 26d5fbccb^1`)

- **Scope: as described.** Three files. `altShare.ts` changes a comment only. `chat.ts` changes two comments and drops `TodayAltUnit.prewritten`. The test file gains one case.
- **Stored bytes and decisions: unchanged.** `body` and `text` are built exactly as before; `prewritten` is still passed to `canonicalJson`, only no longer returned. Nothing in `src` or `Agents/Tools` reads the dropped field (the users of `todayAltUnits` are `split.ts`, which takes `body` or `text`, and one test, which takes `body`).
- **New comments: true.** The bytes of the shared form come from the records alone; which form a chat gets is decided in `altRefsOf`, which also looks at the previous units. `todayAltUnits` uses `greedyGroups`.
- **W8 and mutant O1: it should kill it (judged from code; you are running it).** In the kept path `altRefsOf` puts `counts[k]` into the Ref. The case boots a store whose Refs carry the counts of `todayUnits`, not of the writer, and asserts that at least two counts differ. Under O1 some Ref then differs in its count. The verdict compares the entry including `alt[..][3]`, so `expect(whole.verdictOf(slot)).toBe('clean')` should fail first. The other fixtures are not needed for this.

## Question 2: the merge

- **Resolution: nothing was resolved by hand, and nothing wrong.** No file is changed both by main (since b10ed3a50) and by the branch. `git show --remerge-diff 26d5fbccb` shows no difference from the automatic merge. `git patch-id` of `b10ed3a50..b96f6480d` and of `d62b8090d..26d5fbccb` is the same.
- **`process/memory` and `chatTree.ts`:** no change on main.
- **Consumers new on main: none that the writer or `chat-alt-shared` did not account for.**
  - #2650 (`peerReads.ts`, `fastForward/index.ts`, `saveLoop.ts`): reads the peer's manifest and config unit only, plus `encoder.acknowledged()`, which returns the held encoding with no side effect. It reads no shard, chat or type 25 unit and writes nothing. A converted store changes nothing for it.
  - #2586 TS (`snapshotRoot.ts`, `syncNative.ts`, `syncSupersede.ts`, `syncRun.ts`, `syncSession.ts`): adds `max.deleteRules`, reads `max` before the shape, adds sweep and clean-up commands. The manifest and its `req` are carried as before. Type 25 is a known unit type. `portable.ts` and `pullCommit.ts` are unchanged on main.
  - #2586 Rust (not in your path list, read because the sweep deletes files): the sweep's walk (`gc/mark.rs`) scans only parent and bucket objects for 52-character oids and Ref tuples. A type 25 unit has no walkable Ref, so `portable.ts` keeps it as a leaf (kind 1), which the walk does not parse. Pool units are named by the `alt[]` Ref tuples of the shard, the existing spelling, so the sweep marks them as live. The 16-character item ids inside a refs unit cannot be taken for oids. `KNOWN_UNIT_TYPES` is 1..=33 and includes 25. No new `DELETE_RULES` case arises from the writer.
  - Other main changes (studio history, reminders, Claude stream, VN emotion, Node voice, grants, folder and notification fixes): a grep of the added lines for `alt`, `altRefs`, `req`, `SplitChat` and `store2/` imports found no reader of stored chat Refs. The in-memory `Chat.alt` is not changed by this PR, so in-memory consumers are unaffected either way.

Behaviour findings from the merge: none, so there are no steps, likelihood or loss to state.

## Maintainer questions

None.

## Executed

| What | Result |
|---|---|
| vitest through `lightrun.mjs`, `--maxWorkers=2`: `syncVectors`, `syncMarkShape`, `snapshotRoot`, `syncSupersede`, `portable`, `syncDiff`, `ffAssistantGrants` | exit 0, 7 files, 364 tests passed |
| `git diff`, `--remerge-diff`, `patch-id`, grep over `src`, `src-tauri/src`, `server` | as above |

These tests do not prove a sync pull of a converted chat: the sync fixtures I looked at (`syncTreeFixture.ts`) hold kept rerolls without memory, so they stay in today's form. That path was read, not run.

## Only read

The Rust sweep and root check (no cargo run), the portable build's leaf handling, W8 against mutant O1, the writer and reader tests (you are running them).

## Not checked

`pnpm check`, build, full suite, CI status, any device or server run, the Rust tests. Nothing in the repository, git or GitHub was changed; the only file written is this report.
