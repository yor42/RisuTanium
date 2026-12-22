// @vitest-environment happy-dom

/**
 * The Iris chat sheet and its host. Mounts the REAL `IrisModal.svelte` host (which mounts the real `IrisSheet.svelte`) over the real
 * Iris session, the real Iris dialogue store logic, the real tool list and the real Back registry. MOCKED: `localforage` (an in-memory
 * store that, like IndexedDB, only accepts structured-cloneable values), the model list, the request module (each request records
 * its arguments and stays pending until the test resolves it), the Iris system prompt, the alert module, the module wait and the
 * key-event filter. Synthetic characters only.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import { roundLimitOf, type ToolLoopState } from 'src/ts/process/request/toolLoop'

const forage = vi.hoisted(() => ({
    items: new Map<string, unknown>(),
    failGet: new Set<string>(),
    gate: null as null | Promise<void>,
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async (key: string) => {
                if (forage.gate) await forage.gate
                if (forage.failGet.has(key)) throw new Error('storage unavailable')
                return forage.items.has(key) ? structuredClone(forage.items.get(key)) : null
            }),
            setItem: vi.fn(async (key: string, value: unknown) => { forage.items.set(key, structuredClone(value)) }),
            removeItem: vi.fn(async (key: string) => { forage.items.delete(key) }),
            keys: vi.fn(async () => [...forage.items.keys()]),
            clear: vi.fn(async () => { forage.items.clear() }),
        }),
    },
}))

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} as unknown as Database })
    const iris = $state({ open: true, view: 'sheet' })
    const sel = $state({ selId: 0 })
    return {
        DBState: state,
        irisStore: iris,
        selIdState: sel,
        alertStore: writable({ type: 'none', msg: '' }),
        CharEmotion: writable({}), selectedCharID: writable(-1),
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/model/modellist'), () => ({
    LLMFormat: { Anthropic: 1, OpenAICompatible: 2, VertexAIGemini: 3, GoogleCloud: 4, Other: 99 },
    getModelInfo: (id: string) => ({ id, name: `name-${id}`, format: id === 'supported' ? 1 : 99 }),
    isResolvedModelId: (id: string) => id !== 'pluginmodel:::gone',
}) as unknown as typeof import('src/ts/model/modellist'))

type Captured = {
    arg: { toolLoop?: ToolLoopState, subject?: unknown, tools?: unknown[], blockPlugins?: boolean }
    signal: AbortSignal | null | undefined
    resolve: (result: { type: 'success' | 'fail', result: string }) => void
}
const requests = vi.hoisted(() => [] as Captured[])

vi.mock(import('src/ts/process/request/request'), () => {
    const record = vi.fn((arg: Captured['arg'], _mode: string, signal?: AbortSignal | null) =>
        new Promise((resolve) => { requests.push({ arg, signal, resolve }) }))
    return { requestChatData: record, requestChatDataMain: record } as unknown as typeof import('src/ts/process/request/request')
})

vi.mock(import('src/ts/process/moduleRefList'), async (importOriginal) => ({
    ...await importOriginal(),
    hasModuleStubs: vi.fn(() => false),
}))

vi.mock(import('src/ts/process/moduleEnsure'), async (importOriginal) => ({
    ...await importOriginal(),
    ensureCurrentModulesOrAlert: vi.fn(async () => true),
}))

vi.mock(import('src/ts/iris'), () => ({
    getIrisSystemPrompt: vi.fn(async () => 'system'),
}) as unknown as typeof import('src/ts/iris'))

vi.mock(import('src/ts/alert'), async (importOriginal) => ({
    ...await importOriginal(),
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}))

vi.mock('src/ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))

vi.mock(import('src/ts/keyEventBlocked'), () => ({
    keyEventBlocked: vi.fn(() => false),
}) as unknown as typeof import('src/ts/keyEventBlocked'))

import { DBState, irisStore, selIdState } from 'src/ts/stores.svelte'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { alertConfirm, alertError } from 'src/ts/alert'
import { installBackGuard, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { irisSession } from 'src/ts/iris/irisSession.svelte'
import { IRIS_NOTE_SPEAKER } from 'src/ts/iris/irisDialogue'
import IrisModal from './IrisModal.svelte'
import { edgeOf, edgeRatio, hasTouchHeight, lightAndDefault, paintOf, ratio, surfaceOf, textRatio } from './irisSchemeContrast.test-helpers'

// happy-dom has no Web Animations API; Svelte transitions call `element.animate`.
Element.prototype.animate = (() => {
    const animation = {
        onfinish: null as (() => void) | null,
        cancel() {},
        finish() { animation.onfinish?.() },
        pause() {},
        play() {},
        currentTime: 0,
    }
    queueMicrotask(() => animation.onfinish?.())
    return animation
}) as unknown as typeof Element.prototype.animate

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

const INTRO = (): Array<{ speaker: string, text: string, tip?: string }> => [{ speaker: 'Iris', text: language.iris.introText, tip: language.iris.introTip }]

function database(subModel = 'supported'): Database {
    const character = (chaId: string, name: string) => ({
        chaId, name, type: 'character', chatPage: 0,
        chats: [{ id: `chat-${chaId}`, name: '', message: [], note: '', localLore: [] }],
    })
    return { language: 'en', subModel, characters: [character('cha-a', 'Alice'), character('cha-b', 'Bob')] } as unknown as Database
}

function mountHost(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(IrisModal, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    return target
}

async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(2000)
    flushSync()
}

async function openSheet(): Promise<HTMLElement> {
    const target = mountHost()
    await settle()
    return target
}

const field = (target: HTMLElement) => target.querySelector('[data-part="modal-field"]') as HTMLTextAreaElement
const buttonByText = (target: HTMLElement, text: string) =>
    Array.from(target.querySelectorAll('button')).find((button) => button.textContent?.trim() === text) as HTMLButtonElement
const listText = (target: HTMLElement) => target.querySelector('[data-part="modal-list"]')?.textContent ?? ''

function type(target: HTMLElement, text: string): void {
    field(target).value = text
    field(target).dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

async function ask(target: HTMLElement, text: string): Promise<Captured> {
    type(target, text)
    buttonByText(target, language.uiCommon.send).click()
    // The tool list is loaded through dynamic imports, which fake timers do not advance.
    await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0), { timeout: 8000 })
    await settle()
    return requests[requests.length - 1]
}

const stored = (key: string) => forage.items.get(key) as Array<{ speaker: string, text: string }> | undefined

beforeEach(() => {
    vi.useFakeTimers()
    requests.length = 0
    forage.items.clear()
    forage.failGet.clear()
    forage.gate = null
    DBState.db = database()
    irisStore.open = true
    irisStore.view = 'sheet'
    selIdState.selId = 0
    vi.mocked(alertConfirm).mockReset()
    vi.mocked(alertConfirm).mockResolvedValue(true)
    vi.mocked(alertError).mockReset()
    resetBackHandlersForTests()
    installBackGuard({ showToast: vi.fn() })
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
    resetBackHandlersForTests()
    vi.useRealTimers()
})

describe('T-UI1 the sheet is the default view', () => {
    test('the sheet shows with the model line, the novel view is one click away, and the field is not focused', async () => {
        const target = await openSheet()
        const root = target.querySelector('[data-part="modal-iris"]') as HTMLElement
        expect(root.getAttribute('role')).toBe('dialog')
        expect(target.querySelector('[data-part="modal-body"]')).toBeNull()
        expect(target.textContent).toContain(fillLang(language.iris.modelLine, { model: 'name-supported' }))
        expect(document.activeElement).not.toBe(field(target))
        buttonByText(target, language.iris.novelView).click()
        flushSync()
        expect(irisStore.view).toBe('novel')
    })

    test('an unsupported model shows the notice and Send stays disabled', async () => {
        DBState.db = database('plugin-model')
        const target = await openSheet()
        expect(target.textContent).toContain(language.iris.unsupportedModel)
        type(target, 'hello')
        expect(buttonByText(target, language.uiCommon.send).disabled).toBe(true)
        field(target).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
        await settle()
        expect(requests).toHaveLength(0)
    })

    test('U1 a registered plugin model shows the plugin notice, Send is enabled, and the request goes out without tools', async () => {
        DBState.db = database('pluginmodel:::probe')
        const target = await openSheet()
        expect(target.textContent).toContain(language.iris.pluginModelNoTools)
        expect(target.textContent).not.toContain(language.iris.unsupportedModel)
        type(target, 'hello')
        expect(buttonByText(target, language.uiCommon.send).disabled).toBe(false)
        const call = await ask(target, 'hello')
        expect(call.arg.tools).toEqual([])
        expect('toolLoop' in call.arg).toBe(false)
        expect(call.arg.blockPlugins).toBe(false)
    })

    test('Q1-T an unregistered plugin model shows the provider-not-found notice, not the plugin notice, and Send stays disabled', async () => {
        DBState.db = database('pluginmodel:::gone')
        const target = await openSheet()
        expect(target.textContent).toContain(language.pluginProviderNotFound)
        expect(target.textContent).not.toContain(language.iris.pluginModelNoTools)
        expect(target.textContent).not.toContain(language.iris.unsupportedModel)
        type(target, 'hello')
        expect(buttonByText(target, language.uiCommon.send).disabled).toBe(true)
        field(target).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
        await settle()
        expect(requests).toHaveLength(0)
    })

    test('guard: another unsupported format shows the unsupported-model line, not the plugin notice', async () => {
        DBState.db = database('plugin-model')
        const target = await openSheet()
        expect(target.textContent).toContain(language.iris.unsupportedModel)
        expect(target.textContent).not.toContain(language.iris.pluginModelNoTools)
    })

    test('a reply shows as the plain text it is, parentheses and braces included', async () => {
        const target = await openSheet()
        const call = await ask(target, 'hello')
        call.resolve({ type: 'success', result: 'Sure (waves) {{user}} <b>here</b>' })
        await settle()
        const rows = target.querySelector('[data-part="modal-list"]') as HTMLElement
        expect(rows.textContent).toContain('Sure (waves) {{user}} <b>here</b>')
        expect(rows.querySelector('b')).toBeNull()
    })
})

describe('the field keys', () => {
    test('Enter sends, Shift+Enter and a composing Enter do not', async () => {
        const target = await openSheet()
        type(target, 'hello')
        field(target).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }))
        field(target).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }))
        await settle()
        expect(requests).toHaveLength(0)
        const press = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
        field(target).dispatchEvent(press)
        expect(press.defaultPrevented).toBe(true)
        await vi.waitFor(() => expect(requests.length).toBe(1), { timeout: 8000 })
        expect(field(target).value).toBe('')
    })
})

describe('T-UI2 stop, back and teardown abort the run', () => {
    test('Stop aborts the request and takes the question back out, with no alert', async () => {
        const target = await openSheet()
        const call = await ask(target, 'hello')
        expect(listText(target)).toContain('hello')
        buttonByText(target, language.utility.stop).click()
        await settle()
        expect(call.signal?.aborted).toBe(true)
        expect(listText(target)).not.toContain('hello')
        expect(alertError).not.toHaveBeenCalled()
        call.resolve({ type: 'success', result: 'late' })
        await settle()
        expect(listText(target)).not.toContain('late')
    })

    test('Back closes the sheet and aborts the run', async () => {
        const target = await openSheet()
        const call = await ask(target, 'hello')
        expect(window.__risuTaniumBack?.()).toBe(true)
        flushSync()
        expect(irisStore.open).toBe(false)
        expect(call.signal?.aborted).toBe(true)
        expect(target).toBeTruthy()
    })

    test('unmounting the host aborts a live run and leaves no shown conversation behind', async () => {
        const target = await openSheet()
        const call = await ask(target, 'hello')
        const entry = mounted.pop()!
        await unmount(entry.app as never)
        entry.target.remove()
        expect(call.signal?.aborted).toBe(true)
        expect(irisSession.key).toBeNull()
        expect(irisSession.running).toBe(false)
        expect(target).toBeTruthy()
    })
})

describe('T-UI3 and T-UI7 reset', () => {
    const seeded = () => {
        forage.items.set('dialogue:cha-a', [{ speaker: 'Iris', text: 'A one' }, { speaker: 'You', text: 'A two' }])
        forage.items.set('dialogue:cha-b', [{ speaker: 'Iris', text: 'B one' }])
    }

    test('Reset names the open character, keeps everything on cancel, and on OK clears only that conversation', async () => {
        seeded()
        const target = await openSheet()
        expect(listText(target)).toContain('A two')
        vi.mocked(alertConfirm).mockResolvedValueOnce(false)
        buttonByText(target, language.reset).click()
        await settle()
        expect(alertConfirm).toHaveBeenCalledTimes(1)
        expect(vi.mocked(alertConfirm).mock.calls[0][0]).toContain('Alice')
        expect(stored('dialogue:cha-a')).toHaveLength(2)

        buttonByText(target, language.reset).click()
        await settle()
        expect(stored('dialogue:cha-a')).toEqual(INTRO())
        expect(stored('dialogue:cha-b')).toEqual([{ speaker: 'Iris', text: 'B one' }])
        expect(listText(target)).not.toContain('A two')
    })

    test('with no open character Reset asks the general wording', async () => {
        selIdState.selId = -1
        forage.items.set('current_dialogue', [{ speaker: 'Iris', text: 'General' }, { speaker: 'You', text: 'Old question' }])
        const target = await openSheet()
        buttonByText(target, language.reset).click()
        await settle()
        expect(vi.mocked(alertConfirm).mock.calls[0][0]).toBe(language.iris.resetConfirmGeneral)
        expect(stored('current_dialogue')).toEqual(INTRO())
    })
})

describe('T-UI4 the tool-round limit', () => {
    test('the question stays, the limit row and Continue show, and Continue asks again with a fresh loop', async () => {
        const target = await openSheet()
        const first = await ask(target, 'hello')
        first.arg.toolLoop!.capped = true
        first.resolve({ type: 'fail', result: 'limit' })
        await settle()
        expect(listText(target)).toContain('hello')
        expect(target.textContent).toContain(language.iris.continue)
        buttonByText(target, language.iris.continue).click()
        await vi.waitFor(() => expect(requests.length).toBe(2), { timeout: 8000 })
        expect(requests[1].arg.toolLoop).not.toBe(first.arg.toolLoop)
        expect(requests[1].arg.toolLoop?.rounds).toBe(0)
        expect(requests[1].signal).not.toBe(first.signal)
    })

    test('the banner names 25 with nothing saved', async () => {
        const target = await openSheet()
        const first = await ask(target, 'hello')
        first.arg.toolLoop!.capped = true
        first.resolve({ type: 'fail', result: 'limit' })
        await settle()
        expect(target.textContent).toContain(fillLang(language.errors.toolLoopLimit, { rounds: 25 }))
    })

    test('with higher limits on and 40 rounds the banner names 40, and Continue runs a fresh loop at 40', async () => {
        Object.assign(DBState.db, { irisHigherLimits: true, irisToolRounds: 40 })
        const target = await openSheet()
        const first = await ask(target, 'hello')
        expect(roundLimitOf(first.arg.toolLoop!)).toBe(40)
        first.arg.toolLoop!.capped = true
        first.resolve({ type: 'fail', result: 'limit' })
        await settle()
        expect(target.textContent).toContain(fillLang(language.errors.toolLoopLimit, { rounds: 40 }))
        expect(target.textContent).not.toContain(fillLang(language.errors.toolLoopLimit, { rounds: 25 }))
        buttonByText(target, language.iris.continue).click()
        await vi.waitFor(() => expect(requests.length).toBe(2), { timeout: 8000 })
        expect(roundLimitOf(requests[1].arg.toolLoop!)).toBe(40)
    })
})

describe('T-UI6 the open character decides the conversation', () => {
    test('switching the open character shows that character\'s lines and not the previous one\'s', async () => {
        forage.items.set('dialogue:cha-a', [{ speaker: 'Iris', text: 'Line of Alice' }])
        forage.items.set('dialogue:cha-b', [{ speaker: 'Iris', text: 'Line of Bob' }])
        const target = await openSheet()
        expect(listText(target)).toContain('Line of Alice')
        selIdState.selId = 1
        await settle()
        expect(listText(target)).toContain('Line of Bob')
        expect(listText(target)).not.toContain('Line of Alice')
        expect(stored('dialogue:cha-a')).toEqual([{ speaker: 'Iris', text: 'Line of Alice' }])
    })
})

describe('T-UI8 loading and unreadable conversations', () => {
    test('a pending load shows the loading line and Send does nothing until it settles', async () => {
        let release: () => void = () => {}
        forage.gate = new Promise<void>((resolve) => { release = resolve })
        const target = mountHost()
        await vi.advanceTimersByTimeAsync(50)
        expect(listText(target)).toContain(language.iris.dialogueLoading)
        expect(field(target).disabled).toBe(true)
        release()
        await settle()
        expect(listText(target)).not.toContain(language.iris.dialogueLoading)
        expect(listText(target)).toContain(language.iris.introText)
    })

    test('a rejected read shows the notice, disables Send and Reset, and never writes the key', async () => {
        forage.items.set('dialogue:cha-a', [{ speaker: 'Iris', text: 'Kept' }])
        forage.failGet.add('dialogue:cha-a')
        const target = await openSheet()
        expect(target.textContent).toContain(language.iris.loadFailed)
        expect(buttonByText(target, language.reset).disabled).toBe(true)
        expect(field(target).disabled).toBe(true)
        type(target, 'hello')
        expect(buttonByText(target, language.uiCommon.send).disabled).toBe(true)
        field(target).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
        await settle()
        expect(requests).toHaveLength(0)
        expect(stored('dialogue:cha-a')).toEqual([{ speaker: 'Iris', text: 'Kept' }])
    })
})

/**
 * The visual pass (#1227). The contrast checks read the rendered class lists through the class-to-scheme mapper against the built-in
 * light and Default schemes (no pack). T1-T4 and T14 fail on the base for the reason named in each test; the icon and structure
 * tests are compatibility guards for the markup the visual pass keeps.
 */
