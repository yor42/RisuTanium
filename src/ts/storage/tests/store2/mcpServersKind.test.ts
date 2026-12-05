// @vitest-environment node
/**
 * The MCP servers in the store2 format: `utilityMcpServers` is a plain config field, and a store that has held a server
 * record carries the `mcp-servers` token, which is never lowered. The literal ('mcp-servers') is used where a reproducer must
 * fail on a base that has no such token. Labels: R reproducer (fails on the base), G guard (passes before and after).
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
import { assembleDatabase, previousFrom, type EncodedTree } from 'src/ts/storage/store2/codec'
import { KNOWN_REQ, parseManifest, type Manifest } from 'src/ts/storage/store2/format'
import { WRITER_SHAPED, cloned } from 'src/ts/process/mcp/library/tests/mcpServerFixtures'
import { asDatabase, bodyOf, buildSmall, encodeWith, seededEnv, unitOf, type Obj } from './codecFixtures'

const TOKEN = 'mcp-servers'

const RECORD = (): JsonObject => cloned(WRITER_SHAPED) as unknown as JsonObject

function withServers(value: unknown, extra: Obj = {}): Database {
    return asDatabase({ ...buildSmall(2) as unknown as Obj, utilityMcpServers: value, ...extra })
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

describe('T5 the mcp-servers requirement token', () => {
    test('R: a server record writes the token, and the list is a config field', () => {
        const tree = encodeWith(withServers([RECORD()]))
        expect(tree.manifest.req).toContain(TOKEN)
        expect((bodyOf(unitOf(tree, 'config')).f as JsonObject).utilityMcpServers).toEqual([RECORD()])
        expect(assemble(tree).utilityMcpServers).toEqual([RECORD()])
    })

    test('R: the token is in the key set, so a build that knows it reads the manifest', () => {
        expect(KNOWN_REQ.has(TOKEN)).toBe(true)
        const tree = encodeWith(withServers([RECORD()]))
        const parsed = parseManifest(JSON.parse(JSON.stringify(tree.manifest)))
        expect(parsed.status).toBe('ok')
        expect(parsed.status === 'ok' && parsed.value.req).toContain(TOKEN)
    })

    test('G: a manifest that also lists a token this build does not know is too-new, so an older build stays read-only', () => {
        const tree = encodeWith(withServers([RECORD()]))
        const future = JSON.parse(JSON.stringify(tree.manifest)) as Manifest
        future.req = [TOKEN, 'mcp-servers-next']
        expect(parseManifest(future as unknown as JsonObject).status).toBe('too-new')
    })

    test('R: a container that is not an array counts as present and writes the token', () => {
        expect(encodeWith(withServers({ v: 2, future: ['x'] })).manifest.req).toContain(TOKEN)
    })

    test('G: an empty array and an absent field write no token', () => {
        expect(encodeWith(withServers([])).manifest.req).not.toContain(TOKEN)
        expect(encodeWith(buildSmall(2)).manifest.req).not.toContain(TOKEN)
    })

    test('R: the token is never lowered by a later write, whether the list empties or the field goes', () => {
        const first = encodeWith(withServers([RECORD()]))
        const emptied = encodeWith(withServers([]), { previous: previousFrom(first), seq: 2, env: seededEnv(2) })
        expect(emptied.manifest.req).toContain(TOKEN)
        const gone = encodeWith(buildSmall(2), { previous: previousFrom(emptied), seq: 3, env: seededEnv(3) })
        expect(gone.manifest.req).toContain(TOKEN)
    })
})
