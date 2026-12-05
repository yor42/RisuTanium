# Records 2026-12-05: Live-State refresh DRAFT (for lane A)

Lane A owns `Agents/Live-State.md`; this PR does not edit it. Each block below is paste-ready replacement text for a stale line (the header of `Live-State.md` and the lines in "Current state"). Sources for every claim: `git log origin/main` (head `a2e08aaba`, merge of #1347, observed 2026-12-05), `gh pr list --state merged` and `gh issue view/list --repo yor42/RisuTanium` on 2026-12-05, and the lane A log `Agents/Handoffs/laneA-2026-11-29.md` (2026-12-05 sections; not tracked). Items marked TODO(evidence) were not verifiable from those sources.

## 1. Header line

Replace `# Live State — observed 2026-12-04` with:

`# Live State — observed 2026-12-05`

## 2. "State 2026-12-04" bullet (the first Current state bullet)

Replace the whole bullet with:

- **State 2026-12-05 (records fold; sources: GitHub issues and PRs on yor42/RisuTanium, `git log origin/main`):** `origin/main` is at the merge of #1347 (`a2e08aaba`, Iris persona hint, 2026-12-05) when this was written. Phone MVP baseline unchanged (the 2026-11-27 release APK below). Merged 2026-12-04 and 2026-12-05 (PRs #1277 to #1347): ChroMemory keyword rank (#1284, closed #1159); Studio scripts #1283 and the #1234 Expand all stages (#1285, #1309, #1323, #1331; #1234 stays open); the Android native asset save (#1145 stages B and C, #1294 and #1307, closed #1145), the #1154 device rows and #1131 stage A (#1341, desktop `.bin` backups written natively in Rust; #1131 stays open for stages B and C); #199 stage 1 and 2 (#1305, #1314; closed #199); the Utility and Hybrid line T2 to T4 (#1299, #1310, #1312; #1308, #1317, #1332, #1337; #1296, #1304, #1315, #1322, #1328, #1334); the #235 token move (#1335, #1338); the phone and PC findings PRs (#1277, #1288, #1291, #1292, #1300, #1301, #1302, #1313, #1316, #1319, #1321, #1330, #1333, #1336); the upstream merge of 2026-12-04 (#1327, nothing carried over); dompurify 3.5.0 (#1339); the `device-tester` role (#1342); the local llama.cpp harness (#1340); the Korean wording review (#1343, #1344); and the Iris and Studio small fixes #1345, #1346, #1347. Closed on 2026-12-04: #1043, #1092, #1145, #1159, #1174, #1188, #1190, #1253; #1259 and #1233 closed 2026-12-03; #231, #508 and #751 closed 2026-12-04. Sources: `gh pr list --state merged`, `gh issue view`.

## 3. Iris bullet

Replace the sentence beginning `Open follow-ups:` with:

`Follow-ups #1259 (link-warning forms and the full script for type-only regex changes; maintainer ruling of 2026-12-03, MC-7100..7102 after the fold) and #1253 (lorebook folder edits, PR #1295) are closed. Open Iris small items: #1280 (persona hint, PR #1347 merged with Refs only; owed Note 9 rows: TalkBack on the persona hint with the new Settings on, hint with the new chat screen off) and #1281 (scrubber against the first message's More actions and the novel view Log row, PR #1346 merged with Refs only; owed Note 9 rows N1 to N5 per its PR body). Source: gh issue view; lane A log 2026-12-05.` The MC id list in that bullet gains MC-7100..7102 (the folded #1259 entries).

## 4. Android import and byte transport bullet

Replace the whole bullet with:

- **Android import and byte transport:** closed: #1045, #1171, #1172, #1173, #1174, #1182, #1185, #1190, #1145 (stages B #1294 and C #1307: picked asset saves copy and hash natively) and #1248 (encode look-ahead for chunked writes; the test-asserted restore peak cap is 256 MiB, MC-7040; its Note 9 peak PSS row is owed, see `Agents/stages/1248/STAGE_HANDOFF.md`). Still open: #1154 (native copy slows at 150,000 tiny assets; device rows R1, R4, R2a, R3, R5 recorded in #1311) and #1131 (native `.bin` export writer: stage A merged in #1341 on 2026-12-05; stages B and C wait for #1033 C rows; Note 9 rows N1 to N7 belong to stage B; M1 #1330 and M2 #1333 recorded). Phone 2 still needs a reset by its next holder. Source: gh issue view 2026-12-05; lane A log.

## 5. "Open work to check" bullet

Replace the whole bullet with:

- **Open work to check before offering a ticket:** Studio #1240 (module background HTML link and `aria-describedby` are in #1283; owed SC-11 and SC-12 phone rows; the 2026-12-05 session opened no PR), #1234 (Expand all: B2-0 paired PC result is NO B2 (#1336), S12-B is the remaining step), #1279 (History deleted-items heading, #1345 merged with Refs only; owed device row: History with a deleted trigger row and deleted first message reads Deleted items), #1266 (T3: S1 to S4 merged; owed rows D1 to D3, D6 steps 4 to 7, D7, D9, D10, the classic `.rtb` confirm sentence MC-7503), #1267 (T4: S1 to S5 merged; owed S3b-D1 and S5 Note 9 360 px rows; folder import, damaged-deny-list reset and instruction-toggle UI not built), #1265 (T2 capability policy), #235 (S1 and S2 merged; stays open for O1, the conditional X7 and X8 re-judge and the `MOTION_CONTRACT.md` bare-path exception), #1282 (local model harness merged in #1340; Refs only), #931, #590, #1271 and the T5 to T8 tickets (see board 1); closed since the last refresh: #1043, #508, #751, #1188, #1092, #1233. Read the open issue list and board 1 for the rest; no session list is kept here. Source: gh issue view 2026-12-05; lane A log.

As-of cutoff: origin/main moved to `326f11d62` (#1348, 2026-12-05, records that #1131 stage B prerequisite rows D1, D5, D6 already passed) after this draft's base; lane A should re-check the #1131 stage B/C dependency wording in line 4 against #1348.

TODO(evidence): the T-line ticket numbers for T5 to T8 and #1271's title were not checked against GitHub for this draft.

## 6. "Merged work and open PRs" bullet

Replace the whole bullet with:

- **Merged work and open PRs:** read `git log origin/main` and the open PR list on yor42/RisuTanium (no PR was open on 2026-12-05 when this was written). MC IDs come from per-session blocks of 10 assigned by lane A (MC-2713); this records PR used the block MC-7890..7899 and lane A holds the grant ledger. The Agents/mc files of PRs merged through #1347 were folded into Maintainer-Context by the records PR of 2026-12-05 (0 pending after the fold; records-1205 holds its own five new entries until lane A folds them). Source: `update-decision-index.ps1 -Check`; git log.

## 7. New line for working-model and workflow facts (add after the Lane model bullet)

- **Workflow rulings of 2026-12-05 (MC-7890..7894):** up to 10 ticket sessions at once; agents write Korean TL and run Korean wording reviews, the maintainer reviews and corrects afterwards (the Korean wording review #1343 reviewed 302 provisional keys and changed 9; maintainer review of its findings table and the low-confidence deny-rules term are owed); the dedicated `device-tester` role (Sonnet, medium) is the device primary and `device-runner` stays for scripted rows (#1342); the local llama.cpp model has a harness (#1340) and needs thinking on for coding delegation, and it occupies the GPU, so perf rows taken while it is loaded must say so; dompurify 3.5.0 merged (#1339). Source: those MC entries.

## 8. Device and owed-row summary (informational, for the Phone 2 line)

- Phone 2 reset still owed (unchanged). Rows owed by PR: #1337 (#1266 S4): see line 5; #1346 (#1281): N1 to N5; #1347 (#1280): two TalkBack rows; #1345 (#1279): one row; #1341 (#1131 stage A): none; #1340: none (the Note 9 loopback route is optional, WebView cleartext to loopback UNKNOWN). Source: lane A log 2026-12-05 and PR bodies.
