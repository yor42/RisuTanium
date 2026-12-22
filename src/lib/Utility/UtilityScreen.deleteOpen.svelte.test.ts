// @vitest-environment jsdom

/**
 * #2746: deleting the open saved conversation while its settled assistant turn is mounted must not throw. (R) = regression reproducer.
 *
 * REAL: the screen, the conversation engine, the run registry and the page-mode store. MOCKED: the model request (a script
 * tells a summary request from the main one), the model context window, the tokenizer (one token per character), the
 * desktop-transport probe, the confirm dialog (`alertConfirm`), `downloadFile`, `DBState`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    confirm: vi.fn(async (_message: string, _options?: { signal?: AbortSignal }) => false),
    summary: undefined as unknown as () => Promise<unknown>,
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
vi.mock('../UI/Realm/RealmMain.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))
vi.mock('../UI/ModelList.svelte', () => ({
    default: (_anchor: unknown) => {},
}))
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({
    ...(await importOriginal()),
    getVersionString: vi.fn(() => 'test-version'),
    openURL: vi.fn(),
    downloadFile: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))
vi.mock('src/ts/tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('src/ts/model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return {
        LLMFormat: types.LLMFormat,
        getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }),
        isResolvedModelId: () => true,
    }
})

// A card child reads its `turnId` prop after an await (a late continuation or an effect cleanup), when the clear has
// already emptied `turnMeta` but the block is not yet torn down; the prop getter must not throw then.
const late = vi.hoisted(() => ({ reads: [] as Array<() => void> }))
vi.mock('./ReminderCard.svelte', () => ({
    default: (_anchor: unknown, props: { turnId: string }) => { late.reads.push(() => { void props.turnId }) },
}))
vi.mock('./IrisTurnCards.svelte', () => ({
    default: (_anchor: unknown, props: { turnId: string }) => { late.reads.push(() => { void props.turnId }) },
}))
import { isUtilityConversationSaved, deleteSavedConversation, forgetConversationDeletedElsewhere, newUtilityConversation, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import UtilityScreen from './UtilityScreen.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []
const errors: unknown[] = []
const onError = (event: ErrorEvent) => { errors.push(event.error); event.preventDefault() }

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UtilityScreen, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const byId = (root: HTMLElement, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)

async function sendOne(root: HTMLElement) {
    const input = byId(root, 'utility-input') as HTMLTextAreaElement
    input.value = 'hello'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    Array.from(root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.utility.send)!.click()
    flushSync()
    await vi.waitFor(() => expect(utilityConversation.runId === null && !utilityConversation.preparing).toBe(true))
    flushSync()
}

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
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
    errors.length = 0
    late.reads.length = 0
    window.addEventListener('error', onError)
})

afterEach(async () => {
    window.removeEventListener('error', onError)
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetPageStorageModeForTests()
})

describe('clearing the open conversation under a mounted settled assistant turn', () => {
    async function settled(): Promise<{ root: HTMLElement, id: string }> {
        const root = open()
        await sendOne(root)
        expect(utilityConversation.turns.length).toBe(2)
        expect(isUtilityConversationSaved()).toBe(true)
        expect(late.reads.length).toBeGreaterThan(0)
        return { root, id: utilityConversation.conversationId }
    }

    test('(R) a local delete of the open conversation throws nothing and empties the turns', async () => {
        const { root, id } = await settled()
        await deleteSavedConversation(id, async () => true)
        for (const read of late.reads.splice(0)) {
            expect(read).not.toThrow()
        }
        flushSync()
        expect(errors).toEqual([])
        expect(utilityConversation.turns).toEqual([])
        expect(byId(root, 'utility-turns')?.children.length ?? 0).toBe(0)
    })

    test('(R) a peer delete of the open conversation throws nothing and empties the turns', async () => {
        const { root, id } = await settled()
        forgetConversationDeletedElsewhere(id)
        for (const read of late.reads.splice(0)) {
            expect(read).not.toThrow()
        }
        flushSync()
        expect(errors).toEqual([])
        expect(utilityConversation.turns).toEqual([])
        expect(byId(root, 'utility-turns')?.children.length ?? 0).toBe(0)
    })
})
