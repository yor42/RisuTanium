STATUS: COMPLETE (read sizing.md, Findings-032, gates.md "Before Gate 1"; plan-v1.md did not exist at finish; no execution, no repo writes)

# Grilling report for #2794 (RapidCBS opt-in engine)

Settled and dropped: opt-in, off by default, JS default, all-or-nothing fallback (MC-15700); compat rules (MC-350/175/223/774) except how they apply to the new field; locales (MC-058); perf bars soft (MC-7895).

Each decision is a separate AskUserQuestion. Ranked by how much plan it blocks. "Scope" = which option keeps the current scope (opt-in experimental, nothing more).

## Q1. Which render paths get the engine first
Existing: one parser entry (442 call sites); prompt builds carry promptView, display uses buildDisplayParseOptions (rmVar+visualize), display regex scripts carry neither flag.
Options:
- A. Prompt builds only (keyed on promptView). Engine runs where Grayhall-class speedup matters (prompt build); chat display, regex-script `<cbs>` display parses, triggers, Lua stay on JS. Some prompt-time parses without promptView (tokenizer, jsonSchema, igpPrompt) stay JS silently.
- B. Display only (4 buildDisplayParseOptions sites). No chat-variable writes (rmVar), lowest risk; but the visible win is rendering long messages, and the prompt text can differ from what the user sees only if the engines differ.
- C. Every call (all 442 sites incl. triggers 342, Lua, v3 plugins). Largest blast radius, the 342 trigger sites need writes and un-measured paths.
- D. Prompt + display via one setting, nothing else.
Scope: A or B (narrowest). Recommend A: the measured speedup is on prompt-sized renders, and the engine's host rules (hidden, greeting) were built for promptView. Reason also: B has no measured benefit (200-message pass saves 1-25 ms).
Note: this blocks the seam stage, adapter, tests and device rows.

## Q2. Setting location, wording and number of switches
Existing: `useExperimental` gate with a collapsed "experimental" section (adv.experimental); irisEnabled pattern is a plain row.
Options:
- A. One checkbox inside the existing experimental section (visible only when useExperimental is on). User must enable two things; wording names it experimental.
- B. A standalone row outside the experimental gate. Discoverable, but looks supported.
- C. A per-path pair of switches (prompt, display). More choices, more settings/test/locale surface.
Scope: A. Recommend A (follows MC-15700 "experimental", cheapest). Also ask the wording intent: does the label name "RapidCBS" or a plain "Faster template engine (experimental)"; recommend naming the engine plus "experimental, off by default" so a bug report can name it.

## Q3. Does the setting travel: .bin, settings-only .rtb, full .rtb
Existing: fork-only device prefs (irisEnabled, usageRetentionMonths) are silently left out of .bin (`delete plain.<field>`); an unlisted new key would be written into the .bin as an extra key; settings-only .rtb carries only SETTINGS_FIELDS names; whether a full .rtb carries the whole Database is untraced (UNCERTAIN, facts question for sizing, not the maintainer).
Options:
- A. Device-local: left out of .bin silently (iris precedent), not in settings-only .rtb; full .rtb follows whatever the whole-database path does. Restoring a backup on a new phone leaves the engine off.
- B. Left out of .bin with a named warning (MC-774 style). Extra export dialog line for a boolean.
- C. Carried everywhere (bin extra key, settings .rtb). Restoring an experimental flag onto another device silently turns on an experimental engine; upstream gets an unknown key.
Scope: A. Recommend A: an experimental performance flag should not follow a backup to another device; matches the iris precedent. Ask only whether full .rtb must also drop it (if it carries it today, that is a persisted-format choice).

## Q4. Wasm budget: 64 vs 128 MiB
Existing: fork alone takes 9.7 s on the Note 9 for the 107-char case. Options:
- A. Default 64 MiB: engine trips in ~0.43 s then fork renders; total 11.2 s on that case; live instance returns to 1.06 MiB; discarded 129 MiB instance garbage until GC (PC peaked 3-3.8 GiB over 100 repeated trips; phone survived 60).
- B. 128 MiB: that case renders in 0.45 s, but the live instance then holds 183-277 MiB and stays, on a 4 GB-class device.
- C. 64 MiB with a one-time raise (retry at 128 once). More logic, no measurement.
Scope: A (the SDK default). Recommend A: memory risk on the Note 9 floor is unmeasured for the renderer; the slow case is already the fork's cost today, so opt-in users are no worse off.

