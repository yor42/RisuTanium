# STAGE_S4_HANDOFF #1265 (T2), 2026-12-05

Delivered: S4 of PLAN.md (tool approval log `consent/tool-audit.json`, gate entries, `auditRequired` awaited cover, expired entries, allowance and revoke entries, restore entries, `redactedStepSummary` for T3 persisted steps (X7), `auditSpawnDecision` for T5, Settings "Tool approvals" list, bypass inventory guard). PR from `claude/1265-s4`, `Refs #1265` (the issue closes with the last stage). Entries: `Agents/mc/1265-s4.md` (MC-7920..7924; 7925..7929 unused).

## Changed
- New `src/ts/process/mcp/toolAudit.ts`: whitelist entry builder with clip order and the 512 B cap, `auditServer`, store with `loaded`/`unwritable` modes (unreadable or newer bytes kept, at load and on every re-read), serialized chain, read + merge this page's pending entries + version-checked write with up to 3 retries on `StoreVersionConflictError` (unconditional where the store has no conditional writes, as on the Tauri files store), ring 1000 / 90 days, debounced ordinary entries, awaited entries with the run signal, one notice per launch, `listAudit`, `clearAudit` (fresh read, refuses an unreadable/newer file), `auditClearAllowed`, `auditRestore`, `auditSpawnDecision` (unwired).
- New leaf `src/ts/process/mcp/toolPathArgs.ts`: the one per-tool path-arg table shared by the gate's deny paths, the audit target and the step summary.
- `toolAuthorize.ts`: an audit descriptor on every policy decision appended after the decision (try/catch, never changes content/outcome/via); `auditRequired` covers await their entry, re-check `stopped()`, and on failure skip every later no-dialog cover and ask with `why: audit-unwritable`; the grant lookup is `lookupToolGrant` (`active|stale|none`) with `expired` once per launch per key.
- `toolGrants.ts`: `lookupToolGrant` (`hasToolGrant` wraps it); revoke, revoke-all and workspace removal log `revoked` (lazy import of the audit). `toolAllowance.svelte.ts`: `endAllowance` logs one `revoked` per live key (lazy import).
- `risuaccess/writePlan.ts`: the ok plan carries `target: {kind, id}`; the audit never reads `binding.target` or `argsJson`.
- `request/toolLoop.ts`: `redactedStepSummary`, `ToolStep.redacted`, `reportToolStep` trailing `url`; `mcp.ts` passes it. `conversationStore.ts` `storedStep` stores `redacted` (interim X7 rule gone; record shape unchanged). `utilityConversation.svelte.ts`: `flushAudit` in the run `finally`.
- `rtbRestoreInstall.ts`, `rtbBootRestore.ts`: `auditRestore` dep; `restore` after landing (and unconfirmed / boot reclassify / gatePassed catch), `restore-stopped` after a successful grants clear, written after the hold release.
- New `src/lib/Setting/Pages/Advanced/ToolApprovalLog.svelte` under WorkspaceToolGrants in AdvancedSettings.
- `en.ts` + 7 locales: `alerts.toolAuditUnwritable` and the `utility.toolAudit` block (Korean provisional, in the PR body).

## Not changed on purpose
The inert approval slot (S5; `src: slot`/`dec: auto` exist only as values), the T5 wiring of `auditSpawnDecision` (follow-up after T5, PLAN A10), the folder-consent store (S2c/T6).

## S3 leftovers dispositioned
- Deny-path filtering of list_files/search_files results and the `denyAllPaths` unprefixed-search edge (MC-7472): not in PLAN S4; stays a later T2/T4 item (unchanged).
- `ToolLoopFolder {workspaceId}` vs PLAN `folder{canon}`: record only, S2c/T6.
- Per-page epoch limitation (A8): unchanged known limitation; the audit's own cross-page merge is version-checked (MC-7921).
- T8 must show the allowance chip: carried to T8.

## Known limitations
- The `auditRequired` rule is dormant: no shipped class has a no-dialog cover with that flag.
- The awaited restore entry has no time bound (a hung store write delays the reload; the profile has landed). The grants clear has the same property.
- A boot `reclassify` (also an abandoned install after the approvals clear) is logged as `restore`.
- Settings rows wrap to two or three lines at 360 px (one entry per row).
- On a store without conditional writes (the Tauri files store) two concurrent pages can still overwrite each other's merge.

## Gate record
Gate 1 (stage brief): round 1 fresh opus-reviewer [REJECT] (F1 Clear log/conflict flush overwriting a newer or unreadable file, F2 risuai `binding.target` can be the whole character object; E1-E8), round 2 fresh opus-reviewer [EDITORIAL] (N1-N6, folded in).
Gate 2: fresh opus-reviewer [EDITORIAL], 0 blocking; 19 reviewer mutants killed, 7 survived against verified-correct code, 3 equivalent/invalid. E1 wording, E2 pending cleanup and the E6/R7 real-planner row remediated by the implementer (7 locales updated by the translator); re-check (fresh adversarial-reviewer) [APPROVE], its E1, E2 and R7 mutants killed, svelte-check 0 errors. The rest are the known limitations above.
Process notes (disclosed): the translator's first pass inserted the locale keys with a scratch node script instead of the Edit tool (in scope; reviewers checked the locale diff); write grants were registered per instance because the dispatched agents ran from the main checkout's cwd.

## Device rows owed (not run; S6 rides)
- 360 px: Settings > Advanced "Tool approvals" list readable, filter and Clear log confirm tappable; disabled Clear with its reason when the file is unreadable (synthetic file).
- "Approval log can't be saved" notice shows once per launch when the log cannot be written.
- Hosted Node build, two pages: entries from both pages appear after both flush; a Clear in one page is not undone by the other.

## Next stage
S5 (inert approval slot and contract tests) reads this file; it starts only after the maintainer is asked (MC-3621/3622).
