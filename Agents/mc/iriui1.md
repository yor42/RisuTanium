# UI-1 (#2647) maintainer rulings

Block MC-15480..15489. Sizing evidence: the Utility screen mounts only while no character is selected (`utilityGate.ts` `utilityScreenMounts`, `utilityGate.test.ts`), so it cannot host a side chat over an open character as DESIGN section 14 assumed.

## MC-15480 (2026-12-23) The side chat is hosted in a new overlay over the open chat
Kind: product ruling
Maintainer answer via AskUserQuestion ("New overlay", recommended). The side chat opens in a new layer over the open chat, like the Quick Chat compact view, with the character staying selected, so a card for the open character applies without the Open chip. The VN theme of the side chat lives in this overlay and replaces the old Iris novel view. Not chosen: the Utility screen (deselects the character), relaxing the Utility mount gate.

## MC-15481 (2026-12-23) The chat's floating button opens the side chat; Home opens the general one
Kind: product ruling
Maintainer answer via AskUserQuestion ("Re-point chat button", recommended). The floating button in a chat opens the side chat of the open character or group with the side-chat assistant. E8 (#2376) keeps this button re-pointed instead of deleting it (amends DESIGN section 13's deletion list for the ChatShell handle). The general side chat gets an entry on Home. Not chosen: a plus-sheet item, or both.

## MC-15482 (2026-12-23) Home's recent Hybrid rows hide side chats; History lists them with a marker
Kind: product ruling
Maintainer answer via AskUserQuestion (recommended). Home's recent Hybrid rows skip side chats. History lists them with a side-chat marker and the earlier and removed markers; opening one from History opens the side chat. Settles E2b's U1.

## MC-15483 (2026-12-23) A deleted group's side chat is marked as from a removed group chat
Kind: product ruling
Maintainer answer via AskUserQuestion ("Yes, in this ticket", recommended). A `{k:'group'}` side chat whose group has no holder shows a removed marker, as a character's does. Settles E2b's U3.

## MC-15484 (2026-12-23) UI-1 ships the side-chat layer and the VN theme in one PR
Kind: product ruling
Maintainer answer via AskUserQuestion ("One PR, A then B", recommended). Stage A (layer, entries, markers, History and Home, picker, settings row) and stage B (VN novel theme) ship together in #2647's PR, as two serial coder passes.

## MC-15485 (2026-12-23) The side chat's reading chip has a clear button
Kind: product ruling
Maintainer answer via AskUserQuestion ("Chip with a clear button"; the recommended read-only chip was not chosen). A character side chat shows which character the assistant reads, and the chip offers a clear button that drops that target for the side chat's runs. This changes the side-chat send target (`recordTargetOf`, E2b), a critical contract: Gate 2 goes to opus-reviewer. Not chosen: a read-only chip, no chip.
Amended 2026-12-23 (maintainer answers via AskUserQuestion to plan r2 Q7 and Q8, both recommended): the clear lasts while that conversation stays open (it survives closing and reopening the layer and a re-tap of the chat button; it ends with any other open, a fresh side chat, New, an entry, or restart; nothing is saved), and a cleared chip shows "Not reading X" with a "Read X again" button, both disabled while a reply runs. Not chosen: a per-side-chat memory until restart; no in-place way back.

## MC-15486 (2026-12-23) The emotion opt-in for the VN theme is built in #2385, not UI-1
Kind: scope cut
Maintainer answer via AskUserQuestion ("Not in this ticket", recommended). UI-1 ships the default "none" (MC-14716): the VN theme shows status images and makes no extra model call. Deferred part: the opt-in character emotion method, its setting and the emotion hook at the side chat's settle point; follow-up #2385.

## MC-15487 (2026-12-23) The Utility screen does not continue a side chat
Kind: product ruling
Maintainer answer via AskUserQuestion (recommended). While the open conversation is a side chat, the Utility screen shows "This side chat continues in its own view." and an "Open side chat" button in place of the composer, Send, Continue, Remind and Schedule; New stays. No schedule or reminder attaches to a side chat.

## MC-15488 (2026-12-23) The side chat's novel or chat view is kept in memory only
Kind: product ruling
Maintainer answer via AskUserQuestion (recommended). The view choice lasts while the app runs and defaults to the chat view, like the old Iris view toggle; no persisted setting.

## MC-15489 (2026-12-23) Closing the side-chat layer only hides it
Kind: product ruling
Maintainer answer via AskUserQuestion (recommended). Close, Back and Escape hide the layer; the side chat stays the open conversation and a running reply continues. The conversation that was open before is reopened from History or Home, not automatically.