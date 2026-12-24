// @vitest-environment happy-dom

/**
 * `postChatFile` with `.mkv` attachments, and the warning its picker path
 * shows for files it cannot take. The inlay writer and the file chooser code
 * are real; the byte store and the toast host are stand-ins, and the chooser is
 * played by `util.domPickerHarness.ts`. A pass says nothing about a native
 * chooser or about whether a given video plays.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { injectAppStore } from 'src/ts/storage/store/appStore'
import { installDomPicker, type DomPicker } from '../../util.domPickerHarness'
import { createMemoryByteStore } from './tests/memoryByteStore'

const h = vi.hoisted(() => ({
    isTauri: true,
    allowAll: false,
    posted: [] as { kind?: string, text: string }[],
    /** Makes reading a `.txt` or `.xml` attachment fail. */
    searchFails: false,
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(), appDataDir: vi.fn(), join: vi.fn() }))
vi.mock('@tauri-apps/plugin-os', () => ({ type: () => 'android' }))
vi.mock('@tauri-apps/plugin-fs', () => ({
    BaseDirectory: { AppData: 14 },
    readFile: vi.fn(async () => new Uint8Array()),
    open: vi.fn(),
    exists: vi.fn(),
    mkdir: vi.fn(),
    remove: vi.fn(),
    readDir: vi.fn(),
    rename: vi.fn(),
    writeFile: vi.fn(),
}))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({})) }))
vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return h.isTauri },
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({ characters: [], allowAllExtentionFiles: h.allowAll })),
}) as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} },
    selIdState: { selId: -1 },
    selectedCharID: { subscribe: vi.fn() },
}) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock(import('src/ts/characters'), () => ({
    createBlankChar: vi.fn(),
    getCharImage: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: {} }))
