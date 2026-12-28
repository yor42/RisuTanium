[APPROVE]

Commit read: 272f63065a2c69eb923fe2a3239410f6758a399b (claude/syncsaf2, PR #3108), against merge base df10f9d22.

# Gate 2, round 1, #3096: what a phone's upload contains

## Summary
- No finding blocks, and none needs a fix before the merge.
- Core rule questions: saved data at risk, no. Key leak or outsider, no. App stuck, no.
- **The riskiest line is right.** The `planCommit` carry gives the phone's store the length and checksum of the unit it names. I cut a pull at five points, wrapped the key again and let recovery run. Each time the store was sound and the next Sync said "unchanged".
- **CI was not finished** when I looked. "Check, build and release check" and unit shards 1 and 6 had passed; shards 2, 3, 4 and 5 were pending. The merge still needs them green.

## Findings
None, SUBSTANTIVE or EDITORIAL.

## Maintainer questions
None.

## Non-blocking improvements (advisory)

**A1. Four rules of the questions have no test in the PR.** The code is right in all four; I ran each case. If a later edit broke one of these rules, the new tests would stay green.

| Mutant that survives the PR's tests | Case it would break | How likely for a user |
|---|---|---|
| Q8: any unit in the last sync's left-out list counts as "already left out" | A second damaged preset, reply or conversation would go out without the question | rare: two damaged units at different times |
| Q3: a choice to publish looks at the tips only | An item only the phone's own last sync had | rare |
| Q4: a sync that can't be read counts as "did not have it" | The phone's last sync is gone from the folder | rare |
| Q2: a connection the last sync doesn't know is not asked about | A new connection whose key died before its first upload | rare; other devices lose nothing |

- Benefit: Q8 guards the ruling MC-17342 itself, so it is the one most worth adding. No cost to the user.
- Tests for all four are ready to copy from `scratch/g2/g2extra.test.ts`. By MC-16770 a missing test for a rare case is not a `verification-gap`.

**A2. A connection with a blank name gives a blank line in question 1.** The question still comes and still works. The coder's report names it too. Dropping it is fine.

## The points of the brief

### 1. `portable.ts` and `folderKeys.ts`: correct
- Id, length and checksum come from the new frame; the source keeps the stored unit's own Ref. The kind is `KIND_LEAF`.
- The settings leaf is not in the phone's push table. After a pull, the last step (b8) builds without the unlock step, so the recorded table does hold an entry for it. That is harmless: a phone's build never trusts that entry and doesn't count it.
- An empty key can't come from a vault that gives no answer: `unavailableNow`, a thrown vault error and `late()` all give `locked`, and `buildPortable` then throws.
- The carriers are well-formed records only, so `key` is always a string. No malformed record can lose its envelope silently.
- The errors are fixed texts. The vault's own error is dropped.

### 2. `planCommit` and `PullLeaf.local`: correct
- **Run:** a pull with equal settings, cut at `after:pullBegin`, `before:pullCommitting`, `before:pullLanded`, `after:pullLanded` and `before:pullAdvance`. Then the key is wrapped under a new envelope and Sync runs again.
- **Result, all five:** `pulled`, then `unchanged`. Every Ref resolves, the new envelope is kept, and no question comes.
- With only the length or only the checksum taken from the target, the store is damaged, and the PR's tests fail.

### 3. The questions: correct
- Only `publishBuild` and `publishSuperseding` publish a root. The second puts the folder's own tree on top again and holds nothing of the phone, so it owes no question.
- **After "Cancel":** question 1 gives `declined`, with nothing written. Question 2 gives `canceled`, and the pending push and its packs stay. A recorded choice is dropped in both; I ran it for question 2, and the next Sync asks about both sides again.
- **Deleted items** ask nothing. The PR's tests cover a preset, a conversation and an asset.
- **No endless question, run:** a damaged preset is uploaded without, then the phone edits, a PC uploads, the phone takes it and edits again. One question in total.
- **What is not known asks, run:** the last sync's root is gone from the folder, and the question comes.
- Ids are compared only with the phone's own last sync, and no key value is taken from a sync.

### 4. The desktop: unchanged
- Without `deps.phone` the build, the calls and the results take the old branches. `localFrames` and `buildLocal` give the same answers for the two old source kinds.
- Existing tests: one row added in `texts.test.ts`, one test added in `bootText.test.ts`. No other existing test is edited.

### 5. Android stays closed
- The PR has no Rust change. The sync folder commands still pass `platform_gate(cfg!(desktop))`; the only Android gate there is the existing self-test.
- `phone` is added only where the platform has a key vault. The host is installed as the first step of `vaultBoot`, so a started phone never reports `none`.

### 6. Tests: they assert what their names say
See the evidence below. The survivors that matter are in A1.

### 7. Texts: correct in all 8 languages, read in context
- `lostKeysEffect`, `leftOutHad`, `leftOutUnits` and `flaggedSync` keep the consequence, the remedy, "may have had" and "can also lose" in every language.
- The words for task preset, alternative reply and saved conversation match the existing sync texts in the six languages I compared: German, Japanese, Korean, both Chinese and English. For Spanish and Vietnamese I read only the new strings and their neighbors.
- One and many are separate sentences. The buttons match the sentences: "Cancel", "Upload anyway", "Upload without it" or "them".
- The names are shown as plain text, at most 20, each cut to 100 characters.

### 8. Comments, commit messages and PR body: true
- Checked against source: sync folder commands closed on Android, no Rust or format change, 0.1.6 in development builds only, when question 1 comes back, and which existing tests changed.
- The merge commit has no conflict edits.

## Evidence
All runs were in a copy of the commit, through the queue, with made-up keys. The vault and the folder are simulated; nothing ran on a phone.

| Run | Result |
|---|---|
| The PR's phone and `folderKeys` tests, plus my first 10 scenarios | 58 passed |
| My scenarios after two were added | 12 passed |
| The phone tests and `bootText`, with the sync and boot sources of the merge base | 32 failed, 133 passed. The failures are the intended ones; the named guards and the "asks nothing" cases pass before and after |
| 10 existing files: `portable`, `syncPush`, `syncPushRows`, `pullCommit`, `pullRecovery`, `syncRun`, `syncDiff`, `syncCheck`, `texts`, `localeParity` | 459 passed, 1 failed |

The one failure is `texts.test.ts` opening `sync_folder/mod.rs`, which my copy left out. It says nothing about the change.

**Mutants:** 30 of my own choice, 22 killed by the PR's tests. The 8 survivors:

| Mutant | Judgment |
|---|---|
| Q2, Q3, Q4, Q8 | real test gaps, killed by my scenarios (A1) |
| K4, `late()` ignored | can't be reached: the snapshot classes every envelope first |
| K6, "dead" without the plain-key check | matters only if two carriers share one envelope |
| S4, "rebuilt" always set in `pushInSession` | the page's Sync publishes through `publishAs`, whose same mutant is killed |
| D1, the difference screen reads the stored unit | no visible effect found; my scenario doesn't kill it either |

**Not run:** full suites and type checks (CI does them), any device, the real Android Keystore.

## Artifacts
In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncsaf2/scratch/g2/`:
- `g2extra.test.ts` (my scenarios; it writes a log to `out.txt` through `LOG`), `mut.mjs`, `mut2.mjs`
- `mut.txt`, `mut2.txt`, `out.txt` and the `*.log` files

The repository copy is deleted, after its link to `node_modules` was removed without following it. Nothing was written in the repository.
