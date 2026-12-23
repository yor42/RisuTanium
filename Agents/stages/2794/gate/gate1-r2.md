[REJECT]

# Gate 1 round 2: plan-v3 for #2794 (opt-in RapidCBS engine), opus-reviewer

## Summary

I reviewed `C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbssize/plan-v3.md` against:
- the source in worktree `C:/Projects/RisuAI/.claude/worktrees/rcbssize` (origin/main 7dfc6d03f);
- the SDK copy `%TEMP%/risu-b715/rcbs032/x32/package/dist` (0.3.2; `rcbs.wasm` sha256 9085EEF7...E0E28CC0, 483,454 B, re-hashed here);
- MC-15700..15708 (`Agents/mc/rcbssize.md`), Findings-032 and the round 1 verdict and probes.

**Round 1 findings.** All nine are closed by the plan text and by its tests and mutants. For F1, I executed the string-ingress design's load-bearing SDK claims:
- a refusal thrown in a host callback comes out of `rcbsChatParser` as the same object (`instanceof` holds);
- the next render works;
- host text is rendered in isolation, not spliced into the template, so a per-string scan is sound;
- the engine's chat-variable cache does not cross renders;
- the hidden-message throws and panpka's up-front `lastmessage`/`history` rule hold.

**One new SUBSTANTIVE finding, N1. It is the same failure class as F1, at a seam the ingress design does not reach.** CBS that comes into existence during the render, and is then re-rendered by `{{#each}}`, never passes a host callback, so the scanner never sees it. Three ways to produce it are JSON `\u007b` escapes, the `{{u::7b}}` char-code macro, and a name composed in the `#each` body (`{{date{{slot::m}}}}`).

I executed the engine side for four cases: three bypasses give `{{// c}}` kept literal, and one gives a dated `{{date::YYYY-MM-DD::1700000000}}` rendered as `1970-01-01`. For the comment cases the fork (reasoned from source) gives `<>`, and for the dated case `2023-11-14`. This breaks R8 ("wherever they appear") and I6 ("no ... construct the fork would render differently reaches the engine"). It is coverable by routing rows, so it is a plan correction, not a kill trigger.

There are also six EDITORIAL items. The most useful is E1: the release workflows have no separate frontend-build step to put the dist check after.

## Findings

### N1. SUBSTANTIVE, defect, fix-in-this-PR (plan edit). Render-time-assembled CBS re-rendered by `#each` bypasses the string-ingress routing
- **Governing contract:**
  - R8 [MR, brief]: `{{// ...}}` and dated `{{date}}`/`{{time}}` "always render on the fork, wherever they appear".
  - R3: equality for every render the router lets through.
  - I6: "no placeholder or construct the fork would render differently reaches the engine".
  - MC-15708 rule 1: a difference the routing list can cover must be routed.
- **Reachable input:** an eligible display or prompt render whose template contains only allowlisted names, where an `#each` array item becomes a denied construct during the render. Four executed vectors:
  - `{{#each ["\u007b\u007b// c\u007d\u007d","B"] as x}}<{{slot::x}}>{{/each}}`: JSON escapes in a literal array.
  - `{{#each ["{{u::7b}}{{u::7b}}// c{{u::7d}}{{u::7d}}","B"] as x}}...`: the char-code macro `u` (cbs.ts registers `u`, `unicodedecode` and aliases).
  - `{{setvar::arr::["\u007b\u007b// c\u007d\u007d"]}}{{#each {{getvar::arr}} as x}}...`: a value written earlier in the same render. The engine reads it back from its internal cache, so the host's `getChatVar` is never called. Even when a stored value of this form is read through the host, the scanner finds no `{{` token in it.
  - `{{#each ["::YYYY-MM-DD::1700000000"] as m}}{{date{{slot::m}}}}{{/each}}`: a composed name. The scanner sees `{{date` with no `::` argument. Only the plan's dynamic-name row "starting with `{`" covers `{{{{slot::m}}}}`, and that form is already caught.
