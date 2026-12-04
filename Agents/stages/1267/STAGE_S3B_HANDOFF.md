# #1267 stage S3b handoff: skill library import, reads, limits

PR from `claude/1267-s3b`, `Refs #1267`. The plan is `Agents/stages/1267/PLAN.md`: sections 2.2-2.5 and 2.10-2.12, Amendment 2 (2.4, 2.12, 2.5, T37+-T40, M36-M46), Amendment 4 X1, Amendment 5 E2, and checklist G1-G8. The MC entries are in `Agents/mc/1267-s3b.md` (MC-7540 and MC-7541; 7542-7549 unused).

## Done
- `workspaceZip.ts`: `planZipImport(bytes, existingPaths, fileLimit = WORKSPACE_LIMITS.fileBytes)`. The limit is used at the inflate check, the declared-size check, the stored (method 0) check and each of their messages. Workspace import passes nothing, so it is unchanged.
- `busyActions.ts`: new BusyKind `skillLibrary`.
- New `library/libraryLimits.ts`:
  - `readLibraryLimits` reads per-key integers. An absent key takes the default. `0` means off, but the hard ceiling still applies. A positive value is clamped to [floor, hard]. Anything else takes the default. A container that is not a plain object is `limitsUnreadable`: defaults are enforced and the stored value is kept verbatim. Reads never rewrite.
  - `setLibraryLimit` refuses an out-of-range value, a restore in progress, a read-only page and an unreadable stored value (G7). Otherwise it spreads the live value into a new object.
  - `isLoosening`: setting `0` always loosens unless the stored value is already `0`.
- New `library/libraryImport.ts`:
  - `intakeLibraryZip` (pure) checks:
    - exactly one `SKILL.md`, at the root or under one top folder, with every file inside that folder;
    - any refused member refuses the whole entry, and each member is listed;
    - frontmatter refusals as MC-7221 names them;
    - bundled names (Iris and workspace) are refused;
    - a stored path of exactly `__proto__`, at the root or after the top folder is stripped, is refused as `bad-name`. `writeEntry` also builds its zip from a null-prototype object.
  - `importLibraryZip` runs the transaction:
    1. Guards, intake, then the same-name ask (replace, keep or cancel).
    2. Guards again, then `withBusy('skillLibrary')`.
    3. Builds the zip. Text that starts with U+FEFF gets one extra BOM, so it decodes back to exactly the hashed text.
    4. Verifies the zip the way the read does. A mismatch is `filesDamaged`.
    5. Store-limit check, then `saveAsset` as `sk-<sha>` and a read-back by sha.
    6. One synchronous live step: `listUnreadable`, `listChanged`, then `overLimit`. `overLimit` reads live limits and excludes the replaced record. Per MC-7541, a replace may keep the replaced record's files and bytes. The record is updated in place.
    7. `requestSaveNow()`.
  - `deleteLibraryEntry` re-finds the entry by identity after its confirm, and `workspacesReferencing` lists the workspaces the confirm names.
- New `library/libraryRead.ts`:
  - `readLibraryEntry` checks the stem and runs `planZipImport` with `ZIP_UNPACKED_LIMIT`, never user limits. A content-hash mismatch is `damaged`.
  - `readLibraryFile` inflates only the named file, decodes it as fatal UTF-8 and caps it. An inherited name such as `constructor` answers `no-such-file`.
  - `clearLibraryReadMemo` drops the memo.
- Folder import is not built: MC-7220 keeps it waiting for a device check. T22 is not in scope.
- No en.ts keys: refusals are codes, and the screens are S5.

## Evidence
- Tests: libraryLimits (T29, T31, G7), libraryImport and libraryImport.svelte (T21, T21+, T23, T30, T38, T39, T40, the F1 BOM reproducer, the F2 `__proto__` reproducer, MC-7541 legs, read-only-during-confirm legs, E5 verifier-failure leg, E6 vanished-target leg), libraryRead (T24, T24+, T30+, the `unpackLibraryZip` mismatch guard, inherited-name legs), libraryDelete.svelte (T37, T37+, T40), and the T34 NG legs in workspaceZip.test.ts (the existing T34 compatibility guard is unchanged).
- Session runs: see the PR body for the final source-scan and svelte-check run on the rebased branch.
- Mutants killed:
  - Implementer: M25-M28, M30, M31, M33, M36-M42, M46 and M64-M66.
  - Round 1 fix: no extra BOM; MC-7541 max(); live bytes and live files; the reviewer's R1-R3.
  - Round 2 fix: Mb (pre-save verification skipped), L3 (stale replace allowance) and the F2 intake check.
  - Session: the `Object.hasOwn` lookup in `readLibraryFile`.
  - Reviewers' own: R4, R5, R7-R13, plus the round 3 probes, all killed.
- Gate 2 (opus-reviewer):
  - Round 1, [REJECT]: F1. A file whose decoded text starts with U+FEFF imported, but answered `damaged` on every read. Fixed by the extra BOM and the pre-save verification. E1, E2 and E4 applied. The open item was ruled by the maintainer as MC-7541.
  - Round 2, [REJECT]: F2. A member stored as `__proto__` made fflate's `zipSync` run one entry per byte, which froze the page (75 s for 256 KiB on a desktop) before a false `filesDamaged`. Fixed by the intake refusal and the null-prototype zip input. E5 and E6 tests added.
  - Round 3, [EDITORIAL]:
    - N1: `readLibraryFile` answered `damaged` for an inherited name. Fixed with `Object.hasOwn`, red before green.
    - N2: this handoff.
    - N3: a test name.

## Known limitations
- E3: `libraryRead.ts` keeps the last verified zip in memory until `clearLibraryReadMemo()` is called. S4 must call it at run end and S5 after a Copy.
- R6 (Gate 2): if the live step assigned a fresh array of JSON copies instead of pushing in place, no test would fail. The code pushes in place, as plan 2.4 says.
- F19 (plan): `saveAsset` keeps an existing key. Until a sweep runs, a damaged `sk-` file makes every re-import of the same bytes fail with `filesDamaged`.
- With MC-7541, the per-file limit stays enforced on a replace, even when the replaced version had a larger file.
- Pre-existing, outside S3b: `exportWorkspaceZip` (workspaceZip.ts) builds its zip from a plain object too. A workspace file stored at the root as `__proto__` would hit the same fflate blow-up on export. Left for a follow-up ticket.

## Device row (owed)
- S3b-D1, Note 9, leased device-runner, synthetic data. This needs an S5 screen or a debug hook: S3b has no UI to import from. Steps:
  1. Import a synthetic skill zip through the Android picker. The picker tap is the maintainer's.
  2. Restart the app.
  3. Copy into workspace reads the skill.
  4. Time the save with 200 synthetic records and record the config size.

## Next stage
S4 (run assembly and `read_skill`, after T2 #1265 merges) and S5 (UI and locales), per PLAN.md. Each starts only after the maintainer is asked.
