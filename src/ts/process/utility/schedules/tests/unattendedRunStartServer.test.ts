// @vitest-environment node
/**
 * The folder row of a scheduled run against the real Node server entry (MC-16536, MC-16538): a paired runner asks it with its own
 * key, and a workspace location the server could not use at its start is reported. REAL: the server process, `unattendedLoopFor`
 * and the folder resolution. FAKE: the page modules that read a window when loaded.
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { LoopRun } from '../scheduledRun'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
// Loading these reads the page's window; the run's folder path uses none of them, and every request carries its own auth.
vi.mock('src/ts/process/utility/pureToolsGate', () => ({ pureToolsAllowed: () => false }))
vi.mock('src/ts/globalApi.svelte', () => ({ requestSaveNow: vi.fn() }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isMobile: false }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(), waitAlert: vi.fn() }))
vi.mock('src/ts/util', () => ({ base64url: vi.fn(), getKeypairStore: vi.fn(), saveKeypairStore: vi.fn() }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { setNodeCapsSourceForTests } from 'src/ts/storage/nodeStorage'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { setNodeFolderSourceForTests } from 'src/ts/process/mcp/folder/folderBackendNode'
import { resetFolderConsentForTests } from 'src/ts/process/mcp/folder/folderConsent'
import { startNodeServer } from 'src/ts/storage/tests/nodeServerFixture'
import { FAST_RUNNER_POLL, authedFetch, createKeyPair, loginAndPair } from 'src/ts/storage/tests/nodeScheduleKeys'
import { unattendedLoopFor } from '../unattendedRun'

const ASSISTANT = 'aaaaaaaa-1111-4111-8111-11111111111a'
const ROW = { tool: 'folder', cap: null, outcome: 'denied', reason: 'folder-missing', n: 1 }

beforeEach(() => {
    h.store = createMemoryByteStore()
    resetFolderConsentForTests()
    setPageStorageMode({ kind: 'store2' })
    Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
})

afterEach(() => {
    setNodeFolderSourceForTests()
    setNodeCapsSourceForTests()
    Reflect.deleteProperty(globalThis, '__NODE__')
    resetPageStorageModeForTests()
})

function runOf(files: boolean): LoopRun {
    return {
        id: 'r1', slot: '2026-12-19T11:55', slotAt: 1797681300000, mode: 'utility', conversationId: 'c1', assistantId: ASSISTANT, tokensLeft: null, policy: 'deny',
        signal: new AbortController().signal,
        copy: { id: 'p1', name: 'F', instructions: '', model: 'gpt4o', persona: '', connectionPin: null, parameterOverrides: {}, thinkingOverrides: {} } as unknown as LoopRun['copy'],
        request: async () => ({ type: 'fail', result: 'x' }),
        readAuth: async () => ({ tools: true, files }) as unknown as Awaited<ReturnType<LoopRun['readAuth']>>,
        usage: () => { },
        end: () => { },
    }
}

test('(NR) a workspace location refused at server start is reported for a run with file use, and only then', async () => {
    const server = await startNodeServer({ env: FAST_RUNNER_POLL })
    try {
        const runner = await createKeyPair()
        await loginAndPair(server.baseUrl, server.saveDir, runner)
        const seen: string[] = []
        // The page's requests, signed with the paired runner's key as the runner page signs them.
        const asRunner = async (url: string, init: RequestInit): Promise<Response> => {
            const path = new URL(url).pathname
            const response = await authedFetch(server.baseUrl, runner, init.method ?? 'GET', path, init.body === undefined ? undefined : JSON.parse(String(init.body)))
            seen.push(`${path} ${response.status}`)
            return response
        }
        const turn = async (on: boolean): Promise<number> => (await fetch(`${server.baseUrl}/api/workspace/${ASSISTANT}/switch`, {
            method: 'PUT', headers: { 'content-type': 'application/json', 'risu-auth': await server.authHeader() }, body: JSON.stringify({ on }),
        })).status
        const start = async (files = true) => {
            seen.length = 0
            // The capabilities answer is remembered, so the seam is set again before each run.
            setNodeCapsSourceForTests({ url: `${server.baseUrl}/api/caps`, authHeader: async () => '', fetch: asRunner })
            setNodeFolderSourceForTests({ origin: server.baseUrl, authHeader: async () => '', fetch: asRunner })
            const loop = (await unattendedLoopFor(runOf(files)))!
            return { rows: loop.report!().rows, folder: loop.tools!.some((tool) => tool.name === 'folder_read') }
        }

        expect(await start()).toEqual({ rows: [], folder: false })
        expect.soft(seen).toEqual(['/api/caps 200', '/api/workspace/fs/bound 200', '/api/workspace/fs/bound 200'])
        expect(await turn(true)).toBe(200)
        expect(await start()).toEqual({ rows: [], folder: true })
        expect(seen).toEqual(['/api/caps 200', '/api/workspace/fs/bound 200', '/api/workspace/fs/check 200'])

        // The location cannot be made at the next start, like a missing drive: its parent is an ordinary file.
        const block = join(server.saveDir, '..', 'gone')
        writeFileSync(block, 'x')
        await server.restart({ env: { ...FAST_RUNNER_POLL, RISU_WORKSPACE_ROOT: join(block, 'ws') } })
        expect(server.output()).toContain('Workspace root refused')
        expect(await start(false)).toEqual({ rows: [], folder: false })
        expect(seen).toEqual([])
        expect(await start()).toEqual({ rows: [ROW], folder: false })
        expect(seen).toEqual(['/api/caps 200', '/api/workspace/fs/bound 404'])
    } finally {
        await server.stop()
    }
}, 90_000)
