# Findings 2026-12-07: community risuai-bot-maker skill vs Iris skills and our wiki (#1522)

Research only. Nothing in the bundled skills, Iris code or the wiki changes in this PR; the maintainer picks follow-up tickets from section 5.

## Scope and evidence

- **Snapshot.** Worktree `claude/skill-compare` at `fce874ef8` (origin/main, 2026-12-07). Line numbers below are from that snapshot. "S" = `src/ts/process/scriptings.ts`, "T" = `src/ts/process/triggers.ts`, "P" = `src/ts/parser/parser.svelte.ts`, "L" = `src/ts/process/lorebook.svelte.ts`.
- **Community input.** A local copy at `C:\Projects\risuai-bot-maker`, read-only and outside the repo. It is Korean, has no license file, and states it is based on upstream RisuAI main `7b2e80b` / v2026.10.295. Its parts are:
  - a `SKILL.md` router;
  - 12 references (about 190 KB) plus a 35 KB evidence log;
  - a file-based project template with a `build.ps1`, which was not run.
- **Our input.**
  - The 7 bundled skills in `src/ts/skills/bundled/*/SKILL.md`, about 56 KB. 37 KB of that is `cbs-functions`, which `src/ts/iris/cbsReference.ts` generates from the `cbs.ts` registry.
  - `registry.ts`, `frontmatter.ts`, `src/ts/iris/irisSkills.ts`, and the Iris prompt index in `src/ts/iris.ts`.
  - The wiki pages on CBS, Lua, triggers, lorebook, regex, HTML and modules.
- **Method.**
  - Four bounded investigators each traced one topic cluster: CBS; Lua and triggers; lorebook, regex and HTML; modules and structure. They worked from source reading and the existing pinned tests; nothing was executed. Their reports are under `%TEMP%\risu-b715\skillcompare\` (`cbs-`, `lua-`, `lore-`, `struct-result.md`).
  - One independent doc-verifier check was run on the consequential claims of section 2. Its verdicts are in section 7.
  - No network requests were made. Upstream release history could not be checked, so every "upstream-only" label means "the community says so, and the fork's code differs".
- **Licensing.** No community text is copied here beyond short quoted phrases that cite a disagreement. Every proposed addition in section 5 is to be written fresh from the fork's source.
- **Decisions consulted.**
  - MC-6898: skills are loaded on demand, behind a short index.
  - MC-7211 and MC-7390: one SKILL.md format and one registry; the audience is set in code.
  - MC-7214: the Iris RP-authoring skills stay Iris-only.
  - MC-1095: the wiki is plain English.
  - MC-2067: the Lua help button points to the fork's wiki.

## 1. Coverage map

| Topic | Community | Ours | Gap |
|---|---|---|---|
| CBS function list | Hand-written full reference (23 KB) and quick reference (15 KB) | `cbs-functions`, generated from the registry with every alias; it cannot drift | Ours has no `call`, `arg`, `#func` or `#code` entry, because those are parser-level |
| CBS semantics | Where each variable write runs; worked if/when examples; side effects in a false branch; a toggle syntax note | `cbs-basics` and the wiki cover syntax, normalization, `{# #}`, the `#code` quirks, puredisplay, calc precedence and assets | Ours lacks write timing (and states it wrongly, see 2.1), the side effects of an untaken branch, and toggle defaults |
| Lua | 25 KB: entry points, firing order, await rules, permission tiers, return values, request limits | 3 KB skill plus two wiki pages | Ours lacks the await rules, return-value traps, firing order and the engine model |
| V2/V1 triggers | All effects with fields; runtime notes; display/request allow-list | 4 KB skill plus `Trigger-Script.md`, grouped by purpose, with fork lore differences | Ours lacks the allow-list and firing order |
| Lorebook | Decorators (about 35), folders, empty-key rule, CBS-evaluated token count | 3 KB skill with about 14 decorators; the wiki has the complete list | The skill lacks recursion, `is_greeting`, `inject_*`, `keep/dont_activate_after_match`, `end`, `disable_ui_prompt`, and the empty-key rule. Lore Plus appears in neither |
| Regex scripts | Types, JSON field names, flags, scope order, `{{data}}`, pitfalls of `setvar` in OUT and of `repeat_back`, token-saving recipes | 2 KB skill; the wiki covers types, flags and `$` forms | The skill lacks scope order, `@@emo`, named groups and the pitfalls. Neither of ours has token-saving recipes |
| HTML/CSS | Scoping consequences (`:root`, `html` and `body` never match); `risu-form`; caution about blank lines | `HTML-Syntaxes.md` covers the sanitizer, iframes and links in detail | Ours lacks `risu-form`, `x-hl-text`, CBS inside `<style>`, and the consequences of scoping |
| Modules | 5 KB, source-checked against upstream | Wiki `Modules.md`, richer and fork-aware. No skill | Iris has no module knowledge at all |
| Authoring patterns (buttons, step screens, forms, side panel, status window) | 12 patterns | None; neither the skills nor the wiki mention `risu-form` | The largest content gap |
| Silent-failure traps | A dedicated list in the update notes | Not collected | A high-value idea; each item needs fork verification |
| Version history | Upstream changelog and a minimum-version line | None | Not applicable to the fork (MC-011) |
| Project template, build script, backups | Yes | None | Not applicable to Iris (no file system; Iris edits through proposal cards) |
| Prompt Template | None | Wiki page only | Neither has a skill |

