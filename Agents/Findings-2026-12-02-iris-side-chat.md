# Findings 2026-12-02: Iris (Airisu) as a side chat that edits the character, scripts and lorebook (#1208)

Research for #1208 (`Refs #1208`). Docs only: no application code, no model call, no network request to any model or community service. Base: origin/main `6fe8be669`, branch `claude/1208-iris`. Method: six read-only investigators, one per area (a-e plus the community plugin study f), and three adversarial skeptics who re-ran the decision-critical commands of a-e and hunted for misses (section 9). **VERIFIED** marks a claim whose command or `file:line` a skeptic or this session re-ran or re-read; **INFERRED** marks reasoning from source that nobody executed. No claim here comes from running the app or a test.

## 0. Summary and recommendation

- **Iris is unreachable and its tools never run.** Nothing outside tests sets `irisStore.open = true` (VERIFIED). Upstream's only opener was an April 1 floating button. Upstream added it on 2026-03-31 and removed it itself on 2026-04-11 (VERIFIED). Iris passes the risuaccess tool list to the model. Those tools carry no `mcpURL`, so the app-wide gate refuses every call, read or write, without a prompt: `toolAuthorize.ts:220-223` (VERIFIED from source by this session and two skeptics; no end-to-end run). Today the model is offered 27 tools and every call it makes comes back as "was not run".
- **The plumbing is mostly there.** The tool set has 27 tools, 13 of them writes. The approval gate already asks before every write and allows no "always" grant for internal tools (MC-3375, MC-3413). Tool writes are saved through the same dirty tracking as other writers. The `.rtb` carries the Iris history. The tool loop runs inside `requestChatData` for all four formats Iris supports.
- **The writes are not safe enough to expose as they are.** None of the 13 write tools validates its values. Names address entries, so the first match wins and a typo creates an entry. `set-character-info` applies its fields in order, and an unknown field stops the loop part-way after earlier fields are already written. Nothing can be undone. The approval line shows only the tool's name and raw JSON clipped to 800 characters: there is no before/after. `set-module-info` can switch on a module's `lowLevelAccess` behind the line "modify module (X) information". Lua and regex written by the model run later in chats. Read tools run without a prompt and can send any character's card, lorebook and current chat to the aux model.
- **Recommendation: build in stages behind an opt-in toggle and a small side handle on the chat screen (MC-6870).** First a read-only Iris bound to the open character (option 1, stage I1). Then propose-then-apply edits of a small field set, applied through the Studio history service so they can be undone (option 2, stage I2). Lorebook, regex and scripts follow as stages I3 and I4 (option 3). Separately, harden the existing `risu-set-*` tools (I0), which a module that names `internal:risuai` can already reach from the normal chat. The community plugin the maintainer named confirms the propose-then-apply shape, and the native tool loop avoids its two bugs (section 4.3). Section 5 compares the options, section 6 has the stages and section 8 the decisions only the maintainer can make.

## 1. What exists, what runs, what is dead (question 1)

