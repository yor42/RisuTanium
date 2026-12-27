// @vitest-environment jsdom

/**
 * The "Own programs" section of Advanced settings: where it shows, that nothing is saved before a yes, and that a Node
 * page uses the server's list.
 *
 * REAL: the component, `ownPrograms.ts` with the in-memory byte store and the language table. MOCKED: the platform, the
 * confirm, the server's page calls and the server setting.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const h = vi.hoisted(() => ({
    isTauri: true,
    os: 'linux',
    host: false,
    state: 'absent' as 'on' | 'off' | 'absent',
    store: null as MemoryByteStore | null,
    yes: true,
    asked: [] as string[],
    labels: [] as unknown[],
    hostList: [] as string[],
    hostCalls: [] as string[],
    hostUnavailable: false,
    hostRefuse: null as null | 'script',
}))

vi.mock('src/ts/platform', () => ({ get isTauri() { return h.isTauri } }))
vi.mock('src/ts/alert', () => ({
    alertConfirm: vi.fn(async (message: string, options?: { labels?: unknown }) => {
        h.asked.push(message)
        h.labels.push(options?.labels)
        return h.yes
    }),
}))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('@tauri-apps/plugin-os', () => ({ type: () => h.os }))
vi.mock('src/ts/process/mcp/nodePrograms', () => ({
    isNodeProgramsPage: () => h.host,
    nodeProgramState: async () => h.state,
    nodeListOwnPrograms: async () => (h.hostUnavailable ? { state: 'unavailable' } : { state: 'loaded', programs: [...h.hostList] }),
    nodeCheckOwnProgram: async (program: string) => {
        h.hostCalls.push(`check:${program}`)
        return h.hostRefuse === null ? { ok: true, program } : { ok: false, reason: h.hostRefuse }
    },
    nodeAddOwnProgram: async (program: string) => {
        h.hostCalls.push(`add:${program}`)
        h.hostList.push(program)
        return { ok: true, program }
    },
    nodeRemoveOwnProgram: async (program: string) => {
        h.hostCalls.push(`remove:${program}`)
        h.hostList = h.hostList.filter((entry) => entry !== program)
        return { ok: true }
    },
}))

import { language } from 'src/lang'
import { OWN_PROGRAMS_KEY, resetOwnProgramsForTests } from 'src/ts/process/mcp/ownPrograms'
import OwnPrograms from './OwnPrograms.svelte'

const text = language.utility.ownPrograms
const mounted: Array<{ instance: object, target: HTMLElement }> = []

async function settle() {
    for (let i = 0; i < 20; i++) {
        await Promise.resolve()
        await new Promise((resolve) => setTimeout(resolve, 0))
        flushSync()
    }
}

async function open(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(OwnPrograms, { target }), target })
    await settle()
    return target
}

const find = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const names = (root: HTMLElement) => [...root.querySelectorAll('[data-testid="own-programs-name"]')].map((node) => node.textContent)
const stored = () => {
    const held = h.store!.files.get(OWN_PROGRAMS_KEY)
    return held === undefined ? null : JSON.parse(new TextDecoder().decode(held)) as { programs: string[] }
}

async function enter(root: HTMLElement, value: string) {
    const input = root.querySelector('input')!
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    find(root, 'own-programs-form')!.querySelector('button')!.click()
    await settle()
}

beforeEach(() => {
    resetOwnProgramsForTests()
    h.isTauri = true
    h.os = 'linux'
    h.host = false
    h.state = 'absent'
    h.store = createMemoryByteStore()
    h.yes = true
    h.asked.length = 0
    h.labels.length = 0
    h.hostList = []
    h.hostCalls.length = 0
    h.hostUnavailable = false
    h.hostRefuse = null
})

afterEach(() => {
    for (const { instance, target } of mounted.splice(0)) {
        void unmount(instance)
        target.remove()
    }
})

describe('where it shows', () => {
    test.each<[string, boolean, string, boolean, 'on' | 'off' | 'absent', boolean]>([
        ['the desktop app', true, 'windows', false, 'absent', true],
        ['the Android app', true, 'android', false, 'absent', false],
        ['the iOS app', true, 'ios', false, 'absent', false],
        ['a Node page with programs on', false, 'other', true, 'on', true],
        ['a Node page with programs off', false, 'other', true, 'off', false],
        ['the runner\'s page', false, 'other', true, 'absent', false],
        ['a plain web page', false, 'other', false, 'absent', false],
    ])('%s', async (_label, isTauri, os, host, state, visible) => {
        h.isTauri = isTauri
        h.os = os
        h.host = host
        h.state = state
        const root = await open()
        expect(find(root, 'own-programs') !== null).toBe(visible)
    })
})

describe('on the desktop', () => {
    test('nothing is saved when the question is canceled', async () => {
        h.yes = false
        const root = await open()
        await enter(root, 'python')
        expect(h.asked).toEqual([text.warning('python')])
        expect(stored()).toBeNull()
        expect(names(root)).toEqual([])
    })

    test('the question is answered with Cancel and Add', async () => {
        const root = await open()
        await enter(root, 'python')
        expect(h.labels).toEqual([{ yes: text.add, no: language.cancel }])
    })

    test('a yes saves the program and lists it', async () => {
        const root = await open()
        expect(find(root, 'own-programs-empty')!.textContent).toBe(text.empty)
        await enter(root, ' python ')
        expect(h.asked).toEqual([text.warning('python')])
        expect(stored()).toEqual({ v: 1, programs: ['python'] })
        expect(names(root)).toEqual(['python'])
        expect(root.querySelector('input')!.value).toBe('')
    })

    test('a bad entry never asks and shows why', async () => {
        const root = await open()
        await enter(root, 'python -m x')
        expect(h.asked).toEqual([])
        expect(find(root, 'own-programs-message')!.textContent).toBe(text.refusedArguments)
        expect(stored()).toBeNull()
    })

    test('a repeat never asks', async () => {
        const root = await open()
        await enter(root, 'python')
        h.asked.length = 0
        await enter(root, 'python')
        expect(h.asked).toEqual([])
        expect(find(root, 'own-programs-message')!.textContent).toBe(text.refusedDuplicate)
    })

    test('Remove asks nothing, has a spoken name and removes', async () => {
        const root = await open()
        await enter(root, 'python')
        h.asked.length = 0
        const button = find(root, 'own-programs-row')!.querySelector('button')!
        expect(button.querySelector('.sr-only')!.textContent).toBe(text.removeLabel('python'))
        button.click()
        await settle()
        expect(h.asked).toEqual([])
        expect(stored()).toEqual({ v: 1, programs: [] })
        expect(names(root)).toEqual([])
    })

    test('an unreadable file shows as such and offers no field', async () => {
        h.store!.files.set(OWN_PROGRAMS_KEY, new TextEncoder().encode('garbage'))
        const root = await open()
        expect(find(root, 'own-programs-unreadable')!.textContent).toBe(text.unreadable)
        expect(root.querySelector('input')).toBeNull()
    })
})

describe('on a Node page', () => {
    beforeEach(() => {
        h.isTauri = false
        h.host = true
        h.state = 'on'
    })

    test('the server checks, the host warning is asked and the server saves', async () => {
        h.hostList = ['bun']
        const root = await open()
        expect(names(root)).toEqual(['bun'])
        await enter(root, 'python')
        expect(h.asked).toEqual([text.warningHost('python')])
        expect(h.hostCalls).toEqual(['check:python', 'add:python'])
        expect(names(root)).toEqual(['bun', 'python'])
        expect(stored()).toBeNull()
    })

    test('a canceled question adds nothing on the server', async () => {
        h.yes = false
        const root = await open()
        await enter(root, 'python')
        expect(h.hostCalls).toEqual(['check:python'])
    })

    test('a refusal of the server never asks and shows its reason', async () => {
        h.hostRefuse = 'script'
        const root = await open()
        await enter(root, 'a.bat')
        expect(h.asked).toEqual([])
        expect(find(root, 'own-programs-message')!.textContent).toBe(text.refusedScript)
        expect(h.hostCalls).toEqual(['check:a.bat'])
    })

    test('a server without the routes shows as not available', async () => {
        h.hostUnavailable = true
        const root = await open()
        expect(find(root, 'own-programs-unavailable')!.textContent).toBe(text.unavailable)
        expect(root.querySelector('input')).toBeNull()
    })
})
