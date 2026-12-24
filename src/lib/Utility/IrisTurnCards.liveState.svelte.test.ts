// @vitest-environment jsdom
/**
 * The decided create and delete rows of a turn read the live trash state of their subject (UI2-T6). The database here is a
 * reactive `$state` object built inside the mock factory, so a write through it is the write the app's own store sees; the row
 * must re-read with no `refreshKey`, `version` or selection change. A plain-object database could not prove that.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => 0, requestSaveNow: () => {} }))
vi.mock('src/ts/characterPick', () => ({ changeCharOrAlert: async () => true }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: { characters: [], modules: [] } })
    return {
        DBState: state,
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: () => {},
    }
})

import { DBState } from 'src/ts/stores.svelte'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { assembled, conversation as codecConversation, dbWith, turn as codecTurn } from 'src/ts/storage/tests/store2/conversationFixtures'
import { roundTrip } from 'src/ts/storage/tests/store2/codecFixtures'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { decidedItem, IRIS_CREATE_TOOL, IRIS_DELETE_TOOL, type PendingIrisItem } from 'src/ts/process/utility/conversations/irisCards'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import { evictIrisCards } from 'src/ts/iris/irisCardLive'
import IrisTurnCards from './IrisTurnCards.svelte'

const characters = (): Record<string, unknown>[] => DBState.db.characters as unknown as Record<string, unknown>[]

const slot = (chaId: string, name: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    type: 'character', chaId, name, desc: '', firstMessage: '', chats: [], chatPage: 0, customscript: [], globalLore: [], triggerscript: [], ...extra,
})

const pending = (n: number, tool: string, target: PendingIrisItem['target']): PendingIrisItem => ({ n, state: 'pending', tool, target, args: {}, fp: 'fp' })

function seedDecided(): void {
    const items = [
        decidedItem(pending(1, IRIS_CREATE_TOOL, { k: 'new-character' }), 'applied', 7, { created: 'N1' }),
        decidedItem(pending(2, IRIS_DELETE_TOOL, { k: 'character', id: 'R1' }), 'applied', 7),
    ]
    const turns = [codecTurn('u1', 'user', 'suggest'), codecTurn('a1', 'assistant', 'proposed', { irisCards: { v: 1, items } })]
    const read = assembled(roundTrip(dbWith([codecConversation('c1', turns)])).first)
    ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = read as unknown as Conversation[]
}

const mounted: object[] = []

/** Lets the row effect and its dynamic imports finish; the first mount loads the note module, which can take a while. */
async function settle(until?: () => boolean): Promise<void> {
    const deadline = Date.now() + 30_000
    for (let spin = 0; spin < 30 || (until !== undefined && !until() && Date.now() < deadline); spin++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        flushSync()
    }
}

const rowTexts = (root: HTMLElement): string[] => Array.from(root.querySelectorAll('[data-part="utility-iris-card-state"]')).map((el) => el.textContent ?? '')

beforeEach(() => {
    resetConversationWriter()
    DBState.db.characters = [slot('N1', 'Mira'), slot('R1', 'Rin', { trashTime: 5 })] as unknown as typeof DBState.db.characters
    evictIrisCards('c1')
})

afterEach(async () => {
    for (const instance of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.innerHTML = ''
    evictIrisCards('c1')
})

describe('UI2-T6 a decided lifecycle row follows the live trash state of its subject', () => {
    test('the create row and the delete row change when the subject is trashed or restored, with no re-read signal', async () => {
        seedDecided()
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push(mount(IrisTurnCards, { target, props: { conversationId: 'c1', turnId: 'a1' } }))
        await settle(() => rowTexts(target).length === 2)

        const createBase = fillLang(language.iris.noteCreated, { name: 'Mira' })
        const deleteBase = fillLang(language.iris.noteDeleted, { name: 'Rin' })
        // Positive control: the fixture reaches both decided rows under the reactive database.
        expect(rowTexts(target)).toEqual([createBase, deleteBase])

        characters()[0].trashTime = 1
        delete characters()[1].trashTime
        await settle()

        const texts = rowTexts(target)
        expect(texts[0]).not.toBe(createBase)
        expect(texts[0]).toBe(fillLang(language.iris.noteCreateTrashed, { name: 'Mira' }))
        expect(texts[1]).not.toBe(deleteBase)
        expect(texts[1]).toBe(fillLang(language.iris.noteDeleteRestored, { name: 'Rin' }))
    })
})
describe('T19 a decided row whose character is gone from the library carries no name', () => {
    function seedGone(): void {
        const items = [
            decidedItem(pending(1, IRIS_CREATE_TOOL, { k: 'new-character' }), 'applied', 7, { created: 'PURGED1' }),
            decidedItem(pending(2, IRIS_DELETE_TOOL, { k: 'character', id: 'PURGED2' }), 'applied', 7),
            decidedItem(pending(3, IRIS_DELETE_TOOL, { k: 'character', id: 'PURGED3' }), 'discarded', 7),
            decidedItem(pending(4, IRIS_DELETE_TOOL, { k: 'character', id: 'R1' }), 'discarded', 7),
        ]
        const turns = [codecTurn('u1', 'user', 'suggest'), codecTurn('a1', 'assistant', 'proposed', { irisCards: { v: 1, items } })]
        const read = assembled(roundTrip(dbWith([codecConversation('c1', turns)])).first)
        ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = read as unknown as Conversation[]
    }

    test('the created, deleted and discarded-delete rows read the name-free text, and a discarded delete of a listed character keeps its name', async () => {
        seedGone()
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push(mount(IrisTurnCards, { target, props: { conversationId: 'c1', turnId: 'a1' } }))
        await settle(() => rowTexts(target).length === 4)
        expect(rowTexts(target)).toEqual([
            language.iris.noteCreatedGone,
            language.iris.noteDeletedGone,
            language.iris.noteDeleteDiscardedGone,
            fillLang(language.iris.noteDeleteDiscarded, { name: 'Rin' }),
        ])
        for (const text of rowTexts(target)) {
            expect(text).not.toContain(language.iris.scriptUnnamed)
        }
    })
})
