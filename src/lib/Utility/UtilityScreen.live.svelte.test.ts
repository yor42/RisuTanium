// @vitest-environment jsdom

/**
 * #1264: the Utility screen's screen-reader live region and its Continue button. (R) = regression reproducer.
 *
 * REAL: the screen, the conversation engine, the run registry and the page-mode store. MOCKED: the model request, the
 * desktop-transport probe, the confirm dialog, `downloadFile`, `DBState`. jsdom has no screen reader, so the region is
 * asserted by its attributes and text, and `sr-only` as a class name.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
    copied: [] as string[],
}))

vi.mock('src/ts/chatCopy', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/chatCopy')>()),
    copyPlainText: (value: string) => { h.copied.push(value) },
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
import { toolCallStartOf } from 'src/ts/process/request/toolLoop'
import { TOOL_ROUND_KEY } from 'src/ts/process/request/finishReason'
import { assistantStatusLabel } from 'src/ts/manager/assistantImageText'
import { getSavedConversation } from 'src/ts/process/utility/conversations/conversationStore'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { capResult, reportToolStep, type ToolLoopState } from 'src/ts/process/request/toolLoop'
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

function live(root: HTMLElement): string {
    return byId(root, 'utility-live').textContent ?? ''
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

/** A request held open until `release` is called with its result. */
function heldRequest(onArg?: (arg: { toolLoop?: ToolLoopState }) => void): { release: (result: unknown) => void } {
    const held = { release: (_result: unknown) => {} }
    h.request.mockImplementation((arg: { toolLoop?: ToolLoopState }) => new Promise((resolve) => {
        onArg?.(arg)
        held.release = resolve
    }))
    return held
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

describe('the live region', () => {
    test('(R) it is one polite, atomic, visually hidden status element outside the turns list', () => {
        const root = open()
        const region = byId(root, 'utility-live')

        expect(region.getAttribute('role')).toBe('status')
        expect(region.getAttribute('aria-live')).toBe('polite')
        expect(region.getAttribute('aria-atomic')).toBe('true')
        expect(region.className).toContain('sr-only')
        expect(byId(root, 'utility-turns').contains(region)).toBe(false)
        expect(root.querySelectorAll('[data-testid="utility-live"]')).toHaveLength(1)
        expect(region.textContent).toBe('')
    })

    test('(R) it says a reply is in progress while a run is live and the reply text when it is done', async () => {
        const held = heldRequest()
        const root = open()

        send(root, 'go')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalled())
        expect(live(root)).toBe(language.utility.live.working)

        held.release({ type: 'success', result: 'all fixed' })
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
        flushSync()
        expect(live(root)).toBe('all fixed')
    })

    test('(R) it does not follow streamed chunks', async () => {
        let release!: () => void
        const hold = new Promise<void>((resolve) => { release = resolve })
        let index = 0
        const chunks = [{ '0': 'par' }, { '0': 'partial' }]
        h.request.mockResolvedValue({
            type: 'streaming',
            result: new ReadableStream({
                async pull(controller) {
                    if (index < chunks.length) {
                        controller.enqueue(chunks[index++])
                        return
                    }
                    await hold
                    controller.close()
                },
            }),
        })
        const root = open()

        send(root, 'go')
        await vi.waitFor(() => expect(utilityConversation.turns[1]?.content).toBe('partial'))
        flushSync()
        expect(live(root)).toBe(language.utility.live.working)

        release()
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
        flushSync()
        expect(live(root)).toBe('partial')
    })

    test('(R) it announces the latest tool step as the name and the outcome label', async () => {
        setUtilityWorkspace('w1')
        const held = heldRequest((arg) => {
            reportToolStep(arg.toolLoop, 'read_file', { path: 'a.md' }, 'ran')
            reportToolStep(arg.toolLoop, 'write_file', { path: 'a.md' }, 'denied')
        })
        const root = open()

        send(root, 'go')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalled())
        flushSync()

        expect(live(root)).toBe(`${language.utility.live.working}: 2: write_file ${language.utility.steps.outcome.denied}`)
        held.release({ type: 'success', result: 'done' })
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    })

    test('(R) two identical consecutive steps change the text, so the second is announced again', async () => {
        setUtilityWorkspace('w1')
        let loop: ToolLoopState | undefined
        const held = heldRequest((arg) => {
            loop = arg.toolLoop
            reportToolStep(loop, 'read_file', { path: 'a.md' }, 'ran')
        })
        const root = open()

        send(root, 'go')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalled())
        flushSync()
        const first = live(root)
        reportToolStep(loop, 'read_file', { path: 'a.md' }, 'ran')
        flushSync()
        const second = live(root)

        expect(first).toBe(`${language.utility.live.working}: 1: read_file ${language.utility.steps.outcome.ran}`)
        expect(second).toBe(`${language.utility.live.working}: 2: read_file ${language.utility.steps.outcome.ran}`)
        held.release({ type: 'success', result: 'done' })
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    })

    test('(R) a model-chosen tool name is announced as plain text, never as markup', async () => {
        setUtilityWorkspace('w1')
        const held = heldRequest((arg) => {
            reportToolStep(arg.toolLoop, '<img src=x onerror="window.__x = 1">', {}, 'ran')
        })
        const root = open()

        send(root, 'go')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalled())
        flushSync()

        expect(byId(root, 'utility-live').querySelector('img')).toBeNull()
        expect(live(root)).toContain('<img src=x')
        held.release({ type: 'success', result: 'done' })
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    })

    test('(R) a stopped run is announced as stopped', async () => {
        h.request.mockImplementation((_arg: unknown, _mode: string, signal: AbortSignal) => new Promise((resolve) => {
            signal.addEventListener('abort', () => resolve({ type: 'fail', result: 'Aborted' }))
        }))
        const root = open()

        send(root, 'go')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalled())
        stopUtility()
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
        flushSync()

        expect(live(root)).toBe(language.utility.stopped)
    })

    test('(R) a failure stays a role=alert line and the region does not repeat it', async () => {
        h.request.mockResolvedValue({ type: 'fail', result: 'boom' })
        const root = open()

        send(root, 'go')
        await vi.waitFor(() => expect(utilityConversation.turns[1]?.state).toBe('failed'))
        flushSync()

        expect(byId(root, 'utility-turn-error').getAttribute('role')).toBe('alert')
        expect(live(root)).toBe('')
    })
})

