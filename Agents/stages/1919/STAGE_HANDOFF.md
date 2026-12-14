# #1919 stage handoff: sizing done, build next

## Completed

- Sizing PR (docs only, `Refs #1919`): `Agents/Findings-2026-12-14-hybrid-folder-tools-sizing.md`, `Agents/mc/hybridsizing.md` (MC-11880 to MC-11883; 11884 to 11889 unused), this file. Base `origin/main` `80705f6b2`.

## Decisions

- MC-11880: Hybrid gets the folder read and write tools under exactly the Utility rules (closes MC-8009(9)).
- MC-11881: replies stay plain text now; sanitized Markdown may come later without a new ruling.
- MC-11882: same approval card, no new strings.
- MC-11883: ships in 0.1.1.

## Files the build changes

`src/ts/process/utility/advertisedFor.ts`, `src/ts/process/utility/utilityConversation.svelte.ts`, `src/ts/process/utility/tests/advertisedFor.test.ts`, `src/ts/process/utility/tests/utilityFolderRun.svelte.test.ts`, `src/ts/process/mcp/folder/folderUndo.ts` (Undo audit row records the write's mode, not a fixed `'utility'`; findings S9) with its undo test, plus one gate test (Hybrid folder write card and Undo) and one screen guard test (Hybrid reply with HTML/CBS-looking text renders literally, jsdom, proven to fail against an `{@html}` stub). No `en.ts`, locale or stored-shape change.

## Test results

None run: sizing only. The source trace is in the findings file, section 2.

## Unresolved

- Lane A: label #1919 `release:0.1.1` and stage the build session (Tier 2, designer plan, `opus-reviewer` Gate 2, Windows PC rows H1 to H4).
- Single writer: do not run the build in parallel with another ticket that edits `utilityConversation.svelte.ts`.

## Next stage instructions

1. Fresh worktree `claude/1919` from `origin/main`. Read the findings file and MC-11880 to MC-11883; do not reread the sizing transcript.
2. Designer writes a short plan from findings section 4 (mechanism, both gate points changed in one commit, the Undo audit mode, five tests); Gate 1 by a fresh native reviewer.
3. Implement; regression reproducers (tests 1, 2 and 5) must fail on the pre-fix base. Run the targeted tests and `pnpm check`.
4. Gate 2 by `opus-reviewer`, naming the contract "folder tools are offered only with the run's own consented folder, and the folder and the advertised set are set together" and the failure scenario "one of the two points changes alone".
5. PC rows H1 to H4 on Windows with a synthetic folder; then PR with `Closes #1919`.
