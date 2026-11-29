# Downloadable theme packs

Two `.risutheme` packs for people who install packs from a file. Nothing in `src` imports them or the font: they are not part of the web build or the APK. `src/ts/themePack/downloadPacks.test.ts` and `src/lib/Setting/Pages/Display/themePackDownloads.svelte.test.ts` read them with `node:fs`.

| file | pack id | chat sheet |
|---|---|---|
| `scratch-white.risutheme` | `risutanium.scratch-white` | the built-in Scratch White chat sheet plus `scratch-white.chat-font.css` |
| `office-sheet.risutheme` | `risutanium.office-sheet` | the Office Sheet 1.0 chat sheet, frozen by the archive pin; the built-in Office Sheet is a separate five-area pack with its own chat sheet |

Both carry all four area sheets (chat, studio, settings, home), frozen at 1.0.0 by the archive pins (home.css minus the dead `data-theme` rules, #968); the bundled built-ins carry the current sheets of `docs/design/<area>/themes/`. The install reads the chat sheet today and keeps the other three in the archive. Both are light only.

Scratch White additionally bundles Nanum Pen Script (`fonts/NanumPenScript-Regular.ttf`) and its licence text (`fonts/OFL.txt`). The font block that names it is `scratch-white.chat-font.css`, appended to the chat sheet. The built-in Scratch White names no font, so it keeps the reader's own message font.

The downloadable Scratch White has no paper texture yet: it is the flat off-white paper and the ruled-notebook rules of the built-in, plus the handwriting font. The validator now lets a `::before` or `::after` on a part draw a bundled image, but this pack does not use that yet.

## Pins

| file | size | SHA-256 |
|---|---|---|
| `scratch-white.risutheme` | 1316976 bytes | `7605a68cca0e29a378887e7844c880c69950eaea1de0ad22eae4e51a57f6ebef` |
| `office-sheet.risutheme` | 5993 bytes | `8df345f942d23d953b11eedd79006ebe6afe95a1ba1867eea1eb4ea475000a05` |
| `fonts/NanumPenScript-Regular.ttf` (inside Scratch White) | 3201664 bytes | `6f0d1ab29c7894010dc88831fb7a0a51edb79136e450344183de5b1a8b52bd43` |
| `fonts/OFL.txt` (inside Scratch White) | 4534 bytes | `eeacf16032901d0ed0456876ec77b8f0fda6b3fecec7d972f8543eb602e6c30f` |

`downloadPacks.test.ts` pins the same sizes and hashes and fails if this table and the files disagree.

## Licences

- The packs and their stylesheets: GPL-3.0, attribution "RisuTanium contributors".
- Nanum Pen Script: SIL Open Font License 1.1, Copyright (c) 2010, NHN Corporation. Reserved Font Names include Nanum and NanumPen. The font file is the unmodified file published in google/fonts (`ofl/nanumpenscript`): no subsetting, no format conversion. The full licence text is `fonts/OFL.txt` in the archive. The CSS family name `pack-nanumpen` is the alias every pack font needs and does not rename the file.

## Provenance and rebuild

The two archives were first built at 1.0.0 by the generator named below. In #968 (MC-5390, MC-5392) the `home.css` entry of each was edited in place by a one-off script kept outside every repository: it removed only the trailing block of two dead `html[data-theme="..."] [data-part="..."]` rules and the comment that described them (`data-theme` is not one of the 13 attribute names a pack selector may name), then re-zipped every entry in its original order with the shared pack builder policy (deflate level 9, fixed entry time). Before the edit the script checked that this policy reproduced the shipped archive byte for byte, and afterwards that the manifest and every other entry kept its bytes. The generator's output would therefore differ from these archives in every area; the pins above and the `downloadPacks.test.ts` rows (D-5a, D-5b, D-5c) are the authority, not the generator.

The same unmodified font and OFL text are in `theme-packs/sources/scratch-white/` (the bundled pack's sources), and that directory can serve as the font directory. The generator `Agents/Tools/save-gen/themePackDownloads.harness.ts` reads the two font files from a directory outside every repository and refuses unless their size and SHA-256 equal the pins above. It builds each pack twice with the shared pack builder (deflate level 9, fixed entry time), asserts the bytes are equal, and prints the size and SHA-256. The packs are copied here by hand, then the pins above and in the test are updated.

From the repository root (the output directory must be outside every repository):

```
$env:THEMEPACK_DOWNLOADS_GENERATE = '1'
$env:THEMEPACK_FONT_DIR = '<directory holding NanumPenScript-Regular.ttf and OFL.txt>'
$env:RTB_GOLDENS_OUT = '<output directory>'
node node_modules/vitest/vitest.mjs run --config Agents/Tools/vitest.harness.config.ts Agents/Tools/save-gen/themePackDownloads.harness.ts
```

Run only that one file: a run of the whole `Agents/Tools/save-gen/` folder rewrites other goldens.

## Font sources of a bundled built-in

`theme-packs/sources/banana-cocoa/` holds what the bundled Banana Cocoa archive (`src/ts/themePack/bundled/banana-cocoa.risutheme`) carries as `fonts/GowunDodum-Regular-subset.woff2` and `fonts/OFL.txt`: the Gowun Dodum subset (`GowunDodum-Subset.woff2`), its licence text (`OFL.txt`) and `subset.py`, which names the original file's URL, size and SHA-256 and reproduces the subset. Licence: SIL Open Font License 1.1, Copyright 2021 The Gowun Dodum Project Authors (https://github.com/yangheeryu/Gowun-Dodum), no Reserved Font Name declared. The committed file is a modified version (a subset of 2,350 KS X 1001 Hangul syllables plus Latin and punctuation, converted to WOFF2), and the archive's licence entry says so (MC-5120). The harness `themePackBundled.harness.ts` reads these three paths; nothing in `src` imports them.

These downloadable packs are separate from the bundled built-ins. The steps for adding a bundled built-in pack (docs sheets, the `themePackBundled.harness.ts` row, `builtins.ts`, the `BUILTIN_ROWS` data row) are in `docs/design/THEMING.md`, "Adding a built-in pack".
