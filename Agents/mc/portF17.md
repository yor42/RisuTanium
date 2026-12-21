### MC-14461 — The plugin embedding API validates its input before any permission prompt, 2026-12-21

Kind: product ruling

- Tag: plugins, permissions. Question: when a plugin passes malformed input to `similaritySearchScored`, `createEmbeddingIndex().addText` or the index search, does the call throw before the permission prompt, or ask first and throw only after a grant (upstream order)?
- Ruling (maintainer, "Validate first"): validate first, as `patchDatabase` does (MC-14350). A malformed call throws even when the grant would be denied; this differs from upstream, where a denied call never throws.
- Applies at: `src/ts/plugins/apiV3/pluginEmbedding.ts`; documented in `risuai.d.ts` and `plugins.md`.

### MC-14462 — pluginV2 is read-only for patchDatabase, and the setters refuse a pluginV2 the codec would refuse, 2026-12-21

Kind: product ruling

- Tag: plugins, persisted data. Question: a plugin holding db and dbWrite could set `pluginV2` (retired V2.1 plugin data, read by nothing in the fork) to a non-list through a setter or `patchDatabase`, after which the store2 encoder throws on every save. May `patchDatabase` write `pluginV2` at all?
- Ruling (maintainer, "Read-only for patches"): `replace` on `pluginV2` is refused at any depth (`test` stays allowed), and `setDatabase`/`setDatabaseLite` refuse a `pluginV2` the codec refuses (not a list, or an entry that is not a plain object); absent, null and a valid list pass, whatever other keys the write carries. Considered and not chosen: allowing deeper field patches by path depth.
- Applies at: `patchStaticReadOnlyPaths` in `v3.svelte.ts`, `characterWriteCheck.ts`.

### MC-14463 — The plugin vector-cache cap is not built in this ticket, 2026-12-21

Kind: scope cut

- Tag: plugins, storage. Question: plugin texts embedded through the new API grow the shared vector cache (`HYPA_VECTOR_STORE`) with no cap, and `.rtb` backups carry it (as upstream and Lua `similarity`). Cap it in this ticket?
- Ruling (maintainer, "Not in this ticket, build later"): ship uncapped like upstream. Deferred part: a cap with an eviction design, follow-up issue #2539.
- Applies at: the plugin embedding API in `pluginEmbedding.ts`.
