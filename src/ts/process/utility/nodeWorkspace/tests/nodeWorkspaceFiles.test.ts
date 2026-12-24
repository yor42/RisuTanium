// @vitest-environment node
/**
 * The page module of the workspace files panel (#2622): list, download and upload over the Node folder backend. REAL: the module
 * and the Node backend. MOCKED: the server, which is the backend's fetch seam. (NR) = new-rule test: the base has no such module.
 * (guard) = compatibility guard that passes before and after.
 */
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { describe, expect, test } from 'vitest'
import { FOLDER_CODES } from 'src/ts/process/mcp/folder/folderBackend'
import type { FolderListEntry } from 'src/ts/process/mcp/folder/folderBackend'
import type { NodeFolderSource } from 'src/ts/process/mcp/folder/folderBackendNode'
import {
    downloadWorkspaceFile, listWorkspaceDir, uploadWorkspaceBatch, uploadWorkspaceFile, WORKSPACE_FILE_MAX, WORKSPACE_LIST_CAP,
    type WorkspaceUploadOutcome,
} from '../nodeWorkspaceFiles'

const ID = 'aaaaaaaa-1111-4111-8111-11111111111a'
const MIB = 1024 * 1024

type Call = { route: string, json: Record<string, unknown>, args: Record<string, unknown>, bytes: Uint8Array | null }

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status })
}
const refuse = (code: string, status = 409): Response => json({ ok: false, code }, status)
const flushed = (): Response => json({ ok: true, flushed: true })
const hashed = (hash: string): Response => json({ ok: true, hash, size: 1, mode: null })

/** A server stub: every request is recorded, and the handler answers it. */
function seam(handler: (call: Call, index: number) => Response | Promise<Response>): { deps: NodeFolderSource, calls: Call[] } {
    const calls: Call[] = []
    const deps: NodeFolderSource = {
        origin: 'http://h',
        authHeader: async () => 't',
        fetch: async (url, init) => {
            const route = url.split('/fs/')[1]
            const headers = init.headers as Record<string, string>
            let call: Call
            if (route === 'write') {
                call = { route, json: {}, args: JSON.parse(decodeURIComponent(headers['x-risu-folder-args'])) as Record<string, unknown>, bytes: init.body as Uint8Array }
            } else {
                call = { route, json: JSON.parse(String(init.body)) as Record<string, unknown>, args: {}, bytes: null }
            }
            calls.push(call)
            return handler(call, calls.length - 1)
        },
    }
    return { deps, calls }
}

function pickedFile(name: string, text = 'x', size?: number): Pick<File, 'name' | 'size' | 'arrayBuffer'> {
    const bytes = new TextEncoder().encode(text)
    return { name, size: size ?? bytes.byteLength, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer }
}

/** The read-many frame the server answers with: `[u32 LE header length][JSON header][bytes]`. */
function frame(files: Array<{ rel: string, bytes?: Uint8Array, code?: string }>): Response {
    const sections: Uint8Array[] = []
    let offset = 0
    const header = files.map((file) => {
        if (file.bytes === undefined) {
            return { rel: file.rel, code: file.code ?? 'io' }
        }
        const entry = { rel: file.rel, offset, len: file.bytes.byteLength, size: file.bytes.byteLength, sha256: createHash('sha256').update(file.bytes).digest('hex') }
        sections.push(file.bytes)
        offset += file.bytes.byteLength
        return entry
    })
    const head = new TextEncoder().encode(JSON.stringify({ v: 1, files: header, truncated: false }))
    const out = new Uint8Array(4 + head.byteLength + offset)
    new DataView(out.buffer).setUint32(0, head.byteLength, true)
    out.set(head, 4)
    let at = 4 + head.byteLength
    for (const section of sections) {
        out.set(section, at)
        at += section.byteLength
    }
    return new Response(out)
}

const yes = async () => true
const no = async () => false
const neverAsked = async (): Promise<boolean> => { throw new Error('the confirm must not be asked') }

