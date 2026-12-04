/**
 * The page side of the native asset save (stage B of #1145): a picked File of an opted-in picker is registered with the
 * host's captured links (`pickedNativeSource`), and `saveAssetFromBlob` offers it to `attemptNativeSave`, which fills the
 * writer's temp through `native_asset_fill`. The real module graph from `util.ts` and the facade down to the Android
 * chunk writer runs over `tauriDesktopFake` (its chunk fake emulates `native_asset_fill`); only the host bridge calls
 * (`importPickArm`, `importPickTakeAll`) and the measurement flag are mocked. A pass here says nothing about the Rust
 * command, the Kotlin capture or a native provider.
 *
 * Titles say what a test pins: `reproducer` fails on the base behaviour (no native branch), `guard` pins a rule of the
 * change, `compatibility guard` passes before and after.
 */
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { installDomPicker, type DomPicker } from 'src/ts/util.domPickerHarness'
import type { AssetSaveMeterHandle, AssetSaveRecord } from 'src/ts/storage/nativeAssetMeter'
import { language } from 'src/lang'

vi.setConfig({ testTimeout: 60_000 })

const h = vi.hoisted(() => ({
    platform: { isTauri: false, isNodeServer: false },
    os: 'linux' as 'linux' | 'windows' | 'android',
}))

const measureBox = vi.hoisted(() => ({ on: true }))
const bridge = vi.hoisted(() => ({
    armed: [] as string[],
    takeAll: [] as string[],
    take: [] as string[],
    uris: [] as string[],
}))
const sink = vi.hoisted(() => ({ throwNow: false }))

const fakeFs = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true }))
const fakePaths = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriPathFake')).createFakeTauriPaths())
const desktop = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriDesktopFake')).createDesktopInvoke(fakeFs))

//#region module mocks

vi.mock('src/ts/process/memory/measureFlag', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/memory/measureFlag')>()),
    get MEASURE() { return measureBox.on },
}))

vi.mock('src/ts/android/hostBridge', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/android/hostBridge')>()),
    importPickArm: (token: string) => { bridge.armed.push(token); return true },
    importPickTakeAll: async (token: string) => { bridge.takeAll.push(token); return [...bridge.uris] },
    importPickTake: async (token: string) => { bridge.take.push(token); return null },
}))

vi.mock('src/ts/storage/nativeAssetMeter', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/storage/nativeAssetMeter')>()
    return {
        ...original,
        recordAssetSave: (record: AssetSaveRecord) => {
            if (sink.throwNow) {
                throw new Error('the meter failed')
            }
            original.recordAssetSave(record)
        },
    }
})

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => { }),
            removeItem: vi.fn(async () => { }),
            keys: vi.fn(async () => []),
        }),
    },
}))

vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return h.platform.isTauri },
    get isNodeServer() { return h.platform.isNodeServer },
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({ allowAllExtentionFiles: false, characters: [] })),
    setDatabase: vi.fn(),
    presetTemplate: { name: 'test-preset' },
    defaultSdDataFunc: vi.fn(() => ({})),
    appVer: 'test',
    appSubVer: 'test',
    getCurrentCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} as Record<string, unknown> },
    selectedCharID: writable(-1),
    selIdState: { selId: -1 },
    alertStore: writable({ type: 'none', msg: '' }),
    MobileGUI: writable(false),
    botMakerMode: writable(false),
    loadedStore: writable(false),
    LoadingStatusState: { text: '' },
    ReloadGUIPointer: writable(0),
    bodyIntercepterStore: writable(null),
    savingStoppedReason: writable(null),
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertWait: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertToast: vi.fn(),
    alertInput: vi.fn(),
    alertNormalWait: vi.fn(),
    alertAddCharacter: vi.fn(),
    alertStore: writable({ type: 'none', msg: '' }),
    waitAlert: vi.fn(async () => { }),
}))

vi.mock('@tauri-apps/api/core', () => ({
    ...fakePaths.coreModule,
    invoke: (command: string, args?: unknown, options?: { headers?: Record<string, string> }) => desktop.invoke(command, args, options),
}))
vi.mock('@tauri-apps/api/path', () => ({ ...fakePaths.pathModule, basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/plugin-fs', () => fakeFs.module)
vi.mock('@tauri-apps/plugin-os', () => ({ type: () => h.os }))
vi.mock('@tauri-apps/plugin-shell', () => ({ open: vi.fn(async () => { }) }))
vi.mock('src/ts/vendor/streamSaver', () => ({
    default: {
        useBlobFallback: false,
        createWriteStream: () => ({
            ready: Promise.resolve(),
            writable: { getWriter: () => ({ write: async () => { }, close: async () => { } }) },
        }),
    },
}))
vi.mock('@tauri-apps/api/webviewWindow', () => ({
    getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })),
}))
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn(async () => new Response(null, { status: 404 })) }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: vi.fn(async () => null), open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => vi.fn()) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: {} }))

