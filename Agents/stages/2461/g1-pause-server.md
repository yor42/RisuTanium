[EDITORIAL]

# Gate 1, round 1: paused runs on a server (#2461 part 5)

Plan: plan-r1.md. Source: worktree irispsrv at ad76e2ef8 (only `Agents/mc/irispsrv.md` untracked). S = src/ts/process/utility/schedules, N = server/node.

## Summary
The mechanism holds against the source. I found no way to lose or duplicate a call or a reply because of cards, and no way to make a change twice or after a run without a reply. Three editorial corrections go into the checklist; none needs a new plan round. While I reviewed, `Agents/mc/irispsrv.md` appeared with MC-17610 (the run that asked later is newer). That is the plan's recommended order, so P4, P15 and M12 stand as written.

## Findings

**F1. EDITORIAL, fix-in-this-PR. A twin of the request limit and one comment are missing from the plan.**
- S/schedSteps.ts, `CREATE_REQUEST_BYTES` (272 KiB), is documented as "The server's limit of a whole create or again request". The plan raises that limit to 784 KiB and doesn't name this constant.
- The value must stay. `withEntrySteps` runs before `pauseApprover.build` adds the cards, so 272 KiB for the call plus 512 KiB for the cards is what makes the plan's "a call that fits today still fits with its cards" true.
- Only the comment changes: the limit of a request without its cards. Add "don't raise it" to the checklist.
- The header of N/scheduleOutbox.cjs says that the runner page produced each record. The server now builds one kind itself, so that sentence needs a word too.
- Closed when both comments are true and the constant is unchanged.

**F2. EDITORIAL, fix-in-this-PR. M11 isn't killed by P8 as described.**
- First half, cards appended before the reply: P8's rows are a full outbox, a wrong claim and a restore. In a full outbox the cards are refused too, and the other two are refused before any append. No row sees the mutant. P7 (one free place) does: the cards take the place and the reply is refused.
- Second half, cards appended in the `exists` branch: the entry is already gone at the repeat, so the mutant shows only if the repeated request itself carries `cards`. P8 must say so.
- Closed when M11 names P7 and P8, and P8's repeat hands over `cards`.

**F3. EDITORIAL, fix-in-this-PR. P15, first row, needs its fixture spelled out.**
- `triedCards` skips a record whose schedule isn't armed, whose assistant doesn't read app data, or whose character isn't on "Always". M14 dies only if the newer v2 record passes all of these. The row must have it armed, with the same epoch and a card that would otherwise be tried.

## The seven questions

**1. Loss, duplicates, unreadable files: holds.**
- Size. `readPause` stores a re-encoded subset of the request, so `pause` never exceeds the 784 KiB request limit. The rest of an entry is small. In my prototype an entry of 810,646 bytes grew to at most 810,806 over answer, claim, continue and again, under the 1,048,576 of `fileBytes`. That probe called the module directly; its request of 810,618 bytes would be refused by the route (802,816) and asked again without cards, as the plan says.
- Sink. `irisCardBytes` counts UTF-8 bytes of the whole stored card, so 508 KiB plus a 4 KiB frame is right also for Korean text.
- Finish. 5,505,024 + 65,536 + 524,288 bytes fit 6 MiB.
- Order of the writes in `finish`:

| Stops | Result |
|---|---|
| before the reply's rename | nothing changed, the runner or a later one ends the entry |
| after the reply, before the cards | reply kept, cards lost (listed limitation) |
| reply renamed, directory sync fails (500) | the repeat gets `exists`; reply kept, cards lost (same limitation) |
| after the cards, before the entry is removed | both kept, the entry is removed by the next route |

**2. Twice, or without a reply: holds.** One key per occurrence, and only a 200 of the first append writes cards. A v1 record goes through the shipped take. `replied` equals `hasBody`, which `finish` allows only for `continuing`. Main's `readCardsRecord` needs `blob.v === 1`, so a v2 record is null there and is never applied. An empty reply takes `landWithout`, so it is v2.

**3. Ends of a paused run: the table holds.** Traced in S/scheduledRun.ts:
- `endWaiting`, `runResume` and `runDenied.land` hand over no cards, so the entry's count.
- `continueRun.land` (reply, `landWithout`, and after `refused`) and `endStopped` hand over all.
- A question refused while the run was stopped leaves the entry `continuing`. The first finish with claim null gets 409, and `resumeWaiting` corrects the claim for the next try.
- A plugin model or a part without app data falls back to `entry.cards`.

**4. Old and new builds: the tables hold.** The base module read an entry file with 500 KB of cards as `live`, sent the cards in its listing and landed it with the reply record only. The base's outbox code took a v2 record unchanged and listed it as `deliver` (executed). I didn't run 0.1.6; P21 stays required for it.

**5. Order: fits.** `importCards` sorts by `createdAt` and holds back only newer records of a chat, so an older record that arrives late is walked first and waits for nothing. If the newer run's change was made but its record is still there, its card is decided, claims nothing, and the older card reads "changed". `again` keeps `storedAt`.

**6. Tests.** The reproducers' reasons are right: P1, P2, P4, P9 and P17 follow from `readPause`, the 272 KiB limit, `finish` without a second append, and `suggests`. The base rows they replace pass today. Apart from F2 and F3 the mutants die where stated. No required scenario is untested.

**7. Simpler path.** See below.

## Simpler path (advisory)
None found that removes a failure class. Building the record in the server's `finish` is the simplest of the choices. `replied: false` says nothing that `v: 2` doesn't; dropping it would save a member and M15, at no user cost either way.

## Non-blocking improvements
- One more known limitation for the PR body: `storedAt` is the server's clock, an ordinary run's `createdAt` the hidden browser's. If the two run on machines whose clocks differ, two runs close together can be ordered wrongly. The older text is then used and the other stays a card.
- P11 could have a row for a run stopped while its question is being stored (`endStopped` with cards). The code is shipped; the server's side of it is new.
- The plan's "NOT PROVEN" item is settled for loopback, see the evidence.

## Maintainer questions
None.

## Evidence
Executed:
- Prototype of stage 1 of the plan (`proto2.cjs`, a patched copy of N/schedulePauses.cjs) with the real N/scheduleOutbox.cjs, real files, and stubbed lease and state. Create to finish answered 200 each. Two records; the listing had no cards. The cards header equalled `cardsHeader` byte for byte, the key equalled `schedRecordKey` with attempt 11, and `createdAt` equalled `storedAt` after an `again`. A repeat after the cards were consumed gave `exists` and one record. With one free place, and with a failing rename of the cards, `finish` answered 200 with the reply stored and the entry gone.
- A finish without a body: the record has `v: 2`, `replied: false` and class `deliver`.
- The base module over the prototype's entry file, as under 4.
- Express 4.22.3 with a 272 KiB JSON limit: 40 of 40 posts of 780 KiB from Node's `fetch` got a clean 413. Loopback only, no browser.
- Base tests through lightrun, both runs exit 0: nodeRunnerCards, nodeCardsIntake and schedulePausesServer (148 passed); runCardApply, toolPauses, cardsRecord and advertisedForAppData (76 passed).

By reading only: questions 2, 3 and 5, the sink arithmetic, main's page code, and which mutants die. The plan's page and runner stages weren't prototyped.

## Artifacts
C:/Users/yoonc/AppData/Local/Temp/risu-b715/irispsrv/scratch/g1: proto.cjs, proto2.cjs, patch.mjs, probe.mjs, probe2.mjs, key.ts, hdr.ts, http.mjs, base-tests.txt, base-tests2.txt. Nothing in the repository was written.