## 2. Accuracy: disagreements checked against the fork

Verdicts:
- **C** = the community is right in the fork.
- **O** = ours is right.
- **U** = the community is right for upstream only.
- **B** = both are wrong.

### 2.1 CBS

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 2.1.1 | `setvar`, `addvar` and `setdefaultvar` run only when a chat message body is expanded, never from the main prompt, description or lorebook text. `Curly-Brased-Syntaxes.md` lists those prompt fields as places where writes run. The `cbs-basics` wording ("while the prompt for a reply is built") is accurate but does not say only message bodies count | C | `cbs.ts:905,921,937` write only under `runVar`. In the app, `runVar: true` comes from `expandChatVariables` (`process/index.svelte.ts:574-580`, which expands message bodies), the Studio preview sandbox and a caller-supplied flag in the plugin API. Lorebook text is parsed without it (L:872-873) |
| 2.1.2 | "`setvar` does not run in regex OUT" | C for editdisplay only | The scripts parse without `runVar`. For editinput/editoutput the literal tag lands in the stored message, and the later message expansion runs it. This was traced from call sites, not run |
| 2.1.3 | `{{// ...}}` is not a comment; `{{:}}` does nothing; `{{func::}}` does not exist | C | `//` is `doc_only` (`cbs.ts`), and P skips doc-only entries. A tag that starts with `:` goes to the block matcher, which returns nothing. `func` is not registered. Our `cbs-functions` presents `//` as a comment and `:` as an alias of `dec` (the source is the descriptions in `cbs.ts`) |
| 2.1.4 | `{{arg::0}}` is the function name; the first value is `{{arg::1}}` | C | P:2190-2198. Our `cbs-basics` and `CBS-Blocks.md` say `arg::0` is the first value |
| 2.1.5 | Default `#when` removes only blank lines at both ends and keeps indentation | C | P:1837-1884. Our `cbs-basics` and `CBS-Blocks.md` say leading whitespace is trimmed per line |
| 2.1.6 | An untaken `#when` branch still evaluates its inner tags | C, with a nuance neither states | A falsy `#if`, `#if_pure` or `#when::legacy` becomes `ignore`, which is pure mode, so their inner tags are not evaluated (P:1547, 1762) |
| 2.1.7 | The second argument of `date`/`time` is seconds, not milliseconds | B | It is divided by 1000 (`cbs.ts:1664-1667, 1686-1689`) and then used as milliseconds (P:1451-1452), so it is effectively microseconds. Both a seconds value and a millisecond value give a 1970 date. `cbsTime.test.ts` pins only `'2000'` to 2. This reads as a defect rather than a documentation point |
| 2.1.8 | `{{cbr::3}}` prints the tag text three times, not three line breaks | C | `cbs.ts:1482-1483`; `escapes.test.ts:82` carries a FIXME pinning the current output. Ours is wrong in two different ways: `cbs-functions` (from the `cbs.ts:1488` description) says it repeats the character, and `Curly-Brased-Syntaxes.md:54` says it behaves like `{{cbr}}` |
| 2.1.9 | An unset `getvar` or `getglobalvar` returns the string `null` | C | `chatVar.svelte.ts`. Our `cbs-functions` text says "empty string"; the wiki is right |
| 2.1.10 | The 20-call limit | Both incomplete | It is a counter on the parse options object that is never decremented (P:2007-2011; pinned by `identityFastPath.test.ts` T-A3/T-A4). It therefore caps calls per parse, not nesting depth. `{{userhistory}}` hits it from the 20th entry on |
| 2.1.11 | `#each` with a non-array input | O | It splits on the section sign, and a single string gives one iteration (P:1508-1518) |

