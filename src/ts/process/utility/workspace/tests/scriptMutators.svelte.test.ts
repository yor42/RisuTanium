import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'
import type { Obj } from '../../../../storage/tests/store2/codecFixtures'
import type { ByteStore } from '../../../../storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as typeof import('../../../../stores.svelte')
})

const box = vi.hoisted(() => ({ restoring: false, readOnly: false, store: null as ByteStore | null }))
vi.mock('../../../../drive/restoreInProgress', () => ({ restoreInProgress: () => box.restoring }))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: box.readOnly ? 'read-only' : 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../../storage/store/appStore', () => ({ getAppStore: async () => box.store }))

import { DBState } from '../../../../stores.svelte'
import { addScript, removeScript, removeUnreadableScripts, updateScript, type ScriptMutationResult } from '../workspaceConfig'
import { readScripts, scriptHash, SCRIPT_LIMITS, SCRIPTS_BYTES_MAX, type ScriptDraft } from '../scriptRecords'
import {
    approveScript, lookupScriptApproval, removeWorkspaceScriptApprovals, resetScriptApprovalsForTests, SCRIPT_APPROVALS_KEY,
} from '../../../mcp/scriptApprovals'

// Script mutators on the live database: every mutator keeps unknown, newer and corrupt data verbatim, a refusal assigns
// nothing, and an edit or removal takes back the old approval.

const GOLDEN_BLOCK = '{"v":1,"entries":[{"id":"aaaaaaaa","name":"add_two","description":"Adds two numbers.","input":{"type":"object","properties":{"a":{"type":"number","description":"First"},"b":{"type":"number"}},"required":["a","b"]},"source":"local args = ...\\nreturn args.a + args.b\\n","at":1700000000000}]}'
const AT = 1700000000000
const BIDI = String.fromCodePoint(0x202E)
const LINE_SEPARATOR = String.fromCodePoint(0x2028)

function draft(over: Partial<ScriptDraft> = {}): ScriptDraft {
    return {
        name: 'add_two',
        description: 'Adds two numbers.',
        input: { type: 'object', properties: { a: { type: 'number', description: 'First' }, b: { type: 'number' } }, required: ['a', 'b'] },
        source: 'local args = ...\nreturn args.a + args.b\n',
        ...over,
    }
}

const second = (): ScriptDraft => draft({ name: 'sub_two', description: 'Subtracts.' })

function db(): Database {
    return DBState.db
}

function reset(config?: unknown): void {
    const ws = { id: 'w', name: 'W', createdAt: 1, files: [], ...(config === undefined ? {} : { config }) }
    DBState.db = { utilityWorkspaces: [ws] } as unknown as Database
    box.restoring = false
    box.readOnly = false
}

function plain(): Obj {
    return $state.snapshot(db().utilityWorkspaces?.[0]) as unknown as Obj
}

function configOf(): Obj {
    return plain().config as Obj
}

function scriptsOf(): Obj {
    return configOf().scripts as Obj
}

function entriesOf(): Obj[] {
    return scriptsOf().entries as Obj[]
}

function entry(index: number): Obj {
    return entriesOf()[index]
}

function liveConfig(): unknown {
    return db().utilityWorkspaces?.[0].config
}

function seed(entries: unknown[], extra: Obj = {}): Obj {
    const config = { v: 1, scripts: { v: 1, entries }, ...extra }
    reset(config)
    return config
}

let store: MemoryByteStore

