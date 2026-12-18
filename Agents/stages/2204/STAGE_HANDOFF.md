# PT-1 (#2204) stage handoff: pure built-in tools for workspace-free turns

Campaign Hybrid Assistant v2 (#2150). Sizing: `Agents/stages/hybrid-v2/PURETOOLS-SIZING.md`. Rulings: MC-12840..12842 (`Agents/mc/puretools.md`), MC-12880..12882 (`Agents/mc/pt1.md`). One PR, branch `claude/pt1`, base `origin/main` `4f6b56be8`.

## Delivered

- `internal:pure` client (`src/ts/process/mcp/pureclient.ts`) with `current_time`, `calculate` (`pureCalc.ts`, recursive descent, no `eval`), `roll_dice`, `convert_units` (`pureUnits.ts`, fixed table). Pure functions in `pureTools.ts`; every failure returns text starting `Error`, nothing throws (a catch-all guards the client).
- Class rows `free` in `toolCapability.ts`; factory case in `mcp.ts`, not in the Import MCP list.
- `advertisedFor` takes `pure?: boolean`; only the workspace-free branch uses it. Workspace runs unchanged.
- `pureToolsGate.ts`: tools only for OpenAICompatible, Anthropic, GoogleCloud and VertexAIGemini catalog or added models; never for `reverse_proxy` (any `customAPIFormat`), `xcustom:::` or ids that do not resolve (`isResolvedModelId` in `modellist.ts`). Utility and Hybrid call `requestChatDataMain` directly, so the fallback-model loop never sees these tools.
- `runSend`: `useStreaming: tools.length === 0`; `onStep` and `maxConsecutiveErrors` hoisted out of the workspace-only block.
- Device-local switch `risutanium.chatBuiltinTools` (localStorage, default on, not in `UI_PREFS_KEYS`, not in `DBState.db`, `.bin` or `.rtb`): `builtinToolsPref.svelte.ts`, `BuiltinToolsToggle.svelte` in the Utility screen panel. Keys `utility.builtinTools`, `utility.builtinToolsHelp` in en and all 7 locales.
- `dice.ts`: same grammar, new caps (count per term 100, total 500, terms 20, sides 1..1e6, modifier 1e6, notation 200, details 4,000 characters); bad arguments return `Error` text instead of throwing or hanging.

## Gates and evidence (reports in `%TEMP%\pt1`, scratch, not committed)

- Gate 1 (`adversarial-reviewer`): ACCEPT-WITH-CHANGES. F1 exact-message direct tests, applied; F2 product questions answered (MC-12880..12882); F3 arbitrated: keep the dice grammar, caps only (MC-175); F4..F6 applied.
- Red before green: reproducers fail on base `4f6b56be8`; mutants 29 of 30 killed, the survivor is equivalent.
- Gate 2 (`opus-reviewer`): APPROVE, no substantive findings; 426 hostile argument shapes, 11 of 12 contract mutants killed (the survivor is equivalent), 19 targeted files (394 tests) and svelte-check clean.
- Implementer: serial directory run of 637 files green after locales; `pnpm check` 0 errors. Local `node_modules` was one dependabot patch behind origin/main (vite 8.3.5 against 8.3.7, semver); PR CI is the full run.

## Unresolved and next

- Device rows pending (PC first, then a Note 9 on synthetic data): streamed before against non-streamed after; a tool round trip showing a step row; Stop during a tool round; a Custom API local endpoint stays tool-free and streams; Anthropic non-streamed with a large `maxTokens`; Android hidden app during a non-streamed reply (SR S0 interplay).
- `internal:dice` now returns `Error` text for over-cap or invalid notation (list in the PR body) where it used to hang, throw or roll.
- PT-0 records: AS:164 (D2-1 loses advertisement, step display and error cap) and sizing section 8 wording (fallback concern moot on this path; `reverse_proxy` always tool-free) are still to be amended by lane A.
- Not started: PT-R (reminder), PT-P (date line), PT-2, PT-3. D2-1 can now build on a workspace-free tool run.
