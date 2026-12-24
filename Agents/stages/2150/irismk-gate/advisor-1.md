DIRECTION: stop mirroring the render chain; make the list a context-free scan of the raw proposed text ("context may add a listing, never remove one"), ask the maintainer two questions first (what the list reports; what the empty result says), and write revision 4 from the answer.

# Senior-advisor escalation: #2651 background markup disclosure list after three Gate 1 rejects (irismk-advisor)

## Summary
- Trigger: three consecutive substantive Gate 1 `[REJECT]` rounds (g1-r1 S1/S2, g1-r2 S-1, g1-r3 S-A). It applies. With the two rejected rounds of the same list in the Iris v2 design (g1-r4 R4-S1, g1-r5 R5-S1), the list has six substantive findings in five rounds.
- Every one of those findings has the same shape, and none of the reviews named it: the classifier's own model of context (a parse, a rewrite, a decode, a stage) judged a token inert, and the real path's context differed. In every counterexample the class's literal marker is present in the raw proposed text. EXECUTED: a crude literal scan of the raw text lists all 15 inputs I replayed (Evidence).
- The mechanism of revision 3 plus the S-A fix is probably complete. It cannot be shown complete at Gate 1, it costs edits at four sites in three render-path files and a permanent coupling to every future render step, and it buys precision that no ruling asks for. Over-listing is allowed by the contract; the designs never used that licence.
- Recommended mechanism: a literal, context-free scan of the raw text. It needs no mirror, no shared render functions, no sanitizer reasoning and no stage order. This changes what the list claims (what the code contains, not what will render), so it is put to the maintainer as PQ-1, with "build later" and "never" as separate options. PQ-2 is the wording of the empty result.
- One caveat found by execution: remote addresses hidden with `&Tab;` or `&NewLine;` escape the current `irisLinks.ts` scan when it reads raw text. Revision 4 must close that (Strategy step 4). The shipped link warning has the same gap (Side observation).
- Blocking: PQ-1 blocks revision 4. Nothing else is blocked.

## Answers to the brief's questions
1. Structural cause: see ROOT CAUSE.
2. A render-accurate classifier is achievable in principle and not at proportional cost. A sound but imprecise one is cheap. The single principle: context may add a listing and may never remove one; every check reads the raw proposed text.
3. Yes, the simpler product is the literal scan plus the fixed note. For the classes carried by a tag name, CBS and encoded styles it cannot under-list by construction; for remote addresses it rests on one decoding lemma. It is a change of claim: PQ-1 and PQ-2.
4. See RECOMMENDED STRATEGY, branch A (recommended) and branch B (if the maintainer keeps the render-accurate list).

## ROOT CAUSE
- **The claim is universal and the mechanism is a simulation.** The acceptance rule is "no class reachable from the proposed text alone is under-listed", and the card's empty line states it as a fact ("No scripts, embedded pages, forms, CBS or files from other sites."). A design can only argue that for all inputs; a reviewer needs one input. The classifier simulates a chain it is forbidden to run (I10): CBS, assets, script pass, inlays, thoughts and tools, `encodeStyle`, the HTML tree builder, DOMPurify with four hooks, the `risu-style` decode, CBS again, the CSS scoper, serialization and a second parse [R `BackgroundDom.svelte` effect; `parser.svelte.ts` `ParseMarkdown`, `trimMarkdown`, `sanitizeTrimmed`, `decodeStyleContent`]. HTML tokenization is context-sensitive, so every rewrite before the parser and every decode after it can change what is inert.
- **Six findings, one class.** In each, context was used to decide that something is not there:
  | finding | what the classifier's view hid | literal marker in the raw text |
  |---|---|---|
  | R4-S1 | hex inside an authored `risu-style` was not a `<style>` block | `<risu-style` |
  | R5-S1 | the classifier's own neutralization deleted an attribute span | `<iframe`, an outside address |
  | r1 S1 | the raw parse saw a comment that the `<tool_call>` rewrite removes | `<iframe`, an outside address |
  | r1 S2 | the classifier's `textContent` stopped the hex decode early | `<risu-style` |
  | r2 S-1 | the placeholder parse replaced the body with a frameset | `<iframe`, `url(` with an address |
  | r3 S-A | the CBS check read the string after two steps that hide text | `{{` |
