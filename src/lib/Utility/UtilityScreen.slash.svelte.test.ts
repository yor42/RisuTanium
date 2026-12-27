// @vitest-environment jsdom

/**
 * S4 (#1400): the slash commands of the Utility composer through the REAL `UtilityScreen.svelte`, the REAL
 * `SlashSuggest.svelte`, the REAL conversation engine, the real read gate and the real skill candidates.
 * (R) = regression reproducer (the line is sent to the model on the base), (G) = guard.
 *
 * MOCKED: the model request (a script tells a summary request from the main one), the model window, the tokenizer, the
 * desktop-transport probe, the dialogs and toast (`alertConfirm`, `alertToast`), `downloadFile`, `DBState`, the bundled
 * skill registry (the app ships no workspace-audience skill), and the module readers the list loads on its first slash.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    confirm: vi.fn(async (_message: string, _options?: { signal?: AbortSignal }) => false),
    toast: vi.fn(),
    /** The stored list of skills and servers for chats without a workspace. */
    loose: null as Uint8Array | null,
    summary: undefined as unknown as () => Promise<unknown>,
    bundled: [] as Array<{ name: string, description: string, body: string, audience: string[], hash: string }>,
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
// The list's slash engine pulls in the chat pipeline, which reads more of this module than the screen does.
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
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => ({ read: async (key: string) => ({ bytes: key === 'consent/loose-tools.json' ? h.loose : null, version: null }) }) }))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm, alertToast: h.toast }))
vi.mock('src/ts/tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: (audience: string) => h.bundled.filter((skill) => skill.audience.includes(audience)) }))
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
import { fillLang } from 'src/lang/fill'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import {
    getUtilityPinnedSkill, newUtilityConversation, setUtilityWorkspace, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { refreshLooseTools } from 'src/ts/process/utility/library/looseTools.svelte'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from './UtilityScreen.svelte'

const HASH = 'a'.repeat(64)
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

function sendButton(root: HTMLElement): HTMLButtonElement {
    return Array.from(root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.utility.send)!
}

/** Types `text`, presses Send and waits for the run, or the command, to end. */
async function send(root: HTMLElement, text: string) {
    type(root, text)
    sendButton(root).click()
    flushSync()
    await vi.waitFor(() => expect(utilityConversation.runId === null && !utilityConversation.preparing).toBe(true))
    flushSync()
}

const draftOf = (root: HTMLElement) => byId<HTMLTextAreaElement>(root, 'utility-input').value
const systemOf = (call: number) => (h.request.mock.calls[call][0] as { formated: Array<{ content: string }> }).formated[0].content
const userMessagesSent = () => h.request.mock.calls
    .filter((call) => (call[0] as { formated: Array<{ content: string }> }).formated[0]?.content.startsWith('Summarize the conversation') !== true)
    .map((call) => (call[0] as { formated: Array<{ role: string, content: string }> }).formated.at(-1)?.content)

function seed(): void {
    h.loose = null
    h.bundled.length = 0
    for (const name of ['review', 'my skill', 'alpha-one', 'alpha-two', 'switched-off']) {
        h.bundled.push({ name, description: `about ${name}`, body: `BODY OF ${name}`, audience: ['workspace'], hash: HASH })
    }
    DBState.db = {
        hideRealm: true,
        realmDirectOpen: false,
        hideAllImages: false,
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [{
            id: 'w1',
            name: 'W',
            createdAt: 1,
            files: [],
            config: { v: 1, enabledSkills: ['review', 'my skill', 'alpha-one', 'alpha-two'].map((id) => ({ src: 'bundled', id, hash: HASH, at: 1 })) },
        }],
    } as never
}

// The list loads its engine on the first slash; loading it here keeps that step to one macrotask.
beforeAll(async () => {
    await import('src/ts/process/slashSuggest')
}, 60_000)

beforeEach(async () => {
    h.request.mockReset()
    h.limit.mockReset()
    h.limit.mockReturnValue(undefined)
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(false)
    h.toast.mockReset()
    h.summary = async () => ({ type: 'success', result: 'SUMMARY' })
    h.request.mockImplementation((arg: { formated: Array<{ content: string }> }) => (
        arg.formated[0]?.content.startsWith('Summarize the conversation') === true ? h.summary() : Promise.resolve({ type: 'success', result: 'r'.repeat(200) })
    ))
    resetPageStorageModeForTests()
    seed()
    setPageStorageMode({ kind: 'store2' })
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = 'p1'
    setUtilityWorkspace('w1')
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetPageStorageModeForTests()
})

describe('/compact (T4.1)', () => {
    test('(R) runs the Compact now call, sends no message and clears the draft', async () => {
        const root = open()
        await send(root, `one${'x'.repeat(197)}`)
        await send(root, `two${'x'.repeat(197)}`)
        const before = h.request.mock.calls.length

        type(root, '/compact')
        sendButton(root).click()
        await vi.waitFor(() => expect(utilityConversation.compaction).not.toBeNull())
        flushSync()

        expect(utilityConversation.turns).toHaveLength(4)
        expect(h.request.mock.calls.length).toBe(before + 1)
        expect(systemOf(before)).toMatch(/^Summarize the conversation/)
        expect(userMessagesSent().some((message) => message?.includes('/compact'))).toBe(false)
        expect(draftOf(root)).toBe('')
        expect(h.toast).not.toHaveBeenCalled()
    })

    test('(R) with too few turns it is refused: the draft stays, a toast names the reason, nothing is sent', async () => {
        const root = open()
        await send(root, 'hello')
        const before = h.request.mock.calls.length

        type(root, '/compact')
        sendButton(root).click()
        flushSync()
        await Promise.resolve()

        expect(h.request.mock.calls.length).toBe(before)
        expect(h.toast).toHaveBeenCalledWith(language.utility.slash.compactNothing)
        expect(draftOf(root)).toBe('/compact')
        expect(utilityConversation.turns).toHaveLength(2)
    })

    test('(R) Stop aborts a /compact in progress and stores nothing', async () => {
        const root = open()
        await send(root, `one${'x'.repeat(197)}`)
        await send(root, `two${'x'.repeat(197)}`)
        // A summary request that waits until its run is aborted, as a real provider call does.
        h.request.mockImplementation((_arg: unknown, _model: string, signal?: AbortSignal) => new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(new Error('aborted')))
        }))

        type(root, '/compact')
        sendButton(root).click()
        await vi.waitFor(() => expect(utilityConversation.compacting).toBe(true))
        flushSync()
        Array.from(root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.utility.stop)!.click()
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())

        expect(utilityConversation.compaction).toBeNull()
    })
})

