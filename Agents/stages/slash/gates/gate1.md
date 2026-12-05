[REJECT]

# Gate 1 (plan review), #1386 slash command engine, plan v2, opus-reviewer, 2026-12-05

## Summary

The plan holds up on most load-bearing premises I checked in source. Store2's config root carries unknown keys and `setDatabase` drops only `account`. The `.bin` delete and import overlay pattern exists as described. The settings-only `.rtb` allowlist excludes unknown keys. `isChatOnScreen` is installed by App. `alertConfirm` renders plain text and takes a signal. `createNewChat` unshifts, and `keepChatPageOf` exists with precedent.

Five SUBSTANTIVE findings block the plan. Each needs a bounded plan edit, and none reopens a ruling:
- F1: the `.bin` leave-out covers only the sheet. The per-kind prompt chain, which the old settings page's export actually uses, would leave the commands out silently (MC-223/774).
- F2: MC-350 coverage is incomplete. It misses a non-array container, has no mutant for keeping unreadable records, and leaves rename of an unreadable record unbounded.
- F3: the plan does not test `noteWrite` for new writing commands. Its own `/setinput` statements contradict each other (§3, I2, T1.5).
- F4: `keepChatPageOf` runs only when the owner is selected, so an unselected owner's `chatPage` drifts after `/new`.
- F5: the follow-up drain calls `reroll` and `sendContinue` from inside an `$effect` without `untrack` or a deferral.

Snapshot checked: worktree `C:\Projects\RisuAI\.claude\worktrees\slash-plan`, HEAD 2c4aa3001, `git status --short` clean. Everything here is source reading. I executed nothing beyond reads and greps, so no test or mutant was run.

## Findings

### F1 SUBSTANTIVE, blocks-merge (silent export omission, MC-223/MC-774). Plan §7 Storage, S5 files, T5.7, M19
§7 adds `delete plain.slashCommands` and a `binLeaveOut.ts` kind `{ kind: 'slashCommands', count, names }` "in the leave-out sheet before export starts". `confirmForkOnlyLeaveOut` (`src/ts/drive/backuplocal.ts:1209-1249`) has two consent paths:
- the sheet summary, used only when `options.askLeaveOut` is set;
- the per-kind prompt chain `perKind` (`:1219-1231`, thirteen `confirmOmit*` calls), used when `askLeaveOut` is undefined or the sheet goes unanswered (`:1233-1235`, `:1249`).

`src/lib/Setting/Pages/UserSettings.svelte:17,33` calls `SaveLocalBackup()` and `SavePartialLocalBackup()` with no options. Only `DataBackupRow.svelte:22` passes `askLeaveOut`.

So a coder who follows §7 and the S5 file list gets a `.bin` that drops the custom commands with no warning on the old settings page's export path. That is the brief's "custom commands silently exported/lost" class, with the warning missing.

Required plan edits:
- Name a `confirmOmitSlashCommands` step in the `perKind` chain, plus its en key and the 7 locales.
- Extend T5.7, or add a sibling test, so that both paths name the omission before the writer opens: the summary path with `askLeaveOut`, and the per-kind path with no options and with an unanswered sheet.
- Add a mutant "per-kind step missing" that T5.7 must kill.
- In the entry, count unreadable records as well. `utilityConversations` carries an `unreadable` count at `binLeaveOut.ts:33` as precedent.

### F2 SUBSTANTIVE, blocks-merge (MC-350 data kept, never overwritten). Plan §7 Validation, I11, T5.9, Mutants
- The container shape is unspecified. §7 covers unreadable records, but not a `slashCommands` value that is not an array. That could be a later build's shape, or a value carried in through an older build or a `.rtb`.
  - The `utilityLibrary` precedent keeps a non-array container verbatim: `importTree.ts:100-104` "a container that is not an array ... included", and `:306-309`.
  - The plan must state that the lookup (`findCommand` reaching customs), autocomplete, help tail, `.bin` leave-out counting and editor all treat a non-array as no active customs.
  - Each must never throw, because a throw in the custom lookup would turn every unknown `/x` line, which must stay `false` and fall through to a normal send, into an exception.
  - The editor must show the container as unreadable and never write `[]` over it.
- T5.9 is classed "diagnostic (no base seam)", and no mutant targets I11. A new invariant without a pre-change seam still needs a guard plus killing mutants. Required at minimum:
  - "editor Save writes only readable records", which T5.9 must kill;
  - "lookup iterates a non-array container", which a T5.9 sibling must kill;
  - "import overlay narrows the page value to readable records", which T5.8 must kill.
