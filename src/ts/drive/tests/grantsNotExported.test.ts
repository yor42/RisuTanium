// @vitest-environment jsdom
/**
 * The saved "always for this workspace" grants are device-local (MC-3371): neither export format carries them. A grant is
 * saved through the real grants store into a store2 page's byte store, then the real `SaveLocalBackup` writes a `.bin`, and
 * the real `.rtb` writer writes a file from the page's own units and the real side-store readers. No exported entry names
 * the consent key, and neither the workspace id nor the tool of the grant appears in any entry or in the decoded database.
 *
 * Compatibility guard: it passes on the base (no grants existed there) and after; it turns red only when a writer starts
 * carrying the consent key. Harness: the save-loop world of `mcpStdioBinRoundTrip.svelte.test.ts` over an in-memory store2
 * backend; a pass says nothing about the Tauri or Node backends or about an upstream build opening the file.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, settled, sleepReal, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { FakeLockManagerCore, FakeTabLockManagerView } from 'src/ts/storage/tests/fakeWebLocks'
import { exportClosure } from 'src/ts/storage/store2/rtb/exportClosure'
import type { Store2Session } from 'src/ts/storage/store2/session'
import type { Database } from 'src/ts/storage/database.svelte'
import { writeRtbFile } from './rtb/rtbRestoreFixtures'

vi.setConfig({ testTimeout: 60_000 })

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock('localforage', () => {
    const instance = () => ({
        getItem: async () => null,
        setItem: async () => { },
        removeItem: async () => { },
        keys: async () => [],
        length: async () => 0,
        key: async () => null,
        iterate: async () => undefined,
        clear: async () => { },
    })
    return { default: { createInstance: instance, config: () => { }, setDriver: async () => { }, ready: async () => { } } }
})

const worlds = createWorldKit({
    parked: h.parked,
    getDb: () => h.db,
    setDb: (db) => { h.db = db },
    nextId: () => ++h.worldCount,
})

const originalLocks = Object.getOwnPropertyDescriptor(window.navigator, 'locks')

// msgpackr 1.10.1 passes a length past the buffer's end to `Buffer.prototype.utf8Write` for a string of 64 or more
// characters, which the Node running the tests rejects; the browser build has no `Buffer`. Clamping changes no byte written.
interface Utf8Writer {
    utf8Write(this: Uint8Array, text: string, position: number, length: number): number
}
const utf8WriterProto = Buffer.prototype as unknown as Utf8Writer
const nativeUtf8Write = utf8WriterProto.utf8Write

beforeAll(() => {
    utf8WriterProto.utf8Write = function (text, position, length) {
        return nativeUtf8Write.call(this, text, position, Math.min(length, this.length - position))
    }
    class FakeChannel {
        onmessage: ((event: { data: unknown }) => void) | null = null
        constructor(public name: string) { h.channels.push(this) }
        postMessage(data: unknown) { h.broadcasts.push(data) }
        close() { }
    }
    Object.defineProperty(window, 'BroadcastChannel', { value: FakeChannel, configurable: true, writable: true })
    Object.defineProperty(globalThis, 'BroadcastChannel', { value: FakeChannel, configurable: true, writable: true })
})

afterAll(() => { utf8WriterProto.utf8Write = nativeUtf8Write })

beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    h.broadcasts.length = 0
    h.channels.length = 0
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
    vi.doMock('src/ts/stores.svelte', async () => {
        const { proxy } = await import('svelte/internal/client')
        const { writable } = await import('svelte/store')
        return {
            DBState: proxy({ db: {} as Record<string, unknown> }),
            selectedCharID: writable(-1),
            selIdState: { selId: -1 },
            alertStore: writable({ type: 'none', msg: '' }),
            MobileGUI: writable(false),
            botMakerMode: writable(false),
            loadedStore: writable(false),
            LoadingStatusState: { text: '' },
            ReloadGUIPointer: writable(0),
            bodyIntercepterStore: writable(null),
            savingStoppedReason: writable(''),
            frozenSaveKeysStore: writable([]),
            hotReloading: [] as string[],
        } as unknown as typeof import('src/ts/stores.svelte')
    })
    vi.doMock('src/ts/process/coldstorage.svelte', async () => ({
        getColdStorageItem: vi.fn(),
        getColdStorageBackupKey: (await import('src/ts/process/coldstorageData')).getColdStorageBackupKey,
        readColdStorageItem: async () => ({ status: 'missing' }),
        setColdStorageItem: vi.fn(async () => false),
        collectColdStorageBackupPayloads: vi.fn(async () => ({ payloads: [], missingKeys: [], invalidKeys: [] })),
        confirmIncompleteColdStorageOperation: vi.fn(async () => true),
        isColdStorageBackupData: vi.fn(() => false),
    }))
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'debug').mockImplementation(() => { })
})

afterEach(() => {
    worlds.parkAll()
    vi.restoreAllMocks()
    if (originalLocks) {
        Object.defineProperty(window.navigator, 'locks', originalLocks)
    } else {
        Object.defineProperty(window.navigator, 'locks', { value: undefined, configurable: true })
    }
})

interface BinEntry { name: string, data: Uint8Array }

/** The `.bin` container: `[nameLength][name][dataLength][data]` per entry, lengths little-endian u32. */
function parseEntries(bytes: Uint8Array): BinEntry[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const entries: BinEntry[] = []
    let offset = 0
    while (offset + 4 <= bytes.length) {
        const nameLength = view.getUint32(offset, true)
        offset += 4
        const name = new TextDecoder().decode(bytes.subarray(offset, offset + nameLength))
        offset += nameLength
        const dataLength = view.getUint32(offset, true)
        offset += 4
        entries.push({ name, data: bytes.slice(offset, offset + dataLength) })
        offset += dataLength
    }
    return entries
}

