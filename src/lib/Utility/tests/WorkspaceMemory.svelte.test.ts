// @vitest-environment jsdom

/**
 * The Memory section of a workspace (hybrid memory S1): two switches over the real writer and the real reader. The chats-out
 * switch asks one confirm naming file text; cancelling writes nothing; turning it off and both personal-in directions ask
 * nothing. A `memory` value this build cannot read locks both switches. MOCKED: `DBState` (a `$state` object) and the dialogs
 * (`alertConfirm` is a spy whose answer each test sets).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, UtilityWorkspace } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true) }))

import { language } from 'src/lang'
import { alertConfirm } from 'src/ts/alert'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import WorkspaceMemory from '../WorkspaceMemory.svelte'

const t = language.utility.workspaces

const mounted: Array<{ instance: object, target: HTMLElement }> = []

async function settle(): Promise<void> {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve()
        flushSync()
    }
}

function install(config: unknown): void {
    const workspace = { id: 'w1', name: 'Notes', createdAt: 1, files: [], ...(config === undefined ? {} : { config }) } as unknown as UtilityWorkspace
    DBState.db = { utilityWorkspaces: [workspace] } as unknown as Database
}

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(WorkspaceMemory, { target, props: { workspaceId: 'w1' } }), target })
    flushSync()
    return target
}

const box = (root: ParentNode, label: string): HTMLInputElement => {
    const found = [...root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((input) => input.getAttribute('aria-label') === label)
    if (found === undefined) {
        throw new Error(`no checkbox ${label}`)
    }
    return found
}

const configOf = (): unknown => ($state.snapshot(DBState.db.utilityWorkspaces?.[0]) as { config?: unknown }).config

async function flip(input: HTMLInputElement): Promise<void> {
    input.click()
    await settle()
}

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    vi.mocked(alertConfirm).mockReset()
    vi.mocked(alertConfirm).mockResolvedValue(true)
})

afterEach(() => {
    for (const entry of mounted.splice(0)) {
        unmount(entry.instance)
        entry.target.remove()
    }
    resetPageStorageModeForTests()
})

describe('T13 the switches', () => {
    test('both start off with no config; personal-in on writes the key and asks nothing; off removes it again', async () => {
        install(undefined)
        const root = open()
        expect(box(root, t.memoryPersonalIn).checked).toBe(false)
        expect(box(root, t.memoryChatsOut).checked).toBe(false)

        await flip(box(root, t.memoryPersonalIn))
        expect(configOf()).toEqual({ v: 1, memory: { v: 1, personalIn: true } })
        expect(box(root, t.memoryPersonalIn).checked).toBe(true)
        await flip(box(root, t.memoryPersonalIn))

        expect(configOf()).toEqual({ v: 1 })
        expect(alertConfirm).not.toHaveBeenCalled()
    })

    test('the stored switches show as checked', () => {
        install({ v: 1, memory: { v: 1, personalIn: true, chatsOut: true } })
        const root = open()

        expect(box(root, t.memoryPersonalIn).checked).toBe(true)
        expect(box(root, t.memoryChatsOut).checked).toBe(true)
    })

    test('a memory value this build cannot read locks both switches, shows the newer line and is never written', async () => {
        install({ v: 1, memory: { v: 2, chatsOut: true } })
        const root = open()

        expect(box(root, t.memoryPersonalIn).disabled).toBe(true)
        expect(box(root, t.memoryChatsOut).disabled).toBe(true)
        expect(root.querySelector('[data-testid="workspace-memory-newer"]')?.textContent).toBe(t.memoryNewer)
        await flip(box(root, t.memoryChatsOut))
        expect(configOf()).toEqual({ v: 1, memory: { v: 2, chatsOut: true } })
    })

    test('a refused write shows the refusal and puts the switch back', async () => {
        install({ v: 1 })
        setPageStorageMode({ kind: 'read-only' } as never)
        const root = open()

        await flip(box(root, t.memoryPersonalIn))

        expect(configOf()).toEqual({ v: 1 })
        expect(box(root, t.memoryPersonalIn).checked).toBe(false)
        expect(root.querySelector('[data-testid="workspace-memory-notice"]')).not.toBeNull()
    })
})

describe('T14 the chats-out confirm', () => {
    test('turning it on asks one confirm that names file text, then writes', async () => {
        install({ v: 1 })
        const root = open()

        await flip(box(root, t.memoryChatsOut))

        expect(alertConfirm).toHaveBeenCalledTimes(1)
        const asked = vi.mocked(alertConfirm).mock.calls[0][0]
        expect(asked).toBe(t.memoryChatsOutConfirm)
        expect(asked).toMatch(/files/)
        expect(asked).toMatch(/personal chats/)
        expect(configOf()).toEqual({ v: 1, memory: { v: 1, chatsOut: true } })
    })

    test('cancelling writes nothing and leaves the switch off', async () => {
        install({ v: 1 })
        vi.mocked(alertConfirm).mockResolvedValue(false)
        const root = open()

        await flip(box(root, t.memoryChatsOut))

        expect(alertConfirm).toHaveBeenCalledTimes(1)
        expect(configOf()).toEqual({ v: 1 })
        expect(box(root, t.memoryChatsOut).checked).toBe(false)
    })

    test('turning it off asks nothing and removes the field', async () => {
        install({ v: 1, memory: { v: 1, chatsOut: true } })
        const root = open()

        await flip(box(root, t.memoryChatsOut))

        expect(alertConfirm).not.toHaveBeenCalled()
        expect(configOf()).toEqual({ v: 1 })
    })
})
