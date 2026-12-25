# #2585 (#410 S5): orchestrator dispositions, 2026-12-24

| Matter | Disposition |
|---|---|
| Third consecutive Gate 1 reject | `S5-advisor-r3.md` followed in full: patch, no rewrite. The product simplification gates.md asks to offer at the second reject was offered only after the third; the answer is in MC-16031 ("Confirmed") |
| Keep mine on `restored-pull`, `neutral`, `mixed`, `worn` over tips without a "Use" | Settled by DESIGN 5.3 step 9; the ask now lists those tips |
| Expensive-to-reverse challenge | Not warranted: folder format unchanged, record members local to the device, no released caller. The advisor agrees |
| Damaged index of an own handed-on pack | Known limitation, no data loss; one follow-up issue aimed at S6 (text in PLAN-S5 "Open items"), filed with PR 1 |
| r4 reading 1, second confirm of MC-16036 | Accepted. Checklist item C1 |
| r4 reading 2, `neutral` and `mixed` without a device name once that root is gone | Accepted as an S7 wording obligation; no new record member |

## Implementation checklist (carried items; the plan text is not rewritten)

- **C1 (commit 2c).** The second confirm with counts is asked for every `mine` of a PC without a base and without characters and chats, not on `join` only, with the fingerprint of the ask it follows. S5-EMPTY gains an arm: an empty backup restored during an interrupted join, `restored-pull`, `mine`.
- **C2 (commit 2b, N1 of Gate 1 r4).** The landing run publishes S without checking for tips outside the recorded choice; a later run checks `choiceValid` first. The arm "an outside tip first" of S5-THEIRS2 names its crash point (behind the base advance). The difference goes into the DESIGN amendments.
- **C3 (commit 2c, N2).** `SyncAsk.diff` is keyed by snapId: `Readonly<Record<string, SyncDiff>> | null`, null until 2c.
- **C4 (commit 2c, N3, completes C1).** The `key` of `empty-publish` takes the case of the ask it follows, with its pull id and phase where that case has them. After `restored-pull` or `neutral` it also carries that ask's `target`, `own` and `stores`. T1 stays excluded: there is nothing to count. S5-SHOWN builds `empty-publish` over those cases too.
- **C5 (commit 2b, improvement 1).** The hook does not publish S when some current tip is outside the choice and none is in X: the competition was settled elsewhere. A gone target as the only loser still gets its S. One test in the hook, one arm.

Dropped: improvement 2 of Gate 1 r4 (naming a known half-written store on `mixed` and `worn`). MC-16030 fixes the outcome, nothing of this PC is lost, and `did.held` reports it.

Gate 1 result: r4 [EDITORIAL]; stage 1 and 2a approved, 2b and 2c approved with C1 to C5.

## From #2855 (S4b PC rows, main fe7c041d2), judged 2026-12-24

- **C6 (commit 1b).** Confirmed in the source: `stop_stale` answers `order` without a run view (`pull.rs`), the fake's `stopStale` does not. The fake gets the same check, in the same order as Rust, and tests that called `pullRecover` without a view read one first. `syncRun` already reads the view (D4) before it recovers (D7), so its order stands.
- **C7 (commit 2c).** The sandbox's `recover()` has the same defect; when 2c moves the sandbox to `syncRun`, no path may recover without a view.
- **Text typed while a pull holds the tab is lost** (observed there in the desktop sandbox; the reload discards it). O-S7-1 covers kept landed holds only. The obligation on S7 is widened: input is blocked from the tab hold until the reload, on every pull. S5 has no screen and no released caller.

## Gate 2 of PR 1, round 1 ([REJECT], test-only; `S5-gate2-1-r1.md`)

| Item | Disposition |
|---|---|
| F1, F2 | Accepted. One remediation worker, together with the mutant survivors |
| The fake is more lenient than Rust, 1 to 5 and 7 | Fixed in PR 1: the fake belongs to this PR and PR 2's tests rest on it. 6 (live roots instead of the last view) too when it stays small, else named for 2a |
| S5N-READ compares values, not bytes; no test that a failed `push_begin` write with `over` keeps the stage; the misplaced test | Taken with F1 |
| `set_aside` copies before a refused over-cap write | Dropped: needs a record over the cap, and leaves only an extra copy |
| `run_begin` and `PushMachine::begin` have test callers only | Taken: `#[cfg(test)]`, like `begin_pull` |

Type check on this diff: 0 errors, 9 warnings.

Remediation 1 done: F1, F2, all seven leniencies, every survivor. Carried to 2a:

- **C8 (commit 2a).** The fake's `pullDrop` clears `pendingOids`, as Rust's record does (`need` then answers true). The vector consumer checks `pullLanded` bodies with the `mark` rule of the command, not by shape only. The fake's missing `stop_writes` after `newer` only affects the flush of view state: known limitation.

Gate 2 of PR 1, round 2 ([REJECT], test double only; `S5-gate2-1-r2.md`): G1 accepted. Second consecutive reject, so the mechanism was reconsidered: both rounds found the fake departing from Rust in state it keeps between commands. Remediation 2 therefore compares every piece of such state with every Rust command that changes it, instead of repairing G1 alone. No product edge case is involved, so there is no simplification to offer. The `pullDrop` half of C8 is done in the same change.

Gate 2 of PR 1, round 3: [EDITORIAL] (`S5-gate2-1-r3.md`). E1: the test now takes a view before it locates. E3: report wording only. Carried:

- **C9 (commit 2a, fake).** A bad oid that is published again reads good from the next view on, not at once (move the heal into `takeView`). A record that only a view made goes with a discarding close. A verify opens every envelope of the pending packs. A read that finds damage makes a record. `repairEnd` with nothing to write, a repeated `pullAddReplacing` and a second `pullLanded` write no record. The 2a rows assert that `overlapped` stays false.
- PR CI compiles no Rust: `cargo check --lib` and the `sync_folder` tests run on this PC before each PR that touches Rust.
