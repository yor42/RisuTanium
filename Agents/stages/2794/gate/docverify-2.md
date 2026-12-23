PASS

# docverify-2: plan-v8 SYMBOL_NAMES fix (doc-verifier, read-only)

Snapshot: worktree rcbssize at 7dfc6d03f. Diff run: `git diff --no-index --word-diff=plain plan-v7.md plan-v8.md`. Enumeration run: a PowerShell scan of every `registerFunction({` block in cbs.ts (name plus alias, normalised like parser.svelte.ts:1415, flagged when the result is not purely letters and digits), cross-checked with grep over `name:` and `alias:` lines containing non-alphanumeric characters. About 1.7 KB of the middle of the diff was truncated in my view (the I6 and T14 rows); I read their v8 text from the diff fragments and the plan's own table row, so I did not see them in full.

## (1) Scope of the change: limited to the fix
Changes seen: header (v7 to v8), History line, backstop rule bullet, the SYMBOL_NAMES paragraph in S4, the T33 case list, the T31 guard rewrite, T14 row (M70 added), new mutant M70, the responses-table row, and the artifacts line (mkv8.ps1). No requirement, stage or invariant outside the symbol fix changed. The T31 guard is rewritten (replaces v7's L/N-only guard), which is the intended repair.

## (2) Enumeration of non-doc_only names/aliases not purely L/N after normalisation
Real set (non-doc_only, executed scan plus grep):
- `(` alias of displayescapedbracketopen, cbs.ts:1545
- `)` alias, :1554
- `<` alias, :1563
- `>` alias, :1572
- `;` alias of displayescapedsemicolon, :1590
- `__` name, :2357, normalises to the empty string

v8's SYMBOL_NAMES (`(`, `)`, `<`, `>`, `;`, `__`) equals this set: nothing missed, nothing extra. Line numbers match the coordinator's.

Correction to the coordinator's claim, minor: `__` is NOT doc_only. It is a registered function (callback `callInternalFunction(args)`, `internalOnly: true`, :2356-2364), so it belongs in the set; v8 is right to include it. Its raw key `__` is set in matcherMap (parser.svelte.ts:1358) but the fork's lookup normalises `__` to `''`, so `{{__::x}}` is not resolved by the fork; v8 says this and defers to T33's executed fork column. Verified by source.

All other names with `_` or `-` (example_dialogue, main_prompt, user_history, char_history, first_msg_index, object_assert, prefill_supported, trigger_id, video-img [doc_only]) normalise to pure letters/digits, so the guard does not trip on them. The other non-alphanumeric hits are doc_only (`//`, `?`, `#if`, `#if_pure`, `#when`, `:else`, `#pure`, `#puredisplay`, `#escape`, `#each`/`:each`, `#func`, `#code`) and are covered by the `//`, `? ` and block-name rules. No registered name normalises to empty besides `__`.

## (3) Backstop wording
New bullet: "the opener is followed directly by a `SYMBOL_NAMES` entry and then `}}` or `::`." This covers each of the six with `}}` or `::`. Minor gap (cost-free to note, not blocking): the fork also splits on a single `:` when no `::` appears (parser.svelte.ts:1407-1414), so `{{(:a}}` resolves to `(` on the fork. v8 does not name the single-colon form for symbols, and the engine behaviour for that form was not checked. Suggest the S4 implementer end the symbol match at `:` as well (speed-only cost). Also `{#(}}` is covered because `{#` is treated as an opener.

## (4) Classification of the new tests and mutant
- T14 symbol pass/refuse cases with M70 listed: reproducer (table-driven, stub host, real isRegisteredCbsName); M70 is killed by T14 ("`{{(}}` and the others are accepted" when the set is dropped). Note the stated kill description reads as accepted-when-mutated, which is the mutant's behaviour; fine.
- T31 source guard: compatibility guard (fails on registry drift, no mutant), consistent with its sibling rows.
- T33 additions (`(`, `)`, `<`, `>`, `;`, `__` each as `{{X}}` and `{{X::a}}`): equality guard, with the executed fork column for `__`.
All consistent with the plan's own classification conventions.

## Blockers
None. Optional: add the single-colon form to the symbol match.
