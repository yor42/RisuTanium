# #2336 stage handoff: assistant icon and status images (engine, no UI)

- PR: branch `claude/avatars`, `Closes #2336`, `Refs #2150`. Plan: `PLAN.md` here (r2, Gate 1 APPROVE). MC-13640..13642 in `Agents/mc/avatars.md`.
- Decisions: record fields `icon` / `states` (open JSON, lenient reads), resolver `states[name] -> states.default -> icon -> null`, status names idle/thinking/working/waiting-approval/error/done, animated GIF/APNG/WebP stored as original bytes within caps, still sources re-encoded; reachability GC through both roots; `.bin` excludes assistant-only keys; `.rtb` carries them.
- Changed: assistantModel.ts, assistantStore.ts, assistantImages.ts (new), media/imageHeader.ts (new), globalApi.svelte.ts, storage/store2/lists/assetList.ts, drive/binAssetSelection.ts, plus tests.
- Tests: targeted run of media, assistants, store2, drive, assistantsDirty, mcp/folder: 780 files, 18240 passed. svelte-check run separately (see PR).
- Unresolved / for the UI ticket: how many animated images animate at once; copy for `animated-too-large`; no UI or locale keys were added.
- Next stage: separate Opus frontend-design session, started only after the maintainer is asked.
