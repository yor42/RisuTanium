STATUS: PLAN READY

# Plan revision 6: Iris v2 background markup disclosure list (#2651), carrier and presence scan

Designer, 2026-12-24. Worktree `claude/irismk` at origin/main cb4424984 (only `?? Agents/mc/irismk.md` untracked). Tier 2, contract: security boundary (I10; the tick stays the control, MC-13893, MC-14193). Revises r5 after Gate 1 r5 [REJECT] (`%TEMP%\irismk-gate\g1-r5.md`: S1, E1-E4).
- Orchestrator ruling on the stop rule: no new advisor round. S1 is a one-rule correction inside the advisor's carrier principle (`advice-2.md`).
- Binding product rulings: MC-15890 to MC-15894. MC-15060 is a scope cut, history only (MC-14060).
- By reference; no literal patches. The Gate 1 round count continues at 6.

## Summary
- **Principle, stated once.** Every check reads the raw text or a decoded variant (`t`, `R(t)`, `C(t)`, `C(R(t))`), so context can add a listing and never remove one. **An opaque carrier, whose content the scan does not read, lists every class its content can carry when shown.**
- **The r6 change (S1).** `<risu-style` also lists `cbs`. Its hex body is decoded, run through CBS (`forkChatParser`) and scoped, so it can carry style and CBS, and nothing else (enumeration below, with source). No copy change.
- **Opaque carriers enumerated:** the `risu-style` hex body, CBS-family expansions, and `data:` URL payloads. Nothing else in the render chain decodes or expands proposal text unread by the scan (search below).
- **Unchanged from r5:**
  - the style line (MC-15894);
  - the presence-only address line;
  - `irisLinks.ts` with `R`, `C`, the lenient protocol-relative pattern and the `R(t)` ∪ `C(R(t))` union (MC-15892, MC-15893);
  - the cards, component, note, joined line, I10, and the history and value rows.
- **E1-E4:**
  - the link-warning claim is restated (before-side suppression is part of the symmetry);
  - S1L gains the U+FEFF row, and M10 is restated;
  - M7 moves to the link warning with an FF row;
  - the coverage rule is restated as style or address.
- 11 `en.ts` keys. No product questions.

## Requirements and scope
- **In:**
  - the proposed `backgroundHTML` (character) and `backgroundEmbedding` (module) on the `needsReview` background paths;
  - the link warning's decoding and leniency for every Iris text field (`irisProposal.ts` `LINK_WARNING_PATHS`, `irisListProposal.ts` `linkPart`).
- **Out:**
  - modelling CBS, macros, inlays, scripts, plugins, the sanitizer or any render step (MC-15890);
  - reading CSS or any carrier's content (MC-15894);
  - refusals, provider checks, tick or Apply changes (MC-13893, MC-14193, MC-14640);
  - a CSS-comment-free variant (advisor DO NOT).
- **Accepted over-listing (MC-15890, MC-15894):**
  - the word `style`, `xmlns="http://…"`, `//` anywhere (`*//*`, joins across deleted whitespace);
  - markers in comments, values and tool calls;
  - `on…=`/`action=` in text;
  - `<object>`, `<embed>` and `<link>`, which the sanitizer removes but the list names;
  - `cbs` for every `<risu-style`, including one whose body holds no CBS.
- **Known limitations (PR body):** join context with existing text; module cards name no hosts; the link-warning behaviour changes in Risks.

## Approach and stages
One PR, one stage.

### Rules (every predicate on every variant `v`; ASCII case-insensitive; `strip(v)` deletes every U+0000-U+0020; output in table order)
| class | listed when `v` has |
|---|---|
| `script` | `<script`; `on[a-z]+\s*=`; or `javascript:`/`vbscript:` in `strip(v)` |
| `embed` | `<iframe`, `<object` or `<embed` |
| `form` | `<form`; or `action\s*=` |
| `style` | `style`, `<link` or `@import` |
| `address` | `strip(v)` has `https?:` or `[\\/]{2}` |
| `encodedStyle` | `<risu-style` |
| `cbs` | `!isCbsIdentityText(v)`; `<risu-style` (**new in r6**); or `t` has `<tool_call>` and `$&` |

