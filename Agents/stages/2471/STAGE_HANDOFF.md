# #2471 stage handoff: svelte 5.61.1 and the state-link patch re-port

Date: 2026-12-22. Session: svelte (ticket session for #2471, upstream triage T2 d416a3cf7). Base: origin/main 52792c0ec. Branch `claude/svelte`. MC block 15200..15209 (15205..15209 unused), entries in `Agents/mc/svelte.md`.

## Completed

- Sized Tier 1, found to be Tier 2: the patched Svelte proxy runtime (MC-1391) refuses any other Svelte version, so the bump needed a patch re-port. Maintainer widened the ticket (MC-15200).
- `svelte` pinned exactly to 5.61.1 (MC-15201); lock regenerated with `pnpm install` (svelte 5.57.3 to 5.61.1, esrap 2.4.2, devalue 6.0.4, svelte-only transitive). Upstream's lock hunk not taken.
- `patches/svelte-5.57.3` renamed to `patches/svelte-5.61.1`; proxy.js and index.js re-ported by 3-way merge (three conflicts C1-C3 resolved per PLAN.md); plugin pins 5.61.1 and the new original hashes; PATCH_ID `risu-proxy-patch svelte@5.61.1 r1`.
- References updated in vite/vitest config, .gitattributes, four storage comments, three tests, four Agents/Tools files (MC-15202), dependabot ignore for svelte.
- New tests PT-UNTOUCHED, PT-UNSAFE, PT-REPLACE-ARRAY-UNTOUCHED; T6 literals re-derived against stock 5.61.1.

## Gates

- Designer plan: `PLAN.md`. Gate 1 (opus-reviewer, dirty-dependencies): [EDITORIAL], `GATE1.md`. Gate 2 (fresh opus-reviewer): [EDITORIAL], `GATE2.md`; both EDITORIAL notes fixed (test titles/second key). Coder report: `CODER.md`.
- Mutants M1, M3, M4, M5, M6, M7a, M7b, M8 killed by repo tests; M2 equivalent.

## Tests

Storage svelte/dbWriteHook suites pass; broader storage/dirty set 333/333 (coder, exit 0); `pnpm check` exit 0 (0 errors); `pnpm build` exit 0 with the 5.61.1 marker. PR CI is the full run.

## Unresolved / next

- Device rows gate the merge (MC-15203): PC production row and Note 9 row. Status recorded in the PR body.
- Optional, not built: `patches/svelte-5.61.1/README.md` upgrade checklist; a has-trap link guard test (advisory, Gate 2).
- Staging: the working-copy contents of `patches/svelte-5.61.1/*` must be staged by name (the index held 5.57.3 blobs under the new names).
- `-s ours` merge note: package.json differs from upstream (`5.61.1` exact, MC-15201).
- Upstream triage T2 is the last port; lane A opens the `-s ours` merge PR after this merges.

## Update after first CI run (2026-12-22)

CI found tests pinned to 5.57.3 behavior (MC-15205): animate shim in vitest.setup.ts, D1 pin, lore teardown tests, translator fetch stub, and one app read in `ChatBody.svelte` (`gatePending` tracked in `sanitizeInput`; G-B2). Investigation reports are scratch (`%TEMP%\d2471\inv*`). Re-check of the delta by a fresh reviewer follows.
