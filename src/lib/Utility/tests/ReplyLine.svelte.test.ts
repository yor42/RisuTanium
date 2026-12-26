// @vitest-environment jsdom

/**
 * The line below a streaming reply. NEW: the component has no base. REAL: the component and `replyLineOf`. Which row of
 * the table applies is covered in `runActivity.test.ts`; this checks what each result draws.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { assistantStatusLabel } from 'src/ts/manager/assistantImageText'
import type { RunActivity } from 'src/ts/process/utility/runActivity'
import ReplyLine from '../ReplyLine.svelte'

// The label's module reaches the app's stores, whose effects need a whole page.
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 }, selectedCharID: writable(-1), alertStore: writable({ type: 'none', msg: '' }) }))

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function show(turn: { state?: string, content: string }, activity: RunActivity | null): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(ReplyLine, { target, props: { turn, activity } }), target })
    flushSync()
    return target
}

const activity = (over: Partial<RunActivity>): RunActivity => ({ owner: 'a', waiting: 0, tools: 0, ...over })
const line = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="reply-line"]')

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
})

describe('ReplyLine', () => {
    test('a call that is open reads as using tools, in a plain span without a role', () => {
        const root = show({ state: 'streaming', content: 'text' }, activity({ tools: 1 }))

        expect(line(root)?.textContent).toBe(assistantStatusLabel('working'))
        expect(line(root)?.tagName).toBe('SPAN')
        expect(line(root)?.getAttribute('role')).toBeNull()
        expect(line(root)?.getAttribute('aria-live')).toBeNull()
        expect(line(root)?.getAttribute('data-part')).toBeNull()
    })

    test('T41 a reply without text reads as waiting, also while a tool runs', () => {
        const root = show({ state: 'streaming', content: '' }, activity({ tools: 1 }))

        expect(line(root)?.textContent).toBe(language.utility.waiting)
    })

    test('the round mark reads as waiting', () => {
        const root = show({ state: 'streaming', content: 'text' }, activity({ round: true }))

        expect(line(root)?.textContent).toBe(language.utility.waiting)
    })

    test.each<[string, { state?: string, content: string }, RunActivity | null]>([
        ['text is arriving', { state: 'streaming', content: 'text' }, activity({})],
        ['the reply is done', { state: 'done', content: 'text' }, activity({ tools: 1 })],
        ['a question waits', { state: 'streaming', content: 'text' }, activity({ waiting: 1, tools: 1 })],
    ])('nothing is drawn when %s', (_name, turn, at) => {
        expect(line(show(turn, at))).toBeNull()
    })
})