vi.mock(import('src/ts/update'), () => ({ checkRisuUpdate: vi.fn(async () => { }) }))
vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({ loadPlugins: vi.fn(async () => { }) }) as unknown as typeof import('src/ts/plugins/plugins.svelte'))
vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    hasher: async () => {
        throw new Error('assets are not hashed through the parser')
    },
}) as unknown as typeof import('src/ts/parser/parser.svelte'))
vi.mock(import('src/ts/characterCards'), () => ({
    characterURLImport: vi.fn(),
    hubURL: 'https://example.invalid',
}) as unknown as typeof import('src/ts/characterCards'))
vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({ registerDbChangeEffects: vi.fn() }) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))
vi.mock(import('src/ts/gui/animation'), () => ({ updateAnimationSpeed: vi.fn() }) as unknown as typeof import('src/ts/gui/animation'))
vi.mock(import('src/ts/gui/colorscheme'), () => ({
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorscheme'))
vi.mock(import('src/ts/observer.svelte'), () => ({ startObserveDom: vi.fn() }) as unknown as typeof import('src/ts/observer.svelte'))
vi.mock(import('src/ts/gui/guisize'), () => ({ updateGuisize: vi.fn() }) as unknown as typeof import('src/ts/gui/guisize'))
vi.mock(import('src/ts/characters'), () => ({
    updateLorebooks: vi.fn((v: unknown) => v),
    createBlankChar: vi.fn(),
    getCharImage: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))
vi.mock(import('src/ts/hotkey'), () => ({ initMobileGesture: vi.fn() }) as unknown as typeof import('src/ts/hotkey'))
vi.mock(import('src/ts/process/modules'), () => ({ moduleUpdate: vi.fn(async () => { }) }) as unknown as typeof import('src/ts/process/modules'))
vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({ getColdStorageItem: vi.fn() }) as unknown as typeof import('src/ts/process/coldstorage.svelte'))

//#endregion

const MIB = 1024 * 1024
const LARGE = 17 * MIB
const GIB = 1024 * MIB

function sha256Hex(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex')
}

/** A deterministic byte stream: the same seed gives the same bytes. */
function randomBytes(length: number, seed: number): Uint8Array {
    const out = new Uint8Array(length)
    let state = seed >>> 0 || 1
    for (let i = 0; i < length; i++) {
        state ^= state << 13
        state >>>= 0
        state ^= state >>> 17
        state ^= state << 5
        state >>>= 0
        out[i] = state & 0xff
    }
    return out
}

function fileOf(bytes: Uint8Array, name: string): File {
    return new File([bytes as Uint8Array<ArrayBuffer>], name)
}

type Api = typeof import('src/ts/globalApi.svelte')
type Util = typeof import('src/ts/util')
type BusyModule = typeof import('src/ts/process/memory/busyActions')
type HoldModule = typeof import('src/ts/storage/assetDeleteHold')

interface World {
    api: Api
    util: Util
    busy: BusyModule
    hold: HoldModule
}

/** A fresh module graph: a fresh page load for every memory the facade, the picked sets and the meter keep. */
async function loadWorld(): Promise<World> {
    vi.resetModules()
    const api = await import('src/ts/globalApi.svelte')
    const util = await import('src/ts/util')
    const busy = await import('src/ts/process/memory/busyActions')
    const hold = await import('src/ts/storage/assetDeleteHold')
    return { api, util, busy, hold }
}

function useTauri(os: 'linux' | 'windows' | 'android'): void {
    h.platform.isTauri = true
    h.platform.isNodeServer = false
    h.os = os
    const platform = os === 'windows' ? 'windows' : 'posix'
    fakeFs.setPlatform(platform)
    fakePaths.setPlatform(platform)
    fakeFs.setAppDataRoot(fakePaths.appDataDirectory(platform))
    fakeFs.directories.add('assets')
}

function assetFiles(): string[] {
    return Array.from(fakeFs.files.keys()).filter((key) => key.startsWith('assets/'))
}

function leftoverTemps(): string[] {
    return assetFiles().filter((key) => key.includes('risu-write-'))
}

/** The decoded size of every `write_chunk` payload that carried bytes, in order. */
function dataWrites(): number[] {
    return desktop.chunk.chunkSizes.filter((size) => size > 0)
}

function fills(): { uri: string, id: string }[] {
    return desktop.chunk.callsOf('native_asset_fill').map((call) => ({ uri: String(call.args.uri), id: String(call.args.id) }))
}

function stored(key: string): Uint8Array | undefined {
    return fakeFs.files.get(key)
}

function meterOf(): AssetSaveMeterHandle | undefined {
    return (globalThis as { __risuAssetSaveMeter?: AssetSaveMeterHandle }).__risuAssetSaveMeter
}

let picker: DomPicker

/** The user picks `files` through the opted-in picker while the host captured `uris`; the sources open by URI. */
async function pickFiles(world: World, files: File[], uris: string[], sources: Uint8Array[] = []): Promise<File[]> {
    bridge.uris = uris
    sources.forEach((bytes, index) => desktop.chunk.nativeSources.set(uris[index], bytes))
    const pending = world.util.selectMultipleFileObjects(['png', 'mp4'], { nativeSource: true })
    picker.pick(files)
    const picked = await pending
    if (picked === null) {
        throw new Error('setup: nothing was picked')
    }
    return picked
}

const URI = (n: number) => `content://example.invalid/doc/${n}`

beforeEach(() => {
    h.platform.isTauri = false
    h.platform.isNodeServer = false
    h.os = 'linux'
    measureBox.on = true
    sink.throwNow = false
    bridge.armed.length = 0
    bridge.takeAll.length = 0
    bridge.take.length = 0
    bridge.uris = []
    fakeFs.reset()
    fakePaths.reset()
    desktop.reset()
    localStorage.clear()
    meterOf()?.reset()
    delete (globalThis as { __risuAssetSaveMeter?: AssetSaveMeterHandle }).__risuAssetSaveMeter
    picker = installDomPicker()
})

afterEach(() => {
    picker.restore()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('a picked pick saved through the native route', () => {
    test('PB1 reproducer: a 2-file pick of 17 MiB files saves with no non-empty write_chunk and 2 fills, and the keys are the page route keys', async () => {
        useTauri('android')
        const first = randomBytes(LARGE + 5, 11)
        const second = randomBytes(LARGE + 9, 12)
        const world = await loadWorld()
        const [a, b] = await pickFiles(world, [fileOf(first, 'a.png'), fileOf(second, 'b.png')], [URI(1), URI(2)], [first, second])

        const keyA = await world.api.saveAssetFromBlob(a, 'png')
        const keyB = await world.api.saveAssetFromBlob(b, 'png')

        expect(keyA).toBe(`assets/${sha256Hex(first)}.png`)
        expect(keyB).toBe(`assets/${sha256Hex(second)}.png`)
        expect(dataWrites()).toEqual([])
        expect(fills().map((fill) => fill.uri)).toEqual([URI(1), URI(2)])
        expect(Buffer.compare(Buffer.from(stored(keyA) ?? []), Buffer.from(first))).toBe(0)
        expect(Buffer.compare(Buffer.from(stored(keyB) ?? []), Buffer.from(second))).toBe(0)
        expect(assetFiles().sort()).toEqual([keyA, keyB].sort())
        expect(bridge.takeAll).toHaveLength(1)
        expect(bridge.take).toEqual([])
        expect(bridge.armed).toEqual([bridge.takeAll[0]])
        expect(bridge.armed[0]).toMatch(/^[0-9a-f]{32}$/)
    })

    test.each([
        ['no name', ''],
        ['a usable extension', 'cover.webp'],
        ['an extension of 17 characters', `cover.${'x'.repeat(17)}`],
        ['an extension of 16 characters', `cover.${'x'.repeat(16)}`],
        ['no extension', 'cover'],
    ])('PB2 compatibility guard (passes before and after): for %s the native route and the page route give one key, whatever the File is named', async (_label, fileName) => {
        useTauri('android')
        const bytes = randomBytes(LARGE + 3, 21)
        const world = await loadWorld()
        const [picked] = await pickFiles(world, [fileOf(bytes, 'picked.mp4')], [URI(1)], [bytes])

        const native = await world.api.saveAssetFromBlob(picked, fileName)
        expect(dataWrites()).toEqual([])
        fakeFs.files.delete(native)
        const page = await world.api.saveAssetFromBlob(fileOf(bytes, 'picked.mp4'), fileName)

        expect(native).toBe(world.api.assetKeyFor(sha256Hex(bytes), fileName))
        expect(page).toBe(native)
    })

    test('PB3 guard: the key is noted as written and a held deletion settles before the final chunk', async () => {
        useTauri('android')
        const bytes = randomBytes(LARGE + 1, 31)
        const world = await loadWorld()
        const [picked] = await pickFiles(world, [fileOf(bytes, 'a.png')], [URI(1)], [bytes])
        const key = `assets/${sha256Hex(bytes)}.png`
        let releaseDeletion: () => void = () => { }
        const deletion = world.hold.holdAssetDeletion(() => new Promise<void>((resolve) => { releaseDeletion = resolve }))

        const saving = world.api.saveAssetFromBlob(picked, 'png')
        await vi.waitFor(() => expect(world.api.listAssetsWrittenThisPage()).toContain(key))

        // The fill is done and the key is noted, but the held deletion keeps the rename from being asked for.
        expect(fills()).toHaveLength(1)
        expect(desktop.chunk.callsOf('write_chunk')).toHaveLength(1)
        expect(assetFiles().some((name) => name === key)).toBe(false)
        releaseDeletion()
        await deletion
        expect(await saving).toBe(key)
        expect(desktop.chunk.callsOf('write_chunk')).toHaveLength(2)
        expect(assetFiles()).toEqual([key])
    })

    test('guard: a file the extension filter drops still counts in the pick, so the links stay in the chooser order', async () => {
        useTauri('android')
        const bytes = randomBytes(LARGE + 6, 36)
        const world = await loadWorld()
        // The chooser returned two files and the host captured two links; only the second file is an accepted extension.
        const picked = await pickFiles(world, [fileOf(Uint8Array.of(1), 'notes.txt'), fileOf(bytes, 'a.png')], [URI(1), URI(2)])
        desktop.chunk.nativeSources.set(URI(2), bytes)

        expect(picked.map((file) => file.name)).toEqual(['a.png'])
        const key = await world.api.saveAssetFromBlob(picked[0], 'png')

        expect(key).toBe(`assets/${sha256Hex(bytes)}.png`)
        expect(fills().map((fill) => fill.uri)).toEqual([URI(2)])
        expect(dataWrites()).toEqual([])
    })

    test('PB9 guard: the asset choke point is held during the fill', async () => {
        useTauri('android')
        const bytes = randomBytes(LARGE + 1, 41)
        const world = await loadWorld()
        const [picked] = await pickFiles(world, [fileOf(bytes, 'a.png')], [URI(1)], [bytes])
        let release: () => void = () => { }
        desktop.chunk.holdNativeFills(new Promise<void>((resolve) => { release = resolve }))
        expect(world.busy.chokePointInFlight('asset')).toBe(0)

        const saving = world.api.saveAssetFromBlob(picked, 'png')
        await vi.waitFor(() => expect(fills()).toHaveLength(1))

        expect(world.busy.chokePointInFlight('asset')).toBe(1)
        release()
        await saving
        expect(world.busy.chokePointInFlight('asset')).toBe(0)
    })
})

describe('what takes the page route', () => {
    async function pageRouteSave(bytes: Uint8Array, world: World, picked: File): Promise<string> {
        const key = await world.api.saveAssetFromBlob(picked, 'png')
        expect(key).toBe(`assets/${sha256Hex(bytes)}.png`)
        expect(Buffer.compare(Buffer.from(stored(key) ?? []), Buffer.from(bytes))).toBe(0)
        expect(leftoverTemps()).toEqual([])
        return key
    }

    test('PB4 guard: a takeAll of nothing, a different count, a fill refusal and a wrong length each take the page route and leave no temp', async () => {
        useTauri('android')
        const cases: { label: string, uris: string[], fault?: Parameters<typeof desktop.chunk.failNativeFills>[0], fills: number, reason?: string }[] = [
            { label: 'takeAll empty', uris: [], fills: 0 },
            { label: 'count differs', uris: [URI(1), URI(2)], fills: 0 },
            { label: 'mismatch', uris: [URI(1)], fault: () => ({ status: 'mismatch' }), fills: 1 },
            { label: 'openFailed', uris: [URI(1)], fault: () => ({ status: 'openFailed' }), fills: 1 },
            { label: 'malformed length', uris: [URI(1)], fault: () => ({ lengthDelta: 1 }), fills: 1, reason: 'malformed' },
            { label: 'invoke rejects', uris: [URI(1)], fault: () => ({ reject: 'the call failed' }), fills: 1 },
        ]
        for (const entry of cases) {
            desktop.reset()
            fakeFs.reset()
            fakeFs.directories.add('assets')
            useTauri('android')
            desktop.chunk.failNativeFills(entry.fault)
            const bytes = randomBytes(LARGE + 7, 51)
            const world = await loadWorld()
            const [picked] = await pickFiles(world, [fileOf(bytes, 'a.png')], entry.uris, [bytes])

            await pageRouteSave(bytes, world, picked)

            expect(fills(), entry.label).toHaveLength(entry.fills)
            expect(dataWrites().reduce((sum, size) => sum + size, 0), entry.label).toBe(bytes.length)
            if (entry.reason !== undefined) {
                expect(meterOf()?.all().at(-1), entry.label).toMatchObject({ route: 'page', reason: entry.reason })
            }
        }
    })

    test('PB5 guard: a storageFull answer shows the device-full text with no page-route retry', async () => {
        useTauri('android')
        const bytes = randomBytes(LARGE + 2, 52)
        desktop.chunk.failNativeFills(() => ({ status: 'storageFull', detail: 'no space' }))
        const world = await loadWorld()
        const [picked] = await pickFiles(world, [fileOf(bytes, 'big.png')], [URI(1)], [bytes])

        const error = await world.api.saveAssetFromBlob(picked, 'png').then(() => null, (reason: unknown) => reason)

        expect(error).toBeInstanceOf(world.api.AssetStorageFullError)
        expect((error as Error).message).toBe(language.assetSaveDeviceStorageFull('big.png'))
        expect(dataWrites()).toEqual([])
        expect(leftoverTemps()).toEqual([])
        expect(assetFiles()).toEqual([])
    })

    test('PB6 guard: after file 2 fails natively, file 1 stays native and files 2 and 3 take the page route with no fill for file 3', async () => {
        useTauri('android')
        const files = [randomBytes(LARGE + 1, 61), randomBytes(LARGE + 2, 62), randomBytes(LARGE + 3, 63)]
        desktop.chunk.failNativeFills((call) => call.uri === URI(2) ? { status: 'sourceRead' } : undefined)
        const world = await loadWorld()
        const picked = await pickFiles(world, files.map((bytes, i) => fileOf(bytes, `f${i}.png`)), [URI(1), URI(2), URI(3)], files)

        const keys: string[] = []
        for (const file of picked) {
            keys.push(await world.api.saveAssetFromBlob(file, 'png'))
        }

        expect(keys).toEqual(files.map((bytes) => `assets/${sha256Hex(bytes)}.png`))
        expect(fills().map((fill) => fill.uri)).toEqual([URI(1), URI(2)])
        expect(dataWrites().reduce((sum, size) => sum + size, 0)).toBe(files[1].length + files[2].length)
        expect(leftoverTemps()).toEqual([])
        expect(bridge.takeAll).toHaveLength(1)
    })

    test('PB7 compatibility guard (passes before and after): a 15 MiB registered file is read whole with no takeAll and no fill', async () => {
        useTauri('android')
        const bytes = randomBytes(15 * MIB, 71)
        const world = await loadWorld()
        const [picked] = await pickFiles(world, [fileOf(bytes, 'small.png')], [URI(1)], [bytes])

        const key = await world.api.saveAssetFromBlob(picked, 'png')

        expect(key).toBe(`assets/${sha256Hex(bytes)}.png`)
        expect(bridge.takeAll).toEqual([])
        expect(fills()).toEqual([])
        expect(Buffer.compare(Buffer.from(stored(key) ?? []), Buffer.from(bytes))).toBe(0)
    })

    test('PB11 guard: a registered File above the asset limit is refused before any takeAll or fill', async () => {
        useTauri('android')
        const world = await loadWorld()
        const file = fileOf(Uint8Array.of(1), 'huge.mp4')
        Object.defineProperty(file, 'size', { value: GIB + 1 })
        Object.defineProperty(file, 'slice', { value: () => { throw new Error('a file above the limit must not be sliced') } })
        const [picked] = await pickFiles(world, [file], [URI(1)])
        const { AssetTooLargeError } = await import('src/ts/storage/pickedAssetLimit')

        await expect(world.api.saveAssetFromBlob(picked, 'mp4')).rejects.toBeInstanceOf(AssetTooLargeError)

        expect(bridge.takeAll).toEqual([])
        expect(fills()).toEqual([])
    })

    test('PB12 guard: two saves of one pick take the links once, fill with distinct ids, and a failure of one never aborts the other fill', async () => {
        useTauri('android')
        const first = randomBytes(LARGE + 1, 121)
        const second = randomBytes(LARGE + 2, 122)
        let failedUri = ''
        desktop.chunk.failNativeFills((call) => {
            if (call.index === 0) {
                failedUri = call.uri
                return { status: 'sourceRead' }
            }
            return undefined
        })
        let release: () => void = () => { }
        desktop.chunk.holdNativeFills(new Promise<void>((resolve) => { release = resolve }))
        const world = await loadWorld()
        const [a, b] = await pickFiles(world, [fileOf(first, 'a.png'), fileOf(second, 'b.png')], [URI(1), URI(2)], [first, second])

        const saving = Promise.all([world.api.saveAssetFromBlob(a, 'png'), world.api.saveAssetFromBlob(b, 'png')])
        await vi.waitFor(() => expect(fills()).toHaveLength(2))
        release()
        const keys = await saving

        expect(bridge.takeAll).toHaveLength(1)
        expect(new Set(fills().map((fill) => fill.id)).size).toBe(2)
        expect(keys).toEqual([`assets/${sha256Hex(first)}.png`, `assets/${sha256Hex(second)}.png`])
        const failedBytes = failedUri === URI(1) ? first : second
        // Only the file whose fill failed went through the page route; the other fill ran to its end.
        expect(dataWrites().reduce((sum, size) => sum + size, 0)).toBe(failedBytes.length)
        expect(leftoverTemps()).toEqual([])
    })

    test('PB13 guard: two 17 MiB files with equal windows and different bytes are neither filled, and the keys are the page route keys', async () => {
        useTauri('android')
        const first = randomBytes(LARGE, 131)
        const second = first.slice()
        // A byte between the first two sampled windows differs; every sampled window is equal.
        second[100_000] ^= 0xff
        const world = await loadWorld()
        const [a, b] = await pickFiles(world, [fileOf(first, 'a.png'), fileOf(second, 'b.png')], [URI(1), URI(2)], [first, second])

        const keyA = await world.api.saveAssetFromBlob(a, 'png')
        const keyB = await world.api.saveAssetFromBlob(b, 'png')

        expect(fills()).toEqual([])
        expect(keyA).toBe(`assets/${sha256Hex(first)}.png`)
        expect(keyB).toBe(`assets/${sha256Hex(second)}.png`)
        expect(dataWrites().reduce((sum, size) => sum + size, 0)).toBe(first.length + second.length)
    })

    test('PB14 guard: links in the wrong order fail the size check of the first file, and both files take the page route with the right keys', async () => {
        useTauri('android')
        const first = randomBytes(LARGE + 4, 141)
        const second = randomBytes(LARGE + 8 * 1024, 142)
        const world = await loadWorld()
        const [a, b] = await pickFiles(world, [fileOf(first, 'a.png'), fileOf(second, 'b.png')], [URI(2), URI(1)])
        desktop.chunk.nativeSources.set(URI(1), first)
        desktop.chunk.nativeSources.set(URI(2), second)

        const keyA = await world.api.saveAssetFromBlob(a, 'png')
        const keyB = await world.api.saveAssetFromBlob(b, 'png')

        expect(fills().map((fill) => fill.uri)).toEqual([URI(2)])
        expect(keyA).toBe(`assets/${sha256Hex(first)}.png`)
        expect(keyB).toBe(`assets/${sha256Hex(second)}.png`)
        expect(leftoverTemps()).toEqual([])
    })

    test('guard: two equal-size files with different windows and links in the wrong order take the page route with their own keys, and every fill carries the 8 sampled windows of its file', async () => {
        useTauri('android')
        const first = randomBytes(LARGE + 4, 161)
        const second = randomBytes(LARGE + 4, 162)
        const world = await loadWorld()
        const [a, b] = await pickFiles(world, [fileOf(first, 'a.png'), fileOf(second, 'b.png')], [URI(2), URI(1)])
        desktop.chunk.nativeSources.set(URI(1), first)
        desktop.chunk.nativeSources.set(URI(2), second)

        const keyA = await world.api.saveAssetFromBlob(a, 'png')
        const keyB = await world.api.saveAssetFromBlob(b, 'png')

        expect(keyA).toBe(`assets/${sha256Hex(first)}.png`)
        expect(keyB).toBe(`assets/${sha256Hex(second)}.png`)
        expect(Buffer.compare(Buffer.from(stored(keyA) ?? []), Buffer.from(first))).toBe(0)
        expect(Buffer.compare(Buffer.from(stored(keyB) ?? []), Buffer.from(second))).toBe(0)
        expect(fills().map((fill) => fill.uri)).toEqual([URI(2)])
        const { sampleOffsets } = await import('src/ts/drive/nativeImport')
        const calls = desktop.chunk.callsOf('native_asset_fill')
        expect(calls).toHaveLength(1)
        for (const call of calls) {
            const windows = call.args.windows as { offset: number, data: string }[]
            expect(windows).toHaveLength(8)
            expect(windows.map((window) => window.offset)).toEqual(sampleOffsets(first.length))
            for (const window of windows) {
                const sent = Buffer.from(window.data, 'base64')
                expect(sent.length).toBeGreaterThan(0)
                expect(Buffer.compare(sent, Buffer.from(first.subarray(window.offset, window.offset + sent.length)))).toBe(0)
            }
        }
    })
    test('PB15 guard: the link of a 1 MiB file in the pick is never sent to a fill', async () => {
        useTauri('android')
        const small = randomBytes(MIB, 151)
        const large = randomBytes(LARGE + 1, 152)
        const world = await loadWorld()
        const [a, b] = await pickFiles(world, [fileOf(small, 'small.png'), fileOf(large, 'large.png')], [URI(1), URI(2)], [small, large])

        await world.api.saveAssetFromBlob(a, 'png')
        await world.api.saveAssetFromBlob(b, 'png')

        expect(fills().map((fill) => fill.uri)).toEqual([URI(2)])
    })
})

describe('arming the picker', () => {
    async function openPicker(world: World, opts?: { nativeSource?: boolean }): Promise<void> {
        const pending = world.util.selectMultipleFileObjects(['png'], opts)
        picker.cancel()
        await pending
    }

    test('PB8 compatibility guard (passes before and after): a picker that does not opt in never arms the host', async () => {
        useTauri('android')
        const world = await loadWorld()

        await openPicker(world)

        expect(bridge.armed).toEqual([])
    })

    test.each([
        ['desktop', true, 'windows' as const],
        ['web', false, 'android' as const],
    ])('PB8 compatibility guard (passes before and after): an opted-in picker on %s never arms the host', async (_label, isTauri, os) => {
        useTauri(os)
        h.platform.isTauri = isTauri
        const world = await loadWorld()

        await openPicker(world, { nativeSource: true })

        expect(bridge.armed).toEqual([])
    })

    test('PB8 guard: an opted-in picker on Android arms the host once, before the chooser opens', async () => {
        useTauri('android')
        const world = await loadWorld()

        const pending = world.util.selectMultipleFileObjects(['png'], { nativeSource: true })
        expect(bridge.armed).toHaveLength(1)
        expect(picker.inputs).toHaveLength(1)
        picker.cancel()
        await pending
        expect(bridge.armed).toHaveLength(1)
    })

    test('PB10 compatibility guard (passes before and after): a native pick and its save never touch the one-shot import slot of Load Backup', async () => {
        useTauri('android')
        const bytes = randomBytes(LARGE + 1, 101)
        const world = await loadWorld()
        const [picked] = await pickFiles(world, [fileOf(bytes, 'a.png')], [URI(1)], [bytes])

        await world.api.saveAssetFromBlob(picked, 'png')

        expect(bridge.take).toEqual([])
    })
})

describe('the measurement build', () => {
    function recordsOf(): AssetSaveRecord[] {
        return meterOf()?.all() ?? []
    }

    test('AM2 guard: with MEASURE false the knobs are not read, a registered pick still fills natively, the page route keeps 4 MiB pieces and no meter global exists', async () => {
        measureBox.on = false
        localStorage.setItem('risu-measure-native-asset', 'off')
        localStorage.setItem('risu-measure-asset-piece', '8')
        useTauri('android')
        const bytes = randomBytes(LARGE, 201)
        const plain = randomBytes(LARGE, 202)
        const world = await loadWorld()
        const [picked] = await pickFiles(world, [fileOf(bytes, 'a.png')], [URI(1)], [bytes])

        await world.api.saveAssetFromBlob(picked, 'png')
        expect(fills()).toHaveLength(1)
        expect(dataWrites()).toEqual([])

        await world.api.saveAssetFromBlob(fileOf(plain, 'plain.png'), 'png')
        // 17 MiB at 4 MiB pieces: 4, 4, 4, 4 and the last 1 MiB as the final chunk.
        expect(dataWrites()).toEqual([4 * MIB, 4 * MIB, 4 * MIB, 4 * MIB, MIB])
        expect(meterOf()).toBeUndefined()
    })

    test('AM3 guard: with the switch off no takeAll and no fill happen, the page route runs and the record says forcedOff', async () => {
        localStorage.setItem('risu-measure-native-asset', 'off')
        useTauri('android')
        const bytes = randomBytes(LARGE + 3, 203)
        const world = await loadWorld()
        const [picked] = await pickFiles(world, [fileOf(bytes, 'a.png')], [URI(1)], [bytes])

        const key = await world.api.saveAssetFromBlob(picked, 'png')

        expect(key).toBe(`assets/${sha256Hex(bytes)}.png`)
        expect(bridge.takeAll).toEqual([])
        expect(fills()).toEqual([])
        expect(recordsOf()).toHaveLength(1)
        expect(recordsOf()[0]).toMatchObject({ route: 'page', reason: 'forcedOff', key, outcome: 'ok' })
    })

    test('AM4 guard: the piece knob sizes the plain page route and a native fallback, and an explicit pieceBytes wins', async () => {
        localStorage.setItem('risu-measure-asset-piece', '8')
        useTauri('android')
        const plain = randomBytes(LARGE, 204)
        const fell = randomBytes(LARGE, 205)
        const explicit = randomBytes(LARGE, 206)
        const world = await loadWorld()

        await world.api.saveAssetFromBlob(fileOf(plain, 'plain.png'), 'png')
        // 17 MiB at 8 MiB pieces: 8, 8 and the last 1 MiB as the final chunk.
        expect(dataWrites()).toEqual([8 * MIB, 8 * MIB, MIB])

        desktop.chunk.chunkSizes.length = 0
        desktop.chunk.failNativeFills(() => ({ status: 'mismatch' }))
        const [picked] = await pickFiles(world, [fileOf(fell, 'fell.png')], [URI(1)], [fell])
        await world.api.saveAssetFromBlob(picked, 'png')
        expect(dataWrites()).toEqual([8 * MIB, 8 * MIB, MIB])

        desktop.chunk.chunkSizes.length = 0
        await world.api.saveAssetFromBlob(fileOf(explicit, 'explicit.png'), 'png', { pieceBytes: 2 * MIB })
        expect(Math.max(...dataWrites())).toBe(2 * MIB)

        expect(recordsOf().map((record) => record.pieceBytes)).toEqual([8 * MIB, 8 * MIB, 2 * MIB])
    })

    test('AM5 guard: one record per save that reaches route selection, with route, reason, timings, key, size and outcome', async () => {
        useTauri('android')
        const ok = randomBytes(LARGE + 1, 207)
        const fell = randomBytes(LARGE + 2, 208)
        const small = randomBytes(MIB, 209)
        const full = randomBytes(LARGE + 3, 210)
        desktop.chunk.failNativeFills((call) => {
            if (call.uri === URI(2)) {
                return { status: 'mismatch' }
            }
            return call.uri === URI(4) ? { status: 'storageFull' } : undefined
        })
        const world = await loadWorld()
        const [a, b, c] = await pickFiles(
            world,
            [fileOf(ok, 'ok.png'), fileOf(fell, 'fell.png'), fileOf(small, 'small.png')],
            [URI(1), URI(2), URI(3)],
            [ok, fell, small],
        )

        const okKey = await world.api.saveAssetFromBlob(a, 'png')
        const fellKey = await world.api.saveAssetFromBlob(b, 'png')
        const smallKey = await world.api.saveAssetFromBlob(c, 'png')
        // The mismatch of file 2 disables its pick, so the storage-full file comes from a fresh pick.
        const [e] = await pickFiles(world, [fileOf(full, 'full.png')], [URI(4)], [full])
        await expect(world.api.saveAssetFromBlob(e, 'png')).rejects.toBeInstanceOf(world.api.AssetStorageFullError)

        const records = recordsOf()
        expect(records).toHaveLength(4)
        expect(records[0]).toMatchObject({
            route: 'native', reason: null, key: okKey, outcome: 'ok', size: ok.length, pieceBytes: null,
            rust: { open: 1, read: 2, hash: 3, write: 4, total: 10 },
        })
        expect(records[1]).toMatchObject({ route: 'page', reason: 'mismatch', key: fellKey, outcome: 'ok', size: fell.length, rust: null })
        expect(records[2]).toMatchObject({ route: 'whole', reason: null, key: smallKey, outcome: 'ok', size: small.length, rust: null })
        expect(records[3]).toMatchObject({ route: 'native', reason: 'storageFull', key: null, outcome: 'threw', size: full.length })
        expect(records.every((record) => record.ms >= 0)).toBe(true)
        meterOf()?.reset()
        expect(recordsOf()).toEqual([])
    })

    test('AM5 guard: a save refused for its size before any route is chosen leaves no record', async () => {
        useTauri('android')
        const world = await loadWorld()
        await world.api.saveAssetFromBlob(fileOf(randomBytes(100, 211), 'tiny.png'), 'png')
        expect(recordsOf()).toHaveLength(1)
        const huge = fileOf(Uint8Array.of(1), 'huge.mp4')
        Object.defineProperty(huge, 'size', { value: GIB + 1 })
        const { AssetTooLargeError } = await import('src/ts/storage/pickedAssetLimit')

        await expect(world.api.saveAssetFromBlob(huge, 'mp4')).rejects.toBeInstanceOf(AssetTooLargeError)

        expect(recordsOf()).toHaveLength(1)
    })

    test('AM6 guard: a record sink that throws never changes a save: the key is returned, and a failing save throws its own error', async () => {
        sink.throwNow = true
        useTauri('android')
        const ok = randomBytes(LARGE + 1, 212)
        const full = randomBytes(LARGE + 2, 213)
        desktop.chunk.failNativeFills((call) => call.uri === URI(2) ? { status: 'storageFull' } : undefined)
        const world = await loadWorld()
        const [a] = await pickFiles(world, [fileOf(ok, 'ok.png')], [URI(1)], [ok])
        expect(await world.api.saveAssetFromBlob(a, 'png')).toBe(`assets/${sha256Hex(ok)}.png`)
        const [b] = await pickFiles(world, [fileOf(full, 'full.png')], [URI(2)], [full])
        await expect(world.api.saveAssetFromBlob(b, 'png')).rejects.toBeInstanceOf(world.api.AssetStorageFullError)
    })
})
