---
name: lua-api
description: 'Lua trigger scripts: entry points, API functions, async and :await(), Low Level Access, return-value traps. Not for V1/V2 trigger effects (triggers-and-scripts) or CBS.'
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

`generateImage(id, prompt, negative, options)` takes an optional options table: `orientation` (`"landscape"` or `"portrait"`) and `name` for the stored image. It returns a `{{inlay::...}}` string, or a string starting `Error:` when it fails or an option is invalid.

## Async and await

- These return a promise, so call them as `f(...):await()` inside an async function: `alertInput`, `alertSelect`, `alertConfirm`, `getTokens`, `hash`, `sleep`, `similarity`, `request`, `generateImage`, `simpleLLM`.
- `LLM`, `axLLM`, `loadLoreBooks`, `getCharacterImage` and `getPersonaImage` already call `:await()` inside, so they too must run inside an async function.
- `async(f)` only wraps `f` in a coroutine and returns a function that gives a promise. Write a handler as `onButtonClick = async(function(id, data) ... end)`. Calling an async function from plain code does not wait for it.
- Everything else (chat, variable, character and lore functions) is synchronous.

## Traps

- `getChatVar` and `getGlobalVar` of an unset name return the text `"null"`, not nil, so `getChatVar(id, "k") or "x"` never gives `"x"`. Compare with `"null"`. For `getChatVar`, a default variable of the character or preset counts as set.
- `getState` of an unset name returns nil.
- `setChatVarChanged` and `setStateChanged` return true when the stored value changed, and nil when it was the same.
- `alertSelect` returns the chosen position as text, counted from 0 (`"0"` for the first item).
- `loadLoreBooks(id)` takes only the id.
- `request` has a fixed window: 6 calls, then answers status 429 until 60 seconds after the window began. All scripts share it, and a call with a rejected URL still uses one.
- One Lua engine exists for each distinct script text in each mode. `onStart`, `onInput`, `onOutput`, `onButtonClick`, `onFormSubmit` and each manual trigger name (it calls the Lua function of that name) are separate modes, so a global set in `onStart` is not visible in a button handler. Keep state in chat variables.
- Only the result of `onStart` matters: `return false` there stops sending. The results of `onInput` and `onOutput` are ignored. `stopChat(id)` has the same limit.

## Suggesting Lua changes

Read the code with iris-read-triggers, then send the complete new code as `lua` to iris-propose-script-edit (see the triggers-and-scripts skill). The card shows the changed lines and the user confirms before it is applied. Code over 100000 characters cannot be suggested.

## Needs Low Level Access

These work only when the owner has "Low Level Access" on: `similarity`, `request`, `generateImage`, `LLM`, `simpleLLM`, `axLLM` and `loadLoreBooks`. Without it `LLM`, `axLLM` and `loadLoreBooks` raise a Lua error, while `simpleLLM`, `request`, `similarity` and `generateImage` return nil. Scripts that run for the `listenEdit` events never have Low Level Access, and in `editDisplay` the functions that check the id accept only `setChatVar` and `setChatVarChanged` among the variable writes (other writes are refused).
