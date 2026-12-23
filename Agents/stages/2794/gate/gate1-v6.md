[EDITORIAL]

# Gate 1 re-check (independent) on plan-v6.md, issue #2794 (RapidCBS opt-in engine)

Reviewer: opus-reviewer, dispatch rcbssize-g1-5. Read-only. Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/rcbssize` at 7dfc6d03f (source read, nothing written); SDK `@panpka/rapidcbs` 0.3.2 dist at `%TEMP%/risu-b715/rcbs032/x32/package/dist`; Node v24.19.0; `compat` mode; synthetic hosts; no network. Inputs: plan-v6.md (647 lines, read in full), gate1-v5.md, plan-v5.md (identifier and code-span diff), Agents/mc/rcbssize.md MC-15780..15783, and the g1v5scratch probes and outputs.

## Summary
- No SUBSTANTIVE finding under the brief's test (i)-(iii).
- F1 to F5 and the gate1-v5 advisories are closed by the text, the tests and the mutants. F1's closure condition was re-executed against the v6 backstop as worded (q5):
  - every g1v5 p2/p3 D-5 vector that is visible or written is refused;
  - the two consumed vectors (`6` against the fork's `3`) are the MC-15783 Tier C case.
- The kept-tag backstop:
  - **Grayhall.** It stays silent on Grayhall in display options and in `runVar` prompt options: no opener in the output, and all 38 written values are free of `{{` (q2, executed). A2, T35 and the S6 rows hold.
  - **Fork keep cases.** The plan's list of them is not exact (E1), but every inexact case costs speed only.
  - **Commit order.** The plan's structure places the backstop before commit: the attempt returns a refusal record with stage `backstop`; S5 commits after success; I4. A named test pinning that order is missing (E3).
- **Possible new difference ruled out.** Unclosed blocks, which the fork rebuilds with a `<` prefix, and the doc_only names that the fork keeps are equal on the engine (q1). This rules out a new engine difference from that source.
- Four EDITORIAL findings (E1-E4). Non-blocking improvements are listed separately.

## Findings

### E1. EDITORIAL. The fork's "keep cases" list in S4 and Risks is not exact
Plan S4 says false positives include "a body the fork keeps literally (`#pure`, `#puredisplay`, `#escape`)". Risks says "(`#pure`, `#escape`, keep blocks)".

Two of those examples are wrong:
- `#puredisplay` output is `\{\{user\}\}` (parser.svelte.ts:2113-2114; engine p5, equal).
- `#escape` output uses private-use characters (`risuEscape`, parser.svelte.ts:236-246; q3: engine `e9b8 e9b8 75 73 65 72 e9b9 e9b9`).

Neither contains an opener, so neither refuses.

The keep cases that do refuse were executed on the engine (q1). The fork column is reasoned from source, and in each case the fork renders the same output, so the cost is speed only:
- **`#pure` bodies.** For example, `{{#pure}}{{getvar::x}}{{/pure}}`.
- **`setvar`, `addvar` and `setdefaultvar` in a render with neither `rmVar` nor `runVar`.** The callbacks return `null` (cbs.ts:916-957), and the engine also keeps the tag, with no callback.
  - This covers every non-`runVar` prompt-build parse, such as a description or lorebook entry that uses `setvar`.
  - Under v5 these stayed on the engine. Under v6 they fall back.
  - q2 executed this on Grayhall: with no flags its output keeps `{{setvar` and the backstop refuses (`name:setvar`). With `runVar` and in display it is silent.
- **A macro cut off at the end of the input.** For example `a{{getvar::x`, which the fork rebuilds as `{{` (parser.svelte.ts:2182-2188). This covers every streamed prefix that ends inside a registered macro.
- **Glued-brace text the fork prints without evaluating it.** For example, g1v5 p3 `tempvar-glue-var` gives `{{date::YYYY::null}}` on both engines.
- **Near-miss block names and a bare `#func`.** For example, `a{{#codex}}b` and `a{{#func}}b`, which the fork keeps (`blockStartMatcher` returns `nothing`).

None of these breaks Grayhall, A2 or another acceptance row. A3 uses the `runVar` message path.

Correction:
- Replace the examples with the list above.
- State that S6's "prompt build" row and T35's "prompt-time writes" use the `runVar` message path (expandChatVariables, index.svelte.ts:592). A non-`runVar` prompt parse of a Grayhall-like template falls back at the backstop, by design and at a cost in speed only.

### E2. EDITORIAL. "Registered name" must exclude doc_only registrations
I6 says the backstop refuses "a registered name". T33 enumerates "each name and alias" through a capturing `registerFunction`. That capture includes the 30 `callback: 'doc_only'` registrations, which `initMatcher` skips (parser.svelte.ts:1352-1355):
- the asset display macros: `asset`, `emotion`, `audio`, `bg`, `bgm`, `video`, `video-img`, `image`, `img`, `path`, `inlay`, `inlayed`, `inlayeddata`, `source`;
- `//`, `?`, `call`, `arg`, `slot` and `position`;
- the block names.

The fork keeps all of these tags for later stages. q1 executed 15 of them on the engine: all are kept with no callback and are equal.

S4 already names the correct source, `isRegisteredCbsName` reading `matcherMap`. But if an implementer derived the name set from the T33 capture, every display containing `{{img::…}}`, `{{asset::…}}`, `{{inlay::…}}` or `{{emotion::…}}` would fall back. That is a large speed loss on asset-heavy cards, though not a correctness issue.

Correction:
- In I6 and S4, define the set as names the fork's `matcherMap` resolves after its normalisation, with doc_only names excluded.
- Add one T14 or T31 case: `{{img::x}}`, `{{asset::x}}`, `{{inlay::x}}` and `{{slot::x}}` pass the backstop.
- Optional mutant: the name set taken from the capture list.

### E3. EDITORIAL. No named test pins the order of the output backstop and the commit
The text fixes the order:
- S4 Engine: an attempt returns either the output and pending map, or a refusal record whose stage can be `backstop`.
- S5 Commit: "After success".
- I4.

The brief's question (2c) is answered yes by the text.

The required tests do not kill the mutant "commit pending writes, then run the output backstop":
- T18 uses a stub engine.
- T30 covers a refusal at the write flush only.

Executed (q4): in a `runVar` render, `{{addvar::n::1}}{{#pure}}{{user}}{{/pure}}` delivers `set n=6` to `setChatVar` and then returns the output `{{user}}`, which the output backstop refuses. Committing before that check would leave `n` at 7 after the fork re-renders; the fork alone gives 6.

v6 makes output refusals in `runVar` renders far more frequent than v5 did (see E1).

Correction:
- Add one sentence to S5: "the output and pending checks run inside the attempt, before any commit".
- Add the q4 vector to T30 or T18, asserting that `n` ends at the fork's value.
- Add mutant M68, "commit before the output backstop".

Classified EDITORIAL because the contract is already stated and S5's Gate 2 is opus-reviewed. The orchestrator may fold it into the next revision at no cost.

### E4. EDITORIAL. Wording and scope details
1. **I6's backstop sentence is wider than S4's tokeniser.** I6 says "an opener followed by … a registered name". S4 ends the name at `:`, `}}` or the end of the string.
   - Executed (q6): an assembled D-5 date consumed by `trim` and placed in brackets gives the display output `[{{date]`. The tokeniser reads the name `date]`, which is not registered, so the output is accepted.
   - The output itself is the MC-15783 Tier C case (consumed by another macro), so this is not a finding under the brief's test. But the I6 wording overclaims.
   - Either word I6 by the tokeniser, or end the name at the first character outside `[\p{L}\p{N}\s_-]`. That catches `[{{date]` and costs speed only.
2. **M67 is killed only in S5 (T30).** The tokeniser is built in S4. Add a display vector to T29 so S4's Gate 2 has its own kill: q6 `{{#each ["<escaped {{trim::{{date::YYYY::Infinity}}}}>"] as x}}{{slot::x}}{{/each}}` gives `{{date` at the end of the output, and `upper` gives `{{DATE`.
3. **T31's guard wording.** "`CBS_BLOCK_NAMES` equals the `#`-prefixed literals in `blockStartMatcher`": those literals include `'#if_pure '`, `'#when '` and `'#when::'`, and `:else` is not among them. State the comparison as a normalised set.
4. **Tier C wording.** I6 Tier C and S4 Tier C name the consumed D-5 date but not a chat-variable value computed from it. MC-15783's accepted risk covers "the card's own chat variables", so add "(and a value written from it, MC-15783 accepted risk)" for parity with MC-15782.
5. **Measured since v6.** S4 "Grayhall cost" and Open items say the 38 written values are "not measured". q2 measured them: 0 of 38 contain `{{`, and the backstop is silent. The S6 confirmation on the real file still stands.
6. **T29 fork column for `tempvar-glue-var2`.** By source trace, the fork does not evaluate the glued date either: the `}}` arrives from evaluated output, and the end-of-input rebuild gives `{{date::HH::Infinity}}`. The fork column is therefore equal, not `NaN`.
   - T29 should assert only "refused at `backstop`" for this vector, which still holds.
   - The executed fork column will settle it. If the fork is equal, that does not reopen a tier, since the vector is refused either way.

## Responses to the previous round (gate1-v5 findings and their v6 dispositions)
- **F1.1, D-5 on the list: ACCEPTED.** The recorded-list row matches p2/p3/p9.
- **F1.2, narrowed [E] sentence and I6 Tier A: ACCEPTED.** I6 Tier A covers an absent timestamp, or one finite and at most 8.64e18 in magnitude. Formats that are empty or over 300 characters are shown equal: dateTimeFormat.ts:10-18 returns `''` before formatting, whatever the timestamp.
- **F1.3, date pre-route correctness-bearing with M65: ACCEPTED.** With M65 applied, the literal `{{length::{{date::YYYY::Infinity}}}}` completes on the engine and gives `6` (g1v5 p2 `consumed`); the fork gives `3`. T14, T26b and T29 kill it.
- **F1.4, backstop extension: ACCEPTED** as the general kept-tag rule, with E1-E4 as wording and test additions. q5: all 21 visible or written D-5 outputs in p2/p3 are refused (`name:date`, `name:time`, `name:datetimeformat`, and `{{date` at the end of a write).
- **F1.5, T32 and T33 vocabulary, p3 as T29: ACCEPTED.** See E4.6 for the fork column of one vector.
- **F1.6, the consumed residual: ACCEPTED.** MC-15783, Kind: product ruling, read in Agents/mc/rcbssize.md:107-114.
- **F2: ACCEPTED.**
  - There are 179 `registerFunction(` call sites, all at the same indent inside `registerCBS`, none conditional.
  - The `#when` operators in v6 match the source case labels exactly: not, keep, legacy, and, or, is, isnot, var, toggle, vis, visnot, tis, tisnot, >, <, >=, <=.
- **F3: ACCEPTED.** The stage and kind assertion closes the masking of M35, M57 and M65. M56 is removed from T26b.
- **F4 and F5: ACCEPTED.**
- **Advisories (number vocabulary, upstream draft) and the Simpler-path disposition: ACCEPTED.**

## Checks requested by the brief

### (1) F1-F5 and advisories
Closed; see above.

### (2) The kept-tag backstop
- **(a) Is the keep-case list exact?** No (E1, E2). Executed refusals are cost only.
  - Fork keeps that refuse: `#pure`, `setvar`-family with no flags, a truncated macro, glued text, near-miss blocks.
  - Fork keeps that must not refuse and, under S4's `matcherMap` reading, do not: doc_only names, `call` with no function, `#escape`, `#puredisplay`.
  - `{{call::f}}` with no function is equal on the engine (q1). The Tier B call row routes it anyway.
- **(b) Grayhall with the backstop (q2, executed):** template 231,527 characters, `matcherMap` reading of 241 names.

  | Options | Output | Writes | Backstop |
  |---|---|---|---|
  | display (`rmVar` + `visualize`) | 1,487 characters, no opener | 0 | silent |
  | prompt, `runVar` | 1,487 characters | 38, none containing `{{` | silent |
  | prompt, no flags | 2,479 characters, `{{setvar` kept | none | refuses (E1, cost only) |

  The template itself contains registered names, but the backstop never scans the template.
- **(c) Before commit?** Yes by text: the `setChatVar` check runs during the engine's write flush, so a throw aborts `rcbsChatParser` (q4: `THROW HostRefusal:kept-tag`, with the earlier `set n=6` already delivered to the pending map, which is never committed). The output check sits inside the attempt; S5 commits after success. A test pinning the output-check order is missing (E3).
- **New engine differences in this area:** none found. These are all equal (q1): unclosed `#when` (both forms, falsy), `#if`, `#pure`, `#each`, `#escape`, an unclosed block mid-stream, and an unclosed block in `runVar`. Each gives the fork's `<` prefix rebuild (parser.svelte.ts:2182-2188).

### (3) New content in v6 compared with v5
- Identifier diff: no identifier in v5 is missing from v6. New in v6: D-5, M65-M67, MC-15782, MC-15783, MC-777.
- Code-span diff: two v5 spans are gone, `{#date}}` and `HostRefusal(kind)`. Both are rewordings, and `{#date::...}}` remains in A11 and T26b.
- New text read in full: the D-5 row, the R8 exception, Tier A [E], the date pre-route, the backstop paragraph, Tier C, A11/A13/A14, T26b, T29-T35, M65-M67, Risks, Kill criteria, the upstream draft, Next gate scope and Settled decisions. Findings E1-E4 only.

### (4) Consistency with rulings and stage tickets
- **MC-15780/15782/15783.** The accepted risks (output and the card's own chat variables; no save-format, commit-order or fallback effect) match I11 and Tier C. On the written value derived from a consumed D-5 date, see E4.4.
- **Kill criteria.** They exempt exactly the three Tier C cases.
- **Next gate scope.** v6's own (iii) is narrower than the brief's (it omits dirty marks, save format, asset delivery and security). This reviewer applied the brief's.
- **Stage table.**
  - S4 acceptance names T26b, T29, T31-T35 and the D-5 boundary.
  - S5 keeps opus for commit order and dirty marks, and T30 carries M66 and M67.
  - S4's parser.svelte.ts exports follow S1 (S4 depends on S1).
  - No route change is needed.

## Maintainer questions
None.

## Non-blocking improvements
- **Cache churn from streaming.** `kept-tag` refusals from streamed prefixes, which are truncated macros (E1), are cached per distinct prefix and churn the 256-entry LRU. Consider not caching `kept-tag` when the refusal comes from the truncated-at-end form, or skip the cache for streaming renders. This affects speed only.
- **Measure the new prompt fallbacks.** S6 could record how many non-`runVar` prompt-build parses (descriptions, lorebooks with `setvar`) now fall back at the backstop, so the maintainer sees the prompt-side cost under MC-7895.

## Simpler path (advisory, MC-777)
None found beyond v6. The general backstop is the smallest mechanism within 0.3.2. The remaining structural fix is the upstream kept-tag or declined-evaluation hook (MC-15781), which the draft now requests.

## Evidence
All runs used Node v24.19.0 with the SDK 0.3.2 dist and synthetic hosts, with no network. The backstop in q1, q2 and q5 is this reviewer's implementation of plan-v6 S4:
- name ends at `:`, `}}` or the end of the string;
- normalisation with `toLocaleLowerCase` and `[\s_-]` removed;
- the `matcherMap` set is built from `cbsnames.txt` (name plus aliases, raw strings, as `initMatcher` sets them) minus the 30 doc_only registrations;
- the block-name prefix list is CBS_BLOCK_NAMES as T33 lists it.

Fork columns are reasoned from source unless noted.

| Artifact (all in `C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbssize/g1v6scratch/`) | What it ran | Result |
|---|---|---|
| `q1-keepcases.mjs`, `q1-out.txt` | engine on the fork's keep cases, 15 doc_only names, and unclosed blocks; backstop applied | keep cases refuse (cost only); doc_only names and `call` pass and are equal; unclosed blocks are equal (`<` rebuild) |
| `q2-grayhall.mjs`, `q2-out.txt` | grayhall.cbs in display, `runVar` and no-flag options, with the backstop on output and on every `setChatVar` value | silent in display and `runVar` (38 writes, none containing `{{`); refuses with no flags (`name:setvar`) |
| `q3-escape.mjs` (console output, quoted in E1) | engine `#escape` code points | private-use characters, no opener; equal to `risuEscape` |
| `q4-flush.mjs`, `q4-out.txt` | a `setChatVar` throw at the flush; output refusal after writes | a flush throw aborts the parse; `{{addvar::n::1}}{{#pure}}{{user}}{{/pure}}` delivers `n=6`, then outputs `{{user}}` (E3) |
| `q5-p3backstop.mjs`, `q5-out.txt` | v6 backstop over the g1v5 p2/p3 outputs and writes | every visible or written D-5 output is refused; consumed ones give `6` (Tier C) |
| `q6-echo.mjs` (console output, quoted in E4) | assembled D-5 dates consumed by `trim`/`upper` | `{{date`, `[{{date]`, `{{DATE` |
| `v5v6.diff` | `git diff --no-index -U0` of plan-v5 against plan-v6 (scratch only) | 786 lines, mostly reflow; identifier and code-span comparison done separately |

Source read (worktree 7dfc6d03f):
- parser.svelte.ts:1330-1369 (`initMatcher` and doc_only skip), :1385-1424 (matcher), :1481-1520 and :1680-1753 (`blockStartMatcher`), :1761-1860 (`blockEndMatcher`), :1985-2189 (scan loop and rebuild), :229-246 (`risuEscape`);
- cbs.ts:1-60, :215-232, :910-957 (setvar-family null returns), and the doc_only registrations (:2342-2612);
- `registerFunction(` count: 179;
- dateTimeFormat.ts:1-39; index.svelte.ts:580-594; streamingSafe.ts:280-317;
- Agents/mc/rcbssize.md:75-115.

Not run:
- the real fork parser (no toolchain path outside the repository without repository writes);
- the full suite (Gate 1; nothing to run).

No repository file, index or snapshot was touched.

## Artifacts written (outside the repository)
- This file.
- `g1v6scratch/`: q1-keepcases.mjs, q1-out.txt, q2-grayhall.mjs, q2-out.txt, q3-escape.mjs, q4-flush.mjs, q4-out.txt, q5-p3backstop.mjs, q5-out.txt, q6-echo.mjs, v5v6.diff.
