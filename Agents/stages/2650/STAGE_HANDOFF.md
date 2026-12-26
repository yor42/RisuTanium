# Stage handoff: #2650 (remembered read permissions)

Date: 2026-12-26. PR #3016, branch `claude/irisgrants`. One stage; nothing is left to build for this ticket.

## State
- Sizing, plan (design 2), Gate 1 round 1 [EDITORIAL], implementation, translations, live check and Gate 2 round 1 [EDITORIAL] are done.
- Gate 2 read ef45f3339. After it: the ja, vi and de private question lost a sentence the English does not have (aac75002b; the reviewer checked that diff too), its three editorial findings were answered (ac0554256: two tests, two comments), and main was merged (7e2f406c5, only the locale files overlapped, no conflict).
- CI passed on ef45f3339. The final head needs its own green run before the merge.

## Decisions
- Rulings MC-16790 to MC-16793 (`Agents/mc/irisgrants.md`).
- The permissions are in the device-local file `consent/appdata-read-grants.json` (`v: 1`), per assistant and character, with the assistant's `readsEpoch`. An entry counts only under the same epoch.
- The file is read at each tool call. A removal therefore counts at the next call, also from another page.
- `peerReads.ts` looks at a peer's assistant list before the sync waits, asks or parks, and ends that assistant's reading on this page.
- `appDataOwner.ts` was changed outside the plan's file list: a delete suggestion that only a remembered permission admits is written to the audit log. Accepted; Gate 2 agrees. No test asserts that row.

## Evidence
| What | Where |
|---|---|
| Plan, checklist | `PLAN.md`, `CHECKLIST.md` |
| Gate 1, Gate 2 | `g1-r1.md`, `g2-r1.md` |
| Implementation, tests failing on the base, mutants | `implA-1.md`, `implB-1.md` |
| Two pages on one server | `live-1.md` |
| Translations | `translate-1.md` |

M1 to M29 are all killed. The two tests added after Gate 2 fail when the release of the seal is removed.
F6, F8, P2 and Q3 were not run on the base. No Android phone and no Tauri build was used.

## Unresolved
No open question and no follow-up issue. The known limitations are in the PR body.

## Next
Lane A folds `Agents/mc/irisgrants.md`, merges on green CI and removes the worktree.
