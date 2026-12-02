# #1220 stage handoff

PR: see the PR for claude/1220-foldercap (Closes #1220). Tier 1: eviction rule and order unchanged (MC-6940).

Changed: `vectorPersist.ts` (forwards the evicted count to `vectorEvictNotice.ts`), new `vectorEvictNotice.ts`, `vectorSummary.ts`, `rtbExportEntry.ts` (optional `vectors` dep, `rtbConfirmText`), `ChroMemoryModal/index-tab.svelte` (`{cap}` in the hybrid text), `en.ts` plus 7 locales (changed `chroMemoryHybridDesc`; new `chroMemoryVectorsEvicted`, `rtbExportVectorsNote`).

Tests: vectorPersist (notice reproducer, no-notice guard, ordering/tie-break guard), vectorSummary, rtbExportEntry (confirm reproducer and guard), ChroMemoryModal text, localeParity. `pnpm check`: 0 errors.

Owed device row (Note 9, synthetic data, not run): (1) with 8 saved chats persist a ninth; the toast shows "Meaning vectors of 1 older chat were removed ... limit of 8 chats" and fits one to two lines. (2) Memory panel, Search tab: the hybrid description reads with the limit and wraps cleanly. (3) Settings, Save RisuTanium Backup: the confirm shows the added chat-count and size line. Exit: pass if text is fully visible and unclipped; limit one 10-minute window.

Leftovers: foreign (newer-version) folders are not counted in the confirm; the toast is not rate-limited while rotating among more than 8 chats.
