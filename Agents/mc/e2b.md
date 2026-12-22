# E2b (#2642) maintainer decisions

MC block 15370..15379.

## MC-15370 (2026-12-22) Side chat assistant setting row is built in UI-1
Kind: scope cut
E2b ships the `sideChatAssistantId` root pointer, its setter and the setting's en.ts label and hint, but no settings row. The row is rendered by UI-1 (#2647), next to the side-chat screen. Deferred part: the settings row; follow-up #2647.

## MC-15371 (2026-12-22) Hybrid and Quick Chat entries never continue an open side chat
Kind: product ruling
When a saved side chat is open and idle, a Hybrid entry or the Quick Chat shortcut leaves it and starts or reopens its own conversation; a side chat is continued only from its own screen. An unsaved side-chat draft is likewise never inherited by those entries (Gate 1 r1 F1).

## MC-15372 (2026-12-23) Side chats feed assistant memory like any conversation
Kind: product ruling
A side chat feeds its assistant's memory sources and the last-selection restore exactly as any other conversation bound to that assistant does. E2b keeps this behaviour unchanged.
