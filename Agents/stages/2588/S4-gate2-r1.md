[EDITORIAL]

# Gate 2, round 1: #3097, the sync folder row works on phones

Commit read and tested: a99a697f68b427f88fe3ac09297d83a63c6c3a44, base 326003117. The worktree was clean before and after.

## Summary

- The behavior is accepted. I found no way to lose saved data, leak a key, let an outsider act, or leave the app stuck.
- Three translated texts need a correction in this PR (E1 to E3): two German, one Japanese. No code change is needed.
- Every new reproducer fails on the old source for its intended reason. All 3,343 targeted tests pass on the commit.
- The PR still has to stay a draft until the MEGA rows pass (MC-17520, MC-17525). No device row has run. That is no finding here.

## Findings

### E1. EDITORIAL, fix-in-this-PR. German `phone.wait` tells the person to let "diese App" finish
- **Text:** "Lassen Sie diese App fertig werden, bevor Sie den Ordner wählen ...". English: "Let it finish ...", where "it" is the sync app.
- **Problem:** everywhere else in `de.ts`, "diese App" means RisuTanium, also in the new `phone.otherPages` ("Andere Seiten dieser App"). So the sentence can be read as "let RisuTanium finish".
- **Steps and likelihood:** every German phone user sees it before the first folder. Most will read it correctly, because the paragraph above names the sync app.
- **Loss if misread:** the person does not wait for the sync app. The same warning says what follows: sync can stop on all devices, or they must choose whose data to keep.
- **Closed when:** the sentence names the sync app, for example "Lassen Sie Ihre Sync-App fertig werden, ...", as the other German texts do.
- **Why not SUBSTANTIVE:** the consequences are all there and the context points to the right app. Only the reference is ambiguous.

### E2. EDITORIAL, fix-in-this-PR. German `check.elsewhereUnnamed` uses "dieses Gerät" for two machines
- **Text:** "... und dieses Gerät hat sie nicht. [...] Falls Sie dieses Gerät nicht mehr haben, synchronisieren Sie hier [...] Dateien, die nur dieses Gerät hatte, gehen verloren."
- **Problem:** the first "dieses Gerät" is the machine in the person's hand. The other two are the machine that made the sync. English says "that device". The last sentence therefore says that files which only *this* device had are lost.
- **Steps and likelihood:** "Check and repair" finds missing files in a sync whose device name is unknown. Rare.
- **Loss:** none directly, but it names the wrong machine in a text about lost files.
- **Origin:** the old text had the same fault ("dieser PC"). This PR rewrites the string, and the other six languages separate the two.
- **Closed when:** the later two mentions say "jenes Gerät" or "das andere Gerät".

### E3. EDITORIAL, fix-in-this-PR. Japanese `phone.oldFiles` says that folders increase, not that the folder grows
- **Text:** 「PCがないと、フォルダーは増え続けます。」 This reads as "the number of folders keeps increasing". English: "the folder keeps growing".
- **Steps and likelihood:** every Japanese phone user sees it in the first warning.
- **Loss:** no data. The person misses that the folder takes more and more space, which is the point of that sentence.
- **Closed when:** the text speaks of size, for example 「フォルダーのサイズは大きくなり続けます。」

## Maintainer questions

None.

## Non-blocking improvements

- **PR body.** The plan asks for one line per known limitation. Two are missing from `pr.md`: the toast of a Sync in the background does not repeat the line about the screen, and a finished card opened from its toast still shows it.
- **Test titles.** 17 added title lines start with a plan test id (T1, T3 to T14, T17, T24). The titles also name the behavior, and the base has 41 such lines in the same folders, so I treat it as the existing convention. Dropping the ids costs little.
- **Comment in `SyncQuestionDialog.svelte`.** It lists every question the dialog draws, but not the new warning. `hostState.svelte.ts` does name it.
- **Three own mutants survived.** The code is right in all three cases, and each needs a rare or unreachable state:
  - E: a warning replaced by another screen counts as yes. I found no path to this, since only one press runs at a time.
  - F: the second sentence is also on a `locked` card. Only a question asked after publishing would reopen a card as `locked`.
  - G: a card reopened as `repairing` lacks the second sentence. Only a question asked during the repair would do that.
- **Korean `phone.oldFiles`** says "does not delete" instead of "never removes". The meaning holds.

## What I checked

