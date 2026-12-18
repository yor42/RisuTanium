PASS WITH CORRECTIONS (one optional editorial)

# Gate 2: #2268 B1c design (doc-verifier)

Scope: worktree C:/Projects/RisuAI/.claude/worktrees/b1cdesign, base 62f014a5b. Read-only. Execution: the index check, git status, grep and sed. The rest is source reading. No LSP.

## DOCUMENTS
Agents/mc/b1cdesign.md, Agents/stages/2268/{SIZING,GRILL,PLAN,GATE1-r1,GATE1-r2,GATE1-r3,STAGE_HANDOFF}.md. All 8 files are CRLF throughout, with no mixed endings, matching the neighbour Agents/mc/b1design.md.

## CLAIMS CHECKED: 24 checked, 23 VERIFIED, 1 STALE CITATION (editorial)

### 1. MC file (VERIFIED)
- Headings are all `### MC-NNN — title, date`. There are 10, MC-13360..13369, contiguous.
- Grep of Agents/ finds MC-1336x only in the b1cdesign, 2268 stage files and this MC file. No duplicate heading elsewhere.
- `update-decision-index.ps1 -Check` exited 0. It lists all 10 as pending from Agents/mc/b1cdesign.md.
- MC-13360 is the only entry tagged "(not the recommended option)", with "Answer: Wait for F6". All the others are tagged recommended and their answers match their recommended options. MC-13369 carries two questions, each with the recommended option. Asked/answer text is consistent in every entry.

### 2. Source claims at 62f014a5b (all VERIFIED unless noted)
- createAssistant, setDefaultAssistant and deleteAssistant have zero non-test callers. The non-test hits are the definitions (assistantStore.ts:53, :141; assistantLifecycle.ts:99) and two comments (folderGrants.ts:376, assistantLifecycle.ts:24).
- UtilityScreen.svelte:349-357 header is the Back button, an h1 and AllowanceChip only.
- SettingsShellPage.svelte mounts StartupResumeSwitch (import :27, use :148). Note that SIZING and PLAN name only the file, and it is at src/lib/SettingsShell/.
- assistantLifecycle.ts:5 imports `../utilityConversation.svelte`.
- PatternWarning props at :8-19 and `severity: 'confirm' | 'danger'` with cancel/secondary/primary at patternWarning.ts:36. The danger arm delay is at PatternWarning.svelte:40-60 and `data-part-critical` at :91.
- backHandlers.ts:83 iterates `entries.slice().reverse()` (newest first). `registerBackHandler` is at :153.
- ModeVisibilityConfirm.svelte:9-13 holds the placement comment. Its backCloseHandler is at :37-41.
- 7 non-English locales exist: cn, de, es, ja, ko, vi, zh-Hant. localeParity.test.ts:72 is `describe('guard: every locale mirrors...`. The path is src/lang/localeParity.test.ts.
- Further citations spot-checked as correct, about 28: UtilityScreen:119-130; PatternDialog:45-48 and :89-95; StartupResumeSwitch:30-43; hotkey.ts:53-64 and :357-377; settingsNavigation.ts:86-101; assistantModel.ts:11, :74, :90-92 and :100-117; assistantStore.ts:15; alertPrompts.ts:331-333; McpServerSheet:38-44 and :67-69; NumberInput:20 and :25; SegmentedControl:17 and :62; ConversationHistory:9-10; conversationStore.ts:85; stores.svelte.ts:41, :43 and :126; en.ts:6231 and :6270; THEMING.md:62; vite.config.ts:24. Also Svelte 5.57.3 branches.js `ensure` creating the branch before commit, and batch.js:426-431 running commit callbacks before effects. Chats.bodyReload.svelte.test.ts:4-5 describes the new-before-old mount order. B1a PLAN:90 (ask seam), :348 (T-B11) and "no B1 writer writes recallCount" (:89) all hold. The charter v1.2 file exists only in the main checkout (untracked) and its quoted section 3 and 5 text matches.
- **STALE CITATION (editorial, optional):** PLAN B1c-2 item 8 cites `ConversationHistory.svelte:46-49` for the filter reset. The `$effect.pre` is at :47-50. The `:44-49` citation for the rows slice is fine. It is one line off and has no effect on the design.

### 3. PLAN consistency (VERIFIED)
- Every ruling is reflected, none contradicted:
  - 13360: blocked on F6, host-agnostic slot table, O4.
  - 13361: the two writers (T-3a, B1c-3). B1a's "no B1 writer writes recallCount" is respected as the only change.
  - 13362: U7 and the out-of-scope list. The excluded list has "Use again" only. No reason display or "forget this" appears except as exclusions.
  - 13363: AS-15, DV rows, Android-first.
  - 13364: U9, B1c-2 item 5, M15-M17.
  - 13365: AS-7 and AS-5b, M18-M19.
  - 13366: B1c-2 item 3 drafts, AS-10.
  - 13367: capHit and the cap texts, no meter.
  - 13368: search plus 3 filters, no author filter.
  - 13369: requestInclude, one profile section, no second copy.
- The B1a/B1b contract is consumed, and only setRecallCount and changeLegacyChoice are added to memoryStore.ts. This matches MC-13361 and the O2 confirm-at-merge items.
- Stage table: PLAN section 7 and STAGE_HANDOFF agree on LOC (330-480/500-700, 390-570/550-800, 170-270/330-480), Gate 2 routes, dependencies and serialization. STAGE_HANDOFF gives a shorter Gate 2 wording for B1c-2 (it drops "ui-copy review questions"), but it is not contradictory.
- Gate 1 record: r1 [REJECT] (S1-S5, E1-E7), r2 [REJECT] (N1, N2, E-a to E-c, "second consecutive substantive reject"), r3 [EDITORIAL] (F1, F2) match the files' first lines and summaries. PLAN revision 4 contains F1 (`onMount`/`$effect` registration, T-1b `{#key}` case, M59; item 2) and F2 (ordered rows with the first match winning, unreadable row naming `null`, T-3a case, M60). The header says "revision 4 (final)". The three-reject escalation was not triggered, because r3 is editorial.

### 4. Hygiene (VERIFIED)
`git status --short` in the worktree shows only `?? Agents/mc/b1cdesign.md` and `?? Agents/stages/2268/`. There is no app code, no Maintainer-Context.md change and no tracked-file modification. No secret patterns (key.txt, keystore, private key) in the new files.

## Required corrections
None.

## Optional notes
- Fix the ConversationHistory citation (:47-50).
- The brief mentioned GATE2.md in STAGE_HANDOFF ("see GATE2.md"). It is a pointer to this record and is not committed in the worktree, so the session should copy it in.

## OMISSIONS
Not independently re-derived: LOC estimates, mutant adequacy and B1a/B1b behaviour (B1a is not merged, so B1a symbols are contract only, as PLAN states). The two F6 follow-ups are unfiled, as PLAN O1 says.
