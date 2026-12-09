# #1632 (T8 of #1619) ChroMemory used-store release after idle: stage handoff

## Completed

- Branch `claude/1632-t8` from origin/main 2afae710e; the PR is named in lane A's merge record.
- Plan: `Agents/stages/1632/PLAN.md` (designer v5). Gate 1 passed in round 5 ([EDITORIAL]) after four substantive rejects; a senior advisor was consulted before v4. Verdicts and the advice are in `Agents/stages/1632/gates/`.
- Gate 2 (opus-reviewer): round 1 [REJECT], one test-only finding (no guard on the idle retry spacing). Remediation added spacing assertions to `vectorRelease.test.ts`; round 2 is a targeted independent re-check (`gates/gate2-r2.md`).

## Architectural decisions

- `vectorPersist.ts`: `runPersist` returns a `PersistOutcome` with three kinds (written, nothing-to-write, not-persisted) and a reason. `requestPersist` keeps its exact boolean behaviour. The new `persistWithOutcome` is awaitable, never rejects, and runs on the same chain as every other op of the chat (closes #1619 leftover N-1).
- `shadow.ts`: a residency record per chat key. A send holds the key for the whole memory step. The idle timer is due at N after the later of the last use and the store's last write. The release persists a snapshot and awaits the outcome. Only written or nothing-to-write removes the key and disposes. A not-persisted outcome keeps the store resident and retries after N, or after 30 s for an evicting key. A use during the release cancels it. Exiting a chat still releases only an unused prefetch.
- LRU eviction no longer queues a snapshot and disposes at once: it marks the oldest key and the same awaited release runs it (MC-9862, shared cause under MC-091; reproducers E1 and E2 were red on main).
- `dense.ts`: `writeCount`, `lastWriteAt`, `DENSE_RELEASE_IDLE_MS = 10 min` (MC-9860), `DENSE_EVICT_RETRY_MS = 30 s`.
- MC entries: `Agents/mc/1619-t8.md` (MC-9860 N = 10 min; MC-9861 never-writable outcomes release; MC-9862 eviction fold).

## Changed files

- `src/ts/process/memory/chroMemory/{vectorPersist.ts,shadow.ts,dense.ts}`.
- New tests: `tests/vectorPersistOutcome.test.ts`, `tests/vectorRelease.test.ts`, `tests/vectorEvict.test.ts`.
- Changed guards: `tests/vectorPersistLifecycle.test.ts` (C2), `tests/hybrid.test.ts` (C3), `tests/hybridIndexer.test.ts` (C5, the auth pause now keeps the chat in use).

## Test results (local, worktree)

- E1 and E2 red on main before the change (`expected 29 to be 30`, `expected 2 to be 3`), green after.
- ChroMemory folder: 37 files, 557 tests green. Memory folder: 944 green (implementer run).
- Repo-wide source-scan set (areaParts, StudioPresetAdvancedForm provider, localeParity, fieldRegistry, every readFileSync-scanning test): 197 files, 6,665 passed, 3 skipped.
- svelte-check: 0 errors (6 tsconfig warnings about files it would overwrite, pre-existing).
- Mutants (scratch load-time substitution): all plan mutants killed except M34 as worded. M34 differs from the shipped code only when two sends of one chat overlap after a discard, which the single production caller does not produce; M34b (catch removed) is killed. M25 is killed by a worker crash (the spin it injects), not a clean assertion. Gate 2's G6 is killed by the new spacing assertions.

## Unresolved and leftovers

- Device row owed (MC-2713): on a Note 9, renderer PSS before and after the 10 min idle window on a synthetic hybrid chat, and the first send after a release (latency, vectors reloaded, no document embeds). A hidden-page variant shows no release until the page is visible (R-10).
- Known behaviour (stated in the plan's Risks): an indexer job paused on a chat that goes idle for N ends with the release; indexing resumes on the next send. No persisted vectors are lost.
- Process notes: the first designer and Gate 1 round 1 dispatches were finished without `--status completed` and are recorded as failed in the shared workflow state; the revision ran under a new job. Plan v1 was overwritten by v2 in place and is lost; later versions were kept separately.

## Next stage

None inside #1632. The device row above runs on its own lease when a Note 9 is free.
