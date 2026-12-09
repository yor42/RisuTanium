/**
 * A workspace's `config` (and its deny entries) is plain data inside the workspace record, so a build that cannot read it
 * must carry it whole (T2, T46; compatibility guards that pass before and after the config code exists, because the
 * encoder never looked inside `ws`). Three legs over the real producer: the store2 save and a rename after it, the `.bin`
 * import of a store2 page (which keeps the page's workspaces by value, tree and stream arms), and the full `.rtb` export
 * and restore. The fixtures are a future config version with unknown keys, deny entries a current build cannot parse, a
 * reserved key and a workspace with no config at all, which must stay without a `config` key.
 *
 * The `.bin` leg runs over the real, unmocked `saveDb()` store2 loop in a world of its own against an in-memory store2
 * backend, as `workspaceImport.test.ts` does; a mocked success here is not evidence of native backend behaviour.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, nextCommit, settled, sleepReal, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { FakeLockManagerCore, FakeTabLockManagerView } from 'src/ts/storage/tests/fakeWebLocks'
import { assembleDatabase } from 'src/ts/storage/store2/codec'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import type { Store2Session } from 'src/ts/storage/store2/session'
import type { Committer } from 'src/ts/storage/store2/commit'
import type { Database } from 'src/ts/storage/database.svelte'
import { omittedTailsOf, planRestore } from 'src/ts/storage/store2/rtb/restoreBuild'
import * as kitCommit from 'src/ts/storage/store2/commit'
import { assembleStore, captureExport, commitRestore, rtbWorld } from './rtbFixtures'
import { buildSmall, type Obj } from './codecFixtures'

vi.setConfig({ testTimeout: 60_000 })

type ImportStreamModule = typeof import('src/ts/storage/store2/legacy/importStream')

const armBox = vi.hoisted(() => ({ arm: 'whole' as 'whole' | 'stream', verdicts: [] as string[] }))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

// The rtb fixtures reach the fence fixtures only through a re-export this file never uses; the fence fixtures need a node-only
// script URL that the window environment of the `.bin` leg cannot resolve.
vi.mock('src/ts/storage/tests/store2/fenceFixtures', () => ({ FENCE_BACKENDS: [], plantCommit: () => undefined }))

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

const worlds = createWorldKit({
    parked: h.parked,
    getDb: () => h.db,
    setDb: (db) => { h.db = db },
    nextId: () => ++h.worldCount,
})

type Entry = Record<string, unknown>

const originalLocks = Object.getOwnPropertyDescriptor(window.navigator, 'locks')

function file(id: string, path: string, text: string): Entry {
    return { id, path, text, size: new TextEncoder().encode(text).length, mtime: 5 }
}

/** What a current build cannot read and must carry: a future version, unparsable deny entries, reserved and unknown keys. */
function workspaces(): Entry[] {
    return [
        { id: 'w-future', name: 'Future', createdAt: 1, files: [file('f1', 'AGENTS.md', 'rules')], config: { v: 2, zz: [1], enabledSkills: 'later' } },
        {
            id: 'w-deny', name: 'Deny', createdAt: 2, files: [file('f2', 'a.md', '한국어')],
            config: {
                v: 1, additive: { n: [1, { deep: true }] }, enabledMcp: [{ id: 'm' }], hooks: [1], folder: { path: 'x' },
                enabledSkills: [{ src: 'zz', id: 'q', future: 1 }, { src: 'bundled', id: 'kept', hash: 'a'.repeat(64), at: 7 }],
                denyTools: [{ x: 1 }, 'future-class'], denyPaths: [5, '**/*.env'], presetId: 'p1', instructions: { agentsMd: false, extra: 1 },
            },
        },
        { id: 'w-none', name: 'None', createdAt: 3, files: [] },
        {
            id: 'w-hooks', name: 'Hooks', createdAt: 4, files: [],
            config: {
                v: 1, enabledSkills: [],
                hooks: {
                    v: 1, futureBlock: { k: [1, { deep: true }] },
                    rules: [
                        { id: 'abcd1234', label: 'No writes', on: 'before-tool-call', do: 'deny', when: { tools: ['write_file'] }, at: 1 },
                        { id: 'ctx00001', label: 'Note', on: 'run-start', do: 'context', text: '한국어 note', from: { preset: 'p', version: '1' }, at: 2 },
                        { id: 'newer001', label: 'Later', on: 'before-compaction', do: 'deny', futureKey: [1], at: 3 },
                    ],
                },
            },
        },
        {
            id: 'w-scripts', name: 'Scripts', createdAt: 5, files: [],
            config: {
                v: 1,
                scripts: {
                    v: 1, futureBlock: { k: [1, { deep: true }] },
                    entries: [
                        {
                            id: 'aaaaaaaa', name: 'add_two', description: 'Adds two numbers.',
                            input: { type: 'object', properties: { a: { type: 'number', description: 'First' }, b: { type: 'number' } }, required: ['a', 'b'] },
                            source: 'local args = ...\nreturn args.a + args.b\n', at: 1700000000000,
                        },
                        {
                            id: 'newer001', name: 'later', description: '한국어 note', input: { type: 'object', properties: {} },
                            source: 'return 1', at: 2, futureKey: [1, { deep: true }],
                        },
                    ],
                },
            },
        },
    ]
}

