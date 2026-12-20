### MC-14070 — Ticket kindtags (records governance, refs #2150), 2026-12-20: corrective Kind tags for the Hybrid v2 era (MC-12800 to MC-14020)

- Tag: records correction. Kind: product ruling. Date: 2026-12-20. Sweep ref: none.
- Source: the maintainer's approval of corrective Kind entries (2026-12-20, relayed in lane A's brief for this session) under MC-14060, applied to the classification in `Agents/Findings-2026-12-20-mc-scope-cut-audit-hybrid-v2.md` (PR #2405) with its doc-verifier corrections. This session copied the classification; it re-decided none. Tracker #2150.
- Alternatives rejected: editing the old entries (MC-14060 keeps them as written); tagging the 13 entries the findings leave unclear (a guess would bind or unbind a later ticket without an answer).
- Related: `MC-14060`, `MC-12896`, `MC-12900`.

**What was decided (maintainer, via MC-14060; this entry only records the tags).** The Kind of each audited part below is as listed. A `scope cut` row never binds a later ticket (MC-14060 item 2): a later ticket may build the deferred part, citing this entry, without asking for a reversal. A `product ruling` row is final unless the maintainer reopens it. Rows are keyed by MC id and the part of the entry the audit judged; an entry with more than one row can carry both Kinds, each for its named part. Where the findings and the entry text disagree, the entry text wins; the sampled rows were re-checked against it.

**Follow-up issue column.** `none found` means the audit's title search (2026-12-20) found no issue for the deferred part; it is not a promise that none will be filed. The issues filed on 2026-12-20 for the five highest-risk cuts are #2406 (MC-12897 controls and MC-12916 M1-W), #2407 (MC-13171), #2408 (MC-13362) and #2409 (MC-13850 item 1). Other issue numbers are the findings' own lookups, with their state on 2026-12-20; an open issue listed there is the parent or the nearest one, which the findings sometimes note does not name the deferred part. Already built parts are listed with the issue that built them or `none found`.

**Counts.** 187 rows tagged: 138 scope cut and 49 product ruling (the findings' 27 product rulings plus 24 lookalike rows, less the 2 rows of untagged entries). The findings' other 18 scope-cut rows and 2 product-ruling rows belong to the 13 untagged entries below and are not tagged here.

**Untagged, pending maintainer answer (13 entries, the findings' section "Unclear - questions for the maintainer").** MC-12898, MC-12920, MC-12979, MC-13055, MC-13230, MC-13232, MC-13280, MC-13332, MC-13482, MC-13679, MC-13840, MC-13882, MC-13893. All their rows (including rows the findings classified) stay untagged until the maintainer answers the question the findings lists for each; they keep their current force and are read by their own text.

| MC id - heading | Kind | Deferred part (scope cuts only) | Follow-up issue (if one exists) |
|---|---|---|---|
| MC-12897 - Memory: five rulings | scope cut | design of user controls for personal context into/out of a workspace; classifier change (M1-W) | #2406 |
| MC-12916 - specrecon classification | scope cut | the classifier change admitting workspace chats | #2406 |
| MC-13171 - Assistant delete proceeds on unsaved revoke | scope cut | "May come back after a restart" notice on assistant delete | #2407 |
| MC-13362 - Recall-reason display and "forget this" deferred | scope cut | Recall-reason display and "forget this" (needs B1b to report recalled items per send). | #2408 |
| MC-13850 (item 1) - HV-TTS-02: Android device voice | scope cut | Native Android TextToSpeech bridge (until then no device voice on such WebViews) | #2409 |
| MC-12800 - Folder grants on non-Windows desktop | scope cut | acceptance/verification of folder grants on Linux/macOS; mount-point double grant | none found |
| MC-12896 - Governance section 2 adopted | scope cut | proposal section 5 items are not adopted and not rejected | none found |
| MC-12916 - specrecon classification | scope cut | six question groups for later waves | none found |
| MC-12927 - Stage layering | scope cut | honouring auto-create (BG-1 native ledger, BG-3 opt-in and gate skip) | none found |
| MC-12942 - MC-12802 closes only partly | scope cut | two overlap gaps (grant pick vs allow-set root with no stored identity; new folder around unrevalidated remembered grant) | none found |
| MC-13082 / MC-13083 - macone verified by reading only; Gate 2 leftovers | scope cut | Upload/signing/merge path of the second tauri-action step, first run at the next release dispatch | none found |
| MC-13140 - #2193 sub-run slice 1 | scope cut | delegate_task child with workspace reads | none found |
| MC-13142 - #2194 marked user turn plus reply | scope cut | Assistant-only (proactive) scheduled turns | none found |
| MC-13149 (item 1) - #2194 workspace conversations excluded | scope cut | Scheduled runs in workspace conversations (unattended file read) | none found |
| MC-13152 - Android binds local storage only | scope cut | Cloud and other SAF providers | none found |
| MC-13158 (item 6) - Android SAF error defaults | scope cut | Binding of `home` root, non-hex/long volume ids, and (per MC-13152) other providers | none found |
| MC-13207 - Unattended access: tool-free first | scope cut | Scoped unattended read access (folders, memory, history, calendar, tools): authorization model, storage, duration, revocation, UI | #2322 (open), #2323 (open) |
| MC-13207 - Unattended access: mutations | scope cut | Unattended file creation, organization and other mutations | none found |
| MC-13209 - Assistant-initiated messages | scope cut | Trigger list, defaults, delivery path | none found |
| MC-13234 - Charter D5 Shared Board | scope cut | Opt-in social interaction; the Shared Board itself waits on B1a/B1b | none found |
| MC-13235 (a) - Charter D6 side conversation | scope cut | Rewrite of the foreground one-run-per-chat loop | none found |
| MC-13261 - Older chat without markers | scope cut | Marker-based narrowing of "Include" | none found |
| MC-13281 - E1 final for tool-free Android scheduled runs | scope cut | E2 and E3 executors; tool-bearing unattended runs on Android. | #2323 (open), #2322 (open) |
| MC-13292 - RECEIVE_BOOT_COMPLETED approved | scope cut | Reminder boot re-arm stage; exact-alarm permission | #2192 (open) |
| MC-13293 - Reminders v1 one-shot | scope cut | Daily and weekly repeat reminders | none found |
| MC-13294 - Reminder targets | scope cut | Reminders pointing to character chats | none found |
| MC-13334 - #2260 N5-Q5 #2235 | scope cut | Acceptance of #2235 limits L1-L4, N1 | none found |
| MC-13372 - One assistant record for Utility and Hybrid | scope cut | Utility and Hybrid on Node-hosted browser pages. | #2260 (open), #2347 (open), #2395 (open) |
| MC-13490 - Manager theme area shape and parts only | scope cut | Colour-role token family, base stylesheet, light proof for manager. | none found |
| MC-13500 - Grant write card names folder by alias | scope cut | Dedicated folder-label line. | none found |
| MC-13501 - Open-runs registry goes to D2-1 | scope cut | Open-runs registry and delete-step run close. | none found |
| MC-13511 - D1-3c engine only, no UI | scope cut | Undo UI for grant writes. | none found |
| MC-13530 - PC-4 run; Windows desktop toast FAILED, stays Listed only | scope cut | Windows desktop notifications (reads "Listed only"; WINDOWS_PC4_PASSED false) | #2259 (open) |
| MC-13532 - Orchestrator decisions inside R-1a | scope cut | Android notification-settings link; Android canNotify() true | #2192 (open) |
| MC-13582 - Module `$effect` errors under real stores: not fixed | scope cut | Breaking the stores.svelte / parser.svelte import cycle | none found |
| MC-13590 - B-1b surfaces outcomes as engine events only | scope cut | Outcome toasts, progress strip with Stop, strings | #2393 |
| MC-13650 - B-2b engine + hidden-run notice, no screens | scope cut | Settings history UI | none found |
| MC-13658 - Gate 1 branch C: stalled-body abort pinned by source | scope cut | Device check of the cross-thread abort of a stalled body read | #2305 (open) |
| MC-13720 - R-1b engine first, minimal confirm card | scope cut | Richer reminder card screens | none found |
| MC-13720 (second clause) - R-1b Android stage line | scope cut | Android card stage line | #2192 (open) |
| MC-13802 - PR-B: armed schedules Android refuses for good | scope cut | Disarm sweep, page-path fallback, user-facing copy for such schedules | none found |
| MC-13805 - Non-ASCII header narrowing dropped | scope cut | Refusing header values >= 0x7f; check whether Android's client rejects them | none found |
| MC-13850 (item 5) - HV-TTS-02: Node-hosted page | scope cut | A redirect-refusing proxy mode for Node-hosted pages (browser-direct fetch only until then) | none found |
| MC-13862 - #2370: unopened closing marker is final-only | scope cut | Early (streaming) speech for providers whose template supplies the opening think tag; request-layer boundary | none found |
| MC-13890 (Q1) - Iris v2 one write path | scope cut | Census and retirement of the 13 mutating tools | none found |
| MC-13937 (and MC-13804) - Device rows DV-1..DV-6 | scope cut | DV-1..DV-6 device rows, switch-off in flight, native-owned outcome with page closed; new Wi-Fi grant | #2393 (open), #2305 (open) |
| MC-12802 - Linux case-insensitive mounts | scope cut | case-insensitive mount double grant until D1-1b | none found |
| MC-12852 - C1: shortcut only reveals window | scope cut | compact view / Hybrid opening from the shortcut | #2239 (closed) |
| MC-12853 - minHeight in C2 | scope cut | dropping minHeight | #2239 (closed) |
| MC-12896 - Governance section 2 adopted | scope cut | gates.md/agent-profile edits wait for the separate govrev PR | none found |
| MC-12897 - Memory: five rulings | scope cut | legacy unmarked chat handling | #2268 (closed) |
| MC-12900 - govrev G-7, G-8, G-10 | scope cut | fixing misleading existing MC pointers beyond MC-12700 | none found |
| MC-12916 - specrecon classification | scope cut | D1 R(9) "every mutation shows the card" vs opt-in Create | none found |
| MC-12917 - specrecon Gate 2 | scope cut | one spec-reconciliation gloss | none found |
| MC-12926 - Accepted risks AR-1..AR-3 | scope cut | native bounds on TS approval, preview of auto-created names, rollback of partial plans | none found |
| MC-12943 - Remember while roots file NotHeld | scope cut | workspace pick overlap check while grants file NotHeld | none found |
| MC-12944 - Workspace pick identity checks | scope cut | identity re-check of existing workspace roots | none found |
| MC-12962 - E3 kit design choices | scope cut | restore timing log on desktop | #2111 (open) |
| MC-12977 - Folder backup unavailable | scope cut | folder backup on Android until SAF folders ship; Node/browser | #1920 (open), #410 (open) |
| MC-12978 - Workspace over backup folder | scope cut | carry-over of MC-12970..12978 to the sync folder; warning when a workspace is later picked over the backup folder | #410 (open) |
| MC-12990 - d20 D2-0 seam | scope cut | `grants` type field; Iris | #2377 (open), #2374, #2375, #2376 |
| MC-13032 - Unverifiable network picks show generic text until D1-2 | scope cut | Specific text for the `unverifiable` refusal | #2246 (closed) |
| MC-13034 - Workspace pick amended for network folders | scope cut | Wording of the `profile-share` refusal | none found |
| MC-13035 - E4-a this-PC serial check | scope cut | Elevated probe; live observation of two volume cases; RES-2 residual re-export edge cases | none found |
| MC-13071 / MC-13091 - e3r and e3big readings of the E3 50k and 400k results | scope cut | Further measurements; #2111 not closable | #2111 (open), #2396 (open), #2145 (closed) |
| MC-13093 - e3big candidate follow-ups, none created | scope cut | Visible-page guard or keep-alive, suspended-page tolerance, temperature/clock in MEASURE log, second 400k run | #2396 (open) |
| MC-13121 - A3 built now, switch hidden | scope cut | Switch visibility and A3 device rows | #2290 (closed), #2238 (closed) |
| MC-13141 - #2194 hidden fire waits | scope cut | Hidden-app firing in stage 1 | #2393 (open), #2345 (closed) |
| MC-13145 - #2192/#2194 one schedule list | scope cut | #2192 delivery shape | #2192 (open) |
| MC-13146 (item 1) - #2194 stage 2 headless page | scope cut | Service-hosted headless page; notify-to-run fallback | #2258 (closed), #2323 (open) |
| MC-13148 (addendum) - #2194 spend caps and retries | scope cut | Status-based retries | none found |
| MC-13149 (item 2) - #2194 stage 1 before spike | scope cut | Stage 2 until the spike | #2393 (open) |
| MC-13150 - Android folders ship read-only first | scope cut | Android write, edit, move, delete, undo (S3) | #1920 (open) |
| MC-13160 / MC-13161 - Upstream triage: vite 8.4.2 skipped; raise as optional ticket | scope cut | Vite 8.4 raise | none found |
| MC-13201 - Q1 reminder delivery | scope cut | Exact-alarm scheduling for time-sensitive reminders (investigation) | #2192 (open) |
| MC-13202 - Q2 option E unattended execution | scope cut | Scheduled-run access beyond tool-free | #2194 (open), #2305 (open), #2322 (open), #2323 (open) |
| MC-13205 - Q3 desktop tray residency | scope cut | Defaults, tray menu, mechanism | #2259 (open) |
| MC-13206 - Q3 Node always-on, storage writers | scope cut | New storage writers that depend on #2235 | #2347 (open), #2395 (open), #2260 (open) |
| MC-13206 - Q3 Node always-on, left open | scope cut | MC-3370 revisit; server-side runner | #2260 (open), #2395 (open), #2347 (open) |
| MC-13208 - Subagents in background architecture | scope cut | S2 limited to the MC-12893 first slice (no child grants, parent cap, specialists with preset and model) | #2193 (closed) |
| MC-13210 - Resource limits and failure handling | scope cut | Kill-switch default, budgets, retry bound, catch-up | #2393 (open), #2345 (closed) |
| MC-13211 - Specs 50 and 111 reconciled, cloud channel | scope cut | Push service or other cloud delivery channel | none found |
| MC-13211 - Specs 50 and 111 reconciled, Quick Chat | scope cut | Android Quick Chat reply without a live process | none found |
| MC-13235 (b) - Charter D6 | scope cut | Steering a running task | none found |
| MC-13235 (c) - Charter D6 | scope cut | D6 requirement for #2193 slice 1 | none found |
| MC-13264 - B1a/B1b dormant | scope cut | Memory switch, consent dialog, notes manager | #2268 (closed) |
| MC-13265 - Memory writes past cap | scope cut | Visible refusal reason | #2268 (closed) |
| MC-13270 - Home run card takes Home's mode | scope cut | Hybrid waiting question over Home | #2263 (closed) |
| MC-13295 - Reminder wall time on zone change | scope cut | Native alarm correction before the app next opens | none found |
| MC-13299 - #2192 reminder defaults batch | scope cut | Storing who created a reminder (user vs assistant). | none found |
| MC-13306 - Tray menu | scope cut | Menu shortcuts that cannot be reached safely | #2259 (open) |
| MC-13330 / MC-13331 - #2260 N5-Q1/Q2 Node runner | scope cut | Utility/Hybrid on Node-hosted pages; any server or headless runner | #2395 (open), #2347 (open), #2260 (open) |
| MC-13333 - #2260 N5-Q4 Pi measurement | scope cut | Raspberry Pi measurements | #2395 (open) |
| MC-13341 - Waiting questions name the asking run | scope cut | Pause instead of auto-No for hidden Hybrid runs. | #2277 (closed), #2263 (closed) |
| MC-13360 - B1c UI hosted by F6, no interim host | scope cut | B1c screens until the assistant manager exists. | #2289 (closed), #2268 (closed) |
| MC-13368 - Notes manager filters; no author filters | scope cut | Author filters. | none found |
| MC-13374 - B1c UI and A3 switch land in the manager | scope cut | Same as MC-13360. | #2268 (closed), #2289 |
| MC-13390 - P0 WM_CLOSE diagnostic skipped | scope cut | Pre-fix P0 diagnostic. | #2279 (closed) |
| MC-13410 - Headless-page spike evidence only | scope cut | E2 headless-page spike. | #2323 (open) |
| MC-13422 - D1-3 ships in three stages | scope cut | Undo and history clears to D1-3c, gate/tools to D1-3b. | #2293 (closed), #2292 |
| MC-13431 - Manager has no theme area in M1 | scope cut | Manager theme area. | #2287 (closed) |
| MC-13432 - Edit entries removed from New Chat and Home | scope cut | Pruning two unused locale keys. | none found |
| MC-13471 - M3 Gate 2 accepted limitations | scope cut | Precise reason line (new key in 8 locales). | none found |
| MC-13520 (+MC-13521) - B-1a engine only; scheduled-runs UI moves out | scope cut | Run switch, caps editor, set-time card, Settings list, run creation; B-1a dormant, no en.ts keys | #2318 (closed) |
| MC-13522 - Switch is `runs: {on: true}` in the device state file | scope cut | Anything that writes `runs.on` (enabling scheduled runs) | #2393 (open), #2345 (closed) |
| MC-13524 - Malformed caps default; malformed day counter refuses and is kept | scope cut | Handling of an unreadable day counter | #2318 (closed) |
| MC-13541 (+MC-13705) - Tool-bearing unattended run parks and notifies | scope cut | Durable pause for unattended tool approval; tool-bearing scheduled runs (refused `needs-tools` meanwhile, MC-13705) | #2323 (open), #2322 (open) |
| MC-13560 - Ticket lanes build engines; B1c split | scope cut | B1c screens and keys | #2268 (closed) |
| MC-13570 - #2282 Q1 direction B now | scope cut | Engine extraction with ports. | #2322 (open), #2323 (open), #2282 (closed) |
| MC-13571 - #2282 Q2 durable pause via marker first | scope cut | Adapter tool-loop change. | #2323 (open) |
| MC-13591 (+MC-13653, MC-13937) - Device rows DV-1..6 (B-2b: end-to-end) deferred | scope cut | DV-1..DV-6 and B-2b end-to-end device rows (none can run until a switch writer exists) | #2393 (open), #2305 |
| MC-13603 - Lost install.json / unreadable or newer claims file refuses and keeps | scope cut | Reset action for native schedule files | none found |
| MC-13610 - Record-shape guard refuses on write, judges names only | scope cut | Judging children under kept forbidden members; copy-or-move of a kept member answers `failed`; `/` path collision | none found |
| MC-13651 - B-2b as two PRs | scope cut | Page half of B-2b; production effect of B-2b1 | #2344 (closed) |
| MC-13659 - B-2b1 on Sonnet coders; channel strings applied by orchestrator | scope cut | Translator write scope for Android `res/values-*` | none found |
| MC-13670 - Run switch ships locked; durable reports (L2) separate | scope cut | Durable outcome reports (L2); switch enablement (L5) | #2345 (closed), #2393 (open) |
| MC-13674 - Run now and Done (by you) out of #2318 | scope cut | "Run now" and "Done by you" (L7) | #2346 (open) |
| MC-13676 - Node server state file is a follow-up | scope cut | Scheduled runs on Node and plain browser (list read-only, no Schedule) | #2347 (open), #2395 (open), #2260 (open) |
| MC-13703 - Refusal reasons are typed events; copy ships with UI ticket | scope cut | User-facing copy for refusal reasons | #2393 |
| MC-13704 - Defaults taken without asking | scope cut | A "merge anyway" action for held scheduled replies | none found |
| MC-13706 / MC-13709 item 3 - PR-A claim-port selection; three PRs | scope cut | Native sync and activation of A1 and A2 | #2344 (closed) |
| MC-13800 - Refused native revoke shows generic failure text | scope cut | Specific copy for `native-refused` | #2393 (open) |
| MC-13812 - Once is literal | scope cut | Possible refinement of Once-literal behaviour | none found |
| MC-13813 / MC-13815 - Disclosure sentence; engine/UI split | scope cut | Starter note and polished prompt | #2174 (closed) |
| MC-13814 / MC-13900 - Remembered-programs list is a later ticket | scope cut | Remembered-programs list and revoke | #2389 (closed) |
| MC-13851 (item 3 note) - Lane A rulings for Hybrid voice | scope cut | Persistence and unknown-provider check | #2367 (closed) |
| MC-13871 - #2366: snapshot only | scope cut | Refresh or linked mode from the source character | none found |
| MC-13872 - #2366 route note | scope cut | Screen and character-menu entry | #2366 (open) |
| MC-13883 - Iris v2 built-in default assistant on Hybrid engine | scope cut | Retirement of the old read-only Iris sheet until parity | #2376 (open), #2377 |
| MC-13891 (Q4) - Iris v2 settings allow-list | scope cut | Setting writes (later stage) | #2375 (open) |
| MC-13895 - Iris v2 card-flood limits | scope cut | Setting name, placement, upper bound, copy | #2376 (open), #2374, #2375 |
| MC-13897 - Iris v2 VN skin | scope cut | VN-skin build, placed in UI-1 scope and dependent on avatar work | #2385 (open), #2376 (open) |
| MC-13898 - Iris v2 lane order and plugin ideas | scope cut | E2 start gated on #2366 and #2344; E3 on #2372; workspace audit and chat variables ideas | none found |
| MC-13920 / MC-13921 - HV-TTS-05 player: input form | scope cut | Async or live feeding of the speech player | #2372 (open) |
| MC-13932 - Runner status for the switch | scope cut | Display of runner status | #2393 (open) |
| MC-13934 - Session decisions on smaller sizing questions | scope cut | System notifications for scheduled-run outcomes | none found |
| MC-13950 - Iris E0 (#2374): target-ref core | scope cut | Behaviour for a Hybrid run whose target is not the open character | #2374 (open), #2375, #2376 |
| MC-14020 - Restore keep-alive guard | scope cut | Partial wake lock, resume cursor and native loop for restore | #2396 (open) |
| MC-13146 (addendum) - #2194 stage 2 exact alarms | product ruling | n/a | n/a |
| MC-13156 - Hybrid on Android uses the workspace folder | product ruling | n/a | n/a |
| MC-13031 / MC-13034 - Loopback, own-name and WSL bindings; workspace pick amended | product ruling | n/a | n/a |
| MC-13159 - Undo journal after Android restore | product ruling | n/a | n/a |
| MC-13172 - Failed folder_page_reset fails closed | product ruling | n/a | n/a |
| MC-13231 - Charter D2 legacy chats | product ruling | n/a | n/a |
| MC-13233 - Charter D4 confirmation card | product ruling | n/a | n/a |
| MC-13235 (d) - Charter D6 | product ruling | n/a | n/a |
| MC-13252 - Settings-only .rtb carries tool-rounds | product ruling | n/a | n/a |
| MC-13266 - Duplicate assistant | product ruling | n/a | n/a |
| MC-13296 - Disarmed reminder edit | product ruling | n/a | n/a |
| MC-13320 - Cleared-stores notice | product ruling | n/a | n/a |
| MC-13364 - Delete all removes readable notes only | product ruling | n/a | n/a |
| MC-13377 - "Initial chat" meaning | product ruling | n/a | n/a |
| MC-13391 - core tray commands stay granted | product ruling | n/a | n/a |
| MC-13413 - E1 key-based providers only | product ruling | n/a | n/a |
| MC-13414 - Android Option S | product ruling | n/a | n/a |
| MC-13418 - #2277 hidden Hybrid run waits | product ruling | n/a | n/a |
| MC-13480 - Pinned request drops `header::` lines | product ruling | n/a | n/a |
| MC-13491 - manager.css-only pack counts | product ruling | n/a | n/a |
| MC-13514 - Utility-task grant writes journaled | product ruling | n/a | n/a |
| MC-13803 - PR-B: R2 pick-to-claim window | product ruling | n/a | n/a |
| MC-13810 - Stdio spawn rights disclosed, not enforced | product ruling | n/a | n/a |
| MC-13853 - Keyed http to VPN/CGNAT stays refused | product ruling | n/a | n/a |
| MC-13901 - #2174 complete after UI stage | product ruling | n/a | n/a |
| MC-13933 - Set-back clock stays a documented limit | product ruling | n/a | n/a |
| MC-12851 - Quick Chat shortcut off by default | product ruling | n/a | n/a |
| MC-12855 - No in-app hotkey overlap check | product ruling | n/a | n/a |
| MC-12856 - PC rows asked before they run | product ruling | n/a | n/a |
| MC-12900 - govrev | product ruling | n/a | n/a |
| MC-12923 - Auto-create duration, runnables | product ruling | n/a | n/a |
| MC-12935 - D2 folder card options | product ruling | n/a | n/a |
| MC-12960 - E3 measurement variant | product ruling | n/a | n/a |
| MC-12970 - Folder backup retention | product ruling | n/a | n/a |
| MC-12971 - Folder backup left data out | product ruling | n/a | n/a |
| MC-12972 - Leftover backups | product ruling | n/a | n/a |
| MC-12977 - Folder backup unavailable | product ruling | n/a | n/a |
| MC-12980 - Checklist tool availability | product ruling | n/a | n/a |
| MC-12982 - Checklist panel view only | product ruling | n/a | n/a |
| MC-12945 - ident null row kept | product ruling | n/a | n/a |
| MC-13550 - Bound Utility chat gets memory, interceptors off | product ruling | n/a | n/a |
| MC-13602 - WebView without message-listener support | product ruling | n/a | n/a |
| MC-13654 - Key cannot be decrypted: recorded, no notice | product ruling | n/a | n/a |
| MC-13675 - Unreadable day counter: banner only | product ruling | n/a | n/a |
| MC-13709 item 1 - Stale-content residual accepted | product ruling | n/a | n/a |
| MC-13630 - #2333 sweep | product ruling | n/a | n/a |
| MC-13710, MC-13750, MC-13770, MC-13771 - Unknown xcustom and credential rulings | product ruling | n/a | n/a |
| MC-13761 - #2354 animated images | product ruling | n/a | n/a |
| MC-13880, MC-13881 - Hybrid voice supersession | product ruling | n/a | n/a |
