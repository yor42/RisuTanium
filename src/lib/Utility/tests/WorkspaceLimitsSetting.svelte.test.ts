// @vitest-environment jsdom

/**
 * The workspace limits settings, inside the manager that holds them: the one warning past 100 MiB, what a cancel leaves,
 * the usage lines, refused values and the notice of a change that could not be stored. The limits and the store contract
 * are real over an in-memory byte store.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore } from '../../../ts/process/files/tests/memoryByteStore'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    failWrite: false,
    confirm: vi.fn(async (_message: string) => true),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStore: async (): Promise<ByteStore> => {
        const store = h.store!
        return {
            ...store,
            read: async (key) => await store.read(key),
            write: async (key, bytes, mode) => {
                if (h.failWrite) {
                    throw new Error('write failed')
                }
                return await store.write(key, bytes, mode)
            },
        }
    },
}))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm, alertSelect: async () => '0' }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: async () => true }))
vi.mock('src/ts/util', () => ({ selectMultipleFileObjects: async () => null, selectSingleFileObject: async () => null }))
vi.mock('src/ts/process/mcp/toolGrants', () => ({ removeWorkspaceToolGrants: vi.fn() }))

import { language } from 'src/lang'
import { resetWorkspaceLimitsForTests, WORKSPACE_LIMITS_KEY } from 'src/ts/process/utility/workspace/workspaceLimits'
import { DBState } from 'src/ts/stores.svelte'
import WorkspaceManager from '../WorkspaceManager.svelte'

const text = language.utility.workspaces
const limits = text.limits

const mounted: Array<{ instance: object, target: HTMLElement }> = []

async function open(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(WorkspaceManager, { target, props: {} }), target })
    flushSync()
    await vi.waitFor(() => {
        flushSync()
        expect(target.querySelector('[data-testid="workspace-limit-input-totalMiB"]')).not.toBeNull()
    })
    return target
}

async function close(): Promise<void> {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
}

const input = (root: HTMLElement, key: string) => root.querySelector<HTMLInputElement>(`[data-testid="workspace-limit-input-${key}"]`)!
const problem = (root: HTMLElement, key: string) => root.querySelector(`[data-testid="workspace-limit-problem-${key}"]`)?.textContent
const total = (root: HTMLElement) => root.querySelector('[data-testid="workspace-total"]')!.textContent

async function stored(): Promise<Record<string, unknown> | null> {
    const { bytes } = await h.store!.read(WORKSPACE_LIMITS_KEY)
    return bytes === null ? null : JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>
}

/** Types `value` and waits until the field shows `shown`, which happens only after the change is done with. */
async function enter(root: HTMLElement, key: string, value: string, shown: string = value): Promise<void> {
    const field = input(root, key)
    field.value = value
    field.dispatchEvent(new Event('change', { bubbles: true }))
    // The handler reads the limits, asks, stores and reads again: let those run before looking.
    await new Promise((resolve) => setTimeout(resolve, 20))
    await vi.waitFor(() => {
        flushSync()
        expect(field.value).toBe(shown)
    })
}

beforeEach(() => {
    resetWorkspaceLimitsForTests()
    h.store = createMemoryByteStore()
    h.failWrite = false
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    DBState.db = { utilityWorkspaces: [{ id: 'w1', name: 'Notes', createdAt: 1, files: [] }] } as unknown as Database
})

afterEach(close)

describe('the warning past 100 MiB', () => {
    test('raising from 100 to 200 asks once, and later raises and lowering do not', async () => {
        const root = await open()
        await enter(root, 'totalMiB', '200')
        expect(h.confirm.mock.calls).toEqual([[limits.warning(200)]])
        await vi.waitFor(() => expect(total(root)).toBe(text.totalUsage('0 B', '200.0 MiB')))
        await enter(root, 'totalMiB', '500')
        await enter(root, 'totalMiB', '50')
        await enter(root, 'totalMiB', '100')
        await enter(root, 'fileMiB', '16')
        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(await stored()).toMatchObject({ totalMiB: 100, fileMiB: 16 })
    })

    test('cancel stores nothing and the field returns to the old value', async () => {
        h.confirm.mockResolvedValue(false)
        const root = await open()
        await enter(root, 'totalMiB', '200', '100')
        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(await stored()).toBeNull()
        expect(total(root)).toBe(text.totalUsage('0 B', '100.0 MiB'))
    })
})

describe('the fields', () => {
    test('a change updates the usage lines at once', async () => {
        const root = await open()
        await enter(root, 'workspaceMiB', '40')
        await enter(root, 'workspaceFiles', '700')
        await vi.waitFor(() => {
            flushSync()
            expect(root.querySelector('[data-testid="workspace-row"]')!.textContent).toContain(text.usage(0, 700, '0 B', '40.0 MiB'))
        })
    })

    test('a value outside the range is refused and the old one shown', async () => {
        const root = await open()
        await enter(root, 'fileMiB', '17', '1')
        expect(problem(root, 'fileMiB')).toBe(limits.outOfRange(1, 16))
        expect(await stored()).toBeNull()
        await enter(root, 'fileMiB', '2')
        expect(problem(root, 'fileMiB')).toBeUndefined()
    })

    test('they are shown with no workspaces too', async () => {
        DBState.db = {} as unknown as Database
        const root = await open()
        expect(root.textContent).toContain(limits.help)
    })

    test('a change that cannot be stored says so, also after the manager is closed and reopened', async () => {
        h.failWrite = true
        const root = await open()
        await enter(root, 'fileMiB', '4')
        expect(problem(root, 'fileMiB')).toBe(limits.notSaved)
        await close()
        const again = await open()
        expect(input(again, 'fileMiB').value).toBe('4')
        expect(problem(again, 'fileMiB')).toBe(limits.notSaved)
    })
})
