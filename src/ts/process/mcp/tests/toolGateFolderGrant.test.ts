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
import { clearToolGrantsForRestore, resetToolGrantsForTests } from '../toolGrants'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { appendAudit, clearGrantAudit, flushAudit, listAudit, resetToolAuditForTests, TOOL_AUDIT_KEY } from '../toolAudit'
import { endAllowance, hasAllowance } from '../toolAllowance.svelte'
import { escapeBidiControls } from '../bidiEscape'
import { folderGrantScope, folderTierAllowanceKey } from '../folder/folderTier'
import { FOLDER_DELETE_SWITCH_KEY, folderDeleteAllowanceKey, resetFolderDeleteSwitchForTests, setFolderDeleteSwitch } from '../folder/folderDeleteSwitch'
import type { FolderGrantView } from '../folder/folderGrants'
import { language } from 'src/lang'
import { FolderClient } from '../folderclient'
import { folderRootKey, settleFolderJournalForTests } from '../folder/folderUndo'
import {
    FOLDER_NOT_ALLOWED_TEXT, FOLDER_PATH_CLOSED_TEXT, folderArgsJson, folderChangedKey, folderTargetOf, noteFolderChanged, recordFolderApproval,
    type FolderBinding,
    folderChangedContent,
} from '../folder/folderApproval'
import { sealFolderGrants } from '../folder/folderGrants'
import type { ToolStepVia } from '../../request/toolLoop'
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
    h.notices.length = 0
    steps = []
    setPageStorageMode({ kind: 'store2' })
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetFolderDeleteSwitchForTests()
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
        expect(stepResultTag(result)).toEqual({ outcome: 'ran', folder: 'docs' })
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
            folder: 'docs',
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

// ---- stage D: the file-changes and delete tiers of a grant (#2675) ----

const GA = 'a1'.repeat(16)
const GB = 'b2'.repeat(16)
const EPOCH = '0123456789abcdef0123456789abcdef'
const EPOCH_2 = 'fedcba9876543210fedcba9876543210'
const LIMIT_KEY = 'consent/folder-change-limit.json'
const TOOL_GRANTS_KEY = 'consent/workspace-tool-grants.json'

/** What the native grant commands of the tier answer: the list as the native `ListReply`, the always set as the native `KeptReply`. */
type NativeGrants = { views: FolderGrantView[], store: string, reply: unknown, onList: (() => void) | null, setReply: unknown }
let native: NativeGrants

/** A grant view built as the native list builds it. */
function nativeView(grant: string, over: Partial<FolderGrantView> = {}): FolderGrantView {
    return {
        id: grant, subject: { kind: 'assistant', id: 'asst1' }, label: 'docs', canon: rig.canon, rights: [...ALL], duration: 'session', state: 'ok', at: 1,
        name: null, auto: null, always: { changes: false, delete: null }, ...over,
    }
}

function stubNativeGrants(): void {
    native = { views: [], store: 'loaded', reply: null, onList: null, setReply: { kept: true } }
    const inner = rig.fw.reply
    rig.fw.reply = (cmd, args, options) => {
        if (cmd === 'folder_grants_list') {
            const hook = native.onList
            native.onList = null
            hook?.()
            return native.reply ?? { grants: native.views, store: native.store }
        }
        if (cmd === 'folder_grant_always_set') {
            return native.setReply
        }
        return inner(cmd, args, options)
    }
}

function grantEntry(alias: string, handle: string, grant: string, over: Partial<ToolLoopGrantEntry> = {}): ToolLoopGrantEntry {
    return entry(alias, handle, ALL, { grant, ...over })
}

function setLimit(limit: number): void {
    rig.store.files.set(LIMIT_KEY, enc(JSON.stringify({ v: 1, limit })))
}

/** The switch file as the settings writer leaves it: on under `epoch`, or off. */
function setSwitch(epoch: string | null): void {
    rig.store.files.set(FOLDER_DELETE_SWITCH_KEY, enc(epoch === null ? '{"v":1,"on":false}' : JSON.stringify({ v: 1, on: true, epoch })))
}

