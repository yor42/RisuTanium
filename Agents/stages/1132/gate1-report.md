[EDITORIAL]

# Gate 1 report, #1132 (no-go plan), reviewer: adversarial-reviewer

## Summary
The NO-GO holds. I found no decision-critical claim that is wrong. Corrections are wording only (below). Method: reading primary source and cited Findings in worktree C:\Projects\RisuAI\.claude\worktrees\1132-rust-hash and the cargo registry. Nothing was executed (reasoning only); no repo file touched.

## Claims
1. VERIFIED. nativeImportPlan.ts planAsset: `const key = 'assets/' + name` (~line 90). native_import.rs:162-164 `digest: u64`, :326 `name_digest(&RandomState, name)`, :677 digest of the name. grep sha2/sha256 in src-tauri/src: 0 matches (asset_batch.rs included).
2. VERIFIED, no missed write-path hash. globalApi.svelte.ts:395 `await sha256Hex(bytes)` runs before noteAndSettleAssetWrite (:407), `has` (:418) and write. :583-588 pure-JS `Sha256` update then `await writer.write`. The writer (tauriByteTransport.ts:398-406) awaits the flush of the previous pending piece only, so the hash of piece N+1 runs while nothing is in flight: serial, as the plan says. Full grep of sha256Hex/new Sha256/subtle.digest in src/ts non-test: extra sites are risuSave.ts:32 (remote block, small, subtle), filesystemclient.ts:834 (MCP), archive fixtures (tests). None is a large write-path hash. The only extra site is Studio assetHashJob (read path), which the plan already lists as Open item 3.
3. VERIFIED, with one transport caveat. Android is base64 only: the raw `write_chunk_raw` path is gated on `kind === 'desktop'` (tauriByteTransport.ts:311), `sendBase64` at :337-342. My recompute at 64 MiB: hash 0.58 s (110 MiB/s) to 0.82 s (78 MiB/s); transport 4.9 s (77 ms/MiB, export loop) to 12.3 s (192 ms/MiB, async-measurements row 2). Share = 0.58/(12.3+0.58)=4.5 % up to 0.82/(4.9+0.82)=14.3 %. This matches the plan's 5-14 %. The two transport figures come from different loops (SAF export; missing-command 1 MiB invoke), which plan R1 already says.
4. VERIFIED, the plan is right. large-save-301.md:9 "Phone not measured", :22 hardware is the i9 PC, :24 "Chrome ... CPU profile: debug build, p1" (PC Chrome via launch-chrome.mjs, port 9511). Feasibility line 32 and line 72 ("Note 9 debug-build profile") are wrong. I found no Note 9 profile of #301 in that file. UNSUPPORTED on the other side: whether another file holds a phone profile (I only checked the cited file).
5. VERIFIED, and the brief's hypothesis is refuted. sha2-0.10.9/src/sha256.rs cfg_if: aarch64 uses the hardware module only under `all(feature = "asm", target_arch = "aarch64")`; otherwise `soft`. sha256/aarch64.rs does runtime `cpufeatures::new!(sha2_hwcap, "sha2")` and falls back to soft, but the module is not compiled without `asm`. No `target_feature` auto-path exists. `asm = ["sha2-asm"]`, `asm-aarch64 = ["asm"]` (Cargo.toml features). Nuance the plan omits: the `asm` feature also pulls the sha2-asm C/asm crate as a dependency, which is a build-proof item (P2). Cargo.lock (untracked, C:\Projects\RisuAI\src-tauri) has sha2 0.10.9 and ring 0.17.14 (:3534) and no sha2-asm. Android reqwest uses `rustls-tls` (src-tauri/Cargo.toml:51-52), so ring is the Android TLS backend. sha2 is not a direct dependency (no src-tauri/src use). ring's ARMv8 SHA path remains INFERRED; the plan labels it so.
6. VERIFIED. saveAssetFromPieces is page-driven: the `for` loop on the page iterator and per-chunk `invoke`. The pieces source (zip/card/blob iterators) is JS. A Rust hash through `digest_chunked` would still depend on page-driven chunk writes first, so the screen-off outcome is unchanged. No native-driven part in this path.
7. No real gain lost. Studio "Check bytes" is a read path reading assets across the bridge only to hash: the one genuine candidate, already parked as Open item 3 (not dismissed). The rtb CRC and unitDigest are sync in JS; the plan's bridge argument holds (a 2.7 MB unit costs 24-35 ms JS versus about 200-500 ms to ship it). inlayBackupCodec.ts:66 is a read-path hash of inlay bytes only.

## Findings
- EDITORIAL (known-limitation): the plan's header cites "orchestrator fact 3" and the feasibility note claims a Note 9 profile. Record the correction in the feasibility Findings (line 32 and line 72) so it is not repeated. The plan already says so (Open item 2).
- EDITORIAL (known-limitation): premise table says "sha2 software core ... REOPENED"; it should now be VERIFIED, with the added note that enabling `asm` adds the sha2-asm native dependency (NDK build unproven).
- EDITORIAL (known-limitation): the Stage-B claim "hashing out of scope" rests on stages/1033/PLAN.md:34, which I did not reread. The source facts in claim 1 stand independently.
- EDITORIAL: plan line 5 says the PLAN write was refused. It should be copied into the worktree by the orchestrator.

## Simpler path
None found. Option A (close as not planned) is already the simplest. If any native hashing is wanted later, put it inside a native importer or Studio check, not a new write-path command.

## Limitations
Note 9 numbers are inherited, not re-run. Not executed: cargo tree and a build. No rebuttals from a previous round.
