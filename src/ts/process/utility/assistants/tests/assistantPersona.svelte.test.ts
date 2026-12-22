/**
 * The assistant's own persona: the reader, the persona a Hybrid send carries (`sendPersonaOf`), the start rule
 * (`canStartHybrid`) and the writers. Records come from `createAssistant`, the real producer; the raw-record rows set the
 * stored value the way a newer build or a hand edit would leave it. Rows say whether they are reproducers (red on the base),
 * guards (green before and after) or mutant-evidenced units.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import type { Database } from 'src/ts/storage/database.svelte'
import { applyImportOverlay } from 'src/ts/storage/store2/legacy/importTree'
import { irisPersonaBlock } from '../../../../iris'
import { DBState } from '../../../../stores.svelte'
import { clearAssistantDeleting, findAssistant, markAssistantDeleting, readAssistants } from '../assistantModel'
import { createAssistant, duplicateAssistant, renameAssistant, setAssistantMemory, setAssistantPersona, setAssistantPreset } from '../assistantStore'
import { canStartHybrid, sendPersonaOf } from '../hybridPersona'

const PRESETS = [
    { id: 'p-voice', name: 'Voice', instructions: 'x', model: 'm', persona: 'PRESET-VOICE' },
    { id: 'p-plain', name: 'Plain', instructions: 'x', model: 'm' },
]

function page(extra: Record<string, unknown> = {}): void {
    DBState.db = { taskPresets: PRESETS, ...extra } as unknown as Database
}

function make(presetId: string): string {
    const made = createAssistant({ presetId })
    expect(made.ok).toBe(true)
    return (made as { id: string }).id
}

/** Sets the stored `persona` key directly, as a hand edit or a later build leaves it. */
function setRaw(id: string, value: unknown): void {
    const list = DBState.db.utilityAssistants as unknown as Array<Record<string, unknown>>
    const record = list.find((entry) => entry.id === id)!
    record.persona = value
}

function stored(id: string): Record<string, unknown> {
    return (DBState.db.utilityAssistants as unknown as Array<Record<string, unknown>>).find((entry) => entry.id === id)!
}

beforeEach(() => page())
afterEach(() => {
    DBState.db = {} as unknown as Database
})

describe('the reader', () => {
    test('absent reads as an empty string, a string as itself and a non-string as null (unreadable)', () => {
        const id = make('p-plain')
        expect(findAssistant(id)!.persona).toBe('')
        setRaw(id, '  Voice\n')
        expect(findAssistant(id)!.persona).toBe('  Voice\n')
        for (const bad of [3, null, { v: 1 }, ['x'], true]) {
            setRaw(id, bad)
            expect(findAssistant(id)!.persona).toBeNull()
        }
        expect(readAssistants([{ v: 2 }])[0].persona).toBeNull()
    })
})

describe('sendPersonaOf', () => {
    const preset = { persona: 'PRESET-VOICE' }

    test('T4.4 (unit; evidence: the mutant that ignores the assistant persona): the assistant persona beats the preset persona, and an unbound chat gets the preset persona', () => {
        const id = make('p-voice')
        setRaw(id, 'ASSISTANT-VOICE')

        expect(sendPersonaOf(findAssistant(id), preset)).toBe('ASSISTANT-VOICE')
        expect(sendPersonaOf(undefined, preset)).toBe('PRESET-VOICE')
    })

    test('T4.6 (guard): a blank, whitespace-only or non-string persona falls back to the preset persona; the text is sent as written', () => {
        const id = make('p-voice')
        for (const fallback of ['', '   ', '\n\t', 3, null, { v: 1 }]) {
            setRaw(id, fallback)
            expect(sendPersonaOf(findAssistant(id), preset)).toBe('PRESET-VOICE')
        }
        setRaw(id, '  {{user}} speaks\n')
        expect(sendPersonaOf(findAssistant(id), preset)).toBe('  {{user}} speaks\n')
    })
})

