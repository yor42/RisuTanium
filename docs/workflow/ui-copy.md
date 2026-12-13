# UI copy: scope and process

The writing philosophy, the checklist and the Gate 2 review questions for user-facing strings live in the [ui-copy skill](../../.claude/skills/ui-copy/SKILL.md) (MC-5574, MC-5575, MC-5576, MC-5602); this page does not repeat them. It defines what counts as UI copy and how a copy PR runs. The baseline sizing and the proposed batches are in [the audit](../../Agents/Findings-2026-11-30-ui-copy-audit.md).

For work continuing the multilingual pass, start with the [2026-12-13 handoff](ui-copy-handoff.md) and its [per-key coverage](ui-copy-coverage.md). Recheck the current tree before relying on the snapshot.

## Scope

- In scope: every string a user reads, in `src/lang/en.ts` and the seven non-English locales: labels, hints, empty states, toasts, alerts, confirm boxes, errors, tooltips, aria labels, onboarding and Help text, and plugin consent and risk prompts (MC-5600). Critical storage, backup, restore and security strings are in the same batches (MC-5601); the philosophy's risk proportionality governs them, so they may stay detailed.
- Out of scope: code comments, commit messages, documentation, log and console output, language names, and strings that carry no wording (symbols, units, format tokens).
- Keys are never renamed, removed or added by a copy pass. A string with no call site is reported, not deleted.

## Korean ownership

The maintainer clarified on 2026-12-13 that they may also correct mistranslations. The translator edits `ko.ts` under the same scope as the other six translations (MC-058). No Korean-only permission, proposal list or review step is required. Preserve existing maintainer edits and flag conflicts. A review-only request still applies to every language.

This clarification supersedes the Korean-only restriction recorded in MC-5574 and repeated in the November audit. The rest of the writing guidance still applies.

## Batches

- One copy PR per audit batch, one session, one worktree, one `claude/<ticket>` branch (see [gates](gates.md)). A batch is a key set with its own tests, so two batches never edit the same key.
- Order: mechanical fixes first (typos, spelling, punctuation), then batches by area in the order the maintainer picks. Each batch ticket names its keys.
- A string flagged as redundant in its context is listed in the PR body for the maintainer; it is not rewritten or removed in a copy PR.

## A multilingual pass

1. Record the base revision and existing edits. Check the English table, locale registration in `src/lang/index.ts`, language selectors and `src/ts/intlTag.ts`. Inspect the raw locale tables before English fallback. Keep `cn` (zh-Hans) and `zh-Hant` separate.
2. Group by task. Trace labels, help, confirmations, result messages, accessible names and history together. Follow dynamic lookups, reason maps, shared dialogs and hardcoded equivalents. Record the relevant component and handler for each judgment. Raise a misleading source string separately from translation errors.
3. Give translators non-overlapping locale and key assignments, the same current English source, UI evidence and the applicable MCs. Follow [ownership](ownership.md). With one checkout, parallel proposals can go to separate reports and one writer integrates each block in sequence. Compare the expected old value before applying each change. Reconcile stale proposals and check cross-references after integration.
4. Count each locale and key once, including each array element and each message function once. Track reviewed and retained, proposed, unresolved and unreviewed separately. Record actual edits independently. An English match or repeated phrase is a search lead. A structural pass alone cannot establish natural wording. Record the exact remaining keys or how to derive them.
5. Run `pnpm exec vitest run src/lang`, affected caller tests and `pnpm check`. Compare the actual diff for keys, parameter lists, placeholders including multiplicity, CBS, markup and original line endings. Exercise changed functions with valid zero, singular, plural, long and mixed inputs where applicable. Parity compares static token sets and function arity. It cannot verify every output branch, rendered layout or translation.

## A copy PR

1. The coder reads the component usage of each key, applies the skill's checklist, and changes only wording in `en.ts`. No new key, warning, caveat or help text.
2. Tests that assert the old text are updated in the same PR. Find them by grepping the old literal in `*.test.*`; a test that goes through `language.<key>` needs no change.
3. The translator updates the seven locales from the new English text and passes `localeParity.test.ts` (MC-058). Include Korean as described under [Korean ownership](#korean-ownership).
4. A fresh independent reviewer (native Sonnet by default, Opus when the batch changes strings that state a data-loss, partial-completion or unavailability distinction) answers the skill's review questions for every changed string, with the diff and the component open. A lost distinction, consequence or remedy is a blocking finding.
5. A device look is required only when a string sits on a boot, recovery or other screen that is hard to reach, or when a longer or shorter string can change a layout. The batch lists it.
6. Markup stays intact: strings rendered through Markdown (alerts, Help), CBS or HTML keep their tokens and escapes exactly.
