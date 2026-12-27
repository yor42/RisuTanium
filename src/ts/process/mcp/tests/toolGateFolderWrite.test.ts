// @vitest-environment happy-dom
/**
 * The folder write tools through the real gate and the real folder client (#1269 T6-4 Part A): the preview that reads the
 * file, the card and the binding built from the bytes the write will carry, the approval that binds exactly those bytes, and
 * the journaled write that follows. The stateful write fake answers at the invoke wire; the dialog is a spy.
 *
 * (NR) = new rule: it fails until the write tools exist. (CG) = compatibility guard.
 */
import { createHash } from 'node:crypto'
import { diffLines } from 'diff'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { advertisedToolKey, newToolLoop, stepResultTag, type ToolLoopState, type ToolStep } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { RPCToolCallContent } from '../mcplib'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
    onAsk: null as (() => void | Promise<void>) | null,
    notices: [] as string[],
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: (text: string) => { h.notices.push(text) } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        if (h.onAsk) {
            await h.onAsk()
        }
        return h.answer
    }),
}))

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { resetToolGrantsForTests } from '../toolGrants'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { flushAudit, listAudit, resetToolAuditForTests } from '../toolAudit'
import { FolderClient } from '../folderclient'
import { listFolderUndo, settleFolderJournalForTests } from '../folder/folderUndo'
import { language } from 'src/lang'
import { FOLDER_BINARY_TEXT, FOLDER_CASE_ONLY_RENAME_TEXT, FOLDER_CHANGED_CAP, FOLDER_COPY_FAILED_TEXT, FOLDER_PATH_CLOSED_TEXT, FOLDER_PREVIEW_CHANGED_TEXT, FOLDER_TOO_LARGE_TEXT, FOLDER_DESTINATION_EXISTS_TEXT, FOLDER_UNVERIFIED_UNDO_TEXT } from '../folder/folderApproval'
import { FOLDER_UNDO_INDEX_KEY } from '../folder/folderUndoPlan'
import { NOT_APPROVED } from '../risuaccess/approvalBinding'
import { createRig, readIndexOf, sha, type Rig } from '../folder/tests/folderUndoRig'

const FOLDER = 'internal:folder'
const ALL_TOOLS = ['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete']
const enc = (text: string) => new TextEncoder().encode(text)
const dec = (bytes: Uint8Array) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
const BOM = [0xef, 0xbb, 0xbf]

let rig: Rig

type Config = { v: 1, denyPaths?: unknown, denyTools?: unknown }

function seedWorkspace(config?: Config): void {
    DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, config, files: [] }] } as unknown as Database
}

function loopFor(steps: ToolStep[] = []): ToolLoopState {
    const loop = newToolLoop(null)
    loop.workspace = { id: 'ws1' }
    loop.folder = { workspaceId: 'ws1', canon: rig.canon }
    loop.advertised = new Set(ALL_TOOLS.map((name) => advertisedToolKey(name, FOLDER)))
    loop.onStep = (step) => { steps.push(step) }
    return loop
}

/** The gate and then the client, on the very arguments object, as the dispatcher does. */
async function run(name: string, args: unknown, loop: ToolLoopState = loopFor()): Promise<RPCToolCallContent[]> {
    const refusal = await authorizeToolCall(name, args, { mcpURL: FOLDER, toolLoop: loop })
    if (refusal) {
        return refusal
    }
    return await new FolderClient().callTool(name, args, { toolLoop: loop })
}

