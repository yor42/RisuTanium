[REJECT]

# Gate 1 round 1: plan-v2 for #2794 (opt-in RapidCBS engine), opus-reviewer

## Summary

Reviewed `C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbssize/plan-v2.md` against source at worktree `C:/Projects/RisuAI/.claude/worktrees/rcbssize` (HEAD 7dfc6d03f; its only untracked file is `Agents/mc/rcbssize.md`, which I read), the SDK copy `%TEMP%/risu-b715/rcbs032/x32/package/dist` (0.3.2: index.js, index.d.ts, rcbs.wasm 483,454 B), the prototype adapter, MC-15700..15708 and the findings document.

Two SUBSTANTIVE findings, both fixable by editing the plan:

- **F1.** The routing that keeps unproven macros, `{{//` and dated `{{date}}`/`{{time}}` on the fork scans only the top-level template. I ran the 0.3.2 engine and it renders CBS inside the strings the host returns (description, persona, main prompt, notes, `{{userhistory}}` message texts, `{{#each}}` items read from chat variables). For example, `{{description}}` with a `{{// note}}` in the card goes to the engine. The engine keeps the comment as literal text, but the fork removes it. That is the output difference R3, R8 and the MC-15708 kill rule exist to prevent.
- **F2.** The plan does not route non-string input to the fork. The engine returns `""` for it, while the fork throws TypeError (pinned by T-A6). That turns a loud failure into a silent one, and at the one write-capable eligible site the empty string is written into the message.

The rest of the plan holds up under falsification:
- commit order and dirty marks for the only reachable write path (`expandChatVariables`, which always has a resolved subject);
- the S1 seam and its re-pointing;
- the S2 backup rules against MC-15704;
- the S3 asset, pin and dist check;
- v3 and Lua exclusion;
- the kill criteria against MC-15708;
- stage ordering and routes.

The EDITORIAL items are claim and test-expectation corrections.

## Findings

### F1. SUBSTANTIVE, defect, fix-in-this-PR. The routing does not cover CBS the engine renders inside host-returned strings
- **Governing contract:** R3 (output equals the fork for every template the router sends), R8 (`{{//` and `{{date}}`/`{{time}}` with arguments always go to the fork), the deny-by-default `ENGINE_ALLOW` and `FORK_ALWAYS` rows (plan S4 route.ts), and MC-15708 rule 1 (an output difference the routing list cannot cover is a kill trigger).
- **Reachable input:** a prompt or display render whose top-level template is allowlisted but pulls in text containing a denied construct. A very common case is the main prompt `{{description}}` (or `{{personality}}`, `{{persona}}`, `{{main_prompt}}`, `{{global_note}}`, `{{author_note}}`), where the card text holds a `{{// author note}}` comment. The same applies to `{{userhistory}}`/`{{charhistory}}` over messages containing such macros, and `{{#each}}` over a chat-variable array whose items contain them.
- **Expected:** the fork's output. The fork parses those strings recursively and strips `{{// ...}}`. Evidence: cbs.ts:368-519 and :1631 call `risuChatParser(text, matcherArg)` on the description, persona, prompts, notes and history texts; the matcher returns `''` for `//` (parser.svelte.ts:1400-1402); `#each` re-scans its expansion (parser.svelte.ts:2098-2102).
- **Observed (executed):** RapidCBS 0.3.2 in compat mode renders CBS inside host-returned text. The router never sees that text. The engine also keeps `{{// ...}}` as literal text.
  - `{{description}}` with description `DESC[{{user}}|{{// hidden note}}|{{date::YYYY}}|{{setvar::d::1}}|{{getvar::d}}]` gives `DESC[Alice|{{// hidden note}}|2026||1]`: the nested `{{user}}`, `{{date::YYYY}}` and `{{setvar}}` all ran, and the comment survived.
  - `{{main_prompt}}` gives `MP[Alice|{{// c}}]`.
  - `{{userhistory}}` renders the message data (`U1[Alice|{{// c}}]`).
  - `{{#each {{getvar::arr}} as x}}` renders the items (`<A[Alice]><B>`).
  - The top-level `A{{// note}}B` gives `A{{// note}}B`; the fork gives `AB` (from the matcher source).
- **Affected scope:** S4 (display; the description and persona are reached the same way) and S5 (prompt), plus T14, T17 and T23. The negative cache cannot help, because the template itself is innocent.
- **Closure condition:**
  - The same route check applies to every string the host returns to the engine (at least `getText`, `getListItem` texts, `getChatVar` and `getGlobalVar`; or the subset proven by a probe to be rendered). A denied result throws a refusal that falls back to the fork.
  - That refusal is not cached under the template key, because it depends on character or chat data, not on the template. Alternatively the plan states that caching it is accepted as perf-only.
  - New required tests:
    - one reproducer per source: `{{description}}` with `{{// x}}`, and with `{{date::YYYY::0}}` in the card, against the fork. Mutant: host strings unscanned.
    - a differential case with comment-bearing card fields.
  - The plan text for R8, I6 and the route section names this coverage.

