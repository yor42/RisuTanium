# Bundled built-in theme packs

The seven built-in themes as `.risutheme` archives. `src/ts/themePack/builtins.ts` imports each with `?url`, `bundledArchive.ts` fetches it on every apply, and `apply.ts` checks its size and SHA-256 against the pins in `builtins.ts` before the installed-archive intake judges it. A mismatch is a broken pack (`files`), never an applied one. `.gitattributes` marks the archives binary.

| file | pack id | content |
|---|---|---|
| `origin-navy.risutheme` | `risutanium.origin-navy` | `manifest.json` and the Origin Navy chat, settings, studio, home and popups sheets; no font or image file |
| `banana-cocoa.risutheme` | `risutanium.banana-cocoa` | `manifest.json`, the Banana Cocoa chat, settings, studio, home and popups sheets, the Gowun Dodum subset (`fonts/GowunDodum-Regular-subset.woff2`) and its licence text (`fonts/OFL.txt`) |
| `scratch-white.risutheme` | `risutanium.scratch-white` | `manifest.json`, the Scratch White chat, settings, studio, home and popups sheets, the Nanum Pen Script font with its OFL text, and the paper-fibre texture with its notice |
| `office-sheet.risutheme` | `risutanium.office-sheet` | `manifest.json` and the Office Sheet chat, settings, studio, home and popups sheets; no font or image file |
| `terran-eclipse.risutheme` | `risutanium.terran-eclipse` | `manifest.json`, the Terran Eclipse chat, settings, studio, home and popups sheets, two Barlow Condensed fonts, `fonts/OFL.txt` and `images/scanline.png` |
| `aqua-halo.risutheme` | `risutanium.aqua-halo` | `manifest.json`, the chat, settings, studio, home and popups sheets, SUIT Regular and Bold (woff2, OFL-1.1) and the SUIT licence text |
| `elemental-ivory.risutheme` | `risutanium.elemental-ivory` | `manifest.json`, the chat, settings, studio, home and popups sheets, Philosopher Regular and Bold (ttf, OFL-1.1), the OFL text and three drawn PNG images (starfield, two corner brackets) |

