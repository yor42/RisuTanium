# Sizing, #2461 part 5: paused runs on a server keep and make their suggested changes

Base ad76e2ef8 (main with #3138). Tier 2: a new member in the stored waiting call. A lead from reading the code, not proof.
S = src/ts/process/utility/schedules, N = server/node.

| # | Fact | Where |
|---|---|---|
| 1 | `pausedCards` is left out with a server folder; `suggests` needs `!serverFolder` for a later part; the size limit of a run that can wait is applied only with `!serverFolder` | S/unattendedRun.ts, `loadAppData`, `buildLoop` |
| 2 | The runner's code already carries `cards` everywhere on both hosts: `pauseApprover.build`, `Further.cards`, `earlierCards`, the note to the model, `land`, `endStopped`, `deliverFinish`. Entries with no later cards (`endWaiting`, `runResume`, `runDenied.land`) rely on the desktop landing, which reads the entry itself | S/scheduledRun.ts |
| 3 | The server's `readPause` rebuilds the entry from listed members and drops `cards`; `tooLarge` doesn't know them; `list` would send them to every page; `again` compares `JSON.stringify(pause)` | N/schedulePauses.cjs |
| 4 | An entry file over 1 MiB (`fileBytes`) reads as unreadable for good. The desktop allows 512 KiB for `cards` (`PAUSE_CARDS_BYTES`), sums in PLAN-pause.md section 1 | N/schedulePauses.cjs, S/toolPauses.ts |
| 5 | The create and again routes take 272 KiB (`REQUEST_LIMIT`); finish takes 6 MiB (`OUTBOX_REQUEST_LIMIT`) with a body of up to about 4 MiB as base64 | N/server.cjs |
| 6 | `finish` appends the landing record and removes the entry in one synchronous turn. A repeat answers `exists`. An entry whose key is in the outbox is removed by any route | N/schedulePauses.cjs |
| 7 | `pauseFinish` (transport) takes four arguments, so a fifth is dropped without an error | S/nodeRunnerTransport.ts |
| 8 | Every landing imports as a turn `<key>/a`, also one without a reply: "no text and a `call` member" gives an assistant turn with steps and empty text. So there is a turn that can hold cards of a run without a reply, as MC-17530 rules | S/scheduleIntake.ts header, `scheduledPairOf` |
| 9 | The cards record names `reply` (the key of the reply's record), and the page finds `<reply>/a`. For a paused run that is the entry's key (PAUSE_ATTEMPT). The page always applies: nothing tells it that a run gave no reply | S/cardsRecord.ts, S/cardsIntake.ts |
| 10 | Records are ordered by `createdAt`, set when the record is posted. A paused run's record would be posted at the end, days after the run began | S/cardsIntake.ts `importCards`, S/cardsOrder.ts |
| 11 | On the desktop a paused run that lands after a later run's change to the same text finds the text changed, so its card stays. There the later run (by its time) wins | S/runCardApply.ts |

Directions (open to challenge):
- D1. The entry keeps `cards` as on the desktop, same shape and limit.
- D2. The cards record of a landing: posted by the runner after `finish`, or handed to `finish` and appended by the server in the same turn. The second survives a runner that closes in between and a repeat, but must not cost the reply. An entry that ends without the loop (expired, denied, refused) must hand over the entry's cards too: the runner reads the entry, or the server takes them from the entry it is about to remove.
- D3. Without a reply: store on the turn, don't apply.
- D4. Order: by the time of the run, not of its end.

Estimate: 150 to 300 application lines, one PR.
