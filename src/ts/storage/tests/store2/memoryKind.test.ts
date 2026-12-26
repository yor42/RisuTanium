// @vitest-environment node
/**
 * The assistant memory in the store2 format: `utilityMemory` is a plain config-root field, so a v1 container, a container this
 * build cannot read (a `v: 2` one and a v1 one with a non-array member) and every unknown key round-trip verbatim through the
 * real encoder and assembler, and no requirement token is written (an older build reads the field as an unknown config key and
 * keeps it). The full `.rtb` carries the store2 tree, so the field in the config unit is what it carries. Labels: G guard
 * (passes before and after: the config root carries unknown fields unchanged).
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
import { KNOWN_REQ } from 'src/ts/storage/store2/format'
import { asDatabase, bodyOf, buildSmall, encodeWith, unitOf, type Obj } from './codecFixtures'

const NOTE: JsonObject = {
    v: 1, id: 'n-1', assistantId: 'a-1', audience: 'private', author: { kind: 'user' }, text: 'likes tea', createdAt: 1, updatedAt: 2,
    future: { deep: [1, 2] },
}
const NEWER_NOTE: JsonObject = { v: 2, id: 'future-1', assistantId: 'a-1', body: { nested: [1, { a: 2 }] } }

const V1_CONTAINER: JsonObject = {
    v: 1,
    notes: [NOTE, NEWER_NOTE, 5, null],
    suppressed: [{ v: 1, assistantId: 'a-1', conversationId: 'c-1', rawHash: 'h-1', at: 3 }, { v: 4 }],
    legacyChats: { v: 1, choice: 'include', at: 4, future: 1 },
    recallCount: 99,
    futureMember: { rows: ['x'] },
}
const V2_CONTAINER: JsonObject = { v: 2, notes: [NOTE], other: { shape: ['y'] } }
const NON_ARRAY_MEMBER: JsonObject = { v: 1, notes: { 'n-1': NOTE }, suppressed: 'text' }

function withMemory(value: unknown): Database {
    return asDatabase({ ...buildSmall(2) as unknown as Obj, utilityMemory: value as Obj })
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

describe('T-A8 the assistant memory in the store2 format', () => {
    test.each([
        ['a v1 container with unreadable entries and unknown keys', V1_CONTAINER],
        ['a v2 container', V2_CONTAINER],
        ['a v1 container with non-array members', NON_ARRAY_MEMBER],
    ])('G: %s is a config field and comes back from the assembled store verbatim', (_label, container) => {
        const tree = encodeWith(withMemory(container))
        expect((bodyOf(unitOf(tree, 'config')).f as JsonObject).utilityMemory).toEqual(container)
        expect(assemble(tree).utilityMemory).toEqual(container)
    })

    test('G: the config unit of the full tree carries the field (what a full .rtb writes)', () => {
        const tree = encodeWith(withMemory(V1_CONTAINER))
        expect(Object.hasOwn(bodyOf(unitOf(tree, 'config')).f as JsonObject, 'utilityMemory')).toBe(true)
    })

    test('G: absent stays absent', () => {
        expect(Object.hasOwn(assemble(encodeWith(buildSmall(2))), 'utilityMemory')).toBe(false)
    })

    test('G: no requirement token is written for the field, whatever it holds, and KNOWN_REQ is unchanged', () => {
        const base = encodeWith(buildSmall(2)).manifest.req
        for (const container of [V1_CONTAINER, V2_CONTAINER, NON_ARRAY_MEMBER, { v: 1 }]) {
            expect(encodeWith(withMemory(container)).manifest.req).toEqual(base)
        }
        expect([...KNOWN_REQ].sort()).toEqual(['chat-alt', 'chat-alt-shared', 'task-presets', 'module-buckets', 'utility-workspaces', 'chat-drafts', 'utility-conversations', 'skill-library', 'mcp-servers'].sort())
    })
})
