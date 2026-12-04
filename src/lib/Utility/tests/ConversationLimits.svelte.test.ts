// @vitest-environment jsdom

/**
 * #1266 S2: the history limits panel. (G) = guard for a new rule: it fails when a scratch mutant removes the rule, but it is not a reproducer of an old defect.
 *
 * REAL: the panel and `conversationLimits.ts`. MOCKED: `DBState` (a `$state` object) and `requestSaveNow` (a spy).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    saveNow: vi.fn(),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    requestSaveNow: h.saveNow,
}) as unknown as typeof import('src/ts/globalApi.svelte'))

import { language } from 'src/lang'
import { LIMIT_DEFAULTS, LIMIT_KEYS, readUtilityLimits } from 'src/ts/process/utility/conversations/conversationLimits'
import { DBState } from 'src/ts/stores.svelte'
import ConversationLimits from '../ConversationLimits.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(ConversationLimits, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

function input(root: HTMLElement, key: string): HTMLInputElement {
    return root.querySelector<HTMLInputElement>(`[data-testid="limit-input-${key}"]`)!
}

function off(root: HTMLElement, key: string): HTMLInputElement {
    return root.querySelector<HTMLInputElement>(`[data-testid="limit-off-${key}"]`)!
}

function enter(root: HTMLElement, key: string, value: string) {
    const field = input(root, key)
    field.value = value
    field.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

const db = () => DBState.db as unknown as { utilityHistoryLimits?: Record<string, number>, utilityConversations?: unknown[] }

beforeEach(() => {
    h.saveNow.mockReset()
    DBState.db = { utilityConversations: [] } as never
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
})

describe('the limits panel (T26)', () => {
    test('(G) the five limits show their defaults in KiB (the count as it is) with Off unchecked', () => {
        const root = open()

        expect(LIMIT_KEYS).toHaveLength(5)
        for (const key of LIMIT_KEYS) {
            const unit = key === 'count' ? 1 : 1024
            expect(input(root, key).value).toBe(String(LIMIT_DEFAULTS[key] / unit))
            expect(off(root, key).checked).toBe(false)
        }
    })

    test('(G) a valid value is stored in bytes and a save is requested', () => {
        const root = open()

        enter(root, 'turnBytes', '512')
        expect(readUtilityLimits(DBState.db).turnBytes).toBe(512 * 1024)
        enter(root, 'count', '50')
        expect(readUtilityLimits(DBState.db).count).toBe(50)
        expect(h.saveNow).toHaveBeenCalledTimes(2)
        expect(root.querySelector('[data-testid="limit-refusal-count"]')).toBeNull()
    })

    test('(G) Off stores 0, disables the field, and turning it back on restores the default', () => {
        const root = open()

        off(root, 'count').checked = true
        off(root, 'count').dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(db().utilityHistoryLimits?.count).toBe(0)
        expect(input(root, 'count').disabled).toBe(true)

        off(root, 'count').checked = false
        off(root, 'count').dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(db().utilityHistoryLimits?.count).toBe(LIMIT_DEFAULTS.count)
        expect(input(root, 'count').disabled).toBe(false)
    })

    test('(G) an out-of-range value is refused, shown as refused, changes nothing and puts the old value back', () => {
        const root = open()

        enter(root, 'count', '0.5')
        expect(root.querySelector('[data-testid="limit-refusal-count"]')?.textContent).toBe(language.utility.limits.outOfRange(1, 100000))
        expect(input(root, 'count').value).toBe(String(LIMIT_DEFAULTS.count))
        expect(db().utilityHistoryLimits).toBeUndefined()

        enter(root, 'turnBytes', '1')
        expect(root.querySelector('[data-testid="limit-refusal-turnBytes"]')).not.toBeNull()
        enter(root, 'totalBytes', '10')
        expect(root.querySelector('[data-testid="limit-refusal-totalBytes"]')?.textContent).toBe(language.utility.limits.outOfRangeMin(1024))
        expect(db().utilityHistoryLimits).toBeUndefined()
        expect(h.saveNow).not.toHaveBeenCalled()

        enter(root, 'count', '10')
        expect(root.querySelector('[data-testid="limit-refusal-count"]')).toBeNull()
    })

    test('(G) T26: lowering a limit deletes and rewrites no saved conversation', () => {
        const list = [{ id: 'a', record: {}, turns: [] }, { id: 'b', record: {}, turns: [] }]
        db().utilityConversations = list
        const held = db().utilityConversations
        const root = open()

        enter(root, 'count', '1')

        expect(readUtilityLimits(DBState.db).count).toBe(1)
        expect(db().utilityConversations).toBe(held)
        expect(db().utilityConversations).toHaveLength(2)
    })
})
