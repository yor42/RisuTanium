// @vitest-environment jsdom

/**
 * The tool approval dialog: every string from a tool call renders as text in its own place, never as markup; the three
 * answers write `once`, `always` and `deny`; Back writes deny through the real alert pipeline; a press inside the
 * 400 ms guard is discarded. The long parts show 400 code points until expanded, and the buttons stay outside the
 * scrolling body. Layout rules (50vh, 44 px) are class names jsdom cannot measure, so they are asserted as classes.
 */
import { get, writable } from 'svelte/store'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import type { alertData, ToolApprovalView } from 'src/ts/alert'

vi.mock(import('src/ts/stores.svelte'), () => ({
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({})),
}) as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

import { alertToolApproval } from 'src/ts/alert'
import { ANSWER_GUARD_MS, resetAlertPromptsForTests } from 'src/ts/alertPrompts'
import { dispatchBack, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { alertStore } from 'src/ts/stores.svelte'
import ToolApprovalPrompt from '../ToolApprovalPrompt.svelte'

const RLO = String.fromCharCode(0x202e)
const HOSTILE = '<img src=x onerror="window.__toolXss = true"><script>window.__toolXss = true</script>'

const VIEW: ToolApprovalView = {
    server: 'internal:workspace',
    action: [{ text: 'delete workspace file (' }, { text: 'a.txt', path: true }, { text: '), which cannot be undone' }],
    summary: 'delete_file({"path":"a.txt"})',
    instructionTarget: false,
    offerAlways: true,
    replacement: null,
}

const mountedTargets: HTMLElement[] = []
const mountedInstances: unknown[] = []

function mountPrompt(view: ToolApprovalView, onanswer: (message: 'once' | 'always' | 'server' | 'run' | 'deny') => void = () => { }): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mountedTargets.push(target)
    mountedInstances.push(mount(ToolApprovalPrompt, { target, props: { view, messageId: 'tool-message', onanswer } }))
    flushSync()
    return target
}

function button(target: HTMLElement, label: string): HTMLButtonElement | undefined {
    return [...target.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === label)
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
    resetBackHandlersForTests()
    resetAlertPromptsForTests()
    alertStore.set({ type: 'none', msg: '' })
})

afterEach(async () => {
    for (const instance of mountedInstances.splice(0)) {
        await unmount(instance as never).catch(() => { })
    }
    mountedTargets.splice(0).forEach(target => target.remove())
    document.body.replaceChildren()
    delete (window as unknown as Record<string, unknown>).__toolXss
    resetBackHandlersForTests()
    resetAlertPromptsForTests()
    alertStore.set({ type: 'none', msg: '' })
    vi.useRealTimers()
})