| Piece | State | Evidence |
|---|---|---|
| `IrisModal.svelte` (584 lines) | Full-screen visual-novel overlay (`fixed inset-0 z-50`), sprite, typewriter dialogue box, backlog with Reset, single-line input. Built, mounted, unreachable. | `App.svelte:361-362` mount; `IrisModal.svelte:317` (VERIFIED) |
| Entry point | None. `irisStore.open` is `true` only in tests: one test assigns it (`IrisModal.parts.svelte.test.ts:122`) and three others mock it. The only non-test write is `= false` in `hide()`. | `IrisModal.svelte:94`; `stores.svelte.ts:190`; test header `IrisModal.parts.svelte.test.ts:8` (VERIFIED) |
| History of the entry point | Upstream `734fe532e`/`84616670d` (2026-03-31, "feat: Iris") added Iris and a floating button pushed only when `getMonth()===3 && getDate()===1` (April 1). Upstream `04d8c98f6`/`94bb550a9` (2026-04-11, "feat: remove Iconspinner") removed the button and left the modal, store and mount. No fork commit or MC decides to retire or revive Iris. Fork edits since then: i18n (MC-211), Back handler (CHORE-352), module wait, theme parts with "although nothing opens it" (MC-4210), a Reset without confirm accepted as a leftover (MC-4211), copy pass (MC-5941). | `git show` of the four SHAs (VERIFIED by skeptic 1) |
| Model | `auxSlotModel(seperateModels,'otherAx') \|\| subModel`. Send is disabled with a red notice unless the format is Anthropic, OpenAICompatible, VertexAIGemini or GoogleCloud. | `IrisModal.svelte:56-65`, `:176`; `auxModelSlot.ts:11-15`; MC-2739 (VERIFIED) |
| Request | `requestChatData({formated, bias:{}, tools: RisuAccessClient().getToolList()}, 'otherAx')`: no `subject`, no abort signal, no own `toolLoop`. Only the final text is shown. | `IrisModal.svelte:253-264` (VERIFIED) |
| Tool execution | Refused. The provider loops pass `tool.mcpURL` (undefined) to `callTool`. `decideToolCall` returns "was called without a server and was not run" before it classifies the tool. Tools are sent for all four formats with no model flag. | `client.ts:82-88`; `openAI/requests.ts:826,1121`; `responses.ts:383`; `anthropic.ts:1149-1152`; `google.ts:856,1105`; `toolAuthorize.ts:219-223` (VERIFIED from source; refusal itself test-covered at `mcp/tests/toolAuthorize.test.ts:186,408`) |
| Abort | None. With no signal, `runAborted` is always false. Closing the modal does not cancel the request. Only the 25-round cap (`TOOL_LOOP_MAX_ROUNDS`, `toolLoop.ts:8`) or a request error ends a run. A denied approval does not: it comes back to the model as tool-result text ("Denied by the user: …", `toolAuthorize.ts:281-282`), and the loop continues. | `request.ts:252,266`; `toolLoop.ts:110-111,151-164` (VERIFIED) |
| System prompt `iris.ts` (112 lines) | A role-play persona ("Iris Enris / Airisu", visual-novel style, plain text). It embeds the risuaccess instructions and `JSON.stringify` of the tool list, so the schemas are sent twice: in the prompt and as real tools. It contains no editing guidance. | `iris.ts:3,91-94` (VERIFIED by a, d) |
| `src/etc/airisu.cbs` (58 lines) | An unfinished character/documentation file ("TODO: Not finished yet"). Nothing imports it (n=0). Dead. | grep (VERIFIED by a) |
| History store | `IRIS_STORE` = localforage `iris_dialogues`, key `current_dialogue`, `DialogueLine[] {speaker,text,tip?}`. Rewritten on every line, never trimmed, sent in full on every request. | `sideStoreConfig.ts:14`; `IrisModal.svelte:166,180-188,269` (VERIFIED) |
| Backup | In `.rtb` as side section `side.iris`; a restore clears and replaces it. **Not in the `.bin`, and the `.bin` leave-out list has no Iris kind**, so a fork → upstream export drops the history with no warning. This breaks the AGENTS.md rule that an export names everything it leaves out. It is latent today, because nothing can create Iris history. | `sideStores.ts:94`; `entryNames.ts:34`; `binLeaveOut.ts` kinds (VERIFIED by skeptic 1) |
| Locale | `iris.*` exists in en and all 7 non-English locales. | `en.ts:5258`; `cn.ts:5107`; `de.ts:5130`; `zh-Hant.ts:5151` (VERIFIED by skeptic 1; localeParity not run) |
| Reply cleanup bug | In `trimDialogueMeta` the regex starts with an empty alternative (`/\|\(.*?\)\|.../`), so `(…)` and `{{…}}` are never stripped. A comment line above it is also empty. The bug comes from upstream `d62d4ab4e` (2026-04-01) and is cosmetic. | node byte dump and run of the regex (VERIFIED by skeptic 1) |

**Cost to wake up (INFERRED from the rows above):** an opener and a setting; tools stamped with `mcpURL: 'internal:risuai'`, an Iris-owned `toolLoop` with an `advertised` set, and an abort signal registered for interceptor suppression, mirroring `utilityConversation.svelte.ts:275-290`; a phone layout (the modal is a desktop visual-novel layout with a 30 rem sprite, a keyboard-driven backlog and a single-line input); a history cap and a `.bin` leave-out entry; an editing system prompt; the regex fix.

## 2. Edit safety (question 2)

### 2.1 The tool set (27 tools; 14 read, 13 write)

`src/ts/process/mcp/risuaccess/`: characters.ts 14, chats.ts 1, modules.ts 12 (VERIFIED, n=27 by `name: 'risu-` grep; classification `toolPermission.ts:20-50`).

| Data | Read | Write |
|---|---|---|
| Character info: name, firstMessage, desc, replaceGlobalNote, alternateGreetings, backgroundHTML | `risu-get-character-info` | `risu-set-character-info` (these 6 fields only) |
| Character lorebook (`globalLore`) | list, get | set (upsert by display name; only content, key, comment, alwaysActive), delete |
| Character regex (`customscript`) | get | set (upsert by comment), delete |
| Character Lua | get (first trigger, first effect, only if `triggerlua`) | set (only overwrites an existing first `triggerlua` effect; cannot create one) |
| Additional assets | get | delete (the tuple only) |
| Characters | list (all, cap 100) | none |
| Chat | `risu-get-chat-history` (selected chat of a character, newest first, cap 100) | none |
| Modules: info, lorebook, regex, Lua | list, get ×4 | set info (incl. `enabled`, `lowLevelAccess`), set/delete lorebook, set/delete regex, set Lua |