- **Each round repaired the counterexample, not the class.** Every review's "Simpler path" said the mechanism holds and no rewrite is needed, then named a local fix. Each fix added a mirrored step, a placeholder or a moved check, and with it a new seam. Revision 3's invariant M (share, do not mirror) was the first step toward a principle; it was applied to the rewrites and not to the identity checks, which is S-A.
- **The scope cut reset the count, not the approach.** irisv2-P11 took the list out of E4 after two rejects. The follow-up started from the pitfall list and the same idea: predict the rendered tree.
- **The precision was self-imposed.** No ruling says commented-out or quoted markup must not be listed. MC-13893 and MC-14193 make the tick the control. Only precision needs fidelity; soundness does not.

## MISSED INSIGHT
- **A tag name is literal.** The HTML tokenizer decodes no character reference in a tag name, and neither DOMPurify nor `sanitizeTrimmed` creates an `iframe`, `frame`, `object`, `embed`, `form`, `script` or `link` element. So an element of a listed kind can exist in the shown background only if `<name` is in the parser's input, and (next point) only if it is in the proposed text.
- **No code-free step joins two pieces of the text.** `replaceThoughtsBlocks`, the `<tool_call>` replacement and `encodeStyle` each put app markup that starts with `<` between the pieces they separate [R `thoughts.ts`; `parseThoughtsAndTools`; `encodeStyle`]. Only steps that need a CBS marker can join pieces (CBS itself, asset macros, the signature-inlay removal), and the script pass is the fixed note's subject.
- **So a scan of the raw text is sound for free.** It has no context to get wrong and no stage to confuse. S-A cannot happen when every check reads the raw text. The join-context limitation of revision 3 also shrinks: existing text on the other side can no longer reveal or hide a marker, only complete one that is split across the join.
- **In a union, the precise walk buys nothing.** A walk added on top of a literal scan can only add listings the scan missed. The only such listings are attribute values hidden behind character references, and a decoding variant covers those without a tree.
- **The empty line sets the severity.** While the card asserts absence, every divergence is a false statement and therefore substantive. A line that says what was looked for turns a future miss into a quality defect.

## RECOMMENDED STRATEGY
1. **Ask the maintainer PQ-1 and PQ-2 now** (AskUserQuestion; text below). PQ-1 blocks revision 4.
2. **Branch A (recommended; PQ-1 answer 1): the list is a literal scan.** One principle, stated in the plan as its invariant: every check reads the raw proposed text or a decoded variant of it; nothing is ever unlisted because of where it sits (comment, attribute value, raw-text element, tool call, frameset, another tag).
3. Rules for the classes carried by markers, all on the raw text, ASCII case-insensitive:
   - CBS: the same identity check the parser's early return uses (`{{`, `{#`, a role tag). Share that one predicate from an import-free leaf so the two cannot drift; that is the only render-path edit in this branch (its move was judged neutral in g1-r1 item 3 and g1-r3 item 3). The existing CBS line ("What it changes isn't checked here") then covers everything CBS, asset macros and inlays can produce.
   - Encoded style: `<risu-style` anywhere lists the "encoded styles" line, always. Nobody authors hex by hand, so its presence is the information. Decoding the bodies to add the remote-style or CBS line is optional and may only add.
   - Embedded pages: `<iframe`, `<object`, `<embed` (and `<frame` if kept; do not let it match `<frameset`).
   - Forms: `<form`, or an `action` attribute name followed by `=`.
   - Script: `<script`, an `on…=` attribute name, `javascript:` or `vbscript:` in a decoded variant with whitespace and controls removed.
   - Remote style: `@import` or `<link` in any variant, or an outside address together with any style text. `@import` lists by itself: a `data:` stylesheet can carry further loads with no address in the text.
   - Remote address: an outside authority anywhere in any variant.
