// The state attributes a theme pack may select: the closed list of {part, attribute} pairs that is a stable pack surface (#654 V-4).
// Every other `data-*` attribute the validator accepts in a selector is internal and may change or disappear.
//
// STATE_ATTRIBUTES is checked against the markup by stateAttributes.test.ts, which recomputes it from the Svelte AST of
// src/lib: a site added, moved or removed fails there until this list and the table in docs/design/THEMING.md agree. The constant
// has no runtime consumer. PACK_SELECTOR_ATTRIBUTES is different: structure.ts reads it to refuse any other `data-*` name in a
// pack selector (MC-5390), and THEMING.md lists exactly its names.
//
// Value rule for every listed attribute: absent while the state does not hold, "true" while it holds; never empty, never "false".
//  - data-current marks the one item the user is in (the open chat, the selected settings page, the current drawer destination,
//    the preview row the sheet is on).
//  - data-selected marks the chosen item inside a control (the active task tab, the active Display segment, the selected Studio tree row).
// data-on and data-open are reserved names: they are not listed and carry no committed value shape.

/**
 * The only `data-*` attribute names a pack selector may name (MC-5390), in the order the decision lists them. data-part-critical
 * and data-own-scheme are not listed: the engine refuses them with their own reasons. data-fail and data-future are reserved:
 * the app does not emit them yet, and a pack may already name them.
 */
export const PACK_SELECTOR_ATTRIBUTES = ['data-part', 'data-role', 'data-input', 'data-layout', 'data-current', 'data-selected', 'data-run', 'data-meta', 'data-hidden', 'data-bookmarked', 'data-fail', 'data-future', 'data-undone'] as const

/** The two names, booleans only. */
export const STATE_ATTRIBUTE_NAMES = ['data-current', 'data-selected'] as const

export type StateAttributeName = (typeof STATE_ATTRIBUTE_NAMES)[number]

export interface StateAttributeSite {
    readonly part: string
    readonly attribute: StateAttributeName
}

/** The closed list, in the order of the surfaces: chat, settings, home, studio. */
export const STATE_ATTRIBUTES: readonly StateAttributeSite[] = [
    { part: 'chat-row', attribute: 'data-current' },
    { part: 'settings-index-entry', attribute: 'data-current' },
    { part: 'home-drawer-item', attribute: 'data-current' },
    { part: 'home-task-tab', attribute: 'data-selected' },
    { part: 'studio-segment', attribute: 'data-selected' },
    { part: 'studio-row', attribute: 'data-selected' },
    { part: 'studio-tg-preview-row', attribute: 'data-current' },
]
