// @vitest-environment happy-dom

/**
 * `IrisModal.svelte` opens a fresh dialogue with the intro line and tip of the UI language,
 * and shows the unsupported-model notice and its controls in that language. The language is
 * set before mount (the stored language setting and the language module agree) and restored
 * to English afterwards. A dialogue saved in storage loads exactly as saved, in any language,
 * and resetting the dialogue rebuilds the intro in the current language.
 *
 * Mounts the REAL component with fake timers, so the typewriter finishes on demand.
 * MOCKED: `localforage` (an in-memory `current_dialogue` item), the model list lookup,
 * `requestChatDataMain`, `RisuAccessClient`, the Iris system prompt, the alert module and the
 * key-event filter. No request is sent.
 *
 * Tests whose title starts with `guard:` pass with or without the translation work.
 * Tests starting `regression reproducer:` fail while a line is served from the hard-coded
 * English or two-language table.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const forage = vi.hoisted(() => ({
    saved: null as unknown,
    fail: false,
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => {
                if (forage.fail) throw new Error('storage unavailable')
                return forage.saved
            }),
            setItem: vi.fn(async (_key: string, value: unknown) => { forage.saved = value }),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        irisStore: { open: true, view: 'novel' },
        selIdState: { selId: -1 },
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/model/modellist'), () => ({
    LLMFormat: { Anthropic: 1, OpenAICompatible: 2, VertexAIGemini: 3, GoogleCloud: 4, Other: 99 },
    getModelInfo: (id: string) => ({ format: id.startsWith('supported') ? 2 : 99 }),
}) as unknown as typeof import('src/ts/model/modellist'))

vi.mock(import('src/ts/process/request/request'), () => ({
    requestChatDataMain: vi.fn(),
}) as unknown as typeof import('src/ts/process/request/request'))

const moduleWait = vi.hoisted(() => ({
    hasStubs: vi.fn(() => false),
    ensure: vi.fn(async (): Promise<boolean> => true),
}))

vi.mock(import('src/ts/process/moduleRefList'), () => ({
    hasModuleStubs: moduleWait.hasStubs,
}) as unknown as typeof import('src/ts/process/moduleRefList'))

vi.mock(import('src/ts/process/moduleEnsure'), () => ({
    ensureCurrentModulesOrAlert: moduleWait.ensure,
}) as unknown as typeof import('src/ts/process/moduleEnsure'))

vi.mock(import('src/ts/process/mcp/risuaccess'), () => ({
    RisuAccessClient: class { async getToolList() { return [] } },
}) as unknown as typeof import('src/ts/process/mcp/risuaccess'))

vi.mock(import('src/ts/iris'), () => ({
    getIrisSystemPrompt: vi.fn(async () => 'system'),
}) as unknown as typeof import('src/ts/iris'))

vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/keyEventBlocked'), () => ({
    keyEventBlocked: vi.fn(() => false),
}) as unknown as typeof import('src/ts/keyEventBlocked'))

import { DBState } from 'src/ts/stores.svelte'
import { requestChatDataMain } from 'src/ts/process/request/request'
import { alertError } from 'src/ts/alert'
import { changeLanguage, language } from 'src/lang'
import { languageEnglish } from 'src/lang/en'
import { languageKorean } from 'src/lang/ko'
import { languageVietnamese } from 'src/lang/vi'
import IrisModal from './IrisModal.svelte'

// happy-dom has no Web Animations API; Svelte transitions call `element.animate`. This stub
// reports each animation finished at once so that intro and outro blocks complete.
interface FinishedAnimation {
    onfinish: (() => void) | null
    cancel: () => void
    finish: () => void
    pause: () => void
    play: () => void
    currentTime: number
}
Element.prototype.animate = (() => {
    const animation: FinishedAnimation = {
        onfinish: null,
        cancel() {},
        finish() { animation.onfinish?.() },
        pause() {},
        play() {},
        currentTime: 0,
    }
    queueMicrotask(() => animation.onfinish?.())
    return animation
}) as unknown as typeof Element.prototype.animate

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

async function mountIris(code: 'en' | 'ko' | 'vi', subModel = 'supported-model'): Promise<HTMLElement> {
    DBState.db = { language: code, subModel, seperateModelsForAxModels: false, seperateModels: {} } as unknown as Database
    changeLanguage(code)
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(IrisModal, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    await finishTyping()
    return target
}

async function finishTyping(): Promise<void> {
    await vi.advanceTimersByTimeAsync(5000)
    flushSync()
}

function normalized(target: HTMLElement): string {
    return (target.textContent ?? '').replace(/\s+/g, ' ')
}

beforeEach(() => {
    vi.useFakeTimers()
    forage.saved = null
    forage.fail = false
    moduleWait.hasStubs.mockReset()
    moduleWait.hasStubs.mockReturnValue(false)
    moduleWait.ensure.mockReset()
    moduleWait.ensure.mockResolvedValue(true)
    vi.mocked(requestChatDataMain).mockReset()
    vi.mocked(requestChatDataMain).mockResolvedValue({ type: 'success', result: 'Answer.' })
    vi.mocked(alertError).mockClear()
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
    vi.useRealTimers()
    changeLanguage('en')
})

describe('IrisModal intro dialogue', () => {
    test('regression reproducer: a fresh Vietnamese dialogue shows the Vietnamese intro line and tip', async () => {
        const target = await mountIris('vi')
        const text = normalized(target)
        expect(languageVietnamese.iris.introText).not.toBe(languageEnglish.iris.introText)
        expect(text).toContain(languageVietnamese.iris.introText)
        expect(text).toContain(languageVietnamese.iris.introTip)
        expect(text).not.toContain("Hello there. I've been waiting for you.")
    })

    test('guard: a dialogue whose storage fails shows the load-failed notice and no intro, and cannot be added to', async () => {
        forage.fail = true
        const target = await mountIris('en')
        expect(normalized(target)).toContain(languageEnglish.iris.loadFailed)
        expect(normalized(target)).not.toContain(languageEnglish.iris.introText)
        expect((target.querySelector('input') as HTMLInputElement).disabled).toBe(true)
    })

    test('regression reproducer: resetting a Vietnamese dialogue rebuilds the Vietnamese intro', async () => {
        forage.saved = [
            { speaker: 'Iris', text: 'Saved line.' },
            { speaker: 'You', text: 'Saved answer' },
        ]
        const target = await mountIris('vi')
        expect(normalized(target)).not.toContain(languageVietnamese.iris.introText)

        // The controls are found by their translated text, else by the English literal.
        const control = (attr: string, translated: string, english: string) =>
            target.querySelector(`button[${attr}="${translated}"]`) ?? target.querySelector(`button[${attr}="${english}"]`)
        ;(control('title', languageVietnamese.iris.viewBacklog, 'View backlog (L)') as HTMLButtonElement).click()
        flushSync()
        ;(control('aria-label', languageVietnamese.reset, 'Reset') as HTMLButtonElement).click()
        await finishTyping()

        expect(normalized(target)).toContain(languageVietnamese.iris.introText)
        expect(forage.saved).toEqual([
            { speaker: 'Iris', text: languageVietnamese.iris.introText, tip: languageVietnamese.iris.introTip },
        ])
    })

    test('guard: a fresh Korean dialogue shows the Korean intro line and tip unchanged', async () => {
        const target = await mountIris('ko')
        const text = normalized(target)
        expect(text).toContain('안녕하세요. 아이리스라고 합니다~.')
        expect(text).toContain(languageKorean.iris.introTip)
        expect(languageKorean.iris.introText).toBe('안녕하세요. 아이리스라고 합니다~.')
    })

    test('guard: a fresh English dialogue shows the English intro line and tip', async () => {
        const target = await mountIris('en')
        const text = normalized(target)
        expect(text).toContain("Hello there. I've been waiting for you.")
        expect(text).toContain('In RisuTanium, Iris reads the open character and its current chat to help you edit it. She can suggest changes to some of its fields, and nothing changes until you tap Apply.')
    })

    test('guard: a saved dialogue loads as saved in Vietnamese, with no intro line mixed in', async () => {
        forage.saved = [
            { speaker: 'Iris', text: 'Saved line.' },
            { speaker: 'You', text: 'Saved answer' },
        ]
        const target = await mountIris('vi')
        const text = normalized(target)
        expect(text).toContain('Saved answer')
        expect(text).not.toContain(languageVietnamese.iris.introText)
        expect(text).not.toContain("Hello there. I've been waiting for you.")
        expect(forage.saved).toEqual([
            { speaker: 'Iris', text: 'Saved line.' },
            { speaker: 'You', text: 'Saved answer' },
        ])
    })
})

describe('IrisModal unsupported-model notice and controls', () => {
    test('regression reproducer: Vietnamese shows the unsupported-model line in Vietnamese', async () => {
        const target = await mountIris('vi', 'plugin-model')
        const text = normalized(target)
        expect(text).toContain(languageVietnamese.iris.unsupportedModel)
        expect(text).not.toContain(languageEnglish.iris.unsupportedModel)
    })

    test('guard: Korean shows the localized unsupported-model line', async () => {
        const target = await mountIris('ko', 'plugin-model')
        expect(normalized(target)).toContain(languageKorean.iris.unsupportedModel)
    })

    test('regression reproducer: the English unsupported-model line does not mention plugins', () => {
        expect(languageEnglish.iris.unsupportedModel.toLowerCase()).not.toContain('plugin')
        expect(languageEnglish.iris.pluginModelNoTools.toLowerCase()).toContain('plugin')
    })

    test('guard: no unsupported-model line is shown for a supported model', async () => {
        const target = await mountIris('vi', 'supported-model')
        expect(normalized(target)).not.toContain(languageVietnamese.iris.unsupportedModel)
    })

    test('regression reproducer: Vietnamese labels the backlog, close and send controls in Vietnamese', async () => {
        const target = await mountIris('vi')
        const vi_ = languageVietnamese
        expect(target.querySelector(`button[title="${vi_.iris.viewBacklog}"]`)).not.toBeNull()
        expect(target.querySelector(`button[aria-label="${vi_.uiCommon.close}"]`)).not.toBeNull()
        expect(target.querySelector('button[title="View backlog (L)"]')).toBeNull()
        expect(target.querySelector('button[aria-label="Close"]')).toBeNull()
        expect(language.uiCommon.send).toBe(vi_.uiCommon.send)
        expect(normalized(target)).toContain(vi_.uiCommon.send)
    })
})

/**
 * The module wait before the Iris request. `hasModuleStubs` and `ensureCurrentModulesOrAlert` are mocks here (the helper
 * has its own rows). The `waits` and `does-not-request` rows fail against the component without the wait; the
 * `no-stubs` row is a guard. The backlog lists the dialogue, so a question left behind by a stopped wait shows there.
 */
