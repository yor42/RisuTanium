// @vitest-environment happy-dom

/**
 * `importCharacter` (the file picker) and `importCharacterProcess` in `src/ts/characterCards.ts`: every picked file is
 * attempted whatever an earlier file's outcome, and the last message of the action says what did not import and why.
 *
 * The real `characterCards.ts` and `processzip.ts` run on synthetic archives, cards and images. All alert functions
 * write one slot, like the real store, so a test reads what the user would be left looking at. The confirm prompt shows
 * an 'ask' value and leaves the slot at 'none' once answered, as the real prompt does.
 */

import { createHash } from 'node:crypto'
import crc32 from 'crc/crc32'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import * as fflate from 'fflate'
import { patterned, risumBytes } from 'src/ts/process/tests/risumFixtures'

//#region module mocks

const h = vi.hoisted(() => ({
    /** what the single alert slot holds: every alert function replaces it */
    last: 'none' as string,
    errors: [] as string[],
    characters: [] as Array<Record<string, unknown>>,
    /** the files the picker hands over */
    picked: null as File[] | null,
    confirm: true,
    /** every asset save fails with this message while it is set */
    saveFails: null as string | null,
    ordered: 0,
    uuid: 0,
    /** the files a desktop open-with hands over, by path */
    files: new Map<string, Uint8Array>(),
    /** the buffer size of every plugin `read` */
    readSizes: [] as number[],
    openHandles: 0,
    /** the bytes every plugin `read` has handed out */
    bytesRead: 0,
    /** every asset save: a hash of the asset and the bytes the open files had handed out at that moment */
    saves: [] as { hash: string, bytesRead: number }[],
    os: 'windows',
}))

vi.mock('uuid', () => ({
    v4: () => `uuid-${++h.uuid}`,
}))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/upstreamAgreement'), () => ({
    askUpstreamAgreement: vi.fn(async () => true),
    isUpstreamAccepted: vi.fn(() => true),
    publishUpstreamAccepted: vi.fn(),
}) as unknown as typeof import('src/ts/upstreamAgreement'))

vi.mock(import('src/ts/alert'), () => {
    const text = (msg: string | Error) => msg instanceof Error ? msg.message : String(msg)
    return {
        alertCardExport: vi.fn(),
        alertClear: vi.fn(() => { h.last = 'none' }),
        alertConfirm: vi.fn(async () => { h.last = 'ask'; const answer = h.confirm; h.last = 'none'; return answer }),
        alertError: vi.fn((msg: string | Error) => { h.errors.push(text(msg)); h.last = 'error:' + text(msg) }),
        alertInput: vi.fn(async () => ''),
        alertMd: vi.fn(),
        alertModuleSelect: vi.fn(),
        alertNormal: vi.fn((msg: string) => { h.last = 'normal:' + msg }),
        alertStore: {
            set: (v: { type?: string, msg?: string }) => { h.last = v.type === 'none' ? 'none' : `${v.type}:${v.msg}` },
            subscribe: vi.fn(),
            update: vi.fn(),
        },
        alertWait: vi.fn((msg: string) => { h.last = 'wait:' + msg }),
    } as unknown as typeof import('src/ts/alert')
})

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    defaultSdDataFunc: vi.fn(() => ({})),
    setDatabase: vi.fn(),
    importPreset: vi.fn(),
    setCurrentCharacter: vi.fn(),
    getCurrentCharacter: vi.fn(),
    getCurrentChat: vi.fn(),
    getDatabase: vi.fn(() => ({ statics: { imports: 0 }, characters: h.characters, modules: [], goCharacterOnImport: false })),
    setDatabaseLite: vi.fn(),
    appVer: 'test',
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/util'), () => {
    class Semaphore {
        private available: number
        private readonly max: number
        private waiting: Array<() => void> = []
        constructor(max: number) { this.available = max; this.max = max }
        async acquire(): Promise<void> {
            if (this.available > 0) { this.available -= 1; return }
            await new Promise<void>((resolve) => this.waiting.push(resolve))
        }
        release(): void {
            const next = this.waiting.shift()
            if (next) { next(); return }
            if (this.available < this.max) this.available += 1
        }
    }
    return {
        asBuffer: (a: unknown) => a,
        Semaphore,
        checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
        checkPersonaBinded: vi.fn(),
        decryptBuffer: vi.fn(async (d: unknown) => d),
        isKnownUri: vi.fn(() => false),
        selectFileByDom: vi.fn(async () => h.picked),
        selectSingleFile: vi.fn(async () => null),
        sleep: vi.fn(async () => {}),
    } as unknown as typeof import('src/ts/util')
})

