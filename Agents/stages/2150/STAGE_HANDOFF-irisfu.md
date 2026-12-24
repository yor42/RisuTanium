# Stage handoff: Iris v2 follow-ups batch (#2766 #2769 #2770 #2771 #2755 #2789), branch claude/irisfu

## Completed
- One PR, Tier 2 (changed contract: security-boundary, conversation read-grant clearing, #2755). Plan `Agents/stages/2150/PLAN.md` (designer), Gate 1 opus-reviewer r1 [EDITORIAL] (`gate/g1-r1.md`, corrections binding and applied). Implementation by sonnet-coder (`gate/impl-1.md`), translator for 7 locales.
- Rulings: `Agents/mc/irisfu.md` MC-15710..15714. Follow-up filed: #2796 (reads epoch, scope cut).

## Decisions
- #2789: the side-chat and Quick Chat compact shells hold a modal layer with `pausesToasts:false`; `modalLayerOpen()` is unchanged (lattice pause, task Open guard); ToastHost pauses on the new `toastPausingLayerOpen()`.
- #2755: `prepareFastForward` `takeField('utilityAssistants')` step `after` hook keeps only grants of assistants that are readable and reading; `retainConversationGrants` only deletes (throw clears all). Runs only on a landed pass.
- #2766: busy line via reactive `isGeneratingIn`. #2769: stub card shows chats only (no cheap asset source); resident count adds hash-named assets. #2770: engine refuses before any write; UI disables and says why. #2771: name-free wording.

## Known limitations
- Off-then-on inside one sync pass (#2796). Quick Chat compact over an open pattern sheet still hides toasts. A `work`-kind registration shows no busy line.

## Next
- Lane A merges on green CI at the reviewed head; any later head needs a fresh re-check.

## Gates and tests
- Gate 1 r1 [EDITORIAL] (`gate/g1-r1.md`). Gate 2 opus-reviewer r1 [EDITORIAL] (`gate/g2-r1.md`): F2 (disabled Discard style) and F3 (final newlines) fixed by the orchestrator, F1 correction: mutants.md M9 note is wrong; the correct M9 (clear inside apply after the write) is killed by C3 only, and the first M9 was equivalent to M5. F4: SideChatLayer row C is a reproducer of the resume half, not a guard.
- 18 plan mutants killed in a scratch copy (`gate/mutants.md`). Red-before-green per row in `gate/impl-1.md`.
- Owed Note 9 rows (synthetic data, device-runner, lease/guard, needs a debug APK of the merged head): N9-1 #2789 toast visible and Undo pressable (create, delete, novel view; TalkBack observation); N9-2 #2766 busy line look at 360 dp (PC CDP leg first); N9-3 #2770 read-only line look. N9-4 (Quick Chat compact) is desktop only: PC CDP row.
