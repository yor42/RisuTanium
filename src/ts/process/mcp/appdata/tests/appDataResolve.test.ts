/**
 * Resolution over phase 1: an exact chaId wins over a name, in-scope matches win over out-of-scope ones, several matches
 * are ambiguous, and anything not listable resolves to nothing, whatever its name or id.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))

import type { Slot } from '../appDataAdmit'
import { resolveCharacter } from '../appDataResolve'
import { makeCharacter } from './fixtures'

describe('resolveCharacter', () => {
    test('an in-scope id or name selects the item, an out-of-scope listable one is reported as such', () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob' })
        const slots: Slot[] = [a, b]
        const scope = new Set([a.chaId])
        expect(resolveCharacter('Alice', slots, scope)).toMatchObject({ status: 'in-scope', item: { chaId: a.chaId } })
        expect(resolveCharacter(a.chaId, slots, scope)).toMatchObject({ status: 'in-scope', item: { chaId: a.chaId } })
        expect(resolveCharacter('Bob', slots, scope)).toMatchObject({ status: 'out-of-scope', listed: { chaId: b.chaId } })
        expect(resolveCharacter(b.chaId, slots, scope)).toMatchObject({ status: 'out-of-scope' })
        expect(resolveCharacter('Nobody', slots, scope)).toEqual({ status: 'none' })
    })

    test('an exact chaId wins over a name that equals another character\'s chaId', () => {
        const a = makeCharacter({ name: 'one' })
        const b = makeCharacter({ name: a.chaId })
        const slots: Slot[] = [a, b]
        const scope = new Set([a.chaId, b.chaId])
        expect(resolveCharacter(a.chaId, slots, scope)).toMatchObject({ status: 'in-scope', item: { chaId: a.chaId } })
    })

    test('a shared name picks the in-scope one, or is ambiguous among several of one kind', () => {
        const a = makeCharacter({ name: 'Twin' })
        const b = makeCharacter({ name: 'Twin' })
        const c = makeCharacter({ name: 'Twin' })
        const slots: Slot[] = [a, b, c]
        expect(resolveCharacter('Twin', slots, new Set([b.chaId]))).toMatchObject({ status: 'in-scope', item: { chaId: b.chaId } })
        expect(resolveCharacter('Twin', slots, new Set([a.chaId, b.chaId]))).toEqual({ status: 'ambiguous', ids: [a.chaId, b.chaId] })
        expect(resolveCharacter('Twin', slots, new Set())).toEqual({ status: 'ambiguous-listed', ids: [a.chaId, b.chaId, c.chaId] })
    })

    test('a trashed, group or doubly held character resolves to nothing by id and by name', () => {
        const trashed = makeCharacter({ name: 'Trashed', trashTime: 3 })
        const group = { ...makeCharacter({ name: 'Grp' }), type: 'group' } as unknown as Slot
        const d1 = makeCharacter({ name: 'Dup', chaId: 'dup' })
        const d2 = makeCharacter({ name: 'Dup', chaId: 'dup' })
        const slots: Slot[] = [trashed, group, d1, d2]
        const scope = new Set([trashed.chaId, group.chaId, 'dup'])
        for (const given of ['Trashed', trashed.chaId, 'Grp', group.chaId, 'Dup', 'dup']) {
            expect(resolveCharacter(given, slots, scope), given).toEqual({ status: 'none' })
        }
    })
})