describe('WS-T1 the listing', () => {
    test('(NR) asks the folder with the cap, puts folders first, keeps the flags and the truncation', async () => {
        const { deps, calls } = seam(() => json({
            truncated: true,
            entries: [
                { name: 'zeta.txt', kind: 'file', size: 3 },
                { name: 'beta', kind: 'dir', size: 0 },
                { name: 'alpha.txt', kind: 'file', size: 9, link: true },
                { name: 'big.bin', kind: 'file', size: 9 * MIB, large: true },
                { name: 'alpha', kind: 'dir', size: 0 },
                { name: 'é', kind: 'dir', size: 0 },
                { name: 'odd', kind: 'dir', size: 0, unaddressable: true },
            ],
        }))

        const listing = await listWorkspaceDir(ID, 'sub', deps)

        expect(calls).toHaveLength(1)
        expect(calls[0].route).toBe('list')
        expect(calls[0].json).toMatchObject({ root: `node-workspace:${ID}`, dir: 'sub', cap: 500 })
        expect(WORKSPACE_LIST_CAP).toBe(500)
        if (listing.ok === false) throw new Error('listing failed')
        expect(listing.entries.map((entry) => entry.name)).toEqual(['alpha', 'beta', 'é', 'odd', 'alpha.txt', 'big.bin', 'zeta.txt'])
        expect(listing.truncated).toBe(true)
        const byName = (name: string) => listing.entries.find((entry) => entry.name === name)
        expect(byName('alpha.txt')?.link).toBe(true)
        expect(byName('big.bin')?.large).toBe(true)
        expect(byName('odd')?.unaddressable).toBe(true)
        expect(byName('é')?.unaddressable).toBe(true)
    })

    test('(NR) a refused or failed listing says why', async () => {
        const { deps } = seam(() => refuse('not-consented'))
        expect(await listWorkspaceDir(ID, '', deps)).toEqual({ ok: false, reason: 'off' })
        expect(await listWorkspaceDir('not-an-id', '', deps)).toEqual({ ok: false, reason: 'io' })
    })
})

describe('WS-T2 the name goes out as one NFC segment', () => {
    test('(NR) an NFD name is sent NFC in the header rel, under the folder shown', async () => {
        const { deps, calls } = seam(() => flushed())

        const outcome = await uploadWorkspaceFile(ID, 'sub', pickedFile('é.txt'), yes, { deps })

        expect(outcome).toEqual({ kind: 'uploaded', name: 'é.txt', replaced: false })
        expect(calls).toHaveLength(1)
        expect(calls[0].args.rel).toBe('sub/é.txt')
        expect(calls[0].args.expectPreHash).toBe('absent')
        expect(String(calls[0].args.tmp)).toMatch(/^\.rt-[0-9a-f]{16}\.tmp$/)
        expect(calls[0].args.size).toBe(1)
    })
})

describe('WS-T3 names the page refuses', () => {
    test.each(['a/b.txt', 'a\\b.txt', '', '.', '..'])('(NR) %j gives bad-name with no request', async (name) => {
        const { deps, calls } = seam(() => flushed())

        const outcome = await uploadWorkspaceFile(ID, '', pickedFile(name), neverAsked, { deps })

        expect(outcome).toMatchObject({ kind: 'refused', reason: 'bad-name', stop: false })
        expect(calls).toHaveLength(0)
    })

    test.each(['a:b.txt', 'con.txt'])('(NR) %s passes the page; the write answers invalid, which is bad-name with one request and no hash', async (name) => {
        const { deps, calls } = seam(() => refuse('invalid', 400))

        const outcome = await uploadWorkspaceFile(ID, '', pickedFile(name), neverAsked, { deps })

        expect(outcome).toMatchObject({ kind: 'refused', reason: 'bad-name', stop: false })
        expect(calls.map((call) => call.route)).toEqual(['write'])
    })
})

describe('WS-T4 the size cap', () => {
    test('(NR) 5 MiB + 1 gives too-large with no request and the bytes never read', async () => {
        const { deps, calls } = seam(() => flushed())
        const file = { name: 'big.bin', size: WORKSPACE_FILE_MAX + 1, arrayBuffer: async (): Promise<ArrayBuffer> => { throw new Error('read') } }

        const outcome = await uploadWorkspaceFile(ID, '', file, neverAsked, { deps })

        expect(outcome).toMatchObject({ kind: 'refused', reason: 'too-large', stop: false })
        expect(calls).toHaveLength(0)
    })

    test('(NR) exactly 5 MiB is sent', async () => {
        const { deps, calls } = seam(() => flushed())
        const bytes = new Uint8Array(WORKSPACE_FILE_MAX)

        const outcome = await uploadWorkspaceFile(ID, '', { name: 'edge.bin', size: bytes.byteLength, arrayBuffer: async () => bytes.buffer as ArrayBuffer }, neverAsked, { deps })

        expect(outcome.kind).toBe('uploaded')
        expect(calls[0].args.size).toBe(WORKSPACE_FILE_MAX)
    })
})

