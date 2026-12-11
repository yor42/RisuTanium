// @vitest-environment jsdom

/**
 * A background run that is superseded before its parse reaches the final sanitize skips that sanitize, and only that
 * step: the script pass of a run that died earlier still happens. The real BackgroundDom drives the real ParseMarkdown;
 * the script pass is a held double that appends a per-call run marker, so the shown marker names the run that committed.
 *
 * Labels: R = regression reproducer (red on the base, which sanitizes every run), G = guard (passes before and after).
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    scriptCalls: [] as Array<{ release: () => void }>,
    hold: true,
    parseCalls: 0,
}))

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const DBState = $state({ db: { characters: [] as Array<Record<string, unknown>> } })
    const selIdState = $state({ selId: 0 })
    return {
        DBState,
        selIdState,
        selectedCharID: writable(0),
        ReloadGUIPointer: writable(0),
        moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('src/ts/process/moduleEnsure', async (importOriginal) => {
    const { writable } = await import('svelte/store')
    return {
        ...(await importOriginal<typeof import('src/ts/process/moduleEnsure')>()),
        selectedModulesPending: () => false,
        moduleRunVersion: writable(0),
    }
})
vi.mock('src/ts/process/scripts', () => ({
    processScriptFull: vi.fn((_char: unknown, data: string) => new Promise<{ data: string }>((resolve) => {
        const run = h.scriptCalls.length + 1
        const finish = () => resolve({ data: `${data}<i id="mark">run${run}</i>` })
        h.scriptCalls.push({ release: finish })
        if (!h.hold) {
            finish()
        }
    })),
}))
vi.mock('src/ts/parser/parser.svelte', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/parser/parser.svelte')>()
    return {
        ...original,
        risuChatParser: vi.fn((text: string) => text),
        ParseMarkdown: vi.fn((...args: Parameters<typeof original.ParseMarkdown>) => {
            h.parseCalls++
            return original.ParseMarkdown(...args)
        }),
    }
})
vi.mock('src/ts/storage/database.svelte', async () => {
    const stores = await import('src/ts/stores.svelte')
    const owner = () => (stores.DBState as unknown as { db: { characters: Array<Record<string, unknown>> } }).db.characters[
        (stores.selIdState as unknown as { selId: number }).selId
    ]
    return {
        appVer: '1234.5.67',
        getCurrentCharacter: () => owner(),
        getCurrentChat: () => (owner()?.chats as Array<unknown> | undefined)?.[0],
        getDatabase: () => (stores.DBState as unknown as { db: unknown }).db,
    }
})
vi.mock('src/lib/ChatScreens/chatBodyRenderCache', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/lib/ChatScreens/chatBodyRenderCache')>()
    return { ...original, record: vi.fn(original.record) }
})
vi.mock('src/ts/alert', () => ({ alertError: vi.fn() }))
vi.mock('src/ts/globalApi.svelte', () => ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: () => Promise.resolve(''),
    readImage: () => Promise.resolve(undefined),
}))

import BackgroundDom from 'src/lib/ChatScreens/BackgroundDom.svelte'
import { clearChatBodyRenderCache, record } from 'src/lib/ChatScreens/chatBodyRenderCache'
import { DBState, ReloadGUIPointer, selIdState } from 'src/ts/stores.svelte'
import { processScriptFull } from 'src/ts/process/scripts'
import { trimPurifiersForTests } from 'src/ts/parser/parser.svelte'

// A distinct background per test keeps a memoized output of an earlier test from standing in for the sanitize under test.
let cardSerial = 0
const CARD = '<style>.a{color:red}</style><div id="bg">x</div>'
const settle = async () => {
    for (let i = 0; i < 20; i++) {
        flushSync()
        await new Promise((resolve) => setTimeout(resolve, 0))
    }
}
const marker = (t: HTMLElement) => t.querySelector('#mark')?.textContent ?? null

const mounted: Array<{ instance: object, target: HTMLElement }> = []
function mountBackground() {
    const target = document.createElement('div')
    document.body.append(target)
    const instance = mount(BackgroundDom, { target })
    mounted.push({ instance, target })
    return target
}

let domSanitize: ReturnType<typeof vi.spyOn>

beforeEach(() => {
    h.scriptCalls.length = 0
    h.hold = true
    h.parseCalls = 0
    selIdState.selId = 0
    ReloadGUIPointer.set(0)
    clearChatBodyRenderCache()
    DBState.db.characters = [{ chaId: 'c0', chatPage: 0, chats: [{ id: 'chat0' }], backgroundHTML: CARD.replace('>x<', '>x' + (cardSerial++) + '<') }] as never
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    domSanitize = vi.spyOn(trimPurifiersForTests().dom, 'sanitize')
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    vi.restoreAllMocks()
})

describe('superseded background run', () => {
    test('R T2: a run held in its script pass and then superseded does not sanitize; the live run is shown and cached', async () => {
        const recordSpy = vi.mocked(record)
        const target = mountBackground()
        for (let i = 0; i < 50 && h.scriptCalls.length < 1; i++) { await settle() }
        expect(h.scriptCalls).toHaveLength(1)
        ReloadGUIPointer.set(1)
        for (let i = 0; i < 50 && h.scriptCalls.length < 2; i++) { await settle() }
        expect(h.scriptCalls).toHaveLength(2)
        h.scriptCalls[0].release()
        h.scriptCalls[1].release()
        await settle()
        expect(domSanitize).toHaveBeenCalledTimes(1)
        expect(marker(target)).toBe('run2')
        expect(recordSpy).toHaveBeenCalledTimes(1)
        expect(String(recordSpy.mock.calls[0][1])).toContain('run2')
    })

    test('G T3: a run that dies before its script pass still runs that pass', async () => {
        h.hold = false
        mountBackground()
        flushSync()
        expect(h.parseCalls).toBe(1)
        ReloadGUIPointer.set(1)
        flushSync()
        // Run 1 is parked at the asset step and is already dead; it has not reached the script pass.
        expect(h.parseCalls).toBe(2)
        expect(vi.mocked(processScriptFull)).toHaveBeenCalledTimes(0)
        await settle()
        expect(vi.mocked(processScriptFull)).toHaveBeenCalledTimes(2)
    })

    test('R T3s: the run that died before its script pass does not sanitize; the shown background is the live run', async () => {
        h.hold = false
        const target = mountBackground()
        flushSync()
        expect(h.parseCalls).toBe(1)
        ReloadGUIPointer.set(1)
        flushSync()
        expect(h.parseCalls).toBe(2)
        expect(vi.mocked(processScriptFull)).toHaveBeenCalledTimes(0)
        await settle()
        expect(domSanitize).toHaveBeenCalledTimes(1)
        expect(marker(target)).toBe('run2')
    })
})
