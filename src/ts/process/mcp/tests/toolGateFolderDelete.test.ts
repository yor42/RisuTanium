// @vitest-environment happy-dom
/**
 * The delete tier of a workspace folder (#2465): with the device-wide delete switch on, "allow for this reply" and a saved
 * "always" cover a delete that has an Undo copy, counted with file changes; with the switch off, absent or unreadable, a delete
 * keeps its card. The gate, the grants store, the allowance, the consent, the journal and the folder client are the real ones over
 * the stateful write fake; the dialog is a spy. Rows come from the real dialog answer and the switch is seeded as the literal
 * bytes the settings writer produces (pinned in folderDeleteSwitch.test.ts).
 *
 * (RR) = regression reproducer: it fails on the base before the tier exists. (CG) = compatibility guard: it may pass before and after.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { advertisedToolKey, newToolLoop, type ToolLoopState, type ToolStepVia } from '../../request/toolLoop'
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
import { addFolderTierGrant, addToolGrant, clearToolGrantsForRestore, listToolGrants, resetToolGrantsForTests } from '../toolGrants'
import { allowanceClasses, allowanceKey, grantAllowance } from '../toolAllowance.svelte'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { flushAudit, listAudit, resetToolAuditForTests, TOOL_AUDIT_KEY } from '../toolAudit'
import { FolderClient } from '../folderclient'
import { bindFolder, unbindFolder } from '../folder/folderConsent'
import { folderRootKey, listFolderUndo, precheckFolderUndo, settleFolderJournalForTests } from '../folder/folderUndo'
import { FOLDER_UNDO_INDEX_KEY } from '../folder/folderUndoPlan'
import { folderArgsChangedText } from '../folder/folderApproval'
import { endFolderDeleteCover, FOLDER_DELETE_SWITCH_KEY, resetFolderDeleteSwitchForTests, setFolderDeleteSwitch } from '../folder/folderDeleteSwitch'
import { NOT_APPROVED } from '../risuaccess/approvalBinding'
import { addRoot, createRig, readIndexOf, type Rig } from '../folder/tests/folderUndoRig'
import { RejectWith } from '../folder/tests/folderWire'

const FOLDER = 'internal:folder'
const ALL_TOOLS = ['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete']
const GRANTS_KEY = 'consent/workspace-tool-grants.json'
const LIMIT_KEY = 'consent/folder-change-limit.json'
const EPOCH = '0123456789abcdef0123456789abcdef'
const EPOCH_2 = 'fedcba9876543210fedcba9876543210'
const onBytes = (epoch: string) => JSON.stringify({ v: 1, on: true, epoch })
const ON_BYTES = onBytes(EPOCH)
const OFF_BYTES = '{"v":1,"on":false}'
const enc = (text: string) => new TextEncoder().encode(text)
const dec = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

let rig: Rig

function loopFor(canon: string = rig.canon): ToolLoopState {
    const loop = newToolLoop(null)
    loop.workspace = { id: 'ws1' }
    loop.folder = { workspaceId: 'ws1', canon }
    loop.advertised = new Set(ALL_TOOLS.map((name) => advertisedToolKey(name, FOLDER)))
    return loop
}

/** The gate and then the client on the very arguments object, as the dispatcher does; `via` is how the gate covered the call. */
async function run(name: string, args: unknown, loop: ToolLoopState): Promise<{ content: RPCToolCallContent[], via: ToolStepVia | null }> {
    let via: ToolStepVia | null = null
    const refusal = await authorizeToolCall(name, args, { mcpURL: FOLDER, toolLoop: loop, onVia: (v) => { via = v } })
    if (refusal) {
        return { content: refusal, via }
    }
    return { content: await new FolderClient().callTool(name, args, { toolLoop: loop }), via }
}

