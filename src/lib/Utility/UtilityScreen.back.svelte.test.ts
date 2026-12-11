// @vitest-environment jsdom

/**
 * Android Back on the Utility screen (#1793). (R) = regression reproducer: it fails while the screen registers no
 * Back handler, because the page then only warns about quitting and the screen stays open.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { UsageSinkEntry } from 'src/ts/usage/usageCapture'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async () => false),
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
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return {
        LLMFormat: types.LLMFormat,
        getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }),
    }
})

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { newUtilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { dispatchBack, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { utilityOpen } from './utilityGate'
import UtilityScreen from './UtilityScreen.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(UtilityScreen, { target, props: {} }), target })
    flushSync()
    return target
}

function button(root: HTMLElement, label: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === label)
    if (!found) throw new Error('no button ' + label)
    return found
}

beforeEach(async () => {
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    DBState.db = { hideRealm: true, realmDirectOpen: false, hideAllImages: false, customAPIFormat: 0, useInstructPrompt: false, taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }], utilityWorkspaces: [] } as never
    setPageStorageMode({ kind: 'store2' })
    await newUtilityConversation(async () => true)
    utilityOpen.set(true)
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    utilityOpen.set(false)
})

describe('Back on the Utility screen', () => {
    test('(R) Back leaves the screen, as its own Back button does', () => {
        open()
        expect(dispatchBack()).toBe(true)
        expect(get(utilityOpen)).toBe(false)
    })

    test('(R) Back closes the open preset editor first and leaves the screen on the next press', () => {
        const root = open()
        button(root, language.utility.editPresets).click()
        flushSync()
        expect(button(root, language.utility.doneEditing)).toBeTruthy()
        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(get(utilityOpen)).toBe(true)
        expect(button(root, language.utility.editPresets)).toBeTruthy()
        expect(dispatchBack()).toBe(true)
        expect(get(utilityOpen)).toBe(false)
    })

    test('(R) Back closes the workspace manager before leaving', () => {
        const root = open()
        button(root, language.utility.workspaces.manage).click()
        flushSync()
        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(get(utilityOpen)).toBe(true)
        expect(button(root, language.utility.workspaces.manage)).toBeTruthy()
    })

    test('(R) Back closes the history panel before leaving', () => {
        const root = open()
        button(root, language.utility.history.toggle).click()
        flushSync()
        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(get(utilityOpen)).toBe(true)
        expect(button(root, language.utility.history.toggle)).toBeTruthy()
    })

    test('once unmounted the screen no longer takes Back (compatibility guard: also holds before the fix)', async () => {
        open()
        for (const { instance, target } of mounted.splice(0)) {
            await unmount(instance as never)
            target.remove()
        }
        expect(dispatchBack()).toBe(false)
    })
})
