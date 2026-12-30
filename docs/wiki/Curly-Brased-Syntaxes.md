# Curly Braced Syntaxes (CBS)

Curly Braced Syntaxes (CBS) are the built-in templating language of RisuAI. They can appear in almost any text field that flows into a chat. Examples are the description, personality, scenario, and example dialogue of a character, the main prompt, the jailbreak, the global note, the author's note, lorebook entries, the input and output of regex scripts, first messages, and the chat messages themselves.

For example, the main prompt contains `{{char}} is cute`, and you chat with a character named "Hana". The app renders the text as `Hana is cute`.

This page covers the basics, the accessors for characters and prompts, and variables. These pages cover the rest:

- [[CBS-Blocks]]: `{{#when}}` and `{{#if}}`, `{{#each}}`, `{{#func}}` and `{{call}}`, `{{#pure}}` and `{{#puredisplay}}`, `{{#escape}}`, and the legacy `{# #}` block.
- [[CBS-Functions]]: Comparisons, string, array, and dictionary functions, math, random and dice, time and date formatting, system metadata, and encoding helpers.
- [[CBS-Assets]]: How to display character assets, emotion images, inlays, and profile pictures.

To try CBS while you read, use the **Syntax** tool in the [[Playground]]. The **CBS Doc** tool in the Playground lists every tag with a short description.

## How CBS is evaluated

By default, the RapidCBS engine parses CBS, the engine that upstream RisuAI uses. **Use legacy CBS parser** in Advanced Settings switches to the older parser. Both walk the text and look for `{{...}}` and for the block form `{{#...}}...{{/...}}`. The same parser runs when the app shows the text on screen and when the app sends the text to the model. A few functions behave differently in the two cases. For example, `{{comment}}` and `{{file}}` produce visible markup only when the app displays the text.
CBS runs in these places, among others:

- **Prompt assembly**: While the app builds the request to the model, it parses the following as CBS: the main prompt, the jailbreak, the global note, the author's note, the persona, the description, personality, scenario, and example dialogue, lorebook entries, and the blocks of the prompt template. `{{setvar}}`, `{{addvar}}`, and `{{setdefaultvar}}` do nothing in these fields or in lorebook text: the tag stays in the text and no variable changes. They run only in chat message text that the app expands for a reply, in the Studio preview, and where a plugin passes `runVar`.
- **Chat display**: The app parses the messages of the character again for display. So the CBS output reflects the latest state of the variables, even for older messages. During display, a write tag (`{{setvar}}`, `{{addvar}}`, `{{setdefaultvar}}`) is removed from the output and nothing is written.
- **Regex scripts (lorebook and elsewhere)**: The app always parses the text that a regex script works on as CBS first. The app parses the own pattern of a script as CBS first only if the script has the `<cbs>` flag (or the `cbs` action). The app parses the text again after it replaces a match. See [[Regex-Script]] for details.
- **Other places**: Triggers, the input of the translator, the estimate of the tokenizer for chat variables, exported example messages, and slash commands all run through CBS too.
With the legacy parser, nested CBS calls share one call counter per parse. An example is `{{call::...}}` that invokes another parsing pass. Another example is a function like `{{personality}}` that parses character text again. The counter counts calls, not depth, and it is never lowered. In one text, 19 `{{call}}` tags run. The 20th and every later one return the literal string `ERROR: Call stack limit reached`. A history macro that reuses one parse reaches the limit sooner. The default engine does not count calls. It limits the depth of nested calls (10,000), and past it gives the same error string.

## Syntax rules

- **The matching of function names is forgiving.** The parser strips whitespace, underscores, and hyphens and lowercases the name before the lookup. So `{{not_equal}}`, `{{NotEqual}}`, and `{{not-equal}}` all resolve to the same function. This is why many functions have aliases that differ only by punctuation.
- **The argument separator.** Arguments are normally separated by `::`. The parser looks at the first colon in the tag. If the character right after it is also a colon, the parser splits the whole tag on `::`. Otherwise it splits on single `:`. Use `::` consistently. If you mix `:` and `::` in the same tag, it does not work as you expect.
- **`{{? expression}}`** is a special case. The parser recognizes it before the colon-splitting rule above. It needs a literal space after `?`. It evaluates the expression as math, with the same evaluator as `{{calc}}`. See [[CBS-Functions]].
- **The parser leaves unresolved tags alone.** If `{{something}}` does not match any registered function and is not a recognized block, the parser keeps the literal text `{{something}}` in the output. It does not delete the text, and it shows no error.
- **`{{// note}}` is not removed by default.** The tag stays in chat and in the text sent to the model, as in upstream RisuAI. Only the legacy parser removes it (outside a block that keeps its text unparsed, such as `{{#escape}}`). For a note that is shown in chat but not sent to the model, use `{{comment::text}}`. `{{:}}` and `{{func::...}}` do nothing and stay as text. Use `{{dec}}` for a colon and `{{#func}}` for a function.
- **`<char>`, `<user>`, `<bot>`**: The parser rewrites them to `{{char}}`, `{{user}}`, and `{{bot}}` before parsing. So the old angle-bracket syntax still works, but do not use it. See [[HTML-Syntaxes]] for the reason why bare angle brackets are otherwise risky in this context.
- **Nesting depth.** You can nest CBS freely, for example `{{calc::9 + {{getvar::a}} + 1}}`. With the default engine, only nested calls are limited (see above). The legacy parser handles at most about 500 nested tags.

