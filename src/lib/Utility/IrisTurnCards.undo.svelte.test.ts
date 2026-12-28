// @vitest-environment jsdom
/**
 * The Undo button and lines of a decided settings, persona or preset card, mounted over the real conversation store, live state
 * and writes. Cards are stored by the run's own sink from the real tools and travel the store2 codec. The database is a `$state`
 * object, as in the app, except where a test needs writes that nothing can watch.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

vi.setConfig({ testTimeout: 90_000 })

const h = vi.hoisted(() => ({ marks: 0, unwatched: null as null | { db: unknown } }))

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/globalApi.svelte', () => {
    const known: Record<string, unknown> = { getSaveMarkCount: () => h.marks, requestSaveNow: () => {} }
    return new Proxy(known, { get: (target, key) => (typeof key === 'string' && key !== 'then' ? (target[key] ?? (() => undefined)) : undefined), has: () => true })
})
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))
vi.mock('src/ts/alert', () => ({ alertSelect: vi.fn() }))
vi.mock('src/ts/characterPick', () => ({ changeCharOrAlert: async () => true }))
vi.mock('src/ts/gui/colorscheme', () => ({ updateTextThemeAndCSS: () => {} }))
vi.mock('src/ts/gui/guisize', () => ({ updateGuisize: () => {} }))
vi.mock('src/ts/gui/animation', () => ({ updateAnimationSpeed: () => {} }))
vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    const watched = $state({ db: {} as unknown as Record<string, unknown> })
    return {
        DBState: {
            get db() { return h.unwatched === null ? watched.db : h.unwatched.db },
            set db(value) { watched.db = value as unknown as Record<string, unknown> },
        },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: vi.fn(),
    } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { DBState } from 'src/ts/stores.svelte'
import { assembled, dbWith } from 'src/ts/storage/tests/store2/conversationFixtures'
import { roundTrip } from 'src/ts/storage/tests/store2/codecFixtures'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { irisCardsMember, type IrisCardDraft } from 'src/ts/process/utility/conversations/irisCards'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import { createOwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { setStudioHistoryServiceForTests } from 'src/ts/studio/history/studioHistoryService.svelte'
import { resetOpenPresetFormForTests } from 'src/ts/studio/edit/openPresetForm.svelte'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { abortAllUtilityRuns, startUtilityRun } from 'src/ts/process/utility/utilityRuns.svelte'
import { createIrisCardSink } from 'src/ts/iris/irisCardSink'
import { evictIrisCards } from 'src/ts/iris/irisCardLive'
import { callOwnedTool } from 'src/ts/iris/irisOwnedTools'
import IrisTurnCards from './IrisTurnCards.svelte'

type Row = Record<string, unknown>
const SETTINGS = 'iris-propose-settings-edit'
const PERSONA = 'iris-propose-persona-edit'
const PRESET = 'iris-propose-preset-edit'

const db = (): Row => DBState.db as unknown as Row
const slot = (index: number): Row => (DBState.db.botPresets as unknown as Row[])[index]
const personas = (): Row[] => db().personas as Row[]
const plainOf = <T>(value: unknown): T => JSON.parse(JSON.stringify(value)) as T

let ids: string[]
const mounted: object[] = []

function newService() {
    setStudioHistoryServiceForTests(createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock: createFakeClock(1000),
        pageSession: 'p1',
        getVisitId: () => 'v1',
        getMarkCount: () => h.marks,
        registerLeaveFlush: () => () => {},
        openModuleId: () => null,
    }))
}

async function draftOf(tool: string, args: Row): Promise<IrisCardDraft> {
    const sink = createIrisCardSink({ limit: 9, storedPending: 0, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
    const out = await callOwnedTool(tool, args, { sink: sink.sink })
    if (sink.items().length !== 1) throw new Error(`not stored: ${JSON.stringify(out)}`)
    return sink.items()[0]
}

/** Stores one finished turn holding `drafts` as conversation `id`, through the store2 codec. */
function seed(id: string, drafts: IrisCardDraft[]): void {
    const made = {
        id,
        record: { mode: 'utility', workspaceId: null, preset: null, title: id, createdAt: 1, updatedAt: 2 },
        turns: [{ id: 'u1', role: 'user', content: 'suggest', at: 1 }, { id: 'a1', role: 'assistant', content: 'proposed', at: 2, state: 'done', irisCards: irisCardsMember(drafts) }],
    }
    const held = plainOf<{ id: string }[]>(db().utilityConversations ?? []).filter((other) => other.id !== id)
    db().utilityConversations = assembled(roundTrip(dbWith([...held, made])).first) as unknown as Conversation[]
}

