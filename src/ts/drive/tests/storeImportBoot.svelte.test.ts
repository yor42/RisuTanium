/**
 * The start-up `.bin` import (`loadBackupAtBoot` -> `LoadLocalBackup` with a boot target): the file flow of the Settings
 * import with the boot's installer as its target. At boot no page mode is set and no residency is registered, yet the store
 * still holds the old upstream profile, whose cold-storage units may carry the same ids as the file's entries.
 *
 * Gate 1 C1: the file's cold-storage entries are indexed and read on demand and NEVER written, because the import target
 * is a boot, whatever `getResidency()` says. A path that chose by the residency would take the block-era branch at boot
 * and overwrite the old units.
 *
 * Runs over the real `saveDb()` world of `storeImport.svelte.test.ts` with the page mode reset to `unset` and the
 * residency cleared, the way a boot sees the page. The unit store of the old profile is a double (`coldUnits`). A mocked
 * success here is not evidence of native behaviour.
 *
 * Labels: new behaviour, mutant (a recorded temporary edit that turns the named test red: the lazy reader following
 * `getResidency()`, the cold-storage write, and the removed picker `cancel` listener).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, sleepReal, settled, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { bootThroughDispatch, commitActivePass, createPeerDouble, fakeLists, startStore2, store2Boot } from 'src/ts/storage/tests/store2SaveKit'
import { FakeLockManagerCore, FakeTabLockManagerView } from 'src/ts/storage/tests/fakeWebLocks'
import type { BootImportResult, BootImportTarget } from 'src/ts/storage/store2/legacy/bootImport'
import type { Store2BootNotice, Store2BootResult } from 'src/ts/storage/store2/bootActive'
import type { Store2BootUi } from 'src/ts/storage/store2/bootDispatch'
import { createMemoryBackend } from 'src/ts/storage/store2/backend/memory'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { firstCommitKey } from 'src/ts/storage/store2/commitKey'
import type { LegacyEntryReader } from 'src/ts/storage/store2/legacy/resolve'
import { ID } from 'src/ts/storage/tests/store2/legacyFixtures'
import type { Database } from 'src/ts/storage/database.svelte'

vi.setConfig({ testTimeout: 60_000 })

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

const worlds = createWorldKit({
    parked: h.parked,
    getDb: () => h.db,
    setDb: (db) => { h.db = db },
    nextId: () => ++h.worldCount,
})

type Entry = Record<string, unknown>

const originalLocks = Object.getOwnPropertyDescriptor(window.navigator, 'locks')

/** The old upstream profile's cold units by id: what the boot's reader answers, and what a block-era write would overwrite. */
const oldUnits = new Map<string, unknown>()
const setColdStorageItemMock = vi.fn(async () => false)
const pageReadMock = vi.fn(async (key: string) => ({ status: 'missing' as const, key }))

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
    oldUnits.clear()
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
    // The page's own unit store is a double that records writes and answers nothing: a boot import must reach neither.
    vi.doMock('src/ts/process/coldstorage.svelte', async () => ({
        getColdStorageItem: vi.fn(),
        getColdStorageBackupKey: (await import('src/ts/process/coldstorageData')).getColdStorageBackupKey,
        readColdStorageItem: pageReadMock,
        setColdStorageItem: setColdStorageItemMock,
    }))
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'debug').mockImplementation(() => { })
})

afterEach(async () => {
    const { overrideBackupWindowBytes } = await import('src/ts/drive/backupContainer')
    overrideBackupWindowBytes(null)
    worlds.parkAll()
    vi.doMock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
    vi.doUnmock('src/ts/drive/inlayBackupImport')
    vi.restoreAllMocks()
    if (originalLocks) {
        Object.defineProperty(window.navigator, 'locks', originalLocks)
    } else {
        Object.defineProperty(window.navigator, 'locks', { value: undefined, configurable: true })
    }
})

interface Boot {
    w: World
    alert: typeof import('src/ts/alert')
}

