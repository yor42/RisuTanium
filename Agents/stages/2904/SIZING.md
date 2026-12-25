# #2904 sizing: a safe way to open a chat that runs the page out of memory

Base: `origin/main` at `3973843db` (sized at `0b0527e72`; the merge between them changes no chat open path). Tier 2: the chat open path, and a new device-local value read and written around it.

## Trigger and cause

Proven in #2901 (`Agents/stages/2901/SIZING.md`): the legacy CBS parser's display parse of some cards never ends and blocks the page's main thread until V8 runs out of memory, 40 to 85 s later. After #2901 the next start shows Home. Tapping the chat runs the same parse again.

## What the next start can know (read in source)

- Nothing today. `localStorage['risutanium.character.last']` is absent, as it is after an ordinary exit from Home.
- `lastCharacterRestore.ts:armRecorder` already knows, per character, when an open starts and when it has finished (`chatOpened()`). It does not follow a switch to another chat of the same character.
- The native `RendererLoss.kt` counts losses in app-private preferences, and `ExitRecorder` writes a diagnostic loss row. In the search done here neither is exposed to the page. Neither names a chat, and neither exists on desktop or the server page.
- So the available signal is a mark written by the page when a chat starts opening and cleared when it has opened or the user leaves it on a page that still responds. A mark that survives means that the page ended while that chat was opening: a page death, a force-stop, a kill or a power loss. It cannot tell these apart, and MC-16480 accepts that.
- A page that is blocked runs no leave handler, so pressing the Home key on a frozen page keeps the mark. A page that responds can clear it.
- Durability: #2901 measured a `localStorage` write as lost when the app was force-stopped 0.3 to 0.4 s later and kept from about 2.3 s. The deaths take 40 s or more.

## What parses while a chat opens (sites found, not proven complete)

- classic row: `Chat.svelte:displaya`; its body: `ChatBody.svelte` through `ParseMarkdown`
- shell row: the pre-effect in `ShellMessage.svelte`; its body: the same `ChatBody`
- `BackgroundDom.svelte`: its own `risuChatParser`, then `ParseMarkdown`
- translation inside `ChatBody`; suggestions (`Suggestion.svelte`)
- to be checked by the plan: triggers, Lua or plugin hooks and module effects that run on selection, title or variable panels, and home or list previews

## Settled product behaviour

MC-16480 to MC-16483 in `Agents/mc/safeopen.md`: the question on the next tap; read, copy, edit and delete but no send; asked until the chat has opened normally once; a menu item on both chat screens.

## Limits

- No size limit on the first parse (MC-16111).
- A safe open itself changes nothing in chats, characters, settings or backups.
- A normal chat opens exactly as before, with no measurable extra work.
- #2901 stays: the launch never reopens such a chat by itself. #2905's kept row height stays.
- `src/ts/android/launchTarget.ts` belongs to #2192 (running): not edited without telling lane A first.
- Users have 0.1.3 and 0.1.4. The plan states what those versions do with any new stored value.

## Points for the plan

1. Where the mark lives, its shape, and every way it is set, kept or cleared, for a character pick, a chat switch, an archived chat, a notification tap, the startup resume and the launch's own restore. The last three open a chat without a tap on it.
2. Where the question is asked, so that every tap route passes it and nothing parses before the answer.
3. How the plain view holds on both chat screens so that no parse site runs, the background included, and how it ends.
4. What the plain view does to sending, rerolls, swipes, the greeting, triggers, card buttons, plugins, and automatic work such as auto-translate or scheduled runs.
5. Whether an edit or a delete runs a parse or a trigger.
6. Whether the plain view counts as "opened" for the #2901 memory. It must not make the launch reopen the chat the normal way.
7. Whether one PR is still coherent with MC-16483 included, or a second stage is better.
