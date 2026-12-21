STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# Tier 2 plan: #2511, floor credential classes

Designer 2026-12-22, `filetools-fu` at `441e20a1c`. Inputs: brief, MC-14394 (scope cut of #2412), 2412 PLAN/IMPL, Premises. Meant for `Agents/stages/2511/PLAN.md` (Write denied).

## Summary
- **Change.** Table work in `floor.rs` and `folderFloor.ts`, pinned by the shared `folder-floor-cases.json`. No new wire code, en.ts key or format.
- **Trees** (match any one segment): `.kube`, `.azure`, `.password-store`, `.mozilla`, `BraveSoftware`, `google-chrome`, `microsoft-edge`, `Microsoft Edge`.
- **Shapes** (match a contiguous run of segments): `Google/Chrome`, `Microsoft/Edge`, `Firefox/Profiles`, `.config/gcloud`, `Roaming/gcloud`.
- **Names:** `.pgpass`, `pgpass.conf`. **Extensions:** `.kdbx`, `.ppk`.
- **Straddle.** A shape can straddle the root, so the bind check also refuses a root whose last component is a shape's first segment (Q1).
- **Windows spellings** need no new code. SAF inherits the change through `floor_dir`. `denyPaths` is out of scope.

## Requirements and scope
- **R1.** Read, list and walk refuse a path, whatever the grants, in both Rust and TS, when either holds:
  - a folded segment is a tree, or the segments contain a shape;
  - the leaf is a new name or ends with a new extension.
- **R2.** Write, delete and move (either end) refuse the same paths, because `write_floor` = `git_segment || read_floor` (`floor.rs:78-80`, `folderFloor.ts:62-64`).
- **R3.** `check_root` answers `floor-dir`, at the pick and on every call, for:
  - a root inside a tree or a full shape;
  - a root whose last component is a shape's first segment (R3b).
- **R4.** These alone are never floored: `Default`, `Profiles`, `User Data`, `Chrome`, `Edge`, `Mozilla`, `gcloud`, `kube`.
- **R5.** Rust and TS stay in lockstep through the fixture.
- **Out of scope:**
  - The workspace deny list (`workspacePolicy.ts:302-330`). It holds user rules, not floor rules.
  - Extra classes (Q3).
  - SAF-specific code. SAF has no read floor; its pick already calls `floor_dir(&refs, true)` (`refuse.rs:16,101-104`).

## Approach and stages
One stage.

1. **`floor.rs`:**
   - Store entries in their real spelling.
   - Add a helper `same(component, entry, fold)`: compare `fold_key` of both when `fold` is set, the exact spelling otherwise. Existing entries are lower case, so their verdicts do not change.
   - `FLOOR_TREES` holds the 3 existing entries plus the 8 new ones.
   - `FLOOR_DIRS` becomes `BIND_ONLY_DIRS = [".git", ".docker"]`, and `floor_dir` checks the trees plus those, so no tree can be missing from the bind check.
   - New `FLOOR_SHAPES`: `[Google,Chrome] [Microsoft,Edge] [Firefox,Profiles] [.config,gcloud] [Roaming,gcloud]`.
   - `read_floor` checks the trees, then the shapes (`keys.windows(2)`), before the leaf rules, because the `.env.` branch returns early (`floor.rs:45-47`).
   - Add the extensions `.kdbx` and `.ppk`, and the names `.pgpass` and `pgpass.conf`.
   - `floor_dir` refuses when any of these holds (written generically):
     - a component is `same` as a tree or a bind-only entry;
     - a window of components is `same` as a shape;
     - the trailing run is `same` as a proper prefix of a shape.
   - Update the doc comments.
2. **`folderFloor.ts`:** the same lists in lower case, with the shape check before the leaf rules. TS has no bind check.
3. **Tests:** the rows below. Keep CRLF; all three source files use it.
4. **Wiki** (CI-skipped): `docs/wiki/Hybrid-Folder-Tools.md` lines 73 and 76. The owner is the Orchestrator's choice.

Windows spellings, no new code: 8.3/wrong-case requests below the root answer `not-exact` before any read (`walk.rs:178-206`); junctions are `Link` (`walk.rs:150-158`); the root is std `canonicalize` (`real_windows.rs:164-166`; long names, subst resolved: INFERRED, W4/W6), re-checked per call (`roots.rs:439-475`). Shapes follow the Windows/macOS vendor layouts; Linux and Brave spellings are trees.

## Expected files
- `src-tauri/src/folder_fs/floor.rs`
- `src/ts/process/mcp/folder/folderFloor.ts`
- `src-tauri/tests/fixtures/folder-floor-cases.json`
- `src-tauri/src/folder_fs/command_tests.rs` (R21)
- `src-tauri/src/folder_fs/tests.rs` (walk row)
- `src-tauri/src/saf_tree/tests_refuse.rs`
- `docs/wiki/Hybrid-Folder-Tools.md` (optional)

Unchanged: en.ts and the locales, `walk.rs`, `write.rs`, `refuse.rs`.

## Invariants and compatibility
- **I1.** Every existing `ops` and `dirs` row keeps its verdict.
- **I2.** The tree and shape checks run before the leaf rules, on both sides.
- **I3.** A non-fold bind compares the exact spelling, like the existing non-fold `.SSH` ok row.
- **I4.** No persisted, wire or text change; a stored root under a new class is kept and answers `floor-dir` next call (MC-350). MC-175/223/774 untouched.
- **I5.** **No new en.ts key.** Path refusals use the deny text; pick refusals use `folderRefusedFloorDir` (`en.ts:7291`; Q2).
- **I6.** `floor_dir` and `floor_dir_path` agree (`tests.rs:277`).

## Acceptance scenarios
- **A1.** Every new floor row refuses every op, in Rust and TS.
- **A2.** The R4 look-alikes stay open.
- **A3.** List and walk above `Google` omit `Google/Chrome`, keep `Google/Photos`, and open nothing under Chrome.
- **A4.** These answer `floor-dir`, at the pick and on every call:
  - a root inside a tree or shape;
  - a root whose last folder is `Google`, `Microsoft`, `Firefox`, `.config` or `Roaming`.

  `Google Drive`, `Documents/Google/Photos`, `Profiles` and `Default` stay allowed.
- **A5.** SAF picks of `Documents/.kube` and `Download/Google` answer `floor-dir`.
- **A6.** On real NTFS, 8.3, case and junction spellings read no floored byte.

## Required tests
All tests here are DESIGNED, NOT DEMONSTRATED.

**Pre-fix run** on `441e20a1c`: add only the rows (no `floor.rs`/`folderFloor.ts` change); run `cargo test --lib` (`folder_r9`, `folder_r21`, `saf_floor`) and vitest `folderFloor.test.ts`. Floor/floor-dir rows fail as assertions; ok rows pass both times.

**`ops` rows to add.** `\u212a` is the Kelvin sign, written as a JSON escape.
- **Floor, read:**
  - `.kube/config`; `home/.KUBE/config`; `.\u212aube/config`; `.azure/msal_token_cache.json`; `.password-store/mail/me.gpg`
  - `AppData/Local/Google/Chrome/User Data/Default/Login Data`; `Google/Chrome/User Data/Local State`; `GOOGLE/CHROME/x`; `Google/Chrome/.env.example`; `Application Support/Google/Chrome/Default/Cookies`
  - `Local/Microsoft/Edge/User Data/Default/Login Data`; `Application Support/Microsoft Edge/Default/Cookies`; `.config/microsoft-edge/Default/Cookies`
  - `.config/google-chrome/Default/Login Data`; `Local/BraveSoftware/Brave-Browser/User Data/Default/Login Data`
  - `Roaming/Mozilla/Firefox/Profiles/a.default-release/logins.json`; `Application Support/Firefox/Profiles/a/key4.db`; `.mozilla/firefox/a.default/logins.json`
  - `.config/gcloud/credentials.db`; `AppData/Roaming/gcloud/legacy_credentials/me/adc.json`
  - `.pgpass`; `home/.PGPASS`; `AppData/Roaming/postgresql/pgpass.conf`
  - `vault.kdbx`; `backup/Passwords.KDBX`; `vault.\u212adbx`; `server.ppk`; `keys/Putty.PPK`
- **Floor, other ops:**
  - list: `.kube`; `.password-store`; `Local/Google/Chrome`; `.config/BraveSoftware`; `Mozilla/Firefox/Profiles`; `.config/gcloud`
  - walk: `.azure`; `Google/Chrome`
  - write: `.kube/config`; `Google/Chrome/User Data/Default/Preferences`
  - delete: `vault.kdbx`
  - move: `notes.txt -> Firefox/Profiles/x/prefs.js`; `.pgpass -> a.txt`
- **Ok, read:**
  - `Default/Cookies`; `Profiles/me.txt`; `User Data/Default/Login Data`; `Chrome/User Data/Default/Login Data`
  - `Google/Drive/Chrome/notes.txt`; `Chrome/Google/notes.txt`; `Google Drive/Chrome/notes.txt`; `Google/Photos/a.jpg`
  - `Microsoft/Teams/x.json`; `Edge/notes.txt`; `Mozilla/Firefox/profiles.ini`; `Firefox/Profile/x`
  - `src/gcloud/deploy.sh`; `gcloud/credentials.db`; `.config/other/x`; `kube/config`; `azure/notes.md`
  - `pgpass`; `pgpass.conf.example`; `vault.kdb`; `vault.kdbx.txt`; `notes.ppkx`
- **Ok, other ops:** list `Profiles`; list `Mozilla`; write `Profiles/notes.md`; move `a.txt -> Default/a.txt`

**`dirs` rows to add.** `i` means `insensitive: true`.
- **Floor-dir:**
  - `.kube`; `.azure`; `.password-store`; `.mozilla`
  - `home/u/.config/google-chrome`; `home/u/.config/microsoft-edge`; `home/u/.config/BraveSoftware/Brave-Browser`; `Users/u/AppData/Local/bravesoftware` i
  - `Users/u/AppData/Local/Google/Chrome/User Data` i; `Users/u/AppData/Local/Google` i; `Users/u/AppData/Local/google` i; `x/Google`
  - `Users/u/AppData/Local/Microsoft` i; `Users/u/AppData/Local/Microsoft/Edge/User Data/Default` i; `Users/u/Library/Application Support/Microsoft Edge` i
  - `Users/u/AppData/Roaming/Mozilla/Firefox` i; `Users/u/AppData/Roaming/Mozilla/Firefox/Profiles/a` i
  - `home/u/.config`; `home/u/.config/gcloud`; `Users/u/AppData/Roaming` i; `Users/u/AppData/Roaming/gcloud/configurations` i
- **Ok:**
  - `Users/u/Google Drive` i; `Users/u/Documents/Google/Photos` i; `Users/u/Documents/Profiles` i; `Users/u/Documents/Default` i
  - `Users/u/AppData/Local/Mozilla` i; `Users/u/Chrome` i; `Users/u/kube` i
  - `x/google`; `home/u/.config/bravesoftware/x`; `home/u/.config/other`; `home/u/projects/gcloud`

| id | scenario | class | pre-fix base, expected failure | fixture |
|---|---|---|---|---|
| T1 | A1 Rust, `folder_r9_every_floor_fixture_row_gives_the_same_verdict` | regression reproducer | `441e20a1c`: `left: false, right: true` | shared JSON, vendor layouts |
| T2 | A1 TS, `folderFloor.test.ts` `test.each` | regression reproducer | `441e20a1c`: `expected false to be true` | same JSON |
| T3 | A2, the ok rows on both sides | compatibility guard (passes before and after) | n/a | same JSON |
| T4 | A4 pure, `dirs` floor-dir rows | regression reproducer | `441e20a1c`: mismatch at `.kube` | same JSON |
| T5 | A4 pure, `dirs` ok rows | compatibility guard (passes before) | n/a | same JSON |
| T6 | A4 via `folder_r21_...`, fold and non-fold: refused `/p/.kube`, `/p/.azure`, `/p/.password-store`, `/p/Google`, `/p/Google/Chrome/User Data`, `/p/.config`, `/p/Roaming/gcloud`; allowed `/p/Google Drive`, `/p/Docs/Google/Photos`, `/p/Profiles`, `/p/Default` | reproducer + guard | `441e20a1c`: `None` vs `Some(FloorDir)` | `Fake` |
| T7 | A3: list and walk over `Google/Chrome/User Data/Default/Login Data` and `Google/Photos/a.jpg`; no open under Chrome | regression reproducer | `441e20a1c`: walk returns Login Data | `Fake` |
| T8 | A5: SAF `pick` of `primary:Documents/.kube` and `primary:Download/Google` is `FloorDir`; `primary:Download/Google Photos` is Ok | reproducer and guard | `441e20a1c`: `pick` Ok | `tests_refuse.rs` |
| T9 | A6, rows W1 to W6 | diagnostic | n/a | synthetic `%TEMP%` trees |

**PC rows.** Device-runner on Windows 11, using synthetic trees only, never a real browser profile.
- **W1.** `VAULT~1.KDB` answers `not-exact` and reads 0 bytes. N/A if `fsutil 8dot3name query` shows 8.3 names are off.
- **W2.** `GOOGLE/CHROME/User Data/x` is floor.
- **W3.** A junction inside the root that points to `...\Google\Chrome`: list skips it, read answers `link`.
- **W4.** Picking the 8.3 spelling of `...\Local\Google` answers `floor-dir`.
- **W5.** Picking `...\Local` is Ok, and listing its `Google` omits `Chrome`.
- **W6** (manual, as 2412 P4): `subst X:` to `...\Google`, pick `X:\Chrome`: `floor-dir`.

## Mutants to kill
| id | mutation | killed by |
|---|---|---|
| N1 | shape check after the leaf rules (either side) | `Google/Chrome/.env.example` (T1, T2) |
| N2 | shape matched as unordered membership | `Chrome/Google/notes.txt`, `Google/Drive/Chrome/notes.txt` (T3) |
| N3 | shape matched only as a prefix | `AppData/Local/Google/Chrome/...` (T1, T2) |
| N4 | shape cut to its last segment | `Profiles/me.txt`, `Edge/notes.txt` (T3) |
| N5 | Rust compares the spelled entry unfolded | the `BraveSoftware` and `Microsoft Edge` rows (T1) |
| N6 | an entry missing on the TS side | its row, e.g. `.password-store` (T2) |
| N7 | a tree missing from the bind check | `dirs` `.kube` and `.mozilla` (T4); T6 |
| N8 | straddle check removed | `.../Local/Google` i and `home/u/.config` (T4); `/p/Google` (T6); `Download/Google` (T8) |
| N9 | straddle checked on any component | `Users/u/Documents/Google/Photos` i (T5); `/p/Docs/Google/Photos` (T6) |
| N10 | unfolded bind lowercases the entry | `.config/BraveSoftware/Brave-Browser`, `x/Google` (T4) |
| N11 | folded bind compares case-sensitively | `.../google` i, `.../bravesoftware` i (T4) |
| N12 | `.kdbx` or `.ppk` matched as an exact name | `vault.kdbx`, `server.ppk` (T1) |
| N13 | `pgpass.conf` dropped | its row (T1) |
| N14 | bare `gcloud` added as a tree | `src/gcloud/deploy.sh` (T3) |
| N15 | walk floor judged on the leaf only | T7 |

## Risks and trade-offs
- **F1.** Roots whose last folder is `Google`, `Microsoft`, `Firefox`, `.config` or `Roaming` are refused, on SAF too. On Windows, `AppData\Roaming` and `AppData\Local` already answer `app-data` (`roots.rs:465-469`). See Q1.
- **F2.** Not covered: Chrome and Edge channels, Chromium, Vivaldi, Opera, Thunderbird, `CLOUDSDK_CONFIG`, `application_default_credentials.json`, `.kdb`. See Q3.
- **F3.** Accepted: read false positives (a real `Google/Chrome` folder, a harmless `.ppk`); real-NTFS behaviour rests on the resolver (2412 I4/F18) until W1-W6; the pick text is approximate for F1 (Q2).
- **F4.** Roots already bound under a new class stop working (intended; no data lost).

## Premises
- **REOPENED:** `floor.rs`, `folderFloor.ts`, the fixture, `tests.rs:236-279`, `folderFloor.test.ts`, `roots.rs:439-475`, `refuse.rs:101-104`, `walk.rs:150-206,388-424,568-571`, `real_windows.rs:164-166`, `workspacePolicy.ts:302-330`, `en.ts:7291`, wiki 73/76, CRLF; no colliding test paths (grep).
- **INHERITED FROM 2412** (no sizing packet): the resolver keeps NTFS 8.3, case and junction spellings safe below the root (I4, F18, T32c, T40).
- **INFERRED:** std `canonicalize` gives long names and resolves subst. TS folder tools are not yet wired to SAF (`folderBackend.ts` has no `saf`).

## Open items
- **Q1 (product, error behaviour): the straddle closure.**
  - (a) Recommended: refuse such roots on every platform.
  - (b) Accept the gap: a root at `...\Google` can read `Chrome/User Data`.
  - (c) Floor the `User Data`, `Profiles` and `gcloud` anchors everywhere, with more false positives.
  - `Kind: product ruling`.
- **Q2 (copy).** Keep `folderRefusedFloorDir` (recommended), or reword it under ui-copy and update the 7 locales. `Kind: product ruling`.
- **Q3 (scope): the F2 classes.** Not in this ticket, with a lane A follow-up (recommended, `Kind: scope cut`), or add the channel shapes now.
- **For the Orchestrator:** Gate 2 by opus-reviewer; a device-runner plan for W1 to W6; an owner for the wiki edit; node_modules for T2.
- **INCIDENT:** Write to `.claude\worktrees\filetools-fu\Agents\stages\2511\PLAN.md` denied by the hook ("invalid or ungranted request", worktree=none); not retried. Copy this file there.
- **Artifacts:** only `%TEMP%\designer-2511\PLAN.md`. No repository writes.

## Gate 1 amendments (orchestrator, 2026-12-22; Gate 1 verdict [REJECT] on finding 1, resolved here)
- A1. Add shape `[.config, mozilla]` (Firefox XDG profile path on Linux; no new root refusal, `.config` is already a straddle name). Rows: ops floor `.config/mozilla/firefox/a/logins.json`; dirs floor-dir `home/u/.config/mozilla`; ok `mozilla/notes.txt`. Mutant N16: shape dropped (killed by those rows). The Flatpak spelling `config/mozilla/firefox` is NOT covered (it would refuse roots ending in `Mozilla`, outside MC-14601): recorded as a known limitation / leftover.
- A2. Split the dirs loop of `folder_r9_...` into its own test (or collect all mismatches) so base failures are observable per section.
- A3. `read_floor` uses fold=true for every entry; precompute folded tables (no per-entry fold_key per segment).
- A4. Add W7: 8.3 short name of a tree/shape directory (`MICROS~1/Edge/User Data/x`, `PASSWO~1/...`) answers not-exact.
- A5. Add ok rows `Google/Chromebook/x` and `myGoogle/Chrome/x`.
- A6. Q2 settled by the orchestrator: keep `folderRefusedFloorDir` text (no new key, no locale change); the approximate wording for straddle roots is a recorded leftover.
- Q1 = MC-14601, Q3 = MC-14602.
