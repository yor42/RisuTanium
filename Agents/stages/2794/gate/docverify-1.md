PASS

# docverify-1: #2794 design v7 (doc-verifier, read-only)

Snapshot: worktree rcbssize at 7dfc6d03f (only untracked Agents/mc/rcbssize.md). Diff: `git diff --no-index --word-diff=plain plan-v6.md plan-v7.md` (277 lines, executed). Source claims checked by Grep/Read (reasoning from source, no tests run). Line-ending note: both plans are LF; no churn seen.

## Part 1: E1-E4 closure (all CLOSED)
- E1 CLOSED. S4 "False positives" rewritten to the exact list: "`#pure` bodies", "`setvar`, `addvar` and `setdefaultvar` in a render with neither `rmVar` nor `runVar`", "A macro cut off at the end of the input", "Glued-brace text", "Near-miss block names and a bare `#func`". `#puredisplay`, `#escape`, doc_only names and `call` with no function are listed as non-refusing. S6 row and T35 now say "on the `runVar` message path (`expandChatVariables`)". Risks list matches.
- E2 CLOSED. "Where the name set comes from [DC; gate1-v6 E2]. The set is the names the fork's `matcherMap` resolves after its normalisation", the 30 doc_only names excluded, "never taken from the T33 capture list". I6 says "with doc_only names excluded". T14 adds the pass cases `{{img::x}}`, `{{asset::x}}`, `{{inlay::x}}`, `{{slot::x}}`; M69 (optional) added.
- E3 CLOSED. S5: "The output and pending checks run inside the attempt, before any commit (gate1-v6 E3)" with the q4 vector. T30 adds "`{{addvar::n::1}}{{#pure}}{{user}}{{/pure}}` ends with `n` at the fork's 6"; M68 "commit pending writes, then run the output backstop" killed by T30.
- E4.1 CLOSED. Name ends at "the first character outside `[\p{L}\p{N}\s_-]`"; `[{{date]` counts; I6 reworded to the same; M67 reworded.
- E4.2 CLOSED. T29 note adds the three q6 display vectors (`{{date`, `{{DATE`, `[{{date]`) "S4's own kill for M67"; M67 lists T29.
- E4.3 CLOSED. T31: "compared as normalised sets", trailing spaces and `::` trimmed, `:else` checked against the scan loop's `:` branch (parser.svelte.ts:2044, verified).
- E4.4 CLOSED. Tier C in S4, I6 and Kill criteria add "and a chat-variable value written from it", covered by MC-15783's accepted risk.
- E4.5 CLOSED. Grayhall cost now "0 of its 38 written values contain `{{`" [E q2]; Risks and Open items updated.
- E4.6 CLOSED. T29: "asserts only 'refused at `backstop`'" for `tempvar-glue-var2`.