/** Runs `hook` once, when the byte store is next asked to read `key`. */
function onceOnRead(key: string, hook: () => void): void {
    const read = rig.store.read.bind(rig.store)
    let armed = true
    rig.store.read = async (asked) => {
        if (armed && asked === key) {
            armed = false
            hook()
        }
        return await read(asked)
    }
}

/** Runs `hook` once, when the byte store is next asked to write `key`. */
function onceOnWrite(key: string, hook: () => void): void {
    const write = rig.store.write.bind(rig.store)
    let armed = true
    rig.store.write = async (asked, bytes, condition) => {
        if (armed && asked === key) {
            armed = false
            hook()
        }
        return await write(asked, bytes, condition)
    }
}

/** The gate alone, with how it covered the call. */
async function gateVia(name: string, args: unknown, loop: ToolLoopState): Promise<{ content: RPCToolCallContent[] | null, via: ToolStepVia | null }> {
    let via: ToolStepVia | null = null
    const content = await authorizeToolCall(name, args, { mcpURL: FOLDER, toolLoop: loop, onVia: (v) => { via = v } })
    return { content, via }
}

const seed = (...rels: string[]) => {
    for (const rel of rels) {
        rig.fake.file(rel, `${rel}\n`)
    }
}
const changeArgs = (alias: string, rel: string) => ({ folder: alias, path: rel, text: `new ${rel}\n` })
const deleteArgs = (alias: string, rel: string) => ({ folder: alias, path: rel })
const covers = (dec: string) => async (tool: string) => (await auditOf(tool)).filter((item) => item.dec === dec)
const coveredEntries = covers('covered')
const expiredEntries = covers('expired')
const changedText = (tool: string) => textOf(folderChangedContent(tool))

async function everyEntry(): Promise<Record<string, unknown>[]> {
    await flushAudit()
    return (await listAudit()) as unknown as Record<string, unknown>[]
}

