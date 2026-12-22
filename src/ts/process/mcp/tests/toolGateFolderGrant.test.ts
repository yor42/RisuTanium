// @vitest-environment happy-dom
/**
 * The folder tools of a run that holds assistant folder grants, through the real gate and the real folder client: the alias
 * that names the folder, the rights judged before any native call, the approval binding, the barrier for a subject that
 * stopped holding, and the audit attribution. The stateful fake answers handle-addressed calls at the invoke wire in the native
 * order; the dialog is a spy.
 *
 * (NB) = new behaviour, absent on the pre-change base. (NR) = new rule. (CG) = compatibility guard, passes before and after. (NR control) = the positive control of a new rule, absent on the base.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { newToolLoop, stepResultTag, type ToolLoopGrantEntry, type ToolLoopState, type ToolStep } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { RPCToolCallContent } from '../mcplib'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
    onAsk: null as (() => void | Promise<void>) | null,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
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
import { folderRootKey, settleFolderJournalForTests } from '../folder/folderUndo'
import {
    FOLDER_NOT_ALLOWED_TEXT, FOLDER_PATH_CLOSED_TEXT, folderArgsJson, folderChangedKey, folderTargetOf, noteFolderChanged, recordFolderApproval,
    type FolderBinding,
    folderChangedContent,
} from '../folder/folderApproval'
import { sealFolderGrants } from '../folder/folderGrants'
import type { FolderRight } from '../folder/folderRights'
import { clearAssistantDeleting, markAssistantDeleting } from '../../utility/assistants/assistantModel'
import { NOT_APPROVED } from '../risuaccess/approvalBinding'
import { refusedToolContent } from '../../request/toolLoop'
import { FOLDER_UNDO_BLOB_MAX, FOLDER_UNDO_INDEX_KEY } from '../folder/folderUndoPlan'
import { createRig, readIndexOf, sha, type Rig } from '../folder/tests/folderUndoRig'
import { RejectWith } from '../folder/tests/folderWire'

const FOLDER = 'internal:folder'
const A = 'a'.repeat(32)
const B = 'b'.repeat(32)
const ROOT_KEY = 'k'.repeat(64)
const ALL: FolderRight[] = ['discover', 'read', 'create', 'modify', 'move', 'delete']
/** Takes the grant seal and returns an idempotent release; afterEach releases it so a failing row cannot leak the seal. */
function takeSeal(): () => void {
    const release = sealFolderGrants()
    const once = () => {
        if (openSeal === once) {
            openSeal = null
            release()
        }
    }
    openSeal = once
    return once
}
const enc = (text: string) => new TextEncoder().encode(text)

let rig: Rig
let steps: ToolStep[]
let openSeal: (() => void) | null = null

function seedDb(): void {
    DBState.db = {
        utilityAssistants: [{ v: 1, id: 'asst1', presetId: 'p1' }],
        utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }],
    } as unknown as Database
}

function entry(alias: string, handle: string, rights: readonly FolderRight[] = ALL, over: Partial<ToolLoopGrantEntry> = {}): ToolLoopGrantEntry {
    return { alias, grant: '1'.repeat(32), handle, rights, rootKey: ROOT_KEY, sub: { kind: 'assistant', id: 'asst1' }, duration: 'session', ...over }
}

function grantLoop(...entries: ToolLoopGrantEntry[]): ToolLoopState {
    const loop = newToolLoop(null)
    loop.grants = { run: 'run1', entries }
    loop.onStep = (step) => { steps.push(step) }
    return loop
}

/** The gate and then the client, on the very arguments object, as the dispatcher does. */
async function run(name: string, args: unknown, loop: ToolLoopState): Promise<RPCToolCallContent[]> {
    const refusal = await authorizeToolCall(name, args, { mcpURL: FOLDER, toolLoop: loop })
    if (refusal) {
        return refusal
    }
    return await new FolderClient().callTool(name, args, { toolLoop: loop })
}

