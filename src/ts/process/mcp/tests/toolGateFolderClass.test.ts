/**
 * A real-folder write is asked every time and never remembered (#1265 S2a, TS-20). The capability table has no folder
 * client yet, so the class of the synthetic `internal:folder` tool is supplied by a stand-in for `toolCapability`'s two
 * class functions; the gate, the flags table and the grants store are the real ones.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        return h.answer
    }),
}))
vi.mock('../toolCapability', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../toolCapability')>()
    const folderClass = (url: string, name: string) => url === 'internal:folder' && name === 'folder_write'
    return {
        ...actual,
        baseCapability: (url: string, name: string) => folderClass(url, name) ? 'folder-write' : actual.baseCapability(url, name),
        classifyCapability: (url: string, name: string, args: unknown) => folderClass(url, name) ? 'folder-write' : actual.classifyCapability(url, name, args),
    }
})

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { hasToolGrant as hasGrant, resetToolGrantsForTests } from '../toolGrants'
import { capabilityFlags } from '../toolCapability'

let store: MemoryByteStore

function folderLoop() {
    const loop = newToolLoop(null)
    loop.workspace = { id: 'ws1' }
    loop.folder = { workspaceId: 'ws1' }
    loop.advertised = new Set([advertisedToolKey('folder_write', 'internal:folder')])
    return loop
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.asked.length = 0
    h.answer = 'once'
    resetToolGrantsForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1' }] } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('folder-write', () => {
    test('its flags allow no always, no elevation and no auto-approval', () => {
        expect(capabilityFlags('folder-write')).toMatchObject({ prompt: true, always: false, elevate: false, autoApprove: false })
    })

    test('every call asks, and the dialog never offers always', async () => {
        const loop = folderLoop()
        for (let i = 0; i < 2; i++) {
            expect(await authorizeToolCall('folder_write', { path: 'a.txt' }, { mcpURL: 'internal:folder', toolLoop: loop })).toBeNull()
        }

        expect(h.asked).toHaveLength(2)
        for (const request of h.asked) {
            expect(request.view?.offerAlways ?? false).toBe(false)
        }
    })

    test('an always answer is a denial and writes no grant', async () => {
        h.answer = 'always'

        const result = await authorizeToolCall('folder_write', { path: 'a.txt' }, { mcpURL: 'internal:folder', toolLoop: folderLoop() })

        expect(result?.[0]).toMatchObject({ text: 'Denied by the user: folder_write' })
        expect(await hasGrant('ws1', 'internal:folder', 'folder_write', 'folder-write')).toBe(false)
        expect(store.writes).toEqual([])
    })
})