### Opaque carriers (content the render chain decodes or expands and the scan does not read)
| carrier | literal marker | what the chain does with the content [R] | classes its content can carry | listed |
|---|---|---|---|---|
| `risu-style` hex body | `<risu-style` | `sanitizeTrimmed` decodes each real `risu-style` element. `decodeStyleContent`: `Buffer.from(hex,'hex')`, then `forkChatParser` (CBS, `runVar` off), then `renderer.scopeStyleSheet`. The result goes only into a new `<style>` element's `textContent`, with `</style` escaped as `<\/style`. On a CSS error it becomes an inert text node | style (CSS loads, including any address or `@import` in it) and CBS (reads data into the CSS). No element, attribute, script, embed or form can be produced: the output is RAWTEXT that cannot end early, or a text node | `style` (the word is in the marker), `encodedStyle`, `cbs` |
| CBS-family expansions | `{{`, `{#`, `<user>`/`<char>`/`<bot>` (the shared `isCbsIdentityText`) | `risuChatParser` on the joined source; asset macros (`{{…::…}}`), inlays (`{{inlay…}}`), the `source`-gated `\uE9b4` step, and the CBS `normalize` unescape all need a CBS marker | anything | `cbs`, whose line says "What it changes isn't checked here" |
| `data:` URL payload (percent or base64) | none needed | DOMPurify keeps `data:` only on `audio`, `video`, `img`, `source`, `image` and `track` (`DEFAULT_DATA_URI_TAGS`; the app sets no `ADD_DATA_URI_TAGS`). There the payload is a static image or media. SVG as an image runs in secure static mode: no script, no fetch (HTML standard, reasoning). An `iframe` survives only with a `https://www.youtube.com/embed/` src (`trimElementHook`). `object`, `embed`, `link` and SVG `use` are in no DOMPurify allowlist (`html$1`, `svg$1` read). Inside CSS, a `data:` stylesheet is style code | none beyond what its carrier lists | inside CSS: `style`; elsewhere nothing to list |

- **Search scope (COMPLETE for this query).** I grepped `'hex'`, `atob(`, `base64`, `decodeURI`, `fromCharCode`, `TextDecoder` and `unescape(` in:
  - `parser.svelte.ts`, `parserRender.ts`, `thoughts.ts`, `sanitizeMemo.ts`, `hideImages.ts`;
  - `BackgroundDom.svelte`;
  - `observer.svelte.ts`, `bgmControl.ts`.

  The search gives six raw hits, of which four are carriers (Gate 1 r6 E2(a)):
  - `encodeStyle`;
  - `decodeStyleContent`, which is the `risu-style` row;
  - CBS `normalize`, which is the CBS row;
  - the `hideImages.ts` transparent GIF constant, which is app-made.
- **Not carriers:**
  - Character references and CSS escapes are read (`R`, `C`).
  - `risu-ctrl` BGM is read by presence: `parseBgmControl` splits `bgm___vol___src` with no decode, and `observer.svelte.ts` `startBgm` passes it to `new Audio`.
  - `'back'` mode renders no markdown, so there is no linkify path (g1-r5 item 2).
  - `risu-btn`, `risu-trigger` and form triggers are attached only in `Chat.svelte` and `ShellMessage.svelte`, not to `BackgroundDom.svelte` (g1-r1 E-3; g1-r5 item 5).
  - The script, Lua, trigger and plugin pass is the fixed note's subject.
- **Case.** The DOM path also runs when `hideAllImages` theming is on (`colors`). There an upper-case `<RISU-STYLE>` element is decoded too (`querySelectorAll('risu-style')`). The case-insensitive marker is therefore required, not only over-listing.