describe('Continue', () => {
    function capByRounds() {
        h.request.mockImplementation(async (arg: { toolLoop?: ToolLoopState }) => {
            if (arg.toolLoop) {
                arg.toolLoop.capped = true
            }
            return capResult()
        })
    }

    test('(R) a capped turn shows an enabled Continue button that re-asks the same message', async () => {
        setUtilityWorkspace('w1')
        capByRounds()
        const root = open()
        send(root, 'first question')
        await vi.waitFor(() => expect(utilityConversation.turns[1]?.capped).toBe('rounds'))
        flushSync()

        const button = byId<HTMLButtonElement>(root, 'utility-continue')
        expect(button.textContent?.trim()).toBe(language.utility.continue)
        expect(button.className).toContain('min-h-11')
        expect(button.disabled).toBe(false)

        h.request.mockResolvedValue({ type: 'success', result: 'resumed' })
        button.click()
        await vi.waitFor(() => expect(utilityConversation.turns[1]?.state).toBe('done'))
        flushSync()

        expect(utilityConversation.turns.map((turn) => turn.content)).toEqual(['first question', 'resumed'])
        expect(root.querySelector('[data-testid="utility-continue"]')).toBeNull()
    })

    test('(R) it is disabled while a run is live', async () => {
        setUtilityWorkspace('w1')
        capByRounds()
        const root = open()
        send(root, 'q')
        await vi.waitFor(() => expect(utilityConversation.turns[1]?.capped).toBe('rounds'))
        flushSync()
        const button = byId<HTMLButtonElement>(root, 'utility-continue')

        utilityConversation.runId = 'live'
        flushSync()
        expect(button.disabled).toBe(true)

        utilityConversation.runId = null
        flushSync()
        expect(button.disabled).toBe(false)
    })

    test('(R) it is disabled when the chosen preset is gone', async () => {
        setUtilityWorkspace('w1')
        capByRounds()
        const root = open()
        send(root, 'q')
        await vi.waitFor(() => expect(utilityConversation.turns[1]?.capped).toBe('rounds'))

        utilitySelection.presetId = ''
        flushSync()

        expect(byId<HTMLButtonElement>(root, 'utility-continue').disabled).toBe(true)
    })

    test('(R) an ordinary failure offers no Continue', async () => {
        h.request.mockResolvedValue({ type: 'fail', result: 'boom' })
        const root = open()
        send(root, 'q')
        await vi.waitFor(() => expect(utilityConversation.turns[1]?.state).toBe('failed'))
        flushSync()

        expect(root.querySelector('[data-testid="utility-continue"]')).toBeNull()
    })
})

/** A streamed reply the test writes itself; `loop` is the request's tool loop. A marked chunk says a tool round is running. */
function writtenReply() {
    let controller!: ReadableStreamDefaultController<Record<string, string>>
    let loop: ToolLoopState | undefined
    const stream = new ReadableStream<Record<string, string>>({ start(c) { controller = c } })
    h.request.mockImplementation(async (arg: { toolLoop?: ToolLoopState }) => {
        loop = arg.toolLoop
        return { type: 'streaming', result: stream }
    })
    return {
        push: (content: string, marked = false) => controller.enqueue(marked ? { '0': content, [TOOL_ROUND_KEY]: '1' } : { '0': content }),
        close: () => controller.close(),
        loop: () => loop,
    }
}

