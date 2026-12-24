Gate 1-passed design for #2794 (PR claude/rcbssize). Gate 1 on v6 returned [EDITORIAL] (gate/gate1-v6.md); v7 applies exactly its E1-E4 (closed by doc-verifier, gate/docverify-1.md); v8 adds the SYMBOL_NAMES fix from the orchestrator's post-Gate-1 source check (checked, gate/docverify-2.md). Orchestrator disposition (editorial, from docverify-2): the symbol-name backstop match also accepts a single `:` after the name, as the fork splits on one colon. Gate records referenced below by scratch file name are copied under `Agents/stages/2794/gate/`; executed probes stayed in session scratch and are not in the repository.

# Design v8: opt-in RapidCBS engine (#2794), design for build stages

Base: worktree `C:/Projects/RisuAI/.claude/worktrees/rcbssize` at 7dfc6d03f; paths are relative to it.

Tags:
- **[MR MC-n]** maintainer ruling.
- **[DC]** design choice (orchestrator-settled where marked).
- **[E]** executed evidence from a named probe.
- **[UP]** unconfirmed proposal: recorded for a later decision, not part of the design.

Nothing was run by the designer. Every test is DESIGNED, NOT DEMONSTRATED.

History:
- v5 was the mechanism change after the three-reject escalation (gate1-r3.md, advisor-1.md, `advscratch/`). It introduced three tiers under MC-15780, which supersedes MC-15709 in its whole scope.
- v6 answers the fresh Gate 1 on v5 (gate1-v5.md, probes in `g1v5scratch/`). It:
  - records D-5;
  - narrows Tier A to timestamps that are finite and in range;
  - makes the date pre-route correctness-bearing;
  - generalises the comment backstop into a kept-registered-tag backstop;
  - records the consumed D-5 residual as Tier C under MC-15783;
  - applies editorial F2-F5.
- Everything else accepted in rounds 1-3 and on v5 is kept.
- v7 applies the Gate 1 re-check on v6 (gate1-v6.md, [EDITORIAL], probes in `g1v6scratch/`), E1-E4 only:
  - the exact list of fork keep cases;
  - the doc_only exclusion from the backstop's name set;
  - a test and a mutant pinning the backstop before the commit;
  - wording and test details.

  There is no other behavioural change.
- v8 is v7 plus one fix from the orchestrator's post-Gate-1 source check of cbs.ts: the backstop and its guards cover the symbol names (`SYMBOL_NAMES`). Nothing else changed.

## Summary
- [MR MC-15700..15702] The engine is opt-in and off by default, with an all-or-nothing JS fallback. Prompt builds and chat display are eligible behind one setting; v3 plugin and Lua parses always use JS.
- [MR MC-15705, MC-15706] 64 MiB budget; silent in-memory cache and session breaker.
- [MR MC-15780, MC-15782, MC-15783] The Grayhall speed-up is kept:
  - Date-family evaluations render on JS, or are shown equal.
  - A comment or an out-of-range date written as text in a template or host string renders on JS.
  - A kept tag that is visible in the output or written to a variable falls back.
  - The recorded limitation covers three cases: a comment a template assembles while rendering, a value written from that comment, and an assembled out-of-range date consumed by another macro. These are exempt from MC-15708 rule 1 for those cases only.
- [DC] Three claims replace the single routing claim:
  - Tier A: refusals at evaluation time, sound for any route the text took.
  - Tier B: literal rows, claimed only for text as written.
  - Tier C: the recorded limitation, behind a kept-registered-tag backstop on the output, pending values and written values.
- The superseded MC-15709 rows are dropped. Two differentials replace them: the whole name table enumerated from the live registry, and a seeded generative differential.
- [DC] Writes, commit order, fallback and the seam are unchanged from v4. Stages are S1-S6: only S5 changes commit order and dirty marks, and S3 takes the senior-advisor challenge.

## Requirements and scope
- **R1** [MR MC-15700, MC-15703] One checkbox in Advanced > Experimental, shown only when `useExperimental` is on, off by default.
  - The label names the engine and says it is experimental.
  - Absent means off.
  - When off, the fork handles every render and no engine code or wasm is fetched.
- **R2** [MR MC-15700] When on, eligible renders try RapidCBS 0.3.2 in `compat` mode. Any engine throw or host refusal re-renders the whole template with the fork from the original state: no pending write is committed and the options are restored.
- **R3** [DC] For every render that is not refused, engine output and final variable state equal the fork's, except for the recorded differences below, each handled by its tier.
  - Proved by the whole-table and generative differentials with executed fork columns.
  - These also cover legacy `{#...#}` blocks, the `{#X}}` macro-call form and the `<user>`/`<char>`/`<bot>` role tags.
