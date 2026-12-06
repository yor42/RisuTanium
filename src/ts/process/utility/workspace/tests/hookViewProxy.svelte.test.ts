import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as typeof import('../../../../stores.svelte')
})

import { DBState } from '../../../../stores.svelte'
import { getWorkspacePolicyView } from '../workspacePolicy'

// K14-proxy: the workspace list is a deep `$state`, as `DBState` is in the app, so the stored elements are proxies. The view
// must freeze only its own objects: a deep freeze would throw on a proxy and turn the workspace into a config lock.

type Obj = Record<string, unknown>

const VALID_DENY = { id: 'abcd1234', label: 'No writes', on: 'before-tool-call', do: 'deny', when: { tools: ['write_file'] }, at: 1 }
const SKIPPED = { id: 'ctx00001', label: 'Later', on: 'before-compaction', do: 'context', text: 'x', when: { sizes: [1] }, at: 2 }
const BLOCKING = { id: 'BAD', label: 'Damaged', on: 'before-tool-call', do: 'deny', when: { tools: ['x'] }, at: 3 }

function workspace(): Obj {
    return (DBState.db.utilityWorkspaces as unknown as Obj[])[0]
}

beforeEach(() => {
    DBState.db = {
        utilityWorkspaces: [{
            id: 'w', name: 'W', createdAt: 1, files: [],
            config: { v: 1, hooks: { v: 1, rules: [VALID_DENY, SKIPPED, BLOCKING] } },
        }],
    } as unknown as Database
})

describe('K14-proxy the view over a $state workspace list', () => {
    test('a valid, a skipped and a blocking rule read as a corrupt lock, with all three kept and no exception', () => {
        const view = getWorkspacePolicyView('w')
        expect(view.state).toBe('ok')
        expect(view.hooks.state).toBe('locked')
        expect(view.hooks.lock).toBe('corrupt')
        expect(view.hooks.rules).toHaveLength(1)
        expect(view.hooks.skipped).toHaveLength(1)
        expect(view.hooks.blocking).toHaveLength(1)
        expect(view.hooks.skipped[0].kind).toBe('newer')
        expect(view.hooks.blocking[0].kind).toBe('corrupt')
        expect(view.enabled.hooks).toBe(true)
    })

    test('the view objects are frozen and the stored config, hooks, rules and when objects stay extensible', () => {
        const view = getWorkspacePolicyView('w')
        expect(Object.isFrozen(view.hooks)).toBe(true)
        expect(Object.isFrozen(view.hooks.rules)).toBe(true)
        expect(Object.isFrozen(view.hooks.skipped)).toBe(true)
        expect(Object.isFrozen(view.hooks.blocking)).toBe(true)
        expect(Object.isFrozen(view.hooks.blocking[0].entry)).toBe(false)
        const config = workspace().config as Obj
        const hooks = config.hooks as Obj
        expect(Object.isExtensible(config)).toBe(true)
        expect(Object.isExtensible(hooks)).toBe(true)
        for (const rule of hooks.rules as Obj[]) {
            expect(Object.isExtensible(rule)).toBe(true)
            expect(Object.isExtensible(rule.when)).toBe(true)
        }
        expect(Object.isExtensible(view.hooks.blocking[0].entry as Obj)).toBe(true)
    })

    test('the compiled rule holds no proxy: it is a plain copy of the stored tools list', () => {
        const view = getWorkspacePolicyView('w')
        const stored = ((workspace().config as Obj).hooks as { rules: { when: { tools: string[] } }[] }).rules[0].when.tools
        expect(view.hooks.rules[0].when.tools).toEqual(['write_file'])
        expect(view.hooks.rules[0].when.tools).not.toBe(stored)
    })
})