/** A page as a boot sees it: no page mode and no residency, with the world's byte store holding the old profile's files. */
async function openBoot(): Promise<Boot> {
    const locks = new FakeLockManagerCore()
    Object.defineProperty(window.navigator, 'locks', { value: new FakeTabLockManagerView(locks, 'this'), configurable: true })
    h.db = makeDb('base', ['alpha'])
    const k = await startStore2({ db: h.db as unknown as Database })
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const alert = await import('src/ts/alert')
    vi.mocked(alert.alertConfirm).mockImplementation(async () => true)
    vi.spyOn(alert.alertStore, 'set').mockImplementation(() => { })
    w.pageMode.setPageStorageMode({ kind: 'unset' })
    ;(await import('src/ts/storage/store2/residencyActive')).resetResidencyForTest()
    w.start()
    await sleepReal(100)
    await settled(w)
    return { w, alert }
}

const GOLDEN_DIR = path.resolve(process.env.BIN_GOLDENS_DIR ?? path.join(process.cwd(), 'src/ts/drive/tests/binGoldens'))

function golden(name: string): Uint8Array {
    return new Uint8Array(fs.readFileSync(path.join(GOLDEN_DIR, name)))
}

/** The goldens run at the default windows and again at windows so small that every golden crosses window edges in both passes. */
const GOLDEN_WINDOWS: readonly (number | undefined)[] = [undefined, 4, 64]

/** Set after `openBoot()`: the world re-imports the app's modules, and the seam must be the one the world's `backuplocal` reads. */
async function useGoldenWindows(windowBytes: number | undefined): Promise<void> {
    const { overrideBackupWindowBytes } = await import('src/ts/drive/backupContainer')
    overrideBackupWindowBytes(windowBytes === undefined ? null : { walk: windowBytes, copy: windowBytes })
}

/** Drives the real `loadBackupAtBoot()` with `bytes` as the chosen file; resolves with what the flow came to. */
async function pickAtBoot(target: BootImportTarget, bytes: Uint8Array) {
    const { loadBackupAtBoot } = await import('src/ts/drive/backuplocal')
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
        const ended = loadBackupAtBoot(target)
        const chosen = input as HTMLInputElement | null
        if (chosen === null) {
            throw new Error('loadBackupAtBoot did not create a file input')
        }
        Object.defineProperty(chosen, 'files', { value: [new File([bytes as unknown as Uint8Array<ArrayBuffer>], 'backup.bin')], configurable: true })
        await (chosen.onchange as unknown as (event: Event) => Promise<void>).call(chosen, new Event('change'))
        return await ended
    } finally {
        spy.mockRestore()
    }
}

/** One `.bin` entry: the name's length, the name, the data's length and the data. */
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
interface Seen {
    reads: Map<string, unknown>
    sourceHadTree: boolean
}

/** A boot installer that only records what the flow handed it: the reader answers are read here, the install is not run. */
function recordingTarget(seen: Seen, result: BootImportResult): BootImportTarget {
    return {
        readColdStorageItem: async (key) => oldUnits.has(key) ? { status: 'ok', value: oldUnits.get(key) } : { status: 'missing' },
        async install(source, reader: LegacyEntryReader) {
            seen.sourceHadTree = source.tree !== null
            for (const id of Object.values(ID)) {
                const read = await reader.read(id)
                seen.reads.set(id, read)
            }
            return result
        },
    }
}

