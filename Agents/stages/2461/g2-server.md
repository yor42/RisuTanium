[EDITORIAL]

# Gate 2, round 1: a schedule on the server changes characters and settings (#2461 part 4, PR #3138)

Snapshot: c0808d47f, `git diff 6b06cec77 c0808d47f`, worktree clean before and after. Windows 11, node_modules of the main checkout.

## Summary
No blocking finding. All nine points of the brief hold in the code. I ran points 2 to 7 in part (list under "What ran"); points 1, 8 and 9 rest on reading, the PR's own tests and CI. Nothing here was checked in a running app: the real save loop with two real pages and a page over plain http (L1 to L8) are still the session's to show. The tests replace the save loop and the tree proof with switches, so they do not prove those two.

## Blocking findings
None.

## Editorial findings (fix in this PR, no new review round needed)

- **E1, EDITORIAL. Three rules of points 4 and 5 have no test in the PR.** The code is right: my probes pass on it. But each mutant below was caught only by my probe, and every test of the PR in nodeCardsIntake.test.ts stayed green.
  - `if (exit !== 'covered' || ...)` in `importOne` made false: the record leaves without a confirmed save. The rig has `page.covers`, but no test ever sets it to false.
  - `if (renewed !== 'taken')` made false: a page that lost the take after its last card still removes the record.
  - The deleted-chat branch answering `stays`: no test has a deleted chat.
  - Smallest fix: copy P1, P2 and P3 from `C:/Users/yoonc/AppData/Local/Temp/risu-b715/irissrv/g2r1-probes.ts` into nodeCardsIntake.test.ts.
- **E2, EDITORIAL. Header of cardsIntake.ts is incomplete.** It says the record is removed "only after a confirmed save, or when its reply or chat is proven gone". It is also removed when the cards do not fit into the reply (`full`), as the plan's table says. Add that case.
- **E3, EDITORIAL. "Never" is too strong in two places.** server/node/readme.md: "so two open pages never make them at once"; header of scheduleOutbox.cjs: "so two pages never act on one at once". The take is in memory and lasts 60 s, so a server restart or a page frozen for over 60 s breaks it. The plan lists both cases itself. Say what the take does and that a restart forgets it.
- **E4, EDITORIAL. Agents/stages/2461/STAGE_HANDOFF.md is stale.** Its part 4 section still says the server doesn't run the app-data tools and asks which page applies. It needs the result of this PR.
- **E5, EDITORIAL. Leftover of the merge:** scheduledRun.ts imports from `../conversations/irisCards` twice (`IRIS_CARDS_KEY` and `draftsOfMember`). Join them.

## One-liners (known limitations, no fix asked)
- A save that takes longer than 60 s after the last renewal lets a second page start before the first page's change is stored. Same result as the listed frozen page ("both changed" question). Rare; add "or a very slow save" to that line.
- The page's 45 s stop uses `Date.now()`. If the clock is set back during an apply, the stop comes late. Rare.
- While a pass ends as `later` (popup editor open, long reply running), the page lists the outbox again every 15 s and, for a record it reaches, fetches the later records' bodies again. Only traffic.
- `later` ends the whole pass, so one busy chat also delays changes from other chats. Intended (order), but the PR text should say it.
- The switch's text says a later list change "can stay a suggestion". Such a card reads "changed" and offers only Discard. This is within MC-17580; the PR text should name it.

## Claims in the plan and the PR
- Wrong as written: "A page that freezes ... can still write that mark". It holds for every page that lost the take. Checklist point 2 already corrects it; the PR text must carry the corrected form.
- Too narrow: "The older card has Apply, the newer one only Discard" is true only when the newer card was left as `changed`. Left for `undo` or `failed`, it can still have Apply.
- The PR body is a draft and has no known limitations yet. What it does say is correct.
- The other limitations agree with the code where I read it. I did not check the one about an older card whose text is already in place.
- Coder reports: the mutant claims I repeated (list below) were right. Neither report mentions the gaps of E1.

