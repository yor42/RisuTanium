# Scratch White sources

The files the bundled `builtin:scratch-white` archive (`src/ts/themePack/bundled/scratch-white.risutheme`) is built from by `Agents/Tools/save-gen/themePackBundled.harness.ts`. `.gitattributes` marks this tree `-text`, so a Windows checkout keeps the exact bytes the archive pin needs.

| file | size | SHA-256 | licence | origin |
|---|---|---|---|---|
| `NanumPenScript-Regular.ttf` | 3201664 | `6f0d1ab29c7894010dc88831fb7a0a51edb79136e450344183de5b1a8b52bd43` | SIL Open Font License 1.1 (`OFL.txt`) | https://github.com/google/fonts/tree/main/ofl/nanumpenscript, unmodified (no subsetting, no format conversion). Copyright (c) 2010, NHN Corporation; Reserved Font Names include Nanum and NanumPen. The same bytes as the font inside `theme-packs/scratch-white.risutheme`. |
| `OFL.txt` | 4534 | `eeacf16032901d0ed0456876ec77b8f0fda6b3fecec7d972f8543eb602e6c30f` | licence text | the same upstream folder |
| `paper-fibre.png` | 11454 | `bbef5c9da146640065bfbd97a2cdc345eed555f209af971146fc237dd57bbc4d` | GPL-3.0, RisuTanium contributors | original work: `node gen-paper-fibre.mjs <output.png>` regenerates these bytes (seed 654803, no source imagery) |
| `gen-paper-fibre.mjs` | 6893 | `849666e838f5b82e8f91a30aff0b064e92c2161bfdeab5c660ff716057b98b5f` | GPL-3.0, RisuTanium contributors | the texture generator |
| `NOTICE.txt` | 169 | `73d00ca9b204836a326e508780f5998ccf1b0bd34a76593f841b905304e5de72` | GPL-3.0, RisuTanium contributors | the texture's provenance statement, carried in the archive as `images/NOTICE.txt` |
