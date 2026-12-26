[EDITORIAL]

# Gate 1, round 4: server part of #2951 (`plan-server-part.md`)

## Summary
- **No SUBSTANTIVE finding.** F2 is closed, and the server part can be built as planned.
- Three sentences in the plan need a small correction (E1 to E3). None changes the code or the tests.
- The gap in the imitated Linux CI run is closed: no row fails because of the change.
- Undo records made earlier under a wrong spelling: no file is lost, and the way back that the plan names works.
- No Maintainer question.
- **Not proven by a run:** a real Linux Node server. The plan says so and names one manual check.

This round had two reviewers. The first stopped for a PC restart and gave no verdict (`partial.md`). "First reviewer" marks what I took over from its logs. I read the engine again for everything the verdict rests on.

## Findings

### E1. EDITORIAL, fix-in-this-PR. The limitation for a folder that can't be listed is too narrow
The plan says that only "a name there without an ASCII letter now answers `read-only` on Linux". On a disk that ignores letter case, every name in such a folder answers `read-only` (run, `eng-new.log`). By reading, macOS servers run the same check, so it holds there too. The case is rare and nothing is lost.

### E2. EDITORIAL, fix-in-this-PR. Acceptance 4 is too narrow
"On a normal disk nothing changes but one `lstat` per level" leaves out two cases that also cost a listing: a name without an ASCII letter, and two names that differ only in case. The plan says this in other sections.

### E3. EDITORIAL, fix-in-this-PR. The imitated Linux CI run did not cover the whole test file
The plan says "the whole server test file with the engine as Linux". `deadEnv` in `nodeWorkspaceEngine.test.ts` builds its own engine without a platform. So the rows for folders that stop answering ran as Windows, without the new calls. I ran them as Linux (below) and they pass. Only the sentence is wrong.

## Known limitations
One line each for the PR body. None blocks.
- **Reading on `/mnt/c` in WSL** takes about twice as long. One read went from about 20 to 40 ms, 50 files from about 1 to 1.8 s (first reviewer, Python). A scheduled run has a limit of 30 s per request, so a search over many folders there comes closer to it. Rare; a search that fails changes nothing.
- **A folder the server can enter but not list:** see E1.
- **A file made by another program during one read of many files** can be reported as `not-exact` in that read.
- **An Undo record made before the update under a wrong spelling** can't be used until the file or folder is renamed to the recorded spelling.

## What was left, and the result

**1. Tests on Linux CI: no row fails because of the change.**

| Run, `deadEnv` as Linux | Result |
|---|---|
| Planned engine, disk that respects case | 154 passed, 6 skipped |
| Old engine, same disk | 6 fail: S1, S2, S4, S7 and the two order rows, as the plan says. No row for dead folders fails |
| Planned engine, disk that ignores case | 154 passed, 6 skipped |

- The skipped rows that run on Linux (by reading) count no calls. The new check does not change their result.
- Rows that start a server (by reading):
  - `nodeWorkspaceDeadFolder` holds only an `lstat` of a path whose last name is a workspace id. The new calls look at names below that folder, so they are never held and never counted. Its rows use check, list and switches, not reads of files.
  - `nodeWorkspaceRoutes` counts calls only on its fake for the switch file, not on this engine.
  - `nodeFolderBackendServer` counts nothing. All its names are exact.

**2. Cost through Node: nothing noticeable in normal use.** `cost2.cjs`, 100 files, local disk. The PC was busy and the times vary a lot, so the calls say more.

| Workspace, disk that respects case | One read | Listings | 100 files in one call | Listings |
|---|---|---|---|---|
| `소설/3권/제2장.md`, 20 folders | 2.9 to 5.0 ms | 2 | 271 to 850 ms | 2 |
| `기록/7월/메모.md`, 100 folders | 1.7 to 3.1 ms | 2 | 652 to 297 ms | 2 |
| No letter at all, 100 chains of 4 levels | 1.9 to 3.0 ms | 4 | 451 to 721 ms | 202 |
| Latin names | 3.1 to 1.6 ms | 0 | 270 to 273 ms | 0 |

- A file ending such as `.md` has a letter. So usually only Korean folder names cost a listing, not each file.
- On a disk that ignores case, 100 files in 100 folders cost 102 listings and took under 0.7 s here.

