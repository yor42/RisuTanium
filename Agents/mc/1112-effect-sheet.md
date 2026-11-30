# MC block 6150-6159 (#1112 and #1113 ticket session, 2026-12-01)

No maintainer question was needed: the maintainer ruled 2026-12-01 to fix both before SC-8. Entries below are session decisions inside that scope.

## MC-6150 (2026-12-01, session; help placement)
SCRIPTS_SPEC.md is silent on where an effect field's help sits, and `EffectField.help` says only "beside the label". The ticket says "under the field with aria-describedby", so the help is a plain paragraph under the controls (no popup: classic's Help button opens an alert layer, which would stack over the inert modal sheet; StudioCharacterHtmlForm already shows its help inline). The text is `language.help[field.help]`; no new key. A field with help becomes a `role="group"` named by its label and described by the paragraph, because one group covers an operand's select and text control and the long-text textarea, which takes no description of its own and is outside this ticket's files. No new `data-part` names.

## MC-6151 (2026-12-01, session; keyboard reveal)
The sheet scrolls its own panel (never the page) when a field inside it takes focus or the viewport changes while a field has focus, and only while the window is at least `SOFT_KEYBOARD_MIN_INSET` taller than the visual viewport. The field comes fully into the visible part of the panel; the Cancel/Save row comes along while the field's top stays visible. The viewport read is the `viewport` prop (`SheetViewportPort`, default over `visualViewport`), so jsdom tests drive it. The sheet's max height is unchanged.