## Q5. Repeated fallbacks: silent, circuit breaker or notice
Existing: 0.3.2 measured flat (0.4 ms median per fallback, isolated 40-120 ms spikes); the budget fallback costs 0.28-0.43 s engine time every time it repeats on the same template.
Options:
- A. Silent forever; every call retries the engine. A chat with a template that always trips budget pays ~0.4 s each render for nothing.
- B. Per-session circuit breaker: after N consecutive fallbacks the engine is skipped until app restart or until the setting is toggled. Needs a rule for N and reset; a trip is invisible to the user but the speedup quietly ends.
- C. Per-template/per-text negative cache (remember text hashes that threw). More state, memory growth to bound.
Scope: A. Recommend B with a small N (it bounds the repeat 0.4 s cost; the reset choice is a design detail). Ask the maintainer only whether a breaker is wanted at all.

## Q6. Is any fallback surfaced to the user
Existing: nothing user-visible exists; hidden-message and greeting cases are designed throws (expected, frequent: 10 % of the corpus).
Options:
- A. Never surfaced (console only, or nothing).
- B. A counter/last-reason row in a diagnostics/settings page (pull, no popup). Cost: new UI + 8-locale strings.
- C. A toast on a fallback. Designed throws would spam it.
Scope: A. Recommend A plus a developer-only log the existing console/diagnostic channel already offers; if B is wanted it is a small follow-up (offer "build later" distinct from "never" per MC-14060). Separate question: should designed throws (hidden message) be distinguished from real failures in that log.

## Q7. Behaviour when wasm cannot load (offline, old WebView, no WebAssembly, compile error)
Existing: the app has no CSP (csp null); Lua glue.wasm `?url` is the shipped-wasm precedent; the engine needs WebAssembly. Options:
- A. Treat as engine unavailable: render with JS silently, retry init on next call (cost per call if it never works).
- B. As A, but remember the failure for the session (no retry) and show the setting as "unavailable" or leave a note next to the toggle. Needs a string.
- C. Refuse to let the user enable the setting when init fails (disables toggle). Adds a restriction on the user workflow, which the MC-8040/product-restriction rule says needs a named authority.
Scope: A. Recommend B without UI (silent, no retry) for the first stage; the all-or-nothing fallback already promised by MC-15700 covers correctness.

## Q8. Dependency form: npm exact pin vs vendored wasm
Existing: pnpm minimumReleaseAge 3 days; mixed exact pins and carets in package.json; 0.3.2 tarball and wasm hashes are recorded in the findings; the repo has a hash check for the built glue.wasm.
Options:
- A. npm dependency, exact pin (no caret), shipped via `?url` like glue.wasm, with a build hash check. Updates are a reviewed bump; the wasm is not in git; install needs registry access.
- B. Vendor the 483,454 B wasm plus JS SDK in-repo with sha256 pin. Reproducible and offline-buildable; adds a binary to git history and a manual update path; upstream panpka bugfixes need a hand copy.
- C. Caret range. Not recommended: a surprise engine upgrade changes behaviour of an unmeasured experiment.
Scope: A. Recommend A (exact pin), reason: smallest diff, the lockfile already hashes it, and the 3-day age gate applies.

## Q9. Licence notice placement
Existing: repo LICENSE is GPL-3.0; RapidCBS is GPL-3.0-or-later; no third-party notices list exists in the app; Legal.svelte is protected (needs authorization); no `license` field in package.json. Whether this combination is acceptable is a legal reading, not mine.
Options:
- A. No in-app notice; rely on the repository's GPL-3.0 plus the package's own LICENSE in the dependency (and the lockfile). Nothing user-visible.
- B. A new unprotected notices file (e.g. a repo-root or docs file) naming the package, version, licence and source URL, linked from the setting's help text. Small, no protected path.
- C. Add to Legal.svelte. Needs explicit maintainer authorization for a protected path.
Scope: A is the minimal; B is a small add. Recommend B (cheap, avoids the protected file); ask whether Legal.svelte may be touched only if the maintainer wants C.