- **R4** [MR MC-15700] A fixed SDK (#40) is a version bump:
  - new pin values;
  - re-run both differentials, the `utcOffset` tap guard (including the D-5 boundary) and the registry count guard;
  - no adapter change.
- **R5** [MR MC-15701, MC-15702] Eligible: prompt-build parses and chat-display parses (the buildDisplayParseOptions sites and display-mode processScript `<cbs>` parses). Never eligible: the v3 plugin API (v3.svelte.ts:1675) and Lua (scriptings.ts:550, :1076, :1124, :1215).
- **R6** [MR MC-15704] `.bin`: left out silently. Full `.rtb`: carried. Settings-only `.rtb`: not carried. [MR MC-350] No migration.
- **R7** [MR MC-15707] A new, unprotected third-party notices file, linked from the help text. Legal.svelte is untouched.
- **R8** [MR MC-15780, MC-15783, brief] `{{date}}`/`{{time}}`/`{{datetimeformat}}`, dated or undated:
  - Each evaluation calls `utcOffset` and is refused (Tier A), or is shown equal (empty format, or a format over 300 characters).
  - Exception D-5: a timestamp that is non-finite or larger than 8.64e18 in magnitude.
    - Written as text: renders on JS (Tier B).
    - Visible or written: falls back through the backstop.
    - Assembled and consumed by another macro: the recorded limitation (Tier C, MC-15783).
  - A `{{// ...}}` comment written as text in the template or a host string renders on JS (Tier B).
  - A comment assembled during the render stays visible as text, unless the backstop sees it (Tier C).
  - These remain open upstream-vs-fork questions and are never called fork bugs.
- **R9** [MR MC-7895] Speed and memory bars are soft. Equality outside the recorded list, and no write loss, are binding.
- **R10** [MR MC-15780] Grayhall-class templates keep the engine: those that construct macros at render time through `unicodedecode`, temp vars, computed `#each` headers and `#when`. A2 and S6 prove it through the real router.

Recorded engine-difference list. It is closed: anything else is a reopen trigger under MC-15780 and MC-15708.

| # | Difference [E] | Tier handling |
|---|---|---|
| D-1 | `//` prefix: the fork returns `''` (parser.svelte.ts:1400-1402); the engine keeps the text, in both `compat` and `panpka` mode (adv3.mjs) | literal: Tier B; visible or written: backstop; consumed when assembled: Tier C [MR MC-15780, MC-15782] |
| D-2 | timestamp unit: `{{date::YYYY::1700000000}}` gives 1970 on the engine and 2023 on the fork (the fork reads seconds, cbs.ts:224-230) | Tier A |
| D-3 | format tokens re-read: in April, engine `{{date::YYYY MMMM ...}}` gives `2026 PMpril`; the fork formats in one pass (dateTimeFormat.ts:1-39; dateTimeFormat.test.ts:13 expects `April`) | Tier A |
| D-4 | options-object state: the engine never writes `functions` or a nested `callStack` to the caller's options (Findings-032:35 T1/T2) | the dispatcher mirrors the outer increment (S1); options rows for preset state (Tier B); not observable at eligible sites, which build fresh options (gate1-r1 F6) |
| D-5 | non-finite or out-of-range date timestamp: when `|timestamp|` > 8.64e18 or is non-finite (`Infinity`, `1e309`, a nested `{{pow::10::400}}`, a variable), the engine makes no callback and keeps the tag (`{{date::YYYY::Infinity}}`; a written value `{{date`). The fork prints `NaN` for numeric tokens and keeps the tag only for month and weekday names, where its formatter throws a RangeError (g1v5 p2, p3, p9) | literal or in host text: Tier B date pre-route (correctness-bearing); visible or written: backstop; assembled and consumed by another macro: Tier C [MR MC-15783] |

User workflow [MR MC-15703 + DC]:
1. Tick the RapidCBS checkbox in Experimental.
2. The next eligible render starts a background load; renders use the fork meanwhile.
3. Output is unchanged apart from Tier C, and faster on macro-heavy cards.
4. Unticking drops the instance, at once or when an in-flight load resolves.

Known limitations:
- The first renders after enabling use the fork.
- These templates render on the fork: those using a date macro, a literal comment, `call`/`#func`, or a name that failed the differential.
- A comment, or an out-of-range date, that is built during the render and consumed by another macro uses the engine's result [MR MC-15780, MC-15783].
- An intrinsic failure, or a kept tag in the output or a written value, keeps that template on the fork for the session.
- A tripped breaker keeps the engine off until restart or re-toggle.
- Triggers, Lua, plugins and the studio keep the fork.
- Fallbacks are silent [MR MC-15706].

## Approach and stages
### S1 Dispatcher seam [DC] (unchanged from v4)
- In parser.svelte.ts, move the body of `risuChatParser` (:1892-) into an internal `forkChatParser`.
  - The exported `risuChatParser` keeps the MEASURE branch (:1910-1912), then calls `dispatchParse(da, arg)`. In S1 that always calls `forkChatParser`.
  - Re-point `{{call::}}` (:2144) and the cbs.ts injection (:1364; 13 nested calls at cbs.ts:368-519 and :1631) to `forkChatParser`.
  - `decodeStyleContent` (:1296) passes no options, so it dispatches to the fork.
  - `measuredRisuChatParser` (:1878-1889) forwards the caller's `arg`, so in MEASURE builds a marked call dispatches once through it (E4).
- First step (F2): when `typeof da !== 'string'`, call `forkChatParser(da, arg)` before any scan, cache lookup or attempt. This keeps T-A6 (identityFastPath.test.ts:162-164); the SDK would return `""` (index.js:351-353).
- Extract the chara resolution (:1913-1949) into a shared pure helper.
- Arg discipline:
  - Snapshot `callStack` and `functions`.
  - The engine path applies the fork's increment and `> 20` refusal (:1951-1955) to the caller's object, and passes `{...arg}` to the engine.
  - The fallback restores both fields, then runs `forkChatParser(da, arg)` on the caller's own object. A clone would break T-A3/T-A4 (identityFastPath.test.ts:129-152).

### S2 Setting and persistence [MR MC-15703, MC-15704] (unchanged)
- Add `Database.rapidCbsEngine?: boolean` near `useExperimental` (database.svelte.ts:1127), with no `prepareDatabase` default (the irisEnabled pattern, :1083). Effective on = `useExperimental === true && rapidCbsEngine === true` (lorePlus precedent, index.svelte.ts:1595).
- Add a row in advancedSettingsData.ts (pattern :138-207) and in the shell section `adv.experimental` (advancedShellSettingsData.ts:186-198).
  - Its `setValue` calls the loader's `sync()` (S3).
  - The help text links `THIRD_PARTY_NOTICES.md`.
  - en.ts plus the 7 locales, written by the translator role; localeParity passes [MR MC-058].
- `.bin`: `delete plain.rapidCbsEngine` beside irisEnabled (backuplocal.ts:390-391), silently.
- The key is not in `SETTINGS_FIELDS` (settingsFields.ts:103-112). A full `.rtb` carries it (rtbBuiltinIrisRestore.test.ts:69-109, rtbPersonaRoundTrip.test.ts:62-96).

### S3 Dependency, asset, integrity, notices, loader [DC orchestrator Q7, Q10; MR MC-15707] (unchanged)
- **Dependency.** package.json gets `"@panpka/rapidcbs": "0.3.2"`, exact, with the lockfile. The 3-day `minimumReleaseAge` (pnpm-workspace.yaml:3) is respected. `import url from '@panpka/rapidcbs/rcbs.wasm?url'` bundles the wasm as glue.wasm is bundled (scriptings.ts:5, :1648-1657): offline, never from a CDN.
- **Pin.** `src/ts/parser/rcbs/pin.ts` holds:
  - the version;
  - the wasm sha256 (9085eef7...28cc0, in full in Findings-032:18);
  - the length, 483,454;
  - the names of the 18 `env.*` imports and the 6 exports.
- **Loader.** `rcbs/loader.ts` has the states `off | loading | ready | failed | tripped`, plus `lastEffective` (E2).
  - `failed` is an init failure; `tripped` is the breaker. Both use the fork until restart or re-toggle.
  - On a change, `sync()` clears the cache and the breaker [MR MC-15706].
  - On off, it calls `dropPanpkaRcbs()` [DC Q10]. When that returns `false` during init (index.js:319-321), the init resolution re-checks and drops (F7).
  - Every dispatch calls `sync()`, and so does the S2 row's `setValue`. A `.rtb` restore reloads the page.
  - `ensureLoaded()` runs `import('./engine')` then `initPanpkaRcbs(url, host)`. No render ever awaits it.
- **Dist check.** `util/checkRcbsDist.mjs` checks that:
  - dist holds exactly one `rcbs-*.wasm`;
  - its sha256 equals pin.ts, which covers the import list;
  - only the lazy engine chunk references it;
  - there is no Blob URL.

  `tauribuild` becomes `vite build && node util/checkRcbsDist.mjs` (E1). Because tauri.conf.json:4 uses it as `beforeBuildCommand`, every Tauri build, release ones included, checks what it packages. ci.yml gains the same step after :150-151.
- **Notices.** `THIRD_PARTY_NOTICES.md` at the repo root [DC location]: package, version, GPL-3.0-or-later and a source link. CSP is null (tauri.conf.json:84); a future CSP needs `script-src 'wasm-unsafe-eval'`.

### S4 Display engine, tiers, display differentials [DC; MR MC-15701, MC-15705, MC-15706, MC-15780, MC-15782, MC-15783]

**Host** (`rcbs/host.ts`). The callbacks reuse the fork's helpers:
- `resolveTargetContext`, as at cbs.ts:260;
- the persona through the subject's chat (cbs.ts:263-264, :297, :420);
- `isCharGroup` from the S1 helper.

It implements `utcOffset` (Tier A). It does not implement `toLocaleTime`, `toLocaleDate`, `now` or `random`; the SDK defaults apply, as the fork uses Date and Math.

**Tier A: evaluation-time refusals.** These hold however the text was built, because the host sees the evaluation itself.
- Unimplemented keys throw `HostRefusal('unsupported')` (index.d.ts:1-3, :106-114).
- Hidden messages, the greeting and no-chat (S5).
- The write rule: `write-not-allowed` unless the render is a prompt-group `runVar && !rmVar` render (F3); `no-write-target` (F4).
- Re-entry (F8).
- `utcOffset` always throws `HostRefusal('date-family')` [MR MC-15780].

[E] Which date-family evaluations reach the tap:
- **Tapped.** Every date, time or datetimeformat evaluation with a non-empty format of at most 300 characters calls `utcOffset`, when its timestamp is absent, or finite and at most 8.64e18 in magnitude. Probes: adv2 (26 forms); g1v5 p1 (47 forms with both openers, including `X`, `x`, `A`, `:`-prefixed and single-colon forms, and NaN, hex, exponent and fractional timestamps); g1v5 p9 (bisection of the boundary).
  - The refusal aborted the render on every route probed: a literal date, a `{#` opener, host text, `#each` over a cached variable with glued braces (N3), JSON `\u007b` escapes, char-code braces, composed and dynamic names, and a timestamp from a variable (adv2, adv3).
- **Undated forms** [E g1v5 p1]. `{{date}}`, `{{time}}` and `{{datetimeformat}}` tap with both openers and every spelling: `DATE`, `Date::`, `date_time_format`, `date-time-format`, ` date `, `da te`, `TIME`, `time_`.
- **Empty or over-long format.** An empty format, or one over 300 characters, makes no call. It returns `''` on both engines (g1v5 p1, with the fork's formatter executed), so the output is equal.
- **D-5 is the exception.** A non-finite or over-range timestamp makes no callback. Its handling is in Tier B, the backstop and Tier C below.
- **Not date-family.** `unixtime`, `isotime`, `isodate`, idle and message-time macros never call `utcOffset`. The wasm data section names no other date-family macro (g1v5 F1 evidence), and the whole-table differential covers these macros.

**Tier B: literal rows** (`rcbs/route.ts`). These are claimed only for text as written in the template and in host strings at ingress. They are data rows, each with an id, a matcher, a reason and one mutant.

| Row | Matches |
|---|---|
| comment | the substring `{{//` or `{#//`. There is no bare `{#` row: `{{#when` and `{{#each` contain `{#`, 46 times in Grayhall |
| opener-chain | an opener (`{{` or `{#`) directly followed by another opener or by a role tag `<user>`/`<char>`/`<bot>` (any case) |
| call | the name `call` or `#func` after either opener |
| denied-name | a name after either opener that failed the whole-table differential, normalised like the fork matcher (parser.svelte.ts:1407-1415); empty until T33 runs |
| date pre-route | the name `date`, `time` or `datetimeformat` after either opener. **Correctness-bearing** for D-5: a literal or host-text date with a non-finite or over-range timestamp, including a nested argument or a variable timestamp, is refused here, so it never reaches the engine and cannot be consumed there. For other dates it only saves a wasted attempt |
| hidden pre-route (S5) | the names `lastmessage`, `history` and `messages` after either opener, in a marked prompt render whose resolved chat has a hidden message. Names are tested first. Performance only: the throws carry correctness |
| options | template only: `db`, `var`, `functions`, `tokenizeAccurate`, or `callStack > 0` on entry (F6) |

Ingress for Tier B covers:
- the template, before the attempt;
- every string a host callback returns: `getText` for all keys, `getListItem` for all keys, `getChatVar` store values and `getGlobalVar`.

A hit throws `HostRefusal('host-text')` with the stage `template` or `ingress`. It is never cached. The name tokeniser treats `{#` as an opener exactly as `{{` (parser.svelte.ts:2015-2023; gate1-r3 N2).

**Kept-registered-tag backstop** (`rcbs/backstop.ts`; [DC], replacing v5's comment-only backstop, adopted from gate1-v5's improvement).
- **Where it runs.** On the engine output, on every pending value, and on every value passed to `setChatVar`.
- **What it does.** It finds each `{{` and `{#`, then reads the body.
  - The name ends at the first character outside `[\p{L}\p{N}\s_-]`, or at the end of the string (gate1-v6 E4.1). So `::`, `:`, `}}` and `]` all end it, and both the written value `{{date` and the display output `[{{date]` count.
  - The name is normalised as the fork matcher normalises it: `toLocaleLowerCase`, with `[\s_-]` removed (parser.svelte.ts:1415).
  - It refuses with `HostRefusal('kept-tag')`, stage `backstop`, when any of these holds:
    - the body starts with `//` or `? `;
    - the normalised name resolves in the fork's `matcherMap`;
    - the body starts with one of the block names `blockStartMatcher` accepts;
    - the opener is followed directly by a `SYMBOL_NAMES` entry and then `}}`, `::` or a single `:` (the fork also splits on one colon).
- **Where the name set comes from** [DC; gate1-v6 E2]. The set is the names the fork's `matcherMap` resolves after its normalisation.
  - `initMatcher` skips the 30 `callback: 'doc_only'` registrations (parser.svelte.ts:1352-1355), so they are excluded:
    - the asset display macros: `asset`, `emotion`, `audio`, `bg`, `bgm`, `video`, `video-img`, `image`, `img`, `path`, `inlay`, `inlayed`, `inlayeddata`, `source`;
    - `//`, `?`, `call`, `arg`, `slot` and `position`;
    - the block names.
  - The fork keeps these tags for later stages, and the engine keeps them equally (gate1-v6 q1).
  - S4 adds two read-only exports to parser.svelte.ts: `isRegisteredCbsName(name)`, which reads `matcherMap` after `initMatcher()` (:1341-1360, :1417), and a `CBS_BLOCK_NAMES` constant beside `blockStartMatcher`.
  - **`SYMBOL_NAMES`** [DC; orchestrator source check, post-Gate-1]. Some registrations that are not doc_only have names the letter/digit tokeniser cannot see:
    - the aliases `(` (debo, cbs.ts:1545), `)` (debc, :1554), `<` (deabo, :1563), `>` (deabc, :1572) and `;` (:1590);
    - the name `__` (:2357), which normalises to the empty string.

    `rcbs/backstop.ts` holds them as an explicit, source-derived constant `SYMBOL_NAMES`, and the backstop matches each one as an exact body (above). T31 guards the constant against the source.
    - By source reading, the fork's lookup turns `__` into the empty string, which the raw `matcherMap` key `__` does not match (parser.svelte.ts:1358, :1415-1417). T33's executed fork column settles whether `{{__::…}}` resolves; the backstop includes it either way.
    - False positives cost speed only. A body that is exactly one of these symbols and is kept by both engines refuses, and the fork renders the same output.
  - The set is never taken from the T33 capture list, because that list includes the doc_only registrations. Taking it from there would send every display holding `{{img::…}}`, `{{asset::…}}`, `{{inlay::…}}` or `{{emotion::…}}` to the fork.
- **What it covers.** One rule covers D-1 and D-5, visible or written (`[{{// c}}]`, `{{date::YYYY::Infinity}}`, `y={{date`), and any future difference where the engine keeps a registered tag.
- **Unknown names are not in the set.** The fork keeps an unknown name as text, and so does the engine (adv3: 0 callbacks, equal).
- **False positives cost speed only** (gate1-v6 E1). These fork keep cases also refuse, and the fork then renders the same output. The engine column was executed in q1; the fork column is reasoned from source.
  - `#pure` bodies, for example `{{#pure}}{{getvar::x}}{{/pure}}`.
  - `setvar`, `addvar` and `setdefaultvar` in a render with neither `rmVar` nor `runVar`. The callbacks return `null` (cbs.ts:916-957), and the engine also keeps the tag.
    - This covers every non-`runVar` prompt-build parse that uses them, such as a description or a lorebook entry.
    - These stayed on the engine under v5 and fall back under v6 and v7.
  - A macro cut off at the end of the input, for example `a{{getvar::x`, which the fork rebuilds with `{{` (parser.svelte.ts:2182-2188). This covers every streamed prefix that ends inside a registered macro.
  - Glued-brace text the fork prints without evaluating it. For example, g1v5 p3 `tempvar-glue-var` gives `{{date::YYYY::null}}` on both engines.
  - Near-miss block names and a bare `#func`, for example `a{{#codex}}b` and `a{{#func}}b`. The fork keeps them, because `blockStartMatcher` returns `nothing`.

  These fork keep cases do not refuse, because their output holds no opener or their name is not in the set:
  - `#puredisplay`, whose output is `\{\{user\}\}` (parser.svelte.ts:2113-2114);
  - `#escape`, which outputs private-use characters (`risuEscape`, parser.svelte.ts:236-246; q3);
  - the doc_only names;
  - `call` with no function, which is equal on the engine (q1). The Tier B call row routes it anyway.
- **Grayhall cost** [E gate1-v6 q2]. In display options and on the `runVar` message path:
  - its output holds no opener, and 0 of its 38 written values contain `{{`, so the backstop is silent;
  - S6 confirms this on the real file through the app;
  - the S6 prompt-build row and T35's prompt-time writes use the `runVar` message path (`expandChatVariables`, index.svelte.ts:592), as A3 does.

  A non-`runVar` prompt parse of a Grayhall-like template keeps `{{setvar` and falls back at the backstop (q2, `name:setvar`). This is by design, and costs speed only.
- **Caching.** `kept-tag` refusals are cached, keeping that template on the fork for the owner this session (speed only).
- **Not a closure.** It cannot see a kept tag consumed by another macro, nor a write the engine merged away (probe12b).

**Tier C: recorded limitation** [MR MC-15780, MC-15782, MC-15783]. These cases take the engine's result, as upstream renders them:
- **A comment assembled while rendering.** Built through `#each` re-rendering, name construction, char-code macros, escapes or glued braces, and consumed by another macro: `{{length::{{// c}}}}` gives 8 on the engine and 0 on the fork (adv1).
- **A chat-variable value written from such a comment**, for example its length [MR MC-15782]. A written value that itself contains `{{//` still falls back through the backstop.
- **An assembled date with a non-finite or over-range timestamp, consumed by another macro** (g1v5 p3 `consumed-escape`: 6 on the engine, 3 on the fork), and a chat-variable value written from it [MR MC-15783]. The value is covered by MC-15783's accepted risk, "the card's own chat variables". A written value that itself contains a registered tag still falls back through the backstop.
- **An assembled no-argument `getglobalvar`** [MR MC-15821]. Built at render time, it renders `null` on the engine and keeps the tag on the fork; the written-out forms are routed by the `denied-name` row.

Accepted risk, from those rulings: output and the card's own chat variables only; no effect on save format, commit order or fallback. The reopen and review triggers are those of MC-15780.

**`#func`/`call` and the reused options object** (unchanged from v5; accepted on v5).
- Literal `call`/`#func` stay Tier B rows.
- Preset state (`functions`, `callStack > 0`) stays a Tier B options row (F6).
- An assembled call is not Tier C: it leaves no state the caller can see at eligible sites (D-4).
- A difference in depth limit found by T34 would be a new engine difference, and so a reopen trigger.

**Display marker.** An optional `engineGroup?: 'display'` in `buildDisplayParseOptions` (displayParseOptions.ts:14) and on `'editdisplay'` processScript parses, which come only from ParseMarkdown (parser.svelte.ts:939).

**Engine** (`rcbs/engine.ts`).
- An attempt is `rcbsChatParser(da, {...arg, compat: 'compat', budget: {alloc: 64 MiB}})` [MR MC-15705].
- It returns either the output and pending map, or a refusal record `{kind, stage}`, where the stage is `template`, `ingress`, `evaluation`, `backstop` or `engine`. Tests read the stage. Production uses it only in the MEASURE counters.
- Re-entry: a dispatch during an attempt sets `abandoned` and throws `HostRefusal('re-entry')`. The outer result is discarded and the fork renders from the original state.

**Negative cache** [MR MC-15706; DC parameters].
- Key: the group, an FNV-1a 53-bit template hash, the length and the owner id. For a group chat the owner is the group; this is for performance only.
- Cached: engine error, `unsupported`, `write-not-allowed`, `kept-tag`.
- Never cached: `host-text`, `date-family`, hidden, greeting, no-chat, no-write-target, re-entry.
- LRU 256. Cleared on toggle, on a budget change and on reload.

**Breaker** [MR MC-15706; DC thresholds]. 3 engine errors in 10 minutes set `tripped` and call `dropPanpkaRcbs()`.

**Diagnostic** [DC Q8]. Counters, never persisted or sent, in MEASURE builds only.

**Differentials** (executed fork columns):
- **T33, whole-table differential.**
  - Names are enumerated at test time, not from a scratch list: the registry, through `registerCBS` (cbs.ts:232) with a capturing `registerFunction`, takes each name and alias. `CBS_BLOCK_NAMES` adds `#if`, `#if_pure`, `#when` (the space and `::` forms), `#pure`, `#pure_display`/`#puredisplay`, `#code`, `#escape` (and `::keep`), `#each` (with `::keep` and `as`), `#func` and `:else`.
  - `#when` is tried with every operator `blockStartMatcher` accepts (parser.svelte.ts:1514-1682): `not`, `keep`, `legacy`, `and`, `or`, `is`, `isnot`, `var`, `toggle`, `vis`, `visnot`, `tis`, `tisnot`, `>`, `<`, `>=`, `<=`, and the default branch.
  - Each name is tried under both openers.
  - Argument shapes come from a fixed vocabulary: empty, text, JSON arrays and objects, braces, role tags, nested macros. Numbers in the vocabulary: `0`, `-0`, `NaN`, `Infinity`, `-Infinity`, `1e309`, values just below and just above 8.64e12 and 8.64e18, hex, exponent and fractional forms.
  - Each case runs in display, display-script and prompt options, with a pinned clock and pinned `random`.
  - The cases explicitly include `unicodedecode`, `u`, `a`, `tempvar`, `settempvar`, `range`, `?`, `xor`, the `SYMBOL_NAMES` entries `(`, `)`, `<`, `>`, `;` and `__` (each as `{{X}}`, `{{X::a}}` and `{{X:a}}`), and unknown names.
  - Engine-only names, found as strings in the wasm data section or in the SDK README, are added as cases.
  - A name that differs, and whose difference is off the recorded list, goes to `denied-name` with its case and is reported, which is a reopen trigger.
- **T34, seeded generative differential.**
  - Templates come from a grammar over the eval channels: names built from nested output; `#each` with computed headers over temp vars and variables; char-code macros building braces; `{#` openers; role tags; glued braces; escapes; and timestamps drawn from the T33 number vocabulary.
  - Each template runs through the real router (engine or fallback) against the fork.
  - A mismatch passes only when the generator tagged the case as a Tier C shape: an assembled comment that is consumed or written from, or an assembled D-5 date that is consumed. Any other mismatch fails.
  - It is capped per test under the 20 s `testTimeout` (vitest.config.ts:44). A long run is opt-in by env variable. Seeds are recorded.
- **T17, display differential** (v4 scope kept).
  - Display and display-script options, truncated prefixes (streamingSafe.ts:307), group speakers, and the persona on a non-selected chat.
  - Card fields with literal comments and dates; legacy blocks and role tags.
  - Every probe vector from rounds 1-3, from the advisor, and from g1v5 p1-p9, so each reasoned fork column is executed once.
  - A fork column that disagrees with the reasoned one reopens the tier assignment for that case.

### S5 Prompt engine and prompt differential [DC; MR MC-15701] (v4, with the backstop on writes)
- **Prompt marker.** An optional `engine?: 'prompt'` on `PromptView` (cbs.ts:89-96).
  - It is set at the index.svelte.ts view constructions (:589, :2025, :2074) and copied by `promptViewAt` (cbs.ts:149-151).
  - Trigger and studio views lack it.
  - Lorebook parses in a prompt build get the marked view (lorebook.svelte.ts:904, :1062).
- **Pending map, one per render** (local).
  - `getChatVar` reads it first. A pending `undefined` resolves through the fork's default lookup (chatVar.svelte.ts:32-39).
  - `setChatVar` first applies the kept-tag backstop to the value. It then refuses `no-write-target` when the target does not resolve, in either form (F4).
  - Both refusals are unreachable today. The only production `runVar: true` parse is index.svelte.ts:592 in `expandChatVariables`, which runs after `subject.resolve()` returned a context (:730-732, :912-914, :1143-1147).
  - [E] The engine merges delayed writes, so an overwritten value never reaches `setChatVar` (probe12b). The backstop on writes is therefore not a closure, consistent with Tier C.
  - The output and pending checks run inside the attempt, before any commit (gate1-v6 E3).
  - [E gate1-v6 q4] Two executed observations:
    - A `setChatVar` throw at the engine's write flush aborts `rcbsChatParser`.
    - In a `runVar` render, `{{addvar::n::1}}{{#pure}}{{user}}{{/pure}}` delivers `n=6` to the pending map, then outputs `{{user}}`. The output check refuses that output, so nothing commits, and the fork's re-render leaves `n` at 6. Committing first would leave 7.
- **Commit.**
  - After success, before the dispatcher returns, in insertion order, through `setChatVar(key, value, arg.subject)` so that `subject.mark('chat')` fires (chatVar.svelte.ts:72-77). Synchronous.
  - `undefined` is committed the way the fork stores `{{setvar::k}}` (cbs.ts:935). The value type widens to `string | undefined`.
  - Marks coalesce per changed key (Findings-032:36(b)).
- **Per-key catch** [DC Q11; F5]. Each key commits in its own try/catch.
  - (a) A throw before the assignment leaves that key unwritten and the rest written. The fork's same write throws inside the matcher's catch, so the final state matches. The output differs: the fork prints that macro literally, and its later reads see the old value.
  - (b) A throw from `mark` leaves the key written and unmarked in both.
  - No trigger is known after `no-write-target`. Residual (a) is accepted.
- **No global or temp host writes.** cbs.ts has no global setter call (index.d.ts:66-134).
- **Hidden messages** (panpka, #2725), all Tier A throws. Executed in gate1-r2 probe3.
  - `getListItem` throws for a hidden message on `messageTexts`, and on `messages`/`messageRoles`.
  - Lists are unfiltered and real-indexed, with the chat read live through the subject.
  - `getLastMsg` skips hidden messages.
  - `getText('greeting')` throws when `firstSent` is false.
  - `getListLen` throws when there is no chat.
  - The hidden pre-route also applies, with both openers (gate1-r3 advisory).
- **Differential `rcbsPrompt.engineDiff.test.ts` (T23).** Covers:
  - `runVar` with a marked view, and plain prompt options;
  - the real `createRunSubject`, with subjects resolving to a non-selected chat and to null;
  - no-chat parses and groups;
  - hidden messages first, middle, last and `allBefore`; the greeting sent and unsent;
  - a pending `undefined` on defaulted keys;
  - literal comments, dates and D-5 dates in card fields;
  - `setvar` followed by `#each`;
  - legacy blocks and role tags;
  - the final `scriptstate`, a mark per changed key, and a pinned clock.

### S6 PC and Note 9 rows [DC]
PC legs run first; the phone takes the WebView and low-spec rows. All device rows run in one batched device session. The S6 device brief owns each row's ceiling, time limit and exit.

Rows:
- Real-app wasm init on phone 1 (WebView 156).
- Grayhall through the real router, engine vs fork, for the display frame and for the prompt build on the `runVar` message path (`expandChatVariables`). This is the re-measure (advisor item 3): the router must take the engine path, and the backstop must stay silent on its written values.
- Hidden-message fallback in a real send.
- A budget trip, then a cache hit.
- Renderer memory over 60 forced engine errors, with the breaker held off by a MEASURE hook, then on.
- No wasm request with the setting off.
- No renderer kill.
- Desktop leg: `String.prototype.isWellFormed` is present on each Tauri desktop WebView, and a template over 48 characters takes the engine path (index.js:185).

A memory or no-gain result is reported to the maintainer; it does not remove the experiment automatically [MR MC-15708].

## Stage tickets
Filed 2026-12-23: S1 #2811, S2 #2812, S3 #2813, S4 #2814, S5 #2815, S6 #2816.

| Stage | Proposed issue title | Depends | Tier | Route | Critical contracts (failure scenario) | Gate 2 | Acceptance |
|---|---|---|---|---|---|---|---|
| S1 | RapidCBS S1: parser dispatcher seam and internal fork entry | none | 1 (under this Gate 1) | native sonnet-coder | none (pure refactor) | sonnet reviewer | T1-T4, T26a |
| S2 | RapidCBS S2: experimental setting, persistence and backup rules | none | 2 | sonnet-coder + translator | save-format (the key leaks into an upstream `.bin`, or a settings-only `.rtb` turns the engine on) | opus-reviewer | T5-T8 |
| S3 | RapidCBS S3: pinned wasm dependency, dist integrity check, notices file, lazy loader | none; senior-advisor challenge first | 2 (build pipeline) | sonnet-coder | security-boundary (a changed or swapped wasm ships unnoticed; third-party code reaches the app only through the pinned host surface) | opus-reviewer | T9-T11, T27; `tauribuild` and CI red on a wrong hash |
| S4 | RapidCBS S4: display engine, Tier A/B/C routing, kept-tag backstop, cache, breaker, whole-table and generative differentials | S1, S3; S2 for the live switch | 2 | sonnet-coder, then test writer (sequential) | none (no display write path; T13 enforces) | sonnet reviewer | T12-T17, T19, T24-T25, T26b, T29, T31-T35, D3; executed fork columns for every probe vector; T32 passes on 0.3.2 with the D-5 boundary asserted; the D-5 vectors refuse or are the recorded Tier C case; the Grayhall-shaped fixture takes the engine path |
| S5 | RapidCBS S5: prompt engine, pending writes, hidden-message rules, prompt differential | S4 | 2 | sonnet-coder, then test writer | durability-commit-order (writes move to the end of the render; a fallback must commit none), dirty-dependencies (a non-selected subject's write is unmarked and lost on reload) | opus-reviewer | T18, T20-T23, T28, T30 |
| S6 | RapidCBS S6: PC and Note 9 rows | S5 (display rows may run after S4) | 0 (findings docs) | device-runner per dispatch | none | doc-verifier | rows recorded with exits; Grayhall on the engine path through the real router; findings to the maintainer |

S1, S2 and S3 run in parallel: their files are disjoint, and only S3 edits package.json. If S2 lands before S3, S3 adds the `setValue` call to `sync()`.

## Expected files
| Stage | Files |
|---|---|
| S1 | src/ts/parser/parser.svelte.ts; a new chara-resolution helper; new src/ts/parser/tests/cbs/engineSeam.test.ts |
| S2 | src/ts/storage/database.svelte.ts; src/ts/setting/advancedSettingsData.ts and advancedShellSettingsData.ts, with tests; src/lang/en.ts and the 7 locales; src/ts/drive/backuplocal.ts; new drive tests and a storage persist test |
| S3 | package.json (the dependency and `tauribuild`), pnpm-lock.yaml; new src/ts/parser/rcbs/pin.ts, loader.ts and engine.ts (stub); util/checkRcbsDist.mjs with its test; .github/workflows/ci.yml; THIRD_PARTY_NOTICES.md; vite.config.ts only if `optimizeDeps.exclude` proves needed |
| S4 | src/ts/parser/rcbs/host.ts, route.ts, backstop.ts, negativeCache.ts, breaker.ts, engine.ts and diag.ts; parser.svelte.ts (dispatch wiring, plus the `isRegisteredCbsName` and `CBS_BLOCK_NAMES` exports); src/ts/process/displayParseOptions.ts; src/ts/process/scripts.ts (marker); tests in src/ts/parser/rcbs/tests; studio/longText/rcbsDisplay.engineDiff.test.ts, rcbsTable.engineDiff.test.ts and rcbsGen.engineDiff.test.ts |
| S5 | rcbs/host.ts, route.ts and engine.ts; src/ts/cbs.ts (the PromptView field and the `promptViewAt` copy); src/ts/process/index.svelte.ts (view marker); src/ts/parser/chatVar.svelte.ts (value type); tests in rcbs/tests and studio/longText/rcbsPrompt.engineDiff.test.ts |
| S6 | Agents/Findings-<date>-rcbs-device.md, Agents/stages/<issue>/STAGE_HANDOFF.md |

## Invariants and compatibility
- **I1** Off, or with `useExperimental` off: output, writes and options mutation are byte-identical to today, and the engine chunk is never imported.
- **I2** Nested parses never enter the dispatcher. A fallback never re-enters the engine. A non-string never reaches the scanner or the engine.
- **I3** After any dispatch, the caller's options object equals what a direct fork call leaves.
- **I4** No write reaches the store unless the engine render succeeded and was not abandoned. Every committed write goes through `setChatVar` with the caller's subject. Every changed key marks its owner.
- **I5** Only prompt-group `runVar && !rmVar` renders can write.
- **I6** Tiers:
  - **Tier A.** No hidden or unsent-greeting read, unimplemented key, disallowed write or re-entry completes on the engine, however its text was built. Every date-family evaluation whose timestamp is absent, or finite and at most 8.64e18 in magnitude, calls `utcOffset` and is refused, or is shown equal (an empty format or a format over 300 characters, `''` on both). D-5 is the named exception.
  - **Tier B.** None of these, written as text in the template or in a host string, reaches the engine: `{{//` or `{#//`; an opener chain; `call`/`#func`; a denied name; or a date-family name (this also covers D-5 as written).
  - **Backstop.** An engine output, pending value or written value is not accepted when it contains an opener that meets either condition:
    - the body starts with `//`, `? ` or a block name;
    - the name resolves in the fork's `matcherMap`, with doc_only names excluded. The name is the characters up to the first one outside `[\p{L}\p{N}\s_-]`, normalised as the fork matcher normalises it;
    - the body is a `SYMBOL_NAMES` entry (`(`, `)`, `<`, `>`, `;`, `__`), followed directly by `}}`, `::` or a single `:`.

    These checks run before any commit.
  - **Tier C** [MR MC-15780, MC-15782, MC-15783]. These may differ from the fork:
    - an assembled comment consumed by another macro, and a value written from it;
    - an assembled D-5 date consumed by another macro, and a value written from it.
  - Any other engine difference is off the recorded list and is a reopen trigger.
- **I7** No module or global holds a wasm `Memory` or instance (Findings-032:8).
- **I8** No network request and no persisted counters.
- **I9** v3 plugin and Lua parses never reach the engine [MR MC-15702]. Triggers, the studio, the tokenizer and JSON-schema parses do not reach it either [DC].
- **I10** Upstream:
  - No field that upstream reads changes.
  - `.bin` export and import are unchanged for existing fields (MC-175/223/774).
  - Characters, modules and presets render identically apart from Tier C.
- **I11** MC-350: absent means off, with no migration. Invariant of MC-15780, MC-15782 and MC-15783: Tier C has no effect on stored format, commit order or fallback.

## Acceptance scenarios
- **A1** Off: send and display behave as on main, with no `rcbs-*.wasm` request.
- **A2** On, display: Grayhall takes the engine path through the real router, renders identically, and is faster on the Note 9 (a soft bar) [MR MC-15780]. Unit tests use a Grayhall-shaped fixture.
- **A3** On, prompt: `{{setvar}}` in a prompt-built message commits the fork's `scriptstate`, marks the subject's owner and survives a reload.
- **A4** Hidden messages with `{{history}}`/`{{messages}}`/`{{lastmessage}}`, under either opener, are routed up front. With that row removed, the throw still falls back, with no writes.
- **A5** Budget trip at 64 MiB: the render falls back once, then that template stays on the fork for that owner. 3 engine errors in 10 minutes turn the engine off for the session. A re-toggle resets.
- **A6** Re-entry during an attempt: nothing is committed, and the fork renders from the original state.
- **A7** Wasm init fails: every render uses the fork. A re-toggle retries. Unticking during a load drops the instance when the load resolves.
- **A8**
  - `.bin` export: the key is absent.
  - Upstream `.bin` import: off.
  - Full `.rtb` restore: on.
  - Settings-only `.rtb`: the key is absent.
- **A9** `pnpm tauribuild` and CI fail when the shipped wasm's sha256 differs from pin.ts.
- **A10** With the setting on, v3 `parse`, Lua CBS, trigger effects and the studio preview never attempt the engine.
- **A11** A card description holding any of these renders `{{description}}` as the fork renders it:
  - `{{// note}}` or `{#// note}}`;
  - `{{date::YYYY::0}}` or `{#date::...}}`;
  - `{{date::YYYY::Infinity}}` or `{{length::{{date::YYYY::Infinity}}}}`.
- **A12** A non-string input with the engine ready throws the fork's TypeError.
- **A13** A date-family form renders as the fork renders it, however it was built: literal, `{#`, host text, `#each` over a variable, escapes, char-code, or a composed or dynamic name. The one exception is an assembled D-5 date consumed by another macro (Tier C, MC-15783).
- **A14** Any of these is refused by the backstop and renders as the fork renders it:
  - a comment, or a D-5 date, assembled during the render and left visible in the output;
  - such a comment or date written to a variable.

  A consumed one is the recorded Tier C case.

## Required tests
Conventions:
- For a new rule, the pre-fix base is the stage's implementation with the named mutant applied.
- Compatibility guards may pass before and after.
- "Real wasm" means the pinned 0.3.2 bytes, run against the real fork parser.

| id | scenario | class | pre-fix base, expected failure | fixture |
|---|---|---|---|---|
| T1 | nested `{{call::}}`/`{{description}}` never call the engine hook | reproducer | M1/M2 | real parser, hook spy |
| T2 | reused options: the engine path and the fallback leave `callStack` as the fork does | reproducer | M3/M4 | stub attempt |
| T3 | the engine sees a copy | reproducer | M5 | stub attempt |
| T4 | existing parser suites and studio parserDiff files | compatibility guard (before and after) | none | existing |
| T5 | off by default; absent reads off; the row is only in the gated section | reproducer | M6 | real `setDatabase`/`prepareDatabase` |
| T6 | `.bin` export omits the key; upstream import leaves it off | reproducer | M24 | real export path (MC-329) |
| T7 | settings-only `.rtb` excludes the key; a full `.rtb` keeps `true` | reproducer | M25 | rtbWorld, as rtbBuiltinIrisRestore.test.ts:66-109 |
| T8 | locale parity | compatibility guard | none | localeParity |
| T9 | off: the engine module is never imported | reproducer | M7 | vi.mock spy |
| T10 | the dist check fails on a wrong hash, on two assets, on a reference outside the lazy chunk, and on a Blob URL; `tauribuild` runs it | reproducer | M8 | synthetic dist dirs |
| T11 | the installed wasm's sha256, length and import/export names equal pin.ts | compatibility guard (fails only on a dependency change) | none | node_modules bytes |
| T12 | an unsupported key refuses | reproducer | M9 | one template per key |
| T13 | `setChatVar` refuses in display, display-script (no flags) and non-`runVar` prompt renders | reproducer | M10 | stub engine |
| T14 | each Tier B row with both openers; each ingress callback (getText, getListItem, getChatVar store, getGlobalVar) returning a row hit; backstop pass cases: the engine outputs `{{img::x}}`, `{{asset::x}}`, `{{inlay::x}}` and `{{slot::x}}` are accepted (gate1-v6 E2); one backstop case per `SYMBOL_NAMES` entry: an engine output holding `{{(}}`, `{{)}}`, `{{<}}`, `{{>}}`, `{{;}}` or `{{__::x}}` is refused at `backstop` | reproducer | M11, M13, M40, M50-M52, M55, M57, M58, M62, M65, M69, M70 | table-driven, stub host; real `isRegisteredCbsName` |
| T15 | cache kinds (`kept-tag` cached; `host-text` and `date-family` not); the key includes group and owner id; LRU 256; cleared on toggle | reproducer | M14-M16, M37 | stub failures |
| T16 | the breaker trips at 3 in 10 minutes, drops the instance, and resets on toggle | reproducer | M17 | fake timers |
| T17 | display differential, including all probe vectors, with executed fork columns | reproducer for M18-M20, M35; equality guard | as named | real parser, real wasm, pinned clock |
| T18 | commit only on success | reproducer | M21 | stub engine |
| T19 | re-entry abandons the outer attempt | reproducer | M22 | host hook calling `risuChatParser` |
| T20 | a pending undefined resolves the default; the commit stores undefined | reproducer | M23 | real defaultVariables |
| T21 | the commit marks each changed key; a throwing `resolve` leaves one key unwritten, a throwing `mark` leaves it written | reproducer | M26, M31 | real `createRunSubject` (MC-329) |
| T22 | hidden, greeting and no-chat throws; the hidden pre-route, including `messages` and `{#`; names checked before the chat scan | reproducer | M27-M30, M49 | real `splitSentMessages`/`promptViewOf`, chat-scan spy |
| T23 | prompt differential | reproducer for M26-M29, M32, M35; equality guard | as named | real subject, real marked views |
| T24 | a chat-var change re-renders a display under both engines | compatibility guard | none | Svelte `$effect` harness |
| T25 | v3 `parse`, Lua CBS, trigger promptView and studio preview: zero attempts | reproducer | M33/M34 | real entry points, engine spy |
| T26a | T-A6 with the engine stub ready (S1) | reproducer | M36 | stub |
| T26b | `{{description}}` with `{{// x}}`, `{#// x}}`, `{{date::YYYY::0}}`, `{#date::...}}` or `{{length::{{date::YYYY::Infinity}}}}` in the card equals the fork, and the attempt's refusal record is `host-text` at stage `ingress`, with zero engine evaluations of the card text (gate1-v5 F3) | reproducer | M35 (date refused at `evaluation`, `{#//` at `backstop`), M57 (`{#// x}}` refused at `backstop`), M65 (the consumed D-5 case completes on the engine and differs; the other dates refuse at `evaluation`). M56 is not claimed: it is masked by the pre-route | real wasm |
| T27 | loader: unticking during a load drops at resolution; `sync()` clears the cache and breaker | reproducer | M38 | deferred init promise |
| T28 | `no-write-target` in both forms | reproducer | M39 | stub subjects |
| T29 | the round 1-3 and g1v5 vectors as real-wasm reproducers, each with the rule that catches it; see the note below | reproducer (engine columns executed in the g1r2/g1r3/adv/g1v5 probes; fork columns executed here) | as named | real wasm, real fork, pinned clock |
| T30 | `setvar` then `#each` assembling a comment, and the g1v5 p3 `write-escape` D-5 vector, are refused at `backstop`. With M59 applied, the written-value check still refuses when the value is not overwritten. A refusal at the final flush aborts and nothing commits. With `n` = 5, the gate1-v6 q4 vector `{{addvar::n::1}}{{#pure}}{{user}}{{/pure}}` ends with `n` at the fork's 6 and output equal to the fork | reproducer | M59, M60, M66, M67, M68 | real wasm, runVar, marked view |
| T31 | data guards; see the note below | compatibility guard | none (fails on registry drift) | route.ts data, parser exports, cbs.ts source |
| T32 | `utcOffset` tap liveness on the pinned SDK (run on every SDK bump, R4); see the note below | compatibility guard (fails on an SDK change on either side of the boundary) | none; with M56 the refusal disappears | real wasm |
| T33 | whole-table differential (enumerated names, block forms and `#when` operators, both openers, the extended number vocabulary, engine-only candidates) | equality guard; reproducer for M61 | M61: a failing name left out of `denied-name` | real wasm, real fork |
| T34 | seeded generative differential over eval channels; mismatches are allowed only on cases tagged as Tier C shapes | equality guard; reproducer for M56, M59, M66 | as named | real wasm, real fork, recorded seeds |
| T35 | the Grayhall-shaped fixture takes the engine path; see the note below | reproducer for M63, M64 | M63: a superseded MC-15709 row reinstated sends the fixture to the fork; M64: the date pre-route and the tap removed together give `2026 PMpril` | synthetic fixture built like the real card (MC-329), pinned April clock |
| D1 | long differentials (env opt-in) | diagnostic | n/a | uncapped T17/T23/T33/T34 |
| D2 | S6 rows | diagnostic | n/a | S6 |
| D3 | an explicit `alloc` of 64 MiB trips `min-case.json` exactly as the SDK default does | diagnostic (binds MC-15705) | n/a | real wasm |

Notes on the longer rows:
- **T29** covers these vectors and their catching rules:
  - N1: an escape, `{{u::7b}}` and a composed date. Dates are caught by Tier A (M56).
  - N2: the six-input table. A literal `{#//` is caught by its row (M57); an opener chain by its row (M58).
  - N3: the three diverging rows and the probe11 order case. A visible assembled comment is caught by the backstop (M59).
  - g1v5 p3:
    - `json-escape-inf`, `json-escape-1e20` and `charcode-inf` are refused at `backstop` and then equal the fork (M59, M66).
    - For `tempvar-glue-var2`, T29 asserts only "refused at `backstop`" (gate1-v6 E4.6). By source trace the fork does not evaluate the glued date either: its end-of-input rebuild gives `{{date::HH::Infinity}}`. An equal executed fork column does not reopen a tier, since the vector is refused either way.
    - `consumed-escape` is pinned as the recorded Tier C value (engine 6, fork 3), so an SDK change shows up.
  - gate1-v6 q6 display vectors for the S4 tokeniser (S4's own kill for M67). All three are refused at `backstop` in display options:
    - `{{#each ["<escaped {{trim::{{date::YYYY::Infinity}}}}>"] as x}}{{slot::x}}{{/each}}` gives `{{date` at the end of the output;
    - its `upper` variant gives `{{DATE`;
    - a bracketed variant gives `[{{date]`.
  - g1v5 p2 literal forms: `{{date::YYYY::{{pow::10::400}}}}` and a variable timestamp in a template are refused at `template` (M65).
- **T31** checks that:
  - every row id has a T14 case;
  - every `denied-name` entry has its T33 case;
  - the T33 enumeration count equals the number of `registerFunction(` call sites in cbs.ts (179 at 7dfc6d03f, gate1-v5 F2);
  - `CBS_BLOCK_NAMES` matches the block names, compared as normalised sets (gate1-v6 E4.3):
    - `CBS_BLOCK_NAMES` without `:else` equals the `#`-prefixed literals in `blockStartMatcher`, with trailing spaces and `::` trimmed. So `'#if_pure '`, `'#when '` and `'#when::'` become `#if_pure` and `#when`.
    - `:else` is checked against the scan loop's `:` branch (parser.svelte.ts:2044).
  - every non-doc_only registered name or alias that contains a character outside `[\p{L}\p{N}\s_-]`, or normalises to the empty string, is in the explicit `SYMBOL_NAMES` set (`(`, `)`, `<`, `>`, `;`, `__`). The guard fails when a new symbol name appears that is not in the set, so the backstop cannot miss a name that its tokeniser cannot see;
  - the backstop's name source is the same `isRegisteredCbsName`.
- **T32** asserts that every date-family form either calls `utcOffset` or is shown equal: all tokens, a `:`-prefixed format, a format of 300 and of 301 characters, an empty format, undated forms with every spelling, both openers, and assembled routes. Non-finite and over-range timestamps (`Infinity`, `-Infinity`, `1e309`, `1e400`, 8.64e18 + 1000, `1e20`, `1e300`) must show the recorded D-5 behaviour: no call and the tag kept. 8.64e18 itself must tap.
- **T35** covers the fixture's shape: braces built by `unicodedecode` in temp vars, computed `#each` headers, `#when` and `range`. It takes the engine path with no refusal, the backstop stays silent on the output and on the prompt-time writes of the `runVar` message path, and it equals the fork. The format re-read case `{{date::YYYY MMMM}}` in April is refused (D-3).

## Mutants to kill
Kept from v4 and v5:

| Mutant | Breaks | Killed by |
|---|---|---|
| M1 | `{{call::}}` calls the exported entry | T1 |
| M2 | cbs.ts is injected with the exported entry | T1 |
| M3 | the engine path skips the `callStack` increment | T2 |
| M4 | the fallback does not restore `callStack` | T2 |
| M5 | the engine gets the caller's object | T3 |
| M6 | default on, or ungated | T5 |
| M7 | static import of the engine | T9 |
| M8 | the dist check uses the installed file | T10 |
| M9 | an unsupported key returns undefined | T12 |
| M10 | the write rule is keyed on `rmVar` only | T13 |
| M11 | comment row removed | T14 |
| M13 | call row removed | T14 |
| M14 | the cache stores `host-text` or a hidden refusal | T15 |
| M15 | the cache key ignores the group | T15 |
| M16 | the cache is unbounded | T15 |
| M17 | the breaker never trips | T16 |
| M18 | persona resolved via the selection | T17 |
| M19 | `isCharGroup` always false | T17/T23 |
| M20 | the adapter's own chara resolution, without the `'bot'` branch | T17 |
| M21 | commit on failure | T18 |
| M22 | re-entry not abandoned | T19 |
| M23 | a pending undefined returned raw | T20 |
| M24 | `.bin` keeps the key | T6 |
| M25 | a settings-only `.rtb` carries the key | T7 |
| M26 | commit without the subject | T21/T23 |
| M27 | the hidden throw removed together with the pre-route | T22/T23 |
| M28 | the greeting throw removed | T22 |
| M29 | the no-chat throw removed | T22 |
| M30 | the hidden pre-route removed | T22 (attempt count) |
| M31 | the commit stops at the first failing key | T21 |
| M32 | `promptViewAt` drops the marker | T23 |
| M33 | prompt eligibility on any `promptView` | T25 |
| M34 | eligibility on `subject` presence | T25 |
| M35 | all host strings unscanned | T14, T17, T23, T26b (stage) |
| M36 | the non-string guard removed | T26a |
| M37 | the cache key lacks the owner id | T15 |
| M38 | the init resolution does not re-check the setting | T27 |
| M39 | a null-resolving subject is not refused | T28 |
| M40 | the options row `callStack > 0` removed | T14 |
| M49 | the hidden pre-route lacks `messages` or `{#`, or the chat is scanned before the names | T22 |
| M50 | getText unscanned | T14 |
| M51 | getListItem unscanned | T14 |
| M52 | getChatVar store values unscanned | T14 |
| M55 | getGlobalVar unscanned | T14 |
| M56 | `utcOffset` returns 0 instead of throwing | T29, T32, T34 (removed from T26b, F3) |
| M57 | the comment row lacks `{#//` | T14, T26b (stage), T29 |
| M58 | the opener-chain row removed, or lacking role tags or `{#` | T14, T29 |
| M59 | the output backstop removed | T29, T30, T34 |
| M60 | the written-value backstop removed | T30 |
| M61 | a name failing T33 not added to `denied-name` | T33 |
| M62 | the name tokeniser ignores `{#` | T14 (`{#call::f}}` reaches the engine) |
| M63 | a superseded MC-15709 row reinstated | T35 |
| M64 | the date pre-route and the tap both removed | T35 |

New in v6:

| Mutant | Breaks | Killed by |
|---|---|---|
| M65 | the date pre-route removed | T14 (the row's own case); T26b and T29 (the literal consumed D-5 case `{{length::{{date::YYYY::Infinity}}}}` completes on the engine: the length of the kept tag vs the fork's `3`) |
| M66 | the backstop's name set narrowed to `//` (v5's comment-only check) | T29 (the g1v5 p3 visible D-5 vectors), T30 (`y={{date`), T34 |
| M67 | the backstop tokeniser needs a closing `}}` or `::`, or does not end the name at the first character outside `[\p{L}\p{N}\s_-]`; it misses `{{date` at the end of a string, or `[{{date]` | T29 (gate1-v6 q6 display vectors, S4's own kill), T30 (`write-escape` writes `{{date`) |

New in v7:

| Mutant | Breaks | Killed by |
|---|---|---|
| M68 | commit pending writes, then run the output backstop | T30 (q4 vector: `n` ends at 7 instead of the fork's 6) |
| M69 (optional, gate1-v6 E2) | the backstop's name set taken from the T33 capture list, doc_only names included | T14 backstop pass cases (`{{img::x}}` is refused) |

New in v8:

| Mutant | Breaks | Killed by |
|---|---|---|
| M70 | `SYMBOL_NAMES` dropped from the backstop | T14 symbol cases (`{{(}}` and the others are accepted) |

Dropped with the superseded rows: M12, M41-M48 and M53-M54 (the escape, char-code, unpaired, header, composed, dynamic, dated-argument and write/pending ingress mutants). Their vectors live on in T29, under the tier that now catches them.

## Risks and trade-offs
- **Tier C is a real, recorded output difference** [MR MC-15780, MC-15782, MC-15783]. It affects only cards that build a comment or an out-of-range date while rendering and feed it to another macro.
  - Reopen triggers: an engine difference outside D-1..D-5, or a reported real card affected.
  - Review trigger: an SDK kept-tag hook or comment option (MC-15781).
- **The tiers rest on black-box SDK behaviour.** This covers the `utcOffset` tap and its boundary (T32 guards both on each bump) and D-1..D-5 being the whole list (T33/T34, with executed fork columns).
- **The kept-tag backstop is broader than v5's.** Templates whose output legitimately keeps a registered tag render on the fork (the S4 list):
  - `#pure` bodies;
  - the `setvar` family outside a write render, which means every non-`runVar` prompt parse that uses it;
  - streamed prefixes cut off inside a macro;
  - glued-brace text;
  - near-miss block names.

  That costs speed only, and the refusal is cached per owner. Grayhall's output, and its 38 written values on the `runVar` path, have none (gate1-v6 q2).
- **Uncached refusals cost time** (`host-text`, `date-family`, hidden, greeting, no-chat). Each costs the engine's time up to the refusal, plus the fork render, on every such render (E3; Findings-032:70). Templates using dates always pay this or take the pre-route. The bar is soft (MC-7895).
- **Smaller risks:**
  - reactive dependency drift (T24);
  - partial streaming text (truncated prefixes in T17);
  - discarded-instance memory before GC (cache, breaker, S6);
  - first-call cost on the phone (Findings-032:45-50);
  - the per-key catch residual (a) (S5).
- **Grayhall is one benchmark.** Whether real heavy cards are eval-style is unmeasured. The real Grayhall file is a scratch harness asset whose licence is unknown: unit tests use a synthetic Grayhall-shaped fixture, and only the S6 measurement reads the real file, from scratch.
- **Supply chain:** exact pin, lockfile integrity, the 3-day release age, and the dist hash checked in every Tauri build and in CI.
- **Rejected [DC]:**
  - patching the text router again (advisor DO NOT; gate1-v5 Simpler path);
  - a bare `{#` row, which sends every block template to JS;
  - emulating seconds, or sparing undated dates through `utcOffset` arguments (format-only dates and the `X`/`x` tokens still differ);
  - a date-only backstop extension, superseded by the general kept-tag rule;
  - routing every eval-channel template to JS, which MC-15783 did not choose.

Product restrictions (gates, "Before Gate 1"):

| Restriction | Scope | Authority | Protected asset | Failure prevented | Workflow affected | Least restrictive alternative | MC-8040 weighing |
|---|---|---|---|---|---|---|---|
| Setting only inside Experimental | settings UI | MR MC-15703 | stable default behaviour | unaware users enabling an experiment | one extra toggle | standalone row (not chosen) | ruled |
| v3 plugin and Lua parses always JS | engine choice | MR MC-15702 | upstream plugin behaviour (MC-175) | plugin-visible divergence | none visible | follow the setting (not chosen) | ruled |
| Date family and literal comments on JS (Tiers A, B) | engine choice per render | MR MC-15780, MC-15783 | output equality | D-1..D-3, D-5 | none visible (same output) | accept the engine output (not chosen) | ruled; speed only |
| Other routing to the fork (call, opener chain, denied names, options, kept-tag backstop) | engine choice per render | MR MC-15700 fallback + DC | output equality | silent divergence | none visible | a throw-only safety net | not a user restriction: output identical, speed only |
| Session breaker | engine on/off per session | MR MC-15706 (thresholds DC) | phone memory, app survival | renderer OOM from instance churn | engine off until restart or re-toggle | warn and keep trying (not chosen) | ruled |
| Triggers, studio, tokenizer, JSON schema on the fork | engine choice | DC (outside MC-15701) | output equality on untested paths | divergence outside the differential | none visible | mark them later with their own differential | perf only |

## Kill criteria [MR MC-15708, MC-15780, MC-15782, MC-15783]
There are only two:
1. An engine-attributed output difference or data bug that the routing cannot cover: remove the experiment. A case the routing can cover is routed to the fork instead.
   - Exempt: the Tier C cases:
     - an assembled comment (MC-15780);
     - a value written from it (MC-15782);
     - an assembled out-of-range date consumed by another macro, and a value written from it (MC-15783).
2. RapidCBS abandoned, or relicensed incompatibly with GPL-3.0: remove.

A memory regression, a no-gain result or low use is reported to the maintainer; none of them removes the experiment automatically.

## Upstream request draft for panpka/rapidcbs [MR MC-15781]
The maintainer (or lane A) posts this to panpka/rapidcbs. No session posts it, and nothing in this design depends on it. Copy the text in the block below as written.

```text
Request: a way for the host to see tags the engine keeps as written, and evaluations the engine declines to perform (for example a date with an out-of-range timestamp). A host that falls back by throwing from a callback can catch date and time evaluations through `utcOffset`, but no callback fires for `{{// ...}}`, for an unknown tag or for a declined evaluation. Either of these would let a host handle them without scanning text: an optional `onKeptTag?(body, args): string | undefined` callback (a string replaces the tag, `undefined` keeps it, a throw aborts the render), or a render option `comments: 'keep' | 'strip'`. A related case: `{{getglobalvar}}` with no argument renders `null`, while the JS reference implementation keeps the tag as written; when the tag is assembled at render time (for example inside `#each`), no callback fires for it either. Thanks for considering it.
```

## Next gate scope [DC; valid under MC-15780, MC-15782, MC-15783]
A Gate 1 finding on this plan is SUBSTANTIVE only if it does one of these:
- (i) breaks a Tier A claim, a Tier B claim or the backstop claim as worded in I6 and S4;
- (ii) shows an engine difference that is not on the recorded list D-1..D-5 (MC-15708 and the MC-15780 reopen trigger then apply);
- (iii) touches writes, commit order or fallback.

A new route to a recorded Tier C case is not a finding. The Tier C cases are an assembled comment consumed or written from, and an assembled D-5 date consumed. Findings on S1, S2, S3, S5 and the tests follow the usual criteria.

## Premises
- **REOPENED in v6:**
  - gate1-v5.md in full, with g1v5 p3-out.txt and p4-out.txt (read, not re-run);
  - Agents/mc/rcbssize.md MC-15782 and MC-15783 (accepted-risk fields matched);
  - parser.svelte.ts:1396-1423 (the `//` and `? ` prefixes, the matcher split and the name normalisation at :1415, the `matcherMap` lookup), :1481-1753 (the `blockStartMatcher` names and `#when` operators);
  - cbs.ts:11-14 and :232 (`registerCBS` takes an injected `registerFunction`, so the test enumeration can capture it).
- **REOPENED in v7:**
  - gate1-v6.md in full and g1v6scratch/q4-out.txt;
  - parser.svelte.ts:1340-1369: `initMatcher` skips doc_only registrations, and sets raw names and aliases in `matcherMap`. The fork's lookup uses the normalised name (:1415-1417).
- **INHERITED FROM THE GATE 1 RE-CHECK ON v6 (executed by the reviewer, not re-run):**
  - the keep cases and doc_only names on the engine, and unclosed blocks being equal (q1);
  - Grayhall's backstop silence in display and `runVar`, and its refusal with no flags (q2);
  - `#escape` code points (q3);
  - every visible or written D-5 vector refused by the v6 backstop (q5);
  - the consumed `trim`/`upper` echoes (q6).
- **INHERITED FROM GATE 1 (executed by the reviewer, not re-run):**
  - the D-5 behaviour and the 8.64e18 boundary (p2, p3, p9);
  - the untapped empty and over-300 formats, equal on both engines (p1);
  - the undated spellings tapping (p1);
  - the 179 `registerFunction` calls (F2);
  - Grayhall: no Tier B hits and no `{{` in its output (p4);
  - T26b masking (p8).
- **INHERITED FROM v5 AND EARLIER ROUNDS** (each reopened in its round):
  - the `{#` behaviour, and the N2/N3 engine columns;
  - the `utcOffset` tap across nine routes;
  - D-1..D-3 and the `{{length::{{// c}}}}` case;
  - the read cache and the write merging;
  - the source lines cited in S1-S3 and S5;
  - the sizing facts.

## Gate 1 responses
### Rounds 1 and 2 (kept)
| Finding | Disposition | Where now |
|---|---|---|
| F1 host-returned text | ADDRESSED; ingress kept for the Tier B rows | S4 Tier B ingress, T14, M35, M50-M52, M55 |
| F2 non-string | ADDRESSED | S1, T26a, M36 |
| F3-F9 | ADDRESSED | S4 write rule, S5, options row, S3 loader, S4 engine, S3 check |
| N1 `#each` re-render | Superseded by MC-15780: dates are Tier A, comments Tier B/C; the vectors are kept as T29 reproducers | S4 tiers, T29 |
| E1-E6 | ADDRESSED: E1 the `tauribuild` chain; E2 one state each; E3 the cost wording; E4 the S1 wording; E5 the differential coverage; E6 the T26a/T26b split | S1, S3, Risks, T17, T23 |
| Advisories: cache key, 64 MiB, `isWellFormed`, release builds, the `messages` alias, per-callback mutants, formatting callbacks, group cache key | ADDRESSED | S4, D3, S6, S3, T22, M50-M55, S4 host |

### Round 3 and the advisor (kept; ACCEPTED in gate1-v5)
| Item | Disposition | Where |
|---|---|---|
| N2 `{#` opener | ADDRESSED (ACCEPTED) | S4 Tier A/B, T14, T26b, T29, M57, M58, M62 |
| N3 host-string `#each` with glued braces | ADDRESSED under MC-15780 (ACCEPTED) | S4 Tier A/C, T29, T30 |
| E1, E2 | Superseded (ACCEPTED) | T33 |
| Advisories: `{#` in the hidden pre-route; executed fork columns | ADDRESSED (ACCEPTED) | T22, M49; S4 differentials |
| Advisor: three tiers, D-3, next-investigation items, `#func`/`call` answer, upstream draft | ADDRESSED (ACCEPTED) | S4, T32-T35, A2, upstream draft |

### Gate 1 on v5 (gate1-v5.md; all ACCEPTED in gate1-v6)
| Finding | Disposition | Where changed |
|---|---|---|
| F1.1 add D-5 | ADDRESSED | the recorded list (D-5) |
| F1.2 narrow the [E] sentence and I6 Tier A, naming D-5 | ADDRESSED | S4 Tier A [E], I6, R8 |
| F1.3 date pre-route correctness-bearing, with its own mutant | ADDRESSED | Tier B table, M65, T14, T26b, T29 |
| F1.4 extend the backstop | ADDRESSED with the reviewer's non-blocking improvement, not a date-only list: the general kept-registered-tag backstop (matcher table, `//`, `? `, block names), on the output, pending values and written values; false positives cost speed only; `kept-tag` is cached | S4 backstop, S5 writes, I6, M66, M67, T29, T30, Risks |
| F1.5 non-finite and over-range timestamps in T32 and T33; p3 vectors as T29 reproducers | ADDRESSED | T32, T33 vocabulary, T29 note |
| F1.6 the consumed residual to the maintainer | ADDRESSED: settled by MC-15783 (Kind: product ruling) and recorded as Tier C | D-5, Tier C, Kill criteria, Next gate scope |
| F2 T33 table miscounted, block forms missing | ADDRESSED: names are enumerated at test time through `registerCBS` capture plus `CBS_BLOCK_NAMES`, with a count guard in T31; the block forms and `#when` operators are named | S4 T33, T31, Expected files |
| F3 T26b mutant claims masked | ADDRESSED: T26b asserts the refusal kind and stage (`host-text` at `ingress`); M56 is dropped from T26b; M35, M57 and M65 are killed by the stage assertion | T26b, M35, M56, M57 |
| F4 empty-format wording; undated forms as [E] | ADDRESSED | R8, I6, S4 Tier A [E] |
| F5 MC-15782 not cited | ADDRESSED: cited in Tier C, the Kill criteria and Settled decisions; the open item is removed | S4 Tier C, Kill criteria, Settled decisions, Open items |
| Advisory: T33 number vocabulary | ADDRESSED | S4 T33 |
| Advisory: upstream draft "declines to perform" | ADDRESSED | Upstream request draft |
| Simpler path (MC-777) | No rewrite alternative is required: the reviewer names none beyond v5's mechanism, and the general backstop is that path | S4 backstop |

### Gate 1 re-check on v6 (gate1-v6.md, [EDITORIAL])
| Finding | Disposition | Where changed |
|---|---|---|
| E1 keep-case list inexact; the `runVar` path for S6 and T35 | ADDRESSED as written | S4 backstop (false positives, Grayhall cost), S6 rows, T35 note, Risks |
| E2 the name set must exclude doc_only | ADDRESSED: `matcherMap`-resolved names, doc_only excluded; pass cases in T14; optional M69 | S4 name set, I6, T14, M69 |
| E3 no test pins the backstop before the commit | ADDRESSED: S5 sentence, q4 vector in T30, M68 | S5, T30, M68 |
| E4.1 I6 wider than the tokeniser | ADDRESSED: the name ends at the first character outside `[\p{L}\p{N}\s_-]`; I6 reworded; T31 guard on reachable names | S4 backstop, I6, T31 |
| E4.2 M67 killed only in S5 | ADDRESSED: q6 display vectors in T29 | T29 note, M67 |
| E4.3 T31 block-name comparison | ADDRESSED: normalised set comparison | T31 note |
| E4.4 Tier C parity for values written under MC-15783 | ADDRESSED | S4 Tier C, I6, Kill criteria |
| E4.5 Grayhall written values measured | ADDRESSED | S4 Grayhall cost, Risks, Open items |
| E4.6 `tempvar-glue-var2` fork column | ADDRESSED: T29 asserts only "refused at `backstop`" | T29 note |
| Non-blocking: cache churn from streamed prefixes; an S6 count of the new prompt fallbacks | Not adopted, since v7 makes no other behavioural change; recorded as [UP] | Open items |

### Orchestrator finding (post-Gate-1 doc check)
| Finding | Disposition | Where changed |
|---|---|---|
| Symbol aliases `(`, `)`, `<`, `>`, `;` and the name `__` (cbs.ts:1545, :1554, :1563, :1572, :1590, :2357) break v7's T31 guard, and the E4.1 tokeniser cannot see them | ADDRESSED: explicit source-derived `SYMBOL_NAMES` in the backstop, matched before `}}`, a single `:` or `::`; T31 compares against it; T33 names them; one T14 case each; M70 | S4 backstop, I6, T14, T31, T33, M70 |

## Settled decisions
- **Maintainer rulings** (Kind: product ruling):
  - MC-15700 to MC-15708;
  - MC-15780 (supersedes MC-15709 in its whole scope);
  - MC-15781 (the upstream draft);
  - MC-15782 (a value written from an assembled comment is Tier C);
  - MC-15783 (an assembled D-5 date consumed by another macro is Tier C).
- **Orchestrator-settled [DC]:**
  - exact npm pin, with the lockfile and the dist hash check (Q7);
  - silent fallbacks, with counters only in MEASURE builds (Q8);
  - off drops the instance at once (Q10);
  - the per-key catch (Q11);
  - any re-entry abandons the outer attempt (F8);
  - the general kept-tag backstop (gate1-v5 disposition);
  - the backstop's name set and name-end rule, and the backstop before the commit (gate1-v6 E2-E4 dispositions).
- **Designer choices [DC]:**
  - the S4/S5 split by contract;
  - the display marker and the marked prompt view;
  - three tiers with data rows;
  - the registry-derived backstop name set, with the `kept-tag` refusal cached;
  - the whole-table and generative differentials, with the enumerated registry;
  - the refusal record carrying a stage;
  - a cache of 256 entries, LRU, keyed with the owner id;
  - a breaker at 3 errors in 10 minutes;
  - an explicit 64 MiB budget;
  - the notices file at the repo root.

## Open technical items
- Senior-advisor challenge on S3 before it is implemented. Gate 1 covers all stages. Each stage gets its own Gate 2, with opus-reviewer for S2, S3 and S5.
- Notices link target: the S2/S3 coder proposes the smaller one at its Gate 2.
- S5 confirms that every view construction in index.svelte.ts carries the marker.
- Grayhall's 38 `runVar` written values are free of `{{` (gate1-v6 q2, executed). S6 confirms this on the real file through the app. A registered tag there would be a prompt-side speed loss, reported under MC-7895, not a correctness issue.
- [UP] Not part of this design: two non-blocking improvements from gate1-v6, for the S4 or S6 implementer to raise if wanted.
  - Do not cache `kept-tag` refusals that come from a macro cut off at the end of a streamed prefix, or skip the cache for streaming renders. This avoids churning the 256-entry LRU, and affects speed only.
  - Have S6 count how many non-`runVar` prompt-build parses now fall back at the backstop, so the maintainer sees the prompt-side cost under MC-7895.
- Artifacts: this file, plus scratch only: `cbsnames.txt` (v4) and `mkv7.ps1` and `mkv8.ps1` (the v6-to-v7 and v7-to-v8 text replacements). There were no repository writes.
