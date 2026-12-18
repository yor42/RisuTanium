# Always-on assistant on a self-hosted server: feasibility review

**Status:** INPUT (idea-stage review for the maintainer; not a decision). 2026-12-18, snapshot origin/main `30db5f7f8`. Refs #2150.
**Asked for by:** the maintainer's proposal "An always-on assistant for self-hosted RisuTanium" (18 Dec 2026).
**Scope:** read-only research. This review creates no tickets, changes no decisions and commits to no architecture, storage design, model hosting, permission default, hardware minimum or delivery stage.

**What "N0 audit" means here.** The repository has no document named N0 and no N0 to N9 outline. A search of `Agents/` for `\bN0\b` finds only a device-pass step, a roadmap note quoting it and a test id. As lane A confirmed, this review treats the decision audit `Agents/Audits/RisuTanium-Constraints-Audit.md` (AUD-, CAND- items) as the N0 baseline. It cites that audit's items and does not redo them.

**Labels used throughout.**
- *Shipped:* on main and in the product.
- *Merged, not released:* on main, but no release has carried it yet.
- *Designed:* a written design exists; no code does.
- *Decided:* a maintainer ruling (MC id) exists, but no design or code yet.
- *Proposed:* only a research recommendation.
- *Open:* nothing answers it yet.

File and line evidence is in the appendix (E-numbers).

---

## 1. The short answer

| | |
|---|---|
| **Recommendation** | **First check one uncertainty: can Hybrid and Utility run correctly in a browser opened on the Node server?** Defer anything that runs with every browser closed. |
| **Strongest reason** | Today the assistant runs only inside an open app page (E1, E9). The server stores data and relays model calls, but it never runs a model turn, a tool, a timer for you, or a notification (E5, E6). Capability (a), opening Hybrid or Utility in a Node-hosted browser, is held back mainly by one platform check and one decision (MC-3370, E2, E3); the storage engine underneath is already the same (E4). Capabilities (b) and (c), work that continues or starts with no browser open, each need a new place for the assistant to run, outside the page. Earlier studies advised against building that (E20), and the consent rules for unattended work are undecided (E17). |
| **Main trade-off** | Starting with (a) delivers "start on my phone, review on my laptop, same persona, same conversation". It does not deliver "close the browser and it keeps going". Any path to that runs into the same missing piece: a process that owns runs without a page. |

**Most everyday value for the smallest change:** browser access to Hybrid or Utility on the Node server. It is the precondition for all three scenarios, and the pieces you want to come back to (the conversation, the "interrupted" marker, the upcoming checklist) already live in shared storage. The reminder comes second, provided it is reshaped so it needs no push channel (section 6).

---

## 2. Three capabilities, three very different costs

