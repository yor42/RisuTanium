import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'
import type { Obj } from '../../../../storage/tests/store2/codecFixtures'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as typeof import('../../../../stores.svelte')
})

vi.mock('../../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))

import { DBState } from '../../../../stores.svelte'
import { addDenyEntry, addHookRule, enableSkill, setWorkspaceFolderLabel, setWorkspaceMemorySwitch } from '../workspaceConfig'

// Compatibility guard (passes on a build that has no script mutators): the existing mutators keep a `scripts` block and
// its key order whole. This file imports no script module, so it runs against any build.

const GOLDEN_BLOCK = {
    v: 1,
    entries: [{
        id: 'aaaaaaaa',
        name: 'add_two',
        description: 'Adds two numbers.',
        input: { type: 'object', properties: { a: { type: 'number', description: 'First' }, b: { type: 'number' } }, required: ['a', 'b'] },
        source: 'local args = ...\nreturn args.a + args.b\n',
        at: 1700000000000,
    }, {
        id: 'nnnnnnnn',
        name: 'later',
        description: 'A later build wrote this.',
        input: { type: 'object', properties: {} },
        source: 'return 1',
        at: 1700000000001,
        futureKey: { deep: [1, 2] },
    }],
    blockKey: 'kept',
}

function reset(): void {
    const config = { v: 1, scripts: JSON.parse(JSON.stringify(GOLDEN_BLOCK)) as unknown }
    DBState.db = { utilityWorkspaces: [{ id: 'w', name: 'W', createdAt: 1, files: [], config }] } as unknown as Database
}

function configOf(): Obj {
    return ($state.snapshot(DBState.db.utilityWorkspaces?.[0]) as unknown as Obj).config as Obj
}

beforeEach(reset)

describe('the other config mutators keep the scripts block', () => {
    test.each<[string, () => unknown]>([
        ['enableSkill', () => enableSkill('w', { src: 'user', id: 'writing-help', hash: 'a'.repeat(64) })],
        ['addDenyEntry', () => addDenyEntry('w', 'tools', 'write_file')],
        ['addHookRule', () => addHookRule('w', { label: 'Note', on: 'run-start', do: 'context', text: 'Be careful.' })],
        ['setWorkspaceFolderLabel', () => setWorkspaceFolderLabel('w', 'My folder')],
        ['setWorkspaceMemorySwitch', () => setWorkspaceMemorySwitch('w', 'chatsOut', true)],
    ])('%s', (_name, mutate) => {
        expect(mutate()).toMatchObject({ ok: true })
        const scripts = configOf().scripts as Obj
        expect(scripts).toEqual(GOLDEN_BLOCK)
        expect(JSON.stringify(scripts)).toBe(JSON.stringify(GOLDEN_BLOCK))
    })
})