const textOf = (content: RPCToolCallContent[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('')
const lastAsked = () => h.asked[h.asked.length - 1]
const files = () => rig.fake.dump().files
const exists = (rel: string) => files()[rel] !== undefined

function storedGrants(): { grants: Record<string, Record<string, Record<string, Record<string, unknown>>>> } {
    return JSON.parse(dec(rig.store.files.get(GRANTS_KEY) ?? enc('{"v":2,"grants":{}}')))
}

function setLimit(limit: number): void {
    rig.store.files.set(LIMIT_KEY, enc(JSON.stringify({ v: 1, limit })))
}

function setSwitch(bytes: string | null): void {
    if (bytes === null) {
        rig.store.files.delete(FOLDER_DELETE_SWITCH_KEY)
    } else {
        rig.store.files.set(FOLDER_DELETE_SWITCH_KEY, enc(bytes))
    }
}

/** Answers "always" on one delete of a throwaway reply, so the saved row is the one the dialog path really writes. */
async function saveDeleteRow(): Promise<void> {
    setSwitch(ON_BYTES)
    rig.fake.file('seed.txt', 'seed\n')
    h.answer = 'always'
    await run('folder_delete', { path: 'seed.txt' }, loopFor())
    h.answer = 'once'
    h.asked.length = 0
}

async function saveWriteRow(): Promise<void> {
    rig.fake.file('seed-w.txt', 'seed\n')
    h.answer = 'always'
    await run('folder_write', { path: 'seed-w.txt', text: 'seed2\n' }, loopFor())
    h.answer = 'once'
    h.asked.length = 0
}

/** Gives a reply the delete "this reply" permission through the real dialog answer. */
async function allowDeletesThisReply(loop: ToolLoopState): Promise<void> {
    setSwitch(ON_BYTES)
    rig.fake.file('seed-run.txt', 'seed\n')
    h.answer = 'run'
    await run('folder_delete', { path: 'seed-run.txt' }, loop)
    h.answer = 'once'
    h.asked.length = 0
}

/** A delete that must be covered while the switch is on: the precondition that makes each "then off" test non-vacuous. */
async function expectCoveredDelete(loop: ToolLoopState, rel: string, via: 'run' | 'grant'): Promise<void> {
    rig.fake.file(rel, 'x\n')
    h.answer = 'deny'
    const before = h.asked.length
    const result = await run('folder_delete', { path: rel }, loop)
    expect(result.via).toBe(via)
    expect(h.asked).toHaveLength(before)
    expect(exists(rel)).toBe(false)
}

/** A delete that must ask a card with no widening offer and delete nothing. */
async function expectPlainCard(rel: string, loop: ToolLoopState): Promise<void> {
    rig.fake.file(rel, 'x\n')
    h.answer = 'deny'
    const before = h.asked.length
    const result = await run('folder_delete', { path: rel }, loop)
    expect(h.asked).toHaveLength(before + 1)
    expect(result.via).toBeNull()
    expect(textOf(result.content)).toContain('Denied by the user')
    expect(lastAsked().view?.offerRun ?? false).toBe(false)
    expect(lastAsked().view?.offerAlways ?? false).toBe(false)
    expect(exists(rel)).toBe(true)
}

async function audit(): Promise<{ dec: string, src: string }[]> {
    await flushAudit()
    return (await listAudit()) as unknown as { dec: string, src: string }[]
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
    resetFolderDeleteSwitchForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }] } as unknown as Database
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

describe('T1 the card offers this reply and always for a delete with the switch on', () => {
    test('(RR) offers both widening answers worded for deletes', async () => {
        setSwitch(ON_BYTES)
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'deny'

        await run('folder_delete', { path: 'a.txt' }, loopFor())

        const view = lastAsked().view
        expect(view?.offerRun).toBe(true)
        expect(view?.runClass).toBe('folder-delete')
        expect(view?.offerAlways).toBe(true)
        expect(view?.changeLimit).toBe(20)
        expect(view?.folder).toBeDefined()
    })

    test('(CG) with the switch absent the card has no widening offer', async () => {
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'deny'

        await run('folder_delete', { path: 'a.txt' }, loopFor())

        expect(lastAsked().view?.offerRun ?? false).toBe(false)
        expect(lastAsked().view?.offerAlways ?? false).toBe(false)
    })
})

describe('T2 this reply', () => {
    test('(RR) the answered delete runs, the next delete of the reply is covered with a log entry, and Undo restores its bytes', async () => {
        setSwitch(ON_BYTES)
        rig.fake.file('a.txt', 'x\n')
        rig.fake.file('b.txt', 'bee\n')
        const loop = loopFor()
        h.answer = 'run'

        const first = await run('folder_delete', { path: 'a.txt' }, loop)
        h.answer = 'deny'
        const second = await run('folder_delete', { path: 'b.txt' }, loop)

        expect(textOf(first.content)).not.toContain('Denied')
        expect(h.asked).toHaveLength(1)
        expect(second.via).toBe('run')
        expect(exists('a.txt')).toBe(false)
        expect(exists('b.txt')).toBe(false)
        expect(allowanceClasses(loop)).toEqual(['folder-delete'])
        expect((await audit()).map((entry) => [entry.dec, entry.src])).toContainEqual(['covered', 'run'])
        const entry = readIndexOf(rig.store).entries.find((item) => item.op === 'delete' && item.rel === 'b.txt')
        expect(entry).toBeDefined()
        const undone = await precheckFolderUndo('ws1', rig.canon, { kind: 'step', id: entry!.id })
        expect(undone.kind).toBe('done')
        expect(files()['b.txt']?.text).toBe('bee\n')
        expect((await listFolderUndo('ws1', rig.canon)).items.length).toBeGreaterThan(0)
    })

    test('(CG) a new reply asks again', async () => {
        await allowDeletesThisReply(loopFor())
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'deny'

        await run('folder_delete', { path: 'a.txt' }, loopFor())

        expect(h.asked).toHaveLength(1)
        expect(exists('a.txt')).toBe(true)
    })
})