### F2. SUBSTANTIVE, defect, fix-in-this-PR. Non-string input is not routed to the fork; the engine turns a throw into `""`
- **Governing contract:** I3 and R3 (behaviour equals a direct fork call), and the existing pin T-A6 (identityFastPath.test.ts:162-164: a non-string input throws TypeError).
- **Reachable input:** `risuChatParser(undefined | non-string, eligibleOptions)` while the engine is ready.
- **Expected:** TypeError, as today. The fork's `isCbsIdentityText` is false for a non-string (parser.svelte.ts:1871-1873), and then `da.replace` throws (parser.svelte.ts:2006).
- **Observed:** the SDK returns `""` for a non-string without calling the host (SDK index.js:351-353), and my probe confirmed it (`nonstring` gives `""`). The plan does not say whether the dispatcher's identity or route step runs before the engine for non-strings. The tests run T-A6 only with the engine off (T4).
- **Consequence:** at index.svelte.ts:592 (`v.data = risuChatParser(v.data, {..., runVar: true, ...})`), a message whose `data` is not a string gets `""` written in place of a loud failure.
- **Closure condition:** the dispatcher sends `typeof da !== 'string'` to `forkChatParser` before any route scan or engine attempt, and a test runs T-A6 with the engine on (stub ready). Mutant: the non-string guard is removed.

### F3. EDITORIAL. The display write refusal is keyed on `rmVar`, but the display-script parses have neither flag
The display-mode `<cbs>` parses pass `{chatID, cbsConditions, subject, promptView}` with no `rmVar` and no `runVar` (scripts.ts:200, :486, :563, :665, :742). So `HostRefusal('write-in-display')` "in an `rmVar` render" never covers them. No exposure exists today: I ran the engine and it calls `setChatVar` only with `runVar` (`{{setvar::a::1}}` with no flags prints the tag literally and makes no host set call; with `rmVar` it removes the tag and makes no set call). That matches the fork (cbs.ts:931-938).

Correction: refuse any `setChatVar` unless the render is a prompt-group render with `runVar && !rmVar`. Add a display-script case (no flags) to T13. I5 and the S4 "no write contract" row then rest on the host rule rather than on engine behaviour.

### F4. EDITORIAL. The `no-write-target` refusal omits "subject present but `resolve()` is null"
With a subject that resolves to null, the fork's `setChatVar` writes nothing (chatVar.svelte.ts:64-68), and `getChatVar` then returns template defaults or `'null'` (chatVar.svelte.ts:21-28). The plan's pending map would hold the value, and `getChatVar` would return it. So `{{setvar::a::1}}{{getvar::a}}` gives `1` against the fork's `null`. T23's own fixture ("subject resolving ... to null") would hit this.

It is unreachable at the only write-capable eligible site: `expandChatVariables` is called only after `subject.resolve()` returned a context in the same synchronous stretch (index.svelte.ts:730-732, :912-914, :1143-1147), and the only production `runVar: true` parse is index.svelte.ts:592 (grep `runVar:\s*true`, excluding tests: index.svelte.ts:592 and previewSandbox.ts:147 only). For the same reason the no-subject write path is unreachable in eligible renders.

Correction: refuse when the write target does not resolve, in either form, and say in the plan that both are unreachable today.

### F5. EDITORIAL. The per-key catch consequence is misstated for a throwing `mark`
`setChatVar` assigns before `subject.mark('chat')` (chatVar.svelte.ts:75-76). With T21's "throwing mark stub", key k is written, not "unwritten", in both the plan's commit and the fork. The plan's "later reads of k in the same fork render see the old value" is also wrong for that case. Final-state equality holds either way.

Correction: fix the S5 paragraph and T21's expected state. Use a throwing `resolve` stub if the "unwritten" branch is what T21 should show.

### F6. EDITORIAL. The known reused-options divergence is not routed
Findings-032:35 records a silent difference for a reused options object (T1). The engine receives no call depth: index.js:364-373 builds flags from `runVar`, `rmVar`, `tokenizeAccurate`, `visualize`, `compat` and `budget` only. The fork starts nested parses from `arg.callStack` (parser.svelte.ts:1951-1955, :1995), so a preset `callStack` lowers the nested refusal point (T-A4 shape). T2 checks only the caller object's count with a stub. Every eligible call site builds fresh options today (displayParseOptions.ts:21-31, Chat.svelte:383-385/394/433, streamingSafe.ts:307 spread, scripts.ts literals, index.svelte.ts literals, lorebook.svelte.ts:903/:1062), so no exposure exists.

