# STAGE_HANDOFF: #2267 Hybrid v2 B1b (assistant memory recall in the Hybrid prompt)

Branch `claude/b1b`, base origin/main 1a57450cc (B1a #2275 and SR-1 #2278 merged). Plan: `Agents/stages/2257/PLAN.md` rev 2, B1b slice; rulings MC-13260 to MC-13269 (`Agents/mc/b1design.md`), MC-13232, MC-13233 D3, MC-13362. This session made no MC rulings; its block MC-13380 to MC-13389 is unused.

## Plan check (Gate 1)

The merged #2257 plan's Gate 1 covers B1b. Between the plan base 0684680ae and the implementation base, the only plan-cited file that changed (apart from B1a's own merged files) is `utilityConversation.svelte.ts`: #2263 added display-only "asking run" label lines and shifted line numbers; SR-1 later added tool-round and sub-task code. Neither touches a plan premise (prompt assembly, compaction, request, `lastPrompt`), so no new Gate 1 was run.

## What shipped (dormant until B1c, MC-13264)

- `conversations/conversationModel.ts`: `MARKER_ERA_KEY` and `readMarkerEra` (`known` only for the number 1). Nothing writes the key yet (D2-1, F2).
- New `memory/memorySources.ts`: per-send source turns of chats bound to the same assistant, not the asking chat, era `known` or the profile choice `include`, through the unchanged classifier, minus suppressions. An inert container gives nothing.
- New `memory/memoryRecall.ts`: `recallMemory` (fresh index per call, scored prefix only, count and token caps, fixed English header, delimiter neutralizing) and synchronous `revalidate` against the live assistant, its `memory` flag, notes, bindings, tombstones and turn hashes.
- `utilityPrompt.ts`: optional `memory` block after the checklist; blank adds no message; compaction prompt unchanged.
- `utilityConversation.svelte.ts`: exported `memoryScopeFor` (the only Hybrid gate: `mode === 'hybrid'`, bound assistant that accepts work, no workspace, `memory === true`), recall after compaction in its own try/catch, over-window drop, and `revalidate` plus render in the same synchronous step as `requestChatDataMain`, also under a try/catch (MC-13268). The block is not counted toward compaction, not in `lastPrompt`, and adds no request key.
- No writer is called and no `en.ts` key is added, so no locale change.
- Names and comments say "assistant memory" (maintainer direction 2026-12-18: memory will later serve Utility too); nothing is widened to Utility.

## Tests

T-B1 to T-B13 per the plan, plus T-B3b (earlier-turn query) and T-B13b (revalidate failure). T-B6 lives in `hybridMemorySend.svelte.test.ts`; T-B12 is the sibling `advertisedForMemory.test.ts` (SR-1 owned `advertisedFor.test.ts`).

## Gates and evidence

- Implementation: `sonnet-coder` (`IMPL-REPORT.md`, `FIX1-REPORT.md`): MB1 to MB28 killed in scratch, `pnpm check` 0 errors.
- Gate 2 round 1: `opus-reviewer` [REJECT] (`GATE2-r1.md`): S1, the window tests left the model window unknown, so the mutant moving `revalidate` before the over-window await survived; E1 to E5.
- Remediation: S1, E1, E2, E3 and E5 fixed; E4 accepted as a known limitation (below).
- Gate 2 round 2: fresh `opus-reviewer` [EDITORIAL] (`GATE2-r2.md`): S1 resolved, X1 and X8 killed; E6 to E8 (test header wording, T-B13b label, trailing newline) applied by the orchestrator. 45/45 in `hybridMemorySend` after the edits.

## Known limitations

- E4: when the tokenizer fails, `estimatePrompt` returns 0, so the block's token caps and the over-window drop do not bind; the block is then bounded by the recall count times 1,200 characters. The rest of the prompt has the same blindness already, and the failure is a provider error.
- R2 residual: a future `await` inserted between the rendered block and `requestChatDataMain` would not be caught by a test; the code comment states the synchronous-step invariant.
- Plan E12 and F7 (unmeasured per-send index cost on the Note 9) stand.

## Leftovers for lane A

- Quick Chat preselects the default assistant (`enterQuickChatConversation`, `src/lib/Utility/hybridEntry.ts`; c2quick ruling). Once B1c switches memory on, such chats read and feed the default assistant's memory as ordinary bound chats. Whether this squares with MC-13232 item 2 ("never assigned to the default assistant implicitly") is a product question; B1b is unaffected.
- The brief named a "note-taking tool path"; the merged plan defines none, so B1b writes no notes. B1a's E1 (writers trust a caller-supplied author and time) stays with B1c.
- MC-13362 follow-up (recall reasons, "forget this") needs a B1b-side change to report recalled items; B1b stores nothing per send.

## Next stage

B1c-1 (`Agents/stages/2268/PLAN.md`) waits for the Assistants manager #2274 and F6. Ask the maintainer before starting it (MC-3621, MC-3622).