function concat(parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
    let offset = 0
    for (const part of parts) {
        out.set(part, offset)
        offset += part.length
    }
    return out
}

const WORKSPACE_ID = 'ws-grant-marker-7f3a91'
const TOOL = 'write_file'
const GRANTS_KEY = 'consent/workspace-tool-grants.json'
const AUDIT_KEY = 'consent/tool-audit.json'
const AUDIT_TOOL = 'audit-canary-tool-4c1d'

const FOLDER_WORKSPACE_ID = 'ws-folder-marker-5b2e08'
const FOLDER_CANON = 'C:\\canary-folder-root-8e41c7'
const FOLDER_CONSENT_FILE = 'consent/folder-bindings.json'
const FOLDER_LABEL = 'label-canary-2d9f40'

const SCRIPT_WORKSPACE_ID = 'ws-script-marker-3c8d17'
const SCRIPT_SOURCE_MARKER = 'script-canary-7f31'
const SCRIPT_APPROVALS_FILE = 'consent/script-approvals.json'
const SCRIPT_HASH = '931b725c0952f3f44273d527d98dfde14d8b9e93ae8389759bba6442c824a82f'
const SCRIPT_APPROVAL_BYTES = `{"v":1,"approvals":{"${SCRIPT_WORKSPACE_ID}":{"aaaaaaaa":{"hash":"${SCRIPT_HASH}","at":1700000000000}}}}`
const READ_GRANTS_FILE = 'consent/appdata-read-grants.json'
const READ_ASSISTANT_ID = 'as-read-marker-9d2c41'
const READ_CHARACTER_ID = 'cha-read-marker-1f6b83'
const READ_GRANT_BYTES = `{"v":1,"assistants":{"${READ_ASSISTANT_ID}":{"${READ_CHARACTER_ID}":{"at":1700000000000,"epoch":""}}}}`
const PAUSES_FILE = 'consent/tool-pauses.json'
const PAUSE_PATH = 'canary-pause-path-6a02'
const PAUSE_BYTES = `{"v":1,"items":{"pause-canary-key":{"state":"waiting","pause":{"ask":{"args":"{\\"path\\":\\"${PAUSE_PATH}\\"}"}}}}}`
const RUNNER_PLUGINS_FILE = 'consent/runner-plugins.json'
const RUNNER_PLUGIN_NAME = 'runner-plugin-canary-52e8'
const RUNNER_PLUGINS_BYTES = `{"v":1,"plugins":{"${SCRIPT_HASH}":{"name":"${RUNNER_PLUGIN_NAME}","at":1700000000000,"permissions":["provider"],"edits":false}}}`
const SCRIPT_CONFIG = {
    v: 1,
    scripts: {
        v: 1,
        entries: [{
            id: 'aaaaaaaa',
            name: 'add_two',
            description: 'Adds two numbers.',
            input: { type: 'object', properties: { a: { type: 'number', description: 'First' }, b: { type: 'number' } }, required: ['a', 'b'] },
            source: `-- ${SCRIPT_SOURCE_MARKER}\nlocal args = ...\nreturn args.a + args.b\n`,
            at: 1700000000000,
        }],
    },
}