describe('the start-up .bin import never writes a cold-storage unit (Gate 1 C1)', () => {
    // Choosing the lazy reader by the page's residency or mode would send a boot import down the block-era branch,
    // which stores every cold entry of the file over the old upstream profile's same-id units. The boot import did not
    // exist on the base, so this is a new-behaviour test pinned by mutants, not a base reproducer.
    test.each(GOLDEN_WINDOWS)('new behaviour: with no page mode and no residency, the cold entries of the file are read from the file and none is stored or attempted (windows: %s)', async (windowBytes) => {
        const boot = await openBoot()
        await useGoldenWindows(windowBytes)
        oldUnits.set(ID.inlineChatUnit, { message: [{ time: 1, data: 'the OLD profile\'s unit', role: 'char' }] })
        const seen: Seen = { reads: new Map(), sourceHadTree: false }

        const end = await pickAtBoot(recordingTarget(seen, { status: 'blocked', reason: 'install-failed', detail: 'recorded' }), golden('upstream-full.bin'))

        expect(setColdStorageItemMock).not.toHaveBeenCalled()
        expect(boot.w.store.mutating().filter((op) => op.key.startsWith('coldstorage/'))).toEqual([])
        expect(boot.w.store.peek(`coldstorage/${ID.inlineChatUnit}`)).toBeNull()
        expect(seen.sourceHadTree).toBe(true)
        expect(end).toEqual({ kind: 'finished', result: { status: 'blocked', reason: 'install-failed', detail: 'recorded' } })
    })

    test.each(GOLDEN_WINDOWS)('new behaviour: the unit the file holds wins over the old profile\'s unit of the same id, and an id the file lacks falls back to the boot\'s reader, never the page\'s (windows: %s)', async (windowBytes) => {
        await openBoot()
        await useGoldenWindows(windowBytes)
        const oldMissing = { message: [{ time: 1, data: 'only in the old profile', role: 'char' }] }
        oldUnits.set(ID.inlineChatUnit, { message: [{ time: 1, data: 'the OLD profile\'s unit', role: 'char' }] })
        oldUnits.set(ID.missingChatUnit, oldMissing)
        const seen: Seen = { reads: new Map(), sourceHadTree: false }

        await pickAtBoot(recordingTarget(seen, { status: 'blocked', reason: 'install-failed', detail: 'recorded' }), golden('upstream-full.bin'))

        const inFile = seen.reads.get(ID.inlineChatUnit) as { status: string, value?: { message?: { data?: string }[] } }
        expect(inFile.status).toBe('ok')
        expect(JSON.stringify(inFile.value)).not.toContain('the OLD profile')
        expect(seen.reads.get(ID.missingChatUnit)).toEqual({ status: 'ok', value: oldMissing })
        expect(pageReadMock).not.toHaveBeenCalled()
    })

    // Guard for the installed store: the clears go through the page's app store, which is the one the boot installs into, and a
    // boot import never lists, sweeps or deletes a consent key. The consent bytes are planted before the import.
    test('T-OB1 boot_bin_import_clears_reach_the_installed_store: the consent keys are cleared and the delete switch is written off, the folder undo journal and every other key are untouched', async () => {
        const boot = await openBoot()
        const encode = (text: string) => new TextEncoder().encode(text)
        const planted = new Map<string, Uint8Array>([
            ['consent/workspace-tool-grants.json', encode('{"v":2,"grants":{"ws1":{"internal:workspace":{"write_file":{"at":1}}}}}')],
            ['consent/mcp-stdio-approvals.json', encode('{"v":1,"approvals":{"m1":{"h1":{"at":1}},"ws:A":{"s1":{"at":2}}}}')],
            ['consent/folder-bindings.json', encode('{"v":1,"bindings":{"ws1":{"canon":"C:\\\\work\\\\x","at":1}}}')],
            ['consent/script-approvals.json', encode('{"v":1,"approvals":{"ws1":{"abcd1234":{"hash":"' + 'a'.repeat(64) + '","at":1}}}}')],
            ['consent/appdata-read-grants.json', encode('{"v":1,"assistants":{"as1":{"cha1":{"at":1,"epoch":""}}}}')],
            ['consent/auto-approve.json', encode('{"v":1,"choices":{"chat:utility:c1":"everything","assistant:as1":"files"}}')],
        ])
        const SWITCH = 'consent/folder-delete-switch.json'
        const journal = encode('{"undo":"journal"}')
        boot.w.store.plant(SWITCH, encode('{"v":1,"on":true,"epoch":"0123456789abcdef0123456789abcdef"}'))
        for (const [key, bytes] of planted) {
            boot.w.store.plant(key, bytes)
        }
        boot.w.store.plant('consent/folder-undo/ws1.json', journal)
        const opsBefore = boot.w.store.ops.length
        const seen: Seen = { reads: new Map(), sourceHadTree: false }

        const end = await pickAtBoot(recordingTarget(seen, installedResult), golden('upstream-full.bin'))

        expect(end).toEqual({ kind: 'finished', result: installedResult })
        const text = (key: string) => new TextDecoder().decode(boot.w.store.peek(key) ?? new Uint8Array())
        expect(JSON.parse(text('consent/workspace-tool-grants.json'))).toEqual({ v: 2, grants: {} })
        expect(JSON.parse(text('consent/mcp-stdio-approvals.json'))).toEqual({ v: 1, approvals: { m1: { h1: { at: 1 } } } })
        expect(JSON.parse(text('consent/folder-bindings.json'))).toEqual({ v: 1, bindings: {} })
        expect(JSON.parse(text('consent/script-approvals.json'))).toEqual({ v: 1, approvals: {} })
        expect(JSON.parse(text('consent/appdata-read-grants.json'))).toEqual({ v: 1, assistants: {} })
        expect(JSON.parse(text('consent/auto-approve.json'))).toEqual({ v: 1, choices: {} })
        expect(text(SWITCH)).toBe('{"v":1,"on":false}')
        expect(boot.w.store.peek('consent/folder-undo/ws1.json')).toEqual(journal)
        const later = boot.w.store.ops.slice(opsBefore)
        expect(later.filter((op) => (op.kind === 'delete' || op.kind === 'deleteMany') && JSON.stringify(op).includes('consent/'))).toEqual([])
        expect(later.filter((op) => op.kind === 'write' && op.key.startsWith('consent/')).map((op) => op.key).sort()).toEqual([...Object.keys(Object.fromEntries(planted)), SWITCH].sort())
    })
    test('new behaviour: dismissing the picker (the input\'s cancel event) ends the flow cancelled, so the boot can ask again', async () => {
        await openBoot()
        const installed = vi.fn(async () => ({ status: 'declined' as const }))
        const target: BootImportTarget = { readColdStorageItem: async () => ({ status: 'missing' }), install: installed }
        const { loadBackupAtBoot } = await import('src/ts/drive/backuplocal')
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
            const ended = loadBackupAtBoot(target)
            const chosen = input as HTMLInputElement | null
            if (chosen === null) {
                throw new Error('loadBackupAtBoot did not create a file input')
            }
            chosen.dispatchEvent(new Event('cancel'))
            expect(await ended).toEqual({ kind: 'cancelled' })
        } finally {
            spy.mockRestore()
        }
        expect(installed).not.toHaveBeenCalled()
    })

    // The recovery-screen import has no page and so no live list (Q17): it passes no `taskPresets`, and the tree's own key,
    // here put on the decoded database as a hand-edited `.bin` would carry it, must not become units or the token.
    test('regression reproducer: a boot import of a file whose database carries taskPresets installs no type 26 unit and no token', async () => {
        await openBoot()
        const { prepareImport, buildImport } = await import('src/ts/storage/store2/legacy/importTree')
        const { createKeyMint } = await import('src/ts/storage/store2/commit')
        const { fakeLists, seededEnv } = await import('src/ts/storage/tests/store2/codecFixtures')
        const { UNIT_TYPE } = await import('src/ts/storage/store2/format')
        let built: Awaited<ReturnType<ReturnType<typeof buildImport>['build']>> | null = null
        const target: BootImportTarget = {
            readColdStorageItem: async () => ({ status: 'missing' }),
            async install(source, reader, hooks) {
                (source.tree as unknown as Entry).taskPresets = [{ id: 'own-0', name: 'From the file', instructions: 'x', model: 'm' }]
                const prepared = await prepareImport({ source, reader, lists: fakeLists, env: seededEnv(5) }, hooks)
                if ('status' in prepared) {
                    throw new Error(`The import stopped: ${prepared.status}`)
                }
                built = await buildImport(prepared.plan).build({ mint: createKeyMint(seededEnv(6), null).mint, seq: 1, now: 1 })
                return { status: 'blocked', reason: 'install-failed', detail: 'recorded' }
            },
        }

        await pickAtBoot(target, golden('upstream-full.bin'))

        const result = built as Awaited<ReturnType<ReturnType<typeof buildImport>['build']>> | null
        expect(result).not.toBeNull()
        expect(result?.units.length).toBeGreaterThan(0)
        expect(Object.hasOwn(result?.manifest.body.fixed ?? {}, 'taskPresets')).toBe(false)
        expect(result?.manifest.body.req).not.toContain('task-presets')
        expect(result?.units.some(unit => unit.bytes[5] === UNIT_TYPE.taskPreset)).toBe(false)
    })

    // A file whose first entry is an asset the store refuses by name, followed by the upstream golden (its database is the last entry).
    function withRefusedAsset(): Uint8Array {
        const name = new TextEncoder().encode('.badname')
        const body = new Uint8Array([1, 2, 3])
        const chunk = new Uint8Array(4 + name.length + 4 + body.length)
        const view = new DataView(chunk.buffer)
        view.setUint32(0, name.length, true)
        chunk.set(name, 4)
        view.setUint32(4 + name.length, body.length, true)
        chunk.set(body, 8 + name.length)
        const rest = golden('upstream-full.bin')
        const out = new Uint8Array(chunk.length + rest.length)
        out.set(chunk, 0)
        out.set(rest, chunk.length)
        return out
    }

    /** The page's store refuses the one name, as a real store does for a key it cannot hold. */
    function refuseBadName(boot: Boot): void {
        const realWrite = boot.w.store.write.bind(boot.w.store)
        vi.spyOn(boot.w.store, 'write').mockImplementation(async (...args: Parameters<typeof realWrite>) => {
            if (args[0] === 'assets/.badname') {
                throw new boot.w.errors.StoreInvalidKeyError(args[0], 'refused for the test')
            }
            return realWrite(...args)
        })
    }

    const installedResult: BootImportResult = { status: 'installed', manifestKey: 'm', value: firstCommitKey({ current: { key: 'm', at: 0 }, staging: null }), flushed: true, repair: { dropped: 0, changed: 0, recovered: 0 } }

    /** The notice is shown once the restore has run, however long it takes; the bound stays far inside the file's test timeout. */
    const NOTICE_WAIT = { timeout: 10_000 }

    /**
     * Releases the held notice and waits for the flow to end, so a test that failed before its own release cannot leave a flow
     * running into the next test through the shared alert mock. Errors of the flow are dropped here: the test's own failure,
     * or its own assertion on `ended`, is what reports.
     */
    async function endFlow(release: () => void, ended: Promise<unknown>): Promise<void> {
        release()
        await ended.catch(() => { })
    }

    test('new behaviour: an installed boot import shows the skipped-inlay notice, awaited, before the flow resolves', async () => {
        // The inlay pass is the real collector's; only its outcome is replaced, so the test pins that the boot path
        // hands the inlay skips to the notices (the asset skips alone would not show it).
        vi.doMock('src/ts/drive/inlayBackupImport', async (importOriginal) => ({
            ...await importOriginal<typeof import('src/ts/drive/inlayBackupImport')>(),
            restoreCollectedInlays: vi.fn(async () => ({ written: 0, skipped: [{ label: 'lost-inlay', reason: 'invalid' as const }], changed: false })),
        }))
        const boot = await openBoot()
        const { language } = await import('src/lang')
        let release: () => void = () => { }
        const held = new Promise<void>((resolve) => { release = resolve })
        vi.mocked(boot.alert.alertNormalWait).mockImplementation(() => held)
        const seen: Seen = { reads: new Map(), sourceHadTree: false }

        let resolved = false
        const ended = pickAtBoot(recordingTarget(seen, installedResult), golden('upstream-full.bin'))
        void ended.then(() => { resolved = true })
        try {
            await vi.waitFor(() => expect(boot.alert.alertNormalWait).toHaveBeenCalledWith(language.restoreInlaysInvalid(1, ['lost-inlay'])), NOTICE_WAIT)

            expect(seen.sourceHadTree).toBe(true)
            expect(resolved).toBe(false)
            release()
            expect(await ended).toEqual({ kind: 'finished', result: installedResult })
        } finally {
            await endFlow(release, ended)
        }
    })

    test('reproducer: an installed boot import shows the skipped-asset notice, awaited, before the flow resolves', async () => {
        const boot = await openBoot()
        const { language } = await import('src/lang')
        let release: () => void = () => { }
        const held = new Promise<void>((resolve) => { release = resolve })
        vi.mocked(boot.alert.alertNormalWait).mockImplementation(() => held)
        refuseBadName(boot)
        const seen: Seen = { reads: new Map(), sourceHadTree: false }

        let resolved = false
        const ended = pickAtBoot(recordingTarget(seen, installedResult), withRefusedAsset())
        void ended.then(() => { resolved = true })
        try {
            await vi.waitFor(() => expect(boot.alert.alertNormalWait).toHaveBeenCalledWith(language.restoreAssetsSkipped(1, ['.badname'])), NOTICE_WAIT)

            // The skip really happened: the pass ran past the refused entry, wrote the file's valid asset and refused the bad key.
            expect(seen.sourceHadTree).toBe(true)
            expect(boot.w.store.peek('assets/golden-avatar.png')).not.toBeNull()
            expect(boot.w.store.peek('assets/.badname')).toBeNull()
            expect(resolved).toBe(false)
            release()
            expect(await ended).toEqual({ kind: 'finished', result: installedResult })
        } finally {
            await endFlow(release, ended)
        }
    })

    const MARKER_KEY = 'derived/restore-interrupted/restore.flag'

    // Post-fix behaviour (M19 set removed, M22 clear after the notices): the marker is set before the install writes anything and
    // is gone when the first notice is shown.
    test('new behaviour: a boot import sets the interrupted-restore marker before the install and clears it before the first notice', async () => {
        const boot = await openBoot()
        const { language } = await import('src/lang')
        refuseBadName(boot)
        const atNotice: boolean[] = []
        vi.mocked(boot.alert.alertNormalWait).mockImplementation(async () => { atNotice.push(boot.w.store.peek(MARKER_KEY) !== null) })
        const seen: Seen = { reads: new Map(), sourceHadTree: false }
        let atInstall: boolean | null = null
        const target = recordingTarget(seen, installedResult)
        const install = target.install.bind(target)
        target.install = async (...args: Parameters<typeof install>) => {
            atInstall = boot.w.store.peek(MARKER_KEY) !== null
            return install(...args)
        }

        const end = await pickAtBoot(target, withRefusedAsset())

        expect(end).toEqual({ kind: 'finished', result: installedResult })
        expect(boot.alert.alertNormalWait).toHaveBeenCalledWith(language.restoreAssetsSkipped(1, ['.badname']))
        expect(atInstall).toBe(true)
        expect(atNotice).toEqual([false])
        expect(boot.w.store.peek(MARKER_KEY)).toBeNull()
    })

    // Post-fix behaviour (M23 finally clear removed): every other boot end clears the marker too.
    test.each([
        ['a blocked install', async () => ({ status: 'blocked' as const, reason: 'install-failed' as const, detail: 'recorded' })],
        ['a declined install', async () => ({ status: 'declined' as const })],
    ])('new behaviour: %s leaves no marker', async (_label, outcome) => {
        const boot = await openBoot()
        const target: BootImportTarget = { readColdStorageItem: async () => ({ status: 'missing' }), install: outcome }

        await pickAtBoot(target, golden('upstream-full.bin'))

        expect(boot.w.store.peek(MARKER_KEY)).toBeNull()
    })

    // Regression reproducer (RB3): on the base nothing marks the abandoned boot import.
    test('reproducer: a boot import abandoned inside its install leaves the marker for the next start', async () => {
        const boot = await openBoot()
        const target: BootImportTarget = { readColdStorageItem: async () => ({ status: 'missing' }), install: () => new Promise<never>(() => { }) }
        void pickAtBoot(target, golden('upstream-full.bin'))

        await vi.waitFor(() => { expect(boot.w.store.peek(MARKER_KEY)).not.toBeNull() }, NOTICE_WAIT)
    })
    test('guard: a cancelled boot import shows no skip notice', async () => {
        const boot = await openBoot()
        refuseBadName(boot)
        const installed = vi.fn(async () => ({ status: 'declined' as const }))
        const target: BootImportTarget = { readColdStorageItem: async () => ({ status: 'missing' }), install: installed }

        const end = await pickAtBoot(target, withRefusedAsset())

        expect(end).toEqual({ kind: 'cancelled' })
        expect(boot.alert.alertNormalWait).not.toHaveBeenCalled()
    })

    test('guard: an import that finished without installing (blocked) shows no skip notice', async () => {
        const boot = await openBoot()
        refuseBadName(boot)
        const seen: Seen = { reads: new Map(), sourceHadTree: false }

        const end = await pickAtBoot(recordingTarget(seen, { status: 'blocked', reason: 'install-failed', detail: 'recorded' }), withRefusedAsset())

        expect(end.kind).toBe('finished')
        expect(boot.alert.alertNormalWait).not.toHaveBeenCalled()
    })

    test('new behaviour: a file with no database entry is a refusal the flow shows, and it ends cancelled with nothing installed', async () => {
        const boot = await openBoot()
        const installed = vi.fn(async () => ({ status: 'declined' as const }))
        const target: BootImportTarget = { readColdStorageItem: async () => ({ status: 'missing' }), install: installed }

        // A file with no database entry is a refusal the flow shows itself.
        const end = await pickAtBoot(target, new Uint8Array([0, 0, 0, 0]))

        expect(end).toEqual({ kind: 'cancelled' })
        expect(installed).not.toHaveBeenCalled()
        expect(vi.mocked(boot.alert.alertError).mock.calls.length).toBeGreaterThan(0)
    })

    test('write reproducer: a complete database followed by a partial extra entry is refused at boot with nothing installed', async () => {
        const boot = await openBoot()
        const { language } = await import('src/lang')
        const installed = vi.fn(async () => ({ status: 'declined' as const }))
        const target: BootImportTarget = { readColdStorageItem: async () => ({ status: 'missing' }), install: installed }
        const partial = new Uint8Array(12)
        new DataView(partial.buffer).setUint32(0, 9, true)
        const rest = golden('upstream-full.bin')
        const bytes = new Uint8Array(rest.length + partial.length)
        bytes.set(rest, 0)
        bytes.set(partial, rest.length)

        const end = await pickAtBoot(target, bytes)

        expect(end).toEqual({ kind: 'cancelled' })
        expect(installed).not.toHaveBeenCalled()
        expect(vi.mocked(boot.alert.alertError)).toHaveBeenCalledWith(language.backupFileEndsEarly)
        expect(boot.w.store.mutating()).toEqual([])
    })
})