**3. Statements.**
- **Old Undo records:** true, and now run. I made the records with the old engine under a wrong spelling, then used the new one (`zold.test.ts`, `seen.log`):

| Record | After the update |
|---|---|
| Edit | Listed as can't be restored, only Close. The file keeps its text. After a rename to the recorded spelling, Undo restores it |
| Delete, or move away | Undo restores the file |
| Delete and create in a wrong folder name | Nothing is restored and nothing is lost. After the folder is renamed, both are undone |
| F2's rename, made before the update | `README.md` stays, `b.md` is restored |

- **macOS:** the sentence is true by reading. The check runs there too, and it can only add a refusal when the folder's listing lacks the asked name. If `realpath` already gives the true spelling, the listing has it. Not run. On a Mac disk that ignores case, each folder level also costs a listing, as in the plan's "ignores case" lines.
- **"Node uses the libc call":** Node's own type text says that `fsPromises.realpath` works like `fs.realpath.native()`. That fits the plan. Not run on Linux.

## The checks of this round

| Check | Result |
|---|---|
| F2's four cases | Closed: `README.md` keeps its text, `b.md` is restored, both names are listed, the next press offers only Close. S8 passed again in my run |
| An exact name is refused | Not found, apart from the two rare cases above: 24 names on two kinds of disk, 16 names on the real `/mnt/c` (first reviewer) |
| A wrong spelling still passes | Not found: all 12 on `/mnt/c` are refused, the old check let all 12 pass (first reviewer). S1 and S2 cover the calls |
| Path checks | Hold. The real path is compared first, then the name. Links are still refused as `link`. A folder swapped for a junction still answers `changed` (first reviewer) |
| Call gate | Holds. Both new calls go through it. Also run with listings: never more than two calls out |
| Reproducers | S1, S2, S4, S7 and S8 fail on the old engine for the right reason (S8: first reviewer) |

## Improvements (not blocking)
From `partial.md`:
- **A row that fails when the listing goes past the call gate: keep, optional.** There is a cheap way. Let `deadEnv` run as Linux with `linuxDisk(built.realRoot, 'folds')`. Then 9 existing rows fail for an engine that lists past the gate, and all pass for the planned one. Benefit: this rule is guarded on every machine. No cost for the user.
- **The `/mnt/c` before and after numbers in the plan: keep, optional.** One line is enough.

## Rebuttals
None from round 3. The plan's change to the reviewer's trial fix (list only when another spelling answers): ACCEPTED. It gives the same refusals without a listing for most names.

## Simpler path
None found. The rule sits in the one place that every call passes, about 40 lines. "Always list" would be shorter, but costs a listing for each folder level on every normal server. One answer per server or workspace would be wrong for a Windows folder mounted below the workspace.

## Evidence
- **Snapshot:** worktree HEAD 723b4f049, server files unchanged there. Both diffs pass `git apply --check` on it. `copy\` equals the designer's engine. App part: the round 3 prototype.
- **Runs of mine**, all through `lightrun.mjs` with exit code 0 or 1, never 75:

| Log | Content |
|---|---|
| `dead-new.log`, `dead-base.log` | Dead-folder rows as Linux, new and old engine |
| `dead-folds-new.log`, `dead-folds-nogate.log` | The same on a disk that ignores case; the second with a listing past the gate |
| `zold.log`, `seen.log` | Old Undo records. S8 ran beside them in the first run (9 passed) |
| `cost2.log` | Cost through Node |

- **First reviewer:** `v-new.log`, `eng-new.log`, `eng-base.log`, `lx.log`, `muts.log`, `m-*.txt`.
- **Not run:** `pnpm check`, the full suite, the rows that start a server, a real Linux or Mac server. CI runs the first three.

## Artifacts
In `C:\Users\yoonc\AppData\Local\Temp\risu-b715\folderfix\gate1d\`: new are `patchdead.mjs`, `mkold.mjs`, `cost2.cjs`, `eng.new.cjs`, `nodeWorkspaceEngine.orig.ts`, the logs above, and in `copy\` the tests `zdead.test.ts` and `zold.test.ts`. `copy\` holds the planned engine again. Its `node_modules` junction is removed.
