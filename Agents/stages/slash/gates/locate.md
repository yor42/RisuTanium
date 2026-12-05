STATUS: PARTIAL (O1 model switch caller not pinned; O2 and O3 located; src only, worktree C:\Projects\RisuAI\.claude\worktrees\slash-plan at HEAD 2c4aa3001)

TARGET: worktree C:\Projects\RisuAI\.claude\worktrees\slash-plan, src only. Read-only. No LSP used.

COMMANDS (Grep tool, glob excluding *.test.ts unless noted; Bash for worktree HEAD and a file listing):
- Bash: git rev-parse --short HEAD  -> 2c4aa3001
- Grep "export (async )?function (changeModel|setModel|...)|ModelList\.svelte|modelList..." in src, !**/*.test.ts -> ModelList imports, modellist.ts:948
- Grep "(function|const|let) (createNewChat|newChat|...)|onclick={...}" in src -> ShellSidebar.svelte:435, ChatList.svelte:67, characters.ts:86
- Grep "language\.newChat" in src\lib -> no matches (note: the Grep with that pattern returned none; the button hits came from the earlier "newChat" search)
- Grep "SettingsMenuIndex\.set|..." in src\lib\Setting -> settingsBack.ts:17, settingsRoute.ts:29
- Grep "\$SettingsMenuIndex === \d+\}|..." in src\lib\Setting\Settings.svelte -> lines 234-264
- Read ModelList.svelte 30-55, ShellSidebar.svelte 433-452, ChatList.svelte 65-72, characters.ts 84-88, modellist.ts 946-950, SideChatList.svelte 166-173

O1 (model switch, model list)
- src/lib/UI/ModelList.svelte:39  `    async function changeModel(name:string){`
- src/lib/UI/ModelList.svelte:48-50  `        value = name` / `        openOptions = false` / `        onChange(name)`
- src/lib/UI/ModelList.svelte:53  `    let providers = $derived(getModelList({`
- src/ts/model/modellist.ts:948  `export function getModelList<T extends boolean>(arg:{`
- Also src/lib/UI/OpenrouterProviderList.svelte:18 `    function changeModel(name:string){` (separate, not the main selector)
- Caller of ModelList in chat/preset context: not pinned. ModelList imported at src/lib/Studio/StudioPresetListField.svelte:14, src/lib/Setting/Pages/BotSettings.svelte:15, src/lib/Setting/Pages/PromptSettings.svelte:17, src/lib/SideBars/CustomSidebar.svelte:9, src/lib/Utility/TaskPresetEditor.svelte:11, src/lib/Setting/Pages/Model/AuxModelSelectors.svelte:6, src/lib/Others/ProTools/EasyPanel.svelte:6, src/lib/Studio/StudioPresetAdvancedForm.svelte:44. Which of these is the per-chat selector: AMBIGUOUS, not resolved.

O2 (New chat button handlers)
- src/lib/ChatShell/sidebar/ShellSidebar.svelte:435  `    function newChat(event: MouseEvent) {`
- src/lib/ChatShell/sidebar/ShellSidebar.svelte:440  `        createNewChat(target);`
- src/lib/ChatShell/sidebar/ShellSidebar.svelte:442  `        if (openChatOf(target, target.chats[0]) === 'opened') {`
- src/lib/ChatShell/sidebar/ShellSidebar.svelte:549  `<button data-part="chat-sidebar-new-chat" ... onclick={newChat}>{language.newChat}</button>`
- src/lib/Others/ChatList.svelte:67-70  `onclick={() => {` / `const cha = DBState.db.characters[$selectedCharID]` / `const newIndex = createNewChat(cha)` / `changeChatTo(newIndex)`
- src/lib/SideBars/SideChatList.svelte:168-172  `<Button className="relative bottom-2" onclick={() => {` / `createNewChat(chara)` / `changeChatTo(0)` / `$ReloadGUIPointer += 1` / `}}>{language.newChat}</Button>`
- Creation function: src/ts/characters.ts:86  `export function createNewChat(cha: character | groupChat): number {`

O3 (settings menu registration)
- src/lib/Setting/Settings.svelte: menu entries bind `class:text-textcolor={$SettingsMenuIndex === N}` at lines 71, 81, 90, 99, 110, 120, 130, 139, 148, 158, 167, 177, 186, 206 and set the index via `$SettingsMenuIndex = N` (e.g. line 74, 84, 93, 102, 113, 123, 133, 142, 151, 161).
- Page mapping (component per index): Settings.svelte:234 `{#if $SettingsMenuIndex === 0}`; :236 `{:else if $SettingsMenuIndex === 1}` (BotSettings, line 237); :240 `{:else if $SettingsMenuIndex === 2}` `<OtherBotSettings />`; :242 `{:else if $SettingsMenuIndex === 3}`; :244 `{:else if $SettingsMenuIndex === 4}`; :246 `{:else if $SettingsMenuIndex === 6}` `<AdvancedSettings />`; :248 `{:else if $SettingsMenuIndex === 10}`; :250 `{:else if $SettingsMenuIndex === 11}`; :252 `{:else if $SettingsMenuIndex === 12}`; :254 `{:else if $SettingsMenuIndex === 14}` `<ModuleSettings/>`; :256 `{:else if $SettingsMenuIndex === 13}` `<PromptSettings ...>`; :264 `{:else if ($SettingsMenuIndex === 18 || $SettingsMenuIndex === 19) && !$isLite}`.
- Index routing helpers: src/lib/Setting/settingsRoute.ts:29 `    SettingsMenuIndex.set(FIX_PAGE[fix])`; src/lib/Setting/settingsBack.ts:17 `    SettingsMenuIndex.set(-1)`.
- Indices 5, 7, 8, 9, 15, 16, 17 and the 3/4/10/11/12 branch bodies were not individually read; component for each not pinned.

NOT FOUND
- No `language.newChat` match under src\lib (Grep returned none for that exact pattern).
- No standalone settings registry array was found in src\lib\Setting (grep for a menu-list constant returned nothing); registration is by index in Settings.svelte.

AMBIGUOUS
- O1: getModelList is the list source; the per-chat/main-model switch caller is not pinned to one function.
- O3: settings is index-driven, not a list; adding a page requires a new index plus branch in Settings.svelte and the menu button.

ADAPTATIONS: none to the brief's queries; scope restricted to src per brief. Worktree HEAD is 2c4aa3001, which may differ from the main checkout (ed4e59d11).
EXPECTATION VIOLATED: none recorded.
