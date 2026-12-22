// @vitest-environment happy-dom
/**
 * The folder read client (#1269 T6-2a) over the real folder backend, with the folder commands answered at the invoke wire in
 * the native shapes (a coded refusal is a rejected code string, `folder_read_many` is the binary frame). Proves what the
 * client sends, what it drops before any read, and what text each coded refusal gives the model; the native side itself is
 * proved by its own tests.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import { newToolLoop, denyListedToolContent, FOLDER_NO_EXACT_FILE_TEXT, folderMissingToolContent, refusedToolContent, type ToolLoopState } from '../../../request/toolLoop'
import type { RPCToolCallContent } from '../../mcplib'
import { NOT_APPROVED } from '../../risuaccess/approvalBinding'
import { FolderClient, FOLDER_READ_TOOLS } from '../../folderclient'
import type { FolderCode } from '../folderBackend'
import { folderChangedContent, folderCodeTag } from '../folderApproval'
import { installFolderWire, readManyFrame, RejectWith, type FolderWire } from './folderWire'

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))

import { DBState } from 'src/ts/stores.svelte'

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
            expect(tool.description).toContain('real folder on this computer')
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
        expect(fw.callsOf('folder_read_many')[0].args).toMatchObject({ root: CANON, options: { perFile: 1048576, total: 1048576 } })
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
