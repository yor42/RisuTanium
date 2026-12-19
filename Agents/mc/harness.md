# MC entries from harness (test harness fidelity, #2321)

Block MC-13580..MC-13589 (lane A). Authority: #2321; `Agents/stages/2282/REPORT.md` section 8 candidates 2 and 3 (X2, X3); MC-13570..13573 in `Agents/mc/xcomp.md` (not yet in the tree this branch was cut from).

### MC-13580 — The `selectedCharID` read in the tool-call chain is located; 311 tool-related test files hit it zero times, 2026-12-19

- Tag: **session decision (finding)**. Related: #2321, #2282 X3.

Read site: `callMCPTool` -> `dispatchToClient` (mcp.ts, the `mcpURL` branch) -> `activityUrlsOf` -> `getModuleMcpEntries` -> `getModules` -> `moduleRefIdsOf` -> `getCurrentChat` -> `getCurrentCharacter` -> `get(selectedCharID)` (database.svelte.ts). A `stores.svelte` mock without that export makes `callMCPTool` reject, and it reports an `error` step first. In the #2282 X3 experiment the tool loop turned that rejection into a tool message and the turn still ended `done` (observed there; this branch's test pins only the rejection and the `error` step).

Audit: a temporary probe in `getCurrentCharacter` (not kept) logged the test file of any failed read while the 311 files under `process/mcp`, `process/mcp/folder`, `process/utility`, `iris`, `nativeReply`, `process/request` and `lib/Utility` ran (6561 tests, all passed). No file logged one. The trap is latent: no existing test asserts on a tool step it silently broke. `src/ts/process/utility/tests/hybridSend.svelte.test.ts` mocks the request layer, so it never dispatches a tool.

### MC-13581 — Mock-fidelity guard added: `storesMockFidelity.test.ts`, 2026-12-19

- Tag: **session decision (test)**. Related: #2321, MC-13580.

SF-1 (compatibility guard) runs `calculate` through the real `callMCPTool` with `selectedCharID` on the stores mock and asserts the result and a `ran` step. SF-2 (diagnostic) pins the failure shape without it: a rejection naming the export and an `error` step. No production code changed. A test of a tool step must assert the step outcome, not only the turn state (REPORT R-B4).

### MC-13582 — The module `$effect` errors under real stores: root cause, not fixed, 2026-12-19

- Tag: **session decision (diagnosis)**. Related: #2321, #2282 X2, #1219.

Loading real `stores.svelte` in a vitest worker (happy-dom and jsdom alike; static or dynamic import) raises two unhandled errors that fail the run: `TypeError ... reading 'selId'` from the parser.svelte.ts asset-cache effect, and, when `parser.svelte` or `modules` is the first import, `ReferenceError: Cannot access '__vite_ssr_import_N__'` from the stores.svelte.ts module-rows effect. Cause: `stores.svelte` imports `process/modules`, which reaches `parser.svelte`, which imports `stores.svelte` back. Each module's first effect run is a microtask. The vitest module runner awaits between module bodies, so that microtask runs while the other end of the cycle has not assigned its exports; the shipped bundle evaluates the cycle synchronously and does not. The #1219 guard skips a first-run `ReferenceError` only; the runner's uninitialised member reads `undefined`, a `TypeError`.

Not fixed: widening the production guard to `TypeError`, or guarding both effects, would change shipped code to suit the runner and could hide a real error. Tests that need real stores already avoid it by mocking `parser.svelte` (for example BookmarkList.parts). Breaking the import cycle is a refactor outside #2321.