function binOf(...entries: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(entries.reduce((total, entry) => total + entry.length, 0))
    let offset = 0
    for (const entry of entries) {
        out.set(entry, offset)
        offset += entry.length
    }
    return out
}

const AVATAR = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])

describe('T4-P4b: an encrypted .bin at boot is refused before any write (MC-477)', () => {
    // The walk stops at the marker and keeps no entry, so the flow that skipped the encrypted refusal would end at the
    // no-database refusal with another message: only the exact alert list tells the two apart.
    test.each(GOLDEN_WINDOWS)('guard: a marker first, or between an asset and the database, ends cancelled with exactly the encrypted-backup message and the installer never called (windows: %s)', async (windowBytes) => {
        const boot = await openBoot()
        const { language } = await import('src/lang')
        const { BACKUP_ENCRYPTION_MARKER_NAME } = await import('src/ts/drive/backupContainer')
        await useGoldenWindows(windowBytes)
        const files = [
            binOf(binEntry(BACKUP_ENCRYPTION_MARKER_NAME, new Uint8Array([1])), golden('upstream-full.bin')),
            binOf(binEntry('enc-asset.png', AVATAR), binEntry(BACKUP_ENCRYPTION_MARKER_NAME, new Uint8Array([1])), golden('upstream-full.bin')),
        ]
        for (const bytes of files) {
            vi.mocked(boot.alert.alertError).mockClear()
            boot.w.store.ops.length = 0
            const install = vi.fn(async () => ({ status: 'declined' as const }))
            const target: BootImportTarget = { readColdStorageItem: async () => ({ status: 'missing' }), install }

            const end = await pickAtBoot(target, bytes)

            expect(end).toEqual({ kind: 'cancelled' })
            expect(install).not.toHaveBeenCalled()
            expect(vi.mocked(boot.alert.alertError).mock.calls.map((call) => call[0])).toEqual([language.encryptedBackupRefused])
            expect(boot.w.store.mutating()).toEqual([])
            expect(setColdStorageItemMock).not.toHaveBeenCalled()
        }
    })
})

