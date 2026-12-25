# CBS: Block Syntax

This page belongs to [[Curly-Brased-Syntaxes]]. A block wraps a region of text. It can keep the text under a condition, drop it, repeat it, or leave it unparsed. You open a block with `{{#name ...}}`. You close it with the matching `{{/name}}` or with the generic closer `{{/}}`. Both closers work for every block type.
You can nest blocks to any depth. The parser tracks each nesting level on its own stack frame. So the whitespace mode and the parsing mode of an inner block do not leak into the outer block. The exceptions are documented below, for example `#each` and `#when` that interact with `:else`.
## `{{#when}}`: conditional block (preferred)

```
{{#when condition}}...{{/when}}
{{#when::not::condition}}...{{/when}}
```

`{{#when}}` replaced the older `{{#if}}` because it supports operators. A bare condition (no operators) is truthy if it equals `1` or `true`. Anything else is falsy. You can write a single condition with `::` (`{{#when::condition}}`) or with a space and no `::` at all (`{{#when condition}}`). Do not mix a condition in the space form with operators. That does not work. When you use an operator, you must use `::` throughout.
### Operators

The parser combines operators by a walk through the `::`-separated list of arguments from **right to left**. It consumes two-argument operators as `(rightOperand, operator, leftOperand)`. So `and`/`or` chains evaluate from right to left. Mixed chains can give surprising results. For example, `{{#when::a::tis::3::or::b::tis::7}}` evaluates `b::tis::7` before it combines the result with `or`. It does not evaluate `a::tis::3` first. Test long chains of different operators carefully before you rely on them.
Comparison and equality operators take the operand to their right and the operand further right as their two sides:

| Operator | Meaning |
|---|---|
| `A::is::B` | `A === B` (string equality) |
| `A::isnot::B` | `A !== B` |
| `A::>::B` | `parseFloat(A) > parseFloat(B)` |
| `A::<::B` | `parseFloat(A) < parseFloat(B)` |
| `A::>=::B` | `parseFloat(A) >= parseFloat(B)` |
| `A::<=::B` | `parseFloat(A) <= parseFloat(B)` |

Logical operators:

| Operator | Meaning |
|---|---|
| `not::A` | Negates `A` (the truthy check is `A === "1" \|\| A === "true"`) |
| `A::and::B` | Both are truthy |
| `A::or::B` | Either one is truthy |

Shortcuts for variables and toggles:

| Operator | Meaning |
|---|---|
| `var::name` | Truthy check on the chat variable `name` |
| `toggle::name` | Truthy check on the global chat variable `toggle_name` |
| `A::vis::B` | The value of the chat variable `A` equals the literal `B` |
| `A::visnot::B` | The value of the chat variable `A` does not equal the literal `B` |
| `A::tis::B` | The global toggle variable `A` (that is, `toggle_A`) equals the literal `B` |
| `A::tisnot::B` | The global toggle variable `A` does not equal the literal `B` |

The whitespace modifiers `keep` and `legacy` (see the next section) can go with any condition. For example, `{{#when::keep::not::condition}}`.

### Whitespace handling

By default, you write `{{#when condition}}` with no `keep` or `legacy`. Then a **truthy** block drops the blank lines at the start and the end of its content and keeps the indentation of every line. A one-line body is left untouched. A falsy block produces nothing.

| Modifier | Effect |
|---|---|
| `{{#when::keep::condition}}` | Keeps all whitespace exactly as written, including inside `:else` |
| `{{#when::legacy::condition}}` | Falls back to the whitespace handling of `{{#if}}`. It trims the start of the block, the end of the block, and the start of every line. It **does not support `:else`**. |

### `{{:else}}`

