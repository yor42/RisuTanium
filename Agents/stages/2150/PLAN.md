STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# Iris follow-up batch plan (irisfu): #2766 #2769 #2770 #2771 #2755 #2789

Designer plan, revision 1, 2026-12-23. The intended path was `C:\Projects\RisuAI\.claude\worktrees\irisfu\Agents\stages\2150\PLAN.md`. The write-guard hook refused that write (the designer role gets no repository grant), so this copy is in %TEMP%. The Orchestrator copies it into the worktree.

Worktree base 99d2fa609. origin/main is now 8a4d4d5ee, and `git diff --stat 99d2fa609 origin/main` shows no change to any file this plan touches (only `ScheduleRunCard.svelte` and its test under the listed directories). One same-area batch (MC-14550): one Gate 1, one implementation, one Gate 2, one PR (`Closes #2766, closes #2769, closes #2770, closes #2771, closes #2755, closes #2789`).

## Summary
- Tier 2, because #2755 changes a security-enforcement point (conversation read grants). Gate 1 and Gate 2 go to opus-reviewer for that contract. The other five items are Tier 1 in size and ride along.
- #2789 root cause (traced): the side-chat layer registers a pattern shell. `registerShell` holds a modal layer, so `ToastHost` pauses, drops to `--pattern-z-layer - 1` (59) and goes inert under the layer's opaque full-screen root (60). The pause was designed for dialogs whose toast stays visible behind a scrim. Fix: the layer's shell stops pausing toasts and still counts as a modal layer.
- #2755: the fast-forward's `utilityAssistants` field step gets an `after` hook. The hook keeps only the grants of assistants the new list holds as readable and reading. No persisted-format change.
- #2766: a reactive busy line on the delete card through the existing `isGeneratingIn` (reply registrations, version-tracked).
- #2769 finding: the stub chat count is cheap (`coldStubChatCount`). The stub asset count is not: the page's stub has no asset list, and the shard entry's `al` is a store unit behind an async read. The card shows chats only. Shared-cause defect found: the resident asset count leaves out hash-named assets (PQ-4).
- #2770: an engine refusal before any write, plus disabled buttons and one line. The engine refusal also closes a latent defect: a field card in a format-read-only conversation edits the character, then its outcome write is refused.
- #2771 needs a product choice: name-free wording (no format change, recommended) or a name stored on the decided item (persisted card format).
- 6 open product or scope questions (PQ-1..PQ-6), each with a recommendation. Each one blocks only its own item.

