[APPROVE]
441b3e87b26014585b57a9ca00a38e37b0d4ba36

# Gate 2: #3058 L50 part 1, a schedule may delete files

## Summary

- No blocking finding. The three core-rule questions are all "no" with a realistic path: no saved data is lost that the warning doesn't name, no outsider can set the switch, nothing gets stuck.
- Base: origin/main d5da38c6f. Worktree clean, HEAD equal to the commit above, before and after.
- One known limitation for the PR body (K1), one accepted one from the sizing document (K2), and two optional improvements (A1, A2).
- Not run: the app itself, a server, a real browser, the Rust side, svelte-check, the full test suite.

## Findings

No SUBSTANTIVE and no EDITORIAL finding. No false claim found in the commit message, the comments or the test names.

### Known limitation, one line for the PR body

**K1. Known limitation, no correction asked (rare and recoverable, gates.md point 3). A delete covered by a saved "Always" doesn't read the schedule's switch a second time.** EXECUTED (probe P5).
- Where: `decideToolCall` in toolAuthorize.ts. A delete that a saved "Always" covers takes the tier path (`covered`). After its log entry, that path reads the device's own delete switch again, but not the schedule's. Only `letApprovedUnattended` reads the schedule's again. So point 3 of the brief holds in full for the switch's own path, and only its first half for this one.
- Steps: turn on the device's delete switch in Settings, give a folder a saved "Always" for deletes, turn on "Delete files" on a schedule, and save the schedule with it off in the moment between the first read and the end of the log write.
- Likelihood: rare (a window of one log write, for one call). The next call is refused.
- Loss: one file, with an Undo copy, because that path needs one.
- Smallest correction, if wanted: see A1. Closure test: P5 with the expectation turned round (the file stays, two reads, log `auto` and `revoked`).
- Suggested line: "If you turn the switch off at the very moment a delete is being logged, a delete that a saved 'Always' also covers still runs once; Undo has a copy."

### Accepted limitation, checked

**K2. Deletes covered by a saved "Always" use up the run's change limit.** SIZING-L46-L50.md section 2, "Limits", states this. EXECUTED (P6): 21 such deletes all ran, and the next covered write was refused with `change-limit` and reported. The card stays true: deletes have no limit, other changes have one.

## Non-blocking improvements

- **A1 (advisory).** Leave the delete tier out for unattended runs (`unattendedRun === undefined && folderDeleteEligible(...)`). Every scheduled delete then takes one path, which closes K1 and K2 together. Cost: the log says "Allowed automatically" in place of "Allowed without asking, saved approval". INFERRED, not tried.
- **A2 (advisory).** `serverUndoLimits` has no test: a mutant that returns bytes as megabytes survives (M14), because the card's tests replace the function. The function is right today (EXECUTED, probe C: null, `default`, and own numbers with 80 MB plus 5 bytes give the correct values). It affects one sentence on the card only.

## The eight points

| # | Result | Evidence |
|---|---|---|
| 1. Off by default, only the user's save sets it | Holds | READ: `createRun` and `editRun` are called only by ScheduleRunCard.svelte; `writeArm` is the only writer of a run's confirmation, and reminders write one without authority. `applyRunEdit`/`buildRunItem` don't take the member. A list entry that carries `deletes` gives nothing (test executed). Not confirmed rows prefill as off. `makeArm`, `armAuthOf`, `authorityAuth` and the card each require File operations. The restore clear drops it (test executed). The server's state route accepts the runner's key, which the sizing check (E1) records as no new right |
| 2. Off changes nothing | Holds | EXECUTED: not offered; refused `class` with auto-approve "everything" (existing test), with a saved "Always" plus the device switch (P4), and with an approver present (B3) |
| 3. Read again | Holds for the switch's own path; K1 for a saved "Always" | EXECUTED: tests "turned off during a run" and "while the log entry is written"; M5 kills the second read |
| 4. Lets only `folder-delete` pass | Holds | EXECUTED: gate test over all classes; AGENTS.md refused `class`; `.git/config` stays (P7); no delete right refuses; failed log write refuses; Undo journal holds the delete; sub-task runs with it on and is refused with it off (P3); an attended delete still asks (P8). Files over 5 MB (P1) and script names (P2) are deleted, as MC-17491 rules |
| 5. Never put to the user, continuation | Holds | EXECUTED: with an approver the delete runs unasked and the write is asked (P7, B1). In a part that goes on: the same delete isn't repeated, a path the user denied stays, another delete runs under the continuation's ceiling (B2). READ: the server's and the desktop's reader of the stored rows accept any tool name, so a `folder_delete` row survives a pause; `continuedCreateNeedsYes` concerns new files only; a save during the wait changes `arm.at`, so the waiting call is refused |
| 6. Card texts | True | READ plus card tests executed. The sentence "Files are never deleted" is in no other string of en.ts. Desktop: Undo numbers equal `FOLDER_UNDO_CAPS`. Server: numbers from `/api/caps`, none when unknown; the server's lowest byte limit is 5 MB, so "over 5 MB" stays right. `deletable` asks for the same two rights as `folderToolRightsAllow`. With auto-approve the text no longer claims anything about deletes while the switch is on |
| 7. Older versions | Hold | READ at 5c72b686f, 038304591 and 85fd31b75 (version.json: 0.1.4, 0.1.5, 0.1.6): `armAuthOf` picks named members only, `isArmed` ignores `auth`, `unattendedGate` has no delete branch, and a save there rebuilds `auth` without the member. The old code was not executed |
| 8. Tests can fail | Yes | Mutants below |

Locales: all seven READ against English. Each keeps "any file it has access to", "without asking", "without a limit", the hidden instructions, the size limit and "no effect". The names "Folder access" and "Delete" equal the headings and right labels of each language. All eight files keep LF. The shortened texts lost only the two sentences that became their own.

## Tests run

All through lightrun.mjs with `--maxWorkers=2`, in the scratch copy.

- Baseline, unmutated: exit 0, 8 files, 308 tests.
- Probes A (8), B (3) and C (1): exit 0, 12 passed. Probes assert today's behaviour; P5 and P6 pass because K1 and K2 are as described.
- Mutants, each applied alone and restored:

| Mutant | Result |
|---|---|
| M1 gate ignores `deletes` | killed, 8 failed |
| M2 gate ignores `files` | killed, 1 |
| M3 switch isn't its own permission | killed, 4 |
| M4 switch also covers writes | killed, 6 |
| M5 no second read after the log entry | killed, 1 |
| M6 a delete may reach the approver | killed, 1 |
| M7 run snapshot drops `deletes` | killed, 3 |
| M8 offered whenever files are on | killed, 5 |
| M9 `armAuthOf` ignores `files` | killed, 2 |
| M10 `makeArm` ignores `files` | killed, 1 |
| M11 `deletable` always true | killed, 1 |
| M12 "never deleted" always shown | killed, 1 |
| M13 card saves it with File operations off | killed, 1 |
| M14 server Undo size in bytes | survived, see A2 |

## Maintainer questions

None.

## Open items

- The checks in the running app (desktop and server) are still open, as the PR body says.
- `pnpm check` runs in CI on the draft PR; not checked here.

## Artifacts

Under C:/Users/yoonc/AppData/Local/Temp/risu-b715/scheddel/scratch/g2: `t/` (the copy; its node_modules junction was removed, not its target), `probes/` (probeA, probeB, probeC), `mut.cjs`, `mut.log`, `base.log`, `probe.log`. Nothing in the repository was changed.
