# #1806 stage handoff: lazy Sidebar panels (audit rank 2, C1 + C6)

- PR: branch `claude/1806`, "Closes #1806". Base 7c524f998. Decisions: MC-10990, MC-10991 (`Agents/mc/1806.md`). Tier 1; in-session plan, one independent Gate 2 review.
- Changed: `src/lib/SideBars/Sidebar.svelte` (QuickSettingsGUI, CharConfig, DevTool, ShellSidebar via `{#await}`), new `src/lib/SideBars/loadSidebarPanel.ts`; tests `loadSidebarPanel.test.ts`, `sidebarEagerGraph.test.ts` (red on base: QuickSettingsGUI reachable from main.ts), shared walker `src/lib/Utility/eagerGraphKit.ts`, `Sidebar.shellSidebar` tests wait for the chunk. No en.ts keys.
- C10 (sortablejs) not done: `SideChatList` stays eager and imports it (MC-10991).
- Results: vitest SideBars, ChatShell, Others, App*: all pass; svelte-check 0 errors. Gate 2: EDITORIAL (APPROVE). The shell chunk is requested at the first sidebar open, not app start (Gate 2 note 1, fixed). No test covers the per-panel close wiring in Sidebar.svelte (note 2, accepted; helper tested).
- Owed device rows (not run; Note 9 via lease only, synthetic data, never the Fold 7):
  1. First chat open in shell mode: sidebar appears after at most one chunk load, no stuck empty panel.
  2. Open Quick Settings, Character and Dev tool panels from the sidebar, first and repeat open.
  3. Chunk withheld: panel falls back (chat list, or sidebar closes for the shell), error alert shows, chat usable.
