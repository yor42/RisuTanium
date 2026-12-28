[EDITORIAL]
Gate 1, round 1, opus-reviewer. Plan r1 (`reports/plan-r1.md`) against 865f25d6f, clean worktree, no code changed.

## Summary

**The plan is ready to build after four small corrections to its text. No finding blocks.**

- Saved data at risk: no. Key or outsider: no. App stuck: no.
- I found no way for a run's list to replace a list with other content than the one the run started from. I found no ordinary way to lose a list that fits.
- The main correction is E1. Two pages open at the same time can end in the question "both changed this chat". The plan does not name this case. It is rare and nothing is lost.
- The stated base failures of R1 to R3 are real: I ran that scenario on the base.

## Findings

### E1. EDITORIAL, known-limitation. Two open pages can end in a conflict question

- **Plan text:** "two pages that store the same list write equal records", and the inherited premise that equal records do not conflict. Both are true. They miss the state in between.
- **Steps:**
  1. Two pages of the same server are visible, for example a PC and a phone. A tools run that changed the list ends.
  2. Both read the reply before either removes it, and both put it into their chat.
  3. The faster page saves the reply and then saves the list with the step `ran`.
  4. The slower page first meets the other's save after that second one. Its copy has the reply with `refused` and no list.
- **Cause:** `sameContent` in `src/ts/storage/store2/fastForward/conversationMerge.ts` ignores only the turns' `at` and the record's `updatedAt`. MC-15121 made two imports of one reply agree, and it also says that any other difference does not.
- **Executed:** with only the reply on the other page, the merge takes it silently. With the list and step added, it answers `conflict`.
- **Likelihood:** rare (my estimate). Each visible page polls every 5 s, and the slower page must read the reply within a fraction of a second of the faster one and then save more slowly.
- **Loss:** none. The person gets the existing question. Its preset "keep both" adds a copy of the chat.
- **Not new in kind:** a summary, or two waiting replies, can already cause it. With this change a single tools run can.
- **Closure:** one line under "Known limitations". No code: `conversationMerge.ts` is outside this ticket.

### E2. EDITORIAL, fix-in-this-PR. The plan states the import's order in two ways

- The table "Every end of an import" says "checked in this order" and has "Chat deleted" before the two reply rows. Section 6 asks for the reply first, and "any other answer: stays". For a deleted chat whose reply is still on the server, the table removes the record and section 6 keeps it.
- "Every removal waits for a confirmed save" contradicts step 2, "Gone: remove".
- Step 2 does not name the `blocked` test (saving stopped, restore running). `importOne` in `summaryIntake.ts` has it before it removes the record of a gone chat.
- **Steps, likelihood, loss:** a chat is deleted while a list waits; occasional. At worst the record stays for one more pass, so nothing is lost. The implementer would have to guess.
- **Closure:** the plan says:
  - ask for the reply first, but judge a deleted chat before using that answer;
  - for a deleted chat: proven tree, not `blocked`, then remove, with no wait for a save, as the summaries do;
  - every other removal waits for the save.

### E3. EDITORIAL, fix-in-this-PR. App row 2 can miss the conflict it should show

- A typed reply saves its list when it calls the tool, not at its end. If X is saved before the scheduled run sends its request, the run starts from X. Its list B then rightly replaces X, and the row looks like a defect.
- **Closure:** the row says that the run's request must have gone out before the typed reply sends X. For example, the fake model holds the typed reply's first answer until then.

### E4. EDITORIAL, fix-in-this-PR. Two sentences are incomplete

- `server/node/readme.md` also says "A server older than this version keeps a summary it cannot read". That sentence must name checklists too. The plan changes only the sentence before it.
- Known limitations: a list that stays while its reply is already in the chat is not in the export's count, so the export does not mention it. Steps: a page imports the reply, the chat becomes busy at once, and the person exports. Rare; the list is still on the server and comes in later. One line is enough.

## Answers to the brief

1. **Wrong or lost list: holds.**
   - Runner and page compare content in the same step as they use the list.
   - I followed A to B to A to C from every point at which a page may have imported: each gives C.
   - A list that changed and came back to the start counts as unchanged, as on the desktop.
   - A reply left out for length, or with its text unread, keeps its list in the request.
   - Listing pages are in key order, so a list can be listed without its reply. The question "reply gone" then answers "still there" and the list stays.
   - Runs of one chat do not overlap, so `createdAt` is the right order. The clock set back is named as a limit.
