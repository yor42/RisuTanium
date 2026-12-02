/**
 * TS22 (class CG, compatibility guard; it passes with builder-made steps too and pins the upstream shape): a character's
 * trigger list and CharacterJS, edited through the real scripts form over the real history service, go through the real
 * `SaveLocalBackup({mode:'inline'})` and the real `LoadLocalBackup` and come back deep-equal to what the form left on the
 * page. The form runs a Lua edit, a switch to V2 and back, an import and a CharacterJS edit.
 *
 * Scope: no upstream code runs, so a pass says the fork's own export and import keep the lists as the form left them, which
 * is what an upstream reader of the same bytes sees. It says nothing about the Tauri or Node backends or a real download.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, settled, sleepReal, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { savedDatabase, startStore2, store2Boot, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { FakeLockManagerCore, FakeTabLockManagerView } from 'src/ts/storage/tests/fakeWebLocks'
import type { Store2Session } from 'src/ts/storage/store2/session'
import type { Database } from 'src/ts/storage/database.svelte'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { modeTemplate } from '../../ts/studio/edit/triggerTemplates'
import { EFFECT_STRING, EVENT, HEADER } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'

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

const originalLocks = Object.getOwnPropertyDescriptor(window.navigator, 'locks')

// msgpackr 1.10.1 passes a length past the buffer's end to `Buffer.prototype.utf8Write` for a string of 64 or more
// characters, which the Node running the tests rejects; the browser build has no `Buffer`, so production is unaffected.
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

// The round trip imports the form, the history service, the backup code and the picker's module on first use, and a cold
// transform cache spends most of the timed test body on those transforms. Importing them once here fills the transform
// cache under its own timeout; the module registry is reset afterwards so the test still loads them over its own mocks.
beforeAll(async () => {
    await import('svelte')
    await import('./StudioScriptsForm.svelte')
    await import('src/ts/util')
    await import('src/ts/drive/backuplocal')
    await import('src/ts/storage/risuSave')
    await import('src/ts/vendor/streamSaver')
    await import('src/ts/storage/store2/bootActive')
    await import('src/ts/studio/studioScreen.svelte')
    await import('src/ts/studio/history/ownerHistory.svelte')
    await import('src/ts/studio/history/studioHistoryService.svelte')
    vi.resetModules()
}, 240_000)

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
            popUpEditorStore: proxy({ open: false, value: '', mode: 'default', language: 'markdown' }),
            hotReloading: [] as string[],
        } as unknown as typeof import('src/ts/stores.svelte')
    })
    vi.doMock('src/ts/persona', () => ({ changeUserPersona: vi.fn() }))
    vi.doMock('src/ts/process/coldstorage.svelte', async () => ({
        getColdStorageItem: vi.fn(),
        getColdStorageBackupKey: (await import('src/ts/process/coldstorageData')).getColdStorageBackupKey,
        readColdStorageItem: async (key: string) => {
            const { getResidency, isEntityUnitKey } = await import('src/ts/storage/store2/residencyActive')
            const residency = getResidency()
            if (!isEntityUnitKey(key) || residency === null) {
                return { status: 'missing' }
            }
            const read = await residency.readCharacter(key)
            return read.status === 'error' ? { status: 'error', error: read.error, kind: read.kind } : { status: 'ok', value: read.value }
        },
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
    vi.doUnmock('src/ts/util')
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

type Row = Record<string, unknown>

const CHA = 'alpha'

/** What the import adds: two V2 events, the first with an unknown key the form must keep. */
const importedRows = (): Row[] => [{ ...EVENT('imp1'), x_future: { k: [1, 'two'] } }, EVENT('imp2')]

/** The bytes classic's export writes for a V2 list: every row but the header. */
const importedFile = (): Uint8Array => new TextEncoder().encode(JSON.stringify([HEADER(), ...importedRows()].slice(1), null, 2))

/** The list and CharacterJS the form leaves: the V2 template, then the imported rows; CharacterJS as typed. */
const expectedList = (): Row[] => [...(modeTemplate('v2') as unknown as Row[]), ...importedRows()]
/** A V2 list whose third row is an inert event: the repair removes exactly that row. */
const REPAIR_START = (): Row[] => EFFECT_STRING()
const START_JS = 'js0'
const EDITED_JS = 'js1'

