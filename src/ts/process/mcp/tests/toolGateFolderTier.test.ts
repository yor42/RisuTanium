// @vitest-environment happy-dom
/**
 * The file-changes tier of a workspace folder (#2411): "allow for this reply" and a saved "always" cover a change that has an
 * Undo copy and is not runnable, up to a per-reply count; everything else keeps its card. The gate, the grants store, the
 * allowance, the consent, the journal and the folder client are the real ones over the stateful write fake; the dialog is a spy.
 * Rows are written only by the real writer or the real dialog answer.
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
import { addFolderTierGrant, listToolGrants, resetToolGrantsForTests, revokeAllToolGrants, revokeToolGrant } from '../toolGrants'
import { endFolderDeleteCover, FOLDER_DELETE_SWITCH_KEY, resetFolderDeleteSwitchForTests } from '../folder/folderDeleteSwitch'
import { allowanceClasses, allowanceKey, grantAllowance } from '../toolAllowance.svelte'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { flushAudit, listAudit, resetToolAuditForTests, TOOL_AUDIT_KEY } from '../toolAudit'
import { FolderClient } from '../folderclient'
import { bindFolder, unbindFolder } from '../folder/folderConsent'
import { folderRootKey, settleFolderJournalForTests } from '../folder/folderUndo'
import { FOLDER_UNDO_INDEX_KEY } from '../folder/folderUndoPlan'
import { folderArgsChangedText } from '../folder/folderApproval'
import { NOT_APPROVED } from '../risuaccess/approvalBinding'
import { addRoot, createRig, readIndexOf, type Rig } from '../folder/tests/folderUndoRig'

const FOLDER = 'internal:folder'
const ALL_TOOLS = ['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete']
const GRANTS_KEY = 'consent/workspace-tool-grants.json'
const LIMIT_KEY = 'consent/folder-change-limit.json'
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
const wireWrites = () => rig.fw.callsOf('folder_write')
const lastAsked = () => h.asked[h.asked.length - 1]

function storedGrants(): { grants: Record<string, Record<string, Record<string, Record<string, unknown>>>> } {
    return JSON.parse(dec(rig.store.files.get(GRANTS_KEY) ?? enc('{"v":2,"grants":{}}')))
}

function setLimit(limit: number): void {
    rig.store.files.set(LIMIT_KEY, enc(JSON.stringify({ v: 1, limit })))
}

/** Answers "always" on one call of a throwaway reply, so the saved row is the one the dialog path really writes. */
async function saveAlwaysRow(): Promise<void> {
    rig.fake.file('seed.txt', 'seed\n')
    h.answer = 'always'
    await run('folder_write', { path: 'seed.txt', text: 'seed2\n' }, loopFor())
    h.answer = 'once'
    h.asked.length = 0
}

