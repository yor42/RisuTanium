// @vitest-environment jsdom
// The archive import and export of the asset list (T6c): one history step for rows, folders and replacements, the clash
// choice, damaged entries listed, a refused write, and the export's skipped list. The history service is the real one over
// the memory store double; the chooser, the store and the toast host are injected.
import { zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { ASSET_FOLDER_KEY } from 'src/ts/studio/assets/assetOwnerKeys'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from 'src/ts/studio/history/ownerPhase'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { exportAssetsZip, startZipImport, type ZipDeps } from './studioImport.svelte'

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => 0 }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [], modules: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: () => {},
    }
})

type Row = string[]
interface LiveCharacter {
    chaId: string
    desc: string
    alternateGreetings: string[]
    chats: { id: string; note: string; fmIndex?: number }[]
    chatPage: number
    additionalAssets: Row[]
    emotionImages: Row[]
    extentions?: Record<string, unknown>
}

const A = characterOwnerKey('A')
const live = (): LiveCharacter => (DBState.db.characters as unknown as LiveCharacter[])[0]
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
let service: OwnerHistoryService

function body(tag: string): Uint8Array {
    const out = new Uint8Array(200)
    out.set(new TextEncoder().encode(tag))
    for (let i = tag.length; i < out.length; i++) out[i] = (i * 31 + tag.length) % 251
    return out
}

function zipFile(entries: Record<string, string>): File {
    const input: Record<string, Uint8Array> = {}
    for (const [name, tag] of Object.entries(entries)) input[name] = body(tag)
    return new File([zipSync(input) as BlobPart], 'assets.zip')
}

interface Rig {
    deps: ZipDeps
    posts: { kind?: string; text: string; sub?: string }[]
    stored: string[]
    downloads: { name: string; bytes: Uint8Array }[]
    clashAsked: number[]
}

function rig(zip: File | null, choice: 'skip' | 'rename' | 'replace' | 'cancel' = 'skip', over: Partial<ZipDeps> = {}): Rig {
    const posts: Rig['posts'] = []
    const stored: string[] = []
    const downloads: Rig['downloads'] = []
    const clashAsked: number[] = []
    const deps: ZipDeps = {
        pickZip: async () => zip,
        allowedExtensions: async () => ['png', 'mp3'],
        limitBytes: async () => 100000,
        storeAsset: async (blob) => {
            const path = `assets/stored-${stored.length}.bin`
            stored.push(`${path}:${blob.size}`)
            return path
        },
        readAsset: async (path) => body(path),
        download: async (name, bytes) => { downloads.push({ name, bytes }); return true },
        confirmLarge: async () => true,
        askClash: async (count) => { clashAsked.push(count); return choice },
        service: () => service,
        toastHost: { post: (init) => { posts.push({ kind: init.kind, text: init.text, ...(init.sub === undefined ? {} : { sub: init.sub }) }); return 1 } },
        beginBusy: () => ({ end: () => {} }),
        ...over,
    }
    return { deps, posts, stored, downloads, clashAsked }
}

const landing = (): Parameters<typeof startZipImport>[1] => ({
    folder: null,
    land: () => ({ landed: false, notes: [], refusal: null }),
    existingRows: () => live().additionalAssets.map((row, index) => ({ index, name: row[0] })),
})

beforeEach(async () => {
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => {} })
    resetStudioScreenForTests()
    selIdState.selId = 0
    studioScreen.open = true
    studioScreen.visitId = 'v1'
    studioScreen.chaId = 'A'
    DBState.db.characters = [{
        chaId: 'A', desc: 'd', alternateGreetings: [], chats: [{ id: 'c1', note: '', fmIndex: 0 }], chatPage: 0, emotionImages: [],
        additionalAssets: [['hero.png', 'assets/hero.png', 'png']],
    }] as unknown as typeof DBState.db.characters
    service = createOwnerHistoryService({
        store: createMemoryStudioStore(), claim: createClaimDouble(), clock: createFakeClock(), pageSession: 'p1', getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {}, openModuleId: () => null, onLanded: () => {},
    })
    await service.whenReady(A)
})

