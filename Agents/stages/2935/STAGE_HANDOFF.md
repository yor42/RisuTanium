# #2935: Tab S9 lease pool, stage handoff

**Done.** One PR from `claude/tabpool` (one stage, no later stage in this ticket).

**Decisions**
- The pool is data only: `tabs9` in `.claude/workflow-policy.json`, one member `device:R54WA00L3WH`, ports 6400 to 6409, last in `lockOrder`. The controller, the reset helper and the device guard are unchanged. The policy revision is unchanged, so no session has to adopt anything.
- The Wi-Fi window and the reset helper stay `note9` only. The helper's package census would list the maintainer's apps.
- Because no census is allowed, each tablet lease keeps a record at `%TEMP%\risu-b715\tabs9\<request>.md`. The next holder clears up from that record, never by listing the tablet.
- A lease never permits a tablet run (MC-2776). No maintainer decision was needed, so there is no `Agents/mc` file.

**Changed files.** `.claude/workflow-policy.json`, `.claude/scripts/workflow-lease.test.mjs`, `docs/workflow/live-checks.md`, `docs/workflow/ownership.md`, `.claude/skills/ui-audit/SKILL.md`.

**Tests.** `node --test` on the lease, control, parallel and integration files: 98 of 98. On the old policy TAB-1 to TAB-7 fail; TAB-2 and TAB-3 fail because the unleased registration succeeds. Nine mutants, all killed. CI runs none of these files.

**Open**
- `.claude/agents/device-runner.md` and `device-tester.md` still forbid the Tab S9. #2928 decides that.
- The controller's "Reset still owed" message names the Note 9 helper for the tablet too. The document sends the holder to the record instead.
- A session on an older branch still reads the old rule and takes only `device-tabs9.lock`, which a lease holder does not see. The ask before each tablet run is the only backstop until those branches take main.

**Next (#2928).** After this merge its build and proof run take `lease-acquire --pool tabs9` first. The grant returns the serial in small letters; the guard and adb need `R54WA00L3WH`. Its guard tool creates `device-tabs9.lock` by itself; that is separate from the manual rule removed here. #2928 also has to amend three sentences that say every tablet run is asked, because Git will not report a conflict there: "Pools." in `live-checks.md`, "Pool resources need a lease" in `ownership.md` and the "Tab S9:" bullet of the `ui-audit` skill.
