// @vitest-environment happy-dom
/**
 * The folder read client (#1269 T6-2a) over the real folder backend, with the folder commands answered at the invoke wire in
 * the native shapes (a coded refusal is a rejected code string, `folder_read_many` is the binary frame). Proves what the
 * client sends, what it drops before any read, and what text each coded refusal gives the model; the native side itself is
 * proved by its own tests.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import { newToolLoop, stepResultTag, denyListedToolContent, FOLDER_NO_EXACT_FILE_TEXT, folderMissingToolContent, refusedToolContent, type ToolLoopState } from '../../../request/toolLoop'
import type { RPCToolCallContent } from '../../mcplib'
import { NOT_APPROVED } from '../../risuaccess/approvalBinding'
import { FolderClient, FOLDER_GRANT_TOOLS, FOLDER_READ_TOOLS } from '../../folderclient'
import type { FolderCode } from '../folderBackend'
import { folderChangedContent, folderCodeTag } from '../folderApproval'
import { installFolderWire, readManyFrame, RejectWith, type FolderWire } from './folderWire'

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))

/**
 * A fake pdfjs for the folder rows: a made-up "PDF" is the text after its header, a form feed between pages. The real
 * pdfjs is proved by `dynamicutils/tests/pdfText.test.ts`; here it records how the client opens a file and ends its worker.
 */
const pdf = vi.hoisted(() => ({
    opened: [] as Array<Record<string, unknown>>,
    terminated: 0,
    /** `locked` rejects as a password-protected file does; `hang` never answers; `crash` fails the worker itself; `blank` reads but cannot draw. */
    mode: 'read' as 'read' | 'locked' | 'hang' | 'crash' | 'blank',
    crash: () => { },
}))

vi.mock('pdfjs-dist/build/pdf.worker?worker', () => ({
    default: class {
        addEventListener(type: string, listener: () => void): void {
            if (type === 'error') {
                pdf.crash = listener
            }
        }
        terminate(): void { pdf.terminated++ }
    },
}))

vi.mock('pdfjs-dist', () => ({
    PDFWorker: { fromPort: ({ port }: { port: unknown }) => ({ port }) },
    getDocument: (params: Record<string, unknown> & { data: Uint8Array }) => {
        pdf.opened.push(params)
        const source = new TextDecoder().decode(params.data)
        const pages = source.slice(source.indexOf('%PDF-') + '%PDF-1.7\n'.length).split('\f')
        const document = {
            numPages: pages.length,
            getPage: async (number: number) => ({
                getTextContent: async () => ({ items: pages[number - 1].split('\n').map((str) => ({ str, hasEOL: true })) }),
                getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 100 * scale }),
                render: () => ({ promise: pdf.mode === 'blank' ? Promise.reject(new Error('cannot draw')) : Promise.resolve(), cancel: () => { } }),
            }),
        }
        const locked = Object.assign(new Error('No password given'), { name: 'PasswordException' })
        if (pdf.mode === 'crash') {
            setTimeout(pdf.crash, 0)
            return { promise: new Promise(() => { }) }
        }
        return { promise: pdf.mode === 'hang' ? new Promise(() => { }) : pdf.mode === 'locked' ? Promise.reject(locked) : Promise.resolve(document) }
    },
}))

/** The canvas is faked: a decoded picture takes the size its header claims, and a page or a JPEG is three made-up bytes. */
vi.mock('../../../dynamicutils/pictureCodec', async () => {
    const { pictureSize } = await import('../../../dynamicutils/pictureFile')
    return {
        decodePicture: async (bytes: Uint8Array, type: 'image/png') => {
            const size = pictureSize(bytes, type)
            return size && { ...size, toJpeg: async () => new Uint8Array([1, 2, 3]), release: () => { } }
        },
        makePageSurface: () => ({ context: {}, toJpeg: async () => new Uint8Array([4, 5, 6]), release: () => { } }),
    }
})

import { DBState } from 'src/ts/stores.svelte'
import { resultImagesOf } from '../../../request/toolResultImages'
import { png } from '../../../dynamicutils/tests/pictureBytes'

const CANON = 'C:\\work\\root'
const enc = (text: string) => new TextEncoder().encode(text)
const UNVERIFIABLE = 'The file could not be checked safely; nothing was done.'

let fw: FolderWire

function seed(denyPaths?: unknown): void {
    DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [], config: denyPaths === undefined ? undefined : { v: 1, denyPaths } }] } as unknown as Database
}

function loop(): ToolLoopState {
    const state = newToolLoop(null)
    state.workspace = { id: 'ws1' }
    state.folder = { workspaceId: 'ws1', canon: CANON }
    return state
}

async function call(name: string, args: unknown, state: ToolLoopState | null = loop()): Promise<RPCToolCallContent[]> {
    return await new FolderClient().callTool(name, args, state === null ? undefined : { toolLoop: state })
}

