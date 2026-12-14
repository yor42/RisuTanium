// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { readChatListOf, readCoreOf } from '../../store2/codec/split'
import type { character } from '../../database.svelte'

type Slot = Parameters<typeof readCoreOf>[0]

/** A slot whose `chats` getter counts its reads. */
function slotWith(extra: Record<string, unknown>, chats: unknown[]): { slot: Slot, chatReads: () => number } {
    let reads = 0
    const slot = {
        chaId: 'cha-1',
        name: 'n',
        get chats(): unknown[] { reads++; return chats },
        ...extra,
    }
    return { slot: slot as unknown as character as Slot, chatReads: () => reads }
}

describe('the halves of the narrowed read each refuse a slot the narrowed read refuses', () => {
    test('the chats half never reads the chats of a slot with a toJSON, and the core half refuses it too', () => {
        const { slot, chatReads } = slotWith({ toJSON: () => ({}) }, [{ id: 'a' }])
        expect(readChatListOf(slot, one => one)).toBeNull()
        expect(chatReads()).toBe(0)
        expect(readCoreOf(slot)).toBeNull()
    })

    test('the chats half refuses a boxed slot and an array', () => {
        expect(readChatListOf([] as unknown as Slot, one => one)).toBeNull()
        expect(readChatListOf(new String('x') as unknown as Slot, one => one)).toBeNull()
    })

    test('the chats half reads ids, handles and keys of a plain slot without reading its core fields', () => {
        let coreReads = 0
        const { slot } = slotWith({}, [{ id: 'a' }, { id: 'a' }, {}])
        Object.defineProperty(slot, 'description', { enumerable: true, get: () => { coreReads++; return 'd' } })
        const read = readChatListOf(slot, one => one)
        expect(coreReads).toBe(0)
        expect(read?.cids).toHaveLength(3)
        expect(new Set(read?.cids).size).toBe(3)
        expect(read?.keys).toEqual(read?.live)
    })

    test('the chats half refuses a list with a hole, a non-object chat or a chat with a toJSON', () => {
        const hole: unknown[] = [{ id: 'a' }]
        hole[2] = { id: 'b' }
        for (const chats of [hole, [{ id: 'a' }, 5], [{ id: 'a', toJSON: () => ({}) }], [{ id: 3 }]]) {
            expect(readChatListOf(slotWith({}, chats).slot, one => one)).toBeNull()
        }
    })

    test('the core half returns the owner without the chats and without the derived and volatile fields', () => {
        const { slot, chatReads } = slotWith({ coldVersion: 3 }, [{ id: 'a' }])
        const read = readCoreOf(slot)
        expect(read?.chaId).toBe('cha-1')
        expect(read?.owner).toMatchObject({ chaId: 'cha-1', name: 'n' })
        expect(read?.owner).not.toHaveProperty('chats')
        expect(read?.owner).not.toHaveProperty('coldVersion')
        expect(chatReads()).toBe(0)
    })
})