- R20 lets unreadable rows offer "delete or rename". The plan must bound rename on an unreadable record (for example `v` > 1) so that it changes only `name` and keeps every other key and `v` verbatim. Otherwise this build would rewrite a later build's record in a shape it cannot read. If that cannot be guaranteed, the plan should say rename applies to shadowed rows only and ask the maintainer to amend R20.

### F3 SUBSTANTIVE, fix-in-this-PR (the brief's `noteWrite` gap scenario). Plan §3, S1, I2, T1.5, Mutants
- The plan contradicts itself:
  - §3 says `WRITING_COMMANDS` "derives from `writes` and equals today's 10 names";
  - I2 says "`WRITING_COMMANDS` for the 20 unchanged";
  - S1 makes `/setinput` (one of the 20) `writes: true`;
  - T1.5 is a "guard (passes before/after)" over "each of 20". It cannot pass after S1 if it pins today's set, because `command.ts:64-66` excludes `setinput` and the comment at `:61-63` lists it as non-writing.
- No required test or mutant covers `noteWrite` for the new writing commands. The composer consumes the draft only when `commandProcessed !== false || record.wrote` (`composerActions.svelte.ts:380`). Failure scenario: `/new | /foo` (an unknown name returns `false`, `command.ts:375`). If `/new` does not call `noteWrite` before its first await, the typed line `/new | /foo` is sent as a chat message into the origin chat and generates, after a new chat was already created. The same holds for `/chat`, `/persona`, `/preset`, `/model`, `/memory rebuild`, `/setinput` and custom expansions, including R22's text-as-`/multisend` path.

Required plan edits:
- Fix §3, I2 and T1.5 to "today's 10 plus `setinput`".
- Add a reproducer per new writing command, `/<cmd> ... | /foo`: the draft is consumed and nothing is sent. On the S(n-1) base it fails because the line is sent as a message.
- Add a mutant "`writes: false` on `/new`" (or on the registry entry under test) that the reproducer must kill.

### F4 SUBSTANTIVE, fix-in-this-PR. Plan §4a `/new`, T3.10, M25
§4a calls `keepChatPageOf(owner, shownChatBefore)` "when the owner is selected". `createNewChat` unshifts onto any owner (`characters.ts:86-110`), so an owner that is not selected keeps its index and its `chatPage` now names a different chat. Next time that character opens, the wrong chat opens.

This can happen:
- in a composer line after the user picks another character mid-line;
- in a trigger line whose ask was memoised yes earlier in the same run, after which the on-screen check is skipped (§6 order: denied set, then memo, then on-screen).

`keepChatPageOf` is documented "Works for any owner" (`chatShell/chatOpen.ts:60-72`). Its callers already apply it to unselected owners (`characters.ts:1785-1787`, `chatOrder.ts:231-235`).

Required plan edits:
- Call it for every owner.
- Read the open chat as `owner.chats[owner.chatPage]` synchronously, immediately before the unshift. A chat captured at line start could yank a user who moved chats mid-line.
- Add a T3.10 case for an unselected owner, killed by a mutant "selected-only".

### F5 SUBSTANTIVE, fix-in-this-PR (Svelte tracking). Plan §5 follow-ups, `commandFollowUps.svelte.ts`, T3.3, T3.16
§5 has "One `$effect.root` drains a slot when `isComposerBusyIn(key)` ... is false: ... call `reroll(source)`/`sendContinue(source)`". Called synchronously inside the effect, these run `enterTree`/`sendMain`, which read `DBState.db.characters`, selection and draft records. They also write the reactive `composerWindows` SvelteSet before their first await: `openComposerWindow`, `generationOwnership.svelte.ts:41-45`, reached from `regenerate`, `composerActions.svelte.ts:773`.

Consequences:
- The drain effect subscribes to whole chat trees and re-runs on every message write.
- It writes a source it reads, which risks re-entry and depth errors.
- It breaks the project rule that actions which open chats never run inside an effect (`chatOpen.ts:8-13`).

Required plan edits:
- The effect reads only the slot map and `isComposerBusyIn`.
- It removes the slot, then runs the action outside tracking: `untrack` plus `queueMicrotask`, or a non-effect wake such as the `rerunDeferredApply` hook that `index.svelte.ts:514` already calls after unit release.
- The slot map must be reactive, so a post made while nothing is busy drains.
- Add a T3.3 assertion that one drain runs exactly once while the chat receives further writes, killed by a mutant "action called inside the tracked body".

### E1 EDITORIAL, fix-in-this-PR. Status line, §4a, §7 Expansion, Open items
R21..R25 settle N1..N5, but the plan still reads "STATUS: PLAN READY, OPEN PRODUCT QUESTIONS", "On a failed line: N1" and "Elsewhere (multi-segment, trigger): N2". Fold the rulings in.

