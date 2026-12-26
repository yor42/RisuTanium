// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'

// msgpackr decides once, when it is evaluated, whether to use Node's Buffer, and its Buffer path fails under vitest's Node.
await vi.hoisted(async () => {
    const holder = globalThis as { Buffer?: typeof Buffer }
    const kept = holder.Buffer
    delete holder.Buffer
    try {
        await import('msgpackr/index-no-eval')
    } finally {
        holder.Buffer = kept
    }
})
vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/globalApi.svelte', () => ({ forageStorage: {} }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no store in this test') } }))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => ({}), presetTemplate: { name: 'test' }, appVer: '0.0.0-test' }))
vi.mock('src/ts/alert', () => ({ alertClear: vi.fn(), alertWait: vi.fn(), alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable(null), DBState: { db: {} } }
})
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: true, isIOS: () => false }))

import { withoutForkOnlyChatData } from '../../../drive/exportAlternatives'
import { expandBranchChats } from '../../../drive/exportBranches'
import { encodeRisuSaveStreamed } from '../../risuSave'
import type { Chat, Database } from '../../database.svelte'
import { detachTail } from '../../../process/chatTree'
import { bootToday, bootWritten } from './altSharedWorld'
import { grow, HEAVY, plainChat, turn } from './rerollChatFixtures'

/**
 * The `.bin` of a database as the export builds it: a kept branch becomes a chat of its own, and fork-only data is left
 * out. `chats` are the chats the file is written from.
 */
function binOf(database: Database): { bytes: Buffer, chats: Chat[] } {
    let n = 0
    const characters = (database as unknown as { characters: Parameters<typeof expandBranchChats>[0][] }).characters
        .map(slot => withoutForkOnlyChatData(expandBranchChats(slot, () => true, () => `new-${n++}`).character))
    const bytes = Buffer.concat(encodeRisuSaveStreamed({ ...database, characters } as unknown as Database).pieces)
    return { bytes, chats: characters[0].chats }
}

describe('W19: the stored form does not reach a .bin', () => {
    test('the heavy chat gives the same bytes whether its kept rerolls are stored in the form of today or shared', async () => {
        const grown = grow(HEAVY)
        // A reroll alone is left out of a .bin; a kept turn with its user message becomes a chat, with its parked memory.
        for (let n = 0; n < 3; n++) {
            expect(detachTail(grown.chat, grown.chat.message.length - 2)).toBe(true)
            turn(grown)
        }
        const chat = plainChat(grown.chat)
        chat.id = 'c-bin'
        const today = await bootToday([chat])
        const shared = await bootWritten([chat])
        const { bytes, chats } = binOf(shared.db)
        expect(chats.length).toBeGreaterThan(1)
        expect(chats.slice(1).every(one => (one.hypaV3Data?.summaries.length ?? 0) > 0)).toBe(true)
        expect(bytes.length).toBeGreaterThan(100_000)
        expect(bytes.equals(binOf(today.db).bytes)).toBe(true)
    }, 120_000)
})