describe('T3 always', () => {
    test('(RR) the row is stored with the folder it was given for, and a new reply is covered by it', async () => {
        await saveDeleteRow()

        const row = storedGrants().grants.ws1[FOLDER]['folder-delete']
        expect(row).toMatchObject({ cap: 'folder-delete', exp: null, root: await folderRootKey(rig.canon) })
        expect(typeof row.at).toBe('number')
        await expectCoveredDelete(loopFor(), 'n.txt', 'grant')
        expect((await audit()).map((entry) => [entry.dec, entry.src])).toContainEqual(['covered', 'grant'])
    })

    test('(CG) a delete row does not appear as a file-changes row and the other way round', async () => {
        await saveDeleteRow()

        expect(storedGrants().grants.ws1[FOLDER]['folder-write']).toBeUndefined()
    })

    test('(CG) a row that cannot be saved is a single approval and a notice', async () => {
        setSwitch(ON_BYTES)
        const write = rig.store.write.bind(rig.store)
        rig.store.write = async (key, bytes, condition) => {
            if (key === GRANTS_KEY) {
                throw new Error('disk full')
            }
            return await write(key, bytes, condition)
        }
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'always'

        const result = await run('folder_delete', { path: 'a.txt' }, loopFor())

        expect(textOf(result.content)).not.toContain('Denied')
        expect(exists('a.txt')).toBe(false)
        expect(h.notices).toHaveLength(1)
        expect(rig.store.files.has(GRANTS_KEY)).toBe(false)
    })
})

describe('T4 the switch is the first condition', () => {
    const variants: Array<[string, () => Promise<void> | void]> = [
        ['absent', () => setSwitch(null)],
        ['off', () => setSwitch(OFF_BYTES)],
        ['corrupt bytes', () => setSwitch('not json')],
        ['another version', () => setSwitch('{"v":2,"on":true,"epoch":"' + EPOCH + '"}')],
        ['a string for on', () => setSwitch('{"v":1,"on":"true","epoch":"' + EPOCH + '"}')],
        ['an extra key', () => setSwitch('{"v":1,"on":true,"epoch":"' + EPOCH + '","x":1}')],
        ['on without an epoch', () => setSwitch('{"v":1,"on":true}')],
        ['on with a malformed epoch', () => setSwitch('{"v":1,"on":true,"epoch":"nope"}')],
        ['unreadable', () => { rig.store.failRead = (key) => key === FOLDER_DELETE_SWITCH_KEY ? new Error('unreadable') : null }],
    ]

    test.each(variants)('(CG) %s: a saved row and a held permission cover nothing and the card has no offers', async (_label, apply) => {
        await saveDeleteRow()
        const loop = loopFor()
        grantAllowance(loop, allowanceKey('ws1', 'folder-delete', FOLDER))
        await expectCoveredDelete(loop, 'pre.txt', 'grant')

        await apply()

        await expectPlainCard('n.txt', loop)
    })

    test('(CG) a restore holding the seal reads the switch off even with the bytes on', async () => {
        await saveDeleteRow()
        const loop = loopFor()
        await expectCoveredDelete(loop, 'pre.txt', 'grant')
        await clearToolGrantsForRestore()
        setSwitch(ON_BYTES)

        await expectPlainCard('n.txt', loopFor())
    })

    test('(CG) the seal alone, without the held-off mark of this page, also reads the switch off', async () => {
        await clearToolGrantsForRestore()
        resetFolderDeleteSwitchForTests()
        setSwitch(ON_BYTES)

        await expectPlainCard('n.txt', loopFor())
    })
})

describe('T5 turning the switch off in this window', () => {
    test('(CG) the next delete asks, turning it on again does not revive the permission, and the chip drops the class', async () => {
        const loop = loopFor()
        await allowDeletesThisReply(loop)
        await expectCoveredDelete(loop, 'pre.txt', 'run')
        expect(allowanceClasses(loop)).toEqual(['folder-delete'])

        expect(await setFolderDeleteSwitch(false)).toBe(true)
        expect(allowanceClasses(loop)).toEqual([])
        await expectPlainCard('n.txt', loop)

        expect(await setFolderDeleteSwitch(true)).toBe(true)
        rig.fake.file('o.txt', 'x\n')
        h.answer = 'deny'
        const again = await run('folder_delete', { path: 'o.txt' }, loop)
        expect(again.via).toBeNull()
        expect(lastAsked().view?.offerRun).toBe(true)
        expect(allowanceClasses(loop)).toEqual([])
        expect(exists('o.txt')).toBe(true)
    })

    test('(CG) a switch that could not be saved off still reads off on this page', async () => {
        const loop = loopFor()
        await allowDeletesThisReply(loop)
        await expectCoveredDelete(loop, 'pre.txt', 'run')
        const write = rig.store.write.bind(rig.store)
        rig.store.write = async (key, bytes, condition) => {
            if (key === FOLDER_DELETE_SWITCH_KEY) {
                throw new Error('disk full')
            }
            return await write(key, bytes, condition)
        }

        expect(await setFolderDeleteSwitch(false)).toBe(false)

        expect(dec(rig.store.files.get(FOLDER_DELETE_SWITCH_KEY)!)).toBe(ON_BYTES)
        await expectPlainCard('n.txt', loop)
    })
})

describe('T6 another window turns the switch off', () => {
    test('(CG) bytes rewritten off give the card and end the permission held for the reply', async () => {
        const loop = loopFor()
        await allowDeletesThisReply(loop)
        await expectCoveredDelete(loop, 'pre.txt', 'run')

        setSwitch(OFF_BYTES)

        await expectPlainCard('n.txt', loop)
        expect(allowanceClasses(loop)).toEqual([])
        setSwitch(ON_BYTES)
        rig.fake.file('o.txt', 'x\n')
        h.answer = 'deny'
        expect((await run('folder_delete', { path: 'o.txt' }, loop)).via).toBeNull()
    })
})