beforeEach(() => {
    store = createMemoryByteStore()
    box.store = store
    resetScriptApprovalsForTests()
    // Each id draw is a different letter: the first script is `aaaaaaaa`, the second `bbbbbbbb`.
    let draw = 0
    vi.spyOn(crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
        ;(array as unknown as Uint8Array).fill(draw)
        draw += 1
        return array
    })
    reset()
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('writing', () => {
    test('the first add writes the golden block bytes', () => {
        expect(addScript('w', draft(), AT)).toEqual({ ok: true })
        expect(JSON.stringify(scriptsOf())).toBe(GOLDEN_BLOCK)
        expect(configOf().v).toBe(1)
    })

    test('add, update and remove keep every other key, the block\'s unknown keys and newer and corrupt entries in order', () => {
        const newer = { id: 'nnnnnnnn', name: 'later', description: 'd', input: { type: 'object', properties: {} }, source: 's', at: 1, future: { x: 1 } }
        const corrupt = { id: 'cccccccc', name: 5 }
        const config = {
            v: 1,
            denyTools: ['a'],
            hooks: { v: 1, rules: [] },
            folder: { v: 1, label: 'L' },
            futureKey: { deep: [1, 2] },
        }
        reset({ ...config, scripts: { v: 1, kept: 'k', entries: [newer, corrupt] } })

        expect(addScript('w', draft(), AT)).toEqual({ ok: true })
        const others = (): Obj => {
            const { scripts: _scripts, ...rest } = configOf()
            return rest
        }
        expect(others()).toEqual(config)
        expect(scriptsOf().kept).toBe('k')
        expect(entriesOf().slice(0, 2)).toEqual([newer, corrupt])

        expect(updateScript('w', 2, entry(2), draft({ source: 'return 1' }), AT + 1)).toEqual({ ok: true })
        expect(others()).toEqual(config)
        expect(entriesOf().slice(0, 2)).toEqual([newer, corrupt])
        expect(entry(2).source).toBe('return 1')
        expect(entry(2).at).toBe(AT + 1)
        expect(Object.keys(entry(2))).toEqual(['id', 'name', 'description', 'input', 'source', 'at'])

        expect(removeScript('w', 2, entry(2))).toEqual({ ok: true })
        expect(others()).toEqual(config)
        expect(scriptsOf().kept).toBe('k')
        expect(entriesOf()).toEqual([newer, corrupt])
    })

    test('an update keeps the id and the meta of the entry', () => {
        addScript('w', draft(), AT)
        const stored = { ...entry(0), meta: { note: 1 } }
        seed([stored])
        expect(updateScript('w', 0, stored, draft({ description: 'Changed.' }), AT + 5)).toEqual({ ok: true })
        expect(entry(0).id).toBe('aaaaaaaa')
        expect(entry(0).meta).toEqual({ note: 1 })
    })

    test('a stale expected entry is refused as changed and assigns nothing', () => {
        addScript('w', draft(), AT)
        const before = JSON.stringify(configOf())
        expect(updateScript('w', 0, { ...entry(0), at: 5 }, draft({ source: 'x' }))).toEqual({ ok: false, reason: 'changed' })
        expect(removeScript('w', 0, { ...entry(0), at: 5 })).toEqual({ ok: false, reason: 'changed' })
        expect(removeScript('w', 3, entry(0))).toEqual({ ok: false, reason: 'changed' })
        expect(JSON.stringify(configOf())).toBe(before)
    })
})

describe('refusals', () => {
    test('a newer block or entry is refused and the config is not touched', () => {
        const newerEntry = { id: 'nnnnnnnn', name: 'later', description: 'd', input: { type: 'object', properties: {} }, source: 's', at: 1, future: 1 }
        reset({ v: 1, scripts: { v: 2, entries: [] } })
        const block = JSON.stringify(configOf())
        expect(addScript('w', draft(), AT)).toEqual({ ok: false, reason: 'scripts-newer' })
        expect(updateScript('w', 0, {}, draft())).toEqual({ ok: false, reason: 'scripts-newer' })
        expect(removeScript('w', 0, {})).toEqual({ ok: false, reason: 'scripts-newer' })
        expect(removeUnreadableScripts('w', { kind: 'block' })).toEqual({ ok: false, reason: 'scripts-newer' })
        expect(JSON.stringify(configOf())).toBe(block)

        seed([newerEntry])
        const entries = JSON.stringify(configOf())
        expect(updateScript('w', 0, newerEntry, draft())).toEqual({ ok: false, reason: 'scripts-newer' })
        expect(removeScript('w', 0, newerEntry)).toEqual({ ok: false, reason: 'scripts-newer' })
        expect(JSON.stringify(configOf())).toBe(entries)
    })

    test('a corrupt block refuses every edit as list-unreadable, a corrupt entry refuses update and remove as unreadable-entry', () => {
        reset({ v: 1, scripts: 'x' })
        expect(addScript('w', draft(), AT)).toEqual({ ok: false, reason: 'list-unreadable' })
        expect(updateScript('w', 0, {}, draft())).toEqual({ ok: false, reason: 'list-unreadable' })
        expect(removeScript('w', 0, {})).toEqual({ ok: false, reason: 'list-unreadable' })
        expect(configOf().scripts).toBe('x')

        const corrupt = { id: 'cccccccc', name: 5 }
        seed([corrupt])
        expect(updateScript('w', 0, corrupt, draft())).toEqual({ ok: false, reason: 'unreadable-entry' })
        expect(removeScript('w', 0, corrupt)).toEqual({ ok: false, reason: 'unreadable-entry' })
        expect(entriesOf()).toEqual([corrupt])
    })

    test('an unreadable config, a restore in progress and a read-only page refuse', () => {
        reset({ v: 1, denyTools: 'x' })
        expect(addScript('w', draft(), AT)).toEqual({ ok: false, reason: 'config-unreadable' })
        reset()
        box.restoring = true
        expect(addScript('w', draft(), AT)).toEqual({ ok: false, reason: 'restoring' })
        box.restoring = false
        box.readOnly = true
        expect(addScript('w', draft(), AT)).toEqual({ ok: false, reason: 'read-only' })
        box.readOnly = false
        expect(addScript('nope', draft(), AT)).toEqual({ ok: false, reason: 'no-workspace' })
    })

    test('growth over 24 KiB is refused with the sizes, and shrinking an over-budget block is allowed', () => {
        const big = (name: string): ScriptDraft => draft({ name, source: 'x'.repeat(SCRIPT_LIMITS.sourceWriteBytes) })
        expect(addScript('w', big('one'), AT)).toEqual({ ok: true })
        expect(addScript('w', big('two'), AT)).toEqual({ ok: true })
        const refused: ScriptMutationResult = addScript('w', big('three'), AT)
        expect(refused.ok).toBe(false)
        if (!refused.ok && 'limitBytes' in refused) {
            expect(refused.reason).toBe('scripts-too-large')
            expect(refused.limitBytes).toBe(24576)
            expect(refused.usedBytes).toBeGreaterThan(24576)
        } else {
            throw new Error(`expected scripts-too-large, got ${JSON.stringify(refused)}`)
        }
        expect(entriesOf()).toHaveLength(2)

        const entries = Array.from({ length: 4 }, (_, i) => ({
            id: `a000000${i}`, name: `s${i}`, description: 'd', input: { type: 'object', properties: {} },
            source: 'x'.repeat(SCRIPT_LIMITS.sourceWriteBytes), at: 1,
        }))
        seed(entries)
        expect(JSON.stringify(scriptsOf()).length).toBeGreaterThan(SCRIPTS_BYTES_MAX)
        expect(removeScript('w', 0, entry(0))).toEqual({ ok: true })
        expect(entriesOf()).toHaveLength(3)
        expect(addScript('w', big('again'), AT)).toMatchObject({ ok: false, reason: 'scripts-too-large' })
    })

    test('the 17th add is refused as too-many', () => {
        for (let i = 0; i < SCRIPT_LIMITS.entriesWrite; i++) {
            expect(addScript('w', draft({ name: `s${i}` }), AT)).toEqual({ ok: true })
        }
        expect(addScript('w', draft({ name: 'extra' }), AT)).toEqual({ ok: false, reason: 'too-many' })
        expect(entriesOf()).toHaveLength(16)
    })

    test('a name equal to a stored entry\'s name is a duplicate, newer and corrupt entries included', () => {
        const newer = { id: 'nnnnnnnn', name: 'add_two', description: 'd', input: { type: 'object', properties: {} }, source: 's', at: 1, future: 1 }
        const corrupt = { id: 'cccccccc', name: 'dup_name', description: 5 }
        seed([newer, corrupt])
        expect(addScript('w', draft(), AT)).toEqual({ ok: false, reason: 'duplicate' })
        expect(addScript('w', draft({ name: 'dup_name' }), AT)).toEqual({ ok: false, reason: 'duplicate' })
        expect(addScript('w', draft({ name: 'fresh' }), AT)).toEqual({ ok: true })
        expect(updateScript('w', 2, entry(2), draft({ name: 'add_two' }))).toEqual({ ok: false, reason: 'duplicate' })
    })

    test.each<[string, Partial<ScriptDraft>]>([
        ['a built-in name', { name: 'list_files' }],
        ['a folder tool name', { name: 'folder_read' }],
        ['a bad name', { name: 'a b' }],
        ['a bidi control in the description', { description: `a${BIDI}b` }],
        ['a NUL in the source', { source: 'return "\u0000"' }],
        ['a tag character in the source', { source: 'return "\u{E0041}"' }],
        ['a lone surrogate in the description', { description: 'x\uD800' }],
        ['a source over 8192 bytes', { source: 'x'.repeat(8193) }],
        ['an empty source', { source: '' }],
        ['an empty description', { description: '' }],
        ['a description over 1024 points', { description: 'x'.repeat(1025) }],
        ['a line separator in a parameter description', { input: { type: 'object', properties: { a: { type: 'string', description: `a${LINE_SEPARATOR}b` } } } }],
        ['a parameter description over 512 points', { input: { type: 'object', properties: { a: { type: 'string', description: 'x'.repeat(513) } } } }],
        ['a non-string parameter description', { input: { type: 'object', properties: { a: { type: 'string', description: 5 as unknown as string } } } }],
        ['a schema over 8192 bytes', { input: { type: 'object', properties: Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`p${i}`, { type: 'string' as const, description: 'x'.repeat(512) }])) } }],
        ['more than 16 properties', { input: { type: 'object', properties: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`p${i}`, { type: 'string' as const }])) } }],
        ['a parameter type outside the four', { input: { type: 'object', properties: { a: { type: 'array' as unknown as 'string' } } } }],
        ['a parameter key outside the pattern', { input: { type: 'object', properties: { '1a': { type: 'string' } } } }],
        ['required naming a missing key', { input: { type: 'object', properties: { a: { type: 'string' } }, required: ['b'] } }],
        ['an extra schema keyword', { input: { type: 'object', properties: {}, additionalProperties: false } as unknown as ScriptDraft['input'] }],
    ])('%s is refused as bad-entry on add and update', (_name, over) => {
        expect(addScript('w', draft(over), AT)).toEqual({ ok: false, reason: 'bad-entry' })
        addScript('w', draft(), AT)
        const before = JSON.stringify(configOf())
        expect(updateScript('w', 0, entry(0), draft(over))).toEqual({ ok: false, reason: 'bad-entry' })
        expect(JSON.stringify(configOf())).toBe(before)
        expect(entriesOf()).toHaveLength(1)
    })
})

