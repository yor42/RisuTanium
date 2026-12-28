// @vitest-environment node
/**
 * A settings Apply keeps the old value without loading what only the Undo needs: the live state and, through it, the Studio
 * preset adapter.
 */
import { describe, expect, test, vi } from 'vitest'

const loads = vi.hoisted(() => ({ undoState: 0, presetTarget: 0 }))
vi.mock('src/ts/iris/irisUndoState', () => {
    loads.undoState += 1
    return { undoStateOf: () => null }
})
vi.mock('src/ts/studio/edit/presetTarget', () => {
    loads.presetTarget += 1
    return {}
})
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: { characters: [], modules: [], enabledModules: [], utilityConversations: [], temperature: 80 } }, selIdState: { selId: -1 } }))
vi.mock('src/ts/globalApi.svelte', () => ({ requestSaveNow: () => {}, getSaveMarkCount: () => 0 }))
vi.mock('src/ts/model/modellist', () => ({ getModelList: () => [], getModelInfo: (id: string) => ({ id, name: id, fullName: id }), LLMFormat: {} }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))

import { DBState } from 'src/ts/stores.svelte'
import { getSavedConversation, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { irisCardsMember, readIrisCardShapes } from 'src/ts/process/utility/conversations/irisCards'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import { applyHybridCard } from '../irisCardApply'
import { ownedFpOf } from '../irisCardFacts'
import { parseSettingsArgs, snapshotSettings } from '../irisSettingsProposal'

describe('the lazy load of the Undo state', () => {
    test('a settings Apply stores the old value and loads neither the live state nor the preset adapter', async () => {
        resetConversationWriter()
        const parsed = parseSettingsArgs({ temperature: 90 })
        const snapshot = parsed.ok ? snapshotSettings(parsed.parsed) : null
        if (snapshot === null || !snapshot.ok) throw new Error('the settings proposal did not build')
        const draft = { tool: 'iris-propose-settings-edit', target: { k: 'settings' as const }, args: { temperature: 90 }, fp: ownedFpOf(snapshot.proposal) }
        ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = [{
            id: 'c1',
            record: { mode: 'utility', workspaceId: null, preset: null, title: 'c1', createdAt: 1, updatedAt: 2 },
            turns: [{ id: 'u1', role: 'user', content: 'x', at: 1 }, { id: 'a1', role: 'assistant', content: 'y', at: 2, state: 'done', irisCards: irisCardsMember([draft]) }],
        }] as unknown as Conversation[]
        const ops = { setModuleGlobal: () => {}, editPersona: () => true, refreshLook: () => {} }
        expect(await applyHybridCard('c1', 'a1', 1, { requestSave: () => {}, now: () => 1, owned: { load: async () => ops } })).toMatchObject({ decision: 'applied' })
        const read = readIrisCardShapes(getSavedConversation('c1')!.turns[1])
        expect(read.kind === 'items' && read.items[0].kind === 'decided' && read.items[0].item.undo).toMatchObject({ kept: true })
        expect(loads).toEqual({ undoState: 0, presetTarget: 0 })
    })
})