**Missing for a full edit surface (VERIFIED shapes):** triggers V1/V2 (`triggerscript[]`, `database.svelte.ts:1495`; item shape `triggers.ts:27-56`); creating a Lua trigger, or any trigger other than the first; the chat lorebook (`Chat.localLore`, `database.svelte.ts:2022`); `creatorNotes` (`:1499`); the remaining lorebook fields (insert order, selective, second key, folders); regex reorder; asset add/rename; group chats, which every character tool refuses.

### 2.2 How a write lands

- **Direct assignment on the live `DBState` object** (`characters.ts:564,636,714,820,893,983,1062`; `modules.ts:460`). It goes through no Studio setter and records no Studio history step (VERIFIED).
- **It is saved.** `RisuAccessClient.callTool` marks every touched character in `finally` (`client.ts:116-119`, `markCharacterForSave`). The reactive write hook (`dbWriteHook.ts`) also reports owner marks. Module writes reach `setting:modules`, and `enabledModules` falls in the root block, which every pass encodes (`characterSaveMarks.ts:48-55,160-165`). Archived characters are restored before the write (`utils.ts:75-84`). `tests/characterSaveMarks.test.ts` and `characterColdStubs.test.ts` cover the save races. No write path was found that does not save (VERIFIED from source; skeptic 2).
- **Addressing.** `id` matches `chaId` or `name` across all characters (`utils.ts:15`); the first match wins. An empty `id` means the subject, else the selected character. Iris passes no subject.

### 2.3 Data-loss and bad-data paths (all VERIFIED in source by skeptic 2)

| # | Path | Effect |
|---|---|---|
| D1 | Lorebook, regex and asset upsert/delete find by display name (`characters.ts:621,701,806,880,970`) | Duplicates hit the first match silently. An unnamed entry's name is `'Unnamed '+hash(content)`, so editing its content renames it. |
| D2 | Unknown name in a set call creates a new entry (`:625-636`, `:810-820`) | A typo leaves a stray entry and returns no error. |
| D3 | `set-character-info` loop (`:560-573`) | Not atomic: an unknown key stops the loop after earlier fields were written and saved. |
| D4 | `alwaysActive=true` clears `key` (`:651,:659`) | The entry's keys are lost, with no undo. |
| D5 | Delete-asset removes the tuple only (`:983`) | The blob becomes sweep-eligible (`assetList.ts:139-144`). `{{asset::…}}` references in text are not checked. |
| D6 | `set-module-info` (`modules.ts:438-461`) | Unknown keys are skipped and the call still reports success. `enabled` takes any truthy value. **It can turn on `lowLevelAccess`.** |
| D7 | `set-lua` with no `code` writes `undefined` (`:1062`) | The saved shape loses `code`, and the read tool then errors. |
| D8 | No validation of regex `type`/`flag`/`in`, Lua code, lorebook keys or greeting types | Regex errors are caught at run time (`scripts.ts:761-763`), so a bad script silently does nothing. A non-array `alternateGreetings` reaches readers that expect an array; how they behave was not checked. |
| D9 | `name`/`chaId` collision (`utils.ts:15`) | The approval line shows only the name, so the user cannot tell which character will change. |

### 2.4 Studio, undo and the backups