2. **Removal: holds, with E2.**
   - In a record with a list, `steps()` turns every `ran` checklist step into `refused`. So `ran` in the chat can only come from the page that stored the list.
   - A cut step loses only the proof. Harm needs a failed removal and a chat list that went back to the start as well. The plan names it.
   - Overlapping passes on one page: the second finds `ran` or gets `absent`. A removal during a new listing fails and is repeated.
   - Several checklist calls in one run: the last list counts and all steps change together.
3. **Reply, list, `done`: holds.**
   - A restore makes both records undeliverable, since both carry the run's generation.
   - Stop and the time limit no longer act after the reply is complete.
   - The list key belongs to the slot and is posted at most once per run. A dead runner's slot reads `interrupted` and does not run again.
   - The reply key is the one used for the post, and the page builds `<key>/a` from the listed key. They are equal for every attempt.
   - One request may take 15 s, so the 30 s can become about 47 s. The settle still gets a try.
4. **"Reply gone": holds.** The server answers 404 with that code only when the file is absent. An unreadable reply gives 409 and a dropped one 200, so the list stays in both. The proof of the current tree comes after the question, which covers another page's import.
5. **Changing `steps`: safe.**
   - Undo uses the turn id and the journal. Memory reads only the content. The summary basis has no steps. The paused view reads the asked calls, and a run with a list has none.
   - The turn gets shorter, so no limit is met.
   - The store assigns the whole list of chats, as every writer there does, so the change is tracked.
   - `.bin` gets values it already knows.
6. **Older versions: hold.** `itemOf`, `readBlob` and `ATTEMPT_KEYS` are the same where it matters at v0.1.6 and at the base: a stray, never removed, and the reply imports. Both servers refuse the kind with 400 and list a stored one as `unreadable`. By reading; D1 will execute it.
7. **Shared code: unchanged for summaries.** The loop, `consume` and `blocked` are only exported. Desktop: `serverFolder` is false there already. Android has no `loopFor`. The new text is true on both hosts.
8. **Input from outside: enough.** Only the paired runner's key can add a record. The header limit bounds the size, `readChecklist` checks the shape, and prompt and panel cut and clean the text when they show it. Storing more than 20 items would harm nothing.
9. **Tests: they prove what they claim.** Base run of two tool runs with a list: both calls "Not allowed in this scheduled run", steps `denied`, both requests show A, two reply records, the list is A after the import. That is the stated reason for R1, R2 and R3, and for R7's `denied`. S1's 400 and R5's single append follow from the source. Both digests are right. The largest line came to 17,136 bytes with my ids, against 17,133 in the plan.
10. See "Simpler path".

## Simpler path

None found inside the requirements. The list inside the reply's record would need one save, no proof, no order and no E1. But an older page removes that record with the reply, and the list with it, which "Must hold" excludes. A `needs` token on the reply would make an older page keep the reply unread, which is excluded too.

## Non-blocking improvements

- I3: add one case with two overlapping passes on one page. The summary review needed its own test for that; about 10 lines.
- `tookSteps` also changes a call that was really refused under `skip`, for example when tools were switched off after an earlier list was accepted. The step then reads `ran`. Rare and only a label; no change needed.

## Maintainer questions

None.

## Evidence

| What | Result |
|---|---|
| Merge probe added to `conversationFastForward.test.ts`, scratch copy of 865f25d6f | Reply only: taken. Reply, list and `ran`: "The prepare came to conflict". The file's own B-R1 passed |
| Base probe added to `nodeRunnerWaiting.test.ts`, real server and real `unattendedLoopFor` | Passed; output as in answer 9. Its first tries failed on errors in my probe and on files missing from my copy |
| Digests and record size | Computed with Node |
| All other statements | By reading the source at 865f25d6f, and the intake, outbox and drain of v0.1.6 |

Runs went through `lightrun.mjs` with `--maxWorkers=2`, on Windows, with the main checkout's `node_modules`. The tree proof and the save loop are fakes in the base probe. Not checked: a real browser runner, two real pages, older versions in execution, the full suite, a type check.

## Artifacts

`C:/Users/yoonc/AppData/Local/Temp/risu-b715/schedchecksrv-g1`: `tree` (scratch copy with the two probes and `g1out.txt`), `probe.log`, `base.log`. The `node_modules` junction is removed. The worktree was not changed.
