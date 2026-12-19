STATUS: GATE 1 PASSED (round 4 [EDITORIAL], `g1-r4.md`; editorials R4-E1..E3 applied by the orchestrator, see section 20)

# #2194 B-2 amendment (Android unattended scheduled runs, cross-platform wrap, controls) and #2277 (hidden Hybrid run waits): Tier 2 plan, revision 4

Intended path: `Agents/stages/2194/PLAN.md` in worktree `sched2194`. The designer role has no repository write, so this revision is at `%TEMP%\risu-b715\sched2194\plan-r4.md`. The orchestrator copied it into the worktree and then applied only the round-4 editorials (section 20).

**Base.** `origin/main` 2dcc6f5a4, read with `git show` and `git grep` (no fetch by this session). The worktree HEAD is still b832fc921. The local `origin/main` ref has since moved to 8b8bd50be (not by this session); `git diff --stat 2dcc6f5a4 origin/main` over `reply_store.rs`, `streamed_fetch.rs`, `reply_notice.rs` and `src/ts/nativeReply` prints nothing. `git diff --stat b832fc921 origin/main` over the files this plan cites changed only `utilityConversation.svelte.ts` (+102/-6), whose prompt sites are cited at their 2dcc6f5a4 lines. Revisions 3 and 4 re-read their new citations at 2dcc6f5a4 (section 18).

**Scope.** Docs only: no application code.

**Rulings.** MC-13410..13418 (`Agents/mc/sched2194.md`), MC-13401/13402 (`Agents/mc/r1a1.md`, still untracked in the `r1a1` worktree), plus those cited in each section.

**Labels.** READ (opened this session, file:line), DOCS (repository record, cited), INFERRED, UNVERIFIED. Each premise is marked REOPENED or INHERITED FROM SIZING in section 18.

This plan **amends** `Agents/stages/2193/DESIGN.md` Part B by reference. B3 records, the B3.5 runner and I-B1..I-B8 stay. It does not rewrite Part B. Where a Part B rule changes, the change is named "Amends B3.x".

## Revision 4 changes

Gate 1 round 3 (`g1-r3.md`, [REJECT]) was the third consecutive substantive reject (r1 F-series, r2 N1-N3, r3 R3-1). Per gates, the senior-advisor was consulted before this revision (`sa-r1.md`, dispatch sched2194-sa-1). **Revision 4 follows that direction**: keep the mechanism (per-attempt records on reply_store v1); replace every outcome-only read with one total attempt verdict table; settle siblings S1-S6; mark the B-2b step detail as reference design. Dispositions are in section 20.1. Sections 7-9 are not rewritten; only the round-3 editorials touch 7.3, 10 and RK-11.

| Finding or direction item | Class | Edited sections |
|---|---|---|
| R3-1 a completed non-2xx response ends its record `done`; the plan read `done` as success | substantive | 5.6 "Attempt verdict" (new; the only place a record is interpreted) and every reader: Summary, 2, 3, 4 (1a, 2, 2b, 2c-2g new, 4b, W2), 5.4, 5.5, 5.6 (key, turn ids, intake step 2, step 3, step 8, Held), 5.7, 6, 11 I-S2/I-S11, 13 AS-2-13/AS-2-15..18, 14 B2-T4/B2-T7/B2-T13/B2-T18/B2-T19, 15 MS31/MS33/MS38-MS47, 16 RK-12, 17 |
| Advisor S1: settle source | direction | 5.5 steps 3-5, 5.6 table ("Job" column), I-S11, B2-T7 (r1, r3), MS40 |
| Advisor S2: cancel mark before every send and during retry waits | direction | 3, 4 (2e), 5.4, 5.5, 5.7, 5.8, I-S12, AS-2-5, AS-2-17, B2-T7 (r5, r6), MS41/MS42 |
| Advisor S3: head received, no body byte | direction | 5.6 table V5, 5.7, OI-10, B2-T7 (r8), MS44 |
| Advisor S4: a refused redirect is a final failure | direction | 4 (2f), 5.5 transport, 5.6 table V3, 5.7, AS-2-18, B2-T7 (r7), MS43, RK-15, OI-1 |
| Advisor S5: stored non-2xx body vs I-S4 | direction | 5.5, 5.6 (step 3, Held), 11 I-S4, B2-T4 (26), MS45, RK-14 |
| Advisor S6: parse is the second gate; "reply ready" can over-claim | direction | 5.6 table notes, 12, RK-13 |
| Advisor E: binding contracts vs B-2b reference design | direction | "Scope of this plan's B-2b text" below, 5.5, 10 row 6 |
| R3-E1 the default classic sidebar's menu Home entries render only while the menu is open | editorial | 7.3 (menu toggle badge), 10, 11 I-W4, 14 W-T9 (e), 15 WM16 |
| R3-E2 `replacedStamp` is synchronous | editorial | 5.6 step 4, 18 |
| R3-E3 classic header collisions on wide layouts | editorial | 16 RK-11 |
| OI-9 judged within MC-13417 by round 3 | note | 19 (OI-9 closed) |

No ruling is changed and no product decision is made. OI-10 records one reading of the MC-13148 addendum (the retry boundary is the response head, and the overload signal is read from the status only) for Gate 1 to confirm. It narrows retries inside the ruling and is not a BLOCKER.

### Scope of this plan's B-2b text (advisor E)