| Capability | What exists today | What it would take | Relative size |
|---|---|---|---|
| **(a) Opening Hybrid or Utility from a browser on the Node server** | A Node-hosted page already uses the same storage engine (store2) as the desktop and Android apps, sends model calls through the server and coordinates saves with other devices (E4, E7, E11). Hybrid and Utility are hidden only because the page is not the desktop or Android app (E2), as MC-3370 decided: "Web and Node-hosted stay hidden until a later decision" (E3). | Revisit MC-3370. Then check that conversations, the in-app virtual workspace, pure tools and the approval cards behave correctly on a page with no native side. Real-folder tools stay unavailable (MC-8003, E13). | Small to medium; unknowns listed in section 7 |
| **(b) A started task finishing after the browser disconnects** | The run lives in page memory. Only your message (at send) and the finished reply (at the end) are saved (E9). Closing the page loses the in-flight reply, its tool results and any pending approval, and the conversation then shows as "interrupted" (E10). One small exception: a streamed model reply relayed by the server keeps buffering for up to 600 s with no browser attached, but only for local-network model addresses. It is never written into the conversation (E8). On Android, S0 keeps the app alive while it is *hidden*, not after it is closed (E15). | A runner outside the page: something that owns the run, holds the model key, applies the tool rules, stores progress, and hands an approval to whichever device connects next. That is a new runtime. The backend-separation study rated a headless core XL and recommended against starting it (E20), and MC-9732 keeps scripts out of any server process (E6). | Large |
| **(c) An arranged task starting later with every browser closed** | Nothing schedules anything. The reminder tool (#2192) and tool-free scheduled runs (#2194) are *decided* as ideas (MC-12892) but have no design and no code. The mechanism the ruling names is Android-only ("service-hosted headless WebView or a native run loop") (E16). The server has housekeeping timers only and no way to reach a closed browser (E5, E14). | Everything in (b), plus a schedule store, a delivery channel to a closed device, a missed-run rule, token caps, and a consent level for unattended work. MC-12892 says that consent level is "not decided here" (E17). **Exception:** a reminder that needs no model (section 6). | Large; the reminder alone is medium |

---

## 3. The three scenarios, traced through today's product

### 3.1 Organising a server folder

1. **Phone browser, Node server.** Opening Hybrid or Utility does not work: the modes are hidden or disabled (E2). *Stops here.*
2. If (a) were opened up, the assistant could sort files in the **in-app virtual workspace**, the text files kept in shared storage. That works on any page with store2 (E13). It could not touch a **real folder on the server**, because no route from the Node server to its own disk exists, and MC-8003 rejected one "as a new remote file-access surface" (E13).
3. Real-folder tools exist only in the desktop app. They come with good safety: every write is atomic (written to a temporary file, then renamed into place), checked against the file's previous contents, and logged in an undo journal *before* it happens (E12). Those protections live in the desktop app's native (Rust) code (D1 design), which a Node server does not have (E18).
4. **Later, from the laptop:** you would see the conversation as of the last save. A change journal and undo exist only for desktop folder tools, and that journal is stored per device (E12).

**Why it stops:** two decisions (MC-3370, MC-8003) and a missing server-side authority for disk access.

### 3.2 "Remind me next Friday"

1. **Phone browser:** Hybrid is unavailable (E2). On the desktop or Android app, Hybrid opens, but **no reminder tool exists** (E16).
2. Even once #2192 is built, its current outline is Android-shaped: a native copy of due reminders, the phone's own scheduler, and a notification that opens the conversation (E16). The Node server "could fire but has no push to deliver to a closed client" (E14).
3. **Away from every device:** today nothing reaches you. Browser notifications work only while a page is open (E14).

**Why it stops:** no reminder store, no scheduler, and no channel to a closed device.

### 3.3 A weekly summary or a periodic review of new documents

1. As 3.2, plus a model run with nobody present. Only *tool-free* scheduled runs are decided (MC-12892). Runs that can read workspace files unattended are explicitly "not decided here" (E17).
2. Advance approval is limited by design. Read-only tools already run without a prompt (MC-3337). Every change still asks, and the batch-approval design keeps plans and allowances **in memory only**, so they cannot be "pre-approved for later" (E17).
3. If you are unavailable, the rule is fixed: post a "needs you" notice and never auto-approve (MC-12894; on Android today, E15).

**Why it stops:** everything in 3.2, plus an undecided consent level and a model key that today travels with each request from the page (E21).

---

## 4. Answers to the proposal's eight questions

**Q1. Which scenario gives the most everyday value for the smallest change, and what can I try today?**
Browser access (a), because the other two depend on it. In order of cost, here is what you can do **today** with no change:
- Plain roleplay chat from the phone against the Node server, with the same characters and shared history, and the laptop picking it up later. RP mode is not gated (E2).
- Model calls through the server's proxy (E7). If a local model runs on the LAN, set `RISU_PROXY_ALLOW_PRIVATE=1` so the server can reach it (E7).
- Hybrid or Utility with folder tools from the **desktop app** on a PC.

What you cannot do today: Hybrid or Utility in the phone *browser* (E2), or anything with every browser closed (E5, E9).

**Q2. I close the phone browser and reconnect from the laptop. What happens? What if both stay connected?**
- **Conversation:** the laptop shows the last save. If the reply had finished, it is there. If not, your message is there and the reply is missing, shown as "interrupted" (E10). There is no resume: you send again, and earlier tool steps are not replayed (E10).
- **Running task:** it stops when the page goes away (E9, E10). On Android, S0 keeps a *hidden* app running; it cannot keep a *closed* one running (E15).
- **Pending approval:** lost. It is an in-memory prompt and is never saved (E10). It is never auto-approved (E10, E15).
- **Both devices connected:** the laptop sees nothing of the phone's live run. By inference from code, not tested, it may show the conversation as "interrupted" while the phone is still working (E10). When both save, the second save hits a version conflict, and that page pauses and asks you to reload or export first (E11). Conversations are not merged.

**Q3. How would I know whether work runs on the server or on the device in my hand? What existing controls choose the server folders it may use?**
Today the answer is always the device in your hand, because no assistant work runs on the server (E5, E9). Nothing in the UI shows where work runs, because there has never been a second place. Folder access controls (the D1 grants: Once, Session, Remember) are desktop-only, kept per device, and never in the database or backups (E12, E18). For server folders, no control exists, and MC-8003 rejected the route (E13).

**Q4. What could I authorise in advance for a recurring task? What still needs me at the time? What if I'm unavailable?**
- **In advance, by today's rules:** read-only tools without a prompt (MC-3337). A scoped "create new files up to n" allowance saved with Remember, desktop-only, refreshed only when a run opens (MC-12920, MC-12923; E17). Tool-free scheduled runs are decided as an idea (MC-12892).
- **Still at the time:** every overwrite, move or delete (separate approvals by design), every batch plan (memory-only), and anything for which the unattended consent level is open (E17).
- **If you're unavailable:** a "needs you" notice, the run waits, never auto-approve (MC-12894). Because the wait lives in page memory, the run dies if the process is killed while waiting (E15).

**Q5. What happens after a restart, a missed reminder, a model outage or an interrupted file operation? Could a retry repeat a change?**
- **Server restart:** saved data is safe, because each key is written to a temporary file and renamed into place, with a crash-safe revision log (E11). In-flight relayed streams are lost (in memory, E8).
- **Missed reminder:** no rule exists; it is listed as open (E16).
- **Model outage:** the run ends with an error, and the finished turn records it (E9). Nothing retries automatically.
- **Interrupted file operation (desktop folders):** the undo journal records each change before it happens and settles it on next use. A repeated write is refused because the file's prior contents no longer match, so **a retry cannot silently repeat a change** (E12). Edits in the in-app virtual workspace have no journal; they ride on the normal save (E12). Whether those tools have their own undo was not traced: **unknown**.

**Q6. Which activities need a model at all? If my main PC is off, what still works?**
- **No model needed:** firing a reminder; listing, pausing or cancelling schedules; showing what happened (the conversation, the "interrupted" marker, the upcoming checklist, E19); undoing folder changes (E12); pure tools such as calculation, units and dice, which still need a model to *call* them in a run (E22); saving, syncing between devices and exports (E11).
- **Needs a model:** classifying files, writing summaries, any persona reply.
- **PC off:** the Node server keeps serving the app and the shared data either way. If your model is a cloud API, model features keep working through the server's relay (E7). If your model runs *on the PC*, every model-based activity stops. A Pi then serves history, review and anything model-free.

**Q7. What would always-on cost in idle resources, maintenance and model calls?**

| Item | Measured | Estimate | Unknown |
|---|---|---|---|
| Node server idle memory | 70 to 72 MB resident on an i9 desktop under Windows (best-case hardware, a lower bound) (E23) | | Pi 4 idle memory and CPU, with or without browsers polling for changes |
| Server memory under load | up to about +400 MB transient growth after listing about 387k keys on the i9 (E23) | | Same on a Pi; the Pi 3 floor "could stall or run out of memory" on startup cleanup (estimate, E23) |
| Extra idle cost of a scheduler or reminder timer | | very small for a timer list (estimate, not measured) | Cost of a full assistant runner (none exists to measure) |
| Model calls | | One reminder: zero. A weekly summary: one run a week, size depends on the conversation (estimate) | Token cost of unattended runs; caps are proposed, not designed (E17) |
| Local inference on a Pi 4 | | | Not measured anywhere in the repository |
| Maintenance | | Today's server is a single process with no cron, queue or push setup (E5) | Push delivery would add keys, HTTPS and a service worker (E14) |

**Q8. Which current campaign decisions make this easier or harder later?** (Evidence-backed only, E24.)
- **Easier:** the checklist (#2211) is stored *with the conversation*, so "what remains unfinished" travels to every device without extra work. Its writer today is page-side code. Pure tools (PT-1) give model runs that need no workspace and no grants, which fit tool-free scheduled runs. The D2 boundary names "an unattended caller" as a reason to reopen it, so it won't be relied on silently.
- **Harder:**
  - D1 folder authority is minted by native desktop code (MC-12540, MC-12542), which no server has.
  - Batch grants keep plans and allowances in memory only and are desktop-only.
  - The S0 keep-alive proves "alive while hidden" and nothing more.
  - The single-writer rule (AUD-090): a second writer, such as a server runner, would compete with your devices for each save.
- **Shapes it later:** the reminder's stored format (#2192) is not designed yet. If it is drawn only as an Android-native copy, a server host would need its own store. Today is the cheapest moment to keep that open (opinion, not a recorded rule).

---

## 5. Comparison table

| User scenario | What exists today | Reusable work in progress | First unresolved gap | Evidence or smallest useful check |
|---|---|---|---|---|
| Browser access to Hybrid or Utility | Node page runs store2, the model relay and save coordination between devices; modes hidden by a platform check (MC-3370) | Checklist stored with the conversation (#2211, designed); pure tools (PT-1, merged) | MC-3370 decision, then behaviour without the native side (device-local grants, virtual workspace, approvals) | E2, E3, E4; **check:** scratch build with the check relaxed, two browsers (section 7) |
| Finishing a task after disconnect | Run is page-owned; only the user turn and the finished reply are saved; 600 s relay buffer for local-model streams only | S0 keep-alive (Android, hidden-not-closed, merged) | A runner outside the page (who holds the run, the key and the approvals) | E8, E9, E10, E15, E20; existing evidence is enough to size this as large |
| A reminder while offline | Nothing: no tool, no scheduler, no push | #2192 decided, not designed | A delivery channel to a closed device, or a reminder that does not need one | E14, E16; **check:** choose the delivery model before #2192 is designed (section 6) |
| Recurring work in a server folder | No server-folder route (MC-8003); desktop-only folder tools with journal and undo | Batch grants (designed, memory-only); #2194 tool-free runs (decided) | Unattended consent level (undecided) plus server-side disk authority | E12, E13, E17, E18; evidence is enough: decision-blocked, not evidence-blocked |

---

## 6. Challenging the assumptions, and simpler alternatives

1. **"The server should run the assistant" vs "the server keeps the record".** Most of the experience you describe is *coming back*: what happened, what is unfinished, what needs me. That part is mostly storage plus display, and storage is already shared (E11). Running work while you are away is a separate and much harder ask. A first version could deliver the coming-back part with no server runner.
2. **A reminder does not have to be pushed.** Cheaper shapes that need no push service:
   - an **in-app "due" list** that shows on whichever device opens next;
   - a **calendar file (.ics)** the assistant offers, which your phone's own calendar then alarms;
   - a short **"while you were away"** card.

   Real push to a closed browser means a service worker, HTTPS and a push service. The spec's "no new cloud dependencies" line is a proposal, not a ruling, but it points against push (E14).
3. **Separate "where it runs" from "where the model runs".** The Pi does not have to do inference. It already relays to cloud models or to a LAN model (E7). Pi 4 inference is unmeasured and is the weakest part of the idea. Treat it as optional.
4. **An always-open page as a stand-in runner.** A browser kept open on an always-on machine would run today's code unchanged. Trade-off: it is one more writer, and your phone and laptop would take turns pausing on save conflicts (E11, AUD-090). It is not tested. It is worth knowing as a cheap stopgap, not a plan.
5. **A server folder via the desktop app.** The desktop app's safe folder tools might reach the server's share through a mapped network drive. **Unknown:** whether D1's root exclusions allow network drives was not checked. If they do, "organise a server folder" works today from the PC, without a browser-closed requirement.
6. **Non-model scheduling.** "Periodic review of newly added documents" could start as a *list of what changed*, with no model. The model call happens only when you open it. This removes the unattended-consent question entirely.

**Opportunities you may not have considered:**
- The server already relays a model stream for up to 600 s with no browser attached (E8), but drops the result. Writing that result back is the closest existing seed of (b), for plain replies only.
- The server already tells connected devices about new saves (E11). That is the hook for "a laptop sees the phone's finished work without reloading".
- The "interrupted" marker (E10) already answers "what didn't finish". The checklist (#2211) will answer "what remains".
- Hybrid on Node would inherit the private-only posture (MC-191), which fits a VPN-only home server.

---

## 7. One proposed first experiment

**What:** a throwaway local build (not a PR, synthetic data, PC plus one Note 9 browser) with the Utility/Hybrid platform check relaxed for a Node-hosted page. Open Hybrid in two browsers against one Node server and run four steps:
1. a turn with pure tools and the virtual workspace;
2. close one browser mid-run;
3. open the conversation on the other;
4. save from both at once.

**User-visible result it would show:** "I start a Hybrid conversation in my phone browser at home, close it, open my laptop, and see the same conversation and persona, with a clear 'interrupted' or 'finished' state and no lost data." Or it would show exactly where that breaks.

**What would change the recommendation:**
- If it works with no data loss and the approval cards behave correctly, (a) becomes a small, decision-led first version. Recommend **pursuing (a)** and revisiting MC-3370.
- If it breaks in storage or consent plumbing, (a) is not cheap after all. Recommend **deferring** the whole idea until Hybrid v2 settles. Such breaks could come from device-local grants, task presets or workspace keys that assume a native side.
- Separately, if the maintainer decides a reminder may be **in-app or calendar-based** rather than pushed, the offline reminder drops from "large" to "medium". It could then go ahead with (a), without any server runner.

---

## 8. Short note: the same idea on PC and Android (lower priority)

| Platform | What exists | First gap |
|---|---|---|
| Node server (browser) | Shared storage, model relay, save coordination between devices; no assistant work (E4, E5, E7, E11) | MC-3370 gate; then a runner outside the page |
| Desktop (Tauri) | Full Hybrid/Utility with folder tools; no tray, autostart or native notification; closing the window ends every run (AUD-089, AUD-094; E25) | Residency: staying alive with the window closed (tray or background) |
| Android | S0 keep-alive merged; a run survives while the app is hidden; "needs you" notice; reply notifications (E15, E25) | Surviving process death: the headless runner of #2194; foreground-service time budget not re-verified |

**Shared shape?** The parts that could be shared are *records*, not *runners*: a reminder or schedule list, a "what happened" log and the checklist, stored with the conversation in shared storage. The consent rules (never auto-approve; "needs you") are also shareable. The runner itself would differ per host: a Node process, a desktop background process, or an Android service. This is an observation for later design; no architecture is proposed.

---

## Appendix: evidence

Paths are relative to the repository root at `30db5f7f8`. "MCX" is `Agents/Maintainer-Context.md`; "AUD" is `Agents/Audits/RisuTanium-Constraints-Audit.md`; "SR" and "TR" are `Agents/stages/hybrid-v2/SUBAGENTS-RESEARCH.md` and `TOOLS-RESEARCH.md`; "BG" is `Agents/stages/hybrid-v2/BATCH-GRANT-DESIGN.md`.

- **E1** Run loop is page JS. `src/ts/process/utility/utilityConversation.svelte.ts` `sendUtility`/`runSend`/`runSendWith` (around :1215, :1256, :1271); model call with the tool loop at :1664-1683; `src/ts/process/request/toolLoop.ts:9` (25 rounds). SR:11, SR:78 ("never runs a model turn or tool loop").
- **E2** Gate. `src/lib/Utility/utilityGate.ts:12-14` `utilityVisible = store2 && (desktop || android transport)`; `utilityConversation.svelte.ts:472-474` `utilityAvailable()`; `src/ts/storage/tauriByteTransport.ts:105-131` (a Node page has no Tauri OS plugin, so its transport kind is `other`); `src/lib/UI/Home/homeSwitcher.ts:18-20`, `HomeModeSwitcher.svelte:27-31`. The rendered appearance (disabled with "coming later") was not checked by rendering.
- **E3** MC-3370 (MCX around :36770-36774): "Web and Node-hosted stay hidden until a later decision." AUD-060.
- **E4** A Node page runs store2: `src/ts/storage/store2/session.ts:6, :195` imports and creates `createNodeBackend`; `src/ts/storage/store2/backend/node.ts:116`; `src/ts/storage/store2/bootDispatch.ts:439-451` (Node session sets `kind: 'store2'`).
- **E5** Server does no work without a browser. `server/node/server.cjs` route list (static :52, proxy :1565-1572, storage :1771-3101, export :3174-3210); timers are housekeeping only (:2763 upload reaper, :3371 ping, :3436 stream-job sweep, revision compaction :2450); no scheduler, push, webhook or mail (grep). TR:72, TR:113; AUD-017.
- **E6** MC-9732 (MCX around :48959): scripts run in the page's Worker, "never in a server process".
- **E7** Model calls on Node go through the server: `src/ts/globalApi.svelte.ts:1836-1902` (`fetchWithProxy` to `/proxy2`); `server/node/readme.md:11` `RISU_PROXY_ALLOW_PRIVATE=1` for LAN targets; `server.cjs:888` `PROXY_JOB_POLICY = { allowPrivate, allowPublic: false }`.
- **E8** Relayed stream jobs: `server.cjs:1572`, `:1624` (`runProxyStreamJob`), buffer 512 events / 2 MiB (:633-634), deadline 600 s default (:620), max 64 jobs (:628); local-network targets only (:888). Never written into the conversation (SR:78).
- **E9** What a run saves. User turn at send (`utilityConversation.svelte.ts:1310-1347`); in-run only usage and prompt fields (:1531-1551); steps held in memory (:1560-1565); one settled write in the final `finally` (:1746-1755, `settleAssistantTurn` :1378-1402, writes content, state and error). Tool runs are not streamed (:1671).
- **E10** Close mid-run, approvals and resume. "Interrupted" is derived, never stored (`utilityConversation.svelte.ts:642-646`; `UtilityScreen.svelte:131, 499-501`); reopen at :1996-2059; no resume, and the resend prompt uses turn text only (:1349-1358, :1609). Approval is an in-memory prompt (`src/ts/process/mcp/toolApproval.ts:113-130`; `alert.ts:403-420`); cancel means deny (`alert.ts:408`); a stopped run is denied (`toolApproval.ts:115-117`); the approval slot is inert (`approvalSlot.ts:44-52`). The false "interrupted" on a second device during a live run is an inference from :643-646 and was not executed.
- **E11** Saves across devices. Per-key temporary file then rename, revision log, `if-match-revision` giving 409 on conflict (`server.cjs:2394-2500`); store2 client conflict handling (`store2/backend/node.ts:136-155, 184-186`); peer feed (`store2/nodePeerFeed.ts:4-16`; `server.cjs:2540-2542, 2562`); park and ask, no conversation merge (`store2/saveLoop.ts:2549-2567`, :46, :571-598; `store2/fastForward/prepare.ts:1087-1091`). AUD-090 (AUD:571-572).
- **E12** Folder tools safety (desktop only). Atomic temporary file plus rename (`src-tauri/src/folder_fs/write.rs:1-14, 271-273, 425, 461`); previous-contents check (`src/ts/process/mcp/folder/folderBackend.ts:105-107`); repeated-call record (`write_record.rs:1-8`); intent-first undo journal in the device-local byte store (`folderUndo.ts:382-460, 469-554`). Virtual-workspace tools write through the normal save; their own undo was not traced.
- **E13** No real folders off desktop. `folderConsent.ts:485-487` (`folderAvailable = desktop && store2`); `folder_fs/mod.rs:160-166` native platform gate; MC-8003 (MCX around :46561-46563): host-folder route on Node "rejected as a new remote file-access surface"; AUD:749-754 (virtual workspace is the only file surface on Android and Node).
- **E14** Notifications. Page-only `new Notification` (`src/ts/process/replyNotice.ts:157`); no app service worker or push (only `public/streamsaver/sw.js`); TR:71-72, TR:113; spec "no new cloud dependencies" is a proposal (AUD-102).
- **E15** Android S0 keep-alive (PR #2220, merged). `src/ts/process/utility/runKeepAlive.ts:41-135`, "needs you" release (:77-80, :100-103); `KeepAliveService.kt` dataSync type (`AndroidManifest.xml:120`), `onTimeout` (`KeepAliveService.kt:374-380`); MC-12830..12838, MC-12894 (Q-B1, Q-B2). The time budget is not re-verified (SR:162; AUD:581).
- **E16** Reminder and scheduling. #2192 and #2194 are open with no code (grep for `remind` in `src` hits only update-prompt strings and a storage-full toast throttle in `peerUi.ts`). MC-12892 (`Agents/mc/recfold3.md:28-41`). Android-shaped outline at SR:11, :216, :233 and TR:111-118; open items (time semantics, missed fire, multiple devices) at TR:265-268; restored schedules must not fire until re-confirmed (SR:175).
- **E17** Advance authorisation. MC-3337 (read-only tools need no prompt); MC-12920..12928 and BG:13-16, :148, :182 (plans and allowances memory-only), :190 (desktop-only); MC-12892 "Not decided here" (unattended read access); MC-12894 (never auto-approve); TR:84 (unattended action is a new consent class); AUD CAND-13 (AUD:1151-1157).
- **E18** D1 native authority. `Agents/stages/hybrid-v2/D1-DESIGN.md:7` (native grant registry), :312 (grants never in the database, `.rtb` or `.bin`); MC-12540, MC-12542.
- **E19** Checklist with the conversation. `Agents/stages/2211/DESIGN.md:55, :106-111` (`record.checklist` in `utilityConversations`, page-side writer); #2211.
- **E20** Prior headless-core studies. `Agents/Findings-2026-11-28-backend-separation-study.md:15, :21` (option D, headless core: XL, not recommended); `Agents/Findings-2026-11-29-rust-migration-feasibility.md:111`. Whether the maintainer answered that study's decision 3 was not found.
- **E21** Provider key travels per request from the page (SR:78).
- **E22** Pure tools. `pureTools.ts`, `pureToolsGate.ts:20-25`, `advertisedFor.ts:34-37`; MC-12840..12842.
- **E23** Resource figures. `Agents/Tools/storage-model/nodelist/results.md` as quoted under MC-290 (MCX around :9835): idle RSS 70-72 MB, up to about 400 MB transient growth (+243 MB after the first listing), i9-13900KF, Windows 11, Node v24. Floor: Raspberry Pi 3, 1 GB (MC-003 amended by MC-690, MCX:108-122, :15313). No Pi measurement exists.
- **E24** Campaign dependencies. #2211 DESIGN.md (above); `Agents/mc/pt1.md`; BG:182, :190; D1-DESIGN.md:7, :312; `Agents/stages/hybrid-v2/D2-BOUNDARY-SIZING.md:200` (reopen trigger: an unattended caller); S0 handoff `Agents/stages/2195/STAGE_HANDOFF.md`.
- **E25** Desktop and Android hosts. No tray, autostart or notification plugin in `src-tauri/Cargo.toml` or `src-tauri/src` (grep: no hits); AUD-089 (AUD:568-569), AUD-094 (AUD:583-584). Android: `POST_NOTIFICATIONS` (`AndroidManifest.xml:7`), reply-notification bridge (`BridgeScope.kt:83-92`).

**Not verified / limits:**
- Nothing in this review was run against an installed build; it rests on reading code and documents.
- Not checked: the rendered look of held modes on Node; the save debounce after send; virtual-workspace tool undo; behaviour after the Android foreground-service time limit; D1 network-drive roots; whether the brief's "MC-126xx" referred to something other than the reminder rulings MC-12891..12894.
- Investigator packets (inputs, not accepted reports): `%TEMP%\risu-b715\alwayson\{node,run,docs}-report.md`. Gate 2 (fresh doc-verifier, `gate2-report.md`): EDITORIAL. 14 of 17 checked claims confirmed, 3 wording fixes applied. The orchestrator checked the claims the verifier did not open directly in source: the final-only settled write (`utilityConversation.svelte.ts:1746-1755`), the stopped-run deny (`toolApproval.ts:114-116`), the revision conflict (`server.cjs:2425`) and conversation park (`prepare.ts:1090`), the folder pre-hash (`folderBackend.ts:104-106`) and intent-first journal (`folderUndo.ts:469`), and BG memory-only (BG:13, :182).
