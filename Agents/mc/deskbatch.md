# MC entries, desktop batch (#1833, #1854, #1855), 2026-12-12 (block 11430..11439)

### MC-11430 — Desktop batch: audit before running, and the PC rows re-run on current main, 2026-12-12

Lane A staged #1833, #1854 and #1855 together. The audit found #1854 largely answered by the merged `Findings-2026-12-12-1854-updater-traffic.md` and #1833 already run once on 2026-12-11 on a commit that main has since changed (#1851, #1853, #1847, #1850, #1709, #1726, the 0.1.1 identity). The session therefore re-ran the PC rows of #1833 and the native updater capture on `origin/main` `753a78887` rather than copying the old verdicts, and wrote down what it did not run. Findings: `Agents/Findings-2026-12-12-deskbatch.md`.

### MC-11431 — Native-dialog desktop rows ran under the maintainer's "I'm away", 2026-12-12

OS-level input on the maintainer's desktop needs an explicit "I'm away" for the run. The session asked with AskUserQuestion and the maintainer answered "I'm away: run now". Input was Win32 window messages to the app's own native Open and Save dialogs (and, once, to the NSIS uninstall wizard, with the "Delete the application data" box read as unchecked first), never a UIA tree dump or a folder listing. The standing CDP-only rule for the page itself held.

### MC-11432 — Verdict lines per issue, 2026-12-12

All three issues get a row verdict, not a close (lane A hand-closes only an issue whose rows all ran and passed, maintainer ruling 2026-12-12). #1833: open, every PC-runnable row passes, only hardware-owed rows remain (Linux, arm64, macOS, signed installer). #1854: open (narrow), signature end-to-end and install legs need the first signed release (#515). #1855: open, maintainer-only macOS runner and lock confirmation; facts and the exact confirmation are in findings section 4. No row failed, so no bug issue was filed.

### MC-11433 — Boundaries observed and slips disclosed, 2026-12-12

No application code, no signing material, no upload, no external-service probe, no workflow dispatch (a workflow run uploads artifacts). Slips are listed in the findings' deviations: exports landed in `Downloads` and were moved by exact path into scratch; the silent installer launched the app outside the contained environment four times (one about a minute, three at most about 14 s); sandbox `.bin`-carried content was replaced by the D2 restore as the row intends.
