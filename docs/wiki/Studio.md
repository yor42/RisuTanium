# Studio

Studio is a full-screen editor for a character and the things attached to it: its modules, presets and the current chat. It is a preview. The classic character settings stay in the app and are not replaced.

Note: Studio is a RisuTanium feature. Upstream RisuAI has no equivalent.

<!-- src/App.svelte (loadStudioScreen, comment on Settings and Studio replacing the sidebar and grid); src/lang/en.ts studioSwitchHelp, studioTitle; src/lib/Studio/StudioScreen.svelte -->

## Turn Studio on

1. Open **Settings** and go to the **Accessibility** page.
2. Tick **Studio (preview)**. The row also reads **On this device**: the choice is kept on the current device only.

The switch is off until you tick it. While it is off, the entries below do not appear.

<!-- src/ts/setting/accessibilitySettingsData.ts (acc.studio); src/lib/Setting/Pages/Display/StudioSwitchToggle.svelte; src/ts/studio/studioSwitch.svelte.ts (STORAGE_KEY, readEnabled); src/lang/en.ts studioSwitchLabel, chatShellOnThisDevice, proposalAppliedStudioOff (names Settings > Accessibility) -->

## Open a character in Studio

With the switch on, **Open in Studio** appears in these places:

- The **More** menu of the chat sidebar (new chat screen).
- The sheet of the current chat.
- The character grid and the character list, as a button named **Open in Studio: <name>**.

Studio is not offered for the playground, for an archived (cold storage) character, or while the `MobileGUI` store is true. Nothing in the current app sets that store, so the case does not arise in normal use. If it did turn on, an open visit would close (tested with a mocked store). A group chat can be opened, and it gets its own form. (not verified: which user-visible setting sets the mobile GUI mode)

<!-- src/lib/ChatShell/sidebar/SidebarMoreMenu.svelte; src/lib/ChatShell/ThisChatSheet.svelte; src/lib/Others/GridCatalog.svelte; src/lib/Others/CharacterSimpleList.svelte; src/ts/studio/studioSwitch.svelte.ts (studioVisitKind); src/lib/Studio/Studio.mobileGui.svelte.test.ts; src/lib/Studio/StudioDetail.svelte (StudioGroupForm) -->

## The screen

The header has **Back**, **Search** (Ctrl+K, or Cmd+K), and **History**. The layout follows the width of the Studio screen:

| Width | Layout |
|---|---|
| 1024 or more | Three columns. |
| 600 to 1023 | A tree drawer, opened with the **Owners and items** button. |
| Under 600 | Stacked: the title **Studio** opens the owner list, then the list, then the detail. |

The tree lists the owners: **Character**, **This chat**, **Modules**, **Presets** and **Plugins**. Under an owner it lists kinds:

- **Basic info**
- **Display and assets**
- **Lorebook**
- **Regex**
- **Scripts**
- **Toggle definitions**
- **Background HTML**
- **Advanced**
- **Plugin code**

**Hide empty kinds** hides kinds with nothing in them. A kind with nothing shows **Nothing here yet**. Lorebook and Regex expand into their items.

**Search** looks through the character, its modules, presets and the chat. Modules that are not loaded are not searched, and Studio says how many.

<!-- src/lib/Studio/StudioHeader.svelte; src/ts/studio/studioLayout.ts (STUDIO_WIDE_MIN, STUDIO_DRAWER_MIN); src/lang/en.ts studioOwner*, studioKind*, studioHideEmpty, studioEmptyKind, studioSearchPlaceholder, studioSearchUnloaded; src/lib/Studio/StudioTree.svelte (LISTED_KINDS) -->

## What you can edit

The forms below are the ones shown for a character. A kind that has no form yet shows **Studio shows this read-only for now. Edit it in the classic editor.** or a link **Open in the classic editor**.

### Basic info

- **Name**. It cannot be empty ("The name can't be empty").
- **Description**, a CBS long text field.
- **Show replies only when complete**, with the note "Applies to the new chat screen."
- **First Message**, a long text field that accepts HTML and CBS.
- **Alternative First Messages**, shown as cards. A card has a drag handle, a **More actions** menu with **Move up**, **Move down**, **Duplicate**, **Swap with the first message**, and **Delete first message**. **Paste several** adds many first messages at once. An empty list shows **No alternative first messages yet**.

### Display and assets

Three segments: **Portrait**, **Screen** and **Assets**. The form carries **Hide Icon UI**, **Portrait**, **Insert Asset Prompt** and **Asset Style**.

### Advanced

- **System Prompt**, **Global Note Replacement**, **Additional Description** and **Depth Prompt**, as CBS long text fields. **Personality** and **Scenario** appear only when they hold text or **Show Unrecommended Settings** is on.
- **Example Message**, with a **List** and a **Text** view and an **Add example** button.
- **Creator**, **Character Version** and **Nickname**, as one-line fields.
- **Default Variables** and **Translator's Note**, as plain long text fields.
- **Creator's Comment**, one tab per language. **+** (named **Add a language**) adds a language.
- **Token bias**: rows of **Token** and **Value (-100 to 100)**. A value outside the range shows **Adjusted to the range**. A blank value shows **Left empty, so it is 0**. A repeated token shows **This token is already listed**. A list with entries Studio cannot read is shown as stored, with a **Repair list** button.
- **Risky settings**: switches such as **Low Level Access**, **Utility Bot** and **Escape Output**. Turning one on asks first ("Turn on Low Level Access?").

### Other kinds

