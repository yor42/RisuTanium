# #2650 sizing (includes the former #2832)

Tier 2, critical contract: security boundary (which characters an assistant may read) and new device-local persisted data. One batch: one plan, one Gate 1, one implementation, one Gate 2. Base d1de8a63f.

## Rulings
MC-16790, MC-16791, MC-16792 (`Agents/mc/irisgrants.md`). Kept from before: MC-14364/14367/15056 (a private card asks every reply, also under a remembered permission), MC-15870/15871 (reads epoch), MC-15873 (page without the epoch is a known limitation), MC-3415 (a restore clears device approvals), MC-350.

## State of the code today, read by the orchestrator
- `mcp/appdata/appDataSessionGrants.ts`: conversation grants in page memory, bound to assistant and `readsEpoch`.
- `mcp/appdata/appDataRun.ts`: `scopeOf` adds `once` and conversation grants; `stillAllowed` latches a revocation and clears the assistant's conversation grants; `grantForConversation`.
- `mcp/appdata/appDataClient.ts`: `admitGiven` and `ask`. `utility/appDataAsker.ts` turns the confirm into a yes, a no or `'conversation'`; `alert.ts:alertConfirm` has `stop` and one `wider` button, drawn in `lib/Others/AlertComp.svelte`.
- `utility/utilityConversation.svelte.ts` (runSendWith) builds `AppDataRunInput`: `readsEpochHeld`, asker, `allowed`, `grantKey`. Only attended runs have app data.
- `utility/assistants/assistantStore.ts`: `setAssistantReadsAppData` (the one switch writer, mints an epoch) and `removeAssistantRecord` clear the assistant's conversation grants.
- `storage/store2/fastForward/prepare.ts` `takeField('utilityAssistants')`: ends conversation grants when a pass lands. `fastForward/index.ts` `run`: the peer's tree is read and named `tree` before every wait, conflict or park, but nothing reads its `utilityAssistants` there.
- `mcp/toolGrants.ts`: precedent for a device-local approval file (byte store key, one write chain, conditional writes, unreadable file kept and never honoured, fresh read at each lookup, seal and clear on restore). Callers of its clear: `drive/deviceConsentClear.ts` (`.bin` import), `drive/rtbBootRestore.ts`, `drive/rtbRestoreInstall.ts`.
- `assistants/assistantDeleteSteps.ts`: registry of delete steps. `lib/Manager/ManagerAssistantDetail.svelte`: the switch.

## Smallest coherent mechanism (proposal for the designer, not binding)
1. New byte-store file `consent/appdata-read-grants.json`, versioned, never in the database, `.bin`, `.rtb` or a sync. An entry is (assistantId, chaId, readsEpoch, time). It counts only while the assistant record is readable, reading, and carries that very epoch. So no import, sync or merge creates one.
2. A run reads the file fresh; a removal in the list, also from another page on the same server, must stop the next read.
3. Off, assistant delete, `.bin` import and `.rtb` restore remove entries. The epoch makes an entry that a failed write leaves behind worthless.
4. Former #2832: once the peer's tree is read, compare the peer's `utilityAssistants` with the BASE this page acknowledged. An assistant whose reading the peer ended (off, new epoch, removed, unreadable) stops counting on this page at once: conversation and remembered permissions and a live run's `allowed()`. Comparing with the base matters: this page's own unsaved switch write also differs from the peer's tree and must not count as a peer's off. Later answering "keep mine" does not revive what ended. Judged in proportion: one check at one place, no change to what is saved or to commit order.

## Older versions (MC-350), to be verified in the plan
0.1.3, 0.1.4 and 0.1.5 do not know the file. To state with evidence: they neither read, list, sweep nor clear it; what follows when an older version restores a backup or, in 0.1.3 (no epoch), turns reading off and on, and the person then updates again.

## Overlaps
`utilityConversation.svelte.ts`: #2998, #2999, #2951 (small change only). `ManagerAssistantDetail.svelte`: #2385 has uncommitted edits. Locale files: many; add keys late.

## Not in this ticket
#2461, scheduled runs reading app data, tool grants, any change to `.bin` or `.rtb` contents.
