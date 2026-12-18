RECOMMENDATION: Keep the mechanism (per-attempt records on reply_store v1). Revision 4 replaces every outcome-only read with one total "attempt verdict" table, marks 5.5-5.7 step detail as B-2b reference design, and limits round 4 to that table and its readers. No maintainer question.

# Senior-advisor report: #2194 B-2 amendment + #2277 plan, after Gate 1 round 3

Dispatch sched2194-sa-1, 2026-12-18. Trigger: three consecutive substantive [REJECT] rounds (eligible). Direction only; no repository writes.

## Summary

- R3-1 is CONFIRMED from source. Its fix (`done` and 2xx) is right but is one instance of a class.
- The mechanism is sound. The defects come from a method gap: the reused component's contract was never tabulated.
- Round 4 will find siblings unless the plan enumerates every record shape once. Six are listed (S1-S6); S2 and S4 are new.

## ROOT CAUSE

reply_store v1 is a journal of **one HTTP exchange**, not a result outbox. F2, N2 and R3-1 are three wrong premises about it:

| Round | Plan assumed | Source says |
|---|---|---|
| F2 | any string is a key | lowercase canonical UUID only (per g1-r1; not re-opened) |
| N2 | one record per occurrence | one open per key; a refused open still sends (`streamed_fetch.rs:640-644`, `:677-683`, READ) |
| R3-1 | `done` means the reply succeeded | `done` means the transport completed and the body was stored, whatever the status (`streamed_fetch.rs:919-922`, `:978-981`, `:627-637`, READ) |

