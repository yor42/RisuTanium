### MC-16570 — The character grid is one Tab stop, with arrow keys inside, 2026-12-25

Kind: product ruling

**Maintainer ruling** (AskUserQuestion, 2026-12-25, #2959; offered "One stop, arrows inside (Recommended)", "Keep every tile, add arrows"): one stop, arrows inside. Tab enters the grid at the tile the person was last on, or the first one, and the next Tab leaves it. A tile's own extra buttons (open or close a folder in edit mode, stop a reply) stay reachable by Tab from that tile. It holds for the Home library and the full-screen library. This replaces MC-266 item 14 ("Tab only for now") and matches the sidebar rail and the branch tree (MC-3229).

Stated to the maintainer with the question: Tab no longer walks from tile to tile.

### MC-16571 — The parking of arrow-key focus (S4-6) has ended, 2026-12-25

Kind: product ruling

**Session reading.** MC-345 item 3 and MC-504 item 1 parked S4-6 until the UI overhaul, because the overhaul would redo the list. The overhaul's library work (UI-S4, #268) is closed as delivered, the Home library it brought uses the same grid component, and the maintainer had #2959 filed on 2026-12-25. List windowing, the other half of that parking, is already built.

### MC-16572 — Which keys move focus in the grid, 2026-12-25

Kind: product ruling

**Session decision under MC-16570.** Left and Right follow the reading order and go on into the next row. Up and Down go to the nearest tile of the row above or below; rows are centred, so an incomplete row is matched by position on screen, not by index. Home and End go to the first and last tile, PageUp and PageDown go one view of rows. At the ends focus stays, it does not wrap. The keys work in every sort, in a search and in edit mode; Alt with an arrow still reorders in edit mode. The list keeps its list roles and is not an ARIA grid. Right-to-left layout is not handled, because the app has no right-to-left language. The maintainer may redirect any of this.