### Changes beyond E1-E4 (none alters a requirement, stage or invariant; two touch tests)
1. NEW T31 guard (not asked by the gate; arguably follows E4.1): "every `matcherMap` key that equals its own normalisation consists only of `\p{L}` and `\p{N}` characters". It is an added test requirement. Risk: if any registered name or alias contains a character outside L/N that survives normalisation (for example a `.` or `$`), T31 would fail and the name-end rule would need revisiting. I did not enumerate the 179 names against this. Not blocking; the S4 implementer finds out at T31. Flag it to the orchestrator as a small scope addition.
2. Editorial: STATUS header line, `[UP]` tag, "Plan v6" retitled "Design v7", History entry, REOPENED/INHERITED lists in Next gate scope, a Gate 1 v6 disposition table, "Gate 1 on v5 ... all ACCEPTED" heading, upstream draft wrapped in a ```text fence, artifacts line mentions mkv7.ps1, the two gate1-v6 non-blocking improvements recorded as [UP] (not adopted), S4 now cites `initMatcher` :1341-1360 instead of :1397.
3. M69 is labelled optional.

## Part 2: source claims (22 checked, 22 VERIFIED, 0 WRONG)
All line numbers match unless noted. Paths: the plan writes names without directory; actual: src/ts/parser/parser.svelte.ts, src/ts/parser/chatVar.svelte.ts, src/ts/drive/backuplocal.ts, src/ts/drive/rtb/settingsFields.ts, src/ts/process/*, src/ts/setting/*. (Minor: the plan's bare file names are ambiguous but the content is right.)

1. VERIFIED parser :1400-1402 `//` returns `''`; :1403 `? ` prefix; :1415 normalisation `toLocaleLowerCase().replace(/[\s_-]/g,'')`; :1417 `matcherMap.get(name)`.
2. VERIFIED parser :1352-1355 doc_only skip; :1356-1359 raw name and aliases set in matcherMap.
3. VERIFIED cbs.ts has 30 `callback: 'doc_only'` registrations (the other 2 hits of the string are a type at :167 and a comment at :2366).
4. VERIFIED `registerFunction(` count 179 in cbs.ts.
5. VERIFIED parser :2144 `nested[0] += risuChatParser(data, arg)` (call re-entry); parser :1364 `risuChatParser: risuChatParser` in the `registerCBS({` injection (:1343). Wording "the cbs.ts injection (:1364" means the parser-side injection into cbs; correct content, ambiguous wording (minor).
6. VERIFIED 13 `risuChatParser(` calls in cbs.ts at :368,382,396,410,420,430,462,479,491,501,513,519,1631.
7. VERIFIED parser :2182-2188 end-of-input rebuild (`{{` or `<` prefix); :2113-2114 `#puredisplay` escapes; :2015-2023 `{` opener handles `{{` and `{#`; :2044 `#`/`:` branch; :236-238 `risuEscape`.
8. VERIFIED cbs.ts :224-230 `secondsArgToMillis`; dateTimeFormat.test.ts:13 expects `April`; dateTimeFormat.ts tokenPattern at :1.
9. VERIFIED chatVar.svelte.ts :32-39 default lookup, :72-77 `subject.mark('chat')` on set.
10. VERIFIED cbs.ts :916-957 setvar family: `runVar` writes, else `return null`; :935 `setChatVar(args[0], args[1], ...)`.
11. VERIFIED backuplocal.ts :390-391 `delete plain.irisEnabled`.
12. VERIFIED settingsFields.ts :103-112 SETTINGS_FIELDS (IRIS_FIELDS included, no rapidCbsEngine).
13. VERIFIED database.svelte.ts :1083 `irisEnabled?`, :1127 `useExperimental`.
14. VERIFIED advancedShellSettingsData.ts :186-198 `adv.experimental` section (rows streamingDisplayOpt, googleToken, cachePoint, googleTrans, claudeRet); advancedSettingsData.ts :138 `condition: ctx.db.useExperimental`, `showExperimental`.
15. VERIFIED tauri.conf.json :84 `"csp": null`; :4 `beforeBuildCommand: pnpm tauribuild`; package.json :14 `"tauribuild": "vite build"`.
16. VERIFIED scriptings.ts :5 `import luaWasmUrl from "wasmoon/dist/glue.wasm?url"`; :550 Lua `risuChatParser` call; v3.svelte.ts :1675 plugin call.
17. VERIFIED pnpm-workspace.yaml :3 `minimumReleaseAge: 4320` (3 days).
18. VERIFIED ci.yml :149-151 "Check the script worker and its glue" step is the last build-job step (new step goes after).
19. VERIFIED index.svelte.ts :587-594 `expandChatVariables`, :592 the only `runVar: true` parse shown; :589 view construction; :2025 and :2074 `promptViewOf`; :730-732 `subject.resolve()` then `expandChatVariables`.
20. VERIFIED cbs.ts :89-96 `PromptView` (`hidden`, `firstSent`, `at`); :149-151 `promptViewAt`; lorebook.svelte.ts :904 and :1062 pass `promptView`.
21. VERIFIED displayParseOptions.ts :14 `buildDisplayParseOptions`; parser :939 `processScriptFull(... 'editdisplay' ...)`; streamingSafe.ts :307 `risuChatParser(source, {...displayOptions})`; vitest.config.ts :44 `testTimeout: 20000`; identityFastPath.test.ts T-A3 at :129, T-A6 at :162-164.
22. VERIFIED cbs.ts :11-14 default `registerFunction` throws (injectable), :232 `registerCBS`; parser.svelte.ts :1481 `blockStartMatcher` start (`#if`/`#if_pure `).

Not checked (UNVERIFIABLE here, SDK outside the worktree): `index.js:351-353` and `index.d.ts:1-3,66-134,106-114` in @panpka/rapidcbs 0.3.2; probe-based [E] claims (g1v5/g1v6 probes were executed by earlier reviewers and are inherited, not re-run). parser :1514-1682 `#when` operator list and the rtb test line ranges were not individually re-read.

## MC IDs (Agents/mc/rcbssize.md, untracked in the worktree)
MC-15700..15709 and MC-15780..15783 all exist; every one carries `Kind: product ruling`, matching the plan's "Kind: product ruling" statements. Titles match the plan's uses (15780 Grayhall/limitation, 15781 kept-tag hook draft, 15782 chat-variable value, 15783 consumed D-5 date, 15709 `#each` routing). MC-777 is cited as the simpler-path rule (existing governance MC, not in the file).

## Blockers
None.

## Omissions
Did not run any test or probe; did not re-verify SDK-side lines; T31's new L/N-only name guard (extra item 1) was not tested against the real name set.