const textOf = (content: RPCToolCallContent[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('')
const jsonOf = (content: RPCToolCallContent[]): Record<string, unknown> => JSON.parse(textOf(content)) as Record<string, unknown>

/** Answers `folder_read_many` with the content of each requested rel that `files` knows, in the native frame. */
function serveFiles(files: Record<string, string | Uint8Array>): void {
    const previous = fw.reply
    fw.reply = (cmd, args) => {
        if (cmd !== 'folder_read_many') {
            return previous(cmd, args)
        }
        const rels = (args as { rels: string[] }).rels
        return readManyFrame(rels.map((rel) => {
            const content = files[rel]
            return content === undefined ? { rel, code: 'not-found' } : { rel, bytes: typeof content === 'string' ? enc(content) : content }
        }))
    }
}

beforeEach(() => {
    fw = installFolderWire('windows')
    seed()
})

afterEach(() => {
    fw.uninstall()
})

describe('the client lists nothing and acts only on the run folder', () => {
    test('(CG) it lists no tool and the read tools are exactly the three', async () => {
        expect(await new FolderClient().getToolList()).toEqual([])
        expect(FOLDER_READ_TOOLS.map((tool) => tool.name)).toEqual(['folder_list', 'folder_read', 'folder_search'])
        for (const tool of FOLDER_READ_TOOLS) {
            expect(tool.description).toContain('real folder you work in')
        }
    })

    test('(NR) a call with no run folder is refused with the plain text and no folder command', async () => {
        const state = loop()
        state.folder = undefined

        expect(await call('folder_read', { path: 'a.txt' }, state)).toEqual(refusedToolContent('folder_read'))
        expect(await call('folder_read', { path: 'a.txt' }, null)).toEqual(refusedToolContent('folder_read'))
        expect(fw.calls).toEqual([])
    })

    test('(NR) a tool this client does not run is refused with no folder command', async () => {
        for (const name of ['nothing', '__proto__', 'constructor']) {
            expect(await call(name, { path: 'a.txt', text: 'x' }), name).toEqual(refusedToolContent(name))
        }
        expect(fw.calls).toEqual([])
    })

    test('(NR) a write tool with no approval binding is not approved and sends no folder command', async () => {
        for (const name of ['folder_write', 'folder_edit', 'folder_move', 'folder_delete']) {
            expect(await call(name, { path: 'a.txt', text: 'x' }), name).toEqual([{ type: 'text', text: NOT_APPROVED }])
        }
        expect(fw.calls).toEqual([])
    })
})

describe('F10 the listing and the walk drop floor and denied names first', () => {
    const ENTRIES = [
        { name: 'ok.txt', kind: 'file', size: 3 },
        { name: '.env', kind: 'file', size: 3 },
        { name: '.env.example', kind: 'file', size: 3 },
        { name: 'id_rsa.pub', kind: 'file', size: 3 },
        { name: '.ssh', kind: 'dir', size: 0 },
        { name: '.git', kind: 'dir', size: 0 },
        { name: 'secret', kind: 'dir', size: 0 },
        { name: 'odd', kind: 'file', size: 1, unaddressable: true },
        { name: 'linked', kind: 'file', size: 1, link: true },
        { name: 'big.bin', kind: 'file', size: 99999999, large: true },
    ]

    test('(NR) the root listing hides floor names, keeps the rest sorted, and sends the root with the list cap', async () => {
        fw.reply = () => ({ entries: ENTRIES, truncated: false })

        const result = jsonOf(await call('folder_list', {}))

        expect(fw.calls).toEqual([{ cmd: 'folder_list', args: { root: CANON, dir: '', cap: 1000 } }])
        expect((result.entries as Array<{ name: string }>).map((entry) => entry.name)).toEqual(['.env.example', '.git', 'big.bin', 'linked', 'odd', 'ok.txt', 'secret'])
        expect(result).toMatchObject({ dir: '', truncated: false })
        expect((result.entries as Array<Record<string, unknown>>).find((entry) => entry.name === 'odd')).toMatchObject({ unaddressable: true })
        expect((result.entries as Array<Record<string, unknown>>).find((entry) => entry.name === 'linked')).toMatchObject({ link: true })
        expect((result.entries as Array<Record<string, unknown>>).find((entry) => entry.name === 'big.bin')).toMatchObject({ large: true })
    })

    test('(NR) with a deny rule the denied names and the names the model cannot address are dropped too', async () => {
        seed(['secret'])
        fw.reply = () => ({ entries: ENTRIES, truncated: true })

        const result = jsonOf(await call('folder_list', {}))

        expect((result.entries as Array<{ name: string }>).map((entry) => entry.name)).toEqual(['.env.example', '.git', 'big.bin', 'linked', 'ok.txt'])
        expect(result.truncated).toBe(true)
    })

    test('(NR) with deny-all paths nothing is listed', async () => {
        seed([5])
        fw.reply = () => ({ entries: ENTRIES, truncated: false })

        expect((jsonOf(await call('folder_list', {})).entries as unknown[])).toEqual([])
    })

    test('(NR) a directory listing joins the directory to each name before judging it', async () => {
        seed(['sub/secret'])
        fw.reply = () => ({ entries: [{ name: 'secret', kind: 'dir', size: 0 }, { name: 'a.txt', kind: 'file', size: 1 }, { name: 'key.pem', kind: 'file', size: 1 }], truncated: false })

        const result = jsonOf(await call('folder_list', { dir: 'sub/' }))

        expect(fw.callsOf('folder_list')[0].args).toEqual({ root: CANON, dir: 'sub', cap: 1000 })
        expect(result.dir).toBe('sub')
        expect((result.entries as Array<{ name: string }>).map((entry) => entry.name)).toEqual(['a.txt'])
    })

    test('(NR) a search reads only candidates that survive floor, deny, unaddressable and large, in batches of at most 256', async () => {
        seed(['secret'])
        const clean = Array.from({ length: 600 }, (_unused, index) => ({ rel: `d/f${String(index).padStart(4, '0')}.txt`, size: 5 }))
        const files = [
            ...clean,
            { rel: '.env', size: 1 },
            { rel: 'sub/.ssh/id', size: 1 },
            { rel: 'secret/k.txt', size: 1 },
            { rel: 'odd.txt', size: 1, unaddressable: true },
            { rel: 'huge.txt', size: 99999999, large: true },
        ]
        fw.reply = (cmd, args) => {
            if (cmd === 'folder_walk') {
                return { files, truncated: false }
            }
            const rels = (args as { rels: string[] }).rels
            return readManyFrame(rels.map((rel) => ({ rel, bytes: enc('nothing here\n') })))
        }

        const result = jsonOf(await call('folder_search', { query: 'needle' }))

        const sent = fw.callsOf('folder_read_many').map((entry) => (entry.args as { rels: string[] }).rels)
        expect(sent.map((rels) => rels.length)).toEqual([256, 256, 88])
        expect(sent.flat()).toEqual(clean.map((file) => file.rel))
        expect(result).toEqual({ matches: [], truncated: false })
        expect(fw.callsOf('folder_walk')[0].args).toEqual({ root: CANON, prefix: '', caps: { maxFiles: 5000, maxBytes: 32 * 1024 * 1024, ms: 5000 } })
    })

    test('(NR) a search finds matching lines, cuts long ones and marks a truncated walk', async () => {
        fw.reply = (cmd, args) => {
            if (cmd === 'folder_walk') {
                return { files: [{ rel: 'b.txt', size: 5 }, { rel: 'a.txt', size: 5 }], truncated: true }
            }
            const rels = (args as { rels: string[] }).rels
            return readManyFrame(rels.map((rel) => ({ rel, bytes: enc(rel === 'a.txt' ? 'one\nHas NEEDLE here\n' : `${'x'.repeat(400)}needle\n`) })))
        }

        const result = jsonOf(await call('folder_search', { query: 'needle' }))

        expect(result.truncated).toBe(true)
        expect(result.matches).toEqual([{ path: 'a.txt', line: 2, text: 'Has NEEDLE here' }, { path: 'b.txt', line: 1, text: 'x'.repeat(300) }])
        const sensitive = jsonOf(await call('folder_search', { query: 'needle', case_sensitive: true }))
        expect((sensitive.matches as Array<{ path: string }>).map((match) => match.path)).toEqual(['b.txt'])
    })

    test('(NR) a search inside a floor directory or with a bad prefix is refused without a wire call', async () => {
        expect(await call('folder_search', { query: 'q', path_prefix: '.ssh' })).toEqual(denyListedToolContent('folder_search'))
        expect(await call('folder_search', { query: 'q', path_prefix: '../x' })).toEqual(denyListedToolContent('folder_search'))
        expect(fw.calls).toEqual([])
    })
})

describe('F10b the client sends what the gate judged', () => {
    test('(NR) a non-string directory is the root and is never coerced into a name', async () => {
        for (const dir of [['secret'], 5, { toString: () => 'secret' }, null]) {
            fw.calls.length = 0
            await call('folder_list', { dir })
            expect(fw.callsOf('folder_list')[0].args, JSON.stringify(dir)).toEqual({ root: CANON, dir: '', cap: 1000 })
        }
    })

    test('(NR) a read sends the normalized relative path, not the raw text', async () => {
        serveFiles({ 'sub/a.txt': 'x\n', 'é.txt': 'y\n' })

        await call('folder_read', { path: '/sub/a.txt' })
        await call('folder_read', { path: './sub/a.txt' })
        await call('folder_read', { path: 'e\u0301.txt' })

        expect(fw.callsOf('folder_read_many').map((entry) => (entry.args as { rels: string[] }).rels)).toEqual([['sub/a.txt'], ['sub/a.txt'], ['é.txt']])
        expect(fw.callsOf('folder_read_many')[0].args).toMatchObject({ root: CANON, options: { perFile: 5242880, total: 5242880 } })
    })

    test('(NR) a path the normalizer refuses, or a missing or non-string one, is refused with no wire call', async () => {
        for (const args of [{ path: './a//b' }, { path: '../x' }, { path: 'a/' }, { path: 'a\\b' }, {}, { path: 5 }, { path: ['a.txt'] }]) {
            expect(await call('folder_read', args), JSON.stringify(args)).toEqual(denyListedToolContent('folder_read'))
        }
        expect(fw.calls).toEqual([])
    })

    test('(NR) a floor path never reaches the wire even when the gate was skipped', async () => {
        for (const path of ['.env', 'a/.ssh/x', 'k.pem', '.git/config']) {
            expect(await call('folder_read', { path }), path).toEqual(denyListedToolContent('folder_read'))
        }
        expect(await call('folder_list', { dir: '.aws' })).toEqual(denyListedToolContent('folder_list'))
        expect(fw.calls).toEqual([])
    })
})

describe('coded replies give the model fixed texts', () => {
    const readWith = async (code: string) => {
        fw.reply = (cmd, args) => cmd === 'folder_read_many' ? readManyFrame((args as { rels: string[] }).rels.map((rel) => ({ rel, code }))) : { ok: true }
        return await call('folder_read', { path: 'a.txt' })
    }

    test('(NR) F35 not-exact and not-found read entries give the same text, which names no path', async () => {
        const notFound = await readWith('not-found')
        const notExact = await readWith('not-exact')

        expect(notExact).toEqual(notFound)
        expect(textOf(notFound)).toBe(FOLDER_NO_EXACT_FILE_TEXT)
        expect(textOf(notFound)).toBe('No file with exactly that name. Names are exact; list the folder to see them.')
    })

    test('(NR) F35 a whole-call rejection with not-found or not-exact reads the same as an entry', async () => {
        for (const code of ['not-found', 'not-exact']) {
            fw.reply = () => new RejectWith(code)
            expect(textOf(await call('folder_read', { path: 'a.txt' })), code).toBe(FOLDER_NO_EXACT_FILE_TEXT)
        }
    })

    test('(NR) F11a link, floor and invalid entries read like a deny rule', async () => {
        for (const code of ['link', 'floor', 'invalid']) {
            expect(await readWith(code), code).toEqual(denyListedToolContent('folder_read'))
        }
    })

    test('(NR) F26a root-missing reads like the gate refusal, and not-consented and folder-unsupported read as unavailable', async () => {
        expect(await readWith('root-missing')).toEqual(folderMissingToolContent('folder_read'))
        expect(await readWith('not-consented')).toEqual(refusedToolContent('folder_read'))
        fw.reply = () => new RejectWith('folder-unsupported')
        expect(await call('folder_read', { path: 'a.txt' })).toEqual(refusedToolContent('folder_read'))
        fw.reply = () => new RejectWith('root-missing')
        expect(await call('folder_list', {})).toEqual(folderMissingToolContent('folder_list'))
        expect(await call('folder_search', { query: 'q' })).toEqual(folderMissingToolContent('folder_search'))
    })

    test('C2 grant_codes_on_the_read_path_are_refusals', async () => {
        const notAllowed = [{ type: 'text', text: 'This folder access does not allow that; nothing was done.' }]
        const expected: [string, RPCToolCallContent[], unknown][] = [
            ['bad-handle', folderChangedContent('folder_read'), { outcome: 'refused', reason: 'folder-changed' }],
            ['grant-expired', folderChangedContent('folder_read'), { outcome: 'refused', reason: 'folder-changed' }],
            ['no-right', notAllowed as RPCToolCallContent[], { outcome: 'refused', reason: 'floor' }],
            ['once-used', notAllowed as RPCToolCallContent[], { outcome: 'refused', reason: 'floor' }],
            ['identity-changed', folderMissingToolContent('folder_read'), { outcome: 'refused', reason: 'folder-missing' }],
            [
                'sync-folder',
                [{ type: 'text', text: 'This is the folder the app syncs backups to; it cannot be used by tools. Nothing was done.' }] as RPCToolCallContent[],
                { outcome: 'refused', reason: 'floor' },
            ],
        ]
        for (const [code, content, tag] of expected) {
            expect(await readWith(code), code).toEqual(content)
            fw.reply = () => new RejectWith(code)
            expect(await call('folder_read', { path: 'a.txt' }), code).toEqual(content)
            expect(folderCodeTag(code as FolderCode), code).toEqual(tag)
        }
    })

    test('(NR) changed and unverifiable give the unverifiable text with no file content', async () => {
        expect(textOf(await readWith('changed'))).toBe(UNVERIFIABLE)
        expect(textOf(await readWith('unverifiable'))).toBe(UNVERIFIABLE)
    })

    test('(NR) too-large and io are error results with a code and no path', async () => {
        expect(jsonOf(await readWith('too-large'))).toMatchObject({ code: 'too-large' })
        expect(jsonOf(await readWith('io'))).toMatchObject({ code: 'io' })
        fw.reply = () => new RejectWith('io')
        expect(jsonOf(await call('folder_list', {}))).toMatchObject({ code: 'io' })
    })

    test('(NR) F38 an entry that names another path than the request gives no file content', async () => {
        fw.reply = (cmd) => cmd === 'folder_read_many' ? readManyFrame([{ rel: 'other.txt', bytes: enc('SECRET OTHER FILE') }]) : { ok: true }

        const result = await call('folder_read', { path: 'a.txt' })

        expect(textOf(result)).toBe(UNVERIFIABLE)
        expect(textOf(result)).not.toContain('SECRET')
    })

    test('(NR) F38 a search batch whose entry names another path is not matched', async () => {
        fw.reply = (cmd) => cmd === 'folder_walk'
            ? { files: [{ rel: 'a.txt', size: 5 }], truncated: false }
            : readManyFrame([{ rel: 'other.txt', bytes: enc('needle\n') }])

        expect(jsonOf(await call('folder_search', { query: 'needle' }))).toEqual({ matches: [], truncated: false })
    })
})

describe('reading a file', () => {
    test('(NR) a read returns the line range, the size and the total lines', async () => {
        serveFiles({ 'a.txt': 'one\ntwo\nthree\nfour\n' })

        expect(jsonOf(await call('folder_read', { path: 'a.txt', offset: 2, limit: 2 }))).toEqual({
            path: 'a.txt', size: 19, totalLines: 4, startLine: 2, endLine: 3, text: 'two\nthree', truncated: false,
        })
        expect(jsonOf(await call('folder_read', { path: 'a.txt' }))).toMatchObject({ startLine: 1, endLine: 4, truncated: false })
        expect(jsonOf(await call('folder_read', { path: 'a.txt', offset: 0 }))).toMatchObject({ error: '"offset" and "limit" must be at least 1.' })
    })

    test('(NR) a read is cut to 64 KiB of text and binary content is an error result', async () => {
        serveFiles({ 'big.txt': `${'a'.repeat(100)}\n`.repeat(2000), 'bin.dat': new Uint8Array([0x61, 0, 0x62]) })

        const big = jsonOf(await call('folder_read', { path: 'big.txt' }))
        expect(new TextEncoder().encode(big.text as string).length).toBeLessThanOrEqual(64 * 1024)
        expect(big.truncated).toBe(true)
        expect(jsonOf(await call('folder_read', { path: 'bin.dat' }))).toMatchObject({ code: 'binary' })
    })
})

describe('A11 the workspace deny view is read after the native list or walk returns', () => {
    const WALKED = [{ rel: 'secret/k.txt', size: 12 }, { rel: 'a.txt', size: 12 }]

    /** Holds the one native answer of `cmd` until `release()`; the wire records the call before it waits. */
    function hold(cmd: string, answer: unknown): { release(): void, seen(): Promise<void> } {
        let open = () => { }
        const gate = new Promise<void>((resolve) => { open = resolve })
        const previous = fw.reply
        fw.reply = async (name, args, options) => {
            if (name === cmd) {
                await gate
                return answer
            }
            if (name === 'folder_read_many') {
                const rels = (args as { rels: string[] }).rels
                return readManyFrame(rels.map((rel) => ({ rel, bytes: enc('a needle here\n') })))
            }
            return previous(name, args, options)
        }
        return { release: open, seen: () => vi.waitFor(() => { expect(fw.callsOf(cmd)).toHaveLength(1) }) }
    }

    const readRels = () => fw.callsOf('folder_read_many').flatMap((entry) => (entry.args as { rels: string[] }).rels)

    test('(CG) a deny rule added while a search waits on its walk still hides what it names (passes before and after)', async () => {
        const held = hold('folder_walk', { files: WALKED, truncated: false })
        const pending = call('folder_search', { query: 'needle' })
        await held.seen()
        seed(['secret'])
        held.release()

        const result = jsonOf(await pending)

        expect(readRels()).toEqual(['a.txt'])
        expect((result.matches as Array<{ path: string }>).map((match) => match.path)).toEqual(['a.txt'])
    })

    test('(CG) the control: with no change while the walk waits, the secret file is read and matched', async () => {
        const held = hold('folder_walk', { files: WALKED, truncated: false })
        const pending = call('folder_search', { query: 'needle' })
        await held.seen()
        held.release()

        const result = jsonOf(await pending)

        expect(readRels()).toEqual(['a.txt', 'secret/k.txt'])
        expect((result.matches as Array<{ path: string }>).map((match) => match.path)).toEqual(['a.txt', 'secret/k.txt'])
    })

    test('(CG) a workspace removed while a search waits on its walk reads nothing and matches nothing', async () => {
        const held = hold('folder_walk', { files: WALKED, truncated: false })
        const pending = call('folder_search', { query: 'needle' })
        await held.seen()
        DBState.db = { utilityWorkspaces: [] } as unknown as Database
        held.release()

        const result = jsonOf(await pending)

        expect(fw.callsOf('folder_read_many')).toHaveLength(0)
        expect(result.matches).toEqual([])
    })

    test('(CG) a deny rule added while a listing waits on its list hides the name; the control lists both', async () => {
        const entries = [{ name: 'secret', kind: 'dir', size: 0 }, { name: 'a.txt', kind: 'file', size: 1 }]
        const names = (content: RPCToolCallContent[]) => (jsonOf(content).entries as Array<{ name: string }>).map((entry) => entry.name)

        const held = hold('folder_list', { entries, truncated: false })
        const pending = call('folder_list', {})
        await held.seen()
        seed(['secret'])
        held.release()
        expect(names(await pending)).toEqual(['a.txt'])

        seed()
        fw.calls.length = 0
        const control = hold('folder_list', { entries, truncated: false })
        const waiting = call('folder_list', {})
        await control.seen()
        control.release()
        expect(names(await waiting)).toEqual(['a.txt', 'secret'])
    })
})

describe('reading a PDF', () => {
    /** A made-up PDF; `tag` keeps one row's content, and so its hash, apart from another's. */
    const made = (tag: string) => `%PDF-1.7\n${tag} one\nsecond line\f${tag} two`

    beforeEach(() => {
        pdf.opened.length = 0
        pdf.terminated = 0
        pdf.mode = 'read'
    })

    test('a PDF named a.txt reads like one named a.pdf: its text under page marks, with the page count', async () => {
        serveFiles({ 'a.txt': made('alike'), 'a.pdf': made('alike') })

        const asText = jsonOf(await call('folder_read', { path: 'a.txt' }))
        const asPdf = jsonOf(await call('folder_read', { path: 'a.pdf' }))

        expect(asText).toEqual({
            path: 'a.txt', size: made('alike').length, totalLines: 5, startLine: 1, endLine: 5, truncated: false, pdfPages: 2,
            text: '--- Page 1 of 2 ---\nalike one\nsecond line\n--- Page 2 of 2 ---\nalike two',
        })
        expect(asPdf).toEqual({ ...asText, path: 'a.pdf' })
    })

    test('the file is opened with the safe options, a worker of its own and a copy of the bytes, and the worker is ended', async () => {
        serveFiles({ 'a.pdf': made('options') })

        await call('folder_read', { path: 'a.pdf' })

        expect(pdf.opened).toHaveLength(1)
        expect(pdf.opened[0]).toMatchObject({ isEvalSupported: false, useWorkerFetch: false, disableFontFace: true, stopAtErrors: false, cMapPacked: true })
        expect(pdf.opened[0].worker).toMatchObject({ port: {} })
        expect(pdf.opened[0].CMapReaderFactory).toBeTypeOf('function')
        expect(pdf.terminated).toBe(1)
    })

    test('pdfjs gets the stand-in for the page, which takes nothing more once the read is over', async () => {
        serveFiles({ 'a.pdf': made('stand-in') })
        await call('folder_read', { path: 'a.pdf' })
        const before = document.body.childElementCount

        const { ownerDocument } = pdf.opened[0] as { ownerDocument: HTMLDocument }
        ownerDocument.body.append(ownerDocument.createElement('div'))

        expect(document.body.childElementCount).toBe(before)
    })

    test('offset, limit and truncated work on the lines of the PDF text', async () => {
        serveFiles({ 'a.pdf': made('window') })

        expect(jsonOf(await call('folder_read', { path: 'a.pdf', offset: 3, limit: 2 }))).toMatchObject({
            startLine: 3, endLine: 4, text: 'second line\n--- Page 2 of 2 ---', truncated: false, totalLines: 5,
        })
    })

    test('64 KiB of the PDF text come back per call', async () => {
        serveFiles({ 'a.pdf': `%PDF-1.7\n${`${'a'.repeat(100)}\n`.repeat(2000)}` })

        const result = jsonOf(await call('folder_read', { path: 'a.pdf' }))

        expect(new TextEncoder().encode(result.text as string).length).toBeLessThanOrEqual(64 * 1024)
        expect(result.truncated).toBe(true)
        expect(result.pdfCut).toBeUndefined()
    })

    test('reading on through the same content does not parse it again', async () => {
        serveFiles({ 'a.pdf': made('again'), 'b.pdf': made('again'), 'c.pdf': made('other') })

        await call('folder_read', { path: 'a.pdf', limit: 1 })
        await call('folder_read', { path: 'a.pdf', offset: 2 })
        expect(jsonOf(await call('folder_read', { path: 'b.pdf' }))).toMatchObject({ pdfPages: 2 })
        expect(pdf.opened).toHaveLength(1)

        expect(textOf(await call('folder_read', { path: 'c.pdf' }))).toContain('other two')
        expect(pdf.opened).toHaveLength(2)
    })

    test('a failed read and a cut read are not kept', async () => {
        serveFiles({ 'a.pdf': made('failed'), 'big.pdf': `%PDF-1.7\nfirst\f${'x'.repeat(5 * 1024 * 1024 - 100)}` })

        pdf.mode = 'locked'
        expect(jsonOf(await call('folder_read', { path: 'a.pdf' }))).toEqual({ error: 'The PDF is protected by a password, so it cannot be read.', code: 'pdf-locked' })
        pdf.mode = 'read'
        expect(jsonOf(await call('folder_read', { path: 'a.pdf' }))).toMatchObject({ pdfPages: 2 })

        pdf.opened.length = 0
        expect(jsonOf(await call('folder_read', { path: 'big.pdf' }))).toMatchObject({ pdfPages: 2 })
        const second = jsonOf(await call('folder_read', { path: 'big.pdf' }))
        expect(second).toMatchObject({ pdfPages: 2 })
        expect(pdf.opened).toHaveLength(1)

        serveFiles({ 'cut.pdf': `%PDF-1.7\nfirst\f${'y'.repeat(5 * 1024 * 1024)}` })
        pdf.opened.length = 0
        expect(jsonOf(await call('folder_read', { path: 'cut.pdf' }))).toMatchObject({ pdfPages: 2, pdfCut: true })
        await call('folder_read', { path: 'cut.pdf' })
        expect(pdf.opened).toHaveLength(2)
    })

    test('Stop of the run ends a PDF read and its worker', async () => {
        serveFiles({ 'a.pdf': made('stop') })
        pdf.mode = 'hang'
        const stop = new AbortController()
        const state = newToolLoop(stop.signal)
        state.workspace = { id: 'ws1' }
        state.folder = { workspaceId: 'ws1', canon: CANON }

        const pending = call('folder_read', { path: 'a.pdf' }, state)
        await vi.waitFor(() => expect(pdf.opened).toHaveLength(1))
        stop.abort()

        const stopped = await pending
        expect(jsonOf(stopped)).toEqual({ error: 'Stopped before the PDF was read.', code: 'pdf-stopped' })
        expect(stepResultTag(stopped)).toEqual({ outcome: 'stopped' })
        expect(pdf.terminated).toBe(1)
    })

    test('a worker that fails on its own ends the read as broken', async () => {
        serveFiles({ 'a.pdf': made('crash') })
        pdf.mode = 'crash'

        expect(jsonOf(await call('folder_read', { path: 'a.pdf' }))).toMatchObject({ code: 'pdf-broken' })
        expect(pdf.terminated).toBe(1)
    })

    test('the header counts within the first 1024 bytes; later bytes that are not text stay binary', async () => {
        const after = (junk: number) => new Uint8Array([...new Uint8Array(junk).fill(0xFF), ...enc(made(`junk${junk}`))])
        serveFiles({ 'near.bin': after(1023), 'far.bin': after(1024), 'other.bin': new Uint8Array([0xFF, 0xFE, 0, 1]) })

        expect(jsonOf(await call('folder_read', { path: 'near.bin' }))).toMatchObject({ pdfPages: 2 })
        expect(jsonOf(await call('folder_read', { path: 'far.bin' }))).toEqual({ error: 'The file is not text.', code: 'binary' })
        expect(jsonOf(await call('folder_read', { path: 'other.bin' }))).toEqual({ error: 'The file is not text.', code: 'binary' })
        expect(pdf.opened).toHaveLength(1)
    })

    test('a text file reads exactly as before, also one that mentions the header', async () => {
        serveFiles({ 'a.md': 'A PDF starts with %PDF-1.7\n' })

        expect(textOf(await call('folder_read', { path: 'a.md' }))).toBe('{"path":"a.md","size":27,"totalLines":1,"startLine":1,"endLine":1,"text":"A PDF starts with %PDF-1.7","truncated":false}')
        expect(pdf.opened).toHaveLength(0)
    })

    test('a floor path never reaches the reader', async () => {
        serveFiles({ '.ssh/a.pdf': made('floor') })

        expect(await call('folder_read', { path: '.ssh/a.pdf' })).toEqual(denyListedToolContent('folder_read'))
        expect(fw.calls).toEqual([])
        expect(pdf.opened).toHaveLength(0)
    })

    test('search skips a PDF, also one whose bytes are all text', async () => {
        fw.reply = () => ({ files: [{ rel: 'a.pdf', size: 40 }, { rel: 'b.txt', size: 5 }], truncated: false })
        serveFiles({ 'a.pdf': made('needle'), 'b.txt': 'needle\n' })

        const result = jsonOf(await call('folder_search', { query: 'needle' }))

        expect((result.matches as Array<{ path: string }>).map((match) => match.path)).toEqual(['b.txt'])
        expect(pdf.opened).toHaveLength(0)
    })

    test('the descriptions say that PDFs are read and are not searched', () => {
        for (const tools of [FOLDER_READ_TOOLS, FOLDER_GRANT_TOOLS]) {
            expect(tools.find((tool) => tool.name === 'folder_read')?.description).toContain('A PDF is read as its text')
            expect(tools.find((tool) => tool.name === 'folder_search')?.description).toContain('PDFs are not searched.')
        }
        expect(new FolderClient().serverInfo.instructions).toContain('PDFs')
    })
})

describe('pictures', () => {
    const picture = png(30, 20)
    const show = (name: string, args: unknown, state: ToolLoopState = loop()) => new FolderClient().callTool(name, args, { toolLoop: state, showsImages: true })
    /** Seven pages without a text. */
    const scan = (tag: string) => `%PDF-1.7\n${'\f'.repeat(6)}`.padEnd(40 + tag.length, ' ')

    beforeEach(() => {
        pdf.mode = 'read'
    })

    test('a picture, also one named like a text file, is described and attached, and its data is not in the text', async () => {
        serveFiles({ 'a.txt': picture })
        const data = Buffer.from(picture).toString('base64')

        const result = await show('folder_read', { path: 'a.txt' })

        expect(jsonOf(result)).toEqual({ path: 'a.txt', type: 'image/png', size: picture.length, width: 30, height: 20, note: expect.stringContaining('read the file again') })
        expect(resultImagesOf(result)).toEqual([{ label: 'a.txt', mimeType: 'image/png', data }])
        expect(JSON.stringify(result)).not.toContain(data)
    })

    test('a request that shows no pictures gets the name, type and size, and nothing attached', async () => {
        serveFiles({ 'a.png': picture })

        const result = await call('folder_read', { path: 'a.png' })

        expect(jsonOf(result)).toEqual({ path: 'a.png', type: 'image/png', size: picture.length, note: 'This model is not marked as able to see images (hasImageInput). The picture cannot be shown.' })
        expect(resultImagesOf(result)).toEqual([])
    })

    test('a broken picture and a huge claimed size are plain errors with nothing attached', async () => {
        serveFiles({ 'broken.png': picture.subarray(0, 12), 'huge.png': png(100000, 100000) })

        for (const [path, code] of [['broken.png', 'image-broken'], ['huge.png', 'image-too-large']]) {
            const result = await show('folder_read', { path })
            expect(jsonOf(result), path).toMatchObject({ code })
            expect(resultImagesOf(result), path).toEqual([])
        }
    })

    test('a scan of seven pages is shown three pages at a time, and says how to go on', async () => {
        serveFiles({ 's.pdf': scan('pages') })

        const first = await show('folder_read', { path: 's.pdf' })
        const third = await show('folder_read', { path: 's.pdf', page: 7 })
        const past = await show('folder_read', { path: 's.pdf', page: 8 })

        expect(jsonOf(first)).toMatchObject({ pdfPages: 7, note: expect.stringContaining('Pages 1 to 3 of 7 are shown as pictures. For the next pages, call folder_read with page 4.') })
        expect(resultImagesOf(first).map((image) => image.label)).toEqual(['s.pdf page 1', 's.pdf page 2', 's.pdf page 3'])
        expect(jsonOf(third).note).toContain('Page 7 of 7 is shown as a picture.')
        expect(jsonOf(third).note).not.toContain('next pages')
        expect(jsonOf(past)).toMatchObject({ code: 'pdf-no-page' })
        expect(resultImagesOf(past)).toEqual([])
    })

    test('a scan for a request that shows no pictures says it has no text and that the model is not marked as able to see images', async () => {
        serveFiles({ 's.pdf': scan('blind') })

        const result = await call('folder_read', { path: 's.pdf' })

        expect(jsonOf(result)).toEqual({ error: 'The PDF has no text. It is probably a scan whose pages are pictures. This model is not marked as able to see images (hasImageInput).', code: 'pdf-no-text' })
        expect(resultImagesOf(result)).toEqual([])
    })

    test('page on a PDF with text shows those pages too, and a request that shows none says so', async () => {
        serveFiles({ 't.pdf': '%PDF-1.7\nshown text\fmore' })

        const shown = await show('folder_read', { path: 't.pdf', page: 2 })
        const blind = await call('folder_read', { path: 't.pdf', page: 1 })
        const plain = await show('folder_read', { path: 't.pdf' })

        expect(jsonOf(shown)).toMatchObject({ pdfPages: 2, text: expect.stringContaining('shown text'), note: expect.stringContaining('Page 2 of 2') })
        expect(resultImagesOf(shown).map((image) => image.label)).toEqual(['t.pdf page 2'])
        expect(jsonOf(blind).note).toContain('cannot be shown as pictures')
        expect(resultImagesOf(blind)).toEqual([])
        expect(resultImagesOf(plain)).toEqual([])
        expect(jsonOf(plain)).not.toHaveProperty('note')
    })

    test('a page that cannot be drawn keeps the text of a PDF that has one, and is an error for a scan', async () => {
        serveFiles({ 't.pdf': '%PDF-1.7\nkept text', 's.pdf': scan('undrawn') })
        pdf.mode = 'blank'

        const text = await show('folder_read', { path: 't.pdf', page: 1 })
        const scanned = await show('folder_read', { path: 's.pdf' })

        expect(jsonOf(text)).toMatchObject({ text: expect.stringContaining('kept text'), note: 'The pages could not be shown as pictures.' })
        expect(jsonOf(scanned)).toMatchObject({ code: 'pdf-broken' })
        expect(resultImagesOf(scanned)).toEqual([])
    })

    test('page below 1 is refused before any read', async () => {
        expect(jsonOf(await show('folder_read', { path: 'a.pdf', page: 0 }))).toEqual({ error: '"page" must be at least 1.' })
        expect(fw.calls).toEqual([])
    })

    test('both folder_read tools offer the optional page', () => {
        for (const tools of [FOLDER_READ_TOOLS, FOLDER_GRANT_TOOLS]) {
            const read = tools.find((tool) => tool.name === 'folder_read')!
            const schema = read.inputSchema as { properties: Record<string, unknown>, required: string[] }
            expect(schema.properties).toHaveProperty('page')
            expect(schema.required).not.toContain('page')
            expect(read.description).toContain('picture')
        }
    })
})