describe('IrisModal module wait before the request', () => {
    async function ask(target: HTMLElement, question: string): Promise<void> {
        const input = target.querySelector('input') as HTMLInputElement
        input.value = question
        input.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
        await vi.advanceTimersByTimeAsync(50)
        flushSync()
    }

    async function backlogText(target: HTMLElement): Promise<string> {
        ;(target.querySelector('button[title="View backlog (L)"]') as HTMLButtonElement).click()
        await vi.advanceTimersByTimeAsync(100)
        flushSync()
        return normalized(target)
    }

    test('iris-waits-for-the-referenced-modules-before-the-request', async () => {
        moduleWait.hasStubs.mockReturnValue(true)
        let release: (ok: boolean) => void = () => {}
        moduleWait.ensure.mockImplementation(() => new Promise<boolean>((resolve) => { release = resolve }))
        const target = await mountIris('en')

        await ask(target, 'Where is it?')
        expect(moduleWait.ensure).toHaveBeenCalledTimes(1)
        expect(requestChatDataMain).not.toHaveBeenCalled()

        release(true)
        // The tool list is loaded through dynamic imports, which fake timers do not advance.
        await vi.waitFor(() => expect(requestChatDataMain).toHaveBeenCalledTimes(1), { timeout: 8000 })
    })

    test('iris-does-not-request-when-a-module-fails-and-drops-the-question-line', async () => {
        moduleWait.hasStubs.mockReturnValue(true)
        moduleWait.ensure.mockResolvedValue(false)
        const target = await mountIris('en')

        await ask(target, 'Where is it?')

        expect(moduleWait.ensure).toHaveBeenCalledTimes(1)
        expect(requestChatDataMain).not.toHaveBeenCalled()
        expect(alertError).not.toHaveBeenCalled()
        expect(normalized(target)).toContain(languageEnglish.iris.introText)
        expect((target.querySelector('input') as HTMLInputElement).disabled).toBe(false)
        expect(await backlogText(target)).not.toContain('Where is it?')
    })

    async function closeAndReopen(): Promise<HTMLElement> {
        for (const m of mounted) {
            await unmount(m.app as never)
            m.target.remove()
        }
        mounted = []
        return await mountIris('en')
    }

    test('iris-reopened-after-a-stopped-wait-has-no-question-line-and-accepts-input', async () => {
        moduleWait.hasStubs.mockReturnValue(true)
        moduleWait.ensure.mockResolvedValue(false)
        const target = await mountIris('en')

        await ask(target, 'Where is it?')
        const saved = forage.saved as Array<{ speaker: string, text: string }>
        expect(saved[saved.length - 1].speaker).not.toBe('You')

        const again = await closeAndReopen()
        expect((again.querySelector('input') as HTMLInputElement).disabled).toBe(false)
        expect(await backlogText(again)).not.toContain('Where is it?')
    })

    test('iris-reopened-after-a-failed-request-has-no-question-line-and-accepts-input', async () => {
        vi.mocked(requestChatDataMain).mockResolvedValue({ type: 'fail', result: 'boom' })
        const target = await mountIris('en')

        await ask(target, 'Where is it?')
        await vi.waitFor(() => expect(requestChatDataMain).toHaveBeenCalledTimes(1), { timeout: 8000 })
        await vi.advanceTimersByTimeAsync(50)
        const saved = forage.saved as Array<{ speaker: string, text: string }>
        expect(saved[saved.length - 1].speaker).not.toBe('You')

        const again = await closeAndReopen()
        expect((again.querySelector('input') as HTMLInputElement).disabled).toBe(false)
        expect(await backlogText(again)).not.toContain('Where is it?')
    })

    test('iris-failed-request-pops-the-question-line-and-keeps-the-view-in-range', async () => {
        vi.mocked(requestChatDataMain).mockResolvedValue({ type: 'fail', result: 'boom' })
        const target = await mountIris('en')

        await ask(target, 'Where is it?')

        await vi.waitFor(() => expect(requestChatDataMain).toHaveBeenCalledTimes(1), { timeout: 8000 })
        await vi.advanceTimersByTimeAsync(50)
        flushSync()
        expect(normalized(target)).toContain(languageEnglish.iris.introText)
        expect((target.querySelector('input') as HTMLInputElement).disabled).toBe(false)
        expect(await backlogText(target)).not.toContain('Where is it?')
    })

    test('guard: no-stubs-adds-no-await: without stubs the wait is never asked for and the request is made', async () => {
        const target = await mountIris('en')

        await ask(target, 'Where is it?')

        expect(moduleWait.ensure).not.toHaveBeenCalled()
        await vi.waitFor(() => expect(requestChatDataMain).toHaveBeenCalledTimes(1), { timeout: 8000 })
    })
})
