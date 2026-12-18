// @vitest-environment jsdom

/**
 * S-T8 (screen part): a turn capped at the effective tool-rounds limit shows Continue, the stored cap text names that limit,
 * and Continue after a change of the setting starts a fresh loop at the new limit with no rounds spent.
 *
 * REAL: the screen, the conversation engine, the run registry, the round gate and the setter. MOCKED: the model request (it
 * spends rounds through the real `beginToolRound` until the gate caps), the confirm dialog, `downloadFile`, `DBState`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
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
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true) }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return {
        LLMFormat: types.LLMFormat,
        getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }),
        isResolvedModelId: () => true,
    }
})

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { beginToolRound, capResult, capTextFor, type ToolLoopState } from 'src/ts/process/request/toolLoop'
import { setToolRounds } from 'src/ts/process/utility/toolRounds'
import { newUtilityConversation, setUtilityWorkspace, stopUtility, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from './UtilityScreen.svelte'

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

function send(root: HTMLElement, text: string) {
    const input = byId<HTMLTextAreaElement>(root, 'utility-input')
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    const button = Array.from(root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.utility.send)!
    button.click()
    flushSync()
}

beforeEach(async () => {
    h.request.mockReset()
    resetPageStorageModeForTests()
    DBState.db = {
        hideRealm: true,
        realmDirectOpen: false,
        hideAllImages: false,
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [] }],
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

describe('S-T8 Continue at the effective limit', () => {
    /** Spends rounds through the real gate until it caps, as a provider loop does, and returns the cap failure. */
    function spendUntilCap(seen: ToolLoopState[]) {
        h.request.mockImplementation(async (arg: { toolLoop?: ToolLoopState }) => {
            seen.push(arg.toolLoop!)
            while (beginToolRound(arg) === 'go') {
                // each 'go' charged one round of the turn's limit
            }
            return capResult()
        })
    }

    test('a capped turn at limit 5 shows Continue and stores the cap text with 5; setting 8 then Continue runs a fresh loop at 8', async () => {
        DBState.db.utilityToolRounds = 5
        setUtilityWorkspace('w1')
        const seen: ToolLoopState[] = []
        spendUntilCap(seen)
        const root = open()
        send(root, 'first question')
        await vi.waitFor(() => expect(utilityConversation.turns[1]?.capped).toBe('rounds'))
        flushSync()

        expect(seen[0].maxRounds).toBe(5)
        expect(seen[0].rounds).toBe(5)
        expect(utilityConversation.turns[1]?.error).toBe(capTextFor(seen[0]))
        expect(utilityConversation.turns[1]?.error).toContain('5')
        const button = byId<HTMLButtonElement>(root, 'utility-continue')
        expect(button.disabled).toBe(false)

        expect(setToolRounds(8)).toEqual({ ok: true })
        h.request.mockImplementation(async (arg: { toolLoop?: ToolLoopState }) => {
            seen.push({ ...arg.toolLoop! })
            return { type: 'success', result: 'resumed' }
        })
        button.click()
        await vi.waitFor(() => expect(utilityConversation.turns[1]?.state).toBe('done'))

        expect(seen).toHaveLength(2)
        expect(seen[1].maxRounds).toBe(8)
        expect(seen[1].rounds).toBe(0)
    })
})