# #1798 stage handoff: plain-HTTP boot fix

Date 2026-12-11. Branch `claude/1798`, PR "Closes #1798".

## Completed
- `src/ts/util/randomUuid.ts` shared helper; call sites in `utilityConversation.svelte.ts`, `workspace/workspaceModel.svelte.ts`, `storage/storageTabLocks.ts` use it. Grep of `src` (non-test) found no other bare `crypto.randomUUID()`.
- `src/ts/util/randomUuid.test.ts`: helper with and without `randomUUID`, plus a source guard (red on base: 3 offenders; green after).

## Unresolved / owed
- Note 9 Chrome plain-HTTP row (MC-10406, MC-10641): sealed export + restore, read `aead worker=`. Owed after merge.
- Do not touch the #1634 worker/aead files.
