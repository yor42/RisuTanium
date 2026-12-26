// @vitest-environment node
/**
 * The Hybrid assistants in the store2 format: `utilityAssistants` and `defaultUtilityAssistantId` are plain config fields, so
 * records, an unreadable record, a container that is not an array and a non-string default round-trip verbatim through the real
 * encoder and assembler, no requirement token is written (an older build reads them as unknown config keys and keeps them), and
 * the `assistantId` a conversation record carries travels as a record extra. Labels: G guard (passes before and after: the
 * config root and the conversation record carry unknown fields unchanged).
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
import { assembled, conversation, dbWith, plain, turn } from './conversationFixtures'

const READABLE: JsonObject = { v: 1, id: 'a-1', presetId: 'p-1', name: 'Helper', memory: true, future: { deep: [1, 2] } }
/** A record this build cannot read, with a nested value that must survive. */
const NEWER_RECORD: JsonObject = { v: 2, id: 'future-1', presetId: 'p-2', extra: { nested: [1, { a: 2 }] } }

function withAssistants(fields: Obj): Database {
    return asDatabase({ ...buildSmall(2) as unknown as Obj, ...fields })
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

describe('T9 the assistants in the store2 format', () => {
    test('G: the list and the default id are config fields and come back from the assembled store, an unreadable record included', () => {
        const tree = encodeWith(withAssistants({ utilityAssistants: [READABLE, NEWER_RECORD, 5, null], defaultUtilityAssistantId: 'a-1' }))
        const config = bodyOf(unitOf(tree, 'config')).f as JsonObject
        expect(config.utilityAssistants).toEqual([READABLE, NEWER_RECORD, 5, null])
        expect(config.defaultUtilityAssistantId).toBe('a-1')
        const read = assemble(tree)
        expect(read.utilityAssistants).toEqual([READABLE, NEWER_RECORD, 5, null])
        expect(read.defaultUtilityAssistantId).toBe('a-1')
    })

    test('G: a container that is not an array and a default id that is not a string come back as stored', () => {
        const container: JsonObject = { v: 9, future: { rows: ['x'] } }
        const read = assemble(encodeWith(withAssistants({ utilityAssistants: container, defaultUtilityAssistantId: 7 })))
        expect(read.utilityAssistants).toEqual(container)
        expect(Reflect.get(read, 'defaultUtilityAssistantId')).toBe(7)
    })

    test('G: an empty array stays an empty array, and absent fields stay absent', () => {
        expect(assemble(encodeWith(withAssistants({ utilityAssistants: [] }))).utilityAssistants).toEqual([])
        const none = assemble(encodeWith(buildSmall(2)))
        expect(Object.hasOwn(none, 'utilityAssistants')).toBe(false)
        expect(Object.hasOwn(none, 'defaultUtilityAssistantId')).toBe(false)
    })

    test('G: no requirement token is written for either field, whatever it holds, and KNOWN_REQ is unchanged', () => {
        const base = encodeWith(buildSmall(2)).manifest.req
        for (const fields of [{ utilityAssistants: [READABLE] }, { utilityAssistants: [READABLE, NEWER_RECORD], defaultUtilityAssistantId: 'a-1' }, { utilityAssistants: [] }, { utilityAssistants: { v: 9 } }]) {
            expect(encodeWith(withAssistants(fields)).manifest.req).toEqual(base)
        }
        expect([...KNOWN_REQ].sort()).toEqual(['chat-alt', 'chat-alt-shared', 'task-presets', 'module-buckets', 'utility-workspaces', 'chat-drafts', 'utility-conversations', 'skill-library', 'mcp-servers'].sort())
    })

    test('E2b-T30 G: the side-chat assistant id (string and non-string) and a record sideChatOf extra round-trip verbatim, with no requirement token', () => {
        const base = encodeWith(buildSmall(2)).manifest.req
        for (const pointer of ['a-1', 7]) {
            const tree = encodeWith(withAssistants({ utilityAssistants: [READABLE], sideChatAssistantId: pointer }))
            expect((bodyOf(unitOf(tree, 'config')).f as JsonObject).sideChatAssistantId).toBe(pointer)
            expect(Reflect.get(assemble(tree), 'sideChatAssistantId')).toBe(pointer)
            expect(tree.manifest.req).toEqual(base)
        }
        const turns = [turn('t1', 'user', 'hello'), turn('t2', 'assistant', 'hi')]
        const readable = { k: 'character', id: 'c-1' }
        const unknown = { k: 'module', id: 'm' }
        const db = dbWith([
            conversation('c1', turns, { mode: 'hybrid', assistantId: 'a-1', sideChatOf: readable }),
            conversation('c2', turns, { mode: 'hybrid', assistantId: 'a-1', sideChatOf: unknown }),
        ])
        const tree = encodeWith(db)
        expect(tree.manifest.req).toEqual(encodeWith(dbWith([conversation('c1', turns, { mode: 'hybrid', assistantId: 'a-1' })])).manifest.req)
        const read = plain<Array<{ record: Obj }>>(assembled(tree))
        expect(read[0].record.sideChatOf).toEqual(readable)
        expect(read[1].record.sideChatOf).toEqual(unknown)
    })

    test('G: the assistantId of a conversation record round-trips as a record extra, an unreadable value included', () => {
        const turns = [turn('t1', 'user', 'hello'), turn('t2', 'assistant', 'hi')]
        const db = dbWith([conversation('c1', turns, { mode: 'hybrid', assistantId: 'a-1' }), conversation('c2', turns, { mode: 'hybrid', assistantId: { nested: [1] } })])
        const read = plain<Array<{ record: Obj }>>(assembled(encodeWith(db)))
        expect(read[0].record.assistantId).toBe('a-1')
        expect(read[1].record.assistantId).toEqual({ nested: [1] })
    })

    test('T17 G: the removed-import record (a readable map, an entry a newer build wrote, and a non-object container) and a record importedFrom round-trip verbatim, with no requirement token', () => {
        const base = encodeWith(buildSmall(2)).manifest.req
        const map: JsonObject = { current_dialogue: { at: 5 }, 'dialogue:x': { at: 6, future: { deep: [1] } } }
        for (const held of [map, 'not-a-map', [1, 2]]) {
            const tree = encodeWith(withAssistants({ irisHistoryImports: held }))
            expect((bodyOf(unitOf(tree, 'config')).f as JsonObject).irisHistoryImports).toEqual(held)
            expect(Reflect.get(assemble(tree), 'irisHistoryImports')).toEqual(held)
            expect(tree.manifest.req).toEqual(base)
        }
        expect(Object.hasOwn(assemble(encodeWith(buildSmall(2))), 'irisHistoryImports')).toBe(false)

        const turns = [turn('t1', 'user', 'hello'), turn('t2', 'assistant', 'hi')]
        const db = dbWith([
            conversation('c1', turns, { mode: 'hybrid', importedFrom: 'current_dialogue' }),
            conversation('c2', turns, { mode: 'hybrid', importedFrom: 'dialogue:abc' }),
            conversation('c3', turns, { mode: 'hybrid', importedFrom: { nested: [1] } }),
        ])
        const tree = encodeWith(db)
        expect(tree.manifest.req).toEqual(encodeWith(dbWith([conversation('c1', turns, { mode: 'hybrid' })])).manifest.req)
        const read = plain<Array<{ record: Obj }>>(assembled(tree))
        expect(read[0].record.importedFrom).toBe('current_dialogue')
        expect(read[1].record.importedFrom).toBe('dialogue:abc')
        expect(read[2].record.importedFrom).toEqual({ nested: [1] })
    })
})
