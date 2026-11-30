# UI copy: scope and process

The writing philosophy, the checklist and the Gate 2 review questions for user-facing strings live in the [ui-copy skill](../../.claude/skills/ui-copy/SKILL.md) (MC-5574, MC-5575, MC-5576, MC-5602); this page does not repeat them. It defines what counts as UI copy and how a copy PR runs. The baseline sizing and the proposed batches are in [the audit](../../Agents/Findings-2026-11-30-ui-copy-audit.md).

## Scope

- In scope: every string a user reads, in `src/lang/en.ts` and the seven non-English locales: labels, hints, empty states, toasts, alerts, confirm boxes, errors, tooltips, aria labels, onboarding and Help text, and plugin consent and risk prompts (MC-5600). Critical storage, backup, restore and security strings are in the same batches (MC-5601); the philosophy's risk proportionality governs them, so they may stay detailed.
- Out of scope: code comments, commit messages, documentation, log and console output, language names, and strings that carry no wording (symbols, units, format tokens).
- Keys are never renamed, removed or added by a copy pass. A string with no call site is reported, not deleted.

## Batches

- One copy PR per audit batch, one session, one worktree, one `claude/<ticket>` branch (see [gates](gates.md)). A batch is a key set with its own tests, so two batches never edit the same key.
- Order: mechanical fixes first (typos, spelling, punctuation), then batches by area in the order the maintainer picks. Each batch ticket names its keys.
- A string flagged as redundant in its context is listed in the PR body for the maintainer; it is not rewritten or removed in a copy PR.

## A copy PR

1. The coder reads the component usage of each key, applies the skill's checklist, and changes only wording in `en.ts`. No new key, warning, caveat or help text.
2. Tests that assert the old text are updated in the same PR. Find them by grepping the old literal in `*.test.*`; a test that goes through `language.<key>` needs no change.
3. The translator updates the seven locales from the new English text and passes `localeParity.test.ts` (MC-058). Korean wording is the maintainer's: the PR lists proposed `ko` changes and never applies them; the maintainer's existing `ko` and `en` edits stay.
4. A fresh independent reviewer (native Sonnet by default, Opus when the batch changes strings that state a data-loss, partial-completion or unavailability distinction) answers the skill's review questions for every changed string, with the diff and the component open. A lost distinction, consequence or remedy is a blocking finding.
5. A device look is required only when a string sits on a boot, recovery or other screen that is hard to reach, or when a longer or shorter string can change a layout. The batch lists it.
6. Markup stays intact: strings rendered through Markdown (alerts, Help), CBS or HTML keep their tokens and escapes exactly.