vi.mock(import('src/ts/globalApi.svelte'), () => ({ downloadFile: vi.fn() }) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/model/modellist'), () => ({ getModelInfo: vi.fn() }))
vi.mock(import('../chatOrigin'), () => ({ createSendSubject: vi.fn(), registerWork: vi.fn() }) as unknown as typeof import('../chatOrigin'))
vi.mock(import('../sendChunk'), () => ({ loadSendModule: vi.fn(), peekSendModule: vi.fn() }) as unknown as typeof import('../sendChunk'))
vi.mock(import('../sendAdmission'), () => ({ starterRefusalIn: vi.fn() }) as unknown as typeof import('../sendAdmission'))
vi.mock(import('../memory/hypamemory'), () => ({
    HypaProcesser: class {
        addText() {}
        async similaritySearch() {
            if (h.searchFails) throw new Error('search failed')
            return ['found']
        }
    },
}) as unknown as typeof import('../memory/hypamemory'))
vi.mock(import('../../alert'), () => ({ alertError: vi.fn() }) as unknown as typeof import('../../alert'))
vi.mock(import('../../toast/toastHost.svelte'), () => ({
    postToast: (init: { kind?: string, text: string }) => { h.posted.push(init) },
}) as unknown as typeof import('../../toast/toastHost.svelte'))

import { chatFileExts, planFiles, skippedSummary } from './attachFiles'
import { readAppInlay } from './inlayStore'
import { postChatFile } from './multisend'

let picker: DomPicker

beforeEach(() => {
    h.isTauri = true
    h.allowAll = false
    h.posted.length = 0
    h.searchFails = false
    injectAppStore(createMemoryByteStore())
    picker = installDomPicker()
})

afterEach(() => {
    picker.restore()
})

const file = (name: string) => new File([Uint8Array.from([1, 2, 3])], name)

/** Starts a picker attach and lets the user confirm `files` in the chooser. */
function pickAndAttach(files: File[]) {
    const pending = postChatFile('')
    picker.pick(files)
    return pending
}

async function storedOf(results: Awaited<ReturnType<typeof postChatFile>>, index = 0) {
    const result = results[index]
    if (result?.type !== 'asset') throw new Error('expected an asset result')
    return await readAppInlay(result.data)
}

const unsupported = (name: string) => ({ kind: 'warning', text: skippedSummary([{ name, reason: 'type' }]) })

describe('an .mkv attachment', () => {
    test.each(['clip.mkv', 'CLIP.MKV'])('%s is stored as a video with the Matroska type', async (name) => {
        const results = await postChatFile({ name, data: file(name) })

        expect(results).toHaveLength(1)
        const stored = await storedOf(results)
        expect(stored?.type).toBe('video')
        expect(stored?.ext).toBe('mkv')
        expect((stored?.data as Blob).type).toBe('video/x-matroska')
    })

    test.each([
        ['clip.mp4', 'video/mp4'],
        ['clip.webm', 'video/webm'],
        ['clip.mp3', 'audio/mp3'],
    ])('guard: %s keeps the type %s', async (name, mime) => {
        const stored = await storedOf(await postChatFile({ name, data: file(name) }))

        expect((stored?.data as Blob).type).toBe(mime)
    })

    test('drop and paste accept it', () => {
        expect(chatFileExts).toContain('mkv')
        expect(planFiles([file('Clip.MKV')])).toEqual({ accepted: [expect.objectContaining({ name: 'Clip.MKV' })], skipped: [] })
    })

    test('the picker keeps it', async () => {
        const results = await pickAndAttach([file('CLIP.MKV')])

        expect((await storedOf(results))?.type).toBe('video')
        expect(h.posted).toEqual([])
    })
})

describe('the picker and a file it cannot take', () => {
    test.each([
        ['the extension filter removes it', false],
        ['every extension is allowed', true],
    ])('when %s, it is named once and the other files attach', async (_case, allowAll) => {
        h.allowAll = allowAll

        const results = await pickAndAttach([file('a.mkv'), file('movie.avi'), file('b.mp4')])

        expect(results.map((result) => result.type)).toEqual(['asset', 'asset'])
        expect(h.posted).toEqual([unsupported('movie.avi')])
        expect(h.posted[0].text).toContain('movie.avi')
    })

    test.each([
        ['filtered out, before the failing file', false, ['movie.avi', 'bad.txt']],
        ['filtered out, after the failing file', false, ['bad.txt', 'movie.avi']],
        ['let through, before the failing file', true, ['movie.avi', 'bad.txt']],
        ['let through, after the failing file', true, ['bad.txt', 'movie.avi']],
    ])('a refused file %s is still named, and the error comes through', async (_case, allowAll, names) => {
        h.allowAll = allowAll
        h.searchFails = true

        await expect(pickAndAttach(names.map(file))).rejects.toThrow('search failed')

        expect(h.posted).toEqual([unsupported('movie.avi')])
    })

    test('several unsupported files share one warning', async () => {
        h.allowAll = true

        await pickAndAttach([file('one.avi'), file('two.zip')])

        expect(h.posted).toEqual([{ kind: 'warning', text: skippedSummary([{ name: 'one.avi', reason: 'type' }, { name: 'two.zip', reason: 'type' }]) }])
    })

    test.each([
        ['on Android', true],
        ['on the web', false],
    ])('a pick the filter empties still warns %s', async (_case, isTauri) => {
        h.isTauri = isTauri

        const results = await pickAndAttach([file('movie.avi')])

        expect(results).toBeNull()
        expect(h.posted).toEqual([unsupported('movie.avi')])
    })

    test('guard: closing the chooser warns nothing', async () => {
        const pending = postChatFile('')
        picker.cancel()

        expect(await pending).toBeNull()
        expect(h.posted).toEqual([])
    })

    test('guard: a confirmed empty selection warns nothing', async () => {
        const pending = postChatFile('')
        picker.emptyChange()

        expect(await pending).toBeNull()
        expect(h.posted).toEqual([])
    })

    test('guard: a pick of supported files warns nothing', async () => {
        const results = await pickAndAttach([file('a.mp4'), file('b.mp3')])

        expect(results).toHaveLength(2)
        expect(h.posted).toEqual([])
    })

    test('guard: an xml file picked with every extension allowed is still read as text', async () => {
        h.allowAll = true

        const results = await pickAndAttach([new File(['<a>b</a>'], 'doc.xml')])

        expect(results).toEqual([expect.objectContaining({ type: 'text', name: 'doc.xml' })])
        expect(h.posted).toEqual([])
    })

    test('guard: a dropped or pasted file is left to its caller to report', async () => {
        expect(await postChatFile({ name: 'movie.avi', data: file('movie.avi') })).toEqual([])
        expect(h.posted).toEqual([])
    })
})
