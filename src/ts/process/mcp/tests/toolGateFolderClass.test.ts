// @vitest-environment happy-dom
/**
 * A real-folder write asks every time while nothing is allowed, and a delete asks every time and is never remembered (#1265 S2a,
 * TS-20; the file-changes tier of #2411 is in toolGateFolderTier.test.ts). The capability table, the gate, the flags table, the
 * grants store and the folder consent are the real ones; the folder commands are answered at the invoke wire.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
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

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { hasToolGrant as hasGrant, resetToolGrantsForTests } from '../toolGrants'
import { capabilityFlags } from '../toolCapability'
import { bindFolder, resetFolderConsentForTests } from '../folder/folderConsent'
import { installFolderWire, type FolderWire } from '../folder/tests/folderWire'
import { FolderWriteFake } from '../folder/tests/folderWriteFake'

const CANON = 'C:\\work\\canon-root'
let store: MemoryByteStore
let fw: FolderWire

function folderLoop() {
    const loop = newToolLoop(null)
    loop.workspace = { id: 'ws1' }
    loop.folder = { workspaceId: 'ws1', canon: CANON }
    loop.advertised = new Set([advertisedToolKey('folder_write', 'internal:folder')])
    return loop
}

beforeEach(async () => {
    store = createMemoryByteStore()
    h.store = store
    h.asked.length = 0
    h.answer = 'once'
    resetToolGrantsForTests()
    resetFolderConsentForTests()
    fw = installFolderWire('windows')
    // The preview of a folder write reads the target, so each row reaches the dialog over a seeded folder.
    new FolderWriteFake(CANON).file('a.txt', 'x\n').attach(fw)
    DBState.db = { utilityWorkspaces: [{ id: 'ws1' }] } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
    await bindFolder('ws1', CANON)
    store.writes.length = 0
})

afterEach(() => {
    fw.uninstall()
})

describe('folder-write', () => {
    test('its flags allow always and this reply, never auto-approval, and require the log entry', () => {
        expect(capabilityFlags('folder-write')).toMatchObject({ prompt: true, always: true, elevate: true, autoApprove: false, auditRequired: true })
    })

    test('with nothing allowed every call asks and shows its card', async () => {
        const loop = folderLoop()
        for (let i = 0; i < 2; i++) {
            expect(await authorizeToolCall('folder_write', { path: 'a.txt', text: 'x' }, { mcpURL: 'internal:folder', toolLoop: loop })).toBeNull()
        }

        expect(h.asked).toHaveLength(2)
        for (const request of h.asked) {
            expect(request.view?.folder).toBeDefined()
        }
        expect(store.writes).toEqual([])
    })

    test.each([
        ['folder_write', { path: 'a.txt', text: 'x' }],
        ['folder_edit', { path: 'a.txt', old_text: 'x', new_text: 'y' }],
        ['folder_move', { from: 'a.txt', to: 'b.txt' }],
    ])('(CG) %s asks every time while nothing is allowed', async (name, args) => {
        const loop = folderLoop()
        loop.advertised = new Set([advertisedToolKey(name, 'internal:folder')])
        expect(await authorizeToolCall(name, { ...args }, { mcpURL: 'internal:folder', toolLoop: loop })).toBeNull()
        expect(await authorizeToolCall(name, { ...args }, { mcpURL: 'internal:folder', toolLoop: loop })).toBeNull()
        expect(h.asked).toHaveLength(2)
    })

    test('(CG) folder_delete is not of the tier: flags, no offers and an always answer is a denial with no grant', async () => {
        expect(capabilityFlags('folder-delete')).toMatchObject({ prompt: true, always: false, elevate: false, autoApprove: false })
        const loop = folderLoop()
        loop.advertised = new Set([advertisedToolKey('folder_delete', 'internal:folder')])
        const args = { path: 'a.txt' }
        expect(await authorizeToolCall('folder_delete', args, { mcpURL: 'internal:folder', toolLoop: loop })).toBeNull()
        expect(await authorizeToolCall('folder_delete', args, { mcpURL: 'internal:folder', toolLoop: loop })).toBeNull()
        expect(h.asked).toHaveLength(2)
        expect(h.asked.every(request => !(request.view?.offerAlways ?? false) && !(request.view?.offerRun ?? false))).toBe(true)

        h.answer = 'always'
        const result = await authorizeToolCall('folder_delete', args, { mcpURL: 'internal:folder', toolLoop: loop })
        expect(result?.[0]).toMatchObject({ text: 'Denied by the user: folder_delete' })
        expect(await hasGrant('ws1', 'internal:folder', 'folder_delete', 'folder-delete')).toBe(false)
        expect(store.writes).toEqual([])
    })
})
