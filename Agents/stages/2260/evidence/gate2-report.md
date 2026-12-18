EDITORIAL (about 36 claims checked: 31 CONFIRMED, 3 WRONG/OVERSTATED needing wording fixes, 2 UNSUPPORTED/unverifiable-here, 0 blocking)

## Summary
No structural or safety-relevant error. Source citations in sections 2-5, MC quotes, probe table and handoff match. Wording fixes below; none changes a conclusion. Method: reread source at worktree C:/Projects/RisuAI/.claude/worktrees/node2260 (untracked docs only, no repo writes). Execution: none; the probe was not rerun (log and script compared). Reasoning/reading only.

## DOCUMENTS
Agents/stages/2260/INVESTIGATION.md, STAGE_HANDOFF.md; inputs: evidence/probe-log.txt, probe.mjs, run-report.md, srv-report.md.

## Required corrections (EDITORIAL)
1. WRONG: "24-thread" (N-10 row; section 6 Reading "24-thread desktop"). i9-13900KF is 24 cores / 32 logical threads (Get-CimInstance on this PC: 24/32). Write "24-core/32-thread".
2. WRONG: section 4 H2 "`runSendWith` (about 570 lines)". Source: function spans utilityConversation.svelte.ts 1345-1872 = 528 lines (the run packet itself cites :1345-1872 and gives no 570). Write "about 530 lines".
3. OVERSTATED: H2 "an Android headless native core, rejected under MC-1451 and MC-175". Study line 15 only says "do not start ... D (headless core, XL ... contradicts MC-1451)"; line 21 decision 3 is a recommendation ("Rec: yes (MC-1451, MC-175)"), and the doc itself says it has no recorded answer (MC-4900-region note at Maintainer-Context.md:43122 supports "no entry found"). Write "recommended against by the study, citing MC-1451 and MC-175; decision 3 unanswered".

## Optional notes (minor)
- Section 6 "The page requested only 127.0.0.1:6281": probe-log line "request hosts: 127.0.0.1:6281, " has a second empty-host entry (non-http URL such as data:/blob:); say "only requests to 127.0.0.1:6281 plus non-network URLs" or "no external host".
- Section 6 visibility: hasFocus() true was logged only at the start (09:28:02); the end sample logged visibilityState only. Reword "visible at start and end, focused at start".
- Section 2 "#2235 ... Remaining limits L1-L4": the 2235 handoff also lists N1 (consent asked while a client starts/signs in is not re-gated). Add "plus N1" or say "limits L1-L4 (and N1)". Section 8 Q5 same.
- Q5 wording "MC-13206 holds new storage writers until #2235 is resolved" is broader than the ruling ("writers that depend on the resolution of #2235 (or similar data-integrity issues) wait"). Narrow it.
- Section 6 setup facts (vite build exit 0, Node v24.19.0 CVE warning, PORT 6281, dist link, run1/run2 kept in scratch, Chrome stable) are not shown in probe-log.txt/probe.mjs (script shows chrome path, ports 6281/6282 args, dead proxy 127.0.0.1:9 only). UNSUPPORTED by repository evidence; plausible, labelled MEASURED. Acceptable if the scratch logs exist; I did not confirm them.
- "about ten processes": log shows 15 at load, 9 at idle; fine as written for the idle window.