Correction: add "`callStack` already set (> 0) on entry" to the `FORK_ALWAYS` options rows, beside `functions`.

### F7. EDITORIAL. "Unticking drops the instance at once" is not guaranteed during loading
`dropPanpkaRcbs()` returns `false` and drops nothing while init is in flight (SDK index.js:319-321). The plan's loader calls it once on effective-off. Output stays on the fork, because the dispatcher checks the setting per render. Only the ~1 MiB live instance stays resident.

Correction: on init resolution, re-check the effective setting and drop if it is off. The plan should also name how the loader observes the toggle (a reactive watch, or the per-dispatch check).

### F8. EDITORIAL. The re-entry semantics are contradictory
S4 lists `re-entry` as a refusal kind (S4 negative-cache bullet). A6 says a re-entrant parse is rendered by the fork while "the outer render keeps its pending writes". A re-entrant fork parse with `runVar` would write straight to the store in the middle of an engine render. That breaks all-or-nothing and the SDK rule "Other callbacks must not change chat variables during a render" (index.d.ts:50-53).

I found no re-entry source. The host helpers do not parse: util.ts:234-259; chatVar.svelte.ts; no `risuChatParser` in firstMessage.ts, groupMembers.ts or chatOrigin.ts; toggleDefaultsLive has no parse call. So this is defensive.

Correction: state one rule. Either the outer attempt is abandoned after any re-entry (refusal, then fork from the original state), or re-entry is unreachable and T19 pins only the per-render map.

### F9. EDITORIAL. Minor claim and test wording
- T10 "extra import" and A9 "import list": a dist wasm with different imports cannot match the pinned sha256, so the hash check covers the import list. Say so, or have T10 test the import-list check in `checkRcbsDist.mjs` separately if one is kept.
- S4 "capped to stay under the 20 s timeout per CI shard": vitest.config.ts `testTimeout` 20000 is per test, not per shard.
- S6 says "each row with ceiling, time limit, exit" but lists none. Fine if the S6 device brief carries them (gates "Device checks"); say that the brief owns them.

## Maintainer questions
None. R8 stays fork-routed as the brief keeps it open; F1 closes the routing gap without a product choice.