- **Studio fields do not overwrite a tool edit.** Studio long-text fields commit on every input outside IME composition (`fieldWrite.ts:95-106`) and re-sync the textarea from the stored value (`LongTextField.svelte:653-657,811`). A tool write while the field is focused replaces the visible text. If the user is mid-IME composition, their composition is discarded by a precondition refusal (`fieldWrite.ts:74-78`) and the tool's value wins. That loss is small and in the safe direction (VERIFIED from source by skeptic 2; not run).
- **Studio Undo cannot reverse a tool edit, and it does not clobber one either.** Studio replay ops carry before/after preconditions, and an op whose precondition fails is skipped (`ownerHistory.svelte.ts:172-212`; `historyModel.ts` replay rules cited by inv-d; the skeptics did not re-read them).
- **Nothing undoes a tool write.** No handler records history (grep, VERIFIED). The only recovery is a whole-profile store2 restore point (`restorePoints.ts:6-20`; retention and how the UI exposes it were not checked) or an earlier `.rtb`/`.bin`.
- **The Studio history service works with Studio closed for characters, but not for modules.** `loadStudioHistoryService()` builds it on demand (`studioHistoryService.svelte.ts:188-190`). Module writes are refused unless Studio has that module open (`openModuleId`, `:131-133`). Risky edits answer `riskyConfirm`/`asset-file-unchecked` refusals that need a UI (`ownerHistory.svelte.ts:1400,1419`). Studio history is IndexedDB only and is in no backup (745 handoff K10). (VERIFIED from source by skeptic 2.)
- **Format.** The tools write only fields that exist upstream, in upstream shapes, so `.bin` round trips are unaffected by shape (MC-175). Wrong-typed values (D8) are the only way to produce saved data upstream might mis-read; upstream's behaviour on them is UNVERIFIED. The Iris history is fork-only data (MC-774). It needs a `.bin` leave-out entry before any build can write it. If tool steps are ever stored in the history, the `DialogueLine` shape grows: a forward-read question under MC-350 once the Android MVP has saved data.

**What an edit must never be able to do (proposed invariants for any write stage):** change a character other than the one the user is looking at without naming it; apply part of a multi-field edit; delete or overwrite without the user seeing the old value; raise a capability (`lowLevelAccess`, Lua, new trigger code) behind a line that does not show the content; leave an edit with no undo.

## 3. Tool approval and grants (question 3)

- **One choke point.** `callMCPTool` → `authorizeToolCall` → `decideToolCall` (`mcp.ts:447-459`; `toolAuthorize.ts:195-292`). Reads and `free` tools run. Writes and third-party tools ask (MC-3337). Classification comes from the app's own table; server annotations are never used (VERIFIED).
- **Internal tools are always once-or-deny.** For `internal:risuai`, `view` is undefined (`toolAuthorize.ts:258-276`), so `askToolApproval` uses plain `alertConfirm(language.mcpAccessPrompt)`: server, a one-line action from `RISUACCESS_ACTIONS` (`:57-71`), and `name(JSON args)` clipped to 800 code points. No "always" or "server" grant is possible (`:240-247`; MC-3375, MC-3413). There is no auto-approve setting (grep n=0). The only approval-free path is the user-typed Playground (`callMCPToolByUser`, MC-3375) (VERIFIED).
- **No diff exists anywhere.** `ToolApprovalPrompt.svelte` shows one "replacement" block, and only for workspace `edit_file`. A write summary or diff for Iris needs a new describer that reads the current value, plus `ToolApprovalView` fields, `AlertComp` wiring and en.ts keys with 7 locales (INFERRED seam: `toolAuthorize.ts:57-99`, `alert.ts` `alertToolApproval`).
- **Reuse is possible and is the only allowed route.** MC-3337 makes `callMCPTool` the one choke point, so Iris must reach tools through it with `mcpURL: 'internal:risuai'`. It must never set `toolLoop.workspace`, which would open the grant branch. Each write is one modal; at 25 rounds that can mean up to 25 modals per turn (INFERRED).
- **Plugin interceptors.** Body interceptors run unless the request's abort signal is registered for suppression (`interceptorSuppression.ts:8-18`; `globalApi.svelte.ts:1752`). Only Utility workspace runs register one (MC-3378). Iris passes no signal, so every Iris request, including character text in tool results, would pass through plugin body interceptors (VERIFIED from source by skeptic 3). Whether Iris suppresses them is a maintainer decision.
- **Z-order.** `AlertComp` mounts before an `AlertInertScope` that wraps `IrisModal` (`App.svelte:321-326,361-363`), so an alert makes Iris inert. The rendered stacking on Android was not checked: a device row.

## 4. Product shape on the phone (question 4)

### 4.1 What the rulings already say (bodies VERIFIED in `Agents/Maintainer-Context.md` by skeptics 1 and 3)

