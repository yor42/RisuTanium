PROCEED WITH CHANGES: keep the record field, the `v` member, the per-loop sink, the always-reserved name and no `req` token; change the v1 READ rule so caps, character rules and the in_progress count are writer rules and not read rules, decide never-overwrite from the stored value at the store write, and make the prompt block and the panel bound and sanitise what they show themselves.

# Senior-advisor challenge, #2211 checklist tool, plan DESIGN-r1 (2026-12-18)

## Summary
- Trigger accepted: expensive-plan. A published build already exists and its reader behaviour toward `record.checklist` is fixed, and the first build that ships a checklist reader fixes that reader's rules for good.
- Five of the seven challenged choices hold as planned: (b), (c), (e), (f), (g). One should change before implementation: (a). One is not a persisted contract and should not cost gate rounds: (d).
- The plan's "not expensive to reverse" is right for the feature and wrong for one part: how strict the first shipped reader is. A strict reader can never be loosened in builds already installed; a lenient one can always be tightened later by writing `v: 2`.
- One maintainer flag (persisted-format read rule, recommended answer given) and one accepted limitation to name in the PR. No maintainer answer (QA1-QA4, Q1/MC-12984) is changed by anything below.
- Nothing was executed. Every finding is from reading source at c2dab6258 and one published release commit. Direction only; no code.

## MISSED INSIGHT

1. Strictness of the first reader is the only one-way decision here.
   - Plan Persistence: v1 "means exactly the v1 enum and caps", so a stored `v: 1` value with 21 items, a 201-code-point text, a control character or two in_progress items reads as unreadable.
   - The same subsystem states the opposite rule for sizes: "These are writer parameters; no reader, schema check or import rejects a unit for its size" (conversationModel.ts:13-17) and "The writer parameters below are not format: a reader assumes none of them" (codec/conversations.ts:12-14).
   - The nearest precedent reads leniently: `readUsage` reads a bad count as 0, keeps row extras and marks only a structurally bad row (conversationUsage.ts:152-184). Unknown enum values are graded, not fatal, where that is safe (conversationModel.ts:61-64, 152-155).
   - The plan labels its own requirement R4 "lenient read". The design under it is strict.
   - The caps are the part most likely to move: MC-12983 records that the maintainer took the third option, not the recommendation, and rejected 50 items and 500 characters. If caps are format, the first cap change is a format event (v2 reader, v1 reader kept, a rule for which version to write). If they are writer rules, it is a constant.

2. What the user loses in each case, for a `v: 1` value outside this build's caps:
   - Strict (plan): the panel shows the "saved by a newer version" line, no block is sent, and the tool is not offered for the rest of that conversation's life on this build. Because the panel is view only with no Clear (MC-12982), nothing short of deleting the conversation starts a new checklist. The message is also false when the cause is the same version's bug or an imported value. Stored data stays intact.
   - Lenient on caps: the user sees the list (bounded for display), the model keeps working. The cost is that the model's next whole-list replace can drop items it was not shown. That is a replace by the list's owner, and a future build that wants protection from it can still write `v: 2`.
   - So the lenient reader keeps both futures open and the strict one closes the cheap one.

3. Is a version bump the right signal? Only for a change of shape or meaning.
   - Caps: no signal needed; the writer enforces them.
   - A new status: the unknown value is itself the signal. Keep "unknown status reads as unreadable" (it matches MC-12984 and the copy is then true). A bump is not required for it.
   - `v`: reserved for structure. Keep `v !== 1` as unreadable and kept.

4. Safety of the prompt and the panel currently rests on the reader having validated the value ("Bound by construction: <=20 lines"). It should rest on the sinks. The block builder should cut to its own item and length bounds, say how many items it left out, collapse controls and escape bidi; the panel likewise. That keeps QA2's capped block true for any stored value and is needed for a lenient reader anyway.

5. The never-overwrite rule (I1, MC-350) is decided from the mirror when the conversation is open (plan `applyChecklist`), and `RecordFieldWrite` gains a generic `checklist` key that any later caller can use to overwrite an unreadable value (conversationStore.ts:378-401). Decide it from the stored value in the one function that writes it; the mirror stays a display cache and the unsaved conversation's holder.

