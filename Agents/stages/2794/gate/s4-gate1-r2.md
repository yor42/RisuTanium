[EDITORIAL]

# Gate 1 round 2: RapidCBS S4 (#2814), plan v2

## Summary
F1 is closed. F2-F7 are applied in the plan body, not only in the response section. No new SUBSTANTIVE defect found. Two EDITORIAL wording points (E1, E2). Read-only review; no code run (design-only plan). No scratch written beyond this report.

## Evidence checked (source read)
- DESIGN.md S4 :147-289 and :262 (never cached: host-text, date-family, hidden, greeting, no-chat, no-write-target, re-entry; cached: engine, unsupported, write-not-allowed, kept-tag), :158 (no-chat listed under S5).
- cbs.ts:210-218 (resolveTargetContext reads only matcherArg.subject; 3 params, not exported), :260, :263-264 (personaChatArg reads only subject), :297, :420. The plan's F4 source correction is CONFIRMED.
- parser.svelte.ts:1341-1384 (getDatabase / get(selectedCharID) bindings), :1961-1984 (dispatchParse: callStack increment before the hook, copy passed, fork restores).
- scripts.ts: five risuChatParser option literals at :200, :486, :563, :665, :742 CONFIRMED; runScriptPass has `promptView` parameter. All non-test `processScript(Full)(` callers (listed by grep, COMPLETE for src non-test): only parser.svelte.ts:939 and translator.ts:525 pass 'editdisplay'; HypaV3 utils.ts:182, v3.svelte.ts:1694 are editprocess; index.svelte.ts callers are editoutput/editprocess/editinput. No variable-mode caller.
- SDK d.ts 0.3.2: LIST_KEYS = messages, messageTexts, messageRoles, emotions, displays, assets, charLorebooks, chatLorebooks, moduleLorebooks; getListLen contract; no HostRefusal export.
- Prototype zzDadapter.ts:5, :136-143 (getListLen throws only for messages/messageTexts/messageRoles when no chat), :168-170 (getLastMsg returns undefined without chat).

## F1 closed
- New kind `'no-chat'` in RefusalKind (step 4); `CACHEABLE_KINDS` = engine, unsupported, write-not-allowed, kept-tag, so no-chat is never remembered (step 8 `remember` consults it). Matches DESIGN :261-262.
- Host step 7(g) throws `('no-chat','evaluation')`.
- T15-nc: no-chat refusal leaves `cacheSize()` unchanged, then same text with a chat attempts the engine. Mutant M-S4k (typed `unsupported`) would cache the first, so the second parse is a 0-attempt cache hit and the assertion fails: killed. M29 also killed. T31 pins CACHEABLE_KINDS. The scope move from S5 to S4 is justified (silent display difference per DESIGN I2, MC-091) and named for the PR body.

## F2-F7 dispositions
- F2 key flags: in step 8 body, T15-flags + M-S4i; M15 killed at unit level. ACCEPTED.
- F3: step 3 computes once per pass, plain property, promptView gate; T25 + M-S4l. ACCEPTED (verified five literals plus cache-key literal).
- F4: ctxOf wrapper, Pick<matcherArg,'subject'> narrowing; verified types suffice. ACCEPTED.
- F5: step 11 try/finally, abandoned reset at start; T19 (b)(c), M-S4j, M-S4m. ACCEPTED.
- F6: fixed N per option set, seed and N printed, 60 s safety stop. ACCEPTED.
- F7: T15-host, T16 includes a host-origin error; risk listed. ACCEPTED.
- G1/G2/G4/G5/G3 rulings applied; G3 is covered by MC-15820 (scope cut), not a finding.

## Behavioral contracts (no new defect)
- Display-path routing: marker only from buildDisplayParseOptions and `editdisplay` without promptView; v3/Lua/trigger/studio unmarked (T25, M-S4e, M-S4l).
- Cache key and sets: as above; owner via ctxOf.
- Breaker: 3 errors / 600,000 ms, dropPanpkaRcbs (T16, M17).
- Backstop: names from isRegisteredCbsName after normalisation, doc_only excluded, SYMBOL_NAMES (T14, T31, T29).
- Re-entry: flag lifecycle pinned.
- Setting off: hook null, `!hook` branch unchanged; scripts.ts adds one conditional per pass.

## Acceptance and mutant mapping
T12-T17, T19, T24, T25, T26b, T29, T31-T35 (display parts), D3 each map to a named test with a pre-fix/mutant class. Every DESIGN S4 mutant and M-S4a..m has a killing test. File lists: W1 (23 files), T1 (11 files) and W2 (production files named by a finding) exclude src/styles.css, .claude/settings.json, .github/workflows/ci.yml, docs/branding and src/lib/Others/Legal.svelte.

## Findings
- E1 EDITORIAL (known-limitation): step 7(g) says getListLen throws no-chat "when ctxOf(arg).chat is undefined" without naming keys. The prototype throws only for messages/messageTexts/messageRoles. State that the throw is limited to those three keys and that the other list keys keep (d)'s `unsupported`; otherwise an implementer could throw no-chat for unimplemented keys and bypass the cacheable `unsupported`. Smallest fix: one sentence in 7(g).
- E2 EDITORIAL: T15-nc's "subject whose chat is gone, owner X" must resolve to an owner with no chat (subject.resolve() returning `{owner, chat: undefined}`, or no subject with a selected char lacking chats[chatPage]). A subject that does not resolve gives char undefined, so the owner id is '' and the "same owner X" step would not share the key. Smallest fix: state the fixture shape in the T15-nc row.

## Maintainer questions
None.

## Simpler path (advisory)
None found.

## Limitations
Plan-level review only; the T17 no-chat claim (engine `lastmessageid` differs from the fork's `''`) is inherited from the prototype comment and settled by execution in T17, as the plan states.
