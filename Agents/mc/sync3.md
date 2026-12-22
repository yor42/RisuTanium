# #410 S3 sync folder rulings (ticket session sync3, 2026-12-22)

Source: maintainer answers through AskUserQuestion in the sync3 session, 2026-12-22, to the open questions of `Agents/stages/410/PLAN-S3.md`. Ticket #410 stage S3 (#2582). MC block 14970..14979 (14973..14979 unused so far).

### MC-14970 — #410 S3: a damaged store2 unit during a push follows the .rtb export rule, 2026-12-22

Kind: product ruling

- Ruling: when the push finds an unreadable store2 unit, a unit in the export's omit-able set (O3 and the conversation rows) is left out and named as `unreadable`; any other damaged unit stops the push with `store-damaged`.
- Rejected: stopping on every damaged unit; leaving out every damaged unit.

### MC-14971 — #410 S3: forgetting a sync folder keeps this PC's base files, 2026-12-22

Kind: product ruling

- Ruling: forget keeps this PC's base record and table files for that folder (keyed by folderId), so re-picking the same folder resumes without a full upload.
- Rejected: deleting them on forget.

### MC-14972 — #410 S3: an unreadable base record stops the push and keeps the file, 2026-12-22

Kind: product ruling

- Ruling: when this PC's saved base record for the folder exists but cannot be parsed, the push stops with `base-damaged` before any write and keeps the file; the way out is the join dialog of the choices stage (Replace / Publish / Cancel), whose recorded choice replaces the file.
- Rejected: treating the file as no base at once.