### Coverage rules (restated, E4)
- **Loads:** every remote load reachable from the proposed text alone is covered by the style or the address line.
  - Embeds survive only with a YouTube `https` src, so the address line also shows for them.
  - `<risu-style` always lists style.
  - Loads produced by CBS are outside the substantive scope (CBS marker present).
- **Opaque carriers:** each lists every class its content can carry (table above).

### Lemmas under review
- **L-tag** (held in g1-r4 and g1-r5): names are literal. No hook or sanitizer step creates a listed element or an `on*`/`style` attribute. The `risu-style` decode creates only `<style>` (with escaped content) or text.
- **L-carrier:** style code reaches the shown background only through a `style` element (HTML or SVG), a `style` attribute, a `risu-style` element, or `<link>`; each needs the literal `style` or `<link`. Their content is never read. **The one code step inside a carrier, CBS in the `risu-style` decode, is listed by the `<risu-style` rule of `cbs`.** The `<style>` capture that `encodeStyle` creates holds raw text, whose `{{` the shared predicate already sees.
- **L-attr** (held in g1-r5): attribute values are contiguous pieces of the parser input; the hooks build no address (`class` prefixed, `href` kept only for `http(s)://`, `rel` fixed, deferred `src` placeholder, `blob:`/`asset:` kept). Code-free insertions have `<`, `>` or newline edges; G1 pins the `toolCalled` fragments.
- **L-url** (held): after `strip`, `https?:` or `[\\/]{2}` is complete for leaving the `http://tauri.localhost` or hosted origin. Nothing after the marker is read.
- **L-code** (held): CBS, macros and inlays are identity without a CBS marker; `parseEngineHook` is null in production.
- **L-value** (held): `R` = numeric references plus `Tab`, `NewLine`, `sol`, `colon`, `bsol`, `period`, `commat`, complete for every character the tests need (P6). Names for `=`, `<`, `(`, `#` are not needed, because names are literal. `C` = the three CSS escape forms.

### Steps
1. **Leaf `src/ts/parser/cbsIdentity.ts` (+)**: `ROLE_TAG_PATTERN` and `isCbsIdentityText` move unchanged; `parser.svelte.ts` imports the predicate (the only render-path edit; judged neutral in g1-r1 item 3 and g1-r3 item 3).
2. **`src/ts/iris/irisLinks.ts`**, as in r5. It stays import-free, pure and non-throwing, with unchanged signatures.
   - Export `decodeCharacterReferences` (`R`, which adds `Tab`, `NewLine` and `commat`) and `cssUnescape` (`C`).
   - The protocol-relative alternative becomes `[\\/](?:[\t\n\r]*[\\/])+[\t\n\r]*`. Normalize-first is rejected (L8).
   - `authoritiesOf`: slice, then `r = R(slice)`; yield the authorities of `r` in order, then those of `C(r)`. Before and after use the same union.
   - The module comment states the table's completeness, the union order, and that a before-side `R` or `C` decode marks a host as already linked.
3. **Classifier `src/ts/iris/irisMarkup.ts` (+)**: it imports `R` and `C` from `./irisLinks` and the predicate from the leaf, with no other imports. It exports `MarkupClass` and `classifyBackground(text)`, implementing the rule table, including the r6 `cbs` marker.
4. **`src/lib/Others/IrisMarkupList.svelte` (+)**, as in r5 (props `text`, `kind`; language strings only; parts `iris-background-markup`, `-item` (`data-class`), `-none`, `-note`, `-joined`; nothing registered; theme tokens only).
5. **Cards**, as in r5:
   - `IrisProposalCard.svelte`: in the pending `needsReview` block before the tick, with `text={change.after}`, `kind="character"`.
   - `IrisOwnedCard.svelte`: in `{#if reviewed}`, with `String(change.after)` from `read.proposal.changes`, `kind="module"`.
   - Tick, hint and Apply untouched.
6. **Locales**, unchanged from r5. The translator writes the 7 others (MC-058); the wording goes to ui-copy review.

