# nativerestore4 (#2506, F4) maintainer decisions

Block MC-14580..MC-14589 (assigned by lane A, 2026-12-22). Lane A folds these into Maintainer-Context. Answers are the maintainer's through AskUserQuestion on 2026-12-22. Plan: `Agents/stages/2506/PLAN.md`.

### MC-14580 — The page may hold the raw payload key until the native job takes it, 2026-12-22

Kind: product ruling. For a sealed `.rtb` on an Android content link the page keeps a raw copy of the 32-byte payload key (not the password or master) from unlock until one command hands it to the native job as a base64 argument, as the native export already does. Copies that cannot be zeroed (base64 string, IPC request body) are accepted: the page already holds this key for the whole restore, so the exposure stays in one process. Constraints stay as MC-14292: native memory only, one job slot, zeroized on every end, never logged, never persisted.

### MC-14581 — Native inflate of deflated asset entries: not in this ticket, 2026-12-22

Kind: scope cut. No fork writer has ever written a deflated asset entry, so such files keep restoring through the in-page copy. Deferred part: native method-8 inflate (plan stage S2, tests NR-DEF-*, mutants MD1..MD8, MP3, NP-R2). Follow-up issue #2566. F4 delivers the sealed key handoff only; the page route keeps declining deflated plans.