afterEach(() => {
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

describe('T6c import', () => {
    test('files from two directories land with their folders as one step, and one Undo removes them all', async () => {
        const r = rig(zipFile({ 'Faces/a.png': 'A', 'Faces/Old/b.png': 'B', 'c.png': 'C', 'notes.txt': 'T', '../evil.png': 'E' }))
        await startZipImport(A, landing(), r.deps)
        expect(live().additionalAssets.map((row) => row[0])).toEqual(['hero.png', 'a.png', 'b.png', 'c.png'])
        expect(JSON.stringify(live().extentions?.[ASSET_FOLDER_KEY])).toContain('Faces / Old')
        expect(service.view(A).done).toHaveLength(1)
        expect(r.posts[0].kind).toBe('warning')
        expect(r.posts[0].sub).toContain('../evil.png')
        expect(r.posts[0].sub).toContain('notes.txt')
        expect(service.undo(A).ok).toBe(true)
        expect(live().additionalAssets.map((row) => row[0])).toEqual(['hero.png'])
        expect(live().extentions?.[ASSET_FOLDER_KEY] ?? null).toBeNull()
    })

    test('a clash asks once; skip keeps the row, replace swaps its file, rename adds a free name; cancel stores nothing', async () => {
        const skip = rig(zipFile({ 'Hero.PNG': 'H', 'new.png': 'N' }), 'skip')
        await startZipImport(A, landing(), skip.deps)
        expect(skip.clashAsked).toEqual([1])
        expect(live().additionalAssets.map((row) => row[0])).toEqual(['hero.png', 'new.png'])
        expect(live().additionalAssets[0][1]).toBe('assets/hero.png')

        const replace = rig(zipFile({ 'Hero.PNG': 'H' }), 'replace')
        await startZipImport(A, landing(), replace.deps)
        expect(live().additionalAssets[0]).toEqual(['hero.png', 'assets/stored-0.bin', 'png'])

        const rename = rig(zipFile({ 'hero.png': 'H' }), 'rename')
        await startZipImport(A, landing(), rename.deps)
        expect(live().additionalAssets.map((row) => row[0])).toEqual(['hero.png', 'new.png', 'hero (2).png'])

        const before = live().additionalAssets.length
        const cancel = rig(zipFile({ 'hero.png': 'H' }), 'cancel')
        await startZipImport(A, landing(), cancel.deps)
        expect(cancel.stored).toEqual([])
        expect(live().additionalAssets).toHaveLength(before)
    })

    test('a damaged entry is listed and the rest is added; a refused write adds nothing and says why', async () => {
        const file = zipFile({ 'a.png': 'A', 'b.png': 'B' })
        const bytes = new Uint8Array(await file.arrayBuffer())
        bytes[30 + 'a.png'.length + 5] ^= 0xFF
        const r = rig(new File([bytes as BlobPart], 'assets.zip'))
        await startZipImport(A, landing(), r.deps)
        expect(live().additionalAssets.map((row) => row[0])).toEqual(['hero.png', 'b.png'])
        expect(r.posts[0].sub).toContain('a.png')

        const refused = rig(zipFile({ 'z.png': 'Z' }), 'skip', { service: () => ({ view: service.view, assetInsertPlaced: () => ({ ok: false, reason: 'loading' }) }) })
        await startZipImport(A, landing(), refused.deps)
        expect(live().additionalAssets.map((row) => row[0])).toEqual(['hero.png', 'b.png'])
        expect(refused.posts[0].kind).toBe('warning')
    })

    test('a file that is not an archive is reported and adds nothing', async () => {
        const text = rig(new File(['plain text, no archive'], 'x.zip'))
        await startZipImport(A, landing(), text.deps)
        expect(text.posts).toHaveLength(1)
        expect(live().additionalAssets).toHaveLength(1)
    })
})

describe('T6c export', () => {
    test('rows are written one directory per folder; a row whose file cannot be read is left out and listed', async () => {
        const r = rig(null, 'skip', { readAsset: async (path) => { if (path === 'assets/bad.png') throw new Error('gone'); return body(path) } })
        await exportAssetsZip([
            { name: 'ok.png', path: 'assets/ok.png', ext: 'png', folder: 'Faces' },
            { name: 'bad.png', path: 'assets/bad.png', ext: 'png', folder: null },
        ], r.deps)
        expect(r.downloads).toHaveLength(1)
        expect(r.posts[0].kind).toBe('warning')
        expect(r.posts[0].sub).toContain('bad.png')
        const { readZipDirectory } = await import('./assetZip')
        const directory = await readZipDirectory(new Blob([r.downloads[0].bytes as BlobPart]))
        expect(directory?.entries.map((entry) => entry.name)).toEqual(['Faces/ok.png'])
    })

    test('a large export that is declined writes no file', async () => {
        const r = rig(null, 'skip', { readAsset: async () => ({ length: 600 * 1024 * 1024 }) as unknown as Uint8Array, confirmLarge: async () => false })
        await exportAssetsZip([{ name: 'big.png', path: 'assets/big.png', ext: 'png', folder: null }], r.deps)
        expect(r.downloads).toEqual([])
        expect(r.posts).toEqual([])
    })
})
