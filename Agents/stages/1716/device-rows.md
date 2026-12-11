# #1716 TL-2 Note 9 device rows DR1-DR3 (plan v5), 2026-12-12

Build: MEASURE release build of `claude/1716` 23c5817e8, test-signed, SHA-256 `1FA20B2A427BA98C8EDB7CD9BC29C09CA0B7373C144B4459766E53BA3E543E01` (unsigned build `69C3694A791282D0790CFCAF9E52A82E7864C16CFD852924321913658625B9CF`). Device: Note 9 (SM-N960N, serial ending `7ece`, phone 1 of the pool), Android 10, WebView Chrome/156.0.8078.47, Wi-Fi off. Lease `t1716-n9e`, one device-runner subagent (dispatch `t1716-dev3`); ALLOC1715 rep 1 comes from the attempt before it (`t1716-dev2`, same build and phone, lease `t1716-n9d`).

Fixture: TL-1's generator (`gen-combined.mjs`, seed 1462) with the mock URL on the leased port range, `http://127.0.0.1:6272/...`; SHA-256 `F84A6B499692A4769E48BA77057188312A83D9B48DEB7B9FC25063E523FC84B6`. Regenerating with TL-1's URL reproduced TL-1's fixture byte for byte (`71283434...a076`), so the two differ only in the URL. Plan v5 names TL-1's hash; the port range of the granted phone required the other URL (the device guard accepts only own ports at both ends of a reverse).

Method: plan v5 "Device rows". A scratch driver ran each row as one scripted CDP and adb sequence (no model turn between steps); renderer = the sandboxed renderer's App Summary TOTAL PSS from `meminfo-snapshot.ps1`; every DR1 read follows `Runtime.releaseObjectGroup`, `Runtime.discardConsoleEntries` and `HeapProfiler.collectGarbage`; every binding read is a primitive returned by value. The driver was dry-run against a fake page in headless Chrome before the device runs (scratch `%TEMP%\risu-b715\1716\sim`, outcome `ok` for DR1+DR2, DR3 and a capped chat window). Raw records: `%TEMP%\risu-b715\1716\run\dr.jsonl` and `run\attempt2\dr.jsonl` (outside the repository).

## DR1 memory return and DR2 re-entry (n = 3 fresh launches per card)

| run | release at (s from L0) | N1, N2 | `before` (B) | baseline PSS (KB) | +2 s | +30 s | +120 s | fall (KB) | WeakRef dead, `inetNtop4` gone, linear `null` | B1 | B2 | B3 | B4 new, old dead | B5 hits, console errors | PSS after DR2 send (KB) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ALLOC1715 1 | 64 | yes, yes | 72,548,352 | 285,503 | 216,855 | 216,815 | 216,724 | 68,779 | yes, yes, yes | 7 | 1 | 72,548,352 | yes, yes | 0, 0 | 289,168 |
| ALLOC1715 2 | 64 | yes, yes | 72,548,352 | 297,388 | 227,084 | 226,692 | 227,097 | 70,291 | yes, yes, yes | 7 | 1 | 72,548,352 | yes, yes | 0, 0 | 297,197 |
| ALLOC1715 3 | 64 | yes, yes | 72,548,352 | 297,465 | 227,506 | 227,458 | 227,884 | 69,581 | yes, yes, yes | 7 | 1 | 72,548,352 | yes, yes | 0, 0 | 297,641 |
| HEAVY1462 1 | 64 | yes, yes | 16,777,216 | 281,889 | 271,024 | 269,976 | 270,100 | 11,789 | yes, yes, yes | 7 | 4 | 16,777,216 | yes, yes | 0, 0 | 292,113 |
| HEAVY1462 2 | 64 | yes, yes | 16,777,216 | 276,808 | 266,036 | 266,036 | 266,248 | 10,560 | yes, yes, yes | 7 | 4 | 16,777,216 | yes, yes | 0, 0 | 285,848 |
| HEAVY1462 3 | 64 | yes, yes | 16,777,216 | 277,807 | 266,250 | 266,486 | 265,794 | 12,013 | yes, yes, yes | 7 | 4 | 16,777,216 | yes, yes | 0, 0 | 298,546 |

MC-10695 decision rule (fall = median over n = 3 of baseline PSS minus PSS at +120 s; bar = 0.5 x (median `before` - 2 MiB)):

| card | median fall | bar | result |
|---|---|---|---|
| ALLOC1715 | 69,581 KB (68.0 MiB) | 34,400 KB (33.6 MiB) | PASS |
| HEAVY1462 | 11,789 KB (11.5 MiB) | 7,168 KB (7.0 MiB) | PASS |

- Every run released 64 s after L0, inside the 240 s bound; no run was void (no pre-emption, no Lua call during the window).
- Most of the fall is already there at +2 s: the memory comes back at the release, not later.
- The median fall is 98 % of the module's linear memory on ALLOC1715 (68.0 MiB against 69.2 MiB `before`) and 72 % on HEAVY1462 (11.5 MiB against 16 MiB): the allocator keeps little of the released memory (H2 does not hold to any material degree).
- DR2 (soft): after the re-entry send the renderer is back near its baseline: ALLOC1715 -0.2 to +3.6 MiB, HEAVY1462 +8.8 to +20.3 MiB over the pre-release baseline (TL-1 measured +22.6 MiB after its rebuild, MC-10690 context), with a working engine on both cards (B1 to B5).

## DR3 natural countdown (HEAVY1462, n = 1, foreground, screen on)

- T0 (first of two equal `luaTotal()` polls at 10 s): at the first poll after the reply finished; `inetNtop4` present at T0 (A6).
- First `linearBytes() === null` at T0 + 297 s (window T0 + 600 s); the same poll read `inetNtop4` absent; page `visible` throughout. Target 5 min 30 s: on time (R5 soft).
- Re-entry send: B1 = 7, B2 = 4, B3 = 16,777,216, B5 = 0 hits, 0 console errors.
- Soft D1 (no forced GC, no CDP command in the window): renderer PSS 290,860 KB at T0, 272,152 KB at first-`null` + 120 s (18.3 MiB less), 273,812 KB at + 300 s; `linearBytes()` `null` before the next send (D1 not void). Without a forced GC the memory was back on its own by the first reading after the release (first-`null` + 120 s) in this run; when within those 120 s it came back was not measured.

## Attempts and incidents

- Attempt 1 (`t1716-dev1`): stopped at the import. After `pm clear` the first-run wizard follows the phone's Korean locale; the scratch import script knew only the English button labels. Fixed in the scratch script (Korean labels added); the fixture sets `language: 'en'`, so the app is English after the import.
- Attempt 2 (`t1716-dev2`): ALLOC1715 rep 1 completed (`ok`, used above). HEAVY1462 rep 1 stopped with `stop-send-failed`: the heavy chat renders a fixed window of 30 messages, so the driver's message-count check never saw the new message, although the send ran (the ring counted `mode:input`). Fixed in the driver (detection by the message's marker text), dry-run against a capped-window fake page, then rerun. `install -r` met `INSTALL_FAILED_UPDATE_INCOMPATIBLE` ("signatures do not match previously installed version") and was handled by MC-3874 (one uninstall, reinstall of the pinned APK).
- Attempt 3 (`t1716-dev3`): all runs `ok`. The reset helper's end verb released the lease after each attempt; every attempt ended with the end census equal to the start baseline.
- Thermal: TYPE_CPU 32.3 to 40.0 C before the runs, no cooling device active.
