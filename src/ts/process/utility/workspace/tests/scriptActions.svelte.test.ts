/**
 * The seams of the Scripts section: approve the shown script, revoke, reset and the row table. Entries come from the real
 * `addScript` and `updateScript`, approvals from the real `approveScript`, over an in-memory byte store and the real page
 * storage mode. Raw bytes and raw entry edits are used only for what this build cannot write: a newer or damaged approvals
 * file, a held, reserved, newer or corrupt entry, a newer or damaged block.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))

import { DBState } from 'src/ts/stores.svelte'
import { draftFromScript, draftToScriptDraft } from 'src/lib/Utility/scriptForm'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import {
    clearScriptApprovalsForRestore,
    lookupScriptApproval,
    resetScriptApprovalsForTests,
    SCRIPT_APPROVALS_KEY,
    type ScriptApprovalsView,
} from '../../../mcp/scriptApprovals'
import {
    approveShownScript,
    resetScriptApprovals,
    revokeScript,
    scriptRowsOf,
    scriptsSpace,
    type ScriptRow,
    type ScriptRowsInput,
} from '../scriptActions'
import { readScripts, scriptHash, SCRIPT_LIMITS, SCRIPTS_BYTES_MAX, type Script, type ScriptDraft } from '../scriptRecords'
import { addScript, updateScript } from '../workspaceConfig'

const WS = 'w'
const DRAFT: ScriptDraft = {
    name: 'add_two',
    description: 'Adds two numbers.',
    input: { type: 'object', properties: { a: { type: 'integer' }, b: { type: 'integer' } }, required: ['a', 'b'] },
    source: 'local args = ...\nreturn tostring(args.a + args.b)',
}

let store: MemoryByteStore

type StoredScripts = { v: number, entries: Array<Record<string, unknown>> }
const workspace = (): { config: { scripts?: StoredScripts | string } } => (DBState.db.utilityWorkspaces as unknown as Array<{ config: { scripts?: StoredScripts | string } }>)[0]
const storedScripts = (): StoredScripts => workspace().config.scripts as StoredScripts
const put = (text: string): void => { store.files.set(SCRIPT_APPROVALS_KEY, new TextEncoder().encode(text)) }
const text = (): string => new TextDecoder().decode(store.files.get(SCRIPT_APPROVALS_KEY))
const approvalsWrites = (): number => store.writes.filter((key) => key === SCRIPT_APPROVALS_KEY).length

function shownOf(name = 'add_two'): Script {
    const read = readScripts(workspace().config).entries.find((entry) => entry.script?.name === name)
    expect(read, name).toBeDefined()
    return read!.script!
}

function added(draft: ScriptDraft = DRAFT): Script {
    expect(addScript(WS, draft, 1).ok).toBe(true)
    return shownOf(draft.name)
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    resetScriptApprovalsForTests()
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    DBState.db = { utilityWorkspaces: [{ id: WS, name: 'WS', createdAt: 1, files: [] }] } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('approving the shown script', () => {
    test('A-1 an unchanged shown script is approved at the live hash', async () => {
        const shown = added()

        expect(await approveShownScript(WS, shown)).toEqual({ ok: true })

        expect(await lookupScriptApproval(WS, shown.id, await scriptHash(shown))).toBe(true)
    })

    test('A-2 an edit saved after the panel opened is refused as changed and nothing is written', async () => {
        const shown = added()
        expect(updateScript(WS, 0, storedScripts().entries[0], { ...DRAFT, description: 'Adds.' }, 2).ok).toBe(true)

        expect(await approveShownScript(WS, shown)).toEqual({ ok: false, reason: 'changed' })

        expect(store.files.has(SCRIPT_APPROVALS_KEY)).toBe(false)
        expect(await lookupScriptApproval(WS, shown.id, await scriptHash(shownOf()))).toBe(false)
    })

    test('A-3 an edit of the source during the hash is refused as changed and leaves no approval', async () => {
        const shown = added()

        const pending = approveShownScript(WS, shown)
        expect(updateScript(WS, 0, storedScripts().entries[0], { ...DRAFT, source: 'return "edited"' }, 2).ok).toBe(true)

        expect(await pending).toEqual({ ok: false, reason: 'changed' })
        expect(store.files.has(SCRIPT_APPROVALS_KEY)).toBe(false)
        expect(await lookupScriptApproval(WS, shown.id, await scriptHash(shown))).toBe(false)
        expect(await lookupScriptApproval(WS, shown.id, await scriptHash(shownOf()))).toBe(false)
    })

    test('A-4 an edit of only a parameter type during the hash is refused as changed', async () => {
        const shown = added()
        const retyped: ScriptDraft = { ...DRAFT, input: { ...DRAFT.input, properties: { a: { type: 'number' }, b: { type: 'integer' } } } }

        const pending = approveShownScript(WS, shown)
        expect(updateScript(WS, 0, storedScripts().entries[0], retyped, 2).ok).toBe(true)

        expect(await pending).toEqual({ ok: false, reason: 'changed' })
        expect(store.files.has(SCRIPT_APPROVALS_KEY)).toBe(false)
    })

    test('A-6 a removed workspace is gone and nothing is written', async () => {
        const shown = added()
        DBState.db.utilityWorkspaces = []

        expect(await approveShownScript(WS, shown)).toEqual({ ok: false, reason: 'gone' })

        expect(store.files.has(SCRIPT_APPROVALS_KEY)).toBe(false)
    })

    test('a removed entry is gone', async () => {
        const shown = added()
        storedScripts().entries.length = 0

        expect(await approveShownScript(WS, shown)).toEqual({ ok: false, reason: 'gone' })
    })

    test.each([
        ['a newer file', '{"v":2,"approvals":{}}', 'newer'],
        ['a damaged file', '{', 'unreadable'],
    ])('A-7 %s is refused and its bytes stay', async (_label, bytes, reason) => {
        const shown = added()
        put(bytes)

        expect(await approveShownScript(WS, shown)).toEqual({ ok: false, reason })

        expect(text()).toBe(bytes)
    })

    test('A-8 a restore seal refuses', async () => {
        const shown = added()
        await clearScriptApprovalsForRestore()

        expect(await approveShownScript(WS, shown)).toEqual({ ok: false, reason: 'sealed' })
    })

    // `after` is the copy the panel would hold once the damage is stored: the hashed fields then match the live entry, so only the
    // state checks (held, reserved name, newer entry or block) can refuse it.
    test.each<[string, () => void, (() => Script) | null]>([
        ['an entry renamed to a built-in name', (): void => { storedScripts().entries[0].name = 'read_file' }, () => shownOf('read_file')],
        ['an entry that became held', (): void => { storedScripts().entries[0].source = `${String(storedScripts().entries[0].source)}\u{202E}` }, () => shownOf()],
        ['an entry that became newer', (): void => { storedScripts().entries[0].future = true }, null],
        ['a block that became newer', (): void => { storedScripts().v = 2 }, null],
    ])('A-9 %s is refused as changed', async (_label, damage, after) => {
        const before = added()
        damage()
        const shown = after === null ? before : after()

        expect(await approveShownScript(WS, shown)).toEqual({ ok: false, reason: 'changed' })

        expect(store.files.has(SCRIPT_APPROVALS_KEY)).toBe(false)
    })

    test('a failing write is reported as write-failed', async () => {
        const shown = added()
        store.failWrite = (key) => key === SCRIPT_APPROVALS_KEY ? new Error('disk') : null

        expect(await approveShownScript(WS, shown)).toEqual({ ok: false, reason: 'write-failed' })
    })
})

describe('revoking and resetting', () => {
    test('A-10 revoke removes an approval, and refuses over a newer, damaged or sealed file', async () => {
        const shown = added()
        await approveShownScript(WS, shown)
        const approved = store.files.get(SCRIPT_APPROVALS_KEY)!.slice()

        put('{"v":2,"approvals":{}}')
        expect(await revokeScript(WS, shown.id)).toEqual({ ok: false, reason: 'newer' })
        put('{')
        expect(await revokeScript(WS, shown.id)).toEqual({ ok: false, reason: 'unreadable' })
        store.files.set(SCRIPT_APPROVALS_KEY, approved)
        expect(await revokeScript(WS, shown.id)).toEqual({ ok: true })
        expect(await lookupScriptApproval(WS, shown.id, await scriptHash(shown))).toBe(false)
        await clearScriptApprovalsForRestore()
        expect(await revokeScript(WS, shown.id)).toEqual({ ok: false, reason: 'sealed' })
    })

    test('A-11 reset replaces a damaged file with the empty one, and writes nothing over an ok or newer file', async () => {
        put('{')
        expect(await resetScriptApprovals()).toEqual({ ok: true })
        expect(text()).toBe('{"v":1,"approvals":{}}')

        expect(await resetScriptApprovals()).toEqual({ ok: false, reason: 'not-corrupt' })
        expect(text()).toBe('{"v":1,"approvals":{}}')

        put('{"v":2,"approvals":{}}')
        expect(await resetScriptApprovals()).toEqual({ ok: false, reason: 'newer' })
        expect(text()).toBe('{"v":2,"approvals":{}}')
    })
})

describe('a read-only page', () => {
    test('A-12 approve, revoke and reset refuse and write nothing', async () => {
        const shown = added()
        expect(await approveShownScript(WS, shown)).toEqual({ ok: true })
        const approved = text()
        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })
        const writes = approvalsWrites()

        expect(await approveShownScript(WS, shown)).toEqual({ ok: false, reason: 'read-only' })
        expect(await revokeScript(WS, shown.id)).toEqual({ ok: false, reason: 'read-only' })
        put('{')
        expect(await resetScriptApprovals()).toEqual({ ok: false, reason: 'read-only' })

        expect(text()).toBe('{')
        expect(approvalsWrites()).toBe(writes)
        put(approved)
        expect(await lookupScriptApproval(WS, shown.id, await scriptHash(shown))).toBe(true)
    })

    test('A-13 a page that turns read-only while the hash is computed is refused and writes nothing', async () => {
        const shown = added()

        const pending = approveShownScript(WS, shown)
        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })

        expect(await pending).toEqual({ ok: false, reason: 'read-only' })
        expect(store.files.has(SCRIPT_APPROVALS_KEY)).toBe(false)
    })
})

describe('the row table', () => {
    type Entry = Record<string, unknown>
    const entryOf = (id: string, name: string, change: (entry: Entry) => void = () => { }): Entry => {
        const entry: Entry = {
            id, name, description: 'Adds.', input: { type: 'object', properties: { a: { type: 'integer' } }, required: ['a'] },
            source: 'return "1"', at: 1,
        }
        change(entry)
        return entry
    }
    const NO_HASHES: ScriptApprovalsView = { status: 'ok', hashes: new Map() }

    async function table(config: unknown, view: ScriptApprovalsView | 'loading', readOnly = false) {
        const read = readScripts(config)
        const currentHashes = new Map<string, string>()
        for (const entry of read.entries) {
            if (entry.state === 'ok' && entry.script !== undefined) {
                currentHashes.set(entry.script.id, await scriptHash(entry.script))
            }
        }
        const input: ScriptRowsInput = { configReadable: true, read, currentHashes, view, readOnly }
        return { table: scriptRowsOf(input), currentHashes }
    }
    const block = (...entries: Entry[]) => ({ v: 1, scripts: { v: 1, entries } })
    const controls = (row: ScriptRow) => ({ edit: row.edit, remove: row.remove, approve: row.approve.kind, revoke: row.revoke.kind })

    test('R-1 an unreadable config, a newer block and a corrupt block offer no row controls', async () => {
        const unreadable = scriptRowsOf({ configReadable: false, read: readScripts(undefined), currentHashes: new Map(), view: NO_HASHES, readOnly: false })
        expect(unreadable).toMatchObject({ block: 'config-unreadable', rows: [], add: false, removeUnreadable: false, removeBlock: false })

        expect((await table({ v: 1, scripts: { v: 2 } }, NO_HASHES)).table).toMatchObject({ block: 'newer', rows: [], add: false })

        expect((await table({ v: 1, scripts: 'damaged' }, NO_HASHES)).table).toMatchObject({ block: 'corrupt', rows: [], add: false, removeBlock: true })
    })

    test('R-2 no scripts is an empty list that offers Add', async () => {
        expect((await table({ v: 1 }, NO_HASHES)).table).toMatchObject({ block: 'list', rows: [], add: true, limitReached: false })
        expect((await table(undefined, 'loading')).table).toMatchObject({ block: 'list', rows: [], add: true })
    })

    test('R-3 a newer entry offers nothing and a corrupt entry only the bulk removal', async () => {
        const { table: shown } = await table(block(entryOf('aaaaaaaa', 'one', (e) => { e.future = 1 }), entryOf('bbbbbbbb', 'two', (e) => { e.source = 5 })), NO_HASHES)

        expect(shown.rows.map((row) => row.label)).toEqual(['newer', 'corrupt'])
        for (const row of shown.rows) {
            expect(controls(row)).toEqual({ edit: false, remove: false, approve: 'hidden', revoke: 'hidden' })
        }
        expect(shown.removeUnreadable).toBe(true)
    })

    test('R-4 a held entry is editable and removable, never approvable, and may be revoked when it holds an approval', async () => {
        const held = entryOf('aaaaaaaa', 'one', (e) => { e.source = 'return 1\u200B' })
        const none = await table(block(held), NO_HASHES)
        expect(none.table.rows[0].label).toBe('held')
        expect(controls(none.table.rows[0])).toEqual({ edit: true, remove: true, approve: 'hidden', revoke: 'hidden' })

        const approved = await table(block(held), { status: 'ok', hashes: new Map([['aaaaaaaa', 'f'.repeat(64)]]) })
        expect(controls(approved.table.rows[0])).toEqual({ edit: true, remove: true, approve: 'hidden', revoke: 'enabled' })
    })

    test('R-5 a reserved name is renamed to use: editable and removable, never approvable', async () => {
        const { table: shown } = await table(block(entryOf('aaaaaaaa', 'read_file')), NO_HASHES)

        expect(shown.rows[0].label).toBe('rename')
        expect(controls(shown.rows[0])).toEqual({ edit: true, remove: true, approve: 'hidden', revoke: 'hidden' })
    })

    test('R-6 an ok row while the approvals are checked disables Approve with the checking reason and hides Revoke', async () => {
        const { table: shown } = await table(block(entryOf('aaaaaaaa', 'one')), 'loading')

        expect(shown.rows[0].label).toBe('checking')
        expect(shown.rows[0].approve).toEqual({ kind: 'disabled', reason: 'checking' })
        expect(shown.rows[0].revoke.kind).toBe('hidden')
    })

    test('R-7 approved, changed and not approved rows', async () => {
        const config = block(entryOf('aaaaaaaa', 'one'))
        const hashes = (await table(config, NO_HASHES)).currentHashes

        const approved = await table(config, { status: 'ok', hashes: new Map([['aaaaaaaa', hashes.get('aaaaaaaa')!]]) })
        expect(approved.table.rows[0].label).toBe('approved')
        expect(controls(approved.table.rows[0])).toEqual({ edit: true, remove: true, approve: 'hidden', revoke: 'enabled' })

        const changed = await table(config, { status: 'ok', hashes: new Map([['aaaaaaaa', 'f'.repeat(64)]]) })
        expect(changed.table.rows[0].label).toBe('changed')
        expect(controls(changed.table.rows[0])).toEqual({ edit: true, remove: true, approve: 'enabled', revoke: 'enabled' })

        for (const status of ['ok', 'absent'] as const) {
            const none = await table(config, { status, hashes: new Map() })
            expect(none.table.rows[0].label).toBe('notApproved')
            expect(controls(none.table.rows[0])).toEqual({ edit: true, remove: true, approve: 'enabled', revoke: 'hidden' })
            expect(none.table.banner).toBeNull()
        }
    })

    test.each([
        ['newer', 'approvalsNewer'],
        ['corrupt', 'approvalsCorrupt'],
        ['sealed', 'approvalsSealed'],
        ['read-failed', 'approvalsReadFailed'],
    ] as const)('R-8 approvals %s disable Approve with the banner reason, and only a damaged file offers Reset', async (status, key) => {
        const { table: shown } = await table(block(entryOf('aaaaaaaa', 'one')), { status, hashes: new Map() })

        expect(shown.rows[0].label).toBe('notApproved')
        expect(shown.rows[0].approve).toEqual({ kind: 'disabled', reason: key })
        expect(shown.banner).toEqual({ key, reset: { kind: status === 'corrupt' ? 'enabled' : 'hidden' } })
    })

    test('R-9 on a read-only page Approve, Revoke and Reset are disabled with the read-only reason; Edit and Remove stay', async () => {
        const config = block(entryOf('aaaaaaaa', 'one'), entryOf('bbbbbbbb', 'two'), entryOf('cccccccc', 'three'))
        const hashes = (await table(config, NO_HASHES)).currentHashes
        const view: ScriptApprovalsView = {
            status: 'ok',
            hashes: new Map([['aaaaaaaa', hashes.get('aaaaaaaa')!], ['bbbbbbbb', 'f'.repeat(64)]]),
        }

        const { table: shown } = await table(config, view, true)

        expect(shown.rows.map((row) => row.label)).toEqual(['approved', 'changed', 'notApproved'])
        expect(shown.rows[0].revoke).toEqual({ kind: 'disabled', reason: 'read-only' })
        expect(shown.rows[1].approve).toEqual({ kind: 'disabled', reason: 'read-only' })
        expect(shown.rows[1].revoke).toEqual({ kind: 'disabled', reason: 'read-only' })
        expect(shown.rows[2].approve).toEqual({ kind: 'disabled', reason: 'read-only' })
        for (const row of shown.rows) {
            expect(row.edit && row.remove).toBe(true)
        }

        const damaged = await table(config, { status: 'corrupt', hashes: new Map() }, true)
        expect(damaged.table.banner?.reset).toEqual({ kind: 'disabled', reason: 'read-only' })
    })

    test('R-10 Add is hidden at the write limit and the limit is reported', async () => {
        const entries = Array.from({ length: SCRIPT_LIMITS.entriesWrite }, (_, i) => entryOf(`aaaaaa${String(i).padStart(2, '0')}`, `tool_${i}`))

        const { table: shown } = await table(block(...entries), NO_HASHES)

        expect(shown).toMatchObject({ add: false, limitReached: true })
    })
})

describe('the scripts space', () => {
    test('used is the UTF-8 size of the stored block, left is the rest of the budget', () => {
        expect(addScript(WS, DRAFT, 1).ok).toBe(true)
        const used = new TextEncoder().encode(JSON.stringify(storedScripts())).length

        expect(scriptsSpace(workspace().config)).toEqual({ count: 1, used, limit: SCRIPTS_BYTES_MAX, left: SCRIPTS_BYTES_MAX - used })
    })

    test('a workspace without scripts uses nothing, and a block over the budget has nothing left', () => {
        expect(scriptsSpace({ v: 1 })).toEqual({ count: 0, used: 0, limit: SCRIPTS_BYTES_MAX, left: SCRIPTS_BYTES_MAX })
        expect(scriptsSpace({ v: 1, scripts: { v: 1, entries: [], pad: 'x'.repeat(SCRIPTS_BYTES_MAX) } }).left).toBe(0)
    })
})

describe('an edit built by the form', () => {
    test('A-5 an unchanged edit of an entry with a stored empty required list writes no revoke, and the approval holds', async () => {
        const shown = added({ ...DRAFT, name: 'req_empty', input: { type: 'object', properties: { a: { type: 'integer' } }, required: [] } })
        expect(await approveShownScript(WS, shown)).toEqual({ ok: true })
        const writesBefore = approvalsWrites()
        const scriptDraft = draftToScriptDraft(draftFromScript(shown))

        expect(updateScript(WS, 0, storedScripts().entries[0], scriptDraft, 2)).toEqual({ ok: true })
        await Promise.resolve()

        expect(approvalsWrites()).toBe(writesBefore)
        expect(await lookupScriptApproval(WS, shown.id, await scriptHash(shownOf('req_empty')))).toBe(true)
    })
})
