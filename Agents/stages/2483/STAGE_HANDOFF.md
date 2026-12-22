# Stage handoff: #2483 Voyage Context 4 + token-budget batching

Single-stage ticket; nothing further is staged.

- PR: claude/voyage (see the PR for the number). Plan: `PLAN.md` (Gate 1 approved after two rounds; F1 of round 2 applied as reviewer option (a)). Gate 2: opus-reviewer APPROVE, no findings (critical contracts: MC-2410 cache keys, hypaModel classification and .bin export).
- Decisions: Q1 MC-14915 (load failure counts by bytes, one warning, proceed; product ruling), MC-14916 (no v4 lore floor, tokenizer accepted; scope cut), MC-14917 (queries never count; scope cut). Entries in `Agents/mc/voyage.md`.
- Changed: `voyageContext4` model (provider table, 2048-dim, UPSTREAM_HYPA_MODELS, REMOTE recipe row, settings option, lore key slot and provider row, no floor row); token-budget batching (110,000 per request) for V1/V2 remote documents and provider groups; `{kind:'voyage'}` tokenizer engine slot, leaf `src/ts/tokenizerInstance.ts`; vendored `public/token/voyage/` asset (4,757,022 bytes) with `-text` in `.gitattributes`.
- Tests: 15 targeted suites, 291 tests pass; svelte-check 0 errors; 16 regression rows fail on the base for the stated reasons; mutants M2, M3, M12, M15, M20 (reviewer) and M1, M5, M8, M10, M13, M14, M19, M21, M22 (coder) killed.
- Unresolved: follow-up issue for measuring the v4 lore dense floor (MC-14916). Voyage v4 API limits unverified (TODO(evidence)).
- Next: lane A merges on green CI. After merge, the `git merge -s ours upstream/main` PR lists T14 in `Agents/Upstream-Merges.md`.
