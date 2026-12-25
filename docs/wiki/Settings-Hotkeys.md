# Settings: Hotkey

This page belongs to [[Settings]]. To open it, go to **Settings → Hotkey**.

This page needs a window that is at least 768px wide. Below that width, the pane stays blank in the classic Settings screen. The new settings screen lists the shortcuts there, and without a mouse or keyboard it does not let you edit them ("Connect a keyboard to change shortcuts").
<!-- src/lib/Setting/Settings.svelte; src/ts/setting/hotkeyPage.ts pageReadOnly -->

## The list

Shortcuts are in groups: **Messages**, **Navigation**, **Preset slots**, **Tools**, and **Fixed keys**.

- Click the keys of a row, then press the new combination ("Press a key · Esc to cancel"). A key needs Ctrl or Alt. The exceptions are function keys, and Space for **Focus the input**. The app refuses some combinations that the browser or text editing uses.
- If another row already uses the combination, the page says so and offers **Swap** or Cancel. It never takes Esc or Enter.
- The "⋯" button of a row offers **Change**, **Reset to default** (for a changed row), and **Remove**. **Reset all to defaults** is above the list. A change shows a toast with Undo.
- Each **Preset slot** row also has a list that picks which preset holds that slot.
- **Fixed keys** (Close: Esc, Confirm: Enter) cannot change.
- The desktop app also shows sections for the Quick Chat shortcut and the desktop shell.

<!-- src/lib/Setting/Pages/HotkeySettings.svelte; src/ts/setting/hotkeyPage.ts; src/ts/hotkeyChord.ts readChord -->

## When a hotkey fires and when it does not

- While you type in a text field, a hotkey without a modifier (Ctrl, Alt, or Shift) does not fire. Only hotkeys with a modifier fire.
- A button, dropdown, link, or similar control can hold keyboard focus. Then a bare (unmodified) **Space** or **Enter** press activates that control. It does not run a hotkey that is bound to the same key. This applies only when the focus got there by keyboard, not by a mouse click.
- In all other cases, a match needs exactly the same modifiers. The app has no partial or loose matching.

<!-- src/ts/hotkey.ts:16-320 (handler), 29-37 (unmodified keys in text fields), 53-57 (control yields), 387-404 (hotkeyMatches); src/ts/hotkeyYield.ts:38-66 -->

## Preset slots: Ctrl+1 through Ctrl+9

Each slot is an ordinary row that you can rebind. It switches to the preset that holds that slot, not to the preset at that position. A toast reads "Changed to Preset: {name}", or "No preset is assigned to slot {slot}". Nothing happens while a prompt or an alert covers the page. The modifiers must match exactly.
<!-- src/ts/defaulthotkeys.ts; src/ts/hotkey.ts selectPresetSlot; src/ts/storage/presetMeta.ts -->

## Default hotkeys