describe('#1227 the sheet look', () => {
    const SCHEMES = lightAndDefault()
    const seedLines = () => forage.items.set('dialogue:cha-a', [
        { speaker: 'Iris', text: 'Prose reply' },
        { speaker: 'You', text: 'My question' },
        { speaker: IRIS_NOTE_SPEAKER, text: 'Applied note' },
    ])
    const textPart = (target: HTMLElement, text: string) => {
        const found = Array.from(target.querySelectorAll('[data-part="modal-text"]')).filter((el) => el.tagName === 'DIV' && el.textContent?.trim() === text)
        expect(found, text).toHaveLength(1)
        return found[0] as HTMLElement
    }

    test('T1 an Iris reply has no own fill, a You line is a bordered fill, a Note line sits on a start rule', async () => {
        seedLines()
        const target = await openSheet()
        const iris = textPart(target, 'Prose reply')
        const you = textPart(target, 'My question')
        const note = textPart(target, 'Applied note')
        expect(paintOf(iris).fill).toBeNull()
        expect(paintOf(note).fill).toBeNull()
        expect(paintOf(you).fill).not.toBeNull()
        expect(paintOf(you).hasBorderWidth).toBe(true)
        expect(paintOf(you).edgeColour).not.toBeNull()
        expect(edgeOf(note)).toBe('borderc')
        expect(paintOf(note).hasBorderWidth).toBe(true)
        for (const values of SCHEMES) {
            expect(textRatio(values, iris), values.name).toBeGreaterThanOrEqual(4.5)
            expect(textRatio(values, note), values.name).toBeGreaterThanOrEqual(4.5)
            expect(textRatio(values, you), values.name).toBeGreaterThanOrEqual(4.5)
        }
    })

    test('T2 the Send edge is at least 3:1 against the composer in both schemes', async () => {
        const target = await openSheet()
        type(target, 'hello')
        const send = buttonByText(target, language.uiCommon.send)
        for (const values of SCHEMES) {
            expect(edgeRatio(values, send), values.name).toBeGreaterThanOrEqual(3)
        }
    })

    test('T3 the unsupported-model notice is at least 4.5:1 text with a red rule of at least 3:1 in both schemes', async () => {
        DBState.db = database('plugin-model')
        const target = await openSheet()
        const notice = textPart(target, language.iris.unsupportedModel)
        for (const values of SCHEMES) {
            expect(textRatio(values, notice), values.name).toBeGreaterThanOrEqual(4.5)
            expect(ratio(values, 'draculared', surfaceOf(notice)), values.name).toBeGreaterThanOrEqual(3)
        }
        expect(paintOf(notice).sideColours).toContain('draculared')
    })

    test('T3 the load-failed notice is at least 4.5:1 text with a red rule of at least 3:1 in both schemes', async () => {
        forage.items.set('dialogue:cha-a', [{ speaker: 'Iris', text: 'Kept' }])
        forage.failGet.add('dialogue:cha-a')
        const target = await openSheet()
        const notice = textPart(target, language.iris.loadFailed)
        for (const values of SCHEMES) {
            expect(textRatio(values, notice), values.name).toBeGreaterThanOrEqual(4.5)
            expect(ratio(values, 'draculared', surfaceOf(notice)), values.name).toBeGreaterThanOrEqual(3)
        }
        expect(paintOf(notice).sideColours).toContain('draculared')
    })

    test('T4 the field edge is at least 3:1 against the composer in both schemes and the scheme focus ring replaces the outline removal', async () => {
        const target = await openSheet()
        const classes = field(target).getAttribute('class') ?? ''
        for (const values of SCHEMES) {
            expect(edgeRatio(values, field(target)), values.name).toBeGreaterThanOrEqual(3)
        }
        expect(classes.split(/\s+/)).toContain('risu-focus-ring')
        expect(classes).not.toContain('outline-none')
    })

    test('T14 the header buttons, the field and Send are 44 px tall', async () => {
        const target = await openSheet()
        const header = target.querySelector('[data-part="modal-header"]') as HTMLElement
        const buttons = Array.from(header.querySelectorAll('button'))
        expect(buttons).toHaveLength(3)
        for (const button of buttons) expect(hasTouchHeight(button), button.textContent?.trim()).toBe(true)
        expect(hasTouchHeight(field(target))).toBe(true)
        expect(hasTouchHeight(buttonByText(target, language.uiCommon.send))).toBe(true)
    })

    test('T14 Stop is 44 px tall while a run is live', async () => {
        const target = await openSheet()
        await ask(target, 'hello')
        expect(hasTouchHeight(buttonByText(target, language.utility.stop))).toBe(true)
    })

    test('T14 Continue is 44 px tall on the tool-round limit row', async () => {
        const target = await openSheet()
        const first = await ask(target, 'hello')
        first.arg.toolLoop!.capped = true
        first.resolve({ type: 'fail', result: 'limit' })
        await settle()
        expect(hasTouchHeight(buttonByText(target, language.iris.continue))).toBe(true)
    })

    test('guard: the header starts with the 20 px sparkle before the title, and the title text is still Iris', async () => {
        const target = await openSheet()
        const header = target.querySelector('[data-part="modal-header"]') as HTMLElement
        const icon = header.firstElementChild as Element
        expect(icon.tagName.toLowerCase()).toBe('svg')
        expect(icon.getAttribute('width')).toBe('20')
        expect(icon.getAttribute('aria-hidden')).toBe('true')
        expect(icon.hasAttribute('data-part')).toBe(false)
        expect((target.querySelector('[data-part="modal-title"]') as HTMLElement).textContent).toBe('Iris')
    })

    test('U2 the plugin notice is an info line: at least 4.5:1 text in both schemes, no red rule, a leading hidden glyph and a direct text node', async () => {
        DBState.db = database('pluginmodel:::probe')
        const target = await openSheet()
        const notice = textPart(target, language.iris.pluginModelNoTools)
        for (const values of SCHEMES) {
            expect(textRatio(values, notice), values.name).toBeGreaterThanOrEqual(4.5)
        }
        expect(paintOf(notice).sideColours).not.toContain('draculared')
        expect(notice.firstElementChild?.tagName.toLowerCase()).toBe('svg')
        expect(notice.firstElementChild?.getAttribute('aria-hidden')).toBe('true')
        expect(Array.from(notice.childNodes).some((node) => node.nodeType === 3 && node.textContent?.trim() === language.iris.pluginModelNoTools)).toBe(true)
    })

    test('guard: a notice keeps its text as a direct text node and gains only a leading alert glyph', async () => {
        DBState.db = database('plugin-model')
        const target = await openSheet()
        const notice = textPart(target, language.iris.unsupportedModel)
        expect(notice.firstElementChild?.tagName.toLowerCase()).toBe('svg')
        expect(notice.firstElementChild?.getAttribute('aria-hidden')).toBe('true')
        expect(Array.from(notice.childNodes).some((node) => node.nodeType === 3 && node.textContent?.trim() === language.iris.unsupportedModel)).toBe(true)
    })
})