- **Expected (fork, reasoned from source, not executed):**
  - The fork's `#each` substitutes the items into the body and re-scans the expansion (parser.svelte.ts:2098-2102, `cursor.insertAfterCurrent`).
  - Its matcher returns `''` for `//` (parser.svelte.ts:1400-1402).
  - `parseArray` JSON-decodes the escapes (parser.svelte.ts:1452-1456).
  - `secondsArgToMillis` reads the timestamp as seconds (cbs.ts:224-230).
  - So the outputs are `<><B>`, `<><B>`, `<>` and `2023-11-14`.
- **Observed (executed, engine 0.3.2 compat):**
  - `<{{// c}}><B>`, `<{{// c}}><B>` and `<{{// c}}>`, with zero host calls in the first two and only `set:arr` in the third;
  - `1970-01-01` for both the plain and the composed dated `date`.
  - Control: the same JSON-escape route with `{{user}}` gives `<Alice>`, equal to the fork, so `#each` re-render semantics match and only the denied constructs diverge.
- **Affected scope:** S4 and S5 (routing in `route.ts`, both groups), T14, T17, T23 and T26.
- **Closure condition:** the plan names this class (text that `#each` re-renders but no host callback returned) in R8, I6 and the S4 scanner. It adds rows that keep a FORK_ALWAYS construct from reaching the engine through it. These rows are text rows, so they also apply at ingress. At minimum:
  - (a) a name token directly followed by `{{` (a composed name) is treated as dynamic;
  - (b) `\u007b`/`\u007d` escapes (any case) route to the fork;
  - (c) the char-code macros (`u`, `unicodedecode`, `unicodedecodefromhex` and their aliases) are never in `ENGINE_ALLOW` (guard test), or have their own row;
  - (d) a stated rule for string macros that build `{{` from single braces inside an `#each` template. Either route an `#each` string that also holds an unpaired `{`/`}` to the fork (JSON-object arrays then go to the fork, perf only), or record it as a known limitation, which, given R8 and R3, is a Maintainer question.

  Required tests: the four probe cases as real-wasm reproducers against the fork (in T26 or T14), each failing with its row removed, and one mutant per row.