4. **The one lemma that needs care: value decoding.** Tag names cannot be encoded; addresses can. The scan runs on these variants and lists a class if any variant has it: the raw text; the text with character references decoded; and the CSS-unescaped form of each (references first, CSS escapes second, which is the real order for a `style` attribute). Requirements:
   - Reference decoding must cover every named reference, not a hand list. EXECUTED: `ht&Tab;tps:/&Tab;/h.invalid/a.png` and `/&NewLine;/h.invalid/a.png` resolve to remote addresses (jsdom 28.1.0, parse5), and `irisLinks.ts` `decoded()` names only `sol`, `colon`, `bsol` and `period`, so its raw-text scan misses both. Preferred: let the platform decode (an inert parse of the text with every `<` escaped first, read back as text; no element can form). Alternative: a table, with a row that proves it complete for U+0009, U+000A, U+000D, `/`, `:` and `\` against the WHATWG list.
   - CSS unescaping must include the backslash-newline continuation inside strings (it deletes both characters and can join two slashes).
   - Over-decoding is over-listing and is fine.
5. **What stays from revision 3, unchanged:** the component and its parts, the placement on both cards above the tick and the raw `change.after` inputs (T14 to T17), the joined line on module cards, the fixed note, the load guard that classification pulls in none of the parser, CBS, scripts, inlays or stores modules (T13 part 1), `hasOutsideAuthority` in `irisLinks.ts`, the locale process, and T19 if the "(they won't run)" wording stays.
6. **What leaves:** `markupScan.ts` as a shared render leaf (apart from the CBS predicate), invariant M, `backgroundParseInput`, V1/V2 and `removeMacros`, the `DOMParser` tree walk, the element-child rule, T5/T6/T24 to T28 as mirror rows, mutants M27 to M30, and the edits to `BackgroundDom.svelte`, `modules.ts`, `encodeStyle` and `decodeStyleContent`.
7. **Tests for branch A** (designer sizes them; rows are mutant-only on a new module):
   - A history row: all the Gate 1 counterexamples of the six findings as literal fixtures, each listing its class. Mutants: scan a parsed or rewritten view instead of the raw text; check CBS after any rewrite.
   - Value rows: the two reference cases above, CSS escapes, the continuation case, reference-then-CSS in a `style` attribute, a `data:` `@import`. Mutants: no reference decoding; a four-name table; no CSS unescape.
   - A guard on the no-join premise: in every shipped locale, `cot` and `toolCalled` hold none of `<`, `/`, `\`, `:`, `@`, `&` (a compatibility guard; it passes before and after).
   - Case and boundary rows: `<IFRAME`, `<RISU-STYLE`, `<frameset>` alone lists nothing.
8. **Copy consequences of branch A** (ui-copy and translator; they follow from PQ-1 answer 1):
   - "Found in this code" is now literally true, and the user can find each marker in the escaped text above the list.
   - The remote-media line cannot exclude plain links, so it names addresses of other sites rather than only images, audio and video.
   - The encoded-style line no longer says "couldn't be checked" for a subset; it says the styles are encoded and not read here.
9. **Branch B (PQ-1 answer 2): keep the render-accurate list.** Revision 4 is revision 3 plus:
   - Name the stages in the plan: the joined raw text; the text after the shared thoughts-and-tools and `encodeStyle` steps; each decoded style body. A table maps every rule to the one stage it reads.
   - Every identity check of a code step (CBS, asset macros, inlays) reads the joined raw text; the CBS check also reads each decoded body. No check reads the post-rewrite string. Rows: the two g1-r3 inputs. Mutant: the check on the parse input.
   - State the hook-null precondition of g1-r3 E-A.
   - PQ-2 applies here too.
   - Stop rule: one more substantive reject on this branch ends it. Do not write a revision 5; switch to branch A (ask the maintainer only if PQ-1 was answered 2 with a stated reason).
10. **Gate 1 round 4 brief.** Name the claim under review exactly, so the reviewer attacks the right thing. For branch A that is four lemmas: tag names are literal; no code-free step joins pieces; marker-free text passes the code steps unchanged; the value variants are closed under references, CSS escapes and URL leniency. Over-listing is not a finding. The round count continues at 4.

## Maintainer questions (AskUserQuestion; PQ-1 blocks revision 4)
Context to show: the list on an Iris background proposal has been rejected at review five times (six findings), each time because some unusual input made it miss something. The tick and the full text are unaffected either way.

**PQ-1. What should the list report?**
- 1 (recommended) "What the code contains". The list names every kind whose marker appears anywhere in the proposed code, including inside comments or quoted text, and says that CBS and hex-encoded styles are not read. It mentions more than will take effect (a plain link also counts as an address of another site). It is small, and it does not touch how backgrounds are shown. Proposed `Kind: product ruling`.
- 2 "What will actually show". The list names only what the shown background would contain. It needs the list to share six functions with the background renderer (three render files change) and to be kept in step with every later render change. This is the design that was rejected.
- 3 "Not in this ticket, build later". #2651 is parked; the tick and the full text stay as shipped in E4. Proposed `Kind: scope cut`, the issue stays open.
- 4 "Never / not wanted". #2651 is closed. Proposed `Kind: product ruling`.

**PQ-2. What does the card say when nothing is found?** (answers 1 and 2 of PQ-1 only)
- 1 (recommended) A scoped line: nothing on this list was found in this code. The fixed note stays under it.
- 2 The current line, a guarantee: "No scripts, embedded pages, forms, CBS or files from other sites."
- 3 No line: only the fixed note shows.
- Exact strings are the ui-copy step's and the translator's, after the answer.

## NEXT INVESTIGATION (decidable; designer, before writing revision 4)
1. Reference decoding. Can the platform decode be used from the classifier without loading any forbidden module (it is one inert `DOMParser` call, already accepted as premise P8)?
   - Yes: use it; no table exists; the value rows compare nothing by hand.
   - No (for example the module must stay import-free and DOM-free): list every named reference for U+0009, U+000A, U+000D, `/`, `:`, `\` from the WHATWG table and pin the set with a row. I confirmed `Tab`, `NewLine`, `sol`, `colon`, `bsol` by execution; I could not enumerate the whole table (the installed `entities` package does not export its map), so the set is UNCERTAIN until this is done.
2. Locale words. Grep `cot` and `toolCalled` in all eight locale files (I saw definitions only in `en.ts` and `ja.ts`).
   - None holds `<`, `/`, `\`, `:`, `@` or `&`: the no-join premise holds; pin it with the guard row.
   - One does: scan the output of the shared thoughts-and-tools step as one more variant (the r2 move of that function, already reviewed), or ask the translator to change the string.
3. Is `frame` worth listing? In body context the parser ignores `<frame>`, and a frameset document renders nothing (g1-r3 control). If the designer confirms both from the HTML standard, drop it; otherwise keep it with a name boundary.

## DO NOT
- Do not patch S-A alone and resubmit revision 3 without the maintainer's answer. Reason: the reviewer's "one-line slip" is true and is also the sixth instance of one class; the streak rule exists for this.
- Do not let any parse, rewrite or decode remove a listing. Reason: that is the class of all six findings. A context-aware pass may only add.
- Do not keep the mirror under a literal scan "for precision". Reason: in a union the scan decides what is listed, so the mirror's four render-path edits and its 27 mutants would buy nothing.
- Do not hand-list character references or CSS escape forms where the platform can decode. Reason: an enumeration is what a fresh reviewer refutes; `&Tab;` already refutes the current four-name list.
- Do not copy the CBS identity check into the classifier. Reason: a new CBS trigger added to the parser would silently under-list; share the predicate.
- Do not exclude `a[href]`, comments or `title` values to reduce noise. Reason: each exclusion needs context, which reopens the class. Reword the line instead.
- Do not use the list's result to gate, pre-tick or reorder anything, and add no refusal or provider check. Reason: MC-13893, MC-14193, MC-14640; the list is information only.
- Do not cite MC-15060 (irisv2-P11) as a reason for or against either branch. Reason: it is a scope cut (MC-14060).

## UNCERTAINTY
- Whether revision 3 plus the S-A fix has another under-listing: not found in a bounded search (sanitizer hooks, the leading-whitespace step of DOMPurify's `_initDocument`, nested `risu-style`, namespace checks, the uppercase `risu-style` fast path, which only over-lists). Not finding one is not a proof; that is the point of ROOT CAUSE.
- The two tag lemmas of branch A are argued from the HTML standard and from reading `thoughts.ts`, `parseThoughtsAndTools` and `encodeStyle`. They were not executed in a browser. The `$` patterns of `String.replace` in the tool name draw only from the locale string, which is why investigation 2 exists.
- Serialization and the second parse (`{@html}`) are inherited from DOMPurify's contract in both branches (premise P8), as is the "(they won't run)" wording, which asserts the existing sanitizer's behaviour and is pinned only on fixtures (T19).
- The remaining join-context case in branch A: a marker or an address split across the join of the character's background and a module embedding (for example a `src` that ends with `/` on one side and starts with `/host` on the other; the URL parser drops the newline between them). It needs existing text on the other side, so it stays a PR-body limitation as in g1-r2 E-2.
- My scan prototype is crude: it listed "embedded pages" for the two frameset inputs without an iframe because `<frame` matched `<frameset`. That is over-listing and a boundary detail, not a soundness issue.
- I replayed 15 of the 18 inputs named across the six findings (PARTIAL). The three left out are same-shape variants: the third R5-S1 anchor, and the `noembed` and iframe-child forms of r1 S2. Each holds its marker by inspection.

## Side observation (not this ticket's finding; the Orchestrator dispositions it)
- The shipped link warning reads raw proposal text through `irisLinks.ts` `linksAdded`. EXECUTED: `linksAdded('', '<img src="ht&Tab;tps:/&Tab;/h.invalid/a.png">')` names no host, while jsdom resolves that attribute to `https://h.invalid/a.png`; the same holds for an `a[href]`. Branch A's reference decoding, if placed in `irisLinks.ts`, corrects it as a shared-cause change (MC-091) and needs one row in `irisLinks.test.ts`. Under the honest-agent guard this is small; whether it rides in this PR or becomes a follow-up is the Orchestrator's offer to the maintainer.

