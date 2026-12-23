[REJECT]

# Gate 2 round 1 (opus-reviewer): #2645 E6-1, settings cards, persona cards, persona reads

Reviewer: opus-reviewer, fresh instance (workflow-dispatch irise6-g2a-r1). Read-only in the repository; scratch only under `C:/Users/yor42/AppData/Local/Temp/irise6-g2a-scratch/`.

## Summary

- All three changed critical contracts hold on the source and on execution: the settings write allow-list, the single-row module toggle rule and its generic refusal, the persona read limits, I1/I2/I3/I5/I6/I7/I10, outcome-first commit order and the persona mirror path. The Gate 1 r4 editorials E-1 (two-sided oracle) and E-2 (dedup mutant, built-in strength check) are implemented as corrected. I re-ran the oracle and 10 mutants of my own on svelte 5.61.1 with the repository's proxy patch. 8 were killed; the 2 survivors are noted below.
- One SUBSTANTIVE finding (fix-in-this-PR, verification-gap). The settings tool advertises `theme` with `enum: ['', 'waifu', ...]`. `google.ts` passes enums through to Gemini/Vertex function declarations unchanged (`util.ts:simplifySchema`). From memory, Gemini's validator refuses an empty enum value ("enum[0]: cannot be empty"). I did not execute that, and no external probe is allowed. If it is true, every Hybrid app-data run with propose on GoogleCloud or VertexAIGemini fails at the request. The fix is a few lines.
- Several EDITORIAL items: four files lost their final newline, one test title overstates its body, the PR row labels are swapped against the plan, and persona writes have no read-back. There are also non-blocking test gaps for the owned `isLive` and the module before-compare in the load window.
- Diff identity: I could not reproduce the brief's hash prefix `6C498F23D5D9491A`. `git diff df95629ab | sha256sum` on this snapshot gives `ba8b489add3f6233`. The stat matches the brief (40 files, +2778/-49), and `git status --short` lists the brief's 40 paths. The difference is probably the hashing method (shell encoding or CRLF). I reviewed the snapshot with my hash.

## Findings

### F1. SUBSTANTIVE: the advertised `theme` enum contains an empty string, which Gemini function declarations likely refuse

- Classification: verification-gap. Follow-up class: fix-in-this-PR. plan-level: no. The plan fixes the value set but not the schema encoding (PLAN-E6-r4 "E6-1: settings").
- Governing contract: I3/I4 (DESIGN section 2). Propose tools are advertised on Hybrid app-data runs, and attended runs on every `UTILITY_FORMATS` provider (OpenAICompatible, Anthropic, GoogleCloud, VertexAIGemini) keep working. The change must not break the request for a supported format.
- Input or reachable state: any Hybrid app-data run with `propose` on a GoogleCloud or VertexAIGemini model. `hybridIrisTools()` now always includes `SETTINGS_TOOL` (`irisclient.ts:hybridIrisTools`).
- Evidence (traced source):
  - `irisOwnedTools.ts:SETTINGS_TOOL` gives `theme: { type: 'string', enum: [...IRIS_THEME_OPTIONS] }`, and `IRIS_THEME_OPTIONS[0] === ''` (`irisOwnedKind.ts`).
  - `google.ts` (functionDeclarations, around line 379) maps each tool through `simplifySchema(tool.inputSchema)`.
  - `util.ts:simplifySchema` copies `schema.enum` verbatim whenever it is non-empty.
  - No other tool in `src` advertises an empty-string enum (Grep `enum:\s*\[\s*''` gives 0 matches), so nothing has tried this before.