describe('T4 the list keeps its newest line when its box shrinks', () => {
    const metrics = { scrollHeight: 2000, clientHeight: 600, scrollTop: 1400 }
    const callbacks: Array<() => void> = []
    class StubResizeObserver {
        constructor(callback: () => void) { callbacks.push(callback) }
        observe() {}
        disconnect() {}
        unobserve() {}
    }
    const isList = (el: Element) => el.getAttribute('data-part') === 'modal-list'
    const originals = new Map<string, PropertyDescriptor | undefined>()

    beforeEach(() => {
        callbacks.length = 0
        Object.assign(metrics, { scrollHeight: 2000, clientHeight: 600, scrollTop: 1400 })
        vi.stubGlobal('ResizeObserver', StubResizeObserver)
        for (const prop of ['scrollHeight', 'clientHeight'] as const) {
            originals.set(prop, Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop))
            Object.defineProperty(HTMLElement.prototype, prop, { get(this: HTMLElement) { return isList(this) ? metrics[prop] : 0 }, configurable: true })
        }
        originals.set('scrollTop', Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'))
        Object.defineProperty(Element.prototype, 'scrollTop', {
            get(this: Element) { return isList(this) ? metrics.scrollTop : 0 },
            set(this: Element, value: number) { if (isList(this)) metrics.scrollTop = value },
            configurable: true,
        })
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        for (const prop of ['scrollHeight', 'clientHeight']) {
            const original = originals.get(prop)
            if (original) Object.defineProperty(HTMLElement.prototype, prop, original)
            else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[prop]
        }
        const top = originals.get('scrollTop')
        if (top) Object.defineProperty(Element.prototype, 'scrollTop', top)
        else delete (Element.prototype as unknown as Record<string, unknown>).scrollTop
    })

    test('T4 a list resting at its end is pinned to the new end after the box shrinks', async () => {
        const target = await openSheet()
        const list = target.querySelector('[data-part="modal-list"]') as HTMLElement
        expect(list).not.toBeNull()
        expect(callbacks.length).toBeGreaterThan(0)
        metrics.scrollTop = 1400
        metrics.clientHeight = 330
        for (const callback of callbacks) callback()
        expect(metrics.scrollTop).toBe(metrics.scrollHeight - metrics.clientHeight)
    })

    test('T4 a list the reader scrolled up stays where it is when the box shrinks', async () => {
        const target = await openSheet()
        const list = target.querySelector('[data-part="modal-list"]') as HTMLElement
        metrics.scrollTop = 300
        list.dispatchEvent(new Event('scroll'))
        metrics.clientHeight = 330
        for (const callback of callbacks) callback()
        expect(metrics.scrollTop).toBe(300)
    })
})