Each `<area>.css` is `preprocessCss` of `docs/design/<area>/themes/<slug>.css` (CRLF read as LF). Origin Navy and Office Sheet carry all five sheets and no font or image; their sheets name only generic font families. Banana Cocoa carries studio, settings, home and popups sheets and a font; its font sources and licence are in `theme-packs/sources/banana-cocoa/`. Terran Eclipse carries settings, studio, home and popups sheets, two fonts and an image; its sources are listed under "Terran Eclipse sources" below. Scratch White carries all five sheets (chat, settings, studio, home, popups), a font and an image; the harness writes its manifest at version `1.0.0`, so the rebuilt pack keeps `1.0.0` in its manifest and in `builtins.ts` and upgrades silently under its built-in id (MC-4705). Aqua Halo carries chat, settings, studio, home and popups sheets and two fonts, and sets the area font tokens (`--chat-font`, `--settings-font`, `--studio-font`, `--home-font`, `--overlay-font`) so SUIT reaches every text element of each area; Elemental Ivory carries settings, studio, home and popups sheets, two fonts and three images; their fonts and licences are listed under "Licences" below, and their sources (with Elemental Ivory's image generator) are in `theme-packs/sources/aqua-halo/` and `theme-packs/sources/elemental-ivory/`.

## Pins

| file | size | SHA-256 |
|---|---|---|
| `origin-navy.risutheme` | 8504 bytes | `74d7e87b292d649d04e82bf861fc905ce48a1ae05d2e8d54cf3e6583bc61d70b` |
| `banana-cocoa.risutheme` | 176371 bytes | `d3e1b0b7602d3a2e74474ac1c153340383c28b9a6d75149dd553fde17e1f8b14` |
| `scratch-white.risutheme` | 1331317 bytes | `399bed33940bd932e19f0b3547ed12fc442b5e82942244395be9e4a6c7438ac2` |
| `office-sheet.risutheme` | 9557 bytes | `97a39021834891f93060b705ab067f017e533a3ff436ffe2eabbf749ed01dea6` |
| `terran-eclipse.risutheme` | 132491 bytes | `5367245b1a13cc8b27c5d3a9d09374e6622de8eaa23b366fb42949b61add81e6` |
| `aqua-halo.risutheme` | 348733 bytes | `72b637c276321e0b9bf3d350bdd21d2e5f955d7249b379bc2945153a0045b85a` |
| `elemental-ivory.risutheme` | 124471 bytes | `2b68754114951454134f92f170d72ee23ae2c3a43ae153205bfc8243c2cd0ad8` |

`builtins.test.ts` pins the same sizes and hashes and fails if this table, `builtins.ts` and the files disagree.

## Terran Eclipse sources

The Terran Eclipse row of the harness reads these files from `theme-packs/sources/terran-eclipse/` (repository-relative); the shipped archive is the authority.

| Archive path | Source file in `theme-packs/sources/terran-eclipse/` | Upstream source | Size | SHA-256 |
|---|---|---|---|---|
| `fonts/BarlowCondensed-Medium.woff2` | `BarlowCondensed-Medium.woff2` | jpt/barlow at commit `dc2940e2e04ef4ec96c07e23e0f02aefbddd343b`, `fonts/woff2/BarlowCondensed-Medium.woff2`, unmodified (SIL OFL 1.1) | 59420 | `97a6103574c8f698847fd948d339efa927cc23dc847e173d7b37592c2770a68c` |
| `fonts/BarlowCondensed-SemiBold.woff2` | `BarlowCondensed-SemiBold.woff2` | jpt/barlow at commit `dc2940e2e04ef4ec96c07e23e0f02aefbddd343b`, `fonts/woff2/BarlowCondensed-SemiBold.woff2`, unmodified (SIL OFL 1.1) | 60508 | `16a2eff3f132e6f603f3036ed99f21f5a8ddbc70ac2ccd614044c36faf292bfb` |
| `fonts/OFL.txt` | `OFL.txt` | jpt/barlow at commit `dc2940e2e04ef4ec96c07e23e0f02aefbddd343b`, `OFL.txt` | 4377 | `186d750eb496a4c17a76385f82be6aea2ac1cf2de074a811d63786cf374ea73f` |
| `images/scanline.png` | `scanline.png` | Generated by `make-scanline.mjs` (same folder, `node make-scanline.mjs <output path>`), no input image: 4x4 RGBA, three fully transparent rows and one white row at alpha 10 | 78 | `8a97df3c50e3e08aa8a89ce39923e1978e990dbd203847852deaa27fa4bb864c` |

## Licences

The packs and their stylesheets: GPL-3.0, attribution "RisuTanium contributors". The Elemental Ivory images are drawn procedurally by RisuTanium contributors (GPL-3.0). Origin Navy and Office Sheet bundle no font or image file and name only generic families (`system-ui`, `ui-serif`, `serif`, `sans-serif`), so they have no per-file licence entry.

Bundled fonts keep their own licence, named per font in the manifest `fonts` entries, with the licence text inside the archive:

| font | version | licence | source | SHA-256 |
|---|---|---|---|---|
| SUIT Regular (woff2) | 2.0.5 | OFL-1.1, Reserved Font Name "SUIT", `fonts/SUIT-OFL.txt` | https://github.com/sun-typeface/SUIT/tree/v2.0.5/fonts/static/woff2 | `7a1971b4e54d6d797f105f2d8ad2fc5f5d6fd532195f582d74f4403177e83185` |
| SUIT Bold (woff2) | 2.0.5 | OFL-1.1, `fonts/SUIT-OFL.txt` | same | `044e7df5d44e38ea371e9d808165fdec8d05257589bdad21da8f3b79ad4000de` |
| Philosopher Regular (ttf) | 2.001 | OFL-1.1, `fonts/OFL.txt` | https://github.com/google/fonts/tree/8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5/ofl/philosopher | `e1cba0b5003b5694f1d6cc0fbe629f78362ad38a9ffd4d0cb7abfd9698a575ed` |
| Philosopher Bold (ttf) | 2.001 | OFL-1.1, `fonts/OFL.txt` | same | `2277c78b95657274b949f40b64b58d18fe7bbe0ec968c104d38906ec700024ea` |

| font file in `terran-eclipse.risutheme` | licence |
|---|---|
| `fonts/BarlowCondensed-Medium.woff2` | SIL Open Font License 1.1 (`fonts/OFL.txt`), unmodified jpt/barlow file |
| `fonts/BarlowCondensed-SemiBold.woff2` | SIL Open Font License 1.1 (`fonts/OFL.txt`), unmodified jpt/barlow file |

Scratch White also carries:

| file in the archive | licence | source |
|---|---|---|
| `fonts/NanumPenScript-Regular.ttf` | SIL Open Font License 1.1 (`fonts/OFL.txt` is the full text) | Nanum Pen Script, Copyright (c) 2010 NHN Corporation, Reserved Font Names include Nanum and NanumPen; the unmodified file published in google/fonts `ofl/nanumpenscript`. 3201664 bytes, SHA-256 `6f0d1ab29c7894010dc88831fb7a0a51edb79136e450344183de5b1a8b52bd43` |
| `fonts/OFL.txt` | licence text | the same upstream; 4534 bytes, SHA-256 `eeacf16032901d0ed0456876ec77b8f0fda6b3fecec7d972f8543eb602e6c30f` |
| `images/paper-fibre.png` | GPL-3.0 (the pack licence) | original work generated by `theme-packs/sources/scratch-white/gen-paper-fibre.mjs` (seed 654803; no source imagery). 11454 bytes, SHA-256 `bbef5c9da146640065bfbd97a2cdc345eed555f209af971146fc237dd57bbc4d` |
| `images/NOTICE.txt` | notice | `theme-packs/sources/scratch-white/NOTICE.txt`, the texture's provenance statement |

## Provenance and rebuild

The generator `Agents/Tools/save-gen/themePackBundled.harness.ts` builds each archive twice with the shared pack builder (deflate level 9, fixed entry time), asserts the bytes are equal, and prints the size and SHA-256. The archives are copied here by hand, then the pins above, in `builtins.ts` and in the test are updated.

From the repository root (the output directory must be outside every repository):

```
$env:THEMEPACK_BUNDLED_GENERATE = '1'
$env:RTB_GOLDENS_OUT = '<output directory>'
node node_modules/vitest/vitest.mjs run --config Agents/Tools/vitest.harness.config.ts Agents/Tools/save-gen/themePackBundled.harness.ts
```

Run only that one file: a run of the whole `Agents/Tools/save-gen/` folder rewrites other goldens.

Scratch White's sources (the unmodified font, its OFL text, the texture, its generator and notice) are in `theme-packs/sources/scratch-white/`, with their sizes, SHA-256 and origin in its README; the harness reads them by repository-relative path.
