# #2235 stage handoff: Utility/Hybrid on a page that cannot save

Single stage, one PR from `claude/park2235` (base origin/main `8b8335347`). Tier 2 (durability/commit order; tool-dispatch path).

## Scope check (before planning)

- In production Utility/Hybrid runs only in the desktop and Android apps (`utilityAvailable()`), which hold one live page per data folder. The peer-save park and its automatic `.bin` rescue happen only on Node-hosted pages, where Utility is refused. The loss in `Agents/Findings-2026-12-18-always-on-experiment.md` needed that experiment's relaxed gate. In the apps a page can still park as replaced/tree-replaced (a stale page, a native restore or import) or stop saving (too large, unreadable).
- `isSaveLoopParked()` / `isSaveLoopStopped()` already existed; no Utility path read them. The Utility input never registered a local draft, so the park prompt said "Nothing in this tab is unsaved".

## Decisions

MC-13100..13105 in `Agents/mc/park2235.md` (maintainer rulings through AskUserQuestion, 2026-12-18): full fix incl. rescue; Send blocked with a message on a parked page; the Node rescue fixes its false claim only; a stopped page refuses too, with its own message; a live run stops at its next tool call; Compact is refused.

## What changed

- `UtilityScreen.svelte`: the input registers a `composer` local draft while non-empty (effect teardown unregisters); parked/stopped messages for Send, Continue, `/skill`, Compact and `/compact`; the typed text stays.
- `utilityConversation.svelte.ts`: one reader for "this page cannot save" (parked or stopped) checked at run entry, after each pre-send question (delete-oldest, cap) and after the in-run cap question; the run's budget closure and a dispatch gate stop a live run; a run stopped this way ends `failed` with `failureCannotSave` (after the capped block) and keeps its received text.
- `toolLoop.ts` / `mcp.ts`: optional `dispatchGate` on the tool loop, read through fail-closed `dispatchGateOf` right before `dispatchToClient`, so a call that waited for approval does not dispatch. Inert when unset (RP chat, Playground).
- `workspaceStdio.ts`: the same gate after the spawn-consent admission, for calls only.
- `en.ts` + 7 locales: 3 new `utility` keys; `store2Boot.peerNodeReloadDrops` and `peerAutoExportSaved` no longer promise all unsaved changes.

## Gates

- Grilling (MC-778): 4 maintainer questions, answered.
- Gate 1: round 1 `[REJECT]` (F1 approval/in-run cap window, F2 pre-send cap write, F3 end state), all accepted; round 2 `[EDITORIAL]` (N1-N5 applied in implementation).
- Gate 2: round 1 `[REJECT]` (S1 a reproducer red only through a mock gap, S2 the workspace-stdio check untested; test-only, both fixed); round 2 `[APPROVE]`. Dispositions: MC-13106.
- Checks: targeted vitest (utility, mcp, request, Utility screen, peerUi, saveLoopAutoExport, src/lang) green; `pnpm check` exit 0, 0 errors. Installed vite 8.3.5 against the lockfile's 8.3.7 (shared install; CI uses the lockfile).

## Known limitations

- L1: other Utility forms (hooks, scripts, MCP server editor, workspace manager, library) do not register drafts.
- L2: a tool call already handed to its client completes its write; an approval answer and an "Always" grant given after the park are still recorded (device stores outside the save loop).
- L3: a run that started before the park still makes its main request and may store an automatic compaction as a held write; a Compact now already running likewise. Such held writes are lost on Reload.
- N1: a consent a client asks while it starts or signs in (module stdio admission, HTTP OAuth) is not re-gated.
- L4: the `.bin` rescue still leaves out Utility/Hybrid conversations and task presets; the export's own leave-out confirm names them (MC-13102).
- RP chat Send on a parked page is unchanged (out of scope).

## Next

Nothing staged after this PR. Follow-up candidate: L1 drafts for the other Utility forms.
