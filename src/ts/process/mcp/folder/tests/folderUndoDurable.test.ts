/**
 * The journal's durable route (#1269, T6-3b, J13): the real Tauri files store under the real journal. Every key under
 * `consent/folder-undo/` must reach `write_durable` (the header key) and never the plugin's atomic write, while the folder
 * bindings keep the plain write. The invoke mock and the file system are fakes: a pass is not evidence about the native
 * durable command, which has its own Rust tests. Synthetic data only.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const fakeFs = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true }))
const fakePaths = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriPathFake')).createFakeTauriPaths())
const invokeMock = vi.hoisted(() => vi.fn())

vi.mock('@tauri-apps/plugin-fs', () => fakeFs.module)
vi.mock('@tauri-apps/api/path', () => fakePaths.pathModule)
vi.mock('@tauri-apps/api/core', () => ({ ...fakePaths.coreModule, invoke: invokeMock }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/ts/storage/store/appStore', async () => {
    const { createTauriFilesStore } = await import('src/ts/storage/store/tauriFilesStore')
    const store = createTauriFilesStore({ platform: 'posix' })
    return { getAppStore: async () => store }
})

import { createHash } from 'node:crypto'
import { DURABLE_KEY_HEADER, DURABLE_WRITE_COMMAND } from 'src/ts/storage/tauriDurableWrite'
import { bindFolder, resetFolderConsentForTests } from '../folderConsent'
import { journaledWrite, resetFolderUndoForTests, settleFolderJournalForTests } from '../folderUndo'
import { FOLDER_UNDO_BLOB_PREFIX, FOLDER_UNDO_INDEX_KEY } from '../folderUndoPlan'
import { FolderWriteFake } from './folderWriteFake'
import { defaultFolderReply, RejectWith } from './folderWire'

const CANON = '/work/proj'
const BINDINGS_KEY = 'consent/folder-bindings.json'
const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const enc = (text: string) => new TextEncoder().encode(text)

let folderFake: FolderWriteFake
const durableKeys: string[] = []

beforeEach(() => {
    fakeFs.reset()
    invokeMock.mockReset()
    durableKeys.length = 0
    folderFake = new FolderWriteFake(CANON)
    invokeMock.mockImplementation(async (cmd: string, args: unknown, options?: { headers?: Record<string, string> }) => {
        if (cmd === DURABLE_WRITE_COMMAND) {
            const key = decodeURIComponent(options?.headers?.[DURABLE_KEY_HEADER] ?? '')
            durableKeys.push(key)
            fakeFs.plant(key, (args as Uint8Array).slice())
            return { flushed: true }
        }
        if (cmd.startsWith('folder_')) {
            const answer = cmd === 'folder_write' || cmd === 'folder_hash' || cmd === 'folder_move' || cmd === 'folder_delete'
                ? folderFake.reply(cmd, args, options)
                : defaultFolderReply(cmd)
            if (answer instanceof RejectWith) {
                throw answer.value
            }
            return answer
        }
        return undefined
    })
    resetFolderConsentForTests()
    resetFolderUndoForTests()
})

describe('the journal keys reach the durable command through the store (J13)', () => {
    test('a journaled replace writes its copy and index through write_durable and never through the plain write', async () => {
        folderFake.file('a.md', 'old')
        const result = await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r1', canon: CANON, undo: 'keep', signal: new AbortController().signal,
            op: { op: 'replace', rel: 'a.md', bytes: enc('new'), preHash: sha('old'), preImage: enc('old') },
        })
        expect(result).toMatchObject({ ok: true, settled: true })
        await settleFolderJournalForTests()
        expect(durableKeys.some((key) => key.startsWith(FOLDER_UNDO_BLOB_PREFIX))).toBe(true)
        expect(durableKeys.filter((key) => key === FOLDER_UNDO_INDEX_KEY).length).toBeGreaterThanOrEqual(2)
        expect(durableKeys.every((key) => key.startsWith('consent/folder-undo/'))).toBe(true)
        const plainKeys = fakeFs.writeLog.map((write: { path: string }) => write.path)
        expect(plainKeys.filter((path: string) => path.includes('folder-undo'))).toEqual([])
        expect(JSON.stringify(fakeFs.renameLog)).not.toContain('folder-undo')
    })

    test('the folder bindings keep the plain atomic write', async () => {
        const bound = await bindFolder('ws1', CANON)
        expect(bound.ok).toBe(true)
        expect(durableKeys).not.toContain(BINDINGS_KEY)
        expect(fakeFs.files.has(BINDINGS_KEY)).toBe(true)
        expect(invokeMock.mock.calls.filter((call) => call[0] === DURABLE_WRITE_COMMAND)).toEqual([])
    })
})