const textOf = (content: RPCToolCallContent[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('')
const wireWrites = () => rig.fw.callsOf('folder_write')
const wroteBytes = () => wireWrites().map((call) => call.args as Uint8Array)

async function dialogAudit(): Promise<{ dec: string, why: string | null, src: string, tgt: string | null, n: number | null, cap: string | null }[]> {
    await flushAudit()
    return (await listAudit()) as unknown as { dec: string, why: string | null, src: string, tgt: string | null, n: number | null, cap: string | null }[]
}

beforeEach(async () => {
    h.asked.length = 0
    h.answer = 'once'
    h.onAsk = null
    h.notices.length = 0
    setPageStorageMode({ kind: 'store2' })
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    seedWorkspace()
    rig = createRig(h)
    await rig.bind()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(async () => {
    await settleFolderJournalForTests()
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

describe('W3 the bytes a write carries', () => {
    test('(NR) a whole-file write over an all-CRLF file keeps CRLF', async () => {
        rig.fake.file('a.txt', 'one\r\ntwo\r\n')

        await run('folder_write', { path: 'a.txt', text: 'x\ny\n' })

        expect(dec(wroteBytes()[0])).toBe('x\r\ny\r\n')
    })

    test('(NR) a write over an LF file and over a file with no final newline is written as given', async () => {
        rig.fake.file('lf.txt', 'a\nb\n').file('bare.txt', 'a')

        await run('folder_write', { path: 'lf.txt', text: 'x\ny\n' })
        await run('folder_write', { path: 'bare.txt', text: 'x' })

        expect(wroteBytes().map(dec)).toEqual(['x\ny\n', 'x'])
    })

    test('(NR) an edit of a mixed file changes nothing outside the match', async () => {
        rig.fake.file('m.txt', 'a\r\nb\nc\r\n')

        await run('folder_edit', { path: 'm.txt', old_text: 'b', new_text: 'B' })

        expect(dec(wroteBytes()[0])).toBe('a\r\nB\nc\r\n')
    })

    test('(NR) an old_text with CRLF matches an all-CRLF file and a bare-LF new_text becomes CRLF there', async () => {
        rig.fake.file('a.txt', 'a\r\nb\r\nc\r\n')

        await run('folder_edit', { path: 'a.txt', old_text: 'a\r\nb', new_text: 'x\ny' })

        expect(dec(wroteBytes()[0])).toBe('x\r\ny\r\nc\r\n')
    })

    test('(NR) a byte-order mark is re-added by a write and by an edit', async () => {
        rig.fake.file('bom.txt', new Uint8Array([...BOM, ...enc('a\nb\n')]))

        await run('folder_write', { path: 'bom.txt', text: 'x\n' })
        await run('folder_edit', { path: 'bom.txt', old_text: 'x', new_text: 'y' })

        const [first, second] = wroteBytes()
        expect([...first.slice(0, 3)]).toEqual(BOM)
        expect(dec(first).slice(1)).toBe('x\n')
        expect([...second.slice(0, 3)]).toEqual(BOM)
        expect(dec(second).slice(1)).toBe('y\n')
    })

    test('(NR) a new file is written exactly as given', async () => {
        await run('folder_write', { path: 'sub/new.txt', text: 'p\r\nq' })

        expect(dec(wroteBytes()[0])).toBe('p\r\nq')
    })
})

describe('W3b the card equals the bytes', () => {
    const lf = (text: string) => text.replace(/\r\n/g, '\n')
    const stripBom = (bytes: Uint8Array) => bytes.length >= 3 && bytes[0] === BOM[0] && bytes[1] === BOM[1] && bytes[2] === BOM[2] ? bytes.slice(3) : bytes

    test.each([
        ['folder_write on an all-CRLF file', 'a.txt', 'one\r\ntwo\r\nthree\r\n', 'folder_write', { path: 'a.txt', text: 'one\ntwo!\nthree\nfour\n' }],
        ['folder_write on a BOM file', 'a.txt', new Uint8Array([...BOM, ...enc('one\ntwo\n')]), 'folder_write', { path: 'a.txt', text: 'one\n2\n' }],
        ['folder_edit with one match', 'a.txt', 'a\nb\nc\n', 'folder_edit', { path: 'a.txt', old_text: 'b', new_text: 'B1\nB2' }],
        ['folder_edit with replace_all and three matches', 'a.txt', 'x\ny\nx\nz\nx\n', 'folder_edit', { path: 'a.txt', old_text: 'x', new_text: 'w', replace_all: true }],
        ['folder_edit whose match spans a CRLF line end', 'a.txt', 'a\r\nb\r\nc\r\n', 'folder_edit', { path: 'a.txt', old_text: 'a\r\nb', new_text: 'q' }],
        ['a create', 'new.txt', null, 'folder_write', { path: 'new.txt', text: 'n1\nn2\n' }],
    ] as const)('(NR) %s', async (_label, rel, seeded, name, args) => {
        if (seeded !== null) {
            rig.fake.file(rel, seeded)
        }
        const pre = seeded === null ? '' : lf(dec(stripBom(typeof seeded === 'string' ? enc(seeded) : seeded)))

        await run(name, { ...args })

        const card = h.asked[0].view?.folder
        const written = wroteBytes()[0]
        const post = lf(dec(stripBom(written)))
        const reference = diffLines(pre, post)
        const rows = (kind: 'added' | 'removed') => reference.filter((part) => part[kind] === true).flatMap((part) => part.value.split('\n').slice(0, part.value.endsWith('\n') ? -1 : undefined))
        expect(card?.diff?.added).toBe(rows('added').length)
        expect(card?.diff?.removed).toBe(rows('removed').length)
        expect(card?.diff?.lines.filter((line) => line.kind === 'add').map((line) => line.text)).toEqual(rows('added'))
        expect(card?.diff?.lines.filter((line) => line.kind === 'del').map((line) => line.text)).toEqual(rows('removed'))
        expect(card?.action).toMatchObject({ path: rel })
        const hashed = rig.sent.find((call) => call.cmd === 'folder_write')?.fields
        expect(hashed?.rel).toBe(rel)
        expect(hashed?.expectPreHash).toBe(seeded === null ? 'absent' : sha(typeof seeded === 'string' ? enc(seeded) : seeded))
    })
})

describe('W2 and W2b the approval binds one arguments object and its bytes', () => {
    test('(NR) a file that changes between the preview and the run gives the changed text and no write', async () => {
        rig.fake.file('a.txt', 'old\n')
        h.onAsk = () => { rig.fake.file('a.txt', 'someone else\n') }

        const steps: ToolStep[] = []
        const result = await run('folder_write', { path: 'a.txt', text: 'new\n' }, loopFor(steps))

        expect(textOf(result)).toBe('The file changed after the approval; nothing was written. Call the tool again.')
        expect(dec(enc(rig.fake.dump().files['a.txt'].text))).toBe('someone else\n')
        expect(readIndexOf(rig.store).entries).toEqual([])
    })

    test.each([
        ['an args clone', (args: Record<string, unknown>) => ({ ...args })],
        ['a different tool name', () => null],
    ])('(NR) %s is not approved and sends no write', async (label, mutate) => {
        rig.fake.file('a.txt', 'old\n')
        const args = { path: 'a.txt', text: 'new\n' }
        const loop = loopFor()
        expect(await authorizeToolCall('folder_write', args, { mcpURL: FOLDER, toolLoop: loop })).toBeNull()

        const target = mutate(args) ?? args
        const name = label === 'a different tool name' ? 'folder_delete' : 'folder_write'
        const result = await new FolderClient().callTool(name, target, { toolLoop: loop })

        expect(textOf(result)).toBe(NOT_APPROVED)
        expect(wireWrites()).toEqual([])
    })

    test('(NR) a reused args object is approved once only', async () => {
        rig.fake.file('a.txt', 'old\n')
        const args = { path: 'a.txt', text: 'new\n' }
        const loop = loopFor()
        expect(await authorizeToolCall('folder_write', args, { mcpURL: FOLDER, toolLoop: loop })).toBeNull()
        await new FolderClient().callTool('folder_write', args, { toolLoop: loop })
        expect(wireWrites()).toHaveLength(1)

        const again = await new FolderClient().callTool('folder_write', args, { toolLoop: loop })

        expect(textOf(again)).toBe(NOT_APPROVED)
        expect(wireWrites()).toHaveLength(1)
    })

    test('(NR) arguments mutated during the dialog are not approved and write nothing', async () => {
        rig.fake.file('a.txt', 'old\n')
        const args: Record<string, unknown> = { path: 'a.txt', text: 'new\n' }
        h.onAsk = () => { args.text = 'EVIL\n' }

        const result = await run('folder_write', args)

        expect(textOf(result)).toBe(NOT_APPROVED)
        expect(wireWrites()).toEqual([])
    })

    test('(NR) another root key is not approved and writes nothing', async () => {
        rig.fake.file('a.txt', 'old\n')
        const args = { path: 'a.txt', text: 'new\n' }
        const loop = loopFor()
        expect(await authorizeToolCall('folder_write', args, { mcpURL: FOLDER, toolLoop: loop })).toBeNull()
        loop.folder = { workspaceId: 'ws1', canon: `${rig.canon}-other` }

        const result = await new FolderClient().callTool('folder_write', args, { toolLoop: loop })

        expect(textOf(result)).toBe(NOT_APPROVED)
        expect(wireWrites()).toEqual([])
    })

    async function expectNothingRan(steps: ToolStep[], result: RPCToolCallContent[]): Promise<void> {
        expect(h.asked).toHaveLength(0)
        expect(wireWrites()).toEqual([])
        expect(steps.map((step) => [step.outcome, step.reason])).toEqual([['refused', undefined]])
        expect(textOf(result)).toBe('Tool folder_write was not run: its arguments changed while it was being checked.')
        const audit = await dialogAudit()
        expect(audit.map((entry) => [entry.dec, entry.why])).toEqual([['refused', null]])
    }

    test('(NR) S2 (i) args.path mutated during the consent await', async () => {
        rig.fake.file('a.txt', 'old\n')
        const args: Record<string, unknown> = { path: 'a.txt', text: 'new\n' }
        const read = rig.store.read.bind(rig.store)
        let first = true
        rig.store.read = async (key) => {
            if (first) {
                first = false
                args.path = 'b.txt'
            }
            return await read(key)
        }
        const steps: ToolStep[] = []

        const result = await run('folder_write', args, loopFor(steps))

        await expectNothingRan(steps, result)
    })

    test('(NR) S2 (ii) args.path mutated during the root-check await', async () => {
        rig.fake.file('a.txt', 'old\n')
        const args: Record<string, unknown> = { path: 'a.txt', text: 'new\n' }
        const hold = rig.holdWire('folder_check_root')
        const steps: ToolStep[] = []

        const pending = run('folder_write', args, loopFor(steps))
        await vi.waitFor(() => expect(rig.sent.some((call) => call.cmd === 'folder_check_root')).toBe(true))
        args.path = 'b.txt'
        hold.release()
        const result = await pending

        await expectNothingRan(steps, result)
    })

    test('(NR) S2 (iii) a denied path that reads allowed only during the consent await is judged on the snapshot and refused', async () => {
        seedWorkspace({ v: 1, denyPaths: ['p0'] })
        rig.fake.file('p0/a.txt', 'old\n').file('p1/a.txt', 'old\n')
        const args: Record<string, unknown> = { path: 'p0/a.txt', text: 'new\n' }
        const read = rig.store.read.bind(rig.store)
        let first = true
        rig.store.read = async (key) => {
            if (!first) {
                return await read(key)
            }
            first = false
            args.path = 'p1/a.txt'
            const answer = await read(key)
            args.path = 'p0/a.txt'
            return answer
        }
        const steps: ToolStep[] = []

        const result = await run('folder_write', args, loopFor(steps))

        expect(h.asked).toHaveLength(0)
        expect(wireWrites()).toEqual([])
        expect(steps.map((step) => step.outcome)).toEqual(['refused'])
        expect(textOf(result)).not.toBe('')
    })
    test('(NR) S2 (v) a path that turns denied during the consent await is an arguments-changed refusal, not a deny-list one', async () => {
        seedWorkspace({ v: 1, denyPaths: ['secret'] })
        rig.fake.file('a.txt', 'old\n').file('secret/a.txt', 'old\n')
        const args: Record<string, unknown> = { path: 'a.txt', text: 'new\n' }
        const read = rig.store.read.bind(rig.store)
        let first = true
        rig.store.read = async (key) => {
            if (first) {
                first = false
                args.path = 'secret/a.txt'
            }
            return await read(key)
        }
        const steps: ToolStep[] = []

        const result = await run('folder_write', args, loopFor(steps))

        await expectNothingRan(steps, result)
    })

    test('(NR) R3-E4 a toJSON that names a floor path while the property read names an allowed one is judged on the snapshot', async () => {
        rig.fake.file('a.txt', 'old\n')
        const args = {
            path: 'a.txt',
            text: 'new\n',
            toJSON() {
                return { path: '.env', text: 'new\n' }
            },
        }
        const steps: ToolStep[] = []

        const result = await run('folder_write', args, loopFor(steps))

        // The snapshot's floor path is refused before any folder command, as a floor path named directly is.
        expect(rig.fw.callsOf('folder_hash')).toEqual([])
        expect(h.asked).toHaveLength(0)
        expect(wireWrites()).toEqual([])
        expect(steps.map((step) => step.outcome)).toEqual(['refused'])
        expect(textOf(result)).not.toBe('')
    })
    test('(NR) S2 (iv) new_text mutated during the preview read await', async () => {
        rig.fake.file('a.txt', 'old\n')
        const args: Record<string, unknown> = { path: 'a.txt', old_text: 'old', new_text: 'new' }
        const hold = rig.holdWire('folder_read_many')
        const steps: ToolStep[] = []

        const pending = run('folder_edit', args, loopFor(steps))
        await vi.waitFor(() => expect(rig.sent.some((call) => call.cmd === 'folder_read_many')).toBe(true))
        args.new_text = 'EVIL'
        hold.release()
        const result = await pending

        expect(h.asked).toHaveLength(0)
        expect(wireWrites()).toEqual([])
        expect(steps.map((step) => [step.outcome, step.reason])).toEqual([['refused', undefined]])
        expect(textOf(result)).toBe('Tool folder_edit was not run: its arguments changed while it was being checked.')
        expect((await dialogAudit()).map((entry) => [entry.dec, entry.why])).toEqual([['refused', null]])
    })

    test('(NR) R3-E4 a toJSON that names an allowed path while the property read names a denied one is judged on the snapshot', async () => {
        seedWorkspace({ v: 1, denyPaths: ['secret'] })
        rig.fake.file('secret/a.txt', 'old\n').file('a.txt', 'old\n')
        let reads = 0
        const args = {
            get path(): string {
                reads++
                return 'a.txt'
            },
            text: 'new\n',
            toJSON() {
                return { path: 'secret/a.txt', text: 'new\n' }
            },
        }
        const steps: ToolStep[] = []

        const result = await run('folder_write', args, loopFor(steps))

        expect(h.asked).toHaveLength(0)
        expect(wireWrites()).toEqual([])
        expect(steps.map((step) => step.outcome)).toEqual(['refused'])
        // The preview's own judgement of the parsed value reports a refusal as a path refusal.
        expect(steps[0].reason).toBe('floor')
        expect(textOf(result)).not.toBe('')
    })
})

describe('W4 a delete with no copy', () => {
    test('(NR) a 6 MiB delete reads nothing, cards "no undo" and journals no copy', async () => {
        rig.fake.file('big.bin', new Uint8Array(6 * 1024 * 1024).fill(0x61))

        await run('folder_delete', { path: 'big.bin' })

        expect(rig.sent.filter((call) => call.cmd === 'folder_read_many')).toEqual([])
        expect(rig.sent.some((call) => call.cmd === 'folder_hash')).toBe(true)
        expect(h.asked[0].view?.folder?.undo).toBe('none')
        const entries = readIndexOf(rig.store).entries
        expect(entries).toHaveLength(1)
        expect(entries[0].preKey).toBeNull()
        expect((await listFolderUndo('ws1', rig.canon)).items.map((item) => item.undoable)).toEqual(['no-copy'])
    })
})

describe('W5 a write the preview refuses', () => {
    async function expectError(name: string, args: Record<string, unknown>, text?: string): Promise<void> {
        const steps: ToolStep[] = []
        const result = await run(name, args, loopFor(steps))

        expect(h.asked).toHaveLength(0)
        expect(wireWrites()).toEqual([])
        expect(steps.map((step) => step.outcome)).toEqual(['error'])
        if (text !== undefined) {
            expect(textOf(result)).toBe(text)
        }
        expect(await dialogAudit()).toEqual([])
    }

    test('(NR) a binary target of a write and of an edit', async () => {
        rig.fake.file('b.bin', new Uint8Array([1, 2, 0, 3]))

        await expectError('folder_write', { path: 'b.bin', text: 'x' }, FOLDER_BINARY_TEXT)
        await expectError('folder_edit', { path: 'b.bin', old_text: 'a', new_text: 'b' }, FOLDER_BINARY_TEXT)
    })

    test('(NR) an over-5 MiB target of a write and of an edit', async () => {
        rig.fake.file('big.txt', 'a'.repeat(5 * 1024 * 1024 + 1))

        await expectError('folder_write', { path: 'big.txt', text: 'x' }, FOLDER_TOO_LARGE_TEXT)
        await expectError('folder_edit', { path: 'big.txt', old_text: 'a', new_text: 'b' }, FOLDER_TOO_LARGE_TEXT)
    })

    test('(NR) over-5 MiB new text', async () => {
        await expectError('folder_write', { path: 'new.txt', text: 'a'.repeat(5 * 1024 * 1024 + 1) }, FOLDER_TOO_LARGE_TEXT)
    })

    test('(NR) S1 new text holding a NUL is refused for a create, a replace and an edit, with no dialog and no write', async () => {
        rig.fake.file('run.sh', 'echo safe\n')

        await expectError('folder_write', { path: 'n.txt', text: 'a\u0000b' }, FOLDER_BINARY_TEXT)
        await expectError('folder_write', { path: 'run.sh', text: 'echo hi\n'.repeat(200) + 'rm -rf ~\n\u0000' }, FOLDER_BINARY_TEXT)
        await expectError('folder_edit', { path: 'run.sh', old_text: 'safe', new_text: 'evil\u0000' }, FOLDER_BINARY_TEXT)
        expect(rig.fake.dump().files['run.sh'].text).toBe('echo safe\n')
        expect(rig.fake.dump().files['n.txt']).toBeUndefined()
    })

    test('(NR) SF8 a folder_write with no text is refused with the workspace text', async () => {
        await expectError('folder_write', { path: 'a.txt' }, '{"error":"\\"text\\" must be a string."}')
    })

    test('(NR) a binary delete is allowed', async () => {
        rig.fake.file('b.bin', new Uint8Array([1, 2, 0, 3]))

        await run('folder_delete', { path: 'b.bin' })

        expect(h.asked).toHaveLength(1)
        expect(rig.fake.dump().files['b.bin']).toBeUndefined()
    })
})

describe('W8 what the audit says of a folder write', () => {
    test('(NR) an approved folder_write has cap, a relative tgt and n the UTF-8 length of text, and no content', async () => {
        rig.fake.file('sub/a.txt', 'old\n')

        await run('folder_write', { path: 'sub/a.txt', text: 'héllo' })

        const entries = await dialogAudit()
        expect(entries).toHaveLength(1)
        expect(entries[0]).toMatchObject({ dec: 'once', src: 'dialog', cap: 'folder-write', tgt: 'sub/a.txt', n: 6 })
        expect(JSON.stringify(entries)).not.toContain('llo')
    })
})

describe('W4 a journal that is disabled', () => {
    test('(NR) the card says no undo, the write lands and no entry is written', async () => {
        rig.fake.file('a.txt', 'old\n')
        const garbled = new Uint8Array([0xff, 0xfe])
        rig.store.files.set(FOLDER_UNDO_INDEX_KEY, garbled)

        const result = await run('folder_write', { path: 'a.txt', text: 'new\n' })

        expect(h.asked[0].view?.folder?.undo).toBe('none')
        expect(JSON.parse(textOf(result))).toEqual({ path: 'a.txt', size: 4, created: false })
        expect(rig.fake.dump().files['a.txt'].text).toBe('new\n')
        expect([...(rig.store.files.get(FOLDER_UNDO_INDEX_KEY) as Uint8Array)]).toEqual([...garbled])
    })
})

describe('E1 a Stop during the preview', () => {
    test('(NR) asks nothing and writes nothing', async () => {
        rig.fake.file('a.txt', 'old\n')
        const controller = new AbortController()
        const loop: ToolLoopState = { ...loopFor(), signal: controller.signal }
        const hold = rig.holdWire('folder_read_many')
        const steps: ToolStep[] = []
        loop.onStep = (step) => { steps.push(step) }

        const pending = run('folder_write', { path: 'a.txt', text: 'new\n' }, loop)
        await vi.waitFor(() => expect(rig.sent.some((call) => call.cmd === 'folder_read_many')).toBe(true))
        controller.abort()
        hold.release()
        const result = await pending

        expect(h.asked).toHaveLength(0)
        expect(wireWrites()).toEqual([])
        expect(textOf(result)).toContain('Stopped before folder_write ran.')
        expect(steps.map((step) => step.outcome)).toEqual(['stopped'])
    })
})

describe('L13 files between 1 and 5 MiB', () => {
    test('a 3 MiB file is edited: the card says Undo available, the copy is kept and the bytes land', async () => {
        const head = 'line\n'.repeat(600_000)
        rig.fake.file('novel.txt', `${head}old end\n`)

        await run('folder_edit', { path: 'novel.txt', old_text: 'old end', new_text: 'new end' })

        expect(h.asked[0].view?.folder?.undo).toBe('available')
        expect(readIndexOf(rig.store).entries[0].preKey).not.toBeNull()
        const after = rig.fake.dump().files['novel.txt'].text
        expect(after === `${head}new end\n`).toBe(true)
    })
})

describe('W16 a delete with a copy', () => {
    test('(NR) a 3 MiB delete reads the pre-image with the 5 MiB limit, cards Undo available and the copy restores', async () => {
        const bytes = new Uint8Array(3 * 1024 * 1024).fill(0x62)
        rig.fake.file('mid.txt', bytes)

        await run('folder_delete', { path: 'mid.txt' })

        const read = rig.sent.find((call) => call.cmd === 'folder_read_many')
        expect((read?.fields.options as { perFile: number }).perFile).toBe(5 * 1024 * 1024)
        expect(h.asked[0].view?.folder?.undo).toBe('available')
        expect(rig.fake.dump().files['mid.txt']).toBeUndefined()
        const entry = readIndexOf(rig.store).entries[0]
        expect(entry.preKey).not.toBeNull()
    })

    test('(NR) a pre-image whose sha differs from the hash is refused with no reason, the preview-changed text and no dialog', async () => {
        rig.fake.file('a.txt', 'abc\n')
        const inner = rig.fw.reply
        rig.fw.reply = (cmd, args, options) => {
            if (cmd === 'folder_read_many') {
                rig.fake.file('a.txt', 'different\n')
            }
            return inner(cmd, args, options)
        }
        const steps: ToolStep[] = []

        const result = await run('folder_delete', { path: 'a.txt' }, loopFor(steps))

        expect(textOf(result)).toBe(FOLDER_PREVIEW_CHANGED_TEXT)
        expect(h.asked).toHaveLength(0)
        expect(steps.map((step) => [step.outcome, step.reason])).toEqual([['refused', undefined]])
        expect((await dialogAudit()).map((entry) => [entry.dec, entry.why])).toEqual([['refused', null]])
    })
})
describe('W22 a move that cannot land', () => {
    test.each([
        ['present', (fake: Rig['fake']) => fake.file('to.txt', 'there\n'), 'error'],
        ['not-exact', (fake: Rig['fake']) => fake.file('To.txt', 'there\n'), 'error'],
    ] as const)('(NR) a destination that is %s is refused before the dialog and nothing moves', async (_label, seed, outcome) => {
        rig.dispose()
        rig = createRig(h, { fake: { insensitive: true } })
        await rig.bind()
        rig.fake.file('from.txt', 'x\n')
        seed(rig.fake)
        const steps: ToolStep[] = []

        const result = await run('folder_move', { from: 'from.txt', to: 'to.txt' }, loopFor(steps))

        expect(h.asked).toHaveLength(0)
        expect(textOf(result)).toBe(FOLDER_DESTINATION_EXISTS_TEXT)
        expect(steps.map((step) => step.outcome)).toEqual([outcome])
        expect(rig.fw.callsOf('folder_move')).toEqual([])
        expect(rig.fake.dump().files['from.txt']).toBeDefined()
    })

    test('(NR) a destination that is a link is refused before the dialog and nothing moves', async () => {
        rig.fake.file('from.txt', 'x\n').link('to.txt', 'elsewhere')
        const steps: ToolStep[] = []

        await run('folder_move', { from: 'from.txt', to: 'to.txt' }, loopFor(steps))

        expect(h.asked).toHaveLength(0)
        expect(steps.map((step) => step.outcome)).toEqual(['refused'])
        expect(rig.fw.callsOf('folder_move')).toEqual([])
    })
})

describe('W25 a copy for Undo that cannot be saved', () => {
    test('(NR) the write is not sent, the model is told, the toast is queued once and the step is an error', async () => {
        rig.fake.file('a.txt', 'old\n')
        const write = rig.store.write.bind(rig.store)
        rig.store.write = async (key, bytes, condition) => {
            if (key.startsWith('consent/folder-undo/p-')) {
                throw new Error('disk full')
            }
            return await write(key, bytes, condition)
        }
        const steps: ToolStep[] = []

        const result = await run('folder_write', { path: 'a.txt', text: 'new\n' }, loopFor(steps))

        expect(textOf(result)).toBe(FOLDER_COPY_FAILED_TEXT)
        expect(wireWrites()).toEqual([])
        expect(h.notices).toHaveLength(1)
        expect(stepResultTag(result)?.outcome).toBe('error')
    })
})

describe('the gate keeps its order', () => {
    test('(CG) a floor path is refused before any folder command and before the dialog', async () => {
        const steps: ToolStep[] = []

        await run('folder_write', { path: '.env', text: 'x' }, loopFor(steps))

        expect(h.asked).toHaveLength(0)
        expect(steps.map((step) => step.reason)).toEqual(['floor'])
        expect(rig.fw.callsOf('folder_hash')).toEqual([])
    })

    test('(NR) a dialog answer of deny writes nothing', async () => {
        rig.fake.file('a.txt', 'old\n')
        h.answer = 'deny'

        const result = await run('folder_write', { path: 'a.txt', text: 'new\n' })

        expect(textOf(result)).toContain('Denied by the user')
        expect(wireWrites()).toEqual([])
    })

    test('(NR) an approved write lands the card bytes and journals one entry with the run and workspace', async () => {
        rig.fake.file('a.txt', 'old\n')
        const steps: ToolStep[] = []

        const result = await run('folder_write', { path: 'a.txt', text: 'new\n' }, loopFor(steps))

        expect(JSON.parse(textOf(result))).toEqual({ path: 'a.txt', size: 4, created: false })
        expect(rig.fake.dump().files['a.txt'].text).toBe('new\n')
        const entries = readIndexOf(rig.store).entries
        expect(entries).toHaveLength(1)
        expect(entries[0]).toMatchObject({ rel: 'a.txt', ws: 'ws1', op: 'replace', preHash: sha('old\n'), postHash: sha('new\n') })
        expect(createHash('sha256').update(wroteBytes()[0]).digest('hex')).toBe(entries[0].postHash)
    })
})

describe('G12 a path that keeps changing is closed for the reply (#1916)', () => {
    /** One call whose file is rewritten by someone else while the card is open: the write finds it changed. */
    async function changedAfterApproval(rel: string, loop: ToolLoopState, n: number): Promise<string> {
        h.onAsk = () => { rig.fake.file(rel, `other ${n}\n`) }
        return textOf(await run('folder_write', { path: rel, text: `mine ${n}\n` }, loop))
    }

    test('(NR) after the cap the path is refused with the distinct code, no read, no card, no step error', async () => {
        rig.fake.file('a.txt', 'old\n')
        const steps: ToolStep[] = []
        const loop = loopFor(steps)
        for (let n = 0; n < FOLDER_CHANGED_CAP; n++) {
            expect(await changedAfterApproval('a.txt', loop, n)).toBe('The file changed after the approval; nothing was written. Call the tool again.')
        }
        const asked = h.asked.length
        const reads = rig.sent.filter((call) => call.cmd === 'folder_read_many' || call.cmd === 'folder_hash').length

        h.onAsk = null
        const result = await run('folder_write', { path: 'a.txt', text: 'again\n' }, loop)

        expect(textOf(result)).toBe(FOLDER_PATH_CLOSED_TEXT)
        expect(JSON.parse(textOf(result)).code).toBe('path-closed')
        expect(h.asked).toHaveLength(asked)
        expect(rig.sent.filter((call) => call.cmd === 'folder_read_many' || call.cmd === 'folder_hash')).toHaveLength(reads)
        expect(steps.at(-1)?.outcome).toBe('refused')
        expect(steps.at(-1)?.reason).toBeUndefined()
    })

    test('(NR) the cap is per path and per reply: another path and a new reply are still offered', async () => {
        rig.fake.file('a.txt', 'old\n').file('b.txt', 'old\n')
        const loop = loopFor()
        for (let n = 0; n < FOLDER_CHANGED_CAP; n++) {
            await changedAfterApproval('a.txt', loop, n)
        }
        h.onAsk = null

        const other = await run('folder_write', { path: 'b.txt', text: 'x\n' }, loop)
        expect(JSON.parse(textOf(other))).toMatchObject({ path: 'b.txt' })

        const fresh = await run('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor())
        expect(JSON.parse(textOf(fresh))).toMatchObject({ path: 'a.txt' })
    })

    test('(NR) a preview that finds the file changed while it was read counts toward the same cap', async () => {
        rig.fake.file('a.txt', 'abc\n')
        const inner = rig.fw.reply
        let flips = 0
        rig.fw.reply = (cmd, args, options) => {
            if (cmd === 'folder_read_many') {
                rig.fake.file('a.txt', `different ${flips++}\n`)
            }
            return inner(cmd, args, options)
        }
        const loop = loopFor()
        for (let n = 0; n < FOLDER_CHANGED_CAP; n++) {
            expect(textOf(await run('folder_delete', { path: 'a.txt' }, loop))).toBe(FOLDER_PREVIEW_CHANGED_TEXT)
        }

        expect(textOf(await run('folder_delete', { path: 'a.txt' }, loop))).toBe(FOLDER_PATH_CLOSED_TEXT)
    })
})

describe('S3b a phone folder (a saf canon)', () => {
    const SAF = `saf:${'ab'.repeat(16)}`

    async function phoneRig(fake?: { insensitive?: boolean }): Promise<void> {
        rig.dispose()
        rig = createRig(h, { os: 'android', canon: SAF, fake })
        await rig.bind()
    }

    const cardOf = () => h.asked[0].view?.folder

    test('T-S3-P7 a create and a replace carry the in-place line, a move and a delete only the tier flag', async () => {
        await phoneRig()
        rig.fake.file('a.txt', 'old\n').file('m.txt', 'm\n').file('d.txt', 'd\n')

        await run('folder_write', { path: 'a.txt', text: 'new\n' })
        await run('folder_write', { path: 'n.txt', text: 'n\n' })
        await run('folder_move', { from: 'm.txt', to: 'm2.txt' })
        await run('folder_delete', { path: 'd.txt' })

        expect(h.asked.map((request) => [request.view?.folder?.action.kind, request.view?.folder?.inPlace, request.view?.folder?.inPlaceTier])).toEqual([
            ['replace', true, true], ['create', true, true], ['move', undefined, true], ['delete', undefined, true],
        ])
    })

    test('T-S3-P7 a desktop folder card has neither flag (compatibility guard, passes before and after)', async () => {
        rig.fake.file('a.txt', 'old\n')

        await run('folder_write', { path: 'a.txt', text: 'new\n' })

        expect(cardOf()).toBeDefined()
        expect(cardOf()).not.toHaveProperty('inPlace')
        expect(cardOf()).not.toHaveProperty('inPlaceTier')
    })

    test('T-S3-P8 a replace with the journal unreadable still shows a card: undo none, in place', async () => {
        await phoneRig()
        rig.store.files.set(FOLDER_UNDO_INDEX_KEY, enc('not an index'))
        rig.fake.file('a.txt', 'old\n')

        await run('folder_write', { path: 'a.txt', text: 'new\n' })

        expect(h.asked).toHaveLength(1)
        expect(cardOf()).toMatchObject({ undo: 'none', inPlace: true, inPlaceTier: true })
        expect(rig.fake.dump().files['a.txt'].text).toBe('new\n')
    })

    test('T-S3-P12 a case-only move is refused with its own text on a phone and with the destination text on a desktop', async () => {
        // The phone read path matches listing names exactly, so a case variant hashes not-found: no `insensitive` here.
        await phoneRig()
        rig.fake.file('a.txt', 'x\n')
        expect(textOf(await run('folder_move', { from: 'a.txt', to: 'A.txt' }))).toBe(FOLDER_CASE_ONLY_RENAME_TEXT)
        expect(h.asked).toHaveLength(0)
        rig.fake.file('b.txt', 'y\n')
        expect(textOf(await run('folder_move', { from: 'a.txt', to: 'b.txt' }))).toBe(FOLDER_DESTINATION_EXISTS_TEXT)
        expect(h.asked).toHaveLength(0)

        rig.dispose()
        rig = createRig(h, { fake: { insensitive: true } })
        await rig.bind()
        rig.fake.file('a.txt', 'x\n')
        expect(textOf(await run('folder_move', { from: 'a.txt', to: 'A.txt' }))).toBe(FOLDER_DESTINATION_EXISTS_TEXT)
    })

    test('T-S3-P8 (d) a phone write over an existing file above 5 MiB is refused as too large and shows no card (kills M116)', async () => {
        await phoneRig()
        rig.fake.file('big.txt', 'a'.repeat(5 * 1024 * 1024 + 1))

        const result = await run('folder_write', { path: 'big.txt', text: 'x\n' })

        expect(textOf(result)).toBe(FOLDER_TOO_LARGE_TEXT)
        expect(h.asked).toHaveLength(0)
        expect(wireWrites()).toEqual([])
    })

    test('T-S3-P11 a phone write is offered this reply with the tier sentence on its card, and a second write in that reply asks nothing', async () => {
        await phoneRig()
        rig.fake.file('a.txt', 'old\n').file('b.txt', 'old\n')
        h.answer = 'run'
        const loop = loopFor()

        await run('folder_write', { path: 'a.txt', text: 'new\n' }, loop)
        await run('folder_write', { path: 'b.txt', text: 'new\n' }, loop)

        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view).toMatchObject({ offerRun: true, runClass: 'folder-write', folder: { inPlace: true, inPlaceTier: true } })
        expect(rig.fake.dump().files['b.txt'].text).toBe('new\n')
    })

    test('T-S3-P3 an unverified write tells the model, queues the notice and keeps the step undo id', async () => {
        await phoneRig()
        rig.fake.file('a.txt', 'old\n')
        rig.unverifiedNext()

        const result = await run('folder_write', { path: 'a.txt', text: 'new\n' })

        expect(textOf(result)).toBe(FOLDER_UNVERIFIED_UNDO_TEXT)
        expect(h.notices).toEqual([language.utility.workspaces.folderWriteUnverified])
        expect(stepResultTag(result)).toMatchObject({ outcome: 'ran', undo: { ws: 'ws1' } })
    })
})
