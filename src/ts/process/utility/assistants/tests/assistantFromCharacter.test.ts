/**
 * The pure mapping from a character to the data an assistant snapshot is made from (`mapCharacterToAssistant`,
 * `normalizeStateName`, `composePersona`). Characters come from `createBlankChar()` with fields filled as an import fills
 * them. All of this is new API, so every test here is a guard: there is no pre-change base to fail on, and the evidence that
 * each one can fail is the scratch mutant named in the plan.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../../../translator/translator', () => ({}))
vi.mock('../../../../parser/parser.svelte', () => ({ risuChatParser: vi.fn() }))
vi.mock('../../../modules', () => ({ moduleUpdate: vi.fn() }))

import { risuChatParser } from '../../../../parser/parser.svelte'
import { createBlankChar } from '../../../../characters'
import type { character } from '../../../../storage/database.svelte'
import { isAssistantStateName } from '../assistantModel'
import { composePersona, mapCharacterToAssistant, normalizeStateName, type CharacterSource, type PersonaPart } from '../assistantFromCharacter'

const KEY = (letter: string, ext = 'png') => `assets/${letter.repeat(64)}.${ext}`

function deepFreeze<T>(value: T): T {
    if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
        Object.freeze(value)
        for (const child of Object.values(value)) {
            deepFreeze(child)
        }
    }
    return value
}

function blank(fields: Partial<character> = {}): character {
    return Object.assign(createBlankChar(), fields)
}

describe('T1: the persona parts', () => {
    test('maps the trimmed name and lists five persona parts in fixed order, description and personality on, the rest off', () => {
        const mapping = mapCharacterToAssistant(blank({
            name: '  Mira  ',
            desc: 'D',
            personality: 'P',
            scenario: 'S',
            systemPrompt: 'Y',
            creatorNotes: 'N',
        }))
        expect(mapping.name).toBe('Mira')
        expect(mapping.persona).toEqual([
            { part: 'description', text: 'D', on: true },
            { part: 'personality', text: 'P', on: true },
            { part: 'scenario', text: 'S', on: false },
            { part: 'systemPrompt', text: 'Y', on: false },
            { part: 'creatorNotes', text: 'N', on: false },
        ])
    })

    test('a field that is not a string reads as empty text and a missing name as an empty name', () => {
        const source: CharacterSource = { name: 5, desc: null, personality: { a: 1 }, scenario: ['x'], systemPrompt: undefined }
        const mapping = mapCharacterToAssistant(source)
        expect(mapping.name).toBe('')
        expect(mapping.persona.map((part) => part.text)).toEqual(['', '', '', '', ''])
        expect(mapping.persona.map((part) => part.part)).toEqual(['description', 'personality', 'scenario', 'systemPrompt', 'creatorNotes'])
    })

    test('an empty source gives five empty parts and no images', () => {
        const mapping = mapCharacterToAssistant({})
        expect(mapping.portrait).toBeNull()
        expect(mapping.states).toEqual([])
        expect(mapping.persona).toHaveLength(5)
    })
})

describe('composePersona', () => {
    const parts = (over: Partial<Record<PersonaPart['part'], { text: string, on: boolean }>> = {}): PersonaPart[] => [
        { part: 'description', text: 'D', on: true, ...over.description },
        { part: 'personality', text: 'P', on: true, ...over.personality },
        { part: 'scenario', text: 'S', on: false, ...over.scenario },
        { part: 'systemPrompt', text: 'Y', on: false, ...over.systemPrompt },
        { part: 'creatorNotes', text: 'N', on: false, ...over.creatorNotes },
    ]

    test('joins the enabled non-blank parts with a blank line, in the fixed order, whatever order the list is in', () => {
        expect(composePersona(parts())).toBe('D\n\nP')
        expect(composePersona(parts({ scenario: { text: 'S', on: true }, creatorNotes: { text: 'N', on: true } }))).toBe('D\n\nP\n\nS\n\nN')
        expect(composePersona([...parts({ scenario: { text: 'S', on: true } })].reverse())).toBe('D\n\nP\n\nS')
    })

    test('a blank part is skipped and an enabled part keeps its text verbatim, whitespace included', () => {
        expect(composePersona(parts({ description: { text: '  \n ', on: true } }))).toBe('P')
        expect(composePersona(parts({ description: { text: '  keep  ', on: true } }))).toBe('  keep  \n\nP')
        expect(composePersona(parts({ description: { text: 'D', on: false }, personality: { text: 'P', on: false } }))).toBe('')
    })
})

describe('T2: literal text', () => {
    const MACROS = '{{char}} says {{random::a::b}} {{#if {{user}}}}x{{/if}} <script>alert(1)</script> {{getvar::v}}'

    test('macro and script text is copied literally into the mapping and nothing evaluates it', () => {
        const parser = vi.mocked(risuChatParser)
        parser.mockClear()
        const mapping = mapCharacterToAssistant(blank({ desc: MACROS, personality: '{{#if}}\n<b>{{user}}</b>' }))
        expect(mapping.persona[0].text).toBe(MACROS)
        expect(mapping.persona[1].text).toBe('{{#if}}\n<b>{{user}}</b>')
        expect(composePersona(mapping.persona)).toBe(`${MACROS}\n\n{{#if}}\n<b>{{user}}</b>`)
        expect(parser).not.toHaveBeenCalled()
    })
})

describe('T3: excluded fields', () => {
    test('no excluded field reaches the mapping, and the off parts keep their own slots', () => {
        const excluded = [
            'firstMessage', 'exampleMessage', 'globalLore', 'customscript', 'triggerscript', 'virtualscript',
            'postHistoryInstructions', 'notes', 'chats', 'bias', 'sdData', 'ttsSpeech', 'backgroundHTML', 'chaId', 'creator', 'tags',
        ]
        const source: Record<string, unknown> = {
            ...blank({ name: 'N', desc: 'plain desc', personality: 'plain personality' }),
            alternateGreetings: ['CANARY-alternateGreetings'],
            voicevoxConfig: { speaker: 'CANARY-voicevoxConfig' },
            gptSoVitsConfig: { url: 'CANARY-gptSoVitsConfig.url' },
        }
        for (const field of excluded) {
            source[field] = `CANARY-${field}`
        }
        const mapping = mapCharacterToAssistant(source as CharacterSource)
        const text = JSON.stringify(mapping)
        expect(text).not.toContain('CANARY')
        expect(text).toContain('plain desc')
        expect(composePersona(mapping.persona)).toBe('plain desc\n\nplain personality')
    })

    test('each excluded field alone leaves the mapping unchanged', () => {
        const base = mapCharacterToAssistant({ name: 'N', desc: 'd' })
        for (const field of ['firstMessage', 'alternateGreetings', 'exampleMessage', 'globalLore', 'customscript', 'triggerscript', 'virtualscript', 'notes', 'chats', 'bias', 'sdData', 'ttsSpeech', 'voicevoxConfig', 'gptSoVitsConfig', 'backgroundHTML']) {
            const source: Record<string, unknown> = { name: 'N', desc: 'd', [field]: `CANARY-${field}` }
            expect(mapCharacterToAssistant(source as CharacterSource), field).toEqual(base)
        }
    })
})

describe('T4: the source is only read', () => {
    test('a deep-frozen character maps without throwing and is deep-equal to a clone taken before', () => {
        const source = blank({
            name: ' Mira ',
            image: KEY('a'),
            desc: 'd',
            emotionImages: [['b', KEY('b')], ['a', KEY('c')], ['a', KEY('d')]],
            additionalAssets: [['z', KEY('e', 'gif'), 'gif'], ['y', KEY('f', 'mp3'), 'mp3']],
        })
        const before = structuredClone(source)
        deepFreeze(source)
        expect(() => mapCharacterToAssistant(source)).not.toThrow()
        expect(source).toEqual(before)
    })

    test('the returned lists are copies: changing them leaves the source alone', () => {
        const source = blank({ emotionImages: [['b', KEY('b')], ['a', KEY('c')]] })
        const before = structuredClone(source)
        const mapping = mapCharacterToAssistant(source)
        mapping.states.reverse()
        mapping.states[0].key = 'changed'
        expect(source).toEqual(before)
    })
})

describe('T5: image candidates', () => {
    test('the portrait is a candidate when it is a key and a skipped one when it is another string', () => {
        expect(mapCharacterToAssistant({ image: KEY('a') }).portrait).toEqual({ origin: 'portrait', index: 0, key: KEY('a'), name: '', status: { ok: true } })
        expect(mapCharacterToAssistant({ image: 'https://x.invalid/a.png' }).portrait).toEqual({
            origin: 'portrait', index: 0, key: 'https://x.invalid/a.png', name: '', status: { ok: false, reason: 'bad-key' },
        })
        expect(mapCharacterToAssistant({ image: '' }).portrait).toBeNull()
        expect(mapCharacterToAssistant({ image: 5 }).portrait).toBeNull()
    })

    test('emotion images and image assets become state candidates in that order, with their source index', () => {
        const mapping = mapCharacterToAssistant({
            emotionImages: [['happy', KEY('a')], ['sad', 'not-a-key']],
            additionalAssets: [['one', KEY('b', 'png'), 'png'], ['two', KEY('c', 'webp'), 'WEBP']],
        })
        expect(mapping.states).toEqual([
            { origin: 'emotion', index: 0, key: KEY('a'), name: 'happy', status: { ok: true } },
            { origin: 'emotion', index: 1, key: 'not-a-key', name: 'sad', status: { ok: false, reason: 'bad-key' } },
            { origin: 'asset', index: 0, key: KEY('b'), name: 'one', status: { ok: true } },
            { origin: 'asset', index: 1, key: KEY('c', 'webp'), name: 'two', status: { ok: true } },
        ])
    })

    test('an asset whose type is not an image is skipped as not-image, a bad key first; image types pass in any case', () => {
        const mapping = mapCharacterToAssistant({
            additionalAssets: [
                ['a', KEY('a', 'mp3'), 'mp3'],
                ['b', KEY('b', 'png'), undefined],
                ['c', KEY('c', 'png')],
                ['d', 'nope', 'mp3'],
                ...['png', 'apng', 'jpg', 'jpeg', 'gif', 'webp', 'JPG'].map((ext, at): unknown[] => [`ok${at}`, KEY('e', ext), ext]),
            ],
        })
        const statuses = mapping.states.map((state) => ('reason' in state.status ? state.status.reason : 'ok'))
        expect(statuses).toEqual(['not-image', 'not-image', 'not-image', 'bad-key', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok'])
    })

    test('malformed list entries are skipped without throwing, and the index stays the source index', () => {
        const mapping = mapCharacterToAssistant({
            emotionImages: ['text', null, [1, KEY('a')], ['n', 5], [], ['good', KEY('b')]],
            additionalAssets: [undefined, 7, ['n'], ['n', {}], ['ok', KEY('c'), 'png']],
        })
        expect(mapping.states.map((state) => [state.origin, state.index, state.name])).toEqual([['emotion', 5, 'good'], ['asset', 4, 'ok']])
        expect(() => mapCharacterToAssistant({ emotionImages: 'x', additionalAssets: { a: 1 } })).not.toThrow()
        expect(mapCharacterToAssistant({ emotionImages: 'x', additionalAssets: { a: 1 } }).states).toEqual([])
    })

    test('the candidate count is not capped by the mapping', () => {
        const many = Array.from({ length: 40 }, (_, at): unknown[] => [`s${at}`, KEY('a')])
        expect(mapCharacterToAssistant({ emotionImages: many }).states).toHaveLength(40)
    })
})

describe('T6: state names', () => {
    test('normalizeStateName trims, strips control characters and cuts at 64 units', () => {
        expect(normalizeStateName('  idle  ')).toBe('idle')
        expect(normalizeStateName('a\u0000b\u007fc\nd')).toBe('abcd')
        expect(normalizeStateName('x'.repeat(65))).toBe('x'.repeat(64))
        expect(normalizeStateName(`${'a'.repeat(63)} bcd`)).toBe('a'.repeat(63))
    })

    test('a cut never splits a surrogate pair', () => {
        const cut = normalizeStateName(`${'a'.repeat(63)}\u{1F600}`)
        expect(cut).toBe('a'.repeat(63))
        expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(cut!)).toBe(false)
        const kept = normalizeStateName(`${'a'.repeat(62)}\u{1F600}x`)
        expect(kept).toBe(`${'a'.repeat(62)}\u{1F600}`)
    })

    test('a name that is empty after cleaning, reserved, or not a string is rejected', () => {
        for (const bad of ['', '   ', '\u0000\u0001', '__proto__', 'constructor', 'prototype', 5, null, undefined, {}]) {
            expect(normalizeStateName(bad), String(bad)).toBeNull()
        }
    })

    test('every proposed name is valid and unique, with a fallback for a bad one and a numbered suffix for a repeat', () => {
        const mapping = mapCharacterToAssistant({
            emotionImages: [['', KEY('a')], ['\u0000', KEY('b')], ['happy', KEY('c')], ['happy', KEY('d')], ['happy', KEY('e')], ['__proto__', KEY('f')]],
            additionalAssets: [['', KEY('g'), 'png'], ['happy', KEY('h'), 'png'], ['x'.repeat(70), KEY('i'), 'png'], ['x'.repeat(70), KEY('j'), 'png']],
        })
        const names = mapping.states.map((state) => state.name)
        expect(names).toEqual(['emotion-1', 'emotion-2', 'happy', 'happy 2', 'happy 3', 'emotion-6', 'asset-1', 'happy 4', 'x'.repeat(64), `${'x'.repeat(62)} 2`])
        expect(new Set(names).size).toBe(names.length)
        for (const name of names) {
            expect(isAssistantStateName(name), name).toBe(true)
        }
    })

    test('a fallback name that collides with a real one is numbered too', () => {
        const names = mapCharacterToAssistant({ emotionImages: [['emotion-2', KEY('a')], ['', KEY('b')]] }).states.map((state) => state.name)
        expect(names).toEqual(['emotion-2', 'emotion-2 2'])
    })
})
