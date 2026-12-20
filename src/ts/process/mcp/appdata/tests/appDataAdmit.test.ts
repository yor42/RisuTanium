/**
 * T-ADM1 (phase 1 candidates), T-PRIV1 and T-PRIV2 (private refuses every part, live or cold), T-COLD1 (no read
 * without admission) and T-FRZ (loading mutates nothing).
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({
    vaultKnownPlaintexts: () => [],
}))

import { admitItem, listable, listableItems, loadAdmitted, type AppDataPart, type Slot } from '../appDataAdmit'
import { partText, searchOffsets } from '../appDataText'
import { coldReader, makeCharacter, makeChat, makeDb, stubOf } from './fixtures'

const ALL_PARTS: AppDataPart[] = ['info', 'greetings', 'creator_notes', 'background', 'lorebook', 'regex', 'scripts', 'chat']

function inScope(slots: Slot[], owner: Slot, ...more: Slot[]) {
    const scope = new Set([owner.chaId, ...more.map((slot) => slot.chaId)])
    return admitItem(owner, slots, scope)
}

describe('phase 1', () => {
    test('T-ADM1 only a character that is not trashed, not a group and the only holder of its chaId is listable', () => {
        const a = makeCharacter({ name: 'A' })
        const trashed = makeCharacter({ name: 'T', trashTime: 5 })
        const group = { ...makeCharacter({ name: 'G' }), type: 'group' as const } as unknown as Slot
        const twin1 = makeCharacter({ name: 'W1', chaId: 'twin' })
        const twin2 = makeCharacter({ name: 'W2', chaId: 'twin' })
        const slots: Slot[] = [a, trashed, group, twin1, twin2]
        expect(listableItems(slots).map((item) => item.name)).toEqual(['A'])
        expect(listable(trashed, slots)).toBe(false)
        expect(listable(group, slots)).toBe(false)
        expect(listable(twin1, slots)).toBe(false)
        expect(listable(null, slots)).toBe(false)
        for (const refused of [trashed, group, twin1, twin2]) {
            expect(inScope(slots, refused)).toBeNull()
        }
        expect(inScope(slots, a)).not.toBeNull()
    })

    test('T-ADM1 a character granted and then trashed, or given a second holder, is no longer admitted', () => {
        const a = makeCharacter()
        const slots: Slot[] = [a]
        const scope = new Set([a.chaId])
        expect(admitItem(a, slots, scope)).not.toBeNull()
        a.trashTime = 9
        expect(admitItem(a, slots, scope)).toBeNull()
        a.trashTime = undefined
        const second = makeCharacter({ chaId: a.chaId })
        expect(admitItem(a, [a, second], scope)).toBeNull()
    })

    test('a listable character outside the scope is listed but not admitted', () => {
        const a = makeCharacter()
        const b = makeCharacter()
        const slots: Slot[] = [a, b]
        expect(listableItems(slots).map((item) => item.chaId)).toEqual([a.chaId, b.chaId])
        expect(admitItem(b, slots, new Set([a.chaId]))).toBeNull()
    })

    test('a null entry among the slots is skipped', () => {
        const a = makeCharacter()
        expect(listableItems([null as unknown as Slot, a]).map((item) => item.chaId)).toEqual([a.chaId])
    })
})

describe('phase 2', () => {
    test('T-PRIV1 a private live character refuses every part, chat included', async () => {
        const owner = makeCharacter({ license: 'private', desc: 'secret card' })
        const item = inScope([owner], owner)!
        for (const part of ALL_PARTS) {
            expect(await loadAdmitted(item, part, { db: makeDb() })).toEqual({ status: 'private' })
        }
    })

    test('T-PRIV1 a private cold character refuses every part although its stub carries no licence', async () => {
        const full = makeCharacter({ license: 'private' })
        const stub = stubOf(full)
        expect(stub.license).toBeUndefined()
        const cold = coldReader([full])
        const item = inScope([stub], stub)!
        for (const part of ALL_PARTS) {
            expect(await loadAdmitted(item, part, { db: makeDb(), readCold: cold.read })).toEqual({ status: 'private' })
        }
        expect(cold.reads.length).toBe(ALL_PARTS.length)
    })

    test('T-PRIV2 the search sources of an in-scope private character do not exist: nothing is readable to match a query in them', async () => {
        const owner = makeCharacter({
            license: 'private',
            desc: 'needle',
            globalLore: [{ key: 'k', secondkey: '', insertorder: 1, comment: 'c', content: 'needle', mode: 'normal', alwaysActive: false, selective: false }],
            triggerscript: [{ comment: 'needle', type: 'start', conditions: [], effect: [] }] as never,
        })
        const item = inScope([owner], owner)!
        const hits: number[] = []
        for (const part of ALL_PARTS) {
            const loaded = await loadAdmitted(item, part, { db: makeDb() })
            if (loaded.status === 'ok') {
                hits.push(...searchOffsets(partText(loaded.source, part), 'needle'))
            }
        }
        expect(hits).toEqual([])
    })

    test('a live public character loads in place; the chat part carries its shown chat', async () => {
        const owner = makeCharacter({ chats: [makeChat(['a']), makeChat(['b'])], chatPage: 1 })
        const item = inScope([owner], owner)!
        const loaded = await loadAdmitted(item, 'chat', { db: makeDb() })
        expect(loaded.status).toBe('ok')
        if (loaded.status === 'ok') {
            expect(loaded.source.character).toBe(owner)
            expect(loaded.source.chat).toBe(owner.chats[1])
            expect(partText(loaded.source, 'chat', 0)).toBe('b')
        }
        const info = await loadAdmitted(item, 'info', { db: makeDb() })
        expect(info.status === 'ok' && info.source.chat).toBeNull()
    })

    test('a chat part without a chat is refused and chatOf can pick another chat', async () => {
        const owner = makeCharacter({ chats: [] })
        const item = inScope([owner], owner)!
        expect(await loadAdmitted(item, 'chat', { db: makeDb() })).toEqual({ status: 'no-chat' })
        const picked = makeChat(['picked'])
        const loaded = await loadAdmitted(item, 'chat', { db: makeDb(), chatOf: () => picked })
        expect(loaded.status === 'ok' && loaded.source.chat).toBe(picked)
    })

    test('a cold stub is read once as an independent copy and a failed read is not-loaded', async () => {
        const full = makeCharacter({ desc: 'cold desc' })
        const stub = stubOf(full)
        const cold = coldReader([full])
        const item = inScope([stub], stub)!
        const loaded = await loadAdmitted(item, 'info', { db: makeDb(), readCold: cold.read })
        expect(cold.reads).toEqual([full.chaId])
        expect(loaded.status === 'ok' && loaded.source.character).not.toBe(full)
        expect(loaded.status === 'ok' && partText(loaded.source, 'info')).toContain('desc: cold desc')
        expect(await loadAdmitted(item, 'info', { db: makeDb(), readCold: coldReader([]).read })).toEqual({ status: 'not-loaded' })
        const throwing = async (): Promise<never> => { throw new Error('boom') }
        expect(await loadAdmitted(item, 'info', { db: makeDb(), readCold: throwing })).toEqual({ status: 'not-loaded' })
    })

    test('a cold copy that turns out to be a group is refused', async () => {
        const full = makeCharacter()
        const stub = stubOf(full)
        const item = inScope([stub], stub)!
        const asGroup = async () => ({ status: 'ok' as const, character: { ...full, type: 'group' as const } as unknown as Slot })
        expect(await loadAdmitted(item, 'info', { db: makeDb(), readCold: asGroup })).toEqual({ status: 'group' })
    })

    test('T-COLD1 an out-of-scope stub is never read', async () => {
        const full = makeCharacter()
        const stub = stubOf(full)
        const cold = coldReader([full])
        expect(admitItem(stub, [stub], new Set(['someone-else']))).toBeNull()
        expect(cold.reads).toEqual([])
    })

    test('T-FRZ loading a frozen stub slot and a frozen database changes neither', async () => {
        const full = makeCharacter()
        const stub = Object.freeze(stubOf(full))
        const db = Object.freeze(makeDb())
        const item = inScope([stub], stub)!
        const loaded = await loadAdmitted(item, 'info', { db, readCold: coldReader([full]).read })
        expect(loaded.status).toBe('ok')
        expect(stub.coldstorage).toBe(`unit-${full.chaId}`)
    })
})
