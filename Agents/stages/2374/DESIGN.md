STATUS: PLAN READY

# Iris v2 remaining work, revision 6: unified design for #2374 / #2375 / #2376 (tracker #2377)

Revision 6, accepted at Gate 1 round 6 [EDITORIAL] (2026-12-22; editorial fix applied in section 17). Gate 1 and senior-advisor reports: `Agents/stages/2374/design-gate/`. The maintainer scope cut irisv2-P11 (`Kind: scope cut`) takes the background markup disclosure list out of E4; section 5 ships the explicit tick for every `backgroundHTML` change plus the card's full escaped text, and the list is a follow-up issue under #2375 (section 16). Base: origin/main 8262c0059, read 2026-12-22. Docs only. Rulings: `Agents/mc/irisv2-design.md` (MC-14710..14719, irisv2-P1..P11). Labels: **[R]** = reopened in source (file:function), **[U]** = not verified, to settle in the stage plan. Sizing ids S1..S10 (failure scenarios, not Gate 1 findings) are `Agents/stages/2377/SIZING.md` section 7. This design's own failure scenarios: **S11** stored `args` re-validated at read; **S12** a duplicate fixed id; **S13** card text over the turn budget; **S14** Apply during a run, or a double tap; **S15** identity drift between propose and apply; **S16** a crash between the conversation write and the import marker; **S20** a plugin-provider run (no tools; no refusal on attended runs). Gate 1 findings are written **G-S1..G-S6** (round 2), **R3-S1** (round 3), **R4-S1, R4-S2** (round 4) and **R5-S1** (round 5) to keep them apart from the failure scenarios.

