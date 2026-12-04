### MC-7560 — #199 stage 2 device look: file picking by the maintainer's hand, 2026-12-04

- Tag: maintainer ruling in this session (AskUserQuestion). Date: 2026-12-04. Related: `#199`, `Agents/Findings-2026-12-04-phone-199-look.md`.

**What was decided.** The guard's `file-chooser` verb could not read `/sdcard/Download` files on phone 2 (NotReadableError; the app's external files folder is absent). The maintainer chose "You tap the picker" over stopping or probing another route: the maintainer tapped the native Android picker by hand, four times, while a runner polled over CDP. Runners never operated the picker.

### MC-7561 — #199 stage 2 device look: rows V1-V5 recorded, defects not fixed, 2026-12-04

- Tag: session application (no product choice). Date: 2026-12-04. Related: `#199`, `MC-7353`, `MC-7355`.

**What was applied.** Per the task, nothing was fixed. Rows V1 to V5 were recorded in the findings file; nine observations (short Undo window, Undo toast persisting, sheet opening scrolled to the end, unpinned Cancel/Update, 16 px checkboxes and others) are for the maintainer to rule on; none was turned into a ticket here.
