[REJECT]

# Gate 1 round 1: RapidCBS S4 (#2814), plan v1

## Summary
One SUBSTANTIVE finding (F1, a negative-cache correctness defect the plan introduces against DESIGN's "never cached" list), plus EDITORIAL items and a scope question on G3. Everything else checked holds. Read-only review; no experiments run, no scratch files written besides this report.

## Evidence checked (read, not trusted)
- parser.svelte.ts: dispatchParse (1961-1984), forkChatParser head (1993+), initMatcher/matcher (1341-1424), blockStartMatcher (1481+), resolveParseChara (1912), RisuChatParserArg (1895-1909).
- loader.ts whole file (states, settle, requestDrop, sync, tripRcbs, reset hooks); engine.ts stub.
- scripts.ts 412-499 and the five risuChatParser sites (200, 486, 563, 665, 742); translator.ts:515-540; all non-test `processScriptFull(` callers (13 raw matches, only parser.svelte.ts:939 and translator.ts:525 pass 'editdisplay'; COMPLETE for src non-test).
- displayParseOptions.ts; all non-test callers of buildDisplayParseOptions (Chat.svelte:385, ShellMessage.svelte:779/900, index.svelte.ts:3695 TTS).
- SDK node_modules/@panpka/rapidcbs/dist/index.d.ts (the plan cites index.d.ts without the dist/ segment; same file). No HostRefusal export: plan claim CONFIRMED. `rmVar` takes priority over `runVar` (d.ts:6-15); re-entrant call throws; failed render recreates the instance.
- setting/utils.ts 36-71 (setValue wins over bindKey; SettingCheck routes through setSettingValue); advancedSettingsData.ts rows adv.exp.rapidCbs (166) and adv.useExp (110): neither has setValue today, so L2 red-before-green on T5c is valid.
- bootstrap.ts:583 is the only current `sync` caller; confirms L2 owed.
- cbs.ts: `resolveTargetContext(matcherArg, getDatabase, getSelectedCharID)` is a 3-arg function at :210 (not exported) and `personaChatArg` is a closure inside registerCBS (:263).
- Issues #2814 and #2815 acceptance text (gh); STAGE_HANDOFF-S3 L2-L4; DESIGN S4 section, T-table, mutant table.
- Registered names with characters outside `[\p{L}\p{N}\s_-]` (cbs.ts grep): `//`, `?`, block names (doc_only), and aliases `(`, `)`, `<`, `>`, `;`; `__` is the sixth. Matches SYMBOL_NAMES. No other symbolic names found, so the backstop name set is complete on this source.

## Findings

### F1. SUBSTANTIVE, defect, fix-in-this-PR: no-chat refusal is typed `unsupported`, which the plan caches
- Contract: DESIGN S4 Negative cache: "Never cached: host-text, date-family, hidden, greeting, no-chat, no-write-target, re-entry". Plan step 7(g) throws `HostRefusal('unsupported')` from getListLen when there is no chat, and step 8 stores `unsupported`.
- Scenario: a display parse of template T (uses `{{lastmessageid}}`/list macros reaching getListLen) runs with a resolved character but no chat (subject whose chat is gone, or a render before the chat is bound). Key = (display, hash(T), len, ownerId=char chaId). `unsupported` is remembered. Later the same text for the same owner, with a chat, hits the cache and goes to the fork until a toggle/reload. Wrong outcome: a template that the engine can render is pinned to the fork for the session; and T15's "unsupported cached, no-chat not cached" cannot both be asserted.
- Closure: add a `RefusalKind` `no-chat` (not in the cacheable set) for 7(g), and a T15 case: no-chat refusal, then the same template with a chat attempts the engine. A mutant "no-chat typed unsupported" is killed by that case. (S5 may reuse the kind.)

### F2. EDITORIAL: cache key shares display and display-script options
- Key is (group, hash, len, owner) with group `display` for both Chat display (rmVar:true, visualize:true) and processScriptFull editdisplay (neither flag). A `kept-tag` for `{{setvar::..}}` in display-script (tag kept, no rmVar/runVar) is cached and then suppresses the engine for the identical text under display options, where setvar is stripped. Speed only; the usual order (display parse first, script pass sees expanded text) makes it rare. Smallest fix: include `rmVar`/`runVar` bits (or a `display-script` subgroup) in the key. DESIGN fixes only group+hash+len+owner, so this is a refinement, not a breach. Also note M15 (key ignores group) has only one real group in S4; kill it at the cacheKey unit level with a second group string.

### F3. EDITORIAL: marker spread runs with the setting off
- Step 3 spreads `...(mode === 'editdisplay' ? {engineGroup:'display'} : {})` into five option literals on every processScriptFull call, hook or not. dispatchParse's `!hook` branch stays byte-identical, but this adds an allocation per script pass while off, against the "no extra work" invariant as the brief states it. Fix: one module-level frozen `DISPLAY_MARK` object, or compute the options object once per call; the key is only present for editdisplay. Optionally also gate on `promptView === undefined` so a prompt-time editdisplay pass can never carry the marker (no such caller exists today: grep above).

### F4. EDITORIAL: exported `resolveTargetContext` is not "unchanged"-usable
- It takes `(matcherArg, getDatabase, getSelectedCharID)`; `personaChatArg` closes over `getDatabase`/`getSelectedCharID`. The plan's step 2 and the cache owner-id expression `resolveTargetContext(arg)` read as one-argument calls. State the wrapper (host binds getDatabase and `get(selectedCharID)`) so M18/M20 (persona via selection) stay killable; T17 already covers them. G1 itself ACCEPTED (see below).

### F5. EDITORIAL: pin engine re-entry flag lifecycle
- Plan step 11 does not say the "attempt running" flag clears in `finally`. A stuck flag would turn every later dispatch into a silent, uncached `re-entry` refusal (engine permanently off, no trip). T16 would only catch it indirectly. Add to T19: after an attempt that throws (engine error, HostRefusal), the next dispatch attempts the engine; and `abandoned` resets at attempt start.

### F6. EDITORIAL: T34 cap
- "About 15 s per test" by wall clock makes coverage CI-load dependent. Cap by case count (calibrated to < 10 s locally) and print seed and count; wall clock only as a safety stop.

### F7. EDITORIAL (non-blocking improvement): host exceptions count as engine errors
- Any non-HostRefusal throw (for example a TypeError from a host read of transient store state) is `engine`, cached and counted toward the breaker. DESIGN says so (3 engine errors), so conforming; just note T16/T15 should use SDK-origin errors plus one host-origin error so the choice is explicit.

## Rulings on Open items
- G1 (cbs.ts exports in S4): ACCEPT. A host copy is the M18/M20 risk; the exports are read-only and S5 needs them anyway. Keep behaviour identical (T17 red-before-green via M18/M20).
- G2 (translator.ts:525 marked): ACCEPT. Source claim CONFIRMED: translator.ts:525 calls processScriptFull(..., "editdisplay", ...); it is a display-mode regex pass (MC-15701). DESIGN's "only ParseMarkdown" is refuted. Add an eligibility case for it in T25/T17.
- G3 (T33 prompt column and T35 runVar half to S5): technically sound (no prompt marker in S4, so no prompt parse is eligible, every prompt write refuses; the column would be vacuous through the router). It does drop acceptance rows, though: #2814 acceptance lists T33 and T35 without carve-outs, and #2815's acceptance lists only T18, T20-T23, T28, T30, so those two halves are owned by nobody. SCOPE QUESTION for the maintainer, not a reject. Required either way: comment on / amend #2815 acceptance to carry "T33 prompt column, T35 runVar half" (and the PR body for #2814 names it), otherwise the rows are silently lost.
- G4 (setValue on adv.useExp): ACCEPT. SettingCheck goes through setSettingValue, getValue falls back to bindKey, so keeping bindKey is safe. Test both rows.
- G5 ("every dispatch" means every hooked dispatch): ACCEPT. Turn-off via a non-row path is caught at the next hooked dispatch, which also uninstalls the hook (dropEngine nulls it); loader reset hooks run synchronously and do not call sync.

## Acceptance and mutant mapping
- T12-T17, T19, T24, T25, T26b, T29, T31-T35, D3, T5c-update, T9b, T9c each have a named test file; the red-before-green classes in the plan table are plausible: T5c (spy never called on main), T9b (stub engine installs no hook), T13/M10, T15, T16, T17 (M-S4d: zero attempts), T25 (M-S4e). T24/T31/T32 are correctly labelled guards.
- DESIGN S4 mutants M9-M11, M13-M20, M22, M35, M37, M40, M50-M52, M55-M59, M61-M67, M69, M70 all appear with a killing test; M36 (non-string guard) was S1/T26a and is not re-listed, fine. M56 is killed in T32/T34 as DESIGN says. New M-S4a..h are sensible; M-S4g's off-by-one is real (dispatchParse increments before the hook: parser.svelte.ts:1969-1974) and the plan's `(copy.callStack ?? 1) > 1` is correct.
- Plan corrects DESIGN's reference: fork nested parses call `forkChatParser` directly (initMatcher passes `risuChatParser: forkChatParser`, parser.svelte.ts:1364), so the options row mainly guards callers that reuse one options object and host-callback re-entry, as T19 models.
- Router eligibility: only buildDisplayParseOptions (Chat, ShellMessage, TTS 3695) and the two editdisplay processScriptFull sites would carry the marker; v3 (v3.svelte.ts:1694 is editprocess), Lua, triggers and studio carry none. MC-15702 holds, given T25's source guard.

## Owed rows
- L2: planned (step 12 plus hook sync); T5c red on main. OK.
- L3: dist check (e)/(g) is scoped to the engine chunk (checkRcbsDist.mjs:8-12, :120). New engine-only modules will not contain createObjectURL unless an engine-only dependency does; the CI log line is the proof, as planned. OK.
- L4: planned as a PC live check after C1; acceptable, with the dev-console probe. OK.

## Other constraints
- No protected path in the expected-files list (styles.css, settings.json, ci.yml, docs/branding, Legal.svelte: none). No en.ts keys, so no locale work. No static platform.ts import is planned; T9c plus the engine-chunk-only import discipline cover the main graph; cbs.ts has no platform import (grep).
- T34 timeout: bounded in intent; see F6.
- ttsModes `toEqual` shape update is correct to plan (displayParseOptions.ts adds a key).

## Maintainer questions
- G3 scope: accept moving the T33 prompt column and T35 runVar half to S5 (with #2815 acceptance amended), or require S4 to run them directly against the host without the router? (policy-conflict: issues #2814 and #2815 disagree on ownership.)

## Simpler path (advisory)
None found. The tiered refusal plus backstop is already the simplified mechanism; one possible reduction is dropping the negative cache for `engine`/`unsupported` entirely (the breaker bounds repeated failures) but MC-15706 settles it.

## Limitations
No code run: the plan is design-only. Whether the engine ever calls setChatVar in display (rmVar:true, so SDK strips setvar) relies on the SDK doc (d.ts:6-15) and the prototype differential, not re-executed here.
