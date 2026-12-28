[REJECT]

# Check of Agents/stages/2461/SIZING.md (source 4134d90d8, read only, nothing built or run)

## Summary
CLAIMS: 45 checked, 34 CONFIRMED, 9 need correction (3 WRONG, 6 OVERSTATED), 2 NOT ESTABLISHED.
Blocking: (a) the #2461 proposal as written would, for a waiting delete card, trash a character the moment the user opens it, and delete cards have no content fingerprint; (b) the #2715 permission model does not fit permissions asked at plugin load.
Path keys S, N, I, M as in the document. P = src/ts/plugins/apiV3/v3.svelte.ts.

## Claims

| # | Claim | Verdict | Evidence |
|---|---|---|---|
|1|Scheduled run gets no app data and no propose|CONFIRMED|S/unattendedRun.ts `buildLoop` (`appData: false, propose: false`); M/unattended.ts `unattendedGate` ("class")|
|2|Chat proposes cards, user presses Apply|CONFIRMED (incomplete, see O2)|I/irisCardSink.ts, I/irisCardApply.ts|
|3|Since #3060, "everything" applies cards after a user send; not in 0.1.6|CONFIRMED|utilityConversation.svelte.ts send end (`turn.state === 'done'`); c051270d6 is not an ancestor of 85fd31b75|
|4|Counts for schedules only for files; no cards there|CONFIRMED|MC-17071; claim 1|
|5|What cards can change; no message edits|CONFIRMED|irisCards tool lists; MC-13891|
|6|Readable without a question: those allowed "Always"|OVERSTATED|M/appdata/appDataReadGrants.ts holds those, but the run also needs the assistant's app-data switch (`readsAppDataFor`), and an attended run has its own target without a grant|
|7|Studio History: 100 steps, 4 MiB total, browser-local|CONFIRMED (incomplete)|`MAX_DONE`, `CAP_BYTES`; also `OWNER_CAP_BYTES` = 2 MiB per item (omitted). Local backing store not reopened|
|8|Delete to trash; new character Undo|CONFIRMED|`applyLifecycle`, `postTrashUndo`, `postCreatedUndo`|
|9|Persona, settings: no undo, card keeps no old/new text|CONFIRMED|I/irisOwnedApply.ts `write` (direct); irisCards `decidedItem`/`partsOf` keep only names and counts|
|10|With archiving on, others are placeholders at start|CONFIRMED (default missing)|store2/residencyPolicy.ts `residentSetOf`; store2/bootDispatch.ts writes `archiveCharacters = true` when absent, so it is ON by default. Exceptions: empty, hidden or duplicate ids|
|11|"Reading copes ... proposing doesn't"|OVERSTATED|`characterIdLookup` refuses a stub, so field, lore and script proposals fail. A DELETE proposal for a placeholder is allowed (`deletableSlot`: "a cold store2 stub qualify"); new-character, persona, settings and preset cards need no character. `app_open_character` only retargets (M/appdata/appDataClient.ts `open`), it loads nothing|
|12|On the runner no character is ever opened|CONFIRMED (inferred)|No selection path for the runner found; not exhaustively traced|
|13|Apply only on the open character, else waits; persona/settings/preset don't need it; module loaded and open|CONFIRMED|`applyHybridCard` (`!holder.selected` -> `not-open`); `resolveLiveTarget`; irisModuleProposal `moduleOpenState` ("open" = the SELECTED character attaches the module, resident and not private)|
|14|"A card holds a fingerprint ... reads changed and is not applied"|WRONG for delete and new-character cards|irisCardSink/`readLifecycleCard`: `fp` is the constant `LIFECYCLE_FP`; the facts are re-read at each read, so edits in between never make it "changed". True for field, list, script, owned cards|
|15|Apply goes through the same Studio History as the editor|OVERSTATED|Character, module, preset only. Persona and settings write `DBState.db` directly (irisOwnedApply header comment)|
|16|Another page / sync folder: ordinary edit|NOT ESTABLISHED|Plausible; two-page and sync paths not traced|
|17|Runner storage writes refused 403; a change only by a signed-in page|CONFIRMED|N/runnerWriteGuard.cjs (except the approval log and folder undo journal, `RUNNER_TOOL_KEYS`)|
|18|Header 32 KiB; unknown `needs` kept unread|CONFIRMED|N/scheduleOutbox.cjs `OUTBOX_LIMITS.headerBytes`, `validNeeds`, `classifyRecord`|
|19|Body plus header length can hold cards|CONFIRMED as feasible, with a cost|Body is today the reply text as UTF-8 (S/scheduleIntake.ts). Body cap is 4 MiB - 64 KiB, request cap 6 MiB, so cards share the reply's budget. The paused-run finish path carries the same body and also needs the format|
|20|Android has no schedule tools|CONFIRMED|S/scheduleToolHost.ts `scheduleHostKind`|
|21|Older versions, cards in a reply, 0.1.4 to 0.1.6; 0.1.3 has none|CONFIRMED|5c72b686f, 038304591, 85fd31b75 have irisCards/irisCardApply; e69ebe03e has none|
|22|Old value on a decided card is tolerated (cell "to be checked")|CONFIRMED, can be settled|0.1.4 to 0.1.6 `readShape` builds a decided item from named members and ignores others (read at 85fd31b75 and 5c72b686f); an unknown member of `parts` is passed through. 0.1.3 shows no cards at all; whether it keeps the turn's member on re-save was not traced|
|23|`auth` further member ignored and lost on save, 0.1.4 to 0.1.6|CONFIRMED, with a catch|`armAuthOf` reads tools/files/services. It returns no auth at all unless `tools === true`, and `runCommands` writes auth only with tools on|
|24|Same row for 0.1.3: "the same"|WRONG|e69ebe03e has no scheduled runs: no S/ directory content, no scheduleState. Nothing reads or saves `auth`|
|25|Server record with cards, 0.1.4 to 0.1.6 kept unread; 0.1.3 "to be checked"|CONFIRMED / can be settled|`validNeeds` present in all three; e69ebe03e server/node has no schedule files at all, so no record can exist there|
|26|Sizes 900 to 1,300 and 500 to 800 lines|NOT ESTABLISHED, desktop likely low|The file list lacks I/irisCardSink.ts, process/mcp/irisclient.ts and appDataClient/appDataRun.ts, the on-open trigger, persona/settings restore code, the warning. A pending-card finder across conversations does not exist|
|27|One ledger entry per schedule; deleted run schedules stay; reminders pruned|CONFIRMED|`withLedgerEntry`; `deleteRun` comment; `pruneLedgerPatch`. A restore keeps the ledger (only `arms` emptied); only replacing an unreadable Node file drops it|
|28|~350 bytes; 4 MiB, 413; ~12,000; 3 years / 200 years|CONFIRMED for the Node server, as an upper bound|`STATE_LIMIT_BYTES`; compact JSON. 4 MiB/350 = 11,983; /10 per day = 3.3 y; /52 = 230 y. The file also holds arms, day, caps, reminders. No limit was found for the desktop file; do not read the limit as applying there. 342 was not re-measured|
|29|"Everything else beside it has a limit already": outbox 256 / 64 MiB, questions 8, log 1,000 / 90 days|OVERSTATED ("everything")|Numbers confirmed (`OUTBOX_LIMITS`, schedulePauses `count: 8`, toolAudit). `notices` is capped (8 per id, 200 total; `more` counters and ids bounded only by ids). `cancels` is one mark per id and removed only when its slot settles; `arms` are dropped best effort. Both are keyed by id, so growth is tiny, but not "a limit". The desktop/Android native ledger was not checked|
|30|Runner writes the same log; Settings shows it|CONFIRMED|`RUNNER_TOOL_KEYS`; Settings view not reopened|
|31|Log holds each file change that went ahead, "Allow once", each refusal|OVERSTATED ("each refusal")|`covered`/`auto`/`auto-create`/`once` written awaited before the change. But folder-access/folder-missing exceptions raised in S/unattendedRun.ts write no entry, refusal entries are debounced (lost if not flushed), and an entry written before execution can precede a filesystem refusal|
|32|Deny in the answer window and expiry are not logged|CONFIRMED, wording needed|No audit call in any schedules code. But the asked call already left a `refused` entry with no source (pause approver answers `by: 'policy'`, `askApprover` -> `refuse` -> `unattendedRefusal`). So the log shows a refusal, not the person's Deny (inferred from source)|
|33|(number unused; "no name for a signed-in browser" was not reopened and is unverified)|not counted|-|
|34|1,000 shared entries; 20 per hourly run fills in ~2 days; #3058 makes it possible|CONFIRMED|480/day = 2.1 days; #3058 L46 "repeat every few hours"|
|35|Table: desktop runs tool-free; Android only while open; server skips with Run now|CONFIRMED|S/scheduledRun.ts `runLoop` line for plugin models; MC-14641; `RUN_NOW_SKIP_REASONS`|
|36|Runner loads plugins at start|CONFIRMED|bootstrap.ts `loadPlugins()` with no runner test|
|37|Permission browser-local, 3 days unless keep; headless answers no|CONFIRMED|P `requestPluginPermission`, pluginKeepAnswer; alertPrompts `headlessAnswerFor`; main.ts installs headless mode on the runner|
|38|Nothing else stops it (implied by "What stops it")|CONFIRMED as far as read|`addProvider` registers the model with no permission; `nodePreClaimSkip` preview returns a "not supported in preview" success, so no skip; runtime in the sandbox iframe and /proxy2 not observed (document says so). But see O7|
|39|Request-editing plugins silently without effect on the runner|CONFIRMED|`addRisuReplacer`, `registerBodyIntercepter`, `addRisuChatListener` return early without 'replacer'|
|40|Plugin keeping its key in browser storage has none; settings keys work|CONFIRMED|`SafeLocalStorage` = runner's own localStorage; args/pluginStorage are in the database|
|41|A renewed token is lost at the next reload|OVERSTATED|True for database storage (arguments, pluginStorage): the write resolves as success in memory (`writePluginUnitToDb` returns true), no error reaches the plugin, then it is lost. `safeLocalStorage` writes go to the runner profile's localStorage and persist|
|42|Updated plugin has another hash; app asks again|CONFIRMED|keys are `scriptHash_permission`|
|43|Reply has no tools (MC-14641)|CONFIRMED|MC-14641|
|44|"Let this plugin run on the server"; runner reads stored permissions per schedule confirmation|WRONG as a mechanism|The plugin already runs on the server (claim 36). 'replacer'/'db' are asked at load, before any schedule; only 'provider' is asked at call time. A grant read at load is page-wide, so it affects every scheduled reply, including other schedules and ordinary models|
|45|Tier 1, Gate 2 by opus-reviewer, one optional member; older versions skip as today|CONFIRMED (older-version part); tier is a judgement|claims 35, 23|
|46|MC-17073 as cited for auto-apply|CONFIRMED|MC-17073|