## Escaping literal braces, parentheses, and colons

The characters `{`, `}`, `(`, `)`, `<`, `>`, `:`, and `;` all have a syntactic meaning somewhere in the rendering of CBS and HTML. So dedicated functions produce them as inert placeholder characters from the Unicode Private Use Area. The placeholders survive further CBS parsing. The app converts them to the real character only when it unescapes the final text for display or for the model request:

| You want | Use |
|---|---|
| `{` | `{{decbo}}` |
| `}` | `{{decbc}}` |
| `{{` | `{{bo}}` |
| `}}` | `{{bc}}` |
| `(` | `{{displayescapedbracketopen}}` / `{{debo}}` / `{{(}}` |
| `)` | `{{displayescapedbracketclose}}` / `{{debc}}` / `{{)}}` |
| `<` | `{{displayescapedanglebracketopen}}` / `{{deabo}}` / `{{<}}` (renders as `&lt;`) |
| `>` | `{{displayescapedanglebracketclose}}` / `{{deabc}}` / `{{>}}` (renders as `&gt;`) |
| `:` | `{{displayescapedcolon}}` / `{{dec}}` |
| `;` | `{{displayescapedsemicolon}}` / `{{;}}` |
| a literal newline | `{{br}}` / `{{newline}}` |
| a literal `\n` (backslash-n text, not an actual newline) | `{{cbr}}` / `{{cnl}}` / `{{cnewline}}` (`{{cbr::3}}` prints the tag's own text, `cbr::3`, three times; 0 or less prints it once, and a value that is not a number prints nothing. Only `{{cbr}}` is useful.) |

To escape a whole block of text at once, use the `{{#escape}}...{{/escape}}` block instead of individual escape functions. See [[CBS-Blocks]]. RisuAI converts the placeholders back to real characters in its final unescape pass. This pass runs when the app renders chat Markdown for display. It also runs when the app assembles the final message content for the model request. So escaped text is safe to nest inside further CBS. The parser does not interpret it again.

## Basics

| Syntax | Aliases | Output |
|---|---|---|
| `{{char}}` | `bot` | The nickname (or name) of the current character. For group chats, the group name. In consistent-character or estimation mode, `"botname"`. |
| `{{user}}` | none | The display name of the user (`"username"` in consistent-character mode) |
| `{{personality}}` | `charpersona` | The personality field of the character, itself parsed as CBS |
| `{{description}}` | `chardesc` | The description field of the character, itself parsed as CBS |
| `{{scenario}}` | none | The scenario field of the character, itself parsed as CBS |
| `{{exampledialogue}}` | `examplemessage`, `example_dialogue` | The example dialogue of the character, itself parsed as CBS |
| `{{persona}}` | `userpersona` | The prompt of the active user persona, itself parsed as CBS |
| `{{mainprompt}}` | `systemprompt`, `main_prompt` | The main system prompt, itself parsed as CBS |
| `{{jb}}` | `jailbreak` | The jailbreak prompt, itself parsed as CBS |
| `{{globalnote}}` | `systemnote`, `ujb` | The global note (UJB), itself parsed as CBS |
| `{{authornote}}` | `author_note` | The author's note of the current chat. If it is empty, the default author's note text of the prompt template. |
| `{{blank}}` | `none` | An empty string |
| `{{lorebook}}` | `worldinfo` | A JSON array of every lorebook entry that is active now (character, chat, and module lorebooks). Each entry is a JSON string. |
| `{{history}}` | `messages` | A JSON array of the full chat history including the greeting. Each message is parsed as CBS. |
| `{{history::role}}` | none | The chat history as a plain-text array. Each line has the prefix `role: `. |
| `{{userhistory}}` | `usermessages`, `user_history` | A JSON array of only the messages of the user, each parsed as CBS |
| `{{charhistory}}` | `charmessages`, `char_history` | A JSON array of only the messages of the character, each parsed as CBS |
| `{{previouscharchat}}` | `lastcharmessage` | The nearest earlier message of the character. If there is none, the first message or greeting. |
| `{{previoususerchat}}` | `lastusermessage` | The nearest earlier message of the user. Outside a chat-message context, an empty string. |

For the many other accessors for chats, messages, and the system, see [[CBS-Functions]]. Examples are `{{chatindex}}`, `{{role}}`, `{{model}}`, `{{maxcontext}}`, and the time and date functions. For anything that displays an image, video, or audio, see [[CBS-Assets]].

## Variables

CBS has three kinds of variables. The app reads and writes all of them as plain strings.

### Chat variables: `{{getvar}}` / `{{setvar}}` / `{{addvar}}` / `{{setdefaultvar}}`

The app stores these variables for each chat. So they persist with that specific conversation across sessions. `{{getvar::name}}` returns `"null"` (the string) if nobody ever set the variable. The exception is a default value for that name that the character or a preset defines. Then the function returns the default. Chat variables do not re-render older messages automatically. So if you edit the value that a prompt reads from a variable, already generated text can stay the same until the next generation.

The writes (`{{setvar}}`, `{{addvar}}`, `{{setdefaultvar}}`) run only in chat message text, when the app expands the messages for a reply (before the prompt is built, and when a reply recovered in the background is applied), in the Studio preview, and wherever a plugin passes `runVar`. The expansion replaces the stored message text with its result. So a write runs once, and a `{{getvar}}` in a message body is frozen at that moment. In a description, the main prompt, another prompt field or a lorebook entry, the write does nothing and the tag stays in the text. While a message is only displayed, the tag is removed and nothing is written. `{{addvar}}` converts both sides with `Number(...)`. So if you add to a non-numeric variable, the result is `NaN`.

### Global chat variables: `{{getglobalvar}}` / used through the "set global var" effects of triggers

By default, all characters and chats share these variables. RisuAI also supports **overrides for each chat** of a global variable name. The app uses them when a chat has the **Local Toggles** option on. In that mode, a read or write of a "global" variable reads or writes a copy that belongs to that one chat. It does not use the shared value. Plain `{{getglobalvar::name}}` prefers the override of the chat if one exists. Otherwise it uses the shared value. If the variable was never set and has no default, `{{getglobalvar}}` returns the text `null`, like `{{getvar}}`. A toggle that is defined but was never set returns `0`, or empty text for a text toggle.

### Temp variables: `{{tempvar}}` / `{{settempvar}}`

These variables exist only during one CBS parsing run, and during the recursive calls that the run makes, for example through `{{call::}}`. The app never persists them. They are useful for intermediate values inside a `{{#func}}`. `{{return::value}}` ends the current parser run at once and yields `value` as the whole result of that run. The parser discards anything else that is queued in the same run.

### Shortcuts for variables in math expressions

These shortcuts work only inside `{{calc::...}}` and `{{? ...}}` expressions. They do not work in general CBS text. `$name` reads the chat variable `name` as a number. `@name` reads the global chat variable `name` as a number. The parser treats non-numeric values as `0`. For the full syntax of expressions, see [[CBS-Functions]].

## Legacy syntax

These forms still work, so older character cards keep working. New content must not use them:

| Legacy form | Use instead |
|---|---|
| `{#if <a>` on its own line, with a block that ends in `#}` | `{{#when a}}...{{/when}}`. See [[CBS-Blocks]] for the exact truthiness rule of this legacy form, which is different. |
| `{{#if condition}}...{{/if}}` | `{{#when condition}}...{{/when}}` |
| `{{#if_pure condition}}...{{/if_pure}}` | `{{#when::keep::condition}}...{{/when}}` |
| `{{#pure}}...{{/pure}}` | `{{#puredisplay}}...{{/puredisplay}}` |
| `<char>`, `<user>`, `<bot>` | `{{char}}`, `{{user}}`, `{{bot}}` |
| `{{dice::XdY}}` | `{{roll::XdY}}`. The behavior is identical. `roll` is the name that the authors actively maintain. It also has a deterministic sibling, `{{rollp}}`. |

Some of the pitfalls listed on these CBS pages were suggested by the community skill collection by 라샤라이트 (https://arca.live/b/characterai/191364821). Ideas only: every statement was checked against RisuTanium's source and no text was copied.
