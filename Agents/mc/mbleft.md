### MC-11700 — #2017: residual binary-derived MB sites print decimal sizes, 2026-12-13

- Tag: maintainer ruling 2026-12-13 in #2017 (follow-up of MC-11560). Related: MC-11561.

**Ruling applied.** The Playground inlay explorer, the studio asset row (`assetSizeText`) and the MCP filesystem client `formatBytes` printed 1024-based figures under "KB/MB/GB". They now share `formatDecimalSize` (`src/lang/formatByteLimit.ts`): B below 1 KB, KB with one decimal, whole MB, GB with one decimal, all rounded down. A search for other MB/GB/KB literals outside `src/lang` found no further binary-with-"MB" site; `workspaceFiles.formatBytes` prints KiB/MiB (binary figure, binary label) and stays. English MiB/GiB literals are untouched.

### MC-11701 — #2017: product names stay whole in es and vi, ja comma is ASCII, 2026-12-13

- Tag: copy fix; non-English strings are not native-reviewed (MC-058).

**Ruling applied.** es "HypaMemoria" (lines for `memory` and `ToggleHypaMemory`) is "HypaMemory" again; the same joined-fragment class was fixed where found: es "SupaMemoria" (6) and "HanuraiMemoria" (1), vi "SupaBộ Nhớ/nhớ" (5) are "SupaMemory"/"HanuraiMemory". de had none. ja `chatShellJumpLatestWithNew` joins with an ASCII comma and a space (", "), as ko and en do; cn and zh-Hant keep the full-width "，" (reported, not widened).
