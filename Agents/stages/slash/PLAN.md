STATUS: PLAN READY

# #1386 slash command engine: Tier 2 plan v4 (designer, 2026-12-05)

Supersedes `plan-v3.md`. Answers Gate 1 round 2 (N1 SUBSTANTIVE; N2..N7 EDITORIAL) and folds in R30 and R31. Round 2 accepted F1..F5, E1..E10, PB1..PB5 and OP1..OP10 in substance; their mechanisms are unchanged except where an N finding touches them. Decision-critical source re-read in worktree `slash-plan` (HEAD 2c4aa3001); drift checked on origin/main e0f89959b (see Premises). Nothing executed: every test is DESIGNED, NOT DEMONSTRATED.

## Summary
- Six PRs in order: S1 registry, grammar, #1376 → S2 chat autocomplete → S4 Utility → S3a failure rule and non-switching shortcuts → S3b line state, `/new`, `/chat`, trigger asks → S5 customs (critical contract).
- **New (N1, N3; the reviewer's Simpler path):** one run-shared object (`RunShared`), created by whichever entry starts a run without one and carried by reference through every nested line and run. It holds the ask memo, the run denial, the run's ask origin, posted follow-ups and (S5) the expansion budget. Every ask tests `shared.origin`, the chat the outermost run fired in, never `line.subject` or a nested run's own origin.
- R31: a `/new` yes is never stored, so every trigger-run `/new` asks.
- Corrections: F5 wake rationale and T3a.9 kills (N2); `EXCLUDED_BY_NAME` entry (N4); premises refreshed (N5); `src/lib` `chatPage` survey is an S3b entry condition (N6); trigger follow-ups drain when the outermost run returns, `description` read only when a string (N7).
- No open product questions; low-stakes readings in Risks R-m, R-n.

## Requirements and scope
In scope: R1..R31.
- Chat surface: the existing 20, #1376 fixes, `/memory`, `/memory rebuild`, `/reroll`, `/continue`, `/new`, `/chat`, `/persona`, `/preset`, `/model`, customs, `/trigger <name>` completion.
- Utility surface only (R11): `/compact`, `/skill <name> [text]`, `/?`.
- Autocomplete in DefaultChatScreen, ShellComposer and the Utility composer, by surface (R1).

Out of scope (follow-ups): per-character/module customs (R3); "always allow" for asks; `/setinput` for the translate field; `console.log` in `processMultiCommand`; the pre-existing unknown-`/x` `refuseGeneration` gap; names containing `"`; a survey of real upstream trigger strings; custom aliases (OP4); Utility customs (`surfaces` reserved).

## Mechanism reconsideration (second consecutive substantive reject)
- **Pattern.** Round 1's five defects sat in five subsystems (export, MC-350 records, `noteWrite`, `chatPage`, wake). Round 2's N1 and its companion N3 share one structural seam: the engine carries run state partly by value (`recursiveCount` is copied into each nested `runTrigger`) and partly implicitly (the line's `subject`), and v3 hung ask state on both. The on-screen test read the moving `line.subject`; the memo was carried "like `recursion`", i.e. copied.
- **Fix.** All new cross-line and cross-run state lives on one object passed by reference, the way `signal` and `ownsWindow` already travel (comment above `RunTriggerArg`). Line state keeps only per-line fields (`subject`, `hint`, `ownsWindow`, `failedAt`, `ran`, `switchTo`).
- **No bounded rewrite (MC-697).** The dispatcher, the parser for the 20 and the trigger runner stay. I1 requires byte-identical upstream results, which a rewrite of `processCommand` or `runTrigger` would put at risk for no gain; the reviewer judged the remaining mechanisms (release listener plus microtask; config-root carriage with delete, overlay and allowlist) minimal. None needed.

## Approach and stages
Each stage gets a fresh coder; each PR writes `Agents/stages/1386/STAGE_HANDOFF.md`. A stage's reproducer base is the merge of the previous stage in delivery order; S1's base is origin/main at stage start. **Known limitation for every stage brief (N5):** premises and line numbers here are cited at 2c4aa3001 or e0f89959b; the coder re-reads them on the stage base.

### S1 Registry, grammar, `source`, #1376 (closes #1376)
- **Gate 2:** opus-reviewer. Contract: upstream command strings and `noteWrite`.
- **Files:** `process/command.ts`, new `process/commandRegistry.ts`, `process/triggers.ts` (`source` only), `process/composerActions.svelte.ts` (`source: 'user'`, `/setinput` put-back), en.ts and the 7 locales (translator; localeParity in the same PR, MC-058).

Mechanism:
- **Splitter.** Exported `splitCommandLine(text) -> {text, start}[]`, base rules unchanged (`"` toggles pipe protection; an unquoted run of 1-2 `|` splits; 3+ stays in the text, MC-106). `processMultiCommand` uses it; segments trimmed as today.
- **Parser.** `commandParser` adds `rawArg` (text after the name, untouched), `slashed` (trimmed segment starts with `/`) and, per entry, `quotedNamed` (`name="Bob Smith"` keeps spaces, quotes stripped; `/sendas` and new commands only, R19). Name-taking commands read `rawArg`, strip one surrounding quote pair, apply CBS, fall back to pipe when empty.
- **Slash rule (R29).** `findCommand(name, surface, slashed)`: the 20 match with or without `/`; other built-ins and customs only when `slashed`; otherwise null (unknown/`false` as today).
- **Registry.** `CommandEntry {id, names, origin:'builtin'|'custom', upstream, surfaces, writes, triggerAsk, askEach?, quotedNamed, args: ArgSpec[], descKey, available?(env)->reasonKey|null}`. Built-ins first (R8), then customs (case-insensitive). `WRITING_COMMANDS` derives from `writes` = today's 10 plus `setinput`; `noteWrite` before the first await.
- **`CommandContext.source?: 'user'|'trigger'`.** Composer passes `'user'`, `commandContext()` `'trigger'`; absent means `'trigger'`.
- **#1376 (R7).** `/setinput <text>`: `writes: true`, returns pipe; the composer puts the value back instead of `''`, a trigger calls `composerDrafts.write(origin, text)`. `/sendas name=X`: a group member X gives `saying: chaId`, else `name: X`. Group `/speak`: an argument is spoken in the last reply's member's voice; empty speaks the last reply; no member, nothing.

Tests T1.1-T1.10, mutants M1.1-M1.10, no device rows.

### S2 Autocomplete (chat composers)
- **Gate 2:** native Sonnet. Depends on S1.
- **Files:** new `process/slashSuggest.ts`, new `lib/ChatScreens/SlashSuggest.svelte`, `DefaultChatScreen.svelte`, `ShellComposer.svelte`, `commandRegistry.ts` (`available`), en and the 7 locales.

Mechanism:
- **`suggest(text, caret, surface, sources) -> {items, from, to} | null`, pure.** Finds the caret's segment via `splitCommandLine` (never opens in a `|||` run or quoted text); opens when the trimmed segment starts with `/` (Utility: whole draft). Ranking exact > prefix > alias prefix > substring, built-ins first, at most 8; manual triggers as `/trigger <name>`. Argument sources: manual triggers (module triggers only when loaded; typing never starts a load), personas, presets, models, chats of the on-screen owner, enabled skills. Each item carries `available`'s `reason`; a `description` shows only when it is a string.
- **Component.** MacroPicker listbox pattern (`role=listbox/option`, `aria-selected`, polite count, `pointerdown` preventDefault); above the composer, `max-height: min(40vh, 5.5 rows)`, rows ≥ 44 px at 360 px; data-parts `chat-slash-list|option|name|desc|reason|count`; textarea gets `aria-autocomplete`, `aria-controls`, `aria-activedescendant` while open.
- **Keys.** Runs first (before `enter.observeKey` in ShellComposer; first in DefaultChatScreen's keydown). Nothing during IME composition (`isComposing` or 229). Down/Up wrap, Tab accepts, Esc closes until the token changes. Plain Enter accepts only while the token is not yet a full name; otherwise the existing Enter handling applies.
- **Tap and visibility.** Tap accepts and reopens on argument values when needed (R15). Dimmed rows stay with their reason; accepting inserts (R24). Hides on blur (after the tap), Esc/Back, no match, caret leaving the segment.
- **Writes.** Accept writes only through `writeDraft`; a locked draft never opens; opening follows the draft value, not keydown.

Tests T2.1-T2.9, mutants M2.1-M2.6, devices D1, D2.

### S4 Utility surface (delivered third)
- **Gate 2:** opus-reviewer. Contract: the skill read gate (security enforcement).
- **Depends** on S1, S2. The Utility branch bypasses `processMultiCommand` and keeps its own failure handling. S5 stays last because customs share S3b's line state, `RunShared` and action-point asks.
- **Files:** `UtilityScreen.svelte` (slash branch, chip, SlashSuggest, `/?`), `utilityConversation.svelte.ts` (pin consume, instruction append), `workspaceclient.ts` (read exported for reuse), `commandRegistry.ts`, en and the 7 locales. The first and third changed on origin/main (#1392, N5).

Mechanism:
- **Failure.** Peek the draft; success clears it. On failure (unknown, disabled or ambiguous skill; refused `/compact`) the draft stays and a non-modal `alertToast` names reason and fix.
- **`/compact`:** same guard and call as `compactNow`; Stop aborts it.
- **Argument cut (S5 slots reuse it).** Split on spaces, drop empty tokens; a token starting with `"` runs to the next `"`, quotes stripped.
- **`/skill <name> [text]` (R6, R18).** Name = first token via `resolveRunSkill(runSkillCandidates(ws), name)` with R20 matching; text = rest of `rawArg`. The pin lives on module state (not persisted) as a removable chip; given text, the run is sent at once. `runSend` consumes it at run start; cleared on any outcome, conversation switch and New. The read goes through `readSkillTool`'s live-candidate gate (a skill disabled after pinning is refused); the text joins that run's instructions with a "skill read" notice; nothing stored.
- **`/?`** lists Utility commands and enabled skills, sends nothing; other unknown `/x` still sent.
- **Surface.** `surfaces: ['utility']`, so chat triggers get unknown (R11).

Tests T4.1-T4.9, mutants M4.1-M4.5, device D4.

### S3a Chat failure rule, non-switching shortcuts, typed follow-ups
- **Gate 2:** opus-reviewer. Contracts: draft put-back; window/admission ordering. Depends on S1, S2.
- **Files:** `command.ts` (`line`, `fail`, handlers; or new `commandShortcuts.ts`), `commandRegistry.ts`, `composerActions.svelte.ts`, new `process/commandFollowUps.ts`, `generationOwnership.svelte.ts` (release listener), `index.svelte.ts` (notify call), new `process/memory/memoryPanel.ts`, `ThisChatSheet.svelte`, en and the 7 locales.

Mechanism:
- **Line object.** `processMultiCommand` builds `line = {subject, hint, ownsWindow, failedAt: null, ran: []}`; `processCommand` reads `line.*` wherever it read `subject`, `ctx.hint` or `ctx.ownsWindow` (including `/multisend`, `/trigger`). S3a never reassigns them.
- **Failure (R13, R28).** `ctx.fail(reasonKey, args, {silent})` posts a deduplicated non-modal toast (unless silent), sets `line.failedAt` to the top-level segment, returns `false`. The composer checks in order: (1) aborted: unchanged; (2) `failedAt` set: put back `takenMessageInput.slice(segment.start)` with translation and files, outcome `commandHandled`, nothing sent; when `failedAt > 0` the notice names `line.ran`; (3) `commandProcessed !== false || record.wrote`: unchanged (today's rule). Triggers get the notice only; the 20 keep their returns.
- **Interim asks.** `ctx.ask(entry, resolvedLine)` returns true synchronously for `'user'`; for `'trigger'`, `false` without prompting until S3b (fail-safe; unreleased fork, MC-011).
- **`/memory`:** `openMemoryPanel(owner, chat)`, extracted from `ThisChatSheet.svelte`; acts only when the subject chat is on screen; fails with no panel.
- **`/memory rebuild`:** generating in that chat: fail (refused). Non-ChroMemory or no index: notice, line continues with pipe. Otherwise `alertConfirm`, then `discardChroMemoryIndex(chaId:chatId)`; cancel is a silent fail. No other command's yes satisfies this confirm.
- **`/persona`** `changeUserPersona(id, 'save')`; **`/preset`** `changeToPreset(id, true)`; **`/model`** writes `DBState.db.aiModel` (display name first, then id).
- **Matching (R20).** Exact > unique prefix > unique substring, case-insensitive; ambiguous or duplicate fails listing up to 5 and changes nothing.
- **Writes.** Rebuild, `/persona`, `/preset`, `/model` are `writes: true`.
- **Typed `/reroll`, `/continue` (R17).** Never run inside the line (its own window would refuse them). They post to `commandFollowUps.ts`: a page-lifetime `Map<chatKey, {action, source}>`; a second post while one waits is dropped with a notice; an aborted line posts nothing.
- **Wake (F5, corrected per N2).** `generationOwnership` (no repository imports) gains `onChatReleased(listener)`; listener errors are caught. Notified by: every composer window `close()` after its entry is deleted; `sendChat`'s outer `finally` immediately after `settleSendChatCall(entry)`, in its own `finally`, before `announceReply`; the two recovered-apply release sites. The listener only queues `queueMicrotask(() => drainFollowUp(key))`. Rationale: the whole `finally` is synchronous and `drainFollowUp` reads `starterRefusalIn`, not registrations, so the microtask's job is (a) to start the follow-up after the closing caller's tail (`announceReply`, whose source comment requires the chat to no longer read as writing when the chip appears; or the composer's `window.close()`), and (b) to run outside any caller's reactive context. A notification at the `rerunDeferredApply` site would behave the same; one release point per caller is kept for clarity.
- **`drainFollowUp`.** No slot: return. `starterRefusalIn(key) !== null`: keep the slot. Otherwise delete it; if the chat is selected (`selectedLiveOwner` plus `chats[chatPage]` identity), call `regenerateNewest` or `sendContinue`, else drop with a notice.
- **Help tail.** Hand-written block stays; one generated entry per new command (`# /name`, aliases, `slashCmd_<id>`).
- **Autocomplete.** `/reroll`, `/continue` dimmed while the chat generates.

Tests T3a.1-T3a.14, mutants M3a.1-M3a.12 (M3a.7 withdrawn), device D3a.

### S3b Line state, `/new`, `/chat`, trigger asks, trigger follow-ups
- **Gate 2:** opus-reviewer. Contracts: subject resolution (MC-126), chat page identity, ask enforcement. Depends on S3a.
- **Entry condition (N6).** Before the coder starts, a `src/lib` survey (code-searcher) of `chatPage` numeric indices held across an `await` is COMPLETE and dispositioned. For any holder found, the brief adds the advisor's fallback (refuse a trigger `/new` while it is active, or re-resolve by identity) and a test row.
- **Files:** `command.ts`, `commandRegistry.ts`, `composerActions.svelte.ts` (apply `switchTo`), new `process/runShared.ts`, new `process/triggerAsk.ts`, `triggers.ts` (labels, `shared` carriage, `switchTo`), `modules.ts` (labelled trigger variant), `commandFollowUps.ts`, en and the 7 locales.

Mechanism:
- **Run-shared object (N1, N3).** `runShared.ts` exports `RunShared {origin: Origin, asks: Set<string>, deniedRun: boolean, posted: Set<chatKey>}` and `createRunShared(origin)`.
  - Creation: `processMultiCommand` uses `ctx.shared ?? createRunShared(ctx.origin)`; `runTrigger` uses `arg.shared ?? (arg.origin ? createRunShared(arg.origin) : null)` in a local and never writes it onto the caller's `arg`.
  - Carriage by reference on `RunTriggerArg.shared` and `CommandContext.shared` at every nested start: `commandContext()`, `runtrigger`, `v2RunTrigger`, `/trigger`, and S5's expansion line.
  - Scope: one outermost entry is one run for asks (a top-level trigger run, or one typed composer line with the `/trigger` runs it starts). `recursiveCount` and the nesting limits are untouched (I1).
- **`/new` (R14).** An empty subject chat (character chat with no messages; group chat with only greetings) is reused with a notice. An archived owner is refused. Otherwise, synchronously: `const open = owner.chats[owner.chatPage]; createNewChat(owner); keepChatPageOf(owner, open)`, for every owner. Then `line.subject` and `line.hint` move to `owner.chats[0]`, `line.ownsWindow = false`, `line.switchTo = {owner, chat}`.
- **`/chat <name>`:** the same switch to the subject owner's matched chat, nothing created. Both `writes: true`. Help says later commands act on the new chat while the shown chat stays locked until the line ends.
- **Switch rule (R14, R21).** The caller applies `switchTo` only after full success (composer after its `finally`; trigger at line end); an R13 failure, any `false` or an abort is not success. `openChatOf` is used only when the owner is still selected and the origin chat still shown; otherwise skip with a notice naming the created or picked chat.
- **Trigger ask (R12, R23, R25-R27, R31).** The handler calls `ctx.ask(entry, resolvedLine)` just before its first state change (`'user'` returns true synchronously, so `noteWrite` stays first). Source key `kind:id` (a character's `chaId` or module id) from a run-local map beside `runTrigger`'s trigger copies and a labelled `getModuleTriggers`; no persisted type changes. Checks in order:
  1. page denial set (`triggerAsk.ts`) has the source: silent `false`;
  2. `shared.deniedRun`: silent `false`;
  3. `shared.asks` has `source\0line`: true;
  4. **`!isChatOnScreen(shared.origin)`**: auto-deny, no prompt, one deduplicated toast naming the origin chat's character and chat (R23); nothing remembered (R25). Never `line.subject` (after `/new` or `/chat` it is by construction not shown, I8) and never a nested run's own origin (`/trigger` sets it to `subject.origin`, which can be the new chat). `isChatOnScreen` covers a hidden page;
  5. otherwise `alertConfirm` with a fixed template: kind label, source name capped at 60 characters, the origin chat, the subject chat when it differs ("acts on chat X"), the line capped at 160 characters with newlines as `⏎`; raced with the signal.
  - Yes: stored as `source\0line` unless the entry has `askEach` (only `/new`, R31), so a `/new` yes covers that one creation or reuse and a later trigger-run `/new` asks again.
  - No: the source joins the page set and `shared.deniedRun` is set (R26), denying every asking command for the rest of the run whatever its source.
- **Asking entries.** Rebuild, `/reroll`, `/continue`, `/new` (`askEach`), `/chat`, `/model`, `/preset`, `/persona`. Never `/memory`, `/setinput` or the 20. Runtime asks never exceed the declared flag.
- **Trigger rebuild.** The ask replaces the engine confirm only when this exact ask was answered yes.
- **Trigger follow-ups (R17, N7).** After a yes, post with `shellGenerationSource(() => {})` (as `retrySendFailure`) and add the chat key to `shared.posted`; a trigger `post` queues no drain. The creator of `shared`, in a `finally`, notifies the release listener for each posted key. A follow-up therefore never starts while its run still executes later effects; if a send is busy, the drain keeps the slot until that send's release.
- **Line state scope.** One line only; other trigger effects act on the trigger's chat; each v2 effect starts a new line at the origin.

Tests T3b.1-T3b.17, mutants M3b.1-M3b.22, device D3b.

### S5 Custom commands (critical contract: persisted format, `.bin`, MC-350)
- **Gates:** senior-advisor challenge done; Gate 2 opus-reviewer. Depends on S3b.
- **Files:** `database.svelte.ts` (type), new `process/customCommands.ts`, `command.ts`, `commandRegistry.ts`, `runShared.ts` (budget fields), `composerActions.svelte.ts` (R16), `backuplocal.ts`, `binLeaveOut.ts`, `dataLeaveOutSheet.ts`, `importTree.ts`, `importStream.ts`, `storeImport.ts`, `rtb/settingsFields.ts` (`EXCLUDED_BY_NAME` entry only), new settings page, `Settings.svelte` (index, branch, menu entry), `slashSuggest.ts`, en and the 7 locales. `triggers.ts` not needed: S3b carries `shared`.
- **Unchanged:** `versions.ts`, `manifest.ts`, plugin `allowedDbKeys`.
- **Known limitation (N5):** #1392 changed the leave-out chain, `BinLeaveOutEntry` and the import Pick lists (P1, P2).

**Format v1** (format note in `customCommands.ts`): `slashCommands?: {v: 1, id, name, expansion, description?, surfaces?: ('chat'|'utility')[]}[]`. `id` (uuid) is the editor row key; Save splices by identity, never position. `surfaces` is reserved: absent means chat; v1 writes it only when preserving a value; chat-active when absent or containing `'chat'`. No aliases. Later versions keep `name` as the lookup name.

**Container and records (MC-350):**
- A non-array container is kept verbatim and treated as no customs: lookup, autocomplete, help and the leave-out count never iterate it or throw (an unknown `/x` still falls through); the leave-out names it `#1`; the editor is read-only (no add, no Save, never writes `[]`); import keeps it.
- Readable: an object with `v === 1` and string `name` and `expansion`. Active: valid, chat-active, unshadowed. `description` is read (help, autocomplete, editor) only when a string; otherwise treated as absent and kept.
- Validation: name `^[a-z][a-z0-9_-]{0,31}$`, not a built-in name or alias (R8), unique; expansion 1-2000 characters, description ≤ 120, ≤ 100 records; in a command expansion no segment's command name contains `{{`.
- Duplicates: first valid wins, later ones inactive with a badge. A later built-in shadows a custom (badge, never renamed).
- Editor writes: add appends; delete splices by `id`, or by object identity without a readable `id`; edit writes `{...original, name, expansion, description}`; unreadable records never rewritten; renaming an unreadable object record writes `name` only (R30); non-object entries can only be deleted.
- Editor UI (R20): validate on blur, per-field messages and counters, Save disabled while invalid, badges, alphabetical, no test button, 360 px.

**Expansion (R16, R22):**
- **Kind** decided on the stored text (trimmed start `/` = command expansion, else text); substitution never changes it.
- **Slots.** `{{arg}}` = whole `rawArg`; `{{arg1}}`..`{{arg9}}` use the S4 cut; missing = empty.
- **Command expansion.** `splitCommandLine(stored)` first, segment names read from the stored text, then slots filled inside each segment's argument only (argument text never adds, removes or renames a segment). The nested line shares `line`, `signal`, `source`, `shared` and the pipe; each asking command inside asks for itself.
- **Limits (N3).** `RunShared` gains `expansions` and `depth`. Each expansion increments `shared.expansions` and enters `shared.depth` (decremented in a `finally`); more than 3 deep or 16 per outermost run fails. Since `shared` travels through `/trigger`, `runtrigger` and `v2RunTrigger`, the budget covers the whole run. Termination never depended on it (trigger nesting limits still bound the work).
- **Text expansion, one-segment composer line (R16).** Resolved from the peeked draft before `refuseGeneration`; after the take `workingText` becomes the expansion and the normal send continues without re-entering the slash branch; a refusal restores the typed line.
- **Text expansion elsewhere (R22).** Own path, never the `/multisend` handler (no `clear`, no `|||` split): `noteWrite`; trigger ask when trigger-run; post to `line.subject`; generate only if `sendRefusalIn === null && (line.ownsWindow || !composerWindowFor)`, with `line.hint`, no wait, no `refuseGeneration`.
- Every custom is `writes: true`; the slash rule applies.

**Storage:**
- **store2.** Config root carries non-partitioned keys; `setDatabase` drops only `account`: no codec change, no REQ token (R9).
- **`.rtb`.** Full `.rtb` carries it; the settings-only allowlist excludes it on write and read (R10); `slashCommands` is also listed in `EXCLUDED_BY_NAME` beside `utilityMcpServers` (N4).
- **`.bin` export.** `delete plain.slashCommands` in `exportCopyOf`; `customCommandsLeftOut(db) -> {names, unreadable}` modelled on `skillLibraryLeftOut`; summary kind `{kind:'slashCommands', count, unreadable, names}` in `BinLeaveOutEntry`; `confirmOmitSlashCommands` appended after `confirmOmitMcpServers` in `perKind`. Both consent paths (sheet `askLeaveOut`; per-kind chain with no options or after an unanswered sheet) name the omission before the writer opens.
- **`.bin` import.** Page value kept verbatim, file key dropped, as the overlay does for `utilityLibrary`; `slashCommands` joins the overlay Pick lists.
- **Cost.** ≤ 100×2000 characters in the config root, encoded every save; D5 measures one save pass (soft).

Tests T5.1-T5.20, mutants M5.1-M5.23, device D5.

### Order
S1 → S2 → S4 → S3a → S3b (after the N6 survey) → S5. S4 and S3a share `commandRegistry.ts` and `en.ts`; parallel only if lane A accepts the overlap.

### Device rows (PC first; Note 9 per live-checks; synthetic data)
- **D1 PC Tauri, both chat composers:** opens on `/`; arrows/Tab/Esc; Enter accepts a partial name, full name keeps existing Enter; tapping `/trigger` reopens on names; hides on blur and caret moves; Shift+Enter in both send modes.
- **D2 Note 9, 360 dp:** list above Gboard; 44 px taps; touch Enter keeps the newline; Korean IME never accepts; Back closes.
- **D4 PC Utility, plain-fetch mock:** `/skill "x y" do` chip, request carries the skill text, notice; `/compact`; `/?`.
- **D3a Note 9:** `/memory` per engine; rebuild confirm and cancel; `/send a | /preset zz` posts `a` once, draft `/preset zz`, notice names `/send`; typed `/reroll` after the window closes; dimmed row reason.
- **D3b Note 9:** `/new | /send hi` posts in the new chat, switches after the line, old composer locked until then; `/new | /chat zz` no switch; trigger `/reroll` asks with name and line, runs after the send; trigger `/new | /persona x` asks twice naming the origin chat; trigger `/model x` with the app in the background auto-denies with a toast (the real check behind T3b.10's mocked visibility).
- **D5 Note 9:** editor at 360 dp; `/ooc hi` text and a slash expansion; `.bin` export names the leave-out from the old settings page and the data sheet; save pass with 100×2000 Korean characters (soft).

## Expected files
As listed per stage; anything else needs an amendment request. Tests beside the touched modules' existing test folders.

## Invariants and compatibility
- **I1.** Every upstream line, slashless ones included, gives the base result, except #1376 and `/sendas name="..."`. `recursiveCount` and nesting limits unchanged.
- **I2.** `WRITING_COMMANDS` = the 10 plus `setinput`; new writing commands call `noteWrite` before their first await and state change.
- **I3.** Built-ins win; the first valid custom wins.
- **I4.** New names match only when slashed (R29).
- **I5.** The 20 never ask; user lines never ask; rebuild's confirm is not an ask.
- **I6.** A trigger-run asking command acts only after a yes for its resolved line (`/new`: for that one invocation); never prompts while the outermost run's origin chat is off screen or the page hidden; is silenced after a no from its source. A custom gives a trigger no reach it lacks directly.
- **I6a.** Ask memo, run denial, posted follow-ups and expansion budget exist once per outermost entry and are never copied.
- **I7.** Commands act on `line.subject`; Stop stops at the next command; an aborted or failed line posts no follow-up and makes no switch (MC-126, R21).
- **I8.** The shown chat never moves mid-line; `chatPage` names the same chat across `/new` for every owner.
- **I9.** A failed new command never sends text and never loses the part that did not run.
- **I10.** A follow-up runs once, untracked, after the holds release; a trigger follow-up never before its posting run returns.
- **I11.** Autocomplete never writes on typing or during IME composition.
- **I12.** `slashCommands` survives store2, full `.rtb` and `.bin` import; never reaches a `.bin`, a settings-only `.rtb` or `allowedDbKeys`; its omission is named on both consent paths.
- **I13.** Unreadable records and containers kept verbatim (MC-350).
- **I14.** Only enabled skills are pinned or read.
- **I15.** `/compact` and `/skill` unreachable from chat triggers.

## Acceptance scenarios
A1 upstream lines; A2 #1376, R19, group `/speak`; A3 help tail, Utility `/?`; A4 autocomplete (R15, R24); A5 IME; A6 shortcuts and matching; A7 `/new`, `/chat`, page identity, switch rule; A8 failure and partial put-back; A9 trigger asks (R12, R23, R25-R27, R31) including the on-screen check after a subject switch; A10 follow-ups (R17); A11 Utility; A12 customs (format, expansion, limits, R16, R22); A13 persistence and export (R9, R10, MC-223, MC-350, MC-774); A14 slash rule.

## Required tests
All DESIGNED, NOT DEMONSTRATED. Fixtures like the real producer (MC-329): trigger lines are effect values through `risuChatParser` as `triggers.ts` does; stores from the real `splitDatabase` and exporters; `.bin` from the real `SaveLocalBackup`; `installChatOnScreen` installed (uninstalled it reports everything on screen).
Classes: **R** reproducer (base column = failure on the stage base); **G** guard passing before and after; **Gn** guard on new code with no pre-change seam, backed by mutants; **D** diagnostic.

| id | scenario | class | base failure | fixture |
|---|---|---|---|---|
| T1.1 | `/setinput hi` in composer and trigger | R | false; line sent / draft unchanged | sendMain harness |
| T1.2 | `/sendas name=Bob x`, group and single | R | no `saying`/`name` | char and group with Bob |
| T1.3 | group `/speak` with arg, empty, no member | R | `sayTTS` not called | last reply by a member |
| T1.4 | splitter/parser oracle for the 20, slashless included | G | n/a | `|||`, `||`, quotes, `k=v`, `{{pipe}}`, `/Send`, `/foo`, `send hi` as later segment and whole trigger line; frozen base copy |
| T1.5 | `noteWrite` for the 10 | G | n/a | each via the line |
| T1.6 | `/setinput x | /foo` gives draft `x`, sends nothing | R | line sent | composer |
| T1.7 | `source` plumbed | R | none in trigger ctx | runTrigger |
| T1.8 | `/sendas name="Bob Smith" hi` | R | posts `Smith" hi` | group |
| T1.9 | unquoted name; `|` inside quotes | G | n/a | n/a |
| T1.10 | `slashed`; fixture entry refuses slashless | D | n/a | test entry |
| T2.1 | ranking and ranges | R | no listbox | ShellComposer |
| T2.2 | Enter accepts partial; full name keeps existing Enter (desktop, touch, `sendWithEnter` on/off) | R | no accept | both composers |
| T2.3 | IME | G (never sends) + R (no accept) | no list | 229 |
| T2.4 | aria attributes | R | absent | n/a |
| T2.5 | argument sources; module triggers only when loaded; no load starts | R | none listed | stubbed modules |
| T2.6 | locked draft never opens | G | n/a | locked origin |
| T2.7 | `suggest`: `|||` and quoted `|` never open | Gn | n/a | n/a |
| T2.8 | dimmed row with reason; accept inserts | D | n/a | fixture entry |
| T2.9 | tap `/trigger` reopens; hides on blur, Esc, no match, caret leaving | R | no list | two triggers |
| T4.1 | `/compact` | R | sent to model | compaction harness |
| T4.2 | `/skill x`: pin, request text, notice | R | sent as message | bundled and user skill |
| T4.3 | disabled, unknown, ambiguous skill: notice, draft kept | R | sent | n/a |
| T4.4 | pin cleared after run, switch, New | Gn | n/a | T4.2 |
| T4.5 | live gate at read (disabled after pin) | Gn | n/a | n/a |
| T4.6 | unknown Utility `/x` still sent | G | n/a | n/a |
| T4.7 | `/?` lists commands and skills, sends nothing | R | sent to model | n/a |
| T4.8 | `/skill "my skill" do this` | R | sent | skill "my skill" |
| T4.9 | chat trigger `/compact`, `/skill`: false, no ask | G | n/a | trigger effect |
| T3a.1 | `/memory` on 4 engines; no panel fails | R | line sent | engines |
| T3a.2 | rebuild: confirm; cancel silent, draft back; non-Chro notice and pipe; generating refused | R | sent | confirm mock |
| T3a.3 | `/persona`, `/preset` (`changeToPreset(id,true)`), `/model` (`db.aiModel`, display then id) | R | sent | lists |
| T3a.4 | matching order; 7 similar names list 5, nothing changes | R | sent | 7 names |
| T3a.5 | `/preset zz`: toast; draft `/preset zz`; not sent | R | sent | n/a |
| T3a.6 | `/send a | /preset zz`: `a` once; draft `/preset zz`; notice names `/send` | R | draft `''` | n/a |
| T3a.7 | `/<cmd> x | /foo` for persona, preset, model, rebuild: consumed, nothing sent | R | line sent | n/a |
| T3a.8 | typed `/reroll`, `/continue`: once after window close; not selected: notice; abort: none; second dropped | R | sent | composer |
| T3a.9 | (a) after a real `sendChat` ends, the follow-up's `regenerateNewest` is called only after `announceReply`; (b) a send started before the microtask keeps the slot; (c) one run while the chat keeps changing | Gn | n/a | real `sendChat`, stubbed body; spies on the reply-notice poster and `regenerateNewest` |
| T3a.10 | slashless `memory`, `persona x` as segment and trigger line: unknown | G | n/a | n/a |
| T3a.11 | dimmed `/reroll` while generating; accepted row fails with the same reason | R | no row | busy chat |
| T3a.12 | help tail, en and ko | R | no headings | n/a |
| T3a.13 | interim: trigger asking commands do nothing, no prompt | G | n/a | trigger |
| T3a.14 | Stop between commands; `/send a | /foo` still gives `''` | G | n/a | n/a |
| T3b.1 | `/new | /send hi`: new chat; shown chat unchanged; switch at end | R | `/new` unknown, line sent | `chatPage` 0 and 2 |
| T3b.2 | `/new` on an unselected owner, and after the user moved chats mid-line: `chatPage` names the chat open just before the unshift | R | unknown | two owners |
| T3b.3 | empty-chat reuse (character, group greetings) | R | sent | n/a |
| T3b.4 | `/new | /multisend x`: new hint, `ownsWindow` false | R | sent | `sendChat` spy |
| T3b.5 | `/chat` exact, prefix, ambiguous; `"a|b"`, `"x=y"` | R | sent | named chats |
| T3b.6 | `/new | /chat zz`, `/new | /foo`: no switch; drafts `/chat zz` and `''` (R-m); notice names the chat | R | sent | n/a |
| T3b.7 | `/new | /foo`, `/chat b | /foo`: consumed, nothing sent | R | line sent | n/a |
| T3b.8 | trigger rebuild asks (template, capped line) before any write; no stops; yes acts | R | silent false | trigger |
| T3b.9 | R26: same line covered; other line asks; a no silences the source and the rest of the run; a no inside a nested `/trigger` and a `runtrigger` run denies the rest of the outer run; char and module sources | R | no prompt | two runs, nested trigger |
| T3b.10 | origin off screen or page hidden: no prompt, one toast naming the origin chat, not remembered | R | no ask | chatOnScreen |
| T3b.11 | trigger `/model`, `/preset`, `/persona` ask; typed never ask | R | silent false | n/a |
| T3b.12 | the 20 never ask; runtime asks never exceed `triggerAsk` | G | n/a | confirm spy |
| T3b.13 | trigger `/reroll` runs once after the send; manual trigger with nothing busy and a later awaiting effect: follow-up starts only after the run returns; second dropped | R | denied | release; two-effect trigger |
| T3b.14 | trigger `/new` during a send: reply in the origin chat; page kept | Gn | n/a | output trigger |
| T3b.15 | slashless `new x` trigger line, `chat b` segment: unknown | G | n/a | n/a |
| T3b.16 | (N1) trigger `/new | /persona x`, origin on screen: two prompts, the second names the new chat as acted-on; origin off screen: auto-deny, toast names the origin chat; composer `/new | /trigger t` with `t` running `/model x`: prompts | R | no prompt (interim false; `/new` unknown) | `installChatOnScreen`, personas, trigger `t` |
| T3b.17 | (R31) one trigger run with two `/new` effects: two prompts, two chats; a `/model x` line repeated in the run: one prompt | R | no prompt | two-effect trigger |
| T5.1 | validation | Gn | n/a | n/a |
| T5.2 | command expansion: slots, pipe, shared line | R | custom sent | DB customs |
| T5.3 | `/send "{{arg}}"` with `a" | /del 5 | /echo "`: one `/send`, no `/del` | Gn | n/a | n/a |
| T5.4 | stored `{{arg}}` with `/del 5`: posted as text | Gn | n/a | n/a |
| T5.5 | depth 3; 16 expansions per outermost run, counted across `/trigger` and `runtrigger` | Gn | n/a | customs calling `/trigger` |
| T5.6 | trigger custom: inner asking commands ask; others run without asking | R | unknown | `/new`+`/echo` |
| T5.7 | built-in wins on clash; first duplicate wins | Gn | n/a | stored `send`; two `ooc` |
| T5.8 | store2 round trip | G | n/a | real split/assemble |
| T5.9 | `.bin` export: sheet, per-kind (no options), unanswered sheet; each names count, unreadable and names before the writer opens; field absent | R | field in `.bin`, no prompt | real exporter |
| T5.10 | import keeps the page value (unreadable records; non-array container), drops the file key | R | page value lost | real `.bin` |
| T5.11 | MC-350: unreadable rows survive other edits; edit keeps unknown keys; rename writes `name` only; container `{}`/`"x"` never throws, `/foo hi` falls through, editor read-only, no `[]`; `description: 5` not shown in help or autocomplete, kept | Gn | n/a | non-object, `v:2`, no name, numeric description |
| T5.12 | settings-only `.rtb` excludes; `EXCLUDED_FIELDS` contains `slashCommands` | G | n/a | real writer |
| T5.13 | `/ooc hi`: normal send; `refuseGeneration` asked; refusal restores | R | sent verbatim, hook skipped | refusing source |
| T5.14 | `/send a | /ooc clear ||| x`, and from a trigger: one post, no clear or split; multisend gate; trigger asks | R | sent | n/a |
| T5.15 | no REQ token | G | n/a | real manifest |
| T5.16 | editor validation UI | D | n/a | n/a |
| T5.17 | slashless custom: unknown | G | n/a | n/a |
| T5.18 | `surfaces:['utility']` inactive and kept; absent means chat | Gn | n/a | n/a |
| T5.19 | `/<custom> x | /foo` (both kinds): consumed | R | sent | n/a |
| T5.20 | `allowedDbKeys` lacks `slashCommands` | G | n/a | n/a |

## Mutants to kill
Each breaks one rule; the bracketed test must fail.
- **S1:** M1.1 `|||` splits [T1.4]; M1.2 parser splits on any whitespace [T1.4]; M1.3 `test_lorebook` not writing [T1.5]; M1.4 `/setinput` returns false [T1.1]; M1.5 `/setinput` `writes:false` [T1.6]; M1.6 `/sendas` ignores `name` [T1.2]; M1.7 group `/speak` uses the first member [T1.3]; M1.8 `source` absent or defaulting to `'user'` [T1.7, T3b.8]; M1.9 `quotedNamed` on `/send` [T1.4]; M1.10 slash rule applied to the 20 [T1.4].
- **S2:** M2.1 Enter accepts a full name [T2.2]; M2.2 accept during IME [T2.3]; M2.3 dimmed rows filtered [T2.8, T3a.11]; M2.4 tap closes the list [T2.9]; M2.5 naive `|` split [T2.7]; M2.6 argument stage starts a load [T2.5].
- **S4:** M4.1 pin read bypasses `runSkillCandidates` [T4.5]; M4.2 pin not cleared [T4.4]; M4.3 `/?` sent [T4.7]; M4.4 `/compact` on the chat surface [T4.9]; M4.5 cut splits inside quotes [T4.8].
- **S3a:** M3a.1 fail puts back `''` [T3a.5]; M3a.2 fail with no write falls through to send [T3a.5]; M3a.3 whole line put back after a partial run [T3a.6]; M3a.4 `/preset` `writes:false` [T3a.7]; M3a.5 follow-up runs before the window closes [T3a.8]; M3a.6 second follow-up queued [T3a.8]; M3a.7 withdrawn (notification at the `rerunDeferredApply` site plus microtask is equivalent, N2); M3a.8 no `starterRefusalIn` re-check [T3a.9(b)]; M3a.9 synchronous drain in the listener [T3a.9(a): `regenerateNewest` before `announceReply`]; M3a.10 slash rule dropped [T3a.10]; M3a.11 rebuild skips its confirm [T3a.2]; M3a.12 substring before prefix [T3a.4].
- **S3b:** M3b.1 subject left on the origin [T3b.1]; M3b.2 `keepChatPageOf` dropped [T3b.1]; M3b.3 selected owner only [T3b.2]; M3b.4 open chat captured at line start [T3b.2]; M3b.5 hint or `ownsWindow` not reset [T3b.4]; M3b.6 switch after a false line [T3b.6]; M3b.7 `/new` `writes:false` [T3b.7]; M3b.8 ask after the first write [T3b.8]; M3b.9 yes keyed per trigger [T3b.9]; M3b.10 no keyed per trigger, not source [T3b.9]; M3b.11 `shared` copied or created afresh in a nested `/trigger` or `runtrigger` run [T3b.9 nested]; M3b.12 auto-deny stored [T3b.10]; M3b.13 off-screen prompts anyway [T3b.10]; M3b.14 `/model` `triggerAsk:false` [T3b.11]; M3b.15 ask on `/multisend` [T3b.12]; M3b.16 creator of `shared` notifies nothing for `shared.posted` [T3b.13 nothing busy: never runs]; M3b.17 slash rule dropped for `/new` [T3b.15]; M3b.18 on-screen test reads `line.subject.origin` [T3b.16: auto-denied with origin on screen]; M3b.19 on-screen test reads the nested run's own `ctx.origin` [T3b.16 composer `/new | /trigger t`]; M3b.20 `/new` yes stored in `shared.asks` [T3b.17: one prompt]; M3b.21 `askEach` on every entry [T3b.17 `/model`: two prompts]; M3b.22 trigger `post` queues its own drain [T3b.13: starts before the later effect finishes].
- **S5:** M5.1 customs looked up first [T5.7]; M5.2 last duplicate wins [T5.7]; M5.3 no depth limit [T5.5]; M5.4 expansion count per line, not on `shared` [T5.5 across `/trigger`]; M5.5 fill before split [T5.3]; M5.6 kind after substitution [T5.4]; M5.7 nested line with source `'user'` [T5.6]; M5.8 per-kind step missing [T5.9]; M5.9 summary kind missing [T5.9]; M5.10 delete removed [T5.9]; M5.11 import keeps the file key [T5.10]; M5.12 import narrows to readable records [T5.10]; M5.13 Save writes only readable records [T5.11]; M5.14 lookup iterates a non-array container [T5.11]; M5.15 rename rewrites the record [T5.11]; M5.16 edit drops unknown keys [T5.11]; M5.17 text path skips `refuseGeneration` [T5.13]; M5.18 R22 through `/multisend` [T5.14]; M5.19 REQ token [T5.15]; M5.20 slash rule dropped [T5.17]; M5.21 `allowedDbKeys` gains the key [T5.20]; M5.22 `description` read without a string check [T5.11]; M5.23 `slashCommands` missing from `EXCLUDED_BY_NAME` [T5.12 pin].

## Risks and trade-offs
- **R-a.** `/setinput` returning pipe and R19 alter upstream outputs (both ruled).
- **R-b.** Between S3a and S3b, trigger asking commands are silently refused.
- **R-c.** R28 puts back only the part from the failed segment on; the part that ran is named, not repeated.
- **R-d.** Trigger follow-ups use `shellGenerationSource`, so in the old shell a refusal shows the shell's prerequisite logic.
- **R-e.** A slot waits through a hold with no page release (a native reply until the reconcile places it) and is lost on reload.
- **R-f.** A pinned skill enlarges the prompt; S4 checks the size estimate counts it.
- **R-g.** A future upstream built-in can shadow a custom (badge).
- **R-h.** No REQ token (R9): an older build exports `slashCommands` without a warning and its `.bin` import drops the page value (downgrade path; MC-350 binds later builds only). #1392 gave `utilityMcpServers` a REQ token; matching them would need a new ruling.
- **R-i.** Renaming an unreadable record relies on `name` staying the lookup name (downgrade path only).
- **R-j.** A trigger `/setinput` during an in-flight composer send can be prefixed by a refused put-back (rare, known limitation).
- **R-k.** Locale churn with sibling sessions.
- **R-l.** The line-state refactor is guarded by T1.4, T1.5, T3a.14, T3b.12.
- **R-m (N7, R21 reading).** For `/new | /foo` (`/foo` unknown, not an R13 failure) the draft gets `''` by today's `record.wrote` rule and nothing switches; a typo like `/new | /sned hi` loses the tail, as any unknown segment after a writing command does today. Ask the maintainer only if a put-back is wanted.
- **R-n.** One typed composer line is one run for asks: a no inside one `/trigger` it starts denies a later `/trigger`'s asking commands in the same line (R26 "rest of that run").
- **R-o.** After `/new` or `/chat`, `/memory` targets a chat not shown, so it fails per R13 and the line does not switch (R21).
- **R-p.** A trigger follow-up from a long trigger run waits until that run returns.

## Finding dispositions
Round 1 (F1..F5, E1..E10) and advisor items (PB1..PB5, OP1..OP10, investigations 1, 3, 4) were RESOLVED or ACCEPTED in round 2; plan text unchanged except as below. NQ1 and NQ2 are answered by R30 and R31.

| item | disposition |
|---|---|
| N1 | ADDRESSED. S3b `RunShared`, check 4 on `shared.origin`; prompt names the subject chat when it differs; toast names the origin chat. Strengthened beyond the verdict's `ctx.origin`: `/trigger` starts nested runs with `origin: subject.origin` (`command.ts:345-362`), so a nested run's own origin can be the new chat; `shared.origin` is the outermost. T3b.16, M3b.18, M3b.19. No narrowing of R12/R14 |
| N2 | ADDRESSED. Rationale rewritten (synchronous `finally`; `starterRefusalIn` reads no registrations). Notification after `settleSendChatCall`, before `announceReply`. M3a.7 withdrawn as equivalent; M3a.9 killed by T3a.9(a) ordering against `announceReply` |
| N3 | ADDRESSED. One `RunShared` by reference on `RunTriggerArg` and `CommandContext`, added in S3b at `commandContext()`, `runtrigger`, `v2RunTrigger`, `/trigger`; S5 draws `expansions`/`depth` from it (S5 needs `runShared.ts`, not `triggers.ts`). T3b.9 nested, T5.5, M3b.11, M5.4 |
| N4 | ADDRESSED. S5 adds `slashCommands` to `EXCLUDED_BY_NAME`; T5.12 pins `EXCLUDED_FIELDS`; M5.23 |
| N5 | ADDRESSED as a known limitation in every stage brief; P1, P2 refreshed at e0f89959b; `confirmOmitSlashCommands` after `confirmOmitMcpServers`; R-h notes the REQ-token difference |
| N6 | ADDRESSED. S3b entry condition with the advisor's fallback; Open item for the Orchestrator |
| N7 | ADDRESSED. R21 reading in R-m; trigger follow-ups drain when the outermost run returns (S3b, I10, T3b.13, M3b.16, M3b.22); non-string `description` guard (S2, S5, T5.11, M5.22) |
| R31 | FOLDED. `askEach` on `/new`; T3b.17; M3b.20, M3b.21; replaces v3's R-m and NQ2 |
| F5 "correction" | Withdrawn; the reviewer's NOT ACCEPTED stands |

## Premises
REOPENED in this revision at 2c4aa3001:
- **P12.** `RunTriggerArg` carries `signal` and `ownsWindow` by reference and `recursiveCount` by value into every run it starts (`triggers.ts:1070-1108`, `:1562-1584`, `:1984-1999`); `commandContext()` builds a fresh `recursion` accessor per effect (`:1205-1219`); `runTrigger` writes `arg.recursiveCount ??= 0` onto the caller's `arg` (`:1111`), hence `shared` is held in a local.
- **P13.** `processMultiCommand` has three non-test callers: `composerActions.svelte.ts:370` (no `recursion`), `triggers.ts:1553`, `:2061`; it defaults `ctx.recursion ?? { count: 0 }` (`command.ts:96-97`). `/trigger` starts the nested run with `origin: subject.origin` and `recursiveCount` by value (`command.ts:345-366`).
- **P14.** `isChatOnScreen(origin)` is true when uninstalled, else requires page visibility, the chat view and the shown chat (`chatOnScreen.svelte.ts:49-66`).
- **P4 (re-read).** `sendChat` `finally`: `releaseUnit`, `active.release()`, `rerunDeferredApply`, `settleSendChatCall`, `announceReply`, all synchronous (`index.svelte.ts:476-530`). `starterRefusalIn` reads `activeUnits`, `nativeReplyRunsInNow`, `composerWindowFor` only (`sendAdmission.ts:36-59`).

REOPENED at origin/main e0f89959b (`git grep`):
- **P1.** `perKind` has 14 steps ending with `confirmOmitMcpServers` (`backuplocal.ts:1254-1267`).
- **P2.** The overlay re-applies `utilityLibrary` (`importTree.ts:306-313`); its Pick lists include `utilityMcpServers` (`:283`, `:445`); `EXCLUDED_BY_NAME` holds `utilityLibrary` and `utilityMcpServers` and feeds `EXCLUDED_FIELDS` (`settingsFields.ts:189-224`).

INHERITED FROM v3 (reopened there at 2c4aa3001; checked by Gate 1 round 2): P3 `keepChatPageOf`/`openChatOf`/`createNewChat`; P5 ownership imports and composer `finally`; P6 `shellGenerationSource` outside a composer; P7 `/multisend`; P8 `db.aiModel`; P9 no Lua model/preset/persona switch; P10 PARTIAL (N6 survey completes it); P11 `alertConfirm`, `alertToast`.

INHERITED FROM GATE 1 and SIZING: store2 config-root passthrough and `setDatabase`; settings-only allowlist; `allowedDbKeys`; composer key handlers; `isChatOnScreen` installed in App; MacroPicker pattern; IME guards; memory panel and ChroMemory key; skill gate; MC-639/126/106 semantics; Lua cannot call commands; survey items O2, O3.

## Open items
No product questions.

For the Orchestrator:
- Dispatch the N6 `src/lib` survey (code-searcher) before S3b: code holding a `chatPage` numeric index across an `await`. S3b entry condition.
- Confirm S4 before S3a, and whether S4 and S3a may overlap.

Artifacts: this file only. No repository writes, no scratch probes, no git or index writes (read-only `git rev-parse`, `git status`, `git log`, `git grep`).
