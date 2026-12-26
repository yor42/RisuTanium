STATUS: PLAN READY

# Server part of #2951: the Node server's name check (finding F2, MC-16636 second bullet)

## Summary
- **Cause:** on Linux, `realpath` gives back the spelling it was asked for, also on a disk that ignores letter case. So the server's check passes for `readme.md` when only `README.md` exists.
- **Rule:** for each name of the path, the server also asks for the same name with one letter in the other case. Only if that answers too does it read the folder's listing. The listing decides: the asked spelling must be in it, else `not-exact`.
- **Result:** all four cases of F2 end as on Windows. No choice deletes `README.md`.
- **Cost on a normal disk:** one more `lstat` per folder level and no listing. That is 0.3 to 0.9 ms per read here, also with 10,000 entries.
- **Size:** one server file, about 40 lines. The app part stays as reviewed.
- **Not run on a real Linux server.** The WSL here has no Node. I measured the disk's behaviour there with Python only.
- No product question.

## Requirements and scope
1. On such a disk, a name in another letter case answers `not-exact`, also when only a folder of the path is spelled differently.
2. An exact name is never refused by this rule, apart from the two rare cases under Known limitations.
3. All calls of the engine that name an existing file or folder follow it.
4. "Undo this reply" after a rename by delete and create leaves `README.md`, and lists both names.

Out of scope: planner, engine, panel, texts, the desktop and phone code.

## Approach and stages
One stage, after the app part is in, because row S8 needs its planner.