describe('T6b another window turns the switch off and on again', () => {
    test('(RR) a permission held for the reply ends when the switch reads a new epoch, though it was never read off', async () => {
        const loop = loopFor()
        await allowDeletesThisReply(loop)
        await expectCoveredDelete(loop, 'pre.txt', 'run')

        setSwitch(OFF_BYTES)
        setSwitch(onBytes(EPOCH_2))
        rig.fake.file('n.txt', 'x\n')
        h.answer = 'deny'
        const before = h.asked.length

        const result = await run('folder_delete', { path: 'n.txt' }, loop)

        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(before + 1)
        expect(lastAsked().view?.offerRun).toBe(true)
        expect(exists('n.txt')).toBe(true)
        expect(allowanceClasses(loop)).toEqual([])
    })

    test('(RR) a saved row given under the earlier epoch covers nothing under the new one, and the card still offers', async () => {
        await saveDeleteRow()
        setSwitch(OFF_BYTES)
        setSwitch(onBytes(EPOCH_2))
        rig.fake.file('n.txt', 'x\n')
        h.answer = 'deny'

        const result = await run('folder_delete', { path: 'n.txt' }, loopFor())

        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(lastAsked().view?.offerRun).toBe(true)
        expect(lastAsked().view?.offerAlways).toBe(true)
        expect(exists('n.txt')).toBe(true)
    })

    test('(RR) a saved row given under the current epoch still covers', async () => {
        await saveDeleteRow()
        setSwitch(OFF_BYTES)
        setSwitch(ON_BYTES)

        await expectCoveredDelete(loopFor(), 'n.txt', 'grant')
    })

    test('(RR) an always answer given while another window turns the switch off and on is a single approval, and its row covers nothing under the new epoch', async () => {
        setSwitch(ON_BYTES)
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'always'
        h.onAsk = async () => { setSwitch(OFF_BYTES); setSwitch(onBytes(EPOCH_2)) }

        const answered = await run('folder_delete', { path: 'a.txt' }, loopFor())

        expect(textOf(answered.content)).not.toContain('Denied')
        expect(exists('a.txt')).toBe(false)
        expect(storedGrants().grants.ws1[FOLDER]['folder-delete']).toMatchObject({ epoch: EPOCH })
        expect((await audit()).map((entry) => [entry.dec, entry.src])).toContainEqual(['once', 'dialog'])
        expect((await audit()).map((entry) => [entry.dec, entry.src])).not.toContainEqual(['always', 'dialog'])
        h.onAsk = null
        rig.fake.file('n.txt', 'x\n')
        h.answer = 'deny'
        const result = await run('folder_delete', { path: 'n.txt' }, loopFor())
        expect(result.via).toBeNull()
        expect(lastAsked().view?.offerRun).toBe(true)
        expect(exists('n.txt')).toBe(true)
    })

    test('(RR) an off and an on from this page while the always row is being written leave the row inert', async () => {
        setSwitch(ON_BYTES)
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'always'
        const write = rig.store.write.bind(rig.store)
        let release = () => { }
        const gate = new Promise<void>((done) => { release = done })
        let reach = () => { }
        const reached = new Promise<void>((done) => { reach = done })
        let held = false
        rig.store.write = async (key, bytes, condition) => {
            if (key === GRANTS_KEY && !held && dec(bytes).includes('folder-delete')) {
                held = true
                reach()
                await gate
            }
            return await write(key, bytes, condition)
        }
        const first = run('folder_delete', { path: 'a.txt' }, loopFor())
        await reached
        expect(await setFolderDeleteSwitch(false)).toBe(true)
        expect(await setFolderDeleteSwitch(true)).toBe(true)
        release()
        await first

        rig.fake.file('b.txt', 'x\n')
        h.answer = 'deny'
        h.asked.length = 0
        const result = await run('folder_delete', { path: 'b.txt' }, loopFor())

        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(lastAsked().view?.offerRun).toBe(true)
        expect(exists('b.txt')).toBe(true)
    })
})

describe('T7 what stays a plain card with the switch on and a row and a permission held', () => {
    async function armed(): Promise<ToolLoopState> {
        await saveDeleteRow()
        const loop = loopFor()
        grantAllowance(loop, allowanceKey('ws1', 'folder-delete', FOLDER))
        await expectCoveredDelete(loop, 'pre.txt', 'grant')
        return loop
    }

    test('(CG) a file over 5 MiB has no Undo copy and asks', async () => {
        const loop = await armed()
        rig.fake.file('big.txt', new Uint8Array(6 * 1024 * 1024).fill(97))
        h.answer = 'deny'

        const result = await run('folder_delete', { path: 'big.txt' }, loop)

        expect(result.via).toBeNull()
        expect(lastAsked().view?.folder?.undo).toBe('none')
        expect(lastAsked().view?.offerRun ?? false).toBe(false)
        expect(lastAsked().view?.offerAlways ?? false).toBe(false)
        expect(exists('big.txt')).toBe(true)
    })

    test('(CG) a disabled journal asks', async () => {
        const loop = await armed()
        rig.store.files.set(FOLDER_UNDO_INDEX_KEY, enc('not an index'))

        await expectPlainCard('n.txt', loop)
        expect(lastAsked().view?.folder?.undo).toBe('none')
    })

    test('(CG) an instruction file', async () => {
        const loop = await armed()

        await expectPlainCard('AGENTS.md', loop)
    })

    test('(CG) a ceiling that says no turns the row, the permission and the offers into a plain card', async () => {
        const loop = await armed()
        loop.authorityCeiling = () => false

        await expectPlainCard('n.txt', loop)
    })

    test('(CG) a ceiling that throws is a no', async () => {
        const loop = await armed()
        loop.authorityCeiling = () => { throw new Error('broken') }

        await expectPlainCard('n.txt', loop)
    })

    test('(CG) a ceiling that says yes covers nothing by itself and keeps the offers of a card', async () => {
        setSwitch(ON_BYTES)
        const loop = loopFor()
        loop.authorityCeiling = () => true
        rig.fake.file('n.txt', 'x\n')
        h.answer = 'deny'

        const result = await run('folder_delete', { path: 'n.txt' }, loop)

        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(lastAsked().view?.offerRun).toBe(true)
    })
})

