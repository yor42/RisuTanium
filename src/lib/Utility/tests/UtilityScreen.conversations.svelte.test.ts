// @vitest-environment jsdom

/**
 * #1266 S2: the Utility screen over saved conversations. (G) = guard for a new rule: it fails when a scratch mutant removes
 * the rule, but it is not a reproducer of an old defect. (R) = regression reproducer, only where shown to fail on the
 * pre-fix base (T14, against the base screen).
 *
 * REAL: the screen, History, the conversation engine and writer, the run registry and the page-mode store. MOCKED: the
 * model request, the desktop-transport probe, the confirm dialog, `downloadFile` and `requestSaveNow` (a spy), and
 * `DBState` (a `$state` object, as the page holds it). No store2 round trip is exercised here.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
    saveNow: vi.fn(),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({
        db: { hideRealm: true, realmDirectOpen: false, hideAllImages: false } as unknown as Database,
    })
    return {
        DBState: state,
        selIdState: { selId: -1 },
        OpenRealmStore: writable(false),
        RealmInitialOpenChar: writable(null),
        alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/characterCards'), () => ({
    hubURL: 'https://hub.test',
    getRisuHub: vi.fn(async () => ({ ok: true, cards: [], additionalHTML: '' })),
}) as unknown as typeof import('src/ts/characterCards'))
vi.mock('../../UI/Realm/RealmMain.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))
vi.mock('../../UI/ModelList.svelte', () => ({
    default: (_anchor: unknown) => {},
}))
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({
    ...(await importOriginal()),
    getVersionString: vi.fn(() => 'test-version'),
    openURL: vi.fn(),
    downloadFile: vi.fn(),
    requestSaveNow: h.saveNow,
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return {
        LLMFormat: types.LLMFormat,
        getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }),
        isResolvedModelId: () => true,
    }
})

import { language } from 'src/lang'
import type { Conversation, Turn } from 'src/ts/process/utility/conversations/conversationModel'
import { newConversationRecord, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { capResult, type ToolLoopState } from 'src/ts/process/request/toolLoop'
import { openUtilityConversation, newUtilityConversation, stopUtility, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import { formatWhen } from '../ConversationHistory.svelte'
import UtilityScreen from '../UtilityScreen.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UtilityScreen, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

function byId<T extends HTMLElement>(root: HTMLElement, testId: string): T {
    const found = root.querySelector<T>(`[data-testid="${testId}"]`)
    if (!found) {
        throw new Error(`no element ${testId}`)
    }
    return found
}

function has(root: HTMLElement, testId: string): boolean {
    return root.querySelector(`[data-testid="${testId}"]`) !== null
}

function buttonWithText(root: HTMLElement, text: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === text)
    if (!found) {
        throw new Error(`no button "${text}"`)
    }
    return found
}

function type(root: HTMLElement, text: string) {
    const input = byId<HTMLTextAreaElement>(root, 'utility-input')
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

function send(root: HTMLElement, text: string) {
    type(root, text)
    buttonWithText(root, language.utility.send).click()
    flushSync()
}

interface Db { utilityConversations?: Conversation[], utilityHistoryLimits?: Record<string, number> }
const db = () => DBState.db as unknown as Db

const turn = (id: string, role: 'user' | 'assistant', content: string, extra: Partial<Turn> = {}): Turn =>
    ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}), ...extra })

function stored(id: string, turns: Turn[], updatedAt: number, record: Record<string, unknown> = {}): Conversation {
    return {
        id,
        record: { ...newConversationRecord({ workspaceId: null, preset: { id: 'p1', name: 'Fixer' }, firstText: `title ${id}`, at: 1 }), updatedAt, ...record },
        turns,
    }
}

function seedSaved(...list: Conversation[]) {
    db().utilityConversations = list
}

async function resume(id: string) {
    expect(await openUtilityConversation(id, async () => true)).toBe('opened')
    flushSync()
}

/** The send has finished: it is past its checks, no run is live and the last turn is no longer streaming. */
async function idle() {
    await vi.waitFor(() => {
        expect(utilityConversation.preparing).toBe(false)
        expect(utilityConversation.runId).toBeNull()
        expect(utilityConversation.turns.length).toBeGreaterThanOrEqual(2)
        expect(utilityConversation.turns[utilityConversation.turns.length - 1].state).not.toBe('streaming')
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    flushSync()
}

function heldRequest(): { release: (result: unknown) => void } {
    const held = { release: (_result: unknown) => {} }
    h.request.mockImplementation(() => new Promise((resolve) => { held.release = resolve }))
    return held
}

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.saveNow.mockReset()
    resetConversationWriter()
    resetPageStorageModeForTests()
    DBState.db = {
        hideRealm: true,
        realmDirectOpen: false,
        hideAllImages: false,
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [] }],
        utilityConversations: [],
    } as never
    setPageStorageMode({ kind: 'store2' })
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = 'p1'
})

