# MC block 6250-6259 (#1122 ticket session, 2026-12-01)

## MC-6250 (2026-12-01, maintainer ruling via AskUserQuestion; pinned Cancel/Save footer)
With the keyboard up the effect sheet keeps Cancel and Save in a footer row outside the scrolling part, so they stay reachable whichever field has focus. The DQ-R13 numbers (window 445 px, panel 85dvh = 378 px, top at 67) put the footer at about 385-445 px, and Quick search chat's Value (196-240), Depth (250-294) and Output variable (about 304-348) all sit above it at scroll 0. The sheet's max height is unchanged. UI copy unchanged.

## MC-6251 (2026-12-01, session; scroll container and reveal)
The title and fields scroll inside `studio-scripts-effect-sheet-body`; the panel itself no longer scrolls. `revealDelta` therefore drops the actions-row argument (the row is outside the scrolling part and never competes for room), and `watchFieldReveal` watches the body. Two new part names, `studio-scripts-effect-sheet-body` and `studio-scripts-effect-sheet-actions`.