### E1. EDITORIAL. The release workflows have no frontend-build step to put the dist check after
- `tauri.conf.json:4` runs `beforeBuildCommand: "pnpm tauribuild"` (`vite build`, package.json:14) inside `pnpm tauri android build --apk` (android-release-apk.yml:157-167) and inside `tauri-apps/tauri-action` (release-desktop.yml:184-214).
- tauri-action also uploads the installers to the draft in that same step.
- So "after their frontend builds" (S3) names no existing step, and a desktop check placed after tauri-action fails the job only after the draft already holds the installers. The draft is published by hand (release-desktop.yml:3-5), so A9 still holds as "fails".
- Correction: chain the check into `tauribuild` (`vite build && node util/checkRcbsDist.mjs`; add package.json to S3's files), so every Tauri build checks the dist it bundles. Otherwise state the Android placement (between `build` and `upload`) and the desktop post-upload placement. The plan's open item "S3 locates the frontend-build step" should say which.

### E2. EDITORIAL. Init failure has two states
S3's loader says an init failure means `failed` until re-toggle, while S4's breaker says "or an init failure, set `tripped`". The behaviour is the same (fork until restart or re-toggle). Name one state.

### E3. EDITORIAL. The cost of an uncached refusal is understated
Risks says a host-text refusal costs "one cheap failed attempt (about 1.5 ms warm)". The refusal fires when the host string is read, so the attempt costs the engine's work up to that point, plus the fork render, on every render (it is never cached). Findings-032:70 shows a late throw on Grayhall on the Note 9: 146 ms of engine work plus a 1,421 ms fork render, against 1,306 ms for the fork alone. The same applies to the hidden, greeting and no-chat refusals. The speed bar is soft (MC-7895), so this is a wording correction: state the bound as "engine time up to the refusal + fork".

### E4. EDITORIAL. S1's wording on `measuredRisuChatParser`
S1 says `measuredRisuChatParser` keeps the exported entry because these are "outer calls, no marker, so fork". It forwards the caller's `arg` (parser.svelte.ts:1878-1889), so in MEASURE builds it can carry a display or prompt marker and dispatch to the engine. That is correct behaviour, because the measured outer call then dispatches once. Only the "no marker" claim is wrong. `decodeStyleContent` (:1296) does pass no options.

### E5. EDITORIAL. Legacy `{#...#}` blocks and role tags bypass the name allowlist
The scanner tokenises only `{{` forms, so a legacy `{#if ...#}` block (parser.svelte.ts:1426-1448, 2025-2035) and `<user>`/`<char>`/`<bot>` reach the engine unproven by any "per macro name" differential case (R3). I found no divergence:
- 9 legacy forms, 6 unclosed-`{#` quirks (the fork rebuilds them as `{{`, parser.svelte.ts:2182-2188), the role tags in either case, and 22 texts the fork treats as identity all matched in the executed probes;
- the fork column is reasoned from source.

Correction: add these to the T17/T23 differential, or add a `{#` row, and say so in R3.

### E6. EDITORIAL. T26 is in S1's acceptance, but its card cases need real wasm
S1 can run only the T-A6 part (engine stub ready). Split T26, or list only its T-A6 part under S1.

## Round 1 findings: closure check (no rebuttals were raised; all nine were accepted)

| Finding | Closed? | Evidence |
|---|---|---|
| F1 | Yes, for host-returned strings; N1 is a separate seam | The ingress list (getText all keys, getListItem all keys, getChatVar store and pending values, getGlobalVar) covers every string-returning callback the host implements. getModuleAsset is refused as unsupported (S4, index.d.ts:106-114). The optional toLocaleTime/toLocaleDate return host-formatted date text (see improvements). A refusal from getText propagates as the same object and the next render works (probe3). Host text is rendered in isolation: description `{{` with template `{{description}}// x}}` gives `{{// x}}`, and `{{user` + `}}` gives `{{user}}` literal (probe3), so a per-string scan cannot be defeated by splicing. `host-text` is in the never-cached list (S4 cache), with M14 and T15. R8, I6 and S4 name the coverage. T26/M35 is a true reproducer: round 1's probe shows the comment kept literal. |
| F2 | Yes | S1's first dispatcher step: `typeof da !== 'string'` goes to the fork before scan, cache and attempt; T26 with the stub ready; M36; I2; A12. |
| F3 | Yes | Write rule is prompt-group `runVar && !rmVar`; T13 includes the display-script case with no flags; M10 is killable with the stub engine. |
| F4 | Yes | `no-write-target` in both forms; T28/M39. `runVar: true` outside tests is still only index.svelte.ts:592 and previewSandbox.ts:147 (grep). |
| F5 | Yes | Two branches stated, matching chatVar.svelte.ts:63-77 (assign at :75, then mark at :76). |
| F6 | Yes | Options row `callStack > 0`, M40. |
| F7 | Yes | Re-check at init resolution (M38/T27). Per-dispatch `sync()` plus the row's `setValue` (`setValue` exists on rows, setting/types.ts:181, utils.ts:55-56). |
| F8 | Yes | One rule: any re-entry abandons the outer attempt (S4, I4, A6, T19, M22). |
| F9 | Yes, apart from E1 | The hash covers imports; the per-test timeout is stated; the S6 brief owns the row ceilings. |

The four advisories are addressed: character id in the cache key; D3 for the explicit 64 MiB; the `isWellFormed` desktop leg; release workflows (but see E1).

## Brief item (1): the hidden-message up-front rule against panpka's rule
- The plan routes "a marked render whose resolved chat has a hidden message and whose template names `lastmessage` or `history`" to the fork before the attempt (S5). This is panpka's rule for prompt renders: marked views are exactly the prompt group, and triggers and studio are unmarked.
- The throws carry correctness (executed, probe3 with a greeting set):
  - hidden last message with `{{lastmessage}}` or `{{last_message}}`: `HostRefusal('hidden')` from `getListItem(messageTexts, 2)`;
  - `{{history}}` and its alias `{{messages}}`: the refusal at the first hidden index;
  - `{{previouschatlog::2}}` on a hidden index: the refusal;
  - hidden index 0 with `{{lastmessage}}`: `u2`, which is the fork's walk-back result (cbs.ts:819-836).
- So A4 ("with that rule removed the throw still falls back with no writes") holds, and no writes are flushed before the refusal (probe3 `write-then-refusal`: no `set` call).

## Brief item (2): new v3 content against the critical contracts

**durability-commit-order and dirty-dependencies (S5): holds.**
- The only `runVar` site, `expandChatVariables` (index.svelte.ts:587-594), renders each message and assigns `v.data` after the render returns. The engine path commits inside the dispatcher before it returns, so the store and message order match the fork's.
- Pending values are read first, and a pending `undefined` resolves through the default lookup. This matches chatVar.svelte.ts:19-40, and the probe confirms the SDK's per-render cache.
- Every commit goes through `setChatVar(k, v, subject)`, which marks after it assigns.
- An unchanged value makes no mark, as in the fork (chatVar.svelte.ts:72-74).
- Loader, cache and breaker are `.ts` modules, not `.svelte.ts`, so no rune state is mutated inside a display `$derived` (Svelte `state_unsafe_mutation` cannot arise from them). Display renders cannot write (I5).

**save-format (S2): holds against MC-15704.**
- `.bin`: `delete plain.rapidCbsEngine` beside `delete plain.irisEnabled` (backuplocal.ts:390-391; the export-confirm lines nearby name only non-silent fields). There is no export warning, per the ruling.
- Not in SETTINGS_FIELDS; full `.rtb` carries it like `irisEnabled`.
- No `prepareDatabase` default; absent means off (MC-350).

**asset-lifecycle and security-boundary (S3): holds, apart from E1.**
- The SDK's package.json exports `./rcbs.wasm` and declares GPL-3.0-or-later (read).
- vite-plugin-wasm (vite.config.ts:3, :29) does not handle `?url` ids; the wasmoon `glue.wasm?url` precedent already ships.
- There is no `assetsInlineLimit` override, and 483,454 B is far above the 4 KiB inline default, so the asset is emitted as `rcbs-<hash>.wasm`.
- The hash check against pin.ts (not the installed file) covers the import list.
- The notices file is new and unprotected; Legal.svelte is untouched (MC-15707).
- CSP is null (tauri.conf.json:84).

**fallback correctness: holds, apart from N1.**
- Non-strings go to the fork first.
- Refusals propagate unchanged; any other throw is an engine error and goes to the fork. The fork's own per-macro errors stay inside its matcher catch, as today, so no error that is loud today becomes silent.
- Host-refusal churn costs one 1.06 MiB instance per fallback, flat over 300 fallbacks (Findings-032:77-86), so leaving refusals out of the breaker is not a memory risk. Budget trips are inside the breaker.

## Brief item (3): consistency with MC-15700..15708

| Ruling | Result |
|---|---|
| MC-15700 | Consistent: off by default, all-or-nothing fallback from the original state, and #40 not required (R4). |
| MC-15701 | Consistent: prompt and display, display-mode `<cbs>` parses included. |
| MC-15702 | Consistent: v3 and Lua always on the fork. |
| MC-15703 | Consistent: one checkbox inside Experimental, effective only with `useExperimental`. |
| MC-15704 | Consistent; see S2 above. |
| MC-15705 | Consistent: explicit 64 MiB bound to the SDK default by D3. |
| MC-15706 | Consistent: in-memory cache and breaker, silent, reset on toggle or restart; the thresholds are a design choice. |
| MC-15707 | Consistent. |
| MC-15708 | Consistent: only the two kill rules; memory and no-gain results go to the maintainer. N1 is "coverable", so it is a routing correction, not a kill trigger. |

None of these is a scope cut. No scope-cut entry is cited.

## Maintainer questions
None, unless the designer takes option (d) of N1 as a known limitation rather than a row. Given R8 and R3, accepting a known output difference is the maintainer's call.

## Non-blocking improvements (advisory)
- **`messages` alias in the up-front row.** `messages` is an alias of `history` (cbs.ts:1645). The throw catches it (executed), so adding it to the up-front row saves a failed attempt. Also test the names before scanning the chat for hidden messages. `expandChatVariables` renders every message, so a per-render chat scan is O(n²) over a send. Benefit: speed only; cost: none.
- **Per-callback ingress mutants.** M35 removes all scanning at once. One mutant per callback (for example, pending `getChatVar` values unscanned) would show that T14's table actually covers each callback.
- **Optional formatting callbacks.** State whether `toLocaleTime`/`toLocaleDate` are implemented, so "every string a host callback returns" is literally complete.
- **Group-chat cache key.** The key uses the owner, which for a group is the group id. A budget trip in one member's description sends `{{description}}` to the fork for every member of that group. Perf only.

## Accepted limitations checked (no finding)
- **DC Q11 per-key catch residual (a):** the invariant "final state equals the fork" holds. It is unreachable after `no-write-target`.
- **MC-15706 silent fallbacks:** fallbacks are silent, counters are MEASURE-only and nothing is persisted.
- **Uncached ingress refusals (DC, Risks):** this costs speed only; E3 corrects the stated cost.

## Evidence

### Executed probes
Node v24.19.0 with `--permission --allow-fs-read` limited to the SDK dist and the scratch dir. Inputs: SDK 0.3.2 dist, a synthetic host, `compat`, and a pinned `now`. Fork columns are reasoned from the cited source; I did not run the fork parser.
- **probe3.mjs** (and probe3b.mjs, the same with a greeting text):
  - the refusal is the same object, and a render after it gives `XAliceY`;
  - splice cases;
  - chat-var cache per render (`one`, then `two`, with `getChatVar` called each time);
  - legacy `{#if` and role tags;
  - hidden-message cases;
  - `#each` over a `getChatVar` item kept literal (`<{{// c}}><B>`), so the `getChatVar` scan is required;
  - no write flushed before a refusal.
- **probe4.mjs and probe4b.mjs:** 15 legacy and unclosed `{#` forms, all equal to the fork-expected values (one expectation in probe4 was mine and wrong: `{#if\nhi#}` gives `hi` in the fork too, because `statement[1]` is undefined).
- **probe5.mjs:** 22 fork-identity texts (HTML, JSON, code fences, lone braces, lone surrogates); all are returned unchanged, 0 differences.
- **probe6.mjs:** N1 vectors (JSON escapes, `u` macro, setvar then each); three differ and the `{{user}}` control is equal.
- **probe7.mjs:** the dated `date` gives `1970-01-01`, both plain and composed via `{{date{{slot::m}}}}`; `{{{{slot::m}}}}` is kept literal (the existing dynamic row covers it).

### Source checks (read in this round)
- parser.svelte.ts: :939, :1290-1299, :1395-1448, :1452-1456, :1865-2010, :2010-2110, :2138-2150, :2171-2189.
- cbs.ts: :60-157, :210-230, :313-357, :454-485, :819-839, :905-961, :1250-1261, :1505-1545, :1618-1647, :1866-1879; the risuChatParser call list.
- chatVar.svelte.ts: :1-100.
- index.svelte.ts: :575-600; the promptView grep.
- scripts.ts: promptView call sites.
- backuplocal.ts: :380-395.
- database.svelte.ts: :1083, :1127.
- The setting row and `setValue` grep.
- tauri.conf.json: :4-5, :84.
- package.json: :13-17.
- release-desktop.yml: :1-20, :178-232.
- android-release-apk.yml: :150-212.
- ci.yml: dist-step grep.
- vite.config.ts: wasm grep.
- SDK index.js and index.d.ts in full; SDK package.json fields.

### Not verified
- The fork side of every probe is source reasoning, not execution.
- The Android asset-protocol wasm content type: the SDK falls back to the buffer either way.
- The 0.3.2 publication date against the 3-day age gate.

## Simpler path (advisory, MC-777)
N1 comes from the same structure as F1: the engine renders text the host never sees. String ingress closes the host side. What remains is the one fork construct that re-renders render-time text, `#each`, because `{{call}}` and `#func` already go to the fork. A handful of textual rows (composed names, brace escapes, char-code macros, and a rule for unpaired braces in `#each` strings) closes it without a new mechanism. The structural fix would be an SDK hook that hands each-expansion text to the host before rendering it, so ingress could scan it. That is an upstream request, not a prerequisite. No simpler local mechanism removes the class: an output-side scan would catch a kept-literal `{{//` but not a differently rendered date.

## Artifacts (scratch only, outside the repository)
- C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbssize/g1r2scratch/probe3.mjs, probe3b.mjs, probe4.mjs, probe4b.mjs, probe5.mjs, probe6.mjs, probe7.mjs
- This report: C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbssize/gate1-r2.md

No repository writes, no git or index operations, no network.
