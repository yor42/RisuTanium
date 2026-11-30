# MC block 6140-6149 (#1089 closeout, 2026-12-01)

## MC-6140 (2026-12-01, maintainer, AskUserQuestion via lane A; product)
Files left in `assets/` after a force-stop or kill in the middle of the native store2 import copy are accepted as wasted space (option 0 of `Agents/Findings-2026-12-01-1089-orphan-files.md`): no marker, notice, earlier sweep, pre-import cleanup, journal or quarantine directory. The existing Clean Up Unused Files button and the 24 h automatic pass remove them. Documented in `docs/wiki/Settings-Backup-and-Files.md` and the device checklist. Not chosen: options 1 to 5 of the findings (boot notice with persisted marker, earlier sweep, pre-import cleanup, Rust journal, quarantine directory). Closes #1089.
