# #2873 stage handoff: dependency updates for published advisories

## Done
- `postcss-selector-parser`: direct dependency to 7.1.8 (GHSA-67xj-gfww-g738); the `@tailwindcss/typography` override to `^6.1.6`.
- `domutils`: removed from the lockfile (GHSA-42h4-gpjh-8xhf, GHSA-67qx-9g9r-35qr and the other domutils alerts) by dropping `node-html-parser`, its only consumer chain. The Node server now inserts its flag with `server/node/indexPage.cjs`.

## Decisions
- `domutils` was not reachable: the adapter `node-html-parser` passes to `css-select` replaces the domutils functions, and the only input was the built `index.html`. Removal was chosen over a `node-html-parser` major update, which would have added about ten ESM packages.
- `postcss-selector-parser` is held at 7.1.8 in the lockfile; a newer 7.x was not taken.

## Changed files
`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `server/node/server.cjs`, `server/node/indexPage.cjs`, `Agents/mc/deps2873.md`, `src/ts/storage/tests/nodeIndexPage.test.ts`.

## Tests
Targeted vitest files for style scoping, style memo, image hiding, sanitizer and the server page insertion passed. Old and new parser output is identical on representative selectors and a mixed stylesheet. PR CI is the full run, including the server smoke test and the production build.

## Unresolved
- #2875: add the style-scoping performance guard test after v0.1.4 (MC-16140). The file is `%TEMP%\risu-b715\deps2873\scopeStylePerf.test.ts` on YOR-LAPTOP.
- Lane A updates the main checkout's install after the merge.
- Dependabot PR #2799 is superseded. Its shard 2 failure is the test timeout tracked as #2761, not the version bump.
