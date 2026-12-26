# Roadmap to 0.1.1, first public release (opened 2026-12-11; tracker #1825)

> **Finished (2026-12-25):** this release plan is complete; history only.

Written by lane A on the maintainer's instruction of 2026-12-11: "we are now slowly moving toward 0.1.0 release. Create roadmap and start staging the ticket accordingly. No hard deadline but sooner the better. Fix as much of the currently open issues as possible before release." Rulings behind it are MC-10711 to MC-10715 in `Agents/mc/laneA-1211.md`. GitHub issues on yor42/RisuTanium stay the ticket authority; this file orders them. `Agents/Roadmap.md` stays scope history.

## Scope rulings (maintainer, 2026-12-11)

- **Platforms:** Android plus desktop. The Android release-signed universal APK and the first desktop (Tauri) release both gate 0.1.0; the checklist is #515 plus the readiness audit below.
- **Utility and Hybrid epic: everything is in.** #1265 (T2 security policy), #1266 (T3 persistence), #1267 (T4 workspace record), #1268 (T5 MCP), #1269 (T6 external folder, desktop first) and #1271 (T8 Hybrid sizing and build) all ship before 0.1.0, on top of the merged Home work (#1581 S1-S5).
- **Deferred past 0.1.0:** #410 (.rtb sync folder) and #1651 (native out-of-process Lua host) with its spike #1717. #1716 (TL-2, release Lua after idle) already started and continues as a bounded memory change; it is not the native host.
- **Performance bars are soft** (MC-7895): measured wins ship and the rest are filed. Correctness, safety and data-integrity bars bind. MC-350 holds: from the first release-signed install on, every later build reads saved data in place without loss.
- **Device policy:** CDP, including the file chooser for synthetic imports, is standing for device sessions with no per-run approval (MC-10710). Leases, never the Fold 7, synthetic data, no secret fields and no hand-edited app state still bind.
- Everything not named deferred and open on 2026-12-11 is in scope for 0.1.0 unless a ticket is closed as not needed.

## Release gate (what must be true to cut 0.1.0)

1. Every `release-blocker` issue closed and every Tier 2 critical-contract PR merged with its Gate 2.
2. The Utility and Hybrid epic tickets above merged, each with its device rows run or explicitly dispositioned.
3. Import/export, restore and backup (.bin, .rtb) round trips pass on a Note 9 at the real library scale (485 and 965 characters synthetic), including the #1634 and #1709 owed rows.
4. MC-350 forward-migration check: install the release APK over the previous MVP's synthetic data and read it without loss.
5. Desktop: #515 checklist done by the maintainer (updater key, unsigned installers), a desktop smoke pass on Windows and one Linux deb/rpm check, and the `.bin`/`.rtb` compatibility rows on PC.
6. Device-row tracker #349 has no unowned row.
7. Release identity and version strings reviewed (`#273` CHORE-60 identity; version bump to 0.1.0 in package, tauri and Android configs) in the readiness audit.
8. Open `follow-up` issues are either fixed or labelled `post-0.1.0` by the maintainer.

## Waves

### Wave 0, in flight on 2026-12-11 (do not restage)
| Work | Ticket / PR | State |
|---|---|---|
| Plain-HTTP boot fix | #1798 / PR #1821 | CI running |
| Hardware Back | #1793 / PR #1820 | CI running; device row DV-back1 owed |
| Bridge-mode indicator + harness | #1762 / PR #1822 | open; D4 row owed |
| #1634 import/export workers | S-A, S-D remain (S-C, S-E merged) | session alive |
| #1709 binary write path | S4 next (S3 merged) | session alive, asks maintainer first |
| #1581 Home per-mode | S6 next (S5 merged) | session running |
| Lua release after idle | #1716 TL-2 | session running (Opus) |
| Chat open measurement | #1788 G6a, #1818 G6f | sessions running |

