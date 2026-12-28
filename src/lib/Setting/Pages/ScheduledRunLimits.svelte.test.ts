// @vitest-environment jsdom

/**
 * The limits editor: the five fields with their range hints, the notes for stored values that are not valid, the read-only
 * editor of a state that cannot be read, the per-field refusal (`aria-invalid` and its description), Save passing what was
 * typed, Reset calling its command, and a refresh never replacing a field being edited.
 *
 * MOCKED: `alert` (a recording toast) and the two limit commands (scripted results). The editor, the copy lookups and the
 * shared button are real.
 *
 * Labels: (G) guard over a new component.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { CapNote, RunStateRead } from '../../../ts/process/utility/schedules/runCommands'

const mocks = vi.hoisted(() => ({ alertToast: vi.fn(), saveRunCaps: vi.fn(), resetRunCaps: vi.fn(), android: false }))
vi.mock('../../../ts/storage/tauriByteTransport', async (original) => ({
    ...(await original<typeof import('../../../ts/storage/tauriByteTransport')>()), isAndroidTransport: () => mocks.android,
}))
vi.mock('../../../ts/alert', () => ({ alertToast: mocks.alertToast }))
vi.mock('../../../ts/process/utility/schedules/runCommands', () => ({ saveRunCaps: mocks.saveRunCaps, resetRunCaps: mocks.resetRunCaps }))

import { language } from '../../../lang'
import { CAP_RANGES, type ScheduleCaps } from '../../../ts/process/utility/schedules/scheduleLedger'
import ScheduledRunLimits from './ScheduledRunLimits.svelte'

const text = language.scheduledRuns
const caps: ScheduleCaps = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 3, lateMinutes: 15 }
const NAMES = Object.keys(CAP_RANGES) as (keyof ScheduleCaps)[]
const mounted: Array<ReturnType<typeof mount>> = []

async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

function okState(extra: Partial<Extract<RunStateRead, { ok: true }>> = {}): RunStateRead {
    return {
        ok: true,
        switchOn: false,
        caps,
        capNotes: { replyTokens: null, minutes: null, runsPerDay: null, tokensPerDay: null, maxSchedules: null, lateMinutes: null },
        capsShape: 'object',
        dayUnreadable: false,
        views: new Map(),
        ...extra,
    }
}

async function open(state: RunStateRead): Promise<{ root: HTMLElement, onsaved: ReturnType<typeof vi.fn> }> {
    const onsaved = vi.fn()
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(ScheduledRunLimits, { target, props: { state, onsaved } }))
    await settle()
    return { root: target, onsaved }
}

const field = (root: ParentNode, name: keyof ScheduleCaps): HTMLInputElement => root.querySelector<HTMLInputElement>(`[data-testid="scheduled-runs-cap-${name}"]`)!

function type(root: ParentNode, name: keyof ScheduleCaps, value: string): void {
    const input = field(root, name)
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

function press(root: ParentNode, label: string): void {
    const found = [...root.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === label)
    if (!found) throw new Error(`no button ${label}`)
    found.click()
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.android = false
    mocks.saveRunCaps.mockResolvedValue({ ok: true })
    mocks.resetRunCaps.mockResolvedValue({ ok: true })
})

afterEach(() => {
    for (const component of mounted.splice(0)) unmount(component)
    document.body.replaceChildren()
})

describe('the fields', () => {
    test('T-W3 the fields show the stored values, their labels and their ranges, in a disclosure collapsed by default', async () => {
        const { root } = await open(okState())
        expect(root.querySelector('details')?.hasAttribute('open')).toBe(false)
        expect(root.querySelector('summary')?.textContent).toBe(text.limitsTitle)
        for (const name of NAMES) {
            const input = field(root, name)
            expect(input.value).toBe(String(caps[name]))
            expect(input.min).toBe('0')
            expect(input.max).toBe('')
            expect(root.querySelector(`label[for="${input.id}"]`)?.textContent).toBe(
                { replyTokens: text.capReplyTokens, minutes: text.capMinutes, runsPerDay: text.capRunsPerDay, tokensPerDay: text.capTokensPerDay, maxSchedules: text.capMaxSchedules, lateMinutes: text.capLateMinutes }[name],
            )
            const hint = root.querySelector(`#${input.getAttribute('aria-describedby')!.split(' ')[0]}`)!
            expect(hint.textContent).toContain(text.capRange(CAP_RANGES[name].min))
        }
    })

    test('T-W3 a stored value that is not a number or was clamped shows its note', async () => {
        const { root } = await open(okState({ capNotes: { replyTokens: 'default', minutes: 'clamped' as CapNote, runsPerDay: null, tokensPerDay: null, maxSchedules: null, lateMinutes: null } }))
        const hintOf = (name: keyof ScheduleCaps) => root.querySelector(`#${field(root, name).getAttribute('aria-describedby')!.split(' ')[0]}`)!.textContent
        expect(hintOf('replyTokens')).toContain(text.capStoredDefault)
        expect(hintOf('minutes')).toContain(text.capStoredClamped)
        expect(hintOf('runsPerDay')).not.toContain(text.capStoredDefault)
    })

    test('the cost note is always there, and a field says what 0 means only while it holds 0', async () => {
        const { root } = await open(okState())
        const hintOf = (name: keyof ScheduleCaps) => root.querySelector(`#${field(root, name).getAttribute('aria-describedby')!.split(' ')[0]}`)!.textContent
        expect(root.querySelector('[data-testid="scheduled-runs-limits-note"]')?.textContent).toBe(text.limitsNote)
        expect(hintOf('minutes')).not.toContain(text.capMinutesOff('15 minutes'))
        type(root, 'minutes', '0')
        type(root, 'replyTokens', '0')
        expect(hintOf('minutes')).toContain(text.capMinutesOff('15 minutes'))
        expect(hintOf('minutes')).not.toContain(text.capMinutesAndroid)
        expect(hintOf('replyTokens')).toContain(text.capReplyTokensOff)
        type(root, 'minutes', '')
        expect(hintOf('minutes')).not.toContain(text.capMinutesOff('15 minutes'))
    })

    test('the late start says what it means, shows a longer time in days and hours, and the texts beside it name the time in the field', async () => {
        const { root } = await open(okState())
        const hintOf = (name: keyof ScheduleCaps) => root.querySelector(`#${field(root, name).getAttribute('aria-describedby')!.split(' ')[0]}`)!.textContent
        type(root, 'minutes', '0')
        expect(hintOf('lateMinutes')).toContain(text.capLateNote)
        expect(hintOf('lateMinutes')).not.toContain(' = ')
        type(root, 'lateMinutes', '1500')
        expect(hintOf('lateMinutes')).toContain(text.capLateTime(1500, '1 day 1 hour'))
        expect(hintOf('minutes')).toContain(text.capMinutesOff('1 day 1 hour'))
        type(root, 'lateMinutes', '0')
        expect(hintOf('minutes')).toContain(text.capMinutesOffNoLate)
        type(root, 'lateMinutes', '2.5')
        expect(hintOf('minutes')).toContain(text.capMinutesOff('15 minutes'))
    })

    test('the reply length says the summary can be longer, while the limit is on', async () => {
        const { root } = await open(okState())
        const hintOf = (name: keyof ScheduleCaps) => root.querySelector(`#${field(root, name).getAttribute('aria-describedby')!.split(' ')[0]}`)!.textContent
        expect(hintOf('replyTokens')).toContain(text.capReplyTokensSummary)
        expect(hintOf('minutes')).not.toContain(text.capReplyTokensSummary)
        type(root, 'replyTokens', '0')
        expect(hintOf('replyTokens')).not.toContain(text.capReplyTokensSummary)
    })

    test('on Android the time field names the bound of background runs', async () => {
        mocks.android = true
        const { root } = await open(okState())
        expect(root.textContent).toContain(text.capMinutesAndroid)
    })

    test('T-W3 a state that is not ok shows the defaults read-only, with no Save and no Reset', async () => {
        const { root } = await open({ ok: false, reason: 'unreadable' })
        expect(NAMES.every((name) => field(root, name).readOnly)).toBe(true)
        expect(root.querySelectorAll('button')).toHaveLength(0)
    })

    test('T-W3 limits that are stored but unreadable show the note, the defaults, and no Save or Reset', async () => {
        const { root } = await open(okState({ capsShape: 'unreadable' }))
        expect(root.querySelector('[data-testid="scheduled-runs-caps-unreadable"]')?.textContent).toBe(text.capsUnreadableNote)
        expect(root.querySelectorAll('button')).toHaveLength(0)
    })
})

describe('Save and Reset', () => {
    test('T-W3 Save passes the five numbers as typed, then toasts and reports', async () => {
        const { root, onsaved } = await open(okState())
        type(root, 'runsPerDay', '12')
        press(root, text.limitsSave)
        await settle()
        expect(mocks.saveRunCaps).toHaveBeenCalledWith({ ...caps, runsPerDay: 12 })
        expect(mocks.alertToast).toHaveBeenCalledWith(text.limitsSaved)
        expect(onsaved).toHaveBeenCalledTimes(1)
    })

    test('T-W3 an empty field reaches the command as not a number', async () => {
        const { root } = await open(okState())
        type(root, 'minutes', '')
        press(root, text.limitsSave)
        await settle()
        expect(Number.isNaN(mocks.saveRunCaps.mock.calls[0][0].minutes)).toBe(true)
    })

    test('T-W3 a refused field is marked invalid and described, and the others are not', async () => {
        mocks.saveRunCaps.mockResolvedValue({ ok: false, reason: 'caps-invalid', fields: ['minutes'] })
        const { root } = await open(okState())
        type(root, 'minutes', '9999')
        press(root, text.limitsSave)
        await settle()
        const bad = field(root, 'minutes')
        expect(bad.getAttribute('aria-invalid')).toBe('true')
        const ids = bad.getAttribute('aria-describedby')!.split(' ')
        const message = root.querySelector(`#${ids[1]}`)
        expect(message?.textContent).toBe(text.capInvalid(CAP_RANGES.minutes.min))
        expect(field(root, 'replyTokens').getAttribute('aria-invalid')).toBeNull()
        expect(root.querySelector('[role="alert"]')?.textContent).toBe(text.failCapsInvalid)
        expect(bad.value).toBe('9999')
        expect(mocks.alertToast).not.toHaveBeenCalled()
    })

    test('T-W3 another refusal shows its own message', async () => {
        mocks.saveRunCaps.mockResolvedValue({ ok: false, reason: 'sealed' })
        const { root } = await open(okState())
        press(root, text.limitsSave)
        await settle()
        expect(root.querySelector('[role="alert"]')?.textContent).toBe(text.failSealed)
    })

    test('T-W3 Reset calls its command, toasts and reports', async () => {
        const { root, onsaved } = await open(okState())
        press(root, text.limitsReset)
        await settle()
        expect(mocks.resetRunCaps).toHaveBeenCalledTimes(1)
        expect(mocks.saveRunCaps).not.toHaveBeenCalled()
        expect(onsaved).toHaveBeenCalledTimes(1)
    })

    test('T-W3 a throwing command shows the generic message', async () => {
        mocks.resetRunCaps.mockRejectedValue(new Error('boom'))
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const { root } = await open(okState())
        press(root, text.limitsReset)
        await settle()
        expect(root.querySelector('[role="alert"]')?.textContent).toBe(text.failGeneric)
    })

    test('T-W3 (E3) a refresh with new limits never replaces a field being edited, and fills the untouched ones', async () => {
        const props = $state<{ state: RunStateRead }>({ state: okState() })
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push(mount(ScheduledRunLimits, { target, props }))
        await settle()
        type(target, 'runsPerDay', '12')
        props.state = okState({ caps: { ...caps, runsPerDay: 40, minutes: 9 } })
        await settle()
        expect(field(target, 'runsPerDay').value).toBe('12')
        expect(field(target, 'minutes').value).toBe(String(caps.minutes))
    })

    test('T-W3 a refresh with new limits fills the fields when nothing was typed', async () => {
        const props = $state<{ state: RunStateRead }>({ state: okState() })
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push(mount(ScheduledRunLimits, { target, props }))
        await settle()
        props.state = okState({ caps: { ...caps, runsPerDay: 40 } })
        await settle()
        expect(field(target, 'runsPerDay').value).toBe('40')
    })

    test('T-W3 a second press while a save is pending starts nothing', async () => {
        let release: (value: { ok: true }) => void = () => {}
        mocks.saveRunCaps.mockReturnValue(new Promise((resolve) => { release = resolve }))
        const { root } = await open(okState())
        press(root, text.limitsSave)
        press(root, text.limitsSave)
        await settle()
        expect(mocks.saveRunCaps).toHaveBeenCalledTimes(1)
        release({ ok: true })
        await settle()
    })
})