describe('T4-P6 (boot half): the keys a boot import writes', () => {
    test.each(GOLDEN_WINDOWS)('guard: a boot import of upstream-full.bin writes its asset and no main file, numbered backup, block, database asset or cold-entry asset (windows: %s)', async (windowBytes) => {
        const boot = await openBoot()
        await useGoldenWindows(windowBytes)
        boot.w.store.ops.length = 0
        const seen: Seen = { reads: new Map(), sourceHadTree: false }

        const end = await pickAtBoot(recordingTarget(seen, { status: 'blocked', reason: 'install-failed', detail: 'recorded' }), golden('upstream-full.bin'))

        expect(end.kind).toBe('finished')
        expect(seen.sourceHadTree).toBe(true)
        const keys = boot.w.store.mutating().map((op) => op.key)
        expect(keys, 'the import wrote its asset').toContain('assets/golden-avatar.png')
        expect(keys.filter((key) => key === 'database/database.bin' || key.startsWith('database/dbbackup-') || key.startsWith('blocks/')
            || key === 'assets/database.risudat' || key.startsWith('assets/coldstorage_') || key.startsWith('coldstorage/'))).toEqual([])
    })
})

describe('a .bin whose database has no archive key, imported by the start-up flow, is told in the same boot and once', () => {
    // Compatibility guard (passes with or without the boot notice queue): the boot import writes no `archiveCharacters`,
    // so the boot that installed it finds the key absent, raises `archive-enabled` once and sets the key in memory; the
    // first pass saves it, and the next boot raises none.
    test('guard: the boot that installed the file raises archive-enabled once, and after its first pass the next boot raises none', async () => {
        const boot = await openBoot()
        const source = makeDb('backup', ['alpha'])
        expect(Object.hasOwn(source, 'archiveCharacters'), 'the file\'s database carries no archive key').toBe(false)
        // The entry is the real producer's legacy msgpack, as upstream writes it.
        const bytes = binEntry('database.risudat', await boot.w.risuSave.encodeRisuSaveLegacy(source, 'compression'))

        const backend = createMemoryBackend()
        const notices: Store2BootNotice[] = []
        const ui: Store2BootUi = {
            notice: (notice) => { notices.push(notice) },
            blocked: async () => { },
            offerRestoreOrImport: async () => 'import',
            confirmConvert: async () => false,
            declined: async () => 'import',
            confirmConvertWithout: async () => 'decline',
            confirmFromBackup: async () => 'decline',
            confirmIncomplete: async () => true,
            confirmFlaggedOpen: async () => 'decline',
            foreignMarker: async () => 'wait',
            recovery: async () => { },
            peer: createPeerDouble(),
        }
        const { dispatchStore2Boot } = await import('src/ts/storage/store2/bootDispatch')
        const result: Store2BootResult = await dispatchStore2Boot({
            store: createMemoryByteStore(),
            upstreamMainFile: async () => false,
            readColdStorageItem: async () => ({ status: 'missing' }),
            // Numbered backups and no main file: the person is offered the file import, and the ui answers import.
            listBackupTimes: async () => [100],
        }, { ui, kind: 'tauri', backend: async () => backend, lists: fakeLists, importBackup: (target) => pickAtBoot(target, bytes) })

        expect(result.kind).toBe('store2')
        if (result.kind !== 'store2') {
            throw new Error(`The boot answered ${result.kind}.`)
        }
        expect(notices.filter((notice) => notice.name === 'archive-enabled')).toHaveLength(1)
        expect(result.database.archiveCharacters).toBe(true)
        await commitActivePass(result.database, [])

        // The next boot is a fresh module graph over the same store.
        worlds.parkAll()
        vi.resetModules()
        const next = await bootThroughDispatch(backend, { kind: 'tauri' })
        expect(next.result.kind).toBe('store2')
        expect(next.notices.filter((notice) => notice.name === 'archive-enabled')).toEqual([])
    })
})