afterEach(async () => {
    stopUtility()
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetPageStorageModeForTests()
})

describe('the not-saved note (T14)', () => {
    test('(R) T14: a persisted conversation does not render utility-not-saved, and an unsaved one does', async () => {
        const root = open()
        expect(has(root, 'utility-not-saved')).toBe(false)

        send(root, 'hello')
        await idle()
        flushSync()
        expect(db().utilityConversations).toHaveLength(1)
        expect(has(root, 'utility-not-saved')).toBe(false)

        // Dropping the stored copy leaves an open conversation with turns that is not kept anywhere.
        db().utilityConversations = []
        flushSync()
        expect(byId(root, 'utility-not-saved').textContent).toContain(language.utility.notSavedNote)
    })
})

describe('the interrupted marker (T28)', () => {
    test('(G) T28: a stored last turn from the user shows the marker, and it is never written to the database', async () => {
        const conversation = stored('c1', [turn('t1', 'user', 'unanswered')], 5000)
        seedSaved(conversation)
        const before = JSON.stringify(db().utilityConversations)
        await resume('c1')
        const root = open()

        expect(byId(root, 'utility-interrupted').textContent).toBe(language.utility.interruptedMarker)
        expect(JSON.stringify(db().utilityConversations)).toBe(before)
        expect(h.request).not.toHaveBeenCalled()
        expect(h.saveNow).not.toHaveBeenCalled()
    })

    test('(G) T28: a finished exchange shows no marker, and a live run shows none', async () => {
        const held = heldRequest()
        const root = open()
        send(root, 'go')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalled())
        flushSync()
        expect(has(root, 'utility-interrupted')).toBe(false)

        held.release({ type: 'success', result: 'done' })
        await idle()
        flushSync()
        expect(has(root, 'utility-interrupted')).toBe(false)
    })
})

