[REJECT]

# Gate 1 (fresh, independent) on plan-v5.md, issue #2794 (RapidCBS opt-in engine)

Reviewer: opus-reviewer, dispatch rcbssize-g1-4. Read-only. Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/rcbssize` at 7dfc6d03f (source read, nothing written), SDK `@panpka/rapidcbs` 0.3.2 dist at `%TEMP%/risu-b715/rcbs032/x32/package/dist` (rcbs.wasm 483,454 B), Node v24.19.0, `compat` mode, synthetic hosts, no network.

## Summary
- One SUBSTANTIVE finding (F1), under the brief's tests (i) and (ii) and touching written values (iii). A date-family evaluation whose timestamp argument is non-finite or larger in magnitude than 8.64e18 makes no host callback at all. The engine keeps the tag as written (`{{date::YYYY::Infinity}}`), while the fork prints `NaN`. Built at render time (JSON escapes, char codes, glued braces) or reached through a nested argument (`{{pow::10::400}}`, a variable), the evaluation completes on the engine. No Tier A refusal fires, no Tier B row matches, and the `{{//` backstop does not see it. A prompt render can write the differing value: the engine wrote `y={{date` where the fork writes `NaN`. This refutes the plan's [E] claim "every date, time or datetimeformat evaluation with a non-empty format calls `utcOffset`", I6 Tier A "however its text was built", R8 and A13. It is also an engine difference that is not among D-1 to D-4. The MC-15780 reopen trigger "an engine difference outside the recorded list" has fired, and part of the residual cannot be covered by routing. That part is a Maintainer question.
- Everything else checked holds. The other date forms either tap `utcOffset` (all undated forms with both openers and every name spelling) or return `''` on both engines (empty format, format over 300 characters). The hidden, write-rule, re-entry and unsupported refusals are unchanged. The Tier B rows are worded correctly with no bare `{#`. The Tier C backstop catches visible and written assembled comments. Under v5 rows Grayhall matches no Tier B row and runs on the engine in both display and prompt options. The superseded rows are gone. S1/S2/S3/S5, the cache, the breaker and the stage table are consistent with what earlier rounds accepted.
- Four EDITORIAL findings: T33's name table is miscounted and omits block forms; T26b's mutant claims are masked; the empty-format wording; MC-15782 is not cited.

## Findings

### F1. SUBSTANTIVE. Classification: defect. Follow-up class: fix-in-this-PR (plan revision), plus a Maintainer question for the residual
- **Governing contract.** Plan I6 Tier A says no date-family evaluation completes on the engine, "however its text was built". S4 Tier A [E] says "every date, time or datetimeformat evaluation with a non-empty format calls `utcOffset`". R8, A13 and T32 rest on these. The recorded-list closure (D-1..D-4, "closed; anything else is a reopen trigger") and MC-15780/MC-15708 also apply.
- **Input or reachable state.** A date-family macro with a non-empty format and a timestamp argument that is non-finite (`Infinity`, `-Infinity`, `1e309`, `1e400`) or above 8.64e18 in magnitude (`1e20`, `1e300`). The value is reached through:
  - a nested argument (`{{pow::10::400}}` yields `Infinity` on both engines);
  - a chat variable;
  - text assembled at render time (JSON `\u007b` escapes, `unicodedecode` braces, tempvar-glued braces).
- **Expected.** A Tier A refusal, so the fork renders.
- **Observed (executed, engine).** No host callback of any kind. The engine output keeps the tag as written (`{{date::YYYY::Infinity}}`, and `{#` normalised to `{{`). Engine outputs from probes p2/p3:
  - `{{#each ["\u007b\u007bdate::YYYY::Infinity\u007d\u007d"] as x}}{{slot::x}}{{/each}}` gives `{{date::YYYY::Infinity}}` with `calls: []`. No Tier B row matches this template.
  - the char-code route and the glued `unicodedecode` route with `{{getvar::ts}}` = `Infinity` give `{{date::HH::Infinity}}`, with no callback and no row match.
  - consumed by another macro, `{{length::<assembled date>}}` gives `6`.
  - a write: `{{setvar::y::<assembled date>}}` with `runVar` calls `setChatVar("y", "{{date")`.
- **Fork column.** Executed formatter, reasoned wrapper. secondsArgToMillis (cbs.ts:224-230) gives `Infinity`. dateTimeFormat (dateTimeFormat.ts:8-39, executed on `Infinity` and on `1e23` ms) gives:
  - `NaN` for YYYY, HH, X and x;
  - `NaN-NaN-NaN` for YYYY-MM-DD;
  - `AM` for A;
  - a RangeError for MMMM/MMM/dddd/ddd, so the matcher catch returns null and the tag is kept (parser.svelte.ts:1399-1423, :2148-2151); only these formats are equal to the engine.

  The fork therefore shows `NaN`, gives length `3`, and writes `y=NaN`.
- **Boundary (executed bisection, p9).** Literal timestamps up to 8.64e18 call `utcOffset`, so Tier A refuses them. 8.64e18+1000 and above, and every non-finite value, keep the tag.
- **Affected scope.**
  - Output in display and prompt renders.
  - Chat-variable values written by prompt `runVar` renders. Commit order is unaffected, but the committed value differs from the fork's. MC-15782 covers only values derived from an assembled comment, so this write is not under any accepted risk.
  - Literal text and host strings are already routed by the date pre-route row, which the plan marks "performance only". For this case the row becomes correctness-bearing.
  - Assembled or consumed forms are uncovered.
  - Realism is low: it needs a timestamp at least 8.64e18 or non-finite. Under the brief's tests (i) and (ii), realism does not lower the class.
- **Evidence.** `g1v5scratch/p1-datefamily.mjs` (p1-out.txt), `p2-nonfinite.mjs` (p2-out.txt), `p3-assembled.mjs` (p3-out.txt), `p9-boundary.mjs`. The wasm data section has no other date-family names (`date`, `time`, `isodate`, `isotime`, `messagedate`, `messagetime`, `unixtime`, `messageunixtimearray`, `push_date`, `push_time` and the locale and msg-time imports).
- **Smallest correction (testable closure):**
  1. Add D-5 to the recorded list: "non-finite or |timestamp| > 8.64e18: the engine keeps the tag with no callback; the fork prints `NaN` for numeric tokens".
  2. Narrow the S4 [E] sentence and I6 Tier A to "every date-family evaluation with a finite timestamp of at most 8.64e18 in magnitude, or none". Name D-5 as the exception.
  3. Make the date pre-route row correctness-bearing for literal and host text, with its own mutant (for example "date pre-route removed" makes `{{description}}` holding `{{date::YYYY::Infinity}}` differ).
  4. Extend the Tier C-style backstop. Refuse when the output, a pending value or a written value contains an opener followed by a normalised date-family name (`{{date`, `{{time`, `{{datetimeformat`, with case, space, `_` and `-` variants). This closes the visible and written cases (`{{date::YYYY::Infinity}}`, `y={{date`).
  5. Add non-finite and over-range timestamps to T32 and to T33's number vocabulary, with p3's assembled vectors as T29 reproducers.
  6. Route the remaining residual (an assembled D-5 date consumed by another macro, for example `length`) to the maintainer as an MC-15780 reopen, per the plan's own kill criteria. Until it is ruled, the plan cannot claim D-1..D-4 is closed.

  Closure condition: p3's vectors render as the fork renders, or refuse. The consumed residual has a Kind: product ruling.

### F2. EDITORIAL. T33's "whole name table" is miscounted and omits block forms
cbs.ts at 7dfc6d03f has 179 `registerFunction` calls. The scratch extraction `cbsnames.txt` has 173 lines. One of them is not a registration: `46 Placeholder Model`, a model-info object at cbs.ts:46. The extraction misses 6 registrations written `name:'` without a space: `#if_pure`, `#when`, `:else`, `#pure`, `#puredisplay` and `#each` (cbs.ts:2477-2564).

T33 names `#when`, `#each`, `#code` and `#escape` explicitly. None of T33, T34 or T17 names `#if`, `#if_pure`, `#pure`, `#pure_display`/`#puredisplay`, `:else` or the `#when::` operator forms (blockStartMatcher, parser.svelte.ts:1481-1750).

An engine-only probe (p5) found nothing that looks unequal. The fork column was reasoned, not executed. So this is a coverage gap behind R3, not a demonstrated difference, and it does not meet tests (i) to (iii).

Correction:
- Enumerate T33's names at test time from the registered matcher table and blockStartMatcher, not from a scratch list.
- Add a T31-style guard that the enumerated count equals the registration count.
- Name the block forms above and the `#when` operators.

### F3. EDITORIAL. T26b's reproducer claims for M35, M56 and M57 are masked
Executed (p8): with M57 (no `{#//` row) or M35/M50 (host text unscanned), a description `{#// x}}` reaches the engine. The output is `[{{// x}}]`, and the output backstop refuses, so T26b's output equality still passes.

With M56 (`utcOffset` returns 0), the T26b date cases are still refused at ingress by the date pre-route row. With M35, they are refused by the `utcOffset` throw.

T14 (direct row and ingress tests) and T29/T32/T34 still kill these mutants, so mutant coverage holds.

Correction: drop M35/M56/M57 from T26b's reproducer column, or make T26b assert the refusal kind and stage (`host-text` at ingress).

### F4. EDITORIAL. Empty-format wording
Executed (p1): these forms call no `utcOffset` and return `''` on the engine:
- `{{date::}}`, `{{time::}}`, `{{datetimeformat::}}`;
- `{{date::::}}`, `{{date::::0}}`, `{{date::::5}}`;
- `{{date:}}`, `{{date:::}}`, `{{time:}}`;
- a format over 300 characters, and `{{date::::Infinity}}`.

The fork's dateTimeFormat (executed) also returns `''` for all of them, so they are equal and harmless. But I6 and R8 say every date-family evaluation "always renders on JS" or never "completes on the engine". T32 already says "calls `utcOffset` or is shown equal".

Correction: word I6 and R8 the same way as T32. Separately, the undated forms are now executed evidence. `{{date}}`, `{{time}}` and `{{datetimeformat}}` tap `utcOffset` with both openers and every spelling (`DATE`, `Date::`, `date_time_format`, `date-time-format`, ` date `, `da te`, `TIME`, `time_`). S4's "T32 records whether they also call `utcOffset`" can become [E].

### F5. EDITORIAL. MC-15782 is not cited
The S4 Tier C paragraph ("see Open items"), "Open technical items" (the MC-15780 fit) and "Settled decisions" still treat comment-derived written values as open. MC-15782 (Kind: product ruling) settles them.

Correction:
- Cite MC-15782 in Tier C, Kill criteria and Settled decisions.
- Remove the open item.

## Rebuttals from the previous round (gate1-r3 and advisor dispositions in plan-v5 "Gate 1 responses")
- **N2 (`{#` opener): ACCEPTED.**
  - The tokeniser treats `{#` as an opener, which matches parser.svelte.ts:2016.
  - The `{#//` comment row is in place.
  - The opener chain row includes `{#`.
  - `{#date::…}}` taps `utcOffset` (p1, both openers).
- **N3 (host-string `#each` with glued braces): ACCEPTED** under MC-15780.
  - The dated case is Tier A (adv2 rerun: `each-glue-var` throws HostRefusal).
  - The comment case is Tier C with the backstop.
  - F1 is a different value class, not a reopening of N3.
- **E1 and E2: ACCEPTED as superseded.** No composed or header rows remain. `#code` and `xor` are moved to T33 (see F2 for the rest of the table).
- **Advisory, `{#` in the hidden pre-route: ACCEPTED.**
- **Advisory, executed fork columns: ACCEPTED** as stage acceptance.
- **Advisor: three tiers, superseded rows dropped, two differentials: ACCEPTED.** Subject to F1 and F2.
- **Advisor: D-3 on the list: ACCEPTED.** p1 rerun: `{{date::YYYY MMMM DDDD dddd A hh}}` gives `2026 PMpril …` on the engine and taps.
- **Advisor `#func`/`call` answer: ACCEPTED.**
  - The literal form is a Tier B row; preset state goes through the options rows (F6).
  - An assembled call changes no caller-visible state at eligible sites, because they build fresh options (D-4).
  - A depth-limit output difference is correctly classed as a reopen trigger.
- **Upstream draft (MC-15781): ACCEPTED.** Its `onKeptTag` request would also cover D-5. The draft can mention "and evaluations the engine declines to perform (for example a date with an out-of-range timestamp)", but nothing depends on it.

## Checks requested by the brief

### (1) Tier A soundness, executed
- **Undated forms all tap `utcOffset`, with both openers and every name normalisation:** `date`, `time`, `datetimeformat`, `DATE`, `TIME`, `DateTimeFormat`, ` date `, `date_time_format`, `date-time-format`, `da te`, `time_`, `dateTimeFormat`.
- **Non-empty formats tap**, including:
  - `X`, `x`, `A`, a single space, `[x]`, a no-token format with a timestamp;
  - `:`-prefixed formats (`{{date:::YYYY}}`) and single-colon forms;
  - exactly 300 characters after stripping;
  - NaN, empty, zero, hex, exponent and fractional timestamps;
  - timestamps up to 8.64e18;
  - a `::extra` argument.
- **Empty formats and formats over 300 characters do not tap**, but are equal (`''` on both); see F4.
- **Non-finite and over-range timestamps** neither tap nor equal; see F1.
- **adv2 and adv3 reruns** reproduce the advisor's nine refusal routes and the 0-callback comment and unknown-name results byte for byte.
- **The other Tier A refusals are unchanged from v4:** hidden, greeting, no-chat, write rule (F3/F4), re-entry (F8), unsupported keys. The text matches the S4 and S5 wording.
- Executed in p4: with the v5 host (setChatVar refusing outside prompt runVar, module callbacks throwing `unsupported`, `utcOffset` throwing), Grayhall's display run makes 0 `setChatVar` calls and does not trip the write rule.

### (2) Tier B rows
- **Comment row:** substrings `{{//` and `{#//`. There is no bare `{#`. Grayhall holds 42 `{{#when` plus 4 `{{#each`, so 46, matching the plan.
- **Opener chain:** an opener followed by an opener or a role tag (`<user>`, `<char>`, `<bot>`, any case).
- **`call`/`#func`, denied-name, date and hidden pre-routes:** after either opener.
- **Options rows:** template only.
- **Ingress:** at getText, getListItem, getChatVar store and getGlobalVar.
- All of these are limited to text as written. A single `{` before a role tag (`{<user>}`, `a{<user>b`) gives engine output equal to the reasoned fork scan (p7), so no row is needed. The `{#` tokeniser claim matches parser.svelte.ts:2015-2023.

### (3) Tier C backstop
Executed (p6, p8). These are refused:
- an assembled visible comment, `[{{// a::b}}]`;
- an assembled comment written by `setvar`, which writes `y={{// a` (still contains `{{//`);
- a host `{#// x}}` rendered as `{{// x}}`.

The consumed case (`length`) remains Tier C as recorded.

### (4) Grayhall under v5 routing
Executed (p4) on `rcbs032/harness/assets/grayhall.cbs` (231,527 characters):
- **Tier B:** 0 hits on any row, by this reviewer's reading of the row table, and 0 literal role tags.
- **Names seen after openers:** tempvar 10,941, settempvar 284, a 208, #when/:else//when 42 each, getvar 40, setvar 38, unicodedecode 5, #each 4, range 3, and chatindex, max, trim, lastusermessage and slot once each.
- **Display options** (`rmVar`, `visualize`): engine, no refusal, 1,487 output characters, 0 writes, backstop silent.
- **Prompt options** (`runVar`): engine, 38 writes, backstop silent.

Grayhall stays on the engine provided T33 adds none of its names to denied-name. A2/T35/M63 guard this.

### (5) Superseded rows and the differentials
The char-code, header, unpaired, escape, composed and dynamic rows and their mutants (M12, M41-M48, M53-M54) are removed. Their vectors live on as T29 reproducers.

T33 and T34 are specified with classes, mutants (M56, M59, M61) and recorded seeds. Gaps: F2 (table) and F1 (number vocabulary).

### (6) Accepted items unchanged
A v4-to-v5 line diff confirms:
- S1, S2 and S3 are unchanged in substance (only wording was shortened).
- The pin (sha256 9085eef7…, length 483,454 matches the dist), `checkRcbsDist`, the `tauribuild` chain and CI step, and THIRD_PARTY_NOTICES (MC-15707) are unchanged.
- The `.bin` silent omission, full `.rtb` carry and settings-only exclusion (MC-15704) are unchanged.
- S5's pending map, commit after success through `setChatVar` with the subject, per-key catch and marks are unchanged, with the backstop added before `no-write-target`.
- The negative cache (with `date-family` added to never-cached) and the breaker (MC-15706) are unchanged.
- The explicit 64 MiB plus D3 (MC-15705) and the kill criteria (MC-15708 with the MC-15780 exemption) are unchanged.

The dropped v4 sentence "Licence compatibility is a legal reading, not asserted here" is harmless.

### (7) Stage tickets
- **Depends:** S1, S2 and S3 none; S4 on S1 and S3 (S2 for the live switch); S5 on S4; S6 on S5 (display rows after S4).
- **Tiers, routes and Gate 2 reviewers:** opus-reviewer for S2 (save format), S3 (security boundary) and S5 (commit order and dirty marks); sonnet for S1 and S4; doc-verifier for S6. These are consistent with v4 as accepted.
- **Changes needed:** with F1's correction, S4's acceptance item "T32 passes on 0.3.2" must name D-5's handling, and S4's acceptance gains the D-5 reproducers. No route change is needed: the S4 backstop extension is display-side, and S5's write-side backstop is already opus-reviewed.

## Maintainer questions
1. (Raised by F1, MC-15780 reopen trigger.) A date or time macro whose timestamp is infinite or astronomically large (over about 8.6e18), and whose text a template builds while rendering, shows the raw tag in the engine where JS shows `NaN`. This includes the case where the result is consumed by another macro or written to a chat variable. A literal one, or one in card text, goes to JS, and a visible or written one can be caught by an output check. Only a template-built one that another macro consumes cannot be caught. Options:
   - accept it under the same known limitation as render-time-built comments (recommended: cost nil, realism very low);
   - route every template that uses eval channels to JS (loses the Grayhall gain, the reason for MC-15780);
   - remove the experiment (MC-15708 rule 1).

## Non-blocking improvements
- Generalise the backstop into a "kept registered tag" check. Refuse when the output or a written value contains an opener followed by a name the fork's matcher table resolves, outside the fork's own keep cases. It covers D-1, D-5 and any future kept-tag difference with one rule. Grayhall's output has no `{{` (p4), so the Grayhall cost is nil. False positives (for example a fork-kept `setvar` without `runVar`/`rmVar`) only cost speed.
- T33's number vocabulary: include `Infinity`, `-Infinity`, `1e309`, values just above and below 8.64e18 and 8.64e12, `-0` and `NaN` for every numeric argument. A sample of `round`, `floor`, `abs`, `remaind` and `pow` with non-finite arguments was equal on the engine, using a fork column computed from the one-line cbs.ts callbacks (p6). The keep behaviour looks specific to the date family, but the table should prove it.

## Simpler path (advisory, MC-777)
None beyond what v5 already adopts. F1 has the same structure as D-1. The engine declines some evaluations silently (no callback), and a host can only see the result as text. The structural remedy is the upstream kept-tag hook (MC-15781). The draft already covers this case if it says "tags the engine keeps", which includes declined evaluations. Within 0.3.2, a single kept-tag backstop (see the first improvement above) plus a maintainer ruling on the consumed residual is the smallest mechanism. Further text rows would repeat the pattern the advisor warned against.

## Evidence
All runs used Node v24.19.0 with the SDK 0.3.2 dist above (no network). Probe files and outputs are in `C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbssize/g1v5scratch/`.

| Artifact | What it ran | Result |
|---|---|---|
| `adv2-rerun.txt`, `adv3-rerun.txt` | advisor probes re-executed | identical to advisor-1.md claims (26 forms; 9 refusal routes; 0 callbacks for comments and unknown names; Grayhall runs) |
| `p1-datefamily.mjs` / `p1-out.txt` | 47 date-family forms × 2 openers: engine output, callbacks, refusal with throwing `utcOffset`; fork column = executed `dateTimeFormat.ts` (imported from the worktree) + reasoned cbs.ts date/time wrapper and matcher split/normalise | untapped: empty or over-300 formats (equal) and `Infinity`/`1e400` (unequal, F1); all others tapped |
| `p2-nonfinite.mjs` / `p2-out.txt` | non-finite and over-range timestamps via literal, nested `pow`, variable, host text, `#each`, consumed, `setvar` | kept tag, 0 callbacks; write `y={{date` |
| `p3-assembled.mjs` / `p3-out.txt` | the same through JSON escape, char code and glued tempvar/unicodedecode, all with no Tier B row hit (regex check); fork formatter on invalid dates (executed) | engine keeps the tag; fork `NaN` (RangeError, so the tag is kept, only for month and weekday names) |
| `p4-grayhall.mjs` / `p4-out.txt` | v5 Tier B rows over grayhall.cbs; engine runs with the v5 Tier A host in display and prompt options, 64 MiB | 0 row hits; engine path both modes; backstop silent |
| `p5-blocks.mjs` / `p5-out.txt` | engine column for `#if`, `#if_pure`, `#pure`, `#pure_display`, `#when` operators, `:else` | plausible fork-equal (fork reasoned) |
| `p6-misc.mjs` / `p6-out.txt` | backstop on assembled comments (output and written); numeric macros with non-finite arguments | backstop fires; numeric sample equal. Its second (a) vector was malformed by me (an inner `}}` closes the header) and is disregarded |
| `p7-roletags.mjs` / `p7-out.txt` | single `{` before a role tag | equal to the reasoned fork scan |
| `p8-hashcomment.mjs` | host `{#// x}}` | engine `[{{// x}}]`; backstop fires (F3 masking) |
| `p9-boundary.mjs` | bisection of the tap boundary | tapped up to 8.64e18; kept above it and for non-finite values |

Source read (worktree 7dfc6d03f):
- parser.svelte.ts:1392-1464, :1481-1500, :1718-1750 (grep), :1990-2169;
- cbs.ts:40-51, :215-230, :556-640, :926-961, :1200-1290, :1655-1694, plus registerFunction and `name:` counts;
- dateTimeFormat.ts:1-39; displayParseOptions.ts;
- SDK index.d.ts.

Also read: plan-v5.md, advisor-1.md, the Agents/mc/rcbssize.md rulings (MC-15700..15709, MC-15780..15782), and plan-v4.md (diff only).

Not run: the real fork parser (there is no installed toolchain path to the Svelte rune module outside the repo without repository writes). Fork columns are therefore the executed formatter plus a reasoned wrapper, labelled per row. No repository file, index or snapshot was touched.

## Artifacts written (all outside the repository)
- This file: `C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbssize/gate1-v5.md`.
- Under `C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbssize/g1v5scratch/`:
  - p1-datefamily.mjs, p2-nonfinite.mjs, p3-assembled.mjs, p4-grayhall.mjs, p5-blocks.mjs, p6-misc.mjs, p7-roletags.mjs, p8-hashcomment.mjs, p9-boundary.mjs;
  - adv2-rerun.txt, adv3-rerun.txt, p1-out.txt … p7-out.txt.