## Corrections, most important first

1. #2461 proposal, delete cards (claims 14, 11). Say: "Delete and new-character cards carry no fingerprint. A waiting delete card would trash the character when the user next opens it, however it was changed since, and such a card can be made for a placeholder." The plan needs a rule (no unattended delete, delete never waits, or a fingerprint). This is a maintainer choice. MC-17073 applies "deletes to the trash" only at reply end.
2. #2715 (claim 44). Say: "The plugin already runs on the server. What is missing is its permissions. Request permissions are asked when it loads, so a stored grant holds for the whole runner page, not for one schedule." Reword the question to "Allow this plugin its permissions on the server" and let the maintainer choose page-wide scope. Size may grow.
3. Older versions, 0.1.3 column: "0.1.3 has no scheduled runs, no cards and no server outbox." Fill the other "to be checked" cells from claims 22 and 25.
4. Claim 15: "Character, module and preset cards go through Studio History; persona and settings are written directly." 
5. Claim 14: "A field, list, script or owned card holds a fingerprint."
6. Claim 11: "Proposing changes to a placeholder is refused; proposing its deletion is not." Add "archiving is on by default".
7. Claim 41: "A token stored in the database is lost at reload, and the plugin is told it was saved. One in browser storage stays in the runner." Add: where a service rotates refresh tokens, the database copy the PC uses may stop working (inferred).
8. Claim 29: "Outbox, questions, log and notices have limits; arms and stop marks are one per schedule."
9. Claim 31/32: "Each tool-call refusal by the gate; a missing folder is not logged. The asked call shows as refused without a source; the person's Deny and an expiry are not recorded."
10. Claim 6: add the assistant's app-data switch as a precondition.
11. Claim 28: say the 4 MiB limit is the server's.
12. Claim 7: add 2 MiB per item.

