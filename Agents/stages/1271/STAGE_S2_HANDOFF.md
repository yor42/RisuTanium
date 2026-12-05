# #1271 stage handoff: S2 flip, entries, screen, editor, copy

## Completed

- PR on branch `claude/1271-s2` (Refs #1271), base origin/main ed4e59d11 (S0 #1361, S1 #1375 merge 6eec4ec2f). Plan: `Agents/stages/1271/PLAN.md` S2 section, U1-U17, M30-M50.
- `conversationModel.ts`: `RUNNABLE_MODES = ['utility', 'hybrid']` (MC-7206). Permanent once a release-signed build saves a Hybrid chat (MC-350). The comment ties it to `UtilityMode`.
- `utilityConversation.svelte.ts`: E3 guard. `enterUtilityMode` resolves false while a send is `preparing`, after the non-runnable and same-mode checks and before any New.
- New `src/lib/Utility/hybridEntry.ts`: `hybridEntryVisible` (Hybrid toggle AND Utility available) and `openHybridEntry` (engine and alert loaded on the tap with dynamic `import()`, because a static import makes the Home menu and plus-sheet suites load the engine under their partial mocks; no chunk is split).
- Entries:
  - `homeSwitcher.ts`: a `navigable` entry kind.
  - `HomeModeSwitcher.svelte`: Hybrid `min-h-11` button outside the radio group while Utility is available, held otherwise.
  - `MainMenu.svelte`: `hybrid-card` row after Utility, reusing the Utility row parts.
  - `PlusSheet.svelte`: Hybrid item after Utility; success clears the character.
- `UtilityScreen.svelte`: title, mode switch (locked with `mode.locked`), plain notes for no workspace and no persona, the no-presets empty state with "Create a persona preset" (editor `startNew`), Hybrid Markdown heading.
- `TaskPresetEditor.svelte`: persona textarea with help and a live count. The key is never added on open. A non-string persona shows a note and is never written.
- `workspaceConfig.ts` + `WorkspacePicker.svelte`: MC-7889b keep rule.
- `usageView.ts`: label 'hybrid' -> purposeHybrid.
- `ConversationHistory.svelte`: Hybrid badge.
- en.ts: the copy list, with `personaCount` given proper plural branches (ui-copy rule). The 7 locales are by the translator.
- Tests:
  - New: `hybridFlip.svelte.test.ts` (U1, F4, R2, U15), `UtilityScreen.hybrid`, `TaskPresetEditor.persona`, `hybridEntry`, `MainMenu.hybrid`, `src/lang/hybridCopy`.
  - Extended: ConversationHistory (U4), WorkspacePicker and workspaceConfig (U16), HomeModeSwitcher, homeSwitcher and PlusSheet (U10, U12), usageView (U17).
  - Re-pointed 'hybrid'-as-unrunnable pins to 'x-future'.
  - `hybridSend` no longer writes `RUNNABLE_MODES` (flip review F1).
  - Copy pins: dataLeaveOutSheet T8b, binExportConversations.

## U3 (older-build evidence, run before the re-point)

On ed4e59d11 (S1 merge 6eec4ec2f plus an unrelated workspacePolicy change), the pre-flip unknown-mode tests ran green: conversationPipeline, ConversationHistory, UtilityScreen.conversations and hybridSend, 4 files, 102 tests. The flip reviewer re-ran them independently with the same result.

## SA4 (#1268 Interfaces)

`listWorkspaceServerTools` / `endRunServerClients` are not on origin/main (#1268 S1 in flight), so S2 cannot call them. Hybrid shares `runSend` with Utility, so the Utility call #1268 adds covers Hybrid with a workspace (R7). GAP: the SA4 acceptance row "a Hybrid run lists, gates and closes `wsmcp:` clients as Utility does" is owed by whichever of #1268 S1 and #1271 lands second, and here that is #1268. Its test should add a Hybrid leg.

## Decisions

- No maintainer decision was needed. MC block 8090..8099 is unused, so there is no `Agents/mc/1271-s2.md`.
- Orchestrator: the E3 guard sits in the one door (`enterUtilityMode`) rather than in `openHybridEntry`, so every entry inherits it.
- Orchestrator: U11 follows the engine. A saved idle conversation gets New without an ask (`needsDiscardAsk`: live run or unsaved non-empty only; PLAN.md "saved conversations stay in History").

## Gate record

- Flip review before implementation (fresh opus-reviewer, save-format): [REJECT] on F1 (hybridSend masked the flip by rewriting `RUNNABLE_MODES`). F1, F2, F4 and R2 were accepted into the plan; F3 was accepted as a known limitation. The reviewer stated the amendment could be accepted by inspection, and Gate 2 re-checked F1 in the diff.
- Gate 2 round 1 (fresh opus-reviewer, save-format): [REJECT] on F1 only (Home tile and plus-sheet taps, the plus-sheet success-only character clear and clearing a persona were untested; reviewer mutants RM2, RM7, RM10, RM11 survived). Contract (a)-(d) held by executed mutants RM30, RM46, RE3; no application-code defect. Remediated in tests (RM1, RM2, RM3, RM7, RM10, RM11 killed), plus F2 comment wording and F5 (the disabled mode radios point at the visible locked note). F3 test titles corrected.
- Gate 2 round 2 (fresh Sonnet adversarial-reviewer, remediation re-check): [APPROVE]; RM1, RM2, RM3, RM7, RM10, RM11 re-run and killed; 279 files, 3376 tests green; one editorial (tap tests stub openHybridEntry; its real path is covered by hybridEntry and MainMenu.hybrid tests).
- Mutants: M30-M50 run in a scratch copy, 28 killed; M41a and M50b survived and were closed by new legs (killed); M43a is equivalent (a declined ask leaves the conversation locked, so the setter refuses), M43c kills the intended variant.

## Known limitations (PR body)

- F2: an entry tapped while the New ask is already open, followed by a send, can leave the send 'stale'. This is pre-existing for the New button and History open, and no data is lost.
- F3: a saved zero-turn record leaves the switch unlocked. It is practically unreachable, and the record mode is never rewritten.
- Fetch-log readers see Hybrid bodies (PLAN Risks, opus F4 of Gate 1).
- R2 cannot be red on ed4e59d11 itself: 'hybrid' is not runnable there, so the E3 path is latent. It is shown red on a flip-without-guard mutant.

## Device rows owed (Note 9, 360 px, synthetic data; written from the actual diff, MC-2713)

- D1 Home: the Hybrid row (`hybrid-card`) shows under Utility. With two or more modes shown, the Hybrid button (`home-mode-hybrid`) sits outside the radio group. Either opens the Utility screen titled Hybrid. The Utility tile stays inert.
- D2 Settings > Modes with hiding on and Hybrid unchecked: the Hybrid row, button and plus item are gone and the Utility entries remain. History still lists a saved Hybrid conversation with the Hybrid badge, and Resume works. The .bin export sheet reads "task presets (including Hybrid personas)".
- D3 Task preset editor at 360 px: the persona textarea after Instructions, the count updating for Korean and Latin input, the help visible, and the value surviving an app restart. TalkBack reads the label.
- D4 Hybrid without a workspace streams a reply and shows the no-workspace note and the Hybrid badge in History. It survives a restart and Resume continues it. Settings usage shows a "Hybrid" row.
- D5 Persona-less preset: the note shows and send works. Switching to a persona preset mid-chat changes the next reply's voice. In a new empty Hybrid chat with a persona preset, picking a workspace that remembers another preset keeps the persona preset.
- D6 After a turn the switch is disabled with "Start New to switch". New keeps Hybrid. With no presets, the create button opens the editor on one new preset, and nothing is created before the tap.
- D7 Plus sheet Hybrid from a role-play chat opens Hybrid. During a streaming Utility reply it asks first, and No leaves the run untouched.
- D8 Update in place over a main build with presets and saved Utility conversations: everything is intact and still Utility (MC-350).
- D9 Gemini preset + a synthetic V3 test plugin whose body interceptor logs calls: no call during a streamed Hybrid reply, and a call in a role-play chat.

## Korean wording (maintainer reviews after merge)

Session review: the Korean is acceptable and keeps the terms. One optional alternative is proposed and not applied: `utility.hybridNoWorkspace` "워크스페이스가 없으면 하이브리드에서 파일 도구를 쓸 수 없습니다."

## Next stage

None planned in PLAN.md after S2. Leftovers: PLAN.md "Leftovers" (picked-scope reader, Iris revisit, ChroMemory on need, fetch-log exemption, per-mode remembered preset) and the SA4 row above.

## Unresolved

- Device rows D1-D9 owed (lane A schedules).
