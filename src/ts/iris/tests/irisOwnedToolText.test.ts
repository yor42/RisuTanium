/**
 * The model-facing text of the owned propose tools: every advertised tool tells the model that nothing changes until Apply, the
 * list tools carry the shared list rules, and a name argument states its real limit. A template literal that lost its
 * interpolation fails here.
 */
import { describe, expect, test } from 'vitest'
import { IRIS_PERSONA_NAME_MAX } from '../irisOwnedKind'
import {
    MODULE_LORE_TOOL, MODULE_REGEX_TOOL, MODULE_TOOL, PERSONA_TOOL, PRESET_REGEX_TOOL, PRESET_TEMPLATE_TOOL, PRESET_TOOL, SETTINGS_TOOL,
    ownedStudioToolDefs,
} from '../irisOwnedTools'

const APPLY_TEXT = 'Nothing changes until the user taps Apply on the suggestion card; you then see the outcome as a [Note] line.'
const LIST_TEXT = 'A suggestion holds one list and at most 10 changes'
const ALL = [SETTINGS_TOOL, PERSONA_TOOL, MODULE_TOOL, MODULE_LORE_TOOL, MODULE_REGEX_TOOL, PRESET_TOOL, PRESET_REGEX_TOOL, PRESET_TEMPLATE_TOOL]

function everyText(value: unknown): string[] {
    if (typeof value === 'string') {
        return [value]
    }
    if (Array.isArray(value)) {
        return value.flatMap(everyText)
    }
    if (typeof value === 'object' && value !== null) {
        return Object.values(value).flatMap(everyText)
    }
    return []
}

describe('owned tool descriptions', () => {
    test('every advertised tool holds the apply text and no unexpanded or empty interpolation', () => {
        for (const tool of ALL) {
            expect(tool.description, tool.name).toContain(APPLY_TEXT)
            for (const text of everyText(tool)) {
                expect(text, tool.name).not.toContain('${')
                expect(text, tool.name).not.toMatch(/at most +characters/)
                expect(text, tool.name).not.toContain('undefined')
            }
        }
    })

    test('the module and preset list tools hold the shared list rules', () => {
        for (const tool of [MODULE_LORE_TOOL, MODULE_REGEX_TOOL, PRESET_REGEX_TOOL]) {
            expect(tool.description, tool.name).toContain(LIST_TEXT)
        }
    })

    test('the module and preset name arguments state the real name limit', () => {
        for (const tool of [PERSONA_TOOL, MODULE_TOOL, PRESET_TOOL]) {
            const name = (tool.inputSchema.properties as Record<string, { description: string }>).name
            expect(name.description, tool.name).toContain(`at most ${IRIS_PERSONA_NAME_MAX} characters`)
        }
    })

    test('the fresh copies carry the same text', () => {
        expect(ownedStudioToolDefs().map((tool) => tool.description)).toEqual([MODULE_TOOL, MODULE_LORE_TOOL, MODULE_REGEX_TOOL, PRESET_TOOL, PRESET_REGEX_TOOL, PRESET_TEMPLATE_TOOL].map((tool) => tool.description))
    })
})
