// @vitest-environment jsdom

/** T30a: the lines of the stored steps of a paused run, with why no reply followed. REAL: the component and the store reader. */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: state, selIdState: { selId: -1 } }))

import { language } from 'src/lang'
import PausedCallStep from 'src/lib/Utility/PausedCallStep.svelte'
import { newConversationRecord, resetConversationWriter } from '../../conversations/conversationStore'
import type { Step } from '../../conversations/conversationModel'
import { PAUSE_ATTEMPT, schedRecordKey } from '../scheduleRecordKey'

const AT = 1_766_390_400_000
const SLOT = '2026-12-22T08:00'
const TURN = `${schedRecordKey('r1', SLOT, AT, PAUSE_ATTEMPT)}/a`

let mounted: { instance: object, target: HTMLElement } | null = null

function show(steps: Step[]): HTMLElement {
    resetConversationWriter()
    state.db = {
        utilityConversations: [{
            id: 'c1', record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: 'c1', at: 1 }), mode: 'utility' },
            turns: [
                { id: 'u', role: 'user', content: 'ping', at: AT, sched: { id: 'r1', slot: SLOT } },
                { id: TURN, role: 'assistant', content: '', at: AT + 1, state: 'done', steps },
            ],
        }],
    }
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted = { instance: mount(PausedCallStep, { target, props: { conversationId: 'c1', turnId: TURN } }), target }
    flushSync()
    return target
}

afterEach(async () => {
    if (mounted !== null) {
        await unmount(mounted.instance as never)
        mounted.target.remove()
        mounted = null
    }
})

const step = (path: string, extra: Record<string, unknown> = {}): Step => ({ name: 'folder_write', summary: path, outcome: 'ran', ...extra })
const then = (root: HTMLElement) => [...root.querySelectorAll('[data-testid="paused-call-then"]')].map((each) => each.textContent)

describe('the steps of a run that went on', () => {
    test('shows every step in order and why no reply followed on the last', () => {
        const root = show([step('one.txt'), step('two.txt', { outcome: 'denied', reason: 'user' }), step('three.txt', { noReply: 'rounds' })])

        expect([...root.querySelectorAll('[data-testid="paused-call-file"]')].map((each) => each.textContent)).toEqual(['one.txt', 'two.txt', 'three.txt'])
        expect(then(root)).toEqual([language.scheduledRuns.pauseThenRounds])
    })

    test.each<[string, () => string]>([
        ['rounds', () => language.scheduledRuns.pauseThenRounds],
        ['tool-errors', () => language.scheduledRuns.pauseThenToolErrors],
        ['cap-tokens', () => language.scheduledRuns.pauseThenDayLimit],
        ['timeout', () => language.scheduledRuns.pauseThenTimeout],
        ['stopped', () => language.scheduledRuns.pauseThenStopped],
        ['interrupted', () => language.scheduledRuns.pauseThenInterrupted],
        ['provider-error', () => language.scheduledRuns.pauseThenEnded],
        ['request-failed', () => language.scheduledRuns.pauseThenEnded],
        ['empty-reply', () => language.scheduledRuns.pauseThenEnded],
        ['conversation-cap', () => language.scheduledRuns.pauseThenEnded],
        ['conversation-full', () => language.scheduledRuns.pauseThenEnded],
        ['not-delivered', () => language.scheduledRuns.pauseThenEnded],
        ['a-newer-reason', () => language.scheduledRuns.pauseThenEnded],
    ])('%s has its line', (noReply, text) => {
        expect(then(show([step('one.txt', { noReply })]))).toEqual([text()])
    })

    test('a step without a reason has no such line', () => {
        expect(then(show([step('one.txt'), step('two.txt', { noReply: 5 })]))).toEqual([])
    })
})
