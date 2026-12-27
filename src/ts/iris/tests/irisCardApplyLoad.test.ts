// @vitest-environment node
/**
 * `characters.ts` loads when a lifecycle Apply needs it and not before. A factory counter on the module reads 0 after
 * `irisCardApply.ts` is imported and after a field card's Discard, and 1 after a lifecycle Apply with the default loader. The
 * import is a dynamic one inside `applyLifecycle`: it keeps the static graph honest and the seam testable (`stores.svelte` and
 * `globalApi.svelte` are doubles because they reach `characters.ts` themselves).
 */
import { describe, expect, test, vi } from 'vitest'

const loads = vi.hoisted(() => ({ characters: 0, ownedApply: 0, moduleListOps: 0, personaList: 0 }))
vi.mock('src/ts/characters', () => {
    loads.characters += 1
    return {}
})
vi.mock('src/ts/iris/irisOwnedApply', () => {
    loads.ownedApply += 1
    return { applyOwnedCard: async () => ({ kind: 'ignored' }) }
})
vi.mock('src/ts/process/moduleListOps', () => {
    loads.moduleListOps += 1
    return {}
})
vi.mock('src/ts/personaList', () => {
    loads.personaList += 1
    return {}
})
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: { characters: [], utilityConversations: [], temperature: 80 } }, selIdState: { selId: -1 } }))
vi.mock('src/ts/globalApi.svelte', () => ({ requestSaveNow: () => {}, getSaveMarkCount: () => 0 }))
// The settings parser reads the model list; these tests suggest no model, so the list stays empty and the app graph behind it unloaded.
vi.mock('src/ts/model/modellist', () => ({ getModelList: () => [], getModelInfo: (id: string) => ({ id, name: id, fullName: id }), LLMFormat: {} }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))

import { DBState } from 'src/ts/stores.svelte'
import { irisCardsMember } from 'src/ts/process/utility/conversations/irisCards'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { LIFECYCLE_FP, ownedFpOf } from '../irisCardFacts'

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

describe('E6-T3 the owned Apply and its write operations load on use', () => {
    test('importing irisCardApply, the owned tools and the card reader loads none of them; a Discard loads none of them and an owned Apply loads the owned module only', async () => {
        resetConversationWriter()
        const apply = await import('../irisCardApply')
        await import('../irisCardLive')
        await import('../irisCardSink')
        await import('src/ts/process/mcp/irisclient')
        expect(loads.ownedApply).toBe(0)
        expect(loads.moduleListOps).toBe(0)
        expect(loads.personaList).toBe(0)

        seed({ tool: 'iris-propose-settings-edit', target: { k: 'settings' }, args: { temperature: 90 }, fp: 'f' })
        await apply.discardHybridCard('c1', 'a1', 1, { requestSave: () => {}, now: () => 1 })
        expect(loads.ownedApply).toBe(0)
        expect(loads.moduleListOps).toBe(0)
        expect(loads.personaList).toBe(0)

        const settings = await import('../irisSettingsProposal')
        const parsed = settings.parseSettingsArgs({ temperature: 90 })
        const snapshot = parsed.ok ? settings.snapshotSettings(parsed.parsed) : null
        if (snapshot === null || !snapshot.ok) throw new Error('the settings proposal did not build')
        seed({ tool: 'iris-propose-settings-edit', target: { k: 'settings' }, args: { temperature: 90 }, fp: ownedFpOf(snapshot.proposal) })
        await apply.applyHybridCard('c1', 'a1', 1, { requestSave: () => {}, now: () => 1 })
        expect(loads.ownedApply).toBe(1)
        expect(loads.moduleListOps).toBe(0)
        expect(loads.personaList).toBe(0)
    })
})
