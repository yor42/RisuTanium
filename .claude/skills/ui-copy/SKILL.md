---
name: ui-copy
description: Write, translate and review user-facing UI copy across src/lang, including errors, confirmations, tooltips, accessibility labels and onboarding. Excludes code comments.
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

## Write the message for the decision

Read the control, the handler and the code that chooses the message. For a shared key, check each reason mapped to it, including cancellation, stale selections, partial results and catch blocks. Read the final screen in order with its title, buttons, preceding success count and any appended text.

- Start with the result the person needs. Give a cause only if the app knows it. Offer the specific next action when one exists. Leave out the sequence of internal checks and guesses about what the person was doing.
- Ask what a sentence such as "Nothing was changed" adds. For a refused delete, "Can't delete messages right now" can be enough. After a confirmed deletion was interrupted, say whether messages were deleted. If the person chose to keep an existing skill, report that choice as a success.
- Scope the outcome to the affected object. A restore can leave the database unchanged while replacing some images. A failure to verify a write leaves its result uncertain. Preserve explicit maintainer requirements and documented behavior, including the rollback and card-update notices (MC-6968, MC-7355). Never delete reassurance by search and replace.
- When one key covers several causes, use their common outcome. A preset restore can fail while reading a restore point or saving a new one. "Couldn't restore the preset from this restore point" covers both. If the remedies, consequences or affected objects differ, flag the branches for separate handling before translating.
- Read each locale as a standalone screen. Use the local word for the actual object (in Vietnamese, use `mô hình` for an AI model and `người mẫu` for a fashion model). Match the surrounding register. Check the same term in labels, help, errors, history and accessible names. When fragments force English word order, flag the composition at the caller.

## Technical requirements

Preserve localization keys, function signatures, interpolation variables, escape sequences, markup, pluralization logic and runtime behavior.

Inspect component usage before rewriting context-dependent strings.

Do not rewrite strings that are already effective.

Flag strings that are entirely redundant in their UI context rather than inventing replacement copy.

Do not introduce new warnings, caveats, disclaimers or help text unless essential to accurately communicate existing behavior.

The finished application should feel calm, confident, professional and human-designed.

## Checklist

1. Inspect the component usage of the key before judging a context-dependent string (label, hint, tooltip, empty state); what sits next to it decides whether it is redundant.
2. For wording-only changes, keep the key, the function signature, every interpolation, escape sequence, markup, CBS token and plural logic exactly. For the MC-5631 plural exception below, test the affected count forms in each locale.
3. Leave strings that are already effective alone. Short labels and conventional terms are effective.
4. Flag a string that is redundant in its UI context; do not invent a replacement. Do not add new warnings, caveats, disclaimers or help text unless the existing behavior needs them to be described accurately.
5. Use American English (color, canceled, favorite, behavior) and established software terms.
6. Match the risk: routine actions get minimal copy; a recoverable error states the problem and the action; a destructive action says what is lost. A critical storage, security or data-integrity string keeps its distinctions between permanent loss, temporary unavailability, partial completion and unchanged data, and is not shortened without the maintainer.
7. Compare all seven translations directly with English. The translator edits Korean on the same terms as the other locales (MC-058). The maintainer may also review and correct translations. Preserve their edits. No separate Korean approval or proposal list is required.

## Review questions (Gate 2 on a copy PR)

A fresh reviewer checks every changed string against these, with the diff open next to the component:

1. Is each changed string covered by a rule above, or only a matter of taste? Name the rule.
2. Are keys, interpolations, escapes and markup unchanged? Does any change to plural logic follow MC-5631 and have tests? Do the locales pass the locale parity test?
3. Is anything lost: a consequence, a count, a loss/unavailable/partial/unchanged distinction, a remedy?
4. Was the component read for each context-dependent string, and is the string still correct there?
5. Does any change add a new warning, caveat, disclaimer, help text or friendly phrase?
6. Is the spelling American and the terminology the established one, consistently across the touched area?
7. Which tests pin the old text, and were they updated in the same PR?
8. Is any string rendered through markdown, CBS or HTML, and does the new text still render as before?
9. Which other actions or failure paths use this key? Does the message remain true for one item, a batch, and a result the app could not verify?
10. Does the full message agree with adjacent text and the action available now? Can the reader distinguish a refused action, a successful choice and a partial result?

## Maintainer rulings

Rulings made while the audit batches run. They add to the philosophy and checklist above and do not reword them.

- Sentence case (MC-5630): labels, headings and buttons you write or rewrite use sentence case. Do not mass-convert strings you are not otherwise changing; the batches that touch an area normalize it.
- Straight quotes (MC-5630): strings you write or rewrite use straight quotes, never curly quotes.
- Plural "(s)" hack (MC-5631): where the call site has the count, rewrite the string as a proper plural branch. Where it does not, list the string in the PR body and leave it.
- Brand voice (MC-5633): the Home and welcome greeting strings keep a friendly voice. Everywhere else the no-friendliness rule applies.
- Dead keys (MC-5632): copy passes skip keys with no call site. Removing them is ticket #1048.