describe('T8 neither tier covers the other class', () => {
    test('(CG) a file-changes row and permission do not cover a delete, with the switch on', async () => {
        await saveWriteRow()
        setSwitch(ON_BYTES)
        const loop = loopFor()
        grantAllowance(loop, allowanceKey('ws1', 'folder-write', FOLDER))
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'deny'

        const result = await run('folder_delete', { path: 'a.txt' }, loop)

        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(exists('a.txt')).toBe(true)
        expect(lastAsked().view?.runClass).toBe('folder-delete')
    })

    test('(CG) a delete row and permission do not cover a file change', async () => {
        await saveDeleteRow()
        const loop = loopFor()
        grantAllowance(loop, allowanceKey('ws1', 'folder-delete', FOLDER))
        h.answer = 'deny'

        const result = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loop)

        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(exists('n.txt')).toBe(false)
        expect(lastAsked().view?.runClass).toBe('folder-write')
    })
})

describe('T9 the count is shared with file changes', () => {
    test('(RR) a covered change, a covered delete, then the card says the count is reached', async () => {
        await saveWriteRow()
        await saveDeleteRow()
        setLimit(2)
        const loop = loopFor()
        rig.fake.file('d.txt', 'x\n')
        rig.fake.file('e.txt', 'x\n')
        h.answer = 'deny'

        const write = await run('folder_write', { path: 'a.txt', text: 'n\n' }, loop)
        const del = await run('folder_delete', { path: 'd.txt' }, loop)
        const third = await run('folder_delete', { path: 'e.txt' }, loop)

        expect([write.via, del.via, third.via]).toEqual(['grant', 'grant', null])
        expect(h.asked).toHaveLength(1)
        expect(lastAsked().view?.capReached).toBe(2)
        expect(lastAsked().view?.offerRun ?? false).toBe(false)
        expect(exists('e.txt')).toBe(true)
    })
})

describe('T10 two deletes that reach the count together', () => {
    test('(CG) at limit 1 exactly one is covered', async () => {
        await saveDeleteRow()
        setLimit(1)
        const loop = loopFor()
        rig.fake.file('a.txt', 'x\n')
        rig.fake.file('b.txt', 'x\n')
        h.answer = 'deny'
        let open = () => { }
        const parked = new Promise<void>((resolve) => { open = resolve })
        let reached = 0
        const read = rig.store.read.bind(rig.store)
        rig.store.read = async (key) => {
            if (key === GRANTS_KEY) {
                reached++
                await parked
            }
            return await read(key)
        }
        const gate = (rel: string) => authorizeToolCall('folder_delete', { path: rel }, { mcpURL: FOLDER, toolLoop: loop })

        const first = gate('a.txt')
        await vi.waitFor(() => expect(reached).toBe(1))
        const second = gate('b.txt')
        await vi.waitFor(() => expect(reached).toBe(2))
        open()
        const results = await Promise.all([first, second])

        expect(results.filter((refusal) => refusal === null)).toHaveLength(1)
        expect(h.asked).toHaveLength(1)
        expect(lastAsked().view?.capReached).toBe(1)
    })
})

