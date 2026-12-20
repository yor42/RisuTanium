/**
 * `runBulkExport` (src/ts/characterBulk.ts) over the REAL `exportCharacterCard`, `cardExportCopy`, `Zip64Writer` and
 * entry channel, with the platform replaced: the asset reads, the writers (the ZIP destination records what it is
 * handed), the alerts, the task card and the database. A mocked writer is not evidence of native file behaviour.
 * All rows are new-rule tests with no pre-fix base; each is accepted by the named scratch mutant it fails.
 *
 * Limitation (accepted, T4-N10): a card that fails after bytes were written leaves an unnamed orphan region in the ZIP.
 * Readers of the central directory (the two used here) never see it; a reader that walks local headers in sequence
 * stops at the abandoned entry, so the entries after it are reachable only through the directory.
 */
import { writable } from 'svelte/store'
import { unzipSync } from 'fflate'
import { afterEach, beforeEach, describe, test, expect, vi } from 'vitest'
import type { Database, folder } from './storage/database.svelte'
import type { ExportByteWriter } from './exportWriters'

//#region module mocks

const h = vi.hoisted(() => {
    process.env.TZ = 'Asia/Seoul'
    return {
        single: [] as Uint8Array[],
        assets: new Map<string, Uint8Array>(),
        failReads: new Set<string>(),
        failReencode: new Set<Uint8Array>(),
        finished: [] as { headline: string, summary: string[] }[],
        cancelledCount: { n: 0 },
        failedCount: { n: 0 },
        closedCount: { n: 0 },
    }
})

// Every `deflateSync` is recorded with whether it ran on the calling thread and whether the run was cancelled by then.
const deflateProbe = vi.hoisted(() => ({
    inWorker: (): boolean => false,
    cancelled: (): boolean => false,
    calls: [] as { size: number, inWorker: boolean, cancelled: boolean }[],
    // Every streaming `Deflate.push`, with whether it ran on the calling thread.
    pushes: [] as { size: number, inWorker: boolean }[],
}))
vi.mock('fflate', async (importOriginal) => {
    const actual = await importOriginal<typeof import('fflate')>()
    class CountingDeflate extends actual.Deflate {
        push(chunk: Uint8Array, final?: boolean): void {
            deflateProbe.pushes.push({ size: chunk.length, inWorker: deflateProbe.inWorker() })
            super.push(chunk, final)
        }
    }
    return {
        ...actual,
        Deflate: CountingDeflate,
        deflateSync: (data: Uint8Array, options?: Parameters<typeof actual.deflateSync>[1]) => {
            deflateProbe.calls.push({ size: data.length, inWorker: deflateProbe.inWorker(), cancelled: deflateProbe.cancelled() })
            return actual.deflateSync(data, options)
        },
    }
})

// The page's own deflater of the chats export, counted; it deflates through the same client over the fake worker.
const liveProbe = vi.hoisted(() => ({ made: 0 }))
vi.mock('./drive/rtbBlockClient', async (importOriginal) => {
    const actual = await importOriginal<typeof import('./drive/rtbBlockClient')>()
    return {
        ...actual,
        liveBlockDeflater: (cancel: Parameters<typeof actual.liveBlockDeflater>[0]) => {
            liveProbe.made += 1
            return actual.createBlockDeflater({ cancel })
        },
    }
})

vi.mock('uuid', () => ({ v4: () => 'uuid-1' }))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: true,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    BaseDirectory: { AppData: 0 },
}))

