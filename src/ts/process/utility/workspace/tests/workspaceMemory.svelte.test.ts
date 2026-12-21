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

const box = vi.hoisted(() => ({ restoring: false, readOnly: false }))
vi.mock('../../../../drive/restoreInProgress', () => ({ restoreInProgress: () => box.restoring }))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: box.readOnly ? 'read-only' : 'store2' }) }))

import { DBState } from '../../../../stores.svelte'
import { CONFIG_LIMITS, setWorkspaceMemorySwitch, type MemorySwitchResult } from '../workspaceConfig'
import { liveWorkspaceMemory, readWorkspaceMemory } from '../workspaceMemory'

// The memory switches of a workspace: written by the real writer, read back by the real reader. Records that model a newer
// build are written by hand because no writer of this build produces them.

function reset(config?: unknown): void {
    const ws = { id: 'w', name: 'W', createdAt: 1, files: [], ...(config === undefined ? {} : { config }) }
    DBState.db = { utilityWorkspaces: [ws] } as unknown as Database
    box.restoring = false
    box.readOnly = false
}

function configOf(): unknown {
    return ($state.snapshot(DBState.db.utilityWorkspaces?.[0]) as { config?: unknown }).config
}

function reason(result: MemorySwitchResult): string {
    return result.ok === true ? 'ok' : result.reason
}

beforeEach(() => reset())

describe('T10 the writer', () => {
    test('on writes true and keeps every other key and every extra member of a v1 value', () => {
        reset({ v: 1, presetId: 'p', future: { a: 1 }, memory: { v: 1, personalIn: true, extra: { deep: [1] } } })
        const before = DBState.db.utilityWorkspaces?.[0].config

        expect(setWorkspaceMemorySwitch('w', 'chatsOut', true)).toEqual({ ok: true })

        expect(configOf()).toEqual({ v: 1, presetId: 'p', future: { a: 1 }, memory: { v: 1, personalIn: true, extra: { deep: [1] }, chatsOut: true } })
        expect(DBState.db.utilityWorkspaces?.[0].config).not.toBe(before)
    })

    test('a workspace without a config gets {v:1,memory}', () => {
        expect(setWorkspaceMemorySwitch('w', 'personalIn', true)).toEqual({ ok: true })

        expect(configOf()).toEqual({ v: 1, memory: { v: 1, personalIn: true } })
    })

    test('off deletes the field, then the memory key once nothing else is left; an extra member keeps the key', () => {
        reset({ v: 1, presetId: 'p', memory: { v: 1, personalIn: true, chatsOut: true } })
        expect(setWorkspaceMemorySwitch('w', 'personalIn', false)).toEqual({ ok: true })
        expect(configOf()).toEqual({ v: 1, presetId: 'p', memory: { v: 1, chatsOut: true } })
        expect(setWorkspaceMemorySwitch('w', 'chatsOut', false)).toEqual({ ok: true })
        expect(configOf()).toEqual({ v: 1, presetId: 'p' })

        reset({ v: 1, memory: { v: 1, chatsOut: true, extra: 1 } })
        expect(setWorkspaceMemorySwitch('w', 'chatsOut', false)).toEqual({ ok: true })
        expect(configOf()).toEqual({ v: 1, memory: { v: 1, extra: 1 } })
    })

    test('off over an absent switch or an absent memory is an ok that writes nothing', () => {
        reset({ v: 1, memory: { v: 1, personalIn: true } })
        const before = DBState.db.utilityWorkspaces?.[0].config
        expect(setWorkspaceMemorySwitch('w', 'chatsOut', false)).toEqual({ ok: true })
        expect(DBState.db.utilityWorkspaces?.[0].config).toBe(before)

        reset({ v: 1 })
        const bare = DBState.db.utilityWorkspaces?.[0].config
        expect(setWorkspaceMemorySwitch('w', 'chatsOut', false)).toEqual({ ok: true })
        expect(DBState.db.utilityWorkspaces?.[0].config).toBe(bare)
    })

    test.each([
        ['a newer version', { v: 2, personalIn: true }],
        ['a text value', 'x'],
        ['an array', []],
        ['null', null],
    ])('%s of memory is kept and answered memory-kept, whichever way', (_name, memory) => {
        reset({ v: 1, memory })
        expect(reason(setWorkspaceMemorySwitch('w', 'chatsOut', true))).toBe('memory-kept')
        expect(reason(setWorkspaceMemorySwitch('w', 'chatsOut', false))).toBe('memory-kept')
        expect(configOf()).toEqual({ v: 1, memory })
    })

    test('restoring, read-only, a missing workspace and an unreadable config refuse and write nothing', () => {
        reset({ v: 1 })
        box.restoring = true
        expect(reason(setWorkspaceMemorySwitch('w', 'chatsOut', true))).toBe('restoring')
        box.restoring = false
        box.readOnly = true
        expect(reason(setWorkspaceMemorySwitch('w', 'chatsOut', true))).toBe('read-only')
        box.readOnly = false
        expect(reason(setWorkspaceMemorySwitch('nope', 'chatsOut', true))).toBe('no-workspace')
        expect(configOf()).toEqual({ v: 1 })

        for (const config of [{ v: 2 }, { v: 1, denyTools: 'x' }, 'x']) {
            reset(config)
            expect(reason(setWorkspaceMemorySwitch('w', 'chatsOut', true))).toBe('config-unreadable')
            expect(configOf()).toEqual(config)
        }
    })
})

