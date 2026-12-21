# STAGE_HANDOFF: hybridmem S2b (#2413 rest), bind a saved chat to an assistant later

Session `hybridmem-s2b`, 2026-12-22, branch `claude/hybridmem-s2b` from origin/main 441e20a1c (S3 #2563 merged). Plan: `Agents/stages/2406/PLAN.md` S2b (Gate 1 passed earlier, unchanged). MC entries: `Agents/mc/hybridmem-s2b.md` (MC-14515 to MC-14517).

## Built
- `conversationStore.ts` `bindConversationAssistant`: one record write adding `assistantId` and `boundLater {v, at, afterTurn?}`; turns by identity, `updatedAt` unchanged, refuses absent/read-only/bound.
- `scheduleList.ts` `runIdsOfConversation`; `runCommands.ts` `disarmConversationRuns` (revoke, then arm null, then rescan).
- `utilityConversation.svelte.ts`: `bindAvailability`, `bindPickable`, `bindSavedConversation` (confirm, disarm, re-check, synchronous bind), and the send's stale check on a binding that moved.
- `bindConfirm.ts`, picker in `UtilityScreen.svelte` (reason line, saved chats bind through the new path), `utility.bind` keys in en.ts and all 7 locales.
- No `data-part` added.

## Evidence
- Whole dirs `src/ts/themePack`, `src/lang`, `src/lib/Utility`, `src/ts/process/utility`, `src/ts/storage`: green (one load-timeout flake in `tauriGateTransport.test.ts`, green alone). svelte-check 0 errors.
- Mutants M60 to M66 killed by the coders; Gate 2 reviewer killed 9 more in a scratch copy.
- Gate 2: opus-reviewer round 1 [REJECT] (F1: picker stayed disabled after a scheduled page run ended, non-reactive `utilityRunLive`), fixed with a `pageRunIdsFor` read and a regression row; round 2 fresh opus-reviewer [APPROVE]. Reports are session scratch.

## Open (accepted, not fixed)
- A second Save tap on the inline run card during the disarm's IPC window (tens of ms) can leave a run armed on the new assistant (advisory 1; PLAN R4 class).
- `disarmConversationRuns` skips arm writes when runs are unsupported (harmless today); a bind refused after a disarm leaves runs disarmed with no extra notice; a post-confirm refusal (`unavailable`, `bound`, `not-saved`) shows no message; T63 checks the disarmed listing, not `schedulePrepare` directly.
- ko/cn/vi/es/zh-Hant preset and "scheduled run" wording are the translator's; the maintainer owns Korean.
- No device rows; every check is a scratch or unit test.
- `openFolderRun` still has no production caller (MC-14517).

## Next
Closes #2413 whole: S2b was its remaining part. Any later unbind must delete both `assistantId` and `boundLater`.