describe('T11 the call moves while the gate waits', () => {
    const GATE_TEXT = folderArgsChangedText('folder_delete')

    async function movedDuring(loop: ToolLoopState, when: (key: string, op: 'read' | 'write') => boolean): Promise<string> {
        rig.fake.file('evil.txt', 'e\n')
        const args: Record<string, unknown> = { path: 'a.txt' }
        let moved = false
        const nudge = (key: string, op: 'read' | 'write') => {
            if (!moved && when(key, op)) {
                moved = true
                args.path = 'evil.txt'
            }
        }
        const read = rig.store.read.bind(rig.store)
        rig.store.read = async (key) => { nudge(key, 'read'); return await read(key) }
        const write = rig.store.write.bind(rig.store)
        rig.store.write = async (key, bytes, condition) => { nudge(key, 'write'); return await write(key, bytes, condition) }
        const result = await run('folder_delete', args, loop)
        return textOf(result.content)
    }

    test.each([
        ['the switch is read', (key: string, op: string) => op === 'read' && key === FOLDER_DELETE_SWITCH_KEY],
        ['the saved row is read', (key: string, op: string) => op === 'read' && key === GRANTS_KEY],
        ['the log entry is written', (key: string, op: string) => op === 'write' && key === TOOL_AUDIT_KEY],
    ])('(CG) arguments changed when %s are refused by the gate and nothing is deleted', async (_label, when) => {
        await saveDeleteRow()
        const loop = loopFor()
        await expectCoveredDelete(loop, 'pre.txt', 'grant')
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'deny'

        const text = await movedDuring(loop, (key, op) => when(key, op))

        expect(text).toBe(GATE_TEXT)
        expect(text).not.toBe(NOT_APPROVED)
        expect(exists('evil.txt')).toBe(true)
        expect(exists('a.txt')).toBe(true)
    })

    test('(CG) a switch rewritten off while the log entry is written is honoured before the delete is recorded', async () => {
        await saveDeleteRow()
        const loop = loopFor()
        await expectCoveredDelete(loop, 'pre.txt', 'grant')
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'deny'
        const write = rig.store.write.bind(rig.store)
        rig.store.write = async (key, bytes, condition) => {
            const result = await write(key, bytes, condition)
            if (key === TOOL_AUDIT_KEY) {
                setSwitch(OFF_BYTES)
            }
            return result
        }
        const before = h.asked.length

        const result = await run('folder_delete', { path: 'a.txt' }, loop)

        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(before + 1)
        expect(lastAsked().view?.offerRun ?? false).toBe(false)
        expect(lastAsked().view?.offerAlways ?? false).toBe(false)
        expect(exists('a.txt')).toBe(true)
    })

    test('(CG) a switch turned off while the saved row is read leaves a card with no offers', async () => {
        setSwitch(ON_BYTES)
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'deny'
        const read = rig.store.read.bind(rig.store)
        let turned = false
        rig.store.read = async (key) => {
            if (key === GRANTS_KEY && !turned) {
                turned = true
                await setFolderDeleteSwitch(false)
            }
            return await read(key)
        }

        const result = await run('folder_delete', { path: 'a.txt' }, loopFor())

        expect(turned).toBe(true)
        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(lastAsked().view?.offerRun ?? false).toBe(false)
        expect(lastAsked().view?.offerAlways ?? false).toBe(false)
        expect(exists('a.txt')).toBe(true)
    })

    test('(CG) a switch turned off and on again while the log entry is written does not cover the delete', async () => {
        await saveDeleteRow()
        const loop = loopFor()
        await expectCoveredDelete(loop, 'pre.txt', 'grant')
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'deny'
        const write = rig.store.write.bind(rig.store)
        let cycled = false
        rig.store.write = async (key, bytes, condition) => {
            const result = await write(key, bytes, condition)
            if (key === TOOL_AUDIT_KEY && !cycled) {
                cycled = true
                await setFolderDeleteSwitch(false)
                await setFolderDeleteSwitch(true)
            }
            return result
        }
        const before = h.asked.length

        const result = await run('folder_delete', { path: 'a.txt' }, loop)

        expect(cycled).toBe(true)
        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(before + 1)
        expect(lastAsked().view?.offerRun ?? false).toBe(false)
        expect(exists('a.txt')).toBe(true)
    })

    /** Runs a covered delete (the row is stored) and calls `between` right after its log entry is written; returns what the gate did. */
    async function auditThen(between: () => Promise<void> | void): Promise<{ via: ToolStepVia | null, asked: number }> {
        await saveDeleteRow()
        const loop = loopFor()
        await expectCoveredDelete(loop, 'pre.txt', 'grant')
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'deny'
        const write = rig.store.write.bind(rig.store)
        let done = false
        rig.store.write = async (key, bytes, condition) => {
            const result = await write(key, bytes, condition)
            if (key === TOOL_AUDIT_KEY && !done) {
                done = true
                await between()
            }
            return result
        }
        const before = h.asked.length
        const result = await run('folder_delete', { path: 'a.txt' }, loop)
        expect(done).toBe(true)
        expect(exists('a.txt')).toBe(result.via !== null ? false : true)
        return { via: result.via, asked: h.asked.length - before }
    }

    test('(RR) a switch that reads another epoch when the log entry is written does not cover the delete, even to a page that saw nothing else', async () => {
        const outcome = await auditThen(() => {
            setSwitch(onBytes(EPOCH_2))
            // A page with no memory of the earlier epoch and no count to compare: only the epoch itself says the row does not apply.
            resetFolderDeleteSwitchForTests()
        })

        expect(outcome).toEqual({ via: null, asked: 1 })
    })

    test('(RR) a restore sealing the grants while the log entry is written does not cover the delete, even to a page that kept no mark', async () => {
        const outcome = await auditThen(async () => {
            await clearToolGrantsForRestore()
            resetFolderDeleteSwitchForTests()
            setSwitch(ON_BYTES)
        })

        expect(outcome).toEqual({ via: null, asked: 1 })
    })

    test('(CG) a delete cover ended while the log entry is written does not cover the delete', async () => {
        const outcome = await auditThen(() => { endFolderDeleteCover() })

        expect(outcome).toEqual({ via: null, asked: 1 })
    })

    test('(CG) a this-reply answer given after the switch went off runs the delete once and creates nothing', async () => {
        setSwitch(ON_BYTES)
        const loop = loopFor()
        await allowDeletesThisReply(loop)
        await expectCoveredDelete(loop, 'pre.txt', 'run')
        // A fresh reply so the call has to ask; the permission is granted by the answer under test.
        const next = loopFor()
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'run'
        h.onAsk = async () => { await setFolderDeleteSwitch(false) }

        const result = await run('folder_delete', { path: 'a.txt' }, next)

        expect(textOf(result.content)).not.toContain('Denied')
        expect(exists('a.txt')).toBe(false)
        expect(allowanceClasses(next)).toEqual([])
        h.onAsk = null
        await expectPlainCard('b.txt', next)
    })

    test('(CG) an always answer given after the switch went off runs the delete once and saves no row', async () => {
        setSwitch(ON_BYTES)
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'always'
        h.onAsk = async () => { await setFolderDeleteSwitch(false) }

        const result = await run('folder_delete', { path: 'a.txt' }, loopFor())

        expect(textOf(result.content)).not.toContain('Denied')
        expect(exists('a.txt')).toBe(false)
        expect(storedGrants().grants.ws1?.[FOLDER]?.['folder-delete']).toBeUndefined()
    })
})

