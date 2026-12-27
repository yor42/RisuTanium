[EDITORIAL]

# Gate 1, plan r1 for #3051

Read at commit f477d339b85ed99f4c37a209f2f3af209b20a89f (application code = 696aac776), clean worktree, Windows, nothing changed in it.

## Summary
- **Data safety holds.** I found no edit that the judge of part 1 or part 2 passes. Source reading and a random-edit run (295 "only opened" verdicts, 0 wrong) agree.
- The change of `expect` to `build.state` is safe up to the commit.
- **Two writes that opening makes are missing from the plan** (E1, E2). Both only cause a false "changed": a needless upload or a needless question, never a loss. PC-5 as written would not find them.
- **Threshold used:** I applied the brief's rule that a false "changed" blocks only when normal use reaches it often. I judge E1 as occasional. `gates.md` "What may block a change" point 3 says "normal or occasional use", which is stricter. If the session reads E1 by that text, it must be fixed and not only listed.

## Findings

### E1. EDITORIAL (known-limitation, or better a small rule): showing a chat with a new-reply mark rewrites its last chunk
- **What happens:** a reply that ends while its chat is not on screen sets `chat.unseenReply` (`replyMarks.ts` `setReplyMark`). Showing the chat deletes it (`chatOnScreen.svelte.ts` `installChatOnScreen` calls `clearReplyMark`). The field is saved in the last message chunk (`codec/chat.ts:29`, `TAIL_STATE_FIELDS`), so `chats[].chunks` differs and the judge answers "changed".
- **Steps:** send a message, go to Settings, Home or minimise the window, let the reply end there, Sync. Then open the chat, here or on the other PC after its pull, and Sync again.
- **Likelihood:** occasional; both chat layouts.
- **Loss:** one needless upload per marked chat. If another PC has uploaded meanwhile, a `diverged` question although nothing was edited, which is the complaint behind MC-16960.
- **Evidence:** RUN, prototype judge: `G unseenReply cleared by showing the chat: chat.chunks`. The test deleted the field itself; the screen effect is read from source, not run.
- **Closure:** the plan names this write and either
  - allows it: the chunk lists differ only in the last Ref, `msgs` are equal, and `st` differs only by a known `unseenReply` value that is gone here; with one judge row for the allowed case and one for a second difference in `st`; or
  - lists it under "What stays changed" and in the PR body.

### E2. EDITORIAL (known-limitation): the long-chat hint writes `fixed.chatDrafts`
- **What happens:** in the new chat layout, the first opening of a chat with more than 2,000 messages stores a "hint shown" flag (`ChatShell.svelte` hint effect, `chatDraftStore.ts` `markLongChatHintShown`, `longChatHint.ts` `LONG_CHAT_MESSAGES`). It goes into `db.chatDrafts`, which is `manifest.fixed.chatDrafts`.
- **Likelihood:** rare. Once per such chat, and the layout is off by default (`shellSwitch.svelte.ts`).
- **Loss:** one needless upload or question.
- **Evidence:** RUN: `G long-chat hint flag: manifest`. The flag was written by the test.
- It also narrows the sizing's statement that only `manifest.shards` changes on opening. That was measured without a mounted screen, as the sizing says.
- **Closure:** one line in "What stays changed" and in the PR body.

### E3. EDITORIAL (fix in the plan text): PC-5 cannot find E1 or E2
PC-5 opens "a formatted character and a group". Such data has no reply mark and no chat over 2,000 messages, so the row would pass. Add a chat whose reply ended off screen, and, in the new layout, a chat with more than 2,000 messages.

## Answers to the six questions

**1. Can an edit pass?** None found.

| Attack | Result |
|---|---|
| Lore migration | The whole `globalLore` must equal the base's value or its migrated form. Editing the migrated text (`@@probability 50` to `60`) counts: RUN, `content.globalLore`. The migration keeps the text and moves the probability into it (`loreEntryMigration.ts`). |
| Lore of a group | `characterFormatUpdate` does not migrate it, the rule's `expected` does. Harmless: a passing value is still a function of the base. |
| `fmIndex` | `expected` takes the base's `firstMsgIndex`; any other greeting differs. A changed `firstMsgIndex` or greeting list differs by itself. |
| `firstMsgIndex` and `a` | The encoder shows 0 and lists the name in `a` when the field is absent (`split.ts` `splitMovedFields`, `characterSteps`). Picking 0 drops the name from `a`, so it is present here with 0 against an expected -1, and counts. |
| `chatPage` and `a` | Only view state. A value that does not fit stays in the core's `f` and counts. |
| `creation_date` | Passes only where the base has none. A card update formats a copy first (`cardUpdate.ts:94`), so it meets a filled value. |
| Order of entries, chats, characters | Entries and chats are paired by position with `u`, `chaId` and `cid` strict; character order is in `fixed.order`. |
| A base member that is gone here | "Must be present here" answers changed. |
| Trash, picture, group members, name, tags | Entry members or core members outside the table; all strict. |
| Per-send state, scripts, plugins | Chunks or core; strict. |
| Different oid, equal content | `canonicalJson` is also the encoder, so nothing it ignores is ever stored. |
| Unreadable units left out of the tree | A left-out unit removes a Ref or a member and counts. |