## Summary
- Stages: **H-P3** (new Hybrid ticket under #2150: plugin-added models are sent without tools), **E4** one review tick, **E2a** built-in Iris, **E3b** Hybrid cards, **E2b** side chats, **E5** create and delete, **E9** conversation-long grants, **E6** wider writes (one Gate 1, two PRs), **E7** history import (merged switched off), **E8** shell retirement (switches the import on). Plus two follow-ups, both scope cuts: remembered grants (irisv2-P6) and the background markup disclosure list (irisv2-P11).
- Round 5 changes:
  - irisv2-P11 (maintainer scope cut, after R5-S1): E4 ships the explicit tick for every `backgroundHTML` change and the card's full escaped text. The disclosure list, with its classifier (`classifyBackground`, `irisMarkup.ts`), the style-tag neutralization, the `risu-style` decoding and every row and mutant that tested them, leaves E4 for a follow-up issue under #2375 (section 16). `unlocked` no longer depends on the list: a proposed text longer than the card's clip must be opened in full, as for scripts. No stage renders, parses or classifies the proposed markup (I10). R5-S1 is moot; E-2 and E-3 go to the follow-up's pitfalls.
  - Gate 1 r5 E-1: the reverse kind mismatch is credited to HP3-T5, not T6b; under "send for every kind" T6b observes the answer `needs-plugin`, and the capture is still not called (§4, §22).
- Round 4 changes, all local:
  - R4-S1: before `ParseMarkdown`, the E4 classifier replaces every `<style>` and `<risu-style>` tag (opening or closing, any case, closed or not) with one space until none is left, and classifies each element body itself: a `<style>` body as raw CSS, a `<risu-style>` body hex-decoded as `decodeStyleContent` does but with **no CBS**. So `@import` and external `url()` hidden in hex are listed and `risuChatParser` is never reached through a style. Rows E4-T10 and E4-T11. (Superseded in revision 6: the classifier left E4 under irisv2-P11.)
  - R4-S2: HP3-T6 is split into T6a (page runner) and T6b (preparer). Each seeds the arm a build without the scheduled refusal would have written for the plugin model, so the judgement is the only thing between the slot and the request, and each named mutant fails a row.
  - irisv2-P10 (PQ-3 answered): turning Iris off sets the built-in's reads off and so ends its conversation grants (E2a row E2-T16; E9 row E9-T7).
- Round 3 changes, all local:
  - R3-S1: the preset judgement (`utilityRefusal`, reached through `resolvePresetCopy`) takes the run kind, attended or scheduled, as a required input with no default. Attended runs send a plugin model without tools. Scheduled runs keep today's refusal inside the judgement, with text that says plugin models are not supported yet (irisv2-P9, scope cut). Section 4 now lists every consumer of the judgement.
  - Editorial: the classifier reads styles and image sources from the input (advisor r3 item 1; left E4 with the list in revision 6); an exempt record skips the count term entirely (item 2, a logic fix); "newest" side chat is the later list position (3); the side-chat key is carried on both creation paths (4); a create card has its own target tag (5); a cache hit is re-checked against live (6); Gate 1 E-1..E-6.
- Kept from earlier rounds: H-P3 names every plugin refusal point, the format gate included (G-S1); the live-card cache is keyed by item content (G-S2); a side chat's target comes from its own key (G-S3); no import writes `sideChatOf` (G-S5); a full side chat offers "Start a fresh side chat" (irisv2-P8).
- No product question is open: PQ-3 is answered by irisv2-P10 (section 15), and irisv2-P11 (a scope cut) is applied in section 5; it bounds E4 only, never the follow-up. One note for H-P3's own sizing is in section 24 (O5); it blocks nothing.

## 1. Merged baseline this design builds on
- **E0.** `IrisTarget`, `registerIrisTarget`, `irisTargetOf` (no fallback since E1). `irisCardTarget` reads the card's chaId. Apply keeps the open-and-sole rule (`irisApply.ts:applyIrisProposal` → `cardTargetIsOpenAndSole`).
- **E1/E1b/E3.**
  - `internal:appdata`: five read tools advertised by `advertisedFor({appData})` only for a foreground `runSendWith` run whose assistant has `readsAppData` (`utilityConversation.svelte.ts:runSendWith`, `readsAppDataFor`).
  - `registerAppDataRun` is called right after `applyTurnScope`, with no wait between them [R].
  - The initial target is `appDataTargetOfEntry` of the selection when `selIdState.selId >= 0`, else of the screen's reading binding (`appDataReading.svelte.ts:appDataReadingEntry`, a `listable` sole holder of the bound chaId), with an epoch for `targetHeld` (MC-14560/14563) [R `runSendWith`]. The reading binding is screen state set by `hybridEntry.ts:openHybridEntry`; no conversation record stores it [R].
  - `app_open_character` sets a `character-id` target and is not advertised (MC-14368).
- **Reminder cards, the persistence precedent.** The `reminderCards` turn extra is `{v:1, items}`. A run always stores cards `pending`. `readReminderCards` reads a bad or newer member as `newer` and never writes it. A per-card reserve is held back from the turn budget and cards are never cut (`reminderCards.ts`, `conversationModel.ts:boundAssistantTurn`, `fitUsedMemory`). The reminder sink is registered only when `persisted` [R]. `conversationStore.ts:writeReminderCardOutcome` copies the stored member as plain JSON before it writes the one changed item, so every item object of the turn is new after an outcome write [R].
- **Copy-on-write store.** Every mutation in `conversationStore.ts` builds new conversation objects and assigns a new list; byte totals are memoised by object identity [R header comment].
- **Read-only runs.** Scheduled runs (`scheduledRun.ts`, `schedulePrepare.ts`) and sub-runs (`subRun.ts`) build their scope with `readOnly: true`, which returns the pure tools only (`advertisedFor`).
- **Iris limits.** `irisCardLimit` (default 3, max 10, opt-in above the default) and `irisToolRounds` (`irisLimits.ts`, `irisLimitsSet.ts`; MC-14190/14191).
- **Review record.** `irisScriptReview.svelte.ts` keys a record by the frozen script proposal object: `createScriptReview`, `markFullOpened`, `setTicked` (false when there is no record), `takeScriptConfirmation` [R exports]. `IrisProposalCard.svelte` creates the record once at mount, inside `untrack` [R].
- **Plugin refusals today:** see section 4 (complete list).

## 2. Cross-stage invariants (every stage's Gate 2 checks these)
- **I1. No model-callable write.** Propose tools hand a frozen proposal to the run's sink and return text. The only write is an `apply*` from a user tap (MC-13892).
- **I2. Capability rows unchanged.** Every new tool gets a row in `toolCapability.ts`, or it reads as `unknown`, the strictest. No `data-write` tool is added. No auto-approve, "always" or elevate path reaches an apply.
- **I3. Propose only on interactive app-data runs.** Scheduled, sub, compaction and interceptor-visible runs advertise no propose tool. `propose` is honoured only when `appData === true && readOnly !== true` [R `advertisedFor`].
- **I4. Plugin-added providers (rewritten for G-S1) [R].**
  - Two gates in `utilityConversation.svelte.ts:utilityRefusal` refuse a plugin model today: the plugin branch (`pluginmodel:::` or `LLMFormat.Plugin` → `refusalPluginModel`), and right after it the format gate (`UTILITY_FORMATS`: OpenAICompatible, Anthropic, GoogleCloud, VertexAIGemini → `refusalFormat`). Dropping only the first leaves the second refusing.
  - `request.ts:requestChatDataMain` fails a `pluginmodel:::` request when the caller passes `blockPlugins: true`.
  - The technical limit: `request.ts:requestPlugin` passes `prompt_chat`, `max_tokens` and parameters to the provider and never forwards `arg.tools` or `toolLoop`; it answers a `previewBody` request with an error.
  - Per irisv2-P3 (product ruling), H-P3 (section 4) removes every refusal on **attended** assistant runs that is not a technical impossibility. Scheduled runs on a plugin model keep today's refusal for now, with text that says they are not supported yet (irisv2-P9, `Kind: scope cut`; follow-up under #2150). The run kind is a required input of the preset judgement (section 4). No stage in this design adds a plugin refusal. Stages whose acceptance assumes plugin sends depend on H-P3: E2a and E8.
- **I5. Lossless (MC-350).** Every new persisted member is open JSON with `v:1`. A newer or unknown member, or an unknown card item, is read-only, carried unchanged and never rewritten. Conversation records and turns carry extras [R `conversationModel.ts:ConversationRecord`, `Turn` `[extra]`]. `iris_dialogues` is never written by new code. No stored turn is ever dropped or rewritten to make room (irisv2-P8).
- **I6. Dirty tracking.** Applies mutate through `DBState.db` with the existing marks: `markCharacterForSave`, list `push`/`assign`, Studio History. Create and delete also mark `characterOrder` and `trashOrigins` through the existing writers only. Every new root key is assigned on `DBState.db`.
- **I7. Node-safe loads.** Card and apply modules load by dynamic import (the pattern of `irisApply.ts` and `irisProposal.ts`). Sanitizer and DOM code (`ParseMarkdown`) is never imported statically by node-side importers.
- **I8. Locales.** Every `en.ts` key ships with all 7 non-English locales in the same PR and passes `localeParity` (MC-058). Copy follows `docs/workflow/ui-copy.md`. A reworded key is rewritten in all 8 files by the translator role.
- **I9. New root keys.** Each new root key names, in its own stage:
  - its `.bin` export handling (delete, plus a named leave-out kind where MC-223 applies);
  - its place in the `.bin`-import keep-list (the `pageIrisLimits`/`pageAssistants` pattern, which spans `drive/storeImport.ts`, the request type and `applyImportOverlay` in `storage/store2/legacy/importTree.ts`, and the request type in `storage/store2/legacy/importStream.ts` [R]), with a `.bin`-import row;
  - whether it is in `SETTINGS_FIELDS` or in the documented excluded list [`settingsFields.ts`].
- **I10. Unapproved model text never runs page code (advisor r2 item 1, r3 item 1; irisv2-P11).** Text a model proposed is never passed to a character's script pass, Lua, triggers, plugin `editdisplay` handlers, regex scripts or CBS before the user applies it. No stage in this design renders, parses, sanitizes or classifies it: a card shows it as escaped text (`writeApproval.ts:escapeForApproval` through Svelte text interpolation, as field cards do today [R `IrisProposalCard.svelte`]), never through `{@html}`, `ParseMarkdown` or a preview. The background markup disclosure list, which would classify it, is the follow-up under #2375 (section 16) and inherits this invariant.

## 3. Persisted card format, read path and live cache (C1, C6, irisv2-P2; G-S2, advisor 4, 6, 7)
Member `irisCards` on the assistant turn, modelled on `reminderCards`. New module `src/ts/process/utility/conversations/irisCards.ts`.
```
{ v:1, items: Item[] }
pending: { n, state:'pending', tool, target:{k:'character', id} | {k:'new-character'}, args, fp }
decided: { n, state:'applied'|'partial'|'refused'|'stale'|'discarded', at, tool, target, parts, outcome }
```
- `tool` is the advertised tool name. `args` holds the model's arguments, which passed the tool's parse step at propose time, **with `id` removed** (advisor 4). `target` is the only authority for the owner.
  - All three parsers accept a missing `id` [R `irisTarget.ts:irisIdNamesTarget` returns true for undefined, null or ''; `irisProposal.ts:parseProposalArgs`, `irisListProposal.ts:boundCheck`, `irisScriptProposal.ts:parseScriptArgs`]. So a rename, including one applied from a sibling card, does not stale a stored card.
  - The reader deletes any `id` it finds in stored `args` before it parses.
- `target` is a tagged owner. E3b and E5's delete card use `k:'character'`. E5's create card uses `k:'new-character'`, which has no id (advisor r3 item 5): a create card has no target, so no reader that resolves a chaId ever meets an empty one. E6 adds `module`, `preset`, `persona` and `settings`. The reader treats an unknown `k` as read-only, so a build from before E5 reads a create card as `unknown`.
- `fp` is the SHA-256 hex of the canonical JSON of the frozen proposal's "before facts": field `before` values; list targets' canonical `json`; script mode, Low Level Access and the rows it targets. It is computed by one pure `beforeFactsOf(p)` with the sync `Sha256` class that `libraryRead.ts:libraryContentHash` uses.
  - Create and delete cards (E5) store `fp` of `{}`: they show only live facts, re-read at render and re-resolved at apply (advisor 7).
  - A later build may change `beforeFactsOf` or a canonical row JSON. Its pending cards then read as changed. That is the safe direction and needs no version field (advisor 7).
- The stored item holds no label, row, header, view, host list, size, bucket key or process id. Those are display data in one language and one build.
- `parts` is language-neutral: field arg names with the creator-notes language, or `{list, count}`, or `{mode, count}`. It is computed from `args` when the card is decided. An applied create item's `parts` also records `created: <chaId>`, so its `[Note]` can name the new character, read live when the request is built (advisor r3 item 5). `outcome` is the `IrisApplyOutcome` kind plus `not-open` and `unusable`. The decided form drops `args` and `fp` (irisv2-P2: labels and outcome only).
- **Read path.** `readIrisCards(turn)` gives `newer` for a member that is not `v:1` (shown read-only, never rewritten). For each item it gives one of:
  | read state | when | card shows | actions |
  |---|---|---|---|
  | `unknown` | unknown `tool` or `k`, or a malformed shape | "This suggestion needs a newer version" | none; carried unchanged by every outcome write |
  | `unusable` | the tool's `parse*Args` refuses the stored `args` (a forbidden key such as `lowLevelAccess`, an op outside the set), or the target is gone, trashed, a twin or a group | "This suggestion can no longer be applied" | Discard only; the Discard tap writes `refused` with outcome `unusable` (a read never writes) |
  | `not-resident` | the target is a store2 stub or not loaded | "Open the character to see this suggestion" and the Open chip | Open; Discard |
  | `changed` | parse passes but `snapshot*Proposal` refuses against the live character, or `fp` differs | "Changed since it was suggested" | Discard only; the Discard tap writes `stale` (a read never writes) |
  | `live` | parse and snapshot pass and `fp` is equal | the rebuilt card | Apply (subject to apply-time target rules); Discard |
  - Per tool (advisor r3 item 5): the reader dispatches by `tool` before any target rule. A create card (`k:'new-character'`) reads `live` when its parse passes; no target, residency, open or `fp` rule applies to it. A delete card follows the character rows above and MC-14711 (it applies only to the open character; `trashSlotsNow` then deselects).
  - The `live` rebuild runs the tool's own `parse*Args`, then `snapshot*Proposal`, against the resident character. All three snapshots take any `character` [`irisProposal.ts:snapshotProposal`, `irisListProposal.ts:snapshotListProposal`, `irisScriptProposal.ts:snapshotScriptProposal`]. Today's validator is the only validator. As a second line, `prepareFieldChanges` gains the `IRIS_PROPOSAL_FIELDS` path re-check (S11: today it writes `change.path` without one).
  - Labels follow the current language. The `iris-<n>` ids are fresh per process, so `irisScriptApply.ts:opOf` step tags cannot collide across sessions.
- **Live cache (G-S2, advisor 6).** New `irisCardLive.ts` holds one frozen proposal per pending item for the page's life.
  - Key: `conversationId`, `turnId`, `n` and `canonicalJson(storedItem)` (`store2/format/canonicalJson`, already imported by `conversationStore.ts` [R]). The key is content, not object identity. The outcome writer replaces every item object of the turn (JSON copy, section 1), so an identity key would rebuild the siblings and drop their ticks. With a content key, a sibling whose JSON is unchanged keeps its live object and its review record.
  - Only `live` results are cached. A `not-resident` result is not cached, so each read retries; once the character becomes resident, the card rebuilds (Gate 1 round 2 non-blocking note).
  - A hit is re-checked (advisor r3 item 6). Before a cached object is shown or applied, the reader makes the same before-against-live compare its apply function makes (a field's `before`, a list target's canonical `json`, the script rows). A mismatch reads `changed` and evicts the entry, so a hand edit or a sibling card's apply shows without a reload. The content key is computed once per stored item object (a `WeakMap` from item to key), so a re-read does not serialize up to 128 KiB per pending card; identity drift costs one recompute and nothing else.
  - Eviction: an entry goes when its item is decided (the key no longer matches), when the conversation is deleted, and when the screen leaves the conversation. Re-opening rebuilds and starts with no tick (safe direction, stated in section 18).
  - The UI keys each card component by its live object (`{#each … (live)}`), so a real rebuild remounts the card, and the new mount creates a fresh review record.
  - The card renders the live object, and Apply applies that same object. A reload drops the cache and every tick.
  - Whether a proxied read of a stored member is identity-stable between reads (advisor NEXT INVESTIGATION 2) is not settled [U]. The content key does not depend on it.

## 4. H-P3: send plugin-added models on attended assistant runs without tools (new ticket under #2150; irisv2-P3, irisv2-P9)
**Tier 2, security enforcement change.** Merges before E2a and E8. Parallel with E4.
- **The rule (R3-S1; senior-advisor escalation).** `resolvePresetCopy` is "the one judgement of whether a preset may be sent" (its header [R]), and it calls `utilityRefusal`. Both take the **kind of run**, `'attended' | 'scheduled'`, as a required input with **no default**. Every call site states its kind, and a call without it fails `pnpm check`. (`utilityRefusal`'s `pin` has a default today [R]; the kind goes before it, or that default goes too; the stage plan picks.)
  - **Attended:** a plugin model (`isPluginModel`: the `pluginmodel:::` prefix or `LLMFormat.Plugin`) returns null **before** the format gate and is sent with no tools (Mechanism below).
  - **Scheduled:** a plugin model keeps today's refusal, inside the judgement, with the reworded text (irisv2-P9, `Kind: scope cut`). Create, edit, probe, the listing, the reconcile, the page runner and the preparer therefore behave exactly as on 8262c0059.
  - The kind lives in the judgement, never in a caller. The three scheduled reads copy one another step for step (`runArmHashOf` header [R]) and must agree, and `prepareSend` reaches the judgement only through `resolvePresetCopy`.
- **Consumers of the judgement (the completeness claim) [R; `grep 'utilityRefusal\(|resolvePresetCopy\('` over `src`, `*.ts` and `*.svelte` without `*.test.*`: 8 call sites = 7 consumers plus the call inside `resolvePresetCopy`; listed 7 of 7, COMPLETE for that search]:**
  | consumer | kind | plugin model on 8262c0059 | after H-P3 |
  |---|---|---|---|
  | `prepareSend` (through `resolvePresetCopy`) | attended | refused, `model-refused` | sent without tools |
  | `runSendWith` (calls `utilityRefusal` directly) | attended | failed turn with `refusalPluginModel` | sent without tools (site row 3) |
  | `getUtilityCompaction` (derived view) | attended | shown as refused | not refused (site row 4) |
  | `compactUtilityNow` (Compact now) | attended | `refused` | the summary is sent with `tools: []` (site row 4) |
  | `schedules/runCommands.ts:runArmHashOf` | scheduled | `hash: null`, refusal `preset-refused` with the text | unchanged; only the text is reworded |
  | `schedules/scheduledRun.ts:readItem` (page runner) | scheduled | `copy` null; `staticReason` skips the slot as `preset` | unchanged; no request is built |
  | `schedules/schedulePrepare.ts:prepareInner` (Android background) | scheduled | `unarmed` (`runArmHashOf` gives no hash) | unchanged; its own `needs-plugin` check stays an unreached second line and needs no new copy |
  - `runArmHashOf` has six users: create, edit, probe and the listing (`runCommands.ts`), the preparer, and the reconcile (`scheduleReconcile.ts`) [R]. All keep today's result.
  - Run now is an attended consumer, not a scheduled one (Gate 1 r4 non-blocking note): `runNowAction.ts` sends through `sendUtility` → `runSend` [R], the attended path of the `prepareSend` and `runSendWith` rows. `RUN_NOW_SKIP_REASONS` includes `preset` [R `scheduleLedger.ts`], so after H-P3, Run now on a slot skipped as `preset` sends a plugin model with no tools. That is a user tap, consistent with irisv2-P3 and irisv2-P9.
  - The existing direct tests of `utilityRefusal` (`utilityConversation.test.ts`) gain the kind; the plugin row splits into attended (null) and scheduled (the refusal).
  - A caller reached through a re-export under another name would not match the search; none was found [U beyond the search].
- **Refusal sites (second view) [R, complete for `src/ts` non-test sources by `grep blockPlugins|refusalPluginModel|pluginmodel:::|UTILITY_FORMATS|irisModelUnsupported|LLMFormat.Plugin`]:**
  | # | site | today | H-P3 |
  |---|---|---|---|
  | 1 | `utilityRefusal` plugin branch (called by `resolvePresetCopy` and by `runSendWith`) | `refusalPluginModel` | attended kind: returns null **before** the format gate ("send without tools"); scheduled kind: keeps the refusal, reworded |
  | 2 | `utilityRefusal` format gate, `UTILITY_FORMATS` | `refusalFormat` for `LLMFormat.Plugin` | unchanged; never reached by a plugin model (row 1 returns first for either kind). `UTILITY_FORMATS` is not widened: `request/tests/utilityFormatsCovered.test.ts` pins it to the interceptor-skip formats |
  | 3 | `runSendWith` main request `blockPlugins: true` | request fails | `blockPlugins: false` for a plugin model |
  | 4 | `runCompaction` `blockPlugins: true` | summary fails | `blockPlugins: false` for a plugin model (it already sends `tools: []`) |
  | 5 | Iris sheet: `irisSession.svelte.ts:irisModelUnsupported` (a four-format allow-list, no plugin case) and its request's `blockPlugins: true` | send disabled | a plugin model is tested **before** the allow-list and sent with `tools: []`, no `toolLoop` and `blockPlugins: false`; other formats outside the four stay refused as today |
  | 6 | `subRun.ts` `blockPlugins: true` | - | unchanged: a plugin run advertises no tools, so `delegate_task` cannot start a sub-run from it [I] |
  | 7 | `schedulePrepare.ts`: `copy.model.startsWith('pluginmodel:::')`, `refuseUnsupportedFormat` (`LLMFormat.Plugin` → `needs-plugin`), and the check after capture; `scheduledRequestRest.ts` `blockPlugins: true` | `needs-plugin` | unchanged, and not reached by a plugin preset: the scheduled kind refuses at the judgement first, so `runArmHashOf` gives no hash and the preparer answers `unarmed` [R `prepareInner` order]. The true reason differs by runner: the Android background runner cannot run a plugin model (it fires a body captured with `previewBody`, and `requestPlugin` answers `previewBody` with an error [R]); the page runner could while the app is open, but does not yet (irisv2-P9; follow-up under #2150). `scheduledRequestRest.ts` keeps `blockPlugins: true`: its contract is that the page runner and the preparer build the same request |
  | 8 | `approvalJudgeRoute.ts:openAICompatibleRoute` returns null for `pluginmodel:::` | no judge route | unchanged: not an assistant run; the judge posts to an OpenAI-compatible HTTP route itself (technical) |
  | 9 | `v3.svelte.ts` plugin API `runLLM` (`blockPlugins: !options.allowPlugins`) and `sendChat` | plugin-to-plugin call blocked | unchanged: not an assistant run; a plugin-to-plugin loop guard with an explicit opt-in, outside irisv2-P3 |
- **Text.** After H-P3, `refusalPluginModel` (en: "Utility does not support plugin models.") is false for attended runs. Its only reader is the scheduled refusal, shown on create, edit and probe through `runCopy.ts` `'preset-refused'` (`presetText`) [R]. It is reworded to name scheduled runs and to say "not supported yet", never an impossibility (that is true only for the Android background runner). Example: "Scheduled runs don't support plugin models yet." The key is kept; the translator rewrites all 8 locale files (I8, MC-058; the maintainer's Korean edits are preserved), and copy follows `ui-copy.md`.
- **Mechanism (attended kind).** One predicate `isPluginModel(model)` (`pluginmodel:::` prefix or `LLMFormat.Plugin`). In `runSendWith`, for a plugin model:
  - build the scope with every tool family off (no pure, checklist, remind, delegate, workspace scripts, servers or folder tools; `appData` false) [U: the exact `buildTurnScope` input, settled in H-P3's plan];
  - skip `registerAppDataRun`, the reminder and Iris sinks, and `propose`;
  - keep the prompt unchanged: instructions, memory block, granted-file text and skills text (irisv2-P3 "Everything");
  - keep `suppressInterceptorsFor(run.signal)` registered as today (`suppressesInterceptors(mode, workspaceId, assistantId)` [R]). Other plugins' body interceptors still see nothing. irisv2-P3 supersedes MC-7886 and MC-13550 only for the provider the user chose.
  - Show one line: "This model can't use tools, so it can't read app data or suggest changes."
- **Tests.**
  | id | scenario | class | pre-fix base / expected failure | fixture |
  |---|---|---|---|---|
  | HP3-T1 | an opted-in assistant on a plugin preset (attended): the run is sent; the advertised set is empty; no app-data run, no card; no `refusalPluginModel` **and no `refusalFormat`**; memory text is in the prompt | R | DESIGNED, NOT DEMONSTRATED: on 8262c0059 `runSendWith` writes a failed turn with `refusalPluginModel` | a real `pluginmodel:::x` registered through the v3 provider path |
  | HP3-T2 | the plugin run still registers interceptor suppression | R | mutant-only | interceptor spy |
  | HP3-T3 | the Iris sheet with a plugin model in the `otherAx` slot sends with no tools | R | DESIGNED, NOT DEMONSTRATED: on base `irisModelUnsupported()` is true and send is disabled | same provider fixture |
  | HP3-T4 | a non-plugin preset advertises as before; a non-plugin format outside `UTILITY_FORMATS` is still refused | C | passes before and after | - |
  | HP3-T5 | create, edit and probe of a scheduled run on a `pluginmodel:::x` preset each return `preset-refused`; no arm is written; `runArmHashOf` gives `hash: null` | C | passes before and after (it asserts the reason and the missing arm, not the text) | `schedules/tests/runCommandsFixture.ts` with HP3-T1's provider fixture |
  | HP3-T6a | page runner: a scheduled run on a `pluginmodel:::x` preset (no pin), at a due slot, with the arm a build without the scheduled refusal would have written for that model (`makeArm(scheduleArmHash(raw, scheduleRunModel(db, pluginPreset)))`): the runner records the slot `skipped` with reason `preset`, and `rig.request` (the mocked `requestChatDataMain`) is never called | C (mutant guard) | passes before and after, so it is not a reproducer: on 8262c0059 and after H-P3 the scheduled kind refuses inside `readItem`, so `copy` and `input` are null and `staticReason` returns `preset` before it reads the arm [R]. The seeded arm matters only to a variant where `readItem` lets the plugin model through: then `input` hashes to the seeded arm, the slot is armed, and the run reaches the request | `scheduledRunHarness.ts` `setup({ presetExtra: { model: 'pluginmodel:::x' } })`: `setup` writes the arm from `scheduleRunModel(db, preset)` of the preset it builds, so the arm is the plugin model's [R]; with no pin `scheduleRunModel` takes the global path and is not null [R `presetConnection.ts:pinnedTargetIdentity`]; the stage plan confirms the harness clock makes the slot due |
  | HP3-T6b | preparer: the same item and arm: `prepareInner` answers `unarmed`, never `needs-plugin`, and `rig.request` (the preview capture) is never called | C (mutant guard) | passes before and after: the scheduled kind refuses in `runArmHashOf`, which gives no hash, so `isArmed` is false before the capture and its `needs-plugin` check [R `prepareInner`]. The seeded arm matters only to a variant where both `runArmHashOf` and `prepareInner`'s own preset read (`resolvePresetCopy`, a consumer of its own) let the plugin model through, as "send for every kind" does: then the hash equals the arm and `prepareInner` answers `needs-plugin`, which returns before `requestWithPreset`, so the capture is still not called and the answer is what the row observes. A variant where only `runArmHashOf` lets it through answers `unarmed` at the own read and is killed by T5, not by this row [R `schedulePrepare.ts:prepareInner`; Gate 1 r5 E-1] | `schedulePrepareHarness.ts` `prepSetup({ presetExtra: { model: 'pluginmodel:::x' } })`, which calls the same `setup` [R] |
  | HP3-T7 | the text shown for T5 is the scheduled-run wording | R | DESIGNED, NOT DEMONSTRATED: on 8262c0059 `presetText` is the attended wording, so the assert fails. It asserts the English text (or the rendered failure text), not `language.utility.refusalPluginModel`, which would pass on base | same as T5 |
- **Mutants:** drop only the plugin branch of `utilityRefusal` (T1 fails with `refusalFormat`); refuse plugin models for the attended kind too (T1); advertise tools on a plugin preset (T1 asserts an empty set); drop the memory block for plugins (T1); skip `suppressInterceptorsFor` for plugin runs (T2); test the sheet's allow-list before the plugin check (T3); the plugin branch returns "send" for every kind, which is revision 3 as written (T5: the run arms; T6a: `rig.request` is called; T6b: the answer is `needs-plugin`; the capture is still not called, because `needs-plugin` returns before `requestWithPreset`); `runArmHashOf` passes the scheduled kind while `readItem` passes attended (T6a: the slot is armed and `rig.request` is called); `readItem` passes the scheduled kind while `runArmHashOf` passes attended (T5: the run arms; T6b does not observe it, because `prepareInner`'s own scheduled read answers `unarmed`); an attended caller passes the scheduled kind (T1 fails with a refusal). A default value for the kind changes no runtime behaviour while every caller passes one, so no test can kill it; Gate 2 checks the signature (DO NOT below).
- **DO NOT (advisor escalation).**
  - Add a plugin check by hand to `runArmHashOf` and `readItem` only: the three copied reads must agree, and a missed one arms a run that fails, or fails a run that is armed.
  - Give the kind a default value: a default silently picks a kind for the next caller.
  - Leave `utilityRefusal` untouched and branch around it in the attended callers: `prepareSend` reaches it through `resolvePresetCopy`, so the judgement would no longer be one.
  - Word the scheduled refusal as an impossibility.
  - Lift `blockPlugins` in `scheduledRequestRest.ts`; only the follow-up under #2150 may, under its own plan.
  - Treat R3-S1 as a reason to add any refusal of plugin-added providers: the scheduled kind keeps one that exists today and adds none.

## 5. E4: one review tick for background code and scripts (#2375; irisv2-P11)
**Tier 2, critical (security).** No dependencies. Parallel with H-P3 and E2a. The sheet already proposes `backgroundEmbedding` → `backgroundHTML` with only a link warning (`irisProposal.ts` `IRIS_PROPOSAL_FIELDS`, `LINK_WARNING_PATHS` [R]), and field cards have no tick: `IrisProposalCard.svelte` disables Apply on review grounds only for script proposals [R]. So MC-13893/MC-14193 are unmet in the shared core today.
- **Scope (irisv2-P11, `Kind: scope cut`).** E4 ships the explicit tick for every `backgroundHTML` change (MC-14193) and the card's full escaped text. The disclosure list that classifies what the markup can do (scripts, iframes, remote styles, forms) is not built in E4: no classifier, no `irisMarkup.ts`, no tag neutralization, no `risu-style` decoding, and no disclosure row or mutant. It is designed and gated in a follow-up issue under #2375 (section 16, with its known pitfalls). The tick is the control; the list never was one (irisv2-P11). As a scope cut, irisv2-P11 bounds this stage only and is never a criterion for the follow-up.
- **Rule (MC-14193).** Any field proposal that changes `backgroundHTML` needs the explicit tick. The validator refuses no markup class, and no class is exempt from the tick.
- **One mechanism (C2/F4).**
  - `irisScriptReview.svelte.ts` becomes `irisReview.svelte.ts`. The same `WeakMap` is keyed by the frozen proposal object. Only the card's controls write it (`createReview`, `setTicked`, `markFullOpened`), and apply consumes it with `takeReviewConfirmation(p)` (renamed from `takeScriptConfirmation`). The read-only helpers (`scriptReviewUnlocked`, `scriptReviewReady`, `scriptReviewTicked`, `scriptChangeOpened` [R]) are renamed alike.
  - One predicate `needsReview(p)`: a script proposal, or a field proposal with a change whose `path` is `backgroundHTML` (the path `backgroundEmbedding` maps to [R `irisProposal.ts`]). E6 adds the module background-embedding field to it (section 11).
  - **`unlocked`: the script rule, applied to the background text.** Scripts keep today's rule: every change whose view is `long` was opened in full [R `irisScriptReview.svelte.ts:unlocked`]. For a field proposal, every `backgroundHTML` change whose proposed text is longer than the card's clip was opened in full; nothing else is required. The clip is today's field-card rule [R `IrisProposalCard.svelte`]: a value whose escaped text (`escapeForApproval(text, { singleLine: false })`) is longer than `COLLAPSE_OVER` (400) is shown cut, with "Show more". `COLLAPSE_OVER` moves to a leaf both import, so the card and `unlocked` read one value and measure the same escaped text (escaping never shortens a text: format and invisible characters become `\uXXXX` codes [R `writeApproval.ts:escapeForApproval`, `hex`]). Only the proposed side counts; the before side is the stored value. A proposed text at or under the clip can be ticked at once, and so can a removal (an empty text). The opened id of a field change is its `path`.
  - The "Show more" button on the proposed side of a `backgroundHTML` change calls `markFullOpened(p, 'backgroundHTML')` when it opens the text. The mark stays after the user collapses it again, as for scripts. Today the open state is component-local only (`expanded` [R]).
  - No `ack` parameter exists anywhere. `applyIrisProposal` returns `failed` for a background change without the confirmation, as `applyScriptProposal` already does for scripts.
  - The tick lives only in page memory and is never persisted.
- **Sheet.** `IrisProposalCard.svelte` creates the record for every proposal `needsReview` accepts, in the same `untrack` block as today [R], shows the tick with the pattern of `IrisScriptChanges.svelte` (disabled until unlocked; a refused tick leaves the box as the record has it [R]) and keeps Apply disabled until the record is ready. `irisSession.svelte.ts:settledCard` needs no new kind.
- **What the card shows (I10).** The whole proposed text, escaped by `escapeForApproval` and shown through Svelte text interpolation, as field cards show values today [R]. The card never renders, parses, sanitizes or classifies the proposed markup: no `{@html}`, no `ParseMarkdown`, no live preview, no list. The link warning (`LINK_WARNING_PATHS`) stays as today.
- Locale: about 2 keys (the tick, and the hint shown while a long text is unopened; the stage plan reuses the script hint if its wording fits). Example tick copy: "I've checked this background code and want to use it".
- **Tests** (component rows use `// @vitest-environment jsdom`, as `IrisProposalCard.svelte.test.ts` does [R]):
  | id | scenario | class | pre-fix base / expected failure | fixture |
  |---|---|---|---|---|
  | E4-T1 | sheet: a background proposal applied without the tick writes nothing | R | DESIGNED, NOT DEMONSTRATED: on 8262c0059 `applyIrisProposal` writes `backgroundHTML` (the assert "field unchanged" fails) | proposal from `snapshotProposal` on a live fixture character, E0 Studio History fake |
  | E4-T2 | after `setTicked`, the same object applies through Studio History | C | - | same |
  | E4-T5 | a ticked object, then a new object with equal content (as after a reload): Apply on the new object is refused | R | mutant-only | two `snapshotProposal` calls |
  | E4-T6 | a script proposal still needs its tick (regression guard for the rename) | C | - | existing script fixtures |
  | E4-T12 | review record, field proposals from `snapshotProposal`: (a) a 1,000-character proposed background: `setTicked(p, true)` is refused until `markFullOpened(p, 'backgroundHTML')`, then accepted, and `takeReviewConfirmation(p)` is true once; (b) a 100-character proposed background: ticked at once; (c) a 390-character text holding 20 U+200B characters, whose escaped form is 490 characters: refused until opened; (d) a proposal that changes only the description: `needsReview` is false and no record is made | R | mutant-only (new module and a new field rule; importing `irisReview.svelte.ts` on base is a setup failure, which does not qualify) | `snapshotProposal` on a live fixture character |
  | E4-T13 | card display: a proposed background `<iframe src="https://h.invalid/"></iframe><script>x()</script><style>@import url(https://h.invalid/x.css);</style>` padded past the clip with plain text: after "Show more", the card's DOM holds no `iframe`, `script` or `style` element from the proposal, and its text contains the literal `<iframe` and `@import` | C (compatibility guard) | passes before and after: on 8262c0059 field values are already escaped text | jsdom, `mount(IrisProposalCard, …)` as the existing card tests do |
  | E4-T14 | card review flow: for the same long proposal, Apply and the tick are disabled; one "Show more" tap enables the tick; ticking enables Apply. A short background proposal shows an enabled tick and a disabled Apply until it is ticked | R | DESIGNED, NOT DEMONSTRATED: on 8262c0059 the card shows no tick and Apply on a background proposal is enabled (`disabled` checks scripts only [R]), so the first assert ("Apply is disabled") fails | same as T13 |
  - Rows E4-T3, E4-T4 and E4-T7..E4-T11 of revision 5 and their mutants tested the disclosure list and left E4 with it (irisv2-P11); their ids are not reused. The list row that Gate 1 r5 proposed under the name "E4-T12" belongs to the follow-up; E4-T12 above is a different row.
- **Mutants:** drop the background branch of the confirmation check (T1); key records by content (chaId plus changed paths) instead of the object (T5); remove `records.delete` (a second apply of one object succeeds, so the existing script test fails); `unlocked` ignores `backgroundHTML` changes, so a long text ticks unopened (T12 (a), T14); measure the raw text instead of the escaped text (T12 (c)); `needsReview` true for every field proposal (T12 (d)); the "Show more" button does not call `markFullOpened` (T14: the tick stays disabled); Apply's disabled rule keeps checking scripts only (T14); render the proposed side with `{@html}` (T13: an `iframe` element exists).

## 6. E2a: built-in Iris record, bundled preset, seeding, guards (#2376)
**Tier 2, critical (persisted format).** Depends on H-P3 (a copied plugin model must not produce a refused built-in). Parallel with E4 and E3b; only `src/lang/*` overlaps.
- **Identity (C9).** New leaf `src/ts/process/utility/assistants/builtinIris.ts`: `BUILTIN_IRIS_ID` (a fixed UUID-v4 literal; any non-empty id is readable [`assistantModel.ts:readAssistants`]), `BUILTIN_IRIS_PRESET_ID`, `BUILTIN_IRIS_PERSONA` (the text moved from `iris.ts:irisPersonaBlock`, the 'iris' voice) and `isBuiltinIris(id)`. The id is the only authority; there is no `builtin` record key.
- **Record.** `assistantStore.ts:seedBuiltinIris({readsAppData})` reuses `createGate` through a private `buildRecord(draft, id)` factored out of `createAssistantRecord`, so there is no second creation path. It refuses when any stored entry, readable or not, carries the id (`carriesId`, which `assistantStore.ts` already has [R]; a repeat would make the second entry unreadable through `readAssistants` `seen`) (S12). It writes `{v:1,id,presetId,name:'Iris',readsAppData}` with one `assign`. Memory starts off (no `memory` key).
- **Preset (C5, advisor 5).** New `src/ts/manager/presetActions.ts:addSeededPreset` is a sibling of `addPreset` and writes the same way, by `push` onto `DBState.db.taskPresets` [R]. It writes `{id:BUILTIN_IRIS_PRESET_ID,name:'Iris',instructions:'',model}`, with `model` copied from `irisModelId()` (`otherAx` slot, else `subModel` [R]; MC-14715). The preset has **no persona** and must pass `validateTaskPreset`.
  - **Order and idempotence.** `reconcileBuiltinIris` first runs the record's admission without the preset check: container, limit and `carriesId` (`precheckCreateAssistant` with `preset-gone` ignored [R exists]). Only if that passes does it push the preset, and only when **no stored `taskPresets` entry, readable or not,** has `id === BUILTIN_IRIS_PRESET_ID`. Then it writes the record. A refused seed therefore never adds a preset, and retries never add a second one.
  - The preset is created only (a) together with a first seed of the record, or (b) when the existing built-in still points at `BUILTIN_IRIS_PRESET_ID` and no entry carries that id (a repair). A preset the user deleted after repointing the built-in is never re-created.
- **Persona and Reset (irisv2-P4).** `hybridPersona.ts:sendPersonaOf` gains one branch: for `isBuiltinIris(view.id)` with no non-blank own persona, it returns `BUILTIN_IRIS_PERSONA`, ahead of the preset's persona. `canStartHybrid` inherits it (it calls `sendPersonaOf`). Reset = `setAssistantPersona(id,'')`, which removes the key, so the installed build's text is used whatever preset the record points at.
- **Reconcile.** `reconcileBuiltinIris(source:'toggle'|'boot')` runs only when `irisEnabled === true` and `utilityAvailable()` (desktop or Android on a writable store2 page [R]). It refuses during `restoreInProgress()` or on a read-only page (the `irisLimitsSet.ts:refusalOf` pattern).
  - Toggle: the `acc.irisEnabled` row (today a plain `bindKey` check) gains a `setValue` that writes the flag and then, when the flag is on, reconciles with `readsAppData:true` (MC-14710). `inputShellSettingsData.ts` reuses the same item object, so one `setValue` covers both placements.
  - Toggle off (irisv2-P10, `Kind: product ruling`): turning Iris off calls `setAssistantReadsAppData(BUILTIN_IRIS_ID, false)` in the same `setValue` (both placements). The record, its preset, its conversations and its other settings stay. Turning Iris on again runs no seed for an existing record (the reconcile seeds only while no entry carries the id), so reads stay off until the user turns them on in Iris's settings. Because that setter is the one where E9 ends conversation grants (section 10), the toggle off also ends the built-in's grants once E9 is in. A refused write (`container`, or no readable record) leaves no record that can run with reads on, so it needs no extra handling: `setAssistantReadsAppData` returns the refusal before it writes [R `assistantStore.ts`].
  - Boot: one step after the database is live, in both boot paths (`bootstrap.ts`: the store2 install path and `checkNewFormat`; exact step [U]). It runs with `readsAppData:false` (MC-14715). Every restore ends in a reload (`rtbRestoreFinish.ts`, `rtbSettingsRestore.ts`, `storeImport.ts`), so a `.rtb` without the record re-seeds through the boot path. A `.bin` import keeps the page's assistants (`storeImport.ts:pageAssistants`).
  - A failed seed (limit or container) keeps Iris on, toasts the reason and retries on the next toggle or boot (MC-14715).
  - After a successful seed, from either source, the E7 import pass is scheduled once its switch is on (advisor 10; section 12).
- **One-time notice (F8).** `reconcileBuiltinIris('boot')` returns `seeded`. The boot then queues one notice with `alertPrompts.ts:queueNotice`, after the page may go live, beside the other boot notices: "Iris is now an assistant. Read app data is off; turn it on in Iris's settings."
  - No key is persisted: the notice follows from a boot seed, and a boot seeds only while the record is absent. A toggle seed shows none; a later boot finds the record and shows none.
  - A `.rtb` restore whose list lacks the record re-seeds and shows the notice again. That is accurate (reads are off again) and stated in section 18.
- **Guards.** `deleteAssistant` returns `{ok:false,reason:'builtin'}` before the confirm (`assistantLifecycle.ts`; it asks before marking). Duplicate copies only named fields, so the id and `readsAppData` are not copied. Rename, icon and states stay allowed (MC-13896 Q14).
- **Models outside the tool formats (advisor 10).** A built-in seeded from a model outside `UTILITY_FORMATS` that is not a plugin model is refused at send, as the Iris sheet refuses it today (`irisModelUnsupported`). That is today's behaviour and outside irisv2-P3 (see O5).
- **`.bin` (irisv2-P4).** No filter. The built-in and its preset are named like any assistant and preset through `assistantsLeftOut` and `taskPresetLabels` (`backuplocal.ts`). No code change; a test pins it.
- **Help text.** `irisPrivacy` widens to name workspace reads of characters, chats, modules and presets (MC-13896 Q12, MC-14361).
- Locale: about 7 keys (marker, reset and its confirm, delete refused, seed-failed toast, boot notice) plus `irisPrivacy` reworded. Persisted: a fixed id and one preset; no new key, no migration.
- **Tests:**
  | id | scenario | class | pre-fix base / expected failure | fixture |
  |---|---|---|---|---|
  | E2-T1 | toggle on seeds the record (reads on) and the preset once; a second toggle or boot adds nothing | R | DESIGNED, NOT DEMONSTRATED: on 8262c0059 the real `acc.irisEnabled` row has no `setValue` (calling it would be a setup failure), so the test toggles through the row's `setValue` when present and its bound key when absent; base then fails on the assert that the record exists | db through the real settings row |
  | E2-T2 | any entry carrying the id (readable or unreadable) blocks the seed | R | mutant-only (new export) | list with an unreadable `{id}` |
  | E2-T3 | boot seed writes reads off; a re-seed never turns reads on | R | mutant-only | - |
  | E2-T4 | delete is refused with no confirm | R | DESIGNED, NOT DEMONSTRATED: on base `deleteAssistant(<literal id>)` deletes (the test uses the literal, so base runs) | record written with the literal id |
  | E2-T5 | duplicate drops the id and `readsAppData` | C | passes before and after | seeded record |
  | E2-T6 | the `.bin` warning names the seeded built-in and its preset | C | passes before and after (naming is existing behaviour) | record from `seedBuiltinIris`, real `backuplocal` export input |
  | E2-T7 | boot after a `.rtb` restore without the record re-seeds it, preset first | R | as T1 | full `.rtb` built by the real writer (MC-329) |
  | E2-T8 | boot seed queues the notice once; a toggle seed queues none; a second boot queues none | R | mutant-only | `queueNotice` spy |
  | E2-T9 | Reset with the built-in pointed at another preset sends `BUILTIN_IRIS_PERSONA` | R | mutant-only | two presets |
  | E2-T10 | preset deleted while the built-in points elsewhere is not re-created at boot; deleted while it points at it is re-created | R | mutant-only | - |
  | E2-T11 | Quick Chat default, `defaultUtilityAssistantId` and scheduled-run lookups (`assistantAcceptsWork`/`findAssistant`) unchanged | C | passes before and after | - |
  | E2-T12 | no seed when `utilityAvailable()` is false | R | mutant-only | transport stub |
  | E2-T13 | Iris slot holds a plugin model: the seeded built-in sends (after H-P3) | C | after H-P3 only | v3 provider fixture |
  | E2-T14 | two boots with the assistant list at the limit: no record, **zero** presets; a third boot after a delete seeds one record and one preset | R | mutant-only | 100 records |
  | E2-T15 | an unreadable `taskPresets` entry with `id: BUILTIN_IRIS_PRESET_ID` blocks a second preset push | R | mutant-only | raw entry |
  | E2-T16 | built-in seeded with reads on; Iris toggled off through the row's `setValue`: `readsAppData` is false, and the record's other fields, its preset and a conversation bound to it are unchanged; toggled on again: `readsAppData` is still false and there is no second record or preset (irisv2-P10) | R | mutant-only (base has no built-in record and no `setValue`) | db through the real settings row; record from `seedBuiltinIris`; conversation built by `newConversationRecord` |
- **Mutants:** drop `carriesId` (T2); seed reads on at boot (T3); guard keyed on the name (T4); filter the built-in from the names (T6); skip the boot reconcile (T7); seed the record before the preset (T7); notice on a toggle seed (T8); persona fallback to the preset first (T9); re-create the preset on every boot (T10); drop the `utilityAvailable` gate (T12); push the preset before the admission check (T14); check only readable presets for the id (T15); toggle off writes only the flag (T16: reads stay on); the toggle-on reconcile writes `readsAppData:true` to an existing record (T16: reads on again).

## 7. E3b: suggestion cards in Hybrid runs (#2375; Refs #2374)
**Tier 2, critical (security + persisted format).** After E4 and after PR #2576 merges (both edit `conversationModel.ts`, `conversationStore.ts` and `utilityConversation.svelte.ts`; #2576 is OPEN [R `gh pr view 2576`]).
1. **Advertising.** `advertisedFor` gains `propose?` and honours it only with `appData && !readOnly`. It adds the five `iris-propose-*` tools and `iris-read-skill` (built-in text only) under `internal:iris`. The risuaccess bound reads of `irisToolList` are never advertised (they bypass E1 admission). `runSendWith` sets `propose` in the same synchronous step as `appData`, only when `persisted` and the model is not a plugin model (H-P3). `mcp.ts` already dispatches `internal:iris` (`createMCPClient` case and `dispatchToClient`).
2. **One admission for Iris tools on app-data runs (F2).**
   - `IrisClient.callTool` first checks `isAppDataRun(loop)`. If true, it refuses unless `interceptorsSuppressed(loop.signal)` and `stillAllowed(loop)` (`appDataClient.ts:handle` steps 1-3, `appDataRun.ts:stillAllowed` latch).
   - The target comes from a new `appDataRun.ts:currentTargetOf(loop)`, which runs `initialTargetHeld` before it reads `irisTargetOf`. That applies the MC-14563 drop (today `IrisClient.propose` reads `irisTargetOf` directly). Calling it once at the top of `callTool` also covers `callIrisListTool`, `proposeScript` and `readTriggers`.
   - Sheet loops, which are not app-data runs, keep today's path. If the item-3 fallback reads are advertised, they go through the same step.
3. **Addressing [U].** List proposals address entries by `IrisLoreTarget`/`IrisRegexTarget` index and id (`irisListKind.ts`). An investigator must confirm that `app_read` gives the model those indices. If it does not, `iris-read-lorebook-entries`/`iris-read-triggers` are advertised behind step 2 and refuse restricted targets (`isRestrictedCharacter`).
4. **Target.** `resolveIrisTargetCharacter(target, loop?)` (signature change) accepts `character-id`: a sole, non-group, non-trashed, non-cold holder that is in `scopeOf(loop)`. Private cards stay refused by the existing snapshot checks.
5. **Sink.** `irisCardSink.ts:createIrisCardSink(limits)` registers only when `persisted`. It refuses (the tool says "not shown") when:
   - the run is aborted;
   - the pending items in the conversation, stored plus this run, are at or over `readIrisCardLimit` (read once at run start);
   - the serialized stored item (section 3) would take the turn's cards past **half** of `turnBudget(turnBytes)`: 128 KiB at the 256 KiB default, 8 KiB at the 16 KiB minimum, never 0.
   - A size refusal tells the model to suggest less. `boundAssistantTurn` and `fitUsedMemory` subtract `irisCardReserve` beside `reminderCardReserve`.
6. **Persisted member and outcome writer.** Section 3 defines the member. `persistSettled` writes it like `reminderCardsMember`. `writeIrisCardOutcome` is the twin of `writeReminderCardOutcome`: it turns one pending item into a decided one (irisv2-P2) and carries every other item, known or unknown, unchanged in content.
7. **Apply (E-3).** `irisCardApply.ts:applyHybridCard(conversationId, turnId, n)` (dynamic import) takes the **cached live object** (section 3) and no caller-supplied confirmation.
   - It marks the card applying in memory first, so a double tap does nothing. It refuses while `utilityRunLive(conversationId)`.
   - It dispatches by `tool` before any target rule (advisor r3 item 5). A create card has no target and goes straight to E5's create apply (section 9). For every other card it then classifies the target. Selected and sole holder: apply. One non-group, non-trashed holder, resident **or stub**, that is not selected: outcome `not-open`; the card stays pending and offers "Open it to apply" plus the Open chip (MC-14711). Anything else (twins, a group, gone, trashed): settles `refused` with outcome `unusable`.
   - The apply dispatches by `tool`: field tools → `irisApply.ts:applyIrisProposal`; lorebook and regex list tools → `irisListApply.ts:applyListProposal`; the trigger script tool → `irisScriptApply.ts:applyScriptProposal`; E5's create and delete tools → their own apply (section 9) [R exports].
   - Script and background cards are applied only through the review record of that same object (section 5).
8. **Outcomes to the model.** Each decided item adds one `[Note] …` line to its turn in the next request, built from `parts` and `outcome` with the sheet's wording [U: where `labelledTurn` builds history].
9. **Open chip and `app_open_character`.** The engine lands here. The advertising switch flips in the UI-1 PR that renders the chip, so the tool is never advertised without it (MC-14368).
10. **MC-14714 guard.** A table-driven test runs every run shape and asserts that no advertised tool has an `internal:risuai` URL and that a forged `risu-set-*` call is refused by the advertised gate. Shapes: utility/hybrid × workspace/none × appData × propose × readOnly × plugin model. It extends the fake risuaccess counts in `pureToolsRun.svelte.test.ts` and `subRun.svelte.test.ts`.
- Help text: "Read app data" widens to "…and suggest changes you apply yourself" (MC-14717). Locale: about 6 keys (open to apply, Open chip, changed since suggested, can no longer be applied, card limit, open to see).
- **Tests:**
  | id | scenario | class | pre-fix base / expected failure | fixture |
  |---|---|---|---|---|
  | E3b-T1 | an opted-in saved foreground run advertises the propose tools; unsaved, opted-out, `readOnly`, sub and plugin runs do not | R | DESIGNED, NOT DEMONSTRATED: on 8262c0059 the opted-in set lacks `iris-propose-character-edit` | E3 `runSendWith` harness |
  | E3b-T2 | a propose call stores one pending item `{tool,target,args,fp}` with no `id` in `args`, and changes no field | R | as T1 | real character |
  | E3b-T3 | switch turned off mid-run: the next propose is refused and no item is stored | R | DESIGNED, NOT DEMONSTRATED: on base, `IrisClient.callTool(propose)` on a loop registered by `registerAppDataRun` with `allowed: () => false` and with a sink still calls the sink | `registerAppDataRun` + `registerIrisProposalSink` |
  | E3b-T4 | reading chip cleared (`targetHeld` false), no read in between: propose is refused | R | DESIGNED, NOT DEMONSTRATED: same base harness; the base resolves the initial target | same |
  | E3b-T5 | stored item whose `args` name `lowLevelAccess`, or a list op outside the set: reads `unusable`, Apply refused, field unchanged | R | mutant-only (new reader) | member written as the `.rtb` restore writes it (MC-329) |
  | E3b-T6 | stored item with an extra `addedHosts:[]` and a link in `args`: the warning shows | R | mutant-only | same |
  | E3b-T7 | live field changed after the propose: after a reload `fp` differs and the card reads `changed`; with no reload, the cached `live` card is re-checked on the next read and reads `changed` (advisor r3 item 6); Apply refused in both | R | mutant-only | store2 round trip; hand edit through the field setter |
  | E3b-T8 | target resident but not selected: `not-open`, still pending; after selecting, Apply succeeds | R | mutant-only (base has no Hybrid apply) | two characters, E0 history fake |
  | E3b-T9 | target is a store2 stub after a reload: `not-resident` with the Open chip; Apply gives `not-open`; after open, the card rebuilds without a reload and Apply succeeds | R | mutant-only | `stubFromEntry` boot fixture |
  | E3b-T10 | Hybrid script card: applies after the tick on the cached object; refused without it; refused after a real rebuild (a reload) | R | mutant-only | script fixture |
  | E3b-T11 | card limit 3 with 3 pending across earlier turns: the fourth is refused | R | mutant-only | - |
  | E3b-T12 | at `turnBytes` 256 KiB a 150 KiB item is refused; at 16 KiB the budget is 8 KiB and a 4 KiB item is stored | R | mutant-only | - |
  | E3b-T13 | Apply during a live run is refused; a double tap writes once | R | mutant-only | - |
  | E3b-T14 | a decided item keeps `parts` and `outcome`, drops `args` and `fp`, and the next request carries its `[Note]` | R | mutant-only | - |
  | E3b-T15 | card made in English reads with Korean labels after a language switch | C | - | locale switch |
  | E3b-T16 | unknown `tool` item: read-only, carried byte-equal through an outcome write on a sibling item | R | mutant-only | hand-built newer item |
  | E3b-T17 | MC-14714 guard over every run shape (item 10) | C | passes before and after | fake risuaccess |
  | E3b-T18 | `character-id` target that is trashed, a twin or cold: propose refused | R | DESIGNED, NOT DEMONSTRATED: base refuses every `character-id` target (the assert that a valid opened target proposes fails) | - |
  | E3b-T19 | two script cards on one turn: apply card 1, then tick and apply card 2 with no reload: it succeeds; a background card beside them keeps its tick too | R | mutant-only | two script proposals stored on one turn |
  | E3b-T20 | rename the character through card 1, then card 2 (stored `args` without `id`) still reads `live`; a stored item with `id: <old name>` also reads `live` | R | mutant-only | two field cards |
  | E3b-T21 | target trashed after the propose: the card reads `unusable` with Discard only | R | mutant-only | - |
- **Mutants:** honour `propose` under `readOnly` (T1); drop `stillAllowed` from the Iris admission (T3); read `irisTargetOf` directly (T4); snapshot from the stored item without parse (T5); spread stored members into the proposal (T6); skip the `fp` compare (T7); serve a cache hit without the before-against-live re-check (T7, no-reload case); `not-open` settles refused (T8); require residency for `not-open` (T9); cache `not-resident` results (T9); consume the confirmation by card coordinates instead of the object (T10); count only this run's cards (T11); drop the size check, or use a reserve that reaches 0 (T12); drop the `utilityRunLive` check (T13); keep `args` on decided items (T14); drop unknown items on rewrite (T16); add one risuaccess write tool to the propose set (T17); accept a trashed holder (T18); key the cache by the member or item object, or rebuild every item when the member changes (T19); keep `id` in stored `args` and parse it (T20); show a gone target as `changed` with Apply (T21).
- Failure scenarios: S3-S6, S8, S11, S13, S14, S15. S20 is owned by H-P3.

## 8. E2b: side chats (#2376)
**Tier 2, critical (persisted format).** After PR #2576 and after E3b (same `runSendWith`).
- **Tagged key (C8, irisv2-P1).** The record key `sideChatOf` is written once at creation through `newConversationRecord` (which gains the optional input). Values: `{k:'character',id}`, `{k:'group',id}` or `{k:'general'}`. A side chat always has `assistantId`, so #2576's bind-later never applies to it. An unsaved side chat holds the key in the transient `utilityConversation` state. A first save builds the record at one of two sites in `runSendWith`, and both pass the key (advisor r3 item 4) [R]: the direct `createConversation({ record: newConversationRecord(…) })` of a first send, and `saveUnsavedWhole(openAsConversation(…))` for a conversation that ran unsaved and is saved whole later. The key is never rewritten.
- **Which record is "the" side chat (advisor 2, irisv2-P8).** `findSideChat(key, assistantId)` is a read rule, not a storage invariant:
  - candidates are readable records whose `sideChatOf` equals the key and whose `readAssistantBinding` is `bound` to that assistant;
  - **writable** means `readOnlyReason(conversation) === null` (a newer mode or requirement token makes the record read-only; a newer turn member makes only that member read-only). A full record is still writable in this sense: fullness is a send refusal, not a read-only state;
  - the newest writable candidate wins, by list position (advisor r3 item 3). The list is append-ordered, which is creation order (`conversationStore.ts:readableConversations` "list (creation) order", `addWhole` appends [R]). `createdAt` is the device clock at draft open and is not compared, so a clock set back cannot make an old record win. Whether every load and restore path keeps the list order is [U] for E2b's plan; if one reorders it, `createdAt` becomes the first key with list position as the tie-break, and the clock case is stated as a limit. That is the side chat the side-chat screen opens (MC-14716 "switching back returns to the earlier one" holds per assistant);
  - every other candidate, read-only or older, is listed as an earlier side chat in the conversation list and stays exempt from the count;
  - two records for one pair after a restore or a crash are therefore well defined, with no write.
- **Full side chat (irisv2-P8).** A send to a full side chat is refused as today with `conversation-full` (`prepareSend` step 4 [R]). For a side chat the screen offers "Start a fresh side chat" instead of the generic text. `startFreshSideChat(key, assistantId)` opens an unsaved draft with the same key and assistant. Its first send creates the record, which is then the newest writable one. The full record is not touched and stays as an earlier side chat. Until that first send, reopening finds the full record again and offers the choice again. No stored turn is dropped or rewritten (I5).
- **Target of a side-chat send (G-S3; MC-14712).** In `runSendWith`, in the same synchronous stretch as today's target read, a new `recordTargetOf(sideChatOf, importedFrom)` decides first:
  - `{k:'character', id}`: the target is the `listable` sole holder of that chaId (the rule of `appDataReadingEntry` [R], factored into `appDataTargetOfChaId(chaId)`), through `appDataTargetOfEntry`; null when no such holder exists. The selection and the reading binding are **never** read. There is no `targetHeld` epoch, because the key never changes.
  - `{k:'group'}` and `{k:'general'}`: no target, whatever is selected or bound.
  - No `sideChatOf` and no character `importedFrom` (section 12): today's rule unchanged (selection, else the reading binding).
  - A card for X made while Y is selected applies through `not-open` and the Open chip (MC-14711), which is why the side chat is hostable while a character stays selected.
- **Pointer.** The root key `sideChatAssistantId` reads as absent → the built-in when readable, else none. A value naming no readable assistant reads as absent and is never rewritten. `removeAssistantRecord` deletes it when it names the removed id, as it already does for `defaultUtilityAssistantId` [R]. Quick Chat keeps `defaultUtilityAssistantId` (MC-13896 Q13). Handling per I9:
  - `.bin` export deletes it silently, like `defaultUtilityAssistantId`;
  - it goes into the `storeImport.ts` keep-list beside `pageAssistants`;
  - it goes into the settings-only **excluded** list, like `defaultUtilityAssistantId`;
  - a full `.rtb` carries it in the config.
- **Count exemption (C3, G-S4, irisv2-P1).** `exemptFromCount(record)` is true when `sideChatOf` or `importedFrom` is present.
  - Step 6 of `prepareSend` [R] counts only non-exempt readable conversations, and an exempt record skips the count term entirely (advisor r3 item 2): `remove = saved === undefined && limits.count > 0 && !exemptFromCount(measured.record) ? max(nonExemptReadable − count + 1, 0) : 0`. A new side chat is therefore never refused, sent unsaved or made to delete an ordinary conversation by the count, even when ordinary conversations are above a lowered limit.
  - `deletionCandidates` drops exempt conversations, so neither the count path nor the total-size loop ever offers one.
  - Total size still counts them (irisv2-P1). Consequence (advisor 9): when side chats fill most of the total, the prompt offers the user's ordinary conversations, oldest first, and reports storage full only when those would not be enough. The storage-full text (`refusalStorageFull` and the `storage-full` notice) is reworded to add that side chats and Iris history are deleted from the conversation list (I8: all 8 locales; copy per ui-copy.md).
- **Removed character (irisv2-P1).** A `k:'character'` side chat whose chaId has no holder, trashed or not, is shown as "From a removed character". Derived at display time; no write.
- **Scale [U].** The stage plan measures the send-gate scan and memory with 500 side chats on the Note 9 (a soft bar), because side chats are outside the count limit. Storage has no hard cap near: `MAX_PAGES` 4096 × `PAGE_ENTRIES` 64.
- `.bin`: conversations are already left out (`backuplocal.ts` `utilityConversations`).
- Locale: about 6 keys (setting label, hint, removed-character marker, general side chat title, earlier side chat marker, "Start a fresh side chat") plus the storage-full rewording.
- **Tests:**
  | id | scenario | class | pre-fix base / expected failure | fixture |
  |---|---|---|---|---|
  | E2b-T1 | a side chat carries the tagged `sideChatOf` and is found again after a reload | R | mutant-only (new key) | store2 round trip |
  | E2b-T2 | a second open for the same pair reuses it; another assistant gets its own | R | mutant-only | - |
  | E2b-T3 | 200 ordinary conversations plus 50 side chats: a new ordinary send asks to delete 1, never a side chat | R | DESIGNED, NOT DEMONSTRATED: on 8262c0059 records with an extra `sideChatOf` are counted and offered (extras travel), so the assert "remove = 1, no side chat offered" fails | records built by `newConversationRecord` plus the extra |
  | E2b-T4 | a `.bin` import keeps `sideChatAssistantId` | R | DESIGNED, NOT DEMONSTRATED: on base the key is replaced by the `.bin`'s (absent) value | `.bin` from the real exporter (MC-329) |
  | E2b-T5 | group and general side chats: one each per assistant | R | mutant-only | group fixture |
  | E2b-T6 | a purged character's side chat stays and is marked removed | C | - | - |
  | E2b-T7 | Quick Chat is unchanged; a settings-only `.rtb` does not carry the pointer | C | passes before and after | real `.rtb` writer |
  | E2b-T8 | 200 ordinary conversations, then the first send of a new side chat: no prompt, and it is saved with its key | R | mutant-only (base cannot open a side chat) | count limit 200 |
  | E2b-T9 | X's side chat sent with Y selected: the app-data target is X, never Y; with X trashed: no target | R | mutant-only | two characters |
  | E2b-T10 | general side chat with the reading binding set to X and nothing selected: no target; group side chat with a character selected: no target | R | mutant-only | `bindAppDataReading` |
  | E2b-T11 | two records for one pair: the newer opens; a newer read-only (newer-mode) record is skipped for the older writable one; the other is listed as earlier and stays exempt; the newer record (later list position) with the smaller `createdAt` still opens | R | mutant-only | records built by `newConversationRecord` |
  | E2b-T12 | full side chat: the send gives `conversation-full`; `startFreshSideChat` opens a draft with the same key; after its first send `findSideChat` returns it; the full record is byte-equal and still exempt | R | mutant-only | `conversationBytes` 16 KiB |
  | E2b-T13 | total size: side chats fill most of the total; a new ordinary send offers only ordinary conversations, oldest first; when they are not enough, `storage-full` | R | DESIGNED, NOT DEMONSTRATED: on base the side chats (with the extra) are offered first when they are the oldest | same fixture as T3 |
  | E2b-T14 | `removeAssistantRecord` of the pointed-at assistant deletes `sideChatAssistantId` | R | mutant-only | - |
  | E2b-T15 | 150 ordinary conversations with the count limit lowered to 100, then the first send of a new side chat: no prompt, saved with its key; a new ordinary send then asks to delete 51 | R | mutant-only (base cannot open a side chat) | records built by `newConversationRecord`, count limit 100 |
  | E2b-T16 | a side chat that first ran unsaved (a declined total-size prompt) and is saved whole later through `openAsConversation` carries `sideChatOf` and is found by `findSideChat` | R | mutant-only | total limit set to force the prompt, then raised |
- **Mutants:** always create (T2); count exempt conversations (T3); offer side chats for deletion (T3, T13); drop the keep-list entry (T4); bare-chaId key (T5); keep the "+1" for an exempt record (T8); take the selection for side chats (T9); take the reading binding for the general side chat (T10); pick the first record found, or ignore `readOnlyReason` (T11); order by `createdAt` (T11, the clock case); the revision-3 formula `nonExemptReadable − count + (exempt ? 0 : 1)` (T15); pass the key at one creation site only (T16 or T1); `startFreshSideChat` reuses or trims the full record (T12); leave the pointer on remove (T14).

## 9. E5: create and delete character cards (#2375)
**Tier 2, critical (lifecycle, asset GC); opus-reviewer plus an adversarial reviewer (SIZING 4).** After E3b (card infrastructure).
- **Delete (MC-13894 Q7).** Tool `iris-propose-character-delete` (`free`, `internal:iris`); target = the run target, or an `id` in `scopeOf`. A delete card follows MC-14711 as ruled: it applies only when its character is open (otherwise `not-open` and the Open chip), and `trashSlotsNow` then deselects. Deleting without opening would be a new maintainer question, not a design choice.
  - The card shows live facts only, read at render: name, chat count (`chats.length`, or `coldChatCount` for a stub), asset count (`deriveCharacterAssets`, `assetList.ts`; a stub's count is [U]), and "Moves to the trash, restorable for 30 days" (`TRASH_PURGE_AGE_MS`, `trashPurge.ts`). Stored item: section 3 format, `k:'character'`, `fp` of `{}`.
  - Apply uses a new export `characters.ts:trashCharacterBySlot(slot, report)`, which wraps `trashSlotsNow` the way `trashImportedCharacters` does. There is no confirm: the card tap is the confirm.
  - Before it trashes, it re-resolves the slot by chaId with the predicate `trashCharacters` uses (`visibleCharacterIds()`): sole holder, not a group, not already trashed, not hidden (`§playground`/`§temp`).
  - `trashSlotsNow` already stops work, stamps `trashTime`, records `trashOrigins`, repairs the order, marks saves and deselects. Undo uses `libraryUndo.ts:postTrashUndo`. One delete per card.
- **Create (MC-13894 Q8).** Tool `iris-propose-character-create`: name, description, first message, optional lorebook seed (at most 10 entries, existing lore value caps). Stored item: `target:{k:'new-character'}` with no id, and `fp` of `{}` (section 3; advisor r3 item 5). It reads `live` when its parse passes, with no target, residency or open rule, and Apply dispatches to the create apply before any target classification (section 7 item 7). The applied item records the created chaId in `parts` (`{created: <chaId>}`).
  - Apply follows `createNewCharacter`: `createBlankChar()`, set the fields, push, `checkCharOrder()` (top-level end), `markCharacterForSave(newChaId)` (marked explicitly even if a push alone is tracked [U]), and `logChange(chaId,'new')`. Never selected. No assets, scripts or import.
- **Limits (MC-14718; G-S6 create-cap rule).** `irisPendingDeleteLimit` and `irisPendingCreateLimit` default to 1 (MC-13895) and go up to 10 behind `irisHigherLimits` (MC-14191). They count **pending** cards of that tool in the conversation, stored plus this run, read once at run start, like the card limit. Revision 1's "cap 3 creates per conversation (applied + pending)" is **dropped**: it was not a ruling, and MC-14718 now sets the bound. Every create or delete card also counts toward `irisCardLimit`. Handling per I9:
  - `SETTINGS_FIELDS` beside `IRIS_FIELDS`;
  - `.bin` export deletes them under the existing named Iris-limits kind (`backuplocal.ts` presence check, `binLeaveOut.ts`);
  - `storeImport.ts:pageIrisLimits` keeps them.
- **Settled lifecycle items (inherited from revision 1, Gate 1 re-checked).** (a) Asset GC: per-character asset lists derive from any stored character, with no `trashTime` filter in `assetList.ts`; the sweep parity fixture already holds a trashed character's image as reachable (`sweepParityFixture.ts` `cha-trashed`). (b) Chats: trashing writes only `trashTime` and the order and origins. (c) Dirty dependencies: `trashTime` is a moved entry field whose save `scoped.ts`/`saveEncoder.ts` handle; `trashOrigins` and `characterOrder` are config fields mutated in place (`trashOrigin.ts` header, `delta.ts` "three records"). Reusing `trashSlotsNow` keeps all three.
- Locale: about 7 keys.
- **Tests:**
  | id | scenario | class | pre-fix base / expected failure | fixture |
  |---|---|---|---|---|
  | E5-T1 | delete card Apply moves to trash; Undo restores folder and position; chats intact | R | mutant-only (tool absent on base) | real order with a folder |
  | E5-T2 | after apply plus a store2 save, `trashTime`, `trashOrigins` and `characterOrder` are all persisted | R | mutant-only | store2 save harness |
  | E5-T3 | a trashed character's assets survive a GC sweep | C | passes on base | sweep fixture |
  | E5-T4 | delete of an out-of-scope id, a twin chaId or an already-trashed character is refused | R | mutant-only | - |
  | E5-T5 | create Apply adds at the top-level end, unselected, marked for save, logged `new`; no scripts or assets accepted | R | mutant-only | - |
  | E5-T6 | pending-delete limit 1: a second pending delete is refused; above 1 only with the toggle; at most 10 | R | mutant-only | - |
  | E5-T7 | `.bin` round trip of a created and of a trashed character equals the upstream shape (no new field) | C | passes before and after | `.bin` built by the real exporter |
  | E5-T8 | a `.bin` import keeps both limits | R | DESIGNED, NOT DEMONSTRATED: base replaces them with the `.bin`'s values | real exporter `.bin` |
  | E5-T9 | a delete of a hidden (`§playground`/`§temp`) character is refused | R | mutant-only | hidden slot |
  | E5-T10 | pending-create limit 1: a second pending create is refused; after the first is applied, a new create is stored | R | mutant-only | - |
  | E5-T11 | a pending create card survives a reload, reads `live` (no target rule) and applies; the decided item carries `parts.created` with the new chaId, and the next request's `[Note]` names the character | R | mutant-only (tool absent on base) | store2 round trip |
- **Mutants:** trash without the re-resolve (T4); skip `markCharacterForSave` on create (T5/T2); count creates per run instead of per conversation (T10); count applied creates (T10); ignore the opt-in above the default (T6); upper bound 3 (T6); drop the key from `pageIrisLimits` (T8); re-resolve without `visibleCharacterIds` (T9); store a create card as `k:'character'` with an empty id, or classify the target before the dispatch by `tool` (T11: the card reads `unusable`); drop `created` from the decided item (T11).
- Failure scenarios: SIZING 7.4 (1)-(8), S15 (identity drift between propose and apply).

## 10. E9: conversation-long read grants with the asker (#2375; irisv2-P5, irisv2-P7)
**Tier 2 (security enforcement). No persisted format.** After E3b (shares `appDataRun.ts`). Parallel with E5 and E6. It does not gate the UI-2 cards.
- **Store.** `appDataSessionGrants.ts` keeps page memory: `Map<conversationId, {assistantId, chaIds:Set}>`. `scopeOf(loop)` adds the run's conversation set only when the run's assistant equals the stored `assistantId`. A grant made under one assistant therefore never carries to another after #2576's bind-later (Gate 1 round 2 non-blocking note). The asker gains "Allow for this conversation" beside the one-run choice. The module is a leaf with no database import (Node-safe).
- **Clearing (advisor 3) [R].** Only one setter writes the switch: `assistantStore.ts:setAssistantReadsAppData(id, on)`. Only one path removes a record: `assistantStore.ts:removeAssistantRecord(id)` (used by `deleteAssistant`).
  - `setAssistantReadsAppData(id, false)`, after its write succeeds, clears the sets of every conversation granted under that assistant.
  - `removeAssistantRecord(id)` does the same.
  - Turning Iris off calls `setAssistantReadsAppData(BUILTIN_IRIS_ID, false)` (irisv2-P10, section 6), so it ends the built-in's conversation grants through the same clear (row E9-T7).
  - `deleteConversation(id)` clears that conversation's set, and so do `deleteAllConversations` and `deleteOldest` (Gate 1 round 3 non-blocking note: not a leak, since ids are fresh, but it keeps the page-memory map bounded).
  - The `stillAllowed` latch also clears the set of the run's conversation (second line).
  - A whole-list replacement of the assistants happens only at a restore or a `.bin` import, and both end in a reload, which empties page memory.
  - So turning the switch off and on between replies, with no run live, ends every conversation-long grant.
- **Private content (irisv2-P7).** The private-content confirm (`privateOnce`) stays per reply: a conversation-long grant covers which characters may be read, and a private-license card still asks every reply (MC-14364, MC-14367).
- Locale: about 2 keys.
- **Tests:**
  | id | scenario | class | pre-fix base / expected failure | fixture |
  |---|---|---|---|---|
  | E9-T1 | a conversation grant survives a second run of the same conversation and not another conversation's | R | mutant-only (new module) | two conversations |
  | E9-T2 | switch-off during a run clears it | R | mutant-only | - |
  | E9-T3 | grant, then switch off and on with no run live: the next run asks again | R | mutant-only | settings setter |
  | E9-T4 | the assistant is deleted and the conversation rebound (bind-later): the next run asks again | R | mutant-only | #2576 bind-later |
  | E9-T5 | reload starts empty | C | - | - |
  | E9-T6 | a private character still asks each run under a conversation grant | R | mutant-only | private-license card |
  | E9-T7 | a conversation granted under the built-in; Iris toggled off through the settings row with no run live: the next run of that conversation asks again (irisv2-P10) | R | mutant-only | E2a's settings row and built-in record; carried by whichever of E2a and E9 merges later (section 16) |
- **Mutants:** key by assistant only (T1); keep the set on the latch (T2); clear only in the latch (T3); key by conversation only, ignoring the assistant (T4); session-wide private confirm (T6); the Iris toggle writes `readsAppData` on the record directly instead of through `setAssistantReadsAppData` (T7: the grant survives; E2-T16 still passes, which is why T7 exists).
- Remembered grants: the follow-up issue (irisv2-P6, `Kind: scope cut`). It needs its own sizing: where a device-local value lives on Android, and what a restore does. `folderGrants.ts` is the desktop store and a precedent only for the duration names.

## 11. E6: wider writes (MC-14713; C6)
- **Process.** One stage plan and one Gate 1 for all four kinds, then a batch (MC-14550) in two PRs: **E6-1** settings plus personas (no Studio History; before and after plus the `fp` stale check), and **E6-2** modules plus presets (Studio History owners: `moduleOwnerKey`, `presetOwnerKey` in `ownerPhase.ts`). Each PR gets its own Gate 2. After E5.
- **Format.** No new persisted shape. Each kind adds tools with their own parse and snapshot steps, plus a reader kind `k`; older builds read the new items as `unknown` (read-only).
- **Rules.**
  - Settings: a written-key allow-list constant separate from the read allow-list (MC-13891 Q4: temperature, max tokens, theme, line height, global modules), re-checked at apply. Keys, plugins, grants, approval policy, MCP/stdio and sync never.
  - Modules: info, lorebook, regex and background embedding; never `lowLevelAccess` (mirrors `MODULE_INFO_FIELDS`). Scope = attached modules (MC-14362). Apply only on an open module: "Open it to apply" (irisv2-P5), because `studioSetters.ts:resolveLiveTarget` resolves a module only with `openModuleId`. Background embedding uses the E4 review record: E6 adds the module's background-embedding field to `needsReview`, so it needs the explicit tick and shows the full escaped text (section 5, I10). The disclosure list, including its note that a module's embedding is joined to the character's background when shown, is the follow-up (section 16).
  - Presets: the MC-14361 non-secret field set; never keys, endpoints, plugin or proxy fields; re-checked at apply. They resolve through `ownerTargets.ts` session adapters, not `resolveLiveTarget`, to be settled in the E6 plan.
  - Personas: name, description, note. Owner and undo path [U].
- **Tests per kind.** R allow-list mutant (a key outside the list applies), R stale (`fp`), C `.bin` round trip of the edited object, R "open it to apply" for modules. About 3-6 locale keys per kind.

## 12. E7: Iris history import (#2376), merged switched off; E8 switches it on (C4, F7, G-S5, irisv2-P7)
**Tier 2, critical (persisted format, MC-350/6896).** After E2a and E2b. Parallel with E5 and E6.
- **Store layout.** `side.iris` is a forage side section over the `iris_dialogues` store (`sideStores.ts` `STORE_KINDS`, `IRIS_STORE`). Records are key/value lines sorted by key. A restore validates in a first pass, then clears and writes. Keys are `dialogue:<id>`, `current_dialogue` and `unreadable:<key>` (`irisDialogue.ts`). A bucket is a rolling window of 200 lines and 100,000 characters (`IRIS_MAX_CHARS`).
- **Switch.** `IRIS_IMPORT_ENABLED = false` in new `src/ts/iris/irisImport.ts`. The E8 PR sets it to true, in the same PR that removes the sheet and the delete-all button (MC-14719). From then on no bucket can change after its import.
- **Trigger.** One pass, lazily and in sequence, one bucket at a time. It runs at boot after go-live **and after a successful toggle seed** (advisor 10), only when the switch is on, `utilityAvailable()` holds and the built-in is readable; otherwise the next boot or toggle retries. A pass already running is not started twice.
- **Reader.** `readBucketForImport(key)` is read-only and never calls `setItem` (unlike `loadIrisBucket`, which writes the unreadable copy). `unreadable:*` keys and buckets that are not fully readable are skipped and kept (MC-14719).
- **Shape (G-S5, irisv2-P7).** Every imported bucket becomes its **own** conversation: `assistantId: BUILTIN_IRIS_ID`, `importedFrom: <key>`, title "Iris history". **No import writes `sideChatOf`**, so an import never creates a second side chat for any pair (MC-14716) and never rewrites an existing one.
  - The display class comes from the key at display time: `dialogue:<id>` with a group holder → group history; with a character holder → that character's history; with no holder (an orphan) → history of a removed character (irisv2-P1); `current_dialogue` → general history.
  - **Reading binding (irisv2-P7).** For a `dialogue:<id>` key with a character holder, `recordTargetOf` (section 8) gives that chaId as the send target, by the same rule as a `k:'character'` side chat. General, group and orphan imports have no target (MC-14719 "bound to no character"). No new record key is needed.
  - Line mapping: 'You' → user, 'Iris' → assistant; consecutive same-role lines are merged; 'Note' lines are attached as `[Note]` text (the `irisRequestWindow` rule); intro `tip` lines are dropped.
- **Whole or nothing.**
  - A bucket is refused, with nothing written and no marker, when: a merged turn is over `turnBudget`; the conversation is over `conversationBytes`; adding it passes `totalBytes`; or `createConversation` refuses (`entry-full`, `too-many-pages`).
  - It never truncates and never calls delete-oldest. Imports are exempt from the count (irisv2-P1).
  - One notice per pass names how many buckets wait; a later pass retries them. A bucket can reach about 300 KiB of UTF-8, so it fits the defaults (256 KiB turn, 4 MiB conversation) except one very long merged run, which is refused, not cut.
- **Markers (S16, advisor 10).** After the async bucket read, `createConversation` and the root-map write `irisHistoryImports[key] = {at}` are assigned **in one synchronous step**, with no await between, so both land in the same save and no crash window exists between them. Either marker still blocks a re-import: the conversation's `importedFrom` (also the label and the exemption flag), or the root map (the authority after the user deletes the conversation). Per I9:
  - the root map is in the `storeImport.ts` keep-list;
  - it is in the settings-only **excluded** list, so a settings restore never marks buckets whose conversations it did not restore;
  - a full `.rtb` carries it with the conversations;
  - the `.bin` export deletes it, covered by the already-named Iris-history kind (`binLeaveOut.ts`) [U: whether that kind is listed when only the map exists; E7's Gate 1 checks the leave-out sheet].
- Locale: about 3 keys (history title, waiting notice, removed-character history).
- **Tests:**
  | id | scenario | class | pre-fix base / expected failure | fixture |
  |---|---|---|---|---|
  | E7-T1 | `iris_dialogues` bytes are identical before and after a pass (no `setItem` or `clear`) | C | - | store spy |
  | E7-T2 | general, group, character and orphan buckets each import as one conversation with `importedFrom` and no `sideChatOf`, shown with the right display class | R | mutant-only | real keys |
  | E7-T3 | over-limit bucket: refused, no conversation, no marker, nothing deleted, notice queued; a later pass with larger limits imports it | R | mutant-only | `turnBytes` 16 KiB |
  | E7-T4 | after the user deleted the imported conversation, a second pass does not re-import (root map); with the root map absent but the conversation present, it does not either (`importedFrom`) | R | mutant-only | - |
  | E7-T5 | a `.bin` import keeps `irisHistoryImports` | R | DESIGNED, NOT DEMONSTRATED: base replaces the root key | real exporter `.bin` |
  | E7-T6 | a settings-only `.rtb` restore does not carry the map | C | passes before and after | real `.rtb` writer |
  | E7-T7 | unreadable bucket skipped, no `unreadable:` copy written | R | mutant-only | - |
  | E7-T8 | switch off: no pass runs | C | - | - |
  | E7-T9 | an existing general side chat with the built-in plus an import of `current_dialogue` leaves exactly one conversation with `sideChatOf {k:'general'}` for the built-in, and `findSideChat` still returns it | R | mutant-only | side chat built by E2b's writer |
  | E7-T10 | an imported history of X sent with Y selected targets X | R | mutant-only | two characters |
  | E7-T11 | a toggle seed with the switch on runs the pass without a reboot | R | mutant-only | - |
  | E7-T12 | the conversation and the marker are assigned with no await between them (a save hook sees both or neither) | R | mutant-only | `DBState.db` save spy |
- **Mutants:** check only the root marker (T4 second case); check only `importedFrom` (T4 first case); await between the two writes (T12); truncate instead of refusing (T3); call delete-oldest (T3); drop the keep-list entry (T5); use `loadIrisBucket` (T7); write `sideChatOf` on import (T2, T9); take the selection for imported history (T10); run the pass at boot only (T11).

## 13. E8: retire the Iris shell and switch on the import (#2376)
**Tier 2** (it switches on a persisted-write trigger). After E7, H-P3 and the UI-1 parity sign-off (the VN skin is kept as a side-chat theme, MC-13897).
- **Delete:** `IrisModal.svelte`, `IrisSheet.svelte`, `irisSession.svelte.ts`, `iris.ts` (its persona text moved in E2a), `irisPersona.ts` (only after the `assistantPersona` consumers are gone; the key stays deleted from `.bin` in `backuplocal.ts`), the risuaccess read wiring of `irisclient.ts`, the ChatShell handle (`ChatShell.svelte` `iris=`), the settings rows `acc.irisPersona` and `acc.irisDeleteAll` (MC-14719), and their tests.
- **Set:** `IRIS_IMPORT_ENABLED = true`.
- **Keep:** the `irisDialogue.ts` reader and key scheme, `IRIS_STORE`, `side.iris`, the `irisHistory` leave-out kind and `irisHistoryPresent`, the unreadable-copy rule, the speaker values, `irisEnabled` (privacy opt-in and seed trigger), `irisCardLimit`/`irisToolRounds`/`irisHigherLimits` (now used by Hybrid cards), and the propose/apply core.
- **Tests:** C the leave-out warning still names Iris history; C `.rtb` export and restore of `side.iris`; R the first boot with the switch on imports and the second does not (DESIGNED, NOT DEMONSTRATED: on the E7 merge the switch is off, so the assert that a conversation exists fails); `pnpm check` shows no importer of the deleted files.
- **Mutant:** leave `IRIS_IMPORT_ENABLED` false (the R row).
- Removed locale keys are deleted from all 8 files in the same PR (parity).

## 14. Seams for UI sessions (Opus, frontend-design)
- **UI-1 (#2376).**
  - Engine calls: `findSideChat`, `startFreshSideChat`, `sideChatAssistant()`, `readIrisCards`, `irisCardLive`, `applyHybridCard`, `discardHybridCard`, and the review-record controls (`needsReview`, `createReview`, `setTicked`, `markFullOpened`). Card components are keyed by their live object (section 3).
  - States to render: `not-open` with the Open chip (`changeChar` on tap only, MC-13892), `not-resident`, `changed`, `unusable`, `unknown`, the removed-character marker, the earlier-side-chat marker and the "Start a fresh side chat" offer on `conversation-full`.
  - Also: `isBuiltinIris`, the Iris history display classes, and the `app_open_character` advertising switch.
  - Background and script cards use the review controls as the sheet does (section 5): the full escaped text (`escapeForApproval`, text interpolation), "Show more" on the proposed side calling `markFullOpened`, and the tick, with Apply disabled until the record is ready. The proposed markup is never rendered (I10). UI-1's plan repeats E4-T13 and E4-T14 on the Hybrid card component.
  - The side chat must be hostable while a character stays selected (MC-14711; Quick Chat over a character already keeps `selId`).
  - VN theme: status from `assistantStatus.ts:assistantRunStatus`, images from `assistantModel.ts:resolveAssistantImage`. The #2385 emotion hook is a pure seam `pickAssistantEmotion(view, reply, signal)`, called once after `persistSettled` of a foreground side-chat turn only when the VN theme shows and the assistant has a non-status state image. Default method: none, so no extra paid call (MC-14716); the opt-in reuses `emotionClassifier.ts` and `emotionDecision.ts:runEmotionDecision`.
- **UI-2 (#2375).** Create and delete cards plus the trash Undo toast (`postTrashUndo`). Depends on E5 only. The grant choice ships with E9.

## 15. Product questions
- No product question is open.
- **PQ-3 (answered by irisv2-P10, `Kind: product ruling`, 2026-12-22: option 1 "Off also turns reads off").** Turning Iris off sets the built-in's "Read app data" off through `setAssistantReadsAppData(BUILTIN_IRIS_ID, false)`, which also ends E9's conversation grants; the record, its conversations and its other settings stay; turning Iris on again does not switch reads back on. Applied in section 6 (E2-T16) and section 10 (E9-T7). Option 2 ("record stays as set") was not chosen; deleting the record or its conversations was never offered.
- Answered earlier: the advisor escalation's PQ-2 by irisv2-P9 (`Kind: scope cut`: scheduled runs on a plugin model stay refused for now; follow-up issue under #2150). As a scope cut it bounds only H-P3; it is never a criterion for the follow-up. Revision 2's Q-1 and Q-2 by irisv2-P7; the advisor's PQ-1 by irisv2-P8; revision 1's Q-A..Q-I by MC-14710..14719 and irisv2-P1..P6.
- Rulings applied: MC-14710, MC-14715 (E2a seed), MC-14711 (`not-open`, also for delete cards), MC-14712/14716 and irisv2-P1/P8 (E2b), MC-14713 and irisv2-P5 (E6), MC-14714 (E3b guard), MC-14717 (E3b help text), MC-14718 (E5 limits), MC-14719 and irisv2-P7 (E7/E8), irisv2-P2 (decided cards), irisv2-P3 (H-P3, attended kind), irisv2-P9 (H-P3, scheduled kind; scope cut), irisv2-P4 (E2a `.bin`, Reset), irisv2-P5/P6/P7 (E9), irisv2-P10 (E2a toggle off, E9-T7), irisv2-P11 (E4 without the disclosure list; scope cut, follow-up in section 16).
- No other new decision is proposed. Dropping revision 1's create cap of 3 (section 9) applies MC-14718; it is not a new ruling.

## 16. Order, parallelism and build tickets
| step | stage | waits for | beside |
|---|---|---|---|
| 1 | H-P3, E4 | - | each other |
| 2 | E2a | H-P3 | E4, E3b |
| 2 | E3b | E4, PR #2576 | E2a |
| 3 | E2b | #2576, E3b, E2a | E5, E9 |
| 3 | E5, E9 | E3b | E2b, each other |
| 4 | E6 (Gate 1, then E6-1, E6-2) | E5 | E7, UI |
| 4 | E7 (switched off) | E2a, E2b | E5, E6 |
| 5 | UI-1 / UI-2 | E3b+E2b / E5 | each other |
| 6 | E8 | E7, H-P3, UI-1 parity | - |

**Serialize-on-merge points (E-1).** These stages run beside each other but share files with small additive hunks; the later PR rebases on the earlier one:
- `drive/storeImport.ts` (keep-list and the `importStore` call line), `storage/store2/legacy/importTree.ts` (request type and `applyImportOverlay`), `storage/store2/legacy/importStream.ts` (request type), `drive/rtb/settingsFields.ts`, `drive/backuplocal.ts`: E2b, E5, E7 (Gate 1 round 3 E-3).
- `utilityConversation.svelte.ts` `runSendWith`: H-P3, E3b, E2b, E9 (E2b's target and count, E9's asker and conversation id).
- `assistantStore.ts`: E2a (seed), E2b (pointer on remove), E9 (grant clears).
- `UtilityScreen.svelte`: UI-1 and UI-2.
- `src/lang/*`: every stage.
- Row E9-T7 needs both E2a's settings row and E9's grant store; the stage plan of whichever of E2a and E9 merges later carries it.

| proposed issue title | Refs | depends on | tier | model note |
|---|---|---|---|---|
| Hybrid: send plugin-added models on attended assistant runs without tools (irisv2-P3, irisv2-P9) | #2150 | - | 2 (security) | Opus plan + opus-reviewer |
| Hybrid: scheduled runs on plugin-added models while the app is open (follow-up, irisv2-P9 scope cut; blocks neither E2a nor E8) | #2150 | H-P3 | 2 (sizing first: scheduler rulings MC-13709, the advisor escalation's NEXT INVESTIGATION) | Opus |
| Iris v2 E4: one review tick for background code and scripts (irisv2-P11: tick and full escaped text, no disclosure list) | #2375 | - | 2 critical | Opus; jsdom tests |
| Iris v2 E2a: built-in Iris assistant, bundled preset and seeding | #2376 | H-P3 | 2 critical | Opus |
| Iris v2 E3b: suggestion cards in Hybrid runs | #2375, #2374 | E4, PR #2576 | 2 critical | Opus |
| Iris v2 E2b: side chats per character, group and general | #2376 | #2576, E3b, E2a | 2 critical | Opus |
| Iris v2 E5: create and delete character cards | #2375 | E3b | 2 critical | Opus + adversarial reviewer |
| Iris v2 E9: read grants for the whole conversation | #2375 | E3b | 2 (security) | Sonnet coder, opus-reviewer |
| Iris v2 E6: settings, persona, module and preset cards (one Gate 1, two PRs) | #2375 | E5 | 2 | Opus plan; Sonnet coders |
| Iris v2 E7: import Iris history (merged switched off) | #2376 | E2a, E2b | 2 critical | Opus |
| Iris v2 UI-1: side chat screen and cards | #2376 | E3b, E2b (and E2a through it) | 2 | Opus frontend-design |
| Iris v2 UI-2: create/delete cards and trash undo | #2375 | E5 | 2 | Opus frontend-design |
| Iris v2 E8: retire the Iris sheet and switch on the history import | #2376 | E7, H-P3, UI-1 | 2 | Sonnet coder, opus-reviewer |
| Remembered read grants and their list (follow-up, irisv2-P6 scope cut) | #2377 | E9 | 2 critical (sizing first) | Opus |
| Iris v2: background markup disclosure list (follow-up, irisv2-P11 scope cut; known pitfalls below) | #2375 | E4 (module embeddings: also E6-2) | 2 critical (security; sizing first) | Opus plan + opus-reviewer; jsdom tests |

**Background markup disclosure list follow-up (irisv2-P11).** The list that tells the user what proposed background markup can do (scripts, iframes, forms, remote styles, remote images, CBS) was designed through Gate 1 rounds 4 and 5 and left E4. Its plan starts from these known pitfalls, recorded in `Agents/stages/2374/design-gate/g1-r4.md` (R4-S1) and `Agents/stages/2374/design-gate/g1-r5.md` (R5-S1, E-2, E-3 and its non-blocking note). The issue body copies this list:
- No CBS, trigger, Lua, plugin `editdisplay`, regex or script pass on unapproved model text (I10). `ParseMarkdown` with a character runs `processScriptFull`; with no character it still reaches `risuChatParser` through `decodeStyleContent` for every `risu-style` element (g1-r4 R4-S1).
- `risu-style` decoding: `risu-style` is in the sanitizer's `ADD_TAGS`, so model text can author one directly; `trimMarkdown` hex-decodes its `textContent` and runs CBS before `scopeStyleSheet`, so an `@import` or external `url()` can hide in hex; an unclosed `<style>` stays a raw style element (g1-r4 R4-S1).
- Style tags inside attribute values: neutralizing a style tag from its `<` to the next `>` deletes real markup when `<style `, `</style ` or `<risu-style ` sits inside an attribute value, so a listed class (iframe, remote href) goes missing; replace only the `<`, an optional `/` and the name (g1-r5 R5-S1, with its proposed row and mutant).
- Signature inlays: `parseInlayAssets` removes a stored signature inlay's macro (`{{inlayeddata::id}}`), so `<sty{{inlayeddata::ID}}le>` joins into a style element after any neutralization; replace every inlay macro first, which also drops the `getInlayRender` page-memory side effect (g1-r5 E-2, with its row). A text handed to the parser is then described as holding no style tag that any step before `trimMarkdown` can form (g1-r5 E-3).
- Other inputs: with `hideAllImages` on, image sources are replaced by a placeholder, so they are read from the input; whether the sanitizer keeps an inline `style` attribute with an external `url()` is open; the `risuChatParser` observable is `rendererChunk.svelte.ts:setRendererLoaderForTests` with a `scopeStyleSheet` spy (g1-r5 non-blocking note).
- Module background embeddings (E6) are joined to the character's background when shown; the list says so for them.
- The tick stays the control (irisv2-P11); the list adds information and never gates or replaces the tick.

**Filed build issues (2026-12-22).** H-P3 #2637; scheduled plugin runs follow-up #2638; E4 #2639; E2a #2640; E3b #2641; E2b #2642; E5 #2643; E9 #2644; E6 #2645; E7 #2646; UI-1 #2647; UI-2 #2648; E8 #2649; remembered grants follow-up #2650; disclosure list follow-up #2651.
## 17. Expected files (per stage; new files marked +)
- H-P3: `utilityConversation.svelte.ts` (`utilityRefusal`, `resolvePresetCopy` and their four attended callers), `schedules/runCommands.ts`, `schedules/scheduledRun.ts` and `schedules/schedulePrepare.ts` (each passes the scheduled kind; no other change), `irisSession.svelte.ts`, a small `isPluginModel` helper beside `pureToolsGate.ts` [U place], `src/lang/*` (`refusalPluginModel` reworded in all 8), tests (`utilityConversation.test.ts` rows gain the kind; HP3-T5..T7 use `runCommandsFixture.ts` and `scheduledRunHarness.ts`).
- E4: `irisScriptReview.svelte.ts` → `irisReview.svelte.ts`, `irisApply.ts`, `irisScriptApply.ts` (rename of the consume call), `IrisProposalCard.svelte` (record for background proposals, tick, "Show more" → `markFullOpened`), `IrisScriptChanges.svelte` (renamed imports), a leaf for `COLLAPSE_OVER` [U place], `src/lang/*`, tests (`irisScriptReview.test.ts` follows the rename; `IrisProposalCard.svelte.test.ts`). The rename reaches every importer of the old module (Grep `irisScriptReview` over `src/ts` and `src/lib`; Gate 1 round 6 counted 11 files). The `vi.mock` path strings in `irisScriptProposeLoads.test.ts` and `irisGate.test.ts` follow the rename, or their `toBe(0)` load guards pass vacuously; Gate 2 checks both. No markup module.
- E2a: + `assistants/builtinIris.ts`, `assistantStore.ts`, `src/ts/manager/presetActions.ts`, `hybridPersona.ts`, `assistantLifecycle.ts`, `accessibilitySettingsData.ts`, `bootstrap.ts`, `iris.ts` (persona text moved out), `src/lang/*`, tests.
- E3b: `advertisedFor.ts`, `irisclient.ts`, `appDataRun.ts`, `irisTarget.ts`, `irisApply.ts`, `utilityConversation.svelte.ts`, `conversationModel.ts`, `conversationStore.ts`, + `conversations/irisCards.ts`, + `irisCardSink.ts`, + `irisCardLive.ts`, + `irisCardApply.ts`, `toolCapability.ts` only if a new tool needs a row, `src/lang/*`, tests.
- E2b: `conversationStore.ts`, `utilityConversation.svelte.ts`, `appDataReading.svelte.ts` (factor `appDataTargetOfChaId`), `assistantStore.ts`, `storeImport.ts`, `importTree.ts`, `importStream.ts`, `settingsFields.ts`, `backuplocal.ts`, `src/lang/*`, tests.
- E5: `characters.ts`, + create/delete tool and apply modules under `src/ts/iris/`, `irisLimits.ts`, `irisLimitsSet.ts`, `settingsFields.ts`, `backuplocal.ts`, `storeImport.ts`, `importTree.ts`, `importStream.ts`, `src/lang/*`, tests.
- E9: + `appDataSessionGrants.ts`, `appDataRun.ts`, the asker, `assistantStore.ts`, `conversationStore.ts`, `src/lang/*`, tests.
- E7: + `src/ts/iris/irisImport.ts`, `bootstrap.ts`, `storeImport.ts`, `importTree.ts`, `importStream.ts`, `settingsFields.ts`, `backuplocal.ts`, `src/lang/*`, tests. E8: the deletions of section 13 and `irisImport.ts`.

## 18. Risks and trade-offs
- Rebuilding a card needs a resident character, so a card for a stub shows no diff until the character is opened. Accepted for one validator.
- Fingerprints make any edit of the targeted facts stale a card, even a harmless one, and so does a later build's change to `beforeFactsOf`. This is the safe direction.
- Leaving a conversation drops its live cache entries, so a tick does not survive closing and reopening. Safe direction; one more tap.
- Exempt side chats remove the count bound on them, so memory scale is measured in E2b. When side chats fill the total size, delete-oldest offers only ordinary conversations, and the storage-full text says where side chats are deleted.
- A full side chat needs one tap to start a fresh one; earlier side chats accumulate in the list until the user deletes them.
- The boot notice repeats after a restore that re-seeds.
- H-P3 sends memory and granted-file text to the plugin provider the user chose, as irisv2-P3 rules; it supersedes MC-7886 and MC-13550 on that point only. Other plugins' interceptors stay suppressed.
- Scheduled runs on a plugin model stay refused for now (irisv2-P9, scope cut): a user can chat with such an assistant but not schedule it. The creation refusal says "not supported yet", and the follow-up under #2150 is where app-open runs would be built.
- E4 shows no list of what proposed background markup can do (irisv2-P11, scope cut): the user reads the full escaped text and ticks. A user who cannot read HTML gets no summary until the follow-up ships; the tick, not the list, is the control. A long text needs one more tap ("Show more") before the tick.
- The half-budget card cap at the minimum turn limit (8 KiB) refuses large cards. The tool text says so.

## 19. Round 1 disposition (unchanged)
| finding | disposition | where |
|---|---|---|
| F1 plugin premise | ADDRESSED; completed in round 2 by G-S1 | §2 I4, §4 |
| F2 latch and chip drop | ADDRESSED: one admission plus `currentTargetOf` | §7 item 2, T3/T4 |
| F3 stub `not-open` | ADDRESSED: resident or stub | §7 item 7, T9 |
| F4 ticks | ADDRESSED: one review record, sheet tick, cached object | §5, §3, T10 |
| F5 `.bin` filter | ADDRESSED: no filter (irisv2-P4) | §6, E2-T6 |
| F6 keep-list | ADDRESSED: I9 plus a row per key | §2, E2b-T4, E5-T8, E7-T5 |
| F7 E7 trigger and limits | ADDRESSED | §12 |
| F8 notice | ADDRESSED: derived from the boot seed | §6, E2-T8 |
| F9 MC-14714 guard | ADDRESSED | §7 item 10, T17 |
| round 1 E-1..E-6 and non-blocking notes | ADDRESSED | §5, §6, §7, §9, §16 |
| C1-C11 | ADDRESSED (all accepted by Gate 1 round 2 and the advisor re-check) | §3, §5, §6, §8, §11, §12 |

## 20. Round 2 disposition (unchanged; advisor r3 item 3 later replaced the `createdAt` order of "Advisor 2", see section 21)
| finding | disposition | change | where |
|---|---|---|---|
| G-S1 format gate refuses plugin models | ADDRESSED | the plugin branch returns "send without tools" before the format gate; `UTILITY_FORMATS` unchanged; complete table of 9 refusal points with a decision for each; interceptor suppression kept; HP3-T1 asserts no `refusalFormat`; mutant "drop only the plugin branch" | §2 I4, §4 |
| G-S2 sibling ticks lost on rebuild | ADDRESSED, with a different key than suggested | Gate 1 suggested keying by the stored item object, but `writeReminderCardOutcome`, the precedent the twin writer follows, JSON-copies the whole member, so untouched items do **not** keep their reference [R `conversationStore.ts`]. The cache is keyed by item content (`canonicalJson`) plus coordinates, which survives that copy. Card components are keyed by the live object. Row E3b-T19; mutant "key by object / rebuild all" | §3, §7, §14 |
| G-S3 side-chat target | ADDRESSED | `recordTargetOf`: `k:'character'` → that chaId through the `listable` rule, never the selection or binding; group and general → none | §8, E2b-T9/T10 |
| G-S4 "+1" for a new side chat | ADDRESSED | "+1" only for a non-exempt `measured.record` | §8, E2b-T8 |
| G-S5 import duplicates a side chat | ADDRESSED | no import writes `sideChatOf`; display classes derived from the key; row E7-T9, mutant "write `sideChatOf` on import" | §12 |
| G-S6 sections by reference | ADDRESSED | baseline, E5, E7 layout and mapping, and E8 lists inlined; the create cap of 3 dropped in favour of MC-14718's pending-create limit, stated once | §1, §9, §12, §13 |
| E-1 shared files | ADDRESSED | serialize-on-merge list | §16 |
| E-2 stale text | ADDRESSED | status line, §15 and the "blocked by Q-1" entries rewritten | header, §15, §16 |
| E-3 apply dispatch | ADDRESSED | dispatch by `tool` to the three apply functions | §7 item 7 |
| G1 non-blocking: grant follows assistant | ADDRESSED | grants keyed by conversation and assistant | §10, E9-T4 |
| G1 non-blocking: stub display retry | ADDRESSED | `not-resident` not cached, retried per read | §3, E3b-T9 |
| Advisor 1 classifier runs page code | ADDRESSED; in revision 6 the classifier left E4 (irisv2-P11) and I10 holds in a stricter form (no stage classifies the text) | `ParseMarkdown(text, null, 'back')`, no owner; I10; fixed line; row E4-T7 with spies; mutant "pass the owner". NEXT INVESTIGATION 1 settled [R]: the no-character path writes only page-memory caches | §2 I10, §5 |
| Advisor 2 full side chat and uniqueness | ADDRESSED per irisv2-P8 | newest writable record by `createdAt` is the side chat; `startFreshSideChat` creates a new record with the same key; nothing rewritten; rows E2b-T11/T12 | §8 |
| Advisor 3 grants survive off/on | ADDRESSED | cleared in `setAssistantReadsAppData(…, false)` and `removeAssistantRecord`; latch kept as second line. NEXT INVESTIGATION 3 settled [R]: one setter and one remove path; whole-list replacements end in a reload | §10, E9-T3 |
| Advisor 4 store `args` without `id` | ADDRESSED | `id` removed at store and ignored at read; parsers accept a missing `id` [R] | §3, E3b-T20 |
| Advisor 5 preset idempotence | ADDRESSED | admission first, then push only when no entry carries the id | §6, E2-T14/T15 |
| Advisor 6 live cache | ADDRESSED (with G-S2) | content key, eviction rules; NEXT INVESTIGATION 2 left [U] because the content key does not depend on it | §3 |
| Advisor 7 read-path gaps | ADDRESSED | five read states with one wording each; delete `fp` stated; build-change consequence stated | §3, §9 |
| Advisor 8 by-reference sections | ADDRESSED (with G-S6) | inlined | §9, §12, §13 |
| Advisor 9 total-size consequence | ADDRESSED | stated, row E2b-T13, storage-full text reworded | §8 |
| Advisor 10 E7/E2a points | ADDRESSED | one synchronous step for conversation and marker (E7-T12); pass after a toggle seed (E7-T11); non-tool formats stated as today's behaviour (§6, O5) | §6, §12 |
- Rebuttals: none. G-S2 uses a different key than the one suggested; its closure condition (row plus mutant) is met as written, so this is not a rebuttal, but the reason is stated for the reviewer to check.
- No rewrite alternative is required: Gate 1 round 2's simpler-path section found no structural cause, and both reviewers judged the mechanism sound at this second rejection.

## 21. Round 3 disposition
| finding | disposition | change | where |
|---|---|---|---|
| R3-S1 H-P3 moves the scheduled plugin refusal from create time to fire time; row 7 says "unchanged" | ADDRESSED, per the advisor escalation | the preset judgement takes the run kind as a required input with no default; a consumer table of all 7 consumers (8 call sites, COMPLETE for the stated search) is the completeness claim; the scheduled kind keeps refusing inside the judgement (irisv2-P9), so create, edit, probe, the listing, the reconcile, the page runner and the preparer behave as today; row 7 corrected with the true reason per runner; `refusalPluginModel` reworded to "not supported yet" for scheduled runs, all 8 locales; HP3-T5 (class C at creation: the closure condition), HP3-T6 (runner and preparer), HP3-T7 (text, R); mutants: "send" for every kind (revision 3), a kind mismatch between `runArmHashOf` and `readItem`, an attended caller passing the scheduled kind; DO NOT list | §2 I4, §4, §17, §18 |
| E-1 E2b waits for E2a | ADDRESSED | both tables; UI-1 inherits it | §16 |
| E-2 undefined S13, S14, S15, S20 | ADDRESSED | one-line definitions of S11-S16 and S20 in the header | header |
| E-3 keep-list spans `importTree.ts` and `importStream.ts` | ADDRESSED | I9, serialize-on-merge list, expected files | §2, §16, §17 |
| E-4 read-only parenthesis | ADDRESSED | "a newer mode or requirement token"; a newer turn member makes only that member read-only | §8 |
| E-5 E2-T1 pre-fix would be a setup failure | ADDRESSED | the test toggles through the bound key when `setValue` is absent, so base fails on "the record exists" | §6 |
| E-6 write on the Discard tap, never on a read | ADDRESSED | read-path table wording | §3 |
| Gate 1 r3 non-blocking: clear grants in `deleteAllConversations` and `deleteOldest` | ADDRESSED (adopted, two calls) | | §10 |
| Advisor r3 item 1 classifier inputs | ADDRESSED; left E4 with the classifier in revision 6 (irisv2-P11; carried to the follow-up's pitfalls, section 16) | style blocks taken out and classified raw (no CBS runs); remote image sources from the input; Markdown classes dropped; assets named in the fixed line; §5 text and I10 corrected; E4-T3 narrowed to tag classes; rows E4-T8, E4-T9 with mutants | §2 I10, §5 |
| Advisor r3 item 2 count formula | ADDRESSED (logic fix) | an exempt record skips the count term; row E2b-T15; mutant: the revision-3 formula | §8 |
| Advisor r3 item 3 "newest" | ADDRESSED | list position, `createdAt` not compared; order preservation [U] with a stated fallback; E2b-T11 case; mutant | §8 |
| Advisor r3 item 4 key on both creation paths | ADDRESSED | both sites named; row E2b-T16; mutant: one site only | §8 |
| Advisor r3 item 5 create card | ADDRESSED | `k:'new-character'` with no id; dispatch by `tool` before the target classification; reads `live` when its parse passes; `parts.created`; delete follows MC-14711; row E5-T11 with mutants | §3, §7, §9 |
| Advisor r3 item 6 cache hit | ADDRESSED | before-against-live compare on a hit; `WeakMap` key memo; E3b-T7 no-reload case; mutant | §3, §7 |
| Advisor r3 open point: turning Iris off | OPEN PRODUCT QUESTION in round 3; answered by irisv2-P10 and folded in revision 5 (section 22, E-1) | PQ-3 with a recommended option | §15 |
| Stale cross-references | ADDRESSED | "section 17" for risks corrected to section 18 (§3, §6); the O5 pointer | §3, §6, Summary |
- Gate 1 offered two forms for R3-S1 (branch in the attended callers, or a hand check in `runArmHashOf` and `readItem`). Neither is used, because the advisor's DO NOT list rules both out: the judgement must stay one, and the three copied scheduled reads must agree. The closure condition (a class C row at creation, the mutant, row 7 corrected) is met as written. This is not a rebuttal; the reason is stated for the reviewer to check.
- Rebuttals: none.
- No rewrite alternative is required. Gate 1's "Simpler path" names a patch form, not a structural cause, and the advisor judged the mechanism sound. Stop rule from the escalation: if round 4 finds another H-P3 consumer, there is no revision 5; H-P3 moves into its own stage plan (section 24, O3). Round 4 found none (g1-r4 "Escalation note").

## 22. Round 4 disposition
| finding | disposition | change | where |
|---|---|---|---|
| R4-S1 the classifier misses a literal `<risu-style>`, so CBS runs and a hidden `@import` is not listed | ADDRESSED, in a slightly wider form than suggested; superseded in revision 6: the classifier and rows E4-T10/T11 left E4 (irisv2-P11), and the finding is a pitfall of the follow-up (section 16) | every element the parser decodes or applies as CSS is handled, as the "Simpler path" describes: `<style>` and `<risu-style>`, any case, closed or unclosed. Each body is classified by the classifier itself (`<risu-style>` hex-decoded with the `decodeStyleContent` expression and no CBS; a body that is not pure hex lists "could not be fully read"). The tags, not the bodies, are replaced by one space until none matches, so `ParseMarkdown` never meets a style element and `decodeStyleContent`/`risuChatParser` are never reached. I10 kept and its second sentence corrected. Rows E4-T10 (the suggested row, widened to cases (b)-(f)) and E4-T11; mutants include the suggested one ("take out only `<style>` blocks", T10 (a): no style class and the spy is called) | §2 I10, §5, §18 |
| R4-S2 HP3-T6 unarms the run under every variant | ADDRESSED | split into T6a (page runner) and T6b (preparer), each on a plugin preset from the start with the arm a build without the refusal would have written (`scheduledRunHarness.ts:setup` computes it from `scheduleRunModel(db, preset)` of the preset it builds [R]). T6a asserts `skipped` with reason `preset` and no `rig.request` call; T6b asserts `unarmed`, never `needs-plugin`, and no capture. Both class C (mutant guards), stated honestly: they pass on 8262c0059 and after H-P3. Kills: "send for every kind" (T5, T6a, T6b); `readItem` attended with `runArmHashOf` scheduled (T6a, the escalation's named mismatch); the reverse mismatch (T5; corrected in revision 6 per Gate 1 r5 E-1: T6b does not observe it) | §4 Tests and Mutants |
| E-1 irisv2-P10 not folded into E2a | ADDRESSED | the toggle-off sentence in §6 as given; row E2-T16 (the suggested id E2-T14 is already the at-limit row, so it is T16) with both suggested mutants; the "after E9, the grant is cleared" part is row E9-T7 with its own mutant (a direct write of the flag bypasses the clear), because E2a's PR cannot exercise E9's grant store; §16 names who carries E9-T7; the appended PQ-3 block is removed | §6, §10, §15, §16 |
| E-2 stale "open product question" text | ADDRESSED | STATUS line, Summary, §15, §21 row, O6 | header, §15, §21, §24 |
| Gate 1 r4 non-blocking: Run now is an attended consumer | ADDRESSED (adopted, one sentence) | | §4 |
| Gate 1 r4 rebuttal check: R3-S1 forms ACCEPTED | noted; no change | | - |
- The R4-S1 correction suggested taking the `<risu-style>` elements out by a regex superset. Revision 5 replaces the tags and keeps the bodies in place instead, for two cases a take-out would get wrong: a pair whose tags sit inside attribute values (taking it out would hide real markup between them from the tag classes), and a tag that only forms once a neighbour is removed (row E4-T11). The closure condition is met as written (E4-T10 with the named spy and the named mutant). This is not a rebuttal; the reason is stated for the reviewer to check. Revision 6: Gate 1 r5 accepted the variation in principle but found R5-S1 in it; the whole classifier then left E4 (irisv2-P11, section 22a).
- Rebuttals: none.
- No rewrite alternative is required: Gate 1 r4's "Simpler path" describes the closed rule adopted here and calls R4-S2 a fixture issue; the mechanism is unchanged.

## 22a. Round 5 disposition
| finding | disposition | change | where |
|---|---|---|---|
| R5-S1 "from its `<` to the next `>`" deletes real markup, so listed classes go missing | ADDRESSED: moot by irisv2-P11 (`Kind: scope cut`) | E4 no longer neutralizes, decodes or classifies anything: the classifier, `irisMarkup.ts`, the tag rule and rows E4-T3/T4/T7-T11 left E4. The finding, its name-only fix and its proposed row and mutant are a recorded pitfall of the follow-up | §5, §16 |
| E-1 mutant credit for the reverse kind mismatch | ADDRESSED | T5 credited; T6b noted as not observing it (`prepareInner`'s own scheduled read answers `unarmed` [R `schedulePrepare.ts:prepareInner`]); under "send for every kind" T6b observes the answer `needs-plugin` while the capture is still not called; HP3-T6b row and §22 corrected | §4, §22 |
| E-2 a signature-inlay join forms a style element before `trimMarkdown` | ADDRESSED: moved to the follow-up, because it concerns only the classifier and no E4 step parses the proposed text | recorded with its pre-pass and row in the follow-up's pitfalls | §16 |
| E-3 "holds no style element" wording | ADDRESSED: the sentence left E4 with the classifier; the point is carried in the follow-up's pitfalls | - | §16 |
| Gate 1 r5 non-blocking: name the spy seam | ADDRESSED: moved to the follow-up's pitfalls | - | §16 |
| Gate 1 r5 rebuttal check: the R4-S1 variation ACCEPTED in principle | noted; moot under irisv2-P11 | - | - |
| Brief: no dangling reference to the list | ADDRESSED | E3b (item 7, T10 and T19 use only the review record), E6 module embedding, UI-1 seams, E4 tests and mutants, §15, §17, §18, the §20-§22 rows, §23 and §24 redirected or annotated; the card never renders the proposed markup (I10, E4-T13) | listed sections |
- Rebuttals: none.
- No rewrite alternative is required: Gate 1 r5's "Simpler path" found no structural cause, and irisv2-P11 removes the mechanism the last two findings were about.

## 23. Premises
- **REOPENED in round 6 [R]:**
  - `irisScriptReview.svelte.ts`: `ReviewRecord {opened, ticked}`, `unlocked` (every `view.long` change opened), `createScriptReview`, `markFullOpened`, `setTicked` (refused while locked, false with no record), the read-only helpers, `takeScriptConfirmation` (reads and deletes the record);
  - `IrisProposalCard.svelte`: `COLLAPSE_OVER = 400` on the escaped text, component-local `expanded` and the "Show more" toggle, values shown through `escapeForApproval` and text interpolation (no `{@html}`), the record created only for script proposals inside `untrack`, Apply disabled on review grounds only for scripts; `IrisScriptChanges.svelte` tick pattern (`setTicked`, then the box reset from the record); `IrisProposalCard.svelte.test.ts` runs under jsdom and mounts the card;
  - `irisProposal.ts`: `backgroundEmbedding: 'backgroundHTML'`, `LINK_WARNING_PATHS` includes `backgroundHTML`; `writeApproval.ts:escapeForApproval` and `hex` (format and invisible characters become `\uXXXX` or `\u{…}` codes, so an escaped text is never shorter);
  - `schedulePrepare.ts:prepareInner` order: `runArmHashOf` → `unarmed`; its own `resolvePresetCopy` read → `unarmed`; `needs-plugin`; then `requestWithPreset` (E-1);
  - `Agents/mc/irisv2-design.md` irisv2-P11 (`Kind: scope cut`).
- The `parser.svelte.ts` premises of rounds 3-5 below now inform only the follow-up of section 16; no E4 step depends on them.
- **REOPENED in round 5 [R]:**
  - `parser.svelte.ts`: `ADD_TAGS` includes `style` and `risu-style`; the `trimMarkdown` comment ("risu-style is in ADD_TAGS, so cards, model output and user scripts can author one directly"), its case-sensitive `data.includes('<risu-style')` fast path, and its decode loop over `root.querySelectorAll('risu-style')` → `decodeStyleContent(el.textContent)`; `styleRegex` (`<style>` with no attributes, closed only) and `encodeStyle`; `decodeStyleContent` (`Buffer.from(hexText, 'hex').toString('utf-8')`, `isCbsIdentityText`, then `risuChatParser(text)`, then a memo keyed by the post-CBS text, then `renderer.scopeStyleSheet`); `risuChatParser` is defined in the same module;
  - `schedules/tests/scheduledRunHarness.ts:setup` (`presetExtra`, `armed`; the arm is `makeArm(scheduleArmHash(raw, scheduleRunModel(db, preset)))`), `scheduledRunRig.ts` (`rig.request` mocks `requestChatDataMain`), `schedulePrepareHarness.ts:prepSetup` (calls the same `setup`; `rig.request` is the preview capture);
  - `scheduleArmHash.ts` (`scheduleArmHashInput(definition, model)`, `isArmed`), `scheduleRunTarget.ts:scheduleRunModel`, `presetConnection.ts:pinnedTargetIdentity` (no pin → `global`), `requestTarget.ts:requestTargetIdentity`;
  - `scheduledRun.ts`: `readItem` (`resolvePresetCopy` → `copy`, `input`), `staticReason` (`copy === null || input === null` → `preset` before `!armed` → `needs-confirmation`), the pass loop (`armHash` from `item.input`), `handleDue`;
  - `assistantStore.ts:setAssistantReadsAppData` (refusals returned before the write); `utilityConversation.svelte.ts:sendUtility` → `runSend`; `runNowAction.ts` (`sendUtility`); `scheduleLedger.ts:RUN_NOW_SKIP_REASONS`;
  - `Agents/mc/irisv2-design.md` irisv2-P10 (`Kind: product ruling`).
- **INHERITED FROM GATE 1 ROUND 4 (read in source by the reviewer, not re-read here):** `parserRender.ts:decodeStyleRule` keeps an `import` rule and rewrites only `data:` imports; `ParseMarkdown(…, null, 'back')` reaches `trimMarkdown`; `prepareInner` answers `unarmed` before the capture (also REOPENED in round 4 below).
- **REOPENED in round 4 [R]:**
  - `utilityRefusal` (signature with a defaulted `pin`, plugin branch before `UTILITY_FORMATS`), `resolvePresetCopy` (header: "the one judgement"), and its 8 call sites by `grep 'utilityRefusal\(|resolvePresetCopy\('` over `src` without tests: `prepareSend`, `runSendWith`, `getUtilityCompaction`, `compactUtilityNow`, `runCommands.ts:runArmHashOf`, `scheduledRun.ts:readItem`, `schedulePrepare.ts:prepareInner`, plus the call inside `resolvePresetCopy`;
  - the six users of `runArmHashOf` (`runCommands.ts` create, edit, probe and listing; `schedulePrepare.ts`; `scheduleReconcile.ts`); `prepareInner` order (no hash → `unarmed` before the capture and its `needs-plugin` check); `scheduledRun.ts:staticReason` (`copy === null` → `preset`); `runCopy.ts` (`'preset-refused'` shows `presetText`; `needs-plugin` → `connection`);
  - `refusalPluginModel` in all 8 locale files and its single reader; `schedules/tests/runCommandsFixture.ts` and `scheduledRunHarness.ts` exist;
  - `prepareSend` step 6 count line; `runSendWith` first-save sites (`createConversation` with `newConversationRecord`, `saveUnsavedWhole(openAsConversation(…))`); `readableConversations` "list (creation) order" and the `addWhole` append; `deletionCandidates` sorts a copy only;
  - `parser.svelte.ts`: `styleRegex` and `encodeStyle`, `decodeStyleContent` → `risuChatParser`, the `hideAllImages` hooks;
  - `importTree.ts:applyImportOverlay` (Iris limits and assistants overlay) and its use in `importStream.ts`;
  - MC-13896 Q12 and MC-14715 (no rule for turning Iris off: PQ-3, since answered by irisv2-P10).
- **INHERITED FROM THE ADVISOR (round 3, read in source by the advisor, not re-read here):** `'back'` mode renders no Markdown; asset macros expand only with a character; `runVar` is off by default and gates the three variable writers; the page runner's `skipped` recording details for HP3-T6a (`staticReason` and `handleDue` were reopened in round 5).
- **REOPENED in round 3 [R]:**
  - `utilityRefusal` (both gates), `UTILITY_FORMATS`, `PURE_TOOL_FORMATS`, `resolvePresetCopy` callers (`schedulePrepare.ts`, `scheduledRun.ts`, `runCommands.ts`), every `blockPlugins` site (`runSendWith`, `runCompaction`, `subRun.ts`, `scheduledRequestRest.ts`, `irisSession.svelte.ts`, `v3.svelte.ts`), `schedulePrepare.ts` plugin refusals, `request.ts:requestPlugin` (`previewBody` branch, no tools), `approvalJudgeRoute.ts:openAICompatibleRoute`, `irisModelUnsupported`, `suppressesInterceptors` call site;
  - `runSendWith` target read (selection first, else `appDataReadingEntry`), `appDataReading.svelte.ts`, `hybridEntry.ts:openHybridEntry`, `ConversationRecord` fields (`createdAt`, `assistantId`, extras), `newConversationRecord`, `createConversation`, `deleteConversation`, `readableConversations`, `deletionCandidates`;
  - `prepareSend` steps 4 and 6 (`conversation-full`, the "+1", total-size loop, declined → unsaved);
  - `conversationStore.ts` copy-on-write header and `writeReminderCardOutcome` JSON copy;
  - `parser.svelte.ts:ParseMarkdown` (character guards, `processScriptFull`), `scripts.ts:runScriptPass` (`runLuaEditTrigger`, `runTrigger(currentChar, 'display', …)`), `parseInlayAssets`, `inlays.ts:getInlayRender`, `trimMarkdown` memo;
  - `irisScriptReview.svelte.ts` exports, `IrisProposalCard.svelte` `untrack` creation;
  - `irisTarget.ts:irisIdNamesTarget`, `parseProposalArgs`, `irisListProposal.ts:boundCheck`, `parseScriptArgs`;
  - `assistantStore.ts:setAssistantReadsAppData`, `removeAssistantRecord`, `carriesId`; `src/ts/manager/presetActions.ts:addPreset`;
  - apply exports `applyIrisProposal`, `applyListProposal`, `applyScriptProposal`;
  - `Agents/stages/2377/SIZING.md` is tracked; PR #2576 OPEN (`gh pr view 2576`).
- **INHERITED (revision 1 or 2, Gate 1 checked):** `trashSlotsNow` behaviour and asset GC; reminder-card reserve; `MODULE_INFO_FIELDS` omits `lowLevelAccess`; the `folderGrants.ts` scope; `storeImport.ts` keep-list and `settingsFields.ts` lists; `backuplocal.ts` deletes; `sideStores.ts`/`irisDialogue.ts` layout; `createGate`, `precheckCreateAssistant`, `deleteAssistant` order; `bootstrap.ts` boot paths; `queueNotice`; `Sha256`/`libraryContentHash`; `canonicalJson`; `MAX_PAGES`/`PAGE_ENTRIES`.

## 24. Open items for the Orchestrator
- O1: an investigator for E3b item 3 (`app_read` list indices). Small lookups for the stage plans: where `labelledTurn` builds history (E3b), the exact boot step (E2a), the stub asset count (E5), the persona owner and undo path (E6), the `buildTurnScope` input for a no-tools plugin run (H-P3), that the harness clock makes HP3-T6a's slot due (H-P3), whether every load and restore path keeps the `utilityConversations` order (E2b), and where the shared `COLLAPSE_OVER` leaf lives (E4). The card clip rule is settled [R, section 5]. Revision 5's three E4 classifier questions (the `risuChatParser` spy seam, a style element formed before `trimMarkdown`, an inline `style` attribute with an external `url()`) moved to the follow-up's pitfalls (section 16); Gate 1 r5 answered the first two.
- O2: file the H-P3 ticket under #2150, the scheduled plugin-runs follow-up under #2150 (irisv2-P9), and the remembered-grants follow-up under #2377 with the stage issues. Also file the background markup disclosure list follow-up under #2375 (irisv2-P11), copying the pitfall list of section 16 into the issue body; the issue body carries that list.
- O3: copy this file to `Agents/stages/2374/DESIGN.md`, replacing revision 5. The round-6 re-check may be limited to the changed parts: header, Summary, §2 I7 and I10, §4 (HP3-T6b row, Mutants), §5 (whole), §11 (module background embedding), §14 (UI-1), §15 (rulings line), §16 (E4 row, follow-up row and pitfalls), §17 (E4), §18 (the background risk line), the annotated rows of §20-§22 and the R4-S2 credit, §22a, §23 (round-6 block) and §24. The escalation's stop rule (another H-P3 consumer) still applies.
- O4: the file is still well over the 40 KB aim, because G-S6 required inlining E5, E7 and E8 and R3-S1 required the consumer table beside the site table. Revision 6 removes the classifier from section 5 but adds the follow-up's pitfall list and section 22a.
- O5 (note for H-P3's own sizing, not a product question and blocking nothing): a non-plugin model whose format is outside `UTILITY_FORMATS` is still refused on assistant runs and in the sheet, as today. irisv2-P3 covers plugin-added providers only. If the maintainer wants such models also sent without tools, that is a new scope question for H-P3's sizing: "Not in this ticket, build later" (recommended: keep today's refusal now) / "Never".
- O6: nothing to ask. PQ-3 is answered by irisv2-P10 (section 15).
- O7 (routing, the Orchestrator's call): round 5 was the fifth consecutive substantive [REJECT]. The maintainer's scope cut irisv2-P11 removes the mechanism that drew R4-S1 and R5-S1; this revision applies it and the brief's editorial items. Whether a senior-advisor direction is needed before Gate 1 round 6 is a routing decision under gates.md, not the designer's.
- Artifacts: this file and the gate reports in `Agents/stages/2374/design-gate/`.