describe('WS-T5 No keeps the file', () => {
    test('(NR) create changed, hash ok, No: exactly two requests and kept', async () => {
        const { deps, calls } = seam((call) => call.route === 'write' ? refuse('changed') : hashed('h1'))

        const outcome = await uploadWorkspaceFile(ID, '', pickedFile('a.txt'), no, { deps })

        expect(outcome).toEqual({ kind: 'kept', name: 'a.txt' })
        expect(calls.map((call) => call.route)).toEqual(['write', 'hash'])
    })
})

describe('WS-T6 Yes replaces only what was shown', () => {
    test('(NR) the replace carries the confirmed hash and a new temp, with no retry after changed', async () => {
        let hashes = 0
        const { deps, calls } = seam((call) => call.route === 'hash' ? hashed(`hash-${++hashes}`) : refuse('changed'))

        const outcome = await uploadWorkspaceFile(ID, '', pickedFile('a.txt'), yes, { deps })

        expect(outcome).toMatchObject({ kind: 'refused', reason: 'changed', stop: false })
        expect(calls.map((call) => call.route)).toEqual(['write', 'hash', 'write'])
        expect(calls[2].args.expectPreHash).toBe('hash-1')
        expect(calls[2].args.tmp).not.toBe(calls[0].args.tmp)
    })

    test('(NR) a replace that lands is replaced', async () => {
        const { deps, calls } = seam((call, index) => call.route === 'hash' ? hashed('h9') : index === 0 ? refuse('changed') : flushed())

        const outcome = await uploadWorkspaceFile(ID, '', pickedFile('a.txt'), yes, { deps })

        expect(outcome).toEqual({ kind: 'uploaded', name: 'a.txt', replaced: true })
        expect(calls[2].args.expectPreHash).toBe('h9')
    })
})

describe('WS-T7 the hash step', () => {
    test.each([
        ['invalid', 'exists-folder', 400],
        ['link', 'link', 409],
        ['not-exact', 'case-clash', 409],
        ['not-found', 'gone', 409],
    ] as [string, string, number][])('(NR) hash %s gives %s with no prompt and no second write', async (code, reason, status) => {
        const { deps, calls } = seam((call) => call.route === 'write' ? refuse('changed') : refuse(code, status))

        const outcome = await uploadWorkspaceFile(ID, '', pickedFile('a.txt'), neverAsked, { deps })

        expect(outcome).toMatchObject({ kind: 'refused', reason })
        expect(calls.map((call) => call.route)).toEqual(['write', 'hash'])
    })
})

/** What each step's refusal means, written out here and not read from the module. */
const EXPECT_BASE: Record<string, string> = {
    'not-consented': 'off', 'root-missing': 'root-missing', 'not-exact': 'case-clash', link: 'link', changed: 'changed', 'in-use': 'in-use', 'read-only': 'read-only',
    'too-large': 'too-large', 'folder-unsupported': 'unavailable', 'workspace-full': 'full',
}
const EXPECT_OVERRIDE: Record<string, Record<string, string>> = {
    create: { invalid: 'bad-name' },
    hash: { invalid: 'exists-folder', 'not-found': 'gone', 'too-large': 'io' },
    replace: { invalid: 'changed' },
    download: { invalid: 'gone', changed: 'gone', 'not-found': 'gone', 'workspace-full': 'io', 'read-only': 'io', 'in-use': 'io' },
}
const expected = (step: string, code: string): string => EXPECT_OVERRIDE[step][code] ?? EXPECT_BASE[code] ?? 'io'
const STOP = ['full', 'off', 'root-missing', 'unavailable']