## CLAIMS CHECKED (totals: 36; CONFIRMED 31; WRONG 2; OVERSTATED 1 (plus 4 minor notes above); UNSUPPORTED-here 2)
Section 2 rows (all CONFIRMED against source unless noted):
- Process model server.cjs 3396-3428 (http/https createServer, no cluster/worker/child_process grep hits): CONFIRMED. exportJob.cjs not read (doc discloses in section 9).
- handleWrite 2340; revision before content comment 2399-2412; tmp-rand then rename 2460-2463; transaction 2419+: CONFIRMED.
- if-match 2422-2430, 409 at 2495-2499, unconditional without header 2373-2376; node.ts 151 and 264 writeChecked/ifVersion: CONFIRMED.
- Compaction default 20000 (167-171), compactRevisionsSync 226/303, compactRevisions 371: CONFIRMED; second-process case labelled INFERRED: fine.
- Writer identity / CAS commit key: node.ts 184 casCommit, 264; saveLoop.ts 937-964 epoch/line/seq: CONFIRMED.
- Peer feed: server 2475-2478 bumpStore2Feed only for STORE2_COMMIT_HEX guarded; 2541-2542 25000 ms and 32 waiters; nodePeerFeed.ts 4-16 visible-only, never correctness dependency: CONFIRMED.
- bootDispatch.ts 439-447 lineage + fastForward only for kind 'node'; saveLoop 963-965 descends logic and 1185-1226 park prompts (Node: no save-mine): CONFIRMED.
- Auth: ES256 token lifetime 5 min client (nodeStorage.ts:99) and MAX_TOKEN_LIFETIME_SECONDS 3600 (server 736); known key hashes persisted, pushed without expiry (1712-1713); fixture enrol nodeServerFixture.ts 331: CONFIRMED.
- appStore.ts 62-80: isTauri -> createTauriFilesStore first; node store only if isNodeServer; platform.ts 19-20: CONFIRMED.
- env-secret 1640-1656, isResolvableEnvName 827-834 (RISU_*_KEY|TOKEN or RISU_ALLOWED_ENV), authenticated-only; secretRef.ts 70-94 fetches it on Node: CONFIRMED (any enrolled page can read; names guessable: reasoning, sound).
- Stream jobs: 600 s default/3600 max (620-621), 64 jobs, 4 clients, 512 events/2 MiB (633-634), PROXY_JOB_POLICY allowPublic:false (888), 30 s done grace (627, 1234) and 60 s GC tick (626, 3436-3452), oldest dropped (1207-1214): CONFIRMED.
- Timers (upload reaper 2763, ws ping 3371, feed waiter 2597, stream GC): CONFIRMED housekeeping only.
- utilityAvailable() 482-484: `(isDesktopTransport() || isAndroidTransport()) && getPageStorageMode().kind === 'store2'`; docblock says Node refused: CONFIRMED.
- #2235 paragraph: PR #2252 merge in git log; UtilityScreen.svelte:34 imports registerDraft (localDrafts); STAGE_HANDOFF 2235 L1-L4 match doc paraphrase; "items 1 and 2" of the experiment list (drafts; parked page must not start a run): CONFIRMED.
Section 3:
- N-1 MC-3370 ("Web and Node-hosted stay hidden") CONFIRMED; experiment steps a-c CONFIRMED.
- N-2/N-3/N-4: CONFIRMED (L3 held write lost on Reload; page-unit grouping of 64 not re-checked here, labelled UNCERTAIN, fine).
- N-5: DESIGN.md 130 (sched marker on appended user turn) and 143 (settles only if stored last turn is this sched turn), 126 Tauri-only and visible-only, B-T24 line 206 refuses Node: CONFIRMED; "per device, page-instance owner" per 120/B3.3: CONFIRMED.
- N-6: askPrompt (alertPrompts.ts 220-234) takes only an abort signal, no timeout: CONFIRMED. toolCapability.ts 61 workspace-write autoApprove:true (eligible); approvalSlot.ts docblock "INERT" CONFIRMED. MC-3371 "Always allow for this workspace" CONFIRMED. MC-12894 never auto-approve CONFIRMED.
- N-7: VaultPlatform 'none' exists (keyVaultStore.svelte.ts:22); MC-3074/MC-3076 quotes CONFIRMED.
- N-8: MC-9732 (page Worker, never server process) and MC-8003 (Node host-folder route rejected) CONFIRMED.
- N-9: MC-191, MC-874, MC-884 CONFIRMED.
- N-10: MC-003 (Pi 3 1 GB) and MC-690 (Pi 3 floor for Node hosting only) CONFIRMED; "24-thread" WRONG (see 1).
- N-11: MC-13201 (native notification, in-app list fallback; no push chosen) CONFIRMED; MC-13211 says a push service needs its own decision (it cross-references MC-13200): CONFIRMED.
- N-12/N-13: CONFIRMED against server stream-job code and 2235 L4.
Section 6:
- Table rows against probe-log.txt: all figures match exactly (68/69; 70/73, 15 procs 718/411; 71/72, 9 procs 582/381; idle 578/364, 577/363, 577/363, 578/363; close 71/72, 0): CONFIRMED.
- WorkingSetSize and PrivatePageCount are summed over the Chrome process tree by parent PID (probe.mjs sample/treeOf): CONFIRMED; "private is commit charge (PrivatePageCount)" CONFIRMED.
- 243 ticks, max lateness 14 ms, visible/hidden=false: CONFIRMED (see minor notes). 0 page exceptions: CONFIRMED.
- Server ~70 MB consistent with MC-290 (idle 70 to 72 MB, Maintainer-Context.md:9835; that figure is RSS, probe is working set): CONFIRMED.
- "Three attempts" and the build/Node details: UNSUPPORTED here (see notes).
Sections 4/5/8/10:
- Import closure 589 static / 824 dynamic: run-report.md 68-69 and 95 say indicative/regex-based; doc labels "counts indicative" and section 9 "indicative only": label CONFIRMED (count not rechecked). "about 570 lines" WRONG.
- DESIGN.md 120 (owner, boot interrupted), 125 (injected {now, zone, isVisible, storeKind, request, state, notify, sleep}), 126, 130, 143, 206 (B-T24), 239 (desktop window closed at 08:00 missed, N3/N4 MC-13205), 273 (N4 reuses #2194 records/ledger/claim): CONFIRMED.
- Backend-separation study line 15 (D XL, do not start, contradicts MC-1451) and 21 (decision 3 Rec yes): CONFIRMED as to content; "rejected" OVERSTATED (see 3). The "Findings-2026-12-18-always-on-assistant-review.md section 8" quote not checked.
- BACKGROUND-DIRECTION FR-3 (:20), FR-8 (:25): CONFIRMED incl. "not a committed product requirement".
- Section 8: Q3 env-secret exposure statement CONFIRMED (server.cjs 1640-1656, 827-834). Q1 "copy says presets are saved on this device" CONFIRMED (experiment findings, en.ts:6289 cited there). Q5 L1-L4 paraphrase CONFIRMED (see N1 and MC-13206 wording notes). No question carries "(Recommended)": CONFIRMED by reading.
STAGE_HANDOFF.md vs INVESTIGATION.md: 13 limitations, seven candidates (H1, H2, H2b, H3, H4a, H4b, H5), five questions Q1-Q5 in the same order, 360-410 MB, visible, four minutes unthrottled, "MC-13310..13319 unused" (UNVERIFIED here, no record checked), "evidence/ ... Gate 1 reports" (gate1-r1/r2 present): CONFIRMED / consistent.

## Confidence labels stronger than evidence
- Section 6 setup details labelled MEASURED without a repo artifact (see notes). H1 "MEASURED" resource cost is fairly scoped (idle empty-profile, Windows commit); no overreach.
- Section 2 header says VERIFIED, "re-read where marked": rows not marked rely on investigator packets; I reread all server rows cited and found no discrepancy, so acceptable.

## OMISSIONS
- #2235 N1 limit omitted from the "L1-L4" statement (non-blocking).
- No safety-relevant evidence missing.

## Line endings / churn
None: I wrote nothing in the repository.