function expectSame(actual: unknown, expected: Entry[]): void {
    expect(actual).toEqual(expected)
    const list = actual as Entry[]
    expect(Object.hasOwn(list[2], 'config')).toBe(false)
    expect(list[0].config).toStrictEqual(expected[0].config)
    expect(list[1].config).toStrictEqual(expected[1].config)
    expect(list[3].config).toStrictEqual(expected[3].config)
    expect(list[4].config).toStrictEqual(expected[4].config)
}

describe('T2/T46 the full .rtb export and restore', () => {
    test('CG: the closure carries the config and deny entries whole and a restore assembles them deep-equal', async () => {
        const database = { ...JSON.parse(JSON.stringify(buildSmall(2))) as Obj, utilityWorkspaces: workspaces() }
        const world = await rtbWorld({ layout: 1, database })
        expectSame((assembleStore(world.store, world.manifestKey) as { utilityWorkspaces: unknown }).utilityWorkspaces, workspaces())
        const captured = await captureExport(await world.open())
        const restored = await commitRestore(planRestore({
            frames: captured.frames, root: captured.root, omitted: omittedTailsOf(captured.omitted), target: { legacyKeep: null, req: [] },
        }))
        expectSame((assembleStore(restored.units, restored.manifestKey) as { utilityWorkspaces: unknown }).utilityWorkspaces, workspaces())
        const boot = await readTreeBytes(restored.backend, restored.manifestKey)
        expect(boot.status).toBe('ok')
        expect(boot.status === 'ok' && boot.dropped).toBeUndefined()
        expect(boot.status === 'ok' && assembleDatabase(boot.tree.manifest, boot.tree.source).utilityWorkspaces).toEqual(workspaces())
    })
})

beforeAll(() => {
    class FakeChannel {
        onmessage: ((event: { data: unknown }) => void) | null = null
        constructor(public name: string) { h.channels.push(this) }
        postMessage(data: unknown) { h.broadcasts.push(data) }
        close() {}
    }
    Object.defineProperty(window, 'BroadcastChannel', { value: FakeChannel, configurable: true, writable: true })
    Object.defineProperty(globalThis, 'BroadcastChannel', { value: FakeChannel, configurable: true, writable: true })
})

beforeEach(() => {
    vi.clearAllMocks()
    armBox.verdicts = []
    h.broadcasts.length = 0
    h.channels.length = 0
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
    vi.doMock('src/ts/stores.svelte', async () => {
        const { proxy } = await import('svelte/internal/client')
        const { writable } = await import('svelte/store')
        return {
            DBState: proxy({ db: {} as Entry }),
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
        } as unknown as typeof import('src/ts/stores.svelte')
    })
    vi.doMock('src/ts/process/coldstorage.svelte', async () => ({
        getColdStorageItem: vi.fn(),
        getColdStorageBackupKey: (await import('src/ts/process/coldstorageData')).getColdStorageBackupKey,
        readColdStorageItem: async () => ({ status: 'missing' }),
        setColdStorageItem: vi.fn(async () => false),
    }))
    vi.doMock('src/ts/storage/store2/legacy/importStream', async () => {
        const actual = await vi.importActual<ImportStreamModule>('src/ts/storage/store2/legacy/importStream')
        return {
            ...actual,
            prepareImportStream: (request: Parameters<ImportStreamModule['prepareImportStream']>[0], hooks: Parameters<ImportStreamModule['prepareImportStream']>[1]) => actual.prepareImportStream({
                ...request,
                stream: {
                    ...request.stream,
                    minUnits: armBox.arm === 'stream' ? 0 : Number.POSITIVE_INFINITY,
                    onPrepared: (verdict) => {
                        armBox.verdicts.push(verdict)
                        request.stream.onPrepared?.(verdict)
                    },
                },
            }, hooks),
        }
    })
    vi.doMock('src/ts/storage/store2/commit', async () => ({
        ...await vi.importActual<typeof import('src/ts/storage/store2/commit')>('src/ts/storage/store2/commit'),
        Store2BulkAbortError: kitCommit.Store2BulkAbortError,
    }))
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'debug').mockImplementation(() => { })
})

afterEach(async () => {
    worlds.parkAll()
    vi.doMock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
    vi.restoreAllMocks()
    if (originalLocks) {
        Object.defineProperty(window.navigator, 'locks', originalLocks)
    } else {
        Object.defineProperty(window.navigator, 'locks', { value: undefined, configurable: true })
    }
})

interface Page {
    w: World
    k: Store2Kit
    db: Entry
    flush(): void
    alert: typeof import('src/ts/alert')
}

