# MC entries for R-1b (#2349, slice of #2192), block MC-13720..13729

### MC-13720 — R-1b ships engine first with a minimal confirm card, 2026-12-20

- Tag: **orchestrator ruling within the approved plan** (PLAN 3.3, MC-13233, MC-13298). Related: #2192, #2349.
- **Effect.** The tool, the persisted card, the Confirm/Dismiss/Edit outcome writer and the request-only outcome note land with one plain card component and its copy. Richer card screens are a separate frontend-design session. Android shows the stage line "notifies only while the app is open" on the card (g1-r1 F2a).

### MC-13721 — Card Edit reuses the R-1a reminder editor in a card mode, 2026-12-20

- Tag: **design choice** inside PLAN 3.3 ("Card Edit = direct editor prefilled; its Save is Confirm with the edited values").
- **Effect.** No second editor; Save runs Confirm with the edited values through `confirmReminderCard`.

### MC-13722 — R-1a's `createRemind` gets optional recheck/afterWrite hooks, 2026-12-20

- Tag: **design choice**. The Confirm re-check and the outcome write run inside `createRemind`'s existing synchronous section (PLAN F4 step 4) through two optional hooks; existing callers are unchanged.
