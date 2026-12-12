# result-dev1 (run2, amended brief)

Rows run: R0 (earlier run1: net-status off, reverse --list empty), R1 (rerun, no APK), R2, R3 x3, R4. All ran.
Note: installed app build is UNPINNED (no APK install; first attempt with the pinned APK failed with install exit 1, see run\result-dev1.md). App used only as WebView host. WebView UA: Chrome/156.0.8078.47, SM-N960N, dpr 2.625.

## Commands and outcomes
- R1: `node workflow-device-reset.mjs start --request t1800-note9 --token <redacted> --run run2` -> status ok, resetDone false, no helpers removed, no stranded.
- R2: net-status off/no/no; `shell am start -n io.github.yor42.risutanium/.MainActivity` exit 0; sleep 12 s; `shell pidof` -> 8751 exit 0; `forward tcp:6271 localabstract:webview_devtools_remote_8751` -> 6271, exit 0; net-status after forward off/no/no.
- R3: `node cdp.mjs 6271 --timeout 240000 -f bench.js` x3 (20 s apart), all exit 0, outputs verbatim in run2\bench-round1..3.json.
- R4: `forward --remove tcp:6271` exit 0; `shell am force-stop` exit 0; net-status off/no/no; `reverse --list` empty exit 0; helper end -> status ok, baseline equal, needsReset false, released "released" (the helper end itself released the lease as part of section 7; I did not call lease-release).

## Observations (raw, no interpretation)
Per-row tables below: wall ms / maxGap ms / bytes, reps 1-4. Also in run2\tables.txt.

### Round 1
| size | kind | type | reps wall/maxGap/size |
|---|---|---|---|
| 512x768 | toBlob | image/webp | 225/50/32170; 133/19/32170; 108/13/32170; 130/17/32170 |
| 512x768 | toDataURL | image/webp | 290/0/42919; 130/0/42919; 121/0/42919; 116/0/42919 |
| 512x768 | toBlob | image/jpeg | 4082/65/49824; 4073/19/49824; 4092/19/49824; 4068/116/49824 |
| 512x768 | toDataURL | image/jpeg | 45/0/66455; 53/0/66455; 64/0/66455; 65/0/66455 |
| 1024x1536 | toBlob | image/webp | 445/95/50834; 345/65/50834; 300/40/50834; 299/42/50834 |
| 1024x1536 | toDataURL | image/webp | 391/0/67803; 283/0/67803; 269/0/67803; 226/0/67803 |
| 1024x1536 | toBlob | image/jpeg | 4141/43/84730; 4160/36/84730; 4156/36/84730; 4158/34/84730 |
| 1024x1536 | toDataURL | image/jpeg | 120/0/112999; 134/0/112999; 125/0/112999; 122/0/112999 |
| 1440x2160 | toBlob | image/webp | 593/122/78000; 602/107/78000; 511/69/78000; 512/70/78000 |
| 1440x2160 | toDataURL | image/webp | 586/0/104023; 447/0/104023; 421/0/104023; 444/0/104023 |
| 1440x2160 | toBlob | image/jpeg | 4177/34/130974; 4234/68/130974; 4226/72/130974; 4204/36/130974 |
| 1440x2160 | toDataURL | image/jpeg | 184/0/174655; 125/0/174655; 150/0/174655; 156/0/174655 |

### Round 2
| size | kind | type | reps wall/maxGap/size |
|---|---|---|---|
| 512x768 | toBlob | image/webp | 251/55/32170; 123/17/32170; 124/13/32170; 128/15/32170 |
| 512x768 | toDataURL | image/webp | 206/0/42919; 128/0/42919; 120/0/42919; 111/0/42919 |
| 512x768 | toBlob | image/jpeg | 4074/13/49824; 4075/20/49824; 4077/20/49824; 4074/20/49824 |
| 512x768 | toDataURL | image/jpeg | 77/0/66455; 66/0/66455; 67/0/66455; 67/0/66455 |
| 1024x1536 | toBlob | image/webp | 442/79/50834; 309/41/50834; 308/43/50834; 284/37/50834 |
| 1024x1536 | toDataURL | image/webp | 376/0/67803; 266/0/67803; 274/0/67803; 267/0/67803 |
| 1024x1536 | toBlob | image/jpeg | 4155/27/84730; 4156/36/84730; 4152/35/84730; 4164/41/84730 |
| 1024x1536 | toDataURL | image/jpeg | 100/0/112999; 122/0/112999; 119/0/112999; 121/0/112999 |
| 1440x2160 | toBlob | image/webp | 524/83/78000; 522/55/78000; 519/72/78000; 521/72/78000 |
| 1440x2160 | toDataURL | image/webp | 570/0/104023; 444/0/104023; 406/0/104023; 448/0/104023 |
| 1440x2160 | toBlob | image/jpeg | 4208/41/130974; 4232/69/130974; 4233/71/130974; 4230/70/130974 |
| 1440x2160 | toDataURL | image/jpeg | 191/0/174655; 178/0/174655; 171/0/174655; 169/0/174655 |

### Round 3
| size | kind | type | reps wall/maxGap/size |
|---|---|---|---|
| 512x768 | toBlob | image/webp | 240/51/32170; 128/14/32170; 125/13/32170; 126/13/32170 |
| 512x768 | toDataURL | image/webp | 206/0/42919; 127/0/42919; 111/0/42919; 116/0/42919 |
| 512x768 | toBlob | image/jpeg | 4074/12/49824; 4083/20/49824; 4077/55/49824; 4074/19/49824 |
| 512x768 | toDataURL | image/jpeg | 72/0/66455; 64/0/66455; 65/0/66455; 65/0/66455 |
| 1024x1536 | toBlob | image/webp | 450/82/50834; 302/37/50834; 290/36/50834; 286/30/50834 |
| 1024x1536 | toDataURL | image/webp | 373/0/67803; 267/0/67803; 269/0/67803; 268/0/67803 |
| 1024x1536 | toBlob | image/jpeg | 4138/14/84730; 4170/50/84730; 4156/32/84730; 4161/39/84730 |
| 1024x1536 | toDataURL | image/jpeg | 131/0/112999; 117/0/112999; 123/0/112999; 120/0/112999 |
| 1440x2160 | toBlob | image/webp | 550/110/78000; 506/62/78000; 521/73/78000; 507/62/78000 |
| 1440x2160 | toDataURL | image/webp | 542/0/104023; 436/0/104023; 427/0/104023; 412/0/104023 |
| 1440x2160 | toBlob | image/jpeg | 4206/39/130974; 4236/72/130974; 4237/72/130974; 4239/72/130974 |
| 1440x2160 | toDataURL | image/jpeg | 195/0/174655; 178/0/174655; 177/0/174655; 174/0/174655 |


