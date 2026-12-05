# #1268 (T5) STAGE_S1_HANDOFF: record, reader, defHash, req token, enabledMcp

## Completed
- PR from `claude/1268-s1` (`Refs #1268`), stage S1 of Agents/stages/1268/PLAN.md rev 4.
- New `src/ts/process/mcp/library/`: `mcpServerRecord.ts` (record types, never-throwing reader, CODE_ENV_NAMES and prefixes, limits, `admitServerUrl`), `mcpServerHash.ts` (defHash), `mcpStarters.ts` (DeepWiki; filesystem starter version `null` until S5), `mcpServerModel.svelte.ts` (add, write with the `rev` matrix, remove, workspacesReferencing, copyStarter).
- Config-root field `utilityMcpServers` with req token `mcp-servers` (raised while non-empty, never lowered); `.bin` export deletes it and names it in the leave-out sheet and per-kind confirm; `.bin` import (whole and stream) keeps the page's field and drops the file's; settings-only `.rtb` and share export exclude it; secretFields lists `[].secrets[].key` and `[].secrets[].keyWrapped`; full `.rtb` carries it unchanged.
- Workspace: `enabledMcp?: McpRef[]` in the config; `classifyConfig` treats a malformed `enabledMcp` as unreadable (deny-all); `enabled.mcp` in the view; mutators `enableMcpServer`, `removeMcpServer`, `acceptMcpChange`; `resolveMcpRefs` (ok, changed, missing, unreadable, shadowed).
- en.ts: `settingsShellDataLeaveOutMcpServers`, `settingsShellDataKindMcpServers`, `backupMcpServersConfirm`, and `settingsShellDataLeaveOutWorkspacesConfigured` now names MCP servers; 7 locales by the translator. The Korean text was written by the session; the maintainer reviews it.

## Architectural decisions (stage-level, inside PLAN rev 4)
- Every persistence hook mirrors the skill-library (`utilityLibrary`) site one for one.
- An edit builds `{...storedRaw, ...change, rev, updatedAt}`, so unknown top-level keys, `starter`, `createdAt` and `oauth` survive; a URL edit then drops `oauth` and the OAuth slots, and an edit can never reuse an OAuth slot's value in a user slot.
- `removeServerRecord` deletes one entry by identity after the confirm, readable or not (precedent `deleteLibraryEntry`); every other writer refuses unreadable or duplicate-id entries (raw id over every entry), non-array containers, restoring and read-only. Other-kind fields in an edit are refused (`other-kind`); a record holding the other kind's branch is unreadable.
- A secret value is written only on the committed record (S2a replaces this with `setConnectionKey` over `mcpSlotCarriers`).
- `admitServerUrl` re-implements the loopback rule; `mcp.ts` is untouched; a parity test pins it to `admitMcpImportUrl`.
- `stdio.env` is a list of `[name, value]` tuples (no prototype-key hazard); S3s converts it.
- Stage amendment requests SR1-SR7 were accepted at the stage Gate 1 (3 keys plus 1 edit; secretFields look-alike notCredential entries; admitServerUrl reuse; T7/T9 classes; duplicate header names unreadable; env tuples; run-time resolve states deferred to S3h).

## Test results
- Repo-wide source-scan files (180 files, readFileSync scanners, areaParts, StudioPresetAdvancedForm provider, localeParity, fieldRegistry): 6049 passed, 3 skipped. svelte-check: 0 errors.
- Reproducers demonstrated on 8e054d529: T3, T3b, T4, T5, T7, T8, T9, T49 fail on the intended defect (29 assertion failures) and pass after. T6's membership assertion is a compatibility guard in this implementation: the field is also excluded through its credential entries.
- Mutants (scratch): 45 of 46 killed; M74b is equivalent (the reader rebuilds slot objects), its variant M74c is killed. The three Gate 2 remediation rows fail on the round-1 code.

## Gate record
- Stage Gate 1: round 1 [REJECT] (writer refusals untested, edit rule and remove rule unstated); round 2 [EDITORIAL] (N1-N3 folded into the implementation).
- Gate 2: round 1 [REJECT] (F1 URL edit could keep an OAuth slot's secret under a reused slot name; F2 a slot write could land in another, unreadable record); both fixed with rows; round 2 [APPROVE].

## Unresolved and leftovers
- Known limitation: a name-only `user-edit` re-validates the whole stored definition, so S5's editor should send name-only changes as `rename`.
- T51 holds: no app code calls the record writers or the workspace MCP mutators until S5 (OAuth fields until S2b). Record v1 stays provisional until S5 merges.
- Device row D1 owed (update in place over a main build with workspaces and a skill library); no device work in this session.
- No new maintainer decisions in this stage, so no MC entries.

## Next stage
S2a (KeyCarrier host union, keyAccess widening, `mcpSlotCarriers`, notifier, `.rtb` carrier union, restore and boot wrap), its own session, worktree and PR, started only after the maintainer is asked. Read PLAN.md section c, this file and the repository; earlier transcripts are not needed.