- Expected: the declared tools are accepted by every supported format.
- Predicted outcome, UNCERTAIN (my recollection of Gemini's server-side schema validation, not executed): HTTP 400 "...parameters.properties[theme].enum[0]: cannot be empty". The whole turn then fails, so Iris Hybrid propose is unusable on Gemini/Vertex. OpenAI and Anthropic accept an empty-string enum value under JSON Schema.
- Affected scope: every Gemini/Vertex Hybrid propose run, not only settings suggestions.
- Smallest correction: advertise no empty enum value. Either drop `enum` from `theme` and keep the parse-time check in `scalarAllowed` with the options named in the description, or use a non-empty token (for example `"standard"`) mapped to `''` in `parseSettingsArgs`, with S-T5 updated.
- Closure condition: a unit test asserts that no `hybridIrisTools()` schema (walked recursively) contains an empty-string enum value, and that test fails on the current tree. A recorded observation that Gemini/Vertex accepts the current schema also closes it.

### E1. EDITORIAL: four edited files lost their final newline

`appDataAdmit.ts`, `appDataResolve.ts`, `tests/irisCardApplyLoad.test.ts` and `conversations/tests/irisCardsCompat.test.ts` now end without a newline. The base blobs end with `\n` (checked with `tail -c` against `git show df95629ab:<file>`). Restore the trailing CRLF. `IrisTurnCards.svelte.test.ts` and `irisCardSink.test.ts` already lacked one on base; they are unchanged and are not a finding.

### E2. EDITORIAL: the G-T3 test title overstates its body

The title of `irisCardApplyLoad.test.ts` "E6-T3 ..." is "...an owned Apply loads the owned module only". The body runs `discardHybridCard` and asserts `loads.ownedApply === 0`. Nothing applies and nothing asserts that Apply loads `irisOwnedApply`. Either rename it (for example "...a Discard loads none of them") or add the Apply step and assert `ownedApply === 1`, `moduleListOps === 0` and `personaList === 0` under the mocked `applyOwnedCard`.

### E3. EDITORIAL: PR row labels in `appDataPersona.test.ts` do not match the plan's IDs

- The plan's PR-T1 is the list and PR-T2 is the read. The file labels the read PR-T1 and the list PR-T2.
- The plan's PR-T4 is redaction and PR-T5 is "one resolver". The file puts redaction inside PR-T1 and labels the resolver PR-T4. No PR-T5 label exists.
- Coverage is present: the resolver is shared by import (`irisOwnedTools.ts` and `appDataClient.ts:personaSourceOf` both call `appDataResolve.ts:resolvePersona`), and R4 below shows the mirror rows are guarded.
- Relabel to the plan's IDs so the Gate 2 trace reads straight.

### E4. EDITORIAL: no read-back for persona writes

`irisOwnedApply.ts:readBack` checks scalar and module changes only. `editPersona`'s `false` return (no entry held the id) is ignored. The plan's step (e) is "A read-back mismatch is logged". This cannot happen after (a) passed, because `soleHolderIndex` was checked in the same synchronous block. So this is a wording and logging gap, not a behavior one. Either log on `editPersona(...) === false` or narrow the doc comment to "every scalar and module change".

## Maintainer questions

None.

## Non-blocking improvements

- **N1. The owned `isLive` is untested.** My mutant R2 (`applyOwnedCard` skips `context.isLive()`) survives every owned test file (67/67 pass). Outcome-first plus `decide(expected)` still refuses a replaced item. A run of the conversation that goes live during the loads is the remaining case. Benefit of a test (a load hook that flips `utilityRunLive` and expects `ignored`, values untouched): pins plan step 6 "keeps the `utilityRunLive` refusal and `isLive`". Cost: one test.
- **N2. The module before-compare in the load window is untested.** Mutant R1 (`settingsStale` ignores module `before`) survives (56/56). Outside the window the reader's snapshot refusal already gives `changed`. Inside it, an enable whose module was turned on by hand meanwhile decides `applied` with a no-op write instead of `stale`. Impact is small; one load-hook test kills it.
- **N3. Approval clarity of values (MC-13892).** The card shows raw stored values:
  - temperature `80 -> 90`, where Settings shows `0.80` (`botSettingsParamsData.ts` slider, `fixed: 2`);
  - a disabled temperature as `-1000`;
  - the theme as internal ids (`mobilechat`, `customHTML`) and the standard theme as the "empty" marker.

  The person approves what the card shows, so a display mapping (`/100` with 2 decimals, a "disabled" word, the Display theme labels) would make the tap match Settings. UI-1/UI-2 may own this.
- **N4. Blank module name.** A module row with a blank name reads "Turn on for all chats: " with nothing after it. Falling back to the id (escaped) keeps the card self-describing.
- **N5. g1-r4 non-blocking point, still optional.** It was not adopted: a disable card for a module also enabled through its own namespace entry claims an effect it lacks.

## Accepted limitations checked (no finding)

- **MC-15542 (scope cut, no Undo in E6-1).** There is no Undo or toast UI. I checked `IrisOwnedCard.svelte` and `irisOwnedApply.ts`. This is not a rejection criterion.
- **Plan Risks.** Non-MCP namespace holders are refused; MCP modules are refused both ways; the generic refusal leaks one residual bit. I checked that the implementation matches each as stated (rule at three sites, one constant), and no reopen trigger fired.

## Critical contracts: checks

### 1. Security boundary

- **Write allow-list.** `irisOwnedKind.ts:IRIS_SETTINGS_WRITE_KEYS` is a literal with no `moduleIntergration`. Parse refuses any key outside six argument names (`parseSettingsArgs`).
- **Apply block (a).** `settingsRefused` re-checks path membership and the value per key. `scalarAllowed`'s switch also refuses any non-scalar path, so `openAIKey`, `plugins` and `enabledModules`-as-scalar can never write. The block also checks each module change's id and the toggle rule against live rows, the non-array list, and a duplicate disable.
- **Persona owner.** `personaRefused` requires every change to be `kind:'persona'` with `IRIS_PERSONA_ARGS[arg] === path`, so `icon` and `largePortrait` are unreachable even though `editPersona` supports them.
- **Write dispatch.** `write()` writes scalars only by the checked path, modules only through `setModuleGlobal(id, after)`, and personas only through `editPersona` with the checked path.
- **The proposal Apply uses.** It is always rebuilt from stored args by `readIrisCard` → `rebuildOwned` (parse and snapshot), so a stored item cannot widen it. S-T2 covers this, and R6 is killed.
- **Toggle rule.**
  - `moduleToggleRows` uses the real `matchesModuleRef`, accepts any non-null object row, and has no id-type filter and no dedup. `moduleToggleAllowed` requires exactly one matching row, `row.id === id` and `!row.mcp`.
  - `moduleRefusal` (listable OR toggle rule) returns the one `MODULE_TOGGLE_REFUSED` text and is called at propose (`parseSettingsArgs`), at read (via `rebuildOwned`, refusal → `unusable` with no cause) and in the block (`settingsRefused`).
  - Rule-4 texts (`already on/off`, `listed more than once`) run only after the rule passes, so they reveal no row or MCP state.
- **No refusal channel by cause.** S-T8f pins byte-identity. The coder's M18 is killed.
- **Persona reads.**
  - `personaFactsAt` reads only name, description and note: the mirror for the selected index, otherwise the entry with `note ?? ''`. Duplicate or blank ids are unlisted (`listablePersonas`).
  - Read text goes through `partText` → `source.redact`; list names and ids go through `buildRedactor(DBState.db, null)` (`appDataClient.ts:list`).
  - No icon, `largePortrait`, `embeddedModule` or `risutaniumPersonaModules` is read.
  - The kind sits behind the existing client registration. There is no new tool and no capability row.
- **I2.** Both tools are `free` rows in `toolCapability.ts`; none is `data-write`.
- **I3.** The tools are only in `HYBRID_TOOL_NAMES`/`hybridIrisTools()`. `callOnAppData` admits them only on app-data runs, and `callOwnedTool` refuses without a sink with `storeOwned`. S-T7 and `advertisedForAppData.test.ts` pass.
- **I10.** `IrisOwnedCard.svelte` renders through Svelte text with `escapeForApproval`. There is no `{@html}`; G-T4 uses jsdom.
- **MC-14640.** No provider refusal is added. F1 is the opposite risk: a provider that cannot take the schema.

### 2. Persisted read, write and GC

- `irisCards.ts` adds two tools and the `settings`/`persona` targets. `readTarget` is per tool, `copyTarget` builds each kind from its own members, and there is no `v` change and no root key.
- An older build reads the new tools as `unknown`: base `readShape` refuses a tool outside its `IRIS_CARD_TOOLS` (verified with `git show df95629ab:...irisCards.ts`). G-C1 carries an unknown item byte-identical through the store2 round trip.
- The `.bin` effect is plain upstream fields only (`temperature`, `maxResponse`, `theme`, `lineHeight`, `enabledModules`, persona entry and mirror). S-C1 and P-C1 are compatibility guards using the legacy block codec, deviation 3, acceptable.

### 3. Dirty dependencies

- Scalars are assigned on the `DBState.db` proxy, the same as the Display `ThemeCards.svelte` assignment.
- Modules go through the same `moduleListOps.ts:setModuleGlobal` that `ModuleSettings.svelte` and `StudioModuleList.svelte` use.
- Personas go through the same `personaList.ts:editPersona` that `PersonasShellPage.svelte` and `PersonaBuilder.svelte` use. It runs `adoptMirror` first, then writes entry and mirror. P-T2 runs `saveUserPersona()` afterwards and both stay new.
- The patched proxy's write hook (`dbWriteHook.ts:onWrite` → `{kind:'setting', key}`) marks these as it does for hand edits.
- This is reasoning from writer identity. The tests use a plain mocked `DBState`, so the hook itself is not executed here.
- **Order.** `applyOwnedCard` runs `await load` → `isLive` → (a) `refusedNow` → (b) `staleNow` → `decide('applied')` → `write` → `readBack`, all synchronous after the load. A refused `decide` writes nothing (S-T10/P-T5; the coder's M20 is killed).

## Deviations in the coder report

| # | Deviation | Verdict |
|---|---|---|
| 1 | Refusal constant without "Error: " | Acceptable |
| 2 | `unusable` at entry settles; a block refusal leaves the card pending | Acceptable, matches the plan's "nothing decided" |
| 3 | Legacy block codec for `.bin` | Acceptable as a C guard |
| 4 | `openable` always true; unnamed persona fallback | Acceptable |
| 5 | Extra key `hybridPartsModules` | Acceptable; used in `irisCardNote.ts:ownedLabels` |
| 6 | Unedited allowed test files | Acceptable; rows are covered elsewhere |
| 7 | `x.ok === false` | Acceptable |

## Copy and locales (ui-copy review questions)

- **New en keys.** "Settings", "Change settings", "Turn on/off for all chats: {name}", "Low Level Access is on for {name}", "Change persona {name}", "Modules ({count})".
  - Short, sentence case, straight quotes, American English, no reassurance (ui-copy rules 3, 5, 6).
  - "Low Level Access" matches the existing `language.lowLevelAccess` label.
  - MC-15543's wording "for this module" is rendered with the module name, which is more specific and still true.
- **`assistantReadsAppDataHelp`.** The reworded help adds "and personas" and "your settings or a persona". This is accurate to MC-15541 and the new tools, and adds no caveat.
- **Locale checks.** All 7 locales carry the 7 new keys plus the rewording, `{name}`/`{count}` are kept, and the files are CRLF throughout (crlf count equals line count in every `src/lang/*.ts`; +7 lines each against base). `localeParity` passes (run below).
- **Comments.** No repository line numbers appear in added comments (Grep on the diff for `file.ts:NN` and `line NN`: 0 matches).
- **Plan's untouched list.** `moduleRefs.ts`, `moduleRefList.ts`, `modules.ts`, `UtilityScreen.svelte`, `settingsFields.ts`, `studioScreen.svelte.ts` and the import/backup writers are absent from the diff.

## Rebuttals from the previous round

None. This is Gate 2 round 1.

## Evidence

Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/irise6`, base `df95629ab`, uncommitted tree (40 paths, `git diff df95629ab` sha256 prefix `ba8b489add3f6233`). Own `node_modules` (not a junction), svelte 5.61.1, vitest 4.1.12, the repository's `vitest.config.ts` with the proxy patch. Windows 11, Node via `node node_modules/vitest/vitest.mjs`.

1. **Targeted run in the worktree (execution).** `NODE_OPTIONS=--max-old-space-size=8192 node node_modules/vitest/vitest.mjs run` on the 12 files below.
   - Files: irisModuleToggleOracle, irisOwnedSettings, irisOwnedPersona, appDataPersona, IrisOwnedCard, irisCardSink, irisCardApplyLoad, toolCapability, irisCardsCompat, IrisTurnCards, advertisedForAppData, localeParity.
   - Result: exit 0, **12 files, 182/182 passed**.
   - Output: `irise6-g2a-scratch/targeted.txt`.
2. **`pnpm check` equivalent (execution).** `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine` in the worktree: exit 0, `COMPLETED 12433 FILES 0 ERRORS 9 WARNINGS`. The warnings are the pre-existing tsconfig overwrite notes. Output: `irise6-g2a-scratch/check.txt`.
3. **Scratch copy for mutants.** `irise6-g2a-scratch/w`: robocopy of `src` and `patches`, plus copies of `vitest.config.ts` (with `cacheDir` moved to scratch), `vitest.setup.ts`, `tsconfig*.json`, `package.json` and `version.json`. `node_modules` is a junction to the worktree's. Baseline: oracle and settings files 41/41 pass (`base-run.txt`).
4. **Reviewer mutants (execution, scratch only, each file restored).** Runner `runmut.mjs`, output `mut-out.txt`:

   | Mutant | Result |
   |---|---|
   | R1 `settingsStale` ignores module `before` | SURVIVES (56/56). N2 |
   | R2 `applyOwnedCard` skips `isLive` | SURVIVES (67/67). N1 |
   | R3 `storeOwned` skips `allowed()` | killed (irisCardSink E6 refusal test) |
   | R4 `personaFactsAt` never reads the mirror | killed (PR read, PR list, P-T2) |
   | R5 own-row mcp check only for `true` or an object with `url` | SURVIVES (41/41). Equivalent for the attach set: `getModuleMcpEntries` attaches only `mcp.url` rows, so an `mcp` object without `url` attaches nothing. Not a finding |
   | R6 apply-block re-check reads the id row only | killed (10: S-T8b and S-T8d, enable and disable) |
   | R7 persona apply re-check skips the sole holder | killed (P-T4 duplicate id) |

5. **Oracle mutants (execution, `runmut2.mjs`, `mut-out2.txt`, `-t S-T8c`).**

   | Mutant | Result |
   |---|---|
   | O1 r3 rule (`matched.length < 1`) | killed by the exhaustive oracle and the witness test |
   | O2 helper deduplicates by id | killed by the exhaustive oracle only; the witness test passes. This confirms g1-r4 E-2: the dedup mutant needs S ≠ [], and the built-in strength test checks exactly that |
   | O3 string-id filter in the helper | killed by all three S-T8c tests |

   The oracle uses the two-sided form (own row filtered from both `moduleListOf([...S, T])` and `moduleListOf(S)`) over the full S range, which is the g1-r4 E-1 correction. Table count assertion: `1 + 60 + 60^2 + 60^3`.
6. **Source and reasoning checks (not executed).**
   - Three changed contracts above.
   - Base `readShape` behavior from `git show df95629ab:src/ts/process/utility/conversations/irisCards.ts`.
   - Writer identity for dirty tracking (`editPersona` and `setModuleGlobal` callers).
   - `google.ts`/`util.ts:simplifySchema` enum pass-through (F1).
   - Final newlines via `tail -c 1` against base blobs (E1).
7. **Coder report and orchestrator evidence.** The coder's runs used svelte 5.57.3 without the patch. My run (item 1) supersedes them for the files listed. I did not re-run the orchestrator's full five-folder run (PR CI is the full run, MC-2014).

## Artifacts (outside the repository)

- `C:/Users/yor42/AppData/Local/Temp/irise6/g2a-r1.md` (this file)
- `C:/Users/yor42/AppData/Local/Temp/irise6-g2a-scratch/`:
  - outputs: `full.diff`, `targeted.txt`, `check.txt`, `base-run.txt`, `mut-out.txt`, `mut-out2.txt`
  - runners: `runmut.mjs`, `runmut2.mjs`
  - copies and cache: `w/` (scratch copy with a `node_modules` junction to the worktree), `vitecache/`
- The worktree was not modified: `git status --short` still lists the same 40 paths. There were no git or index writes.