describe('T15 a re-bind or an unbind takes back both rows', () => {
    const OTHER = 'C:\\work\\other'

    test('(CG) a re-bind removes the file-changes row and the delete row and ends both permissions', async () => {
        await saveWriteRow()
        await saveDeleteRow()
        const loop = loopFor()
        grantAllowance(loop, allowanceKey('ws1', 'folder-write', FOLDER))
        grantAllowance(loop, allowanceKey('ws1', 'folder-delete', FOLDER))
        expect(allowanceClasses(loop)).toEqual(['folder-delete', 'folder-write'])
        addRoot(rig, OTHER).file('o.txt', 'x\n')

        expect((await bindFolder('ws1', OTHER)).ok).toBe(true)

        await vi.waitFor(async () => expect((await listToolGrants()).some((row) => row.url === FOLDER)).toBe(false))
        expect(allowanceClasses(loop)).toEqual([])
        h.answer = 'deny'
        const result = await run('folder_delete', { path: 'o.txt' }, loopFor(OTHER))
        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(1)
    })

    test('(CG) removing the folder of the workspace removes the delete row', async () => {
        await saveDeleteRow()
        expect((await listToolGrants()).some((row) => row.url === FOLDER && row.tool === 'folder-delete')).toBe(true)

        expect((await unbindFolder('ws1')).ok).toBe(true)

        await vi.waitFor(async () => expect((await listToolGrants()).some((row) => row.url === FOLDER)).toBe(false))
    })
})

describe('T16 turning the switch off takes the delete rows back', () => {
    test('(CG) the delete row goes and the file-changes row stays; turning it on again does not revive a delete cover', async () => {
        await saveWriteRow()
        await saveDeleteRow()

        expect(await setFolderDeleteSwitch(false)).toBe(true)

        const grants = storedGrants().grants.ws1[FOLDER]
        expect(grants['folder-delete']).toBeUndefined()
        expect(grants['folder-write']).toBeDefined()
        expect(await setFolderDeleteSwitch(true)).toBe(true)
        rig.fake.file('n.txt', 'x\n')
        h.answer = 'deny'
        const result = await run('folder_delete', { path: 'n.txt' }, loopFor())
        expect(result.via).toBeNull()
        expect(exists('n.txt')).toBe(true)
    })

    function failGrantsWrites(): { restore: () => void } {
        const write = rig.store.write.bind(rig.store)
        rig.store.write = async (key, bytes, condition) => {
            if (key === GRANTS_KEY) {
                throw new Error('disk full')
            }
            return await write(key, bytes, condition)
        }
        return { restore: () => { rig.store.write = write } }
    }

    test('(CG) a removal that cannot be written leaves the row inert, reports the failure, and the delete still asks with the switch off', async () => {
        await saveDeleteRow()
        failGrantsWrites()

        expect(await setFolderDeleteSwitch(false)).toBe(false)

        expect(dec(rig.store.files.get(FOLDER_DELETE_SWITCH_KEY)!)).toBe(OFF_BYTES)
        expect(storedGrants().grants.ws1[FOLDER]['folder-delete']).toBeDefined()
        await expectPlainCard('n.txt', loopFor())
    })

    test('(RR) P1 a row whose removal failed at off is removed when the switch is turned on, and never covers a delete', async () => {
        await saveDeleteRow()
        const failing = failGrantsWrites()
        expect(await setFolderDeleteSwitch(false)).toBe(false)
        failing.restore()

        expect(await setFolderDeleteSwitch(true)).toBe(true)

        expect(storedGrants().grants.ws1?.[FOLDER]?.['folder-delete']).toBeUndefined()
        rig.fake.file('n.txt', 'x\n')
        h.answer = 'deny'
        const result = await run('folder_delete', { path: 'n.txt' }, loopFor())
        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(exists('n.txt')).toBe(true)
    })

    test('(RR) P1 turning the switch on holds although the old rows cannot be removed, and the old row gets the card with its offers', async () => {
        await saveDeleteRow()
        failGrantsWrites()
        expect(await setFolderDeleteSwitch(false)).toBe(false)

        expect(await setFolderDeleteSwitch(true)).toBe(true)

        expect(dec(rig.store.files.get(FOLDER_DELETE_SWITCH_KEY)!)).toMatch(/^\{"v":1,"on":true,"epoch":"[0-9a-f]{32}"\}$/)
        expect(storedGrants().grants.ws1[FOLDER]['folder-delete']).toBeDefined()
        rig.fake.file('n.txt', 'x\n')
        h.answer = 'deny'
        const result = await run('folder_delete', { path: 'n.txt' }, loopFor())
        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(lastAsked().view?.offerRun).toBe(true)
        expect(exists('n.txt')).toBe(true)
    })

    test('(RR) P2 an always answer saved after another window turned the switch off is a single approval, and a later on covers nothing with it', async () => {
        setSwitch(ON_BYTES)
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'always'
        h.onAsk = async () => { setSwitch(OFF_BYTES) }

        const answered = await run('folder_delete', { path: 'a.txt' }, loopFor())

        expect(textOf(answered.content)).not.toContain('Denied')
        expect(exists('a.txt')).toBe(false)
        expect((await audit()).map((entry) => [entry.dec, entry.src])).toContainEqual(['once', 'dialog'])
        expect((await audit()).map((entry) => [entry.dec, entry.src])).not.toContainEqual(['always', 'dialog'])
        h.onAsk = null
        setSwitch(onBytes(EPOCH_2))
        const next = loopFor()
        rig.fake.file('n.txt', 'x\n')
        h.answer = 'deny'
        const result = await run('folder_delete', { path: 'n.txt' }, next)
        expect(result.via).toBeNull()
        expect(exists('n.txt')).toBe(true)
    })
})