Studio also has editors for the **Lorebook** (with **Test lorebook**, **Lorebook settings** and bulk actions), **Regex**, **Scripts** (Lua, V2 rules, V1 triggers), **Toggle definitions**, **Background HTML** and the chat note. Presets and modules have their own forms. This page does not describe them. (not verified: their full behaviour, which is outside this page)

<!-- src/lib/Studio/StudioDetail.svelte (characterFormLive, assetFormLive, exampleFormLive, charHtmlFormLive, charScriptsFormLive, StudioAdvancedForm section prompts/details); StudioCharacterForm.svelte; GreetingCards.svelte; StudioDisplayForm.svelte; StudioAdvancedForm.svelte (lineSpecs, longSpecs); StudioExampleForm.svelte; StudioCreatorNotesField.svelte; StudioBiasList.svelte; StudioRiskySection.svelte; src/lang/en.ts studioFormNameEmpty, studioFormRenderWhenComplete*, studioGreetingsEmpty, studioGreetingDelete, ltCard*, ltMakeMain, ltPasteSeveral, studioDisplaySeg*, studioCreatorNotesAddLang, studioBias*, studioRisky*, studioReadOnlyNote, studioOpenClassic -->

## Long text fields

Description, First Message, the prompts and similar fields share one long text field. It has these tools:

- **Find** and **Replace**, with **Next match**, **Previous match**, **Replace** and **Replace all**.
- **Preview**, which shows the text with sample user and character values. **Plain text** switches the preview to the raw text. Preview is not offered on plain fields.
- **Edit full screen**, which opens the field in a larger view. **Close** returns.
- **Insert macro**, the `{ }` button, which opens a searchable list of CBS macros grouped as **Character and user**, **Variables**, **Time and random**, **Text**, **Logic**, **Display**, **Blocks** and **Other macros**.
- A problem count such as "2 problems" for CBS mistakes, for example **Unknown macro**.
- A token count for the chosen model, marked "About ... tokens · estimate" when no tokenizer is available. The note says the count is not the cost of one turn.

In the Studio preview `{{setvar::name::value}}` writes a chat variable (see [[CBS Functions]]).

<!-- src/lib/Studio/LongTextField.svelte (cbsAssist, previewable, buttons); LongTextFind.svelte; LongTextFocus.svelte; LongTextPreview.svelte; MacroPicker.svelte; src/lang/en.ts ltFind*, ltReplace*, ltPreview, sbRaw, ltFocus*, ltInsertMacro, ltMacroGroup*, ltProblemCount, cbsUnknown, ltTokens*, ltTokNote*; docs/wiki/CBS-Functions.md setvar row -->

## History and undo

Studio keeps a **History** for a character's forms, its assets and its chat note. Open it with the **History** button. It lists **Edits**, can **Undo** and **Redo**, **Revert to here**, and shows **Deleted items** with **Restore**. A **Restore point** holds "The values from before your last visit's first edit."

Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y undo and redo the selected owner. Inside a text field the browser's own undo keeps the key until the field is back at its value from when you focused it.

History is kept on this device. Studio says: "History is kept on this device. It is not synced or exported."

<!-- src/lib/Studio/StudioScreen.svelte (onHistoryKey, historyDirectionOf); src/lib/Studio/StudioHistoryPanel.svelte; src/lang/en.ts studioHistory*, studioHistoryDeviceNote, studioHistoryNone, studioHistoryRestorePoint* -->

## How it differs from the classic editor

- Studio is a separate screen. While it is open it replaces the sidebar and grid and hides the chat, which stays mounted.
- The classic character settings stay as they are. Studio links back to them with **Open in the classic editor** and **Open character settings**.
- Studio shows the owners that act on a character together: its own content, the chat, and the modules and presets in use.
- Studio keeps its own undo history, kept on this device.

<!-- src/App.svelte comment "Settings and Studio each replace the sidebar and grid and hide the still-mounted chat surface"; src/lang/en.ts studioSwitchHelp, studioOpenClassic, studioLoreSettingsOpen; src/lib/Studio/StudioTree.svelte; studioHistoryDeviceNote -->

## Does Studio write differently?

Edits in Studio are written to the live character and mark it for save, the same character data the classic editor changes. (not verified: that a Studio edit and the same classic edit produce identical stored data; no test or finding compares them)

Looking is free of writes. The test "Studio.noWrite" opens Studio, expands every row, opens every item, searches, follows links to the classic editor and Settings, and closes. It checks that the database keys and values are the same before and after and that the database, save-mark, live-writer and module-load write paths are never called. The same file covers focusing and leaving the live forms, opening History and the restore sheet, and the toggle preview and combined toggles. This establishes that a visit without edits writes nothing in the test setup. It does not say what an edit writes beyond the statement above, and it is a mocked test, not a device run.

The lorebook test says "Nothing is saved."

<!-- src/lib/Studio/Studio.noWrite.svelte.test.ts (header comment; tests "3l a whole visit writes nothing", "T-UI1 ..." x2, "PU-3 the toggle preview and the combined toggles write nothing"); src/ts/studio/history/ownerHistory.svelte.ts (header: one marked write path, applyStudioWrite); src/ts/liveCharacterWrite.ts (writeLiveCharacter); src/lang/en.ts studioLoreTestScope -->

## Themes

A [[theme pack|Theme Packs]] styles Studio only while **Studio (preview)** is on.

## What is unverified

- Studio is marked a preview in the app itself.
- This page is from source and unit tests. It was not checked on a device or in a running app (not verified: no device or live run for this page).
- The Android phone layout rules above come from the width classes in source, not from a run on a phone.

<!-- docs/wiki/Theme-Packs.md; src/lang/en.ts studioSwitchLabel; src/ts/studio/studioLayout.ts -->
