// @vitest-environment node
/**
 * The custom slash commands in the store2 format: `slashCommands` is a plain config field, so records, an unreadable
 * record and a container that is not an array round-trip verbatim through the real encoder and assembler, and no
 * requirement token is written (an older build reads the field as an unknown config key and keeps it). Labels: G guard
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

const READABLE: JsonObject = { v: 1, id: 'c-1', name: 'greet', expansion: '/send hi {{arg}}', description: 'Say hi' }
/** A record this build cannot read, with a nested value that must survive. */
const NEWER_RECORD: JsonObject = { v: 2, id: 'future-1', name: 'From a newer build', future: { deep: [1, 2] } }

function withCommands(value: unknown): Database {
    return asDatabase({ ...buildSmall(2) as unknown as Obj, slashCommands: value })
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

describe('T5.8 slashCommands in the store2 format', () => {
    test('G: the list is a config field and comes back from the assembled store, an unreadable record included', () => {
        const tree = encodeWith(withCommands([READABLE, NEWER_RECORD, 5, null]))
        expect((bodyOf(unitOf(tree, 'config')).f as JsonObject).slashCommands).toEqual([READABLE, NEWER_RECORD, 5, null])
        expect(assemble(tree).slashCommands).toEqual([READABLE, NEWER_RECORD, 5, null])
    })

    test('G: a container that is not an array comes back as stored', () => {
        const container: JsonObject = { v: 9, future: { rows: ['x'] } }
        expect(assemble(encodeWith(withCommands(container))).slashCommands).toEqual(container)
    })

    test('G: an empty array stays an empty array, and an absent field stays absent', () => {
        expect(assemble(encodeWith(withCommands([]))).slashCommands).toEqual([])
        expect(Object.hasOwn(assemble(encodeWith(buildSmall(2))), 'slashCommands')).toBe(false)
    })
})

describe('T5.15 the manifest of a profile with custom slash commands', () => {
    test('G: no requirement token is written for the field, whatever it holds, and KNOWN_REQ is unchanged', () => {
        const base = encodeWith(buildSmall(2)).manifest.req
        for (const value of [[READABLE], [READABLE, NEWER_RECORD], [], { v: 9 }]) {
            expect(encodeWith(withCommands(value)).manifest.req).toEqual(base)
        }
        expect([...KNOWN_REQ].sort()).toEqual(['chat-alt', 'chat-alt-shared', 'task-presets', 'module-buckets', 'utility-workspaces', 'chat-drafts', 'utility-conversations', 'skill-library', 'mcp-servers'].sort())
    })
})
