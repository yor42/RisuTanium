[REJECT]

# Gate 1 review: Agents/stages/2260/INVESTIGATION.md (#2260 / N5), round 1

Reviewer: adversarial-reviewer (fresh, native). Checkout: C:/Projects/RisuAI/.claude/worktrees/node2260, base bc637622b, document untracked. Nothing in the repository was modified; no scratch artifacts were written beyond this report. No commands were run that execute app code (all checks were source reads and greps; no test or probe re-run, because the probe needs Chrome and a built dist and its raw log and script were re-read instead).

## Summary

Most of sections 2 and 3 verify against source. Two linked errors in the candidate comparison are decision-relevant and need a rewrite of H4, H3's wake-target text, section 5's last bullet and item 2 of section 7: the document treats a desktop or Android Tauri app and a Node-served page as able to share one store, and they cannot. Everything else is wording or labelling.

## Findings

### F1 SUBSTANTIVE (fix-in-this-PR): H4 "desktop runs against the shared store" is not possible in this architecture; the comparison row "Rulings touched: none new" is wrong
- H4 body (INVESTIGATION.md 123-135): "The maintainer's PC (resident Tauri app...) runs scheduled turns against the shared store; the Node server stores and relays", "Rulings touched: none new", table row "none new".
- Source: `src/ts/storage/store/appStore.ts` 62-80: `isTauri` always selects `createTauriFilesStore` (device-local files); only `isNodeServer` pages get the Node HTTP store. `src/ts/platform.ts` 19-20: the two flags are separate. So a Tauri desktop app never reads or writes the Node server's store2 tree; it has its own. The phone browser and the Node server share one tree; the desktop app does not.
- Consequence: for a user whose data lives on the Node server, H4 is either (a) a browser tab on a desktop (a page on a Node-served store; that is H1-on-desktop and hits MC-3370 exactly as N-1 says, "H4-as-browser", line 52, which the H4 body and comparison table contradict), or (b) a new mode where the Tauri app opens a remote Node store (does not exist; a new storage client, product decision and security surface). Scoring H4 as "no server cost, no new rulings, reuse of the desktop app and D1" is unfair to H1/H2 and hides the cost. Also the H4 "(b)/(c)" cells and "Multi-client: a page-class writer" assume the shared store.
- Needed: split H4 into H4a (desktop app on its own local store: independent of the Node server entirely, so not a Node candidate and not an answer to #2260) and H4b (always-on browser/other client on the Node store: MC-3370 applies; name a Node-side sidecar process using the HTTP protocol here too, see F5). Fix the table row and the Rulings column.

### F2 SUBSTANTIVE (fix-in-this-PR): "desktop plus Android without any Node runner" needs a cross-host claim is unsupported
- Text: section 5 last bullet (169), section 7 row 2 ("Needed by every multi-host future, including desktop plus Android without Node"), H3 complexity line (119), H4 duplicate line (128).
- Source: same as F1. Desktop and Android Tauri apps each have a local store; #2194's `utilitySchedules` list lives in that store's config root and its arm and ledger in the device-local `consent/schedule-state.json` (`Agents/stages/2193/DESIGN.md` 99, 108-120). Nothing in the repository's store layer shares a tree between two Tauri hosts. Two hosts can fire the same slot only when they reach the same tree, which today means pages (browser tabs, a headless page) and a server runner on one Node server. (No cross-device sync feature is cited anywhere in the document; the docs packet only found the sync-report appendices, which describe none that shares the tree.)
- Consequence: N5-a's justification is narrower than stated (Node multi-client only, until a sync feature exists). Priority 2 stays defensible for Node, but the document must say so, and must not claim H3 "is useful even if no Node runner ever exists".
- The #2194 claim contract itself was confirmed per device and page-instance: DESIGN.md 108-109 (device-local state, "Never in the database"), 112 (in-flight set), 120 ("claims record a page-instance id; at boot, claimed with another or no owner becomes failed: interrupted"), 126 (Tauri-only, visible-only), 206 (B-T24 refuses a Node store), 238-239 and 273. The document's description of it (N-5, section 5) is accurate; only the multi-host scope claim is wrong.

### F3 EDITORIAL (known-limitation or fix now): N-5 omits an existing data-level duplicate guard
- DESIGN.md 130 and 143: a scheduled run appends a user turn carrying `sched:{id, slot}` and settles only if "the stored last turn is this sched turn". Because that append goes through the single store2 CAS, a second host reloading after a lost CAS can see the slot already appended. N-5 alternative (i) ("claim through the store2 CAS") should cite this marker as the nearest existing mechanism and say whether it suffices or why not (a loser that has already started the provider request has spent money before it sees the marker). Relevant to the "Simpler path" note below.

### F4 EDITORIAL: key custody framing in N-7, N-9 and Q3 understates the existing exposure
- Verified: `POST /api/env-secret` (`server/node/server.cjs` 1640-1656) returns the raw value of any `RISU_*_KEY`/`_TOKEN` (or `RISU_ALLOWED_ENV`-listed) variable to any authenticated page; names are guessable and unset names answer 404, so a stolen password or any enrolled key (known keys never expire, 1707-1713) reads every such key, not only the one a connection references. Section 2 states the route; N-9 lists "env-held keys never returned to pages that do not need them" as a future mitigation but never says this is the current behaviour. Q3's "(Recommended)" option "Only server environment keys" is therefore not safer than plain profile keys against a stolen enrolled client; it is safer against silent copying only. State this in N-7 and in the Q3 text so the maintainer is not choosing on the strength of "nothing is returned".
- Also: the "(Recommended)" tags on Q1 to Q3 lean on rulings the scope line says are not presumed (MC-3370, MC-9732, key custody). Drop the tags or state the reason; Q2's tag in particular resolves a reading of MC-9732 in favour of H1 before the spike (MC-9732 text, Maintainer-Context 48961, says a Node browser page does run scripts in its Worker; a headless Chromium is plausibly "a browser", so the question is reasonable, but the tag presumes it).

### F5 EDITORIAL: a significant variant is not scored separately
- A Node sidecar process on the server host that runs the extracted core and talks to the server over the existing HTTP protocol (enrolled key, `/api/write-checked`) sits between H2 and H4. It avoids the in-process compaction assumption (N-2's second-process remark), keeps keys out of the web process, and is the only way a "server-side" runner reuses the page's store2 client. H2's text ("commit through a narrow server-side API") leaves it unclear whether the port is in-process. Add it as H2b or a note; no recommendation needed.

### F6 EDITORIAL: N-6 wording
- "only `workspace-write` auto-approves" (line 57) is inaccurate: `toolCapability.ts` 61 marks workspace-write *eligible* for an auto-approve judge, but the judge slot is inert (`approvalSlot.ts` 5-9, 50-52), so nothing auto-approves. Separately, an earlier "Always allow for this workspace" grant (MC-3371; capability flag `always: true`) lets a write run without a prompt on the device that holds the grant; N-6's failure scenario holds for a fresh headless profile but not for a runner that inherits grants (desktop). Say which.

### F7 EDITORIAL: MC-13212 labels
- N-4 marks an ARCH limit "P as a design choice"; N-10 marks a hardware/product-floor limit P. MC-13212's rule ("a limitation of the current architecture should not automatically become a permanent product restriction", bgdir.md 47, 143) wants N-4 as T (the feed could poll hidden pages, or a headless page is visible anyway, as section 6 itself measured) and N-10 as POL (MC-003/MC-690 floor) plus OS/RT, T if the floor changes. N-1, N-5, N-8, N-9 labels are fine. N-2/N-6 mix kinds acceptably.

### F8 EDITORIAL: MC-13206 gate not asked
- MC-13206 (bgdir.md 75-77): no new storage writers depending on #2235 "until it is resolved". The document records that #2235 merged but leaves L1-L4 (verified against `Agents/stages/2235/STAGE_HANDOFF.md` 29-35) and never states whether the maintainer counts #2235 as resolved for MC-13206. Section 7's closing sentence "none of these adds a storage writer" is true of H5 and N5-a(ii/iii) but not of N5-a(i) (claim through the CAS is a store2 write) nor of H1/H2. Add a fifth question or a sentence in Q1: "Is #2235 resolved enough for MC-13206 to allow a runner design ticket?".

### F9 EDITORIAL: probe reading (section 6) overstates slightly
- The raw log matches the table (probe-log.txt lines 4, 8, 10-13, 14, 16-18; re-read, not re-run). Caveats not stated: `PrivatePageCount` is Windows commit ("Private Bytes"), not resident memory, and Chrome on a 24-thread i9 spawns more renderer/utility processes than on a 4-core ARM board; the figure was taken on the first-run setup screen with no store2 session, so "its peer feed would stay connected" and "visible-gated code behaves as foreground" (INFERRED, correctly labelled) are unproven for a loaded page; stock Chrome, not `chrome-headless-shell`, was used. "A headless Chromium plus the server does not fit a Pi 3" (N-10) should read "is not shown to fit; the probe is a Windows commit-charge figure". The CVE note (`server/node/nodeVersionCheck.cjs` 1, 7) is accurate.

### F10 EDITORIAL: citation corrections
- Section 2 provider-keys row cites `src/ts/process/secretRef.ts` 70-94; the file is `src/ts/secretRef.ts` (lines 70-94 are right: readEnv, `/api/env-secret` at 79).
- Backend-separation study "option D" (Findings-2026-11-28-backend-separation-study.md 15, 21) is the Android headless native core, rejected under MC-1451 and MC-175; calling H2 "consistent with" it is an analogy, say so. The statement that decision 3 has no recorded answer is supported (Maintainer-Context 43122).
- H5 applies to ordinary chat on Node pages (Hybrid/Utility are hidden there, N-1), not to an "assistant run"; say so, because the (b) column then reads as chat-reply recovery only.

## Checks that passed (VERIFIED by me at bc637622b)

- server.cjs: revision log compaction, default 20000 (167-171), same global transaction (371-407); per-key write with `if-match-revision` check and 409 (2419-2432, 2493-2499); `/api/login` enrol and never-expire list (1698-1719); stream job constants (619-635: 600 s/3600 s, 64 jobs, 512 events/2 MiB, 4 clients, 30 s grace, 60 s GC), pending-buffer drop-oldest (1200-1217), job continues with zero readers (no abort on client close, 3384-3385 cleans only a done job), `allowPublic:false` job policy (888), GC loop (3436-3452), single http/https server with no workers (3396-3428), feed bump only for `store2-commit` on a guarded write (2475-2478), 25 s and 32 waiters (2541-2542). No scheduler or push timers found.
- Page: `utilityAvailable()` at utilityConversation.svelte.ts 482-484 is exactly as quoted; `askPrompt` (alertPrompts.ts 220-251) has no timer, only an abort signal; capability table lines 57-75; `nodePeerFeed.ts` 8-16 visible-only; `bootDispatch.ts` 439-444 gives only Node sessions `lineage` and `fastForward`; `saveLoop.ts` 950-965 and 1185-1226 give the descends/park/no-save-mine behaviour; stream jobs are used only for `openai_streaming` POST on a local-network route (`globalApi.svelte.ts` 3494-3515), so cloud replies are not jobs (N-12 correct); no service worker for non-Tauri pages (bootstrap.noServiceWorker test header), so N-11 holds.
- #2235: STAGE_HANDOFF L1-L4 text (29-35) matches; Utility input registers a draft (`UtilityScreen.svelte` 34, 94-99), so the "closes items 1 and 2" statement is supported (experiment findings lines 32-38).
- MC-3370, MC-9732, MC-8003, MC-13203, MC-13206, MC-13210, MC-13212 quoted without distortion. No wording amends a ruling; scope line 4 and section 8 are the correct posture, apart from the "(Recommended)" tags in F4.

## Answers to the eight numbered checks

1. Sections 2 and 3: accurate except the path in F10 and the wording in F6; nothing fabricated.
2. #2235 statement: accurate (F8 adds the missing question).
3. #2194 contract: per device and page instance, confirmed; its scope inference is wrong (F2).
4. Fairness and missing items: H4 is mis-scored (F1), a sidecar variant is missing (F5), env-secret exposure understated (F4); cloud replies not using jobs is covered (N-12); second server process covered (N-2 inferred).
5. Labels: F7.
6. Presumption: only the "(Recommended)" tags (F4) and "naturally ... cheapest cross-host claim authority" in section 1, which prefers N-5 alternative (ii) before the comparison; soften to "one candidate authority".
7. Probe: F9.
8. Order and questions: order is sound once F1-F2 are fixed (items 1-4 can start; 5 waits for Q1/Q2); Q1 to Q4 are AskUserQuestion-ready after dropping the tags and adding the F8 question. Q4 is a logistics question, not a ruling; ask it with the others only if a Pi measurement ticket is wanted.

## Simpler path (advisory, MC-777)

The duplicate-run and writer-identity problems come from one structural fact: the whole store2 tree has a single CAS commit key and #2194 keeps its claim device-local. A bounded simplification worth costing before N5-a: make the existing `sched:{id,slot}` marker plus the CAS append the cross-host claim (F3) and have a runner write only to its own schedule-owned conversation. That adds no authority, no endpoint and no new writer kind. Not proven sufficient (spend before the loser sees the marker); that is what N5-a should settle. Otherwise none found.

## Rebuttals from the previous round

None (first round).

## Limitations of this review

Source reads and greps only; no tests or the probe were re-run; Chrome memory figures were checked against the raw log, not reproduced. Charter v1.2 and the untracked Handoffs were not read (outside the worktree). Scratch written: none.
