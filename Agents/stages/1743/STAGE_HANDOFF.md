# #1743 stage handoff: cold start G1, lazy renderer stack (docs-only PR, Refs #1743)

Date 2026-12-11. Base origin/main c599d946b, branch `claude/1743`. No application code changed.

## Result: not built

- The Gate 1 plan ([PLAN-r1.md](PLAN-r1.md), designer, written against 7e0535e23) found the change buildable: katex, markdown-it (with linkify-it) and postcss-selector-parser behind one dynamically imported chunk, a sync accessor, `ParseMarkdown` waiting at its top, and a guarantee or fallback for each sync entry point. The maintainer answered its four open questions (MC-10410 to MC-10413).
- Before Gate 1 finished, #1745 ([Findings-2026-12-11-1745-entry-trace.md](../../Findings-2026-12-11-1745-entry-trace.md), Note 9 device trace) refuted the premise G1 rested on. The eager graph's parse runs on worker threads (main thread only 11-25 ms of finalisation), and the 300-330 ms entry task is top-level JS plus lazy parse and compile at first call. Cutting bytes, which is what G1 does, costs worker CPU and fetch time, not the main-thread task.
- What G1 would still remove from the task is the top-level evaluation of the moved modules. #1732's desktop profile puts that at roughly 15 ms at 4x throttle (linkify-it 8.8, katex 6.2; Findings-2026-12-11-1732-entry-eval.md), about 2% of the desktop 4x entry task (about 0.7 s in the same findings); set against the Note 9's 300-330 ms it would be about 5%, but that mixes a desktop figure with a device task, so read it as an upper estimate (INFERENCE, not measured on the device). Either way it is below the soft bar and does not pay for an async contract on the message render path, which needs new failure behaviour, a retry window, preloads and changes in about 14 test files. Lane A, in its message to this session after #1745 merged, directed a docs-only PR if the re-sized payoff did not justify that churn.
- The Gate 1 review was stopped before a verdict, so the plan is unreviewed.

## Leftover: a cheaper lever, not filed

- Each `markdownit()` call builds a `LinkifyIt` (markdown-it dist `index.cjs.js`: `this.linkify = new linkify_it.default()`), and its constructor compiles its regular expressions at once (linkify-it 5.0.2 `index.mjs`, `compile(this)` in the constructor). `parser.svelte.ts` creates three instances at module scope (`md`, `mdHighlight`, `mdLiteral`), so most of linkify-it's 8.8 ms is probably that compile, three times over, at entry (INFERENCE, not measured).
- Building the three instances on first use, synchronously (a memoised getter), would move that work off the entry task with no async contract and no change to render output. This is Tier 1 sized; katex's module body would stay. Whether it is worth a ticket is lane A's and the maintainer's call.

## If G1 is ever revived

Start from PLAN-r1.md and the rulings MC-10410 to MC-10413, re-size against #1745, and run Gate 1 afresh (opus-reviewer, security-boundary contract: DOMPurify on every output; nothing emitted while loading or on failure).

## Tests and device

None run (documentation only). No device rows owed.