Use `{{:else}}` only inside `{{#when}}`. It does not work in `{{#if}}` or `{{#if_pure}}`, and not with the `legacy` operator. If the block spans one line, `{{:else}}` can appear inline on that line. The default engine also recognizes `{{:else}}` in a block of several lines when the line has other text. With **Use legacy CBS parser** on, such a block needs `{{:else}}` alone on its own line.
```
{{#when condition}}
shown when true
{{:else}}
shown when false
{{/when}}
```

`{{:else}}` also works correctly when the `{{#when}}` is nested inside another `{{#when}}` or inside the body of an `{{#each}}` loop.

### Only the taken branch runs

The default engine evaluates only the branch that it takes. So a `{{setvar}}` or `{{settempvar}}` in the untaken branch does nothing. A false `{{#if}}` or `{{#if_pure}}` is skipped too. With **Use legacy CBS parser** on, `{{#when}}` evaluates the whole body, and the tags in the untaken branch still run, except for a false `{{#when::legacy::...}}`, which is skipped like a false `{{#if}}` (see "Variables" on [[Curly-Brased-Syntaxes]] for where writes run).
## `{{#if}}` / `{{#if_pure}}` (deprecated, still supported)

```
{{#if 1}}...{{/if}}
{{#if_pure 1}}...{{/if_pure}}
```

Both blocks are truthy only for a literal `1` or `true` right after the space. The check reads the first token that whitespace delimits, so the parser ignores trailing text after that token. For example, `{{#if 1 because reasons}}` still renders. For anything else, the block is dropped. These blocks exist because `{{#when}}` did not support extra operators when `{{#if}}` was written. They are now deprecated in favor of `{{#when}}` and `{{#when::keep::...}}`.

- `{{#if}}`: It trims the edges of the block and the leading whitespace of every line. The default mode of `{{#when}}` does not trim the start of every line, so the two differ.
- `{{#if_pure}}`: It keeps all whitespace exactly. This equals `{{#when::keep::...}}`.
- Neither block supports `{{:else}}`.

## `{{#each}}`: loop over an array

```
{{#each arrayExpr as varName}}...{{slot::varName}}...{{/each}}
{{#each arrayExpr varName}}...{{/each}}          (the "as" keyword can be omitted)
{{#each::keep arrayExpr as varName}}...{{/each}}
```

The parser first evaluates `arrayExpr` as CBS, so `{{getvar::arr}}` and similar tags work. Then it parses the result as JSON. Two cases fall back to a split. In the first case, the result is not valid JSON. In the second case, the result is valid JSON but not an array. Then the parser splits the raw text (after the CBS evaluation) on `§`. If the text has no `§`, the fallback produces an array with one element, which holds the whole expression text. So the body still runs one time, and `{{slot::varName}}` becomes that raw text. The parser does not skip the loop. An empty array produces no output.

Inside the body, the parser replaces `{{slot::varName}}` in each iteration with the current element. If the element is a string, the parser inserts it directly. Otherwise, the parser turns it into a JSON string. So nested arrays and objects round-trip as JSON text. This lets you nest `{{#each}}` over a two-dimensional array.

By default, the block trims its outer whitespace and left-trims each line, the same as `{{#if}}`. `{{#each::keep ...}}` keeps everything. `{{#each}}` works correctly inside `{{#when}}` and `{{:else}}`, and the reverse also works.

```
{{#each [1, 2, 3] as n}}{{slot::n}} {{/each}}          → "123"
{{#each::keep [1, 2, 3] as n}}{{slot::n}} {{/each}}    → "1 2 3 "
{{#each [] as n}}{{slot::n}}{{/each}}                  → ""
```

## `{{#func}}` / `{{call::}}`: reusable snippets

```
{{#func name label1 label2}}
  body using {{arg::1}} and {{arg::2}}
{{/func}}
...
{{call::name::value1::value2}}
```

`{{#func name ...labels}}` stores its body, unparsed, under `name`. The names after the function name are labels only: they do not bind anything. You can use the body later in the same CBS run, including in nested recursive calls. A function declaration produces no output by itself.

