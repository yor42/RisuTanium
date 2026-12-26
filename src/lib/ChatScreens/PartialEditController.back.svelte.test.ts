// @vitest-environment jsdom
/**
 * Back on the layers of a partial edit: the editor, the delete question, the "no match" notice and the match picker each
 * do what their Cancel does and the chat stays; the press after that leaves it. A sidebar that covers the chat closes
 * first. The real controller, matcher and Back registry run.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/stores.svelte', async () => {
    const { writable: store } = await import('svelte/store')
    return {
        DBState: { db: {} }, selectedCharID: store(0), DynamicGUI: store(false), sideBarStore: store(false),
        alertStore: store({ type: 'none', msg: '' }),
    }
})

import PartialEditController from './PartialEditController.svelte'
import { dispatchLayers, openLayerCount, registerBackHandler, resetBackHandlersForTests } from '../../ts/backHandlers'
import { registerChatLeaveBack } from '../../ts/chatLeaveBack'
import { DynamicGUI, selectedCharID, sideBarStore } from '../../ts/stores.svelte'
import { resetChatSurfaceForTests } from './chatSurface.svelte'
import { resetLocalDraftsForTest } from 'src/ts/localDrafts'

/** Stands in for the sidebar's own handler: registered before the layers, as the mounted backdrop's is. */
function registerSidebar(): void {
    registerBackHandler(() => {
        if (!get(sideBarStore)) return false
        sideBarStore.set(false)
        return true
    }, () => get(sideBarStore))
}

function coverChat(): void {
    DynamicGUI.set(true)
    sideBarStore.set(true)
    flushSync()
}

let bodyRoot: HTMLElement
let paragraph: HTMLElement
let controller: Record<string, unknown> | null = null

beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', class {
        constructor(private readonly callback: (entries: Array<{ isIntersecting: boolean }>) => void) {}
        observe() {
            this.callback([{ isIntersecting: true }])
        }
        disconnect() {}
    })
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
        callback(0)
        return 1
    })
    selectedCharID.set(0)
    DynamicGUI.set(false)
    sideBarStore.set(false)
    registerChatLeaveBack()
    registerSidebar()
})

afterEach(async () => {
    if (controller !== null) {
        await unmount(controller as never)
    }
    controller = null
    document.body.replaceChildren()
    resetBackHandlersForTests()
    resetChatSurfaceForTests()
    resetLocalDraftsForTest()
    vi.unstubAllGlobals()
})

/** Mounts the controller over one paragraph and opens the layer through the button that leads to it. */
function open(messageData: string, shownText: string, button: 'edit' | 'delete'): void {
    bodyRoot = document.createElement('div')
    paragraph = document.createElement('p')
    paragraph.textContent = shownText
    bodyRoot.append(paragraph)
    document.body.append(bodyRoot)
    ;(document as unknown as { elementFromPoint: () => Element }).elementFromPoint = () => paragraph
    const holder = document.createElement('div')
    document.body.append(holder)
    controller = mount(PartialEditController, {
        target: holder,
        props: { messageData, chatIndex: 0, bodyRoot, blockEditEnabled: true },
    }) as unknown as Record<string, unknown>
    flushSync()
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 5, clientY: 5, bubbles: true }))
    document.body.querySelector<HTMLButtonElement>(`.partial-edit-btn-${button}`)!.click()
}

const layer = (selector: string) => document.body.querySelector(selector)

const cases = [
    ['editor', 'Hello partial edit text', 'Hello partial edit text', 'edit', '.partial-edit-modal'],
    ['delete question', 'Hello partial edit text', 'Hello partial edit text', 'delete', '.partial-delete-modal'],
    ['"no match" notice', 'Something else entirely', 'zzzz qqqq', 'edit', '.partial-match-failed-modal'],
    ['match picker', 'same words here\n\nsame words here', 'same words here', 'edit', '.partial-match-selection-modal'],
    ['match picker for a delete', 'same words here\n\nsame words here', 'same words here', 'delete', '.partial-match-selection-modal'],
] as const

async function shown(selector: string): Promise<void> {
    await vi.waitFor(() => {
        flushSync()
        expect(layer(selector)).not.toBeNull()
    })
}

function back(): boolean {
    const taken = dispatchLayers()
    flushSync()
    return taken
}

describe('partial edit layers and Back', () => {
    test.each(cases)('closes the %s and keeps the chat, and the next press leaves it', async (_name, data, text, button, selector) => {
        open(data, text, button)
        await shown(selector)
        expect(back()).toBe(true)
        expect(layer(selector)).toBeNull()
        expect(get(selectedCharID)).toBe(0)
        expect(back()).toBe(true)
        expect(get(selectedCharID)).toBe(-1)
    })

    test.each(cases)('closes a sidebar that covers the chat before the %s under it', async (_name, data, text, button, selector) => {
        open(data, text, button)
        await shown(selector)
        coverChat()
        back()
        expect(get(sideBarStore)).toBe(false)
        expect(layer(selector)).not.toBeNull()
        back()
        expect(layer(selector)).toBeNull()
    })

    test('a closed layer leaves no registration', async () => {
        open('Hello partial edit text', 'Hello partial edit text', 'edit')
        await shown('.partial-edit-modal')
        expect(openLayerCount()).toBe(2)
        back()
        expect(openLayerCount()).toBe(1)
    })
})
