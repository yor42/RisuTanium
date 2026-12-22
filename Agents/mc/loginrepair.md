### MC-15160 — Linux and macOS uninstall leftovers of the login entry are accepted, 2026-12-22

Kind: product ruling

**Maintainer answer** (AskUserQuestion, "Accept as harmless"). After an uninstall the Linux autostart file or the macOS LaunchAgent plist stays behind and points at a deleted app. It starts nothing. No cleanup is built: a deb/rpm remove script runs as root and cannot safely clean each user's home, and a macOS drag-to-Trash has no hook. The Windows NSIS uninstaller already removes the HKCU Run value. Consequence accepted: on Linux a later install elsewhere re-points the leftover entry at its next start (the repair follows the target-missing rule). Related: #2668, MC-14790, MC-14720.

### MC-15161 — windows-registry 0.6.1 becomes a direct Windows dependency, 2026-12-22

Kind: product ruling

**Maintainer answer** (AskUserQuestion, "Yes, direct dependency"). The repair reads the registered HKCU Run value, so `windows-registry =0.6.1` (already locked, used by auto-launch) is declared in `src-tauri/Cargo.toml` under `cfg(windows)`. The only `Cargo.lock` change is one dependency line in the `risuai` package; no package is added or changed. Related: #2668, MC-14721.

### MC-15162 — The stale-path repair skips macOS, 2026-12-22

Kind: scope cut

**Maintainer answer** (AskUserQuestion, "Skip macOS for now"; Gate 1 round 1 F1). A Login Items "Allow in the Background" switch-off cannot be read from the LaunchAgent plist, and rewriting the plist might switch the item back on (unverified, no Mac). The repair therefore never writes on macOS; a moved macOS app stays re-toggle only. Deferred part: reading that disable (or verifying on a Mac that a plist rewrite keeps it) and the macOS branch of the repair. Follow-up issue: #2698. Related: #2668, MC-14790.

### MC-15163 — The stale-path repair rewrites only when the target is missing and the entry is enabled, 2026-12-22

Kind: product ruling

**Maintainer rule from issue #2668 and MC-14790.** At each desktop start the login entry is rewritten to the running copy only when the entry is enabled and the registered target no longer exists. It is never re-pointed to another existing copy (release, measure or second install), a desktop-level disable is never undone, and only the per-user entry is touched. Design choices of this session, not ruled by the maintainer: the entry counts as ours only when its stored text is byte-identical to what the app writes, the running copy and the target's volume must exist, and debug and measure builds never repair. Related: #2668, MC-14790, MC-14791.
