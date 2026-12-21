# Stage handoff: T17 plugin embedding API + #2501 triage (#2486, #2501), batch F

- PR: claude/portF17 (see the PR body; upstream hashes a00d3eeab bb3a697f6 7eaeb1ee8 4909a6cc5 21afbbd20, merge fccc4cbc1).
- Decisions: MC-14271 (port), MC-14461 (validate before prompt), MC-14462 (pluginV2 read-only for patches, setter rule), MC-14463 (cache cap deferred, #2539).
- Changed: new `pluginEmbedding.ts`, `v3.svelte.ts` (permission table entries, API spread, `pluginV2` static read-only path), `pluginPermissionCache.ts`, `risuai.d.ts`, `plugins.md`, `characterWriteCheck.ts` (pluginV2 rule outside the characters/modules branches), `en.ts` + 7 locales (`embeddingConsent`), tests.
- #2501 dispositions: item 1 fixed here; item 2 closed (MC-14354, performance only, nothing measured); item 3 filed as #2537 (not a plugin issue); item 4 closed with the D1a/D1b run (both pass on the base). A non-list `chats` setter reach filed as #2538.
- Evidence: red-before-green for the setter/patch reproducers; 31 mutants killed; Gate 1 round 2 APPROVE (round 1 REJECT on the modules early return); Gate 2 EDITORIAL (docs fixed).
- Next: lane A merges; the `-s ours` merge PR lists T15/T17.
