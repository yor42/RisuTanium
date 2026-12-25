// @vitest-environment jsdom

/**
 * #1266 S2: the saved-conversation History list. (G) = guard for a new rule: it fails when a scratch mutant removes the rule, but it is not a reproducer of an old defect.
 *
 * REAL: History, the conversation engine and writer, the workspace model. MOCKED: the confirm dialog and `DBState` (a
 * `$state` object, as the page holds it); the save request has no hook installed, so it does nothing.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    confirm: vi.fn(async (_message: string) => true),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))

import { language } from 'src/lang'
import type { Conversation, Placeholder, Turn } from 'src/ts/process/utility/conversations/conversationModel'
import { newConversationRecord, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { newUtilityConversation, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { hideSideChatLayer, sideChatLayer } from '../../SideChat/sideChatLayerState.svelte'
import ConversationHistory, { formatWhen, HISTORY_PAGE } from '../ConversationHistory.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(onopen?: () => void): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(ConversationHistory, { target, props: { onopen } })
    mounted.push({ instance, target })
    flushSync()
    return target
}

function all(root: HTMLElement, testId: string): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`))
}

function byId<T extends HTMLElement>(root: HTMLElement, testId: string): T {
    const found = root.querySelector<T>(`[data-testid="${testId}"]`)
    if (!found) {
        throw new Error(`no element ${testId}`)
    }
    return found
}

function titles(root: HTMLElement): string[] {
    return all(root, 'history-title').map((node) => node.textContent ?? '')
}

function rowOf(root: HTMLElement, title: string): HTMLElement {
    const found = all(root, 'history-row').find((row) => row.querySelector('[data-testid="history-title"]')?.textContent === title)
    if (!found) {
        throw new Error(`no row ${title}`)
    }
    return found
}

function buttonWithText(root: HTMLElement, text: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === text)
    if (!found) {
        throw new Error(`no button "${text}"`)
    }
    return found
}

interface Db { utilityConversations?: Array<Conversation | Placeholder>, taskPresets?: unknown[], utilityWorkspaces?: unknown[] }
const db = () => DBState.db as unknown as Db

const pair = (id: string): Turn[] => [
    { id: `${id}u`, role: 'user', content: 'q', at: 1 },
    { id: `${id}a`, role: 'assistant', content: 'a', at: 2, state: 'done' },
]

function stored(id: string, updatedAt: number, record: Record<string, unknown> = {}): Conversation {
    return {
        id,
        record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: `title ${id}`, at: 1 }), updatedAt, ...record },
        turns: pair(id),
    }
}

function unreadable(id: string, title?: string): Placeholder {
    return { id, storedEntry: {}, cause: 'damaged', ...(title === undefined ? {} : { title }) }
}

beforeEach(async () => {
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    resetConversationWriter()
    DBState.db = {
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'x', model: 'gpt4o' }],
        utilityWorkspaces: [
            { id: 'w1', name: 'Notes', createdAt: 1, files: [] },
            { id: 'w2', name: 'Code', createdAt: 2, files: [] },
        ],
        utilityConversations: [],
    } as never
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = ''
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
})

describe('the list (T15)', () => {
    test('(G) T15: conversations are listed by last update, newest first, with a mode badge', () => {
        db().utilityConversations = [stored('a', 100), stored('b', 300), stored('c', 200)]
        const root = open()

        expect(titles(root)).toEqual(['title b', 'title c', 'title a'])
        expect(all(root, 'history-badge').map((node) => node.textContent)).toEqual([language.utility.history.modeUtility, language.utility.history.modeUtility, language.utility.history.modeUtility])
        expect(byId(root, 'history-total').textContent).toBe(language.utility.history.total(3))
        expect(rowOf(root, 'title b').textContent).toContain(formatWhen(300))
    })

    // Regression reproducers for #2647 (these rows fail on the base, which has no side-chat marker, and pass after).
    test('T17: side chats carry the marker and their subject; an ordinary row carries neither', () => {
        DBState.db.characters = [{ chaId: 'here', name: 'Alice' }, { chaId: 'duo', name: 'Pair', type: 'group' }] as never
        db().utilityConversations = [
            stored('c', 400, { mode: 'hybrid', sideChatOf: { k: 'character', id: 'here' }, assistantId: 'A' }),
            stored('r', 300, { mode: 'hybrid', sideChatOf: { k: 'character', id: 'gone' }, assistantId: 'A' }),
            stored('g', 250, { mode: 'hybrid', sideChatOf: { k: 'group', id: 'lost' }, assistantId: 'A' }),
            stored('n', 200, { mode: 'hybrid', sideChatOf: { k: 'general' }, assistantId: 'A' }),
            stored('u', 150, { mode: 'hybrid', sideChatOf: { k: 'module', id: 'm' } }),
            stored('o', 100, { mode: 'hybrid' }),
        ]
        const root = open()
        const subject = (title: string) => rowOf(root, title).querySelector('[data-testid="history-side-chat-subject"]')?.textContent ?? null
        const marker = (title: string) => rowOf(root, title).querySelector('[data-testid="history-badge"]')?.textContent

        expect(marker('title c')).toBe(language.utility.sideChatMarker)
        expect(subject('title c')).toBe('Alice')
        expect(subject('title r')).toBe(language.utility.sideChatRemovedCharacter)
        expect(subject('title g')).toBe(language.utility.sideChatRemovedGroup)
        expect(subject('title n')).toBe(language.utility.sideChatGeneralTitle)
        expect(marker('title u')).toBe(language.utility.sideChatMarker)
        expect(subject('title u')).toBeNull()
        expect(marker('title o')).toBe(language.utility.history.modeHybrid)
        expect(subject('title o')).toBeNull()
    })

    test('#2917 R: Iris history imports with one stored title are listed, and asked about on Delete, under the name of their character', async () => {
        DBState.db.characters = [{ chaId: 'here', name: 'Alice' }, { chaId: 'duo', name: 'Pair', type: 'group' }] as never
        const title = language.utility.irisHistoryTitle
        db().utilityConversations = [
            stored('c', 400, { mode: 'hybrid', title, importedFrom: 'dialogue:here' }),
            stored('g', 300, { mode: 'hybrid', title, importedFrom: 'dialogue:duo' }),
            stored('r', 200, { mode: 'hybrid', title, importedFrom: 'dialogue:gone' }),
            stored('n', 100, { mode: 'hybrid', title, importedFrom: 'current_dialogue' }),
        ]
        const root = open()

        expect(titles(root)).toEqual(['Iris history: Alice', 'Iris history: Pair', language.utility.irisHistoryRemovedCharacter, title])

        DBState.db.characters[0].name = 'Alicia'
        flushSync()
        expect(titles(root)[0]).toBe('Iris history: Alicia')

        h.confirm.mockResolvedValueOnce(false)
        byId<HTMLButtonElement>(rowOf(root, 'Iris history: Alicia'), 'history-delete').click()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1))
        expect(h.confirm.mock.calls[0][0]).toBe(language.utility.history.deleteConfirm('Iris history: Alicia'))
    })

    test('T17: only the record a pair opens is not earlier; the other records of the pair are marked', () => {
        db().utilityConversations = [
            stored('first', 100, { mode: 'hybrid', sideChatOf: { k: 'general' }, assistantId: 'A' }),
            stored('second', 200, { mode: 'hybrid', sideChatOf: { k: 'general' }, assistantId: 'A' }),
            stored('other', 300, { mode: 'hybrid', sideChatOf: { k: 'general' }, assistantId: 'B' }),
            stored('plain', 50, { mode: 'hybrid' }),
        ]
        const root = open()
        const earlier = (title: string) => rowOf(root, title).querySelector('[data-testid="history-side-chat-earlier"]') !== null

        expect(earlier('title first')).toBe(true)
        expect(earlier('title second')).toBe(false)
        expect(earlier('title other')).toBe(false)
        expect(earlier('title plain')).toBe(false)
    })

    test('T18: resuming a side chat opens it in the layer and tells the screen; an ordinary row shows no layer', async () => {
        db().utilityConversations = [
            stored('side', 200, { mode: 'hybrid', sideChatOf: { k: 'general' }, assistantId: 'A' }),
            stored('plain', 100, { mode: 'hybrid' }),
        ]
        const opened = vi.fn()
        const root = open(opened)

        byId<HTMLButtonElement>(rowOf(root, 'title side'), 'history-resume').click()
        await vi.waitFor(() => expect(opened).toHaveBeenCalledTimes(1))
        expect(utilityConversation.conversationId).toBe('side')
        expect(sideChatLayer.shown).toBe(true)

        hideSideChatLayer()
        byId<HTMLButtonElement>(rowOf(root, 'title plain'), 'history-resume').click()
        await vi.waitFor(() => expect(opened).toHaveBeenCalledTimes(2))
        expect(utilityConversation.conversationId).toBe('plain')
        expect(sideChatLayer.shown).toBe(false)
    })

    test('(G) T15: the workspace filter keeps only that workspace, "no workspace" keeps the rest', () => {
        db().utilityConversations = [stored('a', 100, { workspaceId: 'w1' }), stored('b', 300, { workspaceId: 'w2' }), stored('c', 200)]
        const root = open()
        const select = root.querySelector<HTMLSelectElement>('select')!

        select.value = 'ws:w1'
        select.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(titles(root)).toEqual(['title a'])

        select.value = 'none'
        select.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(titles(root)).toEqual(['title c'])

        select.value = 'all'
        select.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(titles(root)).toHaveLength(3)
    })

    test('(G) T15: Resume restores the workspace lock and the preset, and tells the screen', async () => {
        const conversation = stored('a', 100, { workspaceId: 'w1', preset: { id: 'p1', name: 'Fixer' } })
        db().utilityConversations = [conversation]
        const opened = vi.fn()
        const root = open(opened)

        byId<HTMLButtonElement>(rowOf(root, 'title a'), 'history-resume').click()
        await vi.waitFor(() => expect(opened).toHaveBeenCalledTimes(1))

        expect(utilityConversation.conversationId).toBe('a')
        expect(utilityConversation.workspaceId).toBe('w1')
        expect(utilitySelection.presetId).toBe('p1')
        expect(utilityConversation.turns.map((turn) => turn.content)).toEqual(['q', 'a'])
        expect(h.confirm).not.toHaveBeenCalled()
    })

    test('(G) MC-3374: a conversation whose workspace was deleted has Resume disabled with a reason, and still opens read-only', async () => {
        db().utilityConversations = [stored('g', 100, { workspaceId: 'deleted-ws' }), stored('k', 200, { workspaceId: 'w1' })]
        const opened = vi.fn()
        const root = open(opened)

        const gone = rowOf(root, 'title g')
        const resume = byId<HTMLButtonElement>(gone, 'history-resume')
        expect(resume.disabled).toBe(true)
        expect(resume.textContent).toBe(language.utility.history.resume)
        expect(byId(gone, 'history-workspace-gone').textContent).toBe(language.utility.history.workspaceGone)
        resume.click()
        expect(opened).not.toHaveBeenCalled()

        byId<HTMLButtonElement>(gone, 'history-open-readonly').click()
        await vi.waitFor(() => expect(opened).toHaveBeenCalledTimes(1))
        expect(utilityConversation.conversationId).toBe('g')
        expect(utilityConversation.readOnly).toBe('workspace')

        const kept = rowOf(root, 'title k')
        expect(byId<HTMLButtonElement>(kept, 'history-resume').disabled).toBe(false)
        expect(kept.querySelector('[data-testid="history-workspace-gone"]')).toBeNull()
        expect(kept.querySelector('[data-testid="history-open-readonly"]')).toBeNull()
    })

    test('(G) T30: an unknown mode shows "other", the reason and an Open (read-only) button instead of Resume', () => {
        db().utilityConversations = [stored('h', 100, { mode: 'x-future' }), stored('x', 200, { mode: 'x' }), stored('u', 300)]
        const root = open()

        for (const title of ['title h', 'title x']) {
            const row = rowOf(root, title)
            expect(byId(row, 'history-badge').textContent).toBe(language.utility.history.modeOther)
            expect(byId(row, 'history-resume').textContent).toBe(language.utility.history.openReadOnly)
            expect(byId(row, 'history-needs-newer').textContent).toBe(language.utility.history.needsNewer)
        }
        const runnable = rowOf(root, 'title u')
        expect(byId(runnable, 'history-resume').textContent).toBe(language.utility.history.resume)
        expect(runnable.querySelector('[data-testid="history-needs-newer"]')).toBeNull()
        // A read-only conversation is still counted.
        expect(byId(root, 'history-total').textContent).toBe(language.utility.history.total(3))
    })

    test('(G) E-1: Open (read-only) opens a newer-mode conversation read-only, with the reason still shown', async () => {
        db().utilityConversations = [stored('h', 100, { mode: 'x-future' })]
        const opened = vi.fn()
        const root = open(opened)

        byId<HTMLButtonElement>(rowOf(root, 'title h'), 'history-resume').click()
        await vi.waitFor(() => expect(opened).toHaveBeenCalledTimes(1))

        expect(utilityConversation.conversationId).toBe('h')
        expect(utilityConversation.readOnly).toBe('mode')
        expect(utilityConversation.turns.map((turn) => turn.content)).toEqual(['q', 'a'])
        expect(byId(rowOf(root, 'title h'), 'history-needs-newer').textContent).toBe(language.utility.history.needsNewer)
    })

    test('(G) E-4: opening another conversation from an unsaved one asks the leave question, not the New question', async () => {
        db().utilityConversations = [stored('a', 100)]
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        const root = open()

        byId<HTMLButtonElement>(rowOf(root, 'title a'), 'history-resume').click()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1))

        expect(h.confirm.mock.calls[0][0]).toBe(language.utility.history.leaveConfirm)
        expect(h.confirm.mock.calls[0][0]).not.toBe(language.utility.newConversationConfirm)
    })
})

describe('deleting (T15, T31)', () => {
    test('(G) T15: Delete asks with the title and the backup sentence, and removes only that conversation on Yes', async () => {
        db().utilityConversations = [stored('a', 100), stored('b', 200)]
        const root = open()

        h.confirm.mockResolvedValueOnce(false)
        byId<HTMLButtonElement>(rowOf(root, 'title a'), 'history-delete').click()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1))
        expect(h.confirm.mock.calls[0][0]).toBe(language.utility.history.deleteConfirm('title a'))
        expect(h.confirm.mock.calls[0][0]).toContain('Backup files you already made are not changed')
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(db().utilityConversations).toHaveLength(2)

        byId<HTMLButtonElement>(rowOf(root, 'title a'), 'history-delete').click()
        await vi.waitFor(() => expect(db().utilityConversations).toHaveLength(1))
        flushSync()
        expect(titles(root)).toEqual(['title b'])
    })

    test('(G) T31: Delete all names the count and the backup sentence, leaves unreadable ones and says so', async () => {
        db().utilityConversations = [stored('a', 100), stored('b', 200), unreadable('bad', 'Broken one')]
        const root = open()

        buttonWithText(root, language.utility.history.deleteAll).click()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1))
        const message = h.confirm.mock.calls[0][0]
        expect(message).toContain('2 saved conversations')
        expect(message).toContain('Backup files you made earlier are not changed')
        expect(message).toContain(language.utility.history.deleteAllLeavesUnreadable.trim())

        await vi.waitFor(() => expect(db().utilityConversations).toHaveLength(1))
        expect(db().utilityConversations![0].id).toBe('bad')
    })

    test('(G) T31: Delete all declined removes nothing', async () => {
        db().utilityConversations = [stored('a', 100)]
        h.confirm.mockResolvedValue(false)
        const root = open()

        buttonWithText(root, language.utility.history.deleteAll).click()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1))
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(db().utilityConversations).toHaveLength(1)
    })
})

describe('the unreadable footer (T31)', () => {
    test('(G) T31: unreadable conversations are listed in the footer, not openable and not counted', () => {
        db().utilityConversations = [stored('a', 100), unreadable('bad1', 'Broken one'), unreadable('bad2')]
        const root = open()

        const footer = byId(root, 'history-unreadable')
        expect(footer.textContent).toContain(language.utility.history.unreadableFooter(2))
        expect(footer.textContent).toContain('Broken one')
        expect(footer.textContent).toContain(language.utility.history.untitled)
        expect(titles(root)).toEqual(['title a'])
        expect(all(root, 'history-resume')).toHaveLength(1)
        expect(byId(root, 'history-total').textContent).toBe(language.utility.history.total(1))
    })

    test('(G) T31: with nothing unreadable there is no footer, and Delete all is off with no saved conversations', () => {
        const root = open()

        expect(root.querySelector('[data-testid="history-unreadable"]')).toBeNull()
        expect(byId(root, 'history-none').textContent).toBe(language.utility.history.none)
        expect(buttonWithText(root, language.utility.history.deleteAll).disabled).toBe(true)
    })

    test('(G) T31: only unreadable conversations leave Delete all off and the total at zero', () => {
        db().utilityConversations = [unreadable('bad')]
        const root = open()

        expect(byId(root, 'history-total').textContent).toBe(language.utility.history.total(0))
        expect(buttonWithText(root, language.utility.history.deleteAll).disabled).toBe(true)
    })
})

describe('the Hybrid badge (U4)', () => {
    test('RR: U4: a hybrid record shows the Hybrid badge and Resume; an unknown mode still shows other', () => {
        db().utilityConversations = [stored('h', 100, { mode: 'hybrid' }), stored('f', 200, { mode: 'x-future' })]
        const root = open()

        const hybrid = rowOf(root, 'title h')
        expect(byId(hybrid, 'history-badge').textContent).toBe(language.utility.history.modeHybrid)
        expect(byId(hybrid, 'history-resume').textContent).toBe(language.utility.history.resume)
        expect(hybrid.querySelector('[data-testid="history-needs-newer"]')).toBeNull()
        expect(byId(rowOf(root, 'title f'), 'history-badge').textContent).toBe(language.utility.history.modeOther)
        expect(language.utility.history.modeHybrid).not.toBe(language.utility.history.modeOther)
    })

    test('RR: U4: Resume opens a hybrid record editable and in Hybrid', async () => {
        db().utilityConversations = [stored('h', 100, { mode: 'hybrid' })]
        const opened = vi.fn()
        const root = open(opened)

        byId<HTMLButtonElement>(rowOf(root, 'title h'), 'history-resume').click()
        await vi.waitFor(() => expect(opened).toHaveBeenCalledTimes(1))

        expect(utilityConversation.conversationId).toBe('h')
        expect(utilityConversation.readOnly).toBeNull()
        expect(utilityConversation.mode).toBe('hybrid')
        utilityConversation.mode = 'utility'
    })
})

describe('paging (#1845)', () => {
    const many = (count: number, extra: (index: number) => Record<string, unknown> = () => ({})) =>
        Array.from({ length: count }, (_, index) => stored(`c${index}`, 1000 + index, extra(index)))

    test('RR: #1845: a list over one page draws only the newest page; the total still counts every conversation', () => {
        db().utilityConversations = many(HISTORY_PAGE + 30)
        const root = open()

        expect(all(root, 'history-row')).toHaveLength(HISTORY_PAGE)
        expect(titles(root)[0]).toBe(`title c${HISTORY_PAGE + 29}`)
        expect(byId(root, 'history-total').textContent).toBe(language.utility.history.total(HISTORY_PAGE + 30))
        expect(buttonWithText(root, language.utility.history.showMore(30))).toBeTruthy()
    })

    test('RR: #1845: Show more adds the next page and the button goes away once everything is drawn', () => {
        db().utilityConversations = many(HISTORY_PAGE + 30)
        const root = open()

        buttonWithText(root, language.utility.history.showMore(30)).click()
        flushSync()

        expect(all(root, 'history-row')).toHaveLength(HISTORY_PAGE + 30)
        expect(root.querySelector('[data-testid="history-show-more"]')).toBeNull()
    })

    test('(G) #1845: a list that fits one page shows no Show more control', () => {
        db().utilityConversations = many(HISTORY_PAGE)
        const root = open()

        expect(all(root, 'history-row')).toHaveLength(HISTORY_PAGE)
        expect(root.querySelector('[data-testid="history-show-more"]')).toBeNull()
    })

    test('RR: #1845: the filter applies to every conversation, not only the drawn page, and starts again at one page', () => {
        db().utilityConversations = many(HISTORY_PAGE * 2, (index) => ({ workspaceId: index < 3 ? 'w1' : null }))
        const root = open()
        buttonWithText(root, language.utility.history.showMore(HISTORY_PAGE)).click()
        flushSync()
        const select = root.querySelector<HTMLSelectElement>('select')!

        select.value = 'ws:w1'
        select.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()

        expect(titles(root)).toEqual(['title c2', 'title c1', 'title c0'])
        expect(root.querySelector('[data-testid="history-show-more"]')).toBeNull()

        select.value = 'all'
        select.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()

        expect(all(root, 'history-row')).toHaveLength(HISTORY_PAGE)
    })

    test('RR: #1845: deleting a row from the drawn page keeps the drawn count and pulls in the next older row', async () => {
        db().utilityConversations = many(HISTORY_PAGE + 5)
        const root = open()

        byId<HTMLButtonElement>(rowOf(root, `title c${HISTORY_PAGE + 4}`), 'history-delete').click()
        await vi.waitFor(() => expect(all(root, 'history-row').some((row) => row.textContent?.includes(`title c${HISTORY_PAGE + 4}`))).toBe(false))

        expect(all(root, 'history-row')).toHaveLength(HISTORY_PAGE)
        expect(byId(root, 'history-total').textContent).toBe(language.utility.history.total(HISTORY_PAGE + 4))
    })
})
