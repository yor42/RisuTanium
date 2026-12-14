# MC entries from the #1682 (#1661 T8, module and plugin management) ticket session

Block MC-11890..11899. Source: the #1682 ticket session, 2026-12-14. Authority: MC-9965, MC-9969.12, [PLAN.md](../stages/1661/PLAN.md) section T8. Sizing evidence: scratch `%TEMP%\risu-b715\1682\sizing.md` (dispatch m1682-size).

### MC-11890 — #1682 persona module sets fall back to the selected persona in unbound chats, 2026-12-14

A persona's module set applies in every chat bound to that persona (`chat.bindedPersona`), and in a chat with no binding it follows the globally selected persona. module-manager applied the set on persona switch, so this keeps its reach.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-9965, MC-9969.18.

### MC-11891 — #1682 module enable presets are a new module-only kind, separate from Loadouts, 2026-12-14

Named module presets save and apply only the enabled module set, in the module list, with a mobile default and a desktop default. Loadouts (modules, persona, preset and global variables) stay unchanged.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-9965.

### MC-11892 — #1682 the device default preset applies at every app start, 2026-12-14

On each launch a phone applies the mobile default preset and a PC applies the desktop default, if one is set. Changes made by hand last until the next launch, as module-manager behaved.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-11891.

### MC-11893 — #1682 ships in four staged PRs, 2026-12-14

Order: (1) plugin reorder and display aliases plus the plugin-manager alias import; (2) module presets with the mobile/desktop default; (3) persona module sets, wired into module selection and the module unload in-use rule; (4) module-manager data import (hidden disabled modules, presets, persona sets, nested asset folders flattened as "Parent / Child"). Each stage has its own design, Gate 1, Gate 2 and PR, `Refs #1682` on all but the last, and `Agents/stages/1682/STAGE_HANDOFF.md` at each boundary.

- Tag: maintainer decision (AskUserQuestion; scope). Related: MC-9965, MC-9969.12, MC-3621.

### MC-11894 — #1682 stage 1 format: plugin display names in `risutaniumPluginMeta`, 2026-12-14

Plugin display names persist in a new fork root field `risutaniumPluginMeta` = `{ v: 1, aliases: [{ name, alias }] }`, keyed by plugin name, at most 50 characters per alias, v1 frozen once merged (a later build reads every earlier `v`; an unreadable value is kept and never overwritten). It lives in the store2 config root with no unit type, format bump or requirement token; the `.bin` carries it as an extra root key upstream ignores (no export warning: nothing is left out); the full `.rtb` carries it; the settings-only `.rtb` leaves it out, as it leaves out plugins. Not stored on the plugin entry, because the update path rebuilds entries.

- Tag: maintainer decision (AskUserQuestion; persisted format). Related: MC-9967, MC-9968, MC-350, MC-175.

### MC-11895 — #1682 stage 1: reordering plugins does not restart them, 2026-12-14

Plugin list order is the `db.plugins` array order, which is the stored order and the start order; it does not decide hook chain order (hooks run in the order their registrations reach the app). A reorder is saved and applies at the next start; running plugins and a reply in progress are not interrupted. Copy promises only list order and start order.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-11893.

### MC-11896 — #1682 stage 1: display names show in lists, prompts keep the plugin's real name, 2026-12-14

The alias replaces the label on the plugin list rows (real name underneath), remove and update messages, update-check results, the Studio plugin list and the legacy Settings list. Permission prompts, the crash-guard boot ask and install, update and plugin-write prompts keep `plugin.name`, because they name what a file or plugin claims to be.

- Tag: maintainer decision (AskUserQuestion; product, security-adjacent). Related: MC-11894.

### MC-11897 — #1682: plugin update dropping extra entry keys goes to a follow-up, 2026-12-14

Updating a plugin rebuilds its entry and drops keys other plugins stored on it (plugin-manager's `alias`, `displayOrder`, `__pmPresets__`, `argDescriptions`), contrary to MC-9966. Not fixed in #1682; filed as #2056.

- Tag: maintainer decision (AskUserQuestion; scope). Related: MC-9966, MC-175.

### MC-11898 — #1682 stage 1 implementation choices, 2026-12-14

Inside the settled rulings: the legacy Settings plugin page gets the label only (no reorder, no offer); the import cuts aliases over 50 characters and counts them, skips an alias equal to the default label, and imports no order (plugin-manager's `displayOrder` mirrors array order and is left in place); reorder uses an Arrange mode with Move up and Move down buttons (no drag), for phone row width and TalkBack; the import marker reuses `risutaniumCharMeta.imports` with a new known source `pluginManager`.

- Tag: implementation choice (orchestrator, inside MC-11893..11897 and MC-9966, MC-9969.7, .11).
