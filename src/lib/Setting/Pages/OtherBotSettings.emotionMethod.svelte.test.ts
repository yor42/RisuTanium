// @vitest-environment jsdom

/**
 * The Emotion Method dropdown of `OtherBotSettings.svelte` offers the decision-model method, writes the choice to
 * `DBState.db.emotionProcesser`, names the connection whose key the method uses, warns when that connection has no
 * key, and never rewrites a stored value it does not list.
 *
 * Mounts the REAL component over a real `$state` database. The comment above each case marks it: a regression
 * reproducer fails while the option is absent; a compatibility guard pins behaviour that holds regardless.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { describe, test, expect, vi, afterEach } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import { language } from 'src/lang'

//#region module mocks

vi.mock(import('src/ts/alert'), () => {
    const stub: Record<string, unknown> = {
        alertConfirm: vi.fn(async () => true),
        alertStore: writable({ type: 'none', msg: '' }),
    }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/alert')
})

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    const selId = $state({ selId: 0 })
    return {
        DBState: state,
        selectedCharID: writable(0),
        selIdState: selId,
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    saveAsset: vi.fn(),
    pickedAssetLimitBytes: vi.fn(),
    downloadFile: vi.fn(),
    globalFetch: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/platform'), () => ({
    isMobile: false,
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/util'), () => ({
    selectSingleFile: vi.fn(),
    selectSingleFileObject: vi.fn(),
    readPickedFileBytes: vi.fn(),
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/characters'), () => ({
    getCharImage: vi.fn(async () => ''),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/process/prompt'), () => ({
    tokenizePreset: vi.fn(async () => 0),
}) as unknown as typeof import('src/ts/process/prompt'))

vi.mock(import('src/ts/tokenizer'), () => ({
    getCharToken: vi.fn(async () => ({ persistant: 0, dynamic: 0 })),
}) as unknown as typeof import('src/ts/tokenizer'))

vi.mock('src/lib/UI/GUI/TextAreaInput.svelte', () => ({ default: () => {} }))

//#endregion

import { DBState } from 'src/ts/stores.svelte'
import OtherBotSettings from './OtherBotSettings.svelte'


//#region helpers

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

const KEY = 'SYN-or-key-7788'

function installDb(emotionProcesser: string, connections: unknown[]): void {
    DBState.db = {
        emotionProcesser,
        connections,
        hypaModel: 'MiniLM',
        hypaV3: false,
        hypav2: false,
        hanuraiEnable: false,
        supaModelType: 'none',
        useLegacyGUI: false,
        wavespeedImage: {},
        hypaV3Presets: [{ name: 'A' }],
        hypaV3PresetId: 0,
        characters: [{ chaId: 'c0', chats: [], chatPage: 0 }],
        memoryAlgorithmType: 'none',
    } as unknown as Database
}

interface Mounted { target: HTMLElement, app: Record<string, unknown> }
let mounted: Mounted[] = []

async function mountPage(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(OtherBotSettings, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    const tabs = target.querySelector('div.flex.w-full')?.querySelectorAll('button')
    if (!tabs || tabs.length < 3) throw new Error('the tab bar is not shown')
    tabs[2].click()
    flushSync()
    await sleep(20)
    flushSync()
    return target
}

function methodSelect(target: HTMLElement): HTMLSelectElement {
    const select = Array.from(target.querySelectorAll('select')).find((el) =>
        Array.from(el.options).some((option) => option.value === 'embedding'))
    if (!select) throw new Error('the emotion method dropdown is not shown')
    return select
}

async function choose(select: HTMLSelectElement, value: string): Promise<void> {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    await sleep(20)
    flushSync()
}

/** The decision notes are found by their text: a data-part name in this closure would join the theme-pack part census. */
function part(target: HTMLElement, name: string): HTMLElement | null {
    const matches: { [name: string]: (text: string) => boolean } = {
        'emotion-decision-notes': (text) => text === language.emotionDecisionPrivacy,
        'emotion-decision-connection': (text) => text === language.emotionDecisionConnection('My OR') || text.includes('Empty OR'),
        'emotion-decision-privacy': (text) => text === language.emotionDecisionPrivacy,
        'emotion-decision-restore': (text) => text === language.emotionDecisionRestore,
        'emotion-decision-nokey': (text) => text === language.emotionDecisionNoKey,
    }
    const found = Array.from(target.querySelectorAll<HTMLElement>('span')).find((el) => matches[name](el.textContent ?? ''))
    return found ?? null
}

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

//#endregion

describe('the emotion method dropdown', () => {
    // regression reproducer: T30
    test('offers the decision method and writes the choice', async () => {
        installDb('submodel', [{ id: 'conn-1', name: 'My OR', provider: 'openrouter', key: KEY }])
        const target = await mountPage()
        const select = methodSelect(target)
        expect(Array.from(select.options).map((o) => o.value)).toContain('decision')
        expect(part(target, 'emotion-decision-notes')).toBeNull()

        await choose(select, 'decision')
        expect(DBState.db.emotionProcesser).toBe('decision')
        expect(part(target, 'emotion-decision-notes')).not.toBeNull()
    })

    // regression reproducer: T30
    test('names the connection, shows the privacy and restore lines and no warning while a key is set', async () => {
        installDb('decision', [{ id: 'conn-1', name: 'My OR', provider: 'openrouter', key: KEY }])
        const target = await mountPage()
        expect(part(target, 'emotion-decision-connection')?.textContent).toBe(language.emotionDecisionConnection('My OR'))
        expect(part(target, 'emotion-decision-privacy')?.textContent).toBe(language.emotionDecisionPrivacy)
        expect(part(target, 'emotion-decision-restore')?.textContent).toBe(language.emotionDecisionRestore)
        expect(part(target, 'emotion-decision-nokey')).toBeNull()
        expect(target.innerHTML).not.toContain(KEY)
    })

    // regression reproducer: T30
    test('warns when the OpenRouter connection holds no key or does not exist', async () => {
        installDb('decision', [{ id: 'conn-1', name: 'Empty OR', provider: 'openrouter', key: '' }])
        let target = await mountPage()
        expect(part(target, 'emotion-decision-connection')?.textContent).toContain('Empty OR')
        expect(part(target, 'emotion-decision-nokey')?.textContent).toBe(language.emotionDecisionNoKey)

        installDb('decision', [])
        target = await mountPage()
        expect(part(target, 'emotion-decision-nokey')).not.toBeNull()
        expect(part(target, 'emotion-decision-connection')).toBeNull()
    })

    // compatibility guard (passes before and after): T31
    test('mounting with an unlisted stored value leaves it unchanged and shows no decision lines', async () => {
        installDb('future-method', [])
        const target = await mountPage()
        expect(DBState.db.emotionProcesser).toBe('future-method')
        expect(part(target, 'emotion-decision-notes')).toBeNull()
    })

    // regression reproducer: T31
    test('mounting with the decision value keeps it and shows the lines', async () => {
        installDb('decision', [{ id: 'conn-1', name: 'My OR', provider: 'openrouter', key: KEY }])
        const target = await mountPage()
        expect(DBState.db.emotionProcesser).toBe('decision')
        expect(methodSelect(target).value).toBe('decision')
        expect(part(target, 'emotion-decision-privacy')).not.toBeNull()
    })
})
