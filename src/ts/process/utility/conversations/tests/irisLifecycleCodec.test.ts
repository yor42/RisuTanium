// @vitest-environment node
/**
 * The persisted shape of the delete and create items: carried unchanged by an outcome write on a sibling (D-1), read back
 * whole after the store2 frames a `.rtb` carries (E5-T11), and a created character with its order entry through the same
 * encoder (E5-T2). Members are built the way a run builds them (`irisCardsMember`).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { assembleDatabase, unitMapSource } from '../../../../storage/store2/codec'
import { canonicalJson } from '../../../../storage/store2/format/canonicalJson'
import { assembled, conversation as codecConversation, dbWith, plain, turn as codecTurn } from '../../../../storage/tests/store2/conversationFixtures'
import { asDatabase, buildSmall, type Obj } from '../../../../storage/tests/store2/codecFixtures'
import { roundTrip } from '../../../../storage/tests/store2/codecFixtures'
import { DBState } from '../../../../stores.svelte'
import { getSavedConversation, resetConversationWriter, setConversationHooks, writeIrisCardOutcome } from '../conversationStore'
import { decidedItem, irisCardsMember, readIrisCardShapes, type IrisCardDraft, type PendingIrisItem } from '../irisCards'
import { LIFECYCLE_FP } from '../../../../iris/irisCardFacts'
import type { Conversation, Turn } from '../conversationModel'

const CREATE: IrisCardDraft = { tool: 'iris-propose-character-create', target: { k: 'new-character' }, args: { name: 'Mira', lorebook: [{ comment: 'c' }] }, fp: LIFECYCLE_FP }
const DELETE: IrisCardDraft = { tool: 'iris-propose-character-delete', target: { k: 'character', id: 'cha-1' }, args: {}, fp: LIFECYCLE_FP }
const EDIT: IrisCardDraft = { tool: 'iris-propose-character-edit', target: { k: 'character', id: 'cha-1' }, args: { description: 'x' }, fp: 'fp-1' }

const member = () => irisCardsMember([CREATE, DELETE, EDIT])
const db = () => DBState.db as unknown as { utilityConversations: unknown }

describe('E5-D-1 and E5-T11 the items in a stored turn', () => {
    beforeEach(() => {
        resetConversationWriter()
        setConversationHooks({ requestSaveNow: () => {}, fetchLogRedactor: () => (_field, text) => text })
    })

    test('a create item stores no id member in its target, and a delete item stores its chaId', () => {
        const items = (member() as { items: Array<{ target: Record<string, unknown> }> }).items
        expect(canonicalJson(items[0].target as never)).toBe('{"k":"new-character"}')
        expect(canonicalJson(items[1].target as never)).toBe('{"id":"cha-1","k":"character"}')
    })

    test('the store2 frames carry both items whole and the reader reads them pending', () => {
        const source = dbWith([codecConversation('c1', [codecTurn('u1', 'user', 's'), codecTurn('a1', 'assistant', 'p', { irisCards: member() })])])
        const read = assembled(roundTrip(source).first)
        expect(plain(read)).toEqual(plain(source.utilityConversations))
        const turn = (read[0].turns as Turn[])[1]
        const shapes = readIrisCardShapes(turn)
        expect(shapes.kind === 'items' && shapes.items.map((item) => item.kind)).toEqual(['pending', 'pending', 'pending'])
    })

    test('D-1 an outcome write on a sibling carries the create and delete items byte-equal', () => {
        const turns = [{ id: 'u1', role: 'user', content: 's', at: 1 }, { id: 'a1', role: 'assistant', content: 'p', at: 2, state: 'done', irisCards: member() }]
        db().utilityConversations = [{ id: 'c1', record: { mode: 'utility', workspaceId: null, preset: null, title: 'c1', createdAt: 1, updatedAt: 2 }, turns }] as unknown as Conversation[]
        const itemsOf = () => (getSavedConversation('c1')!.turns[1].irisCards as { items: unknown[] }).items
        const before = itemsOf().map((item) => canonicalJson(JSON.parse(JSON.stringify(item))))
        const pending = readIrisCardShapes(getSavedConversation('c1')!.turns[1])
        const third = pending.kind === 'items' && pending.items[2].kind === 'pending' ? pending.items[2].item : null
        expect(writeIrisCardOutcome('c1', 'a1', 3, decidedItem(third as PendingIrisItem, 'applied', 9), before[2])).toEqual({ ok: true })
        const after = itemsOf().map((item) => canonicalJson(JSON.parse(JSON.stringify(item))))
        expect(after[0]).toBe(before[0])
        expect(after[1]).toBe(before[1])
        expect(after[2]).not.toBe(before[2])
    })

    test('a decided create keeps the chaId of the character in its parts, through the frames', () => {
        const pending = readIrisCardShapes({ id: 'a', role: 'assistant', content: '', at: 1, irisCards: irisCardsMember([CREATE]) } as Turn)
        const item = pending.kind === 'items' && pending.items[0].kind === 'pending' ? pending.items[0].item : null
        const decided = decidedItem(item as PendingIrisItem, 'applied', 5, { created: 'new-cha' })
        expect(decided.parts).toEqual({ lore: 1, created: 'new-cha' })
        expect(decided.target).toEqual({ k: 'new-character' })
        const source = dbWith([codecConversation('c1', [codecTurn('a1', 'assistant', 'p', { irisCards: { v: 1, items: [JSON.parse(JSON.stringify(decided))] } })])])
        const read = assembled(roundTrip(source).first)
        const shapes = readIrisCardShapes((read[0].turns as Turn[])[0])
        expect(shapes.kind === 'items' && shapes.items[0].kind).toBe('decided')
        expect(decidedItem(item as PendingIrisItem, 'discarded', 5, { created: 'x' }).parts).toEqual({ lore: 1 })
        expect(decidedItem(item as PendingIrisItem, 'unusable', 5, { created: 'x' }).parts).toEqual({ lore: 1 })
    })
})

describe('E5-T2 a created and a trashed character through the encoder', () => {
    test('the new character, its order entry, trashTime and trashOrigins reload as stored', () => {
        const small = buildSmall(1) as unknown as Obj
        const created = { type: 'character', chaId: 'made-1', name: 'Mira', desc: 'About', firstMessage: 'Hi', chats: [{ id: 'k', message: [], note: '', name: 'Chat 1', localLore: [] }], chatPage: 0, globalLore: [] }
        const source = asDatabase({
            ...small,
            archiveCharacters: false,
            characters: [...(small.characters as unknown[]), created],
            characterOrder: [...((small.characterOrder as unknown[]) ?? []), 'made-1'],
            trashOrigins: [{ chaId: 'made-1', at: 5, folder: 'f1' }],
        } as Obj)
        const trip = roundTrip(source)
        const back = assembleDatabase(trip.first.manifest, unitMapSource(trip.first.units)) as unknown as Obj
        const characters = back.characters as Array<{ chaId: string, name: string }>
        expect(characters.some((character) => character.chaId === 'made-1' && character.name === 'Mira')).toBe(true)
        expect((back.characterOrder as unknown[]).includes('made-1')).toBe(true)
        expect(back.trashOrigins).toEqual([{ chaId: 'made-1', at: 5, folder: 'f1' }])
    })
})