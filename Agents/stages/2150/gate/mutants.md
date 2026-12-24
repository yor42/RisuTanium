# irisfu mutant run (M1..M18)
Scratch copy: %TEMP%\irisfu-mut\copy (src, config, docs/design; node_modules junction removed non-recursively). Unmutated copy: 10 target files, 166 tests pass. Worktree status and `git diff` hash identical before and after (2B942E10...DB5A6).
Rows are labelled by the real test names (not T-numbers).

| Mutant | Change (scratch only) | Killed by | Result |
|---|---|---|---|
| M1 | SideChatLayer registerShell without pausesToasts:false | SideChatLayer: "R: ... stack not paused", "C: dialog-like layer ..." | KILLED |
| M2 | ToastHost pauseWhile reads modalLayerOpen() | SideChatLayer R and C; ToastHost.overlayPause R6, PV1, PV2, guard | KILLED |
| M3 | holdModalLayer returns early (no hold) when pausesToasts false | modalLayers ML2, ML4, ML5; SideChatLayer R | KILLED (plan said T4 task-guard row; ML and R kill it) |
| M4 | pausing count ignores the option | modalLayers ML2-ML5; SideChatLayer R, C | KILLED |
| M5 | `after` hook never installed | ffAssistantGrants R1, R2, R3 x4, R4 | KILLED |
| M6 | hook keyed on 'utilityAssistant' | same 7 rows | KILLED |
| M7 | predicate on raw record `readsAppData !== false` | ffAssistantGrants R3 (missing, 'yes', 1) | KILLED (the v:99 row alone does not kill it, since readable still excludes it) |
| M8 | assistant absent from the list is kept | ffAssistantGrants R2, R3 unreadable | KILLED |
| M9 | clear runs in step.apply instead of after | ffAssistantGrants 7 rows incl. R1..R4 | KILLED, but NOT by the oracle-park row C3 (see note) |
| M10 | retainConversationGrants keeps on throw | appDataSessionGrants "T11 retaining ..." | KILLED |
| M11 | hasWorkIn instead of isGeneratingIn | IrisTurnCards.svelte.test: T12, T13, T18, C, others (9 rows) | KILLED |
| M12 | any reply counts (no chaId match) | IrisTurnCards.svelte.test T13 | KILLED |
| M13 | stubChats uses slot.chats.length | IrisTurnCards.svelte.test T14 | KILLED |
| M14 | PQ-4 drops the h term | irisLifecycleProposal T15 | KILLED |
| M15 | conversationReadOnly returns false | irisCardApply T16, T16b | KILLED |
| M16 | UI readOnly stays false | IrisTurnCards.svelte.test T18 | KILLED |
| M17 | gone branches fall back to named keys | IrisTurnCards.liveState T19 row | KILLED |
| M18 | compact registerShell with default option | compactController R21 | KILLED |

Total: 18/18 killed, 0 survivors.

## Notes
- M9: my mutant wraps step.apply to run the clear first. The ffAssistantGrants rows R1-R4 fail because the clear then happens before `after`/landing... they fail in the same way as M5 (grants ended too early or the oracle path), so the landing rows kill it; the oracle-park row C3 did NOT appear in the failing list (C3 mutates the config in a way the clear in apply may not reach before the park). Treat "M9 killed by the C3 oracle row" as UNCONFIRMED: M9 is killed, but by R rows, and C3 stays green under it. If the oracle-undo guarantee needs its own kill, C3 would need to assert on a park where `apply` ran and was rolled back with the utilityAssistants step present in the pass (here the park occurs at the oracle before apply for this fixture).
- Harness trap: first run of M3 and M10 used a malformed runner (PowerShell comma/plus precedence) and ran unrelated files; both were rerun with a corrected runner and the results above are from the rerun.
