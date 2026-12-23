STATUS: IMPLEMENTED, mutants and locales pending

# irisfu implementation report 1 (#2766 #2769 #2770 #2771 #2755 #2789)

Worktree C:\Projects\RisuAI\.claude\worktrees\irisfu, base 99d2fa609. All edited files are CRLF and stayed CRLF (counted). No commit, no mutants. Base-red below was obtained by temporarily reverting the one rule in place (my own edit), re-running, and restoring; `git diff --stat` after each restore confirmed the file is back to my version.

## Changed source
- `src/lib/Nexus/pattern/modalLayers.svelte.ts`: `holdModalLayer(options?: ModalLayerOptions)`, second count `heldPausing`, `$state` mirror `pausing`, new reader `toastPausingLayerOpen()`; `modalLayerOpen`/`modalLayerCount` unchanged; header comment updated.
- `src/lib/Nexus/pattern/patternFocus.ts`: `registerShell(token, element?, options?)` passes the option; doc comment updated.
- `src/lib/Nexus/pattern/ToastHost.svelte`: pauses on `toastPausingLayerOpen()`; task Open guard keeps `modalLayerOpen()`; stale comment updated.
- `src/lib/SideChat/SideChatLayer.svelte`: `registerShell({}, undefined, { pausesToasts: false })`.
- `src/ts/quickChat/compactController.svelte.ts` (PQ-3): same option on its `registerShell`.
- `src/ts/process/mcp/appdata/appDataSessionGrants.ts`: `retainConversationGrants(keep)`; only deletes; a throwing `keep` deletes that entry. Leaf still imports nothing.
- `src/ts/storage/store2/fastForward/prepare.ts`: `takeField` gives the `utilityAssistants` field step an `after` hook that reads the live list through `readAssistants` (a leaf) and retains grants of assistants that are readable with `readsAppData === true` and a non-null id. The hook is wrapped: any throw clears every grant (advisory taken). Two imports added (no platform.ts, no page store).
- `src/lib/Utility/IrisLifecycleCard.svelte`: `writing = $derived(live-delete, target character, isGeneratingIn({chaId}))`; line with `data-testid="iris-card-delete-writing"`, its id added to Apply's `aria-describedby`; Apply stays enabled.
- `src/lib/Utility/IrisTurnCards.svelte`: `readOnly` state set in the read effect (`saved !== undefined && readOnlyReason(saved) !== null`); `running={running || readOnly}` for the field, lifecycle and owned cards; state-row Discard `disabled={readOnly}`; one `iris-cards-read-only` line per card group (only when a pending row exists); `stubChats()` via `coldStubChatCount` and a chats line (`iris-card-stub-chats`) in the not-resident delete row.
- `src/ts/iris/irisLifecycleProposal.ts` (PQ-4): `assets = list.l.length + list.h.length / HASH_STEM_CHARS`.
- `src/ts/iris/irisCardApply.ts`: `conversationReadOnly()`; `applyHybridCard` and `discardHybridCard` answer `ignored` at entry; `isLive` of the field path and of `applyOwned` also requires not read-only (E9).
- `src/ts/process/utility/conversations/irisCardNote.ts`: applied create/delete with subject `gone` (or a create with no `created`) and a discarded delete with no slot use the name-free keys.
- `src/lang/en.ts`: `iris.noteCreatedGone`, `noteDeletedGone`, `noteDeleteDiscardedGone`, `hybridCardDeleteWriting`, `hybridCardDeleteChats`, `hybridCardsReadOnly` (copy as in the plan). The other 7 locales are untouched.