describe('/skill (T4.2, T4.3, T4.8)', () => {
    test('(R) /skill name pins the skill: a chip shows, the draft clears and nothing is sent; the next message carries the skill', async () => {
        const root = open()

        type(root, '/skill review')
        sendButton(root).click()
        flushSync()

        expect(h.request).not.toHaveBeenCalled()
        expect(draftOf(root)).toBe('')
        expect(byId(root, 'utility-skill-pin').textContent).toContain(fillLang(language.utility.slash.skillChip, { name: 'review' }))

        await send(root, 'please look')

        expect(systemOf(0)).toContain('BODY OF review')
        expect(userMessagesSent()).toEqual(['please look'])
        expect(has(root, 'utility-skill-pin')).toBe(false)
        expect(getUtilityPinnedSkill()).toBeNull()
    })

    test('(R) /skill with text runs at once with that text only', async () => {
        const root = open()

        await send(root, '/skill review check the tests')

        expect(userMessagesSent()).toEqual(['check the tests'])
        expect(systemOf(0)).toContain('BODY OF review')
        expect(utilityConversation.turns[0].content).toBe('check the tests')
        expect(draftOf(root)).toBe('')
    })

    test('(R) a quoted name with a space: /skill "my skill" do this', async () => {
        const root = open()

        await send(root, '/skill "my skill" do this')

        expect(userMessagesSent()).toEqual(['do this'])
        expect(systemOf(0)).toContain('BODY OF my skill')
    })

    test('(R) a unique prefix picks the skill', async () => {
        const root = open()

        type(root, '/skill rev')
        sendButton(root).click()
        flushSync()

        expect(getUtilityPinnedSkill()).toBe('review')
    })

    test('(R) the chip\'s remove button drops the pin without sending', async () => {
        const root = open()
        type(root, '/skill review')
        sendButton(root).click()
        flushSync()

        byId<HTMLButtonElement>(root, 'utility-skill-pin-remove').click()
        flushSync()

        expect(has(root, 'utility-skill-pin')).toBe(false)
        expect(getUtilityPinnedSkill()).toBeNull()
        expect(h.request).not.toHaveBeenCalled()
    })

    test('(R) New drops the pin', async () => {
        const root = open()
        type(root, '/skill review')
        sendButton(root).click()
        flushSync()

        await newUtilityConversation(async () => true)
        flushSync()

        expect(has(root, 'utility-skill-pin')).toBe(false)
    })

    test.each([
        ['an unknown skill', '/skill zzz', fillLang(language.utility.slash.skillNotFound, { name: 'zzz' })],
        ['a skill that is not enabled', '/skill switched-off', fillLang(language.utility.slash.skillNotFound, { name: 'switched-off' })],
        ['an ambiguous name', '/skill alpha', fillLang(language.utility.slash.skillAmbiguous, { name: 'alpha', skills: 'alpha-one, alpha-two' })],
        ['no name', '/skill', language.utility.slash.skillNeedsName],
    ])('(R) %s: a toast names reason and fix, the draft stays, nothing is pinned or sent', async (_label, line, message) => {
        const root = open()

        type(root, line)
        sendButton(root).click()
        flushSync()

        expect(h.toast).toHaveBeenCalledWith(message)
        expect(draftOf(root)).toBe(line)
        expect(getUtilityPinnedSkill()).toBeNull()
        expect(h.request).not.toHaveBeenCalled()
    })

    test('(R) with no workspace there are no skills: the toast says so and the draft stays', async () => {
        await newUtilityConversation(async () => true)
        setUtilityWorkspace(null)
        const root = open()

        type(root, '/skill review')
        sendButton(root).click()
        flushSync()

        expect(h.toast).toHaveBeenCalledWith(language.utility.slash.skillNoWorkspace)
        expect(draftOf(root)).toBe('/skill review')
        expect(h.request).not.toHaveBeenCalled()
    })

    test('with no workspace a skill ticked for such chats is pinned, and another is not found', async () => {
        await newUtilityConversation(async () => true)
        setUtilityWorkspace(null)
        h.loose = new TextEncoder().encode(JSON.stringify({ v: 1, enabledSkills: [{ src: 'bundled', id: 'review', hash: HASH, at: 1 }] }))
        await refreshLooseTools()
        const root = open()

        await send(root, '/skill alpha-one')
        expect(h.toast).toHaveBeenCalledWith(fillLang(language.utility.slash.skillNotFound, { name: 'alpha-one' }))
        await send(root, '/skill review')
        expect(getUtilityPinnedSkill()).toBe('review')
    })
})

