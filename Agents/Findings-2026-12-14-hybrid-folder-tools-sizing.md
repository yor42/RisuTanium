# Findings 2026-12-14: Hybrid real-folder tools, sizing (#1919)

Sizing-only session for #1919, the follow-up of #1269 (T6) and #1271 (T8) that MC-8009(9) waits for. No application code was changed. Base: `origin/main` at `80705f6b2`. Rulings: MC-11880 to MC-11883 (`Agents/mc/hybridsizing.md`).

## 1. Question

MC-8009(9) withholds the real-folder tools (`folder_*`) from Hybrid "until the Hybrid ticket rules on rendered output". #1271 closed without that ruling. The question was whether Hybrid gets folder tools, and on what terms for (a) persona-rendered output (folder text reaching a role-play render path), (b) the diff card and Undo in the Hybrid screen, and (c) approval wording.

## 2. Current behaviour, traced from source

| # | Claim | Evidence |
|---|---|---|
| S1 | The folder tools are withheld from Hybrid at exactly two points: the advertised set and the folder resolution of a run. | `src/ts/process/utility/advertisedFor.ts:36` (`input.mode === 'utility' && ...`); `src/ts/process/utility/utilityConversation.svelte.ts:1323-1327` (`if (mode === 'utility' && workspaceId !== null)` before `resolveRunFolder`) |
| S2 | Two tests pin the withholding and must be inverted by the build. | `src/ts/process/utility/tests/advertisedFor.test.ts:89` ("F31 a hybrid run is never offered a folder tool, even with a folder"); `src/ts/process/utility/tests/utilityFolderRun.svelte.test.ts:194` ("M-E4h a Hybrid run never resolves a folder") |
| S3 | Hybrid runs in the same screen as Utility, and that screen shows reply text as plain text only; no Markdown, HTML or CBS parse exists on that path. Folder text that the model repeats in a Hybrid reply therefore reaches no role-play render path. | `src/lib/Utility/UtilityScreen.svelte:467` (comment "Reply text is shown as plain text only; it is never parsed as markup", text node in a `whitespace-pre-wrap` div); `hybrid` is only a derived flag on the shared screen (`UtilityScreen.svelte:117`) |
| S4 | The persona is literal text placed first in the system prompt; nothing from a character, user persona, lorebook or chat is added. | `src/ts/process/utility/utilityPrompt.ts:20`; persona read per send `utilityConversation.svelte.ts:1015`; MC-7880, MC-7889 |
| S5 | The diff card and the run's Undo panel do not depend on the mode: the step list mounts `FolderUndoPanel` for any run, and the screen mounts the step list for both modes. "Recent folder changes" sits in the workspace manager, also mode-independent. | `src/lib/Utility/ToolStepList.svelte:173`; `UtilityScreen.svelte:510`; `src/lib/Utility/WorkspaceManager.svelte` (`FolderUndoPanel controller={recentUndo}`) |
| S6 | The folder approval card is built by the app from the bytes the write will put on disk (action, clipped diff, size, Undo line) and renders as text only; it offers only "once" or "deny". The model's reply text does not feed it, so the persona cannot change what the card shows. | `src/ts/alert.ts:47-52` (`ToolApprovalFolderCard`), `alert.ts:55` ("Everything comes from a model's tool call and renders as text only"), `alert.ts` `folder?:` field comment ("only once or deny is offered"); binding of the approved bytes `src/ts/process/mcp/folder/folderApproval.ts` (`FolderBinding`) |
| S7 | Hybrid already shares the rest of the gate: plugin body interceptors are always suppressed for Hybrid (MC-7886), the audit and approval slot know the `hybrid` mode, and workspace hooks apply to both modes. | `src/ts/process/mcp/toolAudit.ts:36`; `src/ts/process/mcp/approvalSlot.ts` (`mode: 'utility' \| 'hybrid' \| 'rp'`); `src/ts/process/utility/workspace/hookRules.ts:47` (`HOOK_MODES`) |
| S8 | No user-facing string says Hybrid lacks folder tools, so lifting the withholding needs no copy change. The one Hybrid tools string, "Without a workspace, Hybrid has no file tools.", stays true (folder tools need a workspace too). | `rg` for "hybrid" near "folder" over `src/**/*.{ts,svelte}`: only the two code points of S1, their two tests and unrelated ChroMemory hybrid-retrieval matches; `src/lang/en.ts:6025` (`hybridNoWorkspace`) |
| S9 | The audit row of an Undo restore hard-codes `mode: 'utility'`, so after the withholding is lifted, undoing a Hybrid write would be audited as Utility. MC-7889a keeps Hybrid usage apart; the audit should follow it. | `src/ts/process/mcp/folder/folderUndo.ts:1015` (`auditRestored`) |

Not traced: Android (folders are desktop-first, MC-8009(11); Android SAF is later), the Hybrid Home quick-start path beyond `startHybridConversation`, and runtime behaviour (no test, build or PC run in this session).

## 3. Maintainer rulings (asked with AskUserQuestion, 2026-12-14)

| ID | Question | Answer |
|---|---|---|
| MC-11880 | Folder tools in Hybrid | "Same as Utility (Recommended)": read and write tools under exactly the Utility rules (secret floor, deny list, diff card, Undo, changed-file cap). Closes MC-8009(9). |
| MC-11881 | Rendered output | "Allow sanitized Markdown later": plain text now; a later ticket may add sanitized Markdown to Utility and Hybrid replies without a new ruling, reviewed at its own gate. Not the recommended "lock plain text". |
| MC-11882 | Approval wording | "Same card (Recommended)": no Hybrid-specific line, no new strings. |
| MC-11883 | Release | "0.1.1 (Recommended)". |

