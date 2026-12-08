# MC entries, ticket #1611 (tablet layout polish B), block 9650..9659

MC-9650 (2026-12-08, maintainer rulings relayed by lane A): T5 Trash leaves the Simple/Grid/List segment and becomes a separate button beside it, with its count; T9 the Settings > Language selects get a capped width (not the welcome wizard); T2 Settings landscape keeps the centred 992 px block, unchanged.

MC-9651 (session): Trash entry is `.library-trash-entry` (button plus the trashed-character count) outside `[data-part="library-views"]`; the segment holds the three view modes; Trash keeps `aria-pressed` and the same tab index. No new `data-part` names (themePack part registry untouched). The row's existing per-view count is unchanged.

MC-9652 (session): T1 empty Home: with no stage (no stories, no library) the side block is the only column, so MainMenu drops the two-up grid and lays the Realm panel and Community list two across from 768 px, as the 768-1000 range already did, instead of leaving a blank first track at 1000+.

MC-9653 (session): T4 Studio detail body is `mx-auto w-full max-w-3xl`; the full-screen long-text focus is a fixed overlay and is unaffected.

MC-9654 (session): X3 page titles reuse existing strings (`settingsShellViewSlashCommands`, `hotkey`), so no new locale key. T9 wrapper is `max-w-md`.

MC-9655 (session): X4 judged from the screenshot and the live row: see the PR body; no source change unless the live row shows both controls operable.