Each premise was checked only when a reviewer happened to open that line. F3 and N3 are a separate class (the page's commit order and fencing), do not depend on reply_store semantics, and are resolved.

## MISSED INSIGHT

1. **Neither half of the R3-1 predicate is enough alone.** A status-200 response can end `failed`: `end_done` downgrades on body overflow or a body write error (`streamed_fetch.rs:627-635`), and a mid-body transport error ends `failed` with status 200 (`:958-973`).
2. **Three success conventions already exist**; the plan must name the one it uses: notices use `done`, stored, 200..=299 (`reply_notice.rs:86-94`); the page failure test uses `done` and non-2xx (`src/ts/nativeReply/ownedBody.ts:52-62`); stream replay uses `status === 200` only (`src/ts/nativeReply/reconcile.ts:383`).
3. **The runner's result is not an outcome.** `run_fetch_slotted` returns `{"success": true}` for every completed transport (`streamed_fetch.rs:987`), including a 503 and an end that `end_done` wrote as `failed`. The end stamp carries no status unless a notice announced it (`:613-618`), and E1 has no notice link. Plan 5.5 step 4 does not say which signal the job reads.

## RECOMMENDED STRATEGY

**A. Accept R3-1, generalised.** Add one "attempt verdict" table to 5.6 and make it the only place the plan interprets a record. It is a pure function of the listing fields (`state`, `outcome`, `status`, `detail`) and never inspects a body. The job (retry, settle, notify) and intake (candidate, consume) both use it over the durable listing, so they cannot disagree. Rows (complete over `classify`, `reply_store.rs:394-437`, plus `live`):

| Listing | Verdict | Job | Intake |
|---|---|---|---|
| terminal, `done`, status 2xx | success | settle `done`, notify | the only import candidate |
| terminal, `done`, status 429/503/529 | retryable | retry if attempts remain, else `failed: http N` | never a candidate; consumed with the occurrence |
| terminal, `done`, other or absent status (3xx, 402, 500) | final failure | `failed: http N`, no notice | consumed |
| terminal, `failed`, transport, status absent | retryable (pre-head) | as 5.7 | consumed |
| terminal, `failed`, transport, status present | final failure | no retry | consumed; partial discarded (W1 rule) |
| terminal, `failed`, body too large or not stored | final failure | no retry | consumed |
| terminal, `stopped` | final `failed: stopped` | - | consumed |
| incomplete or dead (no end) | interrupted | - | consumed after the ledger write |
| live | none yet | - | occurrence skipped |
| unreadable | none | - | held, never deleted |

Choose 2xx, not 200. An unusual 2xx body then reaches the parse step and is held `parse`; with 200-only it would be consumed as a failure, which breaks "a paid reply is never dropped".

**B. Sweep every reader in the same pass.** PLAN.md r3 lines that read `done` as success (grep `\bdone\b`: 44 matches on 27 lines; 23 lines read in context, PARTIAL: `:357`, `:395`, `:834`, `:921` not opened):
- `:51`; `:97`, `:100`; `:118-119`; `:137`, `:141`, `:154` (W2);
- `:222` (5.4 "a `done` record of any attempt wins");
- `:241-244` (5.5 steps 3-5); `:256` ("bodies of failed responses are not stored");
- `:284-285`, `:296-297`, `:332`, `:339` (5.6);
- `:634-636` (I-S2); `:704` (AS-2-13); `:756` B2-T4 rows (1), (7), (14), (21); `:759` B2-T7; `:766` B2-T13.

**C. Sibling checks (settle each in revision 4).**
- **S1. Settle source.** The job settles from the verdict of its own record's listing, not from the runner result or the stamp.
- **S2. Cancel between attempts (new).** 5.8 says the job "polls the mark between chunks" (`:359`). Nothing in 5.5 or 5.7 checks the mark before a retry send or during the 20 s and 60 s waits (grep "cancel mark": 9 matches, none in 5.5/5.7). A restore disarm or switch-off during a wait is then followed by a paid send. Direction: `noteAttempt(n)` is the locked gate; it refuses when the claim carries a cancel mark, and the loop ends `failed: stopped`. Attempt 1 needs the same check between claim and open.
- **S3. Gap in 5.7.** "Before the response head" and "after a body byte" leave "head received, no body byte" unclassified. The table makes it final. Confirm against the MC-13148 addendum, which this review did not open.
- **S4. Refused redirect must not be retryable (new).** If the refusal surfaces as a send error, the record is `failed`, transport, status absent: the same shape as a pre-head network failure, so 5.7 retries it twice. Contract row: a refused redirect is a final failure. B-2b picks a form that keeps it distinguishable (for example the 3xx returned as a completed response, which the table already makes final).
- **S5. Stored non-2xx body versus I-S4.** A completed non-2xx body is provider-authored text written verbatim to `body.bin`. Correct `:256` and I-S4: it is never imported, shown (no Read or Copy in history), logged or put in a notification, and is removed at the earliest safe point. B-2b decides whether the job consumes its own non-success record once the claim holds the attempt outcome; intake stays the backstop.
- **S6. Parse is the second gate.** A 2xx body that parses to a provider error or empty text is held `parse`, never imported. The "reply ready" notice can then over-claim; the page path accepts the same (`ownedBody.ts:48-50`). State it as a known limitation.

**D. Tests and mutants.** Use real-producer fixtures (g1-r3's list is right). Add two mutants so both halves are pinned: "candidate is any `done` record" and "candidate is any 2xx record" (the second must fail on a status-200 `failed` record). Add rows for S2 and S4.

**E. Stop over-specifying B-2b here.** Section 10 row 6 already gives B-2b its own Tier 2 critical Gate 1 plus an advisor challenge. Three rounds on a 132 KB document each cost a full opus read to find one implementation-level premise. Do not delete vetted text; add a short scope statement:
- **Binding for B-2b:** I-S1..I-S10, the verdict table, the key rule, the intake fence and commit-order rules, the acceptance scenarios, and the required tests and mutants by behaviour.
- **Reference design, re-gated at B-2b Gate 1:** step sequences in 5.5, hook and function names, fixture shapes, route R or K internals, where the ownership flag lives.
- W-1 (#2277) stays implementation-grade: this plan is its plan, and round 3 passed it.

Round 4 reviews the verdict table, the reader list in B, S1-S6 and the scope statement, as g1-r3's round note allows.

## NEXT INVESTIGATION

1. **Is the table total?** The designer re-reads `classify` and the five `end_*` call sites. A reachable shape with no row gets one before round 4; otherwise proceed.
2. **Does a ruling fix S3?** Read the MC-13148 addendum and MC-13230. If they set the boundary, follow them. If silent, use no-resend and record the reading.
3. **Round 4 outcome.** A pass, or a reject on a table row: finish normally. A reject on a B-2b implementation detail outside the binding list: move the item to B-2b's Gate 1 inputs, no fifth revision. A reject on a binding contract outside this layer: return to the advisor.

## DO NOT

- **No dedicated outbox writer.** It adds a second frozen format (MC-350) with its own list, consume, sweep and unreadable rules. It would have moved F2, N2 and R3-1, not avoided them.
- **No change to reply_store or the tee so a non-2xx ends `failed`.** `done` for a completed non-2xx is deliberate and pinned (`reply_notice.rs:86-90`; tests named in g1-r3), and the page path depends on it.
- **No abort at a non-2xx head to avoid storing the body.** The stop end writes no status (`streamed_fetch.rs:705-713`), so the record loses what the verdict needs.
- **No reading the runner result, or `stored` alone, as success.**
- **No narrowing to 200, and no body sniffing in the native verdict.**
- **No rewrite of sections 7-9.** They passed; edits there reopen review.

## Product questions

None required. One conditional: keeping non-2xx bodies to show provider error text in history would be a security trade-off for the maintainer (MC-13413). S5 avoids it.

## UNCERTAINTY

- reqwest redirect behaviour (S4) is from general knowledge. `Cargo.lock` resolves 0.12.28 and 0.13.5; neither source nor which one `streamed_fetch.rs` uses was opened. B-2b Gate 1 verifies.
- S2 rests on a grep, not a full read; sections 12-16 were not read in full.
- S5's risk (a provider echoing a credential in an error body) is INFERRED, not demonstrated.
- Whether the job can list its own key right after the runner returns is INFERRED from the slot's lifetime.
- No test or build was run. All claims are READ or reasoning.

## Evidence

- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\sched2194`, HEAD `b832fc921`, local `origin/main` `8b8bd50be`. `git diff --stat HEAD 2dcc6f5a4` and `HEAD origin/main` over `reply_store.rs`, `streamed_fetch.rs`, `reply_notice.rs` showed no change to those files. No fetch.
- READ: `streamed_fetch.rs:330-341`, `:496-747`, `:780-1029`; `reply_store.rs:1-130`, `:376-441`, `:712-801`; `reply_notice.rs:1-110`; `reconcile.ts:186-217`, `:366-395`; `ownedBody.ts:44-69`; PLAN.md `:1-58`, `:89-156`, `:209-396`, `:522-661`, `:749-776`; g1-r3.md and `Agents/mc/sched2194.md` whole; g1-r1.md and g1-r2.md finding headings only.
- R3-1 CONFIRMED by reading; its two pinning tests were not opened or run.
