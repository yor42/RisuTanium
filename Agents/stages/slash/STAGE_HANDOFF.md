# #1386 slash command engine — stage handoff after S1 (#1398, 2026-12-05)

The plan-stage handoff follows below, unchanged ("after the plan PR"). This section is the current resume point for S2 (#1399).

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