describe('D the tiers of an assistant folder grant', () => {
    beforeEach(() => {
        stubNativeGrants()
        h.answer = 'deny'
    })

    test('(NR) D-T1a grant_this_reply_covers_only_that_grant: a "this reply" answer covers the next change in that folder and not in another grant', async () => {
        seed('n1.txt', 'n2.txt', 'n3.txt')
        const loop = grantLoop(grantEntry('docs', A, GA), grantEntry('other', B, GB))
        native.views = [nativeView(GA), nativeView(GB, { label: 'other' })]
        h.answer = 'run'

        await run('folder_write', changeArgs('docs', 'n1.txt'), loop)
        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.offerRun).toBe(true)
        h.answer = 'deny'

        expect(await gateVia('folder_write', changeArgs('docs', 'n2.txt'), loop)).toEqual({ content: null, via: 'run' })
        expect(h.asked).toHaveLength(1)
        const other = await gateVia('folder_write', changeArgs('other', 'n3.txt'), loop)
        expect(other.via).toBeNull()
        expect(h.asked).toHaveLength(2)
        expect(hasAllowance(loop, folderTierAllowanceKey(folderGrantScope(GA)))).toBe(true)
        expect(hasAllowance(loop, folderTierAllowanceKey(folderGrantScope(GB)))).toBe(false)
    })

    test('(NR) D-T1b ceiling_sees_grant_scope: the ceiling is asked for the grant scope only, and its no leaves a card with no offers', async () => {
        const loop = grantLoop(grantEntry('docs', A, GA))
        native.views = [nativeView(GA)]
        const asked: string[] = []
        loop.authorityCeiling = (request) => {
            asked.push(`${request.cap} ${request.url} ${request.ws}`)
            return false
        }

        await gate('folder_write', changeArgs('docs', 'a.txt'), loop)

        expect(asked.length).toBeGreaterThan(0)
        expect([...new Set(asked)]).toEqual([`folder-write internal:folder grant:${GA}`])
        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.offerRun ?? false).toBe(false)
        expect(h.asked[0].view?.offerAlways).toBe(false)
    })

    test('(NR) D-T1c grant_seal_during_lookup_with_allowance_refuses: a seal taken while the list is read refuses the call with no card, no cover and no count spent', async () => {
        setLimit(2)
        seed('n1.txt', 'n2.txt', 'n3.txt', 'n4.txt')
        const loop = grantLoop(grantEntry('docs', A, GA))
        native.views = [nativeView(GA)]
        h.answer = 'run'
        await run('folder_write', changeArgs('docs', 'n1.txt'), loop)
        expect(h.asked).toHaveLength(1)
        expect(wireWrites()).toHaveLength(1)
        h.answer = 'deny'
        let release = () => { }
        native.onList = () => { release = takeSeal() }

        const refused = await run('folder_write', changeArgs('docs', 'n2.txt'), loop)

        expect(textOf(refused)).toBe(changedText('folder_write'))
        expect(h.asked).toHaveLength(1)
        expect(wireWrites()).toHaveLength(1)
        expect(await coveredEntries('folder_write')).toEqual([])
        release()
        expect((await gateVia('folder_write', changeArgs('docs', 'n3.txt'), loop)).via).toBe('run')
        expect((await gateVia('folder_write', changeArgs('docs', 'n4.txt'), loop)).via).toBe('run')
        expect(h.asked).toHaveLength(1)
    })

    test('(NR) D-T1d grant_seal_during_cover_audit_write_refuses: a seal taken while the cover is logged refuses the call and records no binding', async () => {
        seed('n1.txt', 'n2.txt')
        const loop = grantLoop(grantEntry('docs', A, GA))
        native.views = [nativeView(GA)]
        h.answer = 'run'
        await run('folder_write', changeArgs('docs', 'n1.txt'), loop)
        h.answer = 'deny'
        await flushAudit()
        let release = () => { }
        onceOnWrite(TOOL_AUDIT_KEY, () => { release = takeSeal() })
        const args = changeArgs('docs', 'n2.txt')

        const refused = await gate('folder_write', args, loop)

        expect(refused && textOf(refused)).toBe(changedText('folder_write'))
        expect(h.asked).toHaveLength(1)
        // Released first: while sealed the client refuses before it looks at any binding.
        release()
        expect(textOf(await client('folder_write', args, loop))).toBe(NOT_APPROVED)
        expect(wireWrites()).toHaveLength(1)
    })

    test.each(['run', 'always'] as const)('(NR) D-T1e grant_seal_while_card_open: a %s answer given after the seal is a single approval that holds and saves nothing', async (answer) => {
        const loop = grantLoop(grantEntry('docs', A, GA))
        native.views = [nativeView(GA)]
        h.answer = answer
        let release = () => { }
        h.onAsk = () => { release = takeSeal() }

        expect(await gate('folder_write', changeArgs('docs', 'a.txt'), loop)).toBeNull()
        release()

        expect((await auditOf('folder_write')).map((item) => [item.dec, item.src])).toEqual([['once', 'dialog']])
        expect(hasAllowance(loop, folderTierAllowanceKey(folderGrantScope(GA)))).toBe(false)
        expect(rig.fw.callsOf('folder_grant_always_set')).toEqual([])
        expect(h.notices).toEqual([])
    })

    test('(NR) D-T1f grant_seal_during_first_call_list_refuses (i): the first change of a reply whose list read meets a seal is refused with no card and only the refusal logged', async () => {
        const loop = grantLoop(grantEntry('docs', A, GA))
        native.views = [nativeView(GA)]
        let release = () => { }
        native.onList = () => { release = takeSeal() }

        const refused = await gate('folder_write', changeArgs('docs', 'a.txt'), loop)
        release()

        expect(refused && textOf(refused)).toBe(changedText('folder_write'))
        expect(h.asked).toHaveLength(0)
        expect((await auditOf('folder_write')).map((item) => item.dec)).toEqual(['refused'])
    })

    test('(NR) D-T1f grant_seal_during_first_call_list_refuses (ii): a stale delete approval read under a seal logs no expired entry and asks nothing', async () => {
        setSwitch(EPOCH_2)
        const loop = grantLoop(grantEntry('docs', A, GA))
        native.views = [nativeView(GA, { always: { changes: false, delete: EPOCH } })]
        let release = () => { }
        native.onList = () => { release = takeSeal() }

        const refused = await gate('folder_delete', deleteArgs('docs', 'a.txt'), loop)
        release()

        expect(refused && textOf(refused)).toBe(changedText('folder_delete'))
        expect(h.asked).toHaveLength(0)
        expect(await expiredEntries('folder_delete')).toEqual([])
    })

    test('(NR) D-T1g subject_deleting_during_list_refuses: an assistant marked deleting while the list is read gets no card and no binding', async () => {
        const loop = grantLoop(grantEntry('docs', A, GA))
        native.views = [nativeView(GA)]
        native.onList = () => { markAssistantDeleting('asst1') }
        const args = changeArgs('docs', 'a.txt')

        const refused = await gate('folder_write', args, loop)

        expect(refused && textOf(refused)).toBe(changedText('folder_write'))
        expect(h.asked).toHaveLength(0)
        clearAssistantDeleting('asst1')
        expect(textOf(await client('folder_write', args, loop))).toBe(NOT_APPROVED)
        expect(wireWrites()).toHaveLength(0)
    })

    test('(NR) D-T1h seal_during_switch_read_off_refuses: a grant delete whose switch reads off is still refused when the seal came during the tier reads', async () => {
        setSwitch(null)
        const loop = grantLoop(grantEntry('docs', A, GA))
        native.views = [nativeView(GA)]
        let release = () => { }
        onceOnRead(LIMIT_KEY, () => { release = takeSeal() })

        const refused = await gate('folder_delete', deleteArgs('docs', 'a.txt'), loop)
        release()

        expect(refused && textOf(refused)).toBe(changedText('folder_delete'))
        expect(h.asked).toHaveLength(0)
    })

    test('(NR) D-T2a saved_always_honoured_then_gone_after_narrow_repick_revoke: only a live ok row of this subject with the right and the slot covers', async () => {
        const remembered = { duration: 'remembered' } as const
        const set = { always: { changes: true, delete: null } }
        const cases: [string, Partial<FolderGrantView> | null, boolean][] = [
            ['set', set, true],
            ['cleared by a narrow or a re-pick', { always: { changes: false, delete: null } }, false],
            ['gone after a revoke', null, false],
            ['state not ok', { ...set, state: 'root-missing' }, false],
            ['right missing', { ...set, rights: ['discover', 'read', 'create'] }, false],
            ['another subject', { ...set, subject: { kind: 'assistant', id: 'asst2' } }, false],
        ]
        for (const [label, over, covered] of cases) {
            native.views = over === null ? [] : [nativeView(GA, { ...remembered, ...over })]
            const before = h.asked.length

            const result = await gateVia('folder_write', changeArgs('docs', 'a.txt'), grantLoop(grantEntry('docs', A, GA, remembered)))

            expect(result.via, label).toBe(covered ? 'grant' : null)
            expect(h.asked.length - before, label).toBe(covered ? 0 : 1)
        }
    })

    test('(NR) D-T2b session_always_from_memory: a Session grant\'s saved "always" from the native list covers a change', async () => {
        native.views = [nativeView(GA, { always: { changes: true, delete: null } })]

        const result = await gateVia('folder_write', changeArgs('docs', 'a.txt'), grantLoop(grantEntry('docs', A, GA)))

        expect(result).toEqual({ content: null, via: 'grant' })
        expect(h.asked).toHaveLength(0)
        expect(await coveredEntries('folder_write')).toHaveLength(1)
    })

    test('(NR) D-T2c always_answer_sets_native_row: "always" sets the grant\'s changes slot through its handle and writes no workspace grant', async () => {
        native.views = [nativeView(GA)]
        h.answer = 'always'

        expect(await gate('folder_write', changeArgs('docs', 'a.txt'), grantLoop(grantEntry('docs', A, GA)))).toBeNull()

        expect(rig.fw.callsOf('folder_grant_always_set').map((call) => call.args)).toEqual([{ handle: A, slot: 'changes' }])
        expect(rig.store.files.has(TOOL_GRANTS_KEY)).toBe(false)
        expect((await auditOf('folder_write')).map((item) => [item.dec, item.src])).toEqual([['always', 'dialog']])
    })

    test('(NR) D-T3a once_never_covered (gate): a Once grant\'s card offers nothing, reads no list and names the folder', async () => {
        rig.fake.grant(A, { rights: ALL, once: true })

        await gate('folder_write', changeArgs('docs', 'a.txt'), grantLoop(grantEntry('docs', A, GA, { duration: 'once' })))

        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.offerRun ?? false).toBe(false)
        expect(h.asked[0].view?.offerAlways).toBe(false)
        expect(h.asked[0].view?.grantFolder).toBe('docs')
        expect(rig.fw.callsOf('folder_grants_list')).toEqual([])
    })

    test('(NR) D-T3b runnable_and_no_undo_copy_carded (gate): a runnable file\'s delete keeps a card with no offers that names the folder', async () => {
        setSwitch(EPOCH)
        seed('x.sh')
        native.views = [nativeView(GA)]

        await gate('folder_delete', deleteArgs('docs', 'x.sh'), grantLoop(grantEntry('docs', A, GA)))

        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.offerRun ?? false).toBe(false)
        expect(h.asked[0].view?.offerAlways).toBe(false)
        expect(h.asked[0].view?.grantFolder).toBe('docs')
    })

    test('(NR) D-T4 count_shared_across_slots_and_grants: changes and deletes of every grant of a reply share one count', async () => {
        setLimit(2)
        setSwitch(EPOCH)
        seed('c1.txt', 'c2.txt', 'd1.txt', 'd2.txt', 'b1.txt')
        const writeOnly: FolderRight[] = ['discover', 'read', 'create', 'modify']
        const loop = grantLoop(grantEntry('docs', A, GA), grantEntry('other', B, GB, { rights: writeOnly, duration: 'remembered' }))
        native.views = [nativeView(GA), nativeView(GB, { label: 'other', duration: 'remembered', rights: [...writeOnly], always: { changes: true, delete: null } })]

        h.answer = 'run'
        await run('folder_write', changeArgs('docs', 'c1.txt'), loop)
        expect(h.asked).toHaveLength(1)
        h.answer = 'deny'
        expect((await gateVia('folder_write', changeArgs('docs', 'c2.txt'), loop)).via).toBe('run')
        h.answer = 'run'
        await run('folder_delete', deleteArgs('docs', 'd1.txt'), loop)
        expect(h.asked).toHaveLength(2)
        expect(h.asked[1].view?.runClass).toBe('folder-delete')
        h.answer = 'deny'
        expect((await gateVia('folder_delete', deleteArgs('docs', 'd2.txt'), loop)).via).toBe('run')

        const spent = await gateVia('folder_write', changeArgs('other', 'b1.txt'), loop)

        expect(spent.via).toBeNull()
        expect(h.asked).toHaveLength(3)
        expect(h.asked[2].view?.capReached).toBe(2)
        expect(h.asked[2].view?.grantFolder).toBe('other')
    })

    test('(NR) D-T5a grant_delete_cover_needs_switch_epoch: a saved delete approval covers under its own epoch and not under another', async () => {
        seed('d1.txt', 'd2.txt')
        native.views = [nativeView(GA, { always: { changes: false, delete: EPOCH } })]
        setSwitch(EPOCH)

        expect((await gateVia('folder_delete', deleteArgs('docs', 'd1.txt'), grantLoop(grantEntry('docs', A, GA)))).via).toBe('grant')

        setSwitch(EPOCH_2)
        const stale = await gateVia('folder_delete', deleteArgs('docs', 'd2.txt'), grantLoop(grantEntry('docs', A, GA)))
        expect(stale.via).toBeNull()
        expect(h.asked).toHaveLength(1)
    })

    test('(NR) D-T5b switch_off_clears_grant_delete_rows_and_ends_this_reply: the off clears the native delete slots and ends the grant\'s delete permission', async () => {
        setSwitch(EPOCH)
        seed('d1.txt', 'd2.txt')
        const loop = grantLoop(grantEntry('docs', A, GA))
        native.views = [nativeView(GA)]
        h.answer = 'run'
        await run('folder_delete', deleteArgs('docs', 'd1.txt'), loop)
        const key = folderDeleteAllowanceKey(folderGrantScope(GA))
        expect(hasAllowance(loop, key)).toBe(true)

        expect(await setFolderDeleteSwitch(false)).toBe(true)

        expect(rig.fw.callsOf('folder_grants_clear_delete_always')).toHaveLength(1)
        expect(hasAllowance(loop, key)).toBe(false)
        expect(await setFolderDeleteSwitch(true)).toBe(true)
        h.answer = 'deny'
        const next = await gateVia('folder_delete', deleteArgs('docs', 'd2.txt'), loop)
        expect(next.via).toBeNull()
        expect(h.asked).toHaveLength(2)
    })

    test('(NR) D-T5e grant_delete_always_with_a_moved_epoch_is_a_single_approval: a switch epoch that moves inside the always-set reply records "once"', async () => {
        setSwitch(EPOCH)
        seed('d1.txt')
        native.views = [nativeView(GA)]
        const loop = grantLoop(grantEntry('docs', A, GA))
        const key = folderDeleteAllowanceKey(folderGrantScope(GA))
        const inner = rig.fw.reply
        rig.fw.reply = (cmd, args, options) => {
            if (cmd === 'folder_grant_always_set') {
                setSwitch(EPOCH_2)
            }
            return inner(cmd, args, options)
        }
        h.answer = 'always'

        expect(await gate('folder_delete', deleteArgs('docs', 'd1.txt'), loop)).toBeNull()

        expect(rig.fw.callsOf('folder_grant_always_set')).toHaveLength(1)
        expect(hasAllowance(loop, key)).toBe(false)
        const decisions = (await everyEntry()).filter((item) => item.tool === 'folder_delete').map((item) => item.dec)
        expect(decisions).toContain('once')
        expect(decisions).not.toContain('always')
    })

    test('(NR) D-T5c off_on_needs_fresh_always: an "always" for deletes is stamped with the epoch, and a later turn-on does not revive it', async () => {
        setSwitch(EPOCH)
        seed('d1.txt', 'd2.txt')
        native.views = [nativeView(GA)]
        h.answer = 'always'

        expect(await gate('folder_delete', deleteArgs('docs', 'd1.txt'), grantLoop(grantEntry('docs', A, GA)))).toBeNull()
        expect(rig.fw.callsOf('folder_grant_always_set').map((call) => call.args)).toEqual([{ handle: A, slot: 'delete', epoch: EPOCH }])

        // The clear did not land: the list still shows the slot under the old epoch.
        native.views = [nativeView(GA, { always: { changes: false, delete: EPOCH } })]
        expect(await setFolderDeleteSwitch(false)).toBe(true)
        expect(await setFolderDeleteSwitch(true)).toBe(true)
        h.answer = 'deny'

        const next = await gateVia('folder_delete', deleteArgs('docs', 'd2.txt'), grantLoop(grantEntry('docs', A, GA)))
        expect(next.via).toBeNull()
        expect(h.asked).toHaveLength(2)
    })

    test('(NR) D-T7a grant_cover_and_stale_entries_carry_sub_and_are_cleared: both are grant entries, and the clear removes them and keeps a workspace entry', async () => {
        setSwitch(EPOCH_2)
        seed('d1.txt')
        native.views = [nativeView(GA, { always: { changes: true, delete: EPOCH } })]
        const loop = grantLoop(grantEntry('docs', A, GA))

        expect((await gateVia('folder_write', changeArgs('docs', 'a.txt'), loop)).via).toBe('grant')
        await gate('folder_delete', deleteArgs('docs', 'd1.txt'), loop)
        appendAudit({ dec: 'once', src: 'dialog', cap: 'workspace-write', tool: 'write_file', url: 'internal:workspace', ws: 'ws1' })

        const entries = await everyEntry()
        const covered = entries.find((item) => item.dec === 'covered')
        const expired = entries.find((item) => item.dec === 'expired')
        expect(covered).toMatchObject({ sub: 'a:asst1', gr: GA, ws: null, tool: 'folder_write' })
        expect(expired).toMatchObject({ sub: 'a:asst1', gr: GA, ws: null, tool: 'folder_delete' })
        expect(await clearGrantAudit()).toEqual({ ok: true, removed: true })
        expect((await everyEntry()).map((item) => [item.dec, item.tool])).toEqual([['once', 'write_file']])
    })

    test('(NR) D-T7b stale_once_key_is_grant_scope: each grant\'s stale delete approval is logged once, and repeats add none', async () => {
        setSwitch(EPOCH_2)
        seed('d1.txt', 'd2.txt', 'd3.txt', 'd4.txt')
        native.views = [nativeView(GA, { always: { changes: false, delete: EPOCH } }), nativeView(GB, { label: 'other', always: { changes: false, delete: EPOCH } })]
        const loop = grantLoop(grantEntry('docs', A, GA), grantEntry('other', B, GB))

        await gate('folder_delete', deleteArgs('docs', 'd1.txt'), loop)
        await gate('folder_delete', deleteArgs('other', 'd2.txt'), loop)
        await gate('folder_delete', deleteArgs('docs', 'd3.txt'), loop)
        await gate('folder_delete', deleteArgs('other', 'd4.txt'), loop)

        expect((await expiredEntries('folder_delete')).map((item) => item.gr).sort()).toEqual([GA, GB].sort())
    })

    test('(NR) D-T7c grant_this_reply_end_entry_is_cleared: ending the reply logs a grant entry for the grant\'s permission, and the clear removes it', async () => {
        native.views = [nativeView(GA)]
        const loop = grantLoop(grantEntry('docs', A, GA))
        h.answer = 'run'
        await gate('folder_write', changeArgs('docs', 'a.txt'), loop)

        endAllowance(loop)
        await vi.waitFor(async () => {
            expect((await everyEntry()).some((item) => item.dec === 'revoked')).toBe(true)
        })

        const revoked = (await everyEntry()).find((item) => item.dec === 'revoked')
        expect(revoked).toMatchObject({ sub: 'a:asst1', gr: GA, ws: null, cap: 'folder-write', src: 'run' })
        await clearGrantAudit()
        expect((await everyEntry()).filter((item) => item.dec === 'revoked')).toEqual([])
    })

    test('(NR) D-T7d every_grant_path_entry_is_a_grant_entry: once, deny, this reply, always, cover, stale, End and a barrier refusal are all grant entries', async () => {
        setSwitch(EPOCH_2)
        seed('n1.txt', 'n2.txt', 'n3.txt', 'n4.txt', 'n5.txt', 'n6.txt', 'd1.txt')
        native.views = [nativeView(GA, { always: { changes: false, delete: EPOCH } })]
        const loop = grantLoop(grantEntry('docs', A, GA))

        h.answer = 'once'
        await gate('folder_write', changeArgs('docs', 'n1.txt'), loop)
        h.answer = 'deny'
        await gate('folder_write', changeArgs('docs', 'n2.txt'), loop)
        h.answer = 'run'
        await gate('folder_write', changeArgs('docs', 'n3.txt'), loop)
        expect((await gateVia('folder_write', changeArgs('docs', 'n4.txt'), loop)).via).toBe('run')
        h.answer = 'always'
        await gate('folder_write', changeArgs('docs', 'n5.txt'), grantLoop(grantEntry('docs', A, GA)))
        h.answer = 'deny'
        await gate('folder_delete', deleteArgs('docs', 'd1.txt'), loop)
        endAllowance(loop)
        let release = () => { }
        native.onList = () => { release = takeSeal() }
        await gate('folder_write', changeArgs('docs', 'n6.txt'), grantLoop(grantEntry('docs', A, GA)))
        release()
        await vi.waitFor(async () => {
            expect((await everyEntry()).some((item) => item.dec === 'revoked')).toBe(true)
        })

        const entries = await everyEntry()
        expect(new Set(entries.map((item) => item.dec))).toEqual(new Set(['once', 'deny', 'run', 'covered', 'always', 'expired', 'revoked', 'refused']))
        for (const item of entries) {
            expect(typeof item.sub, JSON.stringify(item)).toBe('string')
        }
        expect(await clearGrantAudit()).toEqual({ ok: true, removed: true })
        expect(await everyEntry()).toEqual([])
    })

    test('(NR) D-T8a no_always_offer_when_store_not_held: a Remembered grant offers "always" only while the grants file is held or absent; "this reply" stays', async () => {
        const rejected = { get grants(): unknown { throw new Error('unreadable reply') }, store: 'loaded' }
        const cases: [string, 'session' | 'remembered', string, unknown, boolean][] = [
            ['remembered not-held', 'remembered', 'not-held', null, false],
            ['remembered unreadable', 'remembered', 'unreadable', null, false],
            ['remembered error list', 'remembered', 'loaded', new RejectWith('io'), false],
            ['remembered rejected list', 'remembered', 'loaded', rejected, false],
            ['remembered loaded', 'remembered', 'loaded', null, true],
            ['remembered missing', 'remembered', 'missing', null, true],
            ['session not-held', 'session', 'not-held', null, true],
        ]
        for (const [label, duration, store, reply, always] of cases) {
            native.views = [nativeView(GA, { duration })]
            native.store = store
            native.reply = reply
            const before = h.asked.length

            await expect(gate('folder_write', changeArgs('docs', 'a.txt'), grantLoop(grantEntry('docs', A, GA, { duration })))).resolves.not.toBeUndefined()

            expect(h.asked.length - before, label).toBe(1)
            const view = h.asked[h.asked.length - 1].view
            expect(view?.offerRun, label).toBe(true)
            expect(view?.offerAlways, label).toBe(always)
        }
    })

    test('(NR) D-T8b not_saved_is_single_approval_with_notice: a set that is not saved runs once with a notice; an expired grant runs once silently', async () => {
        const cases: [string, unknown, string[], string][] = [
            ['not-saved', new RejectWith('not-saved'), [language.alerts.workspaceToolGrantNotSaved], 'once'],
            ['grant-expired', new RejectWith('grant-expired'), [], 'once'],
            ['kept', { kept: true }, [], 'always'],
        ]
        native.views = [nativeView(GA)]
        h.answer = 'always'
        for (const [label, reply, notices, dec] of cases) {
            native.setReply = reply
            h.notices.length = 0
            const before = (await auditOf('folder_write')).length

            expect(await gate('folder_write', changeArgs('docs', 'a.txt'), grantLoop(grantEntry('docs', A, GA))), label).toBeNull()

            expect(h.notices, label).toEqual(notices)
            // The log lists the newest entry first.
            const logged = await auditOf('folder_write')
            expect(logged.slice(0, logged.length - before).map((item) => item.dec), label).toEqual([dec])
        }
    })

    test('(NR) D-T9c grant_folder_alias_is_bidi_escaped: the folder line carries the escaped alias', async () => {
        const alias = 'a‮b'
        native.views = [nativeView(GA)]

        await gate('folder_write', changeArgs(alias, 'a.txt'), grantLoop(grantEntry(alias, A, GA)))

        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.grantFolder).toBe(escapeBidiControls(alias))
        expect(h.asked[0].view?.grantFolder).not.toContain('‮')
    })

    test('(NR) D-T9d grant_session_line_follows_offer_always: with the tool-approvals seal held a Session grant offers "this reply" without "always" or the Session line', async () => {
        const cleared = await clearToolGrantsForRestore()
        try {
            expect(cleared.ok).toBe(true)
            native.views = [nativeView(GA)]

            await gate('folder_write', changeArgs('docs', 'a.txt'), grantLoop(grantEntry('docs', A, GA)))

            expect(h.asked).toHaveLength(1)
            const view = h.asked[0].view
            expect(view?.offerRun).toBe(true)
            expect(view?.offerAlways).toBe(false)
            expect(view?.grantFolder).toBe(escapeBidiControls('docs'))
            expect(view?.grantSession).toBeUndefined()
        } finally {
            if (cleared.ok) {
                cleared.release()
            }
        }
    })

    test('(NR) D-T9 a Session grant that offers "always" carries the Session line; a Remembered one does not', async () => {
        native.views = [nativeView(GA)]
        await gate('folder_write', changeArgs('docs', 'a.txt'), grantLoop(grantEntry('docs', A, GA)))
        native.views = [nativeView(GA, { duration: 'remembered' })]
        await gate('folder_write', changeArgs('docs', 'a.txt'), grantLoop(grantEntry('docs', A, GA, { duration: 'remembered' })))

        expect(h.asked.map((request) => [request.view?.offerAlways, request.view?.grantSession])).toEqual([[true, true], [true, undefined]])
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