describe('entries a build reads as held or reserved', () => {
    test('a held entry is updatable and removable', () => {
        const held = { id: 'hhhhhhhh', name: 'held_one', description: 'd', input: { type: 'object', properties: {} }, source: `return "${BIDI}"`, at: 1 }
        seed([held])
        expect(readScripts(liveConfig()).entries[0].state).toBe('held')
        expect(updateScript('w', 0, held, draft({ name: 'held_one' }), AT)).toEqual({ ok: true })
        expect(readScripts(liveConfig()).entries[0].state).toBe('ok')
        expect(removeScript('w', 0, entry(0))).toEqual({ ok: true })
        seed([held])
        expect(removeScript('w', 0, held)).toEqual({ ok: true })
        expect(entriesOf()).toEqual([])
    })

    test('an entry with a built-in name is renamable and removable, and cannot be updated under that name', () => {
        const reserved = { id: 'rrrrrrrr', name: 'list_files', description: 'd', input: { type: 'object', properties: {} }, source: 's', at: 1 }
        seed([reserved])
        expect(readScripts(liveConfig()).entries[0].state).toBe('ok')
        expect(updateScript('w', 0, reserved, draft({ name: 'list_files' }))).toEqual({ ok: false, reason: 'bad-entry' })
        expect(updateScript('w', 0, reserved, draft({ name: 'my_list' }), AT)).toEqual({ ok: true })
        seed([reserved])
        expect(removeScript('w', 0, reserved)).toEqual({ ok: true })
    })
})

