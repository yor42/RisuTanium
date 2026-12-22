# #2578 Cargo.lock diff (auto-launch 0.6.1)

Resolved with `cargo metadata` after the Cargo.toml edit, without `--locked` and without `cargo update`; then `cargo check --all-targets --locked` passed (Finished, exit 0).

## Added `[[package]]` entries

| package | version | note |
|---|---|---|
| auto-launch | 0.6.1 | deps: dirs 6.0.0, os_info, smappservice-rs, thiserror 2.0.21, windows-registry 0.6.1 |
| dirs | 6.0.0 | beside the existing dirs 7.0.0 (MC-14721); `cargo tree --target all -i dirs@6.0.0` shows only auto-launch uses it |
| smappservice-rs | 0.1.3 | macOS only |
| objc2-service-management | 0.3.2 | macOS only |
| objc2-security | 0.3.2 | macOS only, dependency of objc2-service-management |

`risuai` gains the dependency `auto-launch`.

## Changed lines in existing entries

Five dependency lists (tauri, tauri-build, tauri-plugin-updater, tray-icon, wry) change `"dirs"` to `"dirs 7.0.0"`: disambiguation only, forced by the second dirs version. No existing package changed version. os_info, thiserror 2.0.21 and windows-registry 0.6.1 were already locked.

Totals from `git diff --stat src-tauri/Cargo.lock`: 64 insertions, 5 deletions.
