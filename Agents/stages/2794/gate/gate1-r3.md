[REJECT]

# Gate 1 round 3: plan-v4 for #2794 (opt-in RapidCBS engine), opus-reviewer

## Summary

Reviewed `C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbssize/plan-v4.md` against:
- the source in worktree `C:/Projects/RisuAI/.claude/worktrees/rcbssize` (origin/main 7dfc6d03f);
- the SDK 0.3.2 dist at `%TEMP%/risu-b715/rcbs032/x32/package/dist` (index.js, index.d.ts, rcbs.wasm 483,454 B);
- MC-15700 to MC-15709 (`Agents/mc/rcbssize.md`) and the round 1 and round 2 verdicts and probes.

**Round 2 items.** E1 to E6 are closed by the plan text, tests and mutants. N1 is closed for its four vectors when the `#each` sits in the template. It is **not** closed as a class.

**Two new SUBSTANTIVE findings, both executed on the engine side.** Both are the round 1 and round 2 failure class: a FORK_ALWAYS construct reaches the engine and renders differently from the fork.
- **N2.** The scanner and every text row are defined on `{{` openers. The fork treats `{#` exactly like `{{` as an opener closed by `}}`. So `a{#// c}}b` gives `a{{// c}}b` on the engine (fork: `ab`), and `{#date::YYYY-MM-DD::1700000000}}` gives `1970-01-01` (fork: `2023-11-14`). This reaches the engine in templates and in host strings such as a card description.
- **N3 (residual of N1).** The unpaired-brace row fires only "when that string or the render's template contains `#each`". An `#each` inside a host-returned string (for example the card description) iterates a variable whose single braces glue into `{{// c}}` or a dated `{{date::...}}`. Neither the variable value nor the template contains `#each`, so no row fires.
  - The engine reads each chat variable once per render and caches it (probe11).
  - It merges delayed writes, so an overwritten value never reaches `setChatVar` (probe12b).
  - So neither a running flag nor write ingress alone closes this. The closure argument in S4 is falsified at this seam.

Both are coverable by routing rows. Under MC-15708 they are plan corrections, not kill triggers.

**Escalation.** This is the third consecutive SUBSTANTIVE `[REJECT]` on the routing failure class. Under gates.md, senior-advisor escalation is required before a fourth revision.

## Findings

### N2. SUBSTANTIVE, defect, fix-in-this-PR (plan edit). The `{#` opener bypasses every `{{`-based row and the name allowlist
- **Governing contract:**
  - R8 and MC-15709: `{{// ...}}` and dated `{{date}}`/`{{time}}` "always render on the fork, wherever they appear".
  - I6: "No construct the fork would render differently reaches the engine."
  - R3 equality.
- **Fork mechanism (reasoned from source, not executed):**
  - `risuChatParser` treats `{` followed by `{` **or `#`** as one opener. Both push a level with `stackType = 1` (parser.svelte.ts:2015-2023).
  - Any `}}` closes a `stackType 1` level and calls `matcher(dat)` (parser.svelte.ts:2037-2043, :2148-2161).
  - So `{#X}}` runs `matcher(X)` exactly as `{{X}}` does. `matcher` returns `''` for a `//` prefix (:1400-1402), and `date` reads its second argument as seconds (cbs.ts:1670-1676, :224-230).
  - The fork's own hazard tests already list `{#` as an opener hazard (branchMarker.test.ts HAZARD and TOKENS).
- **Plan gap:**
  - S4's scanner "tokenises `{{name`, `{{#name`, `{{/name`, `{{:name`".
  - The comment row is "`{{`, optional whitespace, `//`". The dated, call, dynamic and composed rows are all defined on `{{` tokens.
  - A string with no `{{` has no names, so the allowlist passes it trivially.
  - The unpaired row would catch the lone `{`, but only in `#each` renders.
  - E5 (round 2) tested 15 legacy and unclosed `{#` forms. None was the `{#X}}` macro-call form.
- **Reachable inputs and observed results (engine executed, 0.3.2 compat; fork reasoned):**

