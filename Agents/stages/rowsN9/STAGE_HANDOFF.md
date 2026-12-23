# rowsN9: Note 9 owed rows, stage handoff

## Completed
- Docs-only PR from `claude/rowsN9` off origin/main d0b2c0119: `Agents/Findings-2026-12-23-note9-owed-rows.md` (inventory, per-row verdicts, build identity, findings, limits) and this file. No application code. No MC entries (no decision needed; block 15650..15659 unused).
- Debug APK built from d0b2c0119 (SHA-256 794F2222...56B3), run in four device dispatches (A and B on phone 2, C and D on phone 1), leases all released with a clean end census.

## Results
- UI-1 N1-N5 and UI-2 D1-D6: observed PASS; N4 sprite part BLOCKED; E2b-DEV1 NOT RUNNABLE (no allowed way to seed 500 side chats).
- #2546 NR rows: BLOCKED. A `.bin` fixture cannot set the flag the refusal reads (source reading); the `.rtb` attempt stopped at PICK-LOCK (three same-named picker rows).
- Issue filed: #2789 (Undo toast hidden under the side-chat layer).

## Unresolved / owed
- NR-1..NR-3 with a uniquely named `.rtb` of about 228 MB, firing inside the "Copy files" phase.
- E2b-DEV1 (needs a `save-gen` option for `sideChatOf` records); N4 sprite evidence (assistant with state images).
- The shared `node_modules` in `C:\Projects\RisuAI` is stale (svelte 5.57.3 vs 5.61.1): maintainer-side `pnpm install`.
- Blank frame after the stop in runD and the end-of-restore "Changes made in this tab" confirm were not investigated.

## Next
- Lane A merges (docs-only, CI skips it; no CI-covered file imports what it changes). Any NR retry is a new device session.
