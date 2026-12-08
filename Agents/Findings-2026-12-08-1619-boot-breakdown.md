# Findings 2026-12-08: boot phase breakdown on current main (#1623, T0a of #1619)

Raw files: `%TEMP%\risu-1623\run\` (`result.md`, `result2.md`, `warm-1..5.json`, `cold-1..5.json`, `tables.txt`, `hb\boot-results.json`, `mem-*.json`, `heap-*.json`). Ranges are min-max; medians are over n=5. Perf bars are soft (MC-7895); these numbers are baselines for T1, T2, T5, T6 and for restating the #1287 bar (MC-9721).

## Conditions

- Code: main 136dc2554 plus the T0a marks (commit 96abf1ce8), MEASUREMENT build (`VITE_RISU_MEASURE=1`, release kind, re-signed with the test key; not for the release key). Built from a detached worktree with only the two gitignored generated Android files copied in (`git diff --ignore-cr-at-eol --stat` empty; status shows only AndroidManifest.xml and gradlew eol churn). Unsigned APK SHA-256 37237475...A788F; device base.apk (signed) 802f7b73...30ceb.
- Hardware: Samsung Galaxy Note 9 SM-N960N, Android 10, WebView 156.0.8078.47, **phone 2 (serial ...013f7ece)**: the ticket asked for phone 1, but another ticket held it and the lease granted phone 2. The earlier baselines (cdf3c3824, #881) are phone 1; the two phones are the same model but this comparison is across phones. Battery 31.3 C at start, 32.4-32.7 C during the cells (about 1.1 C above the first reading; no cooling wait). Wi-Fi off throughout.
- Data: synthetic `home-1000-shelf` fixture (965 characters), imported through the onboarding restore flow.
- Warm = document reload in the live process (`location.reload()`, 8 s apart), n=5. Cold = `am force-stop`, `am start -W`, attach devtools as soon as it exists, n=5. All marks are ms from document start.

## Where boot time goes (median, ms from document start)

| phase | warm | cold | marks |
|---|---|---|---|
| module graph fetch and evaluation, up to `main.ts` body | 1114 | 1160 | document start to `main-body-start`; 236 JS requests, first at 148 (cold 100), last response ends at 1243 (cold 1304) |
| mount `App`, start `loadData` | 12 | 22 | `main-body-start` to `main-body-end` (1126 / 1182) |
| `loadData` start to store2 boot (mkdir, temp sweep) | 112 | 121 | `loadData-start` to `store2-boot-start` |
| store2 session open | 221 | 160 | `sessionOpen-start` to `-end` |
| tree read | 85 | 88 | `treeRead-start` to `-end` |
| assemble | 60 | 65 | `treeRead-end` to `assemble-end` |
| `previousOfTree` | 96 | 88 | `assemble-end` to `previousOfTree-end` |
| boot-tree repair and first `setDatabase` | 17 | 15 | `store2-boot-end` to `setDatabase-end` (`setDatabase` itself about 6 ms warm) |
| update check, plugins (before `checkNewFormat`) | 41 | 143 | `setDatabase-end` to `checkNewFormat-start` |
| `checkNewFormat` | 161 | 162 | `checkNewFormat-start` to `-end`; it contains a second `setDatabase` call (its body ends at 1907 / 2013, about 150 ms after the start) |
| theme pack, vault wait | 73 | 75 | `checkNewFormat-end` to `loadedStore-set` (1990 / 2097) |
| Home paint, run value (home-bench, warm) | 2292 (2203-2456) | - | `home-bench boot --runs 5`; paint median 2292, library mounted about 160 ms after paint |
| cold launch to first successful ready read (host clock) | - | 3124 (3084-3145) | `am start -W` TotalTime 217 (204-226); includes about 0.6 s of adb and poll overhead, upper bound |

Reading it:
- About half of the 2.0 s to `loadedStore-set` is the module graph (1.1 s before the first line of `main.ts`). The store2 boot is about 0.46 s (session open 0.22, tree read 0.09, assemble 0.06, `previousOfTree` 0.10), and `checkNewFormat` with its second `setDatabase` is 0.16 s.
- The second `setDatabase` inside `checkNewFormat` is visible only with these marks: T5's "single pass" lever has about 150 ms behind it on this library.
- Warm and cold marks differ by under 100 ms at every mark except the 100 ms in update check and plugins on cold. The cold-vs-warm gap (3.1 s to ready against about 2.3 s) is therefore outside the marks, before the document starts (process and WebView start): that is the T0b question. FCP: warm 744 (696-824), cold 628 (592-668).
- No library-size effect is separated here: one library only.

## Eager chunks of current main (production build, no marks)

`vite build` with no `VITE_RISU_MEASURE`: 233 `modulepreload` chunks, 8,241,672 bytes raw, 2,546,082 gzip; plus the entry `index` chunk 2,321,197 bytes. 639 JS chunks exist in total; the device saw 236 JS requests at boot.

| chunk | raw bytes | gzip bytes |
|---|---|---|
| lang-BZlySvqh.js | 3862512 | 1107572 |
| database.svelte-DQ0Fwk0R.js | 2283832 | 701773 |
| presetTarget-DxRP9-KW.js | 178110 | 37682 |
| browser-BeGoHNsl.js | 96925 | 29790 |
| registry-B_gNy9-G.js | 87699 | 27068 |
| backuplocal-C0j24ycd.js | 87136 | 28592 |
| activePack.svelte-BhleDY4z.js | 79404 | 26937 |
| measureExportHold--ZhbP0T5.js | 70012 | 22872 |
| hitMarks-a4He-4AY.js | 58200 | 19793 |
| utilityConversation.svelte-C48z7iiI.js | 41726 | 14618 |
| sortable.esm-BWfmlzlf.js | 37285 | 12910 |
| pngChunk-C2AoYXtJ.js | 37243 | 12491 |
| other 221 chunks | 1321588 | 503984 |

- `lang` (every locale table, eager) is 3.86 MB, 47% of the preloaded bytes: T1's target. `database.svelte` is 2.28 MB.

## Memory

| | cold (25 s after ready) | warm (25 s after reload) |
|---|---|---|
| app PSS (KiB) | 187,719 | 200,183 |
| WebView sandbox PSS (KiB) | 196,521 | 199,643 |
| sum | 384,240 | 399,826 |
| JS heap used, no GC (bytes) | 44,622,668 | 44,595,264 |
| JS heap used after GC | 41,286,880 | 40,215,076 |

- The per-phase heap in the marks is unusable on this WebView: `performance.memory.usedJSHeapSize` read exactly 29,400,000 in all 10 runs and every mark. It is a coarse, quantized value. `heap-read.mjs` (CDP `Runtime.getHeapUsage`) gives the real figure: about 44.6 MB used at settle. A per-phase heap needs the CDP number, not the mark detail; the field stays for engines that report it.
- Per-phase PSS was not taken: the run measured PSS only at settle.

## Limits

- Phone 2, not phone 1; one library size; n=5; one battery temperature band.
- The 25 s settle snapshot is not a boot-peak measurement.