vi.mock(import('src/ts/characters'), () => ({
    changeChar: vi.fn(async () => {}),
    characterFormatUpdate: vi.fn((c: unknown) => c),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/globalApi.svelte'), async () => {
    const { AppendableBuffer } = await import('src/ts/byteBuffer')
    return {
        AppendableBuffer,
        BlankWriter: class {},
        LocalWriter: class {},
        VirtualWriter: class {},
        checkCharOrder: vi.fn(() => { h.ordered++ }),
        downloadFile: vi.fn(async () => {}),
        forageStorage: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
        loadAsset: vi.fn(async () => new Uint8Array()),
        openURL: vi.fn(),
        readImage: vi.fn(async (d: unknown) => d),
        saveAsset: vi.fn(async (data: Uint8Array) => {
            h.saves.push({ hash: createHash('sha256').update(data).digest('hex'), bytesRead: h.bytesRead })
            if (h.saveFails !== null) throw new Error(h.saveFails)
            return `asset-${data[0]}-${data.length}`
        }),
    } as unknown as typeof import('src/ts/globalApi.svelte')
})

vi.mock(import('src/ts/media'), () => ({
    compressImage: vi.fn(async (d: unknown) => d),
    getImageType: vi.fn(() => 'png'),
}) as unknown as typeof import('src/ts/media'))

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { get db() { return { characters: h.characters, modules: [] } } },
    HideIconStore: { set: vi.fn() },
    moduleBackgroundEmbedding: { set: vi.fn() },
    ReloadGUIPointer: { set: vi.fn() },
    SettingsMenuIndex: { set: vi.fn() },
    ShowRealmFrameStore: { set: vi.fn() },
    alertStore: { set: vi.fn(), subscribe: vi.fn(), update: vi.fn() },
    selectedCharID: { set: vi.fn() },
    settingsOpen: { set: vi.fn() },
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    hasher: vi.fn((s: string) => s),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/process/files/inlays'), () => ({
    reencodeImage: vi.fn(async (d: unknown) => d),
}) as unknown as typeof import('src/ts/process/files/inlays'))

vi.mock(import('src/ts/rpack/rpack_js'), () => ({
    decodeRPack: vi.fn(async (d: Uint8Array) => d),
    encodeRPack: vi.fn(async (d: Uint8Array) => d),
}) as unknown as typeof import('src/ts/rpack/rpack_js'))

vi.mock(import('src/ts/process/lorebook.svelte'), () => ({
    convertExternalLorebook: vi.fn(),
}) as unknown as typeof import('src/ts/process/lorebook.svelte'))