describe('E2-T9: the built-in Iris persona (MC-15241)', () => {
    // The fixed id is repeated as a literal so a changed constant fails here.
    const LITERAL_ID = '0f3c9a52-7d1e-4b8a-9c21-5e6f4a7b8c90'
    const other = { persona: 'PRESET-VOICE' }

    function builtin(extra: Record<string, unknown> = {}, db: Record<string, unknown> = {}): void {
        page({ utilityAssistants: [{ v: 1, id: LITERAL_ID, presetId: 'p-voice', name: 'Iris', ...extra }], ...db })
    }

    test('with no own persona it sends the shipped Iris text ahead of the preset persona', () => {
        builtin()
        expect(sendPersonaOf(findAssistant(LITERAL_ID), other)).toBe(irisPersonaBlock('iris'))
    })

    test('the voice setting does not change it', () => {
        builtin({}, { assistantPersona: 'plain' })
        expect(sendPersonaOf(findAssistant(LITERAL_ID), other)).toBe(irisPersonaBlock('iris'))
    })

    test('a stored persona that is not a string sends the shipped Iris text on the bundled preset and on another preset', () => {
        builtin({ persona: { future: 'shape' } })
        const view = findAssistant(LITERAL_ID)!
        expect(view.persona).toBeNull()
        expect(sendPersonaOf(view, { persona: '' })).toBe(irisPersonaBlock('iris'))
        expect(sendPersonaOf(view, other)).toBe(irisPersonaBlock('iris'))
        expect(canStartHybrid(LITERAL_ID)).toBe(true)
    })

    test('an own persona wins; an ordinary assistant still falls back to its preset', () => {
        builtin({ persona: 'own' })
        expect(sendPersonaOf(findAssistant(LITERAL_ID), other)).toBe('own')
        const id = make('p-voice')
        expect(sendPersonaOf(findAssistant(id), other)).toBe('PRESET-VOICE')
    })
})

describe('T4.14: canStartHybrid with an assistant persona', () => {
    test('the assistant persona alone enables; neither persona disables; a blank assistant persona does not count', () => {
        const onPlain = make('p-plain')
        const onVoice = make('p-voice')
        expect(canStartHybrid(onPlain)).toBe(false)
        expect(canStartHybrid(onVoice)).toBe(true)

        setRaw(onPlain, '   ')
        expect(canStartHybrid(onPlain)).toBe(false)
        setRaw(onPlain, 'ASSISTANT-VOICE')
        expect(canStartHybrid(onPlain)).toBe(true)
        setRaw(onPlain, 42)
        expect(canStartHybrid(onPlain)).toBe(false)
        setRaw(onVoice, 42)
        expect(canStartHybrid(onVoice)).toBe(true)
    })

    test('an assistant whose deletion began, or whose preset is gone, never starts', () => {
        const id = make('p-plain')
        setRaw(id, 'ASSISTANT-VOICE')
        markAssistantDeleting(id)
        expect(canStartHybrid(id)).toBe(false)
        clearAssistantDeleting(id)
        expect(canStartHybrid(id)).toBe(true)
        DBState.db.taskPresets = DBState.db.taskPresets!.filter((preset) => preset.id !== 'p-plain')
        expect(canStartHybrid(id)).toBe(false)
    })
})

describe('setAssistantPersona', () => {
    test('stores the text as typed, and blank text removes the key', () => {
        const id = make('p-plain')
        expect(setAssistantPersona(id, '  Speak {{char}} plainly \n')).toEqual({ ok: true, id })
        expect(stored(id).persona).toBe('  Speak {{char}} plainly \n')
        expect(setAssistantPersona(id, ' \n ')).toEqual({ ok: true, id })
        expect(Object.hasOwn(stored(id), 'persona')).toBe(false)
        expect(findAssistant(id)!.persona).toBe('')
    })

    test('T4.6b (unit; evidence: the mutant that writes whatever is stored): a stored non-string persona is refused as unreadable and left as stored', () => {
        const id = make('p-plain')
        for (const bad of [3, null, { v: 1 }, ['x'], false]) {
            setRaw(id, bad)
            expect(setAssistantPersona(id, 'new')).toEqual({ ok: false, reason: 'unreadable' })
            expect(setAssistantPersona(id, '')).toEqual({ ok: false, reason: 'unreadable' })
            expect(stored(id).persona).toEqual(bad)
        }
    })

    test('keeps every other key, including one this build does not know', () => {
        const id = make('p-plain')
        ;(stored(id) as Record<string, unknown>).future = { keep: true }
        expect(setAssistantPersona(id, 'voice').ok).toBe(true)
        expect(stored(id)).toMatchObject({ v: 1, id, presetId: 'p-plain', persona: 'voice', future: { keep: true } })
    })

    test('refuses a deleting, an absent and an unreadable assistant, and a container that is not an array', () => {
        const id = make('p-plain')
        markAssistantDeleting(id)
        expect(setAssistantPersona(id, 'voice')).toEqual({ ok: false, reason: 'deleting' })
        clearAssistantDeleting(id)
        expect(setAssistantPersona('nobody', 'voice')).toEqual({ ok: false, reason: 'absent' })
        expect(Object.hasOwn(stored(id), 'persona')).toBe(false)

        const container = { v: 9 }
        page({ utilityAssistants: container })
        expect(setAssistantPersona(id, 'voice')).toEqual({ ok: false, reason: 'container' })
        expect(DBState.db.utilityAssistants as unknown).toBe(container)
    })
})

