# saf-spike (opt-in measurement tool, #2126)

Throwaway SAF tree harness used for `Agents/Findings-2026-12-16-saf-tree-spike.md`. It is a standalone Android package (`dev.risu.safspike`), not RisuTanium app code, and no CI job builds it. Synthetic data only; Note 9 pool by lease through the workflow-control verbs, every adb call through `adbg`.

- `build.ps1 -OutDir <abs dir outside the repo>`: builds a debug-signed APK with aapt2, javac, d8 and apksigner (no Gradle). Needs `ANDROID_HOME`, build-tools 36.0.0, platform android-36 and the Gradle-managed JDK 21 path hard-coded in the script.
- `src/dev/risu/safspike/MainActivity.java`: one Activity driven by `am start ... --es cmd <pick|status|release|info|run>`; `run` takes `--es p <base|fill|list|read|stat|resolve|rename|sem|large|probe|case|deletefiles|deletedir|cleanup>` plus `--es dir`, `--ei n`, `--ei size`, `--ei mb`, `--ei bufkb`, `--ez sync`. Results append to `<externalFilesDir>/results.log` and logcat tag `SAFSPIKE`.
- `drive.mjs`: host driver that runs a phase plan through the guard and waits for each `DONE run` line.

Never install it over the release candidate (different package, so it cannot), pick only a dedicated empty folder (never a volume root or Download), and remove it with `uninstall dev.risu.safspike` when done.