| Input | Engine | Fork |
|---|---|---|
| template `a{#// c}}b` | `a{{// c}}b` | `ab` |
| template `{#date::YYYY-MM-DD::1700000000}}` | `1970-01-01` | `2023-11-14` (UTC) |
| `{#datetimeformat::YYYY::1700000000}}` | `1970` | `2023` |
| template `a{#{{user}}}}b`, user name `// x` (a brace-free host string, so ingress (b) passes it) | `a{{// x}}b` | `ab` (dynamic name through `{#`) |
| `a{#<user>}}b`, same user name | `a{{// x}}b` | `ab` |
| template `[{{description}}]`, description `D {#// note}} E` (ingress (b) passes it) | `[D {{// note}} E]` | `[D  E]` |

  - Controls that are equal: `a{#user}}b` gives `aAliceb`; `{#? 1+2}}` gives `3`; `{#call::f}}` with no function gives `{{call::f}}`.
- **Affected scope:** S4 and S5 routing (`route.ts`), I6, R8, A11, T14, T17, T23, T26b.
- **Closure condition:** no string containing a `{#` opener that the fork would close with `}}` reaches the engine unrouted. Either of these closes it:
  - (a) a `hash-open` row that routes any scanned string containing `{#` to the fork. This is simplest; legacy `{#if ...#}` blocks lose the speed-up, which is performance only.
  - (b) the tokeniser treats `{#` as `{{` for names and for every text row.

  Tests: T14 or T29 cases for the six inputs above, using real wasm against the fork, each failing with the row removed. Add one mutant, the row removed. A11 and T26b gain the `{#// note}}` and `{#date::...}}` card-field variants.

### N3. SUBSTANTIVE, defect, fix-in-this-PR (plan edit). Residual of N1: an `#each` inside a host-returned string iterates a variable whose single braces glue into a denied construct, and the unpaired row is not triggered
- **Governing contract:**
  - MC-15709 (product ruling): such constructs "never reach the engine ... including any `#each` string that holds an unpaired brace".
  - R8, I6, and the S4 closure argument: "every text the engine re-renders was scanned, or formed at a boundary a row covers".
- **Plan gap:**
  - The unpaired row applies "when that string or the render's template contains `#each`".
  - The header row explicitly allows `{{getvar::name}}` and `{{getglobalvar::name}}` headers, and the closure argument relies on the unpaired row to cover the variable's items.
  - When the `#each` sits in a host string (description, persona, lorebook text and so on), neither the variable value nor the template contains `#each`, so the row never fires on the source of the items.
  - Two SDK behaviours defeat obvious patches:
    - The engine reads a chat variable from the host once per render and then serves it from its cache. probe11: `{{length::{{getvar::arr}}}}|[{{description}}]` calls `getChatVar:arr` once, before `getText:description`. So a flag set when a scanned string first contains `#each` is too late for that value.
    - Delayed writes are merged (index.d.ts, the RCBSHost comment "writes are delayed and merged"). probe12b: `{{setvar::arr::["{","{// c}","}"]}}[{{description}}]{{setvar::arr::x}}` flushes only `set:arr=x`. So S4's claim that the write "is the only point where such a value is visible" fails for an overwritten value, and ingress (c) never sees it.
- **Reachable inputs and observed results (engine executed; fork reasoned from parser.svelte.ts:2085-2103 and cbs.ts:376-383, :896-898, :929-939):**

| Template | Host state | Engine | Fork |
|---|---|---|---|
| `[{{description}}]` (display or prompt) | description `{{#each {{getvar::arr}} as x}}{{slot::x}}{{/each}}`, chat var `arr = ["{","{// c}}"]` | `[{{// c}}]` | `[]` |
| same | `arr = ["{","{date::YYYY-MM-DD::1700000000}}"]` | `[1970-01-01]` | `[2023-11-14]` |
| `{{setvar::arr::["{","{// c}","}"]}}[{{description}}]{{setvar::arr::x}}` (prompt `runVar`) | same description | `[{{// c}}]` | `[]`; final `arr = x` on both |
| control: `[{{description}}]` | `arr = ["{","{user}}"]` | `[Alice]` | `[Alice]` |

  - The control is equal, so the `#each` semantics match and only the denied constructs diverge.
  - Plan rows checked for each case:
    - Template: names allowlisted; no `{{//`; no escape; no `#each`, so the unpaired row is off.
    - Description: balanced braces; header `{{getvar::arr}}` is permitted.
    - Variable value: no `{{`, no escape, no `#each`, so the unpaired row is off.
    - Write value `x`: clean.
  - Caveat: the composed row, read literally, fires on `{{#each {{getvar::arr}}` (see E1). That reading contradicts the header row, T30 and the T17 "variables" sources, which all require a getvar header to pass. The gap is open under the reading the tests require.
