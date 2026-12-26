/**
 * T1: the lenient reader of the Hybrid assistants (guard for a new API: there is no earlier behaviour to fail). The fixtures are
 * records a later build could write: a newer version, nested extras, a repeated id, a container that is not a list, a numeric
 * default. Nothing here may throw, and reading never changes what is stored.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import {
    ASSISTANT_DEFAULT_STATE,
    ASSISTANT_STATUS_NAMES,
    assistantsLeftOut,
    findAssistantIn,
    isAssistantImageKey,
    isAssistantStateName,
    readAssistants,
    resolveAssistantImage,
} from '../assistantModel'

const A = { v: 1, id: 'a-1', presetId: 'p-1', name: 'Helper', memory: true, future: { deep: [1, { x: 2 }] } }
const B = { v: 1, id: 'a-2', presetId: 'p-1' }
const NEWER = { v: 2, id: 'a-3', presetId: 'p-3', extra: { nested: [1] } }

const KEY = (letter: string, ext = 'png') => `assets/${letter.repeat(64)}.${ext}`
const BASE = { v: 1, id: 'i-1', presetId: 'p-1' }

describe('T13 (new API): the icon and states reader', () => {
    test('absent reads as empty, a key reads as itself whatever its extension', () => {
        expect(readAssistants([BASE])[0]).toMatchObject({ icon: '', states: new Map() })
        for (const ext of ['png', 'jpg', 'gif', 'webp']) {
            expect(readAssistants([{ ...BASE, icon: KEY('a', ext) }])[0].icon).toBe(KEY('a', ext))
        }
        expect(readAssistants([{ ...BASE, icon: '' }])[0].icon).toBe('')
    })

    test('an icon that is not a key reads as null; a states value that is not a plain object reads as null', () => {
        for (const bad of [3, null, 'assets/../x.png', 'http://x/a.png', ['assets/a.png'], {}]) {
            expect(readAssistants([{ ...BASE, icon: bad }])[0].icon).toBeNull()
        }
        for (const bad of [3, null, 'x', [KEY('a')]]) {
            expect(readAssistants([{ ...BASE, states: bad }])[0].states).toBeNull()
        }
        const unreadable = readAssistants([{ v: 2, id: 'x', presetId: 'p', icon: KEY('a') }])[0]
        expect(unreadable).toMatchObject({ readable: false, icon: null, states: null })
    })

    test('inside a plain object only entries with a valid name and a key value are read', () => {
        const states = { idle: KEY('a', 'gif'), ' padded ': KEY('b'), done: 'nope', error: 7, ['x'.repeat(65)]: KEY('c'), thinking: KEY('d', 'webp') }
        const view = readAssistants([{ ...BASE, states }])[0]
        expect([...(view.states ?? new Map())]).toEqual([['idle', KEY('a', 'gif')], ['thinking', KEY('d', 'webp')]])
    })
})

describe('T12 (new API): resolveAssistantImage and the validators', () => {
    const view = (icon: string | null, states: Array<[string, string]> | null) => ({ icon, states: states === null ? null : new Map(states) })

    test('the chain is the state, then default, then the icon, then null', () => {
        const full = view(KEY('i'), [['thinking', KEY('t')], [ASSISTANT_DEFAULT_STATE, KEY('d')]])
        expect(resolveAssistantImage(full, 'thinking')).toBe(KEY('t'))
        expect(resolveAssistantImage(full, 'idle')).toBe(KEY('d'))
        expect(resolveAssistantImage(view(KEY('i'), [['thinking', KEY('t')]]), 'idle')).toBe(KEY('i'))
        expect(resolveAssistantImage(view('', []), 'idle')).toBeNull()
        expect(resolveAssistantImage(view(null, null), 'idle')).toBeNull()
        expect(resolveAssistantImage(view(KEY('i'), null), 'idle')).toBe(KEY('i'))
        expect(resolveAssistantImage(view(null, [['idle', KEY('a')]]), 'idle')).toBe(KEY('a'))
    })

    test('each status name resolves its own image', () => {
        expect(ASSISTANT_STATUS_NAMES).toEqual(['idle', 'thinking', 'working', 'waiting-approval', 'error', 'done'])
        const states = ASSISTANT_STATUS_NAMES.map((name, at): [string, string] => [name, KEY(String(at))])
        for (const [name, key] of states) {
            expect(resolveAssistantImage(view(KEY('i'), states), name)).toBe(key)
        }
        expect(resolveAssistantImage(view(KEY('i'), states), 'unknown-state')).toBe(KEY('i'))
    })

    test('a state name is 1 to 64 plain units without padding, controls or prototype names', () => {
        for (const ok of ['idle', 'waiting-approval', 'x'.repeat(64), '기쁨', 'a b']) {
            expect(isAssistantStateName(ok)).toBe(true)
        }
        for (const bad of ['', 'x'.repeat(65), ' a', 'a ', 'a\nb', 'a\u007f', '__proto__', 'constructor', 'prototype', 3, null, undefined]) {
            expect(isAssistantStateName(bad)).toBe(false)
        }
    })

    test('an image key is the asset path form only', () => {
        expect(isAssistantImageKey(KEY('a', 'webp'))).toBe(true)
        for (const bad of ['', 'assets/a', 'assets/a.png\n', '/assets/a.png', 'assets/a/b.png', 5, null]) {
            expect(isAssistantImageKey(bad)).toBe(false)
        }
    })
})

describe('readAssistants', () => {
    test('a readable record keeps its fields; a name that is not a string reads as none and memory reads false unless boolean', () => {
        const [view] = readAssistants([A])
        expect(view).toMatchObject({ readable: true, id: 'a-1', presetId: 'p-1', name: 'Helper', memory: true, index: 0 })
        const [odd] = readAssistants([{ v: 1, id: 'x', presetId: 'p', name: 7, memory: 'yes' }])
        expect(odd).toMatchObject({ readable: true, name: null, memory: false })
    })

    test('records of another version, without ids or with the wrong shapes are unreadable and never throw', () => {
        const stored = [NEWER, { v: 1, presetId: 'p' }, { v: 1, id: '', presetId: 'p' }, { v: 1, id: 'a' }, { v: 1, id: 7, presetId: 'p' }, 5, null, 'text', [A], undefined]
        const views = readAssistants(stored)
        expect(views).toHaveLength(stored.length)
        expect(views.every((view) => !view.readable)).toBe(true)
        expect(views.map((view) => view.raw)).toEqual(stored)
    })

    test('for a repeated id the first readable record wins and the later one reads as unreadable', () => {
        const views = readAssistants([A, { ...B, id: 'a-1' }, B])
        expect(views.map((view) => view.readable)).toEqual([true, false, true])
        expect(findAssistantIn([A, { ...B, id: 'a-1' }], 'a-1')?.index).toBe(0)
    })

    test('a container that is not an array gives no views', () => {
        for (const stored of [{ v: 9, rows: [A] }, 'x', 3, null, undefined]) {
            expect(readAssistants(stored)).toEqual([])
        }
    })

    test('reading leaves the stored list as it was', () => {
        const stored = [A, NEWER, 5]
        const before = JSON.stringify(stored)
        readAssistants(stored)
        expect(JSON.stringify(stored)).toBe(before)
    })
})

describe('findAssistantIn', () => {
    test('resolves by the exact id only, never by name, preset or position', () => {
        const stored = [A, B]
        expect(findAssistantIn(stored, 'a-2')?.index).toBe(1)
        expect(findAssistantIn(stored, 'Helper')).toBeUndefined()
        expect(findAssistantIn(stored, 'p-1')).toBeUndefined()
        expect(findAssistantIn(stored, '0')).toBeUndefined()
        expect(findAssistantIn(stored, 'A-1')).toBeUndefined()
    })

    test('an unreadable record with a matching id is not found', () => {
        expect(findAssistantIn([{ ...NEWER, id: 'a-9' }], 'a-9')).toBeUndefined()
    })
})

describe('assistantsLeftOut', () => {
    const presetName = (id: string): string | undefined => (id === 'p-1' ? 'Story preset' : undefined)

    test('labels are the name, else the preset name, else the position; unreadable records count', () => {
        const out = assistantsLeftOut([A, B, NEWER, { v: 1, id: 'z', presetId: 'gone' }, 5], presetName)
        expect(out.names).toEqual(['Helper', 'Story preset', '#3', '#4', '#5'])
        expect(out.unreadable).toBe(2)
    })

    test('an all-unreadable list and a container that is not an array are still named', () => {
        expect(assistantsLeftOut([5, null], presetName)).toEqual({ names: ['#1', '#2'], unreadable: 2 })
        expect(assistantsLeftOut({ v: 9 }, presetName)).toEqual({ names: ['#1'], unreadable: 1 })
    })

    test('an absent field and an empty list name nothing', () => {
        expect(assistantsLeftOut(undefined, presetName)).toEqual({ names: [], unreadable: 0 })
        expect(assistantsLeftOut([], presetName)).toEqual({ names: [], unreadable: 0 })
    })
})

describe('G3 (new field): the reads epoch of a view', () => {
    test('absent reads as empty, a string as itself, any other value as null, and the record stays readable', () => {
        const views = readAssistants([
            { ...BASE, id: 'e-0' },
            { ...BASE, id: 'e-1', readsEpoch: 'tok' },
            { ...BASE, id: 'e-2', readsEpoch: 5 },
            { ...BASE, id: 'e-3', readsEpoch: {} },
            { ...BASE, id: 'e-4', readsEpoch: '' },
        ])
        expect(views.map((view) => view.readsEpoch)).toEqual(['', 'tok', null, null, ''])
        expect(views.every((view) => view.readable)).toBe(true)
        expect(readAssistants([5, { v: 2, id: 'x', presetId: 'p' }]).map((view) => view.readsEpoch)).toEqual([null, null])
    })
})

describe('T4 (new API): the emotion method reader', () => {
    const methodOf = (emotionMethod: unknown) => readAssistants([{ ...BASE, emotionMethod }])[0].emotionMethod

    test('each known method reads as itself', () => {
        for (const method of ['device', 'model', 'decision']) {
            expect(methodOf(method)).toBe(method)
        }
    })

    test('absent, a later value and every other shape read as off', () => {
        expect(readAssistants([BASE])[0].emotionMethod).toBe('off')
        for (const stored of ['later', 'Device', 'off', '', 1, null, true, {}, ['device']]) {
            expect(methodOf(stored)).toBe('off')
        }
        expect(readAssistants([{ v: 2, id: 'x', presetId: 'p', emotionMethod: 'device' }])[0].emotionMethod).toBe('off')
    })
})
