// @vitest-environment jsdom

/**
 * #2211: the checklist panel of the REAL `UtilityScreen.svelte` over the REAL conversation engine. Rows are reproducers of
 * the panel (on the base the screen renders no checklist element at all) except where marked as guards. English strings
 * are hard-coded so a missing language key fails by assertion, never by a thrown lookup; T17k checks the keys separately.
 * The panel renders text as text nodes (no markup interpretation, no sanitizer), inside a `<bdi>` that isolates direction.
 *
 * MOCKED: the model request (its script may call the checklist tool through the real client and the run's own sink), the
 * model window, the tokenizer, the desktop-transport probe, the dialogs and `DBState`. Nothing here says anything about a
 * live model.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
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
vi.mock('src/lib/UI/Realm/RealmMain.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))
vi.mock('src/lib/UI/ModelList.svelte', () => ({
    default: (_anchor: unknown) => {},
}))
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({
    ...(await importOriginal()),
    getVersionString: vi.fn(() => 'test-version'),
    openURL: vi.fn(),
    downloadFile: vi.fn(),
}))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => false), alertToast: vi.fn() }))
vi.mock('src/ts/tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('src/ts/process/modules', () => ({ getModuleTriggers: () => [] }))
vi.mock('src/ts/process/chatOrigin', () => ({ createRunSubject: (origin: unknown) => ({ origin, resolve: () => null }) }))
vi.mock('src/ts/model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return {
        LLMFormat: types.LLMFormat,
        getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }),
        isResolvedModelId: () => false,
    }
})

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ToolLoopState } from 'src/ts/process/request/toolLoop'
import type { ChecklistState } from 'src/ts/process/utility/conversations/checklist'
import {
    newUtilityConversation, openUtilityConversation, sendUtility, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from 'src/lib/Utility/UtilityScreen.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UtilityScreen, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const all = (root: HTMLElement, testId: string): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`))
const has = (root: HTMLElement, testId: string) => all(root, testId).length > 0
const one = (root: HTMLElement, testId: string): HTMLElement => {
    const found = all(root, testId)
    if (found.length !== 1) {
        throw new Error(`${found.length} elements ${testId}`)
    }
    return found[0]
}

/** Puts a checklist in the open conversation's mirror, the way a run or an open leaves it, and renders it. */
function show(state: ChecklistState): void {
    utilityConversation.checklist = state
    flushSync()
}

/** The checklist client, loaded on use so a base without it fails inside the run, not on import. */
const callClient = async () => new (await import('src/ts/process/mcp/checklistclient')).ChecklistClient()

const item = (text: string, status: 'todo' | 'in_progress' | 'done' | 'skipped' = 'todo') => ({ text, status })

beforeEach(async () => {
    h.request.mockReset()
    h.limit.mockReset()
    h.limit.mockReturnValue(undefined)
    h.request.mockImplementation(() => Promise.resolve({ type: 'success', result: 'reply' }))
    resetPageStorageModeForTests()
    DBState.db = {
        hideRealm: true,
        realmDirectOpen: false,
        hideAllImages: false,
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [],
    } as never
    setPageStorageMode({ kind: 'store2' })
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = 'p1'
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetPageStorageModeForTests()
})