### Wave 1, stage now (disjoint from wave 0)
- **Release readiness audit** (#1823): version strings, signing and updater, Android/desktop build pipelines, installers, store identity, MC-350 install-over check; output is a findings file and the gap tickets.
- **#1265 T2 capability security policy** (Tier 2, Opus; blocks T5-T7). First of the epic; asks the maintainer its product questions before building.
- **#1266 T3 conversation persistence** (Tier 2 critical, Opus). Persisted format: serialize with other persisted-kind work; starts after T2's plan is approved so the capability classes it logs exist.
- **D-2 CHUNK 60 s freeze** (#1824): each CHUNK/CHUNK_SIBLING send froze about 60 s in device batch 2; correctness class, size it.
- **Owed device rows batch 3:** #1634 S-C restore rows (needs a host-readable .rtb), #1740 D1/D2, #1793 DV-back1, #1798 plain-HTTP row, #1762 D4, S5 DV1/V3 (in S6), #1718 D-2 CHUNK retest.

### Wave 2, after wave 1 gates
- #1267 T4 workspace record (after T3 plan; Tier 2 critical).
- #1268 T5 MCP (after T2 and T4; security).
- #1269 T6 external folder, desktop first (after T2; security).
- #1271 T8 Hybrid sizing and build (after T3 and #1581 S6).
- #1634 S-A, S-D, then #1786 and #1795 (same files as the #1634 session: serialize).
- #1709 S4 and #1726 (binary stage commit).
- #1740 / #1804 Home first-mount measure then split, #1761 part 2 (marks; critical), #1734.

### Wave 3, parallel filler (hygiene and measured perf, soft bars)
#1788 to #1792 chat open (G6b needs your ruling), #1799 yaml, #1800/#1801/#1814/#1815 toBlob family (#1815 needs a ruling), #1802 L-1 Lua, #1803 timeline hook, #1805 to #1812 eager graph, #1813 code-cache probe, #1664 plugin bridge pieces, #1727 renderer-unresponsive events, #372 TalkBack, #1463 bottleneck hunt, #1282 auto-approve eval (needs real model calls: ask), #1682 and #1670.

### Release lane (maintainer actions)
#515 steps, release APK build and install over data, tag, desktop publish. Not ticket work; lane A prepares the checklist and the evidence list.

## Staging rules for this roadmap
- Ticket sessions are staged one per ticket, one worktree, branch and PR each. The cap counts live code-writing dispatches (6), not sessions; device work has its own cap of 2 through leases.
- Serialize only real shared files or contracts: persisted-format tickets (T3, T4, #1634, #1709), `fieldRegistry`/history core, Home/Utility screens.
- Every critical-contract PR uses opus-reviewer. Red CI always goes to the maintainer.
- A ticket that cannot finish before release is labelled `post-0.1.0` after the maintainer agrees; nothing is dropped silently.

## Amendments (2026-12-11, later the same day)
- **Release number:** the release is **0.1.1** (MC-10716), not 0.1.0; "0.1.0" above is the working name from the opening request. Labels `release:0.1.1` and `post-0.1.1` (#1835).
- **Epic status:** the Utility and Hybrid tickets were largely built before this roadmap (see MC-10719 block in `Agents/mc/laneA-1211.md`); remaining work is stage-level and runs through their own sessions.
- **Readiness audit done** (#1823, `Agents/Findings-2026-12-11-0.1.0-readiness.md`): version bump merged (#1846); open: signed candidate APK for the MC-350 install-over check and in-app update E2E (T1/T3, need the maintainer's release key), release environments and secrets (#515), macOS runners (#1855), identity copy proposals (`Agents/stages/1832/PROPOSALS.md`).
- **Device batches:** the #349 triage (`Agents/Findings-2026-12-11-349-triage.md`) collapsed 36 rows into B1 (#1831), B2+B4 (#1842) and B3 (#1843); the post-0.1.1 list was approved.
- **Desktop:** smoke done on the PC (`Agents/Findings-2026-12-11-desktop-smoke.md`); hardware-owed rows: Linux runtime, arm64, macOS, Windows arm64.
