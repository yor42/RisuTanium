# Elemental Ivory sources

`gen-assets.mjs` draws the three PNG images of `src/ts/themePack/bundled/elemental-ivory.risutheme` (`images/starfield.png`, a 256x256 tileable starfield, and `images/corner-tl.png` / `images/corner-br.png`, a 48x48 gold bracket) and `chat-starfield.css.txt`, the seeded radial-gradient star layers the chat sheet uses because chat surfaces refuse `url()`. No traced or copied art; GPL-3.0, RisuTanium contributors.

The generator is deterministic: a fixed seed (`0x4e1f5`, the CSS layers use `0x4e1f5 ^ 0x5a5a`), Node's built-in zlib at level 9 and a hand-written PNG chunk writer.

Run it with an output directory that is outside every repository:

```
node theme-packs/sources/elemental-ivory/gen-assets.mjs <output directory>
```

The three PNGs it writes are byte-identical to the ones inside the archive (SHA-256 `8bcf2106b87607d13a0ca537685bb5064ed7a611fbeee9eddabc58904e6936f4` for the starfield, `2f7b75819fa41f0b1ff03eb67ee35e47b015f8c90c196d03f01ebc2dcb4b94d3` for `corner-tl.png`, `ca394e4cfb5c8b2054f6cf4661c308d7c0d12d35becd938a8d653555793095f1` for `corner-br.png`).

The fonts are the unmodified Philosopher files listed in `src/ts/themePack/bundled/README.md`.

## Files in this directory

Philosopher 2.001, SIL OFL 1.1 with Reserved Font Name "Philosopher", copyright 2011 The Philosopher Project Authors. Used as published; nothing is subset or renamed. Upstream: https://github.com/google/fonts/tree/8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5/ofl/philosopher (google/fonts, `ofl/philosopher`, at that commit).

| File | Size (bytes) | SHA-256 |
|---|---|---|
| `Philosopher-Regular.ttf` | 111676 | `e1cba0b5003b5694f1d6cc0fbe629f78362ad38a9ffd4d0cb7abfd9698a575ed` |
| `Philosopher-Bold.ttf` | 110068 | `2277c78b95657274b949f40b64b58d18fe7bbe0ec968c104d38906ec700024ea` |
| `OFL.txt` | 4393 | `f1e511c19c29907ff2e7a3a575e7fa4cbbf5cedf551a0044db74cf4dc52fde89` |
| `starfield.png` | 1611 | `8bcf2106b87607d13a0ca537685bb5064ed7a611fbeee9eddabc58904e6936f4` |
| `corner-tl.png` | 258 | `2f7b75819fa41f0b1ff03eb67ee35e47b015f8c90c196d03f01ebc2dcb4b94d3` |
| `corner-br.png` | 254 | `ca394e4cfb5c8b2054f6cf4661c308d7c0d12d35becd938a8d653555793095f1` |

The three PNGs are drawn by `gen-assets.mjs`, not downloaded; the archive stores them under `images/`, and the licence as `fonts/OFL.txt`.
