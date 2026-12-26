# #2600 (durable pause B1): dispositions and rule check for DESIGN-r3.4

Beside DESIGN-r3.4.md, which keeps only the rules. Labels as there. "Section 10" is the one of r3.4.

## Gate 1 round 3 (GATE1-r3.md)

| Finding | Disposition |
|---|---|
| G3-1 abandoned folder checks use up the connections | ADDRESSED, by the advisor's direction instead of the reviewer's (a) or (b): every folder request ends at a limit (#2940, a prerequisite), the resume never leaves a build behind, and an entry is tried once. Section 10, invariant 14, S19, R20 (b), M85, M87, M88. The sentence "it holds nothing open" is gone |
| G3-2 "switch off" is not a failed read | ADDRESSED: a readable "off" gives `stopped`, no clear answer gives `refused`, `unavailable`. Section 10 (record table), R21, M89 |

The reviewer's (a) is not used: it leaves five or more requests open when five or more assistants are affected (ADVISOR-g1r3, RAN there).

## The advisor's 14 rules, checked against the source

| Rule | Result | In r3.4 |
|---|---|---|
| 1 Requests end | Right. Addition: `nodeCaps()` is awaited by the same path, is not a folder request and has no limit (`nodeStorage.ts` `readNodeCaps`) | Prerequisite |
| 2 Nothing is abandoned | Right for the resume itself. Two exact limits: an abort does not end the request that is under way, so up to three more folder requests can end after the minutes limit; store requests have no limit, as in an ordinary run | Section 10, budget |
| 3 Order of a try | Right. Ordinary runs register the hold when the claim is granted (`scheduleClaimPort.ts` `claim`); taking it before is safe, see the first open row below | Section 10 |
| 4 Once the slot is taken, the entry ends | **Too narrow.** Rule 5 also ends the exits of the stretch, which have a claim and no slot. Correct rule: after the claim is confirmed, the entry ends in that try, or keeps only a header. Two ends are not the runner's: the page dies (dead claim), a restore (stale) | Section 10, invariant 14 |
| 5 What cannot start is an outcome | Right, with two corrections. "A passed deadline: `expired`" cannot happen after a confirmed claim, because the claim route checks the deadline and nothing does so later; it stays in step 3. A loop without the tool because the arm was taken back is a changed schedule: `schedule`, not `unavailable` | Section 10, record table |
| 6 Repeats stay inside the try | Right. Repeated are the two reads of the resume itself. Folder requests are not, because each may already have waited 30 s | Section 10 |
| 7 Ended or left untouched | Right | Steps 1 to 5, E1, E4 |
| 8 One claim per pass | Right, but **the bound is not 8 x 15 s**: the entry is read in full first, and the pass reads three things before. Correct: 3 x 15 s + 8 x 30 s = 285 s | Budget |
| 9 Budget table | Right. "At most two log entries" checked: a refusal before the approval writes one `refused`; a refusal after `once` writes `revoked` and no more (TA `authorizeToolCall`, `recordDecision`; section 1) | Budget |
| 10 No approval while the folder is off | Right (`workspaceState.cjs` `bound`, `switchOn`). It also covers an unreadable switch file, which gives no epoch | Sections 5, 6, P14 |
| 11 No one-use token | Right: `callMCPTool` authorizes once and `askApprover` calls the approver once per call | Removed |
| 12 Invariant 14 and S19 | Invariant right, widened by rule 4's correction. **S19 is wrong for "off"**: with rule 10 an approval cannot exist while the folder is off, and turning it off later voids the approval, so the call is asked again, or ends as `revoked` after the claim. S19 covers "missing" and "not answering"; "off" is S20 | S19, S20 |
| 13 Reproducers | Right in intent. **"A ninth entry" cannot exist**: at most 8 pauses (MC-14706, P9). R20 (a) uses seven stuck entries and an eighth that can start, and a missing folder instead of one that is off | R20 |
| 14 `readAuth` conflates two answers | Right, and there is a third: a disarmed schedule reads as tools off. The resume's reader tells apart authority, none in the arm, switch off, and no clear answer | Section 10, R15, R21 |

## The advisor's open rows

| Question | Answer |
|---|---|
| Does releasing a hold start a pass? | No (READ). `leaveInFlight` and `dropGranted` only change maps and have no listener. The poll's next idle tick calls `runnerTicketReleased`, which only carries out a page reload that was waiting. Only `end()` of a run slot starts a pass. So the hold comes before the claim |
| What does `callTool` answer on a loop without the recorded tool? | A refusal before anything is previewed, asked, logged as approved or dispatched (READ). `gateUnattendedCall` runs first, then `advertised.has` gives `unadvertised`; without a folder `folderTarget === null` gives `no-folder`. One `refused` entry goes to the log. So the explicit check only chooses the reason: without it the record would say `refused` or `workspace-off`, not `unavailable` |
| Can a legitimate folder operation of the runner exceed 30 s? | Yes, rarely: hashing a very large file that was put there by hand, the first count of a very large folder, or waiting behind one of these in the folder's queue. Table and numbers in the plan, section "Prerequisite: #2940". 30 s can stay |
| Order of hold and claim | Hold, then claim |

## Rules of section 10, counted

A rule is one step, one table row that prescribes something, or one sentence that a coder must implement.

- **r3.3: 44.** Place and seam, one read per pass, which steps run for whom, the full read, the claim id of `finish` (5); steps 1 to 11 (11); limits on two waits (1); three ends (3); one try a minute: pause, one per pass, untried first, longest ago (4); answers to `finish` (2); 240 s with the ticket, steps that keep no header (2); hold (1); approver conditions and memory of the failed one (6); not compared (1); Undo (1); outcome rows (5); failed read: keep the claim, log again (2).
- **r3.4: 38.** Stage rows (9); steps 1 to 6 (6); the full read, no header before the claim (2); the check (1); the entry ends in the try, what a later pass inherits (2); who is asked next (1); record rows (7); three tries, noting the answer, no own limit (3); approver conditions (3); not compared (1); answers to `finish` (2); hold (1). The exits and the budget describe results of these rules.

## Earlier findings, moved from r3.3

The tables below are r3.3's, unchanged; section 10 there means r3.3's. Where r3.4 changes the answer:

| Finding | In r3.4 |
|---|---|
| G1-3, M-4 | Still answered. An own claim that may still be undispatched is now only one whose answer was lost |
| G1-7 readiness before the claim | Its goal, not to spend the approval, is overruled by MC-16417. What stays: every case has a stated end (E6), no token limit, `onStep`. R15, M63, M85 |
| G1-8, G2-3 the check is repeated | Repeated in the stretch after the claim instead of before it. A parked page still stops the call. R18, M64 |
| G1-9 | Unchanged, R19, M65 |
| G1-10, "step 9" | The stretch has just made the comparison |
| G2-1 the runner spins | Closed by construction: a slot is taken only under a fresh claim, and no exit leads back to one. The minute rule and M74 to M76 are gone. R20 (a), M85, M87 |
| G2-4 the fresh read fails | It ends as `refused`, `unavailable` (MC-16417) instead of keeping the claim. R21, M85. The throw of `callTool`: unchanged, M79 |
| G2-6 `epoch` with the folder off | Never stored any more (MC-16419), P14 |
| M-3 outcome wording | Record table, R15, R16, M3, M61 |
| M-8 authority before the claim | Part of the check, R15, M52 |
| B-4 live check before the build | Done; MC-16416 |
| One-use token (KEPT in r3.3) | Dropped, with M14 and the second half of R9 |

Gate 1 round 2 on r3.2 (GATE1-r2.md):

| Finding | Disposition | Section | Test | Mutant |
|---|---|---|---|---|
| G2-1 the runner spins | ADDRESSED with the reviewer's "not before" time, widened to every exit that releases the slot without ending the entry. Two rules added, because the time alone is not enough: longest untried first (with slow tries, oldest first never reaches the later entries, RAN) and one entry per pass (or 8 slow tries hold up the due slots, RAN). Also found: a folder request that never answers would hold the pass, so the waits have a limit | 10, invariant 14 | R20, R16 | M74 to M77 |
| G2-2 a late answer after a revoke | ADDRESSED with the second option: the approval carries the `auth` it was shown. Both sentences are corrected. The B2 rule stays as well, for what the server cannot see | 5, 6, 8, handover 4 and 5 | P5, P6, P13 | M80, M81 |
| G2-3 step 9 cannot be synchronous | ADDRESSED as proposed. The arm is read once per pass, which also gives step 6 its authority | 10 | R18 | M64 |
| G2-4 the fresh read fails | ADDRESSED as proposed, for the authority read of the gate too: `gateUnattendedCall` answers `tools-off` when that read fails, so one failed request lost the approval there as well | 10, 11 | R21 | M78 |
| G2-4 `callTool` throws | ADDRESSED: caught, the outcome table decides | 10 | R21 | M79 |
| G2-5 `finish` after a failed directory sync | ADDRESSED, wider than proposed: any pause route removes a landed entry, so a listing between the two `finish` calls would lose it as well. One function syncs first, for all of them | 5, 6 | P7 | M82 |
| G2-6 classes on answer and claim | ADDRESSED, with `finish` | 6 | P8 | M83 |
| G2-6 fields for step 4 | ADDRESSED: the listing omits only `args` and `view`; an entry is read in full when it ends or is claimed | 6, 10 | R10, R13 | M39, M49 |
| G2-6 `epoch` with the folder off | ADDRESSED: null | 5 | R20 | none |
| G2-6 a late create after `absent` | ADDRESSED in the known limitation | 4, risks | none | none |

**Is there a common structural cause?** Not of the two rejects. G1-1 is about where one text comes from, G1-2 about who may change an answer, and G2-1 about what the existing pass loop does when a slot is released; correcting one touches nothing of the others. The G1-7 correction made G2-1 easy to reach, but did not create it: in r3.1 a claim with no 200 already released the slot and left the entry. There is a common thread in four findings around the resume, G1-3, G1-7, G2-1 and G2-4: the plan described the exits of a try one by one, and each time one was missing. That is a gap in the text, not in the mechanism, and section 10 closes it with a complete list of three ends and one rule for the third. The entry, its states, the routes and the claim order stay as they were, so there is nothing a rewrite would remove, and no rewrite alternative is given.

Gate 1 round 1 on r3.1 (GATE1-r1.md):

| Finding | Disposition | Section | Test | Mutant |
|---|---|---|---|---|
| G1-1 landed step can hold content | ADDRESSED as proposed. Checked: `describeToolCall`, `redactedStepSummary`, `storedStep`, `importScheduledPair` | 5, 11, invariant 13 | R1, R5 | M55 |
| G1-2 approval lost to a stale deny | ADDRESSED. Only a `once` can be voided, a deny is final, and `finish` checks the stored answer. Beyond the proposal: a voided approval is now a reading, not a written change, which removes one transition and one special case, and answers carry the question number | 6, 7, 8 | P6, P11 | M56, M57, M67 |
| G1-3 own claim that can no longer run | ADDRESSED for expiry and schedule change. The second proposed row, "own claim, voided: `waiting`", is REJECTED: the server cannot know that a claimed call was not dispatched, so a claimed entry must never become answerable again. It ends as `refused`, `revoked`, the rule r3.1 already had for a revoke after the claim. The r3.1 text that sent it back to `waiting` is removed | 7, 8, 10 | R17, P12 | M58, M73, M46, M18 |
| G1-4 Stop during the create | ADDRESSED: the run end waits, bounded, with the ticket held | 4, 7 | R8 | M59, M23 |
| G1-5 landed write recorded as `stopped` | ADDRESSED as proposed; the same for a dispatch with no step. Checked: `dispatchOutcome`, `callOnClient` | 10, 11 | R16 | M61 |
| G1-6 Undo premise | ADDRESSED: premise and reason corrected, `once` counted. Added: a `revoked` entry takes it back, or a refused step would say "Undo is gone" | 1, 5 | T1, R1 | the T1 reproducer, M62, M47 |
| G1-7 readiness before the claim | ADDRESSED | 10 step 8 | R15 | M63 |
| G1-8 narrow recheck | ADDRESSED: one check, used in steps 4 and 9. "Busy" is left out of the repeat, because the resume holds the slot itself by then | 10 | R18 | M64 |
| G1-9 `finish` answers | ADDRESSED for every header kept in memory. An end without a call keeps none and is decided again | 10 | R19 | M65 |
| G1-10 class case | ADDRESSED by removing the class from the comparison, the entry, the test and the mutant. `unattendedGate` lets only `folder-write` reach the approver, and the gate classifies the call afresh. The approver's own assistant comparison goes too: step 9 has just made it | 5, 10 | R2 | M12 |
| G1-11 approval log | ADDRESSED: sentence corrected, `dropOnAbort` used, `revoked` written | 1 | A5, A6 | M72, M68 |
| G1-12 Undo disappears | ADDRESSED: refuse. The card promised Undo | 10 | R2 | M66 |
| G1-13 `schedule-rev` | ADDRESSED: retried | 4 | R8 | M60 |
| G1-13 stamp mismatch | ADDRESSED in another way. "Treat it as `dropped`" is REJECTED: the server computes that class and does not know the page's stamp (READ, `outboxView`, `baselineStamp.ts`). The header takes the current stamp, so the record is never held | 10, 11 | R10 | M70 |
| G1-13 consume rule | ADDRESSED | 6 | P7 | M69 |
| Improvement: revision rollback | ADOPTED. The accepted risk is gone | 6 | P13 | M71 |
| Improvement: power loss | ADOPTED as a named limitation | risks | none | none |
| Improvement: ask id | ADOPTED in v1 as `question`, because B3 needs it and a later addition would need a rule for answers without a number. The protection after a revoke now comes from `auth` (G2-2) | 5, 6, 8, 13 | P5 | M67 |

State machine, counted: added are the two ends that G1-3 and G1-4 found missing. Removed are the written change from a voided answer to `waiting`, the answer to a voided entry, and the return of a claimed entry to `waiting`.

Advisor findings on r3 (section, test and mutant names as in this revision):

| Finding | Disposition | Section | Test | Mutant |
|---|---|---|---|---|
| B-1 covered resume skips `pre` | ADDRESSED, option (a). All ceiling readers checked; no other gate edit needed | 2 | R12, R9 | M34 |
| B-2 log entry not awaited | ADDRESSED | 1 | A5, A6 | M36, M37, M38 |
| B-3 void identity | ADDRESSED: revision counter plus switch epoch | 8 | P6 | M15, M16, M43 |
| B-3, retire tie-breaker | REJECTED. `parseRetire` in `server.cjs` refuses every key outside `store2/`, so the grants key can never be retired. A tie-breaker would have no reachable input | 8 | none | none |
| B-4 live check before the build | ADDRESSED. r3's request is withdrawn; MC-16410 and MC-16413 hold | scope | none | none |
| M-1 stale generation | ADDRESSED | 5 | P10 | M44 |
| M-2 unclear create | ADDRESSED, stricter than proposed. "Absent, so go on under deny" is REJECTED: a request that timed out can still store the entry after the read, and the occurrence would then have a report and a landing record. The run always ends | 4 | R8 | M23, M35 |
| M-3 outcome wording | ADDRESSED: the resume owner sets it | 10 | R15, R16 | M3, M61 |
| M-4 own undispatched claim | ADDRESSED | 7 | R14, R17, P12 | M51, M58, M46 |
| M-5 removal fails after append | ADDRESSED with one rule (landed = key in the outbox; consume releases the entry first) in place of the proposed memory set and sweep | 6 | P7, P11 | M26, M45 |
| M-6 text comparison | ADDRESSED: display only, except the Undo offer (G1-12) | 10 | R2 | M13, M66 |
| M-7 revoke-all on an unreadable file | ADDRESSED as a named limitation | risks | none | none |
| M-8 authority read before the claim | ADDRESSED | 10 | R15 | M52 |
| M-9 place of `call` | ADDRESSED: blob member | 11 | I1 | the I1 reproducer |
| M-10 `pause` readable before B2 | ADDRESSED: optional seam; B2 list written | 3, compatibility | G1 | M54 |
| Section 6: P6 cannot falsify the stat identity | ADDRESSED: same-content copy, and revoke then re-add | tests | P6 | M43 |
| Section 6: C1 label | ADDRESSED: split; the report half is gone | tests | C1 | M41 |
| Section 6: R6 label | ADDRESSED. R1 and R7 import new modules too, so they are relabelled as well | tests | R6 | M22 |
| Section 6: landing whose schedule or conversation is gone | ADDRESSED | 11 | I3 | the I3 reproducer |
| Section 6: one-use token duplicates the comparison | KEPT, a few lines: it stops a second equal ask in one resume | 10 | R9 | M14 |
| Missing mutants (4) | ADDRESSED | mutants | | M34, M36, M44, M45 |
| B3 half-page | ADDRESSED | 13 | P2 | M29 |
| 0.1.4: held records count to 256 | ADDRESSED | compatibility | | |

Earlier findings that still hold: R2-1 exact call and token (R2, R9); R2-2 claim position and fresh read (R3); E-2 revoke paths; E-3 discards land the pair; E-4 `flushed:false` (P4); N-1 revoke order (P6); N-2 one outcome per case (section 11). E-1 (language change) is gone, since texts are no longer compared.

New in this revision, not raised by the advisor:

| Point | Section | Test |
|---|---|---|
| Pause and resume of a schedule between two passes left no trace (MC-16414) | 9 | U1, R13 |
| The entry is written before the request settles, so its usage must come from `usageProgress` | 4 | R7, M24 |
| `tools` is stored even with 0 calls. The reason given in r3.1 (Undo) was wrong, see G1-6 | 5 | R1, M47 |
| A create that stored but failed at the directory sync | 5 | P4, M42 |