/** Gives a reply the "this reply" permission through the real dialog answer. */
async function allowThisReply(loop: ToolLoopState): Promise<void> {
    rig.fake.file('seed-run.txt', 'seed\n')
    h.answer = 'run'
    await run('folder_write', { path: 'seed-run.txt', text: 'seed2\n' }, loop)
    h.answer = 'once'
    h.asked.length = 0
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

describe('T1 the card offers this reply and always for a change', () => {
    test.each([
        ['folder_write', { path: 'a.txt', text: 'y\n' }],
        ['folder_edit', { path: 'a.txt', old_text: 'x', new_text: 'y' }],
        ['folder_move', { from: 'a.txt', to: 'moved.txt' }],
    ])('(RR) %s offers both widening answers worded for file changes', async (name, args) => {
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'deny'

        await run(name, { ...args }, loopFor())

        const view = lastAsked().view
        expect(view?.offerRun).toBe(true)
        expect(view?.runClass).toBe('folder-write')
        expect(view?.offerAlways).toBe(true)
        expect(view?.changeLimit).toBe(20)
        expect(view?.folder).toBeDefined()
    })
})

describe('T2 this reply', () => {
    test('(RR) the answered call writes, and the next change of the reply runs with no card, with Undo and a log entry', async () => {
        rig.fake.file('a.txt', 'x\n')
        const loop = loopFor()
        h.answer = 'run'

        const first = await run('folder_write', { path: 'a.txt', text: 'y\n' }, loop)
        h.answer = 'deny'
        const second = await run('folder_write', { path: 'b.txt', text: 'new\n' }, loop)

        expect(textOf(first.content)).not.toContain('Denied')
        expect(h.asked).toHaveLength(1)
        expect(second.via).toBe('run')
        expect(rig.fake.dump().files['a.txt'].text).toBe('y\n')
        expect(rig.fake.dump().files['b.txt'].text).toBe('new\n')
        expect(readIndexOf(rig.store).entries).toHaveLength(2)
        expect((await audit()).map((entry) => [entry.dec, entry.src])).toContainEqual(['covered', 'run'])
        expect(allowanceClasses(loop)).toEqual(['folder-write'])
    })

    test('(CG) a new reply asks again', async () => {
        rig.fake.file('a.txt', 'x\n')
        await allowThisReply(loopFor())
        h.answer = 'deny'

        await run('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor())

        expect(h.asked).toHaveLength(1)
    })
})

describe('T3 always', () => {
    test('(RR) the row is stored with the folder it was given for, and a new reply is covered by it', async () => {
        await saveAlwaysRow()

        const row = storedGrants().grants.ws1[FOLDER]['folder-write']
        expect(row).toMatchObject({ cap: 'folder-write', exp: null, root: await folderRootKey(rig.canon) })
        expect(typeof row.at).toBe('number')
        h.answer = 'deny'
        const covered = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loopFor())

        expect(covered.via).toBe('grant')
        expect(h.asked).toHaveLength(0)
        expect(rig.fake.dump().files['n.txt'].text).toBe('n\n')
        expect((await audit()).map((entry) => [entry.dec, entry.src])).toContainEqual(['covered', 'grant'])
    })

    test('(RR) a row that cannot be saved is a single approval and a notice', async () => {
        const write = rig.store.write.bind(rig.store)
        rig.store.write = async (key, bytes, condition) => {
            if (key === GRANTS_KEY) {
                throw new Error('disk full')
            }
            return await write(key, bytes, condition)
        }
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'always'

        const result = await run('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor())

        expect(textOf(result.content)).not.toContain('Denied')
        expect(rig.fake.dump().files['a.txt'].text).toBe('y\n')
        expect(h.notices).toHaveLength(1)
        expect(rig.store.files.has(GRANTS_KEY)).toBe(false)
    })
})

describe('T4 what stays a card with a row and an allowance held', () => {
    /** One reply that holds the saved row and the this-reply permission. */
    async function armed(): Promise<ToolLoopState> {
        await saveAlwaysRow()
        const loop = loopFor()
        grantAllowance(loop, allowanceKey('ws1', 'folder-write', FOLDER))
        h.answer = 'deny'
        return loop
    }

    async function expectPlainCard(name: string, args: unknown, loop: ToolLoopState): Promise<void> {
        const before = h.asked.length
        const written = wireWrites().length
        const result = await run(name, args, loop)
        expect(h.asked).toHaveLength(before + 1)
        expect(result.via).toBeNull()
        expect(textOf(result.content)).toContain('Denied by the user')
        expect(lastAsked().view?.offerRun ?? false).toBe(false)
        expect(lastAsked().view?.offerAlways ?? false).toBe(false)
        expect(wireWrites()).toHaveLength(written)
    }

    test.each([
        ['a .bat file', 'x.bat', 'echo hi\n'],
        ['a .ps1 file', 'x.ps1', 'Write-Host hi\n'],
        ['a .url shortcut', 'x.url', '[InternetShortcut]\n'],
        ['a .jar name', 'x.jar', 'text\n'],
        ['a leaf spelled in capitals', 'RUN.BAT', 'echo hi\n'],
    ])('(CG) a create of %s', async (_label, rel, text) => {
        const loop = await armed()
        const row = storedGrants().grants.ws1[FOLDER]['folder-write']
        expect(row).toBeDefined()

        await expectPlainCard('folder_write', { path: rel, text }, loop)
    })

    test('(CG) a file with an execute bit', async () => {
        rig.fake.file('tool', 'echo\n', { perm: 0o755 })
        const loop = await armed()
        expect(storedGrants().grants.ws1[FOLDER]['folder-write']).toBeDefined()

        await expectPlainCard('folder_edit', { path: 'tool', old_text: 'echo', new_text: 'ls' }, loop)
    })

    test('(CG) a new file that starts with a shebang', async () => {
        const loop = await armed()
        expect(storedGrants().grants.ws1[FOLDER]['folder-write']).toBeDefined()

        await expectPlainCard('folder_write', { path: 'tool', text: '#!/bin/sh\necho\n' }, loop)
    })

    test('(CG) a move to a runnable name', async () => {
        rig.fake.file('a.txt', 'x\n')
        const loop = await armed()
        expect(storedGrants().grants.ws1[FOLDER]['folder-write']).toBeDefined()

        await expectPlainCard('folder_move', { from: 'a.txt', to: 'a.bat' }, loop)
    })

    test('(CG) an instruction file', async () => {
        const loop = await armed()
        expect(storedGrants().grants.ws1[FOLDER]['folder-write']).toBeDefined()

        await expectPlainCard('folder_write', { path: 'AGENTS.md', text: 'rules\n' }, loop)
    })

    test('(CG) a move of a file over 5 MiB has no Undo copy and asks', async () => {
        rig.fake.file('big.txt', new Uint8Array(6 * 1024 * 1024).fill(97))
        const loop = await armed()
        expect(storedGrants().grants.ws1[FOLDER]['folder-write']).toBeDefined()

        await expectPlainCard('folder_move', { from: 'big.txt', to: 'big2.txt' }, loop)
        expect(lastAsked().view?.folder?.undo).toBe('none')
    })

    test('(CG) a disabled journal asks', async () => {
        const loop = await armed()
        expect(storedGrants().grants.ws1[FOLDER]['folder-write']).toBeDefined()
        rig.store.files.set(FOLDER_UNDO_INDEX_KEY, enc('not an index'))

        await expectPlainCard('folder_write', { path: 'n.txt', text: 'n\n' }, loop)
        expect(lastAsked().view?.folder?.undo).toBe('none')
    })

    test('(CG) a delete asks, whatever file changes are allowed', async () => {
        rig.fake.file('a.txt', 'x\n')
        const loop = await armed()
        expect(storedGrants().grants.ws1[FOLDER]['folder-write']).toBeDefined()

        await expectPlainCard('folder_delete', { path: 'a.txt' }, loop)
    })
})

describe('T5 the count of one reply', () => {
    test('(RR) the limit covers that many changes, then the card says why, and a new reply covers again', async () => {
        await saveAlwaysRow()
        setLimit(2)
        const loop = loopFor()
        h.answer = 'deny'

        const results = []
        for (const rel of ['a.txt', 'b.txt', 'c.txt']) {
            results.push(await run('folder_write', { path: rel, text: 'n\n' }, loop))
        }

        expect(results.map((result) => result.via)).toEqual(['grant', 'grant', null])
        expect(h.asked).toHaveLength(1)
        expect(lastAsked().view?.capReached).toBe(2)
        expect(lastAsked().view?.offerRun ?? false).toBe(false)
        expect(lastAsked().view?.offerAlways ?? false).toBe(false)
        const next = await run('folder_write', { path: 'd.txt', text: 'n\n' }, loopFor())
        expect(next.via).toBe('grant')
    })

    test('(RR) this-reply covers count too, and the card answered by the dialog does not', async () => {
        setLimit(2)
        rig.fake.file('a.txt', 'x\n')
        const loop = loopFor()
        h.answer = 'run'
        await run('folder_write', { path: 'a.txt', text: 'y\n' }, loop)
        h.answer = 'deny'

        const results = []
        for (const rel of ['b.txt', 'c.txt', 'd.txt']) {
            results.push(await run('folder_write', { path: rel, text: 'n\n' }, loop))
        }

        expect(results.map((result) => result.via)).toEqual(['run', 'run', null])
        expect(lastAsked().view?.capReached).toBe(2)
    })

    test('(CG) two calls that reach the count together at limit 1 cover exactly one', async () => {
        await saveAlwaysRow()
        setLimit(1)
        const loop = loopFor()
        h.answer = 'deny'
        // Both calls park at their read of the saved row and are released together, so both reach the reservation in the same turn.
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
        const gate = (rel: string) => authorizeToolCall('folder_write', { path: rel, text: 'n\n' }, { mcpURL: FOLDER, toolLoop: loop })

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
    test('(CG) the count of one reply is not the count of another', async () => {
        await saveAlwaysRow()
        setLimit(1)
        h.answer = 'deny'
        const first = loopFor()
        const second = loopFor()

        const a = await run('folder_write', { path: 'a.txt', text: 'n\n' }, first)
        const b = await run('folder_write', { path: 'b.txt', text: 'n\n' }, second)
        const c = await run('folder_write', { path: 'c.txt', text: 'n\n' }, first)

        expect([a.via, b.via, c.via]).toEqual(['grant', 'grant', null])
    })
})

describe('T7 a revoke ends the cover', () => {
    test('(CG) revoking the saved row ends the permission held for the reply and the chip', async () => {
        await saveAlwaysRow()
        const loop = loopFor()
        grantAllowance(loop, allowanceKey('ws1', 'folder-write', FOLDER))
        expect(allowanceClasses(loop)).toEqual(['folder-write'])

        expect(await revokeToolGrant('ws1', FOLDER, 'folder-write')).toBe(true)
        h.answer = 'deny'
        const next = await run('folder_write', { path: 'a.txt', text: 'n\n' }, loop)

        expect(next.via).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(allowanceClasses(loop)).toEqual([])
    })

    test('(CG) revoke all ends the permission held for the reply', async () => {
        const loop = loopFor()
        await allowThisReply(loop)
        h.answer = 'deny'

        await revokeAllToolGrants()
        const next = await run('folder_write', { path: 'a.txt', text: 'n\n' }, loop)

        expect(next.via).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(allowanceClasses(loop)).toEqual([])
    })
})

describe('T8 and T9 another folder ends the row', () => {
    const OTHER = 'C:\\work\\other'

    test('(CG) a re-bind removes the row and the new folder asks', async () => {
        await saveAlwaysRow()
        expect((await listToolGrants()).some((row) => row.url === FOLDER)).toBe(true)
        const other = addRoot(rig, OTHER)
        other.file('o.txt', 'x\n')

        expect((await bindFolder('ws1', OTHER)).ok).toBe(true)
        await vi.waitFor(async () => expect((await listToolGrants()).some((row) => row.url === FOLDER)).toBe(false))
        h.answer = 'deny'
        const result = await run('folder_write', { path: 'o.txt', text: 'y\n' }, loopFor(OTHER))

        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(1)
    })

    test('(CG) removing the folder of the workspace removes the row', async () => {
        await saveAlwaysRow()
        expect((await listToolGrants()).some((row) => row.url === FOLDER)).toBe(true)

        expect((await unbindFolder('ws1')).ok).toBe(true)

        await vi.waitFor(async () => expect((await listToolGrants()).some((row) => row.url === FOLDER)).toBe(false))
    })
    test('(CG) a removal that cannot be written keeps the row, and the other folder still asks', async () => {
        await saveAlwaysRow()
        const other = addRoot(rig, OTHER)
        other.file('o.txt', 'x\n')
        const write = rig.store.write.bind(rig.store)
        rig.store.write = async (key, bytes, condition) => {
            if (key === GRANTS_KEY) {
                throw new Error('disk full')
            }
            return await write(key, bytes, condition)
        }

        expect((await bindFolder('ws1', OTHER)).ok).toBe(true)
        await settleFolderJournalForTests()
        h.answer = 'deny'
        const result = await run('folder_write', { path: 'o.txt', text: 'y\n' }, loopFor(OTHER))

        expect(storedGrants().grants.ws1[FOLDER]['folder-write']).toBeDefined()
        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(1)
    })
})

describe('T10 arguments that move while the gate waits', () => {
    const GATE_TEXT = folderArgsChangedText('folder_write')

    /** Runs a covered call whose arguments are changed by the first store read or write `when` names. */
    async function movedDuring(loop: ToolLoopState, when: (key: string, op: 'read' | 'write') => boolean): Promise<{ text: string, args: Record<string, unknown> }> {
        const args: Record<string, unknown> = { path: 'a.txt', text: 'n\n' }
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
        const result = await run('folder_write', args, loop)
        return { text: textOf(result.content), args }
    }

    test.each([
        ['the saved row is read', (key: string, op: string) => op === 'read' && key === GRANTS_KEY],
        ['the limit is read', (key: string, op: string) => op === 'read' && key === LIMIT_KEY],
    ])('(CG) arguments changed when %s are refused by the gate, nothing is written and the reply keeps its slot', async (_label, when) => {
        await saveAlwaysRow()
        setLimit(1)
        h.answer = 'deny'
        const loop = loopFor()
        const before = wireWrites().length

        const { text } = await movedDuring(loop, (key, op) => when(key, op))

        expect(text).toBe(GATE_TEXT)
        expect(text).not.toBe(NOT_APPROVED)
        expect(wireWrites()).toHaveLength(before)
        expect(rig.fake.dump().files['evil.txt']).toBeUndefined()
        const next = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loop)
        expect(next.via).toBe('grant')
    })

    test('(CG) arguments changed when the log entry is written are refused by the gate and nothing is written', async () => {
        await saveAlwaysRow()
        setLimit(5)
        h.answer = 'deny'
        const before = wireWrites().length

        const { text } = await movedDuring(loopFor(), (key, op) => op === 'write' && key === TOOL_AUDIT_KEY)

        expect(text).toBe(GATE_TEXT)
        expect(text).not.toBe(NOT_APPROVED)
        expect(wireWrites()).toHaveLength(before)
        expect(rig.fake.dump().files['evil.txt']).toBeUndefined()
    })

    test('(CG) arguments changed while a card that nothing covers waits for its reads are refused, and no card is asked', async () => {
        h.answer = 'deny'

        const { text } = await movedDuring(loopFor(), (key, op) => op === 'read' && key === LIMIT_KEY)

        expect(text).toBe(GATE_TEXT)
        expect(h.asked).toHaveLength(0)
        expect(wireWrites()).toHaveLength(0)
    })
})
describe('T11 a covered call is bound to its own arguments object', () => {
    test('(CG) a JSON-equal clone given to the client is not approved', async () => {
        await saveAlwaysRow()
        const args = { path: 'n.txt', text: 'n\n' }
        const loop = loopFor()
        expect(await authorizeToolCall('folder_write', args, { mcpURL: FOLDER, toolLoop: loop })).toBeNull()

        const result = await new FolderClient().callTool('folder_write', { ...args }, { toolLoop: loop })

        expect(textOf(result)).toBe(NOT_APPROVED)
        expect(rig.fake.dump().files['n.txt']).toBeUndefined()
    })
})

describe('T12 only the folder tier covers a folder change', () => {
    test('(CG) a workspace-write permission does not cover a folder write', async () => {
        const loop = loopFor()
        grantAllowance(loop, allowanceKey('ws1', 'workspace-write'))
        h.answer = 'deny'

        const result = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loop)

        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(1)
    })
})

describe('T13 the authority ceiling only narrows', () => {
    test('(CG) a ceiling that says no turns a saved row and the offers into a plain card', async () => {
        await saveAlwaysRow()
        const loop = loopFor()
        loop.authorityCeiling = () => false
        h.answer = 'deny'

        const result = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loop)

        expect(result.via).toBeNull()
        expect(lastAsked().view?.offerRun ?? false).toBe(false)
        expect(lastAsked().view?.offerAlways ?? false).toBe(false)
    })

    test('(CG) a ceiling that says yes covers nothing by itself', async () => {
        const loop = loopFor()
        loop.authorityCeiling = () => true
        h.answer = 'deny'

        const result = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loop)

        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(1)
    })

    test('(CG) a ceiling that throws is a no', async () => {
        await saveAlwaysRow()
        const loop = loopFor()
        loop.authorityCeiling = () => { throw new Error('broken') }
        h.answer = 'deny'

        const result = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loop)

        expect(result.via).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(lastAsked().view?.offerRun ?? false).toBe(false)
    })
})

describe('D-C2 a stale delete row of a workspace folder is logged however the switch moves meanwhile', () => {
    test('(CG) root_stale_entry_survives_switch_generation_move: the stale row is logged once though the switch generation moved while the row was read', async () => {
        const epochOne = '0123456789abcdef0123456789abcdef'
        const epochTwo = 'fedcba9876543210fedcba9876543210'
        rig.store.files.set(FOLDER_DELETE_SWITCH_KEY, enc(JSON.stringify({ v: 1, on: true, epoch: epochTwo })))
        expect(await addFolderTierGrant('ws1', await folderRootKey(rig.canon), 'folder-delete', epochOne)).toBe(true)
        rig.fake.file('n.txt', 'x\n')
        const read = rig.store.read.bind(rig.store)
        let moved = 0
        rig.store.read = async (key) => {
            if (key === GRANTS_KEY) {
                moved++
                endFolderDeleteCover()
            }
            return await read(key)
        }
        h.answer = 'deny'

        await run('folder_delete', { path: 'n.txt' }, loopFor())

        expect(moved).toBeGreaterThan(0)
        expect((await audit()).filter((entry) => entry.dec === 'expired' && (entry as { tool?: string }).tool === 'folder_delete')).toHaveLength(1)
    })
})