| Action | Default binding | What it does |
|---|---|---|
| Regenerate | Ctrl+Alt+R | Clicks the **first** reroll button on the page. Does nothing if there is none. The app refuses it silently, with no message, while a send, a reroll, or an auto mode runs, and while a prompt waits for an answer. |
| Previous reply | Ctrl+Alt+F | Clicks the first undo-reroll button. The app refuses it silently under the same conditions as Regenerate. It does nothing when there is no earlier reroll to go back to. |
| Translate | Ctrl+Alt+T | Clicks the translate button on the last message. |
| Delete message | Ctrl+Alt+D | Clicks the remove button on the last message. |
| Edit message | Ctrl+Alt+E | Clicks the edit button on the last message, then focuses its edit box. |
| Copy message | Ctrl+Alt+C | Clicks the copy button on the last message. |
| Send | Ctrl+Alt+Enter | Clicks the send button. While a send runs, the stop button replaces the send button. So this hotkey does nothing and does not stop the send. |
| Open settings | Ctrl+S | Opens or closes Settings. |
| Home | Ctrl+H | Returns to the character list. It works while a reply generates. The reply carries on in its own chat. |
| Preset list | Ctrl+P | Opens or closes the quick preset picker. |
| Persona list | Ctrl+E | Opens or closes the quick persona picker. |
| Previous character | Ctrl+[ | Selects the previous character in a list of **all** characters, sorted by name. This is not the order of the sidebar. The list includes groups. It does not include trashed characters or the Playground character. It does nothing when the open character is the first one in that list. From Home or the Playground, it selects the **last** one. While any reply generates, it does nothing, and it gives no message. It restores a character from cold storage if needed. It can show "Cold storage data could not be loaded…" if that fails. |
| Next character | Ctrl+] | The mirror of Previous character. It does nothing at the last character of the list sorted by name. From Home or the Playground, it selects the **first** one. It refuses silently while a reply generates, like Previous character. |
| Quick menu | Ctrl+` | Opens a menu to jump to Presets, Persona, or Loadout. |
| Quick settings | Ctrl+Q | Opens or closes the quick-settings overlay. |
| Loadout | Ctrl+O | Opens or closes the loadout picker. |
| Focus the input | Space (no modifier) | Focuses the chat message box. The step-aside rule for a focused control, described above, applies. |
| Scroll to the active character | Ctrl+G | Scrolls the character sidebar to the active character. If **Scroll to Active Character** is off in Advanced Settings, the app removes this action from your hotkey list. |
| Preset slot 1 | Ctrl+1 | Switches to the preset that holds slot 1. |
| Preset slot 2 | Ctrl+2 | Switches to the preset that holds slot 2. |
| Preset slot 3 | Ctrl+3 | Switches to the preset that holds slot 3. |
| Preset slot 4 | Ctrl+4 | Switches to the preset that holds slot 4. |
| Preset slot 5 | Ctrl+5 | Switches to the preset that holds slot 5. |
| Preset slot 6 | Ctrl+6 | Switches to the preset that holds slot 6. |
| Preset slot 7 | Ctrl+7 | Switches to the preset that holds slot 7. |
| Preset slot 8 | Ctrl+8 | Switches to the preset that holds slot 8. |
| Preset slot 9 | Ctrl+9 | Switches to the preset that holds slot 9. |
| Toggle safe mode | Ctrl+. | Toggles Safe Mode (which disables custom CSS) and refreshes the theme and CSS. |
| Request log | Ctrl+L | Opens the request log viewer. |
| Preview request | Ctrl+U | Builds and previews the prompt that the app sends, without a send. It always uses up the key press. The app refuses it in these cases: any reply generates, a send starts, a prompt waits, an alert that is not a toast shows, or you are at Home. |
| Popup editor | Ctrl+X | While you type in certain text areas, it opens a full-size popup editor for the text of that field. It writes your edit back when the editor closes. |

<!-- src/ts/defaulthotkeys.ts:10-146; src/ts/hotkey.ts:57-225 (dispatch), 124-173 (prev/next); src/ts/characters.ts:1003-1025; src/ts/process/composerActions.svelte.ts:422-430,501-538; src/ts/process/previewRunner.ts:30-38; src/lib/UI/GUI/TextAreaInput.svelte:70-98; src/ts/storage/database.svelte.ts (scrollToActiveChar filtered when enableScrollToActiveChar is false) -->

**Scroll to Active Character** appears in the table, and fires, only while **Scroll to Active Character** is on in **Settings → Advanced Settings**. If you turn that option off, the row disappears from your saved hotkey list.

## Message box keys

These keys belong to the message box, not to the table above.

| Key | Main box | Translate box (shown with Auto Translate Input) |
|---|---|---|
| Enter, with **Send with Enter Key** on | Sends. Shift+Enter is a new line. The app ignores it while an input method (IME) composes text. | Sends (without Shift). |
| Enter, with **Send with Enter Key** off | Shift+Enter sends. Enter is a new line. | Nothing sends. Enter and Shift+Enter are both new lines. |
| Ctrl+M | Rerolls. This is fixed, you cannot rebind it, and it does not depend on any row. Holding Shift or Alt does not change it. | The same. |

Ctrl+M rerolls only while the message box has focus. Elsewhere it does nothing. The app refuses it silently while a send, a reroll, or an auto mode runs. This includes the time when the box is read-only during a send. Unlike the Regenerate hotkey, the app does not refuse it while a prompt waits for an answer.

<!-- src/lib/ChatScreens/DefaultChatScreen.svelte:608-622,734-745 -->