## 4. Plan outline (for lane A's staging; the designer writes the plan)

**Mechanism.** Remove the `mode === 'utility'` condition at both points of S1, so a Hybrid run with a workspace resolves its folder (device consent, native root check, missing-folder toast) and is offered the read and write tools exactly as a Utility run. Both points change in one commit: the advertised set and `toolLoop.folder` are set together (`utilityConversation.svelte.ts`, comment "The folder and the advertised set that holds its tools are set together"). Update the two comments that state the withholding (`advertisedFor.ts` doc comment, `utilityConversation.svelte.ts:1323`). Make the Undo audit row carry the mode of the undone write's conversation instead of the fixed `'utility'` (S9); the designer decides how the mode reaches `auditRestored`, from the undo entry or the conversation record (no new stored field without a plan review).

**Files.** `src/ts/process/utility/advertisedFor.ts`, `src/ts/process/utility/utilityConversation.svelte.ts`, `src/ts/process/utility/tests/advertisedFor.test.ts`, `src/ts/process/utility/tests/utilityFolderRun.svelte.test.ts`, `src/ts/process/mcp/folder/folderUndo.ts` (S9) and its undo test, and one new or extended screen test (below). No `en.ts` key, no locale, no stored shape.

**Size tier.** Tier 2 by the ticket's security label (file-access scope widens to a second mode), though the diff is small (about 10 changed source lines). Gate 1 can be a short designer plan; Gate 2 is `opus-reviewer` because the change touches security enforcement (who is offered folder writes).

**Critical contract and failure scenarios.**
- Contract: *the folder tools are offered only when the run's folder belongs to the run's workspace and the device consented* (`advertisedFor.ts:36`, `folder.workspaceId === workspace.id`). Failure: a Hybrid run is offered folder tools with no `toolLoop.folder` (or the reverse) if only one of the two points changes, so the gate and the client disagree. Test: a Hybrid run with a bound folder gets both the folder and the tools; a Hybrid run with a folder of another workspace gets neither.
- Contract: *reply text is never parsed as markup on the Utility screen* (S3). Under MC-11881 a later ticket may change this; until then a regression would let model-repeated folder text (for example an HTML file read through `folder_read`) render as markup. Test: a Hybrid screen test that a reply containing HTML and CBS-looking text renders as literal text. The guard must fail against a stub that renders `{@html}` (MC-239: jsdom; prove an identity renderer makes it fail).
- No persisted format, migration, dirty-tracking or `.bin` change: Hybrid conversations already persist through the shared store (MC-7200 series) and are left out of `.bin` (MC-685, MC-7889). Undo entries are keyed by folder, not by mode (MC-8009(3), (10)).

**Tests.**
1. `advertisedFor.test.ts`: invert "F31 a hybrid run is never offered a folder tool" into a `test.each(['utility', 'hybrid'])` over the existing F31 offer and other-workspace cases.
2. `utilityFolderRun.svelte.test.ts`: invert M-E4h: a Hybrid run with a bound folder calls `check_root` once, sets `toolLoop.folder`, offers the seven folder tools; a missing folder gives the same one toast as Utility (M53 run for `hybrid`).
3. One gate test that a Hybrid folder write produces the same `ToolApprovalFolderCard` (only once or deny) and an Undo entry, reusing the T6-4 fixtures with `mode: 'hybrid'`.
4. Screen guard (S3 contract) as above.
5. Undo audit: undoing a Hybrid write records `mode: 'hybrid'`, a Utility write `'utility'` (S9; fails on the pre-fix base).
Regression reproducers: tests 1, 2 and 5 fail on the pre-fix base (they assert offers that the base withholds). Tests 3 and 4 are compatibility guards.

**Device and PC rows.** Windows PC only (folders are desktop-first, MC-8009(11)); synthetic folder and data (live-checks checklist). Rows: H1 a Hybrid conversation with a persona preset and a bound folder reads a file and the reply shows it as plain text; H2 a Hybrid `folder_write` shows the diff card with "Undo available", Allow once writes, the run's Undo panel restores the file; H3 Deny writes nothing; H4 a secret-floor file (`.env`) is refused with the shared refusal text. No Android rows (no folder on Android). macOS and Linux are covered by the CI unit rows (MC-8009(11)).

**Order.** No file dependency on #1267 (T4 workspace record) is known: #1267 is still OPEN, but its stages S1 to S5 are merged (last code merge #1334, then the Note 9 rows record #1350) and the folder binding already lives in the workspace config that Utility uses. What #1267 still owes was not traced here; lane A confirms it touches none of the build's files before staging both at once. It can run now, in parallel with other tickets. It must not run in the same window as a ticket that edits `utilityConversation.svelte.ts` (single writer of that file).

**Roadmap.** `Agents/Roadmap-0.1.0.md` puts the whole Utility and Hybrid epic in 0.1.1 ("everything is in"). Per MC-11883, #1919 gets `release:0.1.1`.

## 5. Recommendation

Do it for 0.1.1, as one small Tier 2 PR with an `opus-reviewer` Gate 2 and the four PC rows. Lane A closes MC-8009(9) through MC-11880 when it folds this block.

## 6. Leftovers

- MC-11881 leaves the door open for sanitized Markdown in Utility and Hybrid replies. No ticket is opened now; if one is, it carries the MC-239 sanitizer evidence rule and the S3 guard test from section 4 changes with it.
- Lane A: add `release:0.1.1` to #1919 when staging; the sizing PR only refers to #1919.