6. The 64 KiB headroom is nominal, and it caps the caps.
   - Worst checklist: 20 x 200 astral code points x 4 B plus framing, about 17 KB (canonicalJson writes non-ASCII raw, canonicalJson.ts:6-8, 50-52). Usage worst case is about 18 KB (17 rows, 256-code-point keys, conversationUsage.ts:17, conversationModel.ts:34). Together with title, preset and compaction fields the record uses roughly 38 KB of 64 KiB.
   - The rejected 50 x 500 option would be about 100 KB and would not fit the record. Any later raise is bounded by this headroom unless the summary ceiling moves.
   - The headroom is already not a proof: `checkSummary` measures the raw UTF-8 text (compaction.ts:80-88), not its JSON encoding, so a maximum summary with many quotes or newlines already exceeds it without a checklist. In practice `summaryMaxTokens` caps a summary at 8192 tokens (compaction.ts:12, 24-26), far below it. T14 is worth keeping as a guard of the caps, but it proves the bound only for the fixture's ASCII summary; it should say so. Not this ticket's defect to fix.

7. The replayed block is stale inside a tool loop. The prompt is assembled once per send and passed to the request (utilityConversation.svelte.ts:1545, 1600-1601); the plan says it is not refreshed between rounds. After the first update the same request carries a block that says "Current checklist" with the old list and a tool result with the new one. The prefix text should be true for the whole loop (the list as of the start of this reply; later update_checklist results replace it).

8. "System role" is not a stable property. For models with a first system prompt, leading system messages are joined into the one system prompt (request.ts:555-566), so the block becomes system prompt text with no message boundary. On Gemini only the first system message is the system instruction and later ones become user text prefixed `system:` (google.ts:66-69, 120-131). The real properties are position and wording, both changeable in any later build with no data effect.

## RECOMMENDED STRATEGY

(a) Change. Read rule for v1 = structure, `v === 1`, items is an array of objects with a string `text` and a known status. Caps, forbidden characters and the at-most-one in_progress rule are enforced by the executor on write only. Sinks bound and sanitise. Also fix now, because they are reader rules too: absent and `null` both read as empty (the `lastPrompt` precedent writes null to clear, utilityConversation.svelte.ts:676-679), and a clear writes `{v: 1, items: []}`.

(b) Keep. Items have no identity and the tool replaces the whole list, so there is nothing to attach a previous item's unknown member to; carrying by index or by equal text would attach a newer build's member to the wrong item, which is worse than dropping it. Keep carrying unknown top-level members, since a later build can make a carried member self-checking but could never recover a dropped one. Write the contract as one sentence in the module and the MC file: a replace discards the previous items whole, unknown item members included; unknown top-level members survive a replace unchanged, so a later member that describes the items must be self-checking or come with `v: 2`. Do not add item ids.

(c) Keep the record field. The published commit already carries unknown record members through read, encode and every record mutation (verified at e69ebe03: conversationStore.ts:340, 363, 395, 424; assemble.ts:302; codec/conversations.ts:261). A separate unit would need a new unit type and a page-entry field, and entries are writer-owned: the parser returns only id, record and chunks (schema.ts:858-873) and the encoder writes only those (codec/conversations.ts:210-211, 267). Published builds would drop the new Ref on their next save, so it would need a `req` token and make those stores unreadable to them. That is a large format event for about 17 KB. The storage location also does not change the dirty-tracking cost (see Next investigation 2).

(d) Do not treat as a contract. Keep the summary-precedent placement for the first version if Gate 1 has no stronger objection, fix the prefix wording (item 7), and rely on sink bounding (item 4). If Gate 1 raises K2, strengthen position or wording, not role (item 8). Name one accepted limitation in the PR: with a view-only panel and no Clear, a wrong or injected item can be removed only by the model or by deleting the conversation.

(e) Keep the per-loop sink. The mirror and the unsaved conversation live in the Svelte run owner, which an MCP client cannot import, so a callback is needed whichever way the conversation is named; the WeakMap gives run-scoped reach and nothing reachable from tool arguments (irisProposalSink.ts:11-19; mcp.ts:362-365, 392). Add item 5: the saved-conversation write and its unreadable check belong in one store function.

(f) Keep the always-reserved name. Unlike the four pure tools, this tool is offered in workspace runs, where scripts and server tools exist, so the collision is real. A conditional reservation would make a stored script's availability depend on a device-local switch and the model format, and would let a server tool carry the name whenever the switch is off. Reserving later strands names; reserving now costs nothing. The reserve is checked at draft time and at offer time, not at read (scriptRecords.ts:353-359; runScriptTools.ts:56), consistent with the plan's "kept".

(g) Keep no `req` token. `RECORD_REQ_TOKENS` is empty in the published commit as well (conversationModel.ts:48 at e69ebe03), and an unknown token makes the conversation read-only (conversationModel.ts:161-165). A token would turn every conversation with a checklist read-only on published builds, to prevent only a stale model-owned list. The mechanism stays available for a later version.