## Evidence
- Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/irismk`, branch `claude/irismk`, HEAD cb4424984, `git status --short` empty after my runs. No repository writes. Node v24.19.0; jsdom 28.1.0, parse5 8.0.1, DOMPurify 3.5.0 resolved from the worktree's `node_modules`.
- Read [R]: the three plans; `g1-r1.md`, `g1-r2.md`, `g1-r3.md` (irismk); `Agents/stages/2374/design-gate/advisor-esc.md`, the R4-S1 and R5-S1/E-2 sections of `g1-r4.md` and `g1-r5.md`; `DESIGN.md` section 5 and the follow-up paragraph of section 16; MC-13893, MC-14193, MC-15060 in `Maintainer-Context.md`; `BackgroundDom.svelte` (whole); `parser.svelte.ts` (trim hooks, `parseInlayAssets`, `parseThoughtsAndTools`, `ParseMarkdown`, `trimPurifyConfig`, `trimMarkdown`, `sanitizeTrimmed`, `encodeStyle`, `decodeStyleContent` head, `isCbsIdentityText`, `dispatchParse`, `forkChatParser` head, the `needsSourceAccess` gate of `parseAdditionalAssets`); `thoughts.ts` (whole); `irisLinks.ts` (whole); `irisReview.svelte.ts` head; `process/scripts.ts` `runScriptPass` head; the non-test readers of `backgroundHTML` and `moduleBackgroundEmbedding` (38 files by grep, COMPLETE for that search; I opened `chatBackground.ts`, `scriptings.ts` and `ChatScreen.svelte` matches only, and rely on g1-r3 for "BackgroundDom is the only renderer").
- EXECUTED, diagnostic experiments (scratch, outside the repository):
  - `node floorprobe2.mjs <worktree>/src/ts/iris/irisLinks.ts`, exit 0: 23 cases, 21 listed as expected, 2 missed. All 15 historical inputs and the control passed; the two misses are the `&Tab;` and `&NewLine;` address cases (they use the real `linksAdded`). The scan is my prototype, not the plan's classifier, and it proves only that the markers are present in the raw text.
  - A jsdom one-liner (base URL `http://tauri.localhost/`): `img[src="ht&Tab;tps:/&Tab;/h.invalid/a.png"]` resolves to `https://h.invalid/a.png`; `img[src="/&NewLine;/h.invalid/a.png"]` resolves to `http://h.invalid/a.png`; the same `a[href]` resolves to `https://h.invalid/x`.
  - `entities` 8.1.0 `decodeHTML`: `&Tab;`, `&NewLine;`, `&sol;`, `&colon;`, `&bsol;`, `&period;`, `&lpar;`, `&commat;` decode; `&tab;` and `&newline;` do not.
- Reasoning, not executed: the tag-literal and no-join lemmas; the claim that revision 3 plus the S-A fix shows no further divergence; Chromium behaviour.
- Accepted from the Gate 1 reports without re-running: the probes behind S1, S2, S-1 and S-A, and their source readings of DOMPurify 3.5.0.

## Artifacts (outside the repository)
- `C:/Users/yor42/AppData/Local/Temp/irismk-advisor/probe/floorprobe2.mjs` and `out-floor.txt` (its output).
- `C:/Users/yor42/AppData/Local/Temp/irismk-advisor/probe/floorprobe.mjs`: a first copy with a broken regular expression from shell quoting; it never ran and is superseded.
- This file: `C:/Users/yor42/AppData/Local/Temp/irismk-advisor/advice.md`.
