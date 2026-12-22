# MC entries from nodes3a1 (Node always-on S3a-1, server half of #2452)

Block MC-14655..MC-14664 (lane A). Lane A folds this file into Maintainer-Context. MC-14661..MC-14664 unused.

### MC-14655 — The Node runner is unpaired by a server route for signed-in pages plus an operator path; the Settings button waits for S4b, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), answering SIZING-S3a Q1. Offered "Server route + operator path (Recommended)", "Operator only", "Not in this ticket, build later" and "Never / not wanted", the maintainer chose the first: `DELETE /api/schedule/runner` for signed-in pages (never the runner key) and a documented operator path (stop the server, delete `save/__schedule-runner.json`, and remove the old key's hash from `__known_public_key_hashes.json` by hand; Gate 2 r1 F1). Waiting replies stay importable; `caps.scheduleRunner` turns false.

### MC-14656 — The Node outbox has fixed limits of 256 replies and 64 MiB; a full outbox skips new scheduled runs, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), answering SIZING-S3a Q2. Offered fixed limits, operator-settable limits, "Not in this ticket, build later" and "Never / not wanted", the maintainer chose fixed limits: `GET /api/schedule/runner` reports `outboxFull` at exactly 256 records or 64 MiB (MC-14658), and the runner skips with a notice (page half, S3a-2). No environment override.

### MC-14657 — A replaced or unpaired runner key's heartbeat verifies its signature and answers 403 `replaced`, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), answering Gate 1 r1 of S3a-1 (F2): `verifyJwt` refuses an unknown key with 400 before route logic, which contradicted D0 r6 T3-7/T3-13. The maintainer chose "Heartbeat checks signature, answers 403 replaced": the heartbeat route alone verifies a token for an unknown key and answers a byte-identical 403 for known-unbound and never-known keys; every other route keeps 400 `Unknown Public Key`.

### MC-14658 — `outboxFull` is reported at exactly the caps, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option): `outboxFull` is true when `count >= 256` or `bytes >= 64 MiB`. An append that would cross 64 MiB is still refused (409 `schedule-outbox-full`) and that run then ends not delivered after spending its tokens. Alternative "report full when less than one default reply of room remains" not chosen.

### MC-14659 — An unreadable or newer-format runner binding reads as not paired and is kept, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option): an unparseable or `v` newer `__schedule-runner.json` gives `paired:false`, `caps.scheduleRunner:false`, no runner key; the file is kept and logged and is replaced only by a new operator-started pairing, or removed by unpair (MC-350 keep-on-read). Residue: enrol over, or unpair of, an unreadable binding cannot name the previously bound key, which stays known with viewer rights until removed from the known-keys file by hand (limitation L-p).

### MC-14660 — Session rulings for S3a-1 within the plan, 2026-12-22

Kind: scope cut

- Tag: decisions. Orchestrator rulings inside existing decisions, no product trade-off: (1) a binding or outbox I/O error fails closed (runner and viewer routes 500 `schedule-runner-io`; `full()` true on an outbox I/O error; an absent outbox directory is empty); (2) enrol writes the known keys before the binding (deviation from D0 r6 section 2 consume step order, so a retry converges); (3) a body read of an unreadable outbox record answers 409; (4) the `restore-clear` epoch also renews on a put from an absent or unreadable doc (deviation from r6 section 4, which writes it only at `restore-clear`). Deferred, scope cuts: the runner-key storage-write backstop (S3a-2 after P-1; #2614 I-6/I-16 widens it), `substituteReferences` refusal for a paired runner (S3a-2 or S4b), allowing `kind:'exception-report'` and `needs` tokens in the server append (S3b, #2454, #2614 I-10), runner self-import (#2570), multi-page park merge (#2571).
