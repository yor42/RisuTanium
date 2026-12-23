// @vitest-environment happy-dom
/**
 * The folder client's own check of an automatic-create binding (E-T5l): a binding carrying `auto: true` that the gate would never
 * build is refused with no native call, whoever recorded it. The binding is recorded by hand here, as a caller that skips the
 * gate would. The real client, write path and stateful native fake run; there is no dialog.
 *
 * (G) = regression reproducer, red on a client that ignores `auto`. (C) = compatibility guard, passes before and after.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { newToolLoop, type ToolLoopGrantEntry, type ToolLoopState } from '../../request/toolLoop'
import type { RPCToolCallContent } from '../mcplib'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))

import { DBState } from 'src/ts/stores.svelte'
import { FolderClient } from '../folderclient'
import { settleFolderJournalForTests } from '../folder/folderUndo'
import { FOLDER_AUTO_CREATE_REFUSED_TEXT, folderArgsJson, folderWriteCodeContent, recordFolderApproval, type FolderBinding } from '../folder/folderApproval'
import { autoCreateRemaining } from '../folder/folderAutoCreate'
import { NOT_APPROVED } from '../risuaccess/approvalBinding'
import { createRig, sha, type Rig } from '../folder/tests/folderUndoRig'
import type { FolderRight } from '../folder/folderRights'

const A = 'a'.repeat(32)
const GA = 'a1'.repeat(16)
const ROOT_KEY = 'k'.repeat(64)
const ALL: FolderRight[] = ['discover', 'read', 'create', 'modify', 'move', 'delete']
const enc = (text: string) => new TextEncoder().encode(text)

let rig: Rig

function entry(over: Partial<ToolLoopGrantEntry> = {}): ToolLoopGrantEntry {
    return { alias: 'docs', grant: GA, handle: A, rights: ALL, rootKey: ROOT_KEY, sub: { kind: 'assistant', id: 'asst1' }, duration: 'session', auto: 2, ...over }
}

function loopOf(grant: ToolLoopGrantEntry): ToolLoopState {
    const loop = newToolLoop(null)
    loop.grants = { run: 'run1', entries: [grant] }
    return loop
}

/** The binding of a create of `n1.txt`, as the gate's preview builds it, with `auto: true` unless `over` says otherwise. */
function createBinding(args: unknown, over: Partial<FolderBinding> = {}): FolderBinding {
    return {
        tool: 'folder_write', op: 'create', rels: ['n1.txt'], rootKey: ROOT_KEY, alias: 'docs', handle: A, argsJson: folderArgsJson(args) as string,
        preHash: 'absent', preImage: enc(''), preSize: null, preMode: null, afterBytes: enc('hi\n'), undo: 'keep', inPlaceRoot: false, replacements: null,
        auto: true, ...over,
    }
}

const textOf = (content: RPCToolCallContent[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('')
const sentWrites = () => rig.sent.filter((call) => call.cmd === 'folder_write')

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    DBState.db = { utilityAssistants: [{ v: 1, id: 'asst1', presetId: 'p1' }] } as unknown as Database
    rig = createRig(h)
    rig.fake.grant(A, { rights: ALL, auto: 2 }).file('a.txt', 'x\n')
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(async () => {
    await settleFolderJournalForTests()
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

async function callWith(args: unknown, binding: FolderBinding, grant: ToolLoopGrantEntry): Promise<RPCToolCallContent[]> {
    recordFolderApproval(args, binding)
    return await new FolderClient().callTool('folder_write', args, { toolLoop: loopOf(grant) })
}

describe('E-T5l client_refuses_hand_recorded_auto_binding_outside_rule', () => {
    test('(G) control: a create binding of an armed Session grant with an Undo copy writes and sends auto: true', async () => {
        const args = { folder: 'docs', path: 'n1.txt', text: 'hi\n' }

        const result = await callWith(args, createBinding(args), entry())

        expect(textOf(result)).toContain('n1.txt')
        expect(sentWrites()).toHaveLength(1)
        expect(sentWrites()[0].fields.auto).toBe(true)
        expect(rig.fake.autoRemaining(A)).toBe(1)
    })

    test('(G) a replace binding that carries auto is refused with no native write', async () => {
        const args = { folder: 'docs', path: 'a.txt', text: 'y\n' }
        const binding = createBinding(args, { op: 'replace', rels: ['a.txt'], preHash: sha('x\n'), preImage: enc('x\n'), preSize: 2, afterBytes: enc('y\n') })

        const result = await callWith(args, binding, entry())

        expect(textOf(result)).toBe(NOT_APPROVED)
        expect(sentWrites()).toHaveLength(0)
        expect(rig.fake.dump().files['a.txt'].text).toBe('x\n')
    })

    test('(G) a binding with no Undo copy that carries auto is refused with no native write', async () => {
        const args = { folder: 'docs', path: 'n1.txt', text: 'hi\n' }

        const result = await callWith(args, createBinding(args, { undo: 'no-copy' }), entry())

        expect(textOf(result)).toBe(NOT_APPROVED)
        expect(sentWrites()).toHaveLength(0)
    })

    test('(G) an entry that was not armed refuses a binding that carries auto', async () => {
        const args = { folder: 'docs', path: 'n1.txt', text: 'hi\n' }

        for (const auto of [null, undefined]) {
            const result = await callWith(args, createBinding(args), entry({ auto }))
            expect(textOf(result)).toBe(NOT_APPROVED)
        }

        expect(sentWrites()).toHaveLength(0)
    })

    test('(C) a native answer other than invalid to an auto write is handled as for any write: its own text, and the entry is not halted', async () => {
        const args = { folder: 'docs', path: 'n1.txt', text: 'hi\n' }
        const grant = entry()
        // The file appeared natively after the page's preview: the guarded write answers `changed`, not `invalid`.
        rig.fake.file('n1.txt', 'appeared\n')

        const result = await callWith(args, createBinding(args), grant)

        expect(textOf(result)).toBe(textOf(folderWriteCodeContent('folder_write', 'changed')))
        expect(textOf(result)).not.toBe(FOLDER_AUTO_CREATE_REFUSED_TEXT)
        expect(autoCreateRemaining(grant)).toBe(2)
        expect(rig.fake.dump().files['n1.txt'].text).toBe('appeared\n')
    })

    test('(C) a Once entry refuses a binding that carries auto; the client already refuses a Once grant with an Undo copy', async () => {
        const args = { folder: 'docs', path: 'n1.txt', text: 'hi\n' }

        const result = await callWith(args, createBinding(args), entry({ duration: 'once' }))

        expect(textOf(result)).toBe(NOT_APPROVED)
        expect(sentWrites()).toHaveLength(0)
    })
})