describe('WS-T8 the batch stops', () => {
    const three = () => [pickedFile('a.txt'), pickedFile('b.txt'), pickedFile('c.txt')]

    test.each([
        ['create workspace-full', (call: Call) => call.route === 'write' ? refuse('workspace-full') : flushed(), 1],
        ['create not-consented', (call: Call) => call.route === 'write' ? refuse('not-consented') : flushed(), 1],
        ['create root-missing', (call: Call) => call.route === 'write' ? refuse('root-missing') : flushed(), 1],
        ['create 404', (call: Call) => call.route === 'write' ? json({}, 404) : flushed(), 1],
        ['hash not-consented', (call: Call) => call.route === 'write' ? refuse('changed') : refuse('not-consented'), 2],
        ['hash root-missing', (call: Call) => call.route === 'write' ? refuse('changed') : refuse('root-missing'), 2],
        ['hash 404', (call: Call) => call.route === 'write' ? refuse('changed') : json({}, 404), 2],
        ['replace workspace-full', (call: Call, index: number) => call.route === 'hash' ? hashed('h') : index === 0 ? refuse('changed') : refuse('workspace-full'), 3],
    ] as [string, (call: Call, index: number) => Response, number][])('(NR) %s ends the batch after %i requests', async (_label, handler, requests) => {
        const { deps, calls } = seam(handler)

        const batch = await uploadWorkspaceBatch(ID, '', three(), yes, { deps })

        expect(calls).toHaveLength(requests)
        expect(batch.outcomes).toHaveLength(1)
        expect(batch.outcomes[0]).toMatchObject({ kind: 'refused', stop: true })
        expect(batch.skipped).toBe(2)
    })

    test.each([
        ['bad-name', (call: Call) => call.route === 'write' ? refuse('invalid', 400) : flushed(), 3],
        ['exists-folder', (call: Call) => call.route === 'write' ? refuse('changed') : refuse('invalid', 400), 6],
        ['case-clash', () => refuse('not-exact'), 3],
        ['in-use', () => refuse('in-use'), 3],
    ] as [string, (call: Call) => Response, number][])('(NR) %s does not end the batch', async (_label, handler, requests) => {
        const { deps, calls } = seam(handler)

        const batch = await uploadWorkspaceBatch(ID, '', three(), yes, { deps })

        expect(calls).toHaveLength(requests)
        expect(batch.outcomes).toHaveLength(3)
        expect(batch.skipped).toBe(0)
    })

    test('(NR) a panel that is gone sends nothing further', async () => {
        let alive = true
        const { deps, calls } = seam(() => { alive = false; return flushed() })

        const batch = await uploadWorkspaceBatch(ID, '', three(), yes, { deps, alive: () => alive })

        expect(calls).toHaveLength(1)
        expect(batch.skipped).toBe(2)
    })
})

describe('WS-T9 transit, links and the download', () => {
    test('(NR) a 500 or a transit failure on a write is unknown, not a refusal', async () => {
        const serverError = seam(() => json({}, 500))
        expect(await uploadWorkspaceFile(ID, '', pickedFile('a.txt'), yes, { deps: serverError.deps })).toEqual({ kind: 'unknown', name: 'a.txt' })
        const transit: NodeFolderSource = { origin: 'http://h', authHeader: async () => 't', fetch: async () => { throw new Error('down') } }
        expect(await uploadWorkspaceFile(ID, '', pickedFile('a.txt'), yes, { deps: transit })).toEqual({ kind: 'unknown', name: 'a.txt' })
    })

    test('(NR) a link, an unaddressable name and an over-size file send no request', async () => {
        const { deps, calls } = seam(() => frame([]))
        const entry = (extra: Partial<FolderListEntry>): FolderListEntry => ({ name: 'f', kind: 'file', size: 1, ...extra })

        expect(await downloadWorkspaceFile(ID, '', entry({ link: true }), deps)).toMatchObject({ kind: 'refused', reason: 'link' })
        expect(await downloadWorkspaceFile(ID, '', entry({ unaddressable: true }), deps)).toMatchObject({ kind: 'refused', reason: 'bad-name' })
        expect(await downloadWorkspaceFile(ID, '', entry({ size: WORKSPACE_FILE_MAX + 1 }), deps)).toMatchObject({ kind: 'refused', reason: 'too-large' })
        expect(await downloadWorkspaceFile(ID, '', entry({ large: true }), deps)).toMatchObject({ kind: 'refused', reason: 'too-large' })
        expect(calls).toHaveLength(0)
    })

    test('(NR) the read asks for one rel with 5 MiB options and returns the bytes', async () => {
        const data = new Uint8Array([0, 255, 10, 13, 7])
        const { deps, calls } = seam(() => frame([{ rel: 'sub/f.bin', bytes: data }]))

        const outcome = await downloadWorkspaceFile(ID, 'sub', { name: 'f.bin', kind: 'file', size: 5 }, deps)

        expect(calls[0].route).toBe('read-many')
        expect(calls[0].json).toMatchObject({ rels: ['sub/f.bin'], options: { perFile: 5 * MIB, total: 5 * MIB } })
        if (outcome.kind !== 'bytes') throw new Error('no bytes')
        expect(Array.from(outcome.bytes)).toEqual(Array.from(data))
    })

    test('(NR) a per-file too-large and a gone file map to their reasons', async () => {
        const tooLarge = seam(() => frame([{ rel: 'f', code: 'too-large' }]))
        expect(await downloadWorkspaceFile(ID, '', { name: 'f', kind: 'file', size: 1 }, tooLarge.deps)).toMatchObject({ kind: 'refused', reason: 'too-large' })
        const gone = seam(() => frame([{ rel: 'f', code: 'not-found' }]))
        expect(await downloadWorkspaceFile(ID, '', { name: 'f', kind: 'file', size: 1 }, gone.deps)).toMatchObject({ kind: 'refused', reason: 'gone' })
    })
})