## Requirements and scope
- In scope: the six issues as filed, plus PQ-3 and PQ-4 if the maintainer answers "Include in this PR". Not in scope: #2786 (MC-15610 scope cut, background only).
- Rulings in force:
  - Product rulings: MC-15570, MC-15572.
  - MC-15571: known limit, unchanged.
  - Scope cuts whose deferred part is planned here: MC-15573 (#2766) and MC-15460 (#2755).
  - MC-15054/15059, by reference through E9.
  - MC-14640: no guard refuses a plugin-added provider. Nothing here touches providers.
- Expected workflow:
  - The person applies an Iris create or delete card in the side chat and sees and can press the Undo toast within its window.
  - A delete card says when a reply is being written for its character.
  - A stub's delete card shows its chat count.
  - A card in a read-only conversation says why it cannot be applied.
  - A decided card whose character is gone no longer reads "(unnamed)".
  - On a Node session, page A's conversation-long grants end when page B's reading-off or Iris-off reaches A.
- Known limitations kept:
  - An off-then-on of reading inside one sync pass is missed. A reads epoch would be a persisted-format change (MC-15460).
  - Grants live only in page memory.
  - A `work`-kind registration (a take, a tree edit) shows no busy line. Such registrations are not reactive by design (chatOrigin's registration note).

## Approach and stages
One coder, staged commits in this order: S1 #2789, S2 #2755, S3 #2766 + #2769, S4 #2770, S5 #2771 (after PQ-2), S6 locales (translator).

**S1 #2789** (`src/lib/Nexus/pattern/modalLayers.svelte.ts`, `patternFocus.ts`, `ToastHost.svelte`, `src/lib/SideChat/SideChatLayer.svelte`)
- `holdModalLayer(options?)` takes an option, working name `{ pausesToasts?: boolean }`, default true. The module keeps a second plain count and a `$state` mirror of the layers that pause toasts, with a new reactive reader (working name `toastPausingLayerOpen()`). `modalLayerOpen()` and `modalLayerCount()` are unchanged, so `HomeShell`'s `latticePaused` still pauses behind the side chat.
- `registerShell(token, element?, options?)` passes the option through. `SideChatLayer`'s `registerShell({})` call becomes `registerShell({}, undefined, { pausesToasts: false })`. The shell stays topmost for keys, Back and Escape.
- `ToastHost`: `host.pauseWhile(() => toastPausingLayerOpen())`. The task toast's Open guard keeps `modalLayerOpen()`: a task card does not open over the side chat (unchanged behaviour, guard row).
- Result: with the layer open and no dialog, the stack is unpaused at `--pattern-z-toast` (61, above the layer's 60), pressable, with timers running. A dialog or sheet opened inside the layer still pauses toasts through its own default shell. An alert still suspends the stack through `covered`. `src/styles.css` and `pattern-tokens.css` are untouched.
- PQ-3: `quickChat/compactController.svelte.ts` `show()` registers the same kind of opaque full-screen layer (`QuickChatCompact.svelte`, z `--pattern-z-layer`), so it covers toasts the same way. The fix there is the same one-argument change.

**S2 #2755, critical contract** (`src/ts/process/mcp/appdata/appDataSessionGrants.ts`, `src/ts/storage/store2/fastForward/prepare.ts`)
- The leaf gains `retainConversationGrants(keep: (assistantId: string) => boolean): void`. It deletes each entry whose assistant fails `keep`, and a `keep` that throws deletes that entry (fail-closed). The leaf still imports nothing.
- `prepareFastForward`'s `takeField(name, value)` is used by `config.take` and by a conflict answered `theirs`. When `name === 'utilityAssistants'`, the pushed field step carries `after`. `after` reads the live `db.utilityAssistants` through the node-safe leaf `assistantRead.ts:readAssistants` and calls `retainConversationGrants(id => some view is readable && view.id === id && view.readsAppData)`. An absent assistant, an unreadable record or `readsAppData` not true ends that assistant's grants. This matches the record half of `utilityConversation.readsAppDataFor`.
- `after` runs through `apply.ts:runAfter` only after every step verified, the oracle held and the encoder moved (`fastForward/index.ts` `run`). A parked, deferred, conflicted or oracle-undone pass clears nothing. That is acceptable: the next pass that lands clears.
- `prepare.ts` gains two imports: `appDataSessionGrants` (no imports) and `assistantRead` (imports only `characterMetaRefs`, which `prepare.ts` already imports). No `platform.ts`, no page store. Node-safe.
- Unchanged: `setAssistantReadsAppData`'s clear, the `stillAllowed` latch, and `grantForConversation`'s re-check.

**Changed contract and failure scenarios (#2755).**
- Contract: the clearing of conversation-long read grants, a security-enforcement point (MC-912 class).
- F1 (fixed): page B turns X's reading off. A takes the fast-forward with no run live. A later send on A reads X's granted characters without asking again, until a run's `stillAllowed` observes the off.
- F2 (fixed): B removes X, or Iris is turned off. The same as F1.
- F3 (accepted, MC-15460): B turns reading off and on again before A syncs, and A never sees the off.
- F4 (guarded against): the hook clears grants on a pass that is later undone. That is the safe direction, and the hook runs only on a landed pass anyway.
- F5 (guarded against): the hook widens grants. It cannot, because the leaf only deletes.

**S3 #2766** (`src/lib/Utility/IrisLifecycleCard.svelte`)
- For `read.kind === 'live-delete'`, derive `writing = isGeneratingIn({ chaId: read.item.target.id })` (narrowed on `target.k === 'character'`) from `src/ts/process/chatOrigin.ts`. It reads `readReplyVersion()`, so it re-runs when a reply registration starts or ends. Do not use `hasWorkIn`, which is not reactive.
- While `writing`, show one line in the facts box with key `iris.hybridCardDeleteWriting`, and add its id to Apply's `aria-describedby`. Apply stays enabled: the trash path stops the work, as manual trash does (E5 R8, MC-15572 by analogy). No new `data-part`; tests use `data-testid`.

**S3 #2769** (`src/lib/Utility/IrisTurnCards.svelte`; PQ-4 also touches `src/ts/iris/irisLifecycleProposal.ts`)
- In the not-resident delete branch, under the title, add a line from key `iris.hybridCardDeleteChats`. Its value comes from a helper `stubChats(chaId)` beside `stubName`, which reads the slot live and calls `coldStubChatCount` (`src/ts/process/coldCharacter.ts`, which imports only types). A store2 stub carries `coldVersion` 3 and `coldChatCount = entry.chats.length` (`codec/stub.ts:stubFromEntry`). An upstream-made stub falls back to `chats.length`, the same number the library grid shows.
- Finding (decision-critical): no cheap stub asset count exists. The stub slot carries no asset fields (`stubFromEntry`), and the entry's `al: ListRef` is a type-15 unit that needs an async store read. Showing assets would mean reading units for a display line. So the card shows chats only (PQ-6 covers the wording).
- PQ-4, shared cause: `deleteFactsOf` returns `deriveCharacterAssets(slot).l.length`, which counts literal names only. `AssetRefCollector.add` puts every `<64 hex>.<ext>` name, which is the shape the app's asset writer produces (`syncNativeFake.hashName`), into `h`. So a typical character shows "assets: 0". The fix is `l.length + h.length / HASH_STEM_CHARS` (`format/assetRefKey.ts`).

**S4 #2770** (`src/ts/iris/irisCardApply.ts`, `src/lib/Utility/IrisTurnCards.svelte`)
- Engine: `applyHybridCard` and `discardHybridCard` return `{ kind: 'ignored' }` before any load or write when `readOnlyReason(getSavedConversation(conversationId))` is not null (`conversationModel.ts`). This is the same predicate `writeIrisCardOutcome` refuses on. No new result kind.
- Traced latent defect: today the field path (`applyIrisProposal`) writes the character before `decide`. In a format-read-only conversation the outcome write is refused, so the character is edited and the card stays pending (and then reads `changed`). The lifecycle path is already safe (outcome first).
- UI (PQ-1 option A): `IrisTurnCards` derives `readOnly` with the same predicate inside its read effect. It passes `running={running || readOnly}` to the three card components, which disables Apply and Discard. The state-row Discard gets `disabled={readOnly}`, and Open and Load stay usable. One line per turn's card group uses key `iris.hybridCardsReadOnly`. Card components are unchanged.

**S5 #2771** (`src/ts/process/utility/conversations/irisCardNote.ts`, after PQ-2)
- Option B (recommended): `lifecycleOutcomeText` picks name-free keys when the subject has no slot. For applied items that is `lifecycleSubjectState(...) === 'gone'`. For a discarded delete it is no slot with the target chaId. The keys are `iris.noteCreatedGone`, `iris.noteDeletedGone` and `iris.noteDeleteDiscardedGone`. The text is also the model's `[Note]`. No stored change.
- Option A: `decidedItem` stores `parts.name`, cut so the decided item stays within the pending size plus `IRIS_CARD_RESERVE_BYTES` (128). This is a persisted card-format change and contradicts `irisCards.ts`'s "labels and outcome, never the text". It is not small, so it would need an opus-reviewer format review.

## Expected files
- Coder (single application writer), source:
  - `src/lib/Nexus/pattern/{modalLayers.svelte.ts,patternFocus.ts,ToastHost.svelte}`
  - `src/lib/SideChat/SideChatLayer.svelte`
  - [PQ-3] `src/ts/quickChat/compactController.svelte.ts`
  - `src/ts/process/mcp/appdata/appDataSessionGrants.ts`
  - `src/ts/storage/store2/fastForward/prepare.ts`
  - `src/lib/Utility/{IrisLifecycleCard.svelte,IrisTurnCards.svelte}`
  - [PQ-4] `src/ts/iris/irisLifecycleProposal.ts`
  - `src/ts/iris/irisCardApply.ts`
  - `src/ts/process/utility/conversations/irisCardNote.ts`
  - `src/lang/en.ts`
- Coder, tests:
  - `src/lib/SideChat/tests/SideChatLayer.svelte.test.ts` (or a new `SideChatLayer.toast.svelte.test.ts`)
  - `src/lib/Nexus/pattern/{modalLayers.svelte.test.ts,ToastHost.overlayPause.svelte.test.ts}`
  - `src/ts/process/mcp/appdata/tests/appDataSessionGrants.test.ts`
  - new `src/ts/storage/tests/store2/ffAssistantGrants.test.ts`
  - `src/lib/Utility/{IrisTurnCards.svelte.test.ts,IrisTurnCards.liveState.svelte.test.ts}`
  - `src/ts/iris/tests/{irisCardApply.svelte.test.ts,irisLifecycleProposal.test.ts}`
  - new `src/ts/process/utility/conversations/tests/irisCardNote.gone.test.ts`
  - [PQ-3] `src/lib/QuickChat/QuickChatCompact.svelte.test.ts`
- Translator: `src/lang/{ko,cn,zh-Hant,ja,vi,de,es}.ts`.
- Session: `Agents/mc/irisfu.md`, `Agents/stages/2150/STAGE_HANDOFF.md`.
- Not touched: `src/styles.css`, `areaParts.ts` (no new `data-part`), `platform.ts`.

## Invariants and compatibility
- I1: no persisted-format change under option B. Conversations, `irisCards`, `.bin` and `.rtb` are byte-identical in shape. Upstream `.bin` round-trips are untouched (MC-175/223/350).
- I2 (#2755): a grant is never added or widened by the fast-forward. Only `retainConversationGrants` removes, and only after a verified, landed pass. A fast-forward that does not take `utilityAssistants` leaves every grant alone.
- I3: every layer except the side chat (and Quick Chat under PQ-3) still pauses toasts exactly as today. `modalLayerOpen()` semantics are unchanged.
- I4: Apply and Discard never write in a format-read-only conversation (engine-level, whatever the UI shows).
- I5: theme packs (MC-3638): no new part, guard or invariant. The toast's existing parts are untouched.
- I6: new `en.ts` keys ship with all 7 locales in the same PR (MC-058), and `localeParity` passes. Copy follows the ui-copy skill.

## Acceptance scenarios
- A1 (#2789): with the side chat open, applying a create or delete card shows the Undo toast above the layer. Pressing Undo trashes or restores (MC-15570). The toast expires on its normal timer. In the novel view too.
- A2 (#2789): a dialog opened over the side chat pauses and covers the toast as before.
- A3 (#2755): page A holds a grant for assistant X in conversation c. A fast-forward lands with X's `readsAppData` false, X removed, or X's record unreadable. Afterwards `conversationGrantsOf(c, X)` is empty.
- A4 (#2755): a fast-forward that keeps X reading (for example a rename), or that does not change `utilityAssistants`, keeps the grant. A parked or oracle-undone pass keeps it.
- A5 (#2766): the delete card shows the busy line while a reply is registered for its character and drops it when the reply ends, without remount.
- A6 (#2769): a stub's delete card shows its chat count from the stub's `coldChatCount`.
- A7 (#2770): in a format-read-only conversation, Apply and Discard are disabled with one line. An engine call writes neither the character nor the outcome.
- A8 (#2771, option B): a decided card whose character is gone reads the name-free text.

## Required tests
Each Svelte row mounts with real runes. Gate 1 r1 of #2648 rejected a non-reactive DBState mock (S2): use a `$state` DB or the real stores.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | A1 | regression reproducer, DESIGNED, NOT DEMONSTRATED | 99d2fa609: with `SideChatLayer` and `ToastHost` mounted (jsdom), the toast-host root carries `data-paused` and `inert`, so the assertion "not paused, not inert, action enabled" fails | existing SideChatLayer harness plus `ToastHost` with a fresh `ToastHost` instance; post an undo toast |
| T2 | A1 timers | regression reproducer, DESIGNED | base: with fake timers and the layer mounted, the toast is still present after its window (held) | same |
| T3 | A2 | compatibility guard (passes before and after) | n/a | layer mounted, then `registerShell` with the default option: paused again; release: unpaused |
| T4 | lattice and task guard | compatibility guard | n/a | layer mounted: `modalLayerOpen()` is true, and the task toast's Open has `aria-disabled` |
| T5 | modalLayers unit | new-behaviour unit | n/a (new export) | `pausesToasts:false` holds: count is 1, pausing reader is false; idempotent release |
| T6 | A3 off | regression reproducer, DESIGNED | base: after `prepareFastForward`, `applyVerified` and `runAfter`, the grant for X is still present | new `ffAssistantGrants.test.ts` on `ffFixtures`: base and theirs config differ only in `utilityAssistants` (X `readsAppData` true to false), records built with the real `assistantStore` shape (MC-329) |
| T7 | A3 removed or unreadable | regression reproducer, DESIGNED | base: grant survives | theirs drops X, or X has `v: 99` |
| T8 | A3 conflict `theirs` | regression reproducer, DESIGNED | base: grant survives | both sides changed `utilityAssistants`; answer `theirs` |
| T9 | A4 | compatibility guard | n/a | rename only; another config field only; answer `mine` or `both`; oracle false (undo path) |
| T10 | MC-15460 limit | diagnostic | n/a | theirs shows X still reading after B's off-then-on: grant kept; documents the accepted miss |
| T11 | leaf | new-behaviour unit | n/a | `retainConversationGrants`: keeps, removes, a throwing `keep` removes |
| T12 | A5 | regression reproducer, DESIGNED | base: no busy line after `registerWork(origin, undefined, 'reply')` for the target chaId | `IrisTurnCards.svelte.test.ts` live-delete row; real `chatOrigin`; then `end()`: the line is gone |
| T13 | A5 scope | compatibility guard | n/a | a reply for another chaId and a `work` registration show no line; the create card never shows it |
| T14 | A6 | regression reproducer, DESIGNED | base: the stub row has no chat count text | a stub slot built by `stubFromEntry` (the real producer) with 3 entry chats |
| T15 | PQ-4 | regression reproducer, DESIGNED | base: `deleteFactsOf` gives `assets: 0` for one image named `assets/<64hex>.png` | a slot with a `hashName`-shaped image and one literal asset: expect 2 |
| T16 | A7 engine (field) | regression reproducer, DESIGNED | base: in a conversation with `record.mode` unknown, `applyHybridCard` on a live field card changes the character field (assertion: field unchanged fails) | `irisCardApply.svelte.test.ts` harness |
| T17 | A7 engine (lifecycle, discard) | compatibility guard | n/a (already refused at the outcome write) | create card and discard: no character, item still pending |
| T18 | A7 UI | regression reproducer, DESIGNED | base: Apply is enabled and no read-only line shows | `IrisTurnCards` with a read-only saved conversation |
| T19 | A8 | regression reproducer, DESIGNED | base: the text contains `scriptUnnamed` ("(unnamed)") | decided create with `parts.created` absent from the library; decided delete applied with target purged; discarded delete with target absent |
| T20 | locales | compatibility guard | n/a | `src/lang` `localeParity` |
| T21 | PQ-3 | regression reproducer, DESIGNED | base: compact shown leaves toasts paused | `QuickChatCompact.svelte.test.ts` |

Rerun list: everything under `src/lib/Nexus/pattern`, `src/lib/SideChat`, `src/lib/Utility/IrisTurnCards*`, `IrisOwnedCard`, `src/ts/iris/tests`, `src/ts/storage/tests/store2/ff*`, `appDataRun`/`appDataSessionGrants` tests, `HomeShell` tests that read `modalLayerOpen`, `App.toastHost`, `src/lang`, and `pnpm check`.

## Mutants to kill
Scratch copies only, never in place (gates.md, MC-2750). Each mutant breaks one new rule.
- M1: `SideChatLayer` passes the default option. Killed by T1.
- M2: `ToastHost` reads `modalLayerOpen()` again. Killed by T1.
- M3: `pausesToasts:false` skips `holdModalLayer` entirely. Killed by T4.
- M4: the pausing count ignores the option (counts every layer). Killed by T1 and T5.
- M5: drop the `after` hook. Killed by T6.
- M6: the hook keys on another field name. Killed by T6.
- M7: the predicate is `readsAppData !== false`. Killed by T7 (unreadable).
- M8: an absent assistant is kept. Killed by T7.
- M9: the clear runs in `apply()` instead of `after`. Killed by T9's oracle-undo row.
- M10: `retainConversationGrants` keeps on throw. Killed by T11.
- M11: `hasWorkIn` instead of `isGeneratingIn`. Killed by T12 (no re-run).
- M12: drop the chaId match (any reply). Killed by T13.
- M13: `stubChats` uses `chats.length`. Killed by T14 (placeholder 1 against 3).
- M14: PQ-4 drops the `h` term. Killed by T15.
- M15: drop the engine read-only check. Killed by T16.
- M16: the UI `readOnly` stays false. Killed by T18.
- M17: the gone branch falls back to the named key. Killed by T19.
- M18: PQ-3 compact keeps the default option. Killed by T21.

## Risks and trade-offs
- #2789: toasts now sit over the side chat's lower right, 5rem above the bottom. They may overlap the newest turn (dismissible, timed). The Note 9 row checks the composer stays usable. The task toast's Open stays disabled over the layer (no change).
- #2755: the clear happens only on a landed pass. A peer off that parks keeps grants until a later pass lands or a run observes the off (the latch). That is the MC-15460 floor, not a regression. Fail-safe direction: a wrong clear only re-asks.
- #2766: a load-counter test (E5 N1) may count `chatOrigin` in the card graph. The coder checks the N1 rows. `chatOrigin` is already in the page graph through `characters.ts`.
- #2770: passing `running` to mean "locked" reuses the existing prop. A reviewer may prefer a named prop, which means three card edits.
- Product restrictions (MC-12896): PQ-1 narrows Apply and Discard in format-read-only conversations.
  - Authority: the store's existing refusal (design).
  - Protected asset: the character and the record.
  - Failure prevented: the latent edit without an outcome.
  - Workflow affected: none that works today.
  - Least restrictive alternative: A (visible but disabled).
  - MC-8040 weighed: the store already restricts; this only makes the restriction honest.

## Device rows owed (Note 9, synthetic data, playground rules, device-runner)
- N9-1 (#2789; D1-D3 rerun): side chat with a mock `iris-propose-character-create`. Apply. The toast is visible in a screenshot, `elementFromPoint` at its centre is in `toast-host`, and tapping Undo trashes the character with the row reading "Created ..., then moved it to the trash". Repeat for delete (Undo restores) and in the novel view. Exit: pass or fail per view, 10 min.
- N9-2 (#2766): a delete card while a mock reply streams into the target. The line shows, clears at the end, and has no overflow at 360 dp. PC CDP leg first (PC-first rule). Note 9 for the look.
- N9-3 (#2770): the look of the read-only line at 360 dp. A PC leg with a seeded `record.mode` conversation is acceptable if Note 9 seeding has no allowed route.
- N9-4 (PQ-3 if included): the Quick Chat compact view shows the Undo toast.

## Premises
- P1 REOPENED: `registerShell` holds a modal layer (`patternFocus.ts`). `ToastHost` pauses on `modalLayerOpen()` and drops to `layer - 1` with `inert` and `pointer-events:none`. The side-chat root is `fixed inset-0 bg-bgcolor` at `--pattern-z-layer`. The tokens are 60/61 (`pattern-tokens.css`). `ToastHost` sits outside the inert chain (`App.svelte`).
- P2 REOPENED: `HomeShell.latticePaused` reads `modalLayerOpen()`. `compactController.show()` calls `registerShell`.
- P3 REOPENED: `Step.after` runs via `runAfter` only after apply, oracle and encoder move (`fastForward/index.ts`). `takeField` serves `config.take` and the `theirs` answer.
- P4 INHERITED (E9 Gate 1, `Agents/stages/2644/STAGE_HANDOFF.md`): on a Node session a peer's `utilityAssistants` arrives only through this config step. Plausible from source: a generic config field in `configFields`.
- P5 REOPENED: `assistantRead.ts` imports only `characterMetaRefs`, and `readsAppData` is true only when the record says `true`.
- P6 REOPENED: `isGeneratingIn` is reactive through `readReplyVersion`, and `hasWorkIn` is not.
- P7 REOPENED: the stub carries `coldVersion` 3 and `coldChatCount`, and holds no asset fields. `deleteFactsOf` counts `l` only. `assetRefKey` maps `<64hex>.<ext>` to a stem.
- P8 REOPENED: `writeIrisCardOutcome` refuses on `readOnlyReason` only. `applyHybridCard` has no read-only check. `applyIrisProposal` writes before `decide`.
- P9 REOPENED: decided items store no name (`irisCards.ts` header, `decidedItem`). `lifecycleSubjectState` returns `gone` for a missing slot.
- P10 INHERITED: the producer naming of assets as `assets/<sha256 hex>.<ext>` (from `syncNativeFake.hashName` and drive vectors; `saveAsset` not reopened). T15 must build its fixture the same way.

## Open items
- PQ-1 (#2770, product): A disable Apply and Discard and show one line (recommended), or B hide them. Also the scope: format-read-only only (recommended, matches the store), or also workspace-gone and assistant-gone, where Apply works today (that would be a new restriction).
- PQ-2 (#2771, product and format): B name-free wording (recommended, no format change), or A store the name on the decided item (persisted card format, size cap, opus format review). This blocks S5 only.
- PQ-3 (#2789 shared cause, scope): give Quick Chat compact the same fix. "Include in this PR" is recommended: a one-argument change plus T21 and N9-4.
- PQ-4 (#2769 shared cause, scope): fix the resident asset count that leaves out hash-named assets. "Include in this PR" is recommended.
- PQ-5 (#2766, copy): proposed `iris.hybridCardDeleteWriting` "A reply is being written for this character. Moving it to the trash stops it."
- PQ-6 (#2769, copy): proposed `iris.hybridCardDeleteChats` "Chats: {chats}", with no assets wording, because the row already says "Open the character to see this suggestion". The alternative adds "Assets show once it's open."
- Other proposed keys, for the Gate 2 copy review; the translator writes the 7 locales:
  - `iris.hybridCardsReadOnly`: "This conversation is read-only, so its suggestions can't be applied or discarded."
  - Option B, `iris.noteCreatedGone`: "Created a character that is no longer in the library"
  - Option B, `iris.noteDeletedGone`: "Moved a character to the trash. It was later deleted permanently."
  - Option B, `iris.noteDeleteDiscardedGone`: "Discarded the suggestion to move a character to the trash"
- Decisions to record by the session (its own MC block): PQ-1 and PQ-2 as `Kind: product ruling`; PQ-3 and PQ-4, if answered "build later", as `Kind: scope cut` with follow-up issues.
- No sizing packet was named. The brief and the issue bodies stood in for it, and the premises above are reopened from source.
- Write incident: the Write to the worktree path was refused by the write guard (designer has no repository grant). Earlier, a PowerShell `New-Item -ItemType Directory -Force` created the empty directory `C:\Projects\RisuAI\.claude\worktrees\irisfu\Agents\stages\2150` in the worktree (no files; git ignores empty directories). Left in place for the Orchestrator's copy.
- Artifacts: `C:\Users\yor42\AppData\Local\Temp\irisfu-design\PLAN.md` (this file); the empty worktree directory above.

## Maintainer answers (2026-12-23, AskUserQuestion) - binding
- PQ-1: A. Disable Apply and Discard plus one line; format-read-only conversations only.
- PQ-2: B. Name-free wording, no persisted-format change.
- PQ-3: Include in this PR (Quick Chat compact, T21, N9-4).
- PQ-4: Include in this PR (hash-named assets in the resident count, T15).
- PQ-5 and PQ-6 copy: proposed keys stand; Gate 2 reviews copy.

## Gate 1 r1 [EDITORIAL] corrections - binding (gate/g1-r1.md)
- MQ-1 answered: not in this ticket, build later (scope cut, follow-up issue filed). F3, known limitation 1 and T10 cite that session MC entry, not MC-15460.
- E1: status is PLAN READY; PQ-1..PQ-6 decided; S5 is option B only.
- E2: F1 exposure is grant REVIVAL when reading is turned on again; T6 gets a second pass turning X back on, grant still empty.
- E4: M7 reads the raw record (not the normalized view); T7 adds a row with readsAppData missing/'yes'/1 expecting a clear.
- E5: T9 oracle row on createFastForward(...).run with no apply override; peer commit edits utilityAssistants (X off) plus a character; use the freshEntry 'unknown' trick (ffMergeOracle.test.ts) so the pass parks; assert grant kept.
- E6: T21 lives in src/ts/quickChat/compactController.svelte.test.ts (mount a ToastHost there).
- E7: N9-4 becomes a desktop PC row (CDP) or is dropped; no Note 9 row.
- E8: record as a known limitation: Quick Chat compact shown over an open pattern shell still hides toasts (count-based rule).
- E9: add readOnlyReason to isLive in the field and owned apply paths (sync, before first write); the check is saved !== undefined && readOnlyReason(saved) !== null. Update the stale doc comments: ToastHost.svelte:22, patternFocus.ts:200-202, modalLayers.svelte.ts header.
- Advisory taken: wrap the #2755 hook so a throw clears every grant. Show the read-only line once per card group, not per card; N9-1 adds a TalkBack observation note (owed, optional).
