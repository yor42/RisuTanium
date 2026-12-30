// @vitest-environment jsdom

/**
 * The Reminders page: sections by derived state, the shown fields, the actions and what each one calls, Dismiss all with the
 * confirmed count (and the changed-count round), the switch, the cannot-notify and unreadable notes, and the absence of any
 * Pause control.
 *
 * MOCKED: `stores.svelte` (a plain reactive `DBState`), `alert`, the reminder commands (recorded calls, scripted results), the
 * ledger store subscription, `canNotify`, the notification permission, the platform flags and the saved-conversation lookup.
 * The page, the copy lookups, the shared inputs and the editor are real.
 *
 * Labels: (G) guard over a new component; the mutants in the stage report name which row each kills.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../ts/storage/database.svelte'
import type { RemindListEntry, RemindListing } from '../../../ts/process/utility/schedules/remindCommands'
import type { RemindCanNotify, RemindDerived } from '../../../ts/process/utility/schedules/remindDue'
import type { ScheduleView } from '../../../ts/process/utility/schedules/scheduleList'

vi.mock(import('../../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('../../../ts/stores.svelte')
})

const mocks = vi.hoisted(() => ({
    alertConfirm: vi.fn(async (_message: string) => true),
    alertToast: vi.fn(),
    listRemind: vi.fn(),
    countMissed: vi.fn(),
    dismissAllMissed: vi.fn(),
    dismissRemind: vi.fn(),
    deleteRemind: vi.fn(),
    turnOnAgain: vi.fn(),
    setSwitch: vi.fn(),
    createRemind: vi.fn(),
    editRemind: vi.fn(),
    canNotify: vi.fn(),
    status: { value: 'granted' as string },
    requestNotifications: vi.fn(async () => 'granted'),
    platform: { isNodeServer: false, isMobile: false },
    saved: new Map<string, { record: { title: string } }>(),
    changeListeners: [] as Array<() => void>,
    android: false,
    openSettings: vi.fn(),
    readBatteryExempt: vi.fn(async (): Promise<boolean | null> => null),
    openBatterySettings: vi.fn(() => true),
    askAboutBattery: vi.fn(async () => {}),
}))

vi.mock('../../../ts/android/batteryHost', () => ({ readBatteryExempt: mocks.readBatteryExempt, openBatterySettings: mocks.openBatterySettings }))
vi.mock('../../../ts/process/utility/schedules/batteryNotice', () => ({ askAboutBattery: mocks.askAboutBattery }))

vi.mock('../../../ts/android/remindHost', () => ({ isAndroidPage: () => mocks.android }))
vi.mock('../../../ts/android/replyNotifications.svelte', () => ({ openNotificationSettings: mocks.openSettings }))

vi.mock('../../../ts/alert', () => ({ alertConfirm: mocks.alertConfirm, alertToast: mocks.alertToast }))
vi.mock('../../../ts/process/utility/schedules/remindCommands', () => ({
    listRemind: mocks.listRemind,
    countMissed: mocks.countMissed,
    dismissAllMissed: mocks.dismissAllMissed,
    dismissRemind: mocks.dismissRemind,
    deleteRemind: mocks.deleteRemind,
    turnOnAgain: mocks.turnOnAgain,
    setSwitch: mocks.setSwitch,
    createRemind: mocks.createRemind,
    editRemind: mocks.editRemind,
}))
vi.mock('../../../ts/process/utility/schedules/remindStore', () => ({
    subscribeRemindChanges: (listener: () => void) => {
        mocks.changeListeners.push(listener)
        return () => { mocks.changeListeners.splice(mocks.changeListeners.indexOf(listener), 1) }
    },
}))
vi.mock('../../../ts/process/utility/schedules/pageCanNotify', () => ({ canNotify: mocks.canNotify }))
vi.mock('../../../ts/gui/notificationPermission', () => ({
    readNotificationStatus: () => mocks.status.value,
    requestNotifications: mocks.requestNotifications,
}))
vi.mock('../../../ts/platform', () => ({
    get isNodeServer() { return mocks.platform.isNodeServer },
    get isMobile() { return mocks.platform.isMobile },
}))
vi.mock('../../../ts/process/utility/conversations/conversationStore', () => ({
    getSavedConversation: (id: string) => mocks.saved.get(id),
}))
vi.mock('./ScheduledRunsSection.svelte', () => ({
    default: (_anchor: unknown) => {},
}))

import { language } from '../../../lang'
import { REMIND_MISSED_REASONS } from '../../../ts/process/utility/schedules/remindLedger'
import { onRescanRequest, requestRescan, resetRemindRuntimeForTests } from '../../../ts/process/utility/schedules/remindRuntime'
import { DBState } from '../../../ts/stores.svelte'
import RemindersSettings from './RemindersSettings.svelte'

const text = language.reminders
const mounted: Array<ReturnType<typeof mount>> = []

function view(index: number, status: 'readable' | 'inert' | 'unreadable' = 'readable'): ScheduleView {
    return status === 'unreadable' ? { status, raw: 'x', index } : { status, raw: { index } as never, index, envelope: {} as never }
}

function item(id: string, derived: RemindDerived, options: { conversationId?: string, zone?: string, status?: 'readable' | 'inert' | 'unreadable', date?: string, h?: number, m?: number } = {}): RemindListEntry {
    const status = options.status ?? 'readable'
    const fields = status === 'unreadable' ? null : {
        id, conversationId: options.conversationId ?? 'conv-1', date: options.date ?? '2026-12-25', h: options.h ?? 9, m: options.m ?? 30,
        zone: options.zone, text: `text ${id}`, slot: '2026-12-25T09:30', updatedAt: 1,
    }
    return { view: view(Number(id.replace(/\D/g, '')) || 0, status), fields, derived }
}

function listing(entries: RemindListEntry[], extra: Partial<RemindListing> = {}): RemindListing {
    return {
        entries,
        snapshot: { mode: 'ok', arms: {}, ledger: {}, notify: null } as never,
        switchOn: true,
        ledgerUnreadable: false,
        ...extra,
    }
}

const upcoming = (instant = 100): RemindDerived => ({ kind: 'upcoming', instant, remindersOff: false, notificationsOff: false })
const missed = (reason: string | null = null, cause: 'recorded' | 'not-armed' | 'not-open' | 'cannot-notify' = 'recorded'): RemindDerived => ({ kind: 'missed', instant: 50, cause, reason })

async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

async function render(entries: RemindListEntry[], extra: Partial<RemindListing> = {}, notify: RemindCanNotify = { ok: true }): Promise<HTMLElement> {
    mocks.listRemind.mockResolvedValue(listing(entries, extra))
    mocks.canNotify.mockReturnValue(notify)
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(RemindersSettings, { target }))
    await settle()
    return target
}

function buttons(root: ParentNode): HTMLButtonElement[] {
    return [...root.querySelectorAll('button')]
}

function press(root: ParentNode, label: string, nth = 0): void {
    const found = buttons(root).filter((candidate) => candidate.textContent?.trim() === label)[nth]
    if (!found) throw new Error(`no button ${label}`)
    found.click()
}

const sectionOf = (root: HTMLElement, kind: string): HTMLElement | null => root.querySelector(`[data-testid="reminders-section-${kind}"]`)

beforeEach(() => {
    vi.clearAllMocks()
    resetRemindRuntimeForTests()
    DBState.db = { utilitySchedules: [] } as unknown as Database
    mocks.status.value = 'granted'
    mocks.platform.isNodeServer = false
    mocks.platform.isMobile = false
    mocks.saved.clear()
    mocks.saved.set('conv-1', { record: { title: 'Trip plan' } })
    mocks.changeListeners.length = 0
    mocks.alertConfirm.mockResolvedValue(true)
    mocks.countMissed.mockResolvedValue(0)
    for (const command of [mocks.dismissRemind, mocks.deleteRemind, mocks.turnOnAgain, mocks.setSwitch]) {
        command.mockResolvedValue({ ok: true })
    }
    mocks.dismissAllMissed.mockResolvedValue({ ok: true, deleted: 2 })
})

afterEach(() => {
    for (const component of mounted.splice(0)) unmount(component)
    document.body.replaceChildren()
})

describe('the page title', () => {
    test('T-R1 the h2 reads Reminders and scheduled runs, over an h3 Reminders heading', async () => {
        const root = await render([])
        expect(text.title).toBe('Reminders and scheduled runs')
        expect(root.querySelector('h2')?.textContent).toBe(text.title)
        expect(root.querySelector('h3')?.textContent).toBe(language.scheduledRuns.remindersHeading)
    })
})

describe('the Reminders page list', () => {
    test('each derived state lands in its own section, in the fixed order, with its fields', async () => {
        const root = await render([
            item('u1', upcoming()),
            item('n2', { kind: 'notified', instant: 10 }),
            item('m3', missed(REMIND_MISSED_REASONS.appNotOpen)),
            item('c4', { kind: 'needs-confirmation', instant: 20 }),
            item('l5', { kind: 'listed', instant: 30, reason: 'host' }),
            item('w6', { kind: 'newer' }, { status: 'inert' }),
            item('x7', { kind: 'unreadable' }, { status: 'unreadable' }),
        ])
        const order = [...root.querySelectorAll('[data-testid^="reminders-section-"]')].map((node) => node.getAttribute('data-testid'))
        expect(order).toEqual(['upcoming', 'notified', 'missed', 'needs-confirmation', 'listed', 'newer', 'unreadable'].map((kind) => `reminders-section-${kind}`))
        const upcomingSection = sectionOf(root, 'upcoming')!
        expect(upcomingSection.querySelector('h3')?.textContent).toBe(text.sectionUpcoming)
        expect(upcomingSection.querySelector('[data-testid="reminder-item-text"]')?.textContent).toBe('text u1')
        expect(upcomingSection.querySelector('[data-testid="reminder-item-conversation"]')?.textContent).toBe('Trip plan')
        expect(upcomingSection.querySelector('[data-testid="reminder-item-due"]')?.textContent).toContain('9:30')
        expect(sectionOf(root, 'needs-confirmation')!.querySelector('[data-testid="reminder-item-note"]')?.textContent).toBe(text.needsConfirmationNote)
        expect(sectionOf(root, 'listed')!.querySelector('[data-testid="reminder-item-note"]')?.textContent).toBe(text.listedHost)
        expect(sectionOf(root, 'newer')!.querySelector('[data-testid="reminder-item-note"]')?.textContent).toBe(text.newerNote)
        expect(sectionOf(root, 'unreadable')!.querySelector('[data-testid="reminder-item-note"]')?.textContent).toBe(text.unreadableNote)
    })

    test('a deleted conversation reads Conversation deleted', async () => {
        const root = await render([item('u1', upcoming(), { conversationId: 'gone' })])
        expect(root.querySelector('[data-testid="reminder-item-conversation"]')?.textContent).toBe(text.conversationDeleted)
    })

    test('the creation zone shows alone when it is this zone and as now HH:MM here when it differs', async () => {
        const here = Intl.DateTimeFormat().resolvedOptions().timeZone
        const same = await render([item('u1', upcoming(), { zone: here })])
        expect(same.querySelector('[data-testid="reminder-item-zone"]')?.textContent).toBe(text.madeIn(here))
        document.body.replaceChildren()
        const other = await render([item('u2', upcoming(), { zone: 'Pacific/Kiritimati' })])
        expect(other.querySelector('[data-testid="reminder-item-zone"]')?.textContent).toMatch(/^Made in Pacific\/Kiritimati, now .+ here$/)
    })

    test('a missed reminder names its reason', async () => {
        const root = await render([
            item('m1', missed(REMIND_MISSED_REASONS.appNotOpen)),
            item('m2', missed(null, 'not-armed')),
        ])
        const notes = [...sectionOf(root, 'missed')!.querySelectorAll('[data-testid="reminder-item-note"]')].map((node) => node.textContent)
        expect(notes).toContain(text.missedNotArmed)
        expect(notes).toContain(text.missedAppNotOpen)
        expect(notes.length).toBe(2)
    })

    test('no reminders shows the empty line, and no section', async () => {
        const root = await render([])
        expect(root.querySelector('[data-testid="reminders-empty"]')?.textContent).toBe(text.empty)
        expect(root.querySelector('[data-testid^="reminders-section-"]')).toBeNull()
    })

    test('the list is derived again when the device records change, a rescan is requested and the list changes', async () => {
        const root = await render([])
        expect(mocks.listRemind).toHaveBeenCalledTimes(1)
        mocks.changeListeners[0]()
        await settle()
        expect(mocks.listRemind).toHaveBeenCalledTimes(2)
        requestRescan()
        await settle()
        expect(mocks.listRemind).toHaveBeenCalledTimes(3)
        DBState.db.utilitySchedules = []
        await settle()
        expect(mocks.listRemind.mock.calls.length).toBeGreaterThanOrEqual(4)
        expect(root).toBeTruthy()
    })
})

describe('the notes of the page', () => {
    test('a host that cannot notify gives the listed-only note', async () => {
        const root = await render([], {}, { ok: false, reason: 'app' })
        expect(root.querySelector('[data-testid="reminders-cannot-notify"]')?.textContent).toBe(text.listedApp)
    })

    test('notifications turned off in the app give their note', async () => {
        const root = await render([], {}, { ok: true, denied: true })
        expect(root.querySelector('[data-testid="reminders-notifications-off"]')?.textContent).toBe(text.notificationsOffNote)
    })

    test('the missed-while-off count shows only when reminders were off', async () => {
        const quiet = await render([item('m1', missed(REMIND_MISSED_REASONS.appNotOpen))])
        expect(quiet.querySelector('[data-testid="reminders-missed-while-off"]')).toBeNull()
        document.body.replaceChildren()
        const off = await render([item('m1', missed(REMIND_MISSED_REASONS.remindersOff)), item('m2', missed(REMIND_MISSED_REASONS.remindersOff))])
        expect(off.querySelector('[data-testid="reminders-missed-while-off"]')?.textContent).toBe(text.missedWhileOff(2))
    })

    test('an unreadable ledger shows the banner', async () => {
        const root = await render([], { ledgerUnreadable: true })
        expect(root.querySelector('[data-testid="reminders-unreadable-banner"]')?.textContent).toBe(text.unreadableBanner)
    })

    test('an unreadable list container shows its banner', async () => {
        DBState.db = { utilitySchedules: 'broken' } as unknown as Database
        const root = await render([])
        expect(root.querySelector('[data-testid="reminders-list-banner"]')?.textContent).toBe(text.listUnreadableBanner)
    })
})

describe('Open notification settings', () => {
    afterEach(() => {
        mocks.android = false
    })

    const off = missed(REMIND_MISSED_REASONS.notificationsOff)
    const other = missed(REMIND_MISSED_REASONS.notDelivered)
    const opens = (root: ParentNode) => buttons(root).filter((button) => button.textContent?.trim() === text.openNotificationSettings)

    test('shows in the Android app beside the notifications-off note and on each item missed for it, and opens the settings', async () => {
        mocks.android = true
        mocks.openSettings.mockClear()
        const root = await render([item('m1', off), item('m2', other)], {}, { ok: true, denied: true })

        expect(opens(root)).toHaveLength(2)
        opens(root)[0].click()
        opens(root)[1].click()
        expect(mocks.openSettings).toHaveBeenCalledTimes(2)
    })

    test('shows nowhere for other misses when notifications are allowed', async () => {
        mocks.android = true
        const root = await render([item('m2', other)])

        expect(opens(root)).toHaveLength(0)
    })

    test('never shows outside the Android app', async () => {
        const root = await render([item('m1', off)], {}, { ok: true, denied: true })

        expect(opens(root)).toHaveLength(0)
    })
})

describe('Allow notifications', () => {
    const cannot: RemindCanNotify = { ok: false, reason: 'host' }

    test('shows on a secure desktop Node page whose status is default, and asks then rescans', async () => {
        mocks.platform.isNodeServer = true
        mocks.status.value = 'default'
        Object.defineProperty(globalThis, 'isSecureContext', { configurable: true, value: true })
        const root = await render([], {}, cannot)
        expect(buttons(root).some((button) => button.textContent?.trim() === text.allowNotifications)).toBe(true)
        const rescanned = vi.fn()
        const stop = onRescanRequest(rescanned)
        press(root, text.allowNotifications)
        await settle()
        stop()
        expect(mocks.requestNotifications).toHaveBeenCalledTimes(1)
        expect(rescanned).toHaveBeenCalledTimes(1)
        expect(mocks.listRemind.mock.calls.length).toBeGreaterThanOrEqual(2)
    })

    test.each([
        ['an insecure page', { node: true, mobile: false, status: 'default', secure: false, reason: undefined }],
        ['a mobile page', { node: true, mobile: true, status: 'default', secure: true, reason: undefined }],
        ['a page that is not the Node server', { node: false, mobile: false, status: 'default', secure: true, reason: undefined }],
        ['a host answer other than the host one', { node: true, mobile: false, status: 'default', secure: true, reason: 'app' as const }],
        ['a status other than default', { node: true, mobile: false, status: 'denied', secure: true, reason: undefined }],
    ])('is absent on %s', async (_name, setup) => {
        mocks.platform.isNodeServer = setup.node
        mocks.platform.isMobile = setup.mobile
        mocks.status.value = setup.status
        Object.defineProperty(globalThis, 'isSecureContext', { configurable: true, value: setup.secure })
        const root = await render([], {}, { ok: false, reason: setup.reason ?? 'host' })
        expect(buttons(root).some((button) => button.textContent?.trim() === text.allowNotifications)).toBe(false)
    })
})

describe('the actions', () => {
    test('Turn on again appears for Needs confirmation only and calls the command with the entry view', async () => {
        const target = item('c4', { kind: 'needs-confirmation', instant: 20 })
        const root = await render([target, item('u1', upcoming())])
        expect(buttons(root).filter((button) => button.textContent?.trim() === text.turnOnAgain)).toHaveLength(1)
        press(root, text.turnOnAgain)
        await settle()
        expect(mocks.turnOnAgain).toHaveBeenCalledWith(target.view)
    })

    test('Dismiss appears on a missed reminder and calls the command; Delete is not offered there', async () => {
        const target = item('m3', missed(REMIND_MISSED_REASONS.appNotOpen))
        const root = await render([target])
        press(root, text.dismiss)
        await settle()
        expect(mocks.dismissRemind).toHaveBeenCalledWith(target.view)
        expect(buttons(root).some((button) => button.textContent?.trim() === text.delete)).toBe(false)
    })

    test('Delete asks first; a cancel calls nothing, a confirm calls the command with the view', async () => {
        const target = item('u1', upcoming())
        const root = await render([target])
        mocks.alertConfirm.mockResolvedValueOnce(false)
        press(root, text.delete)
        await settle()
        expect(mocks.alertConfirm).toHaveBeenCalledWith(text.deleteConfirm)
        expect(mocks.deleteRemind).not.toHaveBeenCalled()
        press(root, text.delete)
        await settle()
        expect(mocks.deleteRemind).toHaveBeenCalledWith(target.view)
    })

    test('an unreadable entry offers Delete only', async () => {
        const root = await render([item('x7', { kind: 'unreadable' }, { status: 'unreadable' })])
        expect(buttons(root).map((button) => button.textContent?.trim())).toEqual([text.delete])
    })

    test('Edit opens the editor with the saved text, and Cancel closes it', async () => {
        const root = await render([item('u1', upcoming())])
        press(root, text.edit)
        await settle()
        expect(root.querySelector<HTMLTextAreaElement>('[data-testid="reminder-text"]')?.value).toBe('text u1')
        press(root, text.editorCancel)
        await settle()
        expect(root.querySelector('[data-testid="reminder-editor"]')).toBeNull()
    })

    test('a refused action shows its message from the reason code', async () => {
        mocks.turnOnAgain.mockResolvedValue({ ok: false, reason: 'cap-reached' })
        const root = await render([item('c4', { kind: 'needs-confirmation', instant: 20 })])
        press(root, text.turnOnAgain)
        await settle()
        expect(root.querySelector('[role="alert"]')?.textContent).toBe(text.failCapReached)
    })

    test('a throwing action shows the generic message and the page stays usable', async () => {
        mocks.turnOnAgain.mockRejectedValue(new Error('boom'))
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const root = await render([item('c4', { kind: 'needs-confirmation', instant: 20 })])
        press(root, text.turnOnAgain)
        await settle()
        expect(root.querySelector('[role="alert"]')?.textContent).toBe(text.failGeneric)
    })
})

describe('Dismiss all', () => {
    const twoMissed = () => [item('m1', missed()), item('m2', missed())]

    test('the confirmation names the count and a confirm passes that count', async () => {
        const root = await render(twoMissed())
        press(root, text.dismissAll)
        await settle()
        expect(mocks.alertConfirm).toHaveBeenCalledWith(text.dismissAllConfirm(2))
        expect(text.dismissAllConfirm(2)).toContain('2')
        expect(mocks.dismissAllMissed).toHaveBeenCalledWith(2)
    })

    test('a cancel removes nothing', async () => {
        const root = await render(twoMissed())
        mocks.alertConfirm.mockResolvedValueOnce(false)
        press(root, text.dismissAll)
        await settle()
        expect(mocks.dismissAllMissed).not.toHaveBeenCalled()
    })

    test('a changed count is asked about again with the new count before anything is removed', async () => {
        const root = await render(twoMissed())
        mocks.dismissAllMissed.mockResolvedValueOnce({ ok: false, reason: 'count-changed' }).mockResolvedValueOnce({ ok: true, deleted: 3 })
        mocks.countMissed.mockResolvedValueOnce(3)
        press(root, text.dismissAll)
        await settle()
        expect(mocks.alertConfirm.mock.calls.map((call) => call[0])).toEqual([text.dismissAllConfirm(2), text.dismissAllConfirm(3)])
        expect(mocks.dismissAllMissed.mock.calls.map((call) => call[0])).toEqual([2, 3])
    })

    test('no button without a missed reminder', async () => {
        const root = await render([item('u1', upcoming())])
        expect(buttons(root).some((button) => button.textContent?.trim() === text.dismissAll)).toBe(false)
    })
})

describe('the switch', () => {
    test('shows the stored value and a change calls setSwitch with the new value', async () => {
        const root = await render([], { switchOn: true })
        const box = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!
        expect(box.checked).toBe(true)
        box.click()
        await settle()
        expect(mocks.setSwitch).toHaveBeenCalledWith(false)
    })

    test('a stored off value shows off', async () => {
        const root = await render([], { switchOn: false })
        expect(root.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false)
    })

    test('a refused change puts the stored value back', async () => {
        mocks.setSwitch.mockResolvedValue({ ok: false, reason: 'store-refused' })
        const root = await render([], { switchOn: true })
        root.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()
        await settle()
        expect(root.querySelector('[role="alert"]')?.textContent).toBe(text.failStoreRefused)
        expect(root.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true)
    })
})

describe('no Pause', () => {
    test('no control or text of any state reads pause, snooze or resume', async () => {
        const root = await render([
            item('u1', upcoming()),
            item('m3', missed()),
            item('c4', { kind: 'needs-confirmation', instant: 20 }),
            item('l5', { kind: 'listed', instant: 30, reason: 'host' }),
            item('n2', { kind: 'notified', instant: 10 }),
        ])
        expect(root.textContent).not.toMatch(/pause|snooze|resume/i)
        expect(JSON.stringify(Object.keys(text))).not.toMatch(/pause|snooze|resume/i)
    })
})

const serverOf = (extra: Partial<NonNullable<RemindListing['server']>> = {}): NonNullable<RemindListing['server']> =>
    ({ devices: ['Chrome, Windows', 'Safari, iPhone'], push: true, unreadable: false, ...extra })
const labelsOf = (root: ParentNode): string[] => buttons(root).map((button) => button.textContent?.trim() ?? '')
const noteOf = (root: ParentNode): string | undefined => root.querySelector('[data-testid="reminder-item-note"]')?.textContent ?? undefined

describe('what the page says about the server', () => {
    const onlyHere: RemindDerived = { kind: 'upcoming', instant: 100, remindersOff: false, notificationsOff: false, onlyHere: true }
    const listed = (reason: 'no-device' | 'changed' | 'deleted' | 'replaced' | 'server'): RemindDerived => ({ kind: 'listed', instant: 30, reason })

    test('T42 names the devices that get reminders, told apart, and hides the line without one', async () => {
        const root = await render([], { server: serverOf() })
        expect(root.querySelector('[data-testid="reminders-sent-to"]')?.textContent).toBe(text.sentTo('Chrome, Windows · Safari, iPhone'))
        document.body.replaceChildren()
        const none = await render([], { server: serverOf({ devices: [] }) })
        expect(none.querySelector('[data-testid="reminders-sent-to"]')).toBeNull()
    })

    test('T42 a reminder only this browser holds offers Send to all devices; an unconfirmed one Turn on again', async () => {
        const only = item('u1', onlyHere)
        const root = await render([only, item('c2', { kind: 'needs-confirmation', instant: 20 })], { server: serverOf() })
        expect(noteOf(sectionOf(root, 'upcoming')!)).toBe(text.upcomingOnlyHere)
        expect(labelsOf(sectionOf(root, 'upcoming')!)).toContain(text.sendToAll)
        expect(labelsOf(sectionOf(root, 'needs-confirmation')!)).toContain(text.turnOnAgain)
        expect(labelsOf(sectionOf(root, 'needs-confirmation')!)).not.toContain(text.sendToAll)
        press(root, text.sendToAll)
        await settle()
        expect(mocks.turnOnAgain).toHaveBeenCalledWith(only.view)
    })

    test.each([
        ['reminders off', { remindersOff: true, notificationsOff: false }, () => text.upcomingRemindersOff],
        ['notifications off', { remindersOff: false, notificationsOff: true }, () => text.upcomingNotificationsOff],
    ])('a reminder only this browser holds does not promise its notice with %s', async (_name, off, expected) => {
        const root = await render([item('u1', { kind: 'upcoming', instant: 100, onlyHere: true, ...off })], { server: serverOf() })
        expect(noteOf(root)).toBe(expected())
    })

    test('T42 a page that cannot notify has no note while a device has push on', async () => {
        const cannot: RemindCanNotify = { ok: false, reason: 'host' }
        const root = await render([], { server: serverOf({ devices: [] }) }, cannot)
        expect(root.querySelector('[data-testid="reminders-cannot-notify"]')).toBeNull()
        document.body.replaceChildren()
        const off = await render([], { server: serverOf({ devices: [], push: false }) }, cannot)
        expect(off.querySelector('[data-testid="reminders-cannot-notify"]')?.textContent).toBe(text.listedHost)
    })

    test.each([
        ['no-device', () => text.listedNoDevice, true],
        ['changed', () => text.listedChanged, true],
        ['deleted', () => text.listedDeleted, false],
        ['replaced', () => text.listedReplaced, true],
        ['server', () => text.listedServer, true],
    ] as const)('T42 a reminder listed for %s says why, with Edit %s', async (reason, expected, editable) => {
        const root = await render([item('l1', listed(reason))], { server: serverOf() })
        expect(noteOf(root)).toBe(expected())
        expect(labelsOf(root).includes(text.edit)).toBe(editable)
        expect(labelsOf(root)).toContain(text.delete)
    })

    test.each([['off', () => text.missedAllOff], ['too-late', () => text.missedTooLate]] as const)(
        'a reminder the server missed for %s says so', async (reason, expected) => {
            const root = await render([item('m1', { kind: 'missed', instant: 50, cause: 'server', reason })], { server: serverOf() })
            expect(noteOf(root)).toBe(expected())
            expect(root.querySelector('[data-testid="reminders-missed-while-off"]')).toBeNull()
        })

    test('T43 an unreadable server file has its banner, names no device and keeps the page note', async () => {
        const root = await render([], { server: serverOf({ unreadable: true }) }, { ok: false, reason: 'host' })
        const banner = root.querySelector('[data-testid="reminders-server-banner"]')!
        expect(banner.textContent).toBe(text.serverUnreadable)
        expect(banner.getAttribute('role')).toBe('status')
        expect(root.querySelector('[data-testid="reminders-sent-to"]')).toBeNull()
        expect(root.querySelector('[data-testid="reminders-cannot-notify"]')?.textContent).toBe(text.listedHost)
        document.body.replaceChildren()
        const readable = await render([], { server: serverOf() })
        expect(readable.querySelector('[data-testid="reminders-server-banner"]')).toBeNull()
    })
})

describe('delete anyway', () => {
    const notTold = { ok: false, reason: 'server-not-told' }
    const answers = (...values: boolean[]): void => {
        for (const value of values) mocks.alertConfirm.mockResolvedValueOnce(value)
    }
    const asked = (): string[] => mocks.alertConfirm.mock.calls.map((call) => call[0])

    test('T57 Delete: No keeps the reminder, Yes deletes it anyway, and no error shows', async () => {
        const target = item('u1', upcoming())
        const root = await render([target])
        mocks.deleteRemind.mockResolvedValue(notTold)
        answers(true, false)
        press(root, text.delete)
        await settle()
        expect(asked()).toEqual([text.deleteConfirm, text.deleteAnyway(1)])
        expect(mocks.deleteRemind.mock.calls).toEqual([[target.view]])
        expect(root.querySelector('[role="alert"]')).toBeNull()

        mocks.deleteRemind.mockReset().mockResolvedValueOnce(notTold).mockResolvedValue({ ok: true })
        answers(true, true)
        press(root, text.delete)
        await settle()
        expect(mocks.deleteRemind.mock.calls).toEqual([[target.view], [target.view, { anyway: true }]])
        expect(root.querySelector('[role="alert"]')).toBeNull()
    })

    test('T57 Dismiss: No keeps the reminder, Yes removes it', async () => {
        const target = item('m1', missed())
        const root = await render([target])
        mocks.dismissRemind.mockResolvedValue(notTold)
        answers(false)
        press(root, text.dismiss)
        await settle()
        expect(asked()).toEqual([text.deleteAnyway(1)])
        expect(mocks.deleteRemind).not.toHaveBeenCalled()

        answers(true)
        press(root, text.dismiss)
        await settle()
        expect(mocks.deleteRemind.mock.calls).toEqual([[target.view, { anyway: true }]])
        expect(root.querySelector('[role="alert"]')).toBeNull()
    })

    test('T57 Dismiss all asks with the count; No removes nothing, Yes goes on with anyway', async () => {
        const root = await render([item('m1', missed()), item('m2', missed())])
        mocks.dismissAllMissed.mockResolvedValue(notTold)
        answers(true, false)
        press(root, text.dismissAll)
        await settle()
        expect(asked()).toEqual([text.dismissAllConfirm(2), text.deleteAnyway(2)])
        expect(mocks.dismissAllMissed.mock.calls).toEqual([[2]])

        mocks.dismissAllMissed.mockReset().mockResolvedValueOnce(notTold).mockResolvedValue({ ok: true, deleted: 2 })
        answers(true, true)
        press(root, text.dismissAll)
        await settle()
        expect(mocks.dismissAllMissed.mock.calls).toEqual([[2], [2, undefined, { anyway: true }]])
        expect(root.querySelector('[role="alert"]')).toBeNull()
    })

    test('a count that changed by the yes is asked about again', async () => {
        const root = await render([item('m1', missed()), item('m2', missed())])
        mocks.dismissAllMissed.mockResolvedValueOnce(notTold).mockResolvedValueOnce({ ok: false, reason: 'count-changed' })
        mocks.countMissed.mockResolvedValueOnce(1)
        answers(true, true, false)
        press(root, text.dismissAll)
        await settle()
        expect(asked()).toEqual([text.dismissAllConfirm(2), text.deleteAnyway(2), text.dismissAllConfirm(1)])
        expect(mocks.dismissAllMissed).toHaveBeenCalledTimes(2)
    })

    test('T57 an ordinary refusal asks nothing more', async () => {
        const root = await render([item('u1', upcoming())])
        mocks.deleteRemind.mockResolvedValue({ ok: false, reason: 'absent' })
        press(root, text.delete)
        await settle()
        expect(asked()).toEqual([text.deleteConfirm])
        expect(root.querySelector('[role="alert"]')?.textContent).toBe(text.failAbsent)
    })

    test('a list that is slow to answer holds neither the question nor the buttons', async () => {
        const root = await render([item('u1', upcoming())])
        mocks.listRemind.mockReturnValue(new Promise(() => {}))
        mocks.deleteRemind.mockResolvedValue(notTold)
        answers(true, false)
        press(root, text.delete)
        await settle()
        expect(asked()).toEqual([text.deleteConfirm, text.deleteAnyway(1)])
        expect(buttons(root).some((button) => button.disabled)).toBe(false)
        expect(root.querySelector('[data-testid="reminder-item-text"]')?.textContent).toBe('text u1')
    })
})

describe('an open editor keeps what was typed', () => {
    // The stored entry is a state object, as in the app: its identity is the same in every listing.
    const storedRaws = new Map<string, object>()
    function stored(id: string, derived: RemindDerived): RemindListEntry {
        let raw = storedRaws.get(id)
        if (raw === undefined) {
            const made = $state({ id })
            raw = made
            storedRaws.set(id, raw)
        }
        const entry = item(id, derived)
        return { ...entry, view: { ...entry.view, raw: raw as never } as ScheduleView }
    }
    const typed = { 'reminder-text': 'typed text', 'reminder-date': '2027-03-04', 'reminder-time': '05:06' }
    const field = (root: ParentNode, id: string): HTMLInputElement | HTMLTextAreaElement => root.querySelector<HTMLInputElement>(`[data-testid="${id}"]`)!
    const values = (root: ParentNode): Record<string, string> => Object.fromEntries(Object.keys(typed).map((id) => [id, field(root, id).value]))

    async function type(root: HTMLElement): Promise<void> {
        for (const [id, value] of Object.entries(typed)) {
            const input = field(root, id)
            input.value = value
            input.dispatchEvent(new Event('input', { bubbles: true }))
        }
        await settle()
    }

    async function show(entries: RemindListEntry[]): Promise<void> {
        mocks.listRemind.mockResolvedValue(listing(entries))
        mocks.changeListeners[0]()
        await settle()
    }

    async function editing(): Promise<HTMLElement> {
        const root = await render([stored('u1', upcoming())])
        press(root, text.edit)
        await settle()
        await type(root)
        return root
    }

    const moved: Array<[string, RemindDerived]> = [
        ['Listed only', { kind: 'listed', instant: 30, reason: 'server' }],
        ['Notified', { kind: 'notified', instant: 10 }],
    ]

    test.each(moved)('T60 (a, b) when the reminder moves to %s, and Save gets the typed values', async (_name, derived) => {
        const root = await editing()
        mocks.editRemind.mockResolvedValue({ ok: false, reason: 'server-failed' })
        await show([stored('u1', derived)])
        expect(values(root)).toEqual(typed)
        press(root, text.editorSave)
        await settle()
        expect(mocks.editRemind).toHaveBeenCalledWith(expect.anything(), { text: 'typed text', date: '2027-03-04', h: 5, m: 6 })
        expect(values(root)).toEqual(typed)
    })

    test('the item moves to its real section once the editor closes', async () => {
        const root = await editing()
        await show([stored('u1', { kind: 'listed', instant: 30, reason: 'server' })])
        expect(sectionOf(root, 'listed')).toBeNull()
        press(root, text.editorCancel)
        await settle()
        expect(sectionOf(root, 'listed')).not.toBeNull()
        expect(sectionOf(root, 'upcoming')).toBeNull()
    })

    test('T60 (c) Edit pressed again on the open item keeps them', async () => {
        const root = await editing()
        await show([stored('u1', { kind: 'listed', instant: 30, reason: 'server' })])
        press(root, text.edit)
        await settle()
        expect(values(root)).toEqual(typed)
    })

    test('T60 (d) another item removed meanwhile leaves the list, and the editor stays', async () => {
        const root = await render([stored('u1', upcoming()), stored('u2', upcoming(200))])
        press(root, text.edit)
        await settle()
        await type(root)
        await show([stored('u1', upcoming())])
        expect(root.querySelectorAll('[data-testid="reminder-item"]')).toHaveLength(1)
        expect(values(root)).toEqual(typed)
    })

    test('T60 a save that ends late leaves the editor opened meanwhile', async () => {
        const root = await render([stored('u1', upcoming()), stored('u2', upcoming(200))])
        let done: (value: unknown) => void = () => {}
        mocks.editRemind.mockReturnValue(new Promise((resolve) => { done = resolve }))
        press(root, text.edit, 0)
        await settle()
        press(root, text.editorSave)
        await settle()
        press(root, text.edit, 1)
        await settle()
        expect(field(root, 'reminder-text').value).toBe('text u2')
        done({ ok: true, armed: true, duplicate: false })
        await settle()
        expect(field(root, 'reminder-text')?.value).toBe('text u2')
    })
})

describe('the battery setting line', () => {
    const line = (root: HTMLElement): Element | null => root.querySelector('[data-testid="reminders-battery"]')

    function shown(): void {
        document.dispatchEvent(new Event('visibilitychange'))
    }

    beforeEach(() => {
        mocks.android = true
        mocks.readBatteryExempt.mockResolvedValue(false)
    })

    afterEach(() => {
        mocks.android = false
        mocks.readBatteryExempt.mockResolvedValue(null)
    })

    test('shows with its button while the app is not exempt, and the button opens the app settings', async () => {
        const root = await render([])
        expect(line(root)?.textContent).toBe(text.batteryNote)
        press(root, text.openAppSettings)
        expect(mocks.openBatterySettings).toHaveBeenCalledTimes(1)
    })

    test('does not show for an exempt app or an unknown state', async () => {
        for (const state of [true, null]) {
            mocks.readBatteryExempt.mockResolvedValue(state)
            const root = await render([])
            expect(line(root)).toBeNull()
            expect(buttons(root).some((button) => button.textContent?.trim() === text.openAppSettings)).toBe(false)
        }
    })

    test('does not show off Android, and the state is not read there', async () => {
        mocks.android = false
        const root = await render([])
        expect(line(root)).toBeNull()
        expect(mocks.readBatteryExempt).not.toHaveBeenCalled()
    })

    test('goes away when the page is shown again and the app is exempt, and no read follows an unmount', async () => {
        const root = await render([])
        expect(line(root)).not.toBeNull()
        mocks.readBatteryExempt.mockResolvedValue(true)
        shown()
        await settle()
        expect(line(root)).toBeNull()

        for (const component of mounted.splice(0)) unmount(component)
        mocks.readBatteryExempt.mockClear()
        shown()
        expect(mocks.readBatteryExempt).not.toHaveBeenCalled()
    })
})

describe('the battery question after the switch', () => {
    test('turning the reminders on asks, turning them off does not', async () => {
        const root = await render([])
        const box = root.querySelector('input[type="checkbox"]') as HTMLInputElement
        box.click()
        await settle()
        expect(mocks.setSwitch).toHaveBeenLastCalledWith(false)
        expect(mocks.askAboutBattery).not.toHaveBeenCalled()

        mocks.listRemind.mockResolvedValue(listing([], { switchOn: false }))
        for (const listener of [...mocks.changeListeners]) listener()
        await settle()
        box.click()
        await settle()
        expect(mocks.setSwitch).toHaveBeenLastCalledWith(true)
        expect(mocks.askAboutBattery).toHaveBeenCalledTimes(1)
    })
})