| key | en (proposal) |
|---|---|
| `iris.markupFound` | This code contains: |
| `iris.markupScript` | Script code or event handlers (they won't run) |
| `iris.markupEmbed` | Embedded pages or videos |
| `iris.markupForm` | Forms that can send data |
| `iris.markupStyle` | Style code, which can load files from other sites |
| `iris.markupAddress` | Addresses of other sites, such as links or images |
| `iris.markupEncodedStyle` | Encoded style code |
| `iris.markupCbs` | CBS, which runs when the background is shown. What it changes isn't checked here. |
| `iris.markupNone` | None of these were found in this code: script code, embedded pages, forms, style code, addresses of other sites or CBS. |
| `iris.markupShownNote` | When shown, scripts, plugins and assets can change this code. |
| `iris.markupModuleJoined` | Shown together with the character's background. |

## Expected files
- Source:
  - `+ src/ts/parser/cbsIdentity.ts`
  - `src/ts/parser/parser.svelte.ts` (import only)
  - `src/ts/iris/irisLinks.ts`
  - `+ src/ts/iris/irisMarkup.ts`
  - `+ src/lib/Others/IrisMarkupList.svelte`
  - `src/lib/Others/IrisProposalCard.svelte`
  - `src/lib/Utility/IrisOwnedCard.svelte`
  - `src/lang/*.ts` (8)
- Tests:
  - `+ src/ts/iris/tests/irisMarkup.test.ts` (node)
  - `+ irisMarkupLoads.test.ts` (jsdom)
  - `irisLinks.test.ts` (node)
  - `+ irisLinksReferences.test.ts` (jsdom)
  - `+ src/lang/backgroundMarkupWords.test.ts` (node)
  - both card tests (jsdom)
  - `+ src/ts/parser/tests/backgroundScriptRemoved.test.ts` (jsdom)
- Not touched: `BackgroundDom.svelte`, `modules.ts`, `irisReview.svelte.ts`, the apply modules, `src/styles.css`, protected and legal paths. No `platform.ts` import.

## Invariants and compatibility
- **Literal and opaque-carrier principles** as in the Summary.
- **I10 by construction:** a pure string function whose only imports are `irisLinks` and the leaf (T13).
- **The tick is the control** (T16).
- **Link warning (restated, E1):**
  - On the after side, every authority the origin/main pattern yields on a view is also yielded by the shipped scan (the base and lenient patterns run as a union; Gate 2 r1 S1). The reference table can change how a name is spelled (Gate 1 r6 E2(b)); no base host is lost.
  - The before side's `R` and `C` passes can also mark a host as already linked. An escaped address in the old text can therefore suppress the same host written plainly in the new text. Base already does this for `R` (`&#47;&#47;x.invalid`); r6 extends it to `C` by the stated symmetry (L6, L11).
  - No L0 name is lost or changed.
- **Render path:** one neutral move (T21). No persisted change (`.bin`, `.rtb`, MC-350); MC-175 and MC-223 unaffected; no theme-pack rule (MC-3638).

## Acceptance scenarios
- **A1:** each class is listed for its minimal fixture, in order; a plain background shows the none line and the note.
- **A2:** every historical and g1-r4/g1-r5 counterexample is covered, including the CBS half of r1 S2 (S1R).
- **A3:** reference-, CSS- and whitespace-hidden values are listed.
- **A4:** the link warning names the MC-15892, MC-15893 and S1 forms; L0 is unchanged; the before-side symmetry is pinned.
- **A5:** cards, tick and I10 as before.
- **A6:** "they won't run" holds on the real sanitizer.

## Required tests
- Pre-fix base cb4424984.
- New-module rows are **mutant-only**.
- Every repository row is DESIGNED, NOT DEMONSTRATED.
- List sets come from `scanproto5.mjs` (41 inputs, 0 diffs, EXECUTED; the reviewer re-ran it) plus `r6probe.mjs` (EXECUTED). These are scratch prototypes, not shipped code. Under r6 every `<risu-style` input also gains `cbs`.
- `HEX(s)` = `Buffer.from(s).toString('hex')`; `YT` = the YouTube iframe.
- Fixtures are literal tool-argument text (MC-329).

| id | scenario | class | pre-fix base / expected failure | file |
|---|---|---|---|---|
| T1 | one fixture per class gives exactly that class, in order; `<div style="color:red">` gives `[style]`; a plain `<div>` gives `[]` | R | mutant-only | `irisMarkup.test.ts` |
| H1 | R4-S1 `<risu-style>`+HEX(`@import url(https://host.invalid/…)`) gives style, encodedStyle, cbs | R | mutant-only | same |
| H2 | R5-S1 a/b/c and R5 E-2 with their sets (c and E-2 gain cbs) | R | mutant-only | same |
| H3 | r1 S1 (3 tool-call inputs) and r1 E-1 | R | mutant-only | same |
| H4 | r1 S2 `xmp`, `noembed`, iframe-child and inner-`<style>` forms: style, encodedStyle, cbs (plus embed or address) | R | mutant-only | same |
| H5 | r2 S-1 (a)-(d) plus the control `<frameset>` giving `[]` | R | mutant-only | same |
| H6 | r3 S-A a/b give cbs | R | mutant-only | same |
| **S1R** | g1-r5 S1: `<risu-style>`+HEX(`.a::after{content:"{{user}}"}`)+`</risu-style>` gives `[style, encodedStyle, cbs]`; the `<RISU-STYLE>` / `{{#if 1}}` form likewise | R | mutant-only. **Red against r5's rules** (EXECUTED `r6probe.mjs`: r5 gives no cbs, r6 gives cbs) | same |
| S1L | g1-r4 S1 six forms give address. **Plus E2:** `<img src="//`U+FEFF`h.invalid/a.png">` gives `[address]` (EXECUTED: presence true, capture names nothing) | R | mutant-only | same |
| S2L | g1-r4 S2 six inputs each hold `style`, never `[]`; the control gives style and address | R | mutant-only | same |
| V1-V6 | as r5: `&Tab;`, `&NewLine;`, the CSS escape in `fill` (`C`), reference-then-CSS (`C(R)`), `javascript:` forms, backslash-newline in `fill` | R | mutant-only | same |
| B1 | `<IFRAME>`/`<RISU-STYLE>` (embed, style, encodedStyle, cbs); `<svg><frame>` gives no embed; relative `src` gives `[]` | R | mutant-only | same |
| K1 | the `<tool_call>`+`$&` form holds cbs | R | mutant-only | same |
| O-1 | accepted over-listing: a comment iframe, `xmlns`, the prose word "style", `*//*`; `<risu-style>`+HEX(`.a{}`) holds cbs | C | documents MC-15890/MC-15894 | same |
| G1 | locale guard as r5 (8 tables; `toolCalled` fragments cannot complete an address marker; `cot` has no `<` or `>`) | C | passes before and after | `src/lang/backgroundMarkupWords.test.ts` |
| L0 | existing `irisLinks.test.ts` rows, including bounds | C | passes before and after (re-run against a transcription by g1-r5) | existing |
| L1 | `&Tab;`/`&NewLine;` forms name `h.invalid` | R | **fails on base** `[]` (EXECUTED) | `irisLinks.test.ts` |
| L2 | `&commat;` names `evil.invalid` | R | **fails on base** (EXECUTED) | same |
| L3 | `///`, `//`TAB, `/`TAB`/`TAB, `//`CRLF name `h.invalid` | R | **fails on base** `[]` (EXECUTED) | same |
| L4 | `url(\68ttps:\2f\2fh.invalid/a.png)` names `h.invalid` | R | **fails on base** `[]` (EXECUTED) | same |
| L5 | `https://\abc.invalid` names `abc.invalid` first | C | passes on base; kills M27 | same |
| L6 | before escaped, after the same plus `//other.invalid`: names only `other.invalid` | C | passes on base; kills M29 | same |
| L7 | the seven names against jsdom attribute decoding | C | pins the table | `irisLinksReferences.test.ts` |
| L8 | `see https://x.invalid\nmore text` names `x.invalid` | C | passes on base; kills M28 | `irisLinks.test.ts` |
| L9 | `R` and `C` unit cases | R | mutant-only | same |
| **L10** | E3: `url('h\`FF`ttps:h.invalid/a.png')` names `h.invalid` | R | **fails on base** `[]` (EXECUTED `l10base.mjs`). Kills M7: without the branch, `[]` (EXECUTED `r6probe.mjs`) | same |
| **L11** | E1 / X1: before `-- lua: local u = "\2f\2fx.invalid"`, after `<img src="//x.invalid/a.png">`, names nothing | new-rule pin | **differs from base by design**: base names `x.invalid` (g1-r5 EXECUTED). This is not a defect reproducer; it pins the stated before-side symmetry | same |
| T13 | (a) no load of `parser.svelte`, `cbs`, `process/scripts`, `process/files/inlays` or `stores.svelte` while every fixture is classified and the list is mounted; (b) the wrapped leaf predicate is called with the raw `t` | R | mutant-only | `irisMarkupLoads.test.ts` |
| T14 | the cards pass the raw input (`<iframe\u000Csrc=…>`) | R | mutant-only | card tests |
| T15 | proposal card: order, strings, note, the none line for a plain background, an S2L input with no none line, the S1R input showing the CBS item, state and kind gating, before text ignored | R | mutant-only | `IrisProposalCard.svelte.test.ts` |
| T16 | tick, hint and Apply identical for an all-class and a plain background | C | passes before and after | same |
| T17 | module card: H1 lists style, encodedStyle, cbs; the joined line shows; info-only shows no list | R | mutant-only | `IrisOwnedCard.svelte.test.ts` |
| T19 | "they won't run" on the real `trimMarkdown` (MC-239) | C | passes before and after; the identity sanitizer M17 fails it | `backgroundScriptRemoved.test.ts` |
| T21 | the leaf move: parser and CBS tests pass | C | passes before and after | existing |
| T22 | `localeParity` with the 11 keys | C | passes after the translator | `src/lang` |

## Mutants to kill
Scratch only.

| id | mutant | killed by |
|---|---|---|
| M1 | classify a rewritten or parsed view | H3, H5 |
| M2 | CBS predicate after the rewrites | H6 |
| M3 | no `R` in the list | V1, V2, V5 |
| M4 | old four-name table | V1, V2, L1 |
| M5 | no `commat` | L2 |
| M6 | no `C` variants in the list | V3 |
| M7 | `C` without the backslash-newline branch (equivalent for the list, E3, so killed on the link warning) | L10 |
| M8 | no `C(R(t))` | V4 |
| M9 | `strip` deletes spaces only | S1L (tab), V5 |
| M10 | address test via the post-change `AUTHORITY` or `linksAdded` (restated, E2) | S1L (U+FEFF row) |
| M11 | style line needs an address | S2L, T1 |
| M12 | style line on `<style` only | T1 |
| M13 | case-sensitive markers | B1 |
| M14 | `<frame` without a boundary | H5 control |
| M15 | `encodedStyle` dropped | H1, T17 |
| M16 | own copy of the CBS predicate | T13 (b) |
| M17 | identity sanitizer | T19 |
| M18 | no `$&` rule | K1 |
| M19-M24 | cards: display text, before text or gating, tick, module kind, `parser.svelte` import, no none line | T14, T15, T16, T17, T13 (a), T15 |
| M25 | old protocol-relative alternative | L3 |
| M26 | no `C` in `authoritiesOf` | L4 |
| M27 | `C(R(t))` only | L5 |
| M28 | normalize first | L8 |
| M29 | `C` on the after side only | L6, L11 |
| **M30** | `cbs` rule without the `<risu-style` marker (the r5 rule) | S1R, H1, T17 |

## Risks and trade-offs
- **Over-listing:**
  - every encoded style now also shows the CBS line;
  - any styled background shows the style line;
  - `xmlns` and joined slashes show the address line.
  All are accepted (MC-15890, MC-15894).
- **Link-warning behaviour changes (every Iris text field; EXECUTED on scratch copies, L0 unchanged):**
  1. `&Tab;`, `&NewLine;` and `&commat;` decode on both sides. `x&commat;y` is now named `y`. `//a&Tab;b.invalid` is now named `a` (the browser reads `ab.invalid`; cosmetic, g1-r5 non-blocking).
  2. With the lenient slashes, `///h` and `//` plus tab, LF or CR then a word are named. In code fields, `//` + LF + `function` adds a spurious name. This fails toward a warning, is capped at 20 names, and is symmetric.
  3. The `C` pass adds hosts hidden by CSS escapes, and escaped-slash regex text such as `\/\/www\.x\.invalid` names `www.x.invalid`. `https://\abc.invalid` keeps its name and may add a second.
  4. **Before-side suppression (E1):** an escaped address in the old text (for example a Lua string `"\2f\2fx.invalid"`) now suppresses the same host written plainly in the new text (L11). Base does the same for references.
  - Cost: one more linear pass; the 250 ms bound row passes (g1-r5 EXECUTED).
- **Lemma risk:** L-attr, L-url and the static-image claim for `data:` are reasoning from the standards and the hook source; only the listed forms were executed.
- **Under-listing outside the contract:** script-pass output and join context (note, PR body). Anything CBS produces is covered by the CBS line.

## Gate 1 round 6: what is substantive (advisor definition, unchanged; for the reviewer's brief)
- **Substantive:**
  - an input with no CBS marker, reachable from the proposed text alone, where the shown background has a ruled kind's capability (or an opaque carrier's content can carry one) and no listed line covers it, or the none line shows;
  - any I10 breach or tick/Apply change;
  - a link-warning regression: an L0 name lost or changed, or a miss on a named MC-15892/MC-15893/S1 form;
  - a row that cannot fail, or a wrong class label.
