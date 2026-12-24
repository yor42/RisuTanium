### MC-16210 — Slow-plugin notice (#2886), 2026-12-24: the notice is opt-in

Kind: product ruling

- Tag: maintainer decision (statement in lane A's session, 2026-12-24). Date: 2026-12-24. Sweep ref: none.
- Source: "plugin timeout alert keep pops up for every small stutter, causing UX issue. I think it should be opt in."
- Decided: the slow-plugin notice is off by default, for existing installs too, and plugin settings has a switch for it.
- Notes, not the maintainer's words: this amends MC-9530 (the toast is no longer unconditional) and MC-9893 (chat-awaited hooks have the warning to rely on only when it is switched on).
- Related: `MC-9530`, `MC-9562`, `MC-9892`, `MC-9893`, `MC-12420`.

### MC-16211 — Slow-plugin notice (#2886), 2026-12-24: the switch is left out of a .bin silently

Kind: product ruling

- Tag: maintainer decision (AskUserQuestion in the #2886 ticket session: "Leave out silently (Recommended)", with the option text naming the .rtb rules). Date: 2026-12-24. Sweep ref: none.
- Decided: the `.bin` export leaves the switch out with no line in the export warning, so an import of a `.bin` ends with it off. A full `.rtb` and sync keep it; a settings-only `.rtb` does not. An exception to MC-774 item 2 for this key.
- Notes, not the maintainer's words: the field is `Database.pluginSlowNotice`, optional; only `true` means on, no default is written and nothing is migrated.
- Related: `MC-774`, `MC-175`, `MC-223`, `MC-350`.

### MC-16212 — Slow-plugin notice (#2886), 2026-12-24: nothing is shown while the switch is off

Kind: product ruling

- Tag: maintainer decision (AskUserQuestion in the #2886 ticket session: "Nothing (Recommended)"). Date: 2026-12-24. Sweep ref: none.
- Decided: while the switch is off there is no quieter sign that a plugin is slow, and no pings are sent. A mark on the plugin row was not chosen.
- Related: `MC-16210`, `MC-9530`.

### MC-16213 — Slow-plugin notice (#2886), 2026-12-24: the Stop action is left to a follow-up

Kind: scope cut

- Tag: lane A staging instruction for this ticket (not a maintainer decision). Date: 2026-12-24. Sweep ref: none.
- Deferred: the "Stop for this session" action of MC-9892 is not built in #2886. Follow-up issue #2891. Not a ruling against building it.
- Related: `MC-9892`, `MC-9893`, `MC-16210`.
