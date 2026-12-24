// @vitest-environment jsdom

/**
 * The workspace files panel of the assistant detail on a Node-served page (#2622). REAL: the component, the panel module and
 * the Node folder backend. MOCKED: `stores.svelte` (a `$state` `DBState`), the picker, the replace prompt, the download helper
 * and the server, which is the fetch seam. (NR) = new-rule test: the base has no such component.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alert')>()), alertConfirm: vi.fn() }))
vi.mock('src/ts/util', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/util')>()), selectMultipleFileObjects: vi.fn() }))
vi.mock('src/ts/downloadFile', () => ({ downloadFile: vi.fn(async () => true) }))

import { language } from 'src/lang'
import { alertConfirm } from 'src/ts/alert'
import { downloadFile } from 'src/ts/downloadFile'
import { selectMultipleFileObjects } from 'src/ts/util'
import { setNodeCapsSourceForTests } from 'src/ts/storage/nodeStorage'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import { setNodeFolderSourceForTests } from 'src/ts/process/mcp/folder/folderBackendNode'
import ManagerAssistantNodeWorkspace from '../ManagerAssistantNodeWorkspace.svelte'
import ManagerAssistantWorkspaceFiles from '../ManagerAssistantWorkspaceFiles.svelte'

const ID = 'aaaaaaaa-1111-4111-8111-11111111111a'
const manager = language.utility.manager
const mounted: Array<{ instance: object, target: HTMLElement }> = []

type Entry = { name: string, kind: 'file' | 'dir', size: number, link?: boolean, large?: boolean, unaddressable?: boolean }
type Call = { route: string, body: Record<string, unknown> }

/** The stub server: the folders it lists by `dir`, the requests it saw, and the answer to everything but a list. */
let folders: Record<string, Entry[]>
let calls: Call[]
let other: (call: Call, index: number) => Response
let listStatus: number
let switchOn: boolean

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status })
}
const refuse = (code: string, status = 409): Response => json({ ok: false, code }, status)

function frame(rel: string, bytes: Uint8Array): Response {
    const head = new TextEncoder().encode(JSON.stringify({
        v: 1, truncated: false,
        files: [{ rel, offset: 0, len: bytes.byteLength, size: bytes.byteLength, sha256: 'a'.repeat(64) }],
    }))
    const out = new Uint8Array(4 + head.byteLength + bytes.byteLength)
    new DataView(out.buffer).setUint32(0, head.byteLength, true)
    out.set(head, 4)
    out.set(bytes, 4 + head.byteLength)
    return new Response(out)
}

function pick(name: string, text = 'x'): File {
    const bytes = new TextEncoder().encode(text)
    return Object.assign(new File([bytes], name), { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer })
}

function mountPanel(props: { disabled?: boolean } = {}): { target: HTMLElement, destroy: () => void } {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(ManagerAssistantWorkspaceFiles, { target, props: { id: ID, ...props } })
    mounted.push({ instance, target })
    flushSync()
    return { target, destroy: () => unmount(instance) }
}

const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const allById = (root: ParentNode, testId: string) => [...root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)]
const routes = () => calls.map((call) => call.route)
const writes = () => calls.filter((call) => call.route === 'write')

