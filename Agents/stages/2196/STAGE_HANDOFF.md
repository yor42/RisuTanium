# #2196 A2 stage handoff

Completed: A2 assistant leftovers from A1 (PR for #2196). MC entries: `Agents/mc/a2.md` (MC-12820..MC-12822).

Decisions: A2 follows the lane A brief (A1 leftovers), not ASSIST-SIZING's Home UI list. Home marks a bound Hybrid conversation whose assistant is not in the readable list (exact id) with `utility.history.assistantGone`; Compact now and its screen state run on the bound assistant's preset, refused when it is gone, preset-gone or deleting; the delete's last assign removes every entry with the id (F7); a stopped run's settle and invalidate idempotence are pinned by tests (F4, registry).

Changed: `homeHybrid.ts`, `HomeHybrid.svelte`, `utilityConversation.svelte.ts` (`compactionPresetId`), `assistantStore.ts` (`removeAssistantRecord`), `assistantLifecycle.ts` (doc), 8 locale files; tests `assistantLeftovers.svelte.test.ts`, `homeHybrid.test.ts`, `HomeShell.hybrid.svelte.test.ts`.

Known limitation (Gate 2 R2-1): when a bound assistant's own preset is gone, Compact now's reason reads 'no-preset' and the screen says to choose a task preset, though a send needs the assistant repointed.

Not done: assistant chips, picker, Set/Clear default and New chat on Home (ASSIST-SIZING A2), the full history list's orphan note, A3 startup resume. Next: those, then D1 and B1 register their delete steps at app init. Start only after the maintainer is asked.
