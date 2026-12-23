RECOMMENDATION: stop patching the text router; ask the maintainer to choose between the Grayhall gain and strict equality (v4's own rows already send Grayhall to JS), close the date family at evaluation time through a host refusal in `utcOffset`, and narrow the comment claim to literal occurrences. Fresh Gate 1 on tiered claims.

Tags: [E] evidence (executed or source), [DC] design choice, [UP] unconfirmed proposal. Trigger: three consecutive substantive REJECTs (gates.md:100). Direction only.

## Summary
- [E] Under plan v4 the benchmark `grayhall.cbs` routes to the fork at the template scan, so the only decisive measured gain (135 vs 1,311 ms, Note 9) is already lost. No round checked this; plan A2 and the S6 Grayhall row cannot pass.
- [E] The engine produced no new difference in three rounds. Every finding was a gap in the router's own model of the grammar.
- [E] SDK 0.3.2 gives the host an evaluation-time event for the date family (`utcOffset`). Comments have none.
- Blocking caveat: the recommended path amends MC-15709 and needs a maintainer ruling before v5.

## ROOT CAUSE
1. [E] CBS has eval. A nested macro's output becomes the enclosing macro's name (parser.svelte.ts:2148-2161) and `#each` re-scans substituted text (:2098-2102). Which macro bodies get evaluated is a runtime property, so a static text router is either unsound or must reject every template that uses those channels.
2. [E] Grayhall is that class: 5 `unicodedecode` calls build `{{`, `}}` and `#` into temp vars (offsets 17, 102, 288), 208 `{{a::...}}` arrays hold macro text between those temp-var braces, and 4 `#each` blocks with computed headers (`{{#when...}}[]{{:else}}{{range::100}}{{/when}}` x3, `{{tempvar::b{{tempvar::pc}}}}`) execute it. It has 0 backslashes, 0 standalone `{#`, 0 odd brace runs, 0 comments, 0 dates.
3. [E] v4 denies it three ways: `unicodedecode` is never in `ENGINE_ALLOW` (plan-v4.md:61, :71), the header row allows only literal, single-getvar or literal-`range` headers (:63), and MC-15709 names the char-code macros. Routing is all-or-nothing per template. MC-15709's stated cost ("templates iterating JSON-object arrays") was incomplete.
4. [E] What strict routing leaves: a 200-message pass 1.9 vs 2.6 ms; the `{{user}}` x1000 ladder 1.07 vs 1.06 ms (Findings-032:10, :62). Literal macro-heavy text shows no gain.
5. [E] Eval also defeats the name allowlist: the macros Grayhall runs appear as plain text (`settempvar:f0_0:64`) with no opener to tokenise.

Question 1: a static blocklist can be made sound only by excluding eval-style templates, which is where the benefit is. By reasoning I tried seven families against v4 plus the round 3 fixes (role tags in name position, `§` headers, empty-item slot gluing, `#pure`/`#code` output in name position, single-colon dates, `{{...#}` closers, mismatched block ends) and built no bypass, so I claim no known hole. A fourth REJECT is still likely: the closure argument rests on a regex scanner agreeing with the tokenizer on every string, with no independent check, and each round found its hole by reading the tokenizer for a feature the scanner lacks.

## MISSED INSIGHT
1. [E] The engine is a faithful port; the router is the unfaithful one. Equal on engine (executed) and fork (reasoned): unclosed block at end of input gives `<abc`; unclosed `#each` gives `<{{slot::x}}`; `{{user#}` gives `{#user#}`; `{{if 1\nX#}` gives `X`; `{{/zzz}}` or `{{/}}` closes any block; stray `{{/when}}` stays literal; name normalisation; a block inside an argument (12 of 12). Round 3's `{#// c}}` and `{#date::...}}` outputs show the engine opens on `{#` as the fork does: N2 was a scanner gap.
2. [E] The engine differences are a short list of matcher semantics, not grammar:
   - `//` prefix: fork returns `''` (parser.svelte.ts:1400-1402); engine keeps the text, in `compat` and `panpka` mode.
   - timestamp unit: `{{date::YYYY::1700000000}}` calls `utcOffset(1700000)` and prints 1970; the fork multiplies by 1000 (cbs.ts:224-230).
   - not in the brief, format token re-read: engine `{{date::YYYY MMMM ...}}` in April gives `2026 PMpril`; the fork formats in one pass and its test expects `April` (dateTimeFormat.ts:1-39, dateTimeFormat.test.ts:13). A format-only date differs too.
3. [E] Evaluation-time tap for dates. Every date, time or datetimeformat evaluation with a non-empty format called `utcOffset` (26 forms traced). With the host throwing there, the render aborted for: literal, `{#` opener, host text, `#each` over a cached variable with glued braces (the N3 case), JSON `\u007b` escapes, char-code braces, composed name, dynamic name, timestamp from a variable. `unixtime`, `isotime`, `isodate`, the idle and message-time macros never call it. The plan already uses this pattern for hidden messages; it holds however the text was produced.
4. [E] No tap for comments or unknown names: 0 callbacks for `{{// c}}`, `{{zzz}}`. An output check is not a closure: `{{length::{{// c}}}}` gives 8 (fork 0) and leaves no `{{//`.

## RECOMMENDED STRATEGY
Question 2:
- (a), (b): arguable as closed, cost 100 % of the Grayhall gain. Only if strict equality is chosen.
- (c): yes for dates (refuse, do not emulate). No for comments in 0.3.2 (index.d.ts:66-134 has no macro hook; pre-stripping is the same text model).
- (d): needed for comments only. Recommended, as a ruling.
- (e): worth sending, not a prerequisite. (f): the rational choice if strict equality is kept.

v5 [UP until the ruling]: replace I6's universal sentence with three claims.
- Tier A, evaluation-time refusals, sound for any text route: unsupported keys, hidden messages, write rule, re-entry (existing), plus `utcOffset` always throws `HostRefusal('date-family')`. Undated `{{date}}`/`{{time}}` then also render on JS (performance only). A literal date-name pre-route stays only to avoid wasted attempts.
- Tier B, literal rows, claim limited to text as written in the template and host strings: substrings `{{//` and `{#//`; an opener directly followed by an opener or role tag; `call`/`#func`; names failing the differential. Auditable by inspection.
- Tier C, recorded limitation (maintainer ruling): a difference with no tap that a template assembles at render time takes the engine's result. Known member: the comment stays visible as text, as upstream renders it. [UP] The designer checks whether `#func`/`call` state on a reused options object belongs here. Backstop, not closure: refuse when the output or a written value contains `{{//`.
- Drop the char-code, header, unpaired, escape and composed rows. Replace the allowlist argument for assembled code with a differential over the whole name table (173) plus a seeded generative differential covering eval channels, `{#` openers and char-code macros.
- [DC] This is the gates.md:100 mechanism change: bounded (rcbs/route.ts, host.ts; callers and stored format unchanged), maintainer approval, then a fresh Gate 1 with the streak reset. N1 to N3 and these probes become reproducers.

Question 3:
- [E] Data integrity: no finding in three rounds; S5 commit order, dirty marks and all-or-nothing fallback hold (gate1-r3.md:150-160).
- [E] Output cosmetics: F1 is reachable by ordinary cards and stays fixed (Tier A, Tier B). N1 to N3 need text written to defeat the router.
- [E] One persisted path: a prompt `runVar` render writing a value derived from an assembled comment (for example its length) to a chat variable. It is the card's own script state, not a format or durability effect.
- [DC] Equality is a correctness bar (R9), so relaxing it for a named case is the maintainer's call. "Do not patch indefinitely" and "simplify the product when gates loop" support asking now: opt-in, off by default, collapsed Experimental section, no release.

Question 4, maintainer questions (separate asks):
1. "The rules chosen in MC-15709 also send the Grayhall benchmark to the JS parser, so the measured speed-up is lost. Which do you want?"
   - Recommended, keep the speed-up: dates always render on JS; a comment written in a card or template renders on JS; a comment a template builds while rendering stays visible as text, as upstream shows it. Known limitation; amends MC-15709 and exempts this case from MC-15708 rule 1.
   - Keep strict equality: v5 applies the round 3 fixes; Grayhall-class templates stay on JS; measured gain elsewhere is about 0.7 ms per 200 messages.
   - Not in this ticket, build later: hold #2794 until RapidCBS offers a comment option or hook.
   - Never: drop the experiment.
2. "Send this request to the RapidCBS author?" Recommended yes; outward, so the maintainer sends or approves it. [UP] "Request: let a host see tags the engine keeps as written. A host that falls back by throwing from a callback can catch date and time through `utcOffset`, but nothing fires for `{{// ...}}` or an unknown tag. An optional `onKeptTag?(body, args): string | undefined` (string replaces, `undefined` keeps, throw aborts), or a render option `comments: 'keep' | 'strip'`, would remove the need to scan text."

Next gate scope [DC]: the brief states the tiers; a finding is substantive only if it (i) breaks a Tier A or B claim as worded, (ii) shows an engine difference not on the recorded list (then MC-15708), or (iii) touches writes, commit order or fallback. A new route to a recorded Tier C limitation is not a finding. Valid only once question 1 is a Kind: product ruling.

## NEXT INVESTIGATION
1. Execute the fork column for these probes in the S4 differential. Equal: Tier B stands. A tokenizer shape differs: new engine difference under MC-15708.
2. Tap liveness (all tokens, `:`-prefixed format, format over 300 characters). Every non-empty format calls `utcOffset`: Tier A holds, keep it as a guard on each SDK bump. A silent differing path: literal row plus record.
3. Whole-table differential incl. `unicodedecode`, `a`, `tempvar`, `settempvar`, `#when`, `range`. All equal: re-measure Grayhall through the real router. An unequal name with no tap: Grayhall stays on JS and question 1 reopens.
4. If strict equality is kept: measure one heavy non-eval card first. No gain: recommend deferral.

## DO NOT
- Apply round 3's two closure rules and resubmit: the universal claim stays and Grayhall stays on JS.
- Write the hash-open row as substring `{#`: `{{#when` and `{{#each` contain it (46 in Grayhall), so every block template would go to JS.
- Spare undated dates by comparing `utcOffset(t)` with the last `now()`: format-only dates differ and share that call pattern, and a template can replay the `x` token as a timestamp.
- Remap timestamps through `utcOffset` to imitate seconds: `X`, `x` and the token re-read still differ.
- Re-ask MC-15709 as a general "accept engine behaviour": the ask is comments assembled at render time, with the Grayhall evidence.
- Send the upstream request without the maintainer.

## UNCERTAINTY
- Fork columns are reasoned from source, not executed (no `node_modules` in the worktree), except `April`, a tracked test expectation.
- The fourth-round forecast is inference; the Grayhall routing fact is not.
- Grayhall is one benchmark; whether real heavy cards are eval-style is unmeasured (Findings-032:127).
- Tap evidence is black-box on 0.3.2; hence the guard. #2725 was not read (no network).

## Evidence
Executed with Node `--permission`, reads limited to the SDK dist, `advscratch` and the harness assets; 0.3.2 `compat` unless noted; synthetic host, pinned clock, no network. All under `C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbssize/advscratch/`:
- `adv1.mjs`: 12 tokenizer shapes; comment as argument; date callbacks.
- `adv2.mjs`: date-family trace (26 forms); refusal across 9 routes. Its JSON-escape case was invalid (the shell collapsed backslashes); redone in adv3.
- `adv3.mjs`: 0 callbacks for comments and unknown names; `panpka` mode; refuse-every-`utcOffset` incl. real `\u007b` escapes; Grayhall runs on the engine (85 ms PC, 38 reads, 38 writes, no date callback).
- `count2.mjs`, `peek.mjs`, `count.mjs`: Grayhall counts and header shapes (`rcbs032/harness/assets/grayhall.cbs`, 231,535 B); count.mjs's backslash figure is wrong for the same shell reason, count2.mjs corrects it.
Read: plan-v4.md, gate1-r3.md, `Agents/mc/rcbssize.md`, index.d.ts, parser.svelte.ts:1392-1470, :1481-1540, :1892-2189, cbs.ts:218-230, :1660-1694, dateTimeFormat.ts, Findings-032, gates.md:17, :100, :224-226.