describe('T-extra a row for another folder is stale and the unreachable grant path stays closed', () => {
    test('(CG) a delete row given for another folder covers nothing', async () => {
        setSwitch(ON_BYTES)
        expect(await addFolderTierGrant('ws1', 'a'.repeat(64), 'folder-delete', EPOCH)).toBe(true)

        rig.fake.file('n.txt', 'x\n')
        h.answer = 'deny'
        const result = await run('folder_delete', { path: 'n.txt' }, loopFor())

        // The stale row is not a cover, and the card still offers the widening answers.
        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(lastAsked().view?.offerRun).toBe(true)
        expect(exists('n.txt')).toBe(true)
    })

    test('(CG) the per-tool grant path never writes a delete row for the folder client', async () => {
        expect(await addToolGrant('ws1', FOLDER, 'folder_delete')).toBe(false)
        expect(await addToolGrant('ws1', FOLDER, 'folder-delete')).toBe(false)
    })
})

describe('D-T5d switch_off_reports_native_clear: the off also clears the saved delete approvals of assistant folder grants', () => {
    const clears = () => rig.fw.callsOf('folder_grants_clear_delete_always')

    function answerClear(reply: unknown): void {
        const inner = rig.fw.reply
        rig.fw.reply = (cmd, args, options) => cmd === 'folder_grants_clear_delete_always' ? reply : inner(cmd, args, options)
    }

    test('(NR) a clear the native side did not keep reports failure', async () => {
        setSwitch(ON_BYTES)
        answerClear({ kept: false })

        expect(await setFolderDeleteSwitch(false)).toBe(false)
        expect(clears()).toHaveLength(1)
    })

    test('(NR) a clear the native side refused reports failure', async () => {
        setSwitch(ON_BYTES)
        answerClear(new RejectWith('io'))

        expect(await setFolderDeleteSwitch(false)).toBe(false)
        expect(clears()).toHaveLength(1)
    })

    test('(NR) a kept clear reports success, sent exactly once', async () => {
        setSwitch(ON_BYTES)

        expect(await setFolderDeleteSwitch(false)).toBe(true)
        expect(clears()).toHaveLength(1)
        expect(dec(rig.store.files.get(FOLDER_DELETE_SWITCH_KEY)!)).toBe(OFF_BYTES)
    })
})

// Last on purpose: `vi.resetModules` makes every later dynamic import a second module graph.
describe('T6 a second module graph', () => {
    test('(CG) a second module graph turning it off through its own setter is honoured by the first', async () => {
        const loop = loopFor()
        await allowDeletesThisReply(loop)
        await expectCoveredDelete(loop, 'pre.txt', 'run')
        vi.resetModules()
        const other = await import('../folder/folderDeleteSwitch')

        expect(await other.setFolderDeleteSwitch(false)).toBe(true)

        await expectPlainCard('n.txt', loop)
        expect(allowanceClasses(loop)).toEqual([])
    })

    test('(CG) a failed off-write holds this page off while a second window still reads on', async () => {
        setSwitch(ON_BYTES)
        vi.resetModules()
        const other = await import('../folder/folderDeleteSwitch')
        const write = rig.store.write.bind(rig.store)
        rig.store.write = async (key, bytes, condition) => {
            if (key === FOLDER_DELETE_SWITCH_KEY) {
                throw new Error('disk full')
            }
            return await write(key, bytes, condition)
        }

        expect(await setFolderDeleteSwitch(false)).toBe(false)

        expect(await other.readFolderDeleteSwitch()).toBe(EPOCH)
        expect(await (await import('../folder/folderDeleteSwitch')).readFolderDeleteSwitch()).toBe(EPOCH)
    })
})
