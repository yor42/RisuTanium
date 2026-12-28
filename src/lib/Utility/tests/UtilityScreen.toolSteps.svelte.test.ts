// @vitest-environment jsdom

/**
 * The closed line of a reply's stored tool steps on the Utility screen. (R) = regression reproducer; (G) = guard for a new
 * rule.
 *
 * REAL: the screen, the conversation engine and its saved list, the page-mode store, the page intake that lands a paused
 * record. MOCKED: the model request, the desktop probe, the confirm dialog, `downloadFile`, `requestSaveNow`, `DBState` (a
 * `$state` object), the run card support probe and the folder undo journal behind the live list.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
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
vi.mock('../ReminderEditor.svelte', () => ({
    default: (_anchor: unknown) => {},
}))
vi.mock('src/ts/process/utility/schedules/runCommands', () => ({
    runsSupported: async () => false,
}))
vi.mock('../folderUndoRun.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../folderUndoRun.svelte')>()),
    folderUndoBlocked: () => false,
    folderUndoBusy: () => false,
    loadFolderUndoModules: async () => ({
        consent: { getFolderConsent: async () => 'canon' },
        undo: {
            listFolderUndo: async () => ({ status: 'ok', items: [{ id: 'u1', undoable: 'yes' }] }),
            replyUndoAvailable: async () => false,
        },
    }),
}))
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({
    ...(await importOriginal()),
    getVersionString: vi.fn(() => 'test-version'),
    openURL: vi.fn(),
    downloadFile: vi.fn(),
    requestSaveNow: vi.fn(),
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
import { newUtilityConversation, openUtilityConversation, stopUtility, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from '../UtilityScreen.svelte'
import { landCall, landedRunItem } from './fixtures/pausedLanding'
import { irisCardsMember } from 'src/ts/process/utility/conversations/irisCards'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

async function open(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(UtilityScreen, { target, props: {} }), target })
    flushSync()
    await Promise.resolve()
    flushSync()
    return target
}

const user = (id: string, content: string): Turn => ({ id, role: 'user', content, at: 1000 })
const reply = (id: string, content: string, extra: Partial<Turn> = {}): Turn => ({ id, role: 'assistant', content, at: 1001, state: 'done', ...extra })

function stored(id: string, turns: Turn[]): Conversation {
    return {
        id,
        record: { ...newConversationRecord({ workspaceId: null, preset: { id: 'p1', name: 'Fixer' }, firstText: id, at: 1 }), updatedAt: 5000 },
        turns,
    }
}

function seed(turns: Turn[]): void {
    (DBState.db as unknown as { utilityConversations: Conversation[] }).utilityConversations = [stored('saved-a', turns)]
}

async function resume(): Promise<void> {
    expect(await openUtilityConversation('saved-a', async () => true)).toBe('opened')
    flushSync()
}

const savedLines = (root: ParentNode): HTMLDetailsElement[] => [...root.querySelectorAll<HTMLDetailsElement>('[data-testid="saved-tool-steps"]')]

const STEPS = [
    { name: 'folder_read', summary: 'notes/a.txt', outcome: 'ran', via: 'grant' },
    { name: 'folder_write', summary: '<img src=x>.txt', outcome: 'refused' },
]

beforeEach(async () => {
    h.request.mockReset()
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    resetConversationWriter()
    resetPageStorageModeForTests()
    DBState.db = {
        hideRealm: true,
        realmDirectOpen: false,
        hideAllImages: false,
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [],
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

describe('the stored steps of a reply', () => {
    test('T10 (R) a reopened chat shows one closed line with the calls and the count, names and paths as text', async () => {
        seed([user('t1', 'hi'), reply('t2', 'hello', { steps: STEPS, stepsOmitted: 3 })])
        const root = await open()
        await resume()

        expect(root.textContent).toContain('notes/a.txt')
        const lines = savedLines(root)
        expect(lines).toHaveLength(1)
        expect(lines[0].open).toBe(false)
        expect(lines[0].querySelector('summary')!.textContent?.trim()).toBe('Tool steps (5)')

        lines[0].open = true
        flushSync()
        const rows = [...lines[0].querySelectorAll('li')]
        expect(rows).toHaveLength(2)
        expect([...rows[0].querySelectorAll('bdi')].map((node) => node.textContent)).toEqual(['folder_read', 'notes/a.txt'])
        expect(rows[0].textContent).toContain(language.utility.steps.outcome.ran)
        expect(rows[0].textContent).toContain(language.utility.steps.via.grant)
        expect(rows[1].textContent).toContain('<img src=x>.txt')
        expect(rows[1].textContent).toContain(language.utility.steps.outcome.refused)
        expect(lines[0].querySelector('img')).toBeNull()
        expect(lines[0].textContent).toContain('Steps not kept: 3')
        expect(lines[0].querySelector('button')).toBeNull()
    })

    test('T11 (G) with a live list the last reply shows no line, earlier ones do, and it appears after the next send', async () => {
        seed([
            user('t1', 'one'), reply('t2', 'first', { steps: [STEPS[0]] }),
            user('t3', 'two'), reply('t4', 'second', { steps: [STEPS[1]] }),
        ])
        const root = await open()
        await resume()
        expect(savedLines(root)).toHaveLength(2)

        utilityConversation.steps.push({ name: 'folder_write', summary: 'live.txt', outcome: 'ran', undo: { id: 'u1', ws: 'w1', run: 'run1' } } as never)
        flushSync()
        expect(savedLines(root)).toHaveLength(1)
        expect(savedLines(root)[0].textContent).toContain('folder_read')
        await vi.waitFor(() => {
            flushSync()
            expect(root.querySelector('[data-testid="tool-step-undo"]')).not.toBeNull()
        })

        h.request.mockResolvedValue({ type: 'success', result: 'third' })
        const input = root.querySelector<HTMLTextAreaElement>('[data-testid="utility-input"]')!
        input.value = 'again'
        input.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
        Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === language.utility.send)!.click()
        await vi.waitFor(() => {
            flushSync()
            expect(root.textContent).toContain('third')
            expect(utilityConversation.runId).toBeNull()
        })

        expect(savedLines(root)).toHaveLength(2)
    })
})

describe('the reply of a paused run on the screen', () => {
    test('the line on how the run ended stands above the suggestion cards', async () => {
        const db = DBState.db as unknown as { utilitySchedules: unknown[], utilityConversations: Array<{ id: string, turns: Array<Record<string, unknown>> }> }
        db.utilitySchedules = [landedRunItem('saved-a')]
        seed([user('t1', 'hi'), reply('t2', 'hello')])
        const id = await landCall({ conversationId: 'saved-a', attempt: 6, path: 'note.txt', outcome: 'denied', reason: 'expired' })
        const turn = db.utilityConversations.find((conversation) => conversation.id === 'saved-a')!.turns.find((candidate) => candidate.id === id)!
        turn.irisCards = irisCardsMember([{ tool: 'iris-propose-settings-edit', target: { k: 'settings' }, args: { temperature: 1 }, fp: 'f' }])
        const root = await open()
        await resume()

        await vi.waitFor(() => {
            flushSync()
            expect(root.querySelector('[data-part="utility-iris-cards"]')).not.toBeNull()
        })
        const line = root.querySelector('[data-testid="paused-call-steps"]')!
        const cards = root.querySelector('[data-part="utility-iris-cards"]')!
        expect(line.compareDocumentPosition(cards) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    const paused = async (steps?: { rows: Array<{ name: string, summary: string, outcome: string }>, omitted: number }): Promise<HTMLElement> => {
        const db = DBState.db as unknown as { utilitySchedules: unknown[] }
        db.utilitySchedules = [landedRunItem('saved-a')]
        seed([user('t1', 'hi'), reply('t2', 'hello')])
        await landCall({ conversationId: 'saved-a', attempt: 6, path: 'note.txt', outcome: 'ran', ...(steps === undefined ? {} : { steps }) })
        const root = await open()
        await resume()
        return root
    }

    test('T9 (G) a turn without marks shows its asked call in the words of one and no closed line', async () => {
        const root = await paused()

        expect(root.querySelector('[data-testid="paused-call-steps"]')?.textContent).toContain(language.scheduledRuns.pauseStepRan)
        expect(savedLines(root)).toHaveLength(0)
    })

    test('T12 (G) a turn with marks shows the asked call above and only the others under the closed line', async () => {
        const root = await paused({ rows: [{ name: 'folder_read', summary: 'other.txt', outcome: 'ran' }], omitted: 1 })

        expect([...root.querySelectorAll('[data-testid="paused-call-file"]')].map((node) => node.textContent)).toEqual(['note.txt'])
        const lines = savedLines(root)
        expect(lines).toHaveLength(1)
        expect(lines[0].querySelector('summary')!.textContent?.trim()).toBe('Other tool steps (2)')
        expect(lines[0].textContent).toContain('other.txt')
        expect(lines[0].textContent).not.toContain('note.txt')
    })
})