describe('T4.6: the other edits keep a non-string persona as stored', () => {
    test('rename, re-point and the memory switch', () => {
        const id = make('p-plain')
        setRaw(id, { future: [1, 2] })

        expect(renameAssistant(id, 'Named').ok).toBe(true)
        expect(setAssistantPreset(id, 'p-voice').ok).toBe(true)
        expect(setAssistantMemory(id, true).ok).toBe(true)

        expect(stored(id).persona).toEqual({ future: [1, 2] })
        expect(stored(id)).toMatchObject({ name: 'Named', presetId: 'p-voice', memory: true })
    })
})

describe('T4.11: duplicate copies a string persona and nothing else unknown', () => {
    test('a string persona is copied as stored; a non-string one is not', () => {
        const id = make('p-plain')
        setRaw(id, '  voice  ')
        const copy = duplicateAssistant(id)
        expect(copy.ok).toBe(true)
        expect(stored((copy as { id: string }).id).persona).toBe('  voice  ')

        setRaw(id, 7)
        const second = duplicateAssistant(id)
        expect(second.ok).toBe(true)
        expect(Object.hasOwn(stored((second as { id: string }).id), 'persona')).toBe(false)
    })

    test('T11 (reproducer on the base): the copy carries a key-form icon and only the readable state entries', () => {
        const id = make('p-plain')
        const hash = 'a'.repeat(64)
        const record = stored(id)
        record.icon = `assets/${hash}.png`
        record.states = { idle: `assets/${hash}.gif`, thinking: `assets/${'b'.repeat(64)}.webp`, working: 'not a key', done: 7 }

        const copy = duplicateAssistant(id) as { id: string }
        expect(stored(copy.id).icon).toBe(`assets/${hash}.png`)
        expect(stored(copy.id).states).toEqual({ idle: `assets/${hash}.gif`, thinking: `assets/${'b'.repeat(64)}.webp` })

        record.icon = 7
        record.states = ['x']
        const second = duplicateAssistant(id) as { id: string }
        expect(Object.hasOwn(stored(second.id), 'icon')).toBe(false)
        expect(Object.hasOwn(stored(second.id), 'states')).toBe(false)
    })

    test('an assistant with no persona gives a copy with no persona key', () => {
        const id = make('p-plain')
        const copy = duplicateAssistant(id) as { id: string }
        expect(Object.hasOwn(stored(copy.id), 'persona')).toBe(false)
    })
})

describe('T4.29 (guard, passes before and after): the store2 import overlay keeps the persona and an unknown key whole', () => {
    test('a record carrying persona, a non-string persona and a future key is cloned verbatim', () => {
        const records = [
            { v: 1, id: 'a1', presetId: 'p-plain', persona: 'voice', future: { x: 1 } },
            { v: 1, id: 'a2', presetId: 'p-plain', persona: 7 },
        ]
        const tree = {} as unknown as Database

        applyImportOverlay(tree, { utilityAssistants: records })

        expect(tree.utilityAssistants).toEqual(records)
        expect(tree.utilityAssistants).not.toBe(records)
    })
})
