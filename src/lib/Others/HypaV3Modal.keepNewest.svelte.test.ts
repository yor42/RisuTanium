// @vitest-environment happy-dom

/**
 * The HypaV3 modal's "keep the newest N" action: starred summaries stay, the confirm names the count, and the Undo
 * toast restores the list only while nothing else has changed it. Mounts the real modal over a real `$state` database.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import { language } from 'src/lang'
import { toastHost, resetToastHostForTests } from 'src/ts/toast/toastHost.svelte'

//#region module mocks

const confirms = vi.hoisted(() => {
    const pending: Array<{ message: string, settle: (answer: boolean) => void }> = []
    return {
        pending,
        ask: (message: string) => new Promise<boolean>((settle) => { pending.push({ message, settle }) }),
    }
})

/** Names of every alert function other than the confirm that was called, and the first argument of each call. */
const inputs = vi.hoisted(() => ({ next: "" as string, asked: [] as string[], ask(msg: string) { this.asked.push(msg); return Promise.resolve(this.next) } }))

const noticeCalls = vi.hoisted(() => [] as string[])
const noticeMessages = vi.hoisted(() => [] as Array<{ name: string, message: unknown }>)

const summarizer = vi.hoisted(() => {
    const pending: Array<(text: string) => void> = []
    const rejecters: Array<(error: Error) => void> = []
    return {
        pending,
        rejecters,
        run: () => new Promise<string>((resolve, reject) => { pending.push(resolve); rejecters.push(reject) }),
    }
})

const saveMarks = vi.hoisted(() => ({ marked: [] as string[] }))

/** The module wait: `hasStubs` and `ensure` are mocks here (the helper has its own rows). */
const moduleWait = vi.hoisted(() => ({
    hasStubs: vi.fn(() => false),
    ensure: vi.fn(async (): Promise<boolean> => true),
}))

vi.mock(import('src/ts/alert'), () => {
    const stub: Record<string, unknown> = {
        alertConfirm: confirms.ask,
        alertInput: (msg: string) => inputs.ask(msg),
        alertStore: writable({ type: 'none', msg: '' }),
    }
    const recorded: Record<string, unknown> = {}
    return new Proxy(stub, {
        get: (t, k) => {
            if (k in t) return t[k as string]
            if (k === 'then' || typeof k === 'symbol') return undefined
            return (recorded[k] ??= vi.fn(async (message?: unknown) => { noticeCalls.push(k); noticeMessages.push({ name: k, message }) }))
        },
        has: () => true,
    }) as unknown as typeof import('src/ts/alert')
})

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
        hypaV3ModalOpen: writable(false),
        settingsOpen: writable(false),
        SettingsMenuIndex: writable(0),
        selIdState: { selId: -1 },
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/process/memory/hypav3'), () => ({
    summarize: vi.fn(() => summarizer.run()),
    getCurrentHypaV3Preset: vi.fn(() => ({ settings: { processRegexScript: false } })),
}) as unknown as typeof import('src/ts/process/memory/hypav3'))

vi.mock(import('src/ts/translator/translator'), () => ({
    translateHTML: vi.fn(async (text: string) => text),
}) as unknown as typeof import('src/ts/translator/translator'))

vi.mock(import('src/ts/process/scripts'), () => ({
    processScriptFull: vi.fn(),
    risuChatParser: vi.fn((text: string) => text),
}) as unknown as typeof import('src/ts/process/scripts'))

vi.mock(import('src/ts/process/moduleRefList'), () => ({
    hasModuleStubs: moduleWait.hasStubs,
}) as unknown as typeof import('src/ts/process/moduleRefList'))

vi.mock(import('src/ts/process/moduleEnsure'), () => ({
    ensureCurrentModulesOrAlert: moduleWait.ensure,
}) as unknown as typeof import('src/ts/process/moduleEnsure'))

vi.mock(import('src/ts/storage/characterSaveMarks'), () => ({
    markCharacterForSave: vi.fn((chaId: string) => { saveMarks.marked.push(chaId) }),
}) as unknown as typeof import('src/ts/storage/characterSaveMarks'))

//#endregion