describe('ToolApprovalPrompt.svelte', () => {
    test('"always" names the workspace, and in a run without one it names the chats without a workspace', () => {
        expect(button(mountPrompt(VIEW), language.toolApprovalAllowAlways)).toBeDefined()
        const loose = mountPrompt({ ...VIEW, noWorkspace: true })
        expect(button(loose, language.toolApprovalAllowAlwaysNoWorkspace)).toBeDefined()
        expect(button(loose, language.toolApprovalAllowAlways)).toBeUndefined()
    })

    test('a hostile path, summary and replacement render as text, never as elements', () => {
        const target = mountPrompt({
            ...VIEW,
            server: HOSTILE,
            action: [{ text: 'write workspace file (' }, { text: HOSTILE, path: true }, { text: ')' }],
            summary: `write_file({"path":${JSON.stringify(HOSTILE)}})`,
            replacement: HOSTILE,
        })

        expect(target.querySelector('img')).toBeNull()
        expect(target.querySelector('script')).toBeNull()
        expect((window as unknown as Record<string, unknown>).__toolXss).toBeUndefined()
        expect(target.querySelector('[data-tool-approval-action] bdi')?.textContent).toBe(HOSTILE)
        expect(target.querySelector('[data-tool-approval-replacement]')?.textContent).toBe(HOSTILE)
        expect(target.querySelector('[data-tool-approval-server]')?.textContent).toBe(HOSTILE)
    })

    test('T8 RR: the run lines show above the server line, one block per line, as text', () => {
        const target = mountPrompt({ ...VIEW, run: ['Hybrid conversation "T"', '<b>x</b>', 'Workspace: W'] })
        const block = target.querySelector('[data-tool-approval-run]')!

        expect(block.children).toHaveLength(3)
        expect([...block.children].map(el => el.textContent)).toEqual(['Hybrid conversation "T"', '<b>x</b>', 'Workspace: W'])
        expect(block.querySelector('b')).toBeNull()
        expect(block.compareDocumentPosition(target.querySelector('[data-tool-approval-server]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(button(target, language.toolApprovalAllowOnce)).toBeDefined()
        expect(button(target, language.toolApprovalDeny)).toBeDefined()
    })

    test('T8 RR: a hostile run line stays one line in the card even when the caller skipped normalising', () => {
        const target = mountPrompt({ ...VIEW, run: [`a\nWorkspace: X${RLO}`, 'b'] })
        const block = target.querySelector('[data-tool-approval-run]')!

        expect(block.children).toHaveLength(2)
        expect(block.textContent).not.toMatch(new RegExp(`[\\n${RLO}]`))
    })

    test('T8 CG: no run lines, no block', () => {
        const target = mountPrompt(VIEW)
        expect(target.querySelector('[data-tool-approval-run]')).toBeNull()
    })

    test('each path of the action line sits in its own isolated run', () => {
        const target = mountPrompt({ ...VIEW, action: [{ text: 'move (' }, { text: 'a‮b', path: true }, { text: ') to (' }, { text: 'c.txt', path: true }, { text: ')' }] })
        expect([...target.querySelectorAll('[data-tool-approval-action] bdi')].map(el => el.textContent)).toEqual(['a‮b', 'c.txt'])
        expect(target.querySelector('[data-tool-approval-action]')?.textContent).toBe('move (a‮b) to (c.txt)')
    })

    test('the three buttons answer once, always and deny', () => {
        const answers: string[] = []
        const target = mountPrompt(VIEW, (message) => answers.push(message))

        button(target, language.toolApprovalAllowOnce)!.click()
        button(target, language.toolApprovalAllowAlways)!.click()
        button(target, language.toolApprovalDeny)!.click()

        expect(answers).toEqual(['once', 'always', 'deny'])
    })

    test('no always button when it is not offered', () => {
        const target = mountPrompt({ ...VIEW, offerAlways: false })
        expect(button(target, language.toolApprovalAllowAlways)).toBeUndefined()
        expect(button(target, language.toolApprovalAllowOnce)).toBeDefined()
        expect(button(target, language.toolApprovalDeny)).toBeDefined()
    })

    test('the server button appears only when offered and answers server', () => {
        const answers: string[] = []
        const offered = mountPrompt({ ...VIEW, offerAlways: false, offerServer: true }, (message) => answers.push(message))
        button(offered, language.toolApprovalAllowServer)!.click()
        expect(answers).toEqual(['server'])
        expect(button(mountPrompt(VIEW), language.toolApprovalAllowServer)).toBeUndefined()
    })

    test('(TS-17) the actions render once, this reply, always, deny in that order, named for the class', () => {
        const writes = mountPrompt({ ...VIEW, offerRun: true, runClass: 'workspace-write' })
        expect([...writes.querySelectorAll('[data-tool-approval-actions] button')].map(b => b.textContent?.trim())).toEqual([
            language.toolApprovalAllowOnce, language.toolApprovalAllowRunWrites, language.toolApprovalAllowAlways, language.toolApprovalDeny,
        ])
        const deletes = mountPrompt({ ...VIEW, offerRun: true, runClass: 'workspace-delete' })
        expect(button(deletes, language.toolApprovalAllowRunDeletes)).toBeDefined()
        expect(language.toolApprovalAllowRunWrites).toBe('Allow file writes for this reply')
    })

    test('(T70) a server class offers "Allow this server for this reply" in place of the file wording, answers run, and keeps once, always, deny', () => {
        for (const runClass of ['network-mcp', 'stdio-call'] as const) {
            const answers: string[] = []
            const target = mountPrompt({ ...VIEW, action: [], offerRun: true, runClass }, (message) => answers.push(message))
            expect([...target.querySelectorAll('[data-tool-approval-actions] button')].map(b => b.textContent?.trim())).toEqual([
                language.toolApprovalAllowOnce, language.toolApprovalAllowRunServer, language.toolApprovalAllowAlways, language.toolApprovalDeny,
            ])
            expect(button(target, language.toolApprovalAllowRunWrites)).toBeUndefined()
            expect(button(target, language.toolApprovalAllowRunDeletes)).toBeUndefined()
            target.querySelector<HTMLButtonElement>('[data-tool-approval-allow-run]')!.click()
            expect(answers).toEqual(['run'])
        }
        expect(language.toolApprovalAllowRunServer).toBe('Allow this server for this reply')
    })

    test('(T70, G) write and delete classes keep their own wording beside the server class', () => {
        expect(button(mountPrompt({ ...VIEW, offerRun: true, runClass: 'workspace-write' }), language.toolApprovalAllowRunWrites)).toBeDefined()
        expect(button(mountPrompt({ ...VIEW, offerRun: true, runClass: 'workspace-delete' }), language.toolApprovalAllowRunDeletes)).toBeDefined()
    })

    test('(TS-17, M31) never more than three action buttons and Deny, whichever offers are combined', () => {
        for (const offerAlways of [false, true]) {
            for (const offerRun of [false, true]) {
                for (const offerServer of [false, true]) {
                    const target = mountPrompt({ ...VIEW, offerAlways, offerRun, offerServer, runClass: 'workspace-write' })
                    const labels = [...target.querySelectorAll('[data-tool-approval-actions] button')].map(b => b.textContent?.trim())
                    expect(labels.length).toBeLessThanOrEqual(4)
                    expect(labels.at(-1)).toBe(language.toolApprovalDeny)
                    expect(labels[0]).toBe(language.toolApprovalAllowOnce)
                    expect(target.querySelector('[data-tool-approval-allow-run]') !== null && target.querySelector('[data-tool-approval-allow-server]') !== null).toBe(false)
                }
            }
        }
    })

    test('(TS-17) an instruction view offers once and Deny only, and the this-reply button answers run', () => {
        const instruction = mountPrompt({ ...VIEW, instructionTarget: true, offerAlways: false })
        expect([...instruction.querySelectorAll('[data-tool-approval-actions] button')].map(b => b.textContent?.trim())).toEqual([
            language.toolApprovalAllowOnce, language.toolApprovalDeny,
        ])

        const answers: string[] = []
        const target = mountPrompt({ ...VIEW, offerRun: true, runClass: 'workspace-write' }, (message) => answers.push(message))
        target.querySelector<HTMLButtonElement>('[data-tool-approval-allow-run]')!.click()
        expect(answers).toEqual(['run'])
    })

    test('every button is at least 44 px tall and the body scrolls inside half the screen above them', () => {
        const target = mountPrompt(VIEW)
        for (const control of target.querySelectorAll<HTMLButtonElement>('[data-tool-approval-actions] button')) {
            expect(control.className).toContain('min-h-[44px]')
        }
        const body = target.querySelector('[data-tool-approval-body]')!
        expect(body.className).toContain('max-h-[50vh]')
        expect(body.className).toContain('overflow-y-auto')
        expect(body.querySelector('button.pattern-button')).toBeNull()
    })

    test('an instruction file target is labelled, any other is not', () => {
        const marked = mountPrompt({ ...VIEW, instructionTarget: true })
        expect(marked.querySelector('[data-tool-approval-instructions]')?.textContent).toBe(language.toolApprovalInstructionsWarning)
        const plain = mountPrompt(VIEW)
        expect(plain.querySelector('[data-tool-approval-instructions]')).toBeNull()
    })

    test('a long call shows 400 code points until expanded, then all of it, and collapses again', () => {
        const long = `${'😀'.repeat(500)}END`
        const target = mountPrompt({ ...VIEW, summary: long })
        const shown = () => target.querySelector('[data-tool-approval-summary]')!.textContent!

        expect(Array.from(shown())).toHaveLength(403)
        expect(shown().endsWith('...')).toBe(true)
        expect(shown()).not.toContain('END')

        button(target, language.toolApprovalShowMore)!.click()
        flushSync()
        expect(shown()).toBe(long)

        button(target, language.toolApprovalShowLess)!.click()
        flushSync()
        expect(Array.from(shown())).toHaveLength(403)
    })

    test('T11 the expand control sits above the scrolling body, outside it and outside the actions, and still toggles', () => {
        const target = mountPrompt({ ...VIEW, summary: '😀'.repeat(500) })
        const expand = target.querySelector<HTMLButtonElement>('[data-tool-approval-expand]')!
        const body = target.querySelector('[data-tool-approval-body]')!
        const actions = target.querySelector('[data-tool-approval-actions]')!
        expect(body.contains(expand)).toBe(false)
        expect(actions.contains(expand)).toBe(false)
        expect(expand.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(expand.getAttribute('aria-expanded')).toBe('false')
        expect(expand.textContent?.trim()).toBe(language.toolApprovalShowMore)
        expand.click()
        flushSync()
        expect(expand.getAttribute('aria-expanded')).toBe('true')
        expect(expand.textContent?.trim()).toBe(language.toolApprovalShowLess)
        expect(expand.className).toContain('min-h-[44px]')
    })
    test('a short call has no expand control', () => {
        const target = mountPrompt(VIEW)
        expect(target.querySelector('[data-tool-approval-expand]')).toBeNull()
    })

    test('an edit that empties text shows an empty replacement, labelled, and a non-empty one shows its text', () => {
        const empty = mountPrompt({ ...VIEW, replacement: '' })
        expect(empty.querySelector('[data-tool-approval-replacement-empty]')?.textContent).toBe(language.toolApprovalReplacementEmpty)
        expect(empty.querySelector('[data-tool-approval-replacement]')).toBeNull()

        const filled = mountPrompt({ ...VIEW, replacement: 'new words' })
        expect(filled.querySelector('[data-tool-approval-replacement]')?.textContent).toBe('new words')
        expect(filled.querySelector('[data-tool-approval-replacement-empty]')).toBeNull()
    })
})

describe('the prompt through the alert pipeline', () => {
    const shown = (): alertData => get(alertStore)

    test('Back answers deny, even inside the answer guard', async () => {
        const out = alertToolApproval(VIEW)
        let value: string | undefined
        void out.then((answer) => { value = answer })
        expect(shown().type).toBe('toolApproval')

        expect(dispatchBack()).toBe(true)
        await vi.advanceTimersByTimeAsync(0)

        expect(value).toBe('deny')
        expect(shown().type).toBe('none')
    })

    test('a press inside the 400 ms guard is discarded and one after it counts', async () => {
        const out = alertToolApproval(VIEW)
        let value: string | undefined
        void out.then((answer) => { value = answer })

        alertStore.set({ type: 'none', msg: 'once' })
        await vi.advanceTimersByTimeAsync(0)
        expect(value).toBeUndefined()
        expect(shown().type).toBe('toolApproval')

        await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
        alertStore.set({ type: 'none', msg: 'once' })
        await vi.advanceTimersByTimeAsync(0)
        expect(value).toBe('once')
    })

    test('an always answer to a prompt that did not offer it is deny', async () => {
        const out = alertToolApproval({ ...VIEW, offerAlways: false })
        let value: string | undefined
        void out.then((answer) => { value = answer })
        await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
        alertStore.set({ type: 'none', msg: 'always' })
        await vi.advanceTimersByTimeAsync(0)
        expect(value).toBe('deny')
    })

    test('a server answer is server only when the prompt offered it, otherwise deny', async () => {
        for (const [offerServer, expected] of [[true, 'server'], [false, 'deny']] as const) {
            const out = alertToolApproval({ ...VIEW, offerAlways: false, offerServer })
            let value: string | undefined
            void out.then((answer) => { value = answer })
            await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
            alertStore.set({ type: 'none', msg: 'server' })
            await vi.advanceTimersByTimeAsync(0)
            expect(value).toBe(expected)
        }
    })

    test('a run answer is run only when the prompt offered it, otherwise deny; a server answer never wins over run', async () => {
        for (const [view, answer, expected] of [
            [{ ...VIEW, offerRun: true, runClass: 'workspace-write' }, 'run', 'run'],
            [{ ...VIEW, offerAlways: false }, 'run', 'deny'],
            [{ ...VIEW, offerRun: true, offerServer: true }, 'server', 'deny'],
        ] as const) {
            const out = alertToolApproval(view)
            let value: string | undefined
            void out.then((result) => { value = result })
            await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
            alertStore.set({ type: 'none', msg: answer })
            await vi.advanceTimersByTimeAsync(0)
            expect(value).toBe(expected)
        }
    })

    test('a stop signal withdraws the prompt with deny', async () => {
        const controller = new AbortController()
        const out = alertToolApproval(VIEW, { signal: controller.signal })
        let value: string | undefined
        void out.then((answer) => { value = answer })
        controller.abort()
        await vi.advanceTimersByTimeAsync(0)
        expect(value).toBe('deny')
    })
})

describe('the Stop button of a tool approval (#2560)', () => {
    const shown = (): alertData => get(alertStore)

    test('R: a card made with a stop option shows Stop, and the stop answer runs onStop once and denies', async () => {
        const onStop = vi.fn()
        const out = alertToolApproval(VIEW, { stop: { label: 'Stop reply', onStop } })
        let value: string | undefined
        void out.then((answer) => { value = answer })
        expect((shown() as alertData).toolApproval?.stopLabel).toBe('Stop reply')

        const target = mountPrompt(shown().toolApproval as ToolApprovalView, (message) => alertStore.set({ type: 'none', msg: message }))
        expect(button(target, 'Stop reply')).toBeDefined()
        await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
        button(target, 'Stop reply')!.click()
        await vi.advanceTimersByTimeAsync(0)

        expect(value).toBe('deny')
        expect(onStop).toHaveBeenCalledTimes(1)
    })

    test('C: no stop option, no button; Back and Deny never run onStop; a failing onStop still denies', async () => {
        const plain = mountPrompt(VIEW)
        expect(plain.querySelector('[data-tool-approval-stop]')).toBeNull()

        const onStop = vi.fn()
        const backed = alertToolApproval(VIEW, { stop: { label: 'Stop reply', onStop } })
        let value: string | undefined
        void backed.then((answer) => { value = answer })
        dispatchBack()
        await vi.advanceTimersByTimeAsync(0)
        expect(value).toBe('deny')
        expect(onStop).not.toHaveBeenCalled()

        const failing = alertToolApproval(VIEW, { stop: { label: 'Stop reply', onStop: () => { throw new Error('hook') } } })
        let second: string | undefined
        void failing.then((answer) => { second = answer })
        await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
        alertStore.set({ type: 'none', msg: 'stop' })
        await vi.advanceTimersByTimeAsync(0)
        expect(second).toBe('deny')
    })

    test('C: a stop answer to a card with no stop option is a denial', async () => {
        const out = alertToolApproval(VIEW)
        let value: string | undefined
        void out.then((answer) => { value = answer })
        await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
        alertStore.set({ type: 'none', msg: 'stop' })
        await vi.advanceTimersByTimeAsync(0)
        expect(value).toBe('deny')
    })
})

describe('Stop never runs for a withdrawn or queued card, and answers only for its own card (#2560)', () => {
    const shown = (): alertData => get(alertStore)

    test('C: a card withdrawn by its run signal, shown or still queued, resolves deny and never runs onStop', async () => {
        const onStop = vi.fn()
        const shownController = new AbortController()
        const first = alertToolApproval(VIEW, { signal: shownController.signal, stop: { label: 'Stop reply', onStop } })
        const queuedController = new AbortController()
        const queued = alertToolApproval(VIEW, { signal: queuedController.signal, stop: { label: 'Stop reply', onStop } })
        const answers: string[] = []
        void first.then((a) => answers.push(`first:${a}`))
        void queued.then((a) => answers.push(`queued:${a}`))

        queuedController.abort()
        await vi.advanceTimersByTimeAsync(0)
        shownController.abort()
        await vi.advanceTimersByTimeAsync(0)

        expect(answers.sort()).toEqual(['first:deny', 'queued:deny'])
        expect(onStop).not.toHaveBeenCalled()
        expect(shown().type).toBe('none')
    })

    test('R: Stop on the shown card runs its own onStop once and leaves a queued second question waiting, not answered allow', async () => {
        const onStopFirst = vi.fn()
        const onStopSecond = vi.fn()
        const first = alertToolApproval(VIEW, { stop: { label: 'Stop reply', onStop: onStopFirst } })
        const second = alertToolApproval(VIEW, { stop: { label: 'Stop reply', onStop: onStopSecond } })
        const answers: string[] = []
        void first.then((a) => answers.push(`first:${a}`))
        void second.then((a) => answers.push(`second:${a}`))

        await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
        alertStore.set({ type: 'none', msg: 'stop' })
        await vi.advanceTimersByTimeAsync(0)

        expect(answers).toEqual(['first:deny'])
        expect(onStopFirst).toHaveBeenCalledTimes(1)
        expect(onStopSecond).not.toHaveBeenCalled()
        expect(shown().type).toBe('toolApproval')
    })

    test('C: a signal already aborted before the card is asked resolves deny without running onStop', async () => {
        const onStop = vi.fn()
        const controller = new AbortController()
        controller.abort()
        const out = await alertToolApproval(VIEW, { signal: controller.signal, stop: { label: 'Stop reply', onStop } })
        expect(out).toBe('deny')
        expect(onStop).not.toHaveBeenCalled()
    })
})
