# #2374 stage E3 handoff (app-data reads enabled for opted-in assistants), PR `claude/irise3` (2nd PR of the batch)

PR `Refs #2374, #2377, #2150`; no closing keyword. E1b merged first (PR #2517). Entries MC-14360..14369 in `Agents/mc/irise3.md`; plans `PLAN-E1b.md`, `PLAN-E3.md` (rev 2 plus Gate 1 round 2 amendments) in this folder.

## Done
- A foreground `runSendWith` run bound to an assistant with `readsAppData` on registers an app-data run (target of the selected character, per-run asker, live `allowed` with a revocation latch) and advertises five read tools (`app_list`, `app_search`, `app_read`, `app_read_chat`, `app_read_settings`) in the same synchronous step. Scheduled, sub-task, compaction and Iris-sheet runs register and advertise nothing. `app_open_character` stays unadvertised.
- Asker: the existing `alertConfirm`, per run, kinds widen-to-character and private-character; abort, stop or revocation refuses and grants nothing.
- Per-assistant "Read app data" switch (off by default, on the assistant record, not copied by duplicate); help text and duplicate-dialog row; 5 `en.ts` keys in all 7 locales.

## Known limits to carry
- Grants last one run (MC-14103: session/remembered and the grant list UI are #2375 UI-2). Continue and the next send ask again.
- An out-of-scope private card asks twice (widen, then private).
- Opted-in runs offer tools, so streaming policy turns streaming off.
- T-RUN3 (scheduled/sub runs) is a source scan plus mutant, not a behavioural harness; the asker tests use an injected confirm, not the real alert queue; the `.rtb` check is a JSON round trip of the record.
- Hybrid proposal cards, Apply and "open it to apply", and `app_open_character` with its Open chip, are later stages (MC-14368).

## Device rows owed (Note 9 only, via the workflow-control lease and adbg guard, one device-runner per run; not run)
1. Switch on in the assistant manager, Quick Chat over a character: the assistant reads the open character and its attached modules without a question; another character asks Yes/No; a private card asks the private question.
2. Stop the reply while a question is showing: the question is withdrawn and nothing is granted.
3. Switch off then on mid-reply: later reads in that reply are refused.