async function exportsWithAGrant(options: { folder?: boolean, scripts?: boolean, reads?: boolean, pauses?: boolean, plugins?: boolean } = {}) {
    const locks = new FakeLockManagerCore()
    Object.defineProperty(window.navigator, 'locks', { value: new FakeTabLockManagerView(locks, 'this'), configurable: true })
    h.db = makeDb('base', ['alpha'])
    const k: Store2Kit = await startStore2({ db: h.db as unknown as Database })
    const w: World = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Record<string, unknown>
    const bootActive = await import('src/ts/storage/store2/bootActive')
    bootActive.setStore2BootSession({ kind: 'tauri', backend: k.counted.backend, committer: k.committer } as unknown as Store2Session)
    w.pageMode.setPageStorageMode({ kind: 'store2' })
    const alert = await import('src/ts/alert')
    vi.spyOn(alert.alertStore, 'set').mockImplementation(() => { })
    w.start()
    await sleepReal(150)
    await settled(w)

    const { addToolGrant } = await import('src/ts/process/mcp/toolGrants')
    expect(await addToolGrant(WORKSPACE_ID, 'internal:workspace', TOOL)).toBe(true)
    const { getAppStore } = await import('src/ts/storage/store/appStore')
    const store = await getAppStore()
    expect(await store.has(GRANTS_KEY)).toBe(true)
    if (options.folder === true) {
        const { bindFolder } = await import('src/ts/process/mcp/folder/folderConsent')
        expect(await bindFolder(FOLDER_WORKSPACE_ID, FOLDER_CANON)).toEqual({ ok: true, persisted: true })
        expect(await store.has(FOLDER_CONSENT_FILE)).toBe(true)
        const stored = (stores.DBState as { db: Database }).db
        stored.utilityWorkspaces = [{ id: FOLDER_WORKSPACE_ID, name: 'Folder canary', createdAt: 1, files: [] }]
        const { setWorkspaceFolderLabel } = await import('src/ts/process/utility/workspace/workspaceConfig')
        expect(setWorkspaceFolderLabel(FOLDER_WORKSPACE_ID, FOLDER_LABEL)).toEqual({ ok: true })
        // The record the writer produced carries the label only, in the v1 shape.
        expect(JSON.parse(JSON.stringify(stored.utilityWorkspaces?.[0].config))).toEqual({ v: 1, folder: { v: 1, label: FOLDER_LABEL } })
    }

    if (options.scripts === true) {
        // Raw bytes and a raw record, so this leg names no script module and runs against any build.
        await store.write(SCRIPT_APPROVALS_FILE, new TextEncoder().encode(SCRIPT_APPROVAL_BYTES), 'unconditional')
        expect(await store.has(SCRIPT_APPROVALS_FILE)).toBe(true)
        const scriptStored = (stores.DBState as { db: Database }).db
        scriptStored.utilityWorkspaces = [{ id: SCRIPT_WORKSPACE_ID, name: 'Script canary', createdAt: 1, files: [], config: SCRIPT_CONFIG as unknown as NonNullable<Database['utilityWorkspaces']>[number]['config'] }]
        // The canary is in the page's record before the export, so the assertions below cannot pass because a harness change dropped it.
        expect(JSON.parse(JSON.stringify(scriptStored.utilityWorkspaces?.[0].config))).toEqual(SCRIPT_CONFIG)
    }

    if (options.reads === true) {
        await store.write(READ_GRANTS_FILE, new TextEncoder().encode(READ_GRANT_BYTES), 'unconditional')
        expect(await store.has(READ_GRANTS_FILE)).toBe(true)
    }

    if (options.pauses === true) {
        await store.write(PAUSES_FILE, new TextEncoder().encode(PAUSE_BYTES), 'unconditional')
        expect(await store.has(PAUSES_FILE)).toBe(true)
    }

    if (options.plugins === true) {
        await store.write(RUNNER_PLUGINS_FILE, new TextEncoder().encode(RUNNER_PLUGINS_BYTES), 'unconditional')
        expect(await store.has(RUNNER_PLUGINS_FILE)).toBe(true)
    }

    const { appendAudit, flushAudit, resetToolAuditForTests } = await import('src/ts/process/mcp/toolAudit')
    resetToolAuditForTests()
    appendAudit({ dec: 'once', src: 'dialog', cap: 'workspace-write', tool: AUDIT_TOOL, url: 'internal:workspace', ws: WORKSPACE_ID })
    await flushAudit()
    expect(await store.has(AUDIT_KEY)).toBe(true)

    const streamSaver = (await import('src/ts/vendor/streamSaver')).default
    const written: Uint8Array[] = []
    vi.spyOn(streamSaver, 'createWriteStream').mockImplementation((() => ({
        ready: Promise.resolve(),
        writable: { getWriter: () => ({ write: async (chunk: Uint8Array) => { written.push(chunk.slice()) }, close: async () => { } }) },
    })) as never)
    const { SaveLocalBackup } = await import('src/ts/drive/backuplocal')
    await SaveLocalBackup({ mode: 'inline' })
    const bin = parseEntries(concat(written))
    const database = bin.find((entry) => entry.name === 'database.risudat')
    if (database === undefined) {
        throw new Error('The export holds no database entry.')
    }
    const { decodeRisuSave } = await import('src/ts/storage/risuSave')
    const databaseText = JSON.stringify(await decodeRisuSave(database.data))

    const unitStore = new Map<string, Uint8Array>()
    const closure = await exportClosure(k.counted.memory, { onUnits: async (batch) => { for (const unit of batch) { unitStore.set(unit.key, unit.bytes) } } })
    const { readSideStores } = await import('src/ts/drive/rtb/sideStores')
    const sides = await readSideStores()
    const rtb = (await writeRtbFile({
        world: { store: unitStore, manifestKey: closure.manifestKey, refsByRow: new Map(closure.refRows.map((row) => [row, []])) },
        sides,
    })).bytes
    return { bin, databaseText, rtb, sideIds: Object.keys(sides) }
}