### 2.2 Lua and triggers

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 2.2.1 | Our `Lua-Scripting.md`: returning false from `onInput` or `onOutput` stops sending | Ours wrong | Only `start` honours the result (`process/index.svelte.ts:2038`). The input trigger result is discarded (`sendCharacterMessage.ts:42-45`) |
| 2.2.2 | Our `Lua-API-Reference.md`: `loadLoreBooks(id, reserve)` | Ours wrong | The shim passes only `id` (S:1778-1780). The budget sum becomes NaN, so no trimming happens (S:1126-1145) |
| 2.2.3 | `alertSelect` returns the 0-based index as a string | C (our wiki says "the chosen option") | `alert.ts:311-323` |
| 2.2.4 | `getChatVar` for an unset name returns `"null"`, so `or "x"` never applies; `getState` returns nil | C (the wiki states `"null"` at `Lua-API-Reference.md:15`; the `or` consequence and the skill are missing) | S:120-133, S:1835-1838 |
| 2.2.5 | Calls that return a promise need `:await()` inside an `async` function; `async(f)` only wraps `f` | C (`Lua-Scripting.md:23` explains async and await; the per-call list and the skill rules are missing) | S:314-883 (the await-needing calls), S:1850-1877 |
| 2.2.6 | Without low-level access, gated calls quietly return nil | B | `LLM`, `axLLM` and `loadLoreBooks` raise a Lua error, because their shims `json.decode` an undefined host result (S:1778-1792; `public/lua/json.lua`). `simpleLLM`, `request`, `similarity` and `generateImage` do return nil. Our skill says "the call is refused" |
| 2.2.7 | One Lua engine per mode, so character and module scripts rebuild each other | U | The fork keeps one engine per distinct script per mode, capped (S:177, 1569-1600). Each manual trigger name is its own mode, so a global variable does not carry from `onStart` into a button handler. Neither of ours says this |
| 2.2.8 | `alertInput` default value and the `generateImage` options are "next release" | U | The fork implements both (S:314-319, S:656-685). Our wiki omits them |
| 2.2.9 | `setFullChat` loses the chat id and time | U | The fork matches by id, then by position, role and text, and keeps the other fields (S:485-554). Our wiki is right |
| 2.2.10 | The `request` rate limit | Both off | It is a fixed window that allows 6 requests and then answers 429. All scripts share it, and a rejected URL still uses quota (S:597-604) |
| 2.2.11 | Our `Trigger-Script.md` V1 table: `extractRegex` access "any" | Ours wrong | It requires low-level access (T:1724-1727) |
| 2.2.12 | Our `Trigger-Script.md`: V1 `runAxLLM` "non-functional" | Ours wrong or unclear | The effect runs against `otherAx` (T:1681-1698); the page may mean only the editor |
| 2.2.13 | Community template `editRequest` example | Community wrong | It calls `gsub` on the table that `editRequest` receives (S:1898-1900), which contradicts its own reference |