Decide now, because installed builds fix it: the read rule in (a) including null and empty; the replace contract in (b); the field names and status tokens (fine as planned). Everything else here can change later without touching stored data.

Simplifications that lose no maintainer answer:
- One PR after #2220 instead of two. #2220 is an open, non-draft PR (gh, 2026-12-18). The contract's key invariant I1 spans PR-A's module and PR-B's callers, so two opus Gate 2 passes would each see half; PR-A is also not behaviour-neutral, since the reserved name and the server-tool skip go live in it. The split buys calendar time only and there is no release pressure (MC-011). Orchestrator's call.
- Estimator: instead of switching the incremental shortcut off whenever a block exists (a full tokenise of the history on every send of exactly the long conversations), keep the shortcut and add the current block's own estimate. That only ever overestimates, by at most one block, which the plan already calls safe. It removes T10 and M16 in their planned form. Unmeasured; a soft target.
- Reuse the unknown-member and plain-copy helpers of conversationUsage.ts rather than copying them.

Maintainer flag: the read rule in (a) is a persisted-format choice, which the approval matrix lists as always asked. Recommended answer: caps are writer rules; shape, `v` and status are read rules. The alternative is the plan as written.

## NEXT INVESTIGATION
1. Do Utility and Hybrid requests set provider cache points? (`cache_control` appears in the request layer; whether this path uses it was not traced.) If yes: a block before the turns that changes with the list invalidates the cached history on the next send after each change, so move it after the turns or accept the cost knowingly. If no: no change.
2. What does one reassignment of `utilityConversations` cost? The generic effect deep-snapshots every top-level key outside six on each change (dbChangeEffects.svelte.ts:323-342); a chatty model adds one reassignment per call, up to the 25-round cap. Measure at the conversation limits on the floor device. If material: update the mirror per call and write the record once per run. If not: keep per-call writes. Whether the list is deeply proxied was not traced.
3. Confirm the .rtb import path keeps unknown record members (plan marks it INHERITED; T12 covers it). If it drops them, a `v: 2` value would not survive a move between devices and that must be fixed before shipping.

## DO NOT
- Do not make caps, character rules or the in_progress count part of the read contract: it cannot be undone in installed builds and contradicts the subsystem's writer-parameter rule.
- Do not move the checklist to its own unit, and do not add a `req` token: both break published builds for a small value.
- Do not add item ids or carry item members by index or text: there is no identity to carry them by.
- Do not make the reserved name conditional on the switch.
- Do not let prompt or panel safety depend on the reader having validated the value.
- Do not spend gate rounds on system role versus user role: providers rewrite it.
- Do not add a generic `checklist` key to `RecordFieldWrite` as the only guard-free write path.

## UNCERTAINTY
- Published state: Live-State (dated 2026-12-18) names v0.1.3 at e69ebe03; I did not run `gh release view`. The commit's content was checked with `git grep` and it is an ancestor of HEAD.
- MC-470 lets in-place carry-forward give way to a full export and re-import; whether its condition holds was not checked. It would soften "permanent" for the data, not for installed readers.
- Not traced: that Anthropic-format Utility requests pass through `reformater`; cache-point use; snapshot depth; the script "rename" state in the UI; the plan's own UNVERIFIED items.
- The cost comparison in (a) rests on a judgement that caps will be revisited; if the maintainer considers 20 and 200 final, the strict reader costs little and the choice is closer.

## Evidence scope
Read at c2dab6258 (worktree plan2211, clean except untracked Agents/mc/plan2211.md): conversationModel.ts, conversationStore.ts, conversationUsage.ts, compaction.ts, utilityPrompt.ts, codec/conversations.ts (all whole); codec/assemble.ts:255-379; format/schema.ts:855-899; format/canonicalJson.ts:1-60; utilityConversation.svelte.ts:636-712, 760-780, 1355-1489, 1536-1605; request/toolLoop.ts:1-130; mcp/mcp.ts:355-514; utility/advertisedFor.ts; iris/irisProposalSink.ts; request/request.ts:548-587; request/google.ts:60-134; request/claudeMidSystem.ts:1-110; workspace/scriptRecords.ts:44-65, 325-374; storage/dbChangeEffects.svelte.ts:300-349; conversationLimits.test.ts:100-142. Maintainer-Context MC-350 and MC-470; Agents/mc/plan2211.md; issue #2211 body. Commands: `git grep` at e69ebe03 for the record spreads, `RECORD_REQ_TOKENS`, the assemble copy and the record put (all found); `gh pr view 2220` (OPEN, not draft). Scratch file created by this run: sa-issue2211.json beside this file.