interface Trip {
    exported: Database
    saved: Database
    pageCharacter: Row
    headTypeAfterSwitch: unknown
}

async function tripThroughForm(repair = false): Promise<Trip> {
    const locks = new FakeLockManagerCore()
    Object.defineProperty(window.navigator, 'locks', { value: new FakeTabLockManagerView(locks, 'this'), configurable: true })
    h.db = makeDb('base', [CHA])
    const seeded = (h.db.characters as Row[])[0]
    seeded.triggerscript = repair ? REPAIR_START() : [HEADER(), EVENT('E1')]
    seeded.virtualscript = START_JS
    const k: Store2Kit = await startStore2({ db: h.db as unknown as Database })
    const w: World = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Record<string, unknown>
    const bootActive = await import('src/ts/storage/store2/bootActive')
    bootActive.setStore2BootSession({ kind: 'tauri', backend: k.counted.backend, committer: k.committer } as unknown as Store2Session)
    w.pageMode.setPageStorageMode({ kind: 'store2' })
    const alertWithoutNotice = await import('src/ts/alert')
    vi.doMock('src/ts/alert', () => ({ ...alertWithoutNotice, waitUnreadNotice: async () => { } }))
    vi.mocked(alertWithoutNotice.alertConfirm).mockImplementation(async () => true)
    vi.spyOn(alertWithoutNotice.alertStore, 'set').mockImplementation(() => { })
    vi.spyOn(window.location, 'reload').mockImplementation(() => { })
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => { })
    w.start()
    await sleepReal(150)
    await settled(w)

    // The form and the service load after the store replacement above, so they read this page's `DBState`.
    ;(stores.selIdState as { selId: number }).selId = 0
    const { studioScreen } = await import('src/ts/studio/studioScreen.svelte')
    studioScreen.chaId = CHA
    const { createOwnerHistoryService } = await import('src/ts/studio/history/ownerHistory.svelte')
    const { characterOwnerKey } = await import('src/ts/studio/history/ownerPhase')
    const { setStudioHistoryServiceForTests, setStudioVisitAckForTests } = await import('src/ts/studio/history/studioHistoryService.svelte')
    const service = createOwnerHistoryService({
        store: createMemoryStudioStore(),
        claim: createClaimDouble(),
        clock: createFakeClock(),
        pageSession: 'p1',
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
        openModuleId: () => null,
    })
    setStudioHistoryServiceForTests(service)
    setStudioVisitAckForTests({ display: 'saved', canRetry: () => false, retry: () => false, noteEdit: () => {}, dispose: () => {} } as never)
    await service.whenReady(characterOwnerKey(CHA))

    // The import picker is a stand-in that answers with classic's export bytes; everything else in `util` is real.
    vi.doMock('src/ts/util', async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), selectSingleFile: async () => ({ name: 'triggers.json', data: importedFile() }) }))

    const { flushSync, mount, unmount } = await import('svelte')
    const { default: StudioScriptsForm } = await import('./StudioScriptsForm.svelte')
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = mount(StudioScriptsForm, { target: host, props: { ownerType: 'character', selectionKey: `character:${CHA}`, chaId: CHA, moduleId: null, slotIndex: null } })
    const part = (name: string): HTMLElement | null => host.querySelector<HTMLElement>(`[data-part="${name}"]`)
    const tick = async (): Promise<void> => {
        flushSync()
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        flushSync()
    }
    const click = async (name: string): Promise<void> => {
        const target = part(name)
        if (target === null) throw new Error(`no part ${name}`)
        target.click()
        await tick()
    }
    const type = (name: string, text: string): void => {
        const area = part(name) as HTMLTextAreaElement
        area.value = text
        area.dispatchEvent(new InputEvent('input', { bubbles: true }))
        flushSync()
    }
    await tick()

    const live = h.db as unknown as { characters: Row[] }
    let headTypeAfterSwitch: unknown
    if (repair) {
        await click('studio-scripts-unreadable-remove')
    } else {
        // V2 to Lua (a non-empty list asks), a Lua edit, Lua back to V2, an import, and a CharacterJS edit.
        await click('studio-scripts-mode-lua')
        await click('studio-scripts-mode-confirm-ok')
        type('studio-scripts-lua', 'print("edited")')
        await click('studio-scripts-mode-v2')
        await click('studio-scripts-mode-confirm-ok')
        headTypeAfterSwitch = ((live.characters[0].triggerscript as Row[])[0].effect as Row[])[0]?.type
        await click('studio-scripts-import')
        // The picker module loads on first use, so the rows land after a real delay.
        for (let waited = 0; (live.characters[0].triggerscript as Row[]).length < expectedList().length && waited < 200; waited += 1) await sleepReal(50)
        expect(part('studio-scripts-import-confirm')).toBeNull()
        type('studio-scripts-charjs', EDITED_JS)
    }
    await unmount(app)
    host.remove()

    const pageCharacter = JSON.parse(JSON.stringify(live.characters[0])) as Row

    const { LoadLocalBackup, SaveLocalBackup } = await import('src/ts/drive/backuplocal')
    const { decodeRisuSave } = await import('src/ts/storage/risuSave')
    const streamSaver = (await import('src/ts/vendor/streamSaver')).default
    const written: Uint8Array[] = []
    vi.spyOn(streamSaver, 'createWriteStream').mockImplementation((() => ({
        ready: Promise.resolve(),
        writable: { getWriter: () => ({ write: async (chunk: Uint8Array) => { written.push(chunk.slice()) }, close: async () => { } }) },
    })) as never)
    await SaveLocalBackup({ mode: 'inline' })
    const bytes = concat(written)
    const entries = parseEntries(bytes)
    const database = entries.find((entry) => entry.name === 'database.risudat')
    if (database === undefined) {
        throw new Error('The export holds no database entry.')
    }
    const exported = await decodeRisuSave(database.data) as unknown as Database

    const realCreateElement = document.createElement.bind(document)
    let input: HTMLInputElement | null = null
    const createElementSpy = vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
        const element = realCreateElement(tag)
        if (tag === 'input') {
            input = element as HTMLInputElement
        }
        return element
    })
    LoadLocalBackup()
    const chosen = input as unknown as HTMLInputElement
    Object.defineProperty(chosen, 'files', { value: [new File([bytes as unknown as Uint8Array<ArrayBuffer>], 'backup.bin')], configurable: true })
    await (chosen.onchange as unknown as (event: Event) => Promise<void>).call(chosen, new Event('change'))
    createElementSpy.mockRestore()

    const { bootThroughDispatch } = await import('src/ts/storage/tests/store2SaveKit')
    const boot = await bootThroughDispatch(k.counted.backend)
    if (boot.result.kind !== 'store2') {
        throw new Error(`The boot answered ${boot.result.kind}.`)
    }
    return { exported, saved: await savedDatabase(k.memory), pageCharacter, headTypeAfterSwitch }
}