### 2.3 Lorebook, regex, HTML

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 2.3.1 | A regex key cannot contain a comma, and an invalid key kills the entry | U | `loreKeys.ts:10-74` keeps commas inside `/…/flags`. A key not written as `/…/` matches as plain text, and only an invalid RegExp fails (L:337-378) |
| 2.3.2 | `@@move_top`/`@@move_bottom` ignore `g` and named groups. The community says it, and so do our `Regex-Script.md` and `@-Syntaxes.md` | B | `scripts.ts:619-653` uses `matchAll` under `g` and supports `$<name>`. The behaviour changed in `e10cbbbd2` (2026-10-03); the wiki rewrite `2ae515612` (2026-11-06) kept the old text |
| 2.3.3 | Lore Plus "has no function" | Community wrong for the fork | It ranks entries whose keys did not match against the newest message, uses only the unused budget, and is skipped when the scan was cut. It is gated behind the experimental switch (`loreRecall.ts`, `lorePicks.ts`, L:967-1081). Neither of ours documents it |
| 2.3.4 | Our `Lorebook.md` budget step: once one entry does not fit, every later entry is dropped | Ours wrong | It is a `filter` (L:935-945): an entry that does not fit is skipped, and later smaller ones still go in |
| 2.3.5 | Our `Lorebook.md` description of full-word matching | Ours stale | It uses a Unicode word boundary (`lorebookWordMatch.ts`) and has the fork-only options `fullWordAsciiBoundary` and `cjkWordStart`. The community's Korean name example holds |
| 2.3.6 | Our `Regex-Script.md`: a custom flag left empty falls back to `u` | Ours wrong | It falls back to `g` (`effectiveRegexFlag.ts:41-45`, which its tests pin). The skill is right |
| 2.3.7 | Our `Regex-Script.md`: a cache of up to 1000 entries | Ours wrong | It is a shared map capped at 200, plus an 8 MiB byte-bounded map for the prompt pass (`scripts.ts:99-101`) |
| 2.3.8 | `@@exclude_keys_all` | Both overstate | In all-mode, a miss on any scanned item clears the match (L:386-433) |
| 2.3.9 | `@@probability` rolls N% | Community and our skill too plain | It rolls during decorator parsing and again on each scan pass while the entry is not active (L:464-470, 760-766), so recursion raises the effective chance. The wiki is right |
| 2.3.10 | Our lorebook skill: `@@additional_keys` reads as AND | Ours ambiguous | It needs ANY of the keys (L:702-709) |
| 2.3.11 | Entries with no key and Always Active off are skipped before decorators run, even with `@@activate` | C (missing from ours) | L:470-483 |
| 2.3.12 | The lore token budget counts CBS-evaluated text | C (missing from ours) | L:870-874 |
| 2.3.13 | `{{data}}` in regex OUT is not an alias of the match | C (missing from ours) | `scripts.ts:549` |
| 2.3.14 | Regex JSON uses `flag` (singular), and the request-edit type is `editprocess` | C | `scripts.ts:742`; `process/index.svelte.ts:2088` |
| 2.3.15 | CSS selectors get a `.chattext` prefix, so `:root`, `html` and `body` never match | C (consequence missing from ours) | P:1269-1291. CBS also runs inside `<style>` text (P:1320), which neither side states |
| 2.3.16 | Allowed Risu attributes | Ours incomplete | `HTML-Syntaxes.md` lacks `risu-form` and `x-hl-text` (P:1048) |
| 2.3.17 | Onboarding HTML with `risu-change-var-*` | U | There are 0 matches under `src`; the fork kept the onboarding data only (`41c18917e`). Do not document it |
| 2.3.18 | Global lorebook settings | U | The fork has per-character `loreSettings` that fall back to the database defaults (L:241-256) |

### 2.4 Modules

- **Background embedding.** "A background embedding may not clear when the last module is turned off" is U. The fork always sets the store, so the embedding clears (`modules.ts:1158-1159`).
- **Importing twice.** "Importing twice gives two modules" is not guaranteed in the fork, because the importer offers duplicate handling and a replace path (`moduleDuplicates.ts`, `modules.ts:890-918`). Our `Modules.md` makes the same claim. Which choice the dialog defaults to is UNVERIFIED.
- **Merge orders, confirmed.**
  - Regex: preset, then character, then module (`scripts.ts:484`).
  - Triggers: character, then module.
  - Lorebook: character, then chat, then module (L:207-212).
  - The translator uses preset, module, then character (`translator.ts:792`), so "the same order everywhere" is false. The streaming-safe path keeps the main order (`streamingSafe.ts:296`).