## The nine points
1. **Hidden browser writes nothing: holds.** `deliverNode` drops the held facts with `replied: false` and posts a record. The page intake is not registered on the runner page. The write guard is unchanged, and the runner's key gets 403 on the take route.
2. **Reply first: holds.** `postCards` runs after `stored`, and its result is not used. `storeRunCards` changes only cards and steps; text is never cut on the page.
3. **One save, nothing twice: holds.** Each card goes through the existing one-save step. Create card with an unconfirmed save, then a second pass: one character (P1). Two pages: T7.
4. **Take, then proof: holds.** Order in `importOne` is take, reads, proof, then a stretch without awaits. Each card renews the take and proves the tree again. "Could not ask" writes nothing; a clear "off" leaves `permission`.
5. **Removal: holds** (P1 to P3, T13), with the case of E2. An unreadable record stays.
6. **Cards that stay: holds.** Edited, private (P4) and permission removed for one character (P5) stay as cards. An overtaken card is skipped on later passes; Apply by tap puts the older text in and Undo brings the newer one back (P6).
7. **Switch: holds.** Off by default, saved only through the card's own save. The arm is read again on the page; the record carries only a hash. A record with another restore number is not applied (P7).
8. **Desktop, Android, normal chats: hold.** Without `halt` and `skip` runCardApply.ts behaves as before. On a server a part that goes on gets no suggestion tools, and `pausedCards` is absent, so the waiting call holds none.
9. **Texts: hold.** I compared all five keys in the seven languages with the English text and found no difference in meaning.

**Merge ab7c71339:** both sides survived. I compared the branch's own changes under src and server before and after the merge. They differ only in header comments and in the pause note, which is now shown on server pages only, because main removed the desktop one.

**Checklist (CHECKLIST-server.md):** 1, 3, 4, 5, 6, 7 are met in the code. 2 is open until the PR text is written. 8: the type check passed in CI.

## What ran
All in a copy outside the repository, through lightrun, `--maxWorkers=2`.
- nodeCardsIntake.test.ts with seven probes of mine: 53 of 53 passed.
- 17 related test files without changes to the code (server take, runner cards, card apply, paused runs on the desktop, drain, overtaken card, unattended apply, module apply, store, switch, cards list, language parity): 530 of 530 passed.
- CI on c0808d47f, read with `gh pr checks`: all green, two jobs skipped (Android unit tests, write guard on Linux).
- 15 mutants of my own:

| Mutant | Result |
|---|---|
| Removal without a confirmed save | only my P1 fails (E1) |
| No renewal before removal | only my P2 fails (E1) |
| Deleted chat keeps the record | only my P3 fails (E1) |
| Stale tree accepted after the take | T10, T33 fail |
| No tree proof before each card | T10 fails |
| Reply always counted as gone | T13 fails |
| Read-only check after the proof removed | survives; the same check follows in the next step, so equivalent |
| Private check removed | irisUnattendedApply fails |
| Overtaken exemption for every reason | T21 fails |
| Overtaken exemption removed (as on the base) | T19, T20 fail |
| `unattendedMayWrite` always true | T27 and the older history test fail |
| Return on `stopped()` removed | T10, T12, T30 fail |
| Server gives the take to anyone | T5 fails. A first run that also included the intake file hit my 580 s limit and counts as no result |
| Server part that goes on may suggest | T15 and the runCardApply row fail (the re-check part 3 asked for) |
| `skip` ignored | T12, T23, T25 fail |

Not run: any browser, the live server on 7100 to 7120, the PR's reproducers against the base commit itself.

## Artifacts
In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/irissrv/`: g2r1-probes.ts, g2r1-mut.py, g2r1-mut2.py, g2r1-mut.log, g2r1-mut2.log. The scratch copy is deleted (its node_modules link first). No process of mine is left.
