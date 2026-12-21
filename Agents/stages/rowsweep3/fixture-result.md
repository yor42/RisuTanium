STATUS: DONE (both fixtures built and self-checked)

## Summary
Two plain (unsealed) synthetic .rtb files built with the repo's real `writeRtb`. All synthetic, no network, no repo edits. Host free disk after writing: 1113 GB (above the 20 GB floor).

## Files (folder C:\Users\yor42\AppData\Local\Temp\risu-b715\rowsweep3\fx)
| file | bytes | asset entries | stored / deflated | asset body bytes (4096..16384 each) | zip entries | SHA-256 |
|---|---|---|---|---|---|---|
| pilot.rtb | 313,442,579 | 30,000 | 30,000 / 0 | 307,178,796 | 30,029 | f7089cdc3d0d285afc3e25430ff1482de6f4848df3183c3f89cd89fb4dd86b94 |
| long.rtb | 2,089,491,008 | 200,000 | 200,000 / 0 | 2,047,867,207 | 200,029 | 9ceec44d1ada6574190761977d48b8ad0357c663a42304e6e607a447d91a68df |

Counts and hashes also in manifest.json. Asset names are `a/<sha256 of body>`; bodies are seeded xorshift32 words, incompressible, so entries are method 0 (STORED). Seeds: pilot 1337, long 4242.

## Generator
- Existing, unmodified, in the worktree: C:\Projects\RisuAI\.claude\worktrees\rowsweep3\Agents\Tools\save-gen\rtbAssetsFixture.harness.ts. It streams the real writeRtb to a file in 8 MiB writes, so memory is no limit; the 2 GB file took seconds.
- Commands from the worktree: env `RTB_GENERATE=1 RTB_ASSETS=30000|200000 RTB_ASSET_BYTES=4096-16384 RTB_OUT=<dir> RTB_SEED=1337|4242`, then `node node_modules/vitest/vitest.mjs run --config Agents/Tools/vitest.harness.config.ts Agents/Tools/save-gen/rtbAssetsFixture.harness.ts` (exit 0 both; the harness itself asserts verifyRtb kind 'ok').
- Self-check harness (mine, scratch): fx\gen\selfcheck.harness.ts with fx\gen\vitest.check.config.mjs (same mocks, root pinned to the worktree). Logs and results (pilot-check.json, long-check.json) are in fx.

## Verification output (execution)
- verifyRtb on each file via a file RangeSource: kind ok (pilot 130 ms, long 767 ms). Rows: store2 u/ 19 entries / 76,419 bytes, assets a/ as above, inlays 0, 8 side rows with 1 empty entry each.
- Zip census via ZipIndex.entry: every a/ entry method 0; min 4096, max 16384 bytes.
- planRestore: ok in both, 93 frames, newUnits 93. Caveat: it ran over the exporter's own store2 frames (same deterministic rtbWorld and seed), not frames re-read from the file; verifyRtb is the file-level check.
- SHA-256 recomputed with Get-FileHash after the move to final names: match.

## Open items
- Library is the harness's buildSmall(1) store2 world (93 frames), not literally 3 characters (self-check saw 1 top-level character entry). Asset count drives native copy cost; say if 3 characters matter.
- Not run on a device; "Load Backup Locally" acceptance untested here.
