# #148 stage A ticket-session records (block MC-5860..5869)

### MC-5860 - #148 stage A snapshots are taken synchronously at store-op entry, 2026-11-30

- Tag: design (ticket session #148 stage A, Gate 1 round 1 S1). Date: 2026-11-30. Exact times: UNKNOWN. Related: `CHORE-574`, `MC-5760`.

**What the build does.** `capture` and `trash` clone, blank and serialize every snapshot before any IndexedDB request; the planners receive finished value strings and never read caller objects, so a save pass that mutates the live slot during the transaction cannot change a stored point.

### MC-5861 - #148 snapshot secrets are blanked by the SECRET_FIELDS registry walker, 2026-11-30

- Tag: design (ticket session #148 stage A, Gate 1 round 1 S2). Date: 2026-11-30. Exact times: UNKNOWN. Related: `CHORE-574`, `MC-5760`.

**What the build does.** Snapshots go through `stripShareSecrets(clone, 'botPreset')`, the walker preset share export uses (every `SECRET_FIELDS` botPreset entry without `notCredential`, any class or sub path, blanked to `''`, never created). A `satisfies Record<keyof botPreset, ...>` table fails `pnpm check` on an unclassified field; a test ties its `secret` keys to the registry.

### MC-5862 - #148 the device store refuses writes it cannot read and may remove unreadable values by policy, 2026-11-30

- Tag: design (ticket session #148 stage A, Gate 1 rounds 1-2 E1, E5). Date: 2026-11-30. Exact times: UNKNOWN. Related: `CHORE-574`, `MC-350`.

**What the build does.** A header or index whose `v` is not 1 makes every write answer `unreadable` and write nothing. Unknown index rows, and unknown properties on known rows, are carried through every write that does not remove or replace that row; a trash replaces the preset's marker row fresh. A marker value this build cannot read is never overwritten by a delete (the trash answers `unreadable`). Eviction, expiry and an explicit permanent delete may remove such a value through its version 1 index row; that is removal, not overwrite.

### MC-5863 - #148 an absent device store is silent at launch, 2026-11-30

- Tag: design (ticket session #148 stage A, Gate 1 round 1 E6). Date: 2026-11-30. Exact times: UNKNOWN. Related: `CHORE-574`, `MC-5763`.

**What the build does.** The launch purge is scheduled after first paint from the save loop's start and never throws; when IndexedDB is absent or cannot be opened it does nothing and logs nothing. The person-facing "cannot be recovered" line is stage B1's (device row D4).
