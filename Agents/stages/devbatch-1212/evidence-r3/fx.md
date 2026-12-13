# Round 3 synthetic device fixtures (dbatch-fx3)

Folder: `C:\Users\yor42\AppData\Local\Temp\devbatch-1212\fx`. Sizes and sha256: `manifest.json`. Base origin/main 8acea431a. Synthetic data only, no keys, no network, no device. All six files built and self-checked on the host.

How the app consumes them: `.bin` files go in through Settings, import/load backup (the upstream-shape import; the library replaces the current one). `.rtb` files go in through the "Load Backup Locally" restore. Restoring a `.rtb` shows the "older backup" confirm every time (seen with F2 in B1). Push with `Agents/Tools/device/fixture-push.ps1`, or pick over the CDP file chooser (MC-10600 for the batch).

| File | Bytes | Row |
|---|---|---|
| lib485.bin | 26,806,050 | #1634 S-D, #1740 (485-character .bin import) |
| lib505.bin | 29,594,643 | #1964 library sort |
| f2like.rtb | 250,907,524 | S-RTB (500 characters, 514 assets, 210 MiB inlay) |
| big-unit.rtb | 12,856,014 | #1786 D1, D2, D3 (restore, then export in-app) |
| big-settings.rtb | 3,669,593 | #1786 D5 (restore, then settings-only export) |
| assets20k.bin | 11,919,985 | #1956 windowed Additional Assets table |

## 1 and 2. lib485.bin, lib505.bin
- Made by `gen-libs.mjs` (this folder) with the repo's `Agents/Tools/save-gen/c806-library.mjs` `buildLibrary` and `c806-bin-write.mjs` `writeBin`: 485 / 505 characters, 2 chats of about 6 messages each, 24 modules (first 3 enabled), `nonChatScale` 0.25, seeds 1634 / 1964, `archiveCharacters` false. No assets (every image field empty), so a character list shows placeholder avatars.
- Character names were then replaced by distinct "Adjective Noun" names (625 pairs, seeded permutation), so name order differs from creation order (the first five of lib505 are Velvet Upland, Quartz Jasper, Orchid Sable, Pebble Upland, Fjord Wren; alphabetical starts Amber Anchor). A sort change is visible in the first screen. chaIds are unique (c806 contract).
- Shape: one entry `database.risudat` (11-byte header, fflate, msgpack), exactly what upstream's `.bin` import reads.
- Self-check (`gen-libs.selfcheck.json`): entry name, header, length framing, character count, 485 / 505 distinct names, names not already sorted, counts (970 / 1010 chats). The c806 sidecars `*.c806.json` carry the generator params and the same sha256.
- This is not the old `m2-mix18k.bin` (its generator was not found; it was a different mix). The 965-character `home-1000-shelf.bin` still exists at `risu-devbatch2\fx` if the shelf shape is wanted.

## 3. f2like.rtb
- No host-side generator makes a 500-character library with 500 assets and a 210 MiB inlay. Instead the surviving original F2.rtb from `risu-devbatch3\fx` was copied byte for byte (sha256 matches that file; the original was an app export). It is the exact S-RTB fixture the earlier rows used.
- Self-check (`f2like.selfcheck.json`, run through the repo's `verifyRtb`, `planRestore` and the memory-store commit): verify ok; sections store2 35 entries 76,503,193 B, assets 514 entries 4,411,261 B, inlays 2 entries 220,201,070 B (`i/f2-inlay-vid.body` 220,200,960 B = 210 MiB); 0 omitted; 500 characters restored.
- It is a store2 file made by a build of the day; it restores on the current build.

## 4. big-unit.rtb and big-settings.rtb (#1786)
Built by the real export writer (`runRtbExportGuarded` over a memory store2 backend, as `utility-conversations-rtb.harness.ts` does) through the scratch harness `repo/Agents/Tools/save-gen/bigunit.harness.ts`. Both verify ok (`verifyRtb`), and the real restore plan and commit give the data back (checked below). Both are plain restorable files; the export rows still need the app (Save tap).
- big-unit.rtb (profile `buildSmall(3)` plus):
  - D1: character 0, chat "Big unit chat", one 18,350,080 B (17.5 MiB) message. Its chat chunk is one store2 unit; the `u/` entry holding it is 18,350,204 B (over the 16 MiB buffer limit, so the export streams it). Restore check: message length equal.
  - D2: 20 iris side records of 1 MiB; the `s/iris/data.jsonl` entry is 20,972,060 B (over 16 MiB). Restores into the iris side store. The app has to read them back through its iris store: untested on a device.
  - D3: character 1 has 4 extra chats of 24 messages x 256 KiB: 25,165,824 B of chat text, every message far below 16 MiB, so a bulk chats export of that character holds a chats payload over 16 MiB. Restore check: byte total equal.
  - Run D1 with the knob `risu-measure-rtb-block=main` first, then the worker, exporting after restoring this file (full .rtb export includes D1 and D2). D3 is the character bulk export of character 1 (its chats) after restore.
- big-settings.rtb (D5): `buildSmall(3)` with `customCSS` a 18,350,086 B CSS block comment (cheap for the page to parse). After restore, the settings-only export carries that value. Its store2 unit is also over 16 MiB (18,352,320 B), so a full export streams it too. The restore check read the customCSS length back equal.
- Must be done in-app (cannot be an import fixture): D4 (page hidden during the stream: press HOME during an export of big-unit.rtb's state) and every export itself. D2's restore is the one step with no host proof of the in-app read side.
- Caveats: text is seeded words (compresses about 3x, so the deflate output is far smaller than the input; real incompressible data would be larger); the unit sizes are 17.5 MiB, not far over the 16 MiB limit.

## 5. assets20k.bin (#1956)
- `Agents/Tools/save-gen/synth-bin-gen.mjs --scale assets-only --seed 1956 --assets 20000 --asset-bytes 256-512` on a scratch copy patched with one added line (env `SYNTH_ONE_HOLDER=0`: the generator spreads additional assets over characters by lognormal weights; the patch puts all 20,000 on character 0, "Synthetic 0"). The repo is unchanged. The sidecar `assets20k.bin.manifest.json` (3.6 MB) is the generator's verify manifest.
- Self-check (`assets20k.selfcheck.json`, `check-assets20k.mjs`): 20,027 entries (20,026 assets + `database.risudat`), file framing ends exactly at the end, 20 characters, character 0 holds 20,000 additionalAssets (labels extra0..extra19999, png and other extensions), total 20,000. Asset bodies are 256 to 512 B (valid tiny PNGs or random bytes).
- Open character 0 and its Additional Assets table to see the old 12.6 s open.

## Method notes
- The worktree has no node_modules and is read-only. A scratch copy of `src`, `Agents/Tools`, `patches` and the root config is at `repo/` with `node_modules` junctioned to `C:\Projects\RisuAI\node_modules` while running (junction removed afterwards; recreate with `New-Item -ItemType Junction -Path repo\node_modules -Target C:\Projects\RisuAI\node_modules`).
- Vitest ran as `node node_modules/vitest/vitest.mjs run --config Agents/Tools/vitest.fx.config.ts <harness>` from `repo/` with `TEMP` and `TMP` at `fx\tmp`, `cacheDir` in the output folder, `NODE_OPTIONS=--max-old-space-size=8192`, `FX_GENERATE=1`, `FX_OUT=<fx folder>`. No pnpm, no dev server needed.
- Re-run: gen-libs.mjs (`node gen-libs.mjs` from this folder), the assets20k command above, and the two harnesses (`bigunit.harness.ts` writes the `.rtb` files with `flag: 'wx'`, so delete the old ones first).
