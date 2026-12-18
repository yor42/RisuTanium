# MC entries from s2tray (N3-S2: desktop tray settings and tray navigation, #2294)

Block MC-13440..MC-13449 (lane A). Design: `Agents/stages/tray2259/DESIGN.md`; rulings it builds on: `Agents/mc/tray2259.md` (MC-13300..13308). Lane A folds these into Maintainer-Context. No new maintainer question was asked in this session; the entries record the orchestrator's readings and deltas for the maintainer to correct.

### MC-13440 - "Each home" in the tray menu is each Home mode, offered as Home offers it, 2026-12-18

- Tag: **records reading** (confirms the reading MC-13306 left open). Related: MC-13306, #2294.

The menu lists Settings, then Home. One offered mode is a single Home item; several are a Home submenu with the mode names (Roleplay, Hybrid, Utility). The offered set is the modes Home shows (`shownModes`) that can run now (`availableHomeModes`); Roleplay stays when nothing else qualifies. The set is pushed again whenever it changes. Quit is last, Open first on Linux only.

### MC-13441 - The Window and tray section sits on the Shortcuts page beside Quick Chat, 7 keys, 2026-12-18

- Tag: **orchestrator delta**. Related: MC-13307, #2294.

Desktop-only section "Window and tray" on the Shortcuts page, mounted under the same `isTauriDesktop` gate as the Quick Chat section (precedent: c1). It holds the close-to-tray checkbox, a "This device only." line, the MC-13307 note (shown only while the choice is on and no tray exists) and a failure line. Seven new keys in eight locales, not eight: the Settings, Home and mode names reuse existing keys.

### MC-13442 - A tray item navigates only when the page can take it, 2026-12-18

- Tag: **orchestrator delta**. Related: MC-13306, #2294.

A click reveals the window first, then navigates. Alerts, Studio, the Custom GUI menu, the Hypa modal, the Quick Chat compact layer and an unfinished first setup only reveal; navigation never dismisses them. Navigation items exist only for a document that reported ready and supplied the menu; a page load removes them (Quit stays localized). Home also closes Settings, the Utility screen and the character grid and leaves the open character, through the same writes as the sidebar's Home button.
