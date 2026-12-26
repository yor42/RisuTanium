# #2437 stage handoff, 2026-12-26

## State
- Dropped by the maintainer before any design or code (MC-16950). One documentation PR on branch `claude/tabwifi` closes #2437. There is no further stage.

## Decisions
- MC-16950 in `Agents/mc/tabwifi.md`. 16951 to 16959 are unused.

## What sizing found
- The Note 9 window (`wifi-window` in `Agents/Tools/device-guard/adbg.mjs`, record functions in `.claude/scripts/workflow-control.mjs`) switches Wi-Fi on for a phone that is normally off. The tablet would need the reverse: off for a while, then back on.
- The guard restores a window only when a guard command runs. With the PC or the cable gone, nothing on the tablet would switch Wi-Fi back on.
- Open issues, the owed device rows (#2555, #2305) and the stage plans were searched for a tablet check that needs Wi-Fi switched. None was found. DV-16 on Android 16 needs a validated network, not a switch.

## Changed files
- `CLAUDE.md` rule 2 (lane A's wording for MC-16441), `docs/workflow/live-checks.md`, `Agents/Tools/device-guard/README.md`, `Agents/mc/tabwifi.md`, this file. No code.

## Tests
- Markdown only, so no local runs. CI runs in full because the guard README is under `Agents/Tools`. No device was used and no lease was taken.

## Leftovers
- DV-16 on Android 16 stays owed in #2305 and #2555. It needs the maintainer's yes (MC-2776), normal Wi-Fi and a mock server reached through `reverse`. Not tested: whether the tablet's restricted scope is enough to set it up.