For R22, also state the mechanism:
- the `/multisend` generation gate, using `line.ownsWindow` and `line.hint`;
- `noteWrite` (see F3);
- the trigger ask;
- no `refuseGeneration` inside a line, which is the same as `/multisend` today.

Also define "fails" for R21. It should mean an R13 failure or any `false` from the line, so that `/new | /foo` (a `false` from one of the 20 or an unknown name) also skips the switch.

### E2 EDITORIAL, fix-in-this-PR. §4 Keys
`DefaultChatScreen.svelte:695-709` has no `enter` controller, so "after `enter.observeKey`" applies to ShellComposer only (`ShellComposer.svelte:178-190`). "else falls through to send" should read "else falls through to the composer's existing Enter handling". On touch/soft keyboards ShellComposer's `enter.shouldSend` turns plain Enter into a newline, and in DefaultChatScreen with `sendWithEnter` off plain Enter is a newline. D1/D2 and T2.2 should assert the existing behaviour, not "sends".

### E3 EDITORIAL, known-limitation or fix-in-this-PR. §6 ask text
`alertConfirm` renders `msg` as plain text (`AlertComp.svelte:555`, `displayAlertText`), so there is no markup injection. The resolved line and the source name are still author-controlled, though. Newlines or a long prefix can push the real command out of view.

Recommendations:
- Show the line in a separate detail field, truncated with an ellipsis and newlines made visible.
- Because R12 memoises a yes per trigger per run, have the ask text say that it also covers further commands this trigger runs now. One yes otherwise silently covers other lines, for example a v2 loop issuing `/new` per effect, where each effect builds a fresh `commandContext` with `line.subject` = origin, so R14's empty-chat reuse does not cap it.

### E4 EDITORIAL, known-limitation. Risks R-h
Without a REQ token (R9), an older fork build also drops the page's `slashCommands` when it imports a `.bin`. Its `applyImportOverlay` (`importTree.ts:280-347`) does not know the key, so the imported root replaces the config, and the next save persists the loss. Record this beside R-h as an accepted consequence of R9. It is a downgrade path, and MC-350 binds only later builds.

### E5 EDITORIAL, fix-in-this-PR. §4 suggest segment rule
"one after an unquoted `|`" should mirror the splitter: a run of 1 or 2 unquoted pipes splits, and 3 or more stay in the text (`command.ts:78-91`). Otherwise the list opens inside a `/multisend a ||| /b` segment that the engine never treats as a command. Reuse the splitter, or give T2.7 a `|||` case.

### E6 EDITORIAL, fix-in-this-PR. §7, §8
State that `slashCommands` is not added to the plugin `allowedDbKeys` (`plugins/plugins.svelte.ts:421`, used at `:643,985,995,1021`). That list is what keeps plugin-authored customs out, and §8's "custom expansions come only from the user's settings" depends on it.

Also specify duplicate stored names, for example via a hand-edited `.rtb`. Recommend: the first readable record wins, and later duplicates are inactive with a badge.

### E7 EDITORIAL, known-limitation. §5 follow-ups, R-d
`isComposerBusyIn` (`composerActions.svelte.ts:172-174`) misses two holds: `activeUnits` held by a recovered apply, and a native reply the page no longer holds (`sendAdmission.ts:36-47`, both read non-reactively per `activeUnits.ts:10-11`). The drain can fire while `reroll` would refuse, and the follow-up is then spent. Either re-check `starterRefusalIn` at drain time and drop with the R17 notice, or list it as a limitation.

### E8 EDITORIAL, known-limitation. S1 `/setinput` trigger path
A trigger `/setinput x` that runs while a composer send for the same origin is in flight writes into the emptied record. On a `refused` outcome, `putBack` then prefixes the taken text onto it (`composerDrafts.svelte.ts:163-169`), giving `typedx`. This is rare. Note it, or have the trigger write skip an origin whose composer is locked.

### E9 EDITORIAL, advisory. §7 caps
The caps (100 commands × 2000 chars, Korean UTF-8 up to about 600 KB) sit in the config root, which "every pass encodes" (`characterSaveMarks.ts:47`). The cost is soft (see the perf-bars memory note), but S5 should measure one save pass at the cap on the Note 9, or lower the caps.

### E10 EDITORIAL, fix-in-this-PR. Mutants
Add three mutants:
- "auto-deny stored in the page denial set" (R25), which T3.14 must kill;
- "memo not shared into nested runs", which T3.15 must kill;
- "ask resolved after the command's first write", which T3.6 must kill.

The denial key `${kind}:${sourceId}:${triggerIndex}` moves when triggers are reordered or edited mid-session, which is acceptable for page lifetime. Say so in §6.

