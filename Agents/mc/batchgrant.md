# MC entries from batchgrant (Hybrid Assistant v2 #2150)

Block MC-12920..MC-12929 (lane A). Folded into Maintainer-Context by lane A. Design: `Agents/stages/hybrid-v2/BATCH-GRANT-DESIGN.md` (r4; Gate 1 passed 2026-12-18). Section numbers below refer to that design.

### MC-12920 — Batch approval and scoped Create for folder grants (maintainer ruling), 2026-12-18

Source: maintainer ruling, AskUserQuestion, relayed by lane A; binding.

> "design an opt-in scoped Create grant (no overwrite, finite operation cap) plus a plan-scoped batch approval (one user approval for an enumerated, previewed selection, bound to exact operations and BOTH endpoints; per-item recheck; invalidated by revocation, changed arguments, target replacement or profile change; stop new work on cancel, report committed effects, never auto-retry a completed mutation); Once is unchanged (MC-12541); existing-file modification keeps diff review or an explicitly approved bounded plan, remembering a root never approves a modification; deletion, external transfer and arbitrary execution keep their separate approvals; cross-volume move verifies the destination before removing the source and otherwise reports a copy and keeps the source; binary-safe cross-root transfer needs separate sizing (MC-8007); the recovery limits (Undo availability, 5 MiB cap per copy, Undo needs a live grant) must be shown before approval and no Undo promise after expiry. Personal preferences may guide a plan but never constitute consent; verify the flow from model context into tool arguments and show relevant destinations and payloads for sensitive external actions. MC-11770 (no model-as-approval-judge) stays closed."

Plain reading (design choice, not asked): deletes are never plan items; a second batch confirmation for deletes is deferred to D3-0.

Related: #2150, MC-12540, MC-12541, MC-12542, MC-8007, MC-11770, CAND-01, CAND-14..16.

### MC-12921 — Under Once, an approved plan is MC-12541's "one approved batch" (consequence, no amendment), 2026-12-18

Source: consequence of MC-12541 and MC-12920; mechanism is a design choice accepted at Gate 1.

At approve, each Once grant that holds a selected item moves its budget from `Free` to `Plan(plan)`. While the budget is `Plan(plan)`, only that plan's items pass; every other budgeted call and every undo-mode call on the grant answers `once-used`.

The plan settles natively when it is terminal and no item is running:
- If an item on the grant armed or finished, the grant is deleted.
- Otherwise the grant returns to `Free`.

Further rules:
- Close refuses while an item is running.
- An undo run refuses a Once grant whose budget is not `Free`.
- Once plan items take no Undo journal entry.
- A Once grant bound only through deselected items keeps `Free` and leaves the plan's bound set.

D1 invariant 6, 4(1) and 4(7) are amended at design level (3.5).

### MC-12922 — D1 R(9) "every mutation shows the card" amended for Create only (CAND-14), 2026-12-18

Source: consequence of MC-12920 and MC-12923.

Opt-in scoped Create is a per-grant attribute (MC-12923). Modifications, moves and deletes keep their cards or a bounded plan, and Remember never approves a modification.

### MC-12923 — Auto-create duration and runnable types (maintainer answers Q-A1, Q-A2), 2026-12-18

**Q-A1.** Question: how long does an opt-in auto-create allowance last, and with what cap?

Options shown:
- "One reply, 20 files (Recommended)"
- "One reply, pick 5/20/50"
- "Saved with Remember": "Stored with a remembered folder grant (per assistant and folder), cap applying per reply. Outlives the task; needs a control in the access manager and a field in the grants file (no migration if decided before D1-1b merges)."

Answer (maintainer): **"Saved with Remember"** (not the recommendation).

**Q-A2.** Question: may auto-create make runnable files?

Answer (maintainer): **"Exclude runnables (Recommended): scripts, programs and shortcuts always show the usual card even when auto-create is on."**

