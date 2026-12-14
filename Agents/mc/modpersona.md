# MC entries from the #1682 stage 3 (persona module sets) ticket session

Block MC-12080..12089. Source: the #1682 stage 3 ticket session, 2026-12-14. Authority: MC-9965, MC-11890, MC-11893, MC-12060, MC-12064. Sizing evidence: scratch `%TEMP%\risu-b715\1682\sizing.md` sections Q1, Q2 and Q8(a).

### MC-12080 — #1682 stage 3: a persona module set adds to the other module sources, 2026-12-14

A persona's module set turns its modules on in addition to the global enabled list, the chat's and character's modules and the persona's embedded module. It replaces nothing; leaving the persona drops only the modules its set added.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-11890.

### MC-12081 — #1682 stage 3: a persona set keeps module ids missing from the module list, 2026-12-14

A persona set keeps every module id it holds, including ids not in `db.modules` (deleted, or not imported yet), so the module comes back on if it returns. Module selection skips them, and the persona editor shows how many modules in the set are not installed. Deleting a module does not remove its id from persona sets.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-12060.

### MC-12082 — #1682 stage 3 format and limits follow module presets, 2026-12-14

Persona module sets persist in a new fork root field in the store2 config root, v1 frozen once merged (a later build reads every earlier `v`; an unreadable value is kept and never overwritten), with no unit type, format bump or requirement token. Refs match modules by id or non-empty namespace, at most 1024 UTF-16 units each and 2000 per persona; no cap on personas beyond the persona list. The `.bin` carries it as an extra root key upstream ignores (no export warning); the full `.rtb` carries it; the settings-only `.rtb` leaves it out, as it leaves out `enabledModules`.

- Tag: maintainer decision (AskUserQuestion; persisted format). Related: MC-12064, MC-11894, MC-350, MC-175.

### MC-12083 — #1682 stage 3: the persona set is edited in the persona editor only, 2026-12-14

The persona editor gets a Modules section: a checklist of installed modules and the not-installed count. The per-chat module menu is unchanged.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-11890.

### MC-12084 — #1682 stage 3: a dead binding and no chat both follow the selected persona, 2026-12-14

A chat bound to a persona that was deleted uses the selected persona's module set, as its prompt already uses the selected persona. With no chat open (Playground, no character selected) the selected persona's set applies too.

- Tag: maintainer decision (AskUserQuestion; product, error behaviour). Related: MC-11890, MC-12080.

### MC-12085 — #1682 stage 3: Duplicate copies the persona's module set, 2026-12-14

Duplicating a persona gives the copy the same module set, as Duplicate already copies the embedded module.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-12083.

### MC-12086 — #1682 stage 3: a set orphaned by an upstream id change is an accepted limitation, 2026-12-14

Upstream RisuAI gives a persona a new id when its image is changed there, so after a `.bin` round trip through upstream with that change the persona's module set stays in the file but no longer applies to it, as its chat bindings and loadouts already break. Accepted as a known limitation; the modules are ticked again for that persona.

- Tag: maintainer decision (AskUserQuestion; compatibility, accepted limitation). Related: MC-12082, MC-175.

### MC-12087 — #1682 stage 3: deleting a persona leaves its module set in the save, inert, 2026-12-14

Deleting a persona does not remove its module set; the entry stays in the save and the `.bin`, turns nothing on, and applies again if Undo restores the persona. No prune on delete and no boot-time sweep in this stage; a later cleanup sweep needs no format change. Amends the stage 3 brief's deleted-persona prune.

- Tag: maintainer decision (AskUserQuestion; scope, persisted data). Related: MC-12081, MC-12085.