A default set by hand passes only when it equals what opening writes. Nothing is lost then: any PC gives the same value.

RUN: 1,361 random cases, 101 of them refused by the encoder or the opening. Up to 3 members were spoiled before the base, then a real `changeChar` (in 4 of 5), then up to 2 random edits, over sparse and legacy characters. 827 changed, 138 equal, 295 "only opened". For each of the 295 I compared the live character with the base and with the base opened by the real `characterFormatUpdate`: 0 differences outside view state and a new `creation_date`. With the check against `expected` and the `a` rule weakened, the same run reported 15 wrong verdicts, so it can fail. Limits: `defaultSdDataFunc` mocked; prototype, not the final code; no `syncRun`.

**2. Is step 2 exact?** Yes.
- The digest has four inputs: manifest oid, asset buckets, inlay buckets, sides (`localState.ts` `digestOf`).
- After a push, `base.manifestOid` comes from the published root (`push.rs:1102`, `base.rs` `advance`) and `baseState` used the same `portable.manifestOid` (`syncPush.ts:1418-1422`).
- After a pull both come from the target's manifest (`pullCommit.ts` `baseStateAfterOf`, `base.rs` `advance_pull`). A superseding root copies the target and records `base.state` (`syncSupersede.ts` `publishSuperseding`).
- Permanent omissions are in `base.state` at the local oid, so they compare equal. Items carried from the parent stay different and count, as today. Unreadable sides use the same sentinel on both sides; held stores use the same `build.sides` oids, and their changes have their own term.
- An oid that does not match gives another digest, so an error here falls to "changed".

**3. Readers and `expect`.** Covered.
- The uses of `.state` outside tests are the ones in the plan's table (grep over `src/ts/drive/sync` and the Rust folder; Rust only stores and token-checks the value).
- One more effect, not in the table and correct: after a broken pull an only-opened PC now gets `broken-sync` instead of `diverged` from `tableT`, like a clean PC.
- `prepare` reads the commit key before its own build and compares that build with `expect` (`syncPull.ts`, steps 1.4 and 1.5). `pullCommitRun` flushes, takes the hold, compares the key again, checks replaced files and unsaved edits. An answered pull already passes `build.state` over changed data, so nothing downstream assumes `base.state`.

**4. Warnings.** Nothing is lost. A restore or lost table is silent only when the data equals the base apart from view state and fills, which is today's rule for equal data.

**5. Moved code.** The result is the same for every input that does not throw. The moved lines read only `type`, `characters`, `viewScreen`, `inlayViewScreen`, `newGenData`, `firstMsgIndex` and their own members, and the lines that stay write none of these after the call. Key order in the object changes, but the encoder sorts keys. For an input that throws (for example a null lore entry), a few more defaults are already filled at the throw; no consequence.

**6. Tests.** By reading `tableT`, `resumeStep` and both asks, T1 to T7 fail on 696aac776 for the reason given. T18 fails there too, because the real opening changes the state (sizing run). Not executed: the tests do not exist yet. The mutant list matches the rules, with two small gaps, listed below.

## Simpler path (advisory)
None needed. One alternative for the record: keep a second digest in the base record, over the manifest with `lastInteraction` and `chatPage` taken out. Part 1 would then need no folder read and would still work after the clean-up removed the base. It changes the record format, which the brief excludes, and does not cover first openings.

## Non-blocking improvements
- The shell's `catch` hides programming errors: a bug in the judge would look like "changed" forever. Neighbouring code rethrows errors that are not `SyncNativeError` (`syncRun.ts` `ownGapOf`). Keeping `false` is right for safety; a `console.error` makes it visible. No cost to the user.
- Two mutants to add: "must be present here" dropped (T24 kills it), and any differing member of a chat core passes (T19, chat name, kills it).
- The limitation about removed base files is regular for one kind of user: a second PC used every few weeks while the main PC syncs daily is asked each time a character was opened since its last Sync. Say it that way in the PR body.

## Maintainer questions
None.

## Rebuttals
None (first round).

## Evidence and artifacts
- Command (from the worktree): `node C:/Users/yoonc/AppData/Local/Temp/risu-b715/laneA/lightrun.mjs node node_modules/vitest/vitest.mjs run --config <scratch-gate1>/vitest.scratch.config.mjs --maxWorkers=2 --disableConsoleIntercept`. Real judge: 2 tests passed, `out-real.txt`. Weakened judge: `out-mutant.txt`, fuzz time cut from 60 s to 30 s. One earlier start of the weakened run was stopped while it waited for a place and tested nothing.
- Accepted from the plan without my own check: the retention age of 7 days plus 1, and the prototype's list for `buildLegacyCases` (I read its output, `scratch-design1/out.txt`).
- Not checked: the mounted chat screen in the real app (PC-5), other writes of plugins or display scripts on opening, the cost estimate.
- Files: `C:\Users\yoonc\AppData\Local\Temp\risu-b715\synccompare\scratch-gate1\` (judge.ts, judge.real.ts, zz-gate1.test.ts, vitest.scratch.config.mjs, out.txt, out-real.txt, out-mutant.txt, cache).
