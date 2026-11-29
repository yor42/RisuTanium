# PC crate build proof for aarch64-linux-android (#1011 Slice 0, item 4) - 2026-11-30

Result: PASS. `sha2`, `flate2` (default miniz_oxide backend), `crc32fast` and `memmap2` compile AND link into an `aarch64-linux-android` cdylib (ELF e_machine 0xB7 = AArch64) with the same toolchain the APK build uses. No device, no network except the crates.io fetch of memmap2.

Method (scratch, outside every repo): crate at `%TEMP%\risu-1011\cratebuild` (own Cargo.toml and fresh Cargo.lock, nothing added to main's dependencies), `cargo build --release --target aarch64-linux-android`, linker and CC = NDK `aarch64-linux-android24-clang.cmd`, AR = `llvm-ar.exe`. Lib body calls `Sha256::digest`, `crc32fast::hash`, `flate2::write::DeflateEncoder`, `memmap2::Mmap::map`, so the symbols are linked, not just parsed. Built in 5.3 s; output `libcratebuild.so` 463,424 bytes.

Environment: rustc 1.98.1, cargo 1.98.1; installed targets include aarch64-linux-android; NDK 30.0.16248370 (`NDK_HOME`); host Windows 11.

Resolved versions in the scratch lock: sha2 0.10.9, flate2 1.1.10, crc32fast 1.5.2, miniz_oxide 0.9.1, memmap2 0.9.12 (new), libc 0.2.191. Main's untracked `src-tauri/Cargo.lock` (read-only copy at the main checkout) already resolves sha2 0.10.9, flate2 1.1.10, crc32fast 1.5.2, miniz_oxide 0.8.9 and 0.9.1, libc 0.2.189 transitively; memmap2 is not in it. So only memmap2 would be a new crate, and the other three are already compiled into the app for Android today (INFERRED from the lock file, which is untracked: whether the APK resolves the same versions is not shown).

Limits: build proof only. It does not show runtime behaviour on the Note 9, throughput, or that mmap over a SAF descriptor works. A Cargo.lock for the real APK was not used. Not claimed: any speed.
