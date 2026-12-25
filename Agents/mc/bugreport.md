Block MC-16520..16529. Raised in #2942 (the settings report for bug reports keeps Utility conversations and assistant memory). Asked through AskUserQuestion on 2026-12-25.

### MC-16520 — The settings report is an allow-list with checked values (#2942)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Allow-list, values checked", recommended). Date: 2026-12-25. Sweep ref: none. Related: MC-16521, MC-16522.
- Decided: "Export settings for bug report" writes only listed fields, and only switches, numbers and choices from a known list keep their value. Text a person could type shows only as filled or empty. A new database field stays out until someone classifies it, and the type check and a test fail until then.
- Rejected: an allow-list that keeps the text of listed fields; adding the missing names to the removal list.
- Scope: the downloaded file and the clipboard copy, which hold the same text.

### MC-16521 — The settings report shows built-in model names only (#2942)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Built-in names only", recommended). Date: 2026-12-25. Sweep ref: none. Related: MC-16520.
- Decided: a model from the app's own list is shown by its id. A typed name, a plugin's model and a pick from a provider's online list show as "(custom)".
- Rejected: showing typed and online names; showing no model names.
- Scope: the settings report.

### MC-16522 — The settings report counts the entries of lists (#2942)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Yes, counts only", recommended). Date: 2026-12-25. Sweep ref: none. Related: MC-16520.
- Decided: the report states how many items the main lists hold (characters, modules, plugins, Utility conversations and similar), without names or content.
- Rejected: no counts.
- Scope: the settings report.
