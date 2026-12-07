# MC entries, #349 phone chat-UI batch, 2026-12-07 (block 8970..8979)

### MC-8970 — #349: the tracker's "MC-1613 rows D11-D15, M3" are not #185 rows; most phone chat-UI rows were answered earlier, off-repo, 2026-12-07

D11 to D15 and M3 are the W4 reduced-motion and low-power rows of #186 and #158. The #185 sheet rows are S1 to S6 (CHORE-726). The rows of #186 (W1 to W4, D11 to D14, M3), #187 (DV1a, DV1b, DV2, DV4, DV5, DV6), #208 (DV-R1 to DV-R3), #158 (M1, M3, M4), #185 (S1 to S5) and #1466 (inert and display toggles) have verdict lines from November 2026 that exist only under `%TEMP%\risu-b715\b66\tickets\...`, `devbatch3x` and `1484\n9\run3`. They were marked STALE here and not repeated; the verdict lines are summarised in `Agents/Findings-2026-12-07-phone-chatui-349-inventory.md`. Confidence: medium (read from scratch records by an investigator; the Gate 2 check re-reads the cited ones).

### MC-8971 — #349: the batch ran on phone 2 because the pool granted it, 2026-12-07

The task named phone 1; phone 1 was leased to #1463 and phone 2 was released by #194, so the pool granted phone 2 (lease `p349-n9`). Lane A confirmed phone 2 for this session. Build slot, heavy slot and phone lease were released clean (end census equal to the baseline). Confidence: high.

### MC-8972 — #349: a native save picker chose the file name and replaced an existing synthetic backup, 2026-12-07

The #158 M2 row exports a `.bin` through the Samsung save picker. The guard cannot type into the picker, so the default `local-20261207.bin` was used; it already existed (340 MB) and the picker replaced it without a prompt. The runner then deleted the new file by exact name. Playground phone; the origin of the replaced file is unknown (same-day siblings suggest other sessions); no other file was touched. Lane A should ask the owning sessions. Later briefs must not let the picker pick the name. Confidence: high for the facts (runner log, picker screenshot), none for the file's provenance.

### MC-8973 — #349: message-list gestures ran through CDP, not the guard, 2026-12-07

The guard `swipe` and `hold` verbs failed `locate-css` on the message list and header (right edge 411.4 CSS px against `innerWidth` 411, exit 6). The runners used CDP touch and synthesized scroll gestures. Results show page pointer logic, not OS touch delivery (MC-1669 caveat). Whether the guard should accept a half-pixel overhang is a tooling question for lane A. Confidence: high.

### MC-8974 — #349: one criterion read as not met on this build (in-chat search landing), 2026-12-07

In-chat search landed the matched row at 285 px from the list top in 10 of 10 steps against a one-third bound of 229 px (host height 687). The bound comes from the inventory's reading of the A3 visual row ("lands in the upper third"), which was a maintainer-visual row, so the finding is an observation for lane A, not a verdict. Confidence: medium.
