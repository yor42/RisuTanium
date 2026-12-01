# Records PR 2026-12-01 (claude/records-1202): leftovers for lane A

Docs only. Source state: `origin/main` at `2cd9cd5ef` (merge of #1156).

## Done

1. Heading shape fixed (headings only, wording kept) in 12 pending files whose headings failed `update-decision-index.ps1 -Check`: `## MC-n (tag)` became `### MC-n — tag`, bullet entries in `1091-plurals.md` became `###` headings with the old bullet text as the body, and hyphen headings in `148-b1b.md` and `148-b2.md` took the em dash. The brief named 1122 and 1033-d; 1033-c, dq-r15, 1132, 1133, 1154, 1043-ui-copy-b8, 1091-plurals, 708-sc9, 148-b1b and 148-b2 needed the same fix.
2. Fold: 22 record files with entries were appended unchanged to `Agents/Maintainer-Context.md` in merge order and deleted; `Agents/mc/dq-r13.md` (a reserved block 6190..6199 with no entry) was deleted too. `Decision-Index.md` regenerated. `-Check`: 3932 entries before this PR's own entries, 0 pending, no duplicate ID.
3. Findings corrections: appended to `Agents/Findings-2026-11-29-rust-migration-feasibility.md`.
4. Maintainer decisions recorded as MC-6440..6444 in `Agents/mc/records-1202.md`.

## Not done, needs lane A

- **MC-5640..5646 collision.** Tracked `main` holds only #1043 B0's MC-5640..5643. Lane A's own entries under the same IDs (and MC-5644..5646) appear in no tracked file, so they could not be reconstructed (`Agents/Handoffs/laneA-2026-11-29.md` is untracked on the maintainer's checkout). Nothing collides in the tracked tree today. When lane A writes them, use a free block (6450 onward is free in this session's view; ask for a block) and renumber references.
- **#996 D1** (run the free N1 sweep first) is already MC-6390; not duplicated. **Funding the N2/N3 run at the $8.50 cap** is MC-6401 in open PR #1152 (with MC-6402 dropping the mix row); not duplicated here. Merge #1152 before the next fold.
- **dq-r13 reserved block 6190..6199**: no entry was written, so the fold left no trace of the block; lane A's block list should keep it as used.
- **#1155 and #1154** are named in MC-6444; #1145 in MC-6442.

## Live-State staleness (lane A owns the file; proposed replacement for the "Current state" first bullet and the "Merged work" bullet)

`Agents/Live-State.md` still reads "State 2026-11-29" (main at the #1024 merge, #708 SC-0 in flight, Rust Slice 0 "not yet staged", "Agents/mc/ emptied", next free MC 5430). Facts from `origin/main` and GitHub on 2026-12-01:

- #1033 (Rust Slice 1, native `.bin` import asset copy): closed by hand 2026-12-01 (MC-6444); stages A0, A, B, C, D merged; D4 unplugged row unmeasured; D3/D7 need a measure build; stage D PC rows P1, P3-P6 owed. Follow-ups #1154 (copy slows to about 0.1 MiB/s at 150,000 tiny assets) and #1155 (Samsung My Files does not offer the app).
- #1131 (native `.bin` export writer, candidate 2): open; the plan passed Gate 1 (PR #1150 merged); decisions MC-6330..6339; stage A waits for two measurement rows.
- #1132 (hash on the write path, candidate 3): closed 2026-12-01 (MC-6340 candidate 3, hash on the write path).
- #1140 (Android byte transport research): open; D1..D5 answered (MC-6440..6443); next device run carries R1+R2+R4 on a MEASURE build; #1145 filed, not staged until after the chunk-size slice.
- #996 (accurate LTM engine research): closed 2026-12-01; N1 sweep done (MC-6390, MC-6391); N2/N3 capped run funded (MC-6400, MC-6401 pending in #1152).
- #148 B2 (automatic preset restore points): merged 2026-12-01 (PR #1151, MC-6290..6292).
- The Agents/mc/ folder is empty after this PR except `README.md`; `Decision-Index.md` has no pending lines. MC blocks used in the 2026-12-01 wave run through 6449 (this PR 6440..6449); the next free block is 6450 unless lane A has granted others.