Consequences:
- `auto: {create: n}` is a per-grant attribute.
- D1-1b stores it as an optional field in grants file v1. A value out of `1..=AUTO_CREATE_MAX` (50), or `auto` on a row without Create, makes the file unreadable.
- It is never allowed on Once grants.
- Native code arms n per grant per run at run open and is the only authority; TS keeps a display mirror. There is no refill.
- Narrowing away Create drops it.
- It is turned on by re-pick in the D1-4 manager (MC-12540: widening means picking the folder again). Off or lower is a narrow.
- Native code refuses runnable names.

Design choices:
- **n = 20 per reply** is a default the maintainer may change within `1..=50`, with no format or native change.
- **Continue:** a round-cap Continue is a user click that starts a new run and a fresh count. A cost-cap Continue keeps the count (MC-7851).

Reading (not asked): `auto` is also allowed on Session grants, held in memory until restart or reload. This falls within Q-A1 because a Session grant lives no longer than a Remember grant.

### MC-12924 — spare

Was Q-B. It was dropped because MC-12920's plain reading covers deletes.

### MC-12925 — Big plans versus the Undo journal (maintainer answer Q-C), 2026-12-18

Answer (maintainer): **"Up to 200, show losses (Recommended): one approval for big jobs; before approval the preview lists which items will have no Undo and how many earlier changes lose theirs. No format change."**

Correction for the record: option (a) was described as "Limit plans so every item keeps Undo", which overstated it. Because each later part evicts the earlier part's Undo, (a) also ends with Undo for the newest 50 only. The corrected text is in design section 10. The error made (a) look better than it is, so it did not bias the choice toward (b).

### MC-12926 — Accepted risks AR-1..AR-3 (batch approval, auto-create, partial results), 2026-12-18

Source: accepted at Gate 1 (opus-reviewer r3 [EDITORIAL]; senior-advisor SOUND WITH AMENDMENTS). Full records: design section 9.

- **AR-1 Plan approval is a TS-layer consent with native item binding.**
  - Residual risk: a TS bug that approves without the click, or sends mutations without `plan`, is not bounded natively; hostile page code is unbounded (L1).
  - Reopen triggers: an approve caller outside the preview; a background caller that can freeze or approve; L1 lands; a plan kind that leaves granted folders.
- **AR-2 Auto-create skips the card in TS; native code bounds count, kind and names.**
  - Residual risk: the consent outlives the task; names and contents are not previewed; parent folders are uncounted and kept after Undo; Undo eviction.
  - Reopen triggers: a non-create kind becomes auto-eligible; `auto` becomes reachable from a run the user did not start; a TS path opens a further native run within a reply without a user action; the runnable list shrinks; `AUTO_CREATE_MAX` is lowered.
- **AR-3 Partial results without rollback.**
  - Residual risk: a half-applied organization; an armed failure may leave new folders; under Once the grant ends even if every item failed after arming (MC-12541).
  - Reopen trigger: a plan kind whose partial application loses data.

### MC-12927 — Stage layering for batch approval and auto-create (design choice), 2026-12-18

| Stage | What it does |
|---|---|
| D1-1b | Owns the `auto` field of grants file v1: store and load, honour nothing. |
| BG-1 (native ledger and allowance) | Runs after D1-1c and D1-3's binding shape, before D3-1. |
| BG-2 (plan tool, preview, executor) | Absorbs D3-3. |
| BG-3 (opt-in and gate skip) | In the D1-4 manager, after D1-4. |
| D3-1 | Adds the `copy` kind natively. |
| D3-2 | TS only. |
| D1-1a | Merged unchanged. |

CAMPAIGN-MAP needs an addendum for BG-1..BG-3 and the D3-2/D3-3 rescoping. Lane A owns it.

### MC-12928 — One rule for a changed bound grant (design choice), 2026-12-18

When a bound grant's rev changes, or the grant disappears, by a path that leaves the plan in place, the plan becomes `expired`, and every later item call and approve answers `grant-expired`. Registry operations expire the plan eagerly; 4d and approve keep a backstop.

Run close, page reset and revoke-all drop the plan together with the handles. The next item then answers `bad-handle`, and the remaining items are labelled `not-run`.

### MC-12929 — spare