describe('other lines (T4.6, T4.7)', () => {
    test('(G) an unknown /x is sent as a normal message', async () => {
        const root = open()

        await send(root, '/foo bar')

        expect(userMessagesSent()).toEqual(['/foo bar'])
        expect(utilityConversation.turns[0].content).toBe('/foo bar')
        expect(h.toast).not.toHaveBeenCalled()
    })

    test('(G) a chat command typed here is a message too', async () => {
        const root = open()

        await send(root, '/send hello')

        expect(userMessagesSent()).toEqual(['/send hello'])
    })

    test('(R) /? lists the Utility commands and the enabled skills, sends nothing and clears the draft', async () => {
        const root = open()

        type(root, '/?')
        sendButton(root).click()
        flushSync()

        expect(h.request).not.toHaveBeenCalled()
        expect(h.toast).toHaveBeenCalledTimes(1)
        const text = h.toast.mock.calls[0][0] as string
        for (const part of ['/skill', '/compact', '/?', 'review', 'my skill', 'alpha-one', 'alpha-two']) {
            expect(text).toContain(part)
        }
        expect(text).not.toContain('switched-off')
        expect(draftOf(root)).toBe('')
        expect(utilityConversation.turns).toHaveLength(0)
    })
})

describe('the list (T4.7)', () => {
    async function settle() {
        await new Promise((resolve) => setTimeout(resolve, 0))
        flushSync()
    }

    const names = (root: HTMLElement) => Array.from(root.querySelectorAll('[data-part="chat-slash-name"]')).map((node) => node.textContent)

    test('(R) a bare slash lists the Utility commands', async () => {
        const root = open()

        type(root, '/')
        await settle()

        expect(names(root)).toEqual(['/skill', '/compact', '/?'])
    })

    test('(R) after /skill the list holds the enabled skills only, a spaced name quoted; accepting writes the draft', async () => {
        const root = open()

        const input = type(root, '/skill ')
        await settle()

        expect(names(root)).toEqual(['review', '"my skill"', 'alpha-one', 'alpha-two'])
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
        flushSync()
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
        flushSync()

        expect(draftOf(root)).toBe('/skill "my skill"')
    })
})
