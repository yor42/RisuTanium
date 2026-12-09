// @vitest-environment happy-dom

/**
 * The bulk persona write of the new shell's chat list.
 *
 * Invariants: an archived chat is neither counted nor written even when it reaches the write; `keep` binds only chats with
 * no binding; chats already on the target are neither changed nor counted as other-persona bindings; a write on a missing or
 * archived character changes and marks nothing.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Chat, Database } from '../storage/database.svelte'

const mocks = vi.hoisted(() => ({ mark: vi.fn() }))

vi.mock('../storage/characterSaveMarks', () => ({ markCharacterForSave: mocks.mark }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})

import { DBState } from 'src/ts/stores.svelte'
import { coldStorageHeader } from '../process/coldstorageData'
import { applyBulkPersona, planBulkPersona } from './bulkPersona'

function chat(id: string, bindedPersona?: string): Chat {
    return { id, name: id, message: [{ role: 'char', data: id, time: 1 }], note: '', localLore: [], fmIndex: -1, ...(bindedPersona === undefined ? {} : { bindedPersona }) } as unknown as Chat
}

function archived(id: string, bindedPersona?: string): Chat {
    return { ...chat(id, bindedPersona), message: [{ role: 'char', data: `${coldStorageHeader}x`, time: 1 }] } as unknown as Chat
}

function install(chats: Chat[], extra: Record<string, unknown> = {}): Chat[] {
    DBState.db = { characters: [{ type: 'character', chaId: 'A', name: 'A', chats, ...extra }] } as unknown as Database
    return DBState.db.characters[0].chats
}

beforeEach(() => mocks.mark.mockReset())

describe('planBulkPersona', () => {
    test('counts only eligible chats bound to a different persona', () => {
        const chats = [chat('a'), chat('b', 'p1'), chat('c', 'p2'), chat('d', ''), archived('e', 'p2')]
        const plan = planBulkPersona(chats, 'p1')
        expect(plan.other).toBe(1)
        expect(plan.archived).toBe(1)
        expect(plan.eligible).toHaveLength(4)
    })

    test('the default persona counts every binding as another', () => {
        expect(planBulkPersona([chat('a', 'p1'), chat('b'), chat('c', '')], '').other).toBe(1)
    })
})

describe('applyBulkPersona', () => {
    test('an archived chat that reaches the write is left alone and counted', () => {
        const chats = install([chat('a'), archived('old', 'p2')])
        const result = applyBulkPersona('A', chats, 'p1', 'replace')
        expect(result).toEqual({ bound: 1, kept: 0, archived: 1 })
        expect(DBState.db.characters[0].chats.map((c) => c.bindedPersona)).toEqual(['p1', 'p2'])
        expect(mocks.mark).toHaveBeenCalledWith('A')
    })

    test('keep leaves other-persona chats and binds the unbound ones', () => {
        const chats = install([chat('a'), chat('b', 'p2'), chat('c', ''), chat('d', 'p1')])
        const result = applyBulkPersona('A', chats, 'p1', 'keep')
        expect(result).toEqual({ bound: 2, kept: 1, archived: 0 })
        expect(DBState.db.characters[0].chats.map((c) => c.bindedPersona)).toEqual(['p1', 'p2', 'p1', 'p1'])
    })

    test('replace rebinds every eligible chat', () => {
        const chats = install([chat('a'), chat('b', 'p2')])
        expect(applyBulkPersona('A', chats, 'p1', 'replace')?.bound).toBe(2)
    })

    test('a missing or archived character writes and marks nothing', () => {
        const chats = install([chat('a')], { coldstorage: true })
        expect(applyBulkPersona('A', chats, 'p1', 'replace')).toBeNull()
        expect(applyBulkPersona('missing', chats, 'p1', 'replace')).toBeNull()
        expect(DBState.db.characters[0].chats[0].bindedPersona).toBeUndefined()
        expect(mocks.mark).not.toHaveBeenCalled()
    })
})
