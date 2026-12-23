// @vitest-environment happy-dom
/**
 * Stage E2 (#2677): a new file of an assistant folder grant whose run handle is armed with an automatic-create count skips its
 * card, through the real gate, the real folder client, the real write path and the stateful native fake. The run entries come
 * from the real `openFolderRun` and `grantRunEntries` over a run-open reply; the native grant list is the D rig's list stub; the
 * dialog is a spy.
 *
 * (G) = regression reproducer, red on the base by a behaviour assertion. (C) = compatibility guard, passes before and after.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { newToolLoop, stepResultTag, type ToolLoopGrantEntry, type ToolLoopState, type ToolStepVia } from '../../request/toolLoop'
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
import { appendAudit, clearGrantAudit, flushAudit, listAudit, resetToolAuditForTests, TOOL_AUDIT_KEY } from '../toolAudit'
import { hasAllowance } from '../toolAllowance.svelte'
import { folderGrantScope, folderTierAllowanceKey } from '../folder/folderTier'
import { resetFolderDeleteSwitchForTests } from '../folder/folderDeleteSwitch'
import { grantRunEntries, openFolderRun, resetFolderGrantsForTests, sealFolderGrants, type FolderGrantView } from '../folder/folderGrants'
import { FolderClient } from '../folderclient'
import { settleFolderJournalForTests } from '../folder/folderUndo'
import { FOLDER_AUTO_CREATE_REFUSED_TEXT, folderChangedContent } from '../folder/folderApproval'
import { clearAssistantDeleting } from '../../utility/assistants/assistantModel'
import { NOT_APPROVED } from '../risuaccess/approvalBinding'
import { FOLDER_UNDO_INDEX_KEY } from '../folder/folderUndoPlan'
import { createRig, type Rig } from '../folder/tests/folderUndoRig'
import type { FolderRight } from '../folder/folderRights'
import { language } from 'src/lang'

const FOLDER = 'internal:folder'
const A = 'a'.repeat(32)
const GA = 'a1'.repeat(16)
const SUB = { kind: 'assistant', id: 'asst1' } as const
const ALL: FolderRight[] = ['discover', 'read', 'create', 'modify', 'move', 'delete']
const LIMIT_KEY = 'consent/folder-change-limit.json'
const enc = (text: string) => new TextEncoder().encode(text)

let rig: Rig
let openSeal: (() => void) | null = null
let runReply: unknown = null
let views: FolderGrantView[] = []
let onList: (() => void) | null = null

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

function seedDb(): void {
    DBState.db = {
        utilityAssistants: [{ v: 1, id: 'asst1', presetId: 'p1' }],
        utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }],
    } as unknown as Database
}

/** A grant view as the native list builds it; `auto` mirrors the count the run handle was armed with. */
function nativeView(auto: number | null, over: Partial<FolderGrantView> = {}): FolderGrantView {
    return {
        id: GA, subject: SUB, label: 'docs', canon: rig.canon, rights: [...ALL], duration: 'session', state: 'ok', at: 1,
        name: null, auto: auto === null ? null : { create: auto }, always: { changes: false, delete: null }, ...over,
    }
}

/** The native list and run-open replies of the rig: the list answers `views`, a run open answers `runReply`. */
function stubNative(): void {
    const inner = rig.fw.reply
    rig.fw.reply = (cmd, args, options) => {
        if (cmd === 'folder_grants_list') {
            const hook = onList
            onList = null
            hook?.()
            return { grants: views, store: 'loaded' }
        }
        if (cmd === 'folder_run_open') {
            return runReply
        }
        return inner(cmd, args, options)
    }
}

type Armed = { auto: number | null, view?: number | null, rights?: FolderRight[], duration?: 'session' | 'remembered', always?: boolean }

/**
 * A run over one grant, built from the real run-open reply and the real `grantRunEntries`. The native fake handle and the list
 * view are armed with the same count, as the native side does.
 */
async function armedLoop(armed: Armed): Promise<{ loop: ToolLoopState, entry: ToolLoopGrantEntry }> {
    const rights = armed.rights ?? ALL
    const view = armed.view === undefined ? armed.auto : armed.view
    views = [nativeView(view, { rights: [...rights], duration: armed.duration ?? 'session', always: { changes: armed.always === true, delete: null } })]
    rig.fake.grant(A, armed.auto === null ? { rights } : { rights, auto: armed.auto })
    runReply = { run: 'run1', handles: [{ grant: GA, handle: A, rights: [...rights], ...(armed.auto === null ? {} : { auto: armed.auto }) }], refused: [] }
    const opened = await openFolderRun(SUB, [GA])
    if (opened.ok === false) {
        throw new Error(`run open failed: ${opened.code}`)
    }
    const entries = await grantRunEntries(SUB, opened.handles, views)
    const loop = newToolLoop(null)
    loop.grants = { run: 'run1', entries }
    return { loop, entry: entries[0] }
}