- **Module order.** The module order is the order of `db.modules`, not the order the references are listed in (`moduleRefList.ts:43`). Our wiki is right; the community table can be misread.

### 2.5 Wiki hygiene

The wiki's `<!-- file:line -->` comments are stale on every page sampled; for example, `CBS-Blocks.md` cites the `#when` lines at their old location.

## 3. Format and structure

**Community layout.**
- `SKILL.md` is a 4.8 KB router. It contains:
  - a description that names trigger keywords and a "not for" clause;
  - a source-baseline line and a rule never to invent APIs, tags or decorators;
  - four working rules: back up first, do only what was asked, ask when unclear, never build;
  - a five-row table of key traps;
  - start procedures for a new bot and for an existing bot;
  - a task-to-document table;
  - after-work bookkeeping.
- Fifteen topic references of 3 to 35 KB, read in a fixed order: update notes, then core patterns, then the one topic file.
- An evidence log, to be read only when a claim is disputed.
- A project template with per-project state docs.

**Our layout.**
- Seven single-file skills.
- `splitSkillText` keeps only `name`, `description` (500 characters at most) and `version` (`frontmatter.ts:77-110`).
- `bundle()` hashes only `SKILL.md` (`registry.ts`), and the audience is set in code.
- The golden test pins the names, order, descriptions and body hashes, and asserts 7 skills.
- Iris lists `name: description` lines in its prompt (`iris.ts:131-134`) and loads bodies with `iris-read-skill`, at most 3 distinct skills per reply (`irisSkills.ts`).
- The cap counts skills, not size. `cbs-functions` alone is about 37 K characters, 9 to 17 times any other body, so a worst-case reply adds about 45 K characters (an estimate, not measured).

**Ideas that fit Iris.**
- **Key traps.** A short "mistakes that silently do nothing" block at the top of each topic body. It is cheap per token and prevents bad proposals.
- **Index descriptions with trigger keywords and a "not for" clause.** This improves skill choice at no body cost, since descriptions may be up to 500 characters.
- **More, smaller skills instead of a references folder.** A references folder would need a new loader, a new hash scope and a change against MC-7211/MC-7390. Small skills give the same split inside the existing mechanism, at the cost of one index line per skill on every Iris request.
- **A "checked against" line in hand-written bodies.** This makes staleness visible. The fork has no upstream version lineage, so it would name the fork's own build or commit.
- **The behavioural rules "do only what was asked" and "ask when unclear".** These would go in the Iris guidelines or an authoring skill. Proposal cards already supply consent, so back-up and build rules do not apply.

**Ideas that do not fit.**
- A fixed must-read pair: it would spend 2 of the 3 loads on every reply, against MC-6898.
- The evidence folder, changelog files, the project template and the build script: Iris has no file system.
- Upstream version tables: the fork is not upstream's release line (MC-011).
- Extra frontmatter fields: they are deliberately not read.

## 4. What this means

- **Errors in our material.** The community material is the more accurate on authoring pitfalls. Our wiki and skills carry about 20 source-disproved or misleading statements, listed in 2.1 to 2.4.
  - The worst for bot authors: variable-write timing, `arg::0`, `#when` whitespace, the `date`/`time` argument, the Lua false return, `loadLoreBooks`, `alertSelect`, move-with-`g`, the lore budget fill and the empty-flag fallback.
- **Community claims that are upstream-only or wrong.** About ten of them must not be carried over: the engine model, the `alertInput` default and the `generateImage` options, `setFullChat`, commas in regex keys, Lore Plus, onboarding HTML, global lore settings and background clearing.
- **Generated descriptions.** Five of the `cbs-functions` errors come from the `description` strings in `cbs.ts`. Fixing them is an app-code change plus regenerating the skill, because the byte-equality test forbids hand edits.