describe('the tool line', () => {
    test('T34 (RR) the Utility screen: the line stands below the text while a tool is used and while the model is waited for', async () => {
        const reply = writtenReply()
        const root = open()
        send(root, 'go')
        const card = () => Array.from(root.querySelectorAll('[data-testid="utility-turn-text"]')).at(-1)!.parentElement!.textContent ?? ''
        reply.push('Answer.')
        await vi.waitFor(() => expect(utilityConversation.turns.at(-1)?.content).toBe('Answer.'))
        flushSync()
        expect(card()).not.toContain(assistantStatusLabel('working'))
        expect(card()).not.toContain(language.utility.waiting)

        const endCall = toolCallStartOf(reply.loop())
        flushSync()
        expect(card()).toContain(assistantStatusLabel('working'))
        expect(card().indexOf(assistantStatusLabel('working'))).toBeGreaterThan(card().indexOf('Answer.'))

        endCall()
        reply.push('Answer.', true)
        await vi.waitFor(() => { flushSync(); expect(card()).toContain(language.utility.waiting) })
        expect(card()).not.toContain(assistantStatusLabel('working'))

        reply.push('Answer. More.')
        await vi.waitFor(() => { flushSync(); expect(card()).toContain('More.') })
        expect(card()).not.toContain(language.utility.waiting)
        expect(card()).not.toContain(assistantStatusLabel('working'))

        reply.close()
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    })
})

describe('the tool line on the Utility screen', () => {
    const card = (root: HTMLElement) => Array.from(root.querySelectorAll('[data-testid="utility-turn-text"]')).at(-1)!.parentElement!.textContent ?? ''
    const tools = () => assistantStatusLabel('working')

    async function streaming() {
        const reply = writtenReply()
        const root = open()
        send(root, 'go')
        reply.push('Answer.')
        await vi.waitFor(() => expect(utilityConversation.turns.at(-1)?.content).toBe('Answer.'))
        flushSync()
        return { reply, root }
    }

    async function finish(reply: ReturnType<typeof writtenReply>): Promise<void> {
        reply.close()
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
        flushSync()
    }

    test('T40 an approval removes the line, and it is back after the answer', async () => {
        const { reply, root } = await streaming()
        const endCall = toolCallStartOf(reply.loop())
        flushSync()
        expect(card(root)).toContain(tools())

        const answered = reply.loop()!.onUserWait!()
        flushSync()
        expect(card(root)).not.toContain(tools())
        expect(card(root)).not.toContain(language.utility.waiting)

        answered()
        flushSync()
        expect(card(root)).toContain(tools())
        endCall()
        await finish(reply)
    })

    test('T40 the token question inside a reply removes the line, and it is back after the answer', async () => {
        let answer!: (value: boolean) => void
        h.confirm.mockImplementation(() => new Promise<boolean>((resolve) => { answer = resolve }))
        const { reply, root } = await streaming()
        const endCall = toolCallStartOf(reply.loop())
        flushSync()
        utilityConversation.cap = { tokens: 1 }
        const arg = h.request.mock.calls[0][0] as { usageProgress: (soFar: Record<string, number>) => void }
        arg.usageProgress({ input: 5, output: 0, cacheRead: 0, cacheWrite: 0 })

        const asked = reply.loop()!.budget!()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1))
        flushSync()
        expect(card(root)).not.toContain(tools())

        answer(true)
        expect(await asked).toBe('go')
        flushSync()
        expect(card(root)).toContain(tools())
        h.confirm.mockImplementation(async () => true)
        endCall()
        await finish(reply)
    })

    test('T41 guard: an unstreamed reply with a tool call shows the waiting line from start to end', async () => {
        let loop: ToolLoopState | undefined
        const held = heldRequest((arg) => { loop = arg.toolLoop })
        const root = open()
        send(root, 'go')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalled())
        flushSync()
        expect(card(root)).toContain(language.utility.waiting)

        const endCall = toolCallStartOf(loop)
        flushSync()
        expect(card(root)).toContain(language.utility.waiting)
        expect(card(root)).not.toContain(tools())
        endCall()
        flushSync()
        expect(card(root)).toContain(language.utility.waiting)

        held.release({ type: 'success', result: 'all fixed' })
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
        flushSync()
        expect(card(root)).not.toContain(language.utility.waiting)
    })

    test('T42 guard: the line is in no text that is kept, copied or announced', async () => {
        h.copied.length = 0
        const { reply, root } = await streaming()
        const spoken = live(root)
        const endCall = toolCallStartOf(reply.loop())
        flushSync()

        const line = byId(root, 'reply-line')
        expect(line.textContent).toBe(tools())
        expect(line.getAttribute('role')).toBeNull()
        expect(line.getAttribute('aria-live')).toBeNull()
        expect(line.closest('[aria-live]')).toBeNull()
        expect(live(root)).toBe(spoken)
        expect(utilityConversation.turns.at(-1)?.content).toBe('Answer.')
        Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === language.utility.copyMarkdown)!.click()
        expect(h.copied).toHaveLength(1)
        expect(h.copied[0]).toContain('Answer.')
        expect(h.copied[0]).not.toContain(tools())

        endCall()
        reply.push('Answer.', true)
        await vi.waitFor(() => { flushSync(); expect(card(root)).toContain(language.utility.waiting) })
        expect(live(root)).toBe(spoken)

        await finish(reply)
        expect(getSavedConversation(utilityConversation.conversationId)!.turns.at(-1)!.content).toBe('Answer.')
    })
})
