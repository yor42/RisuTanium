# #1386 slash command engine — stage handoff after S4 (#1400, 2026-12-06)

The S2, S1 and plan-stage handoffs follow below, unchanged. This section is the current resume point for S3a (#1401) and S5.

## Completed in S4

- PR from branch `claude/slash-s4` (`Closes #1400`), stage base origin/main 19e327c62 (S2 merge), rebased on current main before the push. Tier 2; plan already Gate-1-accepted; the S1/S2 exports matched the plan (A6 re-read on 19e327c62), so no new Gate 1.
- Files: `src/ts/process/commandRegistry.ts`, new `src/ts/process/utility/slashUtility.ts`, `src/ts/process/mcp/workspaceclient.ts` (`readSkillTool` exported, logic unchanged), `src/ts/process/utility/utilityConversation.svelte.ts`, `src/lib/Utility/UtilityScreen.svelte`, `src/ts/process/tests/slashS1.registry.test.ts` (the twenty-built-ins guard filters `upstream` entries and pins them as the first 20), `src/lang/en.ts` plus the 7 locales (translator). New tests: `src/ts/process/utility/tests/slashS4.{parse,registry,skillPin}.test.ts`, `src/lib/Utility/UtilityScreen.slash.svelte.test.ts`. No new `data-part` names (the list reuses `chat-slash-*`; the chip uses `data-testid`), so `areaParts.ts` is unchanged.
- Records: `gates/s4-gate2.md`. No new maintainer decisions, so no MC entries from the S4 block (8160..8169 unused).

## What S4 exports (S3a and S5 build on these)

`src/ts/process/commandRegistry.ts`:
- `type ArgSourceKind = 'trigger' | 'skill'`.
- Argument cut (PLAN S4; S5 slots `{{arg1}}`..`{{arg9}}` reuse it): `cutSlashArgs(raw: string): string[]` splits on spaces, drops empty tokens; a token starting with `"` runs to the next `"`, quotes stripped; an unclosed quote runs to the end. Note for S5: an explicit `""` is dropped, which shifts later positions. `cutFirstSlashArg(raw: string): { token: string, rest: string } | null` gives the first token and the untouched rest.
- `utilityCommand(id, names, descKey, args)` builds a Utility built-in: `{ origin: 'builtin', upstream: false, surfaces: ['utility'], writes: false, triggerAsk: false, quotedNamed: [] }`.
- Entries appended after the 20 upstream ones (order of the 20 unchanged): id `skill` (names `['skill']`, args `[{ name: 'name', source: 'skill' }, { name: 'text', optional: true }]`), id `compact`, id `utility_help` (names `['?']`; the chat `?` keeps id `?`). On surface `'chat'` all three look up as null, so a chat trigger gets unknown (false), I15, R11. S3a appends its chat entries after these; `lookupCommand` order is first match per surface.
- New descKeys `slashDescSkill`, `slashDescCompact`, `slashDescUtilityHelp`.

`src/ts/process/utility/slashUtility.ts` (pure):
- `parseUtilityLine(draft): { kind: 'message' } | { kind: 'skill' | 'compact' | 'help', rawArg: string }` — the Utility surface's command recognizer (whole draft, no `|` split; any other `/x` is `message` and is sent as today).
- `splitSkillArg(rawArg): { name, text } | null`, `matchSkill(candidates, name): RunSkillResolution` (R20: exact via `resolveRunSkill`, exact ignoring case, unique prefix, unique substring; ambiguous lists up to `SKILL_AMBIGUOUS_MAX` = 5), `skillSuggestValues(candidates)` (labels with whitespace come quoted), `utilityHelpText(candidates)`.

`src/ts/process/utility/utilityConversation.svelte.ts`:
- `getUtilityPinnedSkill(): string | null`, `pinUtilitySkill(label): boolean` (false without a workspace), `clearUtilityPin()`. Pin = module state, never persisted. Consumed at run start in `runSend` (after the stale check); cleared by every started run, `setUtilityWorkspace`, `clearOpenConversation` (New, delete) and `openUtilityConversation`. The read goes through `readSkillTool` (live `runSkillCandidates`); a refused read is a failed turn with `skillReadFailed` and no model request. The text joins that run's `instructions` after `skillReadNotice`; a pinned run takes the full size estimate and records no `lastPrompt`.

`src/lib/Utility/UtilityScreen.svelte`: `SlashSuggest` with `surface="utility"` and a `skill` provider (enabled skills only, I14); slash branch at the top of `send` (peek draft, clear on success, keep draft plus `alertToast` on failure, R13); the removable skill chip.

## Test and gate results

- Red on base 19e327c62: 18 failed / 6 passed of the runnable rows, two files fail at load (the parse rows are Gn backed by M4.5, not reproducers); screen file with all S4 source except the screen: 16 failed / 3 passed (guards pass).
- Mutants M4.1–M4.5 killed (implementer); reviewer independently killed clear-point mutants A–D, an M4.1 variant and M4.4; fix mutants killed.
- svelte-check 0 errors (5 pre-existing warnings). Targeted Utility, slash and locale tests green. Source-scan set (273 files) green except two tool-loop files that time out only under full load (pass alone) and `src/styles/tests/packBase.svelte.test.ts`, which cannot load `@tailwindcss/oxide` on this machine (same failure in the main checkout; CI runs it).
- Gate 2 (opus-reviewer, security-boundary): round 1 [REJECT] (F1 size estimate on later turns, fixed), round 2 [EDITORIAL]. Record: `gates/s4-gate2.md`.

## Amendment answers (S4)

- A5: met. A6: met (premises re-read on 19e327c62; none differed). A1–A4: not S4.

## Leftovers

- Known limitations (Gate 2): F4 accepting a skill with the caret mid-draft replaces the text after it; F5 64 KiB skill cap without a cut note; F6 `/compact` and `/?` ignore trailing text, `/?` needs a task preset; R2-1 two saved-size clear mutants survive the PR's tests; R2-2 parse header label nit; R2-3 `skillReadFailed` prints a label with a space unquoted.
- Korean strings for the 16 new keys await the maintainer's review.
- Device row owed: D4 (Note 9, synthetic data): Utility composer `/skill` autocomplete, chip, `/compact`, `/?` toast at 360 dp.

## Next stage (S3a #1401)

1. Base: current origin/main. Read this section, PLAN.md S3a, T3a.*, M3a.*.
2. Append chat entries after the three Utility entries; reuse `cutSlashArgs` for typed arguments; add `ArgSourceKind` members with providers per the S2 extension point.

---# #1386 slash command engine — stage handoff after S2 (#1399, 2026-12-05)

The S1 handoff and the plan-stage handoff follow below, unchanged. This section is the current resume point for S4 (Utility surface) and S3a.

## Completed in S2

- PR from branch `claude/slash-s2` (`Closes #1399`), base origin/main 3323c218f (S1 merge). Tier 2; plan already Gate-1-accepted; the S1 exports matched what the plan assumes (A6 re-read by the coder), so no new Gate 1.
- Files: new `src/ts/process/slashSuggest.ts`, new `src/lib/ChatScreens/SlashSuggest.svelte`, `src/lib/ChatScreens/DefaultChatScreen.svelte`, `src/lib/ChatShell/ShellComposer.svelte`, `src/ts/process/commandRegistry.ts` (`ArgSourceKind`, `ArgSpec.source`, `/trigger`'s arg gets `source: 'trigger'`), `src/lang/en.ts` plus the 7 locales (translator; keys `slashSuggestLabel`, `slashSuggestCount`), and `src/ts/themePack/areaParts.ts` (scope amendment approved by lane A: the six `chat-slash-*` names added to `SHARED_CHAT_PARTS` and `CHAT_PART_NAMES`, required by the T0a-24 guard). New tests: `src/ts/process/tests/slashS2.suggest.test.ts`, `src/lib/ChatScreens/SlashSuggest.svelte.test.ts`, `src/lib/ChatShell/ShellComposer.slash.svelte.test.ts`, `src/lib/ChatScreens/DefaultChatScreen.slash.svelte.test.ts`.
- Records: `gates/s2-gate2.md`. No new maintainer decisions, so no MC entries from the S2 block (8150..8159 unused).

## What S2 exports (build on these, not on the plan text)

`src/ts/process/commandRegistry.ts`:
- `type ArgSourceKind = 'trigger'` and `ArgSpec.source?: ArgSourceKind`. `CommandEnv` (`{ surface }`) and `available` are unchanged; no built-in defines `available` yet.

`src/ts/process/slashSuggest.ts` (pure):
- `SLASH_SUGGEST_LIMIT = 8`
- `type SlashSources = Partial<Record<ArgSourceKind, () => readonly string[]>>`. Extension point: a later stage adds a member to `ArgSourceKind`, sets its command's `ArgSpec.source`, and supplies a provider in `sources`.
- `type SlashSuggestItem = { key; kind: 'command' | 'trigger' | 'value'; label; insert; descKey: CommandDescKey | null; reason: CommandDescKey | null; argSource: ArgSourceKind | null }`
- `type SlashSuggestResult = { items; from; to; stage: 'name' | 'argument'; fullName: boolean }` (`fullName`: the typed token exactly names a listed command; always true in the argument stage).
- `suggest(text, caret, surface: CommandSurface, sources: SlashSources): SlashSuggestResult | null`
- `acceptItem(text, result, item): { text, caret }` (a command gets a separating space; value and trigger items replace the range only).
- `commandEnvFor(surface): CommandEnv`
- `manualTriggerNames(owner, moduleTriggers: () => readonly triggerscript[]): string[]` (type `manual`, name = `comment`, deduplicated; a group owner gives `[]`).
- Utility branch is implemented but not wired: the whole draft is the segment (no `|` split), still opened by a leading `/`.

`src/lib/ChatScreens/SlashSuggest.svelte`:
- Props: `area`, `text`, `locked`, `surface`, `owner`, `origin` (`Origin | null`), `sources?` (extra providers merged over the built-in trigger provider), `listId`, `onaccept(text, caret)`, `open?` (bindable), `activeId?` (bindable). Export: `handleKey(event): boolean` (true = the key was taken; the caller returns).
- It builds the trigger provider itself from `owner` and `origin`; module triggers come from `getModuleTriggers(createRunSubject(origin))`, which reads only resident modules and never loads. The slash engine, modules and chatOrigin are imported lazily on the first focused draft containing `/`.
- S4 wires the Utility composer with `surface="utility"` and its own `sources` (skills). S3a/S3b add personas, presets, models and chats as `ArgSourceKind` members with providers, and `available` reasons on their entries (dimmed rows already render and accept, R24).

Composer wiring: `slash?.handleKey(event)` is the first statement of ShellComposer's `keydown` (before `enter.observeKey`) and of DefaultChatScreen's textarea `onkeydown`. Not taken: IME composition (`isComposing` or 229), locked draft, closed list, Ctrl/Alt/Meta, Shift+Enter, Shift+Tab. Plain Enter accepts only while `!fullName`. Accept writes through the composer's `writeDraft`. Data-parts `chat-slash-list|option|name|desc|reason|count`; rows `min-h-11` (44 px); list above the composer.

## Test and gate results

- Red on base 3323c218f: the two composer test files with `slashSuggest.ts` present give 25 failed / 11 passed (the passing rows are guards and T2.6); the pure and component test files fail on the base by missing file.
- Mutants M2.1–M2.6 each killed, rerun independently in a scratch worktree outside the tree (1 to 6 failing tests each).
- svelte-check: 0 errors (5 pre-existing warnings, none in changed files). Source-scan, locale, theme-pack, composer and slash tests: 439 files, 10,699 tests passed.
- Gate 2 (fresh native Sonnet adversarial-reviewer, per plan): [EDITORIAL], F1 import indent (fixed), F2 first-slash import race (known limitation), F3 no test pins the order against `enter.observeKey` (jsdom cannot produce trusted events; source order correct). Record: `gates/s2-gate2.md`.

## Amendment answers (S2)

- A5: met (records here, this file updated). A6: met (premises re-read on 3323c218f). A1–A4: not S2.

## Leftovers

- F2: before the first lazy import settles, `/he` + Enter takes the existing Enter path (sends as today). Once per page life; nothing lost.
- F3: the order against `enter.observeKey` is pinned by source only. Arrow keys the list takes do not mark a hardware keyboard (intended).
- The chat composers have no Back layer: Back closes the list through blur. Confirm on D2.
- `/trigger` lists nothing in group chats (the command does nothing there). Trigger rows appear after command rows and only for a non-empty query; the 8-row cap can hide them.
- Korean strings `명령어`, `${n}개 일치` await the maintainer's review.
- Device rows owed (synthetic data): D1 PC Tauri both chat composers; D2 Note 9 at 360 dp (list above Gboard, 44 px taps, touch Enter keeps the newline, Korean IME never accepts, Back closes).

## Next stage (S4, Utility surface)

1. Base: origin/main after the S2 merge. Read this section, PLAN.md S4, T4.*, M4.*.
2. Wire `SlashSuggest` into the Utility composer with `surface="utility"`; add `'skill'` to `ArgSourceKind` and a skills provider (enabled skills only, I14).
---
# #1386 slash command engine — stage handoff after S1 (#1398, 2026-12-05)

The plan-stage handoff follows below, unchanged ("after the plan PR"). This section was the resume point for S2 (#1399).

## Completed in S1

- PR from branch `claude/slash-s1` (`Closes #1398, closes #1376`), base origin/main 5e21d099c. Tier 2; plan already Gate-1-accepted; the stage base matched the plan's premises (A6 re-read by the coder), so no new Gate 1.
- Files: `src/ts/process/command.ts`, new `src/ts/process/commandRegistry.ts`, `src/ts/process/triggers.ts` (`source: 'trigger'` only), `src/ts/process/composerActions.svelte.ts` (`source: 'user'`, `/setinput` put-back), `src/lang/en.ts` plus the 7 locales (translator), `src/ts/process/command.help.test.ts`, new tests `src/ts/process/tests/slashS1.{grammar,registry,svelte,source.svelte}.test.ts`.
- Records: `gates/s1-gate2.md` (both Gate 2 rounds). No new maintainer decisions, so no MC entries from the S1 block (8140..8149 unused).

## What S1 exports (build on these, not on the plan text)

`src/ts/process/commandRegistry.ts`:
- `type CommandSurface = 'chat' | 'utility'`
- `type CommandDescKey = keyof typeof languageEnglish`
- `interface ArgSpec { name: string; named?: boolean; optional?: boolean }` (minimal; S2 may extend it)
- `interface CommandEnv { surface: CommandSurface }`
- `interface CommandEntry { id: string; names: readonly string[]; origin: 'builtin' | 'custom'; upstream: boolean; surfaces: readonly CommandSurface[]; writes: boolean; triggerAsk: boolean; askEach?: boolean; quotedNamed: readonly string[]; args: readonly ArgSpec[]; descKey: CommandDescKey; available?: (env: CommandEnv) => CommandDescKey | null }`. Note: `quotedNamed` is the list of keys read as `key="value with spaces"` (plan said boolean; changed at Gate 2 F1 so `/sendas` reads only `name`). `/sendas` has `['name']`; the other 19 have `[]`. New commands list their own keys.
- `const BUILTIN_COMMANDS: readonly CommandEntry[]` — the 20 upstream commands, ids `input, echo, popup, pass, buttons, setinput, speak, send, sendas, comment, cut, del, len, multisend, setvar, addvar, getvar, test_lorebook, trigger, ?`; `upstream: true`, `surfaces: ['chat']`, `triggerAsk: false`; `writes` true for `send, sendas, comment, cut, del, setvar, addvar, multisend, trigger, test_lorebook, setinput`.
- `lookupCommand(entries: readonly CommandEntry[], name: string | undefined, surface: CommandSurface, slashed: boolean): CommandEntry | null` — pure; first entry whose `names` includes `name` exactly (case-sensitive) on that surface; a non-upstream entry only when `slashed` (R29).
- `findCommand(name: string | undefined, surface: CommandSurface, slashed: boolean): CommandEntry | null` — `lookupCommand` over `BUILTIN_COMMANDS`. S5 appends customs after the built-ins (case-insensitive for customs, per plan).

`src/ts/process/command.ts`:
- `type CommandSource = 'user' | 'trigger'`; `commandSourceOf(ctx: { source?: CommandSource }): CommandSource` (absent = `'trigger'`).
- `CommandContext` gains `source?: CommandSource` and `setInput?: (text: string) => void` (the composer's `/setinput` sink; absent on trigger lines, which write the origin chat's draft through `composerDrafts.write`).
- `splitCommandLine(text: string): { text: string, start: number }[]` — base splitter rules; `start` is the untrimmed segment's offset (for S2 ranges).
- `commandParser(command: string, pipe: string)` (now exported) returns `{ commandName, arg, namedArg, rawArg, slashed, entry }`; `rawArg` is everything after the name token, untouched (leading space included); `entry` is `findCommand(commandName, 'chat', slashed)`.
- `processMultiCommand` dispatches on `entry?.id`; `ctx.noteWrite` is called when `entry?.writes`, before any await. `WRITING_COMMANDS` no longer exists.
- Locale keys: `slashDescInput` … `slashDescHelp` (20 one-line descriptions, `descKey` of each built-in); `slashCommandHelp` gained a `/setinput` section and the `name=` and group lines.

## Behaviour delivered (#1376, R7, R19, R20)

- `/setinput <text>` returns the incoming pipe; composer: the last value becomes the draft on every put-back path (handled, refused, cancelled with the busy button); trigger: writes the origin chat's composer draft.
- `/sendas name=X text`: group member X (display name, exact, first in group order) posts with `saying`; otherwise `name: X`. `name="Bob Smith"` keeps the space; any other quoted key parses as upstream.
- Group `/speak`: the member who said the last reply speaks the argument, or that reply's text when empty; no member, nothing.

## Test and gate results

- Red on base 5e21d099c: 71 of 99 new tests failed (registry file absent; reproducers T1.1, T1.2, T1.3, T1.6, T1.7, T1.8 fail through the real paths).
- Mutants M1.1–M1.10 plus extras killed (independent rerun and post-remediation rerun), including G-i (`ctx.setInput` branch), which a late-draft-write row pins (Gate 2 R2-E1).
- Gate 2 (opus-reviewer, contracts: upstream command strings, `noteWrite` before first await): round 1 [REJECT] (F1 quoted keys beyond `name`, F2 cancelled `/setinput` lost the draft; both fixed), round 2 [EDITORIAL] (applied); both contracts held. Record: `gates/s1-gate2.md`.

## Amendment answers (S1)

- A5: met (records in `Agents/stages/slash/`, this file updated). A6: met (coder re-read premises on 5e21d099c; none differed). A1–A4: not S1.

## Leftovers

- F3 known limitation: composer `/setinput a | /trigger t` where `t` runs `/setinput foo` gives draft `afoo` (the nested trigger writes the draft record, the composer's put-back prefixes its own value). Nothing is lost and nothing leaves its chat.
- A trigger `/setinput` while a plain composer send has taken the draft: if that send is put back, the draft becomes taken text + trigger text; if the send lands, the trigger text stays.
- `console.log` in `processMultiCommand` kept (plan leftover).

## Next stage (S2 #1399, autocomplete)

1. Base: origin/main after the S1 merge. Read this section, PLAN.md S2, T2.*, M2.*, and the exports above.
2. Autocomplete reads `BUILTIN_COMMANDS`/`lookupCommand`, `descKey` and `available`, and uses `splitCommandLine` offsets for ranges; `ArgSpec` may be extended there.

---
# #1386 slash command engine — stage handoff after the plan PR (2026-12-05)

## Completed

- Plan PR on branch `claude/slash-plan` (docs only, `Refs #1386`; no closing keyword). Tier 2.
- Files: `PLAN.md` (designer plan v4, the accepted plan), `SIZING.md` (sizing packet; the plan cites it as "SP §n"), `RULINGS.md` (maintainer answers R1..R31), `gates/` (grill list, location survey, Gate 1 rounds 1-3, senior-advisor challenge), and `Agents/mc/slash-plan.md` (MC-8060..MC-8069).
- File names in the plan and gate records that point at `%TEMP%\risu-b715\slash\*.md` map as follows: `sizing-result.md` = `SIZING.md`, `rulings.md` = `RULINGS.md`, `plan-v4.md` = `PLAN.md`, `gate1-result.md` = `gates/gate1.md`, `gate1-r2-result.md` = `gates/gate1-r2.md`, `gate1-r3-result.md` = `gates/gate1-r3.md`, `advisor-result.md` = `gates/advisor.md`, `grill-result.md` = `gates/grill.md`, `locate-result.md` = `gates/locate.md`. Plan drafts v1 to v3 were not kept (the round 2 and round 3 verdicts quote what they changed).

## Gate record

- Sizing: native investigator. Grilling (MC-778): an independent adversarial-reviewer listed G1..G10; the session asked the maintainer in five AskUserQuestion rounds (R1..R31).
- Senior-advisor challenge on plan v2: CHANGES RECOMMENDED (PB1..PB5 plan-blocking, OP1..OP10 optional, Q-A, Q-B, Q-C). The Q items and PB4 went to the maintainer (R26..R29). Plan v3 resolved PB1..PB5; Gate 1 round 2 confirmed this in its advisor disposition check.
- Gate 1 (opus-reviewer; contracts save-format and security-boundary): round 1 [REJECT] (F1..F5), round 2 [REJECT] (N1 SUBSTANTIVE, N2..N7 EDITORIAL), round 3 [EDITORIAL] (E1..E3). The substantive reject streak stopped at two; no three-reject escalation was due. At the second reject the designer wrote a mechanism reconsideration (PLAN.md) and adopted the reviewer's simpler path (one run-shared ask object).
- Gate 2 for this docs-only PR: see the PR body.

## Implementation checklist amendments (MC-329; carried by the orchestrator, not written into PLAN.md)

Each stage brief pastes the items for its stage; the hand-back answers each one as met / not met / amendment requested.

- A1 (S3b, Gate 1 r3 E1): the ask-memo key `source\0line` means the asking command's own resolved segment, not the whole effect line. An `askEach` entry skips check 3. Add a T3b.17 row: a trigger run with `/persona x | /new` twice gives one persona prompt and two `/new` prompts. Add a mutant: check 3 consulted for `askEach`, key = whole effect line.
- A2 (S5, Gate 1 r3 E2): put `recursion` back in the expansion's share list (`line`, `recursion`, `signal`, `source`, `shared`, pipe), so the `/trigger` nesting count is not reset inside an expansion (I1).
- A3 (S3b, Gate 1 r3 E3): narrow I10 to "a trigger post never drains by itself; the posting run's creator drains on return, as does any release in that chat" (matches R17).
- A4 (S3b entry condition, plan Open items): before S3b, run a native code-searcher survey of `src/lib` for code that holds a `chatPage` numeric index across an `await`.
- A5 (all stages): the plan says each stage PR writes `Agents/stages/1386/STAGE_HANDOFF.md`. This plan PR wrote `Agents/stages/slash/`. Later stages update this folder's `STAGE_HANDOFF.md` and keep their records in it.
- A6 (all stages, plan N5): premises and line numbers are cited at 2c4aa3001 or e0f89959b; each coder re-reads them on its stage base. origin/main moved to a197f7f64 (#1393 Lore Plus) during the plan; Gate 1 r3 found no affected premise.

## Stages and order

The plan's delivery order is S1 → S2 → S4 → S3a → S3b → S5 (PLAN.md "Approach and stages"). Each stage is Tier 2 with its own PR and its own Gate 2 (opus-reviewer for S1, S4, S3a, S3b and S5 as the plan names; native Sonnet for S2). S1 closes #1376.

Open scheduling questions (lane A asks the maintainer): whether S4 goes before S3a as the plan proposes, and whether S4 and S3a may overlap (they share `commandRegistry.ts` and the locale files). Stage tickets are not filed yet; lane A decides how to ticket S1..S5.

## Unresolved and leftovers

- No open product questions.
- Plan leftovers (PLAN.md "Requirements and scope", out of scope): per-character or per-module custom commands; remembered "always allow" trigger approvals; `/setinput` for the translate field; the `console.log` lines in `processMultiCommand`; the existing gap where an unknown `/x` line skips `refuseGeneration` and then falls through to a generating send; names containing `"`; custom-command aliases (advisor OP4); custom commands on the Utility surface (`surfaces` reserved); no survey of real upstream trigger strings (synthetic corpus only).
- Device rows owed by later stages (Note 9 and PC, synthetic data): D1..D5 in PLAN.md. None for this PR.

## Next stage: precise instructions

1. Lane A asks the maintainer to start S1 (registry, grammar, `source`, #1376) in a new session with its own worktree from origin/main and a `claude/<ticket>` branch.
2. The S1 orchestrator reads `PLAN.md` S1, Invariants, Required tests T1.*, Mutants M1.*, `RULINGS.md` R7, R8, R19, R29, and MC-8060 and MC-8069. It does not read the earlier transcripts.
3. One fresh sonnet-coder writes S1, then the translator writes the locales; red-before-green evidence comes from base origin/main at stage start; Gate 2 is opus-reviewer (upstream command strings and `noteWrite`).