describe('the saved tool grants are in neither export format', () => {
    test('the plugins allowed on the server are in neither export: no entry names their key or holds their name', async () => {
        const result = await exportsWithAGrant({ plugins: true })
        const latin1 = new TextDecoder('latin1')

        expect(result.bin.length).toBeGreaterThan(0)
        for (const marker of ['runner-plugins', RUNNER_PLUGIN_NAME]) {
            for (const entry of result.bin) {
                expect(entry.name, marker).not.toContain(marker)
                expect(latin1.decode(entry.data), `${entry.name} ${marker}`).not.toContain(marker)
            }
            expect(result.databaseText, marker).not.toContain(marker)
            expect(latin1.decode(result.rtb), marker).not.toContain(marker)
        }
    })

    test('the waiting calls of paused runs are in neither export: no entry names their key or holds their path', async () => {
        const result = await exportsWithAGrant({ pauses: true })
        const latin1 = new TextDecoder('latin1')

        expect(result.bin.length).toBeGreaterThan(0)
        for (const entry of result.bin) {
            expect(entry.name).not.toContain('tool-pauses')
            for (const marker of ['tool-pauses', PAUSE_PATH, 'pause-canary-key']) {
                expect(latin1.decode(entry.data), `${entry.name} ${marker}`).not.toContain(marker)
            }
        }
        for (const marker of ['tool-pauses', PAUSE_PATH, 'pause-canary-key']) {
            expect(result.databaseText, marker).not.toContain(marker)
            expect(latin1.decode(result.rtb), marker).not.toContain(marker)
        }
    })

    test('a .bin export and an .rtb file name no consent key and hold neither the workspace id nor the tool of the grant', async () => {
        const result = await exportsWithAGrant()
        const latin1 = new TextDecoder('latin1')

        expect(result.bin.length).toBeGreaterThan(0)
        for (const entry of result.bin) {
            expect(entry.name).not.toContain('consent')
            expect(latin1.decode(entry.data)).not.toContain('consent/')
            expect(latin1.decode(entry.data)).not.toContain(WORKSPACE_ID)
            expect(latin1.decode(entry.data)).not.toContain(AUDIT_TOOL)
        }
        expect(result.databaseText).not.toContain(WORKSPACE_ID)
        expect(result.databaseText).not.toContain('workspace-tool-grants')

        const rtbText = latin1.decode(result.rtb)
        expect(result.rtb.length).toBeGreaterThan(0)
        expect(rtbText).not.toContain('consent/')
        expect(rtbText).not.toContain('workspace-tool-grants')
        expect(rtbText).not.toContain(WORKSPACE_ID)
        expect(result.sideIds.join(',')).not.toContain('grant')
        expect(rtbText).not.toContain('tool-audit')
        expect(rtbText).not.toContain(AUDIT_TOOL)
        expect(result.databaseText).not.toContain(AUDIT_TOOL)
        expect(result.sideIds.join(',')).not.toContain('audit')
    })

    test('(F16c) a bound folder is in neither export: no entry names the folder consent key, holds the canon or the workspace id', async () => {
        const result = await exportsWithAGrant({ folder: true })
        const latin1 = new TextDecoder('latin1')
        const utf8 = new TextDecoder()
        const absent = [FOLDER_CANON, 'canary-folder-root-8e41c7', FOLDER_WORKSPACE_ID, 'folder-bindings']

        expect(result.bin.length).toBeGreaterThan(0)
        for (const entry of result.bin) {
            for (const marker of absent) {
                expect(latin1.decode(entry.data), `${entry.name} ${marker}`).not.toContain(marker)
                expect(utf8.decode(entry.data), `${entry.name} ${marker}`).not.toContain(marker)
            }
            expect(entry.name).not.toContain('folder-bindings')
        }
        for (const marker of absent) {
            expect(result.databaseText, marker).not.toContain(marker)
            expect(latin1.decode(result.rtb), marker).not.toContain(marker)
        }
        expect(result.sideIds.join(',')).not.toContain('folder')
        // The .bin carries no workspace, so not even the label travels in it.
        for (const entry of result.bin) {
            expect(latin1.decode(entry.data), entry.name).not.toContain(FOLDER_LABEL)
        }
        expect(result.databaseText).not.toContain(FOLDER_LABEL)
    })

    test('(CG, raw bytes) a script approval and a workspace with a scripts block are in neither export: no entry names the approvals key or holds the workspace id, the source or the hash', async () => {
        const result = await exportsWithAGrant({ scripts: true })
        const latin1 = new TextDecoder('latin1')
        const utf8 = new TextDecoder()
        const absent = ['script-approvals', SCRIPT_WORKSPACE_ID, SCRIPT_SOURCE_MARKER, SCRIPT_HASH]

        expect(result.bin.length).toBeGreaterThan(0)
        for (const entry of result.bin) {
            for (const marker of absent) {
                expect(latin1.decode(entry.data), `${entry.name} ${marker}`).not.toContain(marker)
                expect(utf8.decode(entry.data), `${entry.name} ${marker}`).not.toContain(marker)
            }
            expect(entry.name).not.toContain('script-approvals')
        }
        for (const marker of absent) {
            expect(result.databaseText, marker).not.toContain(marker)
        }
        // The `.rtb` is built from the store2 units of the page before the canary workspace exists, so only the side sections
        // are guarded here: the approvals file is not a side section and no side section names it.
        const rtbText = latin1.decode(result.rtb)
        expect(result.rtb.length).toBeGreaterThan(0)
        expect(rtbText).not.toContain('script-approvals')
        expect(rtbText).not.toContain('consent/')
        expect(rtbText).not.toContain(SCRIPT_HASH)
        expect(result.sideIds.join(',')).not.toContain('script')
    })

    test('(CG, raw bytes) a remembered read permission is in neither export: no entry names its key or holds its assistant or character id', async () => {
        const result = await exportsWithAGrant({ reads: true })
        const latin1 = new TextDecoder('latin1')
        const absent = ['appdata-read-grants', READ_ASSISTANT_ID, READ_CHARACTER_ID]

        expect(result.bin.length).toBeGreaterThan(0)
        for (const marker of absent) {
            for (const entry of result.bin) {
                expect(entry.name).not.toContain(marker)
                expect(latin1.decode(entry.data), `${entry.name} ${marker}`).not.toContain(marker)
            }
            expect(result.databaseText, marker).not.toContain(marker)
            expect(latin1.decode(result.rtb), marker).not.toContain(marker)
        }
        expect(result.sideIds.join(',')).not.toContain('read')
    })
})
