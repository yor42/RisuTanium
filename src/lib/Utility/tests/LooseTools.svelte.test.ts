// @vitest-environment jsdom

/**
 * The choice of skills and servers for chats without a workspace, as the picker opens it (#3057 L16).
 *
 * REAL: the picker, the panel, the list, the record readers. MOCKED: `DBState` (a `$state` object), the byte store (in memory), the
 * model request, the bundled skills, the desktop probe.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as MemoryByteStore | null, askAgain: vi.fn() }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/process/mcp/stdioApproval', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/mcp/stdioApproval')>()),
    resetWorkspaceStdioDecline: h.askAgain,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: vi.fn() }))
vi.mock('src/ts/skills/registry', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/skills/registry')>()),
    bundledFor: () => [{ name: 'notes', description: 'Takes notes', body: 'x', audience: ['workspace'], hash: 'c'.repeat(64) }],
}))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))

import { language } from 'src/lang'
import { newUtilityConversation, setUtilityWorkspace } from 'src/ts/process/utility/utilityConversation.svelte'
import { LOOSE_SCOPE } from 'src/ts/process/utility/library/looseRun'
import { LOOSE_TOOLS_KEY, looseConfig, looseToolsState, resetLooseToolsForTests } from 'src/ts/process/utility/library/looseTools.svelte'
import { runSkillCandidates } from 'src/ts/process/utility/library/runSkills'
import { setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import WorkspacePicker from '../WorkspacePicker.svelte'

const text = language.utility.looseTools
const mounted: Array<{ instance: object, target: HTMLElement }> = []
const server = (url: string) => ({ v: 1, id: 'srv', name: 'Docs', kind: 'http', http: { url }, rev: '0'.repeat(32), createdAt: 1, updatedAt: 1 })

async function open(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(WorkspacePicker, { target, props: {} }), target })
    flushSync()
    // The picker reads the list itself. A second read here would overlap it, and two overlapping imports of a mocked module can give one of them the original.
    await vi.waitFor(() => { flushSync(); expect(looseToolsState()).not.toBe('loading') })
    flushSync()
    return target
}

const openButton = (root: HTMLElement) => Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === text.open)
/** Clicks a box and waits until the stored list holds `count` entries: the box itself changes before the save has ended. */
async function click(root: HTMLElement, name: string, field: 'enabledSkills' | 'enabledMcp', count: number): Promise<void> {
    box(root, name).click()
    await vi.waitFor(() => { flushSync(); expect((looseConfig() as Record<string, unknown[] | undefined>)[field] ?? []).toHaveLength(count) })
    await Promise.resolve()
    flushSync()
}

const box = (root: HTMLElement, name: string) => root.querySelector<HTMLInputElement>(`input[type="checkbox"][aria-label="${name}"]`)!

beforeEach(async () => {
    h.store = createMemoryByteStore()
    h.askAgain.mockReset()
    resetLooseToolsForTests()
    DBState.db = { utilityMcpServers: [server('https://mcp.example.invalid/a')], utilityWorkspaces: [{ id: 'w1', name: 'Notes', createdAt: 1, files: [] }] } as unknown as Database
    setPageStorageMode({ kind: 'store2' })
    await newUtilityConversation(async () => true)
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
})

describe('the skills and servers of chats without a workspace', () => {
    test('nothing is ticked at first; ticking a skill and a server stores both, and unticking takes one away', async () => {
        const root = await open()
        openButton(root)!.click()
        flushSync()
        expect([box(root, 'notes').checked, box(root, 'Docs').checked]).toEqual([false, false])

        await click(root, 'notes', 'enabledSkills', 1)
        await click(root, 'Docs', 'enabledMcp', 1)
        expect([box(root, 'notes').checked, box(root, 'Docs').checked]).toEqual([true, true])
        expect(runSkillCandidates(LOOSE_SCOPE).map((skill) => skill.name)).toEqual(['notes'])

        await click(root, 'notes', 'enabledSkills', 0)
        expect([box(root, 'notes').checked, box(root, 'Docs').checked]).toEqual([false, true])
        expect(runSkillCandidates(LOOSE_SCOPE)).toEqual([])
    })

    test('a server changed since its tick shows unticked with the reason, and a new tick clears it', async () => {
        const root = await open()
        openButton(root)!.click()
        flushSync()
        await click(root, 'Docs', 'enabledMcp', 1)
        expect(box(root, 'Docs').checked).toBe(true)
        DBState.db.utilityMcpServers = [server('https://mcp.example.invalid/b')] as unknown as typeof DBState.db.utilityMcpServers
        flushSync()
        expect(box(root, 'Docs').checked).toBe(false)
        expect(root.querySelector('[data-testid="loose-servers-problem"]')?.textContent).toBe(text.changed)

        box(root, 'Docs').click()
        await vi.waitFor(() => { flushSync(); expect(root.querySelector('[data-testid="loose-servers-problem"]')).toBeNull() })
        expect(box(root, 'Docs').checked).toBe(true)
    })

    test('a new tick of a server clears an earlier decline of its program, and an untick does not', async () => {
        const root = await open()
        openButton(root)!.click()
        flushSync()
        await click(root, 'Docs', 'enabledMcp', 1)
        expect(h.askAgain.mock.calls).toEqual([[{ workspaceId: LOOSE_SCOPE, entryId: 'srv' }]])
        await click(root, 'Docs', 'enabledMcp', 0)
        expect(h.askAgain).toHaveBeenCalledTimes(1)
    })

    test('a change that cannot be saved says so and leaves the box as it was', async () => {
        const root = await open()
        openButton(root)!.click()
        flushSync()
        vi.spyOn(h.store!, 'write').mockRejectedValue(new Error('full'))
        box(root, 'Docs').click()
        await vi.waitFor(() => { flushSync(); expect(root.querySelector('[data-testid="loose-tools-notice"]')?.textContent).toBe(text.refusal.failed) })
        expect(box(root, 'Docs').checked).toBe(false)

        vi.mocked(h.store!.write).mockRestore()
        await click(root, 'Docs', 'enabledMcp', 1)
        expect(box(root, 'Docs').checked).toBe(true)
    })

    test('a list that cannot be read says so and takes no tick', async () => {
        await h.store!.write(LOOSE_TOOLS_KEY, new TextEncoder().encode('{"v":9}'), 'unconditional')
        const root = await open()
        openButton(root)!.click()
        flushSync()
        expect(root.querySelector('[data-testid="loose-tools-unreadable"]')?.textContent).toBe(text.refusal.unreadable)
        expect(box(root, 'Docs').disabled).toBe(true)
    })

    test('the button is there only while the chat has no workspace', async () => {
        const root = await open()
        expect(openButton(root)).toBeDefined()
        setUtilityWorkspace('w1')
        flushSync()
        expect(openButton(root)).toBeUndefined()
    })
})