describe('T10b a config over the cap can always shrink', () => {
    test('turning chats-out off over the cap answers ok and the size does not grow', () => {
        const filler = 'x'.repeat(CONFIG_LIMITS.configBytes)
        reset({ v: 1, filler, memory: { v: 1, chatsOut: true } })
        const bytes = (value: unknown) => JSON.stringify(value).length

        expect(bytes(configOf())).toBeGreaterThan(CONFIG_LIMITS.configBytes)
        const before = bytes(configOf())
        expect(setWorkspaceMemorySwitch('w', 'chatsOut', false)).toEqual({ ok: true })

        expect(bytes(configOf())).toBeLessThan(before)
        expect(configOf()).toEqual({ v: 1, filler })
        expect(reason(setWorkspaceMemorySwitch('w', 'chatsOut', true))).toBe('config-too-large')
    })

    test('an off write that finds a false value removes it instead of writing false', () => {
        reset({ v: 1, memory: { v: 1, chatsOut: false, personalIn: true } })
        expect(setWorkspaceMemorySwitch('w', 'chatsOut', false)).toEqual({ ok: true })
        expect(configOf()).toEqual({ v: 1, memory: { v: 1, personalIn: true } })
    })
})

describe('the reader', () => {
    test('absent reads both off; v1 reads each switch only when true', () => {
        expect(readWorkspaceMemory(undefined)).toEqual({ kind: 'switches', personalIn: false, chatsOut: false })
        expect(readWorkspaceMemory({ v: 1 })).toEqual({ kind: 'switches', personalIn: false, chatsOut: false })
        expect(readWorkspaceMemory({ v: 1, memory: { v: 1, personalIn: true } })).toEqual({ kind: 'switches', personalIn: true, chatsOut: false })
        expect(readWorkspaceMemory({ v: 1, memory: { v: 1, personalIn: 'yes', chatsOut: 1 } })).toEqual({ kind: 'switches', personalIn: false, chatsOut: false })
    })

    test('a non-v1 memory value reads other', () => {
        for (const memory of [{ v: 2, chatsOut: true }, 'x', [], null, 7]) {
            expect(readWorkspaceMemory({ v: 1, memory })).toEqual({ kind: 'other' })
        }
    })

    test('T10c a config classifyConfig calls unreadable reads other even with a switch inside', () => {
        for (const config of [{ v: 2, memory: { v: 1, chatsOut: true } }, { v: 1, enabledSkills: 'x', memory: { v: 1, chatsOut: true } }, { v: 1, instructions: [], memory: { v: 1, chatsOut: true } }, 'x']) {
            expect(readWorkspaceMemory(config)).toEqual({ kind: 'other' })
        }
    })

    test('liveWorkspaceMemory reads the workspace as it is now and says gone for a missing one', () => {
        expect(liveWorkspaceMemory('w')).toEqual({ kind: 'switches', personalIn: false, chatsOut: false })
        expect(setWorkspaceMemorySwitch('w', 'chatsOut', true)).toEqual({ ok: true })
        expect(liveWorkspaceMemory('w')).toEqual({ kind: 'switches', personalIn: false, chatsOut: true })
        expect(liveWorkspaceMemory('nope')).toEqual({ kind: 'gone' })
        DBState.db.utilityWorkspaces = undefined
        expect(liveWorkspaceMemory('w')).toEqual({ kind: 'gone' })
    })
})