describe('New and open ask only when something can be lost (T29)', () => {
    test('(G) T29: New during a live run asks, No keeps the run and Yes aborts it', async () => {
        heldRequest()
        const root = open()
        send(root, 'go')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalled())
        flushSync()

        h.confirm.mockResolvedValueOnce(false)
        buttonWithText(root, language.utility.newConversation).click()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1))
        flushSync()
        expect(utilityConversation.runId).not.toBeNull()
        expect(utilityConversation.turns).toHaveLength(2)

        buttonWithText(root, language.utility.newConversation).click()
        await vi.waitFor(() => expect(utilityConversation.turns).toHaveLength(0))
        expect(utilityConversation.runId).toBeNull()
        expect(h.confirm).toHaveBeenCalledTimes(2)
    })

    test('(G) T29: opening another conversation asks for an unsaved one, No keeps it and Yes opens the other', async () => {
        db().utilityHistoryLimits = { count: 1 }
        seedSaved(stored('old', [turn('a', 'user', 'q'), turn('b', 'assistant', 'a')], 500))
        // The delete-oldest question is declined, so the sent conversation stays unsaved.
        h.confirm.mockResolvedValueOnce(false)
        const root = open()
        send(root, 'first')
        await idle()
        flushSync()
        expect(h.confirm).toHaveBeenCalledTimes(1)

        buttonWithText(root, language.utility.history.toggle).click()
        flushSync()
        h.confirm.mockResolvedValueOnce(false)
        byId<HTMLButtonElement>(root, 'history-resume').click()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(2))
        expect(h.confirm.mock.calls[1][0]).toBe(language.utility.history.leaveConfirm)
        expect(utilityConversation.turns.map((t) => t.content)).toEqual(['first', 'reply'])

        byId<HTMLButtonElement>(root, 'history-resume').click()
        await vi.waitFor(() => expect(utilityConversation.conversationId).toBe('old'))
        expect(h.confirm).toHaveBeenCalledTimes(3)
    })

    test('(G) T29: opening another conversation does not ask when the open one is saved and idle', async () => {
        seedSaved(
            stored('c1', [turn('t1', 'user', 'q'), turn('t2', 'assistant', 'a')], 9000),
            stored('c2', [turn('t3', 'user', 'q'), turn('t4', 'assistant', 'a')], 5000),
        )
        await resume('c1')
        const root = open()
        buttonWithText(root, language.utility.history.toggle).click()
        flushSync()
        const row = Array.from(root.querySelectorAll('[data-testid="history-row"]')).find((candidate) => candidate.textContent?.includes('title c2')) as HTMLElement
        byId<HTMLButtonElement>(row, 'history-resume').click()
        await vi.waitFor(() => expect(utilityConversation.conversationId).toBe('c2'))
        expect(h.confirm).not.toHaveBeenCalled()
    })
})

describe('the count prompt (T29, T33)', () => {
    test('(G) T33: the prompt names the least recently updated conversation, never the open one', async () => {
        db().utilityHistoryLimits = { count: 2 }
        seedSaved(stored('newer', [turn('a', 'user', 'q'), turn('b', 'assistant', 'a')], 9000), stored('older', [turn('c', 'user', 'q'), turn('d', 'assistant', 'a')], 500))
        const root = open()
        send(root, 'hello')
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalled())
        await idle()

        expect(h.confirm.mock.calls[0][0]).toBe(language.utility.deleteOldestConfirm('title older', formatWhen(500)))
        const ids = db().utilityConversations!.map((conversation) => conversation.id)
        expect(ids).toContain('newer')
        expect(ids).not.toContain('older')
        expect(ids).toContain(utilityConversation.conversationId)
        expect(ids).toHaveLength(2)
    })

    test('(G) T33: declining runs the chat unsaved with the reason, and the question comes again at the next send', async () => {
        db().utilityHistoryLimits = { count: 1 }
        seedSaved(stored('old', [turn('a', 'user', 'q'), turn('b', 'assistant', 'a')], 500))
        h.confirm.mockResolvedValue(false)
        const root = open()
        send(root, 'first')
        await idle()
        flushSync()

        expect(db().utilityConversations!.map((conversation) => conversation.id)).toEqual(['old'])
        expect(byId(root, 'utility-not-saved-why').textContent).toBe(language.utility.unsavedWhy.declined)
        expect(utilityConversation.turns.map((t) => t.content)).toEqual(['first', 'reply'])

        send(root, 'second')
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(2))
        await idle()
    })

    test('(G) T29: Yes after earlier turns were sent unsaved saves every earlier turn', async () => {
        db().utilityHistoryLimits = { count: 1 }
        seedSaved(stored('old', [turn('a', 'user', 'q'), turn('b', 'assistant', 'a')], 500))
        h.confirm.mockResolvedValueOnce(false)
        const root = open()
        send(root, 'first')
        await idle()
        flushSync()
        send(root, 'second')
        await idle()
        flushSync()

        const savedNow = db().utilityConversations!.find((conversation) => conversation.id === utilityConversation.conversationId)!
        expect(savedNow.turns.map((t) => t.content)).toEqual(['first', 'reply', 'second', 'reply'])
        expect(db().utilityConversations!.map((conversation) => conversation.id)).not.toContain('old')
    })

    test('(G) refusals keep the typed text and show the refusal message', async () => {
        db().utilityHistoryLimits = { conversationBytes: 64 * 1024 }
        const filler = 'x'.repeat(70 * 1024)
        seedSaved(stored('big', [turn('a', 'user', filler), turn('b', 'assistant', 'a')], 5000))
        await resume('big')
        const root = open()
        type(root, 'one more')
        buttonWithText(root, language.utility.send).click()
        await vi.waitFor(() => expect(root.textContent).toContain(language.utility.refusalConversationFull))
        flushSync()

        expect(byId<HTMLTextAreaElement>(root, 'utility-input').value).toBe('one more')
        expect(h.request).not.toHaveBeenCalled()
    })
})