## Non-blocking improvements (advisory)
- **Negative cache keyed on the template only.** Engine errors can come from host-returned text (a budget trip inside one character's description). Caching `{{description}}` then sends that template to the fork for every character in the session. Perf only; consider keying engine-error entries with the character id or not caching host-text-caused kinds.
- **`String.prototype.isWellFormed`.** The SDK calls it in `push()` for texts over 48 characters (index.js:185). Older desktop WebKitGTK builds may lack it, which gives a TypeError, then an engine error, then fallback and finally a breaker trip. This is safe (fallback) but invisible; an S6 PC desktop leg or a probe would show it.
- **Explicit 64 MiB.** A diagnostic in S4 confirming that the explicit `alloc` of 64 MiB trips `min-case.json` the same way as the SDK default would bind MC-15705's "SDK default" wording to the constant.
- **Release workflows.** They (android-release-apk.yml, release-desktop.yml) use `--frozen-lockfile` but do not run `checkScriptWorkerDist`-style dist checks. Lockfile integrity covers the tarball, so this is optional, but adding `checkRcbsDist` there would check the shipped artifact itself.

## Accepted limitations checked (no finding)
- **DC Q11 per-key catch output residual (orchestrator-settled):** the invariant "final variable state equals the fork" holds; see F5 for the wording.
- **MC-15706 silent fallbacks and in-memory breaker:** the plan matches. Nothing is persisted, there is no telemetry, the diagnostic counters are MEASURE-only, and both reset on toggle or restart.
- **MC-15708:** the kill criteria match exactly. Memory regression, no-gain and low use are reported to the maintainer, not kill rules.

## Evidence

### Source checks
1. **S1 seam (CONFIRMED, source).**
   - Parser self-references are limited to parser.svelte.ts:1296, :1364, :1883, :1892 and :2144 (grep).
   - cbs.ts imports no parser and uses only the injected one (13 calls, cbs.ts:368-519 and :1631; imports at cbs.ts:1-9).
   - `{{call::}}` reuses `arg` (parser.svelte.ts:2143-2144).
   - T-A3 and T-A4 are pinned at identityFastPath.test.ts:129-152.
   - The fallback-restores-then-fork order preserves a single increment.
2. **Writes (CONFIRMED, source).**
   - Only `setvar`, `addvar` and `setdefaultvar` write; they are guarded by `rmVar`/`runVar` (cbs.ts:912-961).
   - cbs.ts never calls `setGlobalChatVar`, `setGLChatVar` or `scriptstate` directly (grep count 0).
   - With a subject, `setChatVar` assigns then marks (chatVar.svelte.ts:63-78). With no subject, it writes with no mark and throws without a selected character (:79-89).
   - `createRunSubject.mark` marks the owner and the member (chatOrigin.ts:403-412).
   - The commit runs synchronously inside the parse; there is no await between the engine return and the commit.
3. **Eligibility markers (CONFIRMED, source).**
   - Prompt views are built only at index.svelte.ts:589/2025/2074, plus studio/loreTest.ts:312 (studio, unmarked) and triggers.ts:1194 (its own view).
   - `promptViewAt` is at cbs.ts:149-151.
   - The v3 `parseRisuChat` passes no `promptView`, and its regex pass is in `'editprocess'` mode (v3.svelte.ts:1675-1694).
   - The Lua parses pass `{chara, subject}` only (scriptings.ts:550, :1076, :1124, :1215).
   - `'editdisplay'` `processScript` is called only from `ParseMarkdown` (parser.svelte.ts:939).
4. **Backups (CONFIRMED, source).**
   - `delete plain.irisEnabled` is at backuplocal.ts:390-391, and that is the only `.bin` writer (the `usageRetentionMonths` grep found only backuplocal.ts in drive).
   - Full `.rtb` restores `irisEnabled` (rtbBuiltinIrisRestore.test.ts:70/94/109, rtbPersonaRoundTrip.test.ts:62/96).
   - `irisEnabled` is not in settingsFields.ts (grep).
5. **Assets (CONFIRMED, source).**
   - tauri.conf.json:84 has `"csp": null`; pnpm-workspace.yaml:3 has `minimumReleaseAge: 4320`.
   - Lua uses `import luaWasmUrl from "wasmoon/dist/glue.wasm?url"` (scriptings.ts:5).
   - The SDK package.json exports `./rcbs.wasm`, is GPL-3.0-or-later and has no install hook (prepack only).
   - The SDK fetch uses streaming only for an `application/wasm` content type, otherwise `arrayBuffer` (index.js:287-295).
   - Every CI and release workflow uses `pnpm install --frozen-lockfile`.
   - The CI dist step is at ci.yml:150-151.

### Executed engine probes
Run in scratch with node v24.19.0 and `--permission --allow-fs-read` limited to the SDK dist and the scratch dir. Inputs: SDK 0.3.2 dist from `%TEMP%/risu-b715/rcbs032/x32/package/dist`, a synthetic host and the compat flag.
- `probe.mjs` output:
  - description and persona nested rendering;
  - `{{//` kept literal;
  - no `setChatVar` without `runVar`;
  - non-string gives `""`.
- `probe2.mjs` output:
  - main_prompt, global_note, author_note and userhistory texts are rendered;
  - `#each` items from getvar are rendered;
  - lastmessage, previous_user_chat, getvar and getglobalvar values are not re-rendered.

The fork side of the same comparisons is source reading (cited above). I did not run the fork parser.

### Not verified
- advancedShellSettingsData.ts:186-198 and the settingsSearch.test.ts line.
- The publication date of 0.3.2 relative to the 3-day age gate.
- The Android asset-protocol content type for `.wasm`.

The plan treats each as an S2/S3/S6 check, which is adequate.

## Stage coherence
- **Depends and parallelism:** S1, S2 and S3 are independent (disjoint files), S4 follows S1 and S3, S5 follows S4, S6 comes last. Sound.
- **S1 as Tier 1:** acceptable. It is a contained refactor with the engine stubbed, and strong existing pins (identityFastPath T-A3/T-A4/T-A6 and the parserDiff suites) cover it. Run T-A6 under the stub-ready engine in S4 (F2).
- **S4/S5 split:** sound. Display renders never carry `runVar`, and the engine makes no set calls without it (executed). With F3 applied, S4 has no write contract and a Sonnet Gate 2 fits.
- **Reviewers:** S2, S3 and S5 have opus Gate 2s, and S3 gets the senior-advisor challenge. Correct for the changed contracts.
- **Tests:** classified, with named mutants that would fail. F1 and F2 add one reproducer and mutant each.

## Simpler path (advisory, MC-777)
The F1 failure class comes from routing by a static scan of the outer template, while the engine also renders text it pulls through the host. A single "string ingress" check, the same scanner applied to the template and to every host-returned string, removes the class. It is simpler than enumerating view-reading macros up front: the hidden-message and greeting throws already work this way, at the point where the data enters the engine. Nothing larger is needed; the dispatcher, pending-map and fallback design is the SDK's documented shape (index.d.ts:58-64).

## Artifacts (scratch only, outside the repository)
- C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbssize/g1scratch/probe.mjs
- C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbssize/g1scratch/probe2.mjs
- This report.

No repository writes, no git or index operations, no network.