describe('removeUnreadableScripts', () => {
    test('removes exactly the corrupt entries the caller saw and nothing else', () => {
        const newer = { id: 'nnnnnnnn', name: 'later', description: 'd', input: { type: 'object', properties: {} }, source: 's', at: 1, future: 1 }
        const corruptA = { id: 'cccccccc', name: 5 }
        const corruptB = 'junk'
        seed([corruptA, draft() && { ...draft(), id: 'aaaaaaaa', at: 1 }, newer, corruptB])
        const read = readScripts(liveConfig())
        const saw = read.entries.filter(item => item.state === 'corrupt').map(item => ({ index: item.index, entry: item.entry }))
        expect(saw.map(item => item.index)).toEqual([0, 3])
        expect(removeUnreadableScripts('w', { kind: 'entries', entries: saw })).toEqual({ ok: true })
        expect(entriesOf().map(item => item.id)).toEqual(['aaaaaaaa', 'nnnnnnnn'])
    })

    test('a stale set is refused as changed', () => {
        const corrupt = { id: 'cccccccc', name: 5 }
        seed([corrupt])
        expect(removeUnreadableScripts('w', { kind: 'entries', entries: [{ index: 0, entry: { id: 'cccccccc', name: 6 } }] })).toEqual({ ok: false, reason: 'changed' })
        expect(removeUnreadableScripts('w', { kind: 'entries', entries: [] })).toEqual({ ok: false, reason: 'changed' })
        expect(removeUnreadableScripts('w', { kind: 'block' })).toEqual({ ok: false, reason: 'changed' })
        expect(entriesOf()).toEqual([corrupt])
    })

    test('a corrupt block is removed whole, with every other key kept', () => {
        reset({ v: 1, hooks: { v: 1, rules: [] }, scripts: 'x' })
        expect(removeUnreadableScripts('w', { kind: 'block' })).toEqual({ ok: true })
        expect(configOf()).toEqual({ v: 1, hooks: { v: 1, rules: [] } })
        expect(removeUnreadableScripts('w', { kind: 'entries', entries: [] })).toEqual({ ok: false, reason: 'changed' })
    })
})

