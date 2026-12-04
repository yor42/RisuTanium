# MC block 7300-7309 (#1154 measure stage: measure-only knobs for device rows R2a, R3, R4, R5, 2026-12-04)

Related: #1154, MC-300, MC-301, MC-350, MC-1666, MC-6620, MC-6621.

### MC-7300 — 2026-12-04, maintainer (AskUserQuestion); build-apk.ps1 gets -MeasureFeature
Question as asked: should build-apk.ps1 get a -MeasureFeature switch so the measure APK with the Rust `measure` feature goes through the existing signing refusal and dist check (run G built it by hand, outside those guards)? Chosen option: "Add -MeasureFeature (Recommended)": a small change in Agents/Tools/device with its own Test-Runner assertions; the phone session builds with one command and keeps the release-key refusal.

### MC-7301 — 2026-12-04, maintainer (AskUserQuestion); an invalid measure knob refuses the import
Question as asked: what should happen when a measure knob in localStorage has a typo (e.g. `risu-measure-native-sync=of`)? Chosen option: "Refuse and note it (Recommended)": any non-empty unrecognised knob value aborts the import before copying, with a `native measure knob invalid` note; the effective knobs are always echoed in the notes. Applies to measurement builds only; a release build reads no knob.

### MC-7302 — 2026-12-04, maintainer (AskUserQuestion); fallback for the measure-only copy command
Question as asked: if Tauri refuses two cfg-gated versions of `native_import_copy`, which fallback keeps the knobs out of release? Chosen option: "Separate measure command (Recommended)": a measure-only command registered under `cfg(feature = "measure")` in lib.rs; the release command signature stays exactly as today. The inert-release-parameter option was rejected. (The two cfg-gated items compiled, so the fallback was not needed.)

### MC-7303 — 2026-12-04, maintainer (AskUserQuestion); E drift across the shared-store arms
Question as asked: rows R1, R4, R2a share the ~221k-file store; each arm adds 5,000 new files (own seed), so E drifts by up to ~15k. Chosen option: "Restate E per arm (Recommended)": accept the drift (under 7%), record E from the held-listing note at each arm, and run R2a last on that store since it adds a `zz/` directory.

### MC-7304 — 2026-12-04, session; knob names and the R5 temp directory (no maintainer question)
Knob keys `risu-measure-native-layout` (`zz` | `shard32`), `risu-measure-native-sync` (`off`) and `risu-measure-native-temp` (`subdir`), wire names `noFileSync` and `tempSubdir`, following the existing `risu-measure-native-*` pattern. The R5 temp directory `risu-measure-tmp/` is left in place after a run; it exists only on a disposable measure store. Every arm uses its own generator seed, because names already in the store are judged present and not written (correction to the single seed in the findings' R1/R4 text).
