---
name: lua-api
description: 'Lua trigger scripts: entry points and API functions.'
---
# Lua API

A Lua trigger script is written in a character's or module's Scripts tab: choose the "Lua" button under "Trigger script". The script defines functions the app calls.

## Entry points

- `onStart(id)`, `onInput(id)`, `onOutput(id)`: called at the start trigger, for the user's input and for the character's output.
- `onButtonClick(id, data)`: called when a chat button runs the script; `data` is the button's value.
- `onFormSubmit(id, data, meta)`: called when a form is submitted; `meta` is JSON text.
- `listenEdit(type, func)`: type is `editRequest`, `editDisplay`, `editInput` or `editOutput`. Any other type raises an error. The callback receives `(id, value, meta)`.

`id` is a per-run key. Pass it as the first argument of the functions below. Many of them refuse an id that is not live, so never store one for later.

## Functions

This list covers the common functions; it is not complete.

Chat: `getChat(id, index)`, `getFullChat(id)`, `setFullChat(id, value)`, `getRecentChats(id, count)`, `getChatLength(id)`, `setChat(id, index, value)`, `setChatRole(id, index, role)`, `addChat(id, role, value)`, `insertChat(id, index, role, value)`, `removeChat(id, index)`, `cutChat(id, start, end)`, `getChatRole(id, index)`, `getChatData(id, index)`.

Variables: `getChatVar(id, key)` and `setChatVar(id, key, value)` hold text; `setChatVarChanged(id, key, value)` is the variant of `setChatVar`. `getGlobalVar(id, key)` reads a global variable. `getState(id, name)` and `setState(id, name, value)` store a JSON-encodable value in a chat variable; `setStateChanged(id, name, value)` is the variant of `setState`.

Character and persona (each takes `id` first, setters then the value): `getName`, `setName`, `getDescription`, `setDescription`, `getCharacterFirstMessage`, `setCharacterFirstMessage`, `getPersonaName`, `getPersonaDescription`, `getAuthorsNote`, `getCharacterLastMessage`, `getUserLastMessage`, `getBackgroundEmbedding`, `setBackgroundEmbedding`, `getCharacterImage`, `getPersonaImage`.

Other: `alertNormal(id, text)`, `alertError(id, text)`, `alertInput(id, text, defaultValue)` (the default is optional), `alertSelect(id, list)`, `alertConfirm(id, text)`, `stopChat(id)`, `getTokens(id, text)`, `hash(id, text)`, `cbs(text)`, `log(value)`, `sleep(id, ms)`, `reloadDisplay(id)`, `reloadChat(id, index)`, `getLoreBooks(id, search)`, `upsertLocalLoreBook(id, name, content, options)`, `async(callback)`.

## Suggesting Lua changes

Read the code with iris-read-triggers, then send the complete new code as `lua` to iris-propose-script-edit (see the triggers-and-scripts skill). The card shows the changed lines and the user confirms before it is applied. Code over 100000 characters cannot be suggested.

## Needs Low Level Access

These work only when the owner has "Low Level Access" on: `similarity`, `request`, `generateImage`, `LLM`, `simpleLLM`, `axLLM` and `loadLoreBooks`. Without it the call is refused. Scripts that run for the `listenEdit` events never have Low Level Access, and in `editDisplay` the functions that check the id accept only `setChatVar` and `setChatVarChanged` among the variable writes (other writes are refused).
