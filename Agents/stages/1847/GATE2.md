[APPROVE]

# Gate 2: #1847, tauri-plugin-updater ~2.13.1 -> ~2.14.1 (zip 4.6.1 -> 9.9.0)

Reviewer: opus-reviewer (fresh instance), dispatch 1847-g2b, 2026-12-12.
Changed contract: security boundary of the desktop updater. The minisign check of the downloaded bytes must run before any zip extraction or install, and a missing or bad pubkey must fail closed and stay silent.

## Summary

No findings. Every acceptance point in the brief holds against the resolved registry source and the staged diff:

- `verify_signature` still runs before every `install_inner` (and so before `extract_zip`). 2.14.1 makes this stricter: `Update::install` now verifies too.
- 2.14.1 adds no network call, no feature, no command and no permission.
- `tauri` is still 2.12.7.
- `zip` 9.9.0 and its three new crates resolve only on the Windows target.
- The lock diff contains only the named changes.
- The parity test holds and catches both mismatch directions (mutants below).
- The JS API the app calls has the same type surface.
- 9.9.0 is at or above the fixed versions of alerts 214 (9.0.5), 215 and 216 (9.0.0).

## Snapshot reviewed

- Worktree `C:\Projects\RisuAI\.claude\worktrees\1847`, HEAD 7ececffd4. During the review the session staged the change, so the reviewed diff is `git diff --cached`: package.json, pnpm-lock.yaml, src-tauri/Cargo.toml, src-tauri/Cargo.lock, plus the new Agents/mc/1847.md and Agents/stages/1847/STAGE_HANDOFF.md. Nothing is unstaged.
- origin/main is now 4a0349ac6. `git diff --stat 7ececffd4 origin/main` over package.json, pnpm-lock.yaml, Cargo.toml, Cargo.lock, tauri.conf.json, capabilities/ and src/ts/update.ts is empty, so main has not moved on any file this change depends on.
- Registry sources: `C:\Users\yor42\.cargo\registry\src\index.crates.io-1949cf8c6b5b557f\` tauri-plugin-updater-2.13.3, tauri-plugin-updater-2.14.1, zip-9.9.0, base64-0.23.1.
- npm: the 2.13.1 copy from the main checkout's node_modules/.pnpm, and the 2.14.1 copy from the worktree's node_modules/.pnpm (worktree node_modules is a real directory, package.json version 2.14.1).

## Findings

None (SUBSTANTIVE: 0, EDITORIAL: 0). There was no previous round, so no rebuttals to rule on.

Observation, not a finding: STAGE_HANDOFF.md says "Base: origin/main 7ececffd4". That was true when the branch was cut; origin/main has since moved to 4a0349ac6, with no overlap on the touched files. It needs no change.

## Evidence

### 1. Updater crate diff, 2.13.3 vs 2.14.1 (executed: `diff -rq`, `diff -u`)

- `diff -rq` lists only these differing files: .cargo_vcs_info.json, CHANGELOG.md, Cargo.lock, Cargo.toml, Cargo.toml.orig, api-iife.js and src/updater.rs.
- Identical between the two versions: src/commands.rs, src/lib.rs, src/config.rs, src/error.rs, build.rs and permissions/.
  - So the command list, the generated permission sets (`updater:default` included) and config parsing (`pubkey`, `endpoints`, `requireSignedVersion`, `windows.installMode`) are unchanged.
- The `[features]` blocks are byte-identical (`diff` printed FEATURES-IDENTICAL). Defaults are still rustls-tls, system-proxy and zip.
- Cargo.toml dependency changes: base64 0.22 -> 0.23; the Windows-only `zip` 4 -> 9, still `optional = true, default-features = false`; dev-dependency tauri adds feature "test" (dev only).
- The full src diff is kept at `C:\Users\yor42\AppData\Local\Temp\1847-g2-srcdiff.txt` (849 lines).

### 2. The signature check still precedes install and extract (traced in 2.14.1 src/updater.rs)

- `download` (line 819): after the body is read, it calls `self.verify(&buffer)?` at line 891 and only then returns the bytes.
- `verify` (line 902) calls `verify_signature(bytes, signature, pubkey, version, require_signed_version)`. The function itself (lines 1893-1917) is unchanged in the diff: it base64-decodes and parses the pubkey, then the signature, then calls `public_key.verify(data, &signature, true)?`, then `verify_signed_version`.
- `install` (lines 921-925) now calls `self.verify(bytes)?` before `install_inner(bytes)`. In 2.13.3 it went straight to `install_inner`. This makes the boundary stricter.
- `download_and_install` (line 933) calls `self.download(...)` (verified) and then `install_inner(&bytes)` at line 940.
- Grep for `install_inner(` returns exactly two calls, at lines 924 and 940, both after verification. The rest are the cfg definitions at lines 945, 1009, 1213 and 1486.
- The Windows `install_inner` (line 1009) calls `self.extract(bytes)` first, and that dispatches to `extract_zip` (lines 1121-1141). Zip parsing therefore runs only on verified bytes.
- The app path: update.ts calls `update.downloadAndInstall()`, which invokes the `download_and_install` command (commands.rs:162-208, unchanged), which calls `Update::download_and_install` (verified as above).

### 3. No-key and bad-key behaviour (traced)

- `verify_signature` is unchanged. An empty or invalid pubkey fails at `base64_to_string` or `PublicKey::decode` and returns Err before any install, so the update fails closed.
- `requireSignedVersion: true` in tauri.conf.json (line 50) still goes through the unchanged config.rs and `verify_signed_version`.
- Silence on the app side: in update.ts, `check()` runs in a try/catch that only logs to the console. A `downloadAndInstall` failure gives an alert only after the person chose Install, which is the existing behaviour.
- The upstream test `verifies_cached_bytes_and_rejects_tampering` covers a wrong key, a wrong signature, a tampered payload and an invalid signature string. Reasoning only: I did not run the crate's tests.
- One behavioural change in `check`: a release that is not an update now returns `None` before the target lookup. In 2.13.3 it raised TargetNotFound. The app is silent in both cases (rejection caught versus null return).

### 4. No new network call (traced)

- The added code is `restore_update` (documented "without making a request"; it builds an `Update` from cached JSON), `verify` (local), a `log::warn!` when the download URL is not https (log only, no request), `shell_execute_error` (Windows error mapping) and AppImage pre-checks (Linux, local).
- The app's endpoint and download host are GitHub https (tauri.conf.json line 49), so the new warning does not fire.
- The app does not call `restore_update` or `verify`. The JS bindings do not expose them, and commands.rs is unchanged.

### 5. Capabilities (traced)

- src-tauri/capabilities/desktop.json:13 grants `updater:default`.
- The permissions/ directory is identical between 2.13.3 and 2.14.1 (`diff -ru` printed nothing), so the grant's meaning is unchanged.
- src-tauri/src/lib.rs:891 still registers `tauri_plugin_updater::Builder::new().build()` on desktop only.

### 6. Dependency graph (executed in the worktree's src-tauri, `cargo tree --locked --offline`)

- `-i zip --target all`: zip v9.9.0 <- tauri-plugin-updater v2.14.1 <- risuai.
- `-i zip` with `--target x86_64-unknown-linux-gnu`, `aarch64-linux-android` or `aarch64-apple-darwin`: "nothing to print" each time.
- `-i typed-path --target all` and `-i constant_time_eq --target all`: only under zip 9.9.0.
- `zeroize_derive`: present under `--target all`, via the zeroize feature on the Windows graph. Under the linux-gnu and android targets: "nothing to print". So it is Windows-only too (edition 2021, resolver 2).
- `-e features -i zip --target x86_64-pc-windows-msvc`: enabled only through the updater's default "zip" feature.
- `-p tauri --depth 0`: tauri v2.12.7.

### 7. Lock diff content (read in full from `git diff --cached`)

- Cargo.lock: removed arbitrary 1.5.0 and derive_arbitrary 1.5.0; added constant_time_eq 0.6.2, typed-path 0.13.0 and zeroize_derive 1.5.0; zeroize 1.9.2 gains the zeroize_derive dependency; tauri-plugin-updater 2.13.3 -> 2.14.1 with a new checksum and base64 0.22.1 -> 0.23.1; zip 4.6.1 -> 9.9.0 with new edges to constant_time_eq, getrandom 0.4.4, libc, nix, typed-path, windows-sys 0.61.2 and zeroize (all already in the lock).
  - Nothing else changed.
  - base64 0.23.1 was already locked, and the 0.23 release notes leave the `general_purpose::STANDARD` engine's decoding as it was. 0.23 adds separate SIMD engines that the updater does not use.
- pnpm-lock.yaml: only the importer specifier/version, the package resolution integrity and the snapshot key for @tauri-apps/plugin-updater 2.13.1 -> 2.14.1, still depending on @tauri-apps/api 2.12.1.

### 8. Alerts (executed: `gh api repos/yor42/RisuTanium/dependabot/alerts/{214,215,216}`)

| Alert | Advisory | Vulnerable range | First patched |
|---|---|---|---|
| 214 | GHSA-m665-v7pm-7grj | <= 9.0.4 | 9.0.5 |
| 215 | GHSA-q7v9-x93c-xqv3 | >= 1.3.0, < 9.0.0 | 9.0.0 |
| 216 | GHSA-8hxf-qr8p-62x4 | >= 0.6.0, < 9.0.0 | 9.0.0 |

All three are open and point at src-tauri/Cargo.lock. 9.9.0 is outside every vulnerable range.

### 9. JS API (executed: diff of dist-js between 2.13.1 and 2.14.1)

- index.d.ts: identical (rc=0). package.json: identical apart from the version.
- index.js: headers are now converted without changing the caller's options and passed as `headers: toRustHeaders(options?.headers)`. Without headers that is `undefined`, which JSON drops, so the Rust side gets `Option::None` as before. `download` also releases the bytes of a previous download.
- The command names `plugin:updater|check`, `download`, `download_and_install` and `install` are unchanged. The api-iife.js change is the same edit.
- The app imports only `check` (src/ts/update.ts:15-17) and uses `check({ timeout })`, `update.currentVersion`, `version`, `body`, `downloadAndInstall()` and `close()`. All are unchanged. No other src file imports the package; the two test files mock it.

### 10. Tests and mutants (executed)

- Worktree: `node node_modules/vitest/vitest.mjs run src/ts/tauriVersionParity.test.ts src/ts/update.test.ts src/ts/update.android.test.ts` gave 3 files and 70 tests, all passed. The session's "74 tests in 4 files" includes one more file than I ran.
- Parity mutants were run in scratch on copies of package.json, Cargo.toml, Cargo.lock and the test file, with node_modules as a junction to the worktree's:

| Run | Result |
|---|---|
| Baseline | 3/3 pass |
| Mutant A: npm 2.13.1 against crate ~2.14.1 | 2 fail ("expected '2.14' to be '2.13'" on both the range and the locked entry) |
| Mutant B: lock 2.13.3 against npm 2.14.1 | 1 fails ("locked tauri-plugin-updater 2.13.3 ... expected '2.13' to be '2.14'") |

- The parity test is a compatibility guard: it passes before and after the bump. The mutants show it catches a mismatch in either direction.
- Not re-run by me: `cargo check`/`cargo test --locked` (session-reported 957+5) and `pnpm check`. The change touches no TS or Svelte source, and the d.ts is identical.

## Fact-check of records (Agents/mc/1847.md, STAGE_HANDOFF.md)

Every claim matches the evidence above: versions, the new and removed crates, zip only under the Windows target, tauri 2.12.7, and the alert thresholds. The "Owed rows" (Windows updater smoke; the install leg waits for the first signed release, #515) are disclosed as not run. That is fine for a lock bump; no native install was exercised here either.

## Open items

- Native behaviour is reasoned from source, not executed: no Windows install or extract was run. The install leg remains an owed row, as the session already records.
- After merge, confirm that alerts 214, 215 and 216 close (the session already plans this).

## Artifacts (outside the repository)

- C:\Users\yor42\AppData\Local\Temp\1847-gate2.md (this file)
- C:\Users\yor42\AppData\Local\Temp\1847-g2-srcdiff.txt (updater.rs diff, 2.13.3 vs 2.14.1)
- C:\Users\yor42\AppData\Local\Temp\1847-g2-lockdiff.txt (empty: written before the session staged the change; superseded by the cached diff)
- C:\Users\yor42\AppData\Local\Temp\1847-g2-mut\ (scratch copies used for the mutants; restored to the unmutated content; node_modules junction removed with `rmdir`, target checked intact)