const gate = (name: string, args: unknown, loop: ToolLoopState) => authorizeToolCall(name, args, { mcpURL: FOLDER, toolLoop: loop })
const client = (name: string, args: unknown, loop: ToolLoopState) => new FolderClient().callTool(name, args, { toolLoop: loop })
const textOf = (content: RPCToolCallContent[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('')
const wireWrites = () => rig.fw.callsOf('folder_write')
const sentWrites = () => rig.sent.filter((call) => call.cmd === 'folder_write')

/** The gate alone, with how it covered the call. */
async function gateVia(name: string, args: unknown, loop: ToolLoopState): Promise<{ content: RPCToolCallContent[] | null, via: ToolStepVia | null }> {
    let via: ToolStepVia | null = null
    const content = await authorizeToolCall(name, args, { mcpURL: FOLDER, toolLoop: loop, onVia: (v) => { via = v } })
    return { content, via }
}

/** The gate and then the client on the very arguments object, as the dispatcher does. */
async function step(name: string, args: unknown, loop: ToolLoopState): Promise<{ via: ToolStepVia | null, refusal: RPCToolCallContent[] | null, result: RPCToolCallContent[] | null }> {
    const { content, via } = await gateVia(name, args, loop)
    if (content !== null) {
        return { via, refusal: content, result: null }
    }
    return { via, refusal: null, result: await client(name, args, loop) }
}

const create = (rel: string, text = `new ${rel}\n`) => ({ folder: 'docs', path: rel, text })
const exists = (rel: string) => rig.fake.dump().files[rel] !== undefined

async function auditEntries(): Promise<Record<string, unknown>[]> {
    await flushAudit()
    return (await listAudit()) as unknown as Record<string, unknown>[]
}

/** Runs `hook` once, when the audit file is next written with an `auto-create` entry in its bytes. */
function onceOnAutoAuditWrite(hook: () => void, mode: 'hook' | 'throw' = 'hook'): void {
    const write = rig.store.write.bind(rig.store)
    let armed = true
    rig.store.write = async (key, bytes, condition) => {
        if (armed && key === TOOL_AUDIT_KEY && new TextDecoder().decode(bytes).includes('"dec":"auto-create"')) {
            if (mode === 'throw') {
                throw new Error('disk full')
            }
            armed = false
            hook()
        }
        return await write(key, bytes, condition)
    }
}

function setLimit(limit: number): void {
    rig.store.files.set(LIMIT_KEY, enc(JSON.stringify({ v: 1, limit })))
}

beforeEach(async () => {
    h.asked.length = 0
    h.answer = 'deny'
    h.onAsk = null
    h.notices.length = 0
    onList = null
    runReply = null
    views = []
    setPageStorageMode({ kind: 'store2' })
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetFolderDeleteSwitchForTests()
    resetServerChatGrantsForTests()
    resetFolderGrantsForTests()
    seedDb()
    rig = createRig(h)
    stubNative()
    rig.fake.file('a.txt', 'x\n')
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

describe('E the card skip for a new file under an armed assistant folder grant', () => {
    test('(G) E-T5a gate_skips_card_only_for_create_with_mirror_third_carded: two new files skip the card, the third asks', async () => {
        const { loop } = await armedLoop({ auto: 2 })

        const first = await step('folder_write', create('n1.txt'), loop)
        const second = await step('folder_write', create('n2.txt'), loop)
        const third = await step('folder_write', create('n3.txt'), loop)

        expect([first.via, second.via, third.via]).toEqual(['auto-create', 'auto-create', null])
        expect(h.asked).toHaveLength(1)
        expect(third.refusal).not.toBeNull()
        expect(exists('n1.txt') && exists('n2.txt')).toBe(true)
        expect(exists('n3.txt')).toBe(false)
        expect(wireWrites()).toHaveLength(2)
    })

    test('(G) E-T5b modify_edit_move_carded_and_mirror_unspent: a replace, an edit, a move and a delete each ask and spend nothing of the count', async () => {
        const { loop } = await armedLoop({ auto: 1 })
        for (const rel of ['m1.txt', 'e1.txt', 'mv.txt', 'd1.txt']) {
            rig.fake.file(rel, `${rel}\n`)
        }
        const calls: [string, unknown][] = [
            ['folder_write', { folder: 'docs', path: 'm1.txt', text: 'changed\n' }],
            ['folder_edit', { folder: 'docs', path: 'e1.txt', old_text: 'e1.txt', new_text: 'z' }],
            ['folder_move', { folder: 'docs', from: 'mv.txt', to: 'mv2.txt' }],
            ['folder_delete', { folder: 'docs', path: 'd1.txt' }],
        ]

        for (const [name, args] of calls) {
            const before = h.asked.length
            const decided = await gateVia(name, args, loop)
            expect(decided.via, name).toBeNull()
            expect(h.asked.length, name).toBe(before + 1)
        }
        const later = await step('folder_write', create('plain.txt'), loop)

        expect(later.via).toBe('auto-create')
        expect(h.asked).toHaveLength(4)
        expect(exists('plain.txt')).toBe(true)
    })

    test('(G) E-T5c runnable_names_and_shebang_carded_mirror_unspent: a runnable name or a shebang asks and spends nothing of the count', async () => {
        const { loop } = await armedLoop({ auto: 1 })
        const calls: [string, unknown][] = [
            ['ps', create('run.ps1')],
            ['lnk', create('go.lnk')],
            ['shebang', create('tool', '#!/bin/sh\necho hi\n')],
        ]

        for (const [label, args] of calls) {
            const before = h.asked.length
            const decided = await gateVia('folder_write', args, loop)
            expect(decided.via, label).toBeNull()
            expect(h.asked.length, label).toBe(before + 1)
        }
        const later = await step('folder_write', create('plain.txt'), loop)

        expect(later.via).toBe('auto-create')
        expect(h.asked).toHaveLength(3)
    })

    test('(G) E-T5d auto_first_then_tier_cover_then_card: with a reply allowance held the new file skips first, then the tier covers, then the shared count asks', async () => {
        setLimit(1)
        const { loop } = await armedLoop({ auto: 1 })
        rig.fake.file('m1.txt', 'm1\n')
        h.answer = 'run'
        await step('folder_write', { folder: 'docs', path: 'm1.txt', text: 'changed\n' }, loop)
        expect(hasAllowance(loop, folderTierAllowanceKey(folderGrantScope(GA)))).toBe(true)
        h.answer = 'deny'
        expect(h.asked).toHaveLength(1)

        const first = await gateVia('folder_write', create('n1.txt'), loop)
        const second = await gateVia('folder_write', create('n2.txt'), loop)
        const third = await gateVia('folder_write', create('n3.txt'), loop)

        expect([first.via, second.via, third.via]).toEqual(['auto-create', 'run', null])
        expect(h.asked).toHaveLength(2)
        expect(h.asked[1].view?.capReached).toBe(1)
    })

    test('(G) E-T5e skipped_create_sends_native_auto_dialog_create_does_not: only the skipped create sends auto on the wire', async () => {
        const { loop } = await armedLoop({ auto: 1 })

        await step('folder_write', create('n1.txt'), loop)
        h.answer = 'once'
        const asked = await step('folder_write', create('n2.txt'), loop)

        expect(asked.via).toBe('dialog')
        expect(h.asked).toHaveLength(1)
        const writes = sentWrites()
        expect(writes).toHaveLength(2)
        expect(writes[0].fields.auto).toBe(true)
        expect('auto' in writes[1].fields).toBe(false)
        expect(rig.fake.autoRemaining(A)).toBe(0)
    })

    test.each(['lowered', 'off'] as const)('(G) E-T5f lowered_or_off_mid_run_applies_at_next_create_always_stays: a count %s after one skip ends the skipping and the saved always covers', async (kind) => {
        const { loop } = await armedLoop({ auto: 3, always: true })

        const first = await step('folder_write', create('n1.txt'), loop)
        expect(first.via).toBe('auto-create')
        views = [nativeView(kind === 'lowered' ? 1 : null, { always: { changes: true, delete: null } })]
        rig.fake.setAutoRemaining(A, 0)
        const second = await step('folder_write', create('n2.txt'), loop)
        const third = await step('folder_write', create('n3.txt'), loop)

        expect(second.via).toBe('grant')
        expect(third.via).toBe('grant')
        expect(h.asked).toHaveLength(0)
        expect(exists('n2.txt') && exists('n3.txt')).toBe(true)
    })

    test('(G) E-T5g native_refusal_halts_skip_and_tells_model: a native refusal writes nothing, tells the model to call again and cards the rest of the reply', async () => {
        const { loop } = await armedLoop({ auto: 2 })
        rig.fake.setAutoRemaining(A, 0)

        const first = await step('folder_write', create('n1.txt'), loop)

        expect(first.via).toBe('auto-create')
        expect(first.result && textOf(first.result)).toBe(FOLDER_AUTO_CREATE_REFUSED_TEXT)
        expect(first.result && stepResultTag(first.result)).toEqual({ outcome: 'refused' })
        expect(exists('n1.txt')).toBe(false)
        expect(h.asked).toHaveLength(0)
        h.answer = 'once'
        const second = await step('folder_write', create('n2.txt'), loop)
        const third = await step('folder_write', create('n3.txt'), loop)

        expect([second.via, third.via]).toEqual(['dialog', 'dialog'])
        expect(h.asked).toHaveLength(2)
        expect(exists('n2.txt') && exists('n3.txt')).toBe(true)
        expect(sentWrites().map((call) => 'auto' in call.fields)).toEqual([true, false, false])
    })

    test('(G) E-T5h seal_during_auto_audit_refuses_without_write_or_card: a seal taken while the auto entry is logged gives no card, no binding and no write', async () => {
        const { loop } = await armedLoop({ auto: 2 })
        let release = () => { }
        onceOnAutoAuditWrite(() => { release = takeSeal() })
        const args = create('n1.txt')

        const refused = await gate('folder_write', args, loop)

        expect(refused && textOf(refused)).toBe(textOf(folderChangedContent('folder_write')))
        expect(h.asked).toHaveLength(0)
        // Released first: while sealed the client refuses before it looks at any binding.
        release()
        expect(textOf(await client('folder_write', args, loop))).toBe(NOT_APPROVED)
        expect(wireWrites()).toHaveLength(0)
    })

    test('(G) E-T5m stop_during_auto_audit_ends_stopped_without_write_or_card: a stop that arrives while the auto entry is logged gives the stopped result, no card and no write', async () => {
        const { loop } = await armedLoop({ auto: 2 })
        const controller = new AbortController()
        const stoppable: ToolLoopState = { ...loop, signal: controller.signal }
        onceOnAutoAuditWrite(() => controller.abort())

        const result = await gateVia('folder_write', create('n1.txt'), stoppable)

        expect(result.via).toBeNull()
        expect(result.content && textOf(result.content)).toContain('Stopped before folder_write ran.')
        expect(h.asked).toHaveLength(0)
        expect(wireWrites()).toHaveLength(0)
        expect(exists('n1.txt')).toBe(false)
    })

    test('(G) E-T5i unwritable_auto_audit_cards_and_leaves_shared_count_unspent: an auto entry that cannot be written asks, covers nothing and spends none of the shared count', async () => {
        setLimit(1)
        const { loop } = await armedLoop({ auto: 1 })
        rig.fake.file('m1.txt', 'm1\n')
        h.answer = 'run'
        await step('folder_write', { folder: 'docs', path: 'm1.txt', text: 'changed\n' }, loop)
        h.answer = 'deny'
        expect(h.asked).toHaveLength(1)
        await flushAudit()
        onceOnAutoAuditWrite(() => { }, 'throw')

        const first = await gateVia('folder_write', create('n1.txt'), loop)

        expect(first.via).toBeNull()
        expect(h.asked).toHaveLength(2)
        // The allowance is not what the card is waiting on, so it names no reason from it.
        expect(h.asked[1].view?.autoReason).toBeUndefined()
        const entries = (await auditEntries()).filter((item) => item.tool === 'folder_write')
        expect(entries.filter((item) => item.dec === 'covered')).toEqual([])
        expect(entries.find((item) => item.dec === 'deny' && item.why === 'audit-unwritable')).toBeDefined()
        const second = await gateVia('folder_write', create('n2.txt'), loop)
        expect(second.via).toBe('run')
        expect(h.asked).toHaveLength(2)
    })

    test('(C) E-T5j unarmed_or_repeated_id_entry_never_skips: an entry with a null or an absent count asks every time', async () => {
        const { loop, entry } = await armedLoop({ auto: null })
        expect(entry.auto ?? null).toBeNull()

        const first = await gateVia('folder_write', create('n1.txt'), loop)
        const bare = { ...loop, grants: { run: 'run1', entries: [{ ...entry, auto: undefined }] } } as ToolLoopState
        const second = await gateVia('folder_write', create('n2.txt'), bare)

        expect([first.via, second.via]).toEqual([null, null])
        expect(h.asked).toHaveLength(2)
    })

    test('(C) E-T5k instruction_file_create_carded: an instruction file asks even with a count left', async () => {
        const { loop } = await armedLoop({ auto: 2 })

        const decided = await gateVia('folder_write', create('AGENTS.md'), loop)

        expect(decided.via).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.instructionTarget).toBe(true)
    })

    test('(G) E-T6a auto_create_audit_entry_carries_sub_and_is_cleared: the entry carries the grant fields and the import clear removes it and keeps a workspace entry', async () => {
        const { loop } = await armedLoop({ auto: 2 })
        await step('folder_write', create('n1.txt'), loop)
        appendAudit({ dec: 'once', src: 'dialog', cap: 'workspace-write', tool: 'write_file', url: 'internal:workspace', ws: 'ws1' })

        const before = await auditEntries()
        const auto = before.filter((item) => item.dec === 'auto-create')
        expect(auto).toHaveLength(1)
        expect(auto[0]).toMatchObject({ sub: 'a:asst1', gr: GA, dur: 'session', src: null, tool: 'folder_write', ws: null })
        expect(typeof auto[0].rt).toBe('string')

        const cleared = await clearGrantAudit()
        const after = await auditEntries()

        expect(cleared).toEqual({ ok: true, removed: true })
        expect(after.filter((item) => item.dec === 'auto-create')).toEqual([])
        expect(after.filter((item) => item.tool === 'write_file')).toHaveLength(1)
    })

    describe('E-T6c the reason line of a card that asks under an armed grant', () => {
        const reasonOf = (index: number) => h.asked[index].view?.autoReason

        test('(G) an existing file is exists, a runnable name is runnable, no Undo is no-undo', async () => {
            const { loop } = await armedLoop({ auto: 2 })

            await gate('folder_write', { folder: 'docs', path: 'a.txt', text: 'changed\n' }, loop)
            await gate('folder_write', create('run.ps1'), loop)
            rig.store.files.set(FOLDER_UNDO_INDEX_KEY, enc('{"v":9,"entries":[]}'))
            await gate('folder_write', create('n1.txt'), loop)

            expect([reasonOf(0), reasonOf(1), reasonOf(2)]).toEqual(['exists', 'runnable', 'no-undo'])
        })

        test('(G) a spent count says spent with its limit, and a runnable name after it still says runnable', async () => {
            const { loop } = await armedLoop({ auto: 1 })

            await step('folder_write', create('n1.txt'), loop)
            await gate('folder_write', create('n2.txt'), loop)
            await gate('folder_write', create('run.ps1'), loop)

            expect(reasonOf(0)).toBe('spent')
            expect(h.asked[0].view?.autoLimit).toBe(1)
            expect(reasonOf(1)).toBe('runnable')
        })

        test('(G) no line when the grant is unarmed, turned off or halted by a native refusal', async () => {
            const unarmed = await armedLoop({ auto: null })
            await gate('folder_write', { folder: 'docs', path: 'a.txt', text: 'changed\n' }, unarmed.loop)
            await gate('folder_write', create('run.ps1'), unarmed.loop)
            expect(h.asked).toHaveLength(2)
            expect(h.asked.map((request) => request.view?.autoReason)).toEqual([undefined, undefined])

            h.asked.length = 0
            const off = await armedLoop({ auto: 2, view: null })
            await gate('folder_write', create('n1.txt'), off.loop)
            await gate('folder_write', { folder: 'docs', path: 'a.txt', text: 'changed\n' }, off.loop)
            expect(h.asked).toHaveLength(2)
            expect(h.asked.map((request) => request.view?.autoReason)).toEqual([undefined, undefined])

            h.asked.length = 0
            const halted = await armedLoop({ auto: 2 })
            rig.fake.setAutoRemaining(A, 0)
            await step('folder_write', create('n2.txt'), halted.loop)
            await gate('folder_write', { folder: 'docs', path: 'a.txt', text: 'changed\n' }, halted.loop)
            await gate('folder_write', create('n3.txt'), halted.loop)
            expect(h.asked).toHaveLength(2)
            expect(h.asked.map((request) => request.view?.autoReason)).toEqual([undefined, undefined])
        })

        test('(C) guard for the count refresh: a replace after an off in the middle of the reply shows no line, since the grant read of its tier refreshes the count', async () => {
            const { loop } = await armedLoop({ auto: 2 })
            views = [nativeView(null)]

            await gate('folder_write', { folder: 'docs', path: 'a.txt', text: 'changed\n' }, loop)

            expect(h.asked).toHaveLength(1)
            expect(reasonOf(0)).toBeUndefined()
        })
    })
})
