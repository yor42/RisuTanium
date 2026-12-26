[PASS]

# Gate 2, round 3: #2928 tabfolder guard, fixes for F1 and F2

## Summary

- F1 and F2 are closed. The latest revision causes no new defect that I could find. Nothing blocks.
- Two small points are listed below. Neither needs a fix.
- Not checked: any real device. How often the tablet's first look is incomplete is still unmeasured; the Note 9 rehearsal counts it.

`[PASS]` is the tag this brief asks for. It means the same as `[APPROVE]` in the reviewer profile.

Snapshot: HEAD `6731b9378` plus the uncommitted tree. All 21 files of `snap/b-r5.sha256` matched at the start and at the end. Only Markdown files changed in the worktree while I worked. `G` = `Agents/Tools/device-guard`.

## Findings

| Id | Class | Steps | Likelihood | Loss |
|---|---|---|---|---|
| N1 | EDITORIAL, known-limitation | A person opens Studio or the manager on the tablet by hand, then the agent runs `check` | rare; no guard step opens either screen | `check` can say `absent` although the text is there, because these screens hide Home the same way (`src/App.svelte`, `covered`). `start` corrects it. Older than this revision |
| N2 | EDITORIAL, known-limitation | The step's time limit falls inside the 2 s pause between two looks | rare | None. No row covers the condition `clock() + 2000 < deadline`. Without it the next command would be refused anyway (`bounded`), only with another word (4 `adb` instead of 6 `picker`) |

## Answer 1: F1 is closed

- **Up to 3 looks:** yes, in `import`, `save` and `grant`. In my runs a screen that is good only at look 3 ends in `done`. One that would be good only at look 4 is refused after 3 dumps, with no tap.
- **Full proof at every look:** yes. Each look is the same `dump` call: ready check, screen-reader check and every probe. Only the last look's result reaches `tap`, and its 10 s age is counted from that look.
- **Nothing pressed in between:** yes. The helper only sleeps and dumps. In `save` the name is still recorded after the proof, and the Save command still checks that the name is free.
- **A change stops it at once:** yes, after 1 dump and with no tap:

| Change before look 2 | `import`, `save` | `grant` |
|---|---|---|
| the app in front | 93 `front` | 85 `owed` |
| another app in front (row G3-F1c) | 93 `front` | 85 `owed` |
| a second window | 93 `windows` | 85 `owed` |
| the screen reader on | 93 `screen-reader` | 85 `owed` |

- When the app itself is in front again, `import` and `save` do not stop it. That is right: the file screen is gone, and the next `start` stops the app.
- **Time limit:** respected. No look starts when the pause would reach the limit, and each dump is bounded by the time left.
- **Room on a normal tablet:** yes. I made every device command and page message take the same time and let the screen be good only at look 3:

| Time per command | `import` (limit 240 s) | `save` (limit 240 s) | `grant` (limit 150 s) |
|---|---|---|---|
| 1 s | 46 s | 57 s | 33 s |
| 2 s | 84 s | 105 s | 62 s |
| 4 s | 160 s | 201 s | 120 s |

All 36 runs ended in `done` (three steps, six speeds, with and without extra looks). The figures are the start of the last command. The two extra looks cost 4 s plus two dumps. The stand-in's import and export finish at once, so a long real import or export uses up part of the spare time.

## Answer 2: F2 is closed

`home` is read in three places, plus the "is it still not Home" part of one of them:

| Use | Can Settings be open there in a normal state? | Result |
|---|---|---|
| `check` | yes, after `save` | 6 `not-home`; `start` then `check` gives `present` |
| `has-text` in the page | only after `check` has already seen Home | no change |
| `waitHome` in `start` | no: `start` always stops the app first, and a new app process begins with Settings closed (`settingsOpen = writable(false)`; no boot path sets it) | no new wait |
| `waitHome` in `import` | no: it runs only after the page has reloaded, which also closes Settings | no new wait |

- `end`, `grant`, `workspace`, `put`, `get`, `rm` and `install` do not read `home`. `openDataPage` reads `shell`, which did not change.
- **Run with Settings already open:** `start` `done`, `end` `done`, `import` `done` and then `check` `present`.
- **Run as one session:** `save`, `check` (6 `not-home`), `start`, `check` (`present`), `grant`, `check` (`present`), `end`. The old guard gives `absent`, exit 0, at the first `check`.
- **No element stays behind after closing:**
  - `data-part="settings-shell"` is drawn in one place, `SettingsShell.svelte`. `App.svelte` shows it only while `settingsOpen` is true.
  - No component in the app uses a `|global` transition, so nothing delays its removal. The only match is a test fixture.
  - The app's own test that expects it to be gone after a close passes (11 of 11 in that file).
- The older Settings screen does not carry this hook. The guard cannot reach this case: `save` and `import` need the new screen to get to the data page.

## Answer 3: the rows prove the fixes

- **Red before, green after:** I ran the five `G3-` rows on the worktree and all pass. The coder's log on the old code shows all five failing on the intended results: 6 `picker`, 85 `owed`, 1 dump, `absent`. I confirmed the `absent` case myself with the old guard.
- **Correct claim:** the `grant` case of G3-F1c already held before the fix. `B_CODE_r5.md` says so.
- **Mutants:** I compared the four mutant files with the current code. Each changes only what its name says, and the control is identical. Their logs show failures on the assertions, not on a broken start. I did not rerun them.
- **Stand-in:** faithful for this purpose.
  - `home` now comes from the guard's own page function, over a page where Home stays present under Settings, as in `App.svelte`.
  - Text is not found while Settings is open, because the app hides Home with `display: none`.
  - Settings closes on a page load and on a new process, as in the app.
  - With the F2 condition removed, the stand-in gives the original wrong answer, `absent`.
- G3-F2 checks the same thing on a jsdom page with real markup.

## Earlier items

- F1, F2: closed.
- K1, K2, K3: accepted limitations (`ARBITRATION_g2r2.md`). This diff does not touch them. Not reopened.
- 93 `windows` at the first look after opening: still counted in the rehearsal, as decided.

## Maintainer questions

None.

## Run against read

**Run:**
- `tabfolder-steps.test.mjs` on the worktree: 13 of 64 rows, all pass, exit 0 (G3-F1a, F1b, F1c, F2, F2b; C1, C5, C6; P1; G2-2a, 2b, 2c; G2-7).
- `src/lib/SettingsShell/SettingsShell.lifecycle.svelte.test.ts`: 11 of 11.
- My own runs on the stand-in: 15 with a changing or late screen, 36 with slow commands, and 5 single or chained sessions on the new and on the old guard.
- In one of those sessions `import` and `grant` after `save` end with 4 `file`. The old guard does the same. My reading is that the stand-in restarts its name counter at each step, so names repeat; round 2 used fresh names for this reason.

**Only read:** the diff and the code around it, the app's Settings and Home code, the coder's logs for the red run, the mutants and the full files.

**Not checked:** any real device, One UI timing, the PowerShell suites, `pnpm check`, CI.

## Artifacts

In `%TEMP%/risu-tf-review9`: `exp.mjs`, `old-tabfolder.mjs` (a copy, not used), `new-h.log`, `new-a.log`, `new-t.log`, `rows.log`, `tmp/`. The old-guard session went only to the task output. No repository file, git state or device was changed. None of my processes is left.
