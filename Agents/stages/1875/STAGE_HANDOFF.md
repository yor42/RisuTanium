# #1875 / #1876 STAGE_HANDOFF (2026-12-12)

**Completed:** PR `Closes #1875, closes #1876` on `claude/1875`: a legacy chat switch runs no CBS or `editDisplay` pass on the outgoing rows and one per new row; the sidebar switch no longer bumps `ReloadGUIPointer` a second time.

**Decisions:** MC-11160 (one extra old-body parse on module settle accepted), MC-11161, MC-11162 in `Agents/mc/1875.md`.

**Changed files:** `src/lib/ChatScreens/Chat.svelte`, `src/lib/SideBars/SideChatList.svelte`, `src/lib/ChatScreens/Chat.moduleFirstLoad.svelte.test.ts` (R T13 expects 3 parses), new `Chats.chatSwitch.svelte.test.ts` (20) and `SideChatList.switchBump.svelte.test.ts` (6).

**Tests:** 26 new pass; reproducers fail on base on the stated counts; 15 mutants killed (one equivalent to the always-bump variant noted in Gate 2 r3) (including the committed-chat-term mutant), M11 (pointer read before guards) equivalent; 88 files (86 existing, 2 new; 934 tests) pass; svelte-check 0 errors. Gates: Gate 1 EDITORIAL (round 1); Gate 2 round 1 REJECT (key chat term still raw), round 2 REJECT (soft redraw parsed stale text first); fixed by one effect owning the text refresh, pointers and soft revision; round 3 on the fix diff.

**Unresolved:** device rows owed (MC-11162). Third pass on 4-8 shell rows (MC-10881) still unexplained.