vi.mock(import('src/ts/upstreamAgreement'), () => ({
    askUpstreamAgreement: vi.fn(async () => true),
    isUpstreamAccepted: vi.fn(() => true),
    publishUpstreamAccepted: vi.fn(),
}) as unknown as typeof import('src/ts/upstreamAgreement'))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        CharEmotion: writable({}),
        MobileGUIStack: writable([]),
        OpenRealmStore: writable(null),
        HideIconStore: { set: vi.fn() },
        ReloadGUIPointer: { set: vi.fn() },
        SettingsMenuIndex: { set: vi.fn() },
        ShowRealmFrameStore: { set: vi.fn() },
        alertStore: { set: vi.fn(), subscribe: vi.fn(), update: vi.fn() },
        moduleBackgroundEmbedding: { set: vi.fn() },
        settingsOpen: { set: vi.fn() },
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), async () => {
    const { AppendableBuffer } = await import('src/ts/byteBuffer')
    interface Cancel { onCancel(action: () => void): void, throwIfCancelled(): void }
    class LocalWriter {
        writer: ExportByteWriter | undefined
        cancel: Cancel | undefined
        async init() { return true }
        useCancel(cancel: Cancel) {
            this.cancel = cancel
            cancel.onCancel(() => { void this.writer?.abort?.() })
        }
        abort(reason: unknown) { void this.writer?.abort?.(reason) }
        async write(data: Uint8Array) {
            this.cancel?.throwIfCancelled()
            if (this.writer) {
                await this.writer.write(data)
            } else {
                h.single.push(data.slice())
            }
        }
        async close() {
            this.cancel?.throwIfCancelled()
            await this.writer?.close()
        }
    }
    return {
        AppendableBuffer,
        AssetSourceChangedError: class extends Error { },
        BlankWriter: class {
            async init() { }
            async write() { }
            async end() { }
        },
        LocalWriter,
        VirtualWriter: class { },
        changeChatTo: vi.fn(),
        checkCharOrder: vi.fn(),
        downloadFile: vi.fn(),
        getFileSrc: vi.fn(),
        requiresFullEncoderReload: { state: false },
        forageStorage: {
            keys: vi.fn(async () => []),
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
        },
        loadAsset: vi.fn(async (key: string) => h.assets.get(key)),
        openURL: vi.fn(),
        pieceStoreOrNull: vi.fn(async () => null),
        readImage: vi.fn(async (key: string) => {
            if (h.failReads.has(key)) {
                throw new Error(`disk read failed: ${key}`)
            }
            return h.assets.get(key)
        }),
        saveAsset: vi.fn(async () => 'saved'),
        saveAssetFromPieces: vi.fn(async () => { throw new Error('pieces are not used by a small card') }),
    } as unknown as typeof import('src/ts/globalApi.svelte')
})

vi.mock(import('src/ts/alert'), () => ({
    alertAddCharacter: vi.fn(),
    alertCardExport: vi.fn(),
    alertClear: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertInput: vi.fn(async () => ''),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertNormalWait: vi.fn(async () => { }),
    alertSelect: vi.fn(),
    alertStore: writable({ type: 'none', msg: '' }),
    alertWait: vi.fn(),
    waitUnreadNotice: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/alertTask.svelte'), () => ({
    alertTask: vi.fn(() => ({
        detached: false,
        setStep: vi.fn(),
        setCount: vi.fn(),
        setBytes: vi.fn(),
        lockCancel: vi.fn(),
        close: vi.fn(() => { h.closedCount.n++ }),
        finish: vi.fn(async (result: { headline: string, summary: string[] }) => { h.finished.push(result) }),
        fail: vi.fn(async () => { h.failedCount.n++ }),
        settleCancel: vi.fn(async () => { h.cancelledCount.n++ }),
    })),
    taskShown: vi.fn(() => false),
}) as unknown as typeof import('src/ts/alertTask.svelte'))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => (globalThis as unknown as { __testDBState: Database }).__testDBState),
    setDatabase: vi.fn(),
    importPreset: vi.fn(),
    setCurrentCharacter: vi.fn(),
    getCurrentCharacter: vi.fn(),
    getCurrentChat: vi.fn(),
    presetTemplate: { name: 'test-preset' },
    saveImage: vi.fn(),
    defaultSdDataFunc: vi.fn(() => ({})),
    getCharacterByIndex: vi.fn(),
    setCharacterByIndex: vi.fn(),
    setDatabaseLite: vi.fn(),
    appVer: 'test',
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/util'), () => {
    class Semaphore {
        private available: number
        private waiting: Array<() => void> = []
        constructor(max: number) { this.available = max }
        async acquire() {
            if (this.available > 0) {
                this.available -= 1
                return
            }
            await new Promise<void>(resolve => this.waiting.push(resolve))
        }
        release() {
            const next = this.waiting.shift()
            if (next) {
                next()
                return
            }
            this.available += 1
        }
    }
    return {
        Semaphore,
        asBuffer: (a: unknown) => a,
        checkNullish: (v: unknown) => v === null || v === undefined,
        checkPersonaBinded: vi.fn(),
        decryptBuffer: vi.fn(async (d: unknown) => d),
        findCharacterbyId: vi.fn(),
        findCharacterIndexbyId: vi.fn(),
        getUserName: vi.fn(() => 'User'),
        isKnownUri: (uri: string) => uri.startsWith('http://') || uri.startsWith('https://') || uri.startsWith('ccdefault:') || uri.startsWith('embeded://'),
        selectFileByDom: vi.fn(async () => null),
        selectMultipleFile: vi.fn(),
        selectSingleFile: vi.fn(),
        sleep: vi.fn(async () => { }),
    } as unknown as typeof import('src/ts/util')
})

vi.mock(import('src/ts/media/compressImage/lossyCompression'), () => ({
    doLossyCompression: vi.fn(async (data: Uint8Array) => Buffer.from(data.map(b => b ^ 0x5a))),
}))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    parseMarkdownSafe: vi.fn(),
    hasher: vi.fn((s: string) => s),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/process/files/inlays'), () => ({
    reencodeImage: vi.fn(async (d: Uint8Array) => {
        if (h.failReencode.has(d)) {
            throw new Error('portrait re-encode failed')
        }
        return d
    }),
}) as unknown as typeof import('src/ts/process/files/inlays'))