async function openPage(): Promise<Page> {
    const locks = new FakeLockManagerCore()
    Object.defineProperty(window.navigator, 'locks', { value: new FakeTabLockManagerView(locks, 'this'), configurable: true })
    h.db = makeDb('base', ['alpha', 'beta'])
    const k = await startStore2({ db: h.db as unknown as Database })
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    const { flushSync } = await import('svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    const bootActive = await import('src/ts/storage/store2/bootActive')
    const page: Page = { w, k, db: h.db, flush: flushSync, alert: await import('src/ts/alert') }
    bootActive.setStore2BootSession({ kind: 'tauri', backend: k.counted.backend, committer: k.committer as Committer } as unknown as Store2Session)
    w.pageMode.setPageStorageMode({ kind: 'store2' })
    vi.mocked(page.alert.alertConfirm).mockImplementation(async () => true)
    vi.spyOn(page.alert.alertStore, 'set').mockImplementation(() => { })
    vi.spyOn(window.location, 'reload').mockImplementation(() => { })
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => { })
    w.start()
    await sleepReal(150)
    await settled(w)
    return page
}

async function storedWorkspaces(page: Page): Promise<unknown> {
    const key = (await page.k.commitKey()).current?.key as string
    const read = await readTreeBytes(page.k.memory, key)
    if (read.status !== 'ok') {
        throw new Error(`The stored tree reads ${read.status}.`)
    }
    return (assembleDatabase(read.tree.manifest, read.tree.source) as unknown as Entry).utilityWorkspaces
}

function binEntry(name: string, data: Uint8Array): Uint8Array {
    const nameBytes = new TextEncoder().encode(name)
    const out = new Uint8Array(4 + nameBytes.length + 4 + data.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, nameBytes.length, true)
    out.set(nameBytes, 4)
    view.setUint32(4 + nameBytes.length, data.length, true)
    out.set(data, 8 + nameBytes.length)
    return out
}

function binOf(...entries: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(entries.reduce((total, entry) => total + entry.length, 0))
    let offset = 0
    for (const entry of entries) {
        out.set(entry, offset)
        offset += entry.length
    }
    return out
}

/** A `.bin` whose database entry is a block-format save of another profile that carries its own, different workspaces. */
async function binWithOwnWorkspaces(page: Page): Promise<Uint8Array> {
    const source = {
        ...makeDb('backup', ['alpha']),
        utilityWorkspaces: [{ id: 'file-w', name: 'FROM-FILE', createdAt: 9, files: [], config: { v: 1, denyTools: ['FROM-FILE'] } }],
    } as Entry
    const encoder = new page.w.encoderFixture.RisuSaveEncoder()
    await encoder.init(source as unknown as Database, { compression: false })
    await encoder.set(source as unknown as Database, { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false })
    return binOf(binEntry('golden-avatar.png', new Uint8Array([1, 2, 3])), binEntry('database.risudat', new Uint8Array(encoder.encode()!)))
}

async function loadBin(bytes: Uint8Array): Promise<void> {
    const { LoadLocalBackup } = await import('src/ts/drive/backuplocal')
    const realCreateElement = document.createElement.bind(document)
    let input: HTMLInputElement | null = null
    const spy = vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
        const element = realCreateElement(tag)
        if (tag === 'input') {
            input = element as HTMLInputElement
        }
        return element
    })
    try {
        LoadLocalBackup()
        const chosen = input as HTMLInputElement | null
        if (chosen === null) {
            throw new Error('LoadLocalBackup did not create a file input')
        }
        Object.defineProperty(chosen, 'files', { value: [new File([bytes as unknown as Uint8Array<ArrayBuffer>], 'backup.bin')], configurable: true })
        await (chosen.onchange as unknown as (event: Event) => Promise<void>).call(chosen, new Event('change'))
    } finally {
        spy.mockRestore()
    }
}

for (const arm of ['whole', 'stream'] as const) describe(`T2/T46 the store2 save, a rename and the .bin import (${arm} arm)`, () => {
    beforeEach(() => { armBox.arm = arm })
    afterEach(() => {
        expect(armBox.verdicts.includes('stream')).toBe(arm === 'stream')
    })

    test('CG: save, rename and the .bin import keep the config and deny entries whole, and a config-less workspace stays config-less', async () => {
        const page = await openPage()
        await nextCommit(page.w, () => {
            Object.assign(page.db, { utilityWorkspaces: workspaces() })
            page.flush()
        })
        expectSame(await storedWorkspaces(page), workspaces())

        await nextCommit(page.w, () => {
            const held = page.db.utilityWorkspaces as { name: string }[]
            held[0].name = 'Renamed'
            held[1].name = 'Renamed too'
            page.flush()
        })
        const renamed = workspaces()
        renamed[0].name = 'Renamed'
        renamed[1].name = 'Renamed too'
        expectSame(await storedWorkspaces(page), renamed)

        await loadBin(await binWithOwnWorkspaces(page))
        const after = await storedWorkspaces(page)
        expectSame(after, renamed)
        expect(JSON.stringify(after)).not.toContain('FROM-FILE')
    })
})
