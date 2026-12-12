# #1874 STAGE_HANDOFF (2026-12-12)

**Completed:** PR `Closes #1874` on `claude/1874`: a warm chat open runs `editDisplay` once per new row and once for the background (was twice).

**Decisions:** MC-10890 (legacy `Chat.svelte` outgoing-window CBS cost accepted; follow-up #1875), MC-10891 (SideChatList caller bumps out of scope; follow-up #1876). Records: MC-10892, MC-10893 in `Agents/mc/1874.md`.

**Changed files:** `src/ts/globalApi.svelte.ts` (`changeChatTo`: bump before `flushSync`), `src/lib/ChatShell/ShellMessageList.svelte` (rows effect also commits `guiPointer`/`rowPointers`, untracked), `src/ts/globalApi.changeChatTo.svelte.test.ts`, new `src/lib/ChatShell/ShellMessageList.chatSwitch.svelte.test.ts`.

**Tests:** the two test files 21/21 on the fix; R2, G2, G3, G6 and G4 (a-c) fail on base (independently re-run at Gate 2); nine mutants killed; `svelte-check` 0 errors. Gates: Gate 1 rejected twice (mechanism, then count wording), EDITORIAL at round 3; Gate 2 EDITORIAL (both wording notes applied before commit).

**Unresolved / next stage:** device row owed (MC-10893). Third pass on 4-8 rows (MC-10881) still unexplained. Follow-ups #1875, #1876.