describe('read-only states (T30)', () => {
    test('(G) T30: a deleted workspace shows the banner, disables Send and capped Continue, and keeps Copy and Save', async () => {
        seedSaved(stored('c1', [turn('t1', 'user', 'q'), turn('t2', 'assistant', '', { state: 'failed', error: 'cap', capped: 'rounds' })], 5000, { workspaceId: 'gone' }))
        await resume('c1')
        const root = open()

        expect(has(root, 'utility-readonly-workspace')).toBe(true)
        type(root, 'more')
        expect(buttonWithText(root, language.utility.send).disabled).toBe(true)
        expect(byId<HTMLButtonElement>(root, 'utility-continue').disabled).toBe(true)
        expect(buttonWithText(root, language.utility.copyMarkdown).disabled).toBe(false)
        expect(buttonWithText(root, language.utility.saveMarkdown).disabled).toBe(false)
    })

    test('(G) T30: deleting the workspace while the conversation is open turns the screen read-only', async () => {
        seedSaved(stored('c1', [turn('t1', 'user', 'q'), turn('t2', 'assistant', 'a')], 5000, { workspaceId: 'w1' }))
        await resume('c1')
        const root = open()
        type(root, 'more')
        expect(has(root, 'utility-readonly-workspace')).toBe(false)
        expect(buttonWithText(root, language.utility.send).disabled).toBe(false)

        DBState.db.utilityWorkspaces = []
        flushSync()

        expect(has(root, 'utility-readonly-workspace')).toBe(true)
        expect(buttonWithText(root, language.utility.send).disabled).toBe(true)
    })

    test('(G) T30: a conversation of a newer mode opens read-only with its banner and Send disabled', async () => {
        seedSaved(stored('c1', [turn('t1', 'user', 'q'), turn('t2', 'assistant', 'a')], 5000, { mode: 'x-future' }))
        await resume('c1')
        const root = open()

        expect(has(root, 'utility-readonly-newer')).toBe(true)
        type(root, 'more')
        expect(buttonWithText(root, language.utility.send).disabled).toBe(true)
        expect(buttonWithText(root, language.utility.copyMarkdown).disabled).toBe(false)
    })
})

describe('read-only open from History (E-1)', () => {
    test('(G) E-1: Open (read-only) from History opens a newer-mode conversation with the banner, Send and Continue disabled', async () => {
        seedSaved(stored('c1', [turn('t1', 'user', 'q'), turn('t2', 'assistant', '', { state: 'failed', error: 'cap', capped: 'rounds' })], 5000, { mode: 'x-future' }))
        const root = open()
        buttonWithText(root, language.utility.history.toggle).click()
        flushSync()

        const row = byId<HTMLButtonElement>(root, 'history-resume')
        expect(row.textContent).toBe(language.utility.history.openReadOnly)
        row.click()
        await vi.waitFor(() => expect(has(root, 'utility-readonly-newer')).toBe(true))
        flushSync()

        type(root, 'more')
        expect(buttonWithText(root, language.utility.send).disabled).toBe(true)
        expect(byId<HTMLButtonElement>(root, 'utility-continue').disabled).toBe(true)
        expect(buttonWithText(root, language.utility.copyMarkdown).disabled).toBe(false)
    })
})