B-2b (section 10 row 6) has its own Tier 2 critical Gate 1 with a senior-advisor challenge. This plan binds contracts and leaves implementation steps to that gate.
- **Binding for B-2b:** I-S1..I-S12; the attempt verdict table (5.6) and the rule that every reader uses it; the record key rule; required ownership and the one-store-instance rule; the send gate (S2) and its ordering; the intake fence, stretch and commit-order rules (5.6 steps 2, 4, 7, 8); the persisted formats (5.1, the 5.4 claims file, the outbox blob); the acceptance scenarios (13); and the required tests and mutants **by the behaviour they pin** (14, 15).
- **Reference design, re-gated at B-2b's Gate 1:** the step detail of 5.5-5.7 beyond the binding rules above (the job sequence in 5.5, the mechanics of 5.6's steps such as trigger hooks and command shapes, the retry loop in 5.7); hook, function and command names; fixture shapes and helper names; route R or K internals (registry, the form of required ownership, the redirect-refusal form); where the ownership flag lives; whether the job consumes its own non-success records (S5).
- A B-2b Gate 1 finding against reference design is settled there, with no revision of this plan. A finding against a binding contract returns to this plan.
- **W-1 (#2277) stays implementation-grade.** This plan is W-1's plan, and rounds 2 and 3 passed its design.

## Revision 3 changes (history)

Gate 1 round 2 (`g1-r2.md`, [REJECT], second consecutive substantive reject). Dispositions are in section 20.2. Round-1 findings F1-F13 were all marked RESOLVED by round 2; their edits stay as in revision 2.

| Finding | Class | Edited sections |
|---|---|---|
| N1 pill and badge exist only on the opt-in chat-shell surfaces | substantive | 7.1, 7.3 (one shared `UtilityWaiting` component on the shell header, the classic header on every layout, the shell `sidebar-home` and the classic Sidebar Home entries), 10, 11 I-W2/I-W4, 13 AS-W1, 14 W-T8/W-T8w/W-T9, 15 WM13-WM15, 16 RK-11 |
| N2 retries reuse one record key, which reply_store v1 opens once; a refused open runs unowned | substantive | Mechanism check, 2, 3, 4 (case 2, W1), 5.4, 5.5, 5.6 (store instance, per-attempt key, required ownership, intake grouping), 5.7, 9.2, 10, 11 I-S2/I-S10, 13 AS-2-13, 14 B2-T4/B2-T7/B2-T16/B2-T17, 15 MS28/MS31-MS34, 17 |
| N3 intake stretch omits the fence and restore re-check | substantive | 5.6 (steps 1-8), 11 I-S3/I-S9, 14 B2-T4 rows 15-19, 15 MS35/MS36, 17 |
| E1 `ShellSidebar.svelte` path | editorial | 7.1, 7.3, 10, 18 |
| E2 recovery-screen module graph | editorial | 5.10, 10 |
| OI-7 confirmed technical | note | 5.6 "Send during a native run", 19 (OI-7 closed, copy note kept) |

No ruling is changed. No new product decision; section 19 OI-9 records one presentation reading (the classic header shows on wide layouts while a question waits) that Gate 1 should confirm is within MC-13417.

### Mechanism check after two rejects

The second-reject rule asks whether the defects are symptoms of a wrong mechanism.

- **N2 is a symptom of reusing per-request semantics, not of the outbox design.** reply_store v1 is "one versioned record per owned streamed request" (`reply_store.rs:1`). Its open refuses an existing key twice: once in the live set (`:590`) and once at `create_dir` (`:609-611`). streamed_fetch's owner policy is built for interactive page requests: a refused open "then runs exactly as an unowned one" (`streamed_fetch.rs:640-644`, `:677-683`), which is right for a page that still gets its stream events but wrong for a job with no page. Revision 2 mapped one *occurrence* (several sends) onto one *request* record and kept the page's fallback. The checked class has three members:
  1. **One key for several sends** (N2 as found).
  2. **A refused open still sends** (N2's loss path).
  3. **Two store instances over one root (found during this check).** The live set and the process nonce belong to one `ReplyStore` value; clones share them (`:330-348`). A second instance over the same root would not see the job's live key. Its `list` would then sweep temps inside the job's record directory (`:704-705`) and remove a record directory that is still empty (`:708-709`). Its `classify` would read an end-less ticket from another nonce as `dead` (`:420-421`), and `consume` removes a dead record (`:795-798`, `:850-861`). Revision 2 did not say which instance the page reads through.
- **Alternatives weighed.**
  - **(i) Per-attempt keys on reply_store v1 (chosen).** Each send is one request with one record, exactly the model reply_store was written for. The key is UUIDv5(namespace, `"<id>\n<slotKey>\n<attempt>"`). Two more rules close members 2 and 3: E1 ownership is *required* (a refused open sends nothing), and one store instance per process serves both the writer and the page reader. Cost: a page-side grouping rule in intake and one flag in the owner path. No format change, no change to `is_reply_key` or the committed fixture.
  - **(ii) A dedicated small outbox writer.** It removes the coupling to streamed_fetch's owner policy. But it adds a second persisted format to freeze under MC-350, with its own list, read, consume, unreadable-kept and temp-sweep rules, its own fixture and durability tests, and its own page commands. That is more code and more persisted-format surface for the same guarantees, so it is rejected.
  - **(iii) One record held open across attempts** (G1's option b). This needs a wrapping journal that suppresses `end.json` for retryable failures and so changes the ReplyTee end contract (`streamed_fetch.rs:593-637`). Rejected as larger.
- **N3 and N1 are not reply_store symptoms.** N3 is a fence placement: Part B's own stretch re-checks `restoreInProgress()` and the seal (DESIGN `:130`). N1 is a missing surface. Both are local.
- **Conclusion.** The mechanism (S, claim, outbox in reply_store v1, serialized intake, parking registry) stands. The change is (i), plus the fence re-check and the classic surfaces.

## Summary

- **B-2 (FR-2 final for tool-free runs on Android, MC-13202/13281).** The visible page writes a versioned **due copy** under `noBackupFilesDir`: the prepared request with credential placeholders, the Keystore envelope, the arm, a profile stamp and precomputed slots. An inexact allow-while-idle alarm wakes a job, which takes the **one native claim**, unwraps the key natively and sends.
  - **One outbox record per attempt.** The key is a lowercase UUIDv5 over `(id, slotKey, attempt)`. A refused open sends nothing. The page reads through the same store instance as the writer.
  - **Intake.** The page imports the occurrence's single success record (MC-13142 shape) at most once and stays the only store2 writer. A record is interpreted only through one attempt verdict table over its listing fields (5.6): success is `done` with status 2xx, so a completed non-2xx response, which reply_store also ends `done`, is never a candidate. Import is one serialized chain. It defers while the target is busy, a restore is in progress or the schedule seal is set, and re-checks the fence inside its synchronous stretch. Both turns go in one store mutation. Records are consumed only after a save commit covers the append (`saveAndWait`) and no restore has begun.
- **Option S (MC-13414).** A schedule due while the app is visible runs in the page with live streaming; the native job runs only while hidden; both take the same native claim. Section 9 compares S with X and X+ and keeps S.
- **Liveness (amends B3.3).** Owners are opaque `{host, incarnation, instance}`. A page reload never fails a live native claim.
- **Restore order.** B-2a's native clear joins R-1a1's single `disarmSchedulesForRestore()` step, so every hooked path covers it, including the restore point (MC-13401) and the recovery install (MC-13402). It is loaded lazily, so the recovery graph stays small.
- **#2277 (MC-13415..13418).** A token-cap or delete-oldest question with no holder parks in memory and is asked by the next holder that mounts. Stop answers No, and there is no timeout. One shared component shows the pill in every roleplay chat header (shell or classic, single or group, any layout) and the badge on every Home entry (shell or classic). There is also a desktop notification, and the Android needs-you notice is kept.
- **Tickets.** W-1 (#2277); R-1a1, B-1a, B-1b as planned; B-2a; B-2b; B-2c (device acceptance).
- **No open product question.** OI-9 was judged within MC-13417 by round 3; OI-10 is a reading of the MC-13148 addendum for Gate 1 to confirm. Approval items are in section 10. B-2b step detail is reference design, re-gated at B-2b's own Gate 1.

## 1. Requirements and scope

**Binding rulings:**
- MC-13410..13418;
- MC-13401, MC-13402 (restore point and recovery install disarm, fail-stop);
- MC-13140..13149 with addenda (`Agents/mc/subrun.md`);
- MC-13200..13212 (`Agents/mc/bgdir.md`);
- MC-13230, 13233, 13235; MC-13281; MC-13330..13335; MC-13340/13341; MC-12894;
- MC-350, MC-223, MC-774, MC-175, MC-123, MC-3074/3076;
- MC-058; MC-5574..5576;
- MC-3638 (theme packs; no new protected part).

| Req | Text | Source | FR / label (MC-13200) |
|---|---|---|---|
| RQ1 | An Android tool-free scheduled run starts, runs, persists and notifies with no UI and no tap, also after the process is reclaimed. Best effort; no force-stop guarantee | MC-13202..13204, 13281 | FR-2 **final** (tool-free) |
| RQ2 | E1 first; any E2 spike is evidence only | MC-13410 | planning |
| RQ3 | Same adjustable 15-min grace on Android; "may be late" copy; history shows the actual start time | MC-13411, 13230 | FR-2 final |
| RQ4 | Grace applies to the start only; a run started in time imports its reply once, even if it ends later | MC-13412 | FR-2 final |
| RQ5 | E1 serves only Bearer, named-header and URL-query-key providers. Confirmation refuses SigV4, Vertex OAuth, `${NAME}` refs and rotated multi-key fields with a named reason. No derived credential in any file | MC-13413 | FR-2 final (restriction P, section 12) |
| RQ6 | Due while visible: the page runs with live streaming. The native job runs only while hidden. One shared native claim | MC-13414 | FR-2 final |
| RQ7 | Controls: kill switch, caps, history, cancellation, notification controls, bounded retries (status 503/429, never 402), no duplicate execution | MC-13148 addendum, MC-13210, 13230 | FR-6 milestone (N8 completes) |
| RQ8 | Hidden Hybrid/Utility token-cap and delete-oldest questions wait; round cap and approvals unchanged | MC-13415, 13418 | FR-6 milestone ("pause and notify", attended runs) |
| RQ9 | Parked question: no timeout, memory only; process death leaves an interrupted turn | MC-13416 | same |
| RQ10 | Surfaces: Home badge on every platform, Android needs-you kept, desktop system notification (permission on first use), non-modal RP header pill | MC-13417 | same |
| RQ11 | Desktop resident runner (N4) and Node (N5-a) are not built here; the shapes must not preclude them | MC-13205, 13330, 13334 | FR-7/FR-8 follow-ups |
| RQ12 | Hooks reserved for N6 (unattended read), N7 (proactive) and N9 (background sub-runs). D6 binds the first dispatch-and-wait capability | MC-13207..13209, 13235 | follow-ups |
| RQ13 | Every profile-replacing path disarms first and fail-stop, including a restore point and a recovery install | MC-13291, 13401, 13402 | FR-2 final (B-2a joins the step) |

**Out of scope:** any code; the Node runner; exact alarms for runs (MC-13146 addendum); push channels (MC-13211); E2; tool-bearing unattended runs; a persisted paused state (section 7.5).

## 2. Records: the four concepts, by reference (adopts reconciliation 1(a), 4.3)

| Concept | Record | Where | Changed here? |
|---|---|---|---|
| Definition | `utilitySchedules` item (envelope v1, `id`, `updatedAt`) | config root, DESIGN B3.1 | no |
| Authorized revision | arm `{hv, hash, at}` | page state file, B3.3 | no. Native code treats `hash` as an opaque equality token (reconciliation 3.3) |
| Occurrence | `(id, slot)` with the `slotAt` instant | B3.3/B3.4; on Android also the native claim key | key reused |
| Attempt | claim `{owner, attempt, recordKey}`; retries reuse the claim (I-B3). **Each attempt has its own outbox record** (revision 3) | page state file (desktop, and Android before B-2); native claims file (Android after B-2a) | **owner shape amended** (5.4) |
| Result | Android: the occurrence's one success outbox record (attempt verdict V1, 5.6), imported as a `sched` turn plus the reply. Everywhere: the terminal ledger state | outbox in `noBackupFilesDir`; turns in store2 | **new outbox** |

**Wording rule (reconciliation 3.5):** **at most one execution per occurrence, at most one import per result.**
- The provider call is never promised exactly once. A narrow retry after a failure before the response head can bill a request twice, because the provider may already have accepted it. A retried success is stored and imported (5.6); a retried request is never sent without a record of its own (5.5).
- Caps count every attempt (5.8).
- **A record's `outcome` is not the result (revision 4).** reply_store v1 journals one HTTP exchange: `done` means the transport completed and the body was stored, whatever the HTTP status (`streamed_fetch.rs:978-981`, `:627-637`). Whether an attempt succeeded is decided only by the attempt verdict table (5.6).

## 3. Worked example (four concepts)

Schedule `S1` "Summarise yesterday": daily 08:00, conversation `C7`, Android, switch on.

1. **Definition and authorized revision.**
   - Definition: item `S1` (`updatedAt` u3).
   - Authorized revision: the user confirms the card, which writes arm `{hv:1, hash:h1, at:a1}` to the page state file.
   - The page writes due entry `S1` (rev r1) with `arm {h1, a1}`, `stamp` (the current store2 `replacedStamp`) and slots for the next 31 days.
2. **Occurrence.** `(S1, 2027-01-05T08:00)`; `slotAt` is the instant.
   - The alarm fires at 08:01:30 (inexact). The app is hidden and its process was reclaimed, so a fresh process starts with incarnation `P2`.
3. **Attempts.** Job `w9` takes claim `S1|2027-01-05T08:00`, recorded as `{state:claimed, attempt:1, recordKey:k1, owner:{host:'android-job', incarnation:'P2', instance:'w9'}, startedAt 08:01:31}`.
   - `k1` is the lowercase UUIDv5 of `(S1, 20270105T0800, 1)` (5.6). The claim is durable before record `k1` is opened and before any byte is sent. Just before the open, the send gate `noteAttempt(1)` confirms under the claims lock that no cancel mark is set (5.4).
   - Lateness is 91 s, under the grace, so the run proceeds (MC-13411).
   - Attempt 1: record `k1` is opened, the request is sent, and the network fails before the response head. The owned request writes `k1`'s end as `failed` (transport, no status): verdict V4, retryable (5.6). `k1` holds no reply bytes: `part.bin` is created only at the first body chunk of a status-200 head (`reply_store.rs:20-23`, `streamed_fetch.rs:582-584`).
   - After 20 s, during which the job polls the cancel mark, the send gate `noteAttempt(2)` finds no mark and durably writes `attempt:2, recordKey:k2`, where `k2` is the UUIDv5 of `(S1, 20270105T0800, 2)`. Record `k2` is opened, then the request is sent again (5.7).
4. **Result.** The body streams into record `k2`, which ends `done` with status 200 and 1,840 tokens. The job lists `k2` through the outbox store; its verdict is V1, success, so the claim moves to `done`, and a private notification says "Scheduled reply ready".
   - At 12:30 the user opens the app. The intake chain lists `k1` (`failed`, transport, no status: V4) and `k2` (`done`, 200: V1, success), groups them by `(S1, slot)` from their blobs, and finds the claim settled.
   - It checks the install id, the `stamp`, that no restore is in progress and the seal is clear, and that `C7` is present, saved and runnable. It then reads and parses `k2`'s body.
   - `C7` is not busy. In one synchronous stretch, intake re-checks every one of those conditions, reloads the open copy, appends the user turn (id `k2/u`) and the reply (id `k2/a`) in one store mutation, and reloads again.
   - It waits with `saveAndWait` until a save commit covers that append. It re-checks that no restore began, then consumes `k2`, then `k1`. The ledger mirror records `done` once, and history shows the start time 08:01:31.
5. **Edits and restores.**
   - If the user had edited S1 at 10:00 (new arm `h2`), the 08:00 result still imports: it started under `h1` within the grace (MC-13412).
   - If a restore had run at 09:00 instead, the stamp changes and the result is held (5.6). If a restore starts while intake is between its listing and its stretch, the stretch sees it and appends nothing (5.6 step 4).

## 4. Walkthroughs (reconciliation cases 1-4 and failure windows)

**Mapping (INFERRED; the reviewer's letter itself is not in the inputs):**
- case 1: the app opens as the native job fires (rec. c2, line 145);
- case 2: uncertain provider outcome (c3);
- case 3: exit after the conversation save, before the outbox acknowledgement (c4);
- case 4: import, restore, deletion or credential change while queued (c5).

| Case | Sequence | Outcome | Test |
|---|---|---|---|
| 1a | Job claims at 08:01:30. The user opens the app at 08:01:40, and the page timer sees `(S1, slot)` due | The page's claim call returns `held: live`: the owner is android-job, of the current incarnation, in the native live set. The page shows the B3.6 mirror line ("Scheduled reply being written"; the copy never says "Send waits", OI-7) with Stop (cancel mark, 5.8), and sends nothing. Intake skips the occurrence while its claim is live, and imports the success record once it lands (5.6). `cancel_all` cannot touch the run, because E1 is not in the page's registry (5.5). The same outcome follows if the app comes forward between the job's visibility check and its claim (I-S8) | B2-T3, B2-T14, DV-13 |
| 1b | The page is visible at 08:00 and claims first; the job wakes at 08:01 | The job sees the app visible and does not claim (MC-13414). Even if it tried, `page/P2/pg1` holds the claim, so the job exits quietly | B2-T14 |
| 1c | The job woke while the app was visible and deferred; the app is hidden at 08:03 before the busy page claimed | On hide the page calls `rearmNow`, and native code re-enqueues a check. The job either claims within the grace or records `missed: busy` | B2-T14 |
| 2 | Connect succeeds and the request is sent, but the socket dies before the head | Narrow retry. Record `k1` ends `failed` (transport, no status): verdict V4, retryable. After the wait, the send gate `noteAttempt(2)` writes `k2`, record `k2` opens, and only then is the request sent again. Duplicate billing is possible and stated. At most 2 retries. If an attempt's open is refused, that attempt sends nothing and the claim settles `failed: record` | B2-T7 |
| 2b | Attempt 2 succeeds | Record `k2` ends `done` with a 2xx status: verdict V1, success. Intake imports `k2` once (turn ids `k2/u`, `k2/a`), then consumes `k1` without a second outcome report | B2-T7 (r1), B2-T4 (14) |
| 2c | Attempt 1 gets a 503 head with a JSON error body that completes; attempt 2 gets 200 (new in r4) | `k1` ends `done` with status 503 and the error body in `body.bin`: the real producer does this (`streamed_fetch.rs:978-981`; pinned by `a_non_200_head_writes_no_part`). Verdict V2, retryable. The job waits, passes the gate and sends attempt 2; `k2` is V1. Intake's only candidate is `k2`; `k1` is consumed after the ledger write and its body is never read (S5) | B2-T7 (r1), B2-T4 (14) |
| 2d | A single attempt gets 402 (or 500, or a 3xx) and completes (new in r4) | `k1` ends `done` with that status: verdict V3, final failure. The claim settles `failed: http 402`. No "reply ready" notice; nothing is imported; `k1` is consumed unread at the next intake | B2-T7 (r3), B2-T4 (24), B2-T13 |
| 2e | A cancel mark (Stop, Pause all, switch-off, restore disarm, schedule delete or change) is set during a retry wait, or between the claim and attempt 1's open (new in r4) | The job sees it at its next poll, or the gate `noteAttempt(n)` refuses under the lock. No further record is opened and nothing more is sent; the claim settles `failed: stopped` | B2-T7 (r5, r6) |
| 2f | The provider answers with a redirect (new in r4) | Redirects are refused. The refusal is a final failure (V3 in the recommended form), never classed as a pre-head network failure, so it is not retried (S4) | B2-T7 (r7) |
| 2g | A 200 or 503 head arrives, then the connection drops, before or after a body byte (new in r4) | `kn` ends `failed` (transport) with the status: verdict V5, final failure, no retry (S3). Any `part.bin` is discarded with the record | B2-T7 (r8), B2-T4 (23) |
| 3 | Import appends `k2/u` and `k2/a`, a commit covers the append, and the process dies before consume | At the next intake, `k2` is listed and the pair mutation answers `exists`. Intake waits for a commit covering the current mark, then consumes `k2` and the occurrence's other records without a second append | B2-T4 |
| 3b | The process dies after the append, before a commit covers it | Nothing reached store2; the next intake appends once | B2-T4 |
| 3c | A record lands while a send is preparing on `C7`, a page run is live on `C7`, or a W-1 parked pre-send question holds `preparing` | Intake defers and appends nothing. It retries when that run or prepare ends (5.6 trigger), or at the next trigger. The pair never lands between a run's user turn and its reply | B2-T4 |
| 3d | Two triggers fire close together (record landed and becoming visible) | The second pass starts only after the first one ends, including its durability wait. One append, and consume only after the commit | B2-T4 |
| 3e | The pair does not fit (`entry-full`, `too-many-pages`), or `C7` is read-only | The record is held with the reason, listed in history and not consumed | B2-T4 |
| 3f | A restore begins (in-app `.rtb`, restore point, `.bin`) while a pass awaits the body read | The stretch sees `restoreInProgress()`, the schedule seal or a replaced root and appends nothing. The record stays. After the restore, the next pass holds it on the stamp, or imports it if the restore was refused with nothing replaced | B2-T4 (15)-(18) |
| 3g | A restore begins after the append, while intake waits for the commit | Consume re-checks the restore state, the seal and the root, and leaves the record. The next pass decides: it holds on a changed stamp, or answers `exists` and consumes on an unchanged profile | B2-T4 (19) |
| 4a | A restore of any kind (5.10) while S1 is due or queued | The disarm step runs before any other clear. Its native part removes due entries, cancels alarms and work, and sets cancel marks on live claims, durably. If it fails, the path stops with nothing replaced. A late **success** record (V1) carries the old `stamp` and is **held**, never imported; a stopped or failed record is consumed with the occurrence | B2-T5, B2-T4 |
| 4b | Schedule deleted, switch turned off, or model/URL changed while queued | The due entry is removed durably before the change is reported done. A live run gets a cancel mark. If it completes with a success verdict before it sees the mark, it is imported, because it started in time (MC-13412) | B2-T5 |
| 4c | Key swap while queued | The entry is rewritten with the new envelope (new `rev`) before the swap is reported done. A claim taken after the rewrite uses the new key. At most one in-flight request may finish with the old key, which was already unwrapped in memory | B2-T5 |
| 4d | The envelope cannot be opened (`INVALIDATED`/`UNREADABLE`, `VaultPolicy.kt:204-220`) | The slot fails closed with `failed: key unavailable`: no send, no other key (MC-123), one needs-you notice | B2-T11 |
| W1 | Kill after send, before any outbox byte | The current attempt's ticket was written before the send (`reply_store.rs:6-7`). That leaves a record without an end and a `claimed` claim from incarnation P2. The next incarnation reads the claim as abandoned and records `failed: interrupted`, with no resend. Intake consumes all the occurrence's records after the ledger write; a partial body is discarded like a stage-1 abort (unchanged from r2) | B2-T3, B2-T4 |
| W2 | Kill after an attempt's record reaches verdict V1 (`done`, status 2xx), before the claim is set to `done` | The next intake finds the occurrence's success record and imports it, because the result exists. The claim is settled `done` from the record. A record of that moment with any other verdict leaves the abandoned claim's `failed: interrupted`, and the record is consumed | B2-T4 |
| W3 | Page reload (same process) during a live native claim | A new page instance starts. The claim's host is android-job in the same incarnation, so it is checked against the native live set: live, untouched. The page reads the outbox through the same process-wide store instance, so the live record is listed `live` and nothing in it is swept. Claims owned by the old page instance are abandoned and become `failed: interrupted`, because the reload cancelled their unowned streams (`lib.rs:746-752`) | B2-T3, B2-T17 |

## 5. B-2 design (Android)

### 5.1 Due copy (new persisted format; critical)

- **Location.** `noBackupFilesDir/sched/` (precedent `ExitRecorder.kt:33`, READ in r1).
  - Kotlin owns these files. They never enter store2, `.bin` or `.rtb` (FEASIBILITY 4c.4).
  - `install.json {v:1, installId}` is created once, only when absent. Every file carries `installId`. A file with a mismatched id is kept, and nothing in it is honoured.
- **`due-v1.json`.** One file, `{v:1, installId, gen, switch:{on}, caps:{replyTokens, minutes, runsPerDay, tokensPerDay}, entries:{[id]:Entry}}`.
  - Rewritten atomically: synced temp file, then rename (the reply_store discipline, `reply_store.rs:6-14`).
  - Unknown members are kept at any depth.
- **Entry (v1).** `{kind:'run', exec:'e1', rev, arm:{hv, hash, at}, stamp, conversationId, text, preset, slots:[{key, at}], prepAt, request:{format, method, url, headers, body}, credential:{envelope, placement:{kind:'bearer'|'header'|'query', name}}, maxTokens, promptTokensEstimate, convAllowance, notice:{title, publicTitle}}`.
  - `exec` is the run kind: E1 now. A later E2 or tool run is another value, which this build reads as inert.
  - `slots` holds the next 31 days of instants from the pure calculator (B3.4). DST and zone rules stay in TypeScript only. Native code never recomputes slots or the hash (reconciliation 3.3).
  - `preset` is the `{id, name}` record preset the stage-1 runner passes to `appendUserTurn` (B3.5 step 4). It travels to the outbox blob so the import writes the same record fields.
- **Unreadable or newer (MC-350).** A file or entry with an unknown `v`, an unknown `kind` or `exec`, or a missing member is kept and never fired; the page shows the B2.6 banner.
  - The page replaces only its own readable `v1` file.
  - The restore disarm (5.10) replaces an unreadable file with an empty v1 file; the consent clear wins, as in B3.3.
- **Writer.** The page, through one bridge call `syncScheduledRuns(json)` (the `syncReminders` pattern, 2192 PLAN 3.4). The Kotlin side validates and writes.
  - Arm writes the entry last (4c.5).
  - Re-prepared on: visible start, each settled turn in a target conversation, card confirm or edit, settings or connection change, key swap, switch change, and best effort on hide.
- **Exposure class.** Prompt text and endpoints, no credential (4c.7). Device row DV-11 (`bmgr`) proves the backup exclusion. The manifest has no backup attributes today (`AndroidManifest.xml:15-19`, READ in r1); B-2a decides at Gate 1 whether to also declare `dataExtractionRules`/`fullBackupContent` (technical).

### 5.2 Preparation and security (RQ5)

- **Refusal at confirmation (MC-13413).** The card computes the credential kind from the route (`requestTargetIdentity`, B3.3). It refuses, each with a named reason: Bedrock (SigV4 triple); Vertex (OAuth mint); any `${NAME}` reference in the key, a header or the URL; a key field with more than one non-empty line.

  Copy intent: "Unattended runs can't use <reason> yet." Desktop and stage-1 confirmation are unaffected, because they never write a due copy.
- **Placeholders.** The page builds the request exactly as `streamed_fetch` would receive it (`globalApi.svelte.ts:3273-3291`). It then replaces the credential value with one fixed placeholder token, at the declared placement only.
- **Tripwire.** New, page side, modelled on `assertNoSecretRef` in `secretRef.ts`, which today catches only whole `${NAME}` refs. Before `syncScheduledRuns` it asserts that:
  - the plaintext key, each rotated line, any derived token and any vault value appear nowhere in the URL, header names or values, or body;
  - the placeholder appears exactly once, at its placement.

  A trip refuses the write and leaves the entry absent; the schedule shows "Needs confirmation" with the reason.
- **Effective pin.** `requestTargetIdentity` must read #2274's pure `pinnedEntry` before B-2b prepares a request (reconciliation b4). Dependency recorded in section 10.

### 5.3 Trigger, job, boot (B-2a)

- **Trigger.** An inexact `setAndAllowWhileIdle(RTC_WAKEUP)` alarm for the earliest due slot over all entries (T-A, MEASURED N-D/T5).
  - The receiver is non-exported, with an explicit immutable `PendingIntent`. The data URI carries only an opaque request code.
  - The receiver reads nothing from extras except the entry lookup, and only enqueues work (FEASIBILITY 7 row 1 constraints).
- **Executor host: a technical choice for Gate 1** (MC-13200: a dependency is its own Gate 1 item).
  - **J (recommended): platform `JobScheduler`.** The receiver schedules a job with `setExpedited(true)` on API 31+; when that is refused, or below API 31, it falls back to a plain job with a short override deadline. `setPersisted(true)` needs `RECEIVE_BOOT_COMPLETED`, already approved for re-arm by MC-13146(3). No new dependency. Risk: the probe measured WorkManager, not JobScheduler directly (FEASIBILITY 6). Below API 31 (Note 9) there is no expedited job, so Doze may defer the start to a maintenance window; accepted (MC-13204), measured by DV-16.
  - **W: androidx.work 2.10.x**, what the probe used (MEASURED N-D, N-F, T4, T5). New dependency: maintainer approval at its own Gate 1 (MC-13200). Its merged manifest adds receivers and its own boot handling (UNVERIFIED, FEASIBILITY 7 row 1). Its database lives in backed-up app storage (UNVERIFIED). Work input data may hold only `{id, slotKey}`.
  - Either way: no foreground service (P1-P3, MEASURED T4); one occurrence per job; the job runtime is bounded by `min(caps.minutes, platform job limit minus margin)` (limits UNVERIFIED; B-2a reads the DOCS and fixes the clamp); `onStopJob` aborts the stream and records `failed: interrupted (system)`, with no resend.
- **Boot (shared with #2192 R-3).** One exported receiver class for `BOOT_COMPLETED` only (2192 PLAN 3.4 R-3). Its handler calls each feature's re-arm. It posts nothing and starts no send (MC-13146(3), MC-13292). Whichever of R-3 or B-2a lands first creates the class; the other adds one call. Re-arm also runs on every visible start, which covers force-stop (P15).
- **Visible check (MC-13414).** The job reads the process foreground state (`lifecycle-process`, already a dependency, `build.gradle.kts:130`) immediately before it calls `claim`.
  - If the app is visible, the job does not claim. It re-enqueues a check in 5 minutes while still within the grace.
  - The app can come forward between that read and the claim. That race resolves through the one locked claim as case 1a. Execution stays single (I-S1, I-S8).
  - On hide the page calls `rearmNow()`.
- **Busy (B3.6 parity).** The page registers conversations with a reply in progress in a `busyConversations` bridge set (memory only). A job whose target is busy waits as stage 1 does and records `missed: busy` after the grace.
- **FBE.** Nothing is direct-boot aware, so no job runs before the first unlock. A slot whose grace passes meanwhile is missed (N5, DV-10).

### 5.4 Claim, owner and liveness (amends the B3.3 owner rule; B-2a primitive, B-1a shape)

- **Owner.** B-1a ships the shape, opaque and host-qualified: `{host:'page'|'android-job'|'desktop'|'node', incarnation, instance}`.
  - **Incarnation**, on both hosts a random id generated once per process: Android in Kotlin, read by the page through the bridge; desktop in Rust at process start, a v4 UUID (the `uuid` crate already has `v4`, `src-tauri/Cargo.toml:27`, READ). A process id is not used, because the OS can reuse it after a restart.
  - `instance`: the page instance id or the job id. Readers compare owners for equality only.
- **Claims file (Android, native, authoritative).** `noBackupFilesDir/sched/claims-v1.json {v:1, installId, day:{date, runs, tokens}, claims:{[id|slotKey]:{id, slot, slotAt, attempt, owner, state, reason?, at, startedAt?, tokens?, recordKey?, cancel?}}}`; unknown members are kept.
  - Each operation takes one process-wide lock and writes by atomic rename.
  - Operations: `claim`, `noteAttempt`, `settle`, `cancel`, `prune`, `listOutcomes`, `liveSet`.
  - **`recordKey` is the current attempt's outbox key (revised for G1 N2).** A job grant writes `attempt:1` and `recordKey` = key(id, slotKey, 1). `noteAttempt(n)` durably writes `attempt:n` and `recordKey` = key(id, slotKey, n) **before** attempt n's record is opened. Kotlin derives every key (5.6); Rust and the page never derive one.
  - **`noteAttempt(n)` is the send gate (revision 4, S2).** The job calls it under the claims lock immediately before opening attempt n's record, for every n, attempt 1 included (for n = 1 it confirms the grant's `attempt:1` and `recordKey` and writes nothing new). It refuses when the claim carries a cancel mark; the job then opens no record, sends nothing and settles `failed: stopped`. Every cancel source (Stop, Pause all, switch-off, restore disarm, schedule delete or change) writes its mark under the same lock, durably, before it is reported done. So no attempt passes its gate after a mark is durable. An attempt already past its gate when the mark lands is aborted at its next chunk poll (5.8), and any record it writes is fenced at intake as usual.
- **Classification (reconciliation 3.2, adopted).**
  - Earlier incarnation: abandoned.
  - Current incarnation, own host kind: check that host's in-process live set (native: the job live set; page: the in-flight set, B3.3).
  - Current incarnation, another host kind: ask that host, never infer.
  - An abandoned claim becomes `failed: interrupted` with no resend. Exception: a record of any attempt whose verdict is V1, success (5.6 table), wins (W2).
  - Page-owned claims of a non-current page instance in the current incarnation are abandoned only after the new page instance registers (`registerPageInstance`), because the reload cancelled their unowned streams.
- **Amends the B3.3 boot rule.** The rule "at boot, `claimed` with another or no owner -> `failed: interrupted`" becomes the classification above. B-T7 changes accordingly (B2-T3).
- **Option S page port.** B-1b's runner already injects `state` (B3.5).
  - On Android after B-2b, the page uses `nativeClaimPort` (bridge: `claim`, `noteAttempt`, `settle`) instead of the state-file claim. The page state-file ledger becomes a mirror for history and report-once.
  - On desktop the state-file port stays.
  - Before B-2b ships, Android stage 1 claims in the state file as designed. At upgrade those claims come from an earlier incarnation and read as interrupted, so no migration is needed; unknown members are kept.
- **Claim checks, in one locked step:** install id matches; switch on; entry present and readable; `rev` and arm equal to the caller's; slot in `slots`; lateness within the grace (job: now minus slotAt; page: B3.5 rules); day runs and tokens under the caps; no existing claim for `(id, slot)`.

  A grant writes the claim (with `attempt:1` and, for a job claim, `recordKey`) durably before returning.

### 5.5 E1 sender (B-2b)

- **Job sequence (revised for G1 N2 and in revision 4).** The step detail is reference design, re-gated at B-2b's Gate 1; the ordering (claim, gate, open, send) and reading the verdict from the listing are binding (scope statement).
  1. `claim` (attempt 1, `recordKey` k1);
  2. unwrap once (`KeyVaultPolicy.unwrap`, `VaultPolicy.kt:204`) and insert the credential at its placement;
  3. for attempt n = 1..3:
     - **send gate:** `noteAttempt(n)` under the claims lock (5.4). For n > 1 it durably writes attempt n and kn. On a cancel mark it refuses: no record is opened, nothing is sent, the claim settles `failed: stopped`, and the loop ends;
     - **open record kn** (ticket durable). If the open is refused (`exists`, `store`, `invalid-key`, `blob-too-large`, `policy`), the attempt **sends nothing**, the claim settles `failed: record (<reason>)`, and there is no retry;
     - send; stream into kn, polling the cancel mark between chunks (5.8); the request runner ends kn (`done`, `failed` or `stopped`);
     - **read the attempt's verdict (S1):** list kn through the one outbox store instance and apply the attempt verdict table (5.6). The runner's result is not an outcome: `run_fetch_slotted` returns `{"success": true}` for every completed transport, a 503 included (`streamed_fetch.rs:987`), and without a notice link the end stamp carries no status (`:613-618`). Neither is read. After the runner returns the key is no longer live: the record's `LiveGuard` lives in the slot that `run_registered` drops (`reply_store.rs:463-468`, `:324-327`; `streamed_fetch.rs:1011-1014`);
     - verdict **retryable** (V2, V4) with an attempt left (5.7): wait 20 s, then 60 s, polling the cancel mark; a mark ends the loop with `failed: stopped` (the next gate would refuse anyway). Any other verdict stops the loop;
  4. settle the claim from the last attempt's verdict (the "Job" column of the 5.6 table): `done` only for V1;
  5. notification: "Scheduled reply ready" only for V1, hidden only (B2-T13). A failure posts no reply notice.

  The plaintext key exists only in job memory and TLS (4c.1). It never reaches work input, files, logs, notifications or exception text.
- **Ownership is required for E1 (new, G1 N2).** The page's owner policy refuses ownership and then "runs exactly as an unowned one" (`streamed_fetch.rs:640-644`, `:671-683`). For the page that is right: it still receives the stream events. A job has no page, so an unowned run's body would go nowhere while the provider bills it.
  - On route R the E1 request is built with ownership **required**. B-2b adds this as one flag on the owner argument, or as an E1 entry that opens the record before calling the request runner; the choice is a B-2b detail. A refusal returns before the send. Page callers keep today's behaviour unchanged.
  - Route K opens its record before its own send, with the same rule.
- **Transport invariants. This amends the FEASIBILITY 4c.3 transport line** (`Agents/stages/2258/FEASIBILITY.md:92`, READ).
  - What 4c.3 asks: the native sender keeps "the NetPolicy resolver and literal-IP refusal".
  - Why E1 differs: provider requests carry **no** `NetPolicy` today. The only setters are `untrustedFetch.ts:22` and `:90` (READ at 2dcc6f5a4). `globalApi.svelte.ts:3280` sends `internal?.nativePolicy ?? null` (READ), and `streamed_fetch.rs:309-310` handles that (READ in r1). Provider requests therefore use the plain reqwest client (`streamed_fetch.rs:821`).
  - The URL is the user's own confirmed configuration. Applying a resolver or literal-IP refusal would break local providers that work in the page today.
  - E1 keeps the plain reach and adds: redirects refused (stricter than both the page and 4c.3's "same-origin" option, and it removes the risk of a custom key header following a cross-host redirect); no URL, header or body text in any error, log, outbox record or notification; a connect timeout and an idle timeout.

  The status code and an error class are recorded.
  - **A completed non-2xx body is stored (revision 4, S5).** `part.bin` is journaled only for a status-200 head (`streamed_fetch.rs:582-584`), but `accumulate` keeps every status's body (`:581`, `:483-494`), and `end_done` writes it to `body.bin` with outcome `done` (`:978-981`, `:627-637`). That body is provider-authored text, an error JSON that may echo request fields (INFERRED, not demonstrated). It is never imported, parsed, shown in history (no Read or Copy), logged or put in a notification: nothing reads a non-success record's body, because the verdict table needs only listing fields. The record is removed at the earliest safe point: by intake after the ledger write (5.6), or, if B-2b so decides, by the job once the claim durably holds that attempt's verdict (`noteAttempt(n+1)` or `settle`). Intake stays the backstop.
  - **Redirects (revision 4, S4).** A refused redirect is a **final failure**, never retried. If the refusal surfaced as a send error, the record would end `failed` (transport) with no status: the shape of a pre-head network failure (V4), which 5.7 retries. B-2b picks a form that keeps it distinguishable. Recommended: an E1 client with redirects disabled, so the 3xx returns as a completed response and its record ends `done` with a 3xx status, which the table makes final (V3). Whether reqwest 0.12.28 (named by `src-tauri/Cargo.toml:23` and resolved in `Cargo.lock` at 2dcc6f5a4) returns the 3xx that way under a no-redirect policy is **UNVERIFIED** (crate source not opened); B-2b's Gate 1 settles it. Today's plain client follows redirects (no policy, `streamed_fetch.rs:820-821`), so E1 needs its own client either way. Route K needs `setInstanceFollowRedirects(false)` with the same rule (UNVERIFIED, B-2b). If neither route can return the 3xx as a response, the verdict table needs a new row: a binding-contract change that returns to this plan (RK-15).
- **Implementation route.** A technical choice for B-2b's Gate 1; detail in section 9.2.
  - R: Rust over JNI, with its own `FetchRegistry` instance and the outbox store's `ReplyJournal`.
  - K: a Kotlin `HttpURLConnection` sender.
  - Recommended: R, conditional on spike row DV-15 (library load and a tokio runtime in a job-only process); otherwise K.
  - On either route the sender is never registered in the page's `PROCESS_REGISTRY`.
- **Parsing.** The job stores the raw body (reply_store `body.bin`). The page parses it at import with its existing provider stream parsers (INFERRED from the reply_store design, `reply_store.rs:15-27`; B-2b confirms the parser entry). The page reads and parses **before** its synchronous stretch (5.6 step 3).
  - For caps, native code counts tokens from the provider usage block where it knows the format; otherwise it counts `promptTokensEstimate + maxTokens` (an upper bound) until the page reconciles at import.

### 5.6 Outbox and page import (B-2b; durability critical)

**Format.** Reply_store record format v1 (`reply_store.rs:1-36`, READ at 2dcc6f5a4): ticket before send, then body and end at the terminal moment; a part journal; unreadable records are listed and never deleted. It lives in a second store rooted at `noBackupFilesDir/sched/outbox/`. Records sit under `<root>/native-reply/r/<key>/`, because `records_dir` joins the fixed `ROOT_DIR` (`:52-56`, `:255-257`). The v1 format is frozen by its committed fixture (`:15-17`), and this plan does not change it.

The record `blob`, opaque to Rust, carries `{v:1, kind:'sched', id, slot, slotAt, attempt, arm:{hash, at}, stamp, installId, conversationId, preset, startedAt, text}` (reconciliation 4.3; `preset` from 5.1). `attempt` lets intake group and order an occurrence's records.

**One store instance per process (new, G1 N2 mechanism check).** The live set and process nonce belong to one `ReplyStore` value, and clones share them (`reply_store.rs:330-348`, `:350-353`). On route R the outbox store is **one process-wide value** for the outbox root, a static like the existing process registry. The job's journal and the page's outbox commands both use it, so:
- `list` reports the job's record as `live` with its ticket blob, and reads or sweeps nothing else in it (`:693-703`);
- `consume` refuses a live key (`:846-849`);
- a record whose end never came classifies `dead` only in a later process (`:332-334`, `:420-421`).

The page's outbox commands are new, outbox-only commands (list, ranged body read, consume). They take no path from the page. On route K the Kotlin outbox module is both the only writer and the only reader. The page reads through the Kotlin bridge, so the same single-live-set rule holds (9.2).

**Attempt verdict (revision 4; the only place this plan interprets a record).** reply_store v1 journals one HTTP exchange, not a result. Its `outcome` says how the transport ended. `done` means the response completed and its body was stored, whatever the status (`streamed_fetch.rs:978-981`, `:627-637`; pinned by `a_non_200_head_writes_no_part`, `:3545-3557`). `failed` can carry status 200: `end_done` downgrades an overflowing or unwritten body (`:627-635`), and a mid-body transport error ends `failed` after the head (`:958-973`). The verdict is a **pure function of the listing fields** `state`, `outcome`, `status` and `detail` (`reply_store.rs:394-437`). It never reads a body. The job (retry, settle, notify) and intake (candidate, consume) both apply it to the durable listing, so they cannot disagree. Every other section refers to these rows.

| # | Listing: state, outcome, status, detail | Producer (`streamed_fetch.rs`, READ) | Verdict | Job | Intake |
|---|---|---|---|---|---|
| V1 | terminal, `done`, 200..=299 | `end_done` after a completed body (`:980`, `:636`) | **success** | settle `done`; "reply ready" notice (hidden only) | the only import candidate; consumed after `covered` (steps 7-8) |
| V2 | terminal, `done`, 429, 503 or 529 | same | retryable | next attempt if one remains (5.7), else settle `failed: http <status>` | never a candidate; consumed with the occurrence, body never read |
| V3 | terminal, `done`, any other status (3xx, 4xx other than 429, 5xx other than 503 and 529), or status absent (not produced today: `end_done` runs only after a head) | same (a 3xx when redirects are disabled, S4) | final failure | settle `failed: http <status>`; no notice | as V2 |
| V4 | terminal, `failed`, `transport`, status absent | send error before any head (`:905-915`) | retryable (pre-head) | as V2, else settle `failed: network` | consumed with the occurrence |
| V5 | terminal, `failed`, `transport`, status present | error after the head, before or after a body byte (`:958-973`) | final failure (S3) | settle `failed: network`; no retry | consumed; any `part.bin` discarded (W1 rule) |
| V6 | terminal, `failed`, `body-too-large` or `body-not-stored`, any status | `end_done` downgrade (`:628-635`) | final failure | settle `failed: body too large` or `failed: body not stored` | consumed |
| V7 | terminal, `failed`, detail absent | not produced today | final failure | settle `failed: network` | consumed |
| V8 | terminal, `stopped` (status absent, `:705-713`) | abort arm `stop_owned` (`:1023-1026`) | final | settle `failed: stopped` (cancel) or `failed: interrupted (system)` (`onStopJob`) | consumed |
| V9 | `incomplete` (no end, this process, not live) or `dead` (no end, another process) | an end that was not durable (`finish`, `:607-609`), or process death | interrupted | settle `failed: record (no end)` when the job sees it; otherwise the abandoned claim gives `failed: interrupted` | consumed after the ledger write |
| V10 | `live` | being written in this process | none yet | not reachable after the runner returns (5.5); treated as V9 if seen | the occurrence is skipped untouched |
| V11 | `unreadable` (`reply_store.rs:375-410`) | corruption, or a newer format | none | settle `failed: record (unreadable)` | not grouped (its blob is not read); listed as unreadable and held, never deleted (`consume` refuses it, `:855-857`) |
| V12 | no listing for kn | the open was refused, or the request failed before the open (`:891-899`) | none | settle `failed: record (<reason>)` or `failed: prepare`; nothing was sent | nothing to consume; the claim's state is the outcome |

Notes on the table:
- **Totality (REOPENED in r4).** `classify` (`reply_store.rs:371-437`) yields nothing (V12), `unreadable` (V11), `incomplete` or `dead` (V9), or `terminal` with an outcome (V1-V8); the live set yields `live` (V10). The production end writes are the five `end_done`/`end_failed` calls (`streamed_fetch.rs:629`, `:634`, `:911`, `:964`, `:980`) and `stop_owned` (`:714`). `ReplyOutcome` has three values (`:322-326`) and `ReplyDetail` three (`:330-334`). An unknown outcome or detail fails to parse (INFERRED from the serde enums), and a `read_json` error lists the record `unreadable` (`reply_store.rs:399-402`; V11). `parked`, `visibility` and `announced` do not enter the verdict: the outbox has no park command, and E1 has no notice link.
- **2xx, not 200.** Success follows the codebase's existing notice rule: a stored `done` with 200..=299 is done, any other status is failed (`reply_notice.rs:86-91`). A 2xx other than 200 therefore reaches the parse step and is imported or held `parse`, never consumed as a failure, so a paid reply is never dropped. The page's stream replay reads only status 200 because only a 200 head journals a part (`reconcile.ts:382-383`); that rule is about partial bodies and does not apply here.
- **Parse is the second gate (S6).** A V1 body that parses to a provider error or to empty text is held `parse`, never imported (step 3). The "reply ready" notice has already been posted, so it can over-claim. This is a known limitation (section 12, RK-13); the page path accepts the same for an announced 200 (`ownedBody.ts:47-51`).
- **"Retryable" means "may be retried".** 5.7 decides whether an attempt and runtime remain. Only V2, whose status is a retry signal, follows a response head.
- **Tests.** B2-T18 (every row), B2-T19 (the pinned producer behaviour), B2-T4 (14), (21), (23)-(27), B2-T7 (r1)-(r8); MS38-MS40, MS43-MS46.

**Record key (revised for G1 N2).**
- **The rule.** reply_store accepts only a 36-byte lowercase canonical UUID. `is_reply_key` checks the layout, lowercase hex and the hyphens at 8/13/18/23 (`reply_store.rs:215-224`, READ). `require_key` refuses anything else (`:226-232`). It does not check the version nibble.
- **The key.** One key **per attempt**: a name-based UUID version 5 (RFC 9562) over a fixed namespace UUID committed with B-2a and the UTF-8 name `"<id>\n<slotKey>\n<attempt>"` (`attempt` in decimal), written as lowercase canonical text.
  - The same `(occurrence, attempt)` always gives the same key. Different attempts or occurrences give different keys, except with negligible hash-collision probability.
  - A key is opened at most once. Attempt n's key is written to the claim by `noteAttempt(n)` before its open, and no attempt number is reused: the claim is never re-granted, and an abandoned claim never resends. So `exists` cannot arise in correct operation; if it does, the attempt sends nothing (5.5).
- **Who computes it.** Kotlin, at grant (attempt 1) and in `noteAttempt`. Rust and the page never derive it; the page reads keys from the listing. Rust's `uuid` dependency has only the `v4` feature (`Cargo.toml:27`), so no Cargo change is needed.
- **Turn ids** are `<key>/u` and `<key>/a`, from the occurrence's one success record (V1). A turn id is an open string (`conversationModel.ts:65-77`; `readOnlyReason` checks only `typeof turn.id === 'string'`, `:168-170`, READ).
- **At most one success record per occurrence (revised in r4).** Another attempt follows only a retryable verdict (V2, V4), never a success, so no earlier attempt of an occurrence is V1. An earlier attempt's record may hold bytes: a V2 record holds the provider's error body in `body.bin`, and a V5 record may hold a `part.bin` prefix. Neither is a reply, so consuming them drops no reply, and their bodies are never read (5.5, S5).
- **Alternative (b), rejected.** Widening `is_reply_key` for a second store instance would change a frozen format rule and its fixture for no gain.
- **Tests.** B2-T16, B2-T7 (r1, r2), B2-T17; MS28, MS31, MS32, MS34.

**Intake** (follows Part B I-B6 and DESIGN B3.5 steps 2 and 4, and the MC-13142 addendum: "only a conversation with a reply in progress defers"; revised for G1 N2 and N3):

1. **One serialized chain.** Every trigger appends one pass to a single promise chain. A trigger that arrives while a pass runs sets a re-run flag, which collapses into one following pass. A pass starts only after the previous one has fully ended, including its durability wait. Pre-export awaits the chain's tail.
   - Triggers: page start, after the boot dispatch has ended; becoming visible; a record landed while the app is open; before a `.bin` or `.rtb` export; for a record deferred as busy, the end of that conversation's run or prepare (B-2b names the hook: `utilityRunLive` turning false, `utilityRuns.svelte.ts:77`, or `preparing` returning to false, UC `:1413`); and, for a record deferred by a restore, `onRestoreEndedLive` (`restoreInProgress.ts:76`), which fires when the last run ends and the page stays live.
2. **List, group and fence.**
   - The pass reads the claim outcomes (`listOutcomes`) and lists the outbox. It groups records by `(id, slot)` from their blobs.
   - **Live occurrence: skip.** An occurrence is skipped untouched (nothing read, nothing consumed) when any of its records lists `live` or its claim is live by the 5.4 classification.
   - Each record's verdict comes from the attempt verdict table; intake reads nothing else to decide.
   - **No success record:** the occurrence's outcome is its claim's settled or classified state (`failed: http <status>`, `failed: network`, `failed: stopped`, `failed: interrupted`, and so on). The ledger mirror records it once (I-B8 report-once). Every readable record of the occurrence is then consumed, whatever its outcome, with no body read. A non-success record, `done` or `failed`, is never reported on its own: the claim's state wins.
   - **One success record:** it is the candidate. More than one should not be reachable (see "At most one success record" above). If it happens, the lowest attempt is the candidate, and the other success records are held with reason `duplicate` and never consumed automatically. A non-success record is never held as `duplicate`.
   - Fence pre-check of the candidate, in slot order:
     - (a) `installId` is equal to this process's install id, read once per pass. It is fixed for the process: `install.json` is created only when absent (5.1);
     - (b) `stamp` equals the current store2 `replacedStamp`. Import, restore and install change the stamp; edits do not (2192 PLAN 3.1 F5 accessor; `commitKey.ts:156-169`);
     - (c) the conversation is present, saved and not tombstoned (`getSavedConversation`, `isConversationTombstoned`);
     - (d) the conversation is runnable (`readingTier(...) === 'runnable'`). A read-only conversation is "left byte-identical" (`conversationModel.ts:154-157`, READ);
     - (e) `!restoreInProgress()` (`restoreInProgress.ts:71-73`) and `!scheduleStateSealed()` (R-1a1's seal, r1a1 PLAN `:58`, `:66`), else **defer**.

     A failure of (a), (b) or (d) holds the record with its reason. A failure of (c) sends it to task history (see Held).
   - The pass records `root = DBState.db` (the object reference) for the stretch. This follows `importUndo.ts:95`, which refuses "while a restore runs or after the database object was replaced".
3. **Read and parse, before the stretch.** Only a V1 record's body is ever read (S5). The pass reads the candidate's body through the outbox read command (ranged, async) and parses it with the provider stream parser into the assistant turn. A parse failure holds the record with reason `parse` (RK-4). No `await` follows until the stretch's mutation.
4. **The synchronous stretch: re-check, busy check, append. No `await` (Part B B3.5 step 4 parity, fixes G1 N3).** In order:
   - **Restore re-check (defer):** `!restoreInProgress()`, `!scheduleStateSealed()` and `DBState.db === root`. Any failure defers the record: nothing is appended, and the record stays for the next pass, which runs its fence again.
   - **Saving (defer):** `!isSavingStopped()` (Part B step 4 "saving").
   - **Fence re-check (hold):** stamp equal to the current store2 `replacedStamp`, which is synchronous (`export function replacedStamp(key: CommitKey): string | null`, `commitKey.ts:166`, READ at 2dcc6f5a4), and `installId` equal to the pass's value.
   - **Conversation re-check (as step 2):** present, saved, not tombstoned (to history), runnable (hold).
   - **Busy (defer):** `utilityRunLive(cid)` (`utilityRuns.svelte.ts:77`) or, when `cid` is the open conversation, `preparing || runId !== null` (the B3.5 step 2 predicate). A W-1 parked pre-send question keeps `preparing` true (UC `:1407-1413`), so it counts as busy. A busy target defers, and the pass moves on to other conversations' records.
   - If every check passes:
     - `reloadOpenConversation(cid)` when it is open (a B-1b export, B3.6; not on origin/main yet: 0 grep matches);
     - `before = getSaveMarkCount()` (`globalApi.svelte.ts:1003`);
     - `importScheduledPair(cid, userTurn, assistantTurn, preset)`, a new `conversationStore` mutation (step 5);
     - on `ok`, `reloadOpenConversation(cid)` again.
5. **`importScheduledPair`** (new `conversationStore.ts` mutation, in the style of `appendUserTurn`/`settleAssistantTurn`, `conversationStore.ts:333-377`, READ).
   - It builds the next conversation with both turns and assigns once: copy-on-write, no `await` between read and assign (`:16-20`). The assistant turn is bounded through `storedAssistantTurn`. The record takes `preset` and `updatedAt`, as `appendUserTurn` does. The mutation requests a save.
   - It refuses: `exists` when either turn id is already in the conversation (store-level idempotency); `entry-full` / `too-many-pages` through the existing guards (`entryGuardTripped`, `pagesFit`); `absent` for an absent, tombstoned or placeholder id (`indexOfReadable`).
   - Both turns land in one assignment, so no partial pair can exist. Dirty tracking is unchanged: the mutation assigns `DBState.db.utilityConversations` like every other mutation (`:289-291`).
6. **Outcomes of the stretch.**
   - **`ok` or `exists`:** wait for durability (step 7), then consume (step 8).
   - **Any refusal:** the record is **held** with the reason (`full`, `pages`, `gone`), listed in history and **not consumed**. A paid reply is never dropped on a refusal.
7. **Durable-commit signal.** `saveAndWait(productionRunCommitDeps(), before, signal, ceiling)` (`src/ts/pluginImport/commitWait.ts:26-38`, `:93-118`, READ in r2). B-2b moves it, or re-exports it, to a neutral module, because its home is plugin import.
   - It requests a save, which raises a mark (`onRequestNow`, `globalApi.svelte.ts:1384-1385`). It reads the mark count, then waits until `getCommittedSaveMarkCount() >= mark` (`:967-969`). The count advances only in the save loop's `saved` port (`:972-983`, `:1545-1551`). It exits early on a stop, an abort or a ceiling.
   - A commit that covers the mark read after the request also covers every mark raised before it, including the import's own assignment or the earlier in-memory pair in the `exists` case.
   - The store2 loop can commit while it lists a conversation as unsavable, so the check also needs `!isItemUnsavable('conversations', key)` (`globalApi.svelte.ts:849-851`), with item key `${IDENTITY_CONVERSATION}${id}` (`codec/conversations.ts:240`, `:257`).
   - Only `covered` with the conversation savable continues. Any other exit (`stopped`, `no-mark`, `timeout`, `cancelled`, or unsavable) leaves the record for the next trigger. An `exists` answer goes through the same wait, so an in-memory presence never leads to a consume.
   - The character-keyed native-reply save waiter (`nativeReply/pageState.ts:203-218`) is not reused. Utility conversations are not characters.
8. **Consume (re-checked, new for G1 N3).** Synchronously before the consume call, the pass re-checks `!restoreInProgress()`, `!scheduleStateSealed()` and `DBState.db === root`. If any fails, nothing is consumed. The next pass decides on the new state: it holds on a changed stamp, or answers `exists` and consumes on an unchanged profile. Otherwise it consumes the success record, then the occurrence's other records. The ledger mirror records the outcome once. Several occurrences are imported in slot order.

**Send during a native run (OI-7 confirmed technical by G1 round 2).** UC's entry check is unchanged: a Send in a conversation whose scheduled run is executing natively proceeds. Intake defers while that send's reply is in progress and imports after it, so the scheduled pair lands after the turns sent during the run. The MC-13142 addendum defers only the scheduled output, and only while a reply is in progress. The import is one atomic mutation, so the turn-integrity reason behind Part B's page-run "Send waits" (DESIGN line 92, restriction row line 240) does not arise. **Copy note for B-2b:** the case 1a mirror line must not say "Send waits".

**Held.** Held records are never imported automatically. They are listed in Settings > Scheduled runs history. Read, Copy and Delete are offered only for a held record whose verdict is V1. An unreadable record (V11) offers neither Read nor Copy. A non-success record is never held, so its body is never shown (S5). A record is held when:
- its stamp or install id does not match;
- its conversation is read-only, the pair does not fit, or its body does not parse;
- it is a second success record of one occurrence (`duplicate`);
- its `v` or `kind` is unknown: kept, listed as unreadable, never deleted (MC-350);
- its conversation was deleted: it stays in task history (4c.6).

There is no "merge anyway" action in v1. This is the conservative reading of 4c.5; a later action would be a product question, and no FR requires it.

**Export (MC-223/774).** Before a `.bin` or `.rtb` export starts, the intake chain runs to its tail. Any remaining held, deferred or unreadable records are named in the pre-export warning ("N scheduled replies on this device are not in this backup"). They are device-local data, never written into either file.

### 5.7 Retries (status-based in E1; MC-13148 addendum, MC-13230)

- **The verdict decides (revision 4).** Only the retryable rows of the attempt verdict table lead to another attempt: V4, a network failure before any response head, and V2, a completed response with status 429, 503 or 529. The provider overload signals (Anthropic `overloaded_error` as HTTP 529, Google `RESOURCE_EXHAUSTED` as HTTP 429; UNVERIFIED, provider documentation not opened) are read from the status only, never from a body.
- **Never on:** 402 or any other status (V3); any failure after a response head (V5), including a head with no body byte yet (S3); a body too large or not stored (V6); a stop or interruption (V8, V9); a cancel mark; a cap; a refused or failed record open (V12); a refused redirect (S4). An overload signal inside a 2xx body is not retried: that record is V1, and intake holds it `parse` (S6).
- **Reading recorded (OI-10).** The MC-13148 addendum allows retries "only on a network failure before any reply bytes or an existing provider overload signal", and in stage 2 "503 and 429, never 402" (`Agents/mc/subrun.md:70`, READ). It bounds what may be retried. This plan retries a subset: the boundary is the response head, and the overload signal is the status. A head means the provider accepted the request and may bill it, so a resend after it is a likelier double charge. MC-13230 adds no retry category (`Agents/mc/charterrec2.md:21`, READ).
- **Limits:** at most 2 retries, after 20 s and then 60 s, inside the runtime bound. The job polls the cancel mark during each wait. Each retry uses the same claim and **a new record**: the send gate `noteAttempt(n)` refuses on a cancel mark, otherwise writes attempt n and its key durably; then record n is opened, before each send (5.4, 5.5).
- No new categories. Page-path runs (S, desktop) keep the narrow rule (L-B7) until N8.

### 5.8 Caps, kill switch, day ledger (minimal N8; RQ7)

- **Authority.** The page state file holds the configured switch and caps (B3.3/B3.7), and the due copy carries a copy. **On Android, the native claims file is the authoritative counter** for day runs, day tokens and claims, for both executors. The page's own runs count through `nativeClaimPort.settle`. The page's `day` member is unused on Android but kept (MC-350).
- **Kill switch.** Turning the switch off writes `switch.on=false` to the due copy and sets cancel marks, durably, **before** reporting done. Native code reads the switch in every claim. Default off (MC-13149(2)).
- **Counting.** A run counts at claim time; tokens count per attempt (5.5). The per-conversation allowance comes from `convAllowance`, decremented natively. A run over a cap is recorded once as `skipped: <cap>`.
- **Cancellation.** The Settings row's Stop and "Pause all" set cancel marks. The job polls the mark between chunks and aborts (`failed: stopped`). It also polls the mark during retry waits, and passes the locked send gate `noteAttempt(n)` before every record open, attempt 1 included (5.4, S2), so a mark that is durable before a gate means no further send. A notification Stop action is deferred to N8, because it would add a receiver.
- **History.** Settings > Scheduled runs shows, per schedule, the last outcomes with the actual start time and lateness, held records with their reason, and unreported earlier outcomes (B2.6 `prior`).
- **Notification controls.** A dedicated channel `scheduled_runs_v1` that the user can mute in Android settings. POST_NOTIFICATIONS is asked at the first Android confirmation (R15).

### 5.9 Missed and late (MC-13411/13412)

- A job or page that would claim later than `slotAt + grace` records `missed` once, shown with Run now (MC-13144). It never sends.
- A claim taken within the grace is a started run. Its result is imported whatever its end time (RQ4).
- Copy (intent): "Runs may be late on Android; the actual start time is shown." Lateness and `startedAt` are recorded.

### 5.10 Clear and invalidation order (adopts reconciliation 3.4)

**The one step.** R-1a1 defines a single `disarmSchedulesForRestore(): Promise<ToolGrantsClear>` that every hooked path calls. R-1a's Node arm-store clear, B-2a's due-copy invalidation and R-2's `clearReminders()` join inside it, under the same result (`ok:false` stops the path) and one composed `release` (r1a1 `Agents/stages/2280/PLAN.md:81`, DOCS, an untracked draft in the `r1a1` worktree, READ).

**B-2a's part.** B-2a adds native `clearScheduledRuns()` inside that step and changes no hook: remove due entries; cancel alarms and jobs; set cancel marks on live claims, durably. A native failure makes the step answer `ok:false`. Where no Android bridge exists, the native part answers `ok` and does nothing.

**Module graph (G1 E2).** R-1a1 keeps the step module's imports type-only, so the recovery screen's module graph does not grow (r1a1 PLAN `:83`, R8 `:225`). B-2a keeps that constraint. The native call reaches the bridge through a lazy `import()` inside the step, or through the step's existing injection seam. Either way `scheduleRestoreClear.ts` gains no eager import of `hostBridge.ts` or the `sched` bridge module. B2-T5 adds a row that checks the step module's static imports.

**The seal.** The step sets R-1a1's schedule seal synchronously and keeps it until settlement (r1a1 PLAN `:58`, `:65`). Intake reads it through `scheduleStateSealed()` (5.6 steps 2, 4, 8), so every hooked path also fences intake.

**Paths covered** (r1a1 PLAN 4.2 table `:86-95`, I9 `:160`, OI-5 survey `:260`):
- in-app `.rtb` (`installRtbRestore`);
- boot `.rtb` (`rtbBootRestore` `beforeFirstWrite`);
- page `.bin` and boot `.bin`, including the first-run restore (`loadLocalBackupWith`);
- a local restore point and an old numbered row (`storeRestore.ts` `runExclusively`). Per MC-13401, loading a restore point disarms, fail-stop;
- the recovery screen's install (`recoveryController.ts` `installFlow`, r1a1 4.2 row 7). Per MC-13402 it disarms too: the step runs inside the retry loop, and a failure shows the existing "install failed" notice with its retry.

**Order on every path:**
1. Every question and guard the caller asks before its commit.
2. **`disarmSchedulesForRestore()`, first of all clears, fail-stop.** A failure ends the path with nothing cleared and nothing replaced (r1a1 I2 `:153`).
3. The path's other clears, with their own existing failure rules:
   - in-app `.rtb`: the four approval clears (tool grants, stdio approvals, folder links, script approvals) are **fail-stop**. Each failure ends the restore with `keptStop('nothing-replaced', ...)` (`rtbRestoreInstall.ts:328-362`, READ in r2);
   - `.bin`: D1-2b's consent clears continue on failure (MC-223; INHERITED FROM SIZING).
4. Commit or install.
5. One settlement table (r1a1 4.3).

**Other revocations (4c.2).** A key swap, connection delete, settings change, schedule delete or switch-off rewrites or removes the due entry before the change is reported done.

## 6. Desktop (N4) and Node (B in brief)

- **Fixed now.** The owner shape (5.4) includes `desktop` and `node`; desktop incarnation is a random per-process id. On desktop, claims stay in the page state file. The claim key `(id, slot)` and the report-once rules are host-neutral. Any non-page executor can reuse the outbox `blob` shape, the per-attempt record key, required ownership, the one-instance rule, the attempt verdict table and the send gate.
- **Left to N4** (after N3 S1 #2279 and B-1b): a "resident, window hidden" predicate to replace `isVisible` (under MC-13141 a tray-hidden app currently never fires); WebView2 hidden-window throttling (UNVERIFIED, R26); the tray "Pause" item. Nothing here touches `desktop_shell.rs`.
- **Left to N5-a.** A multi-runner claim on one Node tree (INVESTIGATION 7 row 2). Node pages keep Utility hidden (MC-13330), and B-T24 stays.

## 7. #2277 design (W-1)

### 7.1 Facts (READ, origin/main 2dcc6f5a4)

- **No-holder fallback.** `activePrompts()` returns `promptsOverride ?? heldUtilityPrompts() ?? DECLINING_PROMPTS` (`utilityConversation.svelte.ts` (UC) `:624`, `:637-638`). Its doc comment says "nothing is ever deleted unasked" (`:627-631`).
- **Askers.**
  - Pre-send cap (`:1273`): inside prepare, with `preparing` true (`:1407-1413`) and no signal. After a Yes, a changed conversation is refused as stale (`:1277-1278`).
  - Delete-oldest (`:1328`): inside prepare, no signal. A Yes returns `deleteIds` computed from the candidate list taken before the question (`:1336`).
  - In-run cap (`:1681`): `signal: run.signal`. After the answer, `!keepGoing || aborted || conversationId changed` leads to `abortUtilityRun` (`:1682-1684`).
  - All three go through `whileAsking` (`:1372-1380`), which calls `keepAlive.wait()`.
- **Post-prepare stale check.** `runSendWith` re-checks after prepare, in one synchronous stretch before any write (`:1418-1424`): conversation id, turn count, saved state and assistant. Only then does it call `deleteOldest(prepared.deleteIds)` (`:1449-1451`).
- **Holders.** `holdUtilityQuestions` (`utilityQuestions.svelte.ts`, last export) is used in HomeShell (`HomeShell.svelte:38`), UtilityScreen (`UtilityScreen.svelte:159`) and QuickChatCompact (`QuickChatCompact.svelte:41`). The hold stack is newest-wins, and a release removes only its own entry (`utilityPromptHost.ts`). The questions go through the app-level alert (`lazyAlertConfirm` -> `alertConfirm`; `AlertComp` at `App.svelte:369`).
- **Where the Utility screen mounts.** `DefaultChatScreen.svelte:657-667`: `UtilityScreen` (or `HomeShell`) renders only under `$selectedCharID < 0`, `$PlaygroundStore === 0`, and `$utilityOpen && utilityVisible(...)`. Settings and Studio cover the still-mounted chat surface; they do not unmount it (`App.svelte:64-65`).
- **Existing open helpers.**
  - `openUtilityScreen()` (`hybridEntry.ts:107-110`) only sets `utilityOpen` through `openScreen(null)` (`:22-25`). `HomeRunCard` uses it from Home.
  - `openFullChat()` (`hybridEntry.ts:89-100`) closes Settings, closes Studio through `closeStudio()`, closes the grid, sets `PlaygroundStore` to 0 and `selectedCharID` to -1, then calls `openUtilityScreen()`. Its stores are imported lazily.
  - PlusSheet's Utility item runs `selectedCharID.set(-1); utilityOpen.set(true)` (`PlusSheet.svelte:323`). The shell sidebar's `goHome` also runs `abandonPendingSwitch()` and `OpenRealmStore.set(false)` (`src/lib/ChatShell/sidebar/ShellSidebar.svelte:585-593`).
- **Which chat surface renders (new for G1 N1).**
  - `ChatScreen.svelte` has two layouts. The `waifu` theme branch (`:100-114`) always renders `DefaultChatScreen` (`:112`). The other branch renders the `Shell` only when `showShell` (`:127-130`), otherwise `DefaultChatScreen` (`:131-132`).
  - `showShell = shellEligible() && !shellFailed` (`:30`). `shellEligible()` is false unless `shellSwitch.enabled`, the theme is `''`, a character is selected, and that character is not a group, not `§playground` and has a chat (`src/ts/chatShell/shellSwitch.svelte.ts:24-31`). `shellSwitch.enabled` defaults to false (`localStorage['risuChatShell.enabled'] === '1'`, `:3-13`).
  - So **the default Android roleplay chat, every group chat and every non-default theme use `DefaultChatScreen`**.
- **Roleplay chat headers.**
  - Shell: `src/lib/ChatShell/ShellHeader.svelte`, mounted by `ChatShell.svelte:1151`. The find bar replaces it while find is open, and it is concealed on narrow scroll (r1 read).
  - Classic: `DefaultChatScreen.svelte:677-680`, `<header data-classic-header>`, holding the phone sidebar toggle and the character name. It renders for every selected character, including archived placeholders (before the `coldstorage` branch, `:681`). **It is displayed only under the phone layout:** `classicChatLayout.css:18-19` sets `[data-classic-header] { display: none }` and `html[data-layout="phone"] [data-classic-header] { display: flex }`. On wide layouts the classic chat has no visible header. The CSS guard is `classicChatLayout.test.ts` "G T1b".
- **Home entries.**
  - Shell: `src/lib/ChatShell/sidebar/ShellSidebar.svelte:746` `data-part="sidebar-home"`, running `goHome`. It exists only when `shellMode` (`Sidebar.svelte:91`, `:552-559`).
  - Classic (`src/lib/SideBars/Sidebar.svelte`): the rail Home button (`:269-286`), and the `BarIcon` Home entries in the hamburger menus at the top (`:378-386`) and the bottom (`:444-452`). Each runs `reseter(); selectedCharID.set(-1); PlaygroundStore.set(0); OpenRealmStore.set(false); showHomeLanding()`, so HomeShell or UtilityScreen mounts and holds. The rail is hidden when the sidebar is hidden, outside the Home look (`railHidden`, `:94`).
  - `BarIcon` puts its `label` on the button as `aria-label` (`BarIcon.svelte:16-21`), so a badge inside it is not announced unless the label carries the count.
- **Needs-you notice.** The keep-alive posts it only while the page is hidden (`runKeepAlive.ts:95-103`), and only on Android with reply notifications opted in (`replyNotifications.svelte.ts:205-216`). With a roleplay chat on screen the page is visible, so today nothing is posted.
- **Approvals.** They go through the same app-level alert, so they already show over any screen. MC-13415 keeps them unchanged.
- **Desktop notification path.** It exists without a new dependency: the web `Notification`, gated on permission (`notificationPermission.ts:8-38`; precedent `replyNotice.ts:152-163`). There is no Tauri notification plugin in `src-tauri` (r1 grep, 0 matches). Whether WebView2 shows the notification on Windows is UNVERIFIED (2192 PLAN PC-4, RK8).

### 7.2 Registry (L1, memory only; MC-13416)

- **Module.** A new engine-free module beside `utilityPromptHost.ts` (for example `utilityParkedQuestions.svelte.ts`). It holds a list of `{kind:'cap'|'delete', info, resolve, signal?, at, asking}` and a reactive `parkedCount`. The last fallback of `activePrompts()` becomes **parking prompts**: each question pushes an entry and returns its promise. `setUtilityPrompts` and its partial fill keep `DECLINING_PROMPTS`, so tests and stubs are unchanged.
- **Drain.** On every push, `holdUtilityPrompts` asks the new holder each parked entry whose `asking` is false, oldest first and one at a time. It pipes each answer into that entry's `resolve`.
  - An entry is marked `asking` while its dialog is open. A holder pushed meanwhile skips it, so no entry is ever asked twice. The newest holder asks only the remaining entries, after the open one is answered.
  - An entry leaves the list when its answer arrives, even if the holder that asked it was released meanwhile. The alert is app-level and stays open.
  - If the holder is released mid-drain, the entries not yet asked stay parked for the next holder.
  - A dismissed dialog answers No (existing `utilityQuestions` behaviour).
- **Stop.**
  - An entry with a `signal` resolves No and leaves the list on abort: Stop, conversation delete or `abortConversationRuns`.
  - Pre-send entries have no run yet, so they resolve only by an answer; the next holder mount shows them at once.
  - Meanwhile `preparing` stays true, so another send from that screen is refused as busy, as today. Under B-2b this also defers outbox intake for that conversation (5.6 step 4).
- **Never Yes without a person.** The only Yes path is a holder's `confirm` returning true.
- **Conversation switch.** Unchanged by W-1; parking only lengthens the window.
  - In-run cap: a changed `conversationId` after the answer aborts the run (`:1682`).
  - Pre-send cap: a late Yes after a switch is refused as stale (`:1277-1278`).
  - Delete-oldest: a late Yes after a switch is caught by `runSendWith`'s post-prepare stale check (`:1418-1424`) before `deleteOldest` runs (`:1449-1451`).
  - **`deleteIds` are fixed at park time** (`:1336`). A late Yes deletes exactly the conversations counted then. RK-8 covers the longer window.
- **No timeout; process death.** The promise dies with the process.
  - **In-run cap park, saved conversation.** The user turn was appended before the request (`:1454`). Once a save has committed it, the next start shows it as interrupted: `isUtilityInterrupted()` is true for a stored last user turn with no live run (`:704-708`). Whether that save had committed before death is INFERRED (the debounce saves, `conversationStore.ts:31-34`).
  - **Pre-send cap or delete-oldest park.** The user turn is not stored yet (appended only after prepare, `:1448-1459`), so nothing shows as interrupted. A new unsaved conversation is lost on process death, as today.
  - W-D1 confirms both cases in the UI. Any gap is reported as a follow-up and not widened here.
- **Keep-alive.** Unchanged: `whileAsking` already waits, and a hidden page releases the keep-alive and posts needs-you.

### 7.3 Surfaces (MC-13417; revised for G1 N1)

- **Opening a holder.** The pill and the desktop-notification click call a new exported `openWaitingQuestions()` in `hybridEntry.ts`. It works from any screen. It:
  - abandons a pending character switch (`abandonPendingSwitch()`, lazily imported from `chatShell/switchTarget.svelte`, as `goHome` does), so a restore still loading cannot select its character later and unmount the screen;
  - sets `OpenRealmStore` to false, as `goHome` does;
  - then calls the existing `openFullChat()` (`hybridEntry.ts:89-100`), which closes Settings, Studio, the grid and Playground, sets `selectedCharID` to -1 and sets `utilityOpen`.

  The result satisfies every condition of `DefaultChatScreen.svelte:657-659`. `UtilityScreen` mounts, its `holdUtilityQuestions` push (`UtilityScreen.svelte:159`) drains the registry, and the question shows. The roleplay chat stays saved. The same entry serves the shell and the classic surfaces, because both live under `DefaultChatScreen`'s mount condition after the reset (`ChatScreen.svelte:127-132`: at `selectedCharID` -1 the shell is ineligible).
  - **Not redefined: the existing `openUtilityScreen()`.** It keeps its meaning for `HomeRunCard`.
  - **Testable seam.** The mount condition moves into a pure exported predicate beside `utilityVisible` in `utilityGate.ts`, for example `utilityScreenMounts({selectedCharID, playground, utilityOpen, pageMode})`. `DefaultChatScreen` uses it in place of its nested `{#if}` conditions.
- **One shared component (new for G1 N1).** `src/lib/Utility/UtilityWaiting.svelte`, with `kind: 'pill' | 'badge'`. It reads `parkedCount` from the registry module, which is engine-free, so mounting it in chat chrome adds no engine import. The shell and classic surfaces both use this one component, so they cannot drift. The component also exports the accessible-name helper `waitingLabel(base, count)` (for example "Home, 2 questions waiting"), for hosts whose button carries an `aria-label`.
  - **`kind: 'pill'`.** A small "Waiting for you" button while `parkedCount > 0`. It is not a dialog: no `role=dialog`, no inert, no focus move. A tap calls `openWaitingQuestions()`. It carries `data-part="utility-waiting-pill"`.
  - **`kind: 'badge'`.** A count, rendered while `parkedCount > 0`, with `data-part="utility-waiting-badge"`. It is decorative inside its host button (`aria-hidden`); the host button's accessible name carries the count.
- **RP header pill: every roleplay chat header.**
  - **Shell:** in `ShellHeader`. It is not shown while the find bar replaces the header or the header is concealed (existing rules).
  - **Classic:** in `DefaultChatScreen`'s `<header data-classic-header>`, after the character name. This covers the default Android chat (shell preview off), every group chat, the `waifu` theme branch and every other non-default theme, because all of them render `DefaultChatScreen` (7.1).
  - **Classic on wide layouts.** The classic header is hidden outside the phone layout (`classicChatLayout.css:18-19`). So the header also carries `data-utility-waiting` while `parkedCount > 0`, and the sheet gains one rule: `[data-classic-header][data-utility-waiting] { display: flex }`. While a question waits, the header (character name, sidebar toggle and pill) shows on every layout. When nothing waits, the existing rules apply unchanged. This is a reading of MC-13417 ("the roleplay chat header gets a small non-modal indicator") for a layout that has no visible header; OI-9 asks Gate 1 to confirm it is presentation, not product.
- **Home badge: every Home entry, on every platform.**
  - **Shell:** on `sidebar-home` (`ShellSidebar.svelte:746`).
  - **Classic:** on the rail Home button (`Sidebar.svelte:269-286`) and the two `BarIcon` Home entries (`:378-386`, `:444-452`). On `BarIcon`, `label` becomes `waitingLabel(language.home, parkedCount)`, because `BarIcon` sets `aria-label` from it (`BarIcon.svelte:16-21`).
  - Every Home entry already mounts a holder (HomeShell or UtilityScreen) by resetting the selection (7.1), so none needs new logic. On the phone layout the rail is hidden in a roleplay chat (`railHidden`), and there the header pill is the visible surface.
  - **Classic menu toggle (revision 4, R3-E1).** In the default classic sidebar the menu Home entries render only while the hamburger menu is open (`Sidebar.svelte:361`, `:427`; `menuMode` starts at 0, `:50`; READ by Gate 1 round 3, INHERITED here). So the menu toggle (`aria-label={language.menu}`, `:351-359`) and its bottom twin (near `:491-495`) also carry the badge while `parkedCount > 0` and the menu is collapsed, with `waitingLabel(language.menu, parkedCount)` as the accessible name. This is MC-13417's "entry point" for that layout.
- **Desktop system notification (Tauri desktop only).**
  - On the first park with status `default`, call `requestNotifications()`.
  - On `granted`, post one silent `Notification` per parked question with tag `utility-waiting`. A click focuses the window and calls `openWaitingQuestions()`.
  - The notification closes when its entry leaves the list.
  - It is not gated on the reply-notice setting: MC-13417 makes it its own surface (reading of the ruling).
  - Denied or unsupported: badge and pill only.
  - If row W-PC1 shows no toast on Windows, the fallback is a Tauri notification plugin. That is a **new dependency and capability: an approval item** in W-1's PR, not now.
- **Android needs-you.** Unchanged (hidden only).
- **Copy (intent only).** ui-copy rules apply; en plus 7 locales land in W-1 (MC-058).
  - pill: "Waiting for you";
  - Home entry accessible name with the count: "<Home>, <n> questions waiting";
  - notification title: "A run is waiting for you";
  - notification body: "Open RisuTanium to answer."
- **Theme packs (MC-3638).** The pill and badge are ordinary `data-part` elements. There is no new protected part, guard or invariant about packs hiding, covering or restyling them.

### 7.4 Quick Chat

QuickChatCompact is a holder: while it is open, questions are asked there. If it closes with an entry parked, the entry waits for the next holder. Quick Chat inline reply into a dead process stays undecided (MC-12894).

### 7.5 Generalisation (labels per MC-13200)

- Stage-1 runs and E1 never ask: they are pre-capped and tool-free, and caps skip natively.
- W-1 is the **FR-6 milestone** "pause and notify" for attended runs in a live process.
- Future tool-bearing background runs (FR-3/E2) need a durable paused attempt state in their own run record (reconciliation c7). That is a later design, with its own milestone label.

### 7.6 Blast radius

- **Exact scan.** Pattern A is `git grep -l -E 'sendUtility' <rev> -- '*.test.ts'`. Pattern B, the holder or override check, is `git grep -l -E 'setUtilityPrompts|holdUtilityPrompts|holdUtilityQuestions|HoldA|HoldB' <rev> -- '*.test.ts'`. A file counts as holder-less when it matches A and not B.
  - At b832fc921: 40 files match A, and 24 are holder-less.
  - At origin/main 2dcc6f5a4: 43 match A, and 25 are holder-less (G1 round 2 re-ran it: `A=43 B=22 holderless=25`). The list is in scratch `holderless.txt`.
- Any of these suites that reaches a cap or delete-oldest question would now wait instead of finishing. W-1 runs them before and after (W-D2) and adds overrides only where a question is reached.
- `promptHost.svelte.test.ts:124-137` (E0 CG) asserts the old auto-No; it is rewritten into W-T1..T3.
- **Chat chrome suites (new for N1).** Existing suites render `DefaultChatScreen` and `Sidebar` (for example `DefaultChatScreen.classicPolish.svelte.test.ts`, `Sidebar.homeLanding.svelte.test.ts`). With the registry empty, the pill, the badge and `data-utility-waiting` are absent, so their markup is unchanged. W-1 runs these suites before and after (W-D3).

## 8. Controls and reserved hooks (C in brief)

- **N8 minimal (built in B-2b).** See 5.8. Full N8 stays a follow-up: a notification Stop action, configurable retry limits and a cross-host budget design. It must keep I-B3 and 5.4.
- **N6 (unattended read).** Schedule records never carry a grant, handle or approval (MC-13207, D1:312). `exec` and future run kinds are separate values. Frozen context (N6 row in FEASIBILITY 5) is lifted only by E2 or a native read path.
- **N7 (proactive).** Its policy lives in its own record, not in the schedule envelope. Unknown envelope members survive, so adding a link later is compatible.
- **N9 / D6 (MC-13208, 13235).** E1 is not "dispatch a task and wait": nobody waits, so D6 is not triggered by E1. D6 binds N9 or any detached delegate. SR-1's delegate sub-tasks are synchronous within the turn.
- **Later.** The **E2 spike** follows E1 and is evidence only (MC-13410). The **bounded-extraction comparison** is filed after this design (MC-13410).

## 9. Execution vs presentation ownership: S, X, X+ compared (comparative; MC-13414 stands)

### 9.1 Options

- **S (ruled).** The page executes visible runs, native code executes hidden runs, one native claim.
- **X.** On Android the native job executes every scheduled run. The page prepares and imports. Visible runs appear whole when they land.
- **X+.** X plus a presentation channel: the UI subscribes to progress or streaming of an active native execution and reconnects after a reload; opening the app never restarts a run, and closing it never cancels one; the outbox is the only result path; transient events never commit history.

### 9.2 Source facts for reuse (READ)

- **One process-wide registry.** `PROCESS_REGISTRY` (`streamed_fetch.rs:1032-1037`), managed by Tauri (`lib.rs:929`). Each page load calls `cancel_all_streamed_fetch` (`globalApi.svelte.ts:2865` -> `lib.rs:749-752`), which aborts every live entry whose `owned` flag is false (`streamed_fetch.rs:210-219`).
- **Ownership.** `owned` is set only in `open_owned`, when a reply record opens (`:645-669`, `:663-664`). `open_owned` **refuses** ownership for any request that carries a `NetPolicy` (`:654-655`), and on every refusal the request "then runs exactly as an unowned one" (`:640-644`, `:677-683`). E1 makes ownership required (5.5).
- **A second registry is cheap.** `FetchRegistry::new` is module-private (`:127`); a second registry is a few lines in `streamed_fetch.rs`, for example a `job_registry()` static.
- **Pluggable record writer.** The `ReplyJournal`/`OpenRecord` traits (`:352-364`), implemented by reply_store (`reply_store.rs:516-525`).
- **One store instance per root (revision 3).** The live set and nonce are per `ReplyStore` value; clones share them (`reply_store.rs:330-348`). The outbox store is one process-wide value used by the job's journal and the page's outbox commands (5.6). A second value over the same root would sweep a live record's temps in `list` (`:704-705`) and classify it `dead` by nonce (`:420-421`). B2-T17d demonstrates this hazard.
- **Partial reads exist.** The page already reads growing records through `native_reply_list` and `native_reply_read_partial` (`lib.rs:661-688`). The format defines `part.bin` as a valid prefix journal (`reply_store.rs:19-27`).
- **Library loading.** Today the webview's Rust object loads the Rust library at Activity start, not Kotlin (`NativeStreams.kt:5-6`). JNI exports exist (`lib.rs:757-804`). A job in a process with no Activity must load the library itself and run its own async runtime: UNVERIFIED (spike row DV-15). DV-15 also checks that a page started later in the same process sees the same outbox static (one live set).
- **Conclusion.** The native streaming code can be reused without the cross-owner cancel in one of two ways:
  - a **separate registry**: cheap, recommended;
  - a policy-less owned request: this inherits the plain client's redirect following, which E1 wants to refuse.

  A Kotlin sender (route K) avoids the registry entirely, but it re-implements scrubbing, timeouts and redirect refusal, each with its own tests. Under the one-instance rule it must also own the outbox reader: list, ranged read and consume of the v1 format in Kotlin, checked against the committed v1 fixture. This raises K's cost further and strengthens the recommendation of R.

### 9.3 Comparison

| Criterion | S | X | X+ |
|---|---|---|---|
| Implementation complexity | Native claim port plus outcomes from two executors; B-1b unchanged behind its port | Lowest on Android: the page executor is unused there; the page needs only a "being written" state | X plus a progress reader (polled `read_partial`-style ranges), incremental provider-stream parsing for display, and reconnection; highest |
| Execution ownership, races | One locked claim; the liveness rule is needed anyway (page reload vs job) | One executor per platform; no page/native slot race | Same as X |
| Streaming | Live in the open chat (stage-1 parity) | None on Android: the reply appears whole. A user-visible change, so a product question (reconciliation 3.1) | Restored by polling the partial journal; batch-sized, not token-exact |
| Native transport reuse | Hidden runs only | All Android runs; visible runs change transport. TLS trust and proxies differ between reqwest and the page path (UNVERIFIED risk) | Same as X |
| IPC and batching | Nothing new for visible runs | None | One ranged read per poll (e.g. 250-500 ms), so batching is natural. Pushed events would need an AppHandle the job does not have |
| Memory / battery | Visible run in the page, as today | A job running while visible counts toward the Android 16 job quota (P11) | Same as X, plus polling while visible |
| Reconnection, partial results | A page run dies with its page (swipe-away -> `failed: interrupted`) | Survives swipe-away and reload | Survives, and the UI re-attaches to progress |
| Cancellation | Page Stop (page run) or cancel mark (native run) | Cancel mark only | Cancel mark; closing the UI never cancels |
| Duplicate-result prevention | Claim, outbox key and page settle CAS | Outbox key only | Outbox key; transient events never commit |
| MC-13142 | Same turn shape | Same | Same |
| MC-13235 / D6 | Not triggered | Not triggered | Closest shape to D6's detached task, but only for tool-free work; tool tasks still need a page or E2 executor |
| Maintenance | Two execution paths on Android | One path on Android, the page path on desktop | One execution path plus a presentation protocol to maintain |
| Migration / reversibility | S -> X/X+ later is additive: claim and outbox are already shared | Reverting to S re-enables the page path | Same as X |
| Future delegated/background tasks | No help | Partial | A useful pattern, limited by E1's tool-free scope |

**Simpler variants:**
- (a) **Progress without token streaming** (claim state, bytes received, attempt) is cheap. It is adopted inside S for case 1a: the "being written" line shows a native run's progress.
- (b) **Full streaming after X** can be added incrementally, because `part.bin` is a valid prefix journal readable through ranged reads. It is not needed under S.

**Recommendation: keep S for B-2.** It is the ruling, the smallest change from stage 1, and it keeps live streaming and live context while the user is present. X+'s main gain is that a visible scheduled run survives swipe-away, with one Android executor; for tool-free runs that does not outweigh the cost of its presentation protocol. Record X+ as the reference shape for the later detached-task design (N9/D6, E2), where an executor must outlive its UI. Nothing here is proposed for maintainer decision.

## 10. Implementation tickets (dependency order; G in brief)

Sizes are INFERRED.

| # | Ticket | FR / label | Tier and reviews | Model | Size | Depends on |
|---|---|---|---|---|---|---|
| 1 | **W-1 #2277:** park registry, drain, `openWaitingQuestions`, mount predicate, shared `UtilityWaiting` component on shell and classic headers and Home entries, classic wide-layout header rule, desktop notification, locales | FR-6 milestone (MC-13418) | Tier 2 (this plan is its plan); Gate 2 by opus-reviewer (the delete-oldest consent safety net, never auto-Yes) | Sonnet coder | ~260-380 prod, ~520 test, 8 locales | none; branch from current origin/main (2dcc6f5a4 or later) |
| 2 | **R-1a1 #2280:** its own plan (in progress in the `r1a1` worktree) | FR-2 M2a / FR-1 M1a | as planned (opus-reviewer) | as planned | as planned | #2281 merged (`6ec4477d5`): satisfied |
| 3 | **B-1a** (the Part B share not in R-1a1): ledger `owner` in the 5.4 shape; claim behind the `state` port | FR-2 milestone M2a | Tier 2 critical, opus-reviewer | Opus, or Sonnet with Opus review | Part B B9 | R-1a1 |
| 4 | **B-1b** runner: Part B unchanged except the boot classification (5.4); exports `reloadOpenConversation` (B3.6), which B-2b intake uses | FR-2 milestone M2a | Tier 2 critical, opus-reviewer | as Part B | Part B B9 | B-1a; W-1 (UC region) |
| 5 | **B-2a:** native due store, trigger (J or W), boot receiver shared with R-3, claims file with liveness, live set, per-attempt `recordKey` derivation in `claim`/`noteAttempt`, `syncScheduledRuns`, `clearScheduledRuns` inside `disarmSchedulesForRestore` (lazy bridge import), `rearmNow`, manifest | FR-2 **final** (part) | Tier 2 critical. Senior-advisor challenge (expensive to reverse: persisted native formats, permission) plus opus-reviewer | Opus | M: ~700-1,000 prod (Kotlin+TS), ~900 test (JVM+TS) | B-1a; R-1a1 (the disarm step, the seal); coordinates with #2192 R-2/R-3 (boot class) |
| 6 | **B-2b:** E1 sender (R or K) with required ownership and per-attempt records, one process-wide outbox store and outbox-only page commands, page preparer with tripwire and refusal, the attempt verdict table shared by the job and intake, the send gate, intake chain (grouping, fence re-check, `importScheduledPair`, `saveAndWait`, re-checked consume), `nativeClaimPort` (S), caps/switch/cancel, Settings history, notifications, export naming. May split into B-2b1 (native) and B-2b2 (page). Binds the contracts in the revision 4 scope statement; its step detail is re-gated at its own Gate 1 | FR-2 **final**; FR-6 milestone (controls) | Tier 2 critical (security, durability, persisted, save path). Senior-advisor plus opus-reviewer | Opus | L: ~1,600-2,400 prod, ~2,250 test, locales | B-2a; B-1b (`reloadOpenConversation`); R-1a1 (`scheduleStateSealed`); #2274 exports `pinnedEntry` as a pure function |
| 7 | **B-2c:** device acceptance DV-7..DV-16 | FR-2 final acceptance; the feature is COMPLETE only after it (MC-13203) | device track | runner subagents | S-M device time | B-2b |
| later | N4 design (after #2279 S1 and B-1b); N5-a; full N8; E2 spike (MC-13410); bounded-extraction comparison; N6/N7/N9 | per BACKGROUND-DIRECTION 5 | own gates | - | - | - |

**Expected files and overlap with in-flight work:**
- **W-1:**
  - `src/ts/process/utility/utilityConversation.svelte.ts` (fallback only); B-1b follows W-1;
  - `utilityPromptHost.ts`; the new registry module;
  - `src/lib/Utility/hybridEntry.ts` (`openWaitingQuestions`);
  - `src/lib/Utility/utilityGate.ts` (mount predicate);
  - `src/lib/Utility/UtilityWaiting.svelte` (new, shared pill/badge and `waitingLabel`);
  - `src/lib/ChatScreens/DefaultChatScreen.svelte` (uses the predicate; header pill and `data-utility-waiting`);
  - `src/ts/gui/classicChatLayout.css` (one rule);
  - `src/lib/ChatShell/ShellHeader.svelte` (pill);
  - `src/lib/ChatShell/sidebar/ShellSidebar.svelte` (badge on `sidebar-home`);
  - `src/lib/SideBars/Sidebar.svelte` (badge on the rail Home button, `waitingLabel` on the two `BarIcon` Home entries, badge and `waitingLabel` on the menu toggle and its bottom twin);
  - `notificationPermission.ts` callers or a small desktop notice module;
  - `en.ts` plus 7 locales.

  B1b #2267 has merged (`cd3984273`), so that overlap note is moot. No other in-flight overlap was found in the brief's list.
- **R-1a1:** its own plan; #2281 has merged.
- **B-1a:** the registration files listed in B3.2.
- **B-1b:** `utilityConversation.svelte.ts`, after W-1.
- **B-2a:**
  - `AndroidManifest.xml`, `MainActivity.kt`, `hostBridge.ts`, new Kotlin `sched` package;
  - `build.gradle.kts` only with option W;
  - `scheduleRestoreClear.ts` (R-1a1's step module) gains the native call through a lazy import or the step's injection (5.10); no hook file changes.
- **B-2b:**
  - route R: `lib.rs` (outbox commands, JNI entry), `streamed_fetch.rs` (job registry, required ownership), `reply_store.rs` (no format change; the process-wide outbox value). `lib.rs` overlaps N3-S1 #2279 textually, so serialize;
  - route K: the Kotlin `sched` package gains the sender and the outbox writer and reader;
  - `globalApi.svelte.ts`; `conversationStore.ts` (`importScheduledPair`); `commitWait.ts` (move or re-export `saveAndWait`); `backuplocal.ts`/`binLeaveOut.ts` (export warning).
- **B-2c:** Tab S9 rows need an **ask** (MC-2776).

**R-1a1 amendments.**
- **Owner shape: already present.** The R-1a1 draft leaves every owner and host field to B-1a (r1a1 PLAN `:22`, `:34`, `:236`).
- **Disarm-step reservation: already present** (r1a1 PLAN `:81`, `:153`, `:160`).
- **Seal accessor: already present.** `scheduleStateSealed()` is exported "for R-1a and B-1a" (r1a1 PLAN `:66`). B-2b reads it too; no change to R-1a1 is needed.
- **`.bin` failure message for consent already cleared: INHERITED FROM SIZING, not re-checked against the R-1a1 draft.** The draft adds one key `restoreSchedulesClearFailed` (`:15`). R-1a1's Gate 2 confirms the message is right where the schedule clear fails before any consent clear.

**Other in-flight tickets.** #2274 is docs only and supplies `pinnedEntry`.

**Approval-matrix items, asked by the implementing session, not now:**
- the androidx.work dependency, only if Gate 1 picks W;
- a Tauri notification plugin and capability, only if W-PC1 fails;
- Tab S9 device rows (MC-2776).

`RECEIVE_BOOT_COMPLETED` is already approved for re-arm (MC-13146(3), MC-13292). No new runtime permission is needed besides the existing POST_NOTIFICATIONS ask.

## 11. Invariants and compatibility

- **I-S1 (claim).** On Android, every scheduled execution, page or job, holds the one native claim for `(id, slot)` before any byte is sent. Only the 5.4 classification declares a claim abandoned, and an abandoned claim never resends.
- **I-S2 (import).** At most one import per result:
  - **One record per attempt.** Its key is UUIDv5 over `(id, slotKey, attempt)`, written to the claim before the record opens. A key is opened at most once;
  - at most one success record (V1) per occurrence: another attempt follows only a retryable verdict (V2, V4). A second success record is held, never imported. A non-success record, `done` or `failed`, is never a candidate;
  - turn ids come from the success record's key. Both turns land in one store mutation, which refuses an existing turn id;
  - the success record is consumed only after `saveAndWait` answers `covered`, the conversation is not unsavable, and no restore began. This holds for a fresh append and for `exists` alike;
  - an occurrence's other records are consumed only after its outcome is durable, in the claims file or the ledger mirror. They never produce a second outcome report;
  - a refusal never consumes.
- **I-S3 (fencing).** A record is imported only with an equal `installId` and `stamp`; otherwise it is held. Edits do not fence (MC-13412). These and `!restoreInProgress()`, `!scheduleStateSealed()` and root identity are checked at listing **and again inside the synchronous stretch** (no `await` between that re-check and the mutation). Consume re-checks the last three.
- **I-S4 (credential).** No plaintext key, derived token or vault value in the due copy, outbox, work input, claims, logs, notifications or error text. An envelope failure fails closed. MC-13413 refusals happen at confirmation. A completed non-2xx body in an outbox record (provider-authored text) is never imported, parsed, shown, logged or put in a notification, and is removed at the earliest safe point (5.5, S5).
- **I-S5 (single writer).** Native code writes only `noBackupFilesDir/sched/**`, never store2 or `consent/schedule-state.json` (MC-13206/13334, 4c.5).
- **I-S6 (order).** On every profile-replacing path (5.10, including MC-13401/13402), `disarmSchedulesForRestore()`, with the native clear inside it, runs before every other clear and is fail-stop. Revocations are durable before they are reported.
- **I-S7 (MC-350).** Due, claims and outbox files keep unknown members. An unreadable or newer file is kept, honours nothing and is never deleted, except the due file by the restore disarm. Outbox records keep reply_store v1 unchanged, including its key rule. Once B-2 is installed on the MVP device, any later format change ships a forward migration.
- **I-S8 (S).** The job reads foreground state immediately before claiming and does not claim while the app is visible. The app can come forward after that read; the race resolves through the one locked claim as case 1a, never as a second execution.
- **I-S9 (intake, I-B6 parity).** One intake pass at a time. Intake never appends to a busy target (`utilityRunLive || preparing || runId !== null`), during a restore, under the seal, after a root swap, or while saving is stopped. The body is read and parsed before the stretch. Re-checks, reloads and the pair mutation form one synchronous stretch, so the open mirror changes only through `reloadOpenConversation` while UC is idle. A live occurrence is never read or consumed.
- **I-S10 (outbox store, new).** E1 never sends without an open record of its own attempt (required ownership). The outbox has exactly one store instance per process, shared by the writer and the page reader (route R), or one Kotlin module (route K). So no listing or consume can sweep, classify or remove a record that is still being written.
- **I-S11 (attempt verdict, new in r4).** A record is interpreted only through the 5.6 attempt verdict table, a pure function of its listing's `state`, `outcome`, `status` and `detail`. Success is `done` with status 2xx and nothing else. The runner's result, the end stamp and a body are never read to decide. The job and intake apply the same table.
- **I-S12 (send gate, new in r4).** Before every record open, attempt 1 included, the job passes `noteAttempt(n)` under the claims lock, which refuses on a cancel mark. Every cancel source writes its mark under that lock, durably, before it is reported done. No attempt opens a record or sends after a mark is durable; the job also polls the mark between chunks and during retry waits.
- **I-W1.** A parked question is answered Yes only by a person through a holder, and Stop resolves No. Nothing deletes a conversation without a Yes, and a late Yes deletes only the `deleteIds` fixed at park time. The safety net of `:627-631` is kept.
- **I-W2.** The pill and badge are non-modal. No popup over roleplay is added (MC-13418), and approvals are unchanged.
- **I-W3.** A pill tap or notification click from any screen leads to a mounted holder: the selection is reset and Utility is opened through `openFullChat()`. No parked entry is asked twice.
- **I-W4 (surfaces, new).** While `parkedCount > 0`, every roleplay chat header shows the pill: the shell header, and the classic header on every layout, for single characters, groups and every theme. Every Home entry shows the badge: the shell `sidebar-home` and the classic rail and menu Home entries, and the classic menu toggle while the menu is collapsed. Both come from the one shared `UtilityWaiting` component. With nothing parked, all these surfaces are unchanged.
- **Compatibility.**
  - `.bin` is unchanged except for the export warning naming held records (MC-223/774).
  - `.rtb` is unchanged; device-local files never travel.
  - Upstream data is untouched (MC-175).
  - `sched` turns are ordinary travelling turns (I-B4). Their ids `<uuid>/u|a` are ordinary strings.

## 12. Restrictions kept or added (MC-13212 five fields)

| Restriction | Failure scenario | Kind | Mitigations | Cost | T/P |
|---|---|---|---|---|---|
| Frozen context (E1) | A day-2 run does not see day 1's result that has not been imported yet | ARCH (E1) | re-prepare on every visible settle; E2 or a native read later | stale consecutive runs | P for tool-free (MC-13281) |
| Key providers only | A Bedrock or Vertex user cannot schedule unattended runs | POLICY (MC-13413) | native SigV4/OAuth later | some providers excluded | P until re-ruled |
| 31-day slot horizon | App not opened for a month: runs stop, with one notice | IMPL | longer horizon; native calculator with cross-language vectors | rare | T |
| Zone change while closed | Runs at the old zone's instants until the next open | IMPL | the page re-prepares on open | rare | T |
| Held records cannot be imported | A result after a restore, or one that does not fit or parse, stays in history only | POLICY reading (4c.5) | a confirmed "add to chat" later | manual copy | T |
| Import waits for an idle target and a finished restore | A record that lands while the user chats in the target is imported after that reply, after the turns sent meanwhile; one that lands during a restore waits for it | IMPL (I-B6, MC-13142 addendum) | none needed | ordering by import, not slot time | P |
| Visible page run killed by swipe-away | `failed: interrupted` (no resend) | ARCH (S) | X+ (section 9) | rare | T |
| Status retries only in E1 | A 503 on a visible or desktop run fails the slot | IMPL | N8 | a failed slot | T |
| Refused record open fails the slot | A store failure at an attempt's open ends the occurrence `failed: record` with no send | IMPL (I-S10) | none needed: nothing is billed | a failed slot | P |
| "Reply ready" can over-claim (S6) | A 2xx body that parses to a provider error or to empty text is notified as ready, then held `parse` | IMPL (the native verdict never reads a body) | history shows the held reason | a misleading notice | P |
| Retry boundary is the response head (OI-10) | A connection lost after a 200 or 503 head fails the slot with no retry | POLICY reading (MC-13148 addendum) | N8 | a failed slot | T |
| Redirects refused (S4) | A provider endpoint that redirects fails the slot | IMPL (security, 5.5) | the user configures the final URL | a failed slot | P |
| Before first unlock (FBE) | Due runs wait and may be missed | OS | missed-run rule | missed run | P |
| Force-stop | Alarms cancelled until the next launch | OS (accepted, MC-13204) | re-arm on launch | missed runs | P |
| Lateness (Doze, standby buckets, no expedited job below API 31) | The summary arrives late | OS (accepted) | "may be late" copy; start time recorded | late runs | P |
| #2277 parked question dies with the process | The turn is interrupted (in-run) or the send is lost (pre-send) | POLICY (MC-13416) | durable pause for tool runs later | rerun | P for attended |

## 13. Acceptance scenarios

**W-1 (#2277):**
- **AS-W1.** A roleplay chat is open (a character selected). A Hybrid run reaches the token cap, and no Home or Utility screen is mounted. Run it in each configuration:
  - (a) the shell preview off (the default), phone layout;
  - (b) the shell preview off, wide layout;
  - (c) a group chat (with the shell preview on, which a group cannot use);
  - (d) the shell preview on, single character.

  In each, the run keeps waiting, the header pill shows, and the Home badge shows on the Home entries visible in that layout. Tapping the pill leaves the roleplay chat, mounts the Utility screen and shows the question. Continue: the run continues.
- **AS-W2.** The same with delete-oldest: a send in a new conversation, with the holder gone before the question. The question waits. Yes deletes the oldest conversation named at park time; No keeps all.
- **AS-W3.** Stop from the Home run card while a question is parked: the run stops, the pill and badge go away, nothing is deleted.
- **AS-W4.** Desktop: the first park asks for notification permission. If granted, one notification is posted. Clicking it from a roleplay chat, or with Settings open, mounts the Utility screen and shows the question.
- **AS-W5.** The tool-round cap still ends with Continue, and tool approval is unchanged.
- **AS-W6.** With nothing parked, the classic header on a wide layout stays hidden, and no badge or pill is rendered anywhere.

**B-2 (Android):**
- **AS-2-1 (DV-7).** The app is swiped away and its process reclaimed. The reply is persisted and notified with no tap, and imported once at the next open (AS-B13).
- **AS-2-2 (DV-8).** The same after a reboot and unlock (AS-B14).
- **AS-2-3.** Due while visible: the page runs and streams live; the job does nothing.
- **AS-2-4.** The app is opened during a native run: one result, no second request.
- **AS-2-5.** Restore during a queued slot, by `.rtb`, `.bin`, restore point or recovery install: no attempt passes its send gate after the disarm's cancel marks are durable, an attempt already sending is stopped at its next chunk poll, a late success record (V1) is held on the stamp, and a stopped or failed record is consumed with the occurrence.
- **AS-2-6.** Bedrock, Vertex, `${NAME}` or multi-key: confirmation is refused with the named reason.
- **AS-2-7.** A start after the grace is missed, with Run now. A run started within the grace and ended after it is imported.
- **AS-2-8.** Key invalidated: no send, one needs-you notice.
- **AS-2-9.** Kill switch turned off while a run streams: the run stops, and no further claims are made.
- **AS-2-10.** `.bin` export with a held record: the warning names it before export starts.
- **AS-2-11.** A record lands while the user's own reply streams in the target conversation: nothing is interleaved. The scheduled pair appears once, after that reply settles.
- **AS-2-12.** A record whose pair does not fit the target conversation is held and listed in history, not lost.
- **AS-2-13 (revised in r4).** The first attempt fails before the head, or gets a 503 whose error body completes (its record ends `done` with status 503), and the retry gets 200: the 200 reply is imported once, the 503 body is never read or shown, the history shows one outcome, and no record is left behind.
- **AS-2-14 (new).** A restore starts while intake is importing: nothing is appended to the profile being replaced, and the reply is held (stamp changed) or imported later (restore refused), never lost.
- **AS-2-15 (new in r4).** A single attempt gets 402 (or 500) and completes: the claim settles `failed: http 402`, no "reply ready" notice is posted, nothing is imported, and the record is consumed.
- **AS-2-16 (new in r4).** Three attempts each get 503: three requests, the claim settles `failed: http 503`, the history shows one outcome, and all three records are consumed.
- **AS-2-17 (new in r4).** Stop (or switch-off, or a restore) during the wait after a retryable failure: no further request is sent, and the claim settles `failed: stopped`.
- **AS-2-18 (new in r4).** The provider endpoint answers with a redirect: one request, no retry, the claim settles a failure, and nothing is imported.

## 14. Required tests

All DESIGNED, NOT DEMONSTRATED.

**Pre-fix base** for the W-1 reproducers: `origin/main` 2dcc6f5a4 (and b832fc921; the cited prompt sites are textually unchanged between them).

**Fixtures (MC-329):**
- **W-1:** the real engine (`sendUtility` with the provider harness used by `tokenCap.svelte.test.ts`); the real hold stack and the real `utilityQuestions`; the real `DefaultChatScreen`, `ShellHeader`, `Sidebar` and `ShellSidebar` components with their existing test harnesses; the real `classicChatLayout.css` sheet read through CSSOM (the `classicChatLayout.test.ts` method).
- **B-2:**
  - outbox fixtures written by the real producer: the job's writer on the chosen route, under derived per-attempt keys, read back through the real `ReplyStore` listing (both routes). On route R the records come from `run_fetch_slotted` against a local test server (the `drive` helper used by `a_non_200_head_writes_no_part`, `streamed_fetch.rs:3545-3557`): a completed 200 body; completed 503, 402, 500, 302 and 201 bodies; a 200 head with a dropped connection; a pre-head connection failure; an overflowing body; a stop. No fixture hand-writes an `end.json` (MC-329);
  - the real `requestTargetIdentity`;
  - the real `conversationStore` and a save-loop deps fake behind the `RunCommitDeps` interface (`commitWait.ts:20-24`);
  - the real `restoreInProgress` module (`beginRestoreRun`) and R-1a1's real seal;
  - a byte-store fake;
  - Kotlin JVM tests in `src-tauri/gen/android/app/src/test`;
  - Rust unit tests with two `FetchRegistry` instances and the reply_store `FaultOps` test support (`reply_store.rs` `test_support`, the `foreign_nonce_without_end_is_dead` pattern at `:1456-1463`).

### W-1 (#2277)

| ID | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| W-T1 | In-run cap, no holder: the run stays live; a holder mounted later is asked once; Yes continues, request count +1; the registry is empty after the answer | regression reproducer | 2dcc6f5a4: `confirmCap` answers No at once and `abortUtilityRun` stops the turn, so the assertion "run still live after question" fails | provider harness spending over the cap; `holdUtilityPrompts` after a tick |
| W-T2 | Delete-oldest with the holder released before the question: it waits; a later holder's Yes deletes exactly the ids fixed at park time, `saved:true`; the registry is empty after the answer | regression reproducer | 2dcc6f5a4: returns `{notice:'declined'}` immediately | `seedMany(200)` as in `promptHost.svelte.test.ts:158-173` |
| W-T3 | Pre-send cap, no holder: it waits; the holder's No gives `refused cap-stopped` only after the answer | regression reproducer | 2dcc6f5a4: resolves `cap-stopped` with no holder asked | as E0 CG |
| W-T4 | Parked in-run cap, then Stop or `abortConversationRuns`: resolves No, list empty, turn stopped, holder never asked | guard | n/a (new rule) | abort controller |
| W-T5 | Holder dialog dismissed: No. No Yes path unless `confirm` returns true | guard | n/a | stub confirm |
| W-T6 | Answer after a conversation switch: in-run aborts; pre-send cap stale; delete-oldest stale before `deleteOldest` | compatibility guard (passes before and after) | passes | UC harness |
| W-T7 | (a) Two holders: the newest drains; parked entries are asked oldest first, one at a time. (b) A second holder is pushed while an entry's dialog is open: that entry is not asked again, its answer still resolves it, and the remaining entries go to the newest holder | guard | n/a | HoldA/HoldB fixtures, deferred confirm |
| W-T8 | **Parametrised over surfaces (N1):** (a) shell on, single character: `ShellHeader`; (b) shell off: `DefaultChatScreen` `[data-classic-header]`; (c) a group character with the shell on (shell ineligible): `DefaultChatScreen` header; (d) the `waifu` theme branch: `DefaultChatScreen` header. In each, one entry parked: exactly one `[data-part="utility-waiting-pill"]` in that surface's header, non-modal (no `role=dialog`, no inert, focus unchanged); in (b)-(d) the header carries `data-utility-waiting`. Start state for the tap: `selectedCharID` 0 (or the group index), `PlaygroundStore` nonzero, Settings open, a pending switch. A tap: `abandonPendingSwitch` called, `selectedCharID` -1, `PlaygroundStore` 0, Settings closed, `utilityOpen` true, `utilityScreenMounts(...)` false before and true after. With the registry empty: no pill, no attribute | guard (new rule) | n/a | `DefaultChatScreen.classicPolish.svelte.test.ts` harness for (b)-(d), ShellHeader component test for (a); real stores; `shellSwitch` set per row; switchTarget spy |
| W-T8w | CSS: under `data-layout="wide"` (and with no layout), a header with `data-classic-header data-utility-waiting` declares `display: flex`; without `data-utility-waiting`, "G T1b" still holds (`none` off the phone layout) | guard (new rule) | n/a | `classicChatLayout.test.ts` CSSOM method |
| W-T8c | `UtilityScreen` mounted with one entry parked: the stubbed `alertConfirm` is asked once; the answer resolves the entry; the registry is empty | guard | n/a | `UtilityScreen.svelte.test.ts` harness |
| W-T9 | **Parametrised over Home entries (N1):** (a) `ShellSidebar` `sidebar-home`; (b) classic `Sidebar` rail Home button; (c) classic top-menu `BarIcon` Home; (d) classic bottom-menu `BarIcon` Home (`hamburgerButtonBottom`); (e) the classic menu toggle, top and bottom, with the menu collapsed (new in r4, R3-E1). The badge (a, b, e) or the accessible name (c, d: `aria-label` equals `waitingLabel(language.home, n)`; e: `waitingLabel(language.menu, n)`) follows the registry: shown with n=1 and n=2, gone at 0. A Home tap mounts a holder that drains the entry | guard (new rule) | n/a | `ShellSidebar.clearPending.svelte.test.ts` pattern for (a); `Sidebar.homeLanding.svelte.test.ts` harness for (b)-(d) |
| W-T10 | Desktop: `default` gives one `requestNotifications`; `granted` gives one Notification per parked question, closed when its entry leaves; a click gives the W-T8 store state; `denied`, Android and Node give none | guard | n/a | Notification stub |
| W-T11 | The hidden keep-alive needs-you notice is unchanged | compatibility guard (passes before and after) | passes | `utilityRunKeepAlive.svelte.test.ts` |
| W-T12 | Tool-round cap gives `capped:'rounds'` plus Continue; the approval path is unchanged | compatibility guard | passes | existing tool-loop tests |
| W-T13 | A `setUtilityPrompts` override still wins; a partial override fills in No | compatibility guard | passes | `promptHost` E3 |
| W-T14 | Locale parity | compatibility guard | fails until the locales land | `localeParity.test.ts` |
| W-D1 | Process killed at a parked question: in-run cap in a saved conversation (expected: interrupted, per `isUtilityInterrupted`), pre-send cap and delete-oldest (expected: no stored turn) | diagnostic | n/a | PC row |
| W-D2 | The 25 holder-less sending suites (7.6 pattern, 2dcc6f5a4), before and after (no hang) | diagnostic | n/a | vitest run |
| W-D3 | Existing `DefaultChatScreen*`, `Sidebar*` and `ShellSidebar*` suites, before and after (unchanged with an empty registry) | diagnostic | n/a | vitest run |
| W-PC1 | Windows Tauri: the notification toast appears (window behind another, or minimized) | device/PC row | n/a | synthetic profile |

### B-2a / B-2b

| ID | Scenario | Class | Pre-fix base | Fixture |
|---|---|---|---|---|
| B2-T1 | Due file: v1 is readable; unknown members are kept on rewrite; an unknown `v`, `kind` or `exec` is kept and never fired; an install-id mismatch honours nothing; the disarm replaces an unreadable file with empty v1 | guard | new module | JVM temp dir |
| B2-T2 | Tripwire per provider row (`secretRefProviders.test.ts` rows): key, rotated lines and derived token absent from URL, headers and body; placeholder exactly once; refusal reasons for SigV4, Vertex, `${NAME}`, multi-key | guard | new | real request builders |
| B2-T3 | Claim: of two claimers one wins; the claim with `attempt:1` and `recordKey` is durable before the record opens and the send; `noteAttempt(n)` is durable before record n opens; an earlier incarnation becomes interrupted, no resend; a current-incarnation job claim is untouched by page boot or reload; an old page instance is abandoned only after `registerPageInstance` | guard (amends B-T7) | n/a | JVM, injected clock and incarnation |
| B2-T4 | Intake rows: (1) turn ids from the success record's key; (2) crash after a covering commit, before consume: `exists`, then consume after `covered`, no second append; (3) crash before a covering commit: one append; (4) stamp/install mismatch held; (5) deleted conversation to history; (6) unreadable or newer listed, never deleted; (7) a success record beats an abandoned `claimed` (W2); (8) slot order; (9) two overlapping triggers: one pass at a time, one append, consume only after `covered`; (10) busy target (`preparing`, `runId`, `utilityRunLive`, parked pre-send) defers, then imports at run end; (11) `entry-full`, `too-many-pages` or read-only: held, listed, not consumed; (12) wait exits `stopped`, `no-mark`, `timeout`, or unsavable conversation: not consumed; (13) with the target open and idle, the mirror equals storage after the import. **New in r3:** (14, revised in r4) attempt 1 `done` with status 503 and an error body, and attempt 2 `done` with 200 (both real producer): `k2` imported once with ids `k2/u`, `k2/a`; `k1` never read and consumed after the ledger write; exactly one outcome report; and the same with attempt 1 `failed` (transport, no status); (15) the stamp changes between the listing and the stretch (injected after the body read): no append, record held; (16) `beginRestoreRun()` injected between the listing and the stretch: no append, record kept; after the run ends `refused` with the page live, `onRestoreEndedLive` triggers a pass that imports it; (17) the seal set between the listing and the stretch (R-1a1 step started): no append; (18) `DBState.db` replaced between the listing and the stretch: no append; (19) `beginRestoreRun()` injected during `saveAndWait`, with the commit covering: no consume, record kept; (20) a live occurrence (claim live, record listed `live`): nothing read, nothing consumed; (21) two success records for one occurrence (real producer, two 200 attempts driven by the test): the lowest attempt imported, the other held `duplicate`; (22) a body that does not parse: held `parse`, not consumed. **New in r4:** (23) a status-200 `failed` record alone (dropped connection after the head; separately an overflowing body): never a candidate, the claim's state is the outcome, consumed, its `part.bin` never read; (24) a single completed 402 (and 500, and 302): no import, consumed, one `failed: http` outcome; (25) three completed 503 records: no import, all consumed, one outcome; (26) the outbox body-read command is never called for a non-success record (spy), and history offers no Read or Copy for one; (27) a completed 201 body: a candidate, imported or held `parse`, never consumed as a failure | guard | n/a | real outbox records (real producer, per-attempt keys), real `conversationStore`, `RunCommitDeps` fake with controllable commits, injected crash points and injected awaits between steps 2/3 and 4, real `restoreInProgress`, R-1a1 seal, UC harness |
| B2-T5 | Order: every hooked path, including restore point and recovery `installFlow`, calls `disarmSchedulesForRestore` first, and the native clear runs inside it; a native clear failure makes the step `ok:false`, replaces nothing, and no other clear runs; switch-off, key swap and delete are durable before reported. **New in r3:** the step module has no static import of `hostBridge.ts` or the `sched` bridge module (import scan of `scheduleRestoreClear.ts`) | guard | n/a | dependency seams (`store2ShellStub.ts`, R-1a1's recording double), bridge fake |
| B2-T6 | Caps per attempt; day authority is native; kill switch off means no claim; convAllowance | guard | n/a | JVM |
| B2-T7 | Retries: pre-head failure, 503, 429, 529 retry at most 2 times after 20/60 s; 402, 500, a failure after a body byte, and cancel do not. **New in r3, revised in r4:** (r1) 503 with a completed error body, then 200: the server sees two requests; records `k1` (`done`, status 503, `body.bin` holding the error body, no `part.bin`) and `k2` (`done`, status 200) exist, under the vector keys for attempts 1 and 2; the claim is `done` with `attempt:2`; (r2) a refused open (fault-injected `exists` or `store` on attempt 1, and separately on attempt 2): the server sees no request for that attempt, the claim settles `failed: record`, and no later attempt is made. **New in r4:** (r3) a single completed 402: one request, the claim settles `failed: http 402`, no notice; (r4) 503 three times: three requests, `failed: http 503`; (r5) a cancel mark set during the 20 s wait: no second request, no record `k2`, `failed: stopped`; (r6) a cancel mark set between the claim and attempt 1's open: no request, no record, `failed: stopped`; (r7) a redirect response: one request, not followed, no retry, a final failure; (r8) a 200 head (and separately a 503 head), then the connection drops before the first body byte: one request, no retry, `failed: network` | guard | n/a | local test server; route R: real `ReplyStore` with `FaultOps`; route K: JVM fault double |
| B2-T8 | Lateness: a claim after the grace is missed with no send; a start within the grace that ends after it is imported | guard | n/a | injected clock |
| B2-T9 | Transport: no URL, header or body text in errors, logs, outbox or notifications; redirects refused; the E1 registry is unaffected by the page's `cancel_all` | guard | n/a | Rust: two registries (route R) or JVM (route K) |
| B2-T9d | The process registry's `cancel_all` aborts an unowned live entry | diagnostic (passes on base; demonstrates the hazard) | passes | Rust unit test on `FetchRegistry` |
| B2-T10 | Manifest: alarm receiver not exported; boot receiver exported for `BOOT_COMPLETED` only; no exact-alarm permission; immutable PendingIntent; work/job extras hold only ids | guard | n/a | parsed manifest (R-T31 pattern) |
| B2-T11 | INVALIDATED or UNREADABLE: fail closed, no other key, one needs-you | guard | n/a | fake cipher |
| B2-T12 | Export: the intake chain runs to its tail first; held, deferred and unreadable records are named in the `.bin` and `.rtb` warnings before export | guard | n/a | `binExportConversations` pattern |
| B2-T13 | Notification is private, with a public version without content; posted only for verdict V1 (a completed 402 or 503 posts none); hidden only | guard | n/a | JVM NotificationManager shadow or fake |
| B2-T14 | Option S: while visible the job makes no claim and schedules a re-check; the page claims through the port; a page that sees a live job claim shows the mirror line and sends nothing; the app coming forward between the visibility read and the claim gives case 1a; hide calls `rearmNow` | guard | n/a | bridge fake, lifecycle fake with an injected flip |
| B2-T15 | The boot receiver re-arms runs and reminders, and posts and sends nothing | guard | n/a | JVM |
| B2-T16 | Record key: committed vectors `(id, slotKey, attempt) -> key`; the JVM derivation matches them; same input, same key; a different slot or a different attempt gives a different key; every vector passes Rust `is_reply_key`, and `ReplyStore` open/list round-trips a record under it | guard (new rule) | n/a | committed vector file read by a JVM test and a Rust test |
| B2-T17 | One outbox instance (route R): while the job's record is open, the page-side commands (the same process-wide value) list it `live` with its blob; a temp file in its directory survives `list`; `consume` answers `live:`; after the end, it lists `terminal`. Route K: the same rows against the Kotlin reader | guard (new rule) | n/a | Rust: the outbox static with `FaultOps` gates (`blocking`); JVM for route K |
| B2-T17d | A second `ReplyStore` value over the same root lists another value's open record as `dead` and sweeps its temp | diagnostic (passes on base; demonstrates the hazard I-S10 closes) | passes | Rust, the `foreign_nonce_without_end_is_dead` pattern |
| B2-T18 | Attempt verdict (new in r4): the verdict function over every row V1-V12 of the 5.6 table, including statuses 200, 201 and 299 (V1); 429, 503 and 529 (V2); 300, 302, 402, 500 and absent (V3); `failed` transport with and without a status; `body-too-large` and `body-not-stored` with status 200; `stopped`; `incomplete`; `dead`; `live`; `unreadable`; no listing. The job's copy (Rust or Kotlin) and the page's copy (TypeScript) run over one committed vector file of listings, so they cannot drift | guard (new rule) | n/a (new function) | listings from the real producer (fixtures above); `live`, `dead` and `unreadable` from the reply_store test support |
| B2-T19 | The producer behaviour the table relies on is unchanged: `a_non_200_head_writes_no_part` (`streamed_fetch.rs:3545`) and `a_hidden_armed_non_2xx_done_is_announced_failed_with_its_status` (`:2901`) pass, and the reply_store v1 fixture test passes | compatibility guard (passes before and after) | passes on 2dcc6f5a4 | existing Rust tests |

**Device rows.** Note 9 with synthetic data; Tab S9 asked; never the Fold 7.
- DV-7: swipe-away. DV-8: reboot and unlock. DV-9: Doze delay recorded. DV-10: PIN-locked reboot; the run waits for unlock. DV-11: `bmgr` backup and restore exclude `no_backup/sched`. DV-12: overnight idle on a Samsung device (Tab S9, asked). DV-13: app opened during a native run (case 1). DV-14: force-stop, then launch: missed, re-armed.
- DV-15: Rust library load and runtime in a job-only process (route R spike); a page started afterwards in the same process lists the job's live record as `live` (one static).
- DV-16: J timing vs the probe on Android 10 and 16.

## 15. Mutants to kill

**W-1:**

| Mutant | Breaks | Must fail |
|---|---|---|
| WM1 | the fallback answers No | W-T1, W-T2, W-T3 |
| WM2 | the parked promise ignores abort | W-T4 |
| WM3 | the drain defaults to Yes on dismiss | W-T5 |
| WM4 | an entry is not removed on answer | W-T1, W-T2 (registry empty), W-T8c, W-T9 |
| WM5 | no drain on holder push | W-T1, W-T8c |
| WM6 | the pill is rendered modal or inert | W-T8 (every row) |
| WM7 | notification posted without a permission check | W-T10 |
| WM8 | the override no longer wins | W-T13 |
| WM9 | the drain asks all parked entries at once | W-T7(a) |
| WM10 | the pill and notification call `openUtilityScreen()` (no selection reset, no `openFullChat`) | W-T8, W-T10 |
| WM11 | the drain re-asks an entry already being asked | W-T7(b) |
| WM12 | `deleteIds` recomputed after a late Yes | W-T2 |
| WM13 | the pill rendered only in `ShellHeader` (classic header without it) | W-T8 (b), (c), (d) |
| WM14 | the badge rendered only on `sidebar-home` (classic rail and `BarIcon` entries without it) | W-T9 (b), (c), (d) |
| WM15 | the wide-layout rule `[data-classic-header][data-utility-waiting]` removed, or `data-utility-waiting` never set | W-T8w, W-T8 (b) |
| WM16 | the menu toggle carries no badge (the Home badge exists only inside the collapsed menu) | W-T9 (e) |

**B-2:**

| Mutant | Breaks | Must fail |
|---|---|---|
| MS1 | claim taken after the record open or send | B2-T3 |
| MS2 | page boot fails a live current-incarnation job claim | B2-T3 |
| MS3 | an abandoned claim is resent | B2-T3 |
| MS4 | consume before `saveAndWait` answers `covered` | B2-T4 (2), (9) |
| MS5 | random chatId | B2-T4 (1), (2) |
| MS6 | stamp not checked | B2-T4 (4) |
| MS7 | an unreadable record is deleted | B2-T4 (6), B2-T1 |
| MS8 | native clear outside `disarmSchedulesForRestore`, after the other clears, or not stopping on failure; or a path (restore point, `installFlow`) not hooked | B2-T5 |
| MS9 | retry on 402 | B2-T7 |
| MS10 | retry after a body byte | B2-T7 |
| MS11 | lateness measured at the end | B2-T8 |
| MS12 | E1 registered in the process registry | B2-T9 |
| MS13 | URL in error text | B2-T9 |
| MS14 | receiver exported | B2-T10 |
| MS15 | fallback key on Keystore failure | B2-T11 |
| MS16 | tokens counted per run, not per attempt | B2-T6 |
| MS17 | switch-off reported before it is durable | B2-T5 |
| MS18 | tripwire skips the body | B2-T2 |
| MS19 | held record not named | B2-T12 |
| MS20 | public notification carries the title text | B2-T13 |
| MS21 | job claims while visible | B2-T14 |
| MS22 | a late completion is discarded | B2-T8 |
| MS23 | due rewrite drops an unknown member | B2-T1 |
| MS24 | `exists` (in-memory presence) consumes without the durability wait | B2-T4 (2), (9) |
| MS25 | intake appends while `preparing` (or `runId`, or `utilityRunLive`) | B2-T4 (10) |
| MS26 | intake passes run concurrently (no chain) | B2-T4 (9) |
| MS27 | a refused append consumes the record | B2-T4 (11) |
| MS28 | key over `(id, slotKey)` without `attempt`, `sched-<id>-<slot>`, or uppercase, instead of the per-attempt lowercase UUIDv5 | B2-T16, B2-T7 (r1), B2-T4 (1) |
| MS29 | `importScheduledPair` appends when a turn id already exists | B2-T4 (2) |
| MS30 | consume on `covered` while the conversation is unsavable | B2-T4 (12) |
| MS31 | the same record key for every attempt (G1 N2) | B2-T7 (r1): on route R attempt 2's open answers `exists`, so under required ownership the server sees one request and no success record exists; B2-T4 (14) |
| MS32 | a refused open still sends (E1 falls back to an unowned run) | B2-T7 (r2): the server sees a request for the refused attempt |
| MS33 | an earlier attempt's non-success record (`done` 503 or `failed`) reported as its own outcome, or consumed before the occurrence's outcome is durable (claims file or ledger mirror) | B2-T4 (14), (25) |
| MS34 | the page's outbox commands use their own `ReplyStore` value | B2-T17 |
| MS35 | the stretch re-check omitted (fence only at listing) | B2-T4 (15), (16), (17), (18) |
| MS36 | consume without the restore, seal and root re-check | B2-T4 (19) |
| MS37 | B-2a's native call imported statically by `scheduleRestoreClear.ts` | B2-T5 (import scan) |
| MS38 | the candidate is any `done` record (status ignored) | B2-T4 (14): `k1` (503) becomes the candidate and `k2` is held `duplicate`; B2-T4 (24), (25); B2-T18 (V2, V3 rows) |
| MS39 | the candidate is any 2xx record (outcome ignored) | B2-T4 (23): the status-200 `failed` record becomes the candidate; B2-T18 (V5, V6 rows) |
| MS40 | the job settles from the runner result (`success: true`) or the end stamp | B2-T7 (r1): attempt 1's 503 settles `done` with no second request; B2-T7 (r3): a 402 settles `done`; B2-T13: a notice is posted for the 402 |
| MS41 | no send gate before a retry (the cancel mark not checked before attempt n > 1) | B2-T7 (r5) |
| MS42 | no send gate before attempt 1's open | B2-T7 (r6) |
| MS43 | a refused redirect classed as a pre-head network failure (retried), or followed | B2-T7 (r7), B2-T9 |
| MS44 | a transport failure with a status present is retried (head boundary dropped) | B2-T7 (r8) |
| MS45 | a non-success record's body read, imported, or offered for Read or Copy | B2-T4 (26) |
| MS46 | success narrowed to status 200 | B2-T4 (27): the 201 record is consumed as a failure; B2-T18 (201, 299 rows) |
| MS47 | the retryable status set widened (402 or 500 retried) or narrowed (529 dropped) | B2-T18 (V2, V3 rows); B2-T7 (r3) |

## 16. Risks and trade-offs

- **RK-1.** Visible and hidden runs use different transports: the page's reqwest via Tauri versus the E1 route. A provider may work in one and not the other (TLS trust, proxies; UNVERIFIED). Mitigation: route R shares the Rust client builder.
- **RK-2.** Route R may fail to load in a job-only process (DV-15). The fallback, K, costs per-invariant tests plus a Kotlin outbox reader (9.2).
- **RK-3.** J has no expedited jobs below API 31, so Doze may defer starts. This is accepted lateness (DV-16).
- **RK-4.** The raw body is parsed at import. If a provider's stream format changes between preparation and import, parsing can fail; the record is held `parse` and listed, never deleted.
- **RK-5.** W-1 test blast radius (7.6): 25 holder-less suites at 2dcc6f5a4, plus the chat chrome suites (W-D3).
- **RK-6.** The desktop notification may need a user gesture, or may not render on WebView2 (W-PC1). The fallback is an approval item.
- **RK-7.** By design, the 31-day horizon and zone rules duplicate nothing natively; the cost is the horizon restriction.
- **RK-8.** Parking lengthens the window between a delete-oldest question and its answer. The deletion stays exactly the named set fixed at park time. Existing behaviour, not widened: if storage changed meanwhile so that the append still refuses after the deletion, `runSendWith` returns `stale` after `deleteOldest` (`:1449-1458`). Gate 2 checks that W-T2 covers the plain path.
- **RK-9.** `saveAndWait` lives in plugin import today. Moving it is a small refactor of a save-path helper, which falls under opus-reviewer review per `.claude/rules/storage.md`. If its ceiling ends often on a slow device, records simply wait for the next trigger. That costs latency, never a lost or duplicated import.
- **RK-10.** `openWaitingQuestions()` closes Settings or Studio when the user taps a notification while they are open. This is `openFullChat()`'s existing behaviour, accepted for Quick Chat. Studio closes through its own close, which writes its held fields.
- **RK-11 (new).** On wide classic layouts, the header appears while a question waits. It carries the phone sidebar toggle next to the floating arrow, which can duplicate the toggle for that time. Gate 2 checks it visually, and W-1 may hide the toggle inside the header on non-phone layouts with a CSS rule beside the new one. That needs no product decision (OI-9). Gate 1 round 3 (R3-E3) adds three cosmetic collisions while the header shows on a wide layout: the top-bar "new message" pill (`DefaultChatScreen.svelte:646`, `top-2`; its offset rule is phone-only, `classicChatLayout.css:21`) can overlap the header; the floating `SideBarArrow` (`ChatScreen.svelte:117-119`) steps aside only on the phone layout; the chat list moves down by the header height while a question waits. W-1 may add `[data-utility-waiting]`-scoped rules beside the new one; Gate 2 checks them visually. No new guard (INHERITED from Gate 1 round 3).
- **RK-12 (new).** Per-attempt records mean up to three records per occurrence. They are small, and all are consumed with the occurrence. If an earlier non-success record stays after a crash, it is consumed at the next pass with the occurrence; it never produces a report of its own.
- **RK-13 (new in r4, S6).** The native verdict never reads a body, so a 2xx body holding a provider error or no text is notified as "reply ready" and then held `parse`. Accepted as a known limitation (section 12); the page path accepts the same (`ownedBody.ts:47-51`).
- **RK-14 (new in r4, S5).** A completed non-2xx body sits in `body.bin` under `noBackupFilesDir` until it is consumed. A provider could echo request fields in an error body (INFERRED, not demonstrated). Mitigations: no reader reads it (I-S4, I-S11), the earliest safe consume (5.5), and the directory never travels (I-S7, DV-11).
- **RK-15 (new in r4, S4).** The redirect-refusal form depends on how reqwest 0.12.28 (route R) or `HttpURLConnection` (route K) reports a redirect under a no-redirect setting (UNVERIFIED). B2-T7 (r7) and MS43 pin the behaviour whichever form B-2b picks. If neither can return the 3xx as a response, the table needs a row that reads more than the listing fields, which is a binding-contract change and returns to this plan.
- **Trade-off.** S keeps two executors on Android (section 9) for stage-1 parity.

## 17. Critical contracts changed (for opus-reviewer Gate 1; H in brief)

| Contract | Change | Failure scenario if wrong |
|---|---|---|
| Persisted format (MC-350) | New due and claims files in `noBackupFilesDir`. Outbox records in reply_store v1 unchanged, one per attempt, under per-attempt derived lowercase-UUID keys | An unreadable file is overwritten after an upgrade, losing replies not yet imported. A backup carries prompt text that sits next to credential data to another device. A reused key makes a retried open fail and its reply unstored |
| Result interpretation (new in r4) | One attempt verdict table over listing fields decides retry, settle, notice, candidate and consume (5.6); success is `done` with status 2xx | A completed 503 imported as the reply while the paid retry is held `duplicate`; a 402 notified as ready; a status-200 `failed` record imported |
| Durability / commit order | Claim before the record open; the send gate `noteAttempt(n)` (refusing on a cancel mark) before every record open; the record open before the send (required ownership); import pair, then `saveAndWait` `covered`, then a re-checked consume; disarm before every other clear | Turns appended twice, or a reply lost after a consume that ran before a commit or during a restore; a paid request sent with no record; a restore point or recovery install leaves a live alarm firing into the replaced profile |
| Single writer / save path | `importScheduledPair` is a new conversation-store mutation; intake is serialized, defers on busy, restore and seal, and re-checks inside its stretch | A pair interleaves with a live run's turns, lands in a profile being replaced, or the open mirror diverges from storage |
| Fencing / liveness | Owner classification replaces the B3.3 boot rule; one outbox store instance per process | A page reload marks a live job interrupted, and a second executor sends the same occurrence; a second store instance sweeps or consumes a record still being written |
| Security enforcement | Placeholder, tripwire, refusal, fail-closed, no secrets in errors, redirects refused | A key written to a no-backup file or a log; a fallback key used (MC-123) |
| Single writer (MC-13206/13334) | Native code writes only its own directory | A second store2 writer parks the visible page |
| Consent semantics | #2277 replaces auto-No with parking | A conversation deleted, or a run continued, without a person's Yes |
| Export warnings (MC-223/774) | Held and deferred records are named | User data silently missing from a backup |

**Maintainer product decisions still needed: none.** No BLOCKER. Section 10 lists the approval-matrix items for implementation time. OI-10 asks Gate 1 to confirm one reading of the MC-13148 addendum (OI-9 was judged within MC-13417 in round 3).

## 18. Premises

**REOPENED in revision 4 (2dcc6f5a4, `git show` into scratch `r4\`; for the verdict table, the send gate and S1-S6):**
- `reply_store.rs:300-339` (`LiveGuard`, `Inner`), `:370-445` (`classify`), `:463-468` (the record holds its `LiveGuard`), `:790-864` (`consume`, `remove`); grep of the state, detail and guard names;
- `streamed_fetch.rs:440-499` (slot, `accumulate`), `:560-720` (`take_chunk`, `finish`, `end_failed`, `end_done`, `open_owned`, `stop_owned`), `:780-1029` (`build_client`, `run_fetch_slotted`, `run_registered`), `:3543-3557` (`a_non_200_head_writes_no_part`); grep of `write_end`, `end_done`, `end_failed`, `ReplyOutcome`, `ReplyDetail` (production end writes: 5 `end_*` calls plus `stop_owned`, COMPLETE for that file);
- `reply_notice.rs:66-95` (`announce`); `src/ts/nativeReply/ownedBody.ts:40-71`; `src/ts/nativeReply/reconcile.ts:180-219`, `:370-389`;
- `commitKey.ts:166` (`git grep`: `replacedStamp` is synchronous); the names `a_non_200_head_writes_no_part` (`:3545`) and `a_hidden_armed_non_2xx_done_is_announced_failed_with_its_status` (`:2901`) (`git grep`);
- `src-tauri/Cargo.toml:23` (reqwest 0.12.28; at HEAD, `git diff --stat b832fc921 2dcc6f5a4 -- src-tauri/Cargo.toml src-tauri/Cargo.lock` empty) and the `Cargo.lock` reqwest entries at 2dcc6f5a4 (0.12.28 and 0.13.5);
- `Agents/mc/subrun.md:64-70` (MC-13148 and its addendum); `Agents/mc/charterrec2.md:7-21` (MC-13230);
- `Agents/mc/sched2194.md`, `g1-r3.md`, `sa-r1.md` and PLAN revision 3 (whole).

**INHERITED from Gate 1 round 3, not re-read in revision 4:** `Sidebar.svelte:50`, `:351-361`, `:427`, `:491-495` (R3-E1); `classicChatLayout.css:21`, `DefaultChatScreen.svelte:646`, `ChatScreen.svelte:117-119` (R3-E3).

**REOPENED in revision 3 (origin/main 2dcc6f5a4, `git show` into scratch `r3\`):**
- `reply_store.rs` `:1-60`, `:200-293`, `:295-353`, `:356-447`, `:450-525`, `:526-632`, `:634-714`, `:716-894`, test-support names and `:1456-1463` (grep);
- `streamed_fetch.rs:340-369`, `:575-694`;
- `src/ts/drive/restoreInProgress.ts` (whole); `restoreInProgress()` callers (grep, including `libraryImport.ts:180`, `libraryLimits.ts:125`, `toolRounds.ts:42`, `importUndo.ts:95`);
- `importUndo.ts:85-100`; `toolRounds.ts:37-46`; `commitKey.ts:151-172`; `replacedStamp` users (grep);
- `DefaultChatScreen.svelte:645-704`; `data-classic-header` users (grep); `classicChatLayout.css:1-22`; `classicChatLayout.test.ts:1-40`, `:111-130`;
- `ChatScreen.svelte` branch lines (grep) and `:100-140`; `shellSwitch.svelte.ts:1-32`;
- `Sidebar.svelte:70-104`, `:262-291`, `:370-459`, `:540-571`; Home-entry grep over `src/lib/*.svelte`; `src/lib/SideBars` file list; `BarIcon.svelte:1-30`;
- `src/lib/ChatShell/sidebar/ShellSidebar.svelte:739-752`; repository paths of the chat chrome files (`git ls-tree`);
- r1a1 `Agents/stages/2280/PLAN.md:50-99` (seal, `scheduleStateSealed`, step module imports, 4.2 table) and grep `:58`, `:82-83`, `:225`;
- `Agents/stages/2193/DESIGN.md:126-131`;
- `Agents/mc/sched2194.md` (whole); `g1-r2.md` (whole); PLAN revision 2 (whole).

**REOPENED in revision 2, unchanged files, not re-read in revision 3:** UC sites listed in 7.1; `hybridEntry.ts:1-110`; `PlusSheet.svelte:56-59`, `:323`; `App.svelte:60-79`, `:290-334`; `switchTarget.svelte.ts`; `utilityQuestions.svelte.ts`, `utilityPromptHost.ts`; `UtilityScreen.svelte:150-161`; `conversationModel.ts:55-189`; `conversationStore.ts:1-60`, `:285-377`; `globalApi.svelte.ts` save API ranges; `pluginImport/commitWait.ts`; `codec/conversations.ts:240`, `:257`; `codec/types.ts:92`; `utilityRuns.svelte.ts:25`, `:77`; `reloadOpenConversation` absent; `rtbRestoreInstall.ts:326-365`; `untrustedFetch.ts:22`, `:90`; `globalApi.svelte.ts:3280`; `FEASIBILITY.md:92`; DESIGN Part B lines; `Agents/mc/subrun.md`; r1a1 `Agents/mc/r1a1.md`; 7.6 scans (re-run by G1 round 2: 43/22/25). G1 round 2 re-read most of these at 2dcc6f5a4 (its Evidence list).

**Carried from r1 (re-confirmed by G1, not re-read):** `runKeepAlive.ts`, `replyNotifications.svelte.ts`, `replyNotice.ts`, `notificationPermission.ts`, `ShellHeader.svelte`, `ChatShell.svelte:1151`, `AndroidManifest.xml`, `build.gradle.kts`, `VaultPolicy.kt`, `KeystoreCipher.kt`, `ExitRecorder.kt`, `NativeStreams.kt`, `streamed_fetch.rs` ranges outside those above, `lib.rs` ranges, `nativeReply/pageState.ts:203-218`.

**INHERITED FROM SIZING:** Part B content beyond the lines above; FEASIBILITY measurements and DOCS rows; 2192 R-2/R-3 shapes and the 2192 F5 stamp accessor (its synchronous signature is now REOPENED in revision 4); tray scope; N5 rulings; reconciliation facts; the `.bin` consent clears' continue-on-failure rule (D1-2b); R-1a1 amendment 3 (`.bin` failure message); "stage-1 abort discards a partial body" (W1).

**INFERRED (named for Gate 1):**
- The page-start trigger can run after the boot dispatch ends, so boot restores finish before the first intake pass. B-2b names the hook.
- Every stamp-changing path on a live page either calls the disarm step (setting the seal) or sets `restoreInProgress()` before it replaces anything. The source is R-1a1 4.2, which hooks every profile-replacing path. B2-T4 (16)-(18) cover the three signals independently.
- On Android the job and the page run in one app process, so a process-wide static is shared. DV-15 checks this.

**Not read:** the reviewer's own letter (cases 1-4 mapped INFERRED, section 4); the #2274 PLAN; the `secretRefProviders.test.ts` rows; reqwest crate source (redirect behaviour under a no-redirect policy UNVERIFIED; B-2b's Gate 1 settles it); provider documentation for the overload statuses (529, 429; UNVERIFIED); MC-13148's full text beyond the addendum lines cited; `recoveryController.ts`/`storeRestore.ts` themselves (paths from the R-1a1 draft's survey); `ShellHeader.svelte` beyond r1; the `phoneHeaderToggle` snippet's own styling (RK-11).

## 19. Open items

- **OI-1.** Gate 1 technical choices, not product: J vs W (5.3); route R vs K (5.5, 9.2; K now also needs a Kotlin outbox reader); whether to declare `dataExtractionRules` (5.1); the exact job runtime clamp, from DOCS; where `saveAndWait` moves (5.6 step 7); the form of required ownership on route R (a flag or an E1 entry, 5.5); the redirect-refusal form (S4, RK-15); whether the job consumes its own non-success records (S5). All are reference design under the revision 4 scope statement.
- **OI-2.** Part B amendment note: lane A or the B-1a session adds a one-line pointer to this plan in `Agents/stages/2193/DESIGN.md` B3.3/B4. This session writes only this file.
- **OI-4.** The reviewer's letter was not available. If lane A has it, check that cases 1-4 match the mapping in section 4.
- **OI-5.** W-D1 confirms in the UI the interruption behaviour that 7.2 derives from source. A follow-up is filed only if the UI differs.
- **OI-7. Closed.** G1 round 2 confirmed it technical. The remaining copy note (the case 1a mirror line never says "Send waits") is in 5.6 and 4 case 1a.
- **OI-8.** The R-1a1 plan cited in 5.10 and 5.6 (the step, the seal, `scheduleStateSealed`) is an untracked draft in the `r1a1` worktree. If it changes before it merges, 5.10 and 5.6 follow it, and B-2a's and B-2b's Gate 1 re-read the merged version.
- **OI-9. Closed.** Gate 1 round 3 judged it within MC-13417: presentation, no maintainer question. Its revision 3 text is kept after OI-10 for the record.
- **OI-10 (reading, confirm at Gate 1; not a BLOCKER; new in r4).** The MC-13148 addendum bounds retries to "a network failure before any reply bytes or an existing provider overload signal", and stage 2 to "503 and 429, never 402". This plan retries a subset: failures before the response head (V4) and the statuses 429, 503 and 529 (V2). A failure after a head with no body byte yet (S3), and an overload signal inside a 2xx body, are not retried. Narrowing an "only on" bound adds no retry category (MC-13230), so in this designer's reading it needs no maintainer question. If Gate 1 or lane A reads it as a product choice, the question is "retry a scheduled run whose connection drops after the provider answered but before any reply text arrived?"; recommended answer: no, because a resend after a head is a likelier double charge.
- **OI-9 record (revision 3 text).** MC-13417 gives the roleplay chat header a non-modal indicator. The classic header is hidden on wide layouts, so W-1 shows it on every layout while a question waits (7.3). The alternative is a floating chip in the chat area on wide layouts, placed like the existing top-bar pill (`DefaultChatScreen.svelte:646`, `data-classic-pill="top"`); it would add a second placement to keep in step. Recommended: show the header. If Gate 1 or lane A reads this as a product choice, the question to ask is "on wide classic layouts, show the chat header while a question waits, or float a pill over the chat". Recommended answer: the header.
- **Artifacts.**
  - This file: `C:\Users\yor42\AppData\Local\Temp\risu-b715\sched2194\plan-r4.md`, produced by copying PLAN.md revision 3 and applying exact-match replacements with the scratch script `...\scratch\r4\apply.ps1`.
  - Revision 4 scratch copies of 2dcc6f5a4 files in `C:\Users\yor42\AppData\Local\Temp\risu-b715\sched2194\scratch\r4\` (`reply_store.rs`, `streamed_fetch.rs`, `reply_notice.rs`, `ownedBody.ts`, `reconcile.ts`). Revision 3 scratch in `...\scratch\r3\`; r2 scratch and `holderless.txt` in `...\scratch\`.
  - Nothing was written in any repository. The only git commands were read-only (`git show`, `git grep`, `git diff --stat`, `git rev-parse`, `git cat-file`). No fetch.

## 20. Finding dispositions

### 20.1 Gate 1 round 3 and the senior-advisor direction (revision 4)

- **R3-1 ADDRESSED, generalised as the advisor directs (A, B).** The attempt verdict table (5.6, V1-V12) is the only place a record is interpreted; success is `done` with status 2xx, matching `reply_notice::announce` (`reply_notice.rs:86-91`). Readers changed (revision 3 line numbers, with their sections):
  - the advisor's list: `:51` (Summary), `:97` and `:100` (2), `:118-119` (3), `:137` (4 case 1a), `:141` (2b), `:154` (W2), `:222` (5.4 exception), `:241-244` (5.5 steps 3-5), `:256` (5.5 stored non-2xx body), `:284-285`, `:296-297`, `:332`, `:339` (5.6), `:634-636` (I-S2), `:704` (AS-2-13), `:756` B2-T4 rows (1), (7), (14), (21), `:759` B2-T7 (r1), `:766` B2-T13;
  - found beyond that list by this revision's sweep: `:114-117` (3, attempt 1 and the gate), `:140` (case 2), `:150` (case 4b), `:349-351` (5.7), `:399` (6), `:834` (MS31), `:836` (MS33), `:855` (RK-12), and the round-2 history at `:921` (20.2, annotated).
  - The advisor's four unopened lines: `:357` and `:395` say "reported done" of a revocation, not a record; `:834` and `:921` are handled above.
  - **Remaining `done` mentions in revision 4** are listed in "Reader sweep" below; none reads a record's outcome as success.
  - Tests and mutants as g1-r3 asks: B2-T7 (r1) expects `k1` `done` with status 503 and imports exactly `k2`; B2-T4 (14) uses that real-producer fixture; a single completed 402 (B2-T4 (24), B2-T7 (r3), AS-2-15); three 503 attempts (B2-T4 (25), B2-T7 (r4), AS-2-16); MS38 ("candidate is any `done` record") and, per advisor D, MS39 ("candidate is any 2xx record", failing on a status-200 `failed` record, B2-T4 (23)).
- **S1 ADDRESSED.** The job settles from its own record's listing verdict, never from the runner result or the stamp (5.5 step 3 "read the attempt's verdict", step 4; I-S11; MS40). Listing right after the runner returns is now READ: the `LiveGuard` is dropped with the slot at the end of `run_registered`.
- **S2 ADDRESSED.** `noteAttempt(n)` is the locked send gate for every attempt, attempt 1 included, and refuses on a cancel mark; the job polls the mark in retry waits (5.4, 5.5, 5.7, 5.8, I-S12, case 2e, AS-2-17, B2-T7 (r5, r6), MS41, MS42). AS-2-5 is made precise for an attempt already past its gate when the disarm's marks land.
- **S3 ADDRESSED.** "Head received, no body byte" is V5, final. The MC-13148 addendum bounds retries ("only on a network failure before any reply bytes"); it does not set the head boundary, so this plan uses no-resend after a head and records the reading as OI-10 (5.7, B2-T7 (r8), MS44).
- **S4 ADDRESSED.** A refused redirect is a final failure. Recommended form: redirects disabled, so the 3xx returns as a completed response (V3). The reqwest behaviour is UNVERIFIED and settled at B-2b's Gate 1; if neither route can do it, the change returns to this plan (5.5, RK-15, case 2f, AS-2-18, B2-T7 (r7), MS43).
- **S5 ADDRESSED.** The r3 sentence "Bodies of failed responses are not stored" is replaced; I-S4 now covers the stored non-2xx body, which is never imported, parsed, shown, logged or notified, and is removed at the earliest safe point; whether the job consumes it itself is B-2b's (5.5, 5.6 step 3 and Held, B2-T4 (26), MS45, RK-14).
- **S6 ADDRESSED as a known limitation** (5.6 table notes, section 12 row, RK-13).
- **Advisor E ADDRESSED.** The scope statement follows "Revision 4 changes". Sections 7-9 are not rewritten.
- **Advisor "next investigation".** (1) Totality: `classify` and the six production end writes were re-read; the advisor's rows are kept and three are added: V7 (`failed` with no detail, defensive), a job action for V11, and V12 (no listing). (2) S3: MC-13148's addendum and MC-13230 were read; see S3.
- **Advisor "do not" list kept.** No dedicated outbox writer; no change to reply_store or the tee (B2-T19 guards the pinned behaviour); no abort at a non-2xx head; no runner result or `stored` read as success (MS40); no narrowing to 200 (MS46) and no body sniffing in the native verdict; no rewrite of sections 7-9.
- **R3-E1 ADDRESSED.** The classic menu toggle (top and bottom) carries the badge and `waitingLabel(language.menu, n)` while the menu is collapsed (7.3, 10, I-W4, W-T9 (e), WM16).
- **R3-E2 ADDRESSED.** 5.6 step 4 re-checks the synchronous `replacedStamp` directly; the hedge and the section 18 caveat are removed.
- **R3-E3 ADDRESSED.** RK-11 names the three collisions for Gate 2's visual check; no new guard.
- **OI-9 ACCEPTED** as judged by round 3; closed.

**Reader sweep (revision 4).** After the edits, the regex `\bdone\b` matched 56 times on 40 of the 1080 lines this file had at revision 4 (this paragraph included); each matching line was read (COMPLETE for this file). Every match is one of: a claim state (`settle done`, "the claim is `done`"); "reported done" of a revocation; a record outcome cited inside a verdict reference (V1-V3, "`done` with status ..."); the verdict table itself; or revision history (section 20.2, "Revision 3 changes"). No remaining line reads a record's `done` outcome alone as success.

### 20.2 Gate 1 round 2 (revision 3; kept unchanged except one annotated sentence)

- **N1 ADDRESSED, with an extension.** One shared `UtilityWaiting` component (pill and badge) is placed on every roleplay chat header and every Home entry: `ShellHeader`; `DefaultChatScreen`'s `data-classic-header`, which covers the default Android chat, group chats, the `waifu` branch and other themes; `ShellSidebar` `sidebar-home`; and the classic `Sidebar` rail Home button and both `BarIcon` Home entries, with the count in their `aria-label`.
  - **The extension.** The reviewer's correction alone would still leave the pill invisible on wide classic layouts, because `classicChatLayout.css:18-19` hides `[data-classic-header]` everywhere except the phone layout. So the header carries `data-utility-waiting` while a question waits, and one rule shows it on every layout (OI-9 records the reading).
  - AS-W1 runs in four configurations. W-T8 and W-T9 are parametrised over the surfaces, with W-T8w for the CSS rule. WM13 (pill only in `ShellHeader`), WM14 (badge only on `sidebar-home`) and WM15 (wide-layout rule missing) are added. Sections: 7.1, 7.3, 10, 11 I-W4, 13, 14, 15, 16 RK-11.
- **N2 ADDRESSED (option a, after the mechanism check), with two added rules.**
  - **Option a.** One record per attempt, under key UUIDv5 over `(id, slotKey, attempt)`, written by `noteAttempt` before the record opens. reply_store is untouched. Intake groups by `(id, slot)` and imports the single success record, whose key gives the turn ids. Earlier attempts' non-success records are consumed after the ledger write, with no second report. A second success record is held. (Revision 4 corrects the r3 premise that followed here, "a retried record carries no reply bytes": a completed non-2xx record holds its error body in `body.bin`; see R3-1 and the 5.6 verdict table.)
  - **Added: required ownership.** The `open_owned` fallback "runs exactly as an unowned one" (`streamed_fetch.rs:640-644`, `:677-683`). E1 therefore makes ownership required: a refused open sends nothing and settles `failed: record`.
  - **Added: one store instance per process.** This was found in the mechanism check. A second `ReplyStore` value over the outbox root would sweep a live record's temps and classify it `dead` (`reply_store.rs:330-348`, `:704-709`, `:420-421`). The page and the job therefore share one process-wide value (route R), or the Kotlin module owns both the writer and the reader (route K).
  - Tests and mutants: B2-T7 (r1, r2), B2-T4 (14, 20, 21), B2-T16 (attempt in the vectors), B2-T17/T17d; MS28 (revised), MS31-MS34. Sections: mechanism check, 2, 3, 4, 5.4, 5.5, 5.6, 5.7, 9.2, 10, 11 I-S2/I-S10, 12, 13 AS-2-13, 14, 15, 16 RK-12, 17.
- **N3 ADDRESSED.** The body is read and parsed before the stretch (step 3). The stretch (step 4) re-checks, with no `await` before the mutation:
  - `!restoreInProgress()`, R-1a1's `!scheduleStateSealed()` and `DBState.db === root` (all defer), following the `importUndo.ts:95` precedent and Part B B3.5 step 4;
  - `!isSavingStopped()` (defer);
  - the stamp and install id (hold);
  - presence, tombstone and runnability;
  - busy.

  `onRestoreEndedLive` is a new trigger. Beyond the finding, consume (step 8) re-checks the restore state, the seal and the root, so a restore that starts during the durability wait cannot cause a consume.
  - **Install id.** The re-check compares with the pass's value, which is fixed for the process (`install.json` is created only when absent). It is kept for symmetry rather than relied on.
  - Tests and mutants: B2-T4 (15)-(19); MS35, MS36. Sections: 4 (3f, 3g), 5.6, 11 I-S3/I-S9, 13 AS-2-14, 14, 15, 17.
- **E1 ADDRESSED.** The full path `src/lib/ChatShell/sidebar/ShellSidebar.svelte` is used in 7.1, 7.3, 10 and 18.
- **E2 ADDRESSED.** 5.10 "Module graph" states that B-2a's native call reaches the bridge through a lazy `import()` or the step's injection seam, so `scheduleRestoreClear.ts` gains no eager bridge import (r1a1 PLAN `:83`, R8 `:225`). B2-T5 adds an import-scan row and MS37 is added.
- **OI-7 ACCEPTED as technical.** OI-7 is closed. The copy note (the mirror line never says "Send waits") is carried into 4 case 1a and 5.6.

**Round-1 findings F1-F13.** All were marked RESOLVED by round 2 (g1-r2 "Round-1 findings: resolution check"). Their edits are unchanged here, except where N1-N3 extend the same sections (F1's surface: N1; F2's key: N2; F3's intake: N3).

### Gate 1 round 4 ([EDITORIAL], `g1-r4.md`), applied by the orchestrator

- **R4-E1** fixed in case 4a, AS-2-5 and the section 21 AS-2-5 note: only a late success record (V1) is held on the stamp; a stopped or failed record is consumed with the occurrence.
- **R4-E2** fixed by dropping MS41's "not polled in the wait" variant. The send gate (I-S12) already makes the outcome safe, and B2-T7 (r5) cannot tell the two variants apart.
- **R4-E3** fixed: the I-S2 bullet and MS33 now read "consumed only after the occurrence's outcome is durable, in the claims file or the ledger mirror". This permits the S5 option where the job consumes its own non-success records.
- **R4-E4 to R4-E7** are inputs to B-2b's own Gate 1, carried in the stage handoff:
  - E4: V12 edge cases. Settle from the open result, never from a listing. A cancel before open settles `failed: stopped`. An unlistable verdict settles `failed: record (unlisted)` with no retry.
  - E5: a pre-head timeout can be a double charge. Use streaming requests, or classify the timeout separately.
  - E6: give E1 its own body budget.
  - E7: optionally, the outbox read command refuses a non-2xx status at the source.
  - S4: the reqwest redirect form, deferred.

## 21. Rebuttals

No finding is rebutted. Round 3 ACCEPTED the two revision 3 extensions (N1 wide-layout rule, N2 required ownership and one store instance). Revision 4 goes beyond the reviewer's and the advisor's proposed text in four places, which round 4 should check:
- **Table rows added.** V7 (`failed` with no detail), the job's action for V11, and V12 (no listing for an attempt), for totality.
- **AS-2-5 precision.** The gate cannot stop an attempt already past it when the disarm's marks land; that attempt is stopped at its next chunk poll. If a success record (V1) lands anyway, it is held on the stamp; a stopped or failed record is consumed with the occurrence (verdict table).
- **OI-10.** The head boundary and status-only overload signal as a reading of the MC-13148 addendum.
- **B2-T18 covers both copies.** The job's and the page's verdict functions run over one committed vector file.

Per the advisor's round-4 note: a reject on a table row is finished normally; a reject on B-2b reference design moves to B-2b's Gate 1 inputs; a reject on a binding contract outside this layer returns to the advisor.

## 21 Amendments returned by the #2304 plan (OI-C), added by the 2026-12-20 records pass

Source: `Agents/stages/2304/PLAN.md`, "Amendments returned to the 2194 PLAN (OI-C)" (the #2304 plan passed Gate 1; its STAGE_HANDOFF lists A-1..A-8 only, the plan itself carries A-9 and A-10, so all ten are folded). Each line is the amendment's own one-line statement; the full reasoning stays in the #2304 plan. These amend this plan where they disagree with it. No ruling is changed and no new product decision is made. This section is a records fold, not a re-review of the amendments.

- **A-1:** the blob carries `format` and `readRule`.
- **A-2:** `slotAt` is part of the key.
- **A-3:** the job never consumes.
- **A-4:** `readRange` is V1 only.
- **A-5:** `settle` is the atomic decide step; `claimState` is advisory.
- **A-6:** `rev` is optional and the owner is native.
- **A-7:** MC-13654 replaces AS-2-8 / B2-T11's needs-you notice.
- **A-8:** V4 means a failure inside `connect()`; V7 means after connect, before the head.
- **A-9:** "polls the mark between chunks" (5.8) becomes a poll of at most 1 s for the whole send, plus a transport check between reads.
- **A-10:** a run that reaches the bound settles failed `interrupted (bound)`; this plan's V8 lists only `stopped` and `interrupted (system)`.

**OI-2 (resolved by pointer).** `Agents/stages/2193/DESIGN.md` B3.3 and B4 now carry a one-line pointer to this plan's section 21 and to the #2304 plan.