vi.mock(import('src/ts/process/lorebook.svelte'), () => ({
    convertExternalLorebook: vi.fn(),
}) as unknown as typeof import('src/ts/process/lorebook.svelte'))

vi.mock(import('src/ts/rpack/rpack_js'), () => ({
    encodeRPack: vi.fn(async (data: Uint8Array) => Uint8Array.from(data, b => (b * 7 + 3) & 0xff)),
    decodeRPack: vi.fn(async (data: Uint8Array) => Uint8Array.from(data, b => ((b - 3 + 256) * 183) & 0xff)),
}) as unknown as typeof import('src/ts/rpack/rpack_js'))

vi.mock(import('src/ts/translator/translator'), () => ({
    translateHTML: vi.fn(),
}) as unknown as typeof import('src/ts/translator/translator'))

vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: writable(false),
}) as unknown as typeof import('src/ts/process/index.svelte'))

vi.mock(import('src/ts/process/inlayScreen'), () => ({
    updateInlayScreen: vi.fn(),
}) as unknown as typeof import('src/ts/process/inlayScreen'))

vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({
    getColdStorageItem: vi.fn(),
}) as unknown as typeof import('src/ts/process/coldstorage.svelte'))

vi.mock(import('src/ts/media/avatarThumb'), () => ({
    getAvatarThumbSrc: vi.fn(),
    isThumbEligible: vi.fn(() => false),
}) as unknown as typeof import('src/ts/media/avatarThumb'))

vi.mock(import('src/ts/process/chatOrigin'), async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, hasWorkIn: vi.fn(() => false), stopWorkIn: vi.fn() }
})

//#endregion
import { DBState } from 'src/ts/stores.svelte'
import { LocalWriter } from 'src/ts/globalApi.svelte'
import { alertError } from 'src/ts/alert'
import { language } from 'src/lang'
import { ExportCancelToken } from 'src/ts/exportCancel'
import { allChatsPayload } from 'src/ts/characters'
import { cardExportCopy, exportCharacterCard } from 'src/ts/characterCards'
import { runBulkExport, type BulkExportDeps, type BulkExportFormat, type BulkExportResult } from './characterBulk'
import { bytesSource, parseZip, readBody } from './drive/tests/rtb/zipTestParser'
import { createBlockDeflater, type BlockDeflaterHandle } from './drive/rtbBlockClient'
import { installFakeBlockWorker, type FakeBlockController, type FakeBlockOptions } from './drive/tests/fakeBlockWorker'

//#region fixtures and helpers

type CharacterFixture = Database['characters'][number]
type CardAsset = [string, string, string]

function png(seed: number): Uint8Array {
    // Bytes of the PNG signature, then the seed: the exporters only sniff the type and copy the body.
    return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, seed, seed, seed])
}

function makeChar(chaId: string, name: string, extra: Record<string, unknown> = {}): CharacterFixture {
    h.assets.set(`img-${chaId}`, png(chaId.charCodeAt(0)))
    return {
        chaId, name, type: 'character', chatPage: 0, license: 'public', image: `img-${chaId}`,
        globalLore: [], desc: `about ${name}`, firstMessage: 'hello', creatorNotes: '',
        additionalAssets: [] as CardAsset[], emotionImages: [] as CardAsset[], ccAssets: [],
        chats: [{ id: `${chaId}-chat`, message: [], note: '', name: 'Chat', localLore: [] }],
        chatFolders: [],
        ...extra,
    } as unknown as CharacterFixture
}

function installDb(characters: CharacterFixture[]): void {
    DBState.db = { characters, characterOrder: characters.map((c) => c.chaId), risutaniumCharMeta: { v: 1, entries: [] } } as unknown as Database
    ;(globalThis as unknown as { __testDBState: Database }).__testDBState = DBState.db
}

interface Sink {
    chunks: Uint8Array[]
    closed: boolean
    /** Throws from `write` once this many chunks are held. */
    failAt: number | null
    /** Called with the chunk count after each write. */
    onWrite: ((count: number) => void) | null
}

function newSink(): Sink {
    return { chunks: [], closed: false, failAt: null, onWrite: null }
}

function sinkBytes(sink: Sink): Uint8Array {
    const out = new Uint8Array(sink.chunks.reduce((sum, chunk) => sum + chunk.length, 0))
    let at = 0
    for (const chunk of sink.chunks) {
        out.set(chunk, at)
        at += chunk.length
    }
    return out
}