| # | Question | Result | How |
|---|---|---|---|
| 1 | Plan checklist | Items 1 to 4 are met. Item 5 is in `pr.md`. Items 6 and 7 concern device rows and notes, with no code | diff |
| 2 | Gate and warning | Holds. The check sits before `pickFolder()` and depends only on state `none` and Android, so it covers both ways in. Cancel, Back and Escape share one `cancel` and end the press with nothing chosen or written. A PC never sees it | source, tests, mutants A to D |
| 3 | Screen hold | Holds. All five shipped `sync` entries (run, push, pull, check, clean) and the dev sandbox go through `withBusy`, which releases in `finally`. Nested entries are counted, `pagehide` releases all, and a new page clears the native flag. No other kind changed | source, mutants H to J |
| 4 | Card lines | Match the plan's table for `initial`, `open`, `repairing`, `locked` and the take-over screen. One value decides both the button and the second sentence | source, T7 to T9, mutant P |
| 5 | English | 118 changed and 8 new texts, equal to the plan's table by script. The ruled texts match MC-17522 to MC-17525 word for word. No lost consequence, count or remedy, and none untrue on a PC or a phone | script and reading |
| 6 | 7 languages | COMPLETE: 836 changed and 56 new strings read; the ends of a few very long ones outside German were checked only by the noun replacement below. Findings E1 to E3. Otherwise no lost consequence and no wrong gender, case, particle or counter | see below |
| 7 | Tests | See the next section. No PC guard was weakened | runs, script |
| 8 | Comments and commit messages | True. No history and no repository line numbers in the added comments | diff, search |

**Languages, by script**
- Changed strings: ko 122, cn 119, zh-Hant 119, ja 120, vi 120, de 118, es 118. New: 8 each. None removed, and none changed outside `syncFolder`.
- Arguments, interpolations and plural tests are unchanged in every changed string. Files are LF in the index and CRLF in the worktree, as before.
- In ko, cn, zh-Hant, ja, vi and es, I replaced the old noun mechanically and read every string that still differed. Wording changed beyond the noun only where intended: `folder.desktopOnly` in all, and `clean.willMove`, which keeps "PC" for this machine. German I read in full, because gender and case change.
- Control names quoted in texts match the real buttons in all 8 languages, such as "Keep this device's data" and "Check and repair".

**Changed assertions in `texts.test.ts`:** 152 lines out, 154 in. All differ only in the noun, except the two literals of `folder.desktopOnly` and the sync-app guard. That guard now allows exactly one text, `phone.tested`, so any other text that names a sync app still fails. The pattern for "Not uploaded" now says "on this device", as the plan asks.

## Evidence

**Executed**
- Targeted tests on the commit, in the repository through the queue: `src/ts/syncFolder`, `src/lib/SyncFolder`, `src/lib/SettingsShell/data`, `busyActions`, `keepScreenOn`, `settingsSearch`, `src/lang`, `src/ts/drive/sync`. Exit 0, 106 files, 3,343 tests passed.
- New tests against the base source, in the scratch copy. Failures by intended reason:
  - T1: `aria-disabled` is `'true'`.
  - T3, both ways in: `pick` and `initBegin` were already called.
  - T4: the first screen is `setup`.
  - T7, T9: the subtitle is `undefined`. T8 for a Check on a phone fails too; I did not read its message.
  - T10, T11: no hold.
  - T13: 115 keys. T14: ko 119, cn 116, zh-Hant 116, ja 117, vi 115, de 115, es 115.
  - T17: the line is missing.
  - T24 times out on the base. It is a renamed guard, not a reproducer.
- 16 own mutants in the scratch copy, after a green run of the unchanged copy (7 files, 183 tests):

| Mutant | Result |
|---|---|
| A warning after the picker | killed, T3 |
| B Cancel ignored | killed, T3 |
| C warning on every platform | killed, T6 and the existing set-up tests |
| D warning only from the main button | killed, T3 (message) |
| E, F, G | survived, see above |
| H hold for a restore only | killed, T10, T11 |
| I hold for every kind | killed, T12 (13 cases) |
| J hold not given back | killed, T10, T11 |
| K form line on rename | killed, T17 |
| L row works everywhere | killed, T1-PLATFORM |
| M German "PC" in one plural branch | killed, T14 |
| N Vietnamese "Máy tính này" with a capital | killed, T14 |
| O the warning loses "and the rest is lost" | killed, T3, T4 |
| P take-over card with both sentences | killed, T9 |

Mutant N did not apply in the first pass because my search text was wrong. The result is from a second run.

**By reading only:** reload clearing the native flag, Back on the warning itself, the write-back phase.

**Not run:** `pnpm check` (the brief leaves it to CI), the full suite, any build, any device row.

## Artifacts

In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncshow/scratch/g2/`:
- `run1.log`, `base.log`, `mut.log`, `mut2.log`, `mut.mjs`, `mut2.mjs`, `more.tar`
- `x/`: comparison scripts and tables per language
- `tree/`: the copy, now holding the base versions of the changed source files. Its `node_modules` junction was removed as a link only; the shared folder is intact.

Nothing was written in the repository.