`{{call::name::value1::value2::...}}` replaces `{{arg::1}}`, `{{arg::2}}`, and so on in the stored body with the literal values of the call. `{{arg::0}}` is the function name, so the first value is `{{arg::1}}`. This is plain string substitution before parsing. It does not pass CBS arguments. Then the parser parses the substituted body again. A call to a name that no `{{#func}}` defined stays in the text.

The default engine does not count calls. It stops when nested calls reach a depth of 10,000 and returns `ERROR: Call stack limit reached`. The legacy parser counts calls, not depth: each parse has one counter that is never lowered. In one text, 19 `{{call}}` tags run, and the later ones, with any other nested CBS evaluation that shares the counter, return the same error.

## `{{#pure}}` (deprecated) / `{{#puredisplay}}`

```
{{#puredisplay}}raw {{content}} shown as-is{{/puredisplay}}
```

The block emits its content completely unparsed, after it trims leading and trailing whitespace. No CBS function inside it is evaluated. `{{#puredisplay}}` also re-escapes any `{{` and `}}` in its content (to `\{\{` and `\}\}`). So a later re-parse of the surrounding text, for example by a display or Markdown pass, does not evaluate the content by accident. `{{#pure}}` is the deprecated predecessor, which the app keeps for backward compatibility. It does not re-escape. So the app can evaluate its content again, and can render it wrongly, if the app parses the text a second time. Prefer `{{#puredisplay}}`.

## `{{#escape}}`: escape literal braces and parentheses

```
{{#escape}}literal {curly} (parens) text{{/escape}}
{{#escape::keep}}...{{/escape}}
```

The block converts every `{`, `}`, `(`, and `)` inside it into private-use placeholder characters. These characters survive any further CBS parsing as inert text. The app converts them back to plain `{`, `}`, `(`, and `)` only when it unescapes the final text. This happens automatically wherever RisuAI renders the final chat text or assembles the model prompt. See "Escaping and nesting" on [[Curly-Brased-Syntaxes]]. The default mode trims the surrounding whitespace. `{{#escape::keep}}` keeps it.

## `{{#code}}`: normalize escaped text

```
{{#code}}line1\nline2A{{/code}}
```

The built-in function registry does not document this block. The parser implements it directly. It strips all literal newline and tab characters from the block. Then it unescapes `\uXXXX` sequences and the usual backslash escapes (`\n` `\r` `\t` `\b` `\f` `\v`). Two escapes are broken:
- `\a` outputs a literal `a`. It does not output a bell character.
- `\x` always emits a NUL character (U+0000) and ignores any hex digits after it. For example, `\x41` produces a NUL followed by the literal text `41`. It does not produce `A`.

Use the block to embed a code sample that someone wrote with escaped newlines.

## Legacy single-brace block: `{# ... #}`

The parser still recognizes an older block form. It is hard-coded, so users cannot extend it. It uses single braces instead of double braces:

```
{#if 1
shown only if the condition is 1
#}
```

The parser treats the first line after `{#`, up to the first space, as the keyword. Only `if` is implemented. The condition token is the second word on that first line. It is falsy for `""`, `"0"`, or `"-1"`. Anything else counts as **truthy**, including arbitrary text. This differs from `{{#if}}`, which is truthy only for `1` or `true`. If the keyword does not match `if`, or if parsing fails, the parser leaves the original `{#...#}` text untouched in the output. This form is older than `{{#if}}` and `{{#when}}`. Prefer those two.

## `{{slot}}` and `{{position}}`

- `{{slot::name}}` / `{{slot}}`: A placeholder that the construct that created it consumes. That construct is the loop variable of `{{#each}}` or the content slot of a prompt template. The placeholder has no meaning of its own outside those contexts.
- `{{position::name}}`: Declares a named insertion point. Other features can target it, for example the `@@position <name>` decorator. See [[Prompt-Template]] for how the app consumes positions.