function depsFor(sink: Sink, format: BulkExportFormat, extra: Partial<BulkExportDeps> = {}): { deps: BulkExportDeps, tokens: ExportCancelToken[] } {
    const tokens: ExportCancelToken[] = []
    const deps: BulkExportDeps = {
        chooseFormat: async () => format,
        confirmBare: async () => true,
        openSink: async (cancel) => {
            tokens.push(cancel)
            const writer = new LocalWriter()
            writer.useCancel(cancel)
            writer.writer = {
                async write(data) {
                    if (sink.failAt !== null && sink.chunks.length >= sink.failAt) {
                        throw new Error('the destination failed')
                    }
                    sink.chunks.push(data.slice())
                    sink.onWrite?.(sink.chunks.length)
                },
                async close() { sink.closed = true },
                async abort() { },
            }
            return writer
        },
        ...extra,
    }
    return { deps, tokens }
}

function run(format: BulkExportFormat, sink: Sink, picks: { characters: CharacterFixture[], folders?: folder[] }, extra: Partial<BulkExportDeps> = {}): Promise<BulkExportResult> {
    // The Grid picks the slots of the reactive list itself, so a pick is the same object a folder member resolves to.
    const live = picks.characters.map((pick) => DBState.db.characters.find((slot) => slot.chaId === pick.chaId) as CharacterFixture)
    return runBulkExport({ characters: live, folders: picks.folders ?? [] }, depsFor(sink, format, extra).deps)
}

function entryNames(sink: Sink): string[] {
    return parseZip(bytesSource(sinkBytes(sink))).entries.map((entry) => entry.name)
}

function entryBody(sink: Sink, name: string): Uint8Array {
    const zip = parseZip(bytesSource(sinkBytes(sink)))
    const entry = zip.entries.find((candidate) => candidate.name === name)
    if (!entry) {
        throw new Error(`no entry ${name}`)
    }
    return readBody(zip, entry)
}

const summaryText = (): string => h.finished.flatMap((result) => result.summary).join('\n')

beforeEach(() => {
    h.single.length = 0
    h.assets.clear()
    h.failReads.clear()
    h.failReencode.clear()
    h.finished.length = 0
    h.cancelledCount.n = 0
    h.failedCount.n = 0
    h.closedCount.n = 0
    vi.mocked(alertError).mockClear()
    deflateProbe.calls.length = 0
    deflateProbe.inWorker = () => false
    deflateProbe.cancelled = () => false
})

//#endregion