- `docs/design/STARTUP_AND_ONBOARDING.md:140`, decision 7: "Airisu will likely continue as an internal assistant (LLM side chat and data management) rather than as the setup mascot." This is the only statement of product intent. "Likely" makes it a direction, not a commitment, and it names no scope, permissions or privacy.
- MC-3337, MC-3375, MC-3413: reads are free, every write prompts, and internal writes outside a workspace are once-or-deny with nothing saved.
- MC-3370: approval prompts are built for phones first. Utility exists on Android and desktop Tauri and is hidden on web and Node.
- MC-933: Utility is a separate entry with no hidden character. Its decision 1 is "chat plus a task preset, no tools", and decision 3 is "ephemeral first". The maintainer clarified on 2026-12-02 that "no tools" is a temporary restriction: the full Utility mode will include tool calls (MC-6871). Tool calling is therefore the intended direction for in-app assistants, not an exception for Iris. Iris keeps persistent history, so it is not Utility today. Whether Iris shares Utility's ephemeral rule, and whether the two converge later, is open.
- MC-5273 is the only ruling on text leaving the device. It is scoped to the #993 research ranks: "text leaving the device on every send is acceptable for an opt-in mode". No general rule exists for what an assistant may send. Search: `Iris|Airisu|assistant|text leaving|leaves the device` over all of `Agents/` (61 hits in 14 files, `Agents/mc/*.md` 0) and the Decision-Index titles (n=40 rows).
- MC-4211: Iris Reset has no confirm, accepted as a leftover "because nothing can open the modal". Reviving Iris reopens it.
- MC-2739: an empty aux slot falls back to the Auxiliary Model. No cost-cap ruling exists.
- Floors: Note 9 with Android 10 WebView, 360-412 px wide, and an on-screen keyboard on which Enter adds a line (`docs/design/PLATFORMS.md`; `chat/SLICE1_SPEC.md:5,200`; `DECISIONS.md:205`).

### 4.2 The maintainer's direction (2026-12-02, in session)

> "best approach would be opt in toggle to have small side handle to access chat modal."

They pointed to a community plugin that does this "in right way" but is buggy: one incorrect tool call stops the whole workflow, the tool-call limit is too strict, and it has other issues of its own. Section 4.3 summarises its design in our own words.

**Fit with existing seams (VERIFIED):** the chat shell already has a fixed floating-action column (`ShellFloatingButtons.svelte`, `data-part="chat-floating-actions"`, touch-size buttons, `z-index: calc(var(--pattern-z-layer) - 1)`) and a plugin chat-panel slot (`chatPanelStore`). A native side handle can sit in that column behind a setting, which costs little. **INFERRED:** a pane beside the chat does not fit a 360 px screen, so the handle should open a phone-first sheet or panel rather than the desktop visual-novel modal. The visual-novel presentation can remain a skin.

### 4.3 The community plugin (reference only)

This is a static read of the plugin file the maintainer named. It is a Plugin API V3 plugin, version 1.3.2, GPL-3.0-only, kept outside the repository. Our study is described in our own words and copies none of its code. Its licence would also bar copying code into this project without a licence decision. Line numbers refer to that file (n=36,750 lines). Nobody ran the plugin. inv-f has the detail.

- **It is the author's own code, not a bundled library.** It has 27 hand-bundled modules; the UI, host adapter, actions, read tools and LLM modules account for most of the size. It probes for several RisuAI forks and enables features by capability.
- **How a user reaches it:** a hamburger-menu button, a settings entry and an optional floating chip. It has no always-on side handle. The panel is a full-screen container sized to the visual viewport, so the soft keyboard works. It streams replies and has a stop button. Conversations are saved and compacted automatically (above 16,000 characters or 16 messages, the last 4 kept).
- **The model never writes.** The loop runs only read tools (17, with windowed reads of big fields, a search across all parts of a character, and a regex/CBS tester). A write is a **proposal**: a card with a text diff, a per-card Apply, an "apply all", an in-panel confirm, and a delete that always asks. The plugin keeps its own field-level undo journal in plugin storage, capped at 200 units or 1 MB.
- **Tool calls go through a text protocol, not native provider tool calling.** The model writes fenced blocks, which the plugin parses tolerantly and checks against a whitelist. Parse and validation errors are sent back to the model as a repair turn. Every repair, though, spends the same model-call budget: 1-6 calls, default 3, with tools disabled entirely at 1 (and at most 6 tools per call). When the budget runs out the run stops behind a "continue" button. This matches the maintainer's report that "an incorrect tool call stops the whole workflow" and that "the limit is too strict" (INFERRED link: the code shows the budget, not the user's failing run).
- **Writes** replace the whole character through the plugin API (`getCharacter`/`setCharacter`, or by index for other characters).
- **Model:** the app's configured model through `runLLMModel`, with an optional cheap-model discovery step that falls back to the main model.

**Lessons for a native Iris (design inference):**

| Keep | Fix natively |
|---|---|
| Propose-then-apply cards with a diff, per-card apply and confirm, a delete that always asks | Native structured tool calls: there is no text-parse failure class. A bad argument becomes an error tool result and the loop continues. |
| A phone panel sized to the visual viewport, a stop button, streaming, saved conversations with compaction | The round cap is `TOOL_LOOP_MAX_ROUNDS = 25` today, not 3. Show the round count and offer a one-click continue at the cap. Add a separate cap on consecutive errors so a failing loop cannot spin. |
| Windowed reads, a search across a character's parts, a regex tester | Undo through the Studio history service, with no private journal and no 1 MB eviction, and field-level writes with dirty tracking instead of a whole-character replace |
| Repeated-call detection | One security model: the app's own gate (MC-3337) |

