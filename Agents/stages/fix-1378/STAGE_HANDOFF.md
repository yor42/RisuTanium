# #1378 stage handoff

Single-stage ticket (Tier 1). Branch `claude/fix-1378`; the PR closes #1378.

## What changed

- `src/ts/plugins/apiV3/pluginPermissionCache.ts`: a session decision can carry `expiresAt`; `get` drops and ignores an entry past it. `PLUGIN_PERMISSION_RECONFIRM_MS` (3 days) names the interval.
- `src/ts/plugins/apiV3/v3.svelte.ts`: a session grant of a 'periodically' permission (db, dbWrite, replacer, provider, inlay) expires at the stored grant time plus 3 days, on both the stored-grant and the fresh-grant path. The fresh grant writes the same instant to `_lastGrantTime`. Denials and non-periodic grants still never expire in the session. Storage keys and value shapes are unchanged.
- `src/ts/storage/database.svelte.ts`: `normalizeLoadoutApplyOptions` fills each missing or non-boolean apply option with its default (on), so a hand-edited partial object no longer hides toggles.
- `Agents/Carry-Forward.md`: the upstream-batch (MC-101) item records all three items as resolved (the `hasher` one earlier by #443).

## Decisions

No new maintainer decisions; the 3-day interval and its boundary (`now - lastGrantTime > 3 days` re-asks) are unchanged. No MC entries.

## Tests and gates

- New: unit expiry tests in `pluginPermissionCache.test.ts`; v3 path tests E1-E6 in `v3DbWritePermission.svelte.test.ts`; `src/ts/storage/tests/loadoutApplyOptionsLoad.test.ts`. The regression reproducers fail on base 19e327c62 (11 failed, 45 passed) and pass with the change; 7 of 7 implementer mutants and 9 of 11 reviewer mutants killed (the 2 survivors are equivalent at the user-visible level).
- Source-scan set (174 readFileSync-scanning files, localeParity, areaParts, StudioPresetAdvancedForm.provider, fieldRegistry, apiV3, LoadoutModal): 218 files, 6801 passed, 3 skipped. svelte-check: 0 errors.
- Gate 2 (opus-reviewer, security-boundary): [EDITORIAL], no substantive finding. F3 (E5 title) and F4 (final newlines) were fixed in this PR; F1 and F2 are known limitations below.

## Known limitations

- Replacer-type registrations (`addRisuReplacer`, `addRisuChatListener`, `registerBodyIntercepter`) check 'replacer' once at registration, so a function registered while the grant was valid keeps running past 3 days until the plugin unloads or the page reloads. This is the same as upstream; withdrawing a running replacer would be a product choice.
- `loadoutApplyOptions` keeps only the four known keys; a future upstream key would need a fork sync (upstream today has the same four keys and defaults).

## Device rows owed

None: pure logic, identical on desktop and Android.
