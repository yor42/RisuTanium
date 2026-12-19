// @vitest-environment jsdom

/**
 * A preset whose pin or values are refused: the Utility screen's Compact now surface (#2288, A12). RR = regression reproducer
 * (the surface is absent without the refusal seam), CG = compatibility guard.
 *
 * REAL: the screen, the composer's slash engine, the conversation engine and the preset resolver. MOCKED: the model request,
 * the model window (a known 128k, so the no-automatic-summary note has a reason to stay absent), the tokenizer, the toast and
 * confirm dialogs, the manager opener (a spy) and `DBState`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    toast: vi.fn(),
    open: vi.fn(() => true),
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
}))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/manager/managerOpen', () => ({ openManager: h.open }))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => false), alertToast: h.toast }))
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
        isResolvedModelId: () => true,
    }
})

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { compactUtilityNow, newUtilityConversation, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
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

const has = (root: HTMLElement, testId: string) => root.querySelector(`[data-testid="${testId}"]`) !== null

function type(root: HTMLElement, text: string): HTMLTextAreaElement {
    const input = byId<HTMLTextAreaElement>(root, 'utility-input')
    input.focus()
    input.value = text
    input.setSelectionRange(text.length, text.length)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    return input
}

const sendButton = (root: HTMLElement) => Array.from(root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.utility.send)!

async function send(root: HTMLElement, text: string) {
    type(root, text)
    sendButton(root).click()
    flushSync()
    await vi.waitFor(() => expect(utilityConversation.runId === null && !utilityConversation.preparing).toBe(true))
    flushSync()
}

type Db = { connections: unknown[], taskPresets: Array<Record<string, unknown>> }
const db = () => DBState.db as unknown as Db
const conn = { id: 'conn-1', name: 'Proxy', provider: 'reverse_proxy', key: 'sk-test-AAAA', url: 'https://p.invalid/v1/chat/completions' }

beforeAll(async () => {
    await import('src/ts/process/slashSuggest')
}, 60_000)

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockImplementation(async () => ({ type: 'success', result: 'r'.repeat(200) }))
    h.limit.mockReset()
    h.limit.mockReturnValue(128_000)
    h.toast.mockReset()
    h.open.mockReset()
    h.open.mockReturnValue(true)
    resetPageStorageModeForTests()
    DBState.db = {
        hideRealm: true,
        realmDirectOpen: false,
        hideAllImages: false,
        customAPIFormat: 0,
        customProxyRequestModel: 'global-model',
        useInstructPrompt: false,
        connections: [conn],
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'reverse_proxy', connectionId: 'conn-1', connectionLabel: 'Proxy' }],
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

async function twoExchanges(root: HTMLElement) {
    await send(root, `one${'x'.repeat(197)}`)
    await send(root, `two${'x'.repeat(197)}`)
}

describe('a pin that has gone refuses Compact now with a way to fix it', () => {
    test('(RR) the reason names the refusal and the button opens the manager on the preset', async () => {
        const root = open()
        await twoExchanges(root)
        db().connections = []
        flushSync()

        const reason = byId(root, 'utility-compact-reason').textContent ?? ''
        expect(reason).toContain('Fixer')
        expect(byId<HTMLButtonElement>(root, 'utility-compact-now').disabled).toBe(true)
        const manage = byId<HTMLButtonElement>(root, 'utility-compact-manage')
        expect(manage.textContent?.trim()).toBe(language.utility.fixInManager)

        manage.click()

        expect(h.open).toHaveBeenCalledTimes(1)
        expect(h.open).toHaveBeenCalledWith({ tab: 'presets', focusPresetId: 'p1' })
    })

    test('(RR) /compact toasts exactly the text the screen shows, sends nothing and keeps the draft', async () => {
        const root = open()
        await twoExchanges(root)
        db().connections = []
        flushSync()
        const shown = byId(root, 'utility-compact-reason').textContent
        const before = h.request.mock.calls.length

        type(root, '/compact')
        sendButton(root).click()
        flushSync()
        await Promise.resolve()

        expect(shown).not.toBe('')
        expect(h.toast).toHaveBeenCalledWith(shown)
        expect(h.request.mock.calls.length).toBe(before)
        expect(byId<HTMLTextAreaElement>(root, 'utility-input').value).toBe('/compact')
    })

    test('(RR) the no-automatic-summary note stays absent while the window is known, whatever the refusal', async () => {
        const root = open()
        await twoExchanges(root)
        db().connections = []
        flushSync()

        expect(has(root, 'utility-compact-reason')).toBe(true)
        expect(has(root, 'utility-compact-no-auto')).toBe(false)
    })

    test('(CG) a healthy pinned preset shows no reason and no manage button, and Compact now is enabled', async () => {
        const root = open()
        await twoExchanges(root)

        expect(byId<HTMLButtonElement>(root, 'utility-compact-now').disabled).toBe(false)
        expect(has(root, 'utility-compact-reason')).toBe(false)
        expect(has(root, 'utility-compact-manage')).toBe(false)
    })
})

describe('a damaged preset names itself as the reason', () => {
    test('(RR) an out-of-range sampler disables Compact now, shows the refusal and the button opens the manager', async () => {
        const root = open()
        await twoExchanges(root)
        db().taskPresets[0].topP = 9
        flushSync()

        expect(byId<HTMLButtonElement>(root, 'utility-compact-now').disabled).toBe(true)
        expect(byId(root, 'utility-compact-reason').textContent).toContain('Fixer')
        expect(has(root, 'utility-compact-no-auto')).toBe(false)

        byId<HTMLButtonElement>(root, 'utility-compact-manage').click()

        expect(h.open).toHaveBeenCalledWith({ tab: 'presets', focusPresetId: 'p1' })
        expect(await compactUtilityNow('p1')).toBe('refused')
    })
})

describe('a send refused on its pin offers the same fix', () => {
    test('(RR) the notice carries a Fix in manager button that opens the manager on the preset', async () => {
        const root = open()
        db().connections = []
        flushSync()

        type(root, 'hello')
        sendButton(root).click()
        flushSync()
        const fixButton = () => Array.from(root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.utility.fixInManager)
        await vi.waitFor(() => expect(fixButton()).toBeDefined())

        const fix = fixButton()!
        expect(fix.previousElementSibling?.textContent).toContain('Fixer')
        fix.click()

        expect(h.open).toHaveBeenCalledWith({ tab: 'presets', focusPresetId: 'p1' })
        expect(h.request).not.toHaveBeenCalled()
    })
})
