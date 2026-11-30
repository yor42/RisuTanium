// @vitest-environment jsdom
/**
 * The display-only `cbsAssist` prop of the long-text field. Off, the field is plain code: no token chip and no count
 * request, no `{ }` button, no Ctrl+Shift+Space sheet and no `{{` picker, in the field and in its focus layer. It changes no
 * write path. On is the default, and every cell of it is the field as it was before the prop.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
import type { LongTextWritePort } from '../../ts/studio/longText/fieldWrite'
import { createMacroIndex, type MacroEntry } from '../../ts/studio/longText/macroIndex'
import { setMacroIndexForTests } from '../../ts/studio/longText/macroIndexService'
import { setTokenCounterForTests } from '../../ts/studio/longText/tokenService'
import LongTextField from './LongTextField.svelte'

// A language table that answers every key with the key, so the real locale and what it imports stay out of the test.
vi.mock('../../lang', async () => {
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    const base = helpers.studioLanguageMock()
    const withArguments = (key: string) => (...args: (string | number)[]) => `${key}(${args.join(',')})`
    const own: Record<string, unknown> = {}
    for (const key of ['ltTokens', 'ltTokensEst', 'ltTokEstOnline', 'ltTokEstUnavailable', 'ltTokEstError', 'ltProblemCount', 'ltProblemsShowAll', 'ltProblemLine', 'ltProblemFix', 'cbsUnclosed', 'cbsStrayBlockClose', 'cbsNotABlock', 'ltMacroMatches', 'ltTokensVaries']) own[key] = withArguments(key)
    own.ltMacroRows = new Proxy({}, { get: (_target, id) => typeof id === 'string' ? `row:${id}` : undefined })
    return { language: new Proxy(base, { get: (target, key) => typeof key === 'string' && key in own ? own[key] : Reflect.get(target, key) }) }
})
vi.mock('../../ts/stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('../../ts/studio/studioScreen.svelte', () => ({ studioScreen: { layout: 'wide' }, setStudioNotice: vi.fn() }))
vi.mock('../../ts/studio/studioBack.svelte', () => ({ registerStudioBackLayer: () => {} }))

interface Fixture {
    owner: { value: string }
    writes: string[]
    results: (StudioResult | null)[]
    port: LongTextWritePort
}

function fixture(stored: string): Fixture {
    const owner = $state({ value: stored })
    const writes: string[] = []
    return {
        owner,
        writes,
        results: [],
        port: {
            read: () => owner.value,
            write: (value) => {
                writes.push(value)
                owner.value = value
                return { ok: true }
            },
            closeStep: () => {},
        },
    }
}

let mounted: ReturnType<typeof mount>[] = []
let hosts: HTMLElement[] = []

// `cbsAssist` is left out of the props when the cell is about the default.
function mountField(fix: Fixture, cbsAssist?: boolean): { area: HTMLTextAreaElement, host: HTMLElement } {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = mount(LongTextField, {
        target: host,
        props: {
            port: fix.port,
            part: 'studio-lt-test-field',
            label: 'Field',
            kind: 'advanced',
            mode: 'cbs',
            editable: true,
            busy: false,
            fieldClass: 'w-full',
            ...(cbsAssist === undefined ? {} : { cbsAssist }),
            onresult: (result: StudioResult | null) => fix.results.push(result),
        },
    })
    mounted.push(app)
    hosts.push(host)
    flushSync()
    return { area: host.querySelector('textarea[data-part="studio-lt-test-field"]') as HTMLTextAreaElement, host }
}

const tokenRequests: { key: string, text: string }[] = []

function macroEntry(name: string): MacroEntry {
    return { name, aliases: [], summary: name, usage: null, docOnly: false, internalOnly: false, blockSyntax: name.startsWith('#') || name.startsWith(':'), deprecated: null }
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    setMacroIndexForTests(createMacroIndex(['char', 'user', 'getvar', '#if', ':else'].map(macroEntry)))
    tokenRequests.length = 0
    setTokenCounterForTests({
        request: async (key, text) => {
            tokenRequests.push({ key, text })
            return { kind: 'app-count', count: text.length, tokenizer: 'o200k_base', model: 'M' }
        },
    })
})

afterEach(async () => {
    setTokenCounterForTests(null)
    setMacroIndexForTests(null)
    for (const app of mounted.splice(0)) await unmount(app)
    for (const host of hosts.splice(0)) host.remove()
    vi.useRealTimers()
})

async function settle(): Promise<void> {
    for (let turn = 0; turn < 6; turn += 1) await Promise.resolve()
    flushSync()
}

async function advance(ms: number): Promise<void> {
    vi.advanceTimersByTime(ms)
    await settle()
}

function typeInto(area: HTMLTextAreaElement, value: string): void {
    area.value = value
    area.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    flushSync()
}

function keyOn(target: HTMLElement, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(event)
    flushSync()
    return event
}

const SHEET_KEY = { code: 'Space', ctrlKey: true, shiftKey: true } as const
const chipOf = (scope: ParentNode): Element | null => scope.querySelector('[data-part="studio-lt-tokens"]')
const bracesOf = (scope: ParentNode): HTMLButtonElement | null => scope.querySelector('[data-part="studio-lt-braces"]')
const sheetOf = (scope: ParentNode): Element | null => scope.querySelector('[role="dialog"][aria-modal="true"]:not([data-part="studio-lt-focus-layer"])')
const pickerOf = (scope: ParentNode): Element | null => scope.querySelector('[data-part="studio-lt-picker"]')
const layerOf = (): HTMLElement | null => document.querySelector('[data-part="studio-lt-focus-layer"]')

// Opens the focus layer from the field's own key and returns the layer.
function openLayer(area: HTMLTextAreaElement): HTMLElement {
    keyOn(area, 'e', { ctrlKey: true })
    const layer = layerOf()
    if (layer === null) throw new Error('the focus layer did not open')
    return layer
}

async function openPicker(area: HTMLTextAreaElement): Promise<void> {
    area.focus()
    typeInto(area, '{{')
    await settle()
}

describe('T-LT1: without the prop the field is as it was', () => {
    test('the chip counts a focused field, and the braces button and its shortcut open the sheet', async () => {
        const { area, host } = mountField(fixture('abcde'))
        area.focus()
        await advance(500)
        expect(tokenRequests).toEqual([{ key: expect.any(String), text: 'abcde' }])
        expect(chipOf(host)).not.toBeNull()
        expect(area.getAttribute('aria-describedby') ?? '').toContain('-tokens')
        const braces = bracesOf(host) as HTMLButtonElement
        braces.click()
        flushSync()
        expect(sheetOf(host)).not.toBeNull()
    })

    test('Ctrl+Shift+Space opens the sheet', () => {
        const { area, host } = mountField(fixture('abcd'))
        area.focus()
        expect(keyOn(area, ' ', SHEET_KEY).defaultPrevented).toBe(true)
        expect(sheetOf(host)).not.toBeNull()
    })

    test('typing {{ opens the macro picker', async () => {
        const { area, host } = mountField(fixture(''))
        await openPicker(area)
        expect(pickerOf(host)).not.toBeNull()
    })

    test('the focus layer nested field has the chip and the braces button', () => {
        const { area } = mountField(fixture('abcd'))
        const layer = openLayer(area)
        expect(bracesOf(layer)).not.toBeNull()
        expect(chipOf(layer)).not.toBeNull()
    })

    test('an explicit true is the default', async () => {
        const { area, host } = mountField(fixture('abcde'), true)
        area.focus()
        await advance(500)
        expect(tokenRequests).toHaveLength(1)
        expect(chipOf(host)).not.toBeNull()
        expect(bracesOf(host)).not.toBeNull()
    })
})

describe('T-LT2: cbsAssist off removes every CBS assist', () => {
    test('no chip, no count request and no describedby id for the chip', async () => {
        const { area, host } = mountField(fixture('abcde'), false)
        area.focus()
        await advance(2000)
        expect(chipOf(host)).toBeNull()
        expect(host.querySelector('[data-part="studio-lt-tokens-info"]')).toBeNull()
        expect(tokenRequests).toEqual([])
        expect(area.getAttribute('aria-describedby') ?? '').not.toContain('-tokens')
    })

    test('a blur and a refocus request no count either', async () => {
        const { area } = mountField(fixture('abcde'), false)
        area.focus()
        area.blur()
        area.focus()
        await advance(2000)
        expect(tokenRequests).toEqual([])
    })

    test('no braces button, and Ctrl+Shift+Space opens no sheet and is not taken', () => {
        const { area, host } = mountField(fixture('abcd'), false)
        area.focus()
        expect(bracesOf(host)).toBeNull()
        expect(keyOn(area, ' ', SHEET_KEY).defaultPrevented).toBe(false)
        expect(sheetOf(host)).toBeNull()
    })

    test('typing {{ opens no picker', async () => {
        const { area, host } = mountField(fixture(''), false)
        await openPicker(area)
        expect(pickerOf(host)).toBeNull()
        expect(pickerOf(document.body)).toBeNull()
    })

    test('the focus layer nested field shows none of the three either', async () => {
        const { area } = mountField(fixture('abcd'), false)
        const layer = openLayer(area)
        const nested = layer.querySelector('[data-part="studio-lt-focus-input"]') as HTMLTextAreaElement
        expect(nested).not.toBeNull()
        expect(bracesOf(layer)).toBeNull()
        expect(chipOf(layer)).toBeNull()
        nested.focus()
        await advance(2000)
        expect(tokenRequests).toEqual([])
        expect(keyOn(nested, ' ', SHEET_KEY).defaultPrevented).toBe(false)
        expect(sheetOf(layer)).toBeNull()
        typeInto(nested, '{{')
        await settle()
        expect(pickerOf(document.body)).toBeNull()
    })

    test('the Find button takes the right edge in place of the chip', () => {
        const off = mountField(fixture('x'), false)
        expect(off.host.querySelector('[data-part="studio-lt-find"]')?.classList.contains('ms-auto')).toBe(true)
        const on = mountField(fixture('x'))
        expect(on.host.querySelector('[data-part="studio-lt-find"]')?.classList.contains('ms-auto')).toBe(false)
    })
})

describe('T-LT3: cbsAssist off changes no write path', () => {
    test('typing writes once per input, with the same result as without the prop', () => {
        const plain = fixture('a')
        const off = fixture('a')
        const a = mountField(plain)
        const b = mountField(off, false)
        for (const area of [a.area, b.area]) {
            typeInto(area, 'ab')
            typeInto(area, 'abc')
        }
        expect(off.writes).toEqual(['ab', 'abc'])
        expect(off.writes).toEqual(plain.writes)
        expect(off.results).toEqual(plain.results)
        expect(off.results).toEqual([{ ok: true }, { ok: true }])
    })

    test('find and the focus layer still open', () => {
        const { area, host } = mountField(fixture('abcd'), false)
        expect(host.querySelector('[data-part="studio-lt-find"]')).not.toBeNull()
        expect(host.querySelector('[data-part="studio-lt-focus"]')).not.toBeNull()
        ;(host.querySelector('[data-part="studio-lt-find"]') as HTMLButtonElement).click()
        flushSync()
        expect(layerOf()).not.toBeNull()
        expect(area.isConnected).toBe(true)
    })

    test('a write made in the focus layer reaches the same port', () => {
        const fix = fixture('abcd')
        const { area } = mountField(fix, false)
        const layer = openLayer(area)
        typeInto(layer.querySelector('[data-part="studio-lt-focus-input"]') as HTMLTextAreaElement, 'abcdX')
        expect(fix.writes).toEqual(['abcdX'])
    })
})