describe('runBulkExport', () => {
    test('T4-N9: a folder of two and a picked character give one entry each, once, in pick-then-folder order', async () => {
        const a = makeChar('a', 'Ann')
        const b = makeChar('b', 'Bob')
        const c = makeChar('c', 'Cy')
        installDb([a, b, c])
        const box: folder = { name: 'Box', data: ['a', 'b'], color: '', id: 'f1' }
        const sink = newSink()
        const result = await run('json', sink, { characters: [c, a], folders: [box] })
        expect(result.outcome).toBe('done')
        expect(entryNames(sink)).toEqual(['Cy_export.json', 'Ann_export.json', 'Bob_export.json'])
        expect(sink.closed).toBe(true)
    })

    test('T4-N9: two characters with the same name get unique entries', async () => {
        const a = makeChar('a', 'Same')
        const b = makeChar('b', 'same')
        installDb([a, b])
        const sink = newSink()
        await run('json', sink, { characters: [a, b] })
        expect(entryNames(sink)).toEqual(['Same_export.json', 'same_export (2).json'])
    })

    test('T4-N12: a private character is skipped and listed; the other two are exported', async () => {
        const a = makeChar('a', 'Ann')
        const p = makeChar('p', 'Priv', { license: 'private' })
        const b = makeChar('b', 'Bob')
        installDb([a, p, b])
        const sink = newSink()
        const result = await run('json', sink, { characters: [a, p, b] })
        expect(entryNames(sink)).toEqual(['Ann_export.json', 'Bob_export.json'])
        expect(result.skipped).toEqual([{ name: 'Priv', reason: expect.any(String) }])
        expect(summaryText()).toContain('Priv')
    })

    test('T4-N10: a CharX that fails on its second asset after bytes went out is abandoned; the neighbours stay readable and the notice names it', async () => {
        const assets = (id: string): CardAsset[] => [[`one-${id}`, `a1-${id}`, 'png'], [`two-${id}`, `a2-${id}`, 'png']]
        const make = (id: string, name: string) => {
            for (const asset of assets(id)) {
                h.assets.set(asset[1], png(7))
            }
            return makeChar(id, name, { additionalAssets: assets(id) })
        }
        const first = make('a', 'First')
        const second = make('b', 'Second')
        const third = make('c', 'Third')
        installDb([first, second, third])
        h.failReads.add('a2-b')
        const sink = newSink()
        const result = await run('charx', sink, { characters: [first, second, third] })
        expect(result.outcome).toBe('done')
        expect(result.skipped.map((skip) => skip.name)).toEqual(['Second'])
        // the central directory lists entries 1 and 3
        expect(entryNames(sink)).toEqual(['First_export.charx', 'Third_export.charx'])
        // and a second reader agrees; each entry is itself a CharX (a ZIP)
        const unzipped = unzipSync(sinkBytes(sink))
        expect(Object.keys(unzipped).sort()).toEqual(['First_export.charx', 'Third_export.charx'])
        expect(Object.keys(unzipSync(unzipped['First_export.charx'])).some((name) => name === 'card.json')).toBe(true)
        expect(summaryText()).toContain('Second')
    })

    test('T4-N11: CharX without assets keeps the portrait, card.json and module.risum; the live source is not touched', async () => {
        const extra: CardAsset[] = [['e1', 'x1', 'png'], ['e2', 'x2', 'png'], ['e3', 'x3', 'png']]
        for (const asset of extra) {
            h.assets.set(asset[1], png(9))
        }
        const a = makeChar('a', 'Ann', { additionalAssets: extra, emotionImages: [['happy', 'x1']], ccAssets: [{ type: 'x-risu-asset', uri: 'x2', name: 'cc', ext: 'png' }] })
        installDb([a])
        const before = JSON.stringify(a)
        const sink = newSink()
        await run('charxBare', sink, { characters: [a] })
        const inner = unzipSync(entryBody(sink, 'Ann_export.charx'))
        const names = Object.keys(inner)
        expect(names).toContain('card.json')
        expect(names).toContain('module.risum')
        const assetFiles = names.filter((name) => name.startsWith('assets/'))
        expect(assetFiles).toHaveLength(1)
        expect(assetFiles[0]).toMatch(/icon/)
        expect(JSON.stringify(a)).toBe(before)
        expect((a as unknown as { loreExt?: unknown }).loreExt).toBeUndefined()
    })

    test('T4-N19: a card too large for its format is listed without a dialog and the run goes on', async () => {
        const a = makeChar('a', 'Ann')
        const b = makeChar('b', 'Big')
        const c = makeChar('c', 'Cy')
        installDb([a, b, c])
        const sink = newSink()
        const result = await run('png', sink, { characters: [a, b, c] }, {
            preflight: async (copy) => copy.name === 'Big' ? { kind: 'refuse-large', names: ['huge.bin'] } : { kind: 'ok', large: new Map(), source: null },
        })
        expect(result.outcome).toBe('done')
        expect(result.skipped).toEqual([{ name: 'Big', reason: language.charBulkSkipTooLarge }])
        expect(entryNames(sink)).toEqual(['Ann_export.png', 'Cy_export.png'])
        expect(alertError).not.toHaveBeenCalled()
    })

    test('T4-N20: a cancel during the second card completes no ZIP: no central directory, no close, ended cancelled', async () => {
        const a = makeChar('a', 'Ann')
        const b = makeChar('b', 'Bob')
        const c = makeChar('c', 'Cy')
        installDb([a, b, c])
        const sink = newSink()
        const { deps, tokens } = depsFor(sink, 'json')
        sink.onWrite = () => {
            // the second card's header is the third write: header, body, descriptor of the first entry come before it
            if (sink.chunks.length === 4) {
                tokens[0].cancel()
            }
        }
        const result = await runBulkExport({ characters: DBState.db.characters.slice(0, 3), folders: [] }, deps)
        expect(result.outcome).toBe('cancelled')
        expect(sink.closed).toBe(false)
        const bytes = sinkBytes(sink)
        expect(() => parseZip(bytesSource(bytes))).toThrow()
        expect(h.cancelledCount.n).toBe(1)
        expect(h.finished).toHaveLength(0)
    })

    test('T4-N21: a failing destination ends the run as failed; it is not a skipped card', async () => {
        const a = makeChar('a', 'Ann')
        const b = makeChar('b', 'Bob')
        installDb([a, b])
        const sink = newSink()
        sink.failAt = 4
        const result = await run('json', sink, { characters: [a, b] })
        expect(result.outcome).toBe('failed')
        expect(result.skipped).toEqual([])
        expect(h.failedCount.n).toBe(1)
        expect(h.finished).toHaveLength(0)
    })

    test('T4-N24: a portrait re-encode that throws, and a card export that returns false, abandon their entries and the run continues without hanging', async () => {
        const a = makeChar('a', 'Ann')
        const b = makeChar('b', 'Bad')
        const c = makeChar('c', 'Cy')
        const d = makeChar('d', 'Dee')
        installDb([a, b, c, d])
        // PNG: `reencodeImage` receives the portrait bytes read for the card
        h.failReencode.add(h.assets.get('img-b') as Uint8Array)
        const sink = newSink()
        const real = exportCharacterCard
        const result = await run('png', sink, { characters: [a, b, c, d] }, {
            exportCard: async (copy, type, arg) => copy.name === 'Dee' ? false : real(copy, type, arg),
        })
        expect(result.outcome).toBe('done')
        expect(result.skipped.map((skip) => skip.name)).toEqual(['Bad', 'Dee'])
        expect(entryNames(sink)).toEqual(['Ann_export.png', 'Cy_export.png'])
    }, 5000)

    test('T4-G1: each card entry is byte-equal to the single export of the same copy, with no meta text', async () => {
        const extra: CardAsset[] = [['e1', 'x1', 'png']]
        h.assets.set('x1', png(5))
        const a = makeChar('a', 'Ann', { additionalAssets: extra, memo: 'private memo text' })
        installDb([a])
        // The card JSON carries modification_date in whole seconds from Date.now() and the zip stamps entries at 2-second
        // resolution, so the bulk and single runs differ when they straddle a clock boundary. Both are pinned to one instant.
        const clock = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000)
        try {
            for (const [format, type, name] of [['json', 'json', 'Ann_export.json'], ['charx', 'charx', 'Ann_export.charx']] as const) {
                const sink = newSink()
                await run(format, sink, { characters: [a] })
                h.single.length = 0
                await exportCharacterCard(cardExportCopy(a as unknown as Parameters<typeof cardExportCopy>[0]), type, { spec: 'v3' })
                const single = Buffer.concat(h.single)
                expect(Buffer.from(entryBody(sink, name)).equals(single)).toBe(true)
                expect(Buffer.from(entryBody(sink, name)).includes('risutaniumCharMeta')).toBe(false)
            }
        } finally {
            clock.mockRestore()
        }
    })

    test('T4-G2: the chats entry equals the all-chats payload, folders included; a group is included', async () => {
        const chats = [
            { id: 'c1', message: [], note: '', name: 'One', localLore: [], folderId: 'f' },
            { id: 'c2', message: [], note: '', name: 'Two', localLore: [] },
        ]
        const a = makeChar('a', 'Ann', { chats, chatFolders: [{ id: 'f', name: 'Folder', color: '', folded: false }] })
        const g = { chaId: 'g', name: 'Crew', type: 'group', chats: [{ id: 'g1', message: [], note: '', name: 'G', localLore: [] }], chatFolders: [], chatPage: 0, characters: [] } as unknown as CharacterFixture
        installDb([a, g])
        const sink = newSink()
        const result = await run('chats', sink, { characters: [a, g] })
        expect(result.skipped).toEqual([])
        expect(entryNames(sink)).toEqual(['Ann_all_chats.json', 'Crew_all_chats.json'])
        const expected = Buffer.from(JSON.stringify({ type: 'risuAllChats', ver: 2, data: a.chats, folders: a.chatFolders }), 'utf-8')
        expect(Buffer.from(entryBody(sink, 'Ann_all_chats.json')).equals(expected)).toBe(true)
        expect(Buffer.from(entryBody(sink, 'Ann_all_chats.json')).equals(allChatsPayload(a))).toBe(true)
    })

    test('a group is skipped for a card format', async () => {
        const a = makeChar('a', 'Ann')
        const g = { chaId: 'g', name: 'Crew', type: 'group', chats: [], chatFolders: [], chatPage: 0, characters: [] } as unknown as CharacterFixture
        installDb([a, g])
        const sink = newSink()
        const result = await run('json', sink, { characters: [a, g] })
        expect(result.skipped.map((skip) => skip.name)).toEqual(['Crew'])
        expect(entryNames(sink)).toEqual(['Ann_export.json'])
    })

    test('a dismissed format, confirm or save dialog writes nothing', async () => {
        const a = makeChar('a', 'Ann')
        installDb([a])
        const sink = newSink()
        expect((await run('json', sink, { characters: [a] }, { chooseFormat: async () => null })).outcome).toBe('declined')
        expect((await run('charxBare', sink, { characters: [a] }, { confirmBare: async () => false })).outcome).toBe('declined')
        expect((await run('json', sink, { characters: [a] }, { openSink: async () => null })).outcome).toBe('declined')
        expect(sink.chunks).toHaveLength(0)
    })
})

