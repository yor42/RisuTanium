# #2901 sizing: the restart loop after a chat that runs the page out of memory

Base: `origin/main` at `5f6bf3021`. Tier 2: it changes when a stored device-local value is written and what the boot's last step does.

## Cause (proven)

- `src/ts/lastCharacterRestore.ts:armRecorder` writes the selected character's id to `localStorage['risutanium.character.last']` as soon as `selectedCharID` changes, before the chat has rendered.
- The row's display parse (`Chat.svelte:displaya`, `ShellMessage.svelte` pre-effect, then `ChatBody.svelte`) runs on the page's main thread. With the legacy parser and the T6/T7 cards it never ends; the last painted frame (home) stays on screen until V8 runs out of memory.
- `RendererLoss.kt` relaunches the app. The boot's last step (`launchTarget.ts:startLaunchNavigation`, then `startLastCharacterRestore`) reads the id and opens the same chat with no tap.
- The crash-loop guard (`decideRendererLoss`, 3 losses in 60 s) does not trip: the deaths are 40 to 85 s apart. When it does trip it only turns the theme pack off (MC-3640); it does not touch the restore. A force-stop keeps the id.

Experiment on a Note 9 (`29f3cde9193f7ece`), debug APK of `2dcd07c06` (SHA-256 `27FE5715...`), synthetic `big-legacy.bin`, no input during any watch:

| Row | Key | Deaths |
|---|---|---|
| A0 | absent | 0 in 120 s |
| A1 | T6 Plain, a card never tapped since the import | 4 in 200 s, V8 OOM each, 44.8 to 48.5 s of life each |
| B1 | removed 284 ms into a launch of that loop | 0 in 120 s; the menu opens |
| B2 | put back | 2 in 100 s |
| B2 end | removed again | 0 in 60 s |
| A2 | T5 Latin, heavy but survives | 0 in 90 s; the chat opened by itself |

Durability of a `localStorage` write against a force-stop: lost 2 of 2 when killed about 0.3 to 0.4 s later, kept 8 of 8 from about 2.3 s. Nothing between was measured. One phone, one WebView.

Hypotheses ruled out for these cards: home preview or recent-chat parsing, preloading, memory held by a surviving process (A0 and B1 run the same data on home without a death).

## Wanted

W1. After a page death while a chat was opening, the next start is a usable home. W2. Saved data is never altered or dropped. W3. A chat that opened normally is still reopened at launch (MC-1310). W4. A frozen open ended by a force-stop is covered too, not only a renderer loss.

## Mechanism to weigh (non-normative)

The memory names only a character whose chat has finished opening: the recorder holds its write until the open settles, and the launch restore forgets the id before it picks and lets the recorder write it again on settle. No new key, no format change, no native change. Works on every platform.

Points the plan must decide with source evidence:
- What "finished opening" is. `rowBodySettle.ts:noteRowBodyRendered` is called by every `ChatBody` once markup is in the document, on both chat screens. A plain timer is not enough: a parse that starts after the timer would record the id, die, and loop for ever. Consider several rows, a chat with no rows, modules still loading (`selectedModulesPending`), the lazily loaded shell chunk, translation, a group, streaming, and a render that fails.
- What the memory holds while an open is unsettled after a tap: nothing, or the previous character.
- Leaving the app before the open settles (hide, quit), and selecting home or another character before it settles.
- A death within the write's durability window (under about 2.3 s after the forget).
- The notification target and startup resume (MC-13122) keep their precedence.
- What an older or newer build sees in the key.

## Boundaries

- Do not edit `src/lib/ChatScreens/ChatBody.svelte` or its tests (#2897), `expandChatVariables` in `src/ts/process/index.svelte.ts` (#2900), the sync folder (#2585) or Studio onboarding (#2850).
- No size limit for the legacy first display parse: MC-16111 (product ruling) keeps it at any size, and this cause does not need one.
- Tapping such a card again still ends in a page death; only the loop is in scope.

## Governing decisions

- MC-1310 (recorded before 2026-12-20, read as written): the last character reopens "Straight into its chat"; left on Home means Home; per device, no setting, no database or `.bin` field; an archived one is restored like a tap; deleted, trashed or hidden lands silently on Home.
- MC-1161, MC-1288: after a renderer loss the app relaunches silently, no notice; the guard is 3 losses in 60 s.
- MC-3640: after a crash loop the next start runs without the theme pack.
- MC-13122: notification target, then startup resume, then last-character restore.
- MC-16111 (product ruling): see Boundaries.