## Tests added or extended
- `src/lib/Nexus/pattern/modalLayers.svelte.test.ts` (ML4, ML5), `ToastHost.overlayPause.svelte.test.ts` (R6).
- `src/lib/SideChat/tests/SideChatLayer.svelte.test.ts`: describe "the toast stack over the layer" (R, C): real layer, real ToastHost view, real runes.
- `src/ts/quickChat/compactController.svelte.test.ts`: R21 (T21 per E6).
- `src/ts/process/mcp/appdata/tests/appDataSessionGrants.test.ts`: T11.
- new `src/ts/storage/tests/store2/ffAssistantGrants.test.ts`: R1 (off, then on again, grant still empty: E2), R2 (removed), R3 x4 (v 99, readsAppData missing, 'yes', 1: E4), R4 (conflict answered theirs), C1 (rename, other setting keep), C2 (answer mine keeps), D1 (off-then-on in one pass keeps the grant: the known miss), C3 (E5: `createFastForward().run`, no apply override, `freshEntry` 'unknown' trick, same peer commit edits the list and a character; parks with `oracle`, list restored, grant kept).
- `src/lib/Utility/IrisTurnCards.svelte.test.ts`: T12, T13, T14 (stub from the real `stubFromEntry`, 3 entry chats), T18, C.
- `src/lib/Utility/IrisTurnCards.liveState.svelte.test.ts`: T19 (real `$state` DBState).
- `src/ts/iris/tests/irisCardApply.svelte.test.ts`: T16, T16b (record turns read-only during the applier's await), T17, C.
- `src/ts/iris/tests/irisLifecycleProposal.test.ts`: T15.

## Base-red evidence (intended reason each time)
- S1 (SideChat R and C, compact R21): both `registerShell` calls put back to the default option: all 3 fail with `expected true to be false` on `data-paused`. Restored.
- S2 (R1, R2, R3 x4, R4): `name === 'utilityAssistants'` changed to a non-matching name in `prepare.ts`: 7 of 11 fail (grant survives); C1, C2, D1, C3 pass as guards/diagnostic. Restored.
- S3/S5 (T12, T14, T18, T19): the three source files taken from `git show 99d2fa609:path`: T12 `expected undefined to be 'A reply is being written...'`, T14 `expected undefined to be 'Chats: 3'`, T18 `expected false to be true` (buttons enabled), T19 row text contained `(unnamed)`. A fifth failure (T8 create card) was a 29 s import timeout under load, not the defect. Restored.
- T15: the `h` term removed: `expected 1 to be 3`. Restored.
- T16, T16b: `conversationReadOnly` forced false: both fail `expected 'new desc' to be 'd0'` (character edited in a read-only conversation). T17 passes before and after (guard: the outcome write was already refused). Restored.
- ML4, ML5, R6, T11 are checks on new exports (base fails on import, which proves nothing); the mechanism is covered by the SideChat and compact base-red above.

## Verification
- Each new/changed test file run individually, green. Combined rerun (`src/lib/Nexus/pattern src/lib/SideChat src/lib/QuickChat src/ts/quickChat src/ts/storage/tests/store2/ff src/ts/process/mcp/appdata src/ts/iris/tests src/lib/Utility/IrisOwnedCard src/lib/UI/Home App.toastHost src/lang`): 219 files, 3209 passed, 8 failed. Seven are `src/lang/localeParity.test.ts` (expected until the translator adds the 6 keys to ko, cn, zh-Hant, ja, vi, de, es). One is `SideChatLayer T11 the close button hides the layer`, which passes alone (35/35 on rerun) and failed only under load.
- `pnpm check` (NODE_OPTIONS=--max-old-space-size=8192): exit 0, `COMPLETED 12982 FILES 0 ERRORS 9 WARNINGS` (all pre-existing: test harness svelte files and tsconfig overwrite notes).

## Deviations and notes
- T19 rows live in `IrisTurnCards.liveState.svelte.test.ts` (real reactive DBState) instead of a new `irisCardNote.gone.test.ts`.
- `IrisTurnCards.svelte.test.ts` keeps its existing plain-object DBState mock; T12-T14 and T18 need no DBState reactivity (chatOrigin's reply version is its own rune; stub and read-only reads are one-shot).
- The lifecycle path's `isLive` is unchanged (outcome-first, already safe); E9 asked for the field and owned paths.
- E8 (Quick Chat compact over an open pattern shell still hides toasts), E7 (N9-4 becomes a desktop PC row or is dropped) and the TalkBack note for N9-1 are for the session's record and device rows; no code.
- T4 (task toast Open stays aria-disabled over the layer): that guard still reads `modalLayerOpen()`, unchanged; no new row.
- Not done by me: the other 7 locales, mutants M1-M18, MC entry, STAGE_HANDOFF, device rows.
- Scratch copies of my file versions during base-red were in `%TEMP%\irisfu-mine`, outside the repo.
