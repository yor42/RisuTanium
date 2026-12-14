# MC entries from the #2056 (plugin update keeps foreign entry keys) ticket session

Block MC-11950..11959. Source: the #2056 ticket session, 2026-12-14. Authority: MC-9966, MC-175, MC-11897. Plan and gate verdicts: scratch `%TEMP%\risu-b715\2056\` (dispatches p2056-design, p2056-g1, p2056-impl, p2056-g2).

### MC-11950 — #2056 an update keeps every entry key the app does not own, 2026-12-14

Updating an installed plugin (plugin-list write, batch import, duplicate-confirm import, update check, hot reload) keeps every key on the live `db.plugins` entry that is not one of the 12 `RisuPlugin` keys, unchanged and by reference. App-owned keys always come from the new header, except the existing `realArg` same-type carry and `enabled`. A type-level exhaustiveness check makes `pnpm check` fail when `RisuPlugin` gains a key the app-owned list lacks.

- Tag: implementation choice (session; Gate 1 and Gate 2 opus-reviewer). Related: MC-9966, MC-11897.

### MC-11951 — #2056 a plugin-list write still ignores an incoming entry's own foreign keys, 2026-12-14

When a plugin updates another plugin through a plugin-list write, the update's details come only from the new script header, as before; foreign keys on the incoming entry are not taken, and the live entry's are kept. Recorded limitation, out of scope for #2056; a follow-up only if the maintainer wants plugin-written keys accepted through list writes.

- Tag: recorded limitation (session; no product decision). Related: MC-11950.