async function closeAll(): Promise<void> {
    for (const instance of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.innerHTML = ''
    evictIrisCards('c1')
    evictIrisCards('c2')
}

/** The page closes and opens again: the database travels as JSON, the chats through the codec, and nothing in memory stays. */
async function restart(): Promise<void> {
    await closeAll()
    const chats = plainOf<never[]>(db().utilityConversations)
    const rest = plainOf<Row>(DBState.db)
    DBState.db = { ...rest, utilityConversations: assembled(roundTrip(dbWith(chats)).first) } as unknown as typeof DBState.db
    resetConversationWriter()
    newService()
}

async function settle(): Promise<void> {
    for (let spin = 0; spin < 20; spin++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        flushSync()
    }
}

async function waitFor(ready: () => boolean, what: string): Promise<void> {
    const deadline = Date.now() + 30000
    while (!ready()) {
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}; rendered: ${JSON.stringify(document.body.textContent)}`)
        await new Promise((resolve) => setTimeout(resolve, 0))
        flushSync()
    }
}

async function show(id = 'c1', props: { refreshKey?: string, running?: boolean } = {}): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(IrisTurnCards, { target, props: Object.assign(props, { conversationId: id, turnId: 'a1' }) }))
    flushSync()
    await settle()
    return target
}

const part = (root: HTMLElement, name: string) => root.querySelector<HTMLButtonElement>(`[data-part="${name}"]`)
const undoButton = (root: HTMLElement) => part(root, 'utility-iris-card-undo')
const lineOf = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-part="utility-iris-card-state"]')!
const note = (root: HTMLElement, name: string) => root.querySelector(`[data-testid="${name}"]`)?.textContent ?? null

/** Applies the pending card of `id` with its own Apply button and waits for the decided line. */
async function applyInCard(id = 'c1'): Promise<void> {
    const root = await show(id)
    await waitFor(() => part(root, 'utility-iris-card-apply') !== null, 'Apply')
    part(root, 'utility-iris-card-apply')!.click()
    await waitFor(() => part(root, 'utility-iris-card-state') !== null && part(root, 'utility-iris-card-apply') === null, 'the decided card')
    await settle()
    await closeAll()
}

/** The decided card of `id` as a fresh mount shows it, once its Undo button is there. */
async function offered(id = 'c1', props: { refreshKey?: string, running?: boolean } = {}): Promise<HTMLElement> {
    const root = await show(id, props)
    await waitFor(() => undoButton(root) !== null, 'Undo')
    return root
}

beforeEach(() => {
    h.marks = 0
    h.unwatched = null
    resetConversationWriter()
    resetOpenPresetFormForTests()
    resetStudioScreenForTests()
    DBState.db = {} as unknown as typeof DBState.db
    ids = seedPresetDb([presetNamed('A'), presetNamed('B')], 0)
    Object.assign(db(), {
        utilityConversations: [], aiModel: 'gpt35', temperature: 80, maxResponse: 300, modules: [{ id: 'M', name: 'Mod', description: '' }], enabledModules: [],
        personas: [{ id: 'p1', name: 'Ann', personaPrompt: 'tall', note: 'n1', icon: 'i1' }],
        selectedPersona: 0, username: 'Ann', personaPrompt: 'tall', userNote: 'n1', userIcon: 'i1',
    })
    delete db().sendWithEnter
    newService()
})

afterEach(async () => {
    abortAllUtilityRuns()
    await closeAll()
    h.unwatched = null
    setStudioHistoryServiceForTests(null)
    resetOpenPresetFormForTests()
    resetStudioScreenForTests()
})

describe('Undo on the card after a restart', () => {
    test('T1: a persona card applied in the card puts the old text back, keeps focus on the card and names the card', async () => {
        seed('c1', [await draftOf(PERSONA, { persona: 'p1', description: 'brand new' })])
        await applyInCard()
        expect(db().personaPrompt).toBe('brand new')
        await restart()
        const root = await show()
        await waitFor(() => (root.textContent ?? '').includes('Applied to Ann'), 'the applied line')
        await settle()
        const button = undoButton(root)
        expect(button).not.toBeNull()
        const named = button!.getAttribute('aria-labelledby')!.split(' ').map((id) => document.getElementById(id)!.textContent).join(' ')
        expect(named).toBe(`${language.uiCommon.undo} ${fillLang(language.iris.noteApplied, { name: 'Ann', fields: language.description })}`)

        button!.focus()
        button!.click()
        await waitFor(() => (root.textContent ?? '').includes(fillLang(language.iris.noteChangedBack, { name: 'Ann', fields: language.description })), 'the changed back line')
        await settle()
        expect(personas()[0].personaPrompt).toBe('tall')
        expect(db().personaPrompt).toBe('tall')
        expect(undoButton(root)).toBeNull()
        expect(document.activeElement).toBe(lineOf(root))
    })

    test('T2: a settings card restores a number, removes a switch that had no value and switches the module back', async () => {
        seed('c1', [await draftOf(SETTINGS, { temperature: 90, sendWithEnter: true, enableModules: ['M'] })])
        await applyInCard()
        expect(db().enabledModules).toEqual(['M'])
        await restart()
        const root = await offered()
        undoButton(root)!.click()
        await waitFor(() => undoButton(root) === null, 'the Undo')
        expect(db().temperature).toBe(80)
        expect(Object.hasOwn(db(), 'sendWithEnter')).toBe(false)
        expect(db().enabledModules).toEqual([])
    })

    test('T3: the main prompt of an active and of an inactive preset goes back', async () => {
        const inactive = slot(1).mainPrompt
        seed('c1', [await draftOf(PRESET, { preset: ids[0], mainPrompt: 'new main' })])
        seed('c2', [await draftOf(PRESET, { preset: ids[1], mainPrompt: 'other main' })])
        await applyInCard('c1')
        await applyInCard('c2')
        expect(db().mainPrompt).toBe('new main')
        expect(slot(1).mainPrompt).toBe('other main')
        await restart()
        const active = await offered('c1')
        undoButton(active)!.click()
        await waitFor(() => undoButton(active) === null, 'the Undo of the active preset')
        const other = await offered('c2')
        undoButton(other)!.click()
        await waitFor(() => undoButton(other) === null, 'the Undo of the inactive preset')
        expect(db().mainPrompt).toBe('working prompt')
        expect(slot(1).mainPrompt).toBe(inactive)
    })
})

describe('when the card offers Undo', () => {
    test('T21: a read-only chat has no button; during a run Undo works', async () => {
        seed('c1', [await draftOf(PERSONA, { persona: 'p1', description: 'brand new' })])
        await applyInCard()
        const chats = plainOf<Array<{ record: Row }>>(db().utilityConversations)
        db().utilityConversations = plainOf<never[]>(chats.map((chat) => ({ ...chat, record: { ...chat.record, mode: 'someday' } })))
        const locked = await show()
        await waitFor(() => part(locked, 'utility-iris-card-state') !== null, 'the decided card')
        await settle()
        expect(undoButton(locked)).toBeNull()

        await closeAll()
        db().utilityConversations = plainOf<never[]>(chats)
        startUtilityRun('c1')
        const root = await offered('c1', { running: true })
        expect(undoButton(root)!.disabled).toBe(false)
        undoButton(root)!.click()
        await waitFor(() => undoButton(root) === null, 'the Undo')
        expect(db().personaPrompt).toBe('tall')
    })

    test('a press disables every Undo button of the list until it ends', async () => {
        seed('c1', [await draftOf(PERSONA, { persona: 'p1', description: 'brand new' }), await draftOf(SETTINGS, { temperature: 90 })])
        const first = await show()
        await waitFor(() => first.querySelectorAll('[data-part="utility-iris-card-apply"]').length === 2, 'two cards')
        part(first, 'utility-iris-card-apply')!.click()
        await waitFor(() => first.querySelectorAll('[data-part="utility-iris-card-apply"]').length === 1, 'the first decided')
        part(first, 'utility-iris-card-apply')!.click()
        await waitFor(() => first.querySelectorAll('[data-part="utility-iris-card-undo"]').length === 2, 'two Undo buttons')
        const buttons = () => [...first.querySelectorAll<HTMLButtonElement>('[data-part="utility-iris-card-undo"]')]
        buttons()[0].click()
        flushSync()
        expect(buttons().map((button) => button.disabled)).toEqual([true, true])
        await waitFor(() => buttons().length === 1, 'the Undo')
        expect(buttons()[0].disabled).toBe(false)
    })

    test('a later edit of the value elsewhere takes the button away and says so', async () => {
        seed('c1', [await draftOf(SETTINGS, { temperature: 90 })])
        await applyInCard()
        const root = await offered()
        expect(note(root, 'iris-card-undo-moved')).toBeNull()
        db().temperature = 42
        await waitFor(() => undoButton(root) === null, 'the button to go')
        expect(note(root, 'iris-card-undo-moved')).toBe(language.iris.cardUndoMoved)
    })

    test('a switch of the shown turn right after the press undoes the pressed card and leaves the other', async () => {
        seed('c1', [await draftOf(SETTINGS, { temperature: 90 })])
        await applyInCard('c1')
        seed('c2', [await draftOf(PERSONA, { persona: 'p1', description: 'brand new' })])
        await applyInCard('c2')
        const target = document.createElement('div')
        document.body.appendChild(target)
        const props = $state({ conversationId: 'c1', turnId: 'a1' })
        mounted.push(mount(IrisTurnCards, { target, props }))
        flushSync()
        await waitFor(() => undoButton(target) !== null, 'Undo')
        undoButton(target)!.click()
        props.conversationId = 'c2'
        flushSync()
        await waitFor(() => db().temperature === 80 || db().personaPrompt === 'tall', 'an Undo')
        await settle()
        expect(db().temperature).toBe(80)
        expect(db().personaPrompt).toBe('brand new')
    })

    test('T22: an Undo in one turn brings up the button of an older card in another mounted turn', async () => {
        seed('c1', [await draftOf(SETTINGS, { temperature: 90 })])
        await applyInCard('c1')
        seed('c2', [await draftOf(SETTINGS, { temperature: 100 })])
        await applyInCard('c2')
        // Writes to this copy are watched by nothing, so only the Undo's own signal can tell the older card to look again.
        h.unwatched = { db: plainOf<Row>(DBState.db) }
        const older = await show('c1')
        await waitFor(() => note(older, 'iris-card-undo-moved') !== null, 'the older card')
        const newer = await offered('c2')
        expect(undoButton(older)).toBeNull()
        undoButton(newer)!.click()
        await waitFor(() => undoButton(older) !== null, 'the older button')
        expect(db().temperature).toBe(90)
        expect(note(older, 'iris-card-undo-moved')).toBeNull()
    })

    test('T24: an applied item without stored old values shows exactly the applied line and no button', async () => {
        seed('c1', [await draftOf(PERSONA, { persona: 'p1', description: 'brand new' })])
        await applyInCard()
        const chats = plainOf<Array<{ turns: Array<{ irisCards?: { items: Row[] } }> }>>(db().utilityConversations)
        delete chats[0].turns[1].irisCards!.items[0].undo
        db().utilityConversations = chats as unknown as never[]
        const root = await show()
        await waitFor(() => part(root, 'utility-iris-card-state') !== null, 'the decided card')
        await settle()
        expect(lineOf(root).textContent!.trim()).toBe(fillLang(language.iris.noteApplied, { name: 'Ann', fields: language.description }))
        expect(lineOf(root).hasAttribute('tabindex')).toBe(false)
        expect(root.querySelectorAll('button')).toHaveLength(0)
    })

    test('a card whose old values were not kept says that it cannot be undone', async () => {
        seed('c1', [await draftOf(PERSONA, { persona: 'p1', description: 'brand new' })])
        await applyInCard()
        const chats = plainOf<Array<{ turns: Array<{ irisCards?: { items: Row[] } }> }>>(db().utilityConversations)
        chats[0].turns[1].irisCards!.items[0].undo = { v: 1, kept: false }
        db().utilityConversations = chats as unknown as never[]
        const root = await show()
        await waitFor(() => note(root, 'iris-card-undo-not-kept') !== null, 'the line')
        expect(note(root, 'iris-card-undo-not-kept')).toBe(language.iris.cardUndoNotKept)
        expect(undoButton(root)).toBeNull()
    })

    test('a failed press keeps the button and its focus and shows a line until the cards are read again', async () => {
        seed('c1', [await draftOf(SETTINGS, { enableModules: ['M'] })])
        await applyInCard()
        const props = $state({ refreshKey: '0' })
        const root = await offered('c1', props)
        ;(db().modules as Row[])[0].mcp = { url: 'https://example.invalid' }
        const button = undoButton(root)!
        button.focus()
        button.click()
        await waitFor(() => note(root, 'iris-card-undo-failed') !== null, 'the failure line')
        await settle()
        expect(note(root, 'iris-card-undo-failed')).toBe(language.iris.cardUndoFailed)
        expect(db().enabledModules).toEqual(['M'])
        expect(document.activeElement).toBe(undoButton(root))
        props.refreshKey = '1'
        await waitFor(() => note(root, 'iris-card-undo-failed') === null, 'the line to clear')
        expect(undoButton(root)).not.toBeNull()
    })
})