describe('T17 the checklist panel', () => {
    test('hidden when the list is empty', () => {
        const root = open()
        expect(has(root, 'utility-checklist')).toBe(false)
        expect(has(root, 'utility-checklist-unreadable')).toBe(false)
    })

    test('one li per item in an ol, with its status word, the title and the progress', () => {
        const root = open()
        show({ items: [item('Read files', 'done'), item('Write notes', 'in_progress'), item('Ship', 'todo'), item('Skip me', 'skipped')] })

        const panel = one(root, 'utility-checklist')
        expect(panel.querySelector('h3')!.textContent).toBe('Checklist')
        expect(panel.querySelector('ol')).not.toBeNull()
        expect(all(root, 'utility-checklist-item')).toHaveLength(4)
        expect(all(root, 'utility-checklist-item').every((li) => li.tagName === 'LI')).toBe(true)
        expect(all(root, 'utility-checklist-status').map((span) => span.textContent)).toEqual(['Done', 'In progress', 'To do', 'Skipped'])
        expect(all(root, 'utility-checklist-text').map((span) => span.textContent)).toEqual(['Read files', 'Write notes', 'Ship', 'Skip me'])
        expect(one(root, 'utility-checklist-progress').textContent).toBe('1 of 4 done')
    })

    test('the first in_progress item alone is aria-current="step"', () => {
        const root = open()
        show({ items: [item('a', 'todo'), item('b', 'in_progress'), item('c', 'in_progress')] })

        const marked = all(root, 'utility-checklist-item').map((li) => li.getAttribute('aria-current'))
        expect(marked).toEqual([null, 'step', null])
    })

    test('item text is text, never markup: <b>x</b> stays literal', () => {
        const root = open()
        show({ items: [item('<b>x</b> <img src=x onerror=alert(1)>')] })

        const text = one(root, 'utility-checklist-text')
        expect(text.textContent).toBe('<b>x</b> <img src=x onerror=alert(1)>')
        expect(root.querySelector('[data-testid="utility-checklist"] b')).toBeNull()
        expect(root.querySelector('[data-testid="utility-checklist"] img')).toBeNull()
    })

    test('a bidi control stays raw inside the <bdi> element, so it cannot reorder the status word or the next row', () => {
        const root = open()
        show({ items: [item('a\u202Eb'), item('next')] })

        const text = all(root, 'utility-checklist-text')[0]
        expect(text.tagName).toBe('BDI')
        expect(text.textContent).toBe('a\u202Eb')
        expect(all(root, 'utility-checklist-text').every((node) => node.tagName === 'BDI')).toBe(true)
    })

    test('blank text shows the status word only, with no empty text element', () => {
        const root = open()
        show({ items: [item('', 'todo'), item('x', 'done')] })

        const first = all(root, 'utility-checklist-item')[0]
        expect(first.querySelector('[data-testid="utility-checklist-text"]')).toBeNull()
        expect(first.textContent?.trim()).toBe('To do')
    })

    test('25 stored items show 20 and a "5 more not shown" line; the progress counts all 25', () => {
        const root = open()
        show({ items: Array.from({ length: 25 }, (_, index) => item(`t${index}`, index < 3 ? 'done' : 'todo')) })

        expect(all(root, 'utility-checklist-item')).toHaveLength(20)
        expect(one(root, 'utility-checklist-more').textContent).toBe('5 more not shown')
        expect(one(root, 'utility-checklist-progress').textContent).toBe('3 of 25 done')
    })

    test('an item longer than 200 code points is cut for display', () => {
        const root = open()
        show({ items: [item('y'.repeat(500))] })

        expect(Array.from(one(root, 'utility-checklist-text').textContent!).length).toBeLessThanOrEqual(200)
    })

    test('a stored value this build cannot read shows the fixed line and no list', () => {
        const root = open()
        show({ items: [], unreadable: true })

        expect(one(root, 'utility-checklist-unreadable').textContent).toBe("Can't show this checklist. It was saved by a newer version of the app.")
        expect(has(root, 'utility-checklist')).toBe(false)
    })

    test('live update: a run whose model sets a list shows it, and a later call replaces it on screen', async () => {
        const root = open()
        h.request.mockImplementation(async (arg: { toolLoop?: ToolLoopState }) => {
            await (await callClient()).callTool('update_checklist', { items: [item('one', 'in_progress'), item('two')] }, { toolLoop: arg.toolLoop })
            return { type: 'success', result: 'reply' }
        })

        await sendUtility('p1', 'go')
        flushSync()
        expect(all(root, 'utility-checklist-text').map((node) => node.textContent)).toEqual(['one', 'two'])

        h.request.mockImplementation(async (arg: { toolLoop?: ToolLoopState }) => {
            await (await callClient()).callTool('update_checklist', { items: [item('only', 'done')] }, { toolLoop: arg.toolLoop })
            return { type: 'success', result: 'reply' }
        })
        await sendUtility('p1', 'again')
        flushSync()
        expect(all(root, 'utility-checklist-text').map((node) => node.textContent)).toEqual(['only'])
        expect(one(root, 'utility-checklist-progress').textContent).toBe('1 of 1 done')
    })

    test('New clears the panel and opening another conversation shows that conversation\'s own list', async () => {
        const root = open()
        h.request.mockImplementation(async (arg: { toolLoop?: ToolLoopState }) => {
            await (await callClient()).callTool('update_checklist', { items: [item('mine')] }, { toolLoop: arg.toolLoop })
            return { type: 'success', result: 'reply' }
        })
        await sendUtility('p1', 'go')
        flushSync()
        const mineId = utilityConversation.conversationId
        expect(has(root, 'utility-checklist')).toBe(true)

        expect(await newUtilityConversation(async () => true)).toBe(true)
        flushSync()
        expect(has(root, 'utility-checklist')).toBe(false)

        const list = (DBState.db as unknown as { utilityConversations: Array<{ id: string, record: Record<string, unknown>, turns: unknown[] }> }).utilityConversations
        list.push({ id: 'other', record: { ...list[0].record, checklist: { v: 1, items: [{ text: 'theirs', status: 'done' }] } }, turns: list[0].turns })
        expect(await openUtilityConversation('other', async () => true)).toBe('opened')
        flushSync()
        expect(all(root, 'utility-checklist-text').map((node) => node.textContent)).toEqual(['theirs'])

        expect(await openUtilityConversation(mineId, async () => true)).toBe('opened')
        flushSync()
        expect(all(root, 'utility-checklist-text').map((node) => node.textContent)).toEqual(['mine'])
    })

    test('an opened conversation whose stored checklist is unreadable shows the fixed line', async () => {
        const root = open()
        await sendUtility('p1', 'go')
        const list = (DBState.db as unknown as { utilityConversations: Array<{ id: string, record: Record<string, unknown>, turns: unknown[] }> }).utilityConversations
        list.push({ id: 'newer', record: { ...list[0].record, checklist: { v: 2, items: [] } }, turns: list[0].turns })

        expect(await openUtilityConversation('newer', async () => true)).toBe('opened')
        flushSync()

        expect(one(root, 'utility-checklist-unreadable').textContent).toBe("Can't show this checklist. It was saved by a newer version of the app.")
    })
})

describe('T17k the language keys of the panel', () => {
    test('guard (fails on the base by a missing key): en has the title, progress, four status words, unreadable and more', () => {
        const checklist = language.utility.checklist
        expect(Object.keys(checklist).sort()).toEqual(['more', 'progress', 'status', 'title', 'unreadable'])
        expect(Object.keys(checklist.status).sort()).toEqual(['done', 'inProgress', 'skipped', 'todo'])
        for (const value of [checklist.title, checklist.progress, checklist.unreadable, checklist.more, ...Object.values(checklist.status)]) {
            expect(typeof value).toBe('string')
            expect(value).not.toBe('')
        }
        expect(checklist.progress).toContain('{done}')
        expect(checklist.progress).toContain('{total}')
        expect(checklist.more).toContain('{count}')
    })
})