describe('TS22 (class CG) a Lua edit, a switch, an import and a CharacterJS edit through the real .bin export and import', () => {
    test('the page, the export and the import hold the same trigger list and CharacterJS', async () => {
        const result = await tripThroughForm()
        expect(result.headTypeAfterSwitch).toBe('v2Header')
        expect(result.pageCharacter.triggerscript).toEqual(expectedList())
        expect(result.pageCharacter.virtualscript).toBe(EDITED_JS)

        const exportedCharacter = result.exported.characters.find((slot) => slot.chaId === CHA) as unknown as Row
        expect(exportedCharacter.triggerscript).toEqual(expectedList())
        expect(exportedCharacter.virtualscript).toBe(EDITED_JS)

        const savedCharacter = result.saved.characters.find((slot) => slot.chaId === CHA) as unknown as Row
        expect(savedCharacter.triggerscript).toEqual(expectedList())
        expect(savedCharacter.virtualscript).toBe(EDITED_JS)
    })
})

describe('RA12 (class CG) a repaired trigger list through the real .bin export and import', () => {
    test('the list after a repair of an inert event is the original array minus that element, in the original element order', async () => {
        const result = await tripThroughForm(true)
        const original = REPAIR_START()
        const expected = original.filter((_row, index) => index !== 2)
        for (const list of [result.pageCharacter.triggerscript, (result.exported.characters.find((slot) => slot.chaId === CHA) as unknown as Row).triggerscript, (result.saved.characters.find((slot) => slot.chaId === CHA) as unknown as Row).triggerscript]) {
            expect(list).toEqual(expected)
        }
    })
})