## 5. Prioritized improvements

Size: S under half a day, M a day, L more. Every row is to be written fresh from the cited source, not from the community text.

| P | Target | Change | Verified source | Benefit | Size |
|---|---|---|---|---|---|
| 1 | `docs/wiki/Lua-Scripting.md`, `Lua-API-Reference.md` | Only `onStart` honours a false return. Drop `reserve` from `loadLoreBooks`. `alertSelect` returns an index. Add the `alertInput` default and the `generateImage` options. Fix the request limit (6 per fixed window, shared). `getLoreBooks` matches the comment exactly. Add `onFormSubmit` to the lifecycle | 2.2.1-2.2.3, 2.2.8, 2.2.10; S:1028-1049, S:1397 | Removes about 8 wrong statements | S |
| 2 | `docs/wiki/Regex-Script.md`, `@-Syntaxes.md` | Move scripts honour `g` and `$<name>`. An empty flag falls back to `g`. Fix the cache size | 2.3.2, 2.3.6, 2.3.7 | Removes 4 wrong statements | S |
| 3 | `docs/wiki/Lorebook.md` | The budget fill skips and continues. Rewrite full-word matching and add its two options. Add the empty-key rule and CBS-evaluated token counting. Fix `exclude_keys_all` | 2.3.4, 2.3.5, 2.3.8, 2.3.11, 2.3.12 | Accuracy on the fork's own lore engine | M |
| 4 | `cbs-basics` skill, `Curly-Brased-Syntaxes.md`, `CBS-Functions.md`, `CBS-Blocks.md` | Rewrite variable-write timing. `arg::1` is the first value. `#when` whitespace. Untaken branches evaluate except in `#if`/legacy. The call limit is per parse. `cbr::N`. Golden update for `cbs-basics` | 2.1.1-2.1.8, 2.1.10 | Fixes the CBS mistakes Iris would otherwise repeat | M |
| 5 | `cbs.ts` `description`/`usage` strings, then regenerate `cbs-functions` | Fix `date`/`time` usage (and decide whether the divide-by-1000 is a defect to fix in code), `cbr`, `//`, the `:` alias and the unset-`getvar` text. Consider entries for `call`, `arg`, `#func` and `#code` in `cbsReference.ts` | 2.1.3, 2.1.7-2.1.9 | The generated reference stops teaching wrong behaviour. This is app code with a byte-equality test | M |
| 6 | `lua-api` skill | Add an await section: which calls need `:await()`, and how to wrap handlers in `async`. Add the traps: `"null"`, `getState` nil, the `*Changed` returns, the `alertSelect` index, and the shims that throw without low-level access. Add the engine model: no globals across modes | 2.2.4-2.2.7 | The most common failure in Lua bots | M |
| 7 | `triggers-and-scripts` skill, `Trigger-Script.md` | Add the firing order and `start` on regenerate. Add the display/request effect allow-list. Fix V1 `extractRegex` and `runAxLLM` | 2.2.11, 2.2.12; T:993-1044 | Clearer timing and permissions | M |
| 8 | `lorebook` skill, `regex-scripts` skill | Lorebook: add recursion, the missing decorators and the empty-key rule, and fix `additional_keys` and `probability`. Regex: add scope order, `@@emo`, `$<name>`, `{{data}}`, `setvar` in OUT, and the `repeat_back` pitfalls. Watch body size | 2.3.9-2.3.14 | Iris proposes working lore and regex | M |
| 9 | New Iris-only `modules` skill (registry and golden) | Selection sources, namespace, `moduleenabled`/`moduleassetlist`, merge orders, low-level access coming from the module, applying a module versus enabling it, toggle index and defaults | 2.4; `Modules.md` | Iris has no module knowledge today | M |
| 10 | New Iris-only skill and a wiki "Bot patterns" page | Buttons, step screens, `risu-form`, side panel, status window. Trace `risu-form` and its group-chat behaviour in the fork first | 2.3.15-2.3.16; `messageActions.svelte.ts:264` | Fills the largest content gap | L |
| 11 | All 7 skill descriptions | Add trigger keywords and a "not for" clause within 500 characters; golden update | Section 3 | Better on-demand loading, no body cost | S |
| 12 | `cbs-functions` size | Either split it or add a small common-functions skill; needs its own sizing against the 3-load cap and the generated guarantee | Section 3 | About 37 K characters per load | M-L |
| 13 | `HTML-Syntaxes.md` | Add `risu-form` and `x-hl-text`, CBS inside `<style>`, and why `:root`, `html` and `body` never match | 2.3.15-2.3.16 | Accuracy | S |
| 14 | `Modules.md` | Asset-name rules; the background embedding clears; re-check "import twice" against the replace path | 2.4 | Accuracy | S |
| 15 | Wiki-wide | Remove or regenerate the stale `file:line` comments | 2.5 | Stops misleading pointers | S per page |
| 16 | Regex token-saving recipes, as a wiki section or in the regex skill | Drop old status blocks from editprocess by chat index; hide old blocks in display. Verify `{{lastmessageid}}` and `#when` comparisons first | `scripts.ts`, `process/index.svelte.ts:2088` | Practical token savings that we do not document | M |

