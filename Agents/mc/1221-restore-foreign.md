### MC-6930 — #1221, 2026-12-02: an .rtb restore spares newer-version (foreign) ChroMemory vector folders

Maintainer, 2026-12-02, via lane A (option B of #1221): the restore clear of `derived/chromemory-vectors/` deletes only readable and damaged folders and stray prefix keys. A folder whose head carries `v >= 2` (a newer build's, unreadable here) survives. This revises MC-4391 Q5 ("a restore clear deletes foreign folders too") in light of MC-350 item 3 (data a later build cannot read is kept, never overwritten). The implementation is `vectorOps.clear` in `src/ts/drive/rtb/sideStores.ts`, which classifies with `listFolders`; no store2 format, Rust or `.rtb` row change.

### MC-6931 — #1221, 2026-12-02: a backup folder under a surviving foreign seg is skipped and named

Default taken under MC-6930 (sub-decision a): when the backup carries a record whose seg equals a spared foreign folder, the record is skipped (`SideSkip` reason `foreign-folder`), so the newer bytes are kept. The result is `ok` with a non-empty `skipped`, which `sideResultIsNamed` already reports in the completion notice under the section name. No new string and no new locale key.

### MC-6932 — #1221, 2026-12-02: the permanent .bin export warning for surviving foreign folders stays

Default taken under MC-6930 (sub-decision b, MC-4394): the `.bin` export warning (`vectorsPresent`) keeps firing while a foreign folder survives; the probe is unchanged.

### MC-6933 — #1221, 2026-12-02: the silent absent wipe of the readable cache stays silent

Default taken under MC-6930 (sub-decision d): MC-4391 Q2 and test G5 keep an `absent` row clearing the readable and damaged cache without naming it in the notice. G5 now also asserts that a foreign folder survives it.
