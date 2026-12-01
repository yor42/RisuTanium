# Stage handoff: #1173 canvas toBlob -> toDataURL

Branch claude/1173-toblob. Closing keyword: `Refs #1173` (device row owed).

## Callers (re-grepped over src, 2026-12-02)
| Caller | Phone path | Consumer / size | Action |
|---|---|---|---|
| inlays.ts writeInlayImage (png) | yes: chat image attach, inlayScreen, google.ts generated images | persisted inlay asset (png Blob, no content hash in inlays.ts), up to 1024x1024 px | switched |
| processzip.ts charxEncode.jpeg (jpeg) | yes: charxJpeg export | JPEG prefix in an exported .charx, card portrait size | switched |
| stableDiff.ts:344 (png) | yes: NovelAI director reference | base64 into the network request body, fixed 1472x1472 | switched (base64 straight from the data URL) |
| portraitDisplay.ts:102 (webp) | yes | display-only object URL | left: issue measured png/jpeg only, webp unmeasured |

New helper src/ts/media/canvasEncode.ts (canvasToBase64/canvasToBytes): toDataURL, null when the browser fell back to another format or returned "data:,".

## Bytes
Same browser encoder and default quality for toBlob and toDataURL in Chromium; byte identity was NOT proven here (happy-dom has no encoder). The formats are unchanged (png, jpeg), no persisted format or content hash is touched; a different PNG/JPEG byte stream would still decode identically. Verify on the Note 9.

## Tests
canvasEncode.test.ts (new); existing inlays/charx tests now mock toDataURL only (they fail on the base route because toBlob is absent). Ran: src/ts/process + media + files tests 484 files / 9309 tests pass; readFileSync/areaParts/localeParity/P-a6/T-L1 set 164 files / 5901 pass; svelte-check 0 errors.

## Device rows owed (lane A, no lease taken)
Note 9 wall time before/after: attach an image (inlays writeInlayImage), charxJpeg export, NovelAI director-reference request prep (stableDiff). Also confirm the produced bytes/format on the phone.