beforeEach(() => {
    folders = {}
    calls = []
    listStatus = 200
    switchOn = true
    other = () => json({}, 404)
    ;(DBState as unknown as { db: unknown }).db = { utilityAssistants: [{ v: 1, id: ID, presetId: 'p1' }] }
    setPageStorageMode({ kind: 'store2' })
    Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
    setNodeFolderSourceForTests({
        origin: 'http://h',
        authHeader: async () => 't',
        fetch: async (url, init) => {
            if (init.method === 'GET') {
                return json({ root: true, maxBytes: 1, maxFiles: 1, folders: [{ id: ID, on: switchOn, files: 0, bytes: 0 }], unknown: [] })
            }
            if (!url.includes('/fs/')) {
                return json({}, 404)
            }
            const route = url.split('/fs/')[1]
            const headers = init.headers as Record<string, string>
            const body = route === 'write'
                ? JSON.parse(decodeURIComponent(headers['x-risu-folder-args'])) as Record<string, unknown>
                : JSON.parse(String(init.body)) as Record<string, unknown>
            const call = { route, body }
            calls.push(call)
            if (route === 'list') {
                if (listStatus !== 200) {
                    return json({}, listStatus)
                }
                return json({ entries: folders[String(body.dir)] ?? [], truncated: false })
            }
            return other(call, calls.length - 1)
        },
    })
    setNodeCapsSourceForTests({ fetch: async () => json({ workspace: 1, now: Date.now() }), authHeader: async () => 't' })
    vi.mocked(alertConfirm).mockReset()
    vi.mocked(selectMultipleFileObjects).mockReset()
    vi.mocked(downloadFile).mockClear()
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    for (const { instance, target } of mounted.splice(0)) {
        try {
            unmount(instance)
        } catch {
            // already unmounted by the test
        }
        target.remove()
    }
    setNodeFolderSourceForTests()
    setNodeCapsSourceForTests()
    Reflect.deleteProperty(globalThis, '__NODE__')
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

describe('WS-T11 the panel is mounted only for a switch that is on', () => {
    async function mountParent(): Promise<HTMLElement> {
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push({ instance: mount(ManagerAssistantNodeWorkspace, { target, props: { id: ID } }), target })
        flushSync()
        await new Promise((resolve) => setTimeout(resolve, 30))
        return target
    }

    test('(NR) off: the switch shows, no files panel and no fs request', async () => {
        switchOn = false
        const root = await mountParent()

        expect(byId(root, 'manager-node-workspace-switch')).not.toBeNull()
        expect(byId(root, 'manager-node-files')).toBeNull()
        expect(calls).toEqual([])
    })

    test('(NR) a page that is not a Node page shows nothing and sends nothing', async () => {
        Reflect.deleteProperty(globalThis, '__NODE__')
        const root = await mountParent()

        expect(byId(root, 'manager-node-files')).toBeNull()
        expect(calls).toEqual([])
    })

    test('(NR) on: the panel lists the folder', async () => {
        folders[''] = [{ name: 'a.txt', kind: 'file', size: 3 }]
        const root = await mountParent()

        await vi.waitFor(() => expect(allById(root, 'manager-node-files-row')).toHaveLength(1))
        expect(routes().filter((route) => route === 'list')).toHaveLength(1)
        expect(routes()).not.toContain('write')
    })
})

describe('WS-T11 the listing', () => {
    test('(NR) folders first, sizes, a disabled Download with a hint above 5 MiB, and no control on a link or an unaddressable name', async () => {
        folders[''] = [
            { name: 'zeta.txt', kind: 'file', size: 2048 },
            { name: 'docs', kind: 'dir', size: 0 },
            { name: 'huge.bin', kind: 'file', size: 6 * 1024 * 1024 },
            { name: 'ln', kind: 'file', size: 1, link: true },
            { name: 'bad', kind: 'file', size: 1, unaddressable: true },
        ]
        const { target } = mountPanel()
        await vi.waitFor(() => expect(allById(target, 'manager-node-files-row')).toHaveLength(5))

        const rows = allById(target, 'manager-node-files-row')
        expect(rows[0].textContent).toContain('docs')
        expect(rows[0].querySelector('[data-testid="manager-node-files-open"]')).not.toBeNull()
        const rowOf = (name: string) => rows.find((row) => row.textContent?.includes(name))!
        expect(rowOf('zeta.txt').textContent).toContain('2.0 KiB')
        expect((rowOf('zeta.txt').querySelector('[data-testid="manager-node-files-download"]') as HTMLButtonElement).disabled).toBe(false)
        expect((rowOf('huge.bin').querySelector('[data-testid="manager-node-files-download"]') as HTMLButtonElement).disabled).toBe(true)
        expect(rowOf('huge.bin').textContent).toContain(manager.nodeFilesOverLimit)
        expect(rowOf('ln').querySelector('button')).toBeNull()
        expect(rowOf('ln').textContent).toContain(manager.nodeFilesLink)
        expect(rowOf('bad').querySelector('button')).toBeNull()
        expect(rowOf('bad').textContent).toContain(manager.nodeFilesBadName)
    })

    test('(NR) two entries with an identical lossy name both list, with no control and no thrown error', async () => {
        folders[''] = [
            { name: '���.txt', kind: 'file', size: 0, unaddressable: true },
            { name: '���.txt', kind: 'file', size: 0, unaddressable: true },
            { name: 'ok.txt', kind: 'file', size: 1 },
        ]
        const { target } = mountPanel()
        await vi.waitFor(() => expect(allById(target, 'manager-node-files-row')).toHaveLength(3))
        const rows = allById(target, 'manager-node-files-row')
        expect(rows.filter((row) => row.querySelector('button') === null)).toHaveLength(2)
    })

    test('(NR) opening a folder lists it, the breadcrumb and Up lead back', async () => {
        folders[''] = [{ name: 'docs', kind: 'dir', size: 0 }]
        folders.docs = [{ name: 'in.txt', kind: 'file', size: 1 }]
        const { target } = mountPanel()
        await vi.waitFor(() => expect(byId(target, 'manager-node-files-open')).not.toBeNull())

        byId(target, 'manager-node-files-open')!.click()
        await vi.waitFor(() => expect(byId(target, 'manager-node-files-here')?.textContent).toBe('docs'))
        await vi.waitFor(() => expect(allById(target, 'manager-node-files-row')[0]?.textContent).toContain('in.txt'))
        expect(calls.filter((call) => call.route === 'list').map((call) => call.body.dir)).toEqual(['', 'docs'])

        byId(target, 'manager-node-files-up')!.click()
        await vi.waitFor(() => expect(allById(target, 'manager-node-files-row')[0]?.textContent).toContain('docs'))
        expect(byId(target, 'manager-node-files-here')).toBeNull()
    })

    test('(NR) a failed list shows the alert and the Retry button outside it, and Retry lists again', async () => {
        listStatus = 500
        const { target } = mountPanel()
        await vi.waitFor(() => expect(byId(target, 'manager-node-files-list-failed')).not.toBeNull())

        const alert = byId(target, 'manager-node-files-list-failed')!
        expect(alert.textContent).toBe(manager.nodeFilesListFailed)
        expect(alert.getAttribute('data-part')).toBe('manager-alert')
        const retry = byId(target, 'manager-node-files-retry')!
        expect(alert.contains(retry)).toBe(false)
        expect(retry.getAttribute('data-part')).toBe('manager-node-files-retry')

        listStatus = 200
        folders[''] = [{ name: 'a.txt', kind: 'file', size: 1 }]
        retry.click()
        await vi.waitFor(() => expect(allById(target, 'manager-node-files-row')).toHaveLength(1))
        expect(byId(target, 'manager-node-files-list-failed')).toBeNull()
    })

    test('(NR) an empty folder says so', async () => {
        const { target } = mountPanel()
        await vi.waitFor(() => expect(byId(target, 'manager-node-files-empty')?.textContent).toBe(manager.nodeFilesEmpty))
    })
})

describe('WS-T12 names render as text', () => {
    const MARKUP = '<img src=x onerror=alert(1)>.txt'
    const RLO_CHAR = String.fromCharCode(0x202e)
    const RLO = RLO_CHAR + 'txt.exe'

    test('(NR) a markup name and an RLO name are text, and the RLO is escaped in the row', async () => {
        folders[''] = [{ name: MARKUP, kind: 'file', size: 1 }, { name: RLO, kind: 'file', size: 1 }]
        const { target } = mountPanel()
        await vi.waitFor(() => expect(allById(target, 'manager-node-files-row')).toHaveLength(2))

        expect(target.querySelector('img')).toBeNull()
        const text = allById(target, 'manager-node-files-name').map((node) => node.textContent)
        expect(text).toContain(MARKUP)
        expect(text).toContain('\\u202etxt.exe')
        expect(target.textContent).not.toContain(RLO_CHAR)
    })

    test('(NR) the replace prompt carries the escaped name, and the result lines render it as text in a bdi', async () => {
        vi.mocked(selectMultipleFileObjects).mockResolvedValue([pick(RLO), pick(MARKUP)])
        other = (call) => call.route === 'hash' ? json({ ok: true, hash: 'h', size: 1, mode: null }) : String(call.body.rel) === RLO ? refuse('changed') : refuse('invalid', 400)
        vi.mocked(alertConfirm).mockResolvedValue(false)
        const { target } = mountPanel()
        await vi.waitFor(() => expect(byId(target, 'manager-node-files-upload')).not.toBeNull())

        byId(target, 'manager-node-files-upload')!.click()
        await vi.waitFor(() => expect(allById(target, 'manager-node-files-result').length).toBeGreaterThan(1))

        const prompt = vi.mocked(alertConfirm).mock.calls[0][0]
        expect(prompt).toBe(manager.nodeFilesReplaceConfirm.replace('{name}', '\\u202etxt.exe'))
        expect(prompt).not.toContain(RLO_CHAR)
        expect(target.querySelector('img')).toBeNull()
        const bdis = allById(target, 'manager-node-files-result').flatMap((line) => [...line.querySelectorAll('bdi')].map((node) => node.textContent))
        expect(bdis).toContain('\\u202etxt.exe')
        expect(bdis).toContain(MARKUP)
    })
})

describe('WS-T11 an upload batch', () => {
    test('(NR) a refused name is reported and the next file still goes; the list reloads after the batch', async () => {
        vi.mocked(selectMultipleFileObjects).mockResolvedValue([pick('a:b.txt'), pick('ok.txt')])
        other = (call) => String(call.body.rel) === 'a:b.txt' ? refuse('invalid', 400) : json({ ok: true, flushed: true })
        const { target } = mountPanel()
        await vi.waitFor(() => expect(byId(target, 'manager-node-files-upload')).not.toBeNull())

        byId(target, 'manager-node-files-upload')!.click()
        await vi.waitFor(() => expect(calls.filter((call) => call.route === 'list')).toHaveLength(2))

        const lines = allById(target, 'manager-node-files-result').map((line) => line.textContent)
        expect(lines).toContain(`a:b.txt wasn't uploaded: ${manager.nodeFilesReason.badName}.`)
        expect(lines).toContain(manager.nodeFilesUploaded(1))
        expect(writes().map((call) => call.body.rel)).toEqual(['a:b.txt', 'ok.txt'])
    })

    test('(NR) a stop says the rest was not uploaded and sends nothing further', async () => {
        vi.mocked(selectMultipleFileObjects).mockResolvedValue([pick('a.txt'), pick('b.txt'), pick('c.txt')])
        other = () => refuse('workspace-full')
        const { target } = mountPanel()
        await vi.waitFor(() => expect(byId(target, 'manager-node-files-upload')).not.toBeNull())

        byId(target, 'manager-node-files-upload')!.click()
        await vi.waitFor(() => expect(allById(target, 'manager-node-files-result').length).toBe(2))

        expect(writes()).toHaveLength(1)
        const lines = allById(target, 'manager-node-files-result').map((line) => line.textContent)
        expect(lines[1]).toBe(manager.nodeFilesRestNotUploaded)
    })

    test('(NR) No at the prompt keeps the file and says it was left as it is, with no error line', async () => {
        vi.mocked(selectMultipleFileObjects).mockResolvedValue([pick('a.txt')])
        other = (call) => call.route === 'write' ? refuse('changed') : json({ ok: true, hash: 'h', size: 1, mode: null })
        vi.mocked(alertConfirm).mockResolvedValue(false)
        const { target } = mountPanel()
        await vi.waitFor(() => expect(byId(target, 'manager-node-files-upload')).not.toBeNull())

        byId(target, 'manager-node-files-upload')!.click()
        await vi.waitFor(() => expect(allById(target, 'manager-node-files-result')).toHaveLength(1))

        expect(allById(target, 'manager-node-files-result')[0].textContent).toBe('a.txt was left as it is.')
        expect(allById(target, 'manager-node-files-result')[0].className).not.toContain('draculared')
        expect(writes()).toHaveLength(1)
    })

    test('(NR) the folder is fixed for the batch: navigation is disabled while it runs and the rest keep their rel', async () => {
        folders[''] = [{ name: 'docs', kind: 'dir', size: 0 }]
        vi.mocked(selectMultipleFileObjects).mockResolvedValue([pick('a.txt'), pick('b.txt')])
        other = (call) => call.route === 'write' && String(call.body.rel) === 'a.txt' && writes().length === 1 ? refuse('changed') : call.route === 'hash' ? json({ ok: true, hash: 'h', size: 1, mode: null }) : json({ ok: true, flushed: true })
        let answer: (value: boolean) => void = () => { }
        vi.mocked(alertConfirm).mockImplementation(() => new Promise<boolean>((resolve) => { answer = resolve }))
        const { target } = mountPanel()
        await vi.waitFor(() => expect(byId(target, 'manager-node-files-open')).not.toBeNull())

        byId(target, 'manager-node-files-upload')!.click()
        await vi.waitFor(() => expect(vi.mocked(alertConfirm)).toHaveBeenCalled())
        expect((byId(target, 'manager-node-files-open') as HTMLButtonElement).disabled).toBe(true)
        expect((byId(target, 'manager-node-files-upload') as HTMLButtonElement).disabled).toBe(true)
        byId(target, 'manager-node-files-open')!.click()
        answer(true)
        await vi.waitFor(() => expect(writes()).toHaveLength(3))

        expect(writes().map((call) => call.body.rel)).toEqual(['a.txt', 'a.txt', 'b.txt'])
        expect(calls.filter((call) => call.route === 'list').map((call) => call.body.dir).slice(0, 1)).toEqual([''])
    })

    test('(NR) a panel that is unmounted mid-batch sends no further request and asks no further prompt', async () => {
        vi.mocked(selectMultipleFileObjects).mockResolvedValue([pick('a.txt'), pick('b.txt')])
        other = (call) => call.route === 'write' && writes().length === 1 ? refuse('changed') : call.route === 'hash' ? json({ ok: true, hash: 'h', size: 1, mode: null }) : json({ ok: true, flushed: true })
        let answer: (value: boolean) => void = () => { }
        vi.mocked(alertConfirm).mockImplementation(() => new Promise<boolean>((resolve) => { answer = resolve }))
        const { target, destroy } = mountPanel()
        await vi.waitFor(() => expect(byId(target, 'manager-node-files-upload')).not.toBeNull())

        byId(target, 'manager-node-files-upload')!.click()
        await vi.waitFor(() => expect(vi.mocked(alertConfirm)).toHaveBeenCalledTimes(1))
        const before = calls.length
        destroy()
        answer(true)
        await new Promise((resolve) => setTimeout(resolve, 30))

        expect(calls).toHaveLength(before)
        expect(vi.mocked(alertConfirm)).toHaveBeenCalledTimes(1)
    })
})

describe('WS-T11 download', () => {
    test('(NR) a download reads one file and hands its bytes to the download helper', async () => {
        folders[''] = [{ name: 'f.bin', kind: 'file', size: 3 }]
        other = () => frame('f.bin', new Uint8Array([1, 2, 3]))
        const { target } = mountPanel()
        await vi.waitFor(() => expect(byId(target, 'manager-node-files-download')).not.toBeNull())

        byId(target, 'manager-node-files-download')!.click()
        await vi.waitFor(() => expect(vi.mocked(downloadFile)).toHaveBeenCalledTimes(1))

        expect(vi.mocked(downloadFile).mock.calls[0][0]).toBe('f.bin')
        expect(Array.from(vi.mocked(downloadFile).mock.calls[0][1] as Uint8Array)).toEqual([1, 2, 3])
        expect(routes()).toEqual(['list', 'read-many'])
    })

    test('(NR) a refused download says why', async () => {
        folders[''] = [{ name: 'f.bin', kind: 'file', size: 3 }]
        other = () => refuse('not-found')
        const { target } = mountPanel()
        await vi.waitFor(() => expect(byId(target, 'manager-node-files-download')).not.toBeNull())

        byId(target, 'manager-node-files-download')!.click()
        await vi.waitFor(() => expect(allById(target, 'manager-node-files-result')).toHaveLength(1))

        expect(allById(target, 'manager-node-files-result')[0].textContent).toBe(`f.bin couldn't be downloaded: ${manager.nodeFilesReason.gone}.`)
        expect(vi.mocked(downloadFile)).not.toHaveBeenCalled()
    })
})
