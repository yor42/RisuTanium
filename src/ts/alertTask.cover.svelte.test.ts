// @vitest-environment happy-dom

/**
 * The page cover without a task card (#410 S7, T1-COVER): the real `AlertInertScope` over a real `alertStore` stand-in,
 * with the real task slot. A held cover makes the page inert whatever the card does. Guard.
 */
import { createRawSnippet, flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/stores.svelte', () => ({ alertStore: writable({ type: 'none', msg: '' }) }))

import { alertTask, holdPageCover, resetTaskHostForTests, taskShown } from 'src/ts/alertTask.svelte'
import AlertInertScope from 'src/lib/UI/GUI/AlertInertScope.svelte'

const children = createRawSnippet(() => ({ render: () => '<button>page</button>' }))

let mounted: ReturnType<typeof mount> | null = null

beforeEach(() => {
    mounted = mount(AlertInertScope, { target: document.body, props: { children } })
})

afterEach(() => {
    if (mounted !== null) {
        unmount(mounted)
        mounted = null
    }
    resetTaskHostForTests()
    document.body.innerHTML = ''
})

const inert = (): boolean => {
    flushSync()
    return (document.querySelector('button') as HTMLButtonElement).parentElement?.hasAttribute('inert') === true
}

const card = () => alertTask({ title: 'Syncing', steps: [{ label: 'Saving' }] })

describe('T1-COVER: the page is inert while a cover is held (guard; mutant M17)', () => {
    test('taken and released, without a task', () => {
        expect(inert()).toBe(false)
        const release = holdPageCover()
        expect(inert()).toBe(true)
        expect(taskShown()).toBe(true)
        release()
        expect(inert()).toBe(false)
        expect(taskShown()).toBe(false)
    })

    test('counted, and each release works once', () => {
        const first = holdPageCover()
        const second = holdPageCover()
        first()
        first()
        expect(inert()).toBe(true)
        second()
        expect(inert()).toBe(false)
    })

    test('another task in the slot does not lift it, nor does closing that task', () => {
        const release = holdPageCover()
        const task = card()
        expect(inert()).toBe(true)
        task.close()
        expect(inert()).toBe(true)
        release()
        expect(inert()).toBe(false)
    })

    test('without a holder a task card decides as before', () => {
        const task = card()
        expect(inert()).toBe(true)
        task.close()
        expect(inert()).toBe(false)
    })

    test('the test reset drops every cover', () => {
        holdPageCover()
        resetTaskHostForTests()
        expect(inert()).toBe(false)
    })
})
