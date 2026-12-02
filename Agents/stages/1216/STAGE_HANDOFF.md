# #1216 Iris stage I0: stage handoff

Stage I0 of the Iris work (#1208): validation and hardening of the 13 built-in `internal:risuai` write tools (`risu-set-*` / `risu-delete-*`). Branch `claude/1216-i0`, one PR. The parent #1208 stays open; stages I1 (opener and read-only Iris) and I2+ (proposals over Studio history) are separate tickets (findings `Agents/Findings-2026-12-02-iris-side-chat.md` section 6).

## Architectural decisions

- One choke point stays (MC-3337): `callMCPTool` -> `authorizeToolCall` -> `decideToolCall`. For `internal:risuai` write tools the gate now runs a read-only, throw-free planner (`risuaccess/writePlan.ts`, loaded by dynamic import only for `internal:risuai`) before the prompt. Invalid input is refused as an `Error` step with no dialog. Internal tools stay allow-once/deny with no grant (MC-3375, MC-3413).
- Validation rules live in one pure module (`risuaccess/writeRules.ts`), used by the planner and again by the handlers on the live objects. Handlers validate everything, then apply everything.
- Addressing: entries by `name` + optional `index`; creating requires `create: true`; duplicates are refused with their indices; characters match chaId first, then name, and ambiguity is refused with the matches listed. Lorebook `id` is not used as an address (optional upstream; regex and asset entries have none).
- Approval rendering (`risuaccess/writeApproval.ts`): isolated, clipped target parts with name and chaId (or module id); a code-built manifest of every field with size and kind; values behind a fixed gutter; invisible, bidi and default-ignorable characters escaped for display only.
- Fail-closed binding (`risuaccess/approvalBinding.ts`): the gate records the approved plan under the args object; `RisuAccessClient.callTool` takes it centrally for the 13 write tools and compares the args JSON before any await; a write with no record refuses unless it is a Playground call marked in `mcp.ts`. Handlers refuse with "the target changed" if the target, entry or `lowLevelAccess` changed during the prompt.
- `lowLevelAccess` is no longer writable through `set-module-info` (MC-6880). Rulings MC-6880..MC-6884 are in `Agents/mc/1216-i0.md`.
- `sfc32` / `pickHashRand` moved to `src/ts/hashRand.ts` (re-exported from `util.ts`) so the gate does not import `util.ts`'s graph.

## Changed files

App: `src/ts/process/mcp/risuaccess/{writeRules,writePlan,writeApproval,approvalBinding}.ts` (new), `characters.ts`, `modules.ts`, `utils.ts`, `client.ts`; `src/ts/process/mcp/{toolAuthorize,mcp}.ts`; `src/ts/hashRand.ts` (new), `src/ts/util.ts`.
Tests: new `risuaccess/tests/{writeRules,writeApproval,characterWrites,moduleWrites,writeRoundTrip}.test.ts`, `writeAuthoritySupport.ts`, `mcp/tests/{risuaccessApproval,risuaccessCallPath}.test.ts`; updated `characterColdStubs`, `characterSaveMarks`, `modules` (+ snapshot), `modulesStub`, `risuaccessGate`, `serverChatGrants`, `process/tests/{moduleLoaderCallers,requestOriginTools}.svelte.test.ts`.
Untouched: en.ts and locales, Svelte, `alert.ts`, `toolApproval.ts`, every history-core file.

## Test results (before the rebase; re-run after it, see the PR)

- Reproducers: 120 of 138 rows red on base 7c9b9b078 (the rest are compatibility guards).
- Targeted: 35 files, 713 tests pass; svelte-check 0 errors.
- Source-scan set (localeParity, areaParts, StudioPresetAdvancedForm.provider, fieldRegistry, readFileSync scanners, approval dialog): 168 files, 5,897 passed, 3 skipped.
- Mutants (scratch-only, in-memory): plan M1-M41 41/42 killed (M27 diagnostic, not run); survivors from the extra families were covered by added tests and re-run 12/12 killed; Gate 2 reviewers ran their own mutants (all killed after the F1 fix).
- Gates: Gate 1 REJECT, REJECT, then EDITORIAL (round 3, accepted); Gate 2 REJECT (one test-only finding), then APPROVE on the re-check.

## Unresolved and leftovers

- Device row owed (not run; the ticket had no device scope): Note 9 at 360 px, one risuaccess approval with a 5,000-code-point name and a 100 KB Lua block, and one call near the 8M total cap: clipped action, manifest visible before "Show all", scrolling, buttons in view, and the preview cost (known limitation N3).
- Follow-up ticket: localise the risuaccess approval text (about 20 en.ts keys, 7 locales, Korean wording by the maintainer; MC-6882).
- Known limitations: a soft-wrapped value line can look like a line without the gutter (N1; the manifest stays authoritative); multi-MB summaries cost time in the dialog (N3); cold placeholders and module stubs get no entry preview and show `lowLevelAccess` as unknown, not checked; a user edit to an info field or Lua during the prompt is overwritten by the approved value (per-field preconditions are I2).
- Flaky neighbour, not caused by this change: `requestOriginTools.svelte.test.ts` "a request gets the tools of its subject's module set" (2 tests) fails intermittently under heavy parallel vitest load and passes alone.

## Next stage

I1 (opener and read-only Iris) may start independently; it must route Iris through `callMCPTool` with `mcpURL: 'internal:risuai'` and keep the write tools out of its `advertised` set. I2 builds propose-then-apply over Studio history and needs the D5 ruling. Read this file, the findings document and the repository; not earlier transcripts.