- **Affected scope:** S4 route rules and closure argument, S5 write ingress, I6, A13, T14, T29, T30, M47.
- **Closure condition:** no `#each` expansion the engine renders can glue single braces from any source into a denied construct, whatever string holds the `#each` and whatever the SDK's read cache or write merging does. One sufficient rule (DC, performance only, within MC-15709's accepted loss): the unpaired check becomes attempt-wide.
  - When any scanned string (the template, or any host-returned string at ingress (b)) contains `#each`, run the unpaired row at once over the template and every string already scanned in this attempt.
  - From then on, run it on every later string, including setChatVar values.
  - Refuse with `HostRefusal('host-text')` on a hit.
  - Why this is enough:
    - Items reach an `#each` only from the header's literal text (inside the `#each`-bearing string), a variable read (scanned when read, or earlier), or a value computed from scanned strings.
    - No allowlisted macro manufactures a single `{` except JSON's `{"`, which never forms `{{` (the sweep's claim; I checked it).
    - Literal sources are therefore covered whatever their order.

  Tests:
  - The three diverging rows above, as real-wasm reproducers against the fork.
  - The probe11 order case.
  - Mutant M47b: the unpaired trigger limited to "that string or the template".
  - Restate the S4 closure argument and the (c) "only point" sentence to cover read caching and write merging.

### E1. EDITORIAL. The composed row contradicts the header row and T30
- The composed row's name segment is "text up to the first `:` or the closing `}}`". For `{{#each {{getvar::arr}} as x}}` that segment is `#each {{getvar`, which contains `{{`. For `{{#if {{getvar::x}}}}` it is `#if {{getvar::x`, which also contains `{{`.
- Read literally, every getvar-headed `#each` and every `#if` with a macro condition routes to the fork. That makes the header row's allowed forms dead, and it costs the speed-up on very common card text. It is performance only, not equality.
- T30 says the setvar-then-each case "with [the escape] row removed" falls back "through write ingress". Under the literal composed row it falls back through the composed row instead, so T30 would not kill M53 (T14 still does).
- Correction: define the name segment for `#` block openers as the keyword only, as `blockStartMatcher` matches it with `startsWith('#if')`, `'#each'` and so on (parser.svelte.ts:1481-1752). Keep the composed row for non-block names. N3's fix must use the same reading.

### E2. EDITORIAL. The sweep table misstates two manufacturers
- `#code` decodes `\uXXXX` and `\X` pairs, so it manufactures `{`, `}` and `/` from `\{`, `\}`, `\/` and `\u007b` (parser.svelte.ts:1830-1856). The sweep lists it under "copy or escape their content".
- `xor`, `xorencrypt`, `xorencode` and `xore` emit base64, which can contain `//`. The sweep does not list them.
- The disposition is unchanged for both: the output is not re-rendered except through the dynamic, composed or header rows, and `\u007b` in the source hits the escape row. Correct the two rows so the sweep is literally complete.

## Round 2 closure check

The plan raises no rebuttals; every round 2 item was accepted and addressed.

| Item | Closed? | Evidence |
|---|---|---|
| N1 | Partly | The four vectors are covered when `#each` is in the template: escape row (M45), char-code row and allowlist guard (M46, T31), composed row (M44), and the template unpaired row (M47). The host-string `#each` seam stays open: N3. |
| E1 | Yes | S3: `tauribuild` becomes `vite build && node util/checkRcbsDist.mjs`. Today `tauribuild` is `vite build` (package.json). `beforeBuildCommand` is `pnpm tauribuild` (tauri.conf.json:4). The check therefore also runs in android-release-apk, release-desktop, desktop-test-build and codeql Android builds through tauri. package.json is in S3's files; ci.yml gets a step after :150-151. |
| E2 | Yes | S3 names `failed` (init) and `tripped` (breaker). |
| E3 | Yes | Risks states the cost as engine time up to the refusal plus the fork, with the Findings-032:70 numbers. |
| E4 | Yes | S1 wording. |
| E5 | Yes as written, with a gap now found | Legacy blocks and role tags are in R3, T17 and T23. N2 adds the `{#X}}` macro-call form, which the E5 cases did not include. |
| E6 | Yes | T26a (S1, stub) and T26b (S4, real wasm). |
| Advisories | Yes | `messages` in the hidden row, with names tested before the chat scan (M49); per-callback mutants M50-M55; optional formatting callbacks not implemented; group cache key noted. |

