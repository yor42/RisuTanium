STATUS: PLAN READY

# Slash S3b stage plan addendum v2 (#1402), designer, 2026-12-06

## Summary
- Replaces addendum v1. Still a delta on Gate-1-accepted PLAN.md v4 (S3b, I1-I15, T3b.*, M3b.*) plus A1, A3, A6, the S3a carry-over, the A4 fixes (MC-8371) and the maintainer answers MC-8372..MC-8375. Answers Gate 1 round 1 (F1-F3 SUBSTANTIVE, E1-E11 EDITORIAL); dispositions table at the end.
- Base: origin/main fb8baaebc, worktree `slash-s3b` (only `?? Agents/mc/slash-s3b.md`). Citations are on this base.
- F1/F3 (MC-8374, MC-8373): the reviewer's Simpler path is adopted. A line only *records* its switch onto `RunShared` (when no other line is open page-wide); the creator of `RunShared` (composer, `runTrigger` wrapper, or `processMultiCommand` when called bare) applies it once in its `finally`, gated by a page-wide open-line counter. v1's per-line B7 branch and `deferSwitch` are dropped.
- F2 (MC-8375): `PendingFollowUp.target` is captured at the asking segment; posting and `shared.posted` use it.
- E7 adopted as a fix: an aborted run withdraws the follow-ups it posted (small `commandFollowUps.ts` addition). E5 adopted: the ask re-checks the on-screen rule when answered.
- Split unchanged: coder D (Sonnet) first, then coder B/C (Opus), translator, one Gate 2 (opus-reviewer).
- All tests: DESIGNED, NOT DEMONSTRATED.

