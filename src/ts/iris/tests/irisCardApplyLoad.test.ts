// @vitest-environment node
/**
 * `characters.ts` loads when a lifecycle Apply needs it and not before. A factory counter on the module reads 0 after
 * `irisCardApply.ts` is imported and after a field card's Discard, and 1 after a lifecycle Apply with the default loader. The
 * import is a dynamic one inside `applyLifecycle`: it keeps the static graph honest and the seam testable (`stores.svelte` and
 * `globalApi.svelte` are doubles because they reach `characters.ts` themselves).
 */
import { describe, expect, test, vi } from 'vitest'

const loads = vi.hoisted(() => ({ characters: 0 }))
vi.mock('src/ts/characters', () => {
    loads.characters += 1
    return {}
})
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: { characters: [], utilityConversations: [] } }, selIdState: { selId: -1 } }))
vi.mock('src/ts/globalApi.svelte', () => ({ requestSaveNow: () => {}, getSaveMarkCount: () => 0 }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))

import { DBState } from 'src/ts/stores.svelte'
import { irisCardsMember } from 'src/ts/process/utility/conversations/irisCards'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { LIFECYCLE_FP } from '../irisCardFacts'

function seed(draft: Parameters<typeof irisCardsMember>[0][number]): void {
    ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = [{
        id: 'c1',
        record: { mode: 'utility', workspaceId: null, preset: null, title: 'c1', createdAt: 1, updatedAt: 2 },
        turns: [{ id: 'u1', role: 'user', content: 'x', at: 1 }, { id: 'a1', role: 'assistant', content: 'y', at: 2, state: 'done', irisCards: irisCardsMember([draft]) }],
    }] as unknown as Conversation[]
}

describe('E5-T21 the lazy load of characters.ts', () => {
    test('0 after importing irisCardApply and after a field card is discarded; 1 after a lifecycle Apply', async () => {
        resetConversationWriter()
        const apply = await import('../irisCardApply')
        expect(loads.characters).toBe(0)

        seed({ tool: 'iris-propose-character-edit', target: { k: 'character', id: 'gone' }, args: { description: 'x' }, fp: 'f' })
        await apply.discardHybridCard('c1', 'a1', 1, { requestSave: () => {}, now: () => 1 })
        expect(loads.characters).toBe(0)

        seed({ tool: 'iris-propose-character-create', target: { k: 'new-character' }, args: { name: 'Mira' }, fp: LIFECYCLE_FP })
        await apply.applyHybridCard('c1', 'a1', 1, { requestSave: () => {}, now: () => 1 })
        expect(loads.characters).toBe(1)
    })
})
