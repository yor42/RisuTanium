### MC-6940 — #1220, 2026-12-02: keep the 8-chat vector cap and its order, and tell the user

Maintainer, 2026-12-02, via lane A: the cap of 8 and the eviction order (oldest head write first, not last use; MC-4391 Q4, MC-4393) stay. The cap is not a setting and size-awareness is not added. The user is told three ways: the Memory panel hybrid text states the limit and no longer says vectors are rebuilt after a restart (they load from the byte store since #843); a notice appears when a chat's saved vectors are dropped to stay under the cap; the `.rtb` export confirm shows the chat count and a size.

### MC-6941 — #1220, 2026-12-02: the drop notice is one toast per persist that evicted

The lightest channel that does not nag: `alertToast` once per persist run that evicted (a count, no chat names, the cap stated), posted from `runPersist` through `vectorEvictNotice.ts`, imported on demand so the persist path loads no UI. A persistent panel line was not added because it needs state across restarts for a rare event; the permanent limit text is in the hybrid description. Derived from MC-6940; no product trade-off asked.

### MC-6942 — #1220, 2026-12-02: the export size is an upper estimate from the heads, read before the export starts

`summarizeSavedVectors` lists the keys and reads each readable folder's head only (never a chunk), and prices each named chunk at its planned full size (`unitsPerChunk(dim) * dim * 4`). Cost: one listing plus one small read per folder, no chunk transfer. It is exact for full chunks and over by at most one partly filled chunk per chat; the confirm says "up to about N MB". Damaged and newer-version folders are not counted. Sized as Tier 1: no persisted format, eviction rule or GC order changes.
