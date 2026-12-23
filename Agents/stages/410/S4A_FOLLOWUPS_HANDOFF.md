# #410 stage handoff: S4a follow-ups batch (#2778, #2779, #2780, #2781)

Written 2026-12-23 (MC-3621). Read this file, `PLAN-S4af.md` (r2), `S4a_HANDOFF.md` and the repository, not earlier transcripts. Branch `claude/sync4af`, base origin/main d0b2c0119, one PR, two commits (A: Rust and the TS lockstep, B: the fold and the TS rows) plus records.

## Completed

- **#2778** The pull's probe walks a key's ancestors. A file, a dangling link, a link to a file or a Windows device path on the way, and a link at the key, answer `cannot-hold`, so the pull stops before `pull_begin` (MC-15630). A live link is listed and is replaced as before; a link to a folder as an ancestor and a missing parent stay `absent`. A failed `symlink_metadata` is classified by one pure seam (`leaf_answer_of`, `link_answer_of`).
- **#2779** Windows device names: the probe answers `cannot-hold` where this host maps a path segment to a `\.\` device path (MC-15631). `keyRules.ts` and the Rust key mirrors are unchanged, so upstream data keeps restoring. The collision fold is now NFD, lower case, NFC, then final sigma to sigma (MC-15632); no Rust mirror of the fold exists. The issue's `U+017F` / `U+0131` premise is refuted on this NTFS volume (no join); the real deltas were final sigma and letter plus combining mark.
- **#2780** A2: `stage_objects` makes the snapshot's stage directory and flushes the folder directory, `sync-stage` and local, in that order, after the key and order checks (a failed flush never fails the request). A4: `run_recover` reclaims the stage directories of other folders, each by its own kept record (kept pull pending kept; Damaged, Newer, unreadable and links untouched).
- **#2781** Killing rows for MA19-j, ENAMETOOLONG-d, MA21-g/i, MA82-c; the TS empty-family guard (`replyFamily`); an X7 arm that kills MA110 and the BIGPARENT label; the Layout and S4-RANGE amendments appended to `PLAN-S4a.md` ("S4af amendments").
- Vectors: `syncVectors.json` regenerated (one case 0 to 3, two names); the TS FolderModel follows the Rust probe.

## Maintainer rulings (all `Kind: product ruling`, `Agents/mc/sync4af.md`, block 15630..15639, 15633..15639 unused)

MC-15630 (file or dangling link on the key's path stops the pull; live link unchanged), MC-15631 (device names stop only where the host treats them as devices), MC-15632 (NFD fold with sigma; amended after Gate 1 r1 found NTFS joins letter plus combining mark).

## Gate record

| Gate | Reports | Result |
|---|---|---|
| Gate 1 r1 | `S4af-gate1-r1.md` | REJECT (Linux walk NotADirectory to io; fold misses combining-mark pairs) |
| Gate 1 r2 | `S4af-gate1-r2.md` | EDITORIAL |
| Gate 2 r1 (opus-reviewer) | `S4af-gate2-r1.md` | EDITORIAL (two doc fixes, applied) |

Implementation reports (coder hand-backs, not evidence): `S4af-impl-a.md`, `S4af-impl-b.md`.

## Tests

- `cargo test --lib --locked sync_folder`: 379 passed, 1 failed, 1 ignored. The failure, `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape` (key `assets/a:b.png`), fails identically on origin/main on this Windows host (Gate 2 reproduced it on a base extract); it passes on Linux CI.
- `vitest run src/ts/drive/sync`: 23 files, 631 passed. A broader run (`src/ts/drive`, `src/ts/storage/tests`, `src/ts/rtb`): the only failures are host flakes in storage tests (`exportJob` ENOSPC rmdir EPERM, `nodeProxyRedirects` server start timeout, `backendTauriPutMeasure` timing, `ffPresetInUse` and `rtbUnitAlone` timeouts); `ffPresetInUse` fails the same on a clean origin/main. PR CI is the full run.
- `pnpm check` (heap 8192): 0 errors.
- Mutants (scratch mirrors): commit A 21 killed, M9c and the `ancestor_step` link `Io` arm argued (needs an unreadable directory), M6 is Linux-only (K1's deep arm runs on Linux CI); commit B M11-M14, MA21-g/i, MA82-c, MA110 killed, MN1/MN2 survive as equivalent (the plan's NFC-of-the-old-fold identity); Gate 2 re-ran 25 Rust and 9 TS mutants, all killed except two harmless extras.
- Windows-only rows (K6 and the `cfg(windows)` link arms) ran on the session host only.
- No device rows, no Android, phone or Tab S9 work.

## Leftovers (disposition)

1. Proposed S4b obligation (scope cut, #2584): a stage read answering `missing` for an oid the pull pending names after a crash should restage it, not stop `io`. A2 lowers the odds. Not filed as an MC (no ruling).
2. Residues 1, 4, 5 of "Key-set residues" stay named limitations; the MAX_PATH `nul` corner stays a known limitation; Win10 device mapping and macOS/APFS fold are UNCERTAIN (no host).
3. #2782 (restore guards on node 26) is unrelated and stays open.