- **Not substantive:**
  - over-listing;
  - an address missing from the address line while the style line covers the load;
  - host-naming leniency beyond the named forms;
  - join context;
  - script-pass effects.
- **Stop rule:**
  - A reject on a tag or carrier lemma goes to the advisor. The Orchestrator ruled that the r5 S1 correction is inside the carrier principle; a further carrier miss is not.
  - A reject on the address line for an attribute address gets no patch: ask the maintainer whether the line leaves this PR or becomes a carrier line.
  - A reject only on the link warning gets one ordinary revision; if it recurs, offer a separate PR.

## Premises
- P1. Code-free steps: REOPENED (r4); `encodeStyle` and the joins INHERITED.
- P2. The CBS predicate and its callers: REOPENED.
- P3. Hook-null: INHERITED (g1-r3 E-A).
- P4. `irisLinks.ts`: REOPENED.
- P5. Base link-warning results: EXECUTED (`linkprobe.mjs`, `baseprobe5.mjs`).
- P6. Reference completeness: EXECUTED (`ents.cjs`; confirmed g1-r4 E2).
- P7. `linksAdded` in node tests: REOPENED.
- P8. `cot`/`toolCalled` only in en/ja: REOPENED.
- P9. `<frame>`: EXECUTED.
- P10. Hooks: REOPENED (`parser.svelte.ts` `trimElementHook`, `trimAttributeHook`, `keepLocalMediaSrcHook`, `deferredImageHook`).
- P11. **`risu-style` decode** (`sanitizeTrimmed`, `decodeStyleContent`): hex, then `forkChatParser`, then `scopeStyleSheet`, then a `<style>` with `</style` escaped or a text node. The DOM path runs on lower-case `<risu-style` or when hidden-image colours are set. REOPENED.
- P12. **DOMPurify 3.5.0**: `DEFAULT_DATA_URI_TAGS` = audio, video, img, source, image, track. `html$1` lacks `object`, `embed`, `link`, `iframe`, `script`, `meta` and `base` (`form` is present). `svg$1` lacks `use`. The app sets no `ADD_DATA_URI_TAGS`. REOPENED (`node_modules/.pnpm/dompurify@3.5.0/.../purify.cjs.js`, `parser.svelte.ts` grep).
- P13. `risu-ctrl` BGM: no decode (`bgmControl.ts` grep: no decode/atob/base64/decodeURI). REOPENED.
- P14. `runVar` is off for display CBS, and the trigger handlers are message-only: INHERITED (g1-r5).
- P15. Card anchors and base origins: INHERITED (g1-r4, g1-r5).
- P16. The opaque-carrier search (above): COMPLETE for that grep over the named files.

