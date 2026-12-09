# Findings 2026-12-09: Tauri asset compression A/B and `tiktoken-rs` (#1633, T9 of #1619)

Raw files: `%TEMP%\risu-1633\` (`run\` holds `cold-{on,off}-rN-1.json` and `.logcat.txt`, `warm-{on,off}-rN-{1,2}.json`, `A1-result.md`, `A2-result.md`, the sign-install results; `build-on\` and `build-off\result.json`; `an.mjs`; `Cargo.lock.on`). Ranges are min-max. Perf bars are soft (MC-7895). Confidence: MEASURED = read from the raw files of this run; INFERENCE = reasoned, not measured.

## Conditions

- Code: origin/main `2afae710e`, two MEASUREMENT builds (`VITE_RISU_MEASURE=1`, release kind, re-signed with the persistent test key; not for the release key) from detached worktrees `apk-1633-on` and `apk-1633-off`. The only difference is `src-tauri/Cargo.toml`: `off` sets `default-features = false` on `tauri` and lists the other default features by hand (`wry`, `common-controls-v6`, `dynamic-acl`, `x11`, `dbus`), dropping only `compression`. `Cargo.lock` of the `on` build was copied into the `off` worktree, so both resolve identical crates.
- Unsigned APK SHA-256: on `213886B8...F38C` (85,747,022 bytes), off `B711E540...ADD5` (212,480,798 bytes). The device `base.apk` hash was read back after the last install of each variant and equals the sign-install result (A1 and A2 reports).
- Hardware: Samsung Galaxy Note 9 SM-N960N, Android 10, WebView 156.0.8078.47, **phone 1** (`...f3cde9193f7ece`) with the synthetic `small` fixture (Home "Characters (" about 51), 31.6-32.7 C, Wi-Fi off (net-status), leases released clean. This is a smaller library than the 965-character one of T0a/T0b/S1 on phone 2, so absolute values are lower than those findings; only the on/off difference is claimed.
- Method: same anchors as T0b (MC-9770): cold = ActivityManager `START u0` (logcat epoch) to the `loadedStore-set` mark; warm = reload `timeOrigin` to the mark. Ten rounds interleaved on, off, on, off, ... (ABAB): each round re-signs and installs the variant over the previous one (`install -r`, data kept), runs one discarded cold launch, one recorded cold cell and two recorded warm cells, behind a thermal gate (at most 34.0 C and at most 1.0 C above the first reading). Cold n=5 and warm n=10 per variant.

## 1. Resolved versions and mechanics (MEASURED)

- The APK build worktree has no `src-tauri/Cargo.lock` (the file is gitignored), so each build resolves its own lock: **tauri 2.12.7, tauri-utils 2.10.4, tauri-macros 2.7.6, brotli 9.1.5**. The main checkout's untracked lock (2.12.1, 2.10.1, used by the T0a premise row) is older; the mechanics are the same in both: `compression` is a default feature of `tauri` (`Cargo.toml` `default = ["wry", "compression", ...]`), it enables `tauri-macros/compression` and `tauri-utils/compression`, the embedded assets are brotli-compressed at build and decompressed per request (`tauri-utils` `assets.rs`, `#[cfg(feature = "compression")]` around `brotli::BrotliDecompress`).
- `cargo tree -e features -i tauri-utils --edges normal,build --target aarch64-linux-android` on the `off` tree lists no `compression` edge; with dev-dependencies included it does, because `[dev-dependencies] tauri = { features = ["test"] }` keeps the default features for `cargo test` only. A release or APK build compiles no dev-dependencies, and the 126.7 MB growth of `libalib.so` (82,830,384 to 209,564,160 bytes, read from `unzip -l` of the two APKs, not kept as a raw file) shows the assets were embedded uncompressed.
- `tiktoken-rs`: declared in `src-tauri/Cargo.toml` and used nowhere (`grep` over `src-tauri` `.rs` and `src`: no `tiktoken_rs`; the JS `@dqbd/tiktoken` in `package.json` is a different package). Removed in this PR. `cargo tree --offline --target aarch64-linux-android` still resolves after the removal; the desktop targets could not be resolved offline here, which is a limitation, but nothing references the crate.

## 2. Boot cells (MEASURED; ms, median (range))

| quantity | compression on | compression off | off minus on |
|---|---|---|---|
| cold, intent to `loadedStore-set` (device clock), n=5 | 1922 (1863-2058) | 1884 (1853-1902) | -38 |
| cold, `timeOrigin` to `loadedStore-set` | 1504 (1445-1610) | 1453 (1430-1468) | -51 |
| cold module graph (`main-body-start`) | 1023 (990-1068) | 1000 (997-1015) | -23 |
| warm, `timeOrigin` to `loadedStore-set`, n=10 | 1401 (1287-1661) | 1347 (1245-1473) | -54 |
| warm module graph (`main-body-start`) | 970 (865-989) | 915 (860-988) | -55 |
| cold / warm first contentful paint | 660 / 768 | 620 / 716 | -40 / -52 |

Readings:
- Off is faster in every row, by about 40-55 ms (2-4%). The ranges overlap in every row, so with n=5 and n=10 on this phone the gain is at the edge of what resolves (plan R-4: gains under about 100 ms). The direction is consistent across rows (module graph, paint, mark), which supports a real but small effect; the size is not pinned down.
- This is smaller than the plan's INFERENCE of "tens of ms" only in its upper end; the lower bound holds.
- The cost: APK 212.5 MB against 85.7 MB (+126.7 MB, 2.5x), and the installed size grows by the same amount.
- Not measured: low-end or thermally loaded phones, the 965-character library, desktop builds.

## 3. Decision (D6)

The maintainer chose **leave compression on and drop the lever** (MC-9870) after seeing these numbers. Only the unused `tiktoken-rs` removal changes build config.
