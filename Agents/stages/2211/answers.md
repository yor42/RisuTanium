# Maintainer answers 2026-12-18 (AskUserQuestion, #2211 plan2211 session)

Each question lists the options offered in the order shown; "(R)" marks the option the session labelled Recommended. The selected option is in bold.

- QA1 Where (MC-12980): **All tool runs (R)**: with and without a workspace, whenever tools are allowed (Built-in tools switch on, tool-capable model format, not Custom API). Other option: Workspace-free only.
- QA2 Model sees (MC-12981): **Short block each turn (R)**: a compact capped copy (the question said "roughly 1-4 KB") added to each request when a checklist exists. Other option: Only by calling the tool.
- QA3 User edits (MC-12982): **View only (R)**; the model owns the list. Other options: View + Clear; Tick and edit items.
- QA4 Limits (MC-12983): options were "20 items, 200 chars (R)" (statuses to do / in progress / done, at most one in progress; UI name "Checklist", tool `update_checklist`), "50 items, 500 chars", and **"Add 'skipped' status"** (20 items, 200 chars, statuses to do / in progress / done / skipped). Selected: the third option. The naming and the single in-progress rule from the first option's description were not contested and are carried.
- Q1 Unreadable checklist panel (MC-12984): **One neutral line (R)** ("Can't show this checklist. It was saved by a newer version of the app."). Other option: Nothing.
- Read rule (MC-12985; persisted-format choice raised by the senior-advisor): **Read it, caps on write (R)**: limits are writer rules; wrong version, unknown status or unknown item fields read as unreadable and are kept untouched. Other option: Treat as unreadable.

Designer defaults (not asked; Gate 1 did not raise them): an unsaved conversation keeps an in-memory checklist that is carried into the record when the conversation is later saved (usage/cap precedent, persistGathered); checklist updates show in the step list like other tools; the checklist is deleted with its conversation and counts toward the conversation byte limits (MC-7204); it is never a memory source (memoryEligibility reads turn content only).