## Q10. Which macros route to the JS parser instead of the engine (these are routing choices, not fork bugs)
Existing: the fork treats `{{// text}}` as removed text and `{{date}}`/`{{time}}` timestamp args as seconds; the prototype excluded both from the differential. Ask separately:
- 10a. `{{// comment}}`: (i) route any text containing it to JS (output identical by construction; engine loses a render using comments), (ii) let the engine handle it and accept whatever it does (output can differ from the fork), (iii) require parity first. Recommend (i): comments are common in cards and routing is cheap.
- 10b. `{{date}}`/`{{time}}` with a timestamp argument: (i) route to JS, (ii) engine handles with whatever format it implements, (iii) require parity. Recommend (i); no-arg date/time is a separate sub-question (clock source equals the host's `new Date`, probably engine-handled).
Scope: (i) for both (fewest behavioural differences). The implementation of "route to JS" is a pre-scan or an engine throw; that is design, not product.

## Q11. Modules, assets, lorebook macros, toggle defaults, `random`
Existing: the prototype stubs module/asset callbacks (always disabled/undefined) and the differential does not cover them; a render that touches them would silently differ unless it falls back.
Options:
- A. Any text using module/asset/lorebook-dependent macros always renders on JS (pre-scan or throw). Output stays equal to today; coverage shrinks.
- B. Implement the callbacks and test them (bigger stage, real subject/lorebook paths).
- C. Leave stubbed (output can differ from the fork). Not acceptable under MC-15700's all-or-nothing intent.
Scope: A. Recommend A for the experiment; B can be a follow-up scope cut. Also ask separately about `random`/`pick`-class macros: engine output is random per render and cannot be differential-tested; recommend route to JS too.

## Q12. Plugin (v3 API) and Lua/trigger parses
Existing: v3.svelte.ts:1675 calls the exported parser; Lua (scriptings.ts 4 sites) and triggers (342 sites) call it too; a plugin may expect fork behaviour or chat-variable side effects.
Options:
- A. The v3 API and Lua always use the JS parser regardless of the setting (explicit internal entry). Plugins see unchanged behaviour; the engine speeds only the app's own paths.
- B. They follow the setting (as every other caller of the entry).
- C. Plugin-visible via an opt flag in the call. More API surface.
Scope: A for plugins/Lua (and triggers, if Q1 is not option C). Recommend A, reason: upstream-compatible plugins must keep working (MC-175) and no differential covers plugin-visible state.

## Q13. Kill criteria for ending the experiment
Existing: none. Options (the maintainer picks thresholds; no soft-bar invention by the agent):
- A. A written exit rule in the issue: remove the experiment if it is unused for N months, or an engine-attributed output difference or data bug is found, or upstream rapidcbs stalls/changes licence. Cheap, no code.
- B. A remote/build kill switch (build constant). Extra code; not requested.
- C. No criteria (open-ended). Risk of an abandoned dependency in the app.
Scope: A. Recommend A with these three triggers plus "renderer memory on the Note 9 shows a regression".

## Q14. Does the first stage ship before device rows exist
Existing: renderer memory on the phone and the real app (stores, save path, dirty tracking of per-render commit) were never measured; Note 9 runs with synthetic data need no ask (MC-1666).
Options:
- A. Setting shipped off by default after unit/differential tests only; device rows owed in a follow-up.
- B. Device rows (init, hidden fallback, budget trip, memory) are part of this ticket's acceptance.
Scope: B is the project's norm for device behaviour; recommend B, reason: the per-render write commit differs from the fork's per-call setChatVar marks and only the real app shows it.

## Ambiguities introduced by a draft plan
plan-v1.md did not exist when I finished reading; none added.

## Notes for the orchestrator (facts, not product asks)
- Whether full .rtb carries the whole Database record is untraced; settle by reading source before asking Q3.
- Per-render commit versus per-call setChatVar marking (dirty-tracking, a critical contract) is a design/verification matter, not a product question, but it makes Q1 option C (all sites, 342 trigger sites that write variables) the highest-risk.
