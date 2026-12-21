### MC-14510 — Used-memory footer: the count is the stored list, each row shows its standing now, a gone row shows no title, 2026-12-22

- Tag: derived from MC-14494, MC-14495 and MC-14498 items 5 and 6 (plan `Agents/stages/2406/PLAN.md` S3, Gate 1 passed). Kind: product ruling. Date: 2026-12-22. Related: #2408.
- The "Used memory (N)" line counts the items the store kept for the reply (after any trim), read from the shown reply's stored list, never recomputed. Rows are resolved only while the list is open, against the live data, with the reader being the list's own owner at the chat's live place. Standing order: left out, off, in, gone. A gone row shows only "No longer in memory": no title, no words. Matched words come from the ranker's own tokenizer (so Chinese, Japanese and Korean show two-character pieces).

### MC-14511 — "Forget this" acts at once and uses the writer of the list's owner, 2026-12-22

- Tag: derived from MC-14496. Kind: product ruling. Date: 2026-12-22. Related: #2408.
- Only a row still in memory offers it, with no confirm. A message of an assistant's list is added to that assistant's left-out list; a message of the casual list is added to the per-chat left-out list; a note is switched off. A full left-out list shows the `refusal.fullLeftOut` notice (the copy deferred from #2413).

### MC-14512 — A source whose workspace no longer exists reads as gone, 2026-12-22

- Tag: derived from the plan's A8 ("gone after workspace delete"). Kind: product ruling. Date: 2026-12-22. Related: #2408.
- A recalled message whose chat belongs to a deleted workspace shows as no longer in memory, also when the reply was written inside that workspace. A disabled note shows as turned off only while its place rule still allows it; otherwise gone.