describe('the router\'s picked file at boot ends the flow (T-DONE)', () => {
    const within = async <T>(promise: Promise<T>): Promise<T | 'timeout'> => await Promise.race([promise, sleepReal(5000).then(() => 'timeout' as const)])

    test('guard of a new rule: loadPickedBackupAtBoot over a recognised .bin resolves with the installer\'s result (the picked branch calls done; M4)', async () => {
        await openBoot()
        const { loadPickedBackupAtBoot } = await import('src/ts/drive/backuplocal')
        const seen: Seen = { reads: new Map(), sourceHadTree: false }
        const file = new File([golden('upstream-full.bin') as unknown as Uint8Array<ArrayBuffer>], 'backup.bin')

        const end = await within(loadPickedBackupAtBoot(file, recordingTarget(seen, { status: 'blocked', reason: 'install-failed', detail: 'recorded' })))

        expect(end).toEqual({ kind: 'finished', result: { status: 'blocked', reason: 'install-failed', detail: 'recorded' } })
    })

    test('a target whose install throws still resolves, cancelled, and the generic error is shown (M4)', async () => {
        const boot = await openBoot()
        const { loadPickedBackupAtBoot } = await import('src/ts/drive/backuplocal')
        const target: BootImportTarget = {
            readColdStorageItem: async () => ({ status: 'missing' }),
            install: async () => { throw new Error('the installer failed') },
        }

        const end = await within(loadPickedBackupAtBoot(new File([golden('upstream-full.bin') as unknown as Uint8Array<ArrayBuffer>], 'backup.bin'), target))

        expect(end).toEqual({ kind: 'cancelled' })
        expect(vi.mocked(boot.alert.alertError)).toHaveBeenCalled()
    })
})