Rows 1, 2, 3, 13, 14 and 15 are wiki-only and CI-skipped. Rows 4 to 12 touch app files or the skill goldens and run CI.

## 6. Open items

**Maintainer questions** (not decided here):
- **Q1 Attribution.** If we adopt ideas from the community collection (the trap lists, the pattern catalogue, the router-style descriptions), should we credit its author, and how? The collection has no license, so no text is reused either way.
- **Q2 Lore Plus.** Should the wiki document Lore Plus while it sits behind the experimental switch (row 3 or a separate page)?
- **Q3 Order.** Which rows become tickets, and in what order? Rows 1 and 2 are quick wiki fixes with no product choice.

**Unverified, needs a probe or a run before documenting:**
- The Lua "yield across a C-call boundary" error text.
- Group-chat behaviour of `risu-btn` and `risu-form`.
- `<style>` with attributes, and blank lines inside HTML.
- Whether a leftover `{{data}}` or `{{setvar}}` survives into display text.
- Whether `setvar` in editinput/editoutput OUT ends up executing (traced from call sites only).
- The exact number of sequential `{{call}}` per parse.
- The default choice of the module duplicate-import dialog.
- Upstream release history (offline).

**Inputs not fully read:**
- The community `core-patterns.md`, read only for its pattern headings and patterns 9-12.
- `update-notes-2026-12.md`, read only for its first 80 lines.
- The project template's CSS, Lua and regex files, by size only.

The silent-failure trap list in the update notes was taken as an idea only. Each item needs its own fork check (row 6 and row 8 carry the verified ones).

## 7. Independent verification

A fresh doc-verifier checked every row of section 2 against primary source, and checked that each quoted statement of ours appears in the named file. It also checked the facts in sections 3 and 4. Its report is `%TEMP%\risu-b715\skillcompare\verify-result.md`.

- **Section 2:** 46 rows checked. 40 were CONFIRMED, 6 were PARTIAL, and none were REFUTED or UNVERIFIABLE.
- **Partial rows, corrected above:**
  - 2.1.1: the Studio preview and the plugin API also pass `runVar`, and the `cbs-basics` sentence is accurate.
  - 2.1.7: the argument is divided by 1000 and then used as milliseconds, so neither "seconds" nor "milliseconds" is right.
  - 2.1.8: our wiki is wrong in a different way from `cbs-functions`.
  - 2.2.4 and 2.2.5: the wiki already states parts of these.
  - 2.4: the streaming-safe path keeps the main regex order.
- **Outside section 2, also corrected above:**
  - Section 1 had claimed a `risu-form` mention in our skills; there is none.
  - Section 3 understated the size ratio of `cbs-functions`: it is 9 to 17 times any other body.
  - Section 4's count was lowered to about 20.
- **Citation fix:** the parser lives at `src/ts/parser/parser.svelte.ts`.