describe('the chats payload through the block worker (T-B1 to T-B4)', () => {
    const BLOCK_MIN = 256 * 1024

    function bigChats(seed: number): Record<string, unknown> {
        const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 '
        let state = seed
        const chars: string[] = []
        for (let i = 0; i < 400_000; i++) {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0
            chars.push(alphabet[state >>> 26])
        }
        return { chats: [{ id: `c${seed}`, message: [{ role: 'char', data: chars.join(''), time: 1 }], note: '', name: 'Big', localLore: [] }] }
    }

    let controller: FakeBlockController | null = null
    let handles: BlockDeflaterHandle[] = []
    let tokens: ExportCancelToken[] = []

    beforeEach(() => {
        handles = []
        tokens = []
        liveProbe.made = 0
        deflateProbe.pushes.length = 0
        deflateProbe.cancelled = () => tokens[0]?.cancelled ?? false
    })

    function fake(options: FakeBlockOptions = {}): FakeBlockController {
        controller?.uninstall()
        controller = installFakeBlockWorker(options)
        deflateProbe.inWorker = controller.inWorker
        return controller
    }

    afterEach(() => {
        controller?.uninstall()
        controller = null
    })

    const withWorker: NonNullable<BulkExportDeps['blockDeflater']> = (cancel) => {
        const handle = createBlockDeflater({ cancel })
        handles.push(handle)
        return handle
    }

    async function runChats(sink: Sink, characters: CharacterFixture[], extra: Partial<BulkExportDeps> = {}): Promise<BulkExportResult> {
        const live = characters.map((pick) => DBState.db.characters.find((slot) => slot.chaId === pick.chaId) as CharacterFixture)
        const { deps } = depsFor(sink, 'chats', {
            ...extra,
            openSink: async (cancel, busy) => {
                tokens.push(cancel)
                return await depsFor(sink, 'chats').deps.openSink!(cancel, busy)
            },
        })
        return await runBulkExport({ characters: live, folders: [] }, deps)
    }

    const mainDeflates = () => deflateProbe.calls.filter((call) => !call.inWorker)

    function rawEntries(sink: Sink) {
        const zip = parseZip(bytesSource(sinkBytes(sink)))
        return zip.entries.map((entry) => ({
            name: entry.name,
            crc: entry.crc,
            body: Buffer.from(zip.source.read(entry.local.dataStart, entry.compressedSize)),
        }))
    }

    test('the chats export without an injected deflater takes the page\'s own (liveBlockDeflater)', async () => {
        const a = makeChar('a', 'Ann', bigChats(1))
        installDb([a])
        fake()
        const sink = newSink()
        expect((await runChats(sink, [a])).outcome).toBe('done')
        expect(liveProbe.made).toBe(1)
    })

    test('T-B1 the payloads deflate in the worker and no payload of at least 256 KiB deflates on the calling thread', async () => {
        const a = makeChar('a', 'Ann', bigChats(1))
        const b = makeChar('b', 'Bob', bigChats(2))
        installDb([a, b])
        const worker = fake()
        const sink = newSink()
        const result = await runChats(sink, [a, b], { blockDeflater: withWorker })
        expect(result.outcome).toBe('done')
        expect(worker.deflateJobs()).toBe(2)
        expect(worker.posts.every((post) => post.length >= BLOCK_MIN)).toBe(true)
        expect(mainDeflates().filter((call) => call.size >= BLOCK_MIN)).toEqual([])
        expect(worker.terminations()).toBe(worker.spawns())
    })

    test('T-B2 the entries equal the main-thread run entry by entry (guard)', async () => {
        const a = makeChar('a', 'Ann', bigChats(1))
        const b = makeChar('b', 'Bob', bigChats(2))
        installDb([a, b])
        const plain = newSink()
        expect((await runChats(plain, [a, b])).outcome).toBe('done')
        fake()
        const sink = newSink()
        expect((await runChats(sink, [a, b], { blockDeflater: withWorker })).outcome).toBe('done')
        const want = rawEntries(plain)
        const got = rawEntries(sink)
        expect(got.map((entry) => `${entry.name}:${entry.crc}`)).toEqual(want.map((entry) => `${entry.name}:${entry.crc}`))
        for (const [at, entry] of got.entries()) {
            expect(entry.body.equals(want[at].body), entry.name).toBe(true)
        }
        expect(Buffer.from(entryBody(sink, 'Ann_all_chats.json')).equals(allChatsPayload(a))).toBe(true)
    })

    /** A chats payload of more than 16 MiB that compresses: one long message of seeded text. */
    function hugeChats(seed: number): Record<string, unknown> {
        const bytes = new Uint8Array(17 * 1024 * 1024)
        let state = seed
        for (let i = 0; i < bytes.length; i++) {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0
            bytes[i] = 97 + (state >>> 29)
        }
        return { chats: [{ id: `c${seed}`, message: [{ role: 'char', data: new TextDecoder().decode(bytes), time: 1 }], note: '', name: 'Huge', localLore: [] }] }
    }

    test('T-B5 a chats payload over 16 MiB held whole deflates in the worker in one batch, with the main run\'s bytes', async () => {
        const a = makeChar('a', 'Ann', hugeChats(3))
        installDb([a])
        const plain = newSink()
        expect((await runChats(plain, [a])).outcome).toBe('done')
        deflateProbe.pushes.length = 0
        const worker = fake()
        const sink = newSink()
        expect((await runChats(sink, [a], { blockDeflater: withWorker })).outcome).toBe('done')
        expect(deflateProbe.pushes.filter((push) => !push.inWorker && push.size >= BLOCK_MIN)).toEqual([])
        expect(worker.streamPosts.map((post) => post.end)).toEqual([true])
        expect(worker.terminations()).toBe(worker.spawns())
        const want = rawEntries(plain)
        const got = rawEntries(sink)
        expect(got.map((entry) => `${entry.name}:${entry.crc}`)).toEqual(want.map((entry) => `${entry.name}:${entry.crc}`))
        for (const [at, entry] of got.entries()) {
            expect(entry.body.equals(want[at].body), entry.name).toBe(true)
        }
    })

    test('T-B6 a json card export never uses the stream deflater, even with an injected handle (guard)', async () => {
        const a = makeChar('a', 'Ann', { desc: 'lorem ipsum dolor sit amet, '.repeat(30_000) })
        installDb([a])
        // The card JSON carries modification_date in whole seconds from Date.now(), and each run stamps its zip entries
        // with it at 2-second DOS resolution, so two runs that straddle a clock boundary differ in CRC. The clock is pinned
        // for both runs so the entry names, CRCs and stored bodies are comparable.
        const clock = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000)
        let plain: ReturnType<typeof newSink>
        let sink: ReturnType<typeof newSink>
        let worker: ReturnType<typeof fake>
        try {
            plain = newSink()
            expect((await run('json', plain, { characters: [a] })).outcome).toBe('done')
            worker = fake()
            sink = newSink()
            expect((await run('json', sink, { characters: [a] }, { blockDeflater: withWorker })).outcome).toBe('done')
        } finally {
            clock.mockRestore()
        }
        expect(worker.streamJobs()).toBe(0)
        const want = rawEntries(plain)
        const got = rawEntries(sink)
        expect(got.map((entry) => `${entry.name}:${entry.crc}`)).toEqual(want.map((entry) => `${entry.name}:${entry.crc}`))
        for (const [at, entry] of got.entries()) {
            expect(entry.body.equals(want[at].body), entry.name).toBe(true)
        }
    })

    test('T-B3a a cancel that arrives while the next pick is read cold deflates nothing on the calling thread', async () => {
        const a = makeChar('a', 'Ann', bigChats(1))
        const stub = makeChar('b', 'Bob', { coldstorage: 'cold-b' })
        const cold = makeChar('b', 'Bob', bigChats(2))
        installDb([a, stub])
        const worker = fake()
        const sink = newSink()
        const result = await runChats(sink, [a, stub], {
            blockDeflater: withWorker,
            readCold: async () => {
                tokens[0].cancel()
                return { status: 'ok', character: cold } as unknown as Awaited<ReturnType<NonNullable<BulkExportDeps['readCold']>>>
            },
        })
        expect(result.outcome).toBe('cancelled')
        expect(deflateProbe.calls.filter((call) => call.cancelled)).toEqual([])
        expect(worker.deflateJobs()).toBe(1)
        expect(worker.terminations()).toBe(worker.spawns())
    })

    test('T-B3b a cancel while the payload job is pending ends cancelled, deflates nothing on main and ends the worker', async () => {
        const a = makeChar('a', 'Ann', bigChats(1))
        installDb([a])
        const worker = fake({ policy: 'hold' })
        const sink = newSink()
        const running = runChats(sink, [a], { blockDeflater: withWorker })
        const sawPending = await worker.whenPending(50)
        expect(sawPending).toBe(true)
        tokens[0].cancel()
        const result = await running
        expect(result.outcome).toBe('cancelled')
        expect(deflateProbe.calls.filter((call) => call.cancelled)).toEqual([])
        expect(worker.terminations()).toBe(worker.spawns())
        expect(worker.spawns()).toBe(1)
    })

    test('T-B4 the worker ends once on success and once on a failure of the destination', async () => {
        const a = makeChar('a', 'Ann', bigChats(1))
        installDb([a])
        const worker = fake()
        const ok = newSink()
        expect((await runChats(ok, [a], { blockDeflater: withWorker })).outcome).toBe('done')
        expect(worker.spawns()).toBe(1)
        expect(worker.terminations()).toBe(1)
        const failing = newSink()
        failing.failAt = 1
        expect((await runChats(failing, [a], { blockDeflater: withWorker })).outcome).toBe('failed')
        expect(worker.spawns()).toBe(2)
        expect(worker.terminations()).toBe(2)
        expect(handles).toHaveLength(2)
    })
})
