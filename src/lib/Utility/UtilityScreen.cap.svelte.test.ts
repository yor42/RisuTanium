// @vitest-environment jsdom

/**
 * #1266 S3: the Utility screen's usage line, cap field and cap dialog. (R) = regression reproducer.
 *
 * REAL: the screen, the conversation engine, the run registry and the page-mode store. MOCKED: the model request (it
 * feeds the usage sink as the real capture does), the desktop-transport probe, the confirm dialog (`alertConfirm`),
 * `downloadFile`, `DBState`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { UsageSinkEntry } from 'src/ts/usage/usageCapture'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async (_message: string, _options?: { signal?: AbortSignal }) => false),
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
        isResolvedModelId: () => true,
    }
})

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { newUtilityConversation, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import type { ToolLoopState } from 'src/ts/process/request/toolLoop'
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

async function send(root: HTMLElement, text: string) {
    const input = byId<HTMLTextAreaElement>(root, 'utility-input')
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    const button = Array.from(root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.utility.send)!
    button.click()
    flushSync()
    await vi.waitFor(() => expect(utilityConversation.runId === null && !utilityConversation.preparing).toBe(true))
    flushSync()
}

const tokens = (input: number) => ({ input, output: 0, cacheRead: 0, cacheWrite: 0 })

function reports(entry: UsageSinkEntry): void {
    h.request.mockImplementation(async (arg: { usageSink?: (entry: UsageSinkEntry) => void }) => {
        arg.usageSink?.(entry)
        return { type: 'success', result: 'reply' }
    })
}

function commit(root: HTMLElement, value: string) {
    const input = byId<HTMLInputElement>(root, 'utility-cap-input')
    input.value = value
    input.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

beforeEach(async () => {
    h.request.mockReset()
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(false)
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

describe('the usage line', () => {
    test('it is absent before the first turn, then reads used / limit tokens with the price unknown for an unpriced model', async () => {
        const root = open()
        expect(root.querySelector('[data-testid="utility-usage"]')).toBeNull()
        reports({ modelKey: 'm', reported: tokens(1234), estimated: null })

        await send(root, 'hello')

        expect(byId(root, 'utility-usage').textContent).toBe(language.utility.usageLine('1,234', '500,000'))
        expect(byId(root, 'utility-usage-cost').textContent).toBe(language.utility.usagePriceUnknown)
    })

    test('an estimate is marked with ~, and a priced model shows its $ figure beside the token count', async () => {
        ;(DBState.db as unknown as Record<string, unknown>).usagePriceOverrides = { m: { input: '1', output: '1' } }
        const root = open()
        reports({ modelKey: 'm', reported: null, estimated: { input: 400_000, output: 0 } })

        await send(root, 'hello')

        expect(byId(root, 'utility-usage').textContent).toBe(language.utility.usageLine('~400,000', '500,000'))
        expect(byId(root, 'utility-usage-cost').textContent).toBe('$0.40')
    })

    test('a partly priced conversation says at least, and an off cap says no cap', async () => {
        ;(DBState.db as unknown as Record<string, unknown>).usagePriceOverrides = { m: { input: '1', output: '1' } }
        const root = open()
        reports({ modelKey: 'm', reported: tokens(100_000), estimated: null })
        await send(root, 'one')
        reports({ modelKey: 'other', reported: tokens(100_000), estimated: null })
        await send(root, 'two')

        expect(byId(root, 'utility-usage-cost').textContent).toBe(language.utility.usageAtLeast('$0.10'))

        commit(root, '0')

        expect(byId(root, 'utility-usage').textContent).toBe(language.utility.usageLineOff('200,000'))
    })
})

describe('the cap field', () => {
    test('it shows the default, a committed edit changes the limit, and a refused value puts the old one back', async () => {
        const root = open()
        const input = byId<HTMLInputElement>(root, 'utility-cap-input')
        expect(input.value).toBe('500000')
        expect(input.min).toBe('0')
        expect(input.step).toBe('1000')
        reports({ modelKey: 'm', reported: tokens(10), estimated: null })
        await send(root, 'one')

        commit(root, '2000')
        expect(byId(root, 'utility-usage').textContent).toBe(language.utility.usageLine('10', '2,010'))

        commit(root, '1.5')
        expect(input.value).toBe('2000')
        commit(root, '')
        expect(input.value).toBe('2000')
        commit(root, '-5')
        expect(input.value).toBe('2000')
    })

    test('it is disabled while a run is live', async () => {
        const root = open()
        let release: (value: unknown) => void = () => {}
        h.request.mockImplementation(() => new Promise((resolve) => { release = resolve }))
        const textarea = byId<HTMLTextAreaElement>(root, 'utility-input')
        textarea.value = 'go'
        textarea.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
        Array.from(root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.utility.send)!.click()
        flushSync()
        await vi.waitFor(() => expect(h.request).toHaveBeenCalled())
        flushSync()

        expect(byId<HTMLInputElement>(root, 'utility-cap-input').disabled).toBe(true)

        release({ type: 'success', result: 'x' })
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
        flushSync()
        expect(byId<HTMLInputElement>(root, 'utility-cap-input').disabled).toBe(false)
    })
})

describe('the cap dialog', () => {
    test('(R) a send over the cap asks with the numbers, Stop keeps the typed text and sends nothing', async () => {
        const root = open()
        reports({ modelKey: 'm', reported: tokens(600_000), estimated: null })
        await send(root, 'first')
        h.request.mockClear()

        await send(root, 'second')

        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(h.confirm.mock.calls[0][0]).toMatch(/^\w+ conversation ".*"\n\n/)
        expect(h.confirm.mock.calls[0][0].endsWith(language.utility.capReachedPreSend('600,000', '500,000'))).toBe(true)
        expect(h.request).not.toHaveBeenCalled()
        expect(byId<HTMLTextAreaElement>(root, 'utility-input').value).toBe('second')
        expect(utilityConversation.turns).toHaveLength(2)
    })

    test('Yes sends on and clears the typed text', async () => {
        const root = open()
        reports({ modelKey: 'm', reported: tokens(600_000), estimated: null })
        await send(root, 'first')
        h.confirm.mockResolvedValue(true)

        await send(root, 'second')

        expect(h.request).toHaveBeenCalledTimes(2)
        expect(byId<HTMLTextAreaElement>(root, 'utility-input').value).toBe('')
    })

    test('an in-run question carries the run signal and stays open across a visibility change until Yes', async () => {
        const root = open()
        let answer: (value: boolean) => void = () => {}
        h.confirm.mockImplementation(() => new Promise<boolean>((resolve) => { answer = resolve }))
        const verdicts: Array<'go' | 'stop'> = []
        h.request.mockImplementation(async (arg: { toolLoop?: ToolLoopState, usageProgress?: (soFar: ReturnType<typeof tokens>) => void }) => {
            arg.usageProgress?.(tokens(700_000))
            verdicts.push(await arg.toolLoop!.budget!())
            return { type: 'success', result: 'x' }
        })
        const textarea = byId<HTMLTextAreaElement>(root, 'utility-input')
        textarea.value = 'go'
        textarea.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
        Array.from(root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.utility.send)!.click()
        flushSync()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1))

        expect(h.confirm.mock.calls[0][0]).toMatch(/^\w+ conversation ".*"\n\n/)
        expect(h.confirm.mock.calls[0][0].endsWith(language.utility.capReachedInRun('700,000', '500,000'))).toBe(true)
        expect(h.confirm.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
        Object.defineProperty(document, 'hidden', { configurable: true, value: true })
        document.dispatchEvent(new Event('visibilitychange'))
        Object.defineProperty(document, 'hidden', { configurable: true, value: false })
        document.dispatchEvent(new Event('visibilitychange'))
        await new Promise((resolve) => setTimeout(resolve, 10))
        expect(verdicts).toEqual([])
        expect(h.confirm).toHaveBeenCalledTimes(1)

        answer(true)
        await vi.waitFor(() => expect(verdicts).toEqual(['go']))
    })
})