## Brief item (2): the sweep's completeness

- **Re-render constructs.** I re-read the fork scan loop (parser.svelte.ts:2013-2170). The only place render-time text is re-scanned is `#each`, through `cursor.insertAfterCurrent`. `call` re-parses a stored body, and the call row catches it. Every other macro output is appended to the parent buffer and not re-scanned, except where that buffer is itself a `{{` or `{#` level (the dynamic and composed cases, and N2). Legacy `#}` closes run `legacyBlockMatcher` on already-evaluated text. So the closure argument's premise holds. Its row coverage does not (N2, N3).
- **Other routes I tried that the plan does catch:**
  - JSON `\/` or `\u002f` in an item (`{{\/\/ c}}`): the name normalises to something not allowlisted, so it is denied.
  - `["{{","// c}}"]` items: the name `","//c` is not allowlisted.
  - `{{{{slot}}`, `{{ {{slot}}`, `{{date{{slot::m}}}}`, `{{date::{{slot::m}}}}`: the dynamic, composed and dated rows.
  - `{#{{slot::x}}}}` inside an `#each` body: the lone `{` trips the unpaired row in the template.
  - makedict output: JSON `{` is always followed by `"` or `}`, so it never forms `{{` (checked).
- **Equality spot checks, all equal (executed engine, fork reasoned):**
  - Triple braces: `{{{user}}`, `{{{user}}}`, `{{user}}}`.
  - Non-string `#each` items, which the fork JSON-stringifies: `1.0`, `-0`, `1e21`, `1e-7`, `1.5e300`, `true`, `null`, nested arrays, and control characters escaped as `\u001f`.
  - `§`-split headers.
  - A `{#slot::x}}` body slot.
  - Role tags in `#each` items from a variable and from a literal.
- **The rows only route to the fork**, so they cannot break R3 equality. Their cost is performance (see E1). The rows are data (id, matcher, reason, shrink condition) with one mutant each and the T31 guard.

## Brief item (3): new v4 content against the critical contracts

- **durability-commit-order and dirty-dependencies (S5): holds, apart from the N3 write-merging point.**
  - The pending map is per render, commits happen only on success and before the dispatcher returns, each commit goes through `setChatVar(k, v, subject)`, and keys are caught one by one.
  - This matches the SDK's own all-or-nothing guidance (index.d.ts RCBSHost comment: a per-render buffer, read the buffer first, `undefined` resolves to the default) and its statement that a callback throw "is rethrown as-is".
  - The only `runVar` site remains `expandChatVariables`.
  - Write merging does not threaten durability, because the final merged value is the one the fork leaves (probe12b: `arr = x` on both). It only threatens routing (N3).
- **save-format (S2): holds** (unchanged from round 2: `.bin` delete beside `irisEnabled`, not in `SETTINGS_FIELDS`, full `.rtb` carries the key, no default).
- **asset-lifecycle and security-boundary (S3): holds.**
  - Chaining the check into `tauribuild` puts it before packaging in every Tauri build.
  - vite.config.ts has no `assetFileNames` or `assetsInlineLimit` override, so the asset is emitted as `rcbs-<hash>.wasm`.
  - The check compares against pin.ts, not the installed file.
- **Fallback correctness: holds.** Refusals are rethrown as-is and nothing commits on a throw. A refusal at the final flush aborts the render (index.d.ts), which supports T30's second half.

## Brief item (4): consistency with MC-15700 to MC-15709

- MC-15700 to MC-15708: consistent, as in round 2. I found no change that affects them.
- MC-15709: the plan's rows implement the ruling's listed routes. The ruling's decided outcome ("never reaches the engine ... including any `#each` string that holds an unpaired brace") is not met for an `#each` in a host-returned string (N3). The N3 fix stays inside the ruling's accepted cost (performance only), so no new ruling is needed.
- No scope-cut entry is cited.

## Maintainer questions
None. Both corrections are routing to the fork, which costs performance only and falls within MC-15709 and the plan's DC authority. Note the governance trigger instead: the third consecutive substantive REJECT on this class requires senior-advisor escalation before v5.

