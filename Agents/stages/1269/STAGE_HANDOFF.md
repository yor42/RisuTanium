# #1269 stage handoff: sizing and plan (docs-only PR)

## Completed

- Docs-only PR on branch `claude/1269-plan` (Refs #1269): the accepted plan `Agents/stages/1269/PLAN.md` (plan v9), the rulings `Agents/mc/1269-plan.md` (MC-8000..8009 with numbered items; MC-8008 items 1-11 and MC-8009 items 1-12) and this handoff. Planned on origin/main ca0f9cd8d; the cross-ticket addendum (v8/v9) and the PR are on 8e054d529.
- No application code, tests or locales changed. Nothing was executed beyond source reading and reviewer scratch experiments outside the tree; every test in the plan is designed, not demonstrated.

## Decisions

- A real folder sits beside the in-app workspace (MC-3336/MC-3369 unchanged): client `internal:folder`, its own `folder_*` tools (MC-8006), one folder per workspace picked on each device, never shared or nested (MC-8004, MC-8008(1)). Desktop Tauri on Windows, macOS and Linux; hidden on Android, web and the Node server (MC-8003, MC-8009(11)).
- Rust owns the boundary: an allow set of roots the user picked in the native dialog, kept in `<app_local_data_dir>/.folder-roots/roots.json`, outside every page-writable tree; every folder command checks the root against it first. Confinement by exact on-disk spelling (MC-8009(5)) and the normalized final path; network, mapped and WSL roots are allowed (MC-8009(6)); cloud online-only files are normal files, gated by probe P3 before T6-3 (MC-8009(7)).
- Secret-name floor on every operation, no record can lift it (MC-8002, MC-8009(1)); secret directories, drive roots, profile roots and app-data overlap cannot be bound (MC-8008(4), MC-8009(8)).
- Records, `.rtb` and `.bin` carry a folder label only; a restored or imported folder is inert until picked on this device (MC-8005, F4). S2c of #1265 ships inside T6-2 (C3(a)).
- Writes are approved once per call on a diff card bound to the file's pre-image hash; a clipped diff stays approvable with counts (MC-8009(2)). Every replace or delete first saves a verified copy in a durable device-local journal; Undo per step and "Undo this reply", 50 ops, 5 MiB per copy, 50 MiB total, 30 days, trimmed at every launch (MC-8000, MC-8001, MC-8009(10)). Reply undo puts each file back to its pre-reply content in one compare-and-set write per file (MC-8008(11)); conflicts are pre-checked and offered as restore anyway or skip (MC-8008(2), (5)-(8)).
- MC-3377 (deletes final) stays unchanged for in-app workspace copies. Folder tools are withheld in Hybrid until T8 rules on rendered output (MC-8009(9)).
- Accepted residual: the Windows 8.3 short-name alias after a user dialog pick that contains app local data (MC-8009(12)); T6-1 tests a broader deny rule and opens a follow-up if it works.

## Gate record

- Sizing: investigator. Grilling (MC-778): independent Sonnet reviewer, 15 items; every product question was asked with AskUserQuestion (MC-8000..8009).
- Round 1: Gate 1 [REJECT], opus-reviewer [REJECT] (root provenance from page JS, journal durability), senior-advisor PROCEED WITH CHANGES (flags F1-F7, asked).
- Round 2: Gate 1 [REJECT] (launch call site), opus-reviewer [REJECT] (roots file plantable, same-path undo chain).
- Round 3: Gate 1 [APPROVE], opus-reviewer [REJECT] (undo simulation under restore anyway). Three-reject escalation to senior-advisor: one compare-and-set write per file; the maintainer chose per-file reply undo (MC-8008(11)).
- Round 4: opus-reviewer [EDITORIAL], 7 findings; 1-6 applied, 7 declined and accepted; 6a closed with option (ii) (a single-step "restore anyway" also lists the newer live same-run steps on that path in its `undoOf`), which an Orchestrator ruling classed as derived from and conforming to MC-8008(11), so no maintainer ask; checked closed by the same reviewer.

- Rebase addendum: main merged #1265 S5 (approval slot) and the #1268 plan after the base. Plan v8 added the cross-ticket interfaces: folder calls never consult the approval slot (the merged `internal:workspace` guard, kept by compatibility-guard rows and mutants in T6-G, T6-2 and T6-4), the `auditSpawnDecision` relation, stale premises in `toolAuthorize.ts`/`toolLoop.ts` for the stage sessions to re-read, and the #1268 file overlap with its serialization rule. opus-reviewer [EDITORIAL]; v9 applied the fixes, closed by the same reviewer.

## Next stages (each its own ticket session, worktree and PR; all Tier 2 with opus-reviewer)

1. T6-G: virtual deny-path gate fix (`denyAllPaths` edge for path-less list/search, MC-7472; `filterDeniedPaths`; filtering before reads). Parallel with T6-1. No locales.
2. T6-1: Rust read side (`folder_fs.rs`), allow set and roots file, exact spelling, root check, floor fixture, fs-scope deny backstop; probes P1/P2 first in a scratch crate. Parallel with T6-G.
3. T6-2: consent store and restore/import clears (S2c), read client, 7 `INTERNAL_CAPABILITIES` rows, folder gate, filtering, bind UI, label, en.ts + 7 locales. After T6-G and T6-1; serialize with #1271 S1/S2 on shared files.
4. T6-3: Rust writes, journal engine (`folderUndo.ts`), boot hook in `src/ts/bootstrap.ts` (serialize with open PRs touching it). After T6-2 and a passed P3 (device approval asked by that session).
5. T6-4: write tools, diff card, approval binding, undo UI, en.ts + 7 locales, PC device rows.

Each stage session reads PLAN.md (Summary, Approach and stages, stage table, Expected files, Required tests, Mutants, Open items) and the MC entries; it does not need earlier transcripts. Notes for those sessions are in the plan's Open items (the T6-3 boot-hook test must await the hook itself, not a timer; macOS compile evidence needs the manual desktop test build, asked in that session; MC ID blocks per stage come from lane A).

## Unresolved

- No open product questions.
- The plan is about 130 KB, far above the usual by-reference size; it was kept whole because cutting dropped required test and mutant rows.
- Follow-ups: retry cap for repeated changed-file refusals (MC-8009(4)); Android SAF (MC-8003); the 8.3 deny-rule follow-up if T6-1's probe shows it works.

## Update 2026-12-07: T6-2/T6-3 re-plan (docs-only PR, branch claude/1269-t6-plan, Refs #1269)

- Merged since this handoff: T6-G (#1384) and T6-1 (#1394); see STAGE_TG_HANDOFF.md and STAGE_T1_HANDOFF.md. T6-2 and T6-3 were never staged.
- PLAN.md gains a "v10 addendum": T6-2 and T6-3 re-split into T6-1b, T6-2a, T6-2b, T6-3a, T6-3b with owned files, locales, probes and order. Contracts A1-A12 are unchanged. MC-8860..8863 in `Agents/mc/1269.md`.
- Maintainer rulings: hard secret floor kept (MC-8861); #1395 gets its own stage (MC-8862); bind refusals stay hard (MC-8863). "Deletes are final" is already settled by MC-8000; Android SAF stays a later ticket (MC-8003).
- Next: the maintainer picks which stage to start (T6-1b first, then T6-2a); each stage session reads PLAN.md plus its handoffs. No open product questions. Shared-file rule: #1490 (#1268 S4) is open on toolAuthorize.ts and toolCapability.ts; the later merge rebases.