import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import { allRowsGeometry, setWindowGeometryForTests } from 'src/ts/windowing/windowHost.svelte'
import { translateHTML } from 'src/ts/translator/translator'
import { processScriptFull } from 'src/ts/process/scripts'
import { getCurrentHypaV3Preset } from 'src/ts/process/memory/hypav3'
import { busyKinds, resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import HypaV3Modal from './HypaV3Modal.svelte'

//#region fixtures and helpers

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function settle(): Promise<void> {
    await sleep(20)
    flushSync()
}

function summary(text: string) {
    return { text, chatMemos: ['memo-' + text], isImportant: false }
}

function chat(texts: string[]) {
    return {
        id: 'chat-' + texts.join(''), name: '', message: [], note: '', localLore: [],
        hypaV3Data: { summaries: texts.map(summary), categories: [{ id: '', name: 'none' }], lastSelectedSummaries: [] },
    }
}

function installDb(...perCharacter: string[][]): void {
    DBState.db = {
        characters: perCharacter.map((texts, i) => ({
            chaId: 'c' + i, name: 'c' + i, type: 'character', chatPage: 0, firstMessage: '', chats: [chat(texts)],
        })),
    } as unknown as Database
    selectedCharID.set(0)
}

const data = (c = 0) => DBState.db.characters[c].chats[0].hypaV3Data
const texts = (c = 0) => data(c).summaries.map((s) => s.text)

interface Mounted { target: HTMLElement, app: Record<string, unknown> }
let mounted: Mounted[] = []

async function mountModal(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(HypaV3Modal, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    // The windowed cards mount once the host has read the band.
    await Promise.resolve()
    flushSync()
    await Promise.resolve()
    flushSync()
    return target
}


async function keepNewest(target: HTMLElement, value: string): Promise<void> {
    inputs.next = value
    ;(target.querySelector('div.relative > button') as HTMLButtonElement).click()
    await settle()
    const button = target.querySelector(`div.absolute.right-0 button[aria-label="${language.hypaV3Modal.keepNewestLabel}"]`) as HTMLButtonElement
    button.click()
    await settle()
}

async function answer(value: boolean): Promise<void> {
    const next = confirms.pending.shift()
    if (!next) throw new Error('no confirmation is open')
    next.settle(value)
    await settle()
}

const undoToast = () => toastHost.visible.find((t) => t.kind === 'undo')

beforeEach(() => {
    setWindowGeometryForTests(allRowsGeometry())
    confirms.pending.length = 0
    inputs.asked.length = 0
    saveMarks.marked.length = 0
    resetToastHostForTests()
    resetBusyActionsForTest()
})

afterEach(async () => {
    setWindowGeometryForTests(undefined)
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

describe('keep newest', () => {
    test('T7b-N1: keeps the newest N plus starred, confirm names the count, nothing changes before the answer', async () => {
        installDb(['s0', 's1', 's2', 's3', 's4', 's5'])
        data().summaries[1].isImportant = true
        const target = await mountModal()
        await keepNewest(target, '2')
        expect(confirms.pending).toHaveLength(1)
        expect(confirms.pending[0].message).toBe(language.hypaV3Modal.keepNewestConfirm(3, 3, 1))
        expect(texts()).toHaveLength(6)
        await answer(true)
        expect(texts()).toEqual(['s1', 's4', 's5'])
        expect(saveMarks.marked).toEqual(['c0'])
    })

    test('T7b-N1b: declining, a bad count or a count that removes nothing changes nothing', async () => {
        installDb(['s0', 's1', 's2'])
        const target = await mountModal()
        await keepNewest(target, '1')
        await answer(false)
        await keepNewest(target, 'x')
        await keepNewest(target, '5')
        expect(confirms.pending).toHaveLength(0)
        expect(texts()).toEqual(['s0', 's1', 's2'])
        expect(saveMarks.marked).toEqual([])
    })

    test('T7b-N2: Undo puts the removed summaries back in place', async () => {
        installDb(['s0', 's1', 's2', 's3'])
        const target = await mountModal()
        await keepNewest(target, '1')
        await answer(true)
        expect(texts()).toEqual(['s3'])
        await toastHost.activate(undoToast()!.id)
        await settle()
        expect(texts()).toEqual(['s0', 's1', 's2', 's3'])
    })

    test('T7b-N3: Undo refuses after a later change and leaves the list alone', async () => {
        installDb(['s0', 's1', 's2', 's3'])
        const target = await mountModal()
        await keepNewest(target, '2')
        await answer(true)
        data().summaries.push({ text: 'later', chatMemos: [], isImportant: false })
        await toastHost.activate(undoToast()!.id)
        await settle()
        expect(texts()).toEqual(['s2', 's3', 'later'])
    })

    test('T7b-N4: a change while the confirm is open cancels the removal', async () => {
        installDb(['s0', 's1', 's2', 's3'])
        const target = await mountModal()
        await keepNewest(target, '1')
        data().summaries.push({ text: 'during', chatMemos: [], isImportant: false })
        await answer(true)
        expect(texts()).toEqual(['s0', 's1', 's2', 's3', 'during'])
    })
})