## Non-blocking improvements (advisory)
- **Name the `{#` treatment for the hidden row.** `{#lastmessage}}` skips the up-front name test, but the host throw still falls back with no writes (A4). This is speed only.
- **Fork-side execution in the differential.** Every fork column in rounds 2 and 3 is reasoned from source, because the worktree has no `node_modules` and the vitest config excludes `.claude/**`. The S4 test writer should add the N2 and N3 inputs to T17 and T23 first, so the fork side is executed once.

## Simpler path (advisory, MC-777)

**Where the complexity comes from.** All three rounds fail at the same structural seam. The router approximates the fork's tokeniser and the engine's re-render with text rules applied to strings in isolation. Two things lie outside any per-string rule:
- the fork's own grammar: `{#` as an opener;
- the SDK's internal state: the read cache and write merging.

**Two bounded options that remove the class rather than patch it:**
- (1) Build the router's tokeniser as a direct port of `CbsScanCursor` and the fork's opener and closer rules, so "what is a macro" is the fork's definition and not a regex. Make every `#each`-dependent rule attempt-wide (N3's fix).
- (2) Ask upstream for an SDK hook that hands each `#each` expansion to the host before it is rendered, so ingress scans exactly the text the engine will re-render. This is not a prerequisite.

A rule such as "any `{#` or any brace in an attempt that contains `#each` goes to the fork" is coarser but closes both findings with two data rows. The maintainer already accepted that kind of performance trade in MC-15709.

## Evidence

**Executed.** Node v24.19.0 with `--permission --allow-fs-read` limited to the SDK dist and the g1r3scratch folder. Inputs: SDK 0.3.2 dist, a synthetic host, `compat` mode, pinned `now` and `utcOffset` 0. No network.

| Probe | What it checks | Result |
|---|---|---|
| probe8.mjs | `{#` forms, triple braces, non-string and nested `#each` items, `§` headers | `{#// c}}`, `{#date::...}}` and `{#time::HH::0}}` differ (the `{#time}}` result also depends on the clock); the rest are equal. The `hash-each-open` row's expectation was mine and wrong: the fork gives `{{each ...}}<{{slot::v}}>{{/each}}`, as the engine does, because `slot` is doc_only (cbs.ts:2603-2608). |
| probe9.mjs | `{#` dynamic and role-tag forms, description `{#// note}}`, `{#datetimeformat}}` | All differ, as tabled in N2. |
| probe10.mjs | host-string `#each` over a variable (comment, dated, control) | Two differ; control equal. The template-level `#each` case also differs on the engine, but the plan already routes it through the template unpaired row. |
| probe11.mjs | per-render read cache | One `getChatVar` call for two reads, and a read made before the description is fetched. |
| probe12.mjs | merged writes, first version | The template literal held `}}` and broke the setvar parse on both sides, so it is invalid as a vector. It still shows only `set:arr=x` flushed. |
| probe12b.mjs | merged writes, corrected | Engine `[{{// c}}]`, only `set:arr=x` flushed. The dated variant is invalid because `::` splits setvar's arguments. |
| probe13.mjs | role tags in `#each` items | Equal (3 of 3). |

**Fork side: reasoned from source, not executed.** I read:
- parser.svelte.ts:1380-1470, :1481-1865, :1950-2189;
- cbs.ts:160-230, :361-386, :893-942, :1667-1694, :2576-2616;
- cbsScanCursor.ts (grep).

**Other reads:**
- SDK index.d.ts RCBSHost comment; index.js grep for `setChatVar`.
- package.json scripts; tauri.conf.json:3-6, :84; ci.yml:125-189; workflow grep for `tauribuild`, `tauri-action` and `tauri android build`; vite.config.ts grep; checkScriptWorkerDist.mjs grep.
- `Agents/mc/rcbssize.md` (MC-15700 to MC-15709); cbsnames.txt (173 names).

**Not verified:**
- The fork columns by execution.
- Whether a real card uses `{#X}}`. The input is reachable from any template or card field.

## Artifacts (scratch only, outside the repository)
- C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbssize/g1r3scratch/probe8.mjs, probe9.mjs, probe10.mjs, probe11.mjs, probe12.mjs, probe12b.mjs, probe13.mjs
- This report: C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbssize/gate1-r3.md

No repository writes, no git or index operations, no network. One scratch Write to probe13.mjs was blocked by a hook timeout and succeeded on retry. It was not a denial.
