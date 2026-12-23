# Stage handoff: #2761 + #2782 (test hygiene batch)

Branch `claude/hyg2761`. Tier 1; no product decision, so no MC entry.

## #2782
Cause: Node 25+ defines a `localStorage` global that reads as undefined (with a warning) without `--localstorage-file`; it shadows the one happy-dom would install, so `src/ts/upstreamAgreement.ts` throws at import. Fix: `vitest.setup.ts` gives the page happy-dom's own `localStorage` only when the host global is undefined; a host that provides one is untouched (CI on node 24 never takes the branch).
Red (diagnostic, node 26.15.1 from a scratch npm install): `restoreClearsToolGrants` + `rtbRestoreInstall.svelte` = 47 failed. Green: all 7 restoreClears files + rtbRestoreInstall = 8 files, 126 tests passed with no flag.

## #2761
Cause: the test 'a container that cannot be copied as plain data' used a cyclic container. Through the `$state` root every read of the back-reference is a new proxy, so `toPlainJson`'s identity cycle check never matches and the refusal only comes after a stack overflow: 25-34 s alone, so it exceeds 20 s under shard load. Fix: the uncopyable value is a bigint (codec refuses it instantly); the assertions are unchanged. Test went from 30 s to 26 ms. Production cost filed as #2825 (also records the unverified StudioLoreForm sighting; flake-list.json untouched).

## Files
vitest.setup.ts, src/ts/studio/edit/tests/presetOpenrouter.svelte.test.ts, this file.
