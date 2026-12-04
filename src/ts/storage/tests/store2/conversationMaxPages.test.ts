// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} },
}) as unknown as typeof import('src/ts/stores.svelte'))

import { DBState } from 'src/ts/stores.svelte'
import { planScopedEncode } from 'src/ts/storage/store2/codec'
import type { EncodeOptions } from 'src/ts/storage/store2/codec'
import {
    appendUserTurn, createConversation, resetConversationWriter, setConversationHooks, setConversationWriterParams,
} from 'src/ts/process/utility/conversations/conversationStore'
import type { Conversation, Turn } from 'src/ts/process/utility/conversations/conversationModel'
import { asDatabase, buildSmall, fakeLists, seededEnv, type Obj } from './codecFixtures'

/**
 * E6 (#1266 S2): a readable conversation past the last allowed page is dropped by the encoder under skipUnsavableItems. The
 * writer makes that state unreachable by refusing any list that would need such a page, so every list the writer accepted
 * encodes with nothing skipped. The encoder's own skip stays as a backstop (conversationCodec).
 */

const turnOf = (id: string, text: string): Turn => ({ id, role: 'user', content: text, at: 1000 })
const conversationOf = (id: string, turns: Turn[] = []): Conversation => ({
    id, turns, record: { createdAt: 1, updatedAt: 1, mode: 'utility', workspaceId: null, preset: null, title: id } as unknown as Conversation['record'],
})

async function skippedBy(params: NonNullable<EncodeOptions['conversationParams']>): Promise<number> {
    const list = (DBState as unknown as { db: Obj }).db.utilityConversations
    const db = asDatabase({ ...(buildSmall(1) as unknown as Obj), archiveCharacters: false, utilityConversations: JSON.parse(JSON.stringify(list)) })
    const result = await planScopedEncode(
        db, { env: seededEnv(3), lists: fakeLists, seq: 1, createdAt: 1, conversationParams: params },
        { modules: true, characters: 'all', skipUnsavableItems: true },
    )
    return result.skippedItems.length
}

beforeEach(() => {
    ;(DBState as unknown as { db: Obj }).db = {}
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: () => {}, fetchLogRedactor: () => (_field, text) => text })
})

describe('E6: the writer never reaches the encoder skip', () => {
    test('creating past maxPages is refused at the page boundary, and the accepted list encodes with nothing skipped', async () => {
        const params = { pageEntries: 2, maxPages: 2 }
        setConversationWriterParams(params)

        const results = Array.from({ length: 6 }, (_, index) => createConversation(conversationOf(`c${index}`, [turnOf('t', 'x')])))

        expect(results.map((result) => result.ok)).toEqual([true, true, true, true, false, false])
        expect(await skippedBy(params)).toBe(0)
    })

    test('growth that would push the list to page maxPages + 1 is refused, and the accepted list encodes with nothing skipped', async () => {
        // Entries of one chunk each fill a page quickly; the byte cap, not the entry count, forces the second page.
        const params = { pageEntries: 64, pageCapBytes: 700, maxPages: 1, chunkCapBytes: 16 }
        setConversationWriterParams(params)
        let accepted = 0
        let refusal: string | undefined
        for (let index = 0; index < 40 && refusal === undefined; index++) {
            const id = `c${index % 2}`
            if (accepted === 0 || index < 2) {
                createConversation(conversationOf(id))
            }
            const result = appendUserTurn(id, turnOf(`t${index}`, 'y'.repeat(40)), null)
            if (result.ok === false) {
                refusal = result.reason
            } else {
                accepted += 1
            }
        }

        expect(refusal).toBe('too-many-pages')
        expect(accepted).toBeGreaterThan(0)
        expect(await skippedBy(params)).toBe(0)
    })
})
