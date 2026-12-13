### MC-11560 — #2003: size strings say decimal MB with a true number, 2026-12-13

- Tag: maintainer ruling 2026-12-13 relayed in the #2003 ticket brief ("show MB and make the number match"), implemented in the unitmb session. Related: `docs/workflow/ui-copy-crossscreen-checks.md` section 2 row 1.

**Ruling.** A size string that prints the unit word "MB" prints a decimal megabyte figure (bytes / 1,000,000, rounded down), via `limitInMegabytes` in `src/lang/formatByteLimit.ts`; `formatByteLimit` prints MB below 1 GB and GB from 1 GB up on the same rule. Binary limits are therefore shown as 100 MiB -> 104 MB, 200 MiB -> 209 MB, 1 GiB -> 1.07 GB. Rounding down keeps "larger than the N MB limit" true for every refused file. The picked-asset, card-image, card-file and module-asset notices and the server size limits use it. Literal MiB/GiB figures in other strings (for example the 64 MiB, 100 MiB and 4 GiB backup and export limits) are fixed upstream numbers stated in their own unit and were left for lane A to rule on.

### MC-11561 — #2003: joined-fragment glitches fixed without changing keys, 2026-12-13

- Tag: copy fix in the unitmb session; non-English strings are not native-reviewed. Related: MC-058.

**Ruling.** vi and es `HypaMemory` values are the product name "HypaMemory" again (the joined toggle label was "HypaBộ nhớ" / "HypaMemoria"); ko stays "하이파메모리". The floating-button accessible label is one function key `chatShellJumpLatestWithNew(jump, newCount)` in all 8 locales so each joins with its own comma: "，" for cn and zh-Hant, "、" for ja (the Japanese comma; the ticket said full-width comma), ", " elsewhere.

Gate 2 round 1 [REJECT] (`%TEMP%\risu-b715\unitmb-gate2.md`) found the same binary-number-with-"MB" class in the backup-restore, inlay, attach and studio-zip notices and a stale SavePopupIcon test; all now go through `limitInMegabytes` and the tests state the decimal output.

Gate 2 round 2 [REJECT] (`%TEMP%\risu-b715\unitmb-gate2-r2.md`) found three more `cardFileEntryTooLarge` callers in characterCards.ts (CharX and BYAF paths) with a binary number; fixed, and the studio asset-check progress ("x of y MB") now divides by 1,000,000. Left on purpose: strings that name MiB/GiB with a binary figure (progress "x of y MiB", the backup and export limits), because the figure is true for their unit word.
