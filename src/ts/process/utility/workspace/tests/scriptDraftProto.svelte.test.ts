/**
 * A parameter named `__proto__` is refused at write and still read from a stored entry. `cleanScriptDraft` and `addScript`
 * refuse a draft whose properties hold that own key; an entry a later build or a hand edit stored with it still reads `ok`,
 * and is offered once approved. Entries come from the real `addScript`; the raw key is put into the stored entry afterwards.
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
vi.mock('src/ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))

import { DBState } from 'src/ts/stores.svelte'
import { approveScript, resetScriptApprovalsForTests } from '../../../mcp/scriptApprovals'
import { listWorkspaceScriptTools } from '../../runScriptTools'
import { cleanScriptDraft, readScripts, scriptHash, type ScriptDraft } from '../scriptRecords'
import { addScript } from '../workspaceConfig'

const WS = 'w'
const DRAFT: ScriptDraft = {
    name: 'add_two',
    description: 'Adds two numbers.',
    input: { type: 'object', properties: { a: { type: 'integer' } }, required: ['a'] },
    source: 'return "1"',
}

let store: MemoryByteStore

type Stored = { scripts: { v: number, entries: Array<{ input: { properties: Record<string, unknown> } }> } }
const configOf = (): Stored => (DBState.db.utilityWorkspaces as unknown as Array<{ config: Stored }>)[0].config

/** A draft whose properties hold the own key `__proto__`, as the form's draft builder makes it. */
function draftWithProtoKey(): ScriptDraft {
    const properties = {} as ScriptDraft['input']['properties']
    Object.defineProperty(properties, '__proto__', { value: { type: 'string' }, enumerable: true, writable: true, configurable: true })
    return { ...DRAFT, input: { type: 'object', properties } }
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    resetScriptApprovalsForTests()
    DBState.db = { utilityWorkspaces: [{ id: WS, name: 'WS', createdAt: 1, files: [] }] } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('writing a parameter named __proto__', () => {
    test('the cleaner returns null for a draft with that own key', () => {
        const draft = draftWithProtoKey()
        expect(Object.keys(draft.input.properties)).toEqual(['__proto__'])
        expect(cleanScriptDraft(draft)).toBeNull()
    })

    test('addScript refuses it as bad-entry and leaves the config unchanged', () => {
        const before = structuredClone(DBState.db.utilityWorkspaces)

        expect(addScript(WS, draftWithProtoKey(), 1)).toEqual({ ok: false, reason: 'bad-entry' })

        expect(DBState.db.utilityWorkspaces).toEqual(before)
    })

    test('a stored entry with that key still reads ok (compatibility guard: passes before and after)', () => {
        expect(addScript(WS, DRAFT, 1).ok).toBe(true)
        Object.defineProperty(configOf().scripts.entries[0].input.properties, '__proto__', {
            value: { type: 'string' }, enumerable: true, writable: true, configurable: true,
        })

        const read = readScripts(configOf()).entries[0]

        expect(read.state).toBe('ok')
        expect(Object.keys(read.script!.input.properties)).toEqual(['a', '__proto__'])
    })

    test('that stored entry, once approved, is offered (compatibility guard: passes before and after)', async () => {
        expect(addScript(WS, DRAFT, 1).ok).toBe(true)
        Object.defineProperty(configOf().scripts.entries[0].input.properties, '__proto__', {
            value: { type: 'string' }, enumerable: true, writable: true, configurable: true,
        })
        const script = readScripts(configOf()).entries[0].script!
        expect(await approveScript(WS, script.id, await scriptHash(script), 1)).toEqual({ ok: true })

        const listing = await listWorkspaceScriptTools(WS)

        expect([...listing.names]).toEqual(['add_two'])
    })
})
