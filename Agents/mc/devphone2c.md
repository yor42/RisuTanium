### MC-11850 — devphone2c: window 2c on phone 2 reuses the two APKs of window 2b; no build, 2026-12-14

- Tag: session decision, no maintainer question (build choice, live-checks "Builds"). Date: 2026-12-14. Related: MC-11780, `Agents/Findings-2026-12-14-devphone2c.md`.

**Decision.** `git diff 8ca3aeb8b origin/main` outside `Agents` and `docs` was empty at origin/main `67ffdacd5`, so the normal and the MEASURE + measure-feature test-signed APKs of window 2b were reused (readback `match=yes`); no `android-build` lease or heavy-job slot was taken. One phone lease (`dp2c-n9`, granted phone 2; phone 1 belongs to `netscan`, #2046) held the whole window, ended with `workflow-device-reset.mjs end` (baseline equal, released clean).

### MC-11851 — devphone2c: the maintainer allowed Stop-only shade taps, then one expand gesture, on the app's own reply card, 2026-12-14

- Tag: maintainer decision (AskUserQuestion, two questions, both "Yes"). Date: 2026-12-14. Related: #296 DV5b, MC-5413.

**Question.** #296 DV5b needs the Stop action that exists only on the app's own "Generating a reply" notification card. May the device tester tap it in the shade by screenshot coordinates? Then: the card was collapsed with no Stop; may the tester also expand our own card?
**Decision.** Yes to both, narrowly: one expand gesture on that card (chevron) and the Stop action of that card, nothing else in the shade (other cards, Clear, settings, tiles, the card body). The tester stopped at the first boundary (R3d) instead of widening it; the second answer followed.

### MC-11852 — devphone2c: T01, T02 ("This chat" sheet) and T07 were not re-run; the tracker lagged PR #1858, 2026-12-14

- Tag: session decision. Date: 2026-12-14. Related: #349, #1842, MC-1504, MC-1520, `Agents/Findings-2026-12-11-device-batch-b2-b4.md` (B2-1, B2-2, B2-5).

**Decision.** The brief listed T01, T02 and T07 as owed; the rewritten #349 text says no 2026-12 batch ran them. Source check: PR #1858's findings file answers all three on phone 1 (T01 PARTIAL with MC-1520's accepted outcome, T02 "This chat" PASS by CDP touch, T07 PASS with the empty-box design question D6). Running them again would repeat answered rows, so only the tracker text needs updating, which is lane A's. This session proposes the wording in the findings.

### MC-11853 — devphone2c: #1795 D3 stays NOT RUN because a `.bin` import never hashes; the row is reworded, not tested, 2026-12-14

- Tag: session decision (scope, no maintainer question yet). Date: 2026-12-14. Related: #1795, #1798, MC-11781.

**Decision.** The investigator's source reading (grep of the callers of `sha256Hex`) shows a `.bin` import never reaches the worker hash, and the `sha256 worker=` note is written only 15 s after a worker job (64 KiB to 64 MiB asset, page without `crypto.subtle`) and only from `saveAsset` callers (card or `.charx` import, module import, Studio asset import). The route "plain-HTTP `.bin` import with a big asset" therefore cannot show it. A card generator and a wrapper page would be new work, which the brief did not ask for; the reworded row goes to lane A. Whether to build it is the maintainer's.

### MC-11854 — devphone2c: DV-s5h's 0/0/0 is the 59-unit bulk threshold, and a hide requests no save, 2026-12-14

- Tag: session decision from source and one device measurement (R1). Date: 2026-12-14. Related: #1709, `commit.ts` `BULK_UNIT_THRESHOLD`.

**Decision.** `store2PutStats()` counts only bulk commits (`newUnits > 59`). On the measure-feature build a visible 500-character import counted 91 calls / 4,526 units / 91 staged before the page reloaded; one UI message edit stayed ordinary with 0/0/0. No source path makes a page hide request a save. The row's UI-save half cannot pass or fail as worded; the proposed reword is a more-than-59-unit save while hidden, left to lane A and the maintainer.

### MC-11855 — devphone2c: #276 DV11's notice is reached by a bad-CRC asset in an `.rtb`, not by a kill, 2026-12-14

- Tag: session decision with a PASS (R4). Date: 2026-12-14. Related: #276, MC-11850.

**Decision.** The copy stage's corrupt-entry stop appends `rtbRestoreCopiedKept`; the early "Check contents" step is inferred (from the observed order and source, not directly observed) not to read asset bytes. A synthetic `.rtb` exported by the app with one flipped byte inside one asset entry produced the damaged-backup message plus the notice, on an empty profile (R4); the library stayed empty, so protection of a populated profile is not shown. On a profile that already held the same assets the restore completed silently (R2, inference: the copy skipped them). The fixture is a file mutation, never hand-edited app state.

### MC-11856 — devphone2c: restores after `pm clear` without `install -r` were rejected as "not a backup"; every restore row of this window uses the install-first order, 2026-12-14

- Tag: session decision, open question for lane A. Date: 2026-12-14. Related: P8 in the findings, MC-11850.

**Decision.** Four runs (R2b, R3, R3b, R3c) got the "This file is not a backup this app can restore" alert for files whose hashes were right, while `dev64.bin` restored after `pm clear` + `install -r` + readback first (R1, R3d) and `bad-asset.rtb` passed the early check that way (R4); `c664-scene.bin` was only tried without it. The cause was not found, and the hypothesis is weak (the files directory differed between runs). Until it is, device briefs for a restore after a data clear should include the reinstall step, and a rejection in that state is not a finding about the file. Lane A decides whether P8 becomes a ticket.
