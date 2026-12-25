# Plan: Back closes the open layer (#2945, #2958), r1, 2026-12-26

Size: Tier 1 (contained UI logic; no saved data, no platform configuration, no critical contract). It still gets one independent plan review, because a mistake here could trap a user on the page.

## Measured first (Note 9, Samsung Internet 29, Chromium 136, plain page; raw: `spike-samsung.json`)

| Approach | Result of Back presses with no touch between them |
|---|---|
| One history entry, pushed again inside `popstate` | The 2nd Back leaves the page although 2 layers are open |
| Several entries pushed while the user touches the page | Each Back gives one `popstate`; after the last entry Back leaves |
| `CloseWatcher` | Back leaves at once, no `close` event |
| `history.back()` on the first entry of the tab | Does nothing; the user needs one more Back |

So one entry is not enough, entries must be added at a touch, and spare entries must be taken away as soon as nothing is open.

## A. The page's Back in a phone browser (#2958)

`src/ts/backHandlers.ts`
- `dispatchLayers(): boolean` is split out of `dispatchBack`: the covering dialog, then the handlers, newest first. `dispatchBack` = `dispatchLayers() || unhandledPress()`, so the Android contract does not change. The browser never uses the quit guard or its toast.
- A registration also carries `isOpen`. `backCloseHandler` attaches its own. A plain handler counts as open while it is registered, unless it passes one (the sidebar's gesture handler passes `sideBarStore`).
- `openLayerCount(): number`: the covering dialog counts as 1, plus every open registration. A probe that throws counts as closed.

`src/ts/browserBack.ts` (new), installed from `main.ts` only when `isNodeServer && !isTauri && (isMobile || isIOS())` and not on the runner page. Desktop browsers and the Tauri apps never load any behaviour from it.
- Each pushed entry holds `{ risuBack: depth }`; the entry under them is marked 0. The URL never changes. Other fields of an existing state object are kept.
- **Top up:** when a layer is open and the user touched the page since the last history move, push entries up to `openLayerCount() + 2`. The spare 2 cover layers that take several presses (Settings: search, page, index).
- **Trim:** when nothing is open and depth > 0, `history.go(-depth)`. Its own `popstate` closes nothing.
- When: after every trusted `click` and `keyup` (next task), and every 400 ms while the page is visible, because layers also open and close without input (lazy chunks, dialogs of a finished job, the X button).
- **`popstate`:** a lower depth is Back: `dispatchLayers()` once. If nothing took the press, trim at once and add no entries until the next touch. A higher depth is Forward: nothing opens again, the entries stay or are trimmed. A state without the mark (an in-page `#` link) becomes the new base 0.
- **Never a trap:** entries are only added after a touch, so without a touch at most count + 2 presses remain before the page is left. A dialog that cannot be cancelled takes its presses and then lets the user leave.

Behaviour to settle, answered:
- Reload: depth is read back from `history.state`; with nothing open it is trimmed.
- Two tabs: each tab has its own history and its own state. A duplicated tab copies both.
- Forward: reopens nothing.
- Long press on Back: the browser lists the entries under the page's title. Choosing one closes one layer; the entry before the page leaves it.
- iOS edge swipe: gives the same `popstate`. Not measured, no iPhone here; a known limitation.
- A chat that opened by itself after a load, before any touch: Back leaves the page as today.
- The existing "Leave site?" question on leaving is unchanged; entries on the same page do not raise it.

## B. Layers of the classic chat screen that ignore Back (#2945)

Each registers `backCloseHandler` only while it is open, so the newest open one closes first.

| Layer | File | Back does |
|---|---|---|
| Composer menu | DefaultChatScreen.svelte | `openMenu = false` |
| Sticker row | DefaultChatScreen.svelte | `toggleStickers = false` |
| Chat list, module list windows | ChatScreen.svelte | their own `close` |
| Partial edit: editor, delete question, "no match" notice | PartialEditController.svelte | what Escape or their Cancel does |
| Slash command list (both screens) | SlashSuggest.svelte | what Escape does |
| Message and translation editor | Chat.svelte | as ShellMessage.svelte (MC-16700) |
| Chat list of the plain-text view | PlainChatView.svelte | closes the list, then the view |

The "..." popup of a message already has a handler. Left out: #2995. Showing the character's sidebar with no character selected changes both chat screens; only the plain view's own list is handled here.

## Tests
- `browserBack.test.ts` (happy-dom, faked history that models depth, forward entries and the skip rule): each rule above; a loop of Back presses without touch always leaves; not installed on desktop, in Tauri or on the runner page.
- `backHandlers.test.ts`: the count, a throwing probe, the unchanged `dispatchBack`.
- Component tests: each layer in B closes and keeps the chat, the next Back leaves; each fails without its handler. Mutants: remove each registration; push inside `popstate`; no trim; no touch condition.
- Real browser: a production build behind the Node server, synthetic data, phone emulation over CDP: menu, sidebar, dialog, Settings, chat to Home, leave; reload; Forward; desktop user agent adds no entry.
- Phone: the same path in the phone's browser with the Back key, and one row in the Android app for #2945.
