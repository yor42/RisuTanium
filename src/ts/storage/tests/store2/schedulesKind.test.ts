// @vitest-environment node
/**
 * The schedule list in the store2 format: `utilitySchedules` is a plain config-root field, so a list holding readable, inert
 * and unreadable entries with unknown members, and a container that is not a list, round-trip verbatim through the real encoder
 * and assembler, and no requirement token is written (an older build reads the field as an unknown config key and keeps it).
 * The full `.rtb` carries the store2 tree, so the field in the config unit is what it carries. Labels: G guard (passes before
 * and after: the config root carries unknown fields unchanged).
 */
import { describe, expect, test, vi } from 'vitest'
import type { ForageLike } from 'src/ts/storage/tests/forageBackedStore'

vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => { }), removeItem: vi.fn(async () => { }) }) },
}))
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => { }), removeItem: vi.fn(async () => { }) },
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/storage/store/appStore'), async () => {
    const { appStoreModuleOver } = await import('src/ts/storage/tests/appStoreMock')
    const { forageStorage } = await import('src/ts/globalApi.svelte')
    return appStoreModuleOver(() => forageStorage as unknown as ForageLike) as unknown as typeof import('src/ts/storage/store/appStore')
})
vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({})),
    presetTemplate: { name: 'test-preset' },
}) as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/platform'), () => ({ isTauri: false, isNodeServer: true }))
vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 },
}))

import type { JsonObject } from 'src/ts/storage/blockFrame'
import type { Database } from 'src/ts/storage/database.svelte'
import { assembleDatabase, type EncodedTree } from 'src/ts/storage/store2/codec'
import { asDatabase, bodyOf, buildSmall, encodeWith, unitOf, type Obj } from './codecFixtures'

const ENTRY: JsonObject = {
    v: 1, id: 's-1', action: 'remind', target: { kind: 'self', future: { deep: [1] } }, trigger: { kind: 'at', at: 5, repeat: { kind: 'once' } },
    createdAt: 1, updatedAt: 2, paused: false, text: 'drink water', future: { rows: ['x'] },
}
const NEWER_ENTRY: JsonObject = { v: 2, id: 'future-1', body: { nested: [1, { a: 2 }] } }
const LIST: JsonObject[] = [ENTRY, NEWER_ENTRY, { v: 1, id: 'broken' }]
const NON_LIST: JsonObject = { v: 2, items: [ENTRY], other: { shape: ['y'] } }

function withSchedules(value: unknown): Database {
    return asDatabase({ ...buildSmall(2) as unknown as Obj, utilitySchedules: value as Obj })
}

function assemble(tree: EncodedTree): Database {
    const bytes = new Map<string, Uint8Array>()
    for (const unit of tree.units) {
        if (unit.reused === false) {
            bytes.set(unit.key, unit.bytes)
        }
    }
    return assembleDatabase(tree.manifest, { get: key => bytes.get(key) })
}

describe('the schedule list in the store2 format', () => {
    test.each([
        ['a list with readable, inert and unreadable entries and unknown members', LIST],
        ['a container that is not a list', NON_LIST],
    ])('G: %s is a config field and comes back from the assembled store verbatim', (_label, value) => {
        const tree = encodeWith(withSchedules(value))
        expect((bodyOf(unitOf(tree, 'config')).f as JsonObject).utilitySchedules).toEqual(value)
        expect(assemble(tree).utilitySchedules).toEqual(value)
    })

    test('G: the config unit of the full tree carries the field (what a full .rtb writes)', () => {
        const tree = encodeWith(withSchedules(LIST))
        expect(Object.hasOwn(bodyOf(unitOf(tree, 'config')).f as JsonObject, 'utilitySchedules')).toBe(true)
    })

    test('G: absent stays absent', () => {
        expect(Object.hasOwn(assemble(encodeWith(buildSmall(2))), 'utilitySchedules')).toBe(false)
    })

    test('G: no requirement token is written for the field, whatever it holds', () => {
        const base = encodeWith(buildSmall(2)).manifest.req
        for (const value of [LIST, NON_LIST, []]) {
            expect(encodeWith(withSchedules(value)).manifest.req).toEqual(base)
        }
    })
})