## Finding dispositions
### Gate 1 r5
| finding | disposition | where |
|---|---|---|
| S1 (CBS in a `risu-style` hex body unlisted) | ADDRESSED by option (a): `<risu-style` lists `cbs`, under the stated opaque-carrier principle. The carrier is enumerated with source and its reachable classes (style, cbs). The r1 S2 CBS half is now named in H1/H4/A2 | rule table; carrier table; L-carrier; S1R, T15, T17; M30 |
| E1 ("names are only added") | ADDRESSED: claim restated; L11 pins X1; O2 names it | Invariants; Risks 4; L11 |
| E2 (M10 survives the post-change pattern) | ADDRESSED: U+FEFF row in S1L; M10 restated | S1L; M10 |
| E3 (M7 equivalent for the list) | ADDRESSED: M7 killed on the link warning by the FF row L10 (EXECUTED) | L10; M7 |
| E4 (coverage wording) | ADDRESSED: coverage is style or address, with reasons | Coverage rules |
| Non-blocking (U+FEFF/userinfo naming; tab inside a host) | NOT ADOPTED: advisory, beyond the named forms; follow-up offer | O1 |

### Earlier rounds (compact)
| round | findings | status |
|---|---|---|
| r4 | S1, S2, S3, E1, E2, `K` not adopted | ACCEPTED as addressed by g1-r5 |
| r3 | S-A, E-A | ADDRESSED (H6; P3) |
| r2 | S-1, E-1 to E-3 | ADDRESSED (H5; note, join limitation, T19 file) |
| r1 | S1, S2, E-1 to E-4 | ADDRESSED (H3, H4 with the CBS half via S1R; T19) |
| #2374 | R4-S1, R5-S1, R5 E-2 | ADDRESSED (H1, H2) |

## Open items
- O1 (advisory, follow-up offer). The link warning does not name hosts hidden by CSS comments, U+FEFF or similar after the slashes, or userinfo forms, and it names `//a&Tab;b` as `a`. The list is unaffected (presence). Proposed `Kind: scope cut` if filed.
- O2. The PR body names the join-context and module-card limitations, plus the link-warning changes in Risks 1-4, including the before-side suppression (shared-cause correction, MC-091).
- O3. The Gate 1 r6 brief carries the substantive section above.
- O4. Gate 2 runs the card tests, `src/ts/iris`, `src/lang`, the T21 set, the `src/ts/themePack` part tests, `SideChatLayer.svelte.test.ts` and `pnpm check`.
- Artifacts (scratch): `C:\Users\yor42\AppData\Local\Temp\irismk-design\r4\` (`ents.cjs`, `linkprobe.mjs`, `frameprobe.mjs`, `scanproto.mjs`, `scanproto5.mjs`, `baseprobe5.mjs`, `r6probe.mjs`, `l10base.mjs`); `PLAN-irismk-r4.md`, `PLAN-irismk-r5.md` and this file.