vi.mock(import('src/ts/interchangeability'), () => ({
    convertCharacterToModule: vi.fn(),
    convertModuleToCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/interchangeability'))

/** The largest file payload one plugin call may carry; a call above it rejects, the way the per-call bound would fail it. */
const CALL_CAP = 4 * 1024 * 1024

vi.mock('@tauri-apps/plugin-fs', () => ({
    SeekMode: { Start: 0, Current: 1, End: 2 },
    readFile: vi.fn(async (path: string) => {
        const data = h.files.get(path) ?? new Uint8Array()
        if (data.length > CALL_CAP) {
            throw new Error(`readFile carries ${data.length} bytes, above the per-call bound`)
        }
        return data
    }),
    open: vi.fn(async (path: string) => {
        const data = h.files.get(path)
        if (data === undefined) {
            throw `failed to open ${path} (os error 2)`
        }
        let position = 0
        h.openHandles++
        return {
            read: async (buffer: Uint8Array) => {
                h.readSizes.push(buffer.byteLength)
                if (buffer.byteLength > CALL_CAP) {
                    throw new Error(`read asks for ${buffer.byteLength} bytes, above the per-call bound`)
                }
                if (position >= data.length) {
                    return null
                }
                const count = Math.min(buffer.byteLength, data.length - position)
                buffer.set(data.subarray(position, position + count), 0)
                position += count
                h.bytesRead += count
                return count
            },
            seek: async (offset: number) => {
                position = offset
                return position
            },
            stat: async () => ({ size: data.length, mtime: null }),
            close: async () => { h.openHandles-- },
        }
    }),
}))

vi.mock('@tauri-apps/plugin-os', () => ({ type: () => h.os }))

vi.mock('@tauri-apps/plugin-deep-link', () => ({
    onOpenUrl: vi.fn(async () => vi.fn()),
}))

//#endregion

import { importCharacter, importCharacterProcess, importOpenedFiles, importOpenedSources, isOpenedSourceImportable, OPENED_JSON_LIMIT_BYTES } from 'src/ts/characterCards'
import { importPreset } from 'src/ts/storage/database.svelte'
import { selectFileByDom } from 'src/ts/util'
import { open } from '@tauri-apps/plugin-fs'
import { charxLimits } from 'src/ts/process/processzip'
import { language } from 'src/lang'
import { fflateZipArchive } from 'src/ts/process/tests/zipFixtures'
import * as alertTaskModule from 'src/ts/alertTask.svelte'
import { resetTaskHostForTests } from 'src/ts/alertTask.svelte'
import { answerImportCard } from 'src/ts/process/tests/answerImportCard'

// ---------------------------------------------------------------------------------------------
// Synthetic files (no real images, no user data)
// ---------------------------------------------------------------------------------------------

const U8 = Uint8Array
const enc = new TextEncoder()

const v3Json = (name: string, over: { lowLevelAccess?: boolean, assets?: number } = {}) => JSON.stringify({
    spec: 'chara_card_v3',
    spec_version: '3.0',
    data: {
        name, description: 'd', first_mes: 'hi', character_version: '1',
        extensions: { risuai: over.lowLevelAccess ? { lowLevelAccess: true } : {} },
        assets: Array.from({ length: over.assets ?? 0 }, (_, i) => ({ type: 'x-risu-asset', uri: `embeded://assets/a${i}.bin`, name: `a${i}`, ext: 'bin' })),
    },
})

function charx(name: string, over: { lowLevelAccess?: boolean, assets?: number } = {}, fileName = `${name}.charx`): File {
    const files: fflate.Zippable = { 'card.json': [enc.encode(v3Json(name, over)), { level: 0 }] }
    for (let i = 0; i < (over.assets ?? 0); i++) {
        files[`assets/a${i}.bin`] = [new U8(64).fill(i + 1), { level: 0 }]
    }
    return new File([new U8(fflate.zipSync(files))], fileName, { type: 'application/zip' })
}

function pngChunk(type: string, body: Uint8Array): Uint8Array {
    const t = enc.encode(type)
    const out = new U8(12 + body.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, body.length)
    out.set(t, 4)
    out.set(body, 8)
    view.setUint32(8 + body.length, crc32(Buffer.from(out.subarray(4, 8 + body.length))))
    return out
}

const v2Json = (name: string) => JSON.stringify({
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: { name, description: 'd', personality: '', scenario: '', first_mes: 'hi', mes_example: '', creator_notes: '', system_prompt: '', post_history_instructions: '', alternate_greetings: [], tags: [], creator: '', character_version: '1', extensions: { risuai: {} } },
})

function pngBytes(name: string): Uint8Array {
    const card = v2Json(name)
    const parts = [
        new U8([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        pngChunk('IHDR', new U8(13).fill(1)),
        pngChunk('tEXt', new U8([...enc.encode('chara'), 0, ...enc.encode(Buffer.from(card).toString('base64'))])),
        pngChunk('IDAT', new U8(20).fill(2)),
        pngChunk('IEND', new U8(0)),
    ]
    const out = new U8(parts.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of parts) { out.set(p, at); at += p.length }
    return out
}

const png = (name: string) => new File([new U8(pngBytes(name))], `${name}.png`, { type: 'image/png' })
/** A card image cut inside its card chunk. */
const cutPng = (name: string) => new File([new U8(pngBytes(name).subarray(0, 33 + 20))], `${name}.png`, { type: 'image/png' })
const textFile = (name: string) => new File([new U8([1, 2, 3])], name, { type: 'text/plain' })

const concatBytes = (parts: Uint8Array[]): Uint8Array => {
    const out = new U8(parts.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of parts) { out.set(p, at); at += p.length }
    return out
}
/** A complete PNG with no card chunk: signature, IHDR, IDAT and IEND. */
const pngPhoto = (): Uint8Array => concatBytes([
    new U8([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', new U8(13).fill(1)),
    pngChunk('IDAT', new U8(20).fill(2)),
    pngChunk('IEND', new U8(0)),
])
/** A JPEG image with no archive behind it. */
const JPEG_HEAD = concatBytes([new U8([0xff, 0xd8, 0xff, 0xe0]), new U8(600).fill(0x11), new U8([0xff, 0xd9])])
/** A card archive written behind a JPEG image, the way a jpg-charx is. */
const jpgCharx = (name: string): Uint8Array => fflateZipArchive([['card.json', enc.encode(v3Json(name))]], { prefix: JPEG_HEAD })
/** The largest JSON an opened or shared source may be before it is read. */
const JSON_CAP = 64 * 1024 * 1024
const bigZeros = (size: number): Uint8Array => new U8(size)
/** A v2 card padded with trailing spaces to exactly `size` bytes. */
const paddedV2 = (name: string, size: number): Uint8Array => {
    const card = enc.encode(v2Json(name))
    const out = new U8(size).fill(0x20)
    out.set(card, 0)
    return out
}
const putFile = (path: string, bytes: Uint8Array) => { h.files.set(path, bytes) }

const names = () => h.characters.map((c) => (c as { name?: string }).name)

beforeEach(() => {
    h.last = 'none'
    h.errors = []
    h.characters = []
    h.picked = null
    h.confirm = true
    h.saveFails = null
    h.ordered = 0
    h.uuid = 0
    h.files.clear()
    h.readSizes = []
    h.openHandles = 0
    h.bytesRead = 0
    h.saves = []
    h.os = 'windows'
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    resetTaskHostForTests()
    vi.restoreAllMocks()
})

//Every entry below resolves only after its result card is answered; each helper answers it and returns the card the import ended on (null when it closed without one).
async function pick(files: File[] | null) {
    h.picked = files
    return await answerImportCard(() => importCharacter())
}

/** Picks files, answers the card and returns both the card and the slots `importCharacter` resolved to. */
async function pickWithSlots(files: File[] | null) {
    h.picked = files
    let slots: Awaited<ReturnType<typeof importCharacter>> = []
    const card = await answerImportCard(async () => { slots = await importCharacter() })
    return { card, slots }
}

const openFiles = (paths: string[]) => answerImportCard(() => importOpenedFiles(paths))
const openSources = (entries: Parameters<typeof importOpenedSources>[0]) => answerImportCard(() => importOpenedSources(entries))

// ---------------------------------------------------------------------------------------------
// The picker: every file is attempted, and what did not import is named once at the end
// ---------------------------------------------------------------------------------------------

describe('importCharacter with several files', () => {
    test('a cut image, a good archive and a text file: the archive imports and the last message names the others with their reasons', async () => {
        const card = await pick([cutPng('Cut'), charx('Good'), textFile('notes.txt')])
        expect(names()).toEqual(['Good'])
        //what did not import is named once, with its reason, on the result card
        expect(card?.result?.headline).toBe(language.importTaskImported(1))
        expect(card?.result?.skipped).toEqual([
            { name: 'Cut.png', reason: language.cardFileIncomplete },
            { name: 'notes.txt', reason: language.importNotCardFile },
        ])
    })

    test('an archive whose assets fail to save does not stop the next card, and is named with the save failure', async () => {
        //Every save fails; only the first archive has assets to save.
        h.saveFails = 'storage full'
        const card = await pick([charx('Failing', { assets: 12 }), charx('Next')])
        expect(names()).toEqual(['Next'])
        expect(card?.result?.headline).toBe(language.importTaskImported(1))
        expect(card?.result?.skipped).toEqual([{ name: 'Failing.charx', reason: 'Failed to save 12 assets' }])
    })

    test('two good files import two characters, order them after each, and show no error (guard)', async () => {
        const card = await pick([charx('One'), png('Two')])
        expect(names()).toEqual(['One', 'Two'])
        expect(h.errors).toEqual([])
        expect(h.ordered).toBe(2)
        //the success lines are notes on the result card, not an alert
        expect(card?.result?.headline).toBe(language.importTaskImported(2))
        expect(card?.result?.summary?.length).toBeGreaterThan(0)
        expect(card?.result?.summary?.every((note) => note === language.importedCharacter)).toBe(true)
        expect(card?.result?.skipped).toBeUndefined()
        expect(h.last).toBe('none')
    })

    test('one refused file shows its own message on the failure card (guard)', async () => {
        const card = await pick([cutPng('Cut')])
        expect(card?.failure?.headline).toBe(language.importTaskFailedOne('Cut.png'))
        expect(card?.failure?.detail).toBe(language.cardFileIncomplete)
        expect(card?.failure?.dataState).toBe('same')
    })

    test('one failed file shows its own error, not a summary (guard)', async () => {
        h.saveFails = 'storage full'
        const card = await pick([charx('Failing', { assets: 12 })])
        expect(card?.failure?.detail).toBe('Failed to save 12 assets')
        expect(card?.failure?.skipped).toBeUndefined()
    })

    test('a declined file is not listed, and the files after it import (guard)', async () => {
        //Only the first archive asks for low-level access.
        h.confirm = false
        const card = await pick([charx('Declined', { lowLevelAccess: true }), charx('Next')])
        expect(names()).toEqual(['Next'])
        expect(h.errors).toEqual([])
        expect(card?.result?.headline).toBe(language.importTaskImported(1))
        expect(card?.result?.skipped).toBeUndefined()
    })

    test('a single unrecognised file is refused with its own reason', async () => {
        const card = await pick([textFile('notes.txt')])
        expect(card?.failure?.detail).toBe(language.importNotCardFile)
    })

    test('an off-spec json card is imported and does not appear in the summary (guard)', async () => {
        const offSpec = new File([enc.encode(JSON.stringify({ name: 'Old', description: 'd', first_mes: 'hi' }))], 'old.json', { type: 'application/json' })
        await pick([offSpec, charx('Good')])
        expect(names()).toEqual(['Old', 'Good'])
        expect(h.errors).toEqual([])
    })
})

// ---------------------------------------------------------------------------------------------
// The picker answers the slots it added, so a caller never has to guess them from the list tail
// ---------------------------------------------------------------------------------------------

describe('importCharacter result', () => {
    test('two good files return their two slots, in file order', async () => {
        const { slots: result } = await pickWithSlots([charx('One'), png('Two')])
        expect(h.characters.length).toBe(2)
        expect(result.length).toBe(2)
        expect(result[0]).toBe(h.characters[0])
        expect(result[1]).toBe(h.characters[1])
    })

    test('regression: files handed in are imported and the picker is not opened', async () => {
        vi.mocked(selectFileByDom).mockClear()
        h.picked = [charx('Other')]
        let slots: Awaited<ReturnType<typeof importCharacter>> = []
        await answerImportCard(async () => { slots = await importCharacter({}, [charx('Handed')]) })
        expect(selectFileByDom).not.toHaveBeenCalled()
        expect(names()).toEqual(['Handed'])
        expect(slots.length).toBe(1)
        expect(slots[0]).toBe(h.characters[0])
    })

    test('guard: without files handed in the picker is opened once', async () => {
        vi.mocked(selectFileByDom).mockClear()
        await pickWithSlots([charx('Picked')])
        expect(selectFileByDom).toHaveBeenCalledTimes(1)
        expect(selectFileByDom).toHaveBeenCalledWith(['*'], 'multiple')
        expect(names()).toEqual(['Picked'])
    })

    test('a good file followed by a refused file returns the good slot only', async () => {
        const { slots: result } = await pickWithSlots([charx('Good'), cutPng('Cut')])
        expect(h.characters.length).toBe(1)
        expect(result.length).toBe(1)
        expect(result[0]).toBe(h.characters[0])
    })

    test('a throw after two files were collected returns those two slots, the last collected one last', async () => {
        //The result of the batch is posted after both good files were collected; posting it throws once (the throw is the card's finish).
        const openTask = alertTaskModule.alertTask
        vi.spyOn(alertTaskModule, 'alertTask').mockImplementationOnce((def) => {
            const handle = openTask(def)
            handle.finish = () => { throw new Error('summary failed') }
            return handle
        })
        const { slots: result } = await pickWithSlots([charx('One'), png('Two'), cutPng('Cut')])
        expect(h.characters.length).toBe(2)
        expect(result.length).toBe(2)
        expect(result[0]).toBe(h.characters[0])
        expect(result[result.length - 1]).toBe(h.characters[1])
        expect(h.last).toBe('error:summary failed')
    })

    test('files that are all refused return an empty list', async () => {
        const { slots } = await pickWithSlots([cutPng('Cut'), textFile('notes.txt')])
        expect(slots).toEqual([])
    })

    test.each([['an empty pick', []], ['a cancelled pick', null]])('%s returns an empty list', async (_label, picked) => {
        const { card, slots } = await pickWithSlots(picked as File[] | null)
        expect(slots).toEqual([])
        //no file, no card
        expect(card).toBeNull()
        expect(h.characters).toEqual([])
    })
})

// ---------------------------------------------------------------------------------------------
// One file through importCharacterProcess
// ---------------------------------------------------------------------------------------------

describe('importCharacterProcess outcomes', () => {
    test('a spec json card whose low-level-access prompt is declined imports nothing, even with top-level off-spec fields', async () => {
        const body = JSON.parse(v3Json('Declined', { lowLevelAccess: true }))
        Object.assign(body, { name: 'Top', description: 'd', first_mes: 'hi' })
        h.confirm = false
        const returned = await importCharacterProcess({ name: 'card.json', data: enc.encode(JSON.stringify(body)) })
        expect(returned).toBeUndefined()
        expect(h.characters).toEqual([])
        expect(h.errors).toEqual([])
        expect(h.last).toBe('none')
    })

    test('a declined archive returns no character index', async () => {
        h.confirm = false
        const file = charx('Declined', { lowLevelAccess: true })
        const returned = await importCharacterProcess({ name: file.name, data: file })
        expect(returned).toBeUndefined()
        expect(h.characters).toEqual([])
        expect(h.last).toBe('none')
    })

    test('a stream given as a json body is refused with noData', async () => {
        const returned = await importCharacterProcess({ name: 'card.json', data: new ReadableStream<Uint8Array>() })
        expect(returned).toBeUndefined()
        expect(h.last).toBe('error:' + language.errors.noData)
    })

    test('a json file that is not a card is refused as not a card file', async () => {
        await importCharacterProcess({ name: 'other.json', data: enc.encode('{"a":1}') })
        expect(h.last).toBe('error:' + language.importNotCardFile)
    })

    test('a complete image with no card data is refused as not a card file on the picker route too', async () => {
        await importCharacterProcess({ name: 'photo.png', data: pngPhoto() })
        expect(h.last).toBe('error:' + language.importNotCardFile)
        expect(h.characters).toEqual([])
    })

    test('a file of another type is refused as not a card file', async () => {
        await importCharacterProcess({ name: 'notes.txt', data: new U8([1]) })
        expect(h.last).toBe('error:' + language.importNotCardFile)
    })

    test('an archive whose asset saves fail shows the save failure as the last message and returns no character, with or without returnCharacter', async () => {
        h.saveFails = 'storage full'
        const file = charx('Failing', { assets: 12 })
        expect(await importCharacterProcess({ name: file.name, data: file })).toBeUndefined()
        expect(h.last).toBe('error:Failed to save 12 assets')
        h.last = 'none'
        expect(await importCharacterProcess({ name: file.name, data: file, returnCharacter: true })).toBeUndefined()
        expect(h.last).toBe('error:Failed to save 12 assets')
        expect(h.characters).toEqual([])
    })

    test('an archive imports and returns the new index, or the character itself with returnCharacter (guard)', async () => {
        const file = charx('Good')
        expect(await importCharacterProcess({ name: file.name, data: file })).toBe(0)
        const returned = await importCharacterProcess({ name: file.name, data: file, returnCharacter: true })
        expect(typeof returned).toBe('object')
        expect((returned as { name?: string }).name).toBe('Good')
        expect(names()).toEqual(['Good'])
    })
})

// ---------------------------------------------------------------------------------------------
// Files the operating system hands to the desktop app: read in pieces, never in one call
// ---------------------------------------------------------------------------------------------

describe('importOpenedFiles', () => {
    /** An archive whose one asset is `assetBytes` long, stored without compression. */
    function bigCharx(name: string, assetBytes: number): Uint8Array {
        const files: fflate.Zippable = {
            'card.json': [enc.encode(v3Json(name, { assets: 1 })), { level: 0 }],
            'assets/a0.bin': [new U8(assetBytes).fill(7), { level: 0 }],
        }
        return new U8(fflate.zipSync(files))
    }

    test('per-call bound: an archive above one piece imports, is read with buffers of at most 4 MiB, and its handle is closed', async () => {
        const bytes = bigCharx('Huge', CALL_CAP + 1000)
        h.files.set('C:\\cards\\Huge.charx', bytes)

        await openFiles(['C:\\cards\\Huge.charx'])

        expect(names()).toEqual(['Huge'])
        expect(h.errors).toEqual([])
        expect(h.readSizes.length).toBeGreaterThan(1)
        expect(Math.max(...h.readSizes)).toBeLessThanOrEqual(CALL_CAP)
        expect(h.openHandles).toBe(0)
    })

    test('a small archive imports through the same open and read path (guard)', async () => {
        h.files.set('/home/u/Small.charx', new U8(await charx('Small').arrayBuffer()))

        await openFiles(['/home/u/Small.charx'])

        expect(names()).toEqual(['Small'])
        expect(h.openHandles).toBe(0)
    })

    test('a path that cannot be opened is reported for that file, the others import, and no handle stays open', async () => {
        h.files.set('/home/u/Good.charx', new U8(await charx('Good').arrayBuffer()))

        const card = await openFiles(['/home/u/Gone.charx', '/home/u/Good.charx'])

        expect(names()).toEqual(['Good'])
        expect(card?.result?.headline).toBe(language.importTaskImported(1))
        expect(card?.result?.skipped?.map((skip) => skip.name)).toEqual(['Gone.charx'])
        expect(card?.result?.skipped?.[0].reason).toBeTruthy()
        expect(h.openHandles).toBe(0)
    })
})

// ---------------------------------------------------------------------------------------------
// A module the operating system hands to the desktop app: read in pieces through one shared handle
// ---------------------------------------------------------------------------------------------

describe('importOpenedFiles with a JSON card', () => {
    test('a JSON over the cap is refused as not a card file before any of it is read, and its handle is closed', async () => {
        putFile('/x/big.json', bigZeros(JSON_CAP + 1))
        const card = await openFiles(['/x/big.json'])
        expect(card?.failure?.detail).toBe(language.importNotCardFile)
        expect(h.bytesRead).toBe(0)
        expect(h.openHandles).toBe(0)
    })
})

describe('importOpenedFiles with a .risum module', () => {
    const KIB = 1024
    /** The read-ahead window of the importer's first pass. */
    const WINDOW = 256 * KIB
    const hashOf = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
    const backlog = charxLimits.backlogBytes

    afterEach(() => {
        charxLimits.backlogBytes = backlog
    })

    test('per-call bound: a module above one piece imports, no read asks for more than 4 MiB, the file is never read whole before its first asset is saved, every record comes back from its own place, and the handle is closed', async () => {
        const records = Array.from({ length: 6 }, (_, i) => patterned(900 * KIB, i + 1))
        const bytes = risumBytes({ records })
        expect(bytes.length).toBeGreaterThan(CALL_CAP)
        h.files.set('C:\\mods\\Big.risum', bytes)
        //One record in flight at a time, so the reader cannot run ahead of the saves.
        charxLimits.backlogBytes = 1

        await openFiles(['C:\\mods\\Big.risum'])

        expect(h.errors).toEqual([])
        expect(h.saves.map((save) => save.hash)).toEqual(records.map(hashOf))
        expect(h.saves[0].bytesRead).toBeLessThanOrEqual(WINDOW + 900 * KIB + 16 * KIB)
        expect(Math.max(...h.readSizes)).toBeLessThanOrEqual(CALL_CAP)
        expect(h.openHandles).toBe(0)
    })

    test('a module whose record count does not match its asset list is refused before any asset is saved, and its handle is closed', async () => {
        h.files.set('/mods/Mismatch.risum', risumBytes({ records: [patterned(500, 1), patterned(500, 2)], listed: 3 }))

        const card = await openFiles(['/mods/Mismatch.risum'])

        expect(h.saves).toEqual([])
        expect(card?.failure?.detail).toBe(language.errors.noData)
        expect(h.openHandles).toBe(0)
    })

    test('a module cut short is refused before any asset is saved, and its handle is closed', async () => {
        const full = risumBytes({ records: [patterned(500, 1), patterned(500, 2)] })
        h.files.set('/mods/Cut.risum', full.slice(0, full.length - 300))

        const card = await openFiles(['/mods/Cut.risum'])

        expect(h.saves).toEqual([])
        expect(card?.failure?.detail).toBe(language.moduleFileIncomplete)
        expect(h.openHandles).toBe(0)
    })

    test('a module whose assets cannot be saved fails with the save count, and its handle is closed', async () => {
        h.files.set('/mods/Failing.risum', risumBytes({ records: [patterned(500, 1), patterned(500, 2)] }))
        h.saveFails = 'storage full'

        const card = await openFiles(['/mods/Failing.risum'])

        expect(card?.failure?.detail).toBe('Failed to save 2 assets')
        expect(h.openHandles).toBe(0)
    })
})

// ---------------------------------------------------------------------------------------------
// A card image the operating system hands to the desktop app: read in pieces through one shared handle
// ---------------------------------------------------------------------------------------------

describe('importOpenedFiles with a PNG card', () => {
    const KIB = 1024
    /** The read-ahead window of one pass over the card. */
    const WINDOW = 256 * KIB
    const hashOf = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')

    function cardWithAssets(name: string, assets: Uint8Array[]): Uint8Array {
        const card = JSON.stringify({
            spec: 'chara_card_v2',
            spec_version: '2.0',
            data: {
                name, description: 'd', first_mes: 'hi', character_version: '1',
                extensions: { risuai: { additionalAssets: assets.map((_, i) => [`a${i}`, `__asset:${i}`, 'bin']) } },
            },
        })
        const text = (key: string, value: string) => pngChunk('tEXt', new U8([...enc.encode(key), 0, ...enc.encode(value)]))
        const parts = [
            new U8([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            pngChunk('IHDR', new U8(13).fill(1)),
            pngChunk('IDAT', new U8(20).fill(2)),
            ...assets.map((asset, i) => text(`chara-ext-asset_:${i}`, Buffer.from(asset).toString('base64'))),
            text('chara', Buffer.from(card).toString('base64')),
            pngChunk('IEND', new U8(0)),
        ]
        const out = new U8(parts.reduce((n, p) => n + p.length, 0))
        let at = 0
        for (const p of parts) { out.set(p, at); at += p.length }
        return out
    }

    test('per-call bound: a card above one piece imports, no read asks for more than 4 MiB, the file is not read whole before its first asset is saved, every asset comes back from its own place, and the handle is closed', async () => {
        const assets = Array.from({ length: 6 }, (_, i) => patterned(900 * KIB, i + 1))
        const bytes = cardWithAssets('BigCard', assets)
        expect(bytes.length).toBeGreaterThan(CALL_CAP)
        h.files.set('C:\\cards\\BigCard.png', bytes)

        await openFiles(['C:\\cards\\BigCard.png'])

        expect(h.errors).toEqual([])
        expect(names()).toEqual(['BigCard'])
        expect(h.saves.slice(0, 6).map((save) => save.hash)).toEqual(assets.map(hashOf))
        expect(h.saves[0].bytesRead).toBeLessThanOrEqual(2 * WINDOW + Math.ceil(900 * KIB / 3) * 4 + 16 * KIB)
        expect(Math.max(...h.readSizes)).toBeLessThanOrEqual(CALL_CAP)
        expect(h.openHandles).toBe(0)
    })

    test('a card cut inside an asset is refused before any asset is saved, and its handle is closed', async () => {
        const bytes = cardWithAssets('Cut', [patterned(500, 1), patterned(500, 2)])
        h.files.set('/cards/Cut.png', bytes.slice(0, 120))

        const card = await openFiles(['/cards/Cut.png'])

        expect(h.saves).toEqual([])
        expect(card?.failure?.detail).toBe(language.cardFileIncomplete)
        expect(h.openHandles).toBe(0)
    })
})

// ---------------------------------------------------------------------------------------------
// Files another Android app opens or shares: content URIs with a display name, a strict allow-list of kinds
// (feature tests: the function is new)
// ---------------------------------------------------------------------------------------------

describe('importOpenedSources', () => {
    beforeEach(() => {
        vi.mocked(importPreset).mockClear()
        vi.mocked(open).mockClear()
    })

    test('a content URI is opened as given and imports under its display name, and its handle is closed', async () => {
        h.files.set('content://provider/doc/7', new U8(await charx('Shared').arrayBuffer()))

        await openSources([{ name: 'Shared.charx', path: 'content://provider/doc/7' }])

        expect(names()).toEqual(['Shared'])
        expect(vi.mocked(open)).toHaveBeenCalledWith('content://provider/doc/7', { read: true })
        expect(h.openHandles).toBe(0)
    })

    test('the allowed suffixes are matched case-insensitively', async () => {
        h.files.set('content://p/1', new U8(await charx('Upper').arrayBuffer()))
        h.files.set('content://p/2', new U8([1, 2, 3]))
        h.files.set('content://p/3', new U8([4, 5, 6]))

        await openSources([
            { name: 'Upper.CHARX', path: 'content://p/1' },
            { name: 'Pre.RISUP', path: 'content://p/2' },
            { name: 'Pre2.RisuPreset', path: 'content://p/3' },
        ])

        expect(names()).toEqual(['Upper'])
        expect(vi.mocked(importPreset)).toHaveBeenCalledTimes(2)
    })

    test('a .preset file is an allowed preset', async () => {
        h.files.set('content://p/1', new U8([1, 2, 3]))
        await openSources([{ name: 'x.preset', path: 'content://p/1' }])
        expect(vi.mocked(importPreset)).toHaveBeenCalledTimes(1)
    })

    // Guard: passes before and after; the widened allow-list does not reach these.
    test('names and types outside the allow-list are refused with the unsupported-file reason and never opened', async () => {
        const entries: Array<[string, string]> = [
            ['backup.bin', ''], ['noextension', ''], ['', ''], ['x.charx.zip', ''], ['a.byaf', ''], ['A.BYAF', ''], ['notes.txt', ''], ['IMG.webp', ''],
            ['noextension', 'application/octet-stream'], ['a.byaf', 'image/png'], ['IMG.webp', 'image/webp'],
        ]
        for (const [name, type] of entries) {
            vi.mocked(open).mockClear()
            const card = await openSources([{ name, path: 'content://p/9', type }])
            expect(card?.failure?.headline, `${name} (${type})`).toBe(language.importTaskFailedOne(name))
            expect(card?.failure?.detail, `${name} (${type})`).toBe(language.importUnsupportedFile)
            expect(vi.mocked(open)).not.toHaveBeenCalled()
        }
        expect(names()).toEqual([])
    })

    test('a PNG card imports from an opened source and its handle is closed', async () => {
        putFile('content://p/1', pngBytes('Pic'))
        await openSources([{ name: 'Card.png', path: 'content://p/1' }])
        expect(names()).toEqual(['Pic'])
        expect(h.openHandles).toBe(0)
    })

    test('a jpg-charx imports under .jpg and .jpeg in any case', async () => {
        putFile('content://p/1', jpgCharx('Jpg'))
        putFile('content://p/2', jpgCharx('Jpeg'))
        await openSources([
            { name: 'Card.jpg', path: 'content://p/1' },
            { name: 'Card2.JPEG', path: 'content://p/2' },
        ])
        expect(names()).toEqual(['Jpg', 'Jpeg'])
    })

    test('a JSON card imports from an opened source', async () => {
        putFile('content://p/1', enc.encode(v2Json('Json')))
        await openSources([{ name: 'Card.json', path: 'content://p/1' }])
        expect(names()).toEqual(['Json'])
    })

    test('an entry with no usable suffix is classified by its type, whatever the type parameters or case', async () => {
        putFile('content://p/1', pngBytes('ByPng'))
        putFile('content://p/2', enc.encode(v2Json('ByJson')))
        putFile('content://p/3', jpgCharx('ByJpeg'))
        await openSources([
            { name: 'download', path: 'content://p/1', type: 'image/png' },
            { name: 'x', path: 'content://p/2', type: 'application/json; charset=utf-8' },
            { name: 'y', path: 'content://p/3', type: 'IMAGE/JPEG' },
        ])
        expect(names()).toEqual(['ByPng', 'ByJson', 'ByJpeg'])
    })

    test.each([
        ['a PNG with no card chunk', 'photo.png', () => pngPhoto()],
        ['a JPEG image named .png', 'photo.png', () => JPEG_HEAD],
        ['a JPEG photo', 'IMG_1.jpg', () => JPEG_HEAD],
        ['a JSON file with no card in it', 'data.json', () => enc.encode('{"a":1}')],
        ['malformed JSON', 'broken.json', () => enc.encode('{ not json')],
    ])('%s is refused as not a card file on its own and nothing is saved', async (_label, name, bytes) => {
        putFile('content://p/1', bytes())
        const card = await openSources([{ name, path: 'content://p/1' }])
        expect(card?.failure?.detail).toBe(language.importNotCardFile)
        expect(h.saves).toEqual([])
        expect(names()).toEqual([])
        expect(h.openHandles).toBe(0)
    })

    test('a JSON over the cap is refused as not a card file before any of it is read, and its handle is closed', async () => {
        putFile('content://p/1', bigZeros(JSON_CAP + 1))
        const card = await openSources([{ name: 'big.json', path: 'content://p/1' }])
        expect(card?.failure?.detail).toBe(language.importNotCardFile)
        expect(h.bytesRead).toBe(0)
        expect(h.openHandles).toBe(0)
    })

    test('a JSON of exactly the cap is read and imports', async () => {
        putFile('content://p/1', paddedV2('Exact', JSON_CAP))
        await openSources([{ name: 'exact.json', path: 'content://p/1' }])
        expect(names()).toEqual(['Exact'])
    })

    // Guard: the base lacks the export, so this cannot be a reproducer.
    test('the cap is 64 MiB and applies to JSON only', async () => {
        expect(OPENED_JSON_LIMIT_BYTES).toBe(JSON_CAP)
        putFile('content://p/1', bigZeros(JSON_CAP + 1))
        const card = await openSources([{ name: 'big.risum', path: 'content://p/1' }])
        expect(card?.failure?.detail).not.toBe(language.importNotCardFile)
    })

    test('a batch with a photo imports the cards and the summary names the photo', async () => {
        putFile('content://p/1', pngBytes('Card'))
        putFile('content://p/2', JPEG_HEAD)
        putFile('content://p/3', new U8(await charx('Card2').arrayBuffer()))
        const card = await openSources([
            { name: 'Card.png', path: 'content://p/1' },
            { name: 'photo.jpg', path: 'content://p/2' },
            { name: 'Card2.charx', path: 'content://p/3' },
        ])
        expect(names()).toEqual(['Card', 'Card2'])
        expect(card?.result?.headline).toBe(language.importTaskImported(2))
        expect(card?.result?.skipped).toEqual([{ name: 'photo.jpg', reason: language.importNotCardFile }])
    })

    test('a refused .bin in a batch does not stop the allowed files', async () => {
        h.files.set('content://p/1', new U8(await charx('Kept').arrayBuffer()))

        const card = await openSources([
            { name: 'backup.bin', path: 'content://p/0' },
            { name: 'Kept.charx', path: 'content://p/1' },
        ])

        expect(names()).toEqual(['Kept'])
        expect(card?.result?.headline).toBe(language.importTaskImported(1))
        expect(card?.result?.skipped).toEqual([{ name: 'backup.bin', reason: language.importUnsupportedFile }])
    })

    // Guard: the drain routing asks this predicate, and the import must agree with it for every name.
    test('isOpenedSourceImportable is true exactly for the (name, type) pairs the import does not refuse as unsupported', async () => {
        const pairs: Array<[string, string]> = [
            ['a.charx', ''], ['A.CHARX', ''], ['b.risum', ''], ['c.risup', ''], ['d.risupreset', ''], ['e.preset', ''],
            ['notes.png', ''], ['card.json', ''], ['photo.JPG', ''], ['photo.jpeg', ''],
            ['backup.bin', ''], ['x.charx.zip', ''], ['a.byaf', ''], ['A.BYAF', ''], ['noextension', ''], ['', ''], ['notes.txt', ''], ['IMG.webp', ''],
            ['noextension', 'application/octet-stream'], ['a.byaf', 'image/png'], ['IMG.webp', 'image/webp'], ['x.yaml', 'application/json'],
            ['x', 'image/png'], ['x', 'image/jpeg'], ['x', 'application/json'], ['x', 'text/plain'],
            // A name with an unrecognised extension still falls back to the type.
            ['IMG.webp', 'image/png'], ['backup.bin', 'image/png'], ['notes.txt', 'application/json'],
        ]
        for (const [name, type] of pairs) {
            vi.mocked(open).mockClear()
            h.files.set('content://p/9', new U8([1, 2, 3]))
            const card = await openSources([{ name, path: 'content://p/9', type }])
            const refused = card?.failure?.detail === language.importUnsupportedFile
            expect(isOpenedSourceImportable(name, type), `${name} (${type})`).toBe(!refused)
        }
        expect(isOpenedSourceImportable('IMG.webp', 'image/png')).toBe(true)
        expect(isOpenedSourceImportable('backup.bin', 'image/png')).toBe(true)
        expect(isOpenedSourceImportable('notes.txt', 'application/json')).toBe(true)
        expect(isOpenedSourceImportable('a.byaf', 'image/png')).toBe(false)
    })

    test('a URI that cannot be opened is reported for that file and never rejects', async () => {
        const card = await openSources([{ name: 'Gone.charx', path: 'content://p/missing' }])
        expect(card?.failure?.headline).toBe(language.importTaskFailedOne('Gone.charx'))
        expect(card?.failure?.detail).toBeTruthy()
        expect(h.openHandles).toBe(0)
    })
})

// ---------------------------------------------------------------------------------------------
// A card file name is matched without regard to case
// ---------------------------------------------------------------------------------------------

describe('importCharacterProcess with an upper-case suffix', () => {
    test('an incomplete X.CHARX reaches the archive importer and is reported as incomplete, not as another kind of file (reproducer)', async () => {
        const whole = new U8(await charx('Cut').arrayBuffer())
        await importCharacterProcess({ name: 'X.CHARX', data: whole.subarray(0, 40) })
        expect(h.last).toBe('error:' + language.cardFileIncomplete)
    })
})
