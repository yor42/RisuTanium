// @vitest-environment jsdom
/**
 * A field with `colourPending` shows plain text first: no overlay element, a visible textarea, and no overlay or check
 * timer until the prop clears or the field is focused or revealed. Everything else about the field is unchanged.
 * MOCKED: the language table, the page database, the studio screen and the back layers; the colouring and the checker
 * are the real ones, wrapped so a test can count their runs.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { setLowPower } from '../../ts/chatShell/motionPrefs.svelte'
import type { StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
import type { LongTextWritePort } from '../../ts/studio/longText/fieldWrite'
import { checkCbs } from '../../ts/studio/longText/cbsCheck'
import { tokenSpans, WINDOW_LIMIT } from '../../ts/studio/longText/highlightSpans'
import { createMacroIndex, type MacroEntry } from '../../ts/studio/longText/macroIndex'
import { setMacroIndexForTests } from '../../ts/studio/longText/macroIndexService'
import LongTextField from './LongTextField.svelte'

vi.mock('../../lang', async () => {
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    const base = helpers.studioLanguageMock()
    const own: Record<string, unknown> = { ltProblemCount: (n: number) => `ltProblemCount(${n})` }
    return { language: new Proxy(base, { get: (target, key) => typeof key === 'string' && key in own ? own[key] : Reflect.get(target, key) }) }
})
vi.mock('../../ts/stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('../../ts/studio/studioScreen.svelte', () => ({ studioScreen: { layout: 'wide' } }))
vi.mock('../../ts/studio/studioBack.svelte', () => ({ registerStudioBackLayer: () => {} }))
vi.mock('../../ts/studio/longText/highlightSpans', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../ts/studio/longText/highlightSpans')>()
    return { ...actual, tokenSpans: vi.fn(actual.tokenSpans) }
})
vi.mock('../../ts/studio/longText/cbsCheck', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../ts/studio/longText/cbsCheck')>()
    return { ...actual, checkCbs: vi.fn(actual.checkCbs) }
})

interface FieldExports {
    reveal(start: number, end: number, refocus?: HTMLElement | null): void
}

const flag = $state({ pending: true })
let mounted: ReturnType<typeof mount>[] = []
let hosts: HTMLElement[] = []

function portOf(owner: { value: string }): LongTextWritePort {
    return {
        read: () => owner.value,
        write: (value) => { owner.value = value; return { ok: true } },
        closeStep: () => {},
    }
}

// `pending` reads the shared flag, so a test flips it and the mounted field sees the new prop.
function mountField(owner: { value: string }, pending: 'flag' | 'default' | 'off' = 'flag'): { area: HTMLTextAreaElement, host: HTMLElement, exported: FieldExports } {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const props = {
        port: portOf(owner),
        part: 'studio-form-desc',
        kind: 'desc' as const,
        mode: 'cbs' as const,
        editable: true,
        busy: false,
        fieldClass: 'w-full',
        cbsAssist: false,
        onresult: (_result: StudioResult | null) => {},
    }
    const withPending = pending === 'default'
        ? props
        : Object.defineProperty(props, 'colourPending', { enumerable: true, get: () => pending === 'flag' ? flag.pending : false })
    const app = mount(LongTextField, { target: host, props: withPending })
    mounted.push(app)
    hosts.push(host)
    flushSync()
    return { area: host.querySelector('textarea') as HTMLTextAreaElement, host, exported: app }
}

const overlayOf = (host: HTMLElement): HTMLElement | null => host.querySelector('[data-part="studio-lt-overlay"]')
const rowsOf = (host: HTMLElement): HTMLElement[] => Array.from(host.querySelectorAll<HTMLElement>('[data-part="studio-lt-problem-row"]'))
const countOf = (host: HTMLElement): HTMLElement | null => host.querySelector('[data-part="studio-lt-problem-count"]')
const updates = (): number => vi.mocked(tokenSpans).mock.calls.length
const checks = (): number => vi.mocked(checkCbs).mock.calls.length

async function advance(ms: number): Promise<void> {
    vi.advanceTimersByTime(ms)
    for (let turn = 0; turn < 6; turn += 1) await Promise.resolve()
    flushSync()
}

function typeInto(area: HTMLTextAreaElement, value: string): void {
    area.value = value
    area.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
}

function macroEntry(name: string): MacroEntry {
    return { name, aliases: [], summary: name, usage: null, docOnly: false, internalOnly: false, blockSyntax: name.startsWith('#') || name.startsWith(':'), deprecated: null }
}

const BASE_MOUNT_TIMEOUTS = 5
const TEXT = 'a {{char}} b'
const PROBLEM_TEXT = 'a\n{{#if x}}b'

beforeEach(() => {
    vi.mocked(tokenSpans).mockClear()
    vi.mocked(checkCbs).mockClear()
    setMacroIndexForTests(createMacroIndex(['char', 'user', 'getvar', '#if', ':else'].map(macroEntry)))
    flag.pending = true
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(async () => {
    setMacroIndexForTests(null)
    for (const app of mounted.splice(0)) await unmount(app)
    for (const host of hosts.splice(0)) host.remove()
    vi.useRealTimers()
    setLowPower(false)
    localStorage.clear()
})

describe('a pending field is plain until its colour is ready', () => {
    test('F1: no overlay, visible text and silent timers while pending; the flip mounts the overlay and spans arrive after the pause', async () => {
        const { area, host } = mountField({ value: TEXT })
        expect(overlayOf(host)).toBeNull()
        expect(area.style.color).not.toBe('transparent')
        expect(area.classList.contains('caret-textcolor')).toBe(false)
        await advance(300)
        expect(updates()).toBe(0)
        expect(checks()).toBe(0)
        flag.pending = false
        flushSync()
        expect(overlayOf(host)).not.toBeNull()
        expect(area.style.color).toBe('transparent')
        expect(area.classList.contains('caret-textcolor')).toBe(true)
        await advance(250)
        expect(updates()).toBeGreaterThan(0)
        expect(overlayOf(host)!.querySelectorAll('[data-kind="name"]').length).toBeGreaterThan(0)
    })

    test('F2: a flipped field draws exactly what an immediately mounted twin draws (compatibility guard)', async () => {
        const twin = mountField({ value: TEXT }, 'off')
        const pending = mountField({ value: TEXT })
        flag.pending = false
        flushSync()
        await advance(300)
        expect(overlayOf(pending.host)!.outerHTML).toBe(overlayOf(twin.host)!.outerHTML)
        expect(pending.area.className).toBe(twin.area.className)
        expect(pending.area.style.color).toBe(twin.area.style.color)
    })

    test('F3: without the prop the overlay draws at first render and the same timers start as for an explicit false (compatibility guard)', async () => {
        const timeouts = vi.spyOn(globalThis, 'setTimeout')
        const { area, host } = mountField({ value: TEXT }, 'default')
        expect(overlayOf(host)).not.toBeNull()
        expect(area.style.color).toBe('transparent')
        const defaultTimers = timeouts.mock.calls.length
        timeouts.mockClear()
        const explicit = mountField({ value: TEXT }, 'off')
        expect(explicit.area.style.color).toBe('transparent')
        expect(timeouts.mock.calls.length).toBe(defaultTimers)
        // The number of timers a never-pending field arms at mount; it must not grow with the prop.
        expect(defaultTimers).toBe(BASE_MOUNT_TIMEOUTS)
        await advance(250)
        expect(checks()).toBe(2)
    })

    test('F4: reveal colours a pending field at once even when no focus event fires', () => {
        const { area, host, exported } = mountField({ value: TEXT })
        area.focus = () => {}
        area.focus()
        expect(document.activeElement).not.toBe(area)
        flushSync()
        expect(overlayOf(host)).toBeNull()
        exported.reveal(0, 3)
        flushSync()
        expect(overlayOf(host)).not.toBeNull()
        expect(area.style.color).toBe('transparent')
        expect(area.selectionStart).toBe(0)
        expect(area.selectionEnd).toBe(3)
    })

    test('F4b: a focus event colours a pending field at once', () => {
        const { area, host } = mountField({ value: TEXT })
        expect(overlayOf(host)).toBeNull()
        area.dispatchEvent(new FocusEvent('focus'))
        flushSync()
        expect(overlayOf(host)).not.toBeNull()
    })

    test('F5: a pending field with a checker problem shows no count, rows or problems id until the flip and the pause', async () => {
        const { area, host } = mountField({ value: PROBLEM_TEXT })
        await advance(300)
        expect(countOf(host)).toBeNull()
        expect(rowsOf(host)).toHaveLength(0)
        expect(checks()).toBe(0)
        expect((area.getAttribute('aria-describedby') ?? '').includes('-problems')).toBe(false)
        flag.pending = false
        flushSync()
        await advance(249)
        expect(countOf(host)).toBeNull()
        await advance(1)
        expect(countOf(host)).not.toBeNull()
        expect(rowsOf(host)).toHaveLength(1)
        expect(area.getAttribute('aria-describedby')?.split(' ')).toContain(countOf(host)!.id)
    })

    test('F6: in low power the flip draws no spans, keeps the overlay off and still delivers the problem rows', async () => {
        setLowPower(true)
        const { host } = mountField({ value: PROBLEM_TEXT })
        await advance(300)
        expect(checks()).toBe(0)
        flag.pending = false
        flushSync()
        await advance(250)
        expect(overlayOf(host)!.getAttribute('data-overlay')).toBe('off')
        expect(updates()).toBe(0)
        expect(rowsOf(host)).toHaveLength(1)
    })

    test('F7: a typed edit and a programmatic value change touch no overlay or check timer while pending', async () => {
        const owner = $state({ value: TEXT })
        const { area } = mountField(owner)
        typeInto(area, `${TEXT} x`)
        await advance(300)
        expect(updates()).toBe(0)
        expect(checks()).toBe(0)
        owner.value = PROBLEM_TEXT
        flushSync()
        await advance(300)
        expect(area.value).toBe(PROBLEM_TEXT)
        expect(updates()).toBe(0)
        expect(checks()).toBe(0)
    })

    test('F8: a scroll of a pending long text touches no overlay timer', async () => {
        const { area } = mountField({ value: 'a'.repeat(WINDOW_LIMIT + 10) })
        area.dispatchEvent(new Event('scroll'))
        await advance(300)
        expect(updates()).toBe(0)
    })

    test('F9: a pending field that is flipped later keeps its text and its textarea node', async () => {
        const { area, host } = mountField({ value: TEXT })
        area.dispatchEvent(new FocusEvent('focus'))
        flushSync()
        expect(host.querySelector('textarea')).toBe(area)
        expect(area.value).toBe(TEXT)
    })
})