describe('WS-T13 the limit matches the engine', () => {
    test('(guard) WORKSPACE_FILE_MAX equals LIMITS.WRITE_MAX and PER_FILE_MAX', () => {
        const { LIMITS } = createRequire(import.meta.url)('../../../../../../server/node/workspaceFs.cjs') as { LIMITS: { WRITE_MAX: number, PER_FILE_MAX: number } }

        expect(WORKSPACE_FILE_MAX).toBe(LIMITS.WRITE_MAX)
        expect(WORKSPACE_FILE_MAX).toBe(LIMITS.PER_FILE_MAX)
    })
})

describe('WS-T14 the mapping table', () => {
    async function create(code: string): Promise<WorkspaceUploadOutcome> {
        const { deps } = seam(() => refuse(code))
        return uploadWorkspaceFile(ID, '', pickedFile('a.txt'), neverAsked, { deps })
    }
    async function atHash(code: string): Promise<WorkspaceUploadOutcome> {
        const { deps } = seam((call) => call.route === 'write' ? refuse('changed') : refuse(code))
        return uploadWorkspaceFile(ID, '', pickedFile('a.txt'), neverAsked, { deps })
    }
    async function atReplace(code: string): Promise<WorkspaceUploadOutcome> {
        const { deps } = seam((call, index) => call.route === 'hash' ? hashed('h') : index === 0 ? refuse('changed') : refuse(code))
        return uploadWorkspaceFile(ID, '', pickedFile('a.txt'), yes, { deps })
    }
    async function atDownload(code: string): Promise<string> {
        const { deps } = seam(() => refuse(code))
        const outcome = await downloadWorkspaceFile(ID, '', { name: 'f', kind: 'file', size: 1 }, deps)
        if (outcome.kind !== 'refused') throw new Error('no refusal')
        return outcome.reason
    }

    test('(NR) every FolderCode maps to the literal reason at every step, and only the four stop', async () => {
        const stops = new Set<string>()
        for (const code of FOLDER_CODES) {
            const steps: Array<[string, WorkspaceUploadOutcome | null]> = [
                ['create', code === 'changed' ? null : await create(code)],
                ['hash', await atHash(code)],
                ['replace', await atReplace(code)],
            ]
            for (const [step, outcome] of steps) {
                if (outcome === null) continue
                if (outcome.kind !== 'refused') throw new Error(`${step} ${code}: ${outcome.kind}`)
                expect(`${step} ${code} ${outcome.reason}`).toBe(`${step} ${code} ${expected(step, code)}`)
                expect(outcome.stop).toBe(STOP.includes(outcome.reason))
                if (outcome.stop) stops.add(outcome.reason)
            }
            expect(`download ${code} ${await atDownload(code)}`).toBe(`download ${code} ${expected('download', code)}`)
        }
        expect([...stops].sort()).toEqual([...STOP].sort())
    })

    test('(NR) a 404 is unavailable at every step and stops', async () => {
        const atHash404 = seam((call) => call.route === 'hash' ? json({}, 404) : refuse('changed'))
        expect(await uploadWorkspaceFile(ID, '', pickedFile('a.txt'), yes, { deps: atHash404.deps })).toMatchObject({ reason: 'unavailable', stop: true })
        const atCreate404 = seam(() => json({}, 404))
        expect(await uploadWorkspaceFile(ID, '', pickedFile('a.txt'), yes, { deps: atCreate404.deps })).toMatchObject({ reason: 'unavailable', stop: true })
        expect(await atDownload('folder-unsupported')).toBe('unavailable')
    })
})
