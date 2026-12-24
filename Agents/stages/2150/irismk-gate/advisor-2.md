DIRECTION: go coarser than the reviewer: list styles by their carrier word alone, and list addresses by presence-only markers on a normalized text (no host capture, no URL-leniency audit); ask one short maintainer question on the style line (PQ-3), then write revision 5 with the stop rule below.

# Senior-advisor follow-up: #2651 after Gate 1 round 4 (irismk-advisor-2)

## Summary
- Trigger: fourth consecutive substantive Gate 1 `[REJECT]` on #2651 (g1-r4 S1, S2, S3). It applies.
- The literal scan held: all historical inputs pass (g1-r4, executed there). Round 4 broke the two lines that still read values: `remoteStyle` (style plus an address) and `remoteAddress` (the link warning's host-extracting pattern).
- Two errors in my first direction caused S1 and S2, and I correct them here. I wrote that no code-free step joins pieces of the text; I had checked only the steps before the HTML parser, not css-tools or SVG style text. I also told the designer to reuse `hasOutsideAuthority`, a pattern built to name hosts, where the list only needs to know that an address is present.
- Closing principle: a carrier is listed by its literal name and its content is never read; where a value must be read (addresses in attributes), test presence of a marker on a normalized text and never parse what follows.
- EXECUTED: a prototype of both rules lists every g1-r4 input (22 cases, 0 missed; Evidence).
- PQ-3 (the style line shows for any style code) is the one product point. Revision 5 can be drafted on its recommended answer while it is asked.

## ROOT CAUSE
- `remoteStyle` was conditioned on a value: style and an address. The address inside a style element is produced by text steps the list must not model (css-tools comment removal, SVG style child text, DOMPurify node removal). That is render modelling again, through the content of one carrier.
- `remoteAddress` reused a host extractor. Extracting a host means following the URL parser past the slashes, so every parser leniency after the marker is a possible miss (`///host`, `//` then a tab). Presence needs none of that.

## MISSED INSIGHT
- Every text join found in round 4 happens inside a style element. No step assembles an attribute value: it is one contiguous piece of the reference-decoded text.
- A URL leaves the origin only if it has a scheme or starts with two slash-or-backslash characters, and the URL parser deletes only tab, LF and CR inside it. After deleting every character at or below U+0020, "has `http:` or `https:`, or has two adjacent slash-or-backslash characters" is a complete presence test. What follows the marker is irrelevant.

## RECOMMENDED STRATEGY: answers to the three questions
**(1) The closing rule.** Take the reviewer's coarse style rule and go one step further on both lines.
- Style line: the word `style` anywhere in the raw text (any case; it covers `<style`, a `style` attribute, `risu-style` and `<link rel=stylesheet>`), or `<link`, or `@import` in any variant. No address condition. This removes the comment-free variant, the svg-plus-style rule and every claim about css-tools or SVG text.
- Address line: on each variant (raw, reference-decoded, CSS-unescaped, both), delete every character at or below U+0020, then test for `http:` or `https:` (any case) or two adjacent slash-or-backslash characters. No capture. The list stops calling `hasOutsideAuthority`.
- An address assembled inside a style element is covered by the style line, not the address line. State that as the plan's coverage rule: every remote load reachable from the proposed text is covered by at least one listed line whose wording says it can load from other sites.
- The reviewer's lenient pattern is still wanted, for the link warning only (it must name hosts). There it is no longer load-bearing for the list.

**(2) Does it change the claim?** The address rule does not (MC-15890 allows over-listing). The style rule arguably does not either, but it turns the "remote styles" kind that MC-15890 names into "style code is present", shown on every styled background. Ask once:

**PQ-3. When does the style line show?**
- 1 (recommended) Whenever the code has any style code. It says styles can load files from other sites and that what they load isn't checked. Proposed `Kind: product ruling`.
- 2 Only when the style also holds an address or an import. Needs two more scan rules (CSS comments, SVG styles) and stays open to further misses of the round 4 kind.
- 3 "Not in this ticket, build later": this PR ships the list without a style line; the fixed note names styles; a follow-up issue adds it. Proposed `Kind: scope cut`.
- 4 "Never / not wanted": no style line. Proposed `Kind: product ruling`.

**(3) Revision 5 changes.**
1. Rule table: `remoteStyle` and `remoteAddress` as in (1). Other rules unchanged.
2. Lemmas: delete L-join's general claim and the L-value comment bullet. Add three short ones:
   - style content is never read, so no step inside a style element matters;
   - an attribute value is one contiguous piece of the reference-decoded text, and no hook or sanitizer step builds an address in one (`trimAttributeHook` only rewrites `class`, `href` and `rel`);
   - the URL rule in MISSED INSIGHT, with the base origins named (`http://tauri.localhost`, hosted `http`/`https`).
   - Keep L-value only for the reference table (g1-r4 E2 confirmed it; add the E2 scope note) and the three CSS escape forms (hex with one optional whitespace, backslash-newline, backslash-character), which CSS Syntax closes.
3. `irisLinks.ts` (MC-15892, MC-15893, S1 as shared cause under MC-091, S3):
   - reference decoding and the CSS unescape are exported from it; `irisMarkup.ts` imports them and keeps no local copy;
   - `authoritiesOf` scans the union of the reference-decoded text and its CSS-unescaped form, first appearance first, the same on the before and after sides; state how an authority seen only in the unescaped form is named;
   - leniency: delete tab, LF and CR from the scanned text first, then match a scheme or a run of two or more slash-or-backslash characters followed by the host. Normalizing first replaces the interleaved classes in the pattern; the reviewer's pattern is the alternative.
   - Rows that fail on base: the four S1 forms and the S3 CSS-escape form each name `h.invalid`. L0 unchanged. One row pins the union (existing names unchanged where the unescape would rewrite them). Mutants: old protocol-relative alternative; no unescape in `authoritiesOf`.
4. List rows (mutant-only): the three S1 inputs list the address line; the seven S2 inputs list the style line and never the none line. Mutants: style line needs an address (the r4 rule); address test with a capture; deletion of spaces only.
5. Plan text: remove the Out bullet and O1; binding rulings are MC-15890 to MC-15893 (plus PQ-3's entry); none-line nouns match the item nouns (E1).
6. Risks: name the new over-listing (adjacent CSS comments and `xmlns` values list the address line; any styled background lists the style line).

**Gate 1 round 5: what is substantive now.** Put this in the reviewer's brief.
- Substantive:
  - an input with no CBS marker, reachable from the proposed text alone, where the shown background has a ruled kind's capability and no listed line covers it (coverage, not per line), or the none line shows for it;
  - any I10 breach or any change to the tick or Apply;
  - a link-warning regression (a name lost or changed against L0), or a miss on a form that MC-15892, MC-15893 or S1 names;
  - a row that cannot fail, or a wrong class label.
- Not substantive: over-listing; an address missing from the address line while the style line covers the load; further host-naming leniency in the link warning beyond the named forms (pre-existing, not relied on by the list: advisory, follow-up issue); join context with existing text; script-pass effects.
- Stop rule:
  - a reject on a tag or carrier lemma: back to the advisor, no revision 6;
  - a reject on the address line for an address in an attribute: no patch; ask the maintainer whether the address line leaves this PR ("Not in this ticket, build later") or becomes a carrier line;
  - a reject only on the link-warning part: one ordinary revision; if it recurs, offer the maintainer to move the link-warning change to its own PR.

## DO NOT
- Do not add the comment-free variant or the svg-plus-style rule. Reason: they patch two joins and leave the content of styles load-bearing.
- Do not keep a capture in the list's address test. Reason: what follows the marker is where every S1 form hid.
- Do not narrow the style or address markers to cut noise without a proof in the plan. Reason: each exclusion is a new lemma for round 5.
- Do not make the list depend on the link warning's host pattern. Reason: the two solve different problems; a naming gap must not become a listing gap.

## UNCERTAINTY
- The URL rule and the "no step builds an attribute value" lemma are reasoning from the URL Standard and from reading the trim hooks; only the forms in Evidence were executed.
- SVG presentation attributes (`fill="url(…)"`) rely on the browser's CSS value parsing not joining text inside `url()`; that is reasoning from CSS Syntax, and whether such attributes fetch across origins at all was already UNCERTAIN in g1-r1.
- Schemes other than `http` and `https` are assumed not to fetch for images, media or styles in the WebView.
- Whether PQ-3 needs asking is the Orchestrator's call; I recommend asking because MC-15890 names the kind "remote styles".

## Evidence
- Snapshot: worktree `irismk`, HEAD cb4424984, `git status --short` shows only `?? Agents/mc/irismk.md` after my run. No repository writes.
- Read: `Agents/mc/irismk.md` (MC-15890 to MC-15893), `g1-r4.md` (whole), the rule table, lemma headings and O1 of `PLAN-irismk-r4.md` (not the whole plan), the SUBSTANTIVE and classification lines of `docs/workflow/gates.md`.
- EXECUTED (diagnostic, scratch): `node carrierprobe.mjs`, exit 0, 22 cases, 0 missed: the 6 S1 forms, the 6 S2 inputs and control, the two round-1 reference cases, a CSS escape in an SVG `fill`, a CSS continuation in an inline style, a backslash pair, a scheme without slashes, two plain controls (nothing listed) and one over-listing case (adjacent CSS comments list the address line). The prototype is mine, not the plan's classifier, and uses a seven-name reference table.
- Accepted from g1-r4 without re-running: its real-chain probes and the css-tools and `URL` outputs.

## Artifacts (outside the repository)
- `C:/Users/yor42/AppData/Local/Temp/irismk-advisor/probe/carrierprobe.mjs`, `out-carrier.txt`
- This file: `C:/Users/yor42/AppData/Local/Temp/irismk-advisor/advice-2.md`