const gate = (name: string, args: unknown, loop: ToolLoopState) => authorizeToolCall(name, args, { mcpURL: FOLDER, toolLoop: loop })
const client = (name: string, args: unknown, loop: ToolLoopState) => new FolderClient().callTool(name, args, { toolLoop: loop })
const textOf = (content: RPCToolCallContent[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('')
const folderCalls = () => rig.fw.calls
const wireWrites = () => rig.fw.callsOf('folder_write')

async function auditOf(tool: string): Promise<Record<string, unknown>[]> {
    await flushAudit()
    return ((await listAudit()) as unknown as Record<string, unknown>[]).filter((item) => item.tool === tool)
}

beforeEach(async () => {
    h.asked.length = 0
    h.answer = 'once'
    h.onAsk = null
    steps = []
    setPageStorageMode({ kind: 'store2' })
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    seedDb()
    rig = createRig(h)
    rig.fake.grant(A, { rights: ALL }).grant(B, { rights: ALL }).file('a.txt', 'x\n').file('sub/n.txt', 'hello needle\n')
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(async () => {
    openSeal?.()
    clearAssistantDeleting('asst1')
    await settleFolderJournalForTests()
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

describe('A1 the read tools address a grant by its handle', () => {
    test('(NB) list, read and search work through the alias, send the handle and never a root, and apply no workspace deny filter', async () => {
        const loop = grantLoop(entry('docs', A))

        const listed = JSON.parse(textOf(await run('folder_list', { folder: 'docs' }, loop))) as { entries: { name: string }[] }
        const read = JSON.parse(textOf(await run('folder_read', { folder: 'docs', path: 'a.txt' }, loop))) as { text: string }
        const found = JSON.parse(textOf(await run('folder_search', { folder: 'docs', query: 'needle' }, loop))) as { matches: { path: string }[] }

        expect(listed.entries.map((item) => item.name).sort()).toEqual(['a.txt', 'sub'])
        expect(read.text).toBe('x')
        expect(found.matches.map((match) => match.path)).toEqual(['sub/n.txt'])
        expect(folderCalls().length).toBeGreaterThan(0)
        for (const call of rig.sent) {
            expect(call.fields.handle, call.cmd).toBe(A)
            expect('root' in call.fields, call.cmd).toBe(false)
        }
    })

    test('(CG) a stray folder key on a workspace run is ignored and the call is addressed by the root', async () => {
        await rig.bind()
        rig.sent.length = 0
        rig.fw.calls.length = 0
        const loop = newToolLoop(null)
        loop.workspace = { id: 'ws1' }
        loop.folder = { workspaceId: 'ws1', canon: rig.canon }

        const listed = JSON.parse(textOf(await run('folder_list', { folder: 'zzz', dir: 'sub' }, loop))) as { entries: unknown[] }

        expect(Array.isArray(listed.entries)).toBe(true)
        for (const call of rig.sent) {
            expect(call.fields.root, call.cmd).toBe(rig.canon)
            expect('handle' in call.fields, call.cmd).toBe(false)
        }
    })
})

describe('A2 the rights are judged before any native call', () => {
    const ROWS: [string, Record<string, unknown>, FolderRight[], FolderRight[]][] = [
        ['folder_list', {}, ['read'], ['discover']],
        ['folder_read', { path: 'a.txt' }, ['discover'], ['read']],
        ['folder_search', { query: 'x' }, ['discover'], ['discover', 'read']],
        ['folder_write', { path: 'a.txt', text: 'n' }, ['read'], ['read', 'modify']],
        ['folder_edit', { path: 'a.txt', old_text: 'x', new_text: 'y' }, ['read', 'create'], ['read', 'modify']],
        ['folder_move', { from: 'a.txt', to: 'b.txt' }, ['move'], ['read', 'move']],
        ['folder_delete', { path: 'a.txt' }, ['read', 'move'], ['read', 'delete']],
    ]

    test.each(ROWS)('(NR) %s without its right is refused at the gate with no native call; with it the gate lets it through', async (name, extra, lacking, ok) => {
        const refused = await gate(name, { folder: 'docs', ...extra }, grantLoop(entry('docs', A, lacking)))

        expect(refused && textOf(refused)).toBe(FOLDER_NOT_ALLOWED_TEXT)
        expect(folderCalls()).toEqual([])
        expect(steps[0]).toMatchObject({ outcome: 'refused', reason: 'floor' })

        const allowed = await gate(name, { folder: 'docs', ...extra }, grantLoop(entry('docs', A, ok)))
        expect(allowed).toBeNull()
    })

    test.each(ROWS)('(NR) %s without its right is refused at the client alone with no native call', async (name, extra, lacking, ok) => {
        const refused = await client(name, { folder: 'docs', ...extra }, grantLoop(entry('docs', A, lacking)))

        expect(textOf(refused)).toBe(FOLDER_NOT_ALLOWED_TEXT)
        expect(folderCalls()).toEqual([])

        const control = await client(name, { folder: 'docs', ...extra }, grantLoop(entry('docs', A, ok)))
        expect(textOf(control)).not.toBe(FOLDER_NOT_ALLOWED_TEXT)
    })
})

describe('A3 create and modify are judged after the probe and before the read and the card', () => {
    test('(NR) a create-only grant over an existing file is refused after one hash, with no read and no card', async () => {
        const refused = await gate('folder_write', { folder: 'docs', path: 'a.txt', text: 'n' }, grantLoop(entry('docs', A, ['read', 'create'])))

        expect(refused && textOf(refused)).toBe(FOLDER_NOT_ALLOWED_TEXT)
        expect(rig.fw.callsOf('folder_hash')).toHaveLength(1)
        expect(rig.fw.callsOf('folder_read_many')).toHaveLength(0)
        expect(h.asked).toHaveLength(0)

        const control = await gate('folder_write', { folder: 'docs', path: 'fresh.txt', text: 'n' }, grantLoop(entry('docs', A, ['read', 'create'])))
        expect(control).toBeNull()
        expect(h.asked).toHaveLength(1)
    })

    test('(NR) a modify-only grant over a missing file is refused after one hash, with no card', async () => {
        const refused = await gate('folder_write', { folder: 'docs', path: 'fresh.txt', text: 'n' }, grantLoop(entry('docs', A, ['read', 'modify'])))

        expect(refused && textOf(refused)).toBe(FOLDER_NOT_ALLOWED_TEXT)
        expect(rig.fw.callsOf('folder_hash')).toHaveLength(1)
        expect(rig.fw.callsOf('folder_read_many')).toHaveLength(0)
        expect(h.asked).toHaveLength(0)

        const control = await gate('folder_write', { folder: 'docs', path: 'a.txt', text: 'n' }, grantLoop(entry('docs', A, ['read', 'modify'])))
        expect(control).toBeNull()
        expect(h.asked).toHaveLength(1)
    })
})

describe('A4 the alias names exactly one granted folder', () => {
    const refusedNoFolder = async (args: unknown, loop: ToolLoopState, label: string) => {
        const before = folderCalls().length
        const refused = await gate('folder_read', args, loop)
        expect(refused && textOf(refused), label).toBe(textOf(refusedToolContent('folder_read')))
        expect(folderCalls().length, label).toBe(before)
        expect(steps.at(-1), label).toMatchObject({ outcome: 'refused', reason: 'no-folder' })
    }

    test('(NR) an unknown, case-variant, missing or duplicate alias and a mixed-subject run are refused with no native call', async () => {
        const one = grantLoop(entry('docs', A))

        await refusedNoFolder({ path: 'a.txt', folder: 'nope' }, one, 'unknown')
        await refusedNoFolder({ path: 'a.txt', folder: 'DOCS' }, one, 'case')
        await refusedNoFolder({ path: 'a.txt' }, one, 'missing')
        await refusedNoFolder({ path: 'a.txt', folder: 'docs' }, grantLoop(entry('docs', A), entry('docs', B)), 'duplicate')
        await refusedNoFolder({ path: 'a.txt', folder: 'docs' }, grantLoop(entry('docs', A), entry('o', B, ALL, { sub: { kind: 'assistant', id: 'asst2' } })), 'mixed')

        expect(textOf(await run('folder_read', { path: 'a.txt', folder: 'docs' }, one))).toContain('x')
    })

    test('(NR) a run that holds both a workspace folder and grants refuses every folder call', async () => {
        await rig.bind()
        rig.fw.calls.length = 0
        const loop = grantLoop(entry('docs', A))
        loop.workspace = { id: 'ws1' }
        loop.folder = { workspaceId: 'ws1', canon: rig.canon }

        await refusedNoFolder({ path: 'a.txt', folder: 'docs' }, loop, 'both')
        expect(textOf(await client('folder_read', { path: 'a.txt', folder: 'docs' }, loop))).toBe(textOf(refusedToolContent('folder_read')))
        expect(folderCalls()).toEqual([])
    })
})

describe('A5 an expired or spent grant is refused with no card', () => {
    test('(NR) a handle that ended natively is refused at the root check, for a read and for a write', async () => {
        const loop = grantLoop(entry('docs', A))
        expect(await gate('folder_read', { folder: 'docs', path: 'a.txt' }, loop)).toBeNull()

        rig.fake.expire(A)
        const read = await gate('folder_read', { folder: 'docs', path: 'a.txt' }, loop)
        const write = await gate('folder_write', { folder: 'docs', path: 'a.txt', text: 'n' }, loop)

        expect(read && textOf(read)).toBe(textOf(folderChangedContent('folder_read')))
        expect(write && textOf(write)).toBe(textOf(folderChangedContent('folder_write')))
        expect(steps.at(-1)).toMatchObject({ outcome: 'refused', reason: 'folder-changed' })
        expect(rig.fw.callsOf('folder_hash')).toHaveLength(0)
        expect(h.asked).toHaveLength(0)
    })

    test('(NR) a handle the native side does not know is refused at the root check, with no preview and no card', async () => {
        const loop = grantLoop(entry('docs', 'c'.repeat(32)))

        const read = await gate('folder_read', { folder: 'docs', path: 'a.txt' }, loop)
        const write = await gate('folder_write', { folder: 'docs', path: 'a.txt', text: 'n' }, loop)

        expect(read && textOf(read)).toBe(textOf(folderChangedContent('folder_read')))
        expect(write && textOf(write)).toBe(textOf(folderChangedContent('folder_write')))
        expect(steps.at(-1)).toMatchObject({ outcome: 'refused', reason: 'folder-changed' })
        expect(rig.fw.callsOf('folder_hash')).toHaveLength(0)
        expect(h.asked).toHaveLength(0)
    })

    test('(NR) a Once grant writes once; the next write is refused with no card', async () => {
        rig.fake.grant(A, { rights: ALL, once: true })
        const loop = grantLoop(entry('docs', A, ALL, { duration: 'once' }))

        const first = await run('folder_write', { folder: 'docs', path: 'a.txt', text: 'first\n' }, loop)
        const second = await run('folder_write', { folder: 'docs', path: 'a.txt', text: 'second\n' }, loop)

        expect(textOf(first)).toContain('a.txt')
        expect(rig.fake.dump().files['a.txt'].text).toBe('first\n')
        expect(textOf(second)).toBe(textOf(folderChangedContent('folder_write')))
        expect(h.asked).toHaveLength(1)
        expect(wireWrites()).toHaveLength(1)
    })
})

describe('A-T9 changed folder access is told as such', () => {
    test('(NR) grant_expired_and_bad_handle_are_grant_ended: the root check refuses both with the folder-changed text and reason, and the loop never counts it as an error', async () => {
        const expired = grantLoop(entry('docs', A))
        rig.fake.expire(A)
        const first = await gate('folder_read', { folder: 'docs', path: 'a.txt' }, expired)
        const unknown = await gate('folder_read', { folder: 'docs', path: 'a.txt' }, grantLoop(entry('docs', 'd'.repeat(32))))

        expect(first && textOf(first)).toBe(textOf(folderChangedContent('folder_read')))
        expect(unknown && textOf(unknown)).toBe(textOf(folderChangedContent('folder_read')))
        expect(steps.map((step) => [step.outcome, step.reason])).toEqual([['refused', 'folder-changed'], ['refused', 'folder-changed']])
        expect(h.asked).toHaveLength(0)
    })

    test('(NR) not_consented_stays_no_folder: a handle whose consent the device no longer holds keeps the no-folder refusal', async () => {
        const inner = rig.fw.reply
        rig.fw.reply = (cmd, args, wireOptions) => cmd === 'folder_check_root' ? new RejectWith('not-consented') : inner(cmd, args, wireOptions)

        const refused = await gate('folder_read', { folder: 'docs', path: 'a.txt' }, grantLoop(entry('docs', A)))

        expect(refused && textOf(refused)).toBe(textOf(refusedToolContent('folder_read')))
        expect(steps.at(-1)).toMatchObject({ outcome: 'refused', reason: 'no-folder' })
    })

    test('(NR) folder_changed_refusal_is_refused_not_error: the audit records the refusal with the folder-changed reason', async () => {
        rig.fake.expire(A)
        await gate('folder_read', { folder: 'docs', path: 'a.txt' }, grantLoop(entry('docs', A)))

        const logged = await auditOf('folder_read')
        expect(logged.map((item) => [item.dec, item.why])).toEqual([['refused', 'folder-changed']])
    })
})

describe('A6 an approval serves one call on one target', () => {
    const ARGS = () => ({ folder: 'docs', path: 'a.txt', text: 'n' })

    function forged(args: unknown, over: Partial<FolderBinding> = {}): FolderBinding {
        return {
            tool: 'folder_write', op: 'replace', rels: ['a.txt'], rootKey: ROOT_KEY, alias: 'docs', handle: A, argsJson: folderArgsJson(args) as string,
            preHash: sha('x\n'), preImage: enc('x\n'), preSize: 2, afterBytes: enc('n'), undo: 'off', inPlaceRoot: false, replacements: null, ...over,
        }
    }

    test('(NR control) a binding built like the preview builds it writes', async () => {
        const args = ARGS()
        recordFolderApproval(args, forged(args))

        expect(textOf(await client('folder_write', args, grantLoop(entry('docs', A))))).toContain('a.txt')
        expect(wireWrites()).toHaveLength(1)
    })

    test('(NR) the grants swapped after the approval (same alias, new handle) are not written', async () => {
        const args = ARGS()
        const loop = grantLoop(entry('docs', A))
        expect(await gate('folder_write', args, loop)).toBeNull()
        loop.grants = { run: 'run1', entries: [entry('docs', B)] }

        expect(textOf(await client('folder_write', args, loop))).toBe(NOT_APPROVED)
        expect(wireWrites()).toHaveLength(0)
    })

    test('(NR) an approval used under another alias is not written', async () => {
        const args: Record<string, unknown> = ARGS()
        const loop = grantLoop(entry('docs', A), entry('other', B))
        expect(await gate('folder_write', args, loop)).toBeNull()
        args.folder = 'other'

        expect(textOf(await client('folder_write', args, loop))).toBe(NOT_APPROVED)
        expect(wireWrites()).toHaveLength(0)
    })

    test('(NR) a workspace binding on a grant target is not written', async () => {
        const args = ARGS()
        recordFolderApproval(args, forged(args, { alias: null, handle: null }))

        expect(textOf(await client('folder_write', args, grantLoop(entry('docs', A))))).toBe(NOT_APPROVED)
        expect(wireWrites()).toHaveLength(0)
    })

    test('(NR) a grant binding on a workspace target is not written', async () => {
        await rig.bind()
        const args = { path: 'a.txt', text: 'n' }
        const loop = newToolLoop(null)
        loop.workspace = { id: 'ws1' }
        loop.folder = { workspaceId: 'ws1', canon: rig.canon }
        recordFolderApproval(args, forged(args, { rootKey: await folderRootKey(rig.canon) }))

        expect(textOf(await client('folder_write', args, loop))).toBe(NOT_APPROVED)
        expect(wireWrites()).toHaveLength(0)
    })

    test('(NR) a Once grant with a binding that asks for a journaled write is not written', async () => {
        const args = ARGS()
        recordFolderApproval(args, forged(args, { undo: 'keep' }))

        expect(textOf(await client('folder_write', args, grantLoop(entry('docs', A, ALL, { duration: 'once' }))))).toBe(NOT_APPROVED)
        expect(wireWrites()).toHaveLength(0)
        expect(rig.store.log).toEqual([])
    })

    test('(NR) a Session grant with a binding that asks for a journaled write is written and journaled', async () => {
        const args = ARGS()
        recordFolderApproval(args, forged(args, { undo: 'keep' }))

        expect(textOf(await client('folder_write', args, grantLoop(entry('docs', A))))).toContain('a.txt')
        expect(wireWrites()).toHaveLength(1)
        const index = readIndexOf(rig.store)
        expect(index.v).toBe(2)
        expect(index.entries.map((item) => [item.state, item.ws, item.owner?.sub.id, item.rel])).toEqual([['done', null, 'asst1', 'a.txt']])
    })
})

describe('A7 a Once grant change is never journaled; a Session or Remembered one is', () => {
    test('(NB) a Once write runs once with the handle, a card that says no undo, no index write and no undo tag', async () => {
        rig.fake.grant(A, { rights: ALL, once: true })
        const loop = grantLoop(entry('docs', A, ALL, { duration: 'once' }))
        const args = { folder: 'docs', path: 'a.txt', text: 'n\n' }

        const result = await run('folder_write', args, loop)

        expect(textOf(result)).toContain('a.txt')
        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.folder?.undo).toBe('none')
        expect(rig.sent.filter((call) => call.cmd === 'folder_write')).toHaveLength(1)
        expect(rig.sent.find((call) => call.cmd === 'folder_write')?.fields.handle).toBe(A)
        expect(rig.store.log.filter((line) => line.startsWith('write '))).toEqual([])
        expect(stepResultTag(result)).toEqual({ outcome: 'ran' })
        for (const call of rig.sent) {
            expect('root' in call.fields, call.cmd).toBe(false)
            expect(['folder_check_root', 'folder_hash', 'folder_read_many', 'folder_write'], call.cmd).toContain(call.cmd)
        }
    })

    test.each(['session', 'remembered'] as const)('(NR) a %s grant write is journaled: a card that offers undo, one done v2 entry owned by the subject, a copy of the old file, and a grant undo tag naming the subject, the folder and the alias', async (duration) => {
        const result = await run('folder_write', { folder: 'docs', path: 'a.txt', text: 'n\n' }, grantLoop(entry('docs', A, ALL, { duration })))

        expect(textOf(result)).toContain('a.txt')
        expect(h.asked[0].view?.folder?.undo).toBe('available')
        const index = readIndexOf(rig.store)
        expect(index.v).toBe(2)
        expect(index.entries).toHaveLength(1)
        const [written] = index.entries
        expect(written).toMatchObject({ state: 'done', ws: null, owner: { kind: 'grant', sub: { kind: 'assistant', id: 'asst1' } }, rootKey: ROOT_KEY, op: 'replace', rel: 'a.txt', preHash: sha('x\n') })
        expect(written.preKey).not.toBeNull()
        expect(new TextDecoder().decode(rig.store.files.get(written.preKey as string))).toBe('x\n')
        expect(stepResultTag(result)).toEqual({
            outcome: 'ran',
            undo: { kind: 'grant', id: written.id, sub: { kind: 'assistant', id: 'asst1' }, rootKey: ROOT_KEY, run: written.run, alias: 'docs' },
        })
    })

    test('(NR) a Session grant write over the copy limit keeps an entry with no copy; a disabled journal keeps none', async () => {
        const big = 'z'.repeat(FOLDER_UNDO_BLOB_MAX + 1)
        rig.fake.file('big.txt', big)
        await run('folder_delete', { folder: 'docs', path: 'big.txt' }, grantLoop(entry('docs', A)))
        expect(readIndexOf(rig.store).entries.map((item) => [item.rel, item.preKey])).toEqual([['big.txt', null]])

        rig.store.files.set(FOLDER_UNDO_INDEX_KEY, enc('{"v":9,"entries":[]}'))
        const result = await run('folder_write', { folder: 'docs', path: 'a.txt', text: 'n\n' }, grantLoop(entry('docs', A)))
        expect(textOf(result)).toContain('a.txt')
        expect(h.asked[h.asked.length - 1].view?.folder?.undo).toBe('none')
        expect(new TextDecoder().decode(rig.store.files.get(FOLDER_UNDO_INDEX_KEY))).toBe('{"v":9,"entries":[]}')
    })
})

describe('A8 an assistant being deleted acts no more', () => {
    test('(NR) a grant call is refused at the gate and at the client with no native call; the control runs before the mark', async () => {
        const loop = grantLoop(entry('docs', A))
        const args = { folder: 'docs', path: 'a.txt' }
        expect(textOf(await run('folder_read', args, loop))).toContain('x')

        folderCalls().length = 0
        markAssistantDeleting('asst1')
        const refused = await gate('folder_read', args, loop)
        const direct = await client('folder_read', args, loop)

        expect(refused && textOf(refused)).toBe(textOf(refusedToolContent('folder_read')))
        expect(textOf(direct)).toBe(textOf(refusedToolContent('folder_read')))
        expect(folderCalls()).toEqual([])
        expect(steps.at(-1)).toMatchObject({ outcome: 'refused', reason: 'no-folder' })
    })

    test('(NR) a subject deleted while the preview reads gets no card and no binding', async () => {
        const args = { folder: 'docs', path: 'a.txt', text: 'n\n' }
        const loop = grantLoop(entry('docs', A))
        const held = parkOnce('folder_read_many')
        const pending = run('folder_write', args, loop)
        await vi.waitFor(() => { expect(held.parked()).toBe(true) })
        markAssistantDeleting('asst1')
        held.release()

        const result = await pending

        expect(textOf(result)).toBe(textOf(folderChangedContent('folder_write')))
        expect(h.asked).toHaveLength(0)
        clearAssistantDeleting('asst1')
        expect(textOf(await client('folder_write', args, loop))).toBe(NOT_APPROVED)
        expect(wireWrites()).toHaveLength(0)
    })

    test('(NR control) nothing changes while the preview reads, so the card is asked once', async () => {
        const args = { folder: 'docs', path: 'a.txt', text: 'n\n' }
        const loop = grantLoop(entry('docs', A))
        const held = parkOnce('folder_read_many')
        const pending = run('folder_write', args, loop)
        await vi.waitFor(() => { expect(held.parked()).toBe(true) })
        held.release()

        await pending

        expect(h.asked).toHaveLength(1)
        expect(wireWrites()).toHaveLength(1)
    })

    test('(NR) a subject deleted while an approved write waits on its hash is not written', async () => {
        const args = { folder: 'docs', path: 'a.txt', text: 'n\n' }
        const loop = grantLoop(entry('docs', A))
        const held = parkAfterAnswer('folder_hash')
        const pending = run('folder_write', args, loop)
        await vi.waitFor(() => { expect(held.parked()).toBe(true) })
        markAssistantDeleting('asst1')
        held.release()

        const result = await pending

        expect(wireWrites()).toHaveLength(0)
        expect(textOf(result)).toBe(textOf(folderChangedContent('folder_write')))
        expect(stepResultTag(result)).toMatchObject({ outcome: 'refused', reason: 'folder-changed' })
    })

    test('(NR control) nothing changes while the write waits on its hash, so one write with the handle follows', async () => {
        const args = { folder: 'docs', path: 'a.txt', text: 'n\n' }
        const held = parkAfterAnswer('folder_hash')
        const pending = run('folder_write', args, grantLoop(entry('docs', A)))
        await vi.waitFor(() => { expect(held.parked()).toBe(true) })
        held.release()
        await pending

        expect(wireWrites()).toHaveLength(1)
        expect(rig.sent.find((call) => call.cmd === 'folder_write')?.fields.handle).toBe(A)
    })
})

describe('A12 the seal of a restore or an import clear stops grant calls', () => {
    test('(NR) while sealed a grant call is refused at the gate and at the client; after release it runs', async () => {
        const loop = grantLoop(entry('docs', A))
        const task = grantLoop(entry('docs', A, ALL, { sub: { kind: 'utility-task', id: 't1' } }))
        const args = { folder: 'docs', path: 'a.txt' }
        const release = takeSeal()

        for (const state of [loop, task]) {
            const refused = await gate('folder_read', args, state)
            const direct = await client('folder_read', args, state)
            expect(refused && textOf(refused)).toBe(textOf(refusedToolContent('folder_read')))
            expect(textOf(direct)).toBe(textOf(refusedToolContent('folder_read')))
        }
        expect(folderCalls()).toEqual([])

        release()
        expect(textOf(await run('folder_read', args, loop))).toContain('x')
        expect(textOf(await run('folder_read', args, task))).toContain('x')
    })

    test('(NR) a seal taken while the preview reads gets no card and no binding', async () => {
        const args = { folder: 'docs', path: 'a.txt', text: 'n\n' }
        const loop = grantLoop(entry('docs', A))
        const held = parkOnce('folder_read_many')
        const pending = run('folder_write', args, loop)
        await vi.waitFor(() => { expect(held.parked()).toBe(true) })
        const release = takeSeal()
        held.release()

        const result = await pending

        expect(textOf(result)).toBe(textOf(folderChangedContent('folder_write')))
        expect(h.asked).toHaveLength(0)
        release()
        expect(textOf(await client('folder_write', args, loop))).toBe(NOT_APPROVED)
        expect(wireWrites()).toHaveLength(0)
    })

    test('(NR) a seal taken while an approved write waits on its hash is not written', async () => {
        const args = { folder: 'docs', path: 'a.txt', text: 'n\n' }
        const held = parkAfterAnswer('folder_hash')
        const pending = run('folder_write', args, grantLoop(entry('docs', A)))
        await vi.waitFor(() => { expect(held.parked()).toBe(true) })
        const release = takeSeal()
        held.release()

        const result = await pending
        release()

        expect(wireWrites()).toHaveLength(0)
        expect(textOf(result)).toBe(textOf(folderChangedContent('folder_write')))
    })
})

describe('A9 every decision of a grant run is a grant entry', () => {
    test('(NB) a resolved decision carries the subject, grant, rights and duration, ws null, and no alias, handle or canon', async () => {
        const loop = grantLoop(entry('ALIASCANARY', A, ['read', 'modify'], { duration: 'once' }))
        rig.fake.grant(A, { rights: ['read', 'modify'] })

        await run('folder_write', { folder: 'ALIASCANARY', path: 'a.txt', text: 'n\n' }, loop)
        await gate('folder_delete', { folder: 'ALIASCANARY', path: 'a.txt' }, loop)

        const entries = [...await auditOf('folder_write'), ...await auditOf('folder_delete')]
        expect(entries).toHaveLength(2)
        for (const item of entries) {
            expect(item).toMatchObject({ sub: 'a:asst1', gr: '1'.repeat(32), rt: 'read,modify', dur: 'once', ws: null })
            const text = JSON.stringify(item)
            for (const secret of ['ALIASCANARY', A, rig.canon]) {
                expect(text).not.toContain(secret)
            }
        }
    })

    test('(NB) an unresolved alias and a mixed-subject run are grant entries too; a run with no grants is not', async () => {
        await gate('folder_read', { folder: 'nope', path: 'a.txt' }, grantLoop(entry('docs', A)))
        await gate('folder_list', { folder: 'docs' }, grantLoop(entry('docs', A), entry('o', B, ALL, { sub: { kind: 'assistant', id: 'asst2' } })))
        await gate('folder_delete', { path: 'a.txt' }, newToolLoop(null))

        const [unknown] = await auditOf('folder_read')
        const [mixed] = await auditOf('folder_list')
        const [plain] = await auditOf('folder_delete')

        expect(unknown).toMatchObject({ sub: 'a:asst1', gr: null, rt: null, dur: null, ws: null })
        expect(mixed).toMatchObject({ sub: 'invalid', gr: null, rt: null, dur: null, ws: null })
        expect('sub' in plain).toBe(false)
    })
})

describe('A10 the changed-file ledger is per grant', () => {
    test('(NR) a path closed under one alias stays previewable under another', async () => {
        const loop = grantLoop(entry('docs', A), entry('other', B))
        const target = folderTargetOf(loop, { folder: 'docs' })
        if (target === null) {
            throw new Error('the alias did not resolve')
        }
        for (let count = 0; count < 3; count++) {
            noteFolderChanged(loop, folderChangedKey(target, 'a.txt'))
        }

        const closed = await gate('folder_write', { folder: 'docs', path: 'a.txt', text: 'n' }, loop)
        const open = await gate('folder_write', { folder: 'other', path: 'a.txt', text: 'n' }, loop)

        expect(closed && textOf(closed)).toBe(FOLDER_PATH_CLOSED_TEXT)
        expect(open).toBeNull()
        expect(h.asked).toHaveLength(1)
    })
})

describe('MC-13500 the card summary names the folder first', () => {
    test('(NR) a clipped summary still starts the arguments with the alias', async () => {
        const args = { path: 'a.txt', text: 'y'.repeat(2048), folder: 'docs' }

        await gate('folder_write', args, grantLoop(entry('docs', A)))

        expect(h.asked[0].summary).toContain('folder_write({"folder":"docs"')
    })
})

// ---- parked replies ----

/** Holds the first native answer of `cmd` until `release()`; the wire has recorded the call by then. */
function parkOnce(cmd: string): { release(): void, parked(): boolean } {
    return park(cmd, () => true)
}

/** Holds the first native answer of `cmd` after the dialog answered, so it parks the write path's own call. */
function parkAfterAnswer(cmd: string): { release(): void, parked(): boolean } {
    let answered = false
    h.onAsk = () => { answered = true }
    return park(cmd, () => answered)
}

function park(cmd: string, armed: () => boolean): { release(): void, parked(): boolean } {
    let open = () => { }
    const gateOpen = new Promise<void>((resolve) => { open = resolve })
    let parked = false
    let done = false
    const inner = rig.fw.reply
    rig.fw.reply = async (name, args, options) => {
        if (name === cmd && !done && armed()) {
            done = true
            parked = true
            await gateOpen
        }
        return inner(name, args, options)
    }
    return { release: open, parked: () => parked }
}