describe('what a mutator writes reads back', () => {
    test('a draft at every write maximum reads ok', () => {
        const properties = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`p${i}`, { type: 'string' as const, description: 'y'.repeat(400) }]))
        const max = draft({
            description: 'd'.repeat(SCRIPT_LIMITS.descriptionWritePoints),
            source: 's'.repeat(SCRIPT_LIMITS.sourceWriteBytes),
            input: { type: 'object', properties, required: Object.keys(properties) },
        })
        expect(addScript('w', max, AT)).toEqual({ ok: true })
        const read = readScripts(liveConfig())
        expect(read.state).toBe('ok')
        expect(read.entries.map(item => item.state)).toEqual(['ok'])
    })

    test('a draft is stored with an empty required array as an empty array, and without required as none', () => {
        addScript('w', draft({ name: 'with_empty', input: { type: 'object', properties: { a: { type: 'string' } }, required: [] } }), AT)
        addScript('w', draft({ name: 'with_none', input: { type: 'object', properties: { a: { type: 'string' } } } }), AT)
        expect((entry(0).input as Obj).required).toEqual([])
        expect(Object.hasOwn(entry(1).input as Obj, 'required')).toBe(false)
    })
})

describe('the approvals of an edited or removed script', () => {
    async function setup(): Promise<{ hashA: string, hashB: string }> {
        expect(addScript('w', draft(), AT)).toEqual({ ok: true })
        expect(addScript('w', second(), AT)).toEqual({ ok: true })
        const read = readScripts(liveConfig())
        const hashA = await scriptHash(read.entries[0].script!)
        const hashB = await scriptHash(read.entries[1].script!)
        expect(await approveScript('w', 'aaaaaaaa', hashA, AT)).toEqual({ ok: true })
        expect(await approveScript('w', 'bbbbbbbb', hashB, AT)).toEqual({ ok: true })
        return { hashA, hashB }
    }

    /** The flush: a call on the approvals chain, queued after every step an earlier synchronous mutator put there. */
    const flush = async (): Promise<boolean> => await removeWorkspaceScriptApprovals('zz')
    const approvalsKeyWrites = (from: number): string[] => store.writes.slice(from).filter(key => key === SCRIPT_APPROVALS_KEY)
    const stored = (): Obj => JSON.parse(new TextDecoder().decode(store.files.get(SCRIPT_APPROVALS_KEY)!)) as Obj
    const workspaceApprovals = (): Obj => (stored().approvals as Obj).w as Obj

    test('removing a script takes back its approval and keeps the other script\'s entry', async () => {
        const { hashA, hashB } = await setup()
        const otherBefore = JSON.stringify(workspaceApprovals().bbbbbbbb)

        expect(removeScript('w', 0, entry(0))).toEqual({ ok: true })
        expect(await flush()).toBe(true)

        expect(await lookupScriptApproval('w', 'aaaaaaaa', hashA)).toBe(false)
        expect(Object.hasOwn(workspaceApprovals(), 'aaaaaaaa')).toBe(false)
        expect(JSON.stringify(workspaceApprovals().bbbbbbbb)).toBe(otherBefore)
        expect(await lookupScriptApproval('w', 'bbbbbbbb', hashB)).toBe(true)
    })

    test.each<[string, (value: ScriptDraft) => ScriptDraft]>([
        ['the source', value => ({ ...value, source: 'return 2' })],
        ['the name', value => ({ ...value, name: 'add_more' })],
        ['the description', value => ({ ...value, description: 'Adds.' })],
        ['a parameter description', value => ({ ...value, input: { ...value.input, properties: { ...value.input.properties, a: { type: 'number', description: 'Second' } } } })],
    ])('changing %s takes back that script\'s approval and keeps the other', async (_name, change) => {
        const { hashA, hashB } = await setup()
        const otherBefore = JSON.stringify(workspaceApprovals().bbbbbbbb)

        expect(updateScript('w', 0, entry(0), change(draft()), AT + 1)).toEqual({ ok: true })
        expect(await flush()).toBe(true)

        expect(await lookupScriptApproval('w', 'aaaaaaaa', hashA)).toBe(false)
        expect(Object.hasOwn(workspaceApprovals(), 'aaaaaaaa')).toBe(false)
        expect(JSON.stringify(workspaceApprovals().bbbbbbbb)).toBe(otherBefore)
        expect(await lookupScriptApproval('w', 'bbbbbbbb', hashB)).toBe(true)
    })

    test('an update that changes only the time revokes nothing and writes nothing', async () => {
        const { hashA } = await setup()
        const bytes = Array.from(store.files.get(SCRIPT_APPROVALS_KEY)!)
        const n = store.writes.length

        expect(updateScript('w', 0, entry(0), draft(), AT + 99)).toEqual({ ok: true })
        expect(entry(0).at).toBe(AT + 99)
        expect(await flush()).toBe(true)

        expect(Array.from(store.files.get(SCRIPT_APPROVALS_KEY)!)).toEqual(bytes)
        expect(approvalsKeyWrites(n)).toEqual([])
        expect(await lookupScriptApproval('w', 'aaaaaaaa', hashA)).toBe(true)
    })

    test('a refused update revokes nothing and writes nothing', async () => {
        const { hashA } = await setup()
        const bytes = Array.from(store.files.get(SCRIPT_APPROVALS_KEY)!)
        const n = store.writes.length

        expect(updateScript('w', 0, entry(0), draft({ name: 'sub_two', source: 'return 3' }))).toEqual({ ok: false, reason: 'duplicate' })
        expect(await flush()).toBe(true)

        expect(Array.from(store.files.get(SCRIPT_APPROVALS_KEY)!)).toEqual(bytes)
        expect(approvalsKeyWrites(n)).toEqual([])
        expect(await lookupScriptApproval('w', 'aaaaaaaa', hashA)).toBe(true)
    })

    test('an update refused by the scripts write revokes nothing and writes nothing', async () => {
        const { hashA } = await setup()
        const big = (name: string): ScriptDraft => draft({ name, source: 'x'.repeat(SCRIPT_LIMITS.sourceWriteBytes) })
        expect(addScript('w', big('big_one'), AT)).toEqual({ ok: true })
        expect(addScript('w', big('big_two'), AT)).toEqual({ ok: true })
        const bytes = Array.from(store.files.get(SCRIPT_APPROVALS_KEY)!)
        const before = JSON.stringify(configOf())
        const n = store.writes.length

        expect(updateScript('w', 0, entry(0), big('add_two'), AT + 1)).toMatchObject({ ok: false, reason: 'scripts-too-large' })
        expect(await flush()).toBe(true)

        expect(JSON.stringify(configOf())).toBe(before)
        expect(Array.from(store.files.get(SCRIPT_APPROVALS_KEY)!)).toEqual(bytes)
        expect(approvalsKeyWrites(n)).toEqual([])
        expect(await lookupScriptApproval('w', 'aaaaaaaa', hashA)).toBe(true)
    })

    test('over a newer approvals file the update lands, the revoke writes nothing and the bytes stay', async () => {
        await setup()
        const newer = new TextEncoder().encode(new TextDecoder().decode(store.files.get(SCRIPT_APPROVALS_KEY)!).replace('{"v":1,', '{"v":2,'))
        store.files.set(SCRIPT_APPROVALS_KEY, newer)
        const n = store.writes.length

        expect(updateScript('w', 0, entry(0), draft({ source: 'return 2' }), AT + 1)).toEqual({ ok: true })
        expect(entry(0).source).toBe('return 2')
        expect(await flush()).toBe(false)

        expect(Array.from(store.files.get(SCRIPT_APPROVALS_KEY)!)).toEqual(Array.from(newer))
        expect(approvalsKeyWrites(n)).toEqual([])
    })
})
