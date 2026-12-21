# MC entries from restoretone2 (#2430)

Block MC-14300..MC-14309 (named in lane A's brief, 2026-12-21). Lane A folds these into Maintainer-Context.

### MC-14300 — No retry of the keep-alive tone's `play()`; autoplay was not refused on the Note 9, 2026-12-21

Kind: scope cut

**Maintainer ruling** (AskUserQuestion, 2026-12-21): docs only, drop the retry. A Note 9 probe (`Agents/Findings-2026-12-21-2430-autoplay-probe.md`) found `play()` resolving cold with no touch, hidden, back in front and hidden after a tap, so the premise of MC-14143 (autoplay may refuse hidden, boot and opened-file restores) did not reproduce on that phone and a retry on return to visible would be dead code there. Decided only to bound this ticket on one phone and one WebView; deferred part: whether a restore begun hidden or at boot keeps writing (not measured) and any retry should another WebView refuse. The foreground-service start rule is native and belongs to #2462. Follow-up issue: none until a refusal is observed.
