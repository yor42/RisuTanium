/**
 * The title a conversation is shown under. Every import record is made by the real producer with the one plain title that
 * the import stores, so these are regression reproducers: showing the stored title instead fails the named rows.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { language } from 'src/lang'
import { DBState } from '../../../../stores.svelte'
import { TITLE_MAX, type Conversation } from '../conversationModel'
import { newConversationRecord } from '../conversationStore'
import { conversationTitle } from '../conversationTitle'

type Slot = { chaId: string, name?: unknown, type?: string, trashTime?: number }

function slots(...list: Array<Slot | null>): void {
    (DBState as unknown as { db: { characters?: unknown } }).db = { characters: list }
}

function imported(key: string): Conversation {
    const record = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: language.utility.irisHistoryTitle, at: 1, assistantId: 'A', importedFrom: key })
    return { id: key, record, turns: [] }
}

const named = (name: string): string => language.utility.irisHistoryNamed(name)

beforeEach(() => {
    slots({ chaId: 'a', name: 'Alice' }, null, { chaId: 'b', name: 'Bob', trashTime: 5 }, { chaId: 'g', name: 'Duo', type: 'group' })
})

describe('an Iris history import', () => {
    test('names its character or group, a trashed one included, so two imports are told apart', () => {
        expect(named('Alice')).toBe('Iris history: Alice')
        expect(['a', 'b', 'g'].map((id) => conversationTitle(imported(`dialogue:${id}`)))).toEqual([named('Alice'), named('Bob'), named('Duo')])
    })

    test('follows a rename and never writes the record', () => {
        const conversation = imported('dialogue:a')
        const before = JSON.stringify(conversation)
        slots({ chaId: 'a', name: 'Alicia' })

        expect(conversationTitle(conversation)).toBe(named('Alicia'))
        expect(JSON.stringify(conversation)).toBe(before)
    })

    test('of a character no slot holds is the history of a removed character, also without a character list', () => {
        expect(conversationTitle(imported('dialogue:gone'))).toBe(language.utility.irisHistoryRemovedCharacter)
        ;(DBState as unknown as { db: object }).db = {}
        expect(conversationTitle(imported('dialogue:a'))).toBe(language.utility.irisHistoryRemovedCharacter)
    })

    test('of the general bucket, or with an unreadable marker, keeps the stored title', () => {
        const unreadable = imported('dialogue:a')
        unreadable.record.importedFrom = 7

        expect(conversationTitle(imported('current_dialogue'))).toBe(language.utility.irisHistoryTitle)
        expect(conversationTitle(unreadable)).toBe(language.utility.irisHistoryTitle)
    })

    test.each([['blank', '  '], ['not a string', 5], ['absent', undefined]])('of a character whose name is %s shows the unnamed label', (_case, name) => {
        slots({ chaId: 'a', name })
        expect(conversationTitle(imported('dialogue:a'))).toBe(named(language.utility.sideChatUnnamed))
    })

    test('shows one bounded line of the name with bidirectional controls escaped', () => {
        slots({ chaId: 'a', name: '\u202eevil\nsecond line' })
        expect(conversationTitle(imported('dialogue:a'))).toBe(named('\\u202eevil'))
        slots({ chaId: 'a', name: 'x'.repeat(TITLE_MAX + 50) })
        expect(conversationTitle(imported('dialogue:a'))).toBe(named('x'.repeat(TITLE_MAX)))
    })
})

describe('C-T1 the import a keep-both copy made', () => {
    const copy = (key: string, title: string): Conversation => {
        const conversation = imported(key)
        conversation.record.title = title
        return conversation
    }

    test.each(['(Copy)', '(Copy 2)'])('keeps %s after the name worked out for it', (suffix) => {
        const title = `${language.utility.irisHistoryTitle} ${suffix}`
        expect(['a', 'g', 'gone'].map((id) => conversationTitle(copy(`dialogue:${id}`, title)))).toEqual([
            `${named('Alice')} ${suffix}`, `${named('Duo')} ${suffix}`, `${language.utility.irisHistoryRemovedCharacter} ${suffix}`,
        ])
        slots({ chaId: 'a', name: ' ' })
        expect(conversationTitle(copy('dialogue:a', title))).toBe(`${named(language.utility.sideChatUnnamed)} ${suffix}`)
    })

    test('without the marker, the name is shown as before; a title that only holds the word is not one', () => {
        expect(conversationTitle(copy('dialogue:a', 'Iris history (Copy) notes'))).toBe(named('Alice'))
        expect(conversationTitle(copy('dialogue:a', 'Iris history (Branch)'))).toBe(named('Alice'))
    })

    test('an ordinary title ending in (Copy) is unchanged', () => {
        const record = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: 'Trip (Copy)', at: 1, assistantId: 'A' })
        expect(conversationTitle({ id: 't', record, turns: [] })).toBe('Trip (Copy)')
    })
})

describe('any other conversation', () => {
    test('keeps its stored title, side chats included; a title that is not a string reads as none', () => {
        const record = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: 'Trip plan', at: 1, assistantId: 'A', sideChatOf: { k: 'character', id: 'a' } })

        expect(conversationTitle({ id: 's', record, turns: [] })).toBe('Trip plan')
        expect(conversationTitle({ id: 'n', record: { ...record, title: 42 as never }, turns: [] })).toBe('')
    })
})