**The rule in `verifyReal`** (after today's real path check, not on Windows). For each name below the workspace folder, from the top:
1. Change the case of its first ASCII letter and `lstat` that name. `readme.md` becomes `Readme.md`.
2. Nothing there: this folder respects case, or no other spelling exists. Go on.
3. Something there: read the folder's listing. The asked name must be in it, else `not-exact`.

A name without an ASCII letter (`소설`, `2024`, `ДОМ`) stays the same in step 1, so it is always looked up in the listing.

**Why this one**

| Option | Verdict |
|---|---|
| Always list (the reviewer's trial) | Right, but 100 reads in a folder of 10,000 files cost 100 listings. One listing took 209 ms on `/mnt/c`, so about 21 s |
| Ask once per server or workspace whether the disk ignores case | Cheaper, but wrong when a Windows folder is mounted at the workspace folder or below it |
| Other spelling with the same file identity | Needs stable identities and gains nothing: the listing decides anyway |
| **Other spelling exists, then the listing** | Chosen |

**What happens where**

| Case | Result |
|---|---|
| Disk that respects case | One `lstat` more per level. If `README.md` and `readme.md` both exist, the folder is listed once and both open |
| Hard links | Unchanged: a file with two names is `link` before this check runs |
| Unstable file identities | No effect on this rule: it compares no identities. The older check at the open stays |
| Names without letters | Always looked up in the listing |
| Composed and decomposed accents | Asked names are always composed. A listed name is composed before the comparison, so only letter case counts. On a normal disk the composed form of a decomposed name is not found, as today |

The accents matter. On a Mac folder mounted into a Linux container, a decomposed name such as `소설.txt` opens today by its composed form. A byte-exact comparison would lock such files out, because the decomposed form is refused as `invalid`. No Undo record can hold two names that differ only there.

**Which calls**

| Call | Today on such a disk | Change |
|---|---|---|
| hash, read-many, replace, delete, move (source) | Opens the other spelling | `not-exact` |
| list, walk, remove-temp, folders of a create or a move | Enters the other spelling | `not-exact` |
| Create or move onto `readme.md` beside `README.md` | Refused as `changed` | None, already right |
| Folders found by a walk, the write temp, the workspace folder itself | Name comes from the listing or the server | None |

**Rules of the file that hold**
- Both new calls go through the gate (`lstatOrNull`, `fsp.readdir`). The header text of the file is amended.
- Order of refusals: link and kind first, then real path, then spelling.
- Check and use: no new kind of race. The name check sits where the real path check sits, before the same hash check, open and rename or unlink.
- Listings are kept only within one read-many. Every other check reads anew, because a create may have made a folder itself.

## Expected files
- `server/node/workspaceFs.cjs` (`server.diff`)
- `src/ts/storage/tests/nodeWorkspaceEngine.test.ts`: rows S1 to S7. The two rows with an exact call order now run as Linux on every machine and list the new `lstat` (`server-tests.diff`)
- `src/ts/storage/tests/linuxDiskFs.ts`: new, a Linux view of a disk that ignores or respects case, for any machine
- `src/ts/process/mcp/folder/tests/folderUndoLinuxDisk.test.ts`: new, row S8

`nodeWorkspaceFiles.ts` and its test need no change.

## Invariants and compatibility
- No new code, route, text or stored format.
- A Windows server makes the same calls as before.
- macOS servers also run the new check. The real path check already answered there, so the outcome is meant to stay the same. Not run.
- The reviewed plan's three sentences that F2 names become true for this disk.

## What a user sees that is new
Only on such a server, and only for a name in the wrong case.
- **The assistant:** it is told "No file with exactly that name. Names are exact; list the folder to see them." This is right, and the model can recover. Before, it read or changed the file under the wrong name. The same call on a Windows server or the desktop app already gets this answer. It also gets it when it writes `readme.md` beside `README.md`; before, that changed `README.md`.
- **The files page:** uploading `readme.md` beside `README.md` now says "a name that differs only in capital letters is already there". Before, it asked to replace `readme.md` and wrote over `README.md`. The new text is right. Names opened from the list are always exact.
- **Undo:** the file is listed as one that can't be restored.

This follows the rule that all other platforms already have, with existing texts. I see no product choice in it.

## Acceptance scenarios
1. F2's steps, each of the four cases: `README.md` keeps its text, `b.md` is restored, both names are listed, the next press offers only Close.
2. On that disk every call in the table above answers `not-exact` for a wrong file name or folder name, and no file changes.
3. Exact names work there, with and without letters, with accents, and in folders the server has just made.
4. On a normal disk nothing changes but one `lstat` per level.

## Required tests
Base = today's `workspaceFs.cjs`, with the app part in. All rows run on Windows and on Linux CI.

| Id | Scenario | Class | Seen on the base | Fixture |
|---|---|---|---|---|
| S1 | hash, read-many, replace, move, delete of `readme.md` | regression reproducer | Fails: hash answers ok | Real files, `linuxDisk` "folds" |
| S2 | A wrong folder name, upper or lower level, nine calls | regression reproducer | Fails: hash answers ok | same |
| S3 | Create and move beside another spelling, rename by case | compatibility guard | Passes | same |
| S4 | `ДОМ`, `소설/2024/제1장` | regression reproducer | Fails: `дом/1` opens | same |
| S5 | Decomposed names open by the composed form | compatibility guard | Passes | same |
| S6 | Exact name: no listing, at most one more `lstat` per level | compatibility guard | Passes | `linuxDisk` "respects" |
| S7 | 20 files in one read: two listings. Then two new folders | guard for a new rule | Fails: no listing | "folds" |
| S8 | F2's four cases through the real Undo engine and Node backend | regression reproducer | Fails in all four: `README.md` gone in three, old text in "another text, Restore anyway" | "folds" |
| Order rows | The two existing rows with an exact call order | guard for a new rule | Fail: the new `lstat` is missing | "respects" |

All reproducers are demonstrated, not only designed.

## Mutants to kill
All seven were run and killed.

| Id | Breaks | Fails |
|---|---|---|
| NS1 | No name check | S1, S2, S4, S7, S8 |
| NS2 | Only the last name is checked | S2, S4, S7 |
| NS3 | Only the folders are checked, not the file | S1, S7, S8 |
| NS4 | Names without an ASCII letter are skipped | S4 |
| NS5 | Listed names are not composed | S5 |
| NS6 | Listings are kept between calls | S7, S8 |
| NS7 | Always list | S6 |

## Cost
Local folder on this PC, first quarter / median of 60 single reads and 12 reads of 100 files. The PC was busy, so the numbers are rough. Script: `cost.cjs`, output: `cost.log`.

| Entries | | One read | 100 files in one call |
|---|---|---|---|
| 10 | before | 1.04 / 1.26 ms | 145 / 168 ms |
| | after, normal disk | 1.35 / 1.74 ms | 156 / 195 ms |
| | after, ignores case | 1.81 / 2.27 ms | 185 / 301 ms |
| 1,000 | before | 1.38 / 2.08 ms | 157 / 220 ms |
| | after, normal disk | 1.79 / 2.65 ms | 265 / 316 ms |
| | after, ignores case | 3.10 / 4.48 ms | 231 / 267 ms |
| 10,000 | before | 2.10 / 3.29 ms | 241 / 272 ms |
| | after, normal disk | 3.01 / 4.10 ms | 325 / 470 ms |
| | after, ignores case | 10.0 / 12.1 ms | 351 / 428 ms |

- **Normal disk:** two more `lstat` calls for `docs/f3.md`. The rise on 100 files is up to 1 to 2 ms per file here, partly noise. On WSL's own Linux disk one such `lstat` took about 2 µs from Python.
- **A name without a letter** costs a listing on every disk: 10 to 12 ms in a folder of 10,000, against 2 to 3.6 ms before.
- **`/mnt/c` in WSL** (Python): one `lstat` 6 to 11 ms. One listing took 7 to 26 ms for small folders and 209 ms for 10,000 entries.

## Risks and trade-offs
- The listing on such a slow disk is the price of the fix. It is paid once per folder in a read of many files, else once per folder level and check.
- Undo records made before this update under a wrong spelling can no longer be restored by the button. The file itself stays as it is. Renaming it on the server to the recorded spelling makes Undo work again. By reading, not run.

## Known limitations
- A folder the server may enter but not list: a name there without an ASCII letter now answers `read-only` on Linux.
- A file that another program creates during one read of many files can be reported as `not-exact` in that read.
- An Undo with many files in a folder of 10,000 entries takes about 0.2 s longer per check on `/mnt/c`.

## Only a real Linux server can prove
- That Node's `realpath` answers as asked there. The libc call and Python's do, on `/mnt/c`. That Node uses the libc call is from my knowledge of Node.
- The same for Docker Desktop folders and mounted network shares. I tested neither.
- The speed there with Node.

One manual check covers the first point: a server in WSL on a folder on `C:`, then F2's steps.

## Finding dispositions
- **F2: ADDRESSED.** The closing condition is met by S8 with the measured `realpath` behaviour.
- "Simpler path" of round 3: taken. The fix is in the server's name check only.

## Premises
- REOPENED: `workspaceFs.cjs` (whole), its routes in `server.cjs`, `walk.rs`, the write and move checks in `folderGate.ts`, the text for `not-exact`, `nodeWorkspaceFiles.ts`.
- REOPENED by a run in WSL: on `/mnt/c` another spelling opens the same file, `realpath` answers as asked, the listing shows the true name.
- INHERITED: the app part behaves as reviewed in round 3.

## Evidence
- **With the fix:** both test files, 158 passed, 6 skipped on this Windows PC (`log-final.txt`).
- **On the base:** 10 rows fail: S1, S2, S4, S7, the four of S8 and the two order rows (`log-base.txt`, and `log-final-base.txt` with the last form of S8 and S7).
- **Mutants:** `runs.log`. S7 got a second new folder after that run, so that the server's own test file also kills NS6. It does (`runs2.log`).
- **Linux CI, imitated:** the whole server test file with the engine as Linux on a disk that respects case. Two rows fail, with the old and the new engine alike, because the machine is Windows (file mode, the Windows-only row). No row fails because of the change.
- **Types:** the TypeScript compiler finds no error in the three test files. The run for S8 printed errors in the language files only, because I left out the app's global types.
- **Diffs:** both apply with `git apply --ignore-whitespace` on a copy of the worktree's files and give the tested files.
- **Not run:** `pnpm check`, the full suite, the rows that start a server (`nodeWorkspaceRoutes`, `nodeWorkspaceDeadFolder`, `nodeFolderBackendServer`; the machine rules forbid a running server), the skipped Linux-only rows. CI runs them.
- **Snapshot:** the worktree's server files on 723b4f049, unchanged there; app part from the round 3 prototype.
- **WSL:** I started Ubuntu for five short commands. Nothing was installed or changed. I did not shut it down.

## Open items
None for the maintainer. For the Orchestrator: run S8 only once the app part is in the worktree.

## Artifacts
In `C:\Users\yoonc\AppData\Local\Temp\risu-b715\folderfix\design7\`: `server.diff`, `server-tests.diff`, `copy\` (prototype; its `node_modules` junction is removed), `cost.cjs`, `lx.py`, `lx\` (test files for WSL), `patchtests.mjs`, `base\`, `runs.mjs`, `runs2.mjs` and the logs `runs.log`, `runs2.log`, `log-*.txt`, `cost.log`.