## 5. Option comparison (question 5)

All four options share the entry shape from MC-6870: an opt-in setting, off by default, that shows a small side handle in the chat shell's floating-action column. The handle opens a phone-first Iris sheet. Sizes are design estimates from the seams named above, not measurements. "Keys" counts new en.ts keys; each one needs all 7 non-English locales in the same PR (MC-058; Korean wording is the maintainer's).

| | (1) Minimal revival, read-only | (2) Read plus a gated write of a small field set | (3) Full edit surface with per-edit approval and undo | (4) Do not build |
|---|---|---|---|---|
| Product behaviour | Handle → sheet; Iris answers questions about the **current** character, its lorebook, scripts and current chat, using read tools only. Nothing is written. | (1), plus Iris proposes edits to a short allow-list (the 6 info fields plus `creatorNotes`). The user sees each edit as a before/after card and applies it. Applied edits appear in Studio History and can be undone there. | (2), plus lorebook entries, regex scripts, triggers V1/V2 and Lua, including create, delete and reorder. Capability-raising edits (Lua, trigger code, module `lowLevelAccess`) always show the full new content and ask again. | Iris stays dormant. Delete or keep the dead code (`airisu.cbs`, modal). |
| Critical contracts touched | **Security enforcement**: the data that leaves the device (which reads Iris may call, subject binding, interceptor suppression) and the use of the MC-3337 choke point (`mcpURL`, `advertised`, no `workspace`). **Format**: a `.bin` leave-out entry for the Iris history; a history cap changes what `side.iris` holds. | (1), plus **dirty-tracking dependencies and persisted write** (writes through `studioHistory` intents instead of raw assignment) and **security** (a new approval view with before/after). | (2), plus **persisted format validity** (trigger/regex/Lua/lorebook shapes, validation), **durability/commit order** of multi-op edits (one history step per approved proposal, atomic), and **security** (model-written code that runs later; prompt injection from card text). | Format only if Iris code is deleted: a later build must still read an `.rtb` that carries a `side.iris` section and must not lose the data (MC-350). |
| Size (estimate) | About 350-500 TS and Svelte lines + 400-600 test lines | (1) + about 400-600 + 500-800 test lines | (2) + about 1,200-2,000 + 1,500+ test lines, over 3-4 stages | About 50-200 lines |
| Tier, Gate 2 | Tier 2; opus-reviewer (security) | Tier 2 critical; opus-reviewer; senior-advisor on the plan (expensive to reverse) | Tier 2 critical per stage; opus-reviewer each | Tier 1 |
| Model (writer) | Native Sonnet coder; Opus designer for the plan | Sonnet coder; Opus designer | Sonnet coder per stage; Opus designer and reviewers | Sonnet |
| Tests | Iris-shaped reproducer: tools without `mcpURL` are refused today (red before green); tools are stamped and read calls run; write tools are not advertised; subject binding refuses other characters; abort cancels the run and a pending approval; interceptor suppression is registered; history cap; `.bin` export names Iris history in the leave-out warning; setting off → no handle (jsdom); regex fix | (1), plus: apply goes through `studioHistory` and Undo restores; a stale proposal (the value changed since it was proposed) is refused; a multi-field proposal applies all or nothing; validation refuses wrong types; IME-composition race | (2), plus a per-shape validation table, round-trip `.bin` export/import of edited triggers/regex/lore, capability-raising confirmation, reorder/delete undo | Restore of an old `side.iris` still works |
| Device rows (Note 9) | Handle visible at 360 px and hidden when the setting is off; sheet with the soft keyboard up; Back closes the sheet; stop button; a read-tool reply on a real aux model | Approval card readable at 360 px; apply, then Studio Undo; Iris open while Studio is open | Lua/trigger card readability; long diff scroll | none |
| en.ts keys (estimate) | About 6-10: toggle label and help, handle label, stop, round-cap continue, privacy note, history-cap note, `.bin` leave-out name | About 8-12: proposal card, apply, discard, applied, stale-refused, field labels reused from Studio | About 10-20 per stage | 0 |

**Why not reuse the current `risu-set-*` tools as the write path:** they assign raw values with no validation (D1-D8), apply partially (D3), cannot be undone, and their approval shows no prior value. Routing Iris writes through them would expose those defects to a model that edits on purpose. Options 2 and 3 should add **new** propose and apply tools over the Studio history service and keep the old tools out of Iris's `advertised` set.