describe('the shortened-copy marker (G2-4, MC-7207a)', () => {
    const texts = (root: HTMLElement) => Array.from(root.querySelectorAll('[data-testid="utility-turn-truncated"]')).map((node) => node.textContent)

    test('(G) a turn whose stored copy was cut shows "Saved copy shortened" after Resume', async () => {
        seedSaved(stored('c1', [turn('t1', 'user', 'q'), turn('t2', 'assistant', 'cut text', { truncated: true })], 5000))
        await resume('c1')
        const root = open()

        expect(texts(root)).toEqual([language.utility.savedCopyShortened])
    })

    test('(G) a turn stored whole shows no marker', async () => {
        seedSaved(stored('c1', [turn('t1', 'user', 'q'), turn('t2', 'assistant', 'whole')], 5000))
        await resume('c1')

        expect(texts(open())).toEqual([])
    })

    test('(G) a reply cut when stored keeps its full text on screen and shows the marker in the same session', async () => {
        db().utilityHistoryLimits = { turnBytes: 16 * 1024 }
        h.request.mockResolvedValue({ type: 'success', result: 'r'.repeat(40 * 1024) })
        const root = open()
        send(root, 'hello')
        await idle()
        flushSync()

        expect(texts(root)).toEqual([language.utility.savedCopyShortened])
        expect(utilityConversation.turns[1].content).toHaveLength(40 * 1024)
    })
})

describe('Continue button (T41)', () => {
    function cappedOnRounds() {
        h.request.mockImplementation(async (arg: { toolLoop?: ToolLoopState }) => {
            if (arg.toolLoop) {
                arg.toolLoop.capped = true
            }
            return capResult()
        })
    }

    test('(G) T41: a known cap on the last turn offers an enabled Continue with no run', async () => {
        seedSaved(stored('c1', [turn('t1', 'user', 'q'), turn('t2', 'assistant', '', { state: 'failed', error: 'cap', capped: 'rounds' })], 5000))
        await resume('c1')
        const root = open()

        expect(byId<HTMLButtonElement>(root, 'utility-continue').disabled).toBe(false)
    })

    test('(G) T41: an unknown cap offers no Continue', async () => {
        seedSaved(stored('c1', [turn('t1', 'user', 'q'), turn('t2', 'assistant', '', { state: 'failed', error: 'cap', capped: 'newer-cap' as never })], 5000))
        await resume('c1')
        const root = open()

        expect(has(root, 'utility-continue')).toBe(false)
    })

    test('(G) T41: Continue on a saved conversation replaces the capped pair with the resent exchange', async () => {
        cappedOnRounds()
        const root = open()
        send(root, 'long task')
        await vi.waitFor(() => expect(utilityConversation.turns[1]?.capped).toBe('rounds'))
        await idle()
        flushSync()

        h.request.mockResolvedValue({ type: 'success', result: 'finished' })
        byId<HTMLButtonElement>(root, 'utility-continue').click()
        await vi.waitFor(() => expect(utilityConversation.turns[1]?.state).toBe('done'))
        await idle()

        const savedNow = db().utilityConversations!.find((conversation) => conversation.id === utilityConversation.conversationId)!
        expect(savedNow.turns.map((t) => t.content)).toEqual(['long task', 'finished'])
        expect(has(root, 'utility-continue')).toBe(false)
    })
})

describe('read-only assistant tier (T12)', () => {
    test('(G) T12: a conversation bound to a missing assistant shows its own banner, not the newer-version one, and disables Send', async () => {
        seedSaved(stored('c1', [turn('t1', 'user', 'q'), turn('t2', 'assistant', 'a')], 5000, { mode: 'hybrid', assistantId: 'gone' }))
        await resume('c1')
        const root = open()

        expect(has(root, 'utility-readonly-assistant')).toBe(true)
        expect(root.querySelector('[data-testid="utility-readonly-assistant"]')?.textContent).toBe(language.utility.readOnlyAssistantGone)
        expect(has(root, 'utility-readonly-newer')).toBe(false)
        expect(has(root, 'utility-readonly-workspace')).toBe(false)
        type(root, 'more')
        expect(buttonWithText(root, language.utility.send).disabled).toBe(true)
        expect(buttonWithText(root, language.utility.copyMarkdown).disabled).toBe(false)
    })
})