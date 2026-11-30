---
name: ui-copy
description: Writing philosophy, checklist and review questions for user-facing strings: writing, rewording or reviewing en.ts and the other locales, alerts, confirm boxes, error messages, tooltips and onboarding text. Not for code comments.
---

Load this skill before you write, reword, translate or review any text a user reads in the app (MC-5574, MC-5575, MC-5576). This file is the single source of the maintainer's writing philosophy; [ui-copy](../../../docs/workflow/ui-copy.md) holds the scope and the process for copy PRs and links here. Code comments, commit messages and documentation are out of scope.

# UI string writing philosophy (maintainer draft, 2026-11-30)

## Writing philosophy
- Respect the user's intelligence.
- Assume familiarity with ordinary software conventions.
- Sound like an application, not an AI assistant.
- Communicate outcomes, not implementation details.
- Do not narrate internal safeguards.
- Do not preemptively reassure users about hypothetical concerns.
- Prefer established software terminology over invented plain-English explanations.
- Do not introduce artificial friendliness, marketing language or motivational filler.
- Use consistent American English.

## Risk proportionality

Routine actions require minimal copy.

Recoverable errors should state the problem and actionable remedy.

Destructive actions should clearly identify what will be lost.

Critical storage, security and data-integrity failures may require detailed explanations. Preserve distinctions between permanent loss, temporary unavailability, partial completion and unchanged data.

Do not give every interaction the tone of a critical failure.

## Technical requirements

Preserve localization keys, function signatures, interpolation variables, escape sequences, markup, pluralization logic and runtime behavior.

Inspect component usage before rewriting context-dependent strings.

Do not rewrite strings that are already effective.

Flag strings that are entirely redundant in their UI context rather than inventing replacement copy.

Do not introduce new warnings, caveats, disclaimers or help text unless essential to accurately communicate existing behavior.

The finished application should feel calm, confident, professional and human-designed.

## Checklist

1. Inspect the component usage of the key before judging a context-dependent string (label, hint, tooltip, empty state); what sits next to it decides whether it is redundant.
2. Keep the key, the function signature, every interpolation, escape sequence, markup, CBS token and plural logic exactly. A reworded string changes only its words.
3. Leave strings that are already effective alone. Short labels and conventional terms are effective.
4. Flag a string that is redundant in its UI context; do not invent a replacement. Do not add new warnings, caveats, disclaimers or help text unless the existing behavior needs them to be described accurately.
5. Use American English (color, canceled, favorite, behavior) and established software terms.
6. Match the risk: routine actions get minimal copy; a recoverable error states the problem and the action; a destructive action says what is lost. A critical storage, security or data-integrity string keeps its distinctions between permanent loss, temporary unavailability, partial completion and unchanged data, and is not shortened without the maintainer.
7. Locales: the translator writes the seven non-English locales from the English text. Korean wording is the maintainer's: propose changes in a list, never apply them, and keep the maintainer's existing edits.

## Review questions (Gate 2 on a copy PR)

A fresh reviewer checks every changed string against these, with the diff open next to the component:

1. Is each changed string covered by a rule above, or only a matter of taste? Name the rule.
2. Are keys, interpolations, escapes, markup and plural logic unchanged (diff the non-text parts)? Do the locales pass the locale parity test?
3. Is anything lost: a consequence, a count, a loss/unavailable/partial/unchanged distinction, a remedy?
4. Was the component read for each context-dependent string, and is the string still correct there?
5. Does any change add a new warning, caveat, disclaimer, help text or friendly phrase?
6. Is the spelling American and the terminology the established one, consistently across the touched area?
7. Which tests pin the old text, and were they updated in the same PR?
8. Is any string rendered through markdown, CBS or HTML, and does the new text still render as before?

## Maintainer rulings

Rulings made while the audit batches run. They add to the philosophy and checklist above and do not reword them.

- Sentence case (MC-5630): labels, headings and buttons you write or rewrite use sentence case. Do not mass-convert strings you are not otherwise changing; the batches that touch an area normalize it.
- Straight quotes (MC-5630): strings you write or rewrite use straight quotes, never curly quotes.
- Plural "(s)" hack (MC-5631): where the call site has the count, rewrite the string as a proper plural branch. Where it does not, list the string in the PR body and leave it.
- Brand voice (MC-5633): the Home and welcome greeting strings keep a friendly voice. Everywhere else the no-friendliness rule applies.
- Dead keys (MC-5632): copy passes skip keys with no call site. Removing them is ticket #1048.