## Rebuttals from the previous round
None. This is the first Gate 1 round on plan v2.

## Required-tests audit
- Classes are mostly correct: reproducers name an S(n-1) base failure, guards are marked as passing before and after, and fixtures use real `splitDatabase`, exporters and `installChatOnScreen`.
- Exceptions: T1.5 (F3), T5.9 (F2) and T5.7 (F1, covers one consent path only).
- Real runtimes: D1 (PC Tauri), D2/D3/D5 (Note 9) and D4 (PC, plain-fetch mock) cover IME, viewport and backgrounding. T3.14 drives `document.visibilityState`, which is a mock and not proof of WebView background behaviour; D3's background row is the real check.
- The MC-350 "older build keeps the field" scenario is adequately carried by T5.6 as a guard run on the pre-S5 base. That base is the older-build code, and `configFields` (`split.ts:62-73`) and `copyInto` (`assemble.ts:126,353`) carry unknown keys.

## Evidence (all source reading at 2c4aa3001; nothing executed)
- Store2: `codec/split.ts:62-73` (`configFields`: every non-partitioned key, unknown included), `:103-129` (skipping variant keeps the saved value); `codec/bodies.ts:14-15` (partitioned list); `codec/assemble.ts:353` (config root copied whole).
- Database load: `storage/database.svelte.ts:70-74` (drops only `account`), `:774,798-801` (installs the same object).
- Save scheduling: `storage/characterSaveMarks.ts:47-56` (unknown top-level key lives in the root block, encoded every pass), `:160-164` (`setting` mark); `storage/dbWriteHook.ts:9-27` (every proxied write marks). So editor writes schedule saves with no new dirty-tracking code.
- `.bin`: `drive/backuplocal.ts:295-342` (delete pattern), `:1209-1249` (two consent paths), `binLeaveOut.ts:13-35,66-114`; callers `lib/Setting/Pages/UserSettings.svelte:17,33` (no options) and `SettingsShell/data/DataBackupRow.svelte:20-22` (sheet).
- Import overlay: `store2/legacy/importTree.ts:100-106,280-347`.
- Settings-only `.rtb`: `drive/rtb/settingsFields.ts:184-223` (allowlist; unknown excluded).
- Plugins: `plugins/plugins.svelte.ts:421` (`allowedDbKeys`).
- Engine: `process/command.ts:22-66,68-109,112-127,172-175,273-315,345-375,379-401`.
- Composer: `process/composerActions.svelte.ts:172-174,257-395,749-802`; `composerDrafts.svelte.ts:123-169`.
- Admission and ownership: `process/sendAdmission.ts:36-59`; `activeUnits.ts:3-21`; `generationOwnership.svelte.ts:26-55`; `chatOrigin.ts:1071-1076,1149-1151,1174-1177`; `index.svelte.ts:416-428,476-516` (unit released before registration, then `rerunDeferredApply`).
- On screen: `process/chatOnScreen.svelte.ts:9-66`; `App.svelte:48,61` (installed).
- Alerts: `alert.ts:388-393` (toast deduplicated, not in the store), `:443-450` (`alertConfirm` via `askPrompt` with signal); `lib/Others/AlertComp.svelte:555` (ask message as text).
- Triggers: `process/triggers.ts:1128-1137,1202-1219,1549-1556`.
- New chat: `characters.ts:86-110`; `chatShell/chatOpen.ts:5-72`; `ShellSidebar.svelte:434-452`; `characters.ts:1781-1787`; `chatShell/chatOrder.ts:231-235`.
- ChroMemory key `${chaId}:${chatId}`: `lib/Others/ChroMemoryModal.svelte:19`; `shadow.ts:764-775`.
- Key handlers: `lib/ChatShell/ShellComposer.svelte:178-190`; `lib/ChatScreens/DefaultChatScreen.svelte:695-709`.

## Simpler path (advisory, MC-777)
- Persistence: none simpler found. Config-root carriage plus the existing delete/overlay/allowlist trio is already the minimal mechanism. A separate unit would add codec surface.
- Follow-ups (F5): a non-effect wake removes the tracking failure class entirely. The composer's `finally` after window close and the existing post-release hook (`rerunDeferredApply` call site in `sendChat`'s innermost `finally`) would call a `drainFollowUp(key)`. This is simpler than a reactive drain and deterministic in tests.
- Line state (R14) is inherent to the ruling. No simpler mechanism keeps the subject switch.

## Open items
- None for the maintainer. F2's rename bound may need an R20 amendment only if the designer cannot keep unreadable records verbatim on rename.

## Artifacts
- This file only. No repository writes and no scratch probes.
