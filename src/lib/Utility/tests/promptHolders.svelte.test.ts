// @vitest-environment jsdom

/**
 * The lifetime of a Utility-question hold (`holdUtilityQuestions`): made synchronously when the component is created
 * and released whenever it is destroyed, with or without a flush and even when its init throws after the hold; and the
 * Svelte branch order the Home/screen swap relies on (the incoming branch is created before the outgoing one is
 * destroyed). NA = new API (red evidence is the named mutant), DG = diagnostic that pins the framework premise.
 *
 * REAL: the screen, the hold helper, the prompt registry, the conversation engine. MOCKED: the model request, the
 * desktop-transport probe, the confirm dialog, `downloadFile`, `DBState` and the model picker. Each test releases
 * whatever it held in afterEach, so a leak in one case cannot mask another.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({ ...(await importOriginal()), downloadFile: vi.fn() }) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }) }
})
vi.mock('../../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { newUtilityConversation, utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
import { heldUtilityPrompts } from 'src/ts/process/utility/utilityPromptHost'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from '../UtilityScreen.svelte'
import HoldSwap from './fixtures/HoldSwap.svelte'
import HoldThenThrow from './fixtures/HoldThenThrow.svelte'

const mounted: object[] = []

function mountScreen(): object {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UtilityScreen, { target, props: {} })
    mounted.push(instance)
    return instance
}

beforeEach(async () => {
    h.request.mockReset()
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    resetPageStorageModeForTests()
    resetConversationWriter()
    DBState.db = {
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [],
        utilityConversations: [],
        customAPIFormat: 0,
        useInstructPrompt: false,
        visibleModes: ['rp', 'hybrid', 'utility'],
        hideUnusedModes: false,
    } as never
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
})

afterEach(async () => {
    for (const instance of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.replaceChildren()
    resetPageStorageModeForTests()
})

describe('the screen holds the questions for its whole life', () => {
    test('O2 NA (a): the hold exists right after mount, before any flush, and answers with the screen texts', async () => {
        expect(heldUtilityPrompts()).toBeNull()
        mountScreen()

        const held = heldUtilityPrompts()
        expect(held).not.toBeNull()
        await held!.confirmCap({ phase: 'pre-send', used: 2, limit: 1 })
        expect(h.confirm).toHaveBeenCalledTimes(1)
    })

    test('O2 NA (b): after a flush, unmount releases the hold', async () => {
        const instance = mountScreen()
        flushSync()
        expect(heldUtilityPrompts()).not.toBeNull()

        await unmount(instance as never)
        mounted.splice(0)

        expect(heldUtilityPrompts()).toBeNull()
    })

    test('O2 NA (c): mount then unmount with no flush at all still releases the hold', async () => {
        const instance = mountScreen()
        expect(heldUtilityPrompts()).not.toBeNull()

        await unmount(instance as never)
        mounted.splice(0)

        expect(heldUtilityPrompts()).toBeNull()
    })
})

describe('an init that throws after the hold', () => {
    test('O4 NA: the entry is released whether or not mount rethrows', async () => {
        const target = document.createElement('div')
        document.body.appendChild(target)
        const confirm = vi.fn(async (_message: string) => true)
        // An error in the first run is logged by Svelte in dev; silence it for this case only.
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
        try {
            mount(HoldThenThrow, { target, props: { confirm } })
        } catch {
            // Whether mount rethrows is the framework's business; the release is what is pinned.
        }
        flushSync()
        spy.mockRestore()

        expect(heldUtilityPrompts()).toBeNull()
    })
})

describe('the swap between two holders', () => {
    function swap() {
        const log: string[] = []
        const seenAtTeardown: Record<'a' | 'b', string | null> = { a: null, b: null }
        const asker = () => heldUtilityPrompts()?.confirmCap({ phase: 'pre-send', used: 2, limit: 1 })
        const props = $state({
            showA: true,
            confirmA: async (_message: string) => { log.push('a'); return true },
            confirmB: async (_message: string) => { log.push('b'); return true },
            onTeardownA: () => {
                log.length = 0
                void asker()
                seenAtTeardown.a = log[0] ?? null
            },
            onTeardownB: () => {
                log.length = 0
                void asker()
                seenAtTeardown.b = log[0] ?? null
            },
        })
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push(mount(HoldSwap, { target, props }))
        flushSync()
        return { props, log, seenAtTeardown, asker }
    }

    test('O3 DG: in both directions the outgoing holder is destroyed while the incoming one already holds, and the incoming one answers afterwards', () => {
        const { props, log, seenAtTeardown, asker } = swap()

        log.length = 0
        void asker()
        expect(log).toEqual(['a'])

        props.showA = false
        flushSync()
        expect(seenAtTeardown.a).toBe('b')
        log.length = 0
        void asker()
        expect(log).toEqual(['b'])

        props.showA = true
        flushSync()
        expect(seenAtTeardown.b).toBe('a')
        log.length = 0
        void asker()
        expect(log).toEqual(['a'])
    })
})
