# Stage handoff: #2510 / #2511 (file-tools follow-ups, session filetools-fu)

- **#2510 not built.** No production caller passes assistant grants into a run; needs grants-file v2 plus migration; blocked on access-manager D1-4 and auto-create (#2150). Issue stays open with a comment; MC-14600 (scope cut). Lane A agreed.
- **#2511 built** (branch claude/filetools-fu). Plan Agents/stages/2511/PLAN.md (+ Gate 1 amendments; Gate 1 [REJECT] on Firefox XDG path resolved by shape `.config/mozilla`), report IMPL.md, Gate 2 opus-reviewer [APPROVE] (GATE2.md). Rulings MC-14601 (straddle roots refused), MC-14602 (extras deferred; lane A to file follow-up).
- **Evidence:** cargo folder_fs 339, saf 126, vitest folderFloor 174 passed; svelte-check 0 errors; mutants N1-N16 killed, reviewer re-ran 8.
- **Leftovers:** PC rows W1-W7 owed (8.3, case, junction, subst, 8.3 directory names); Flatpak Firefox spelling `config/mozilla/firefox` uncovered; pick text for straddle roots approximate (keeps folderRefusedFloorDir); deferred extras per MC-14602.
