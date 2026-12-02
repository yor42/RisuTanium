import { describe, expect, test } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import { templateCheck, templateWarnings, type TemplateWarning } from './templateCheck'

// CG: `templateCheck(db)` keeps classic's English strings byte for byte; the codes are the contract Studio maps to its own keys.
const CLASSIC = {
    noMain: 'No main prompt entry found',
    multipleMain: 'Multiple main prompt entries found, this can result in unexpected behavior',
    noGlobalNote: 'No global notes entry found',
    multipleGlobalNote: 'Multiple global notes entries found, this can result in unexpected behavior',
    noDescription: 'No description entry found',
    noLorebook: 'No lorebook entry found',
    noChatEnd: 'No chat entry found with range end set to "Until chat end"',
} as const

const main = { type: 'plain', type2: 'main', text: '', role: 'system' }
const note = { type: 'jailbreak', type2: 'globalNote', text: '', role: 'system' }
const description = { type: 'description' }
const lorebook = { type: 'lorebook' }
const toEnd = { type: 'chat', rangeStart: 0, rangeEnd: 'end' }
const complete = [main, note, description, lorebook, toEnd]

function classic(template: unknown[] | null | undefined): string[] {
    return templateCheck({ promptTemplate: template } as unknown as Database)
}

function codes(template: unknown[]): string[] {
    return templateWarnings(template).map((warning) => warning.code)
}

describe('templateWarnings and templateCheck', () => {
    test('an empty template yields exactly the five missing codes, in classic order', () => {
        expect(codes([])).toEqual(['noMain', 'noGlobalNote', 'noDescription', 'noLorebook', 'noChatEnd'])
        expect(classic([])).toEqual([CLASSIC.noMain, CLASSIC.noGlobalNote, CLASSIC.noDescription, CLASSIC.noLorebook, CLASSIC.noChatEnd])
    })

    test('a well-formed template has no warnings', () => {
        expect(templateWarnings(complete)).toEqual([])
        expect(classic(complete)).toEqual([])
    })

    test('no template at all returns no warnings from the classic wrapper', () => {
        expect(classic(null)).toEqual([])
        expect(classic(undefined)).toEqual([])
    })

    const single: { label: string, template: unknown[], code: TemplateWarning['code'], text: string }[] = [
        { label: 'no main', template: complete.filter((item) => item !== main), code: 'noMain', text: CLASSIC.noMain },
        { label: 'multiple main', template: [...complete, { ...main }], code: 'multipleMain', text: CLASSIC.multipleMain },
        { label: 'no global note', template: complete.filter((item) => item !== note), code: 'noGlobalNote', text: CLASSIC.noGlobalNote },
        { label: 'multiple global notes', template: [...complete, { ...note }], code: 'multipleGlobalNote', text: CLASSIC.multipleGlobalNote },
        { label: 'no description', template: complete.filter((item) => item !== description), code: 'noDescription', text: CLASSIC.noDescription },
        { label: 'no lorebook', template: complete.filter((item) => item !== lorebook), code: 'noLorebook', text: CLASSIC.noLorebook },
        { label: 'no chat reaching the end', template: complete.filter((item) => item !== toEnd), code: 'noChatEnd', text: CLASSIC.noChatEnd },
    ]
    for (const entry of single) {
        test(`${entry.label}: one code, classic's exact string`, () => {
            expect(codes(entry.template)).toEqual([entry.code])
            expect(classic(entry.template)).toEqual([entry.text])
        })
    }

    test('unconnected chat ranges carry their list and classic joins it as before', () => {
        const template = [...complete, { type: 'chat', rangeStart: 5, rangeEnd: 10 }, { type: 'chat', rangeStart: 20, rangeEnd: 30 }]
        expect(templateWarnings(template)).toEqual([{ code: 'unconnected', ranges: [5, 20, 10, 30] }])
        expect(classic(template)).toEqual(['Chat are not connected: [5, 20, 10, 30]'])
    })

    test('chat ranges that meet connect, and the -1000 default range is ignored', () => {
        const template = [...complete, { type: 'chat', rangeStart: 5, rangeEnd: 10 }, { type: 'chat', rangeStart: 10, rangeEnd: 5 }, { type: 'chat', rangeStart: -1000, rangeEnd: 'end' }]
        expect(templateWarnings(template)).toEqual([])
    })

    test('entries that are not objects are skipped', () => {
        const template = [null, true, 3, 'text', ...complete, undefined]
        expect(templateWarnings(template)).toEqual([])
        expect(codes([null, 7])).toEqual(['noMain', 'noGlobalNote', 'noDescription', 'noLorebook', 'noChatEnd'])
    })
})