**The propose-then-apply variant (recommended for 2 and 3) touches MC-3337.** If the model's `propose_*` tool writes nothing, the gate would classify it as `read`/`free`. The write then happens on a user's Apply tap, outside `callMCPTool`, much like the Playground path that MC-3375 already allows. That approval is stronger than today's yes/no line, but it is a change to the security model's shape. It needs a maintainer ruling (section 8, D5) and an opus-reviewer Gate 1 on the plan.

**Existing exposure beyond Iris (separate from this feature):** the same 13 write tools are callable from the normal chat today whenever an enabled module names `internal:risuai` (`mcp.ts:61,127-131`). D1-D9, the content-free approval lines and the `lowLevelAccess` escalation apply there now. A hardening follow-up (validation, atomic info set, approval lines that show content, `lowLevelAccess` removed from `set-module-info` or confirmed separately) is worth a ticket of its own whatever is decided for Iris.

## 6. Stage plan

This is the recommended path: option 1, then 2, then 3 if wanted. Every stage is its own ticket, session, worktree and PR, and each starts only after the maintainer has ruled on the decisions it needs (section 8).

| Stage | What | Needs decisions | Tier, Gate 2 | Device rows |
|---|---|---|---|---|
| I0 hardening (independent; can run first or in parallel) | Validate and make atomic the existing `risu-set-*` tools (D1-D9); content in the approval line for Lua, info and module info; separate confirmation for `lowLevelAccess` (or remove it from the tool) | D9 | Tier 2 security; opus-reviewer | none |
| I1 opener and read-only Iris | Setting plus side handle; a phone sheet (the visual-novel modal stays as an optional skin or is retired); `mcpURL` stamping, own `toolLoop` with `advertised` = read tools, abort controller, interceptor suppression; subject bound to the open character; history cap and compaction; `.bin` leave-out entry; Reset confirm (reopens MC-4211); editing-assistant system prompt (one tool schema, not two); regex fix; round-cap continue | D1-D4, D6, D7, D10 | Tier 2; Opus designer, opus-reviewer | I1-1..I1-5 (option 1 row) |
| I2 proposals over Studio history | `propose_*` tools for the allow-listed fields; before/after card in the sheet; Apply through `studioHistory.editField/editText` (character owner, works with Studio closed); stale and atomicity refusals; Studio History shows the step | D5, D8 | Tier 2 critical; senior-advisor on the plan, opus-reviewer | I2-1..I2-3 |
| I3 lorebook and regex | Propose create/update/delete/reorder through the Studio list ops (`loreListOps.ts`, `regexListOps.ts`) | D8 | Tier 2 critical; opus-reviewer | card readability |
| I4 triggers and Lua | Propose trigger V1/V2 and Lua edits through the Scripts editor's ops (708/745 contracts); capability-raising confirmation | D8, D9 | Tier 2 critical; opus-reviewer | card readability |
| I5 modules (optional) | Module edits need the Studio module detail open (`openModuleId`), so either open it or keep modules out | D8 | Tier 2 critical | — |

I1 and I0 can run in parallel; their files are disjoint apart from `toolAuthorize.ts`, which only I0 changes. I2 depends on I1. I3 and I4 depend on I2 and may run in parallel with each other if the Studio list-op and Scripts files stay disjoint.

## 7. Risks

| Risk | Where | Mitigation |
|---|---|---|
| Data leaves the device without a prompt: read tools can send any character, lorebook or current chat to the aux model | `toolPermission.ts:20-35`; MC-3337 reads are free | Bind the subject to the open character; advertise only subject-scoped reads; the opt-in toggle carries a privacy line (D3, D4) |
| Plugin body interceptors see Iris requests | `interceptorSuppression.ts:8-18`; `globalApi.svelte.ts:1752` | An abort controller registered for suppression, as in Utility (MC-3378); maintainer ruling D6 |
| A run that cannot be stopped | no signal at `IrisModal.svelte:253-257` | An abort controller wired to a stop button and to closing the sheet |
| Partial or silent overwrite and deletion | D1-D9 | New propose/apply tools with validation, atomic apply and preconditions; Studio undo |
| Prompt injection from card text into model-written Lua or regex that runs later | reads feed the model; writes are later executed | A capability-raising edit always shows the full content and asks separately; no "apply all" for code |
| Approval fatigue: up to 25 modals per turn | cap `toolLoop.ts:8`; MC-3375 once/deny | Proposals collect into cards and are applied by the user; no per-call modal for reads |
| Unbounded history cost and size | `IrisModal.svelte:166,180-188` | Cap and compaction; history in `.rtb` only, named in the `.bin` warning (D7) |
| Studio IME composition lost when an apply lands | `fieldWrite.ts:74-78` | Accept it (safe direction), or hold an apply while a Studio field is composing (I2 design) |
| Model and cost surprise | `otherAx` → `subModel` fallback (MC-2739); no cost cap | Show the model name on the sheet; D2 |
| Licence: the reference plugin is GPL-3.0 | inv-f | Design ideas only; no code copied |