## Requirements and scope
In scope: PLAN.md S3b (RunShared, real trigger ask, labelled sources, `/new`, `/chat`, switch rule, trigger follow-ups and the creator drain, help, `/chat` autocomplete); A1; A3 (I10 narrowed: a trigger post never drains by itself; the creator releases on return); A6; the S3a carry-over (quote strip and argument sources for `/persona`, `/preset`, `/model`, `/chat`); A4 sites R1-R5 (MC-8371); MC-8372 (`/chat` to a cold chat fails), MC-8373 (nested line does not switch), MC-8374 (trigger run switches once after the whole run succeeds; typed line at its end; only with no other line open), MC-8375 (follow-up tied to its chat; dropped with the existing not-selected notice after a switch; known limitation).
Out of scope: plugin API v3 index contract (MC-8370, #1434); names containing `"`; S5.

## Approach and stages
By reference to PLAN.md S3b; only the delta is spelled out.

**B1 RunShared (`process/runShared.ts`, new).**
- `RunShared {origin, asks: Set<string>, deniedRun: boolean, failed: boolean, posted: Map<string, {target: ChatTarget, followUp: PendingFollowUp}>, switchTo: {owner, chat} | null}`; `createRunShared(origin)`. `posted` is keyed by `JSON.stringify([chaId, chatId])` (a Set of objects never deduplicates).
- Page-wide open-line counter (F3): module-level `openLines`, with `enterLine()`, `leaveLine()`, `openLineCount()`. Only `processMultiCommand` calls enter/leave, always in try/finally, so the count is balanced on throw.
- `settleRun(shared, outcome: 'ok' | 'failed' | 'aborted')`, the single switch point (F1, MC-8374), synchronous, no `await` inside:
  1. `outcome === 'ok'` and `shared.switchTo`: switch when `openLineCount() === 0`, `switchTo.owner === selectedOwner()`, `isShownChat(shared.origin)` and `openChatOf(...) === 'opened'`; otherwise `alertToast(slashNoticeSwitchSkipped(chatName))`.
  2. `outcome === 'failed'` and `shared.switchTo`: the skip notice naming the chat (an earlier line of a trigger run recorded a switch; a later line failed).
  3. `outcome === 'aborted'`: no switch, no notice.
  4. Then the posted follow-ups: `'aborted'` → `withdrawFollowUp(target, followUp)` for each (E7); otherwise `notifyChatReleased(target)` for each (A3).
- If importing `chatOpen.ts` (which imports `globalApi.svelte`) into `runShared.ts` forms an import cycle with `triggers.ts`, the coder injects the switch applier from the creators instead and notes it; the rule and its order stay as above.
- `CommandLine` gains `shared: RunShared` and `switchTo: {owner, chat} | null`. `CommandContext` gains `shared?: RunShared` and `triggerSource?: {key, kind: 'character' | 'module', name}`. No `deferSwitch` (E8).

**B1a `processMultiCommand` line end (replaces v1 B7).** `const shared = ctx.shared ?? createRunShared(ctx.origin)`, `const own = !ctx.shared`. `enterLine()`; the existing loop and follow-up posting run inside `try`; the result (pipe or false) is kept in a local. In `finally`, before `leaveLine()`, `endLine`:
- aborted (`ctx.signal?.aborted`): nothing.
- result false: `shared.failed = true`; if `line.switchTo`, the skip notice naming it (R21, typed and trigger lines alike; E8).
- result ok and `line.switchTo`: if `openLineCount() === 1` (only this line), `shared.switchTo = line.switchTo` (last one wins); otherwise the skip notice (MC-8373: a line inside another line, whether through `/trigger`, `runtrigger`, or a send that a line started).
Then `leaveLine()`, and when `own`, `settleRun(shared, outcome)`. The early `return false` inside the loop stays and goes through this `finally`.

**B2 Carriage.** `RunTriggerArg` (both variants) gains `shared?: RunShared`. `runTrigger` becomes a thin wrapper around the unchanged body (`runTriggerBody`):
`const own = arg.shared ? null : (arg.origin ? createRunShared(arg.origin) : null); let outcome = 'failed'; try { const r = await runTriggerBody(char, mode, arg, arg.shared ?? own); outcome = arg.signal?.aborted ? 'aborted' : (own?.failed ? 'failed' : 'ok'); return r } finally { if (own) settleRun(own, arg.signal?.aborted ? 'aborted' : outcome) }`.
The wrapper never writes `shared` onto `arg` (M3b.11). The body's own early return is at `triggers.ts:1232`; the returns at 1243, 1247 and 1255 belong to the nested `getLocalVar` (E2). `commandContext(lowLevelAccess)` changes signature to `commandContext(trigger: triggerscript)`, reading `trigger.lowLevelAccess` and adding `shared` and `triggerSource: sourceOf.get(trigger)`; its two callers (`triggers.ts:1552`, `2060`) already hold `trigger`. `runtrigger` and `v2RunTrigger` pass `shared`. `/trigger` in `command.ts` passes `shared: line.shared`. Sends (`sendChat` and its trigger sites) carry no `shared`, so a trigger run a send starts is its own run; the page-wide counter keeps it from switching while a line is open (F3).
Success of a trigger run (MC-8374): the body returned, the signal is not aborted, and no line of the run (any depth, since nested runs share `shared`) returned false. A typed line's success stays its own line's result (R14).

**B3 Labels.** Unchanged from v1: `getLabelledModuleTriggers(subject)`; `getModuleTriggers` = its `.map(e => e.trigger)` (I1); run-local `Map<triggerscript, label>` over the copies (`character:<chaId>`, `module:<id>`).

**B4 Real ask (`process/triggerAsk.ts`, new).** `askTrigger(entry, resolvedLine, {shared, from, subject, signal}): boolean | Promise<boolean>`, checks 1-5 as PLAN.md. Delta:
- No `from` label: silent false (fail-closed).
- `askEach` skips check 3 only; checks 1, 2 and 4 still apply (M3b.23). A yes is stored only when the entry lacks `askEach`.
- No `await` between check 4 and the `alertConfirm` call (E5); `isChatOnScreen` is imported statically.
- After `alertConfirm`: an aborted signal returns false and records nothing. A No records `from.key` in the page set and sets `shared.deniedRun`. A yes counts only if `isChatOnScreen(shared.origin)` still holds when answered (a prompt can wait behind another prompt, `alertPrompts.ts` `askPrompt` queue); otherwise it is handled as check 4: auto-deny toast, nothing stored, no page denial (E5).
- Chat names from resolving `shared.origin` and `subject`; an unresolvable origin is a silent false.
`ShortcutCtx.ask` becomes `(entry, line) => boolean | Promise<boolean>`; every caller awaits the result before testing it (`const yes = await ctx.ask(...)`), never `!ctx.ask(...)` (M3b.50). `command.ts` closure: `true` synchronously for `'user'`, else `askTrigger(...)`. `CommandEntry.askWhen?: (arg) => boolean`; the top-level ask in `runShortcut` runs when `triggerAsk && (askWhen?.(arg) ?? true) && source === 'trigger'`. `memory` gets `triggerAsk: true, askWhen: rebuild`; `rebuildMemory` drops its own `ctx.ask` and shows the engine confirm only for `source === 'user'`. `resetTriggerAsksForTests()`.

**B5 Trigger follow-ups (P12, R17, F2).** `PendingFollowUp` gains `target: ChatTarget`. `postFollowUpCommand` computes `const target = chatKeyOf(ctx.line.subject)` once, uses it for the busy check (skipped when `ctx.source === 'trigger'`) and pushes `{action, source, segment, target}`. `postLineFollowUps(line, signal)` posts each to `followUp.target` and returns the accepted `{target, followUp}` pairs; `processMultiCommand` adds them to `shared.posted`. In `/reroll | /new` the reroll stays on the origin; after the switch the drain drops it with `slashNoticeFollowUpOffScreen` (MC-8375, known limitation). `commandFollowUps.ts` adds `withdrawFollowUp(target, followUp)`: deletes the slot only when it still holds that object.

**B6 Composer.** In the slash branch the composer creates `shared = createRunShared(workHandle.origin)` (declared before `try`, null on the non-slash path) and passes it. A local `switchOutcome` starts `'failed'` and becomes `'ok'` only in the success branch (`commandProcessed !== false`, not the `record.wrote`-only case, `failedAt === null`). At the end of `finally`, after `window.close()`, when `shared` is set: `settleRun(shared, alreadySettled || controller.signal.aborted ? 'aborted' : switchOutcome)`. `window.close()` and `settleRun` run in one synchronous stretch, so every drain microtask they queue sees the switched selection (E1).

**B8 `/new`, `/chat`.** Entries as v1 (`new`: `writes`, `triggerAsk`, `askEach`, `args: []`; `chat`: `writes`, `triggerAsk`, `args: [{name:'name', source:'chat'}]`, `readsName`), chat-only, slashed only.
`/new`:
1. Resolve `line.subject` after the ask; unresolvable → silent `return false` (as `runCommand`'s own resolve-null path; E8).
2. Cold-storage owner → `slashFailArchived`.
3. Empty-subject reuse as v1 (character chat with no messages; group chat whose every message is a member greeting), notice `slashNoticeNewReused(name)`, `switchTo` that chat.
4. Otherwise, synchronously: `open = owner.chats[owner.chatPage]; createNewChat(owner); keepChatPageOf(owner, open)`; `chat = owner.chats[0]` (it carries an id, `characters.ts:88`); `line.hint = {owner, chat}`; `line.subject = createSendSubject(originOf(owner, chat), line.hint)`; `line.ownsWindow = false`; `line.switchTo = {owner, chat}`; `line.subject.mark()`.
`/chat`: `matchName` over the subject owner's chats (label `name`); none or many fail through `pick` with `slashKindChat`; `isArchivedChat(chat)` fails `slashFailColdChat` (MC-8372). An id-less match gets its id first through `fillMissingChatSlotId(chat)` plus `markCharacterForSave(owner.chaId)` (E4; the chat is found in the live owner's list, so the fill is safe); then subject, hint, ownsWindow and switchTo move as for `/new`.

**C Name argument and sources.** `readsName` on `persona`, `preset`, `model`, `chat`: `runCommand` builds the shortcut's `arg` from `rawArg`:
1. trim;
2. if it starts and ends with `"` and is at least 2 long, strip that pair and keep the inside verbatim; otherwise collapse runs of whitespace to one space (E9: the base parser joined tokens with single spaces);
3. empty → pipe;
4. `{{pipe}}`/`{{slot}}` as `commandParser`;
5. `risuChatParser`.
The ask line names the real name (M3b.37). `ArgSourceKind` gains the four kinds; `slashSuggest.ts` `argumentStage` inserts `quotedName(value)` for those kinds only; raw label and ranking; `"`-names left out. `SlashSuggest.svelte` providers: personas (`DBState.db.personas`), presets (`DBState.db.botPresets`), models (`getModelList()` names), chats (`owner.chats` without `isArchivedChat` chats, E10; widen the `owner` prop to `chats?: readonly Pick<Chat, 'name' | 'message'>[]`). No provider writes or starts a load (I11, T2.5).

**D A4 fixes (MC-8371).**
- R1: `const target = chat` captured before `await alertChatOptions()` in both cases.
- R2: `exportChat(chat: Chat)`. At entry, synchronously: `selectedID = get(selectedCharID)`, `owner = DBState.db.characters[selectedID]`; return if `!owner.chats.includes(chat)`. After the dialogs: return if `DBState.db.characters[selectedID] !== owner || !owner.chats.includes(chat)`. Folder lookup reads `owner.chatFolders`; file name and task subtitle read `owner.name`. The existing `getCurrentChat() !== passChat` checks and `subject.resolve()` checks stay unchanged, so the T8 rows (`characters.exportChatModuleWait.svelte.test.ts` "post-fix T8 identity change": selection, currentPage, chatSlot, characterSlot) keep failing closed and must not be weakened (E3). Callers pass the chat object.
- R3: capture `owner` and (local mode) `chat = owner.chats[owner.chatPage]` before the picker; after it return if `!characters.includes(owner)` or (local) `!owner.chats.includes(chat)`, before any push.
- R4: before the loop `owner`, `chat`; `fillMissingCharacterInstallIds(owner)` (fills a missing `chaId` and chat ids, never touching present ones) and mark for save when it filled; then `origin = originOf(owner, chat)`. Each iteration pushes through `writeAt(origin, ...)` and calls `sendChat(i, {origin, originHint: {owner, chat}})` (E4: an id-less shown chat still works).
- R5: `const chat = group.chats[group.chatPage]` before the first await; push only if `group.chats.includes(chat)`; the member is added either way.

**Stages.** Dispatch 1 (coder, Sonnet): D plus its tests and the existing-test ripple. Dispatch 2 (coder, Opus; critical contracts: subject resolution, ask enforcement, follow-up targets): B1-B8 and C plus tests and en keys. Translator for the 7 locales. Then reproducer-on-base runs, mutants, Gate 2. D is disjoint and independent; landing it first means no commit carries `/new` with the A4 hazard. One writer at a time.

## Expected files
Application:
- new `src/ts/process/runShared.ts`, `src/ts/process/triggerAsk.ts`;
- `src/ts/process/command.ts`, `commandShortcuts.ts`, `commandRegistry.ts`, `commandFollowUps.ts` (`withdrawFollowUp`; changed since v1), `triggers.ts`, `modules.ts`, `composerActions.svelte.ts`, `slashSuggest.ts`;
- `src/lib/ChatScreens/SlashSuggest.svelte`;
- D: `src/lib/SideBars/SideChatList.svelte`, `src/ts/characters.ts`, `src/lib/ChatShell/sidebar/ShellSidebar.svelte`, `src/lib/ChatShell/ThisChatSheet.svelte`, `src/lib/Others/ChatList.svelte`, `src/ts/process/lorebook.svelte.ts`, `src/ts/process/devToolActions.ts`, `src/ts/process/group.ts`.

Locales: `src/lang/en.ts` plus `ko, cn, de, es, ja, vi, zh-Hant`. Keys: `slashDescNew`, `slashDescChat`, `slashKindChat`, `slashFailArchived`, `slashFailColdChat`, `slashNoticeNewReused`, `slashNoticeSwitchSkipped`, `slashAskTrigger`, `slashAskActsOn`, `slashSourceCharacter`, `slashSourceModule`, `slashNoticeAutoDenied`. No key added since v1.

New tests: `src/ts/process/tests/slashS3b.{ask,newChat,followUps,names,switch}.test.ts`, `slashS3b.composer.svelte.test.ts`; `src/lib/ChatShell/ShellComposer.slash.svelte.test.ts` (argument sources); D: `src/lib/SideBars/SideChatList.duplicateTarget.svelte.test.ts`, `src/ts/characters.exportChatTarget.test.ts`, `src/ts/process/tests/lorebook.importLoreBook.target.test.ts`, `src/ts/process/tests/groupAddCharTarget.test.ts`, new rows in `src/ts/process/devToolActions.test.ts`.

Existing-test edits:
- `slashS3a.failure.test.ts` T3a.13 (interim; replaced by T3b.8/T3b.11) and the `interimAsk` import; `slashS1.registry.test.ts` (entry count, if pinned).
- exportChat ripple, 13 files, 22 lines (`git grep "exportChat("` over tests plus the three assertions; E3): `characters.exportChat{Cancel,MemberNames,Names,Notice,PlainHttp,Sanitize,Task}.test.ts`, `characters.exportChatModuleWait.svelte.test.ts` (`r.exportChat(page)`), `characters.exportChatTargetModules.svelte.test.ts` (`r.exportChat(page)`), the mocks typed `(page: number)` in `ThisChatSheet.svelte.test.ts` and `ThisChatSheet.locale.svelte.test.ts`, and the assertions `ThisChatSheet.svelte.test.ts` `toHaveBeenCalledWith(0)`, `ShellSidebar.cancelOnSwitch.svelte.test.ts` `(1)`, `ChatList.iconNames.svelte.test.ts` `(0)`. Other test files that only mock `exportChat: vi.fn()` (about 20) are untouched.

## Invariants and compatibility
I1-I15 as PLAN.md, I10 narrowed (A3). I8 is now enforced by the page-wide counter: no switch while any line is open on the page. Added:
- I16: a name command's argument is `rawArg` with one surrounding quote pair stripped; unquoted, whitespace runs collapse to one space, so an unquoted name without `=` resolves as before.
- I17: the five A4 sites act on the chat they started for, or do nothing.
- I18: no command writes to a cold-storage chat through `/chat` (MC-8372).
- I19: one switch per run, applied only by the creator of `RunShared`, only after its outcome is ok, only with no line open page-wide; the last recorded target wins (MC-8374).
- I20: a follow-up acts only on the chat that was the subject at its own segment, or is dropped with a notice (MC-8375).
- I21: the open-line counter returns to its prior value whenever `processMultiCommand` exits (return, false or throw).
No persisted type changes: no `.bin`, store2 or MC-350 surface. `getModuleTriggers` output and upstream lines byte-identical (I1). Id fills (`/chat`, R4) use the existing fill helpers and mark for save, as `beginWork` does.

## Acceptance scenarios
A7, A9, A10 of PLAN.md, plus:
- A7b: quoted and unquoted name arguments; argument autocomplete for the four commands.
- A7c: a typed follow-up after `/chat` or `/new` runs on that chat; a follow-up asked before the switch stays on its own chat and is dropped after the switch.
- A7d: a trigger run with several `/new`/`/chat` effects asks for each, switches once at its end to the last target, and not at all when a line of the run failed or another line is open.
- A15: the A4 sites under `/new` and `/chat`.
Known limitations recorded: MC-8375 drop after a switch; a background chat's trigger run that ends while any other line is open skips its switch with the notice (rare, announced); a start-trigger `/new` switches at its run end while the reply is still to come in the origin chat (writes go by origin).

## Required tests
T3b.1-T3b.16 kept as in PLAN.md, with these amendments:
- T3b.8: a yes skips the engine confirm; typed rebuild still confirms.
- T3b.9: trigger `/chat "a=b"` then `/chat "c=d"` in one run give two prompts; after a No in the run, a later `/new` does not prompt (M3b.23).
- T3b.11: a No row for each asking entry (`/persona`, `/preset`, `/model`, `/chat`, `/new`, `/reroll`, `/continue`, rebuild): no state change, no chat created, no follow-up posted (E5, M3b.50).
- T3b.12: trigger plain `/memory` never asks; a trigger context without a label is denied silently.
- T3b.13: base failure is the S3a busy refusal and the interim false.
- T3b.14 reading: during the run `chatPage` names the origin chat and the reply lands there; at the run end the switch follows `settleRun`.
- T3b.16: origin off screen, trigger `/new | /persona x`: no prompt at all (M3b.23).

| id | scenario | class | pre-fix base fb8baaebc, expected failure | fixture |
|---|---|---|---|---|
| T3b.17 (R31, MC-8374) | output trigger, origin shown, effect 1 `/new`, effect 2 `/new`: two prompts, two chats; during effect 2 the origin is still shown; `openChatOf` called once, after the run, with the second new chat; a `/model x` effect repeated: one prompt | R | no prompt (interim false; `/new` unknown), no chat | two-effect trigger through `risuChatParser`, confirm spy answering yes, `installChatOnScreen`, real `createNewChat`/`keepChatPageOf` |
| T3b.17a (A1) | one run: effect A `/persona x \| /new`, effect B `/persona x \| /new \| /echo b`: one persona prompt and two `/new` prompts (3 total), two chats; effect `/persona x \| /persona y`: two prompts | R | no prompt | same |
| T3b.18 | `/persona "My P"`, `/preset "a\|b"`, `/model "x=y"`-named model, `/chat "x=y"` resolve; `/persona ""` no-name fail; `{{char}}` and pipe fallback resolve | R | quoted forms fail `slashFailNoMatch`; `"x=y"` fails `slashFailNoName` | lists with spaced, piped, `=` names |
| T3b.18g | unquoted `/persona My P`, `/persona My  P` (two spaces), `/preset Alpha` resolve | G (passes before and after) | n/a | same |
| T3b.19 | argument stage lists names for the four; spaced or piped name inserts quoted with raw label; `"`-names absent; a cold chat absent from `/chat`; `/trigger` values stay unquoted | R (lists), G (trigger part) | no listbox | ShellComposer and SlashSuggest harness, real `suggest`, a chat whose first message starts with `coldStorageHeader` |
| T3b.20 | accept a quoted persona, send the line: persona changes, nothing sent | R | line sent | ShellComposer + composer harness |
| T3b.21 | help tail lists `/new`, `/chat [name]` in en and ko | R | no headings | n/a |
| T3b.22 | typed `/chat b \| /continue`: switch to b, then `sendContinue` once on b; `/new \| /reroll` targets the new chat | R | `/chat` unknown, line sent | composer harness; spies on `openChatOf` order and runners |
| T3b.23 (MC-8373) | composer `/trigger t` where `t` runs `/new`: chat created; shown chat unchanged during and after the line; skip notice names it | Gn | n/a (`/new` unknown) | trigger `t` |
| T3b.24 | trigger rebuild/`/model` prompt aborted: source not denied, next run prompts | Gn | n/a | AbortController |
| T3b.25 | `/chat <cold chat>`: `slashFailColdChat`, no switch, no write, draft back | R | `/chat` unknown, line sent | cold pointer chat |
| T3b.26 (R1) | options dialog open, `chats.unshift`, duplicate/bind act on the clicked chat | R | act on the neighbour | SideChatList harness, deferred `alertChatOptions` |
| T3b.27 (R2) | `exportChat(chat)`, first `alertSelect` open, unshift, character switch, confirm JSON: file holds the clicked chat and its name starts with the clicked owner's name, folders from that owner (E6); a chat removed before the call exports nothing | R | file holds the neighbour (base: the test passes the click-time index) | real `exportChat`, `exportChat*.test.ts` mocks, `downloadFile` spy |
| T3b.28 (R3) | local import: picker open, unshift, pick: the clicked chat's `localLore` grows; global import during a character switch lands on the original owner; chat deleted: no write, no throw | R (first two), Gn (delete) | wrong chat overwritten | as `lorebook.importLoreBook.cancel.test.ts` |
| T3b.29 (R4) | autopilot of 2, `chatPage` moved during send 1: message 2 in the first chat, `sendChat` gets its origin; unshift during send 1 keeps passing | R (move), G (unshift) | other chat; no origin | `devToolActions.test.ts` harness, deferred `sendChat` |
| T3b.30 (R5) | `alertConfirm` open, `chatPage` moved: greeting in the click-time chat; that chat deleted: no greeting, member added | R, Gn | other chat | as `groupAddColdMember.test.ts` |
| T3b.31 (MC-8374, R21) | (a) trigger effect `/new \| /chat zz`: line fails, notice names the created chat, no switch; (b) effect 1 `/new` (yes), effect 2 `/foo`: no switch at run end, notice names the created chat; (c) typed `/new \| /chat zz` as T3b.6 | Gn ((a), (b)), R ((c), base: line sent) | (c) `/new` unknown, line sent | two-effect trigger |
| T3b.32 (F2, MC-8375) | typed `/reroll \| /new`: the reroll slot is the origin's; after the switch it is dropped with `slashNoticeFollowUpOffScreen`; `regenerateNewest` never called; the new chat has no new message. Trigger `/chat b \| /reroll \| /chat c`: slot is b's; `/continue \| /chat b \| /chat c`: slot is the origin's | Gn | n/a (`/new`, `/chat` unknown) | composer harness, `hasFollowUp` per chat, runner spies |
| T3b.33 (F3) | typed `/multisend hi` on the shown origin; the send's output trigger runs `/new` (yes): chat created; the shown chat never changes during or after the composer line; the skip notice names the chat; `openLineCount()` is 0 afterwards | Gn | n/a | composer harness; `sendChat` stub that calls `runTrigger(char, 'output', {chat, origin, signal})` with the same argument shape as the real output site (no `shared`, MC-329) |
| T3b.34 (E5) | another prompt open; trigger `/persona x` queued; the user switches chat; first prompt answered; trigger prompt answered yes: auto-deny toast, persona unchanged, nothing stored (next run prompts) | Gn | n/a | real `askPrompt` queue, `installChatOnScreen` |
| T3b.35 (E7) | composer `/trigger t \| /multisend x` where `t` runs `/reroll` (yes) and the deferred send is pending; Stop: no slot remains for the chat, `regenerateNewest` never called | Gn | n/a | composer harness, deferred `sendChat` |
| T3b.36 (E4) | `/chat b` where b has no id: id filled, owner marked, switch to b at the line end; autopilot on an id-less shown chat: ids filled, `sendChat` gets an origin | R | `/chat` unknown, line sent; autopilot `sendChat(i)` without origin | id-less chat object in the owner's list |

Guard for every S3b file: `afterEach` asserts `openLineCount() === 0` (I21; G).
Fixtures follow MC-329 as PLAN.md requires: trigger lines are effect values through `risuChatParser`, `installChatOnScreen` installed, real `createNewChat`, `keepChatPageOf`, `matchName`, `askPrompt`.

## Mutants to kill
M3b.1-M3b.22 kept. M3b.20 = "an `askEach` yes is both stored and consulted" [T3b.17: one `/new` prompt and one chat instead of two; T3b.17a: two prompts instead of three].
- M3b.23 (re-derived, A1): the `askEach` path skips checks 1, 2 and 4 as well as 3 (an early `if (entry.askEach) return confirm`) [T3b.9: a `/new` after a No prompts, one extra prompt; T3b.16 off screen: one prompt instead of none].
- M3b.24 (re-derived, A1): memo key = whole effect line [T3b.17a: two persona prompts instead of one (4 total instead of 3); `/persona x \| /persona y`: one prompt instead of two].
- M3b.25: trigger follow-up keeps the busy refusal [T3b.13].
- M3b.26: missing label allowed [T3b.12 label row].
- M3b.27: abort recorded as No [T3b.24].
- M3b.28 (redefined, MC-8373): a nested line records its switch onto `shared` (carried up to the creator) [T3b.23: switches after the line].
- M3b.29 (redefined, E1): the switch applied after an `await` that follows the release of the posted follow-ups [T3b.22: `/continue` dropped with the off-screen notice, `sendContinue` not called].
- M3b.30: `askWhen` ignored for `/memory` [T3b.12].
- M3b.31: trigger rebuild keeps the engine confirm after a yes [T3b.8].
- M3b.32: no quote strip [T3b.18].
- M3b.33: name = first `cutSlashArgs` token [T3b.18g].
- M3b.34: name read from `arg` [T3b.18 `"x=y"`, T3b.5].
- M3b.35: quoting applied to trigger values [T3b.19 trigger part].
- M3b.36: values inserted unquoted [T3b.20].
- M3b.37: ask line built from `arg` for `readsName` [T3b.9].
- M3b.38: R1 captured after the await [T3b.26].
- M3b.39: `exportChat` reads the owner after the dialogs [T3b.27 file name and folders].
- M3b.40: `importLoreBook` writes by index [T3b.28].
- M3b.41: autopilot re-reads the selection per iteration [T3b.29].
- M3b.42: `addGroupChar` reads `chatPage` at push [T3b.30].
- M3b.43: `includes` guard removed in R3/R5 [T3b.28/T3b.30 delete rows].
- M3b.44: `/chat` accepts a cold chat [T3b.25].
- M3b.45 (F1): the switch applied at each effect line's end [T3b.17: effect 2 auto-denied, one prompt and one chat].
- M3b.46 (F1): first recorded target wins [T3b.17: `openChatOf` gets the first new chat].
- M3b.47 (F1): a trigger run switches although a later line failed [T3b.31(b)].
- M3b.48 (F2): follow-up target read from `line.subject` at line end [T3b.32: `regenerateNewest` runs on the new chat].
- M3b.49 (F3): open lines counted per `RunShared` [T3b.33: the shown chat changes during the line].
- M3b.50 (E5): ask result tested without `await` [T3b.11 No rows: state changes].
- M3b.51 (E5): no on-screen re-check when answered [T3b.34: persona changes].
- M3b.52 (E7): an aborted run releases its posted follow-ups instead of withdrawing them [T3b.35: `regenerateNewest` called].
- M3b.53 (E9): unquoted name not collapsed [T3b.18g two spaces].
- M3b.54 (E10): cold chats listed by the `/chat` provider [T3b.19 cold row].
- M3b.55 (E4): `/chat` does not fill a missing id [T3b.36: no switch, line fails].
- M3b.56 (E8): a failed trigger line with `switchTo` shows no notice [T3b.31(a)].

## Risks and trade-offs
- R-m, R-n as PLAN.md.
- R-o: the single ask point sits before name matching, so trigger `/preset zz` prompts, then fails with a toast. Kept.
- R-p: a trigger prompt holds the send pipeline (R12).
- R-q: `settleRun` does not call `abandonPendingSwitch`; a user's pending switch to another character wins (the owner check then skips with the notice).
- R-r: the folder-list sibling of R1 reads its each item after an await; safe for `/new`, not fixed.
- R-s: the exportChat signature change edits 13 existing test files (E3); keeping the index would leave the `ThisChatSheet` one-tick gap open.
- R-t: empty-group test compares greeting text; a reply identical to a greeting counts as empty.
- R-u: `getModelList` provider loads the model list with the engine on first slash.
- R-v: the counter is page-wide module state. A leak (impossible through try/finally, guarded by I21's `afterEach`) would turn every switch into a notice, never into a wrong switch.
- R-w: a follow-up asked before a switch is dropped after it (MC-8375, known limitation); this also covers a trigger `/reroll` posted by an earlier effect when the run ends with a switch.
- R-x: a background chat's trigger run that ends while another line is open skips its switch with the notice; and a prompt can still be shown for an origin that went off screen while it waited, but its yes is discarded.
- R-y: a start-trigger `/new` switches at its run end while the reply still lands in the origin chat (writes go by origin; T3b.14 reading).

## Finding dispositions
| id | disposition | where |
|---|---|---|
| F1 | ADDRESSED (MC-8374, Simpler path) | B1 `settleRun`, B1a, B2, B6; I19; T3b.17, T3b.17a, T3b.31; M3b.23, M3b.24 re-derived (each changes a prompt count; M3b.20 also changes the chat count), M3b.45-M3b.47 |
| F2 | ADDRESSED (MC-8375) | B5; I20; T3b.32; M3b.48; known limitation R-w |
| F3 | ADDRESSED | B1 counter, B1a, B2 note on sends; I8/I21; T3b.33; M3b.49; R-x |
| E1 | ADDRESSED: M3b.29 redefined as an `await` between the release and the switch | B6, M3b.29 |
| E2 | ADDRESSED: citation fixed, `commandContext(trigger)` signature change named | B2, P5 |
| E3 | ADDRESSED: ripple is 13 files; T8 rows stay valid and must not be weakened | Expected files, D R2 |
| E4 | ADDRESSED: `/chat` fills the id; R4 fills ids before `originOf` | B8, D R4, T3b.36, M3b.55 |
| E5 | ADDRESSED: await rule, No rows, no await before the confirm, answer-time re-check | B4, T3b.11, T3b.34, M3b.50, M3b.51 |
| E6 | ADDRESSED: T3b.27 asserts file name and folders | T3b.27, M3b.39 |
| E7 | ADDRESSED: aborted run withdraws its posted slots | B1 step 4, B5 `withdrawFollowUp`, T3b.35, M3b.52 |
| E8 | ADDRESSED: `deferSwitch` gone; R21 notice for trigger lines; `/new` unresolvable is a silent false | B1a, B8, T3b.31(a), M3b.56 |
| E9 | ADDRESSED: whitespace collapse in the unquoted case | C step 2, T3b.18g, M3b.53 |
| E10 | ADDRESSED: cold chats left out of the `/chat` list, as `"`-names are | C, T3b.19, M3b.54 |
| E11 | ADDRESSED: T3b.17a has two `/new` | T3b.17a |

## Premises
| # | Premise | Status | Evidence (fb8baaebc) |
|---|---|---|---|
| P1 | `processMultiCommand` builds `CommandLine` once; the loop returns false early; follow-ups post after the loop | REOPENED | `command.ts:132-169` |
| P2 | ask call sites, key = own segment | INHERITED FROM v1 (Gate 1 confirmed) | `commandShortcuts.ts:267`, `:159`, `command.ts:236` |
| P3 | `noteWrite` before any await and the ask | REOPENED | `command.ts:199-203` |
| P4 | nested start sites; `commandContext` callers hold `trigger` | REOPENED (callers) | `triggers.ts:1205-1220`, `1550-1557`, `1563-1586`, `2058-2065`; `command.ts:469-491` |
| P5 | body has one early return (1232); final return 3029; a wrapper is needed | REOPENED (1232), INHERITED (3029) | `triggers.ts:1228-1233` |
| P6 | `createNewChat` unshifts a chat with an id | REOPENED | `characters.ts:86-110` |
| P7 | `openChatOf` selected owner by identity, synchronous; `keepChatPageOf` any owner | REOPENED | `chatOpen.ts:48-72` |
| P8, P11, P15-P17, P19, P20 | as v1 | INHERITED FROM v1 / SIZING | v1 table; Gate 1 confirmed P8, P11, P16, P17, P19 |
| P9 | composer success branch returns inside `try`; `finally` ends with `window.close()` | REOPENED | `composerActions.svelte.ts:432-446`, `537-564` |
| P10 | listener queues a microtask drain; drain needs the target selected; slots hold the posted object | REOPENED | `commandFollowUps.ts:61-63`, `70-83`, `94-114` |
| P12 | busy refusal in `postFollowUpCommand`; `PendingFollowUp` has no target; `postLineFollowUps` posts to final subject | REOPENED | `commandShortcuts.ts:24-29`, `188-197`, `285-289` |
| P13 | `askPrompt` queues behind an open prompt, no "shown" hook; abort answers `''` | REOPENED | `alertPrompts.ts:203-234`; `alert.ts:443-450` |
| P14 | parser joins tokens with single spaces, moves `=` tokens out; `rawArg` keeps the text | REOPENED | `command.ts:541-570` |
| P18 | A4 sites R1-R5 still present | REOPENED for R2 (`characters.ts:401-531`, owner name at 486/506/519, folders 497) and R4 (`devToolActions.ts:109-127`); others INHERITED FROM v1 | |
| P21 | typed `/multisend` awaits `sendChat` with no `shared` while its line is open | REOPENED (`command.ts:411-436`); send trigger sites INHERITED FROM GATE 1 (`index.svelte.ts:721,890,2019,3408,3592`, `request.ts:353,372`) | |
| P22 | `originOf` returns null for an id-less chat; `fillMissingChatSlotId` and `fillMissingCharacterInstallIds` fill only missing ids | REOPENED | `chatOrigin.ts:54-64`; `chatIds.ts:60-75` |
| P23 | `isArchivedChat` = first message starts with `coldStorageHeader` | REOPENED | `chatListModel.ts:97-101` |
| P24 | exportChat test call sites | REOPENED | `Grep "exportChat\("` over `*.test.ts`: 22 lines in 13 files incl. three `toHaveBeenCalledWith` assertions (COMPLETE for that pattern) |

## Open items
- None blocking. OQ1 and OQ2 answered (MC-8372, MC-8373); F1 and F2 product choices answered (MC-8374, MC-8375).
- If the reviewer or the Orchestrator treats E10 (leave cold chats out of the `/chat` list) or E7 (withdraw on Stop) as a product choice rather than an error-behaviour detail, ask the maintainer; the recommended options are the ones planned.
- No location survey needed. Device row D3b still owed (PLAN.md); add to it: an output trigger with two `/new` effects asks twice and switches once at the end.

## Artifacts
- This file only. No repository writes; no commands beyond reads and greps.
