# #410 S4b rulings (ticket session sync4b, 2026-12-23)

Source: maintainer answers through AskUserQuestion in the sync4b session, 2026-12-23, to Q1-Q4 of `Agents/stages/410/PLAN-S4b.md` (r1). Ticket #2584 (#410 stage S4b, pull commit and replacing phase). MC block 15730..15739.

### MC-15730 — #2584: units the other PC left out of its snapshot follow the other PC, 2026-12-23

Kind: product ruling

- Ruling: when the pulled snapshot's `omittedList` names units (task presets, chat alternatives, saved Utility conversations its store could not read), this PC's copies of those units go, as a `.rtb` restore does, and the result names them. Settles the unit half of advisory A-1 (S4a obligation B3).
- Reason: the refs name the other PC's device-minted keys, so this PC cannot match its own copies; the other PC's own store already dropped them.
- Rejected: stopping the pull naming them (way out Keep mine); keeping this PC's copies by merging them into the pulled lists (a new merge rule, about +600 lines).

### MC-15731 — #2584: a pulled side store that restores only partly or fails is a failed item, 2026-12-23

Kind: product ruling

- Ruling: a side store whose restore skips records this build cannot read, or fails, is treated as a failed item: named, the sync is not finished, and after the second failed retry the mixed-state Keep mine is offered (the G-s rule, M17).
- Rejected: accepting it, naming the skipped records and finishing (this PC would publish its reduced copy at the next Sync); a pre-commit check through a new read-only export in `sideStores.ts`.

### MC-15732 — #2584: re-staging a staged copy found missing after a crash past the commit is not in this ticket, 2026-12-23

Kind: scope cut

- Ruling: S4b keeps the `io` stop when a stage read answers `missing` for an oid the pull pending names after the commit point; before the commit the resume already re-stages. The re-fetch from the folder is deferred, not rejected.
- Deferred part and follow-up: #2798 (re-stage once from the folder, oid-checked; amends the "no folder read after step 3" rule).
- Not a spec: per MC-14060 this binds only #2584.

### MC-15733 — #2584: S4b ships as one PR with two commits, 2026-12-23

Kind: scope cut

- Ruling: one PR, two commits (S4b-1 native and Rust, about 1,500 lines; S4b-2 TS, about 3,700 lines), each with its own Gate 2. Passing 1.5x of a commit's estimate (2,250 / 5,550) stops and asks.
- Rejected: two PRs; one commit with one Gate 2.

### MC-15734 — #2584: a power cut right after a pull that reverts browser-side stores is not caught in this ticket, 2026-12-23

Kind: scope cut

- Ruling: S4b does not detect browser-side stores (Iris, Google search, HypaMemory vectors, plugin data, MCP tool calls) reverted by a power cut in the seconds after a pull; until the follow-up lands the next Sync may publish the reverted values. Files, inlays and ChroMemory vectors are flushed and are not affected.
- Deferred part and follow-up: #2806 (base keeps each pulled store's pre-pull value; a store back at exactly that value asks the mixed-state question instead of pushing).
- Not a spec: per MC-14060 this binds only #2584.

### MC-15735 — #2584: a resumed pull whose left-out list cannot be read finishes and says the removed items cannot be listed, 2026-12-23

Kind: product ruling

- Ruling: when a pull interrupted after its commit finishes at the next Sync and the target's left-out list cannot be read, the sync finishes and its result says the removed items cannot be listed (amends how MC-15730's naming applies in that case).
- Reason: the removal already happened at the commit; blocking adds no safety.
- Rejected: stopping and retrying until the list reads (no way out).

### MC-15736 — #2584: S4b ships as one PR with three commits after the durability layer grew it, 2026-12-23

Kind: scope cut

- Ruling: one PR, three commits, each with its own Gate 2: S4b-1 native (about 1,650 lines), S4b-D the power-cut safety layer (Rust flush command, record flag, write-set module and their tests, about 1,600), S4b-2 the TS sync steps (about 5,200). Amends MC-15733; passing 1.5x of a commit's new estimate (2,475 / 2,400 / 7,800) stops and asks.
- Cause: Gate 1 r2 G2-1 required flushing the pull's whole write set before the base advance.
- Rejected: two commits at about 2,800 / 5,650; two PRs.

### MC-15737 — #2584: commit S4b-1 continues at about 2,540 lines, past its 2,475 trigger, 2026-12-24

Kind: scope cut

- Ruling: S4b-1 (native pull commands N16-N21 and their TS mirrors) goes to Gate 2 at 2,538 added lines (about 530 production; the rest tests, the fake and 308 lines of generated vectors), about 2.6% past MC-15736's trigger. The S4b-D and S4b-2 triggers (2,400 / 7,800) are unchanged.
- Rejected: trimming test rows before Gate 2; pausing S4b to rethink scope.

### MC-15738 — #2584: the PC sandbox rows D2, D3 and D11 are owed, not run in this PR, 2026-12-24

Kind: scope cut

- Ruling: the S4b PR opens with PC rows D2, D3 and D11 listed as owed; they run later through the lease and a device-runner on synthetic profiles, in a later session or with S7's binding page.
- Deferred part and follow-up: #2855.
- Rejected: running them before the PR opens; running them after the PR opens in this session.
- Not a spec: per MC-14060 this binds only #2584.
