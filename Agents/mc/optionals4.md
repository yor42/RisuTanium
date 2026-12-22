### MC-14925 — Plugin load-order drag exists only in Arrange mode

Kind: product ruling. Ticket #2634 (2026-12-22): the drag grip on a plugin row appears only while the Plugins page is in Arrange mode, next to the existing up/down arrows. Normal mode has no grip, so page scrolling and the row toggle are never hijacked. The legacy PluginSettings.svelte page is left alone.

### MC-14926 — Classic chat media drop targets the composer row only

Kind: product ruling. Ticket #2634 (2026-12-22): files dropped on the classic chat composer row (`data-classic-composer`) attach like the shell composer, through shared code. The file strip and translate box are not drop targets. A locked composer swallows the drop.

### MC-14927 — Classic chat paste stays images-only in #2634

Kind: scope cut. Ticket #2634 (2026-12-22): widening the classic paste handler to every picker-supported type is deferred; the part left out is non-image paste. Follow-up: Classic chat paste: accept all picker file types (#2684). Also deferred: any mention of dragging in the plugin order note copy, and SKILL.md edits for the Lua API.

### MC-14928 — Lua getCharacterFirstMessage returns an empty string for a bad index

Kind: product ruling. Ticket #2634 (2026-12-22): `getCharacterFirstMessage(id, index)` returns the default first message for an absent index or -1, the alternate greeting for an integer index in range, and an empty string for anything else, matching upstream.

### MC-14929 — HypaV3 header wraps its controls on narrow screens

Kind: product ruling. Ticket #2634 (2026-12-22): the narrow-screen close button fix is a class-only wrap of the header and controls so the close button always stays inside the modal. The upstream overflow menu is not adopted, and the DOM vocabulary theme packs depend on stays unchanged.
