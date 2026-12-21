### MC-14350 — patchDatabase asks db then dbWrite and rejects on deny, 2026-12-21

Kind: product ruling

- Tag: plugins, permissions. Question: should plugin `patchDatabase` follow upstream (ask `db` only when a test op is present, resolve `false` on deny) or the fork's setter rule?
- Ruling (maintainer): the fork rule (MC-1077): `db` then `dbWrite` are always asked, and a denial rejects with an Error naming the permission. Malformed operations throw before any prompt.
- Applies at: `patchDatabase` in `src/ts/plugins/apiV3/v3.svelte.ts`. An upstream plugin that checks `=== false` gets a rejection instead.

### MC-14351 — setDatabase and setDatabaseLite drop keys tagged by `__partialKeys`, 2026-12-21

Kind: product ruling

- Tag: plugins, persisted data. Question: what happens when a plugin writes back a filtered `getDatabase` result that carries `__partialKeys`?
- Ruling (maintainer): the tagged keys (and the tag) are dropped with a console warning per key and the remaining keys are written as before. A partial read can therefore never overwrite full data, and the tag never reaches `pluginCustomStorage`.
- Applies at: `setDatabase`/`setDatabaseLite` in the V3 layer. Rejecting the whole write was the alternative and was not chosen.

### MC-14352 — patchDatabase refuses writes the setters' carry rules would have protected, 2026-12-21

Kind: product ruling

- Tag: plugins, persisted data. Question: upstream's `patchDatabase` writes any path under an allowed key; the fork's setters carry chat `alt`, retained assets, placeholders, stub modules, `AssetList` and plugin-storage internals. Allow or refuse the paths that need those carry rules?
- Ruling (maintainer): refuse, with an error naming the setter to use (`setCharacterToIndex`, `setChatToIndex`, `setDatabase`). Refused: whole character/module entries and lists, identity fields (`chaId`, module `id`, chat `id`, message `chatId`), chat and message structure, `lightEntry` markers, writes into archived placeholders, cold chats and stub modules, module `assets`, `risutanium_asset_retained`, and the plugin-storage unit entries. `test` ops stay allowed except where the compared value would contain a chat `alt` or stub internals. Field-level patches (message data, a name, a settings key) work.
- Applies at: `src/ts/plugins/patchGuards.ts`. The invariant: a patch never writes more than `setDatabase` could.

### MC-14353 — patchDatabase values follow upstream (non-plain values are accepted), 2026-12-21

Kind: product ruling

- Tag: plugins, persisted data. Question: refuse replace values that are not plain JSON (Map, Set, Date, typed arrays)?
- Ruling (maintainer): refuse unless the store encoder tolerates them. The encoder was traced and tolerates them (store2 `toPlainJson` turns a Map or Set into `{}` and a Date into its JSON text; the `.bin` export uses msgpackr and keeps them), the same as `setDatabase` today. So the rule relaxed to upstream's: values must survive `JSON.stringify` (cycles and bigint are refused), nothing more.
- Applies at: `databaseFieldAccess.ts`; documented as a fork note in `plugins.md`.

### MC-14354 — Queued-save commits of the upstream getDatabase port are not applicable, 2026-12-21

Kind: scope cut

- Tag: plugins, upstream. The upstream queued-save commits (61c181a3d, c17c38359, 30a53b482) are not ported: the fork marks saves through `markCharacterForSave` with no chat argument (the whole ledger), which patchDatabase calls for every written character. Deferred part: none needed unless a later measurement shows the whole-character encode cost of a one-message patch matters (a precise chat part could then be marked); follow-up only on that evidence.
- Applies at: `patchDatabase` explicit marks.
