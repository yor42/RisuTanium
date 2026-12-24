# undoenv (#2879) decisions

Block MC-16200..16209, assigned by lane A. Lane A folds these into Maintainer-Context.

### MC-16200 — The operator of a Node server can set all three Undo limits: changes, bytes and days, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2879. Offered "All three (Recommended)", "Changes and bytes only" and "Changes and bytes; days later", the maintainer chose the first: each limit of MC-16150 gets its own environment variable. This builds the part MC-16152 deferred. The limits of desktop and Android builds stay as they are.

### MC-16201 — Accepted ranges: 1 to 500 changes, at least 5 MiB, 1 to 3650 days, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2879. Offered "1-500, 5 MiB+, 1-3650 days (Recommended)", "1-1000, 5 MiB+, 1-3650 days" and "Any positive whole number", the maintainer chose the first. Bytes have no upper limit. Reasons given in the question: the list of all changes is rewritten on every file change (about 30 MB at 500 changes and 100 full assistants, an estimate), and one Undo copy can be up to 5 MiB.

### MC-16202 — An invalid Undo limit falls back to its default, and the server log names the variable at start, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2879. Offered "Use default, log it (Recommended)", "Remove nothing until fixed" and "Server refuses to start", the maintainer chose the first, for a typo, a zero and a number outside the range alike. The question stated the consequence: when a raised limit is mistyped, copies beyond the default are removed.

### MC-16203 — A lowered Undo limit removes the oldest copies of every assistant at the next page load or file change, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2879. Offered "Remove the oldest (Recommended)", "Only when that assistant writes" and "Keep existing copies", the maintainer chose the first: the limits keep working as they do today, disk space is freed, and the readme warns that this cannot be reversed. Workspace files are never touched.

### MC-16204 — The Node assistant's approval note says a change can be undone "while its Undo copy is kept", 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2879. Offered "Include in this PR (Recommended)", "Not in this ticket, build later" and "Never / not wanted", the maintainer chose the first: `toolApprovalAssistantChangesNote` promised that each change of a reply can be undone, which an Undo limit below the per-reply change limit makes false. English and 7 locales. The desktop and Android notes were not asked and stay.

### MC-16205 — "Undo this reply" does not yet say when older changes of the reply are gone: not in this ticket, build later, 2026-12-24
Kind: scope cut
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2879. Offered "Include in this PR", "Not in this ticket, build later (Recommended)" and "Never / not wanted", the maintainer chose the second. Deferred part: a notice in the app that part of a reply was not undone because its Undo copies were removed. Until then the server readme names the effect. Follow-up: #2888.

### MC-16206 — A page or schedule runner left open across a raised Undo limit may still remove copies by the old limit, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2879. Offered "Accept, warn in readme (Recommended)" and "Ask server before each removal", the maintainer chose the first, in line with MC-16153: a page reads the limits once when it loads. The readme and the release note say to close open tabs and stop a separately started runner before raising a limit.

### MC-16207 — The Node server logs the Undo limits in use at every start, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2879. Offered "Yes, one line at start (Recommended)", "Only when a variable is set" and "No, invalid values only", the maintainer chose the first: a misspelled variable name, or one Docker does not pass on, gives no invalid-value line, so the operator can confirm the limits before opening a page. This is in addition to MC-16202's line.
