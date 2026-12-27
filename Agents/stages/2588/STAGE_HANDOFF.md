# #2588 handoff after sizing, 2026-12-28

Read this, `SIZING.md` and the rulings MC-17280 to MC-17282. No earlier transcript is needed.

**Done:** sizing, a phone run with a scratch app, the maintainer's answers. No application code, no tests of ours.

**Decided:** build in 3 PRs through the folder picker, off by default with one warning; phones never delete old packs (MC-17280), and the sizing also recommends no removal of old syncs and no sweep; keys go unlocked into the sealed folder; MEGA is tested first.

**Next: #3095 (stage 1).** Designer plan, then Gate 1, before any code. The plan has to settle:

1. How the sink detects a listing it cannot trust: missing size, name without a text form, unreadable folder that looks empty.
2. How create and rename undo a name that Android changed.
3. The type that lets `session.rs`, `slots.rs` and `push.rs` use either sink, with desktop tests unchanged.
4. What `sync_dir` answers on Android, where there is no directory flush: `push.rs` acts on a failure.
5. Where the engine stops a phone from deleting packs, old syncs and leftovers of other devices.

Then #3096 (stage 2) and #3097 (stage 3). A phone must not upload before the key work of stage 2 is done.

**Open for the stage 2 plan:** a key that the phone cannot unlock must not blank a working key on a PC. Writing it empty under MC-3074/3076 does that, unless the pull keeps the PC's key. The plan settles this, asking the maintainer if it is a product choice, before a phone may upload.

**Open:** see "Not checked" in `SIZING.md`.