## Omissions

O1. MC-15073 is the governing product ruling for #2461 (own switch, off by default, reported each run, under MC-14240..14243; MC-13890 Q17 stands until it ships). It is not cited.
O2. Proposals need a bound assistant with app data on; the unattended path also needs a target (`app_open_character`), an asker that nobody can answer, and a saved conversation.
O3. Pending-card caps per conversation (`readIrisCardLimit`, delete and create limits, `turnBytesLimit`): waiting cards of a repeating schedule would pile up and then block new proposals.
O4. What happens to waiting cards when the switch is turned off, the schedule is deleted, or the chat or assistant is removed: not said. Opening may be weeks later, applied without anyone looking.
O5. "Applied when that character is next opened" has no existing hook. Cards live in conversation turns, so opening a character needs a search over saved conversations; `applyHybridCard` also refuses while that conversation has a live run or is read-only.
O6. A new auth member is dropped unless `tools` is true (claim 23): the new switch must either require tools or change the auth shape.
O7. #2715: a plugin whose request uses a `${NAME}` server secret reference is refused substitution for the runner key (server.cjs, `callerRefused` by `callerRole`), and the key-reference preview cannot detect it for plugin models.
O8. Old values of personas and settings kept on cards put persona text into conversation data (saved, synced, backed up) and count against the turn budget.

## Limits of this check
Not run: anything. Not traced: two-page/sync behaviour (16), the desktop/Android native ledger, Settings log view, browser name in knownKeys, plugin execution in headless Chromium.
