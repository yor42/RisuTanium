# Stage handoff: RapidCBS S3 (#2813)

S3 adds the pinned `@panpka/rapidcbs` 0.3.2 dependency, `src/ts/parser/rcbs/pin.json`, the lazy `loader.ts` and the stub `engine.ts`, the dist check `util/checkRcbsDist.mjs` (chained into `tauribuild` and one CI step), `THIRD_PARTY_NOTICES.md` shipped by `util/thirdPartyNoticesPlugin.mjs`, and one boot `sync` in `src/ts/bootstrap.ts`. Decisions: MC-15700, MC-15706, MC-15707, MC-15201, MC-15810, MC-15811, MC-15812 (`Agents/mc/rcbs3.md`).

## Leftovers
- L1: the R4 bump ticket removes or replaces `'@panpka/rapidcbs@0.3.2'` in `minimumReleaseAgeExclude` (pnpm-workspace.yaml) and updates the `minimumReleaseAgeExclude` assertion in `src/ts/parser/rcbs/tests/pin.test.ts`. The entry is inert after 2026-12-26T08:17Z.
- L2 (S4, owed row): add `sync(db)` to S2's `setValue` (O2), and sync on every dispatch.
- L3 (S4): check (g) is scoped to the engine chunk. S4's host code joins that chunk, so watch (g) in S4's CI.
- L4 (S4): verify that `pnpm dev` loads the engine chunk once the setting can be ticked. Add an `optimizeDeps.exclude` entry only on an observed failure, recording the error.
- L5 (blocks the first public release, not S3): the exact 0.3.2 source tag or commit, and the copyright holder line, are `TODO(evidence)` in THIRD_PARTY_NOTICES.md. The package carries no author or copyright field.
- L6 (maintainer flags, not S3): M1 ships the GPL text in binaries (the root LICENSE via the same plugin, or Vite `build.license`). M2 mirrors the RapidCBS source at the pinned commit before the first public release. M3 is the unchecked Docker image (`pnpm build` there is not followed by the check), advised accepted.
- L7 (closed): S2 (#2821, merged) links the external repository URL `https://github.com/yor42/RisuTanium/blob/main/THIRD_PARTY_NOTICES.md`, which resolves once this PR adds the root file; the app never navigates to the `.md` itself.
- L8: a notices-only PR skips CI ("light"); releases are still gated by `tauribuild`.
- L9 (observed in the R4 scratch build): with the bootstrap `sync` call removed the build still emitted the wasm asset, and the check failed at (e) (no script names it), not at (a) as the plan expected. The check exits 1 either way. Cause (Gate 2 E5): the remaining import keeps loader.ts in the graph, its dead `sync` and the dynamic `import('./engine')` are tree-shaken, but Vite's `?url` handling had already emitted the asset, so the wasm dangles with no script naming it. It is a dangling asset, not an eager reference.
