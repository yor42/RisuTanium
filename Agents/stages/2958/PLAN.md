# Plan: Back closes the open layer (#2945, #2958), r3, 2026-12-26 (Gate 1: r1 [REJECT] F1 to F5, r2 [REJECT] F6 and F7)

Size: Tier 1 (contained UI logic; no saved data, no platform configuration, no critical contract). It still gets one independent plan review, because a mistake here could trap a user on the page.

## Measured first (one Note 9, plain page, Back key; raw: `spike-samsung.json`, `spike-chrome.json`)

| Approach | Samsung Internet 29 (Chromium 136) | Chrome 156 |
|---|---|---|
| One history entry, pushed again inside `popstate` | 2nd Back leaves with 2 layers open | the same |
| Several entries pushed while the user touches the page | each Back gives one `popstate`, then Back leaves | the same |
| `CloseWatcher` | Back leaves at once, no `close` | works |
| `history.back()` on the first entry of the tab | does nothing; one more Back is needed | the same |

So one entry is not enough, entries must be added at a touch, and spare entries must be taken away as soon as nothing is open.

## A. The page's Back in a phone browser (#2958)

`src/ts/backHandlers.ts`
- `dispatchLayers(): boolean` is split out of `dispatchBack`: the covering dialog, then the handlers, newest first. `dispatchBack` = `dispatchLayers() || unhandledPress()`, so the Android contract does not change. The browser never uses the quit guard or its toast.
- A registration also carries `isOpen`. `backCloseHandler` attaches its own. A plain handler counts as open while it is registered, unless it passes one (the sidebar's gesture handler passes `sideBarStore`).
- `openLayerCount(): number`: the covering dialog counts as 1, plus every open registration. A probe that throws counts as closed.

`src/ts/browserBack.ts` (new), installed from `main.ts` only when `isNodeServer && !isTauri && (isMobile || isIOS())` and not on the runner page. Desktop browsers and the Tauri apps never load any behaviour from it.
- **Marks.** At install the current entry is marked `{ ...history.state, risuBack: existing mark or 0 }`; pushed entries carry their depth. The URL never changes. `replaceState(null, ...)` in `characterCards.ts` and `drive/restoreReload.ts` becomes `replaceState(history.state, ...)`, so a reload keeps the mark (F5).
- **Touch.** Trusted `click`, `pointerup`, `touchend` and `keydown` other than Escape, on `window` in the capture phase, set `touched` (F2: the sidebar swipe gives no click, and the menu button stops propagation). Only a Back or Forward of the user clears it, never the module's own move (F7).
- **One move at a time (F1).** `moving` is set by the module's own `history.go` and cleared by its `popstate`, or after 1 s if none comes.
- **One check, one rule.** `check()`: while `moving`, nothing. If a layer is open: when `touched`, push up to `openLayerCount() + 2` (the spare 2 cover layers that take several presses). If nothing is open and depth > 0: one `history.go(-depth)`. It runs in the next task after a touch, at the end of every `popstate` (the module's own included), and every 400 ms while the page is visible, for layers that open or finish closing later (the sidebar's closing animation, lazy chunks, a dialog of a finished job).
- **Why the clearing move is safe on the timer.** It starts only when nothing is open and no other move of the module runs. If the user's own Back lands in the same moment, the page is left, which is what Back does with nothing open. A layer that opens during the move gets its entries right after it.
- **`popstate`.** The module's own move: take the depth. A lower mark is Back: `dispatchLayers()` once. A higher mark is Forward: reopen nothing. No mark (an in-page `#` link adds an entry on top): mark it depth + 1, close nothing, so the next Back is read as Back. Then `check()`; so after Back closed the last layer, one more Back leaves (F6). If nothing took the press although a layer counts as open, clear the entries and add none until the next touch.
- **Never a trap.** Entries are added only after a touch, so without a touch at most count + 2 presses remain. A dialog that cannot be cancelled takes its presses and then lets the user leave.

Behaviour to settle, answered:
- Reload: depth is read back from `history.state`; with nothing open it is cleared by the first check.
- Two tabs: each tab has its own history and its own state. A duplicated tab copies both.
- Forward: reopens nothing.
- Long press on Back: the browser lists the entries under the page's title. Choosing one closes one layer; the entry before the page leaves it.
- iOS edge swipe: gives the same `popstate`. Not measured, no iPhone here; a known limitation.
- A chat that opened by itself after a load, before any touch: Back leaves the page as today.
- The existing "Leave site?" question on leaving is unchanged; entries on the same page do not raise it.

## B. Layers of the classic chat screen that ignore Back (#2945)

Each registers only while it is open, so the newest open one closes first. **While the sidebar covers the chat** (`DynamicGUI && sideBarStore`) every layer that lies under it declines, so Back closes the sidebar first (F3; shared helper, also used by PlainChatView and by the editor handler in ShellMessage.svelte, which has the same defect).

| Layer | File | Back does |
|---|---|---|
| Composer menu | DefaultChatScreen.svelte | `openMenu = false` |
| Sticker row | DefaultChatScreen.svelte | `toggleStickers = false` |
| Chat list, module list windows | ChatScreen.svelte | their own `close` |
| Partial edit: editor, delete question, "no match" notice, match picker (F4) | PartialEditController.svelte | what Escape or their Cancel does |
| Slash command list (both screens) | SlashSuggest.svelte | what Escape does; a plain handler with its own `isOpen`, because the blur in `backCloseHandler` already empties the list |
| Message and translation editor | Chat.svelte | as ShellMessage.svelte (MC-16700) |
| Chat list of the plain-text view | PlainChatView.svelte | closes the list, then the view |

The "..." popup of a message already has a handler. Left out: #2995. Showing the character's sidebar with no character selected changes both chat screens; only the plain view's own list is handled here.

## Tests
- `browserBack.test.ts` (faked history: `go` is asynchronous and counts from the pending target; forward entries; the skip rule): each rule above; a check during a pending move neither pushes nor moves; a layer that opens during a move; close the last layer by Back, then exactly one Back leaves, also when the close is animated; swipe without click; click with stopped propagation; reload; `#` link; a loop of Back presses without touch always leaves; not installed on desktop, in Tauri or on the runner page.
- A seeded random run in `browserBack.test.ts` mixes touches, openings and closings (at once, later, animated), Back, Forward, own checks and slow moves, and holds after every settled step: nothing open means exactly one Back leaves; a layer opened by a touch means Back closes the topmost one and stays; without touches a bounded number of Backs always leaves.
- `backHandlers.test.ts`: the count, a throwing probe, the unchanged `dispatchBack`.
- Component tests: each layer in B closes and keeps the chat, the next Back leaves; each fails without its handler. Sidebar open over an open editor and over the sticker row: the sidebar closes first. Mutants: remove each registration; push inside `popstate`; no trim; no touch condition.
- Real browser: a production build behind the Node server, synthetic data, phone emulation over CDP: menu, sidebar, dialog, Settings, chat to Home, leave; reload; Forward; desktop user agent adds no entry.
- Phone (the skip rule shows only there): sidebar opened by swipe, then Back; close all by the X, then open one layer by one tap, then Back (a push after the module's own move, not measured yet); the same path in the phone's browser with the Back key, and one row in the Android app for #2945.