## 8. Decisions only the maintainer can make

None of these is decided here. MC-6870 (entry shape) and MC-6871 (Utility's "no tools" is temporary) are recorded in `Agents/mc/1208-iris.md`.

| # | Decision | Already partly answered by | Research default if asked |
|---|---|---|---|
| D1 | Build at all, and which option (1, 2, 3 or 4) | STARTUP decision 7 ("likely"); MC-6870 | Option 1 now, then 2; 3 later |
| D2 | Model: the `otherAx` slot (falls back to the Auxiliary Model) or a slot of its own; cost display or a cap | MC-2739 | `otherAx`, with the model name shown on the sheet |
| D3 | What Iris may **see**: the open character only, or all characters, modules and the current chat | MC-3337 (reads are free) | The open character and its current chat only |
| D4 | Privacy opt-in: the toggle's wording on text leaving the device, and whether it is separate from the handle toggle | MC-5273 (acceptable for an opt-in mode, other scope) | One opt-in toggle whose help names what is sent and to which model |
| D5 | Write approval shape: propose-then-apply cards (the write happens on a user tap, outside `callMCPTool`) or per-call approval at the gate with a new before/after view | MC-3337, MC-3375 | Propose-then-apply, with an opus-reviewer Gate 1 |
| D6 | Plugin body interceptors on Iris requests: suppress them as in Utility, or let them run | MC-3378 (Utility only) | Suppress |
| D7 | History retention: keep (in `.rtb`, named in the `.bin` warning), cap, ephemeral like Utility; Reset confirm (reopens MC-4211) | MC-933 decision 3; MC-4211 | Keep with a cap; Reset asks |
| D8 | What Iris may **write**, in which stage (info fields, creator notes, lorebook, regex, triggers, Lua, modules) | none | I2 info fields and creator notes; I3 lorebook and regex; I4 scripts |
| D9 | Capability-raising edits (Lua, trigger code, module `lowLevelAccess`), and whether the existing `set-module-info` may keep changing `lowLevelAccess` | none | Never through Iris without a separate confirm; take it out of `set-module-info` |
| D10 | Presentation: keep the visual-novel modal as a skin, or replace it with a chat sheet; persona voice | MC-5945 (Iris lines are character voice) | Chat sheet by default; visual-novel modal optional |
| D11 | Relation to Utility: Iris as its own surface, or as the character-editing mode of Utility once Utility gains tools | MC-6871 | Own surface now, revisited when Utility gains tools |

## 9. Method, evidence and limits

- Investigator reports (full text, scratch, not in the repo): inv-a (Iris UI/history), inv-b (risuaccess tools), inv-c (tool loop/approvals), inv-d (Studio/dirty tracking/model/format), inv-e (product/privacy), inv-f (community plugin). Skeptics: sk-1 on a+e, sk-2 on b+d, sk-3 on c. Paths under `%TEMP%\risu-b715\1208\`.
- Corrections that skeptics made to investigator claims: inv-a "tool calls are executed" → refused (all three of sk-1, sk-3 and this session); inv-a "cn/de/zh-Hant lack iris keys" → present; inv-d "7 + 7 write tools" → 7 + 6 = 13; inv-e missed MC-933 decision 1 ("no tools") and MC-3375/MC-3413.
- Independent check: a fresh `doc-verifier` checked 38 consequential claims and confirmed 31. It found one claim wrong (a denied approval ends a run; fixed: it does not) and one overstated (the test-file count for `irisStore.open`; fixed). Two cross-document inconsistencies (D10 for I1; I5 is optional) are fixed. Three items are unverifiable as stated: line counts are ±1 depending on the counting method; the search-hit counts depend on scope; of the plugin's facts, only the licence and version were spot-checked, so the call budget and undo cap rest on inv-f alone.
- Not executed: no test, no app run, no device. The skeptics found the tool refusal already covered by the decide-level tests; no Iris-shaped end-to-end test exists. Not traced: asset sweep timing after delete (D5), store2 restore-point retention, upstream reading of wrong-typed values, the plugin API's tool-call surface, `AlertComp` stacking over the modal on Android.
