// @vitest-environment jsdom

/**
 * The reminder card of an assistant turn: what it shows for each effective outcome, which buttons exist only while the card is
 * pending, what Confirm, Dismiss and Edit's Save send to the commands, the message of every refusal, that a card on a host that cannot notify promises no notification,
 * and that the card text is shown as plain text with bidirectional controls escaped.
 *
 * The stored turn carries the member the real run writes (`reminderCardsMember`).
 * MOCKED: the stored conversation lookup, the three card commands (scripted results), the list commands and the toast. The card
 * component, the editor, the copy lookups and the card reader are real. Nothing here says anything about native notifications.
 *
 * Labels: (R) reproducer of the new component, (G) guard.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { get } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { CardFailureReason } from 'src/ts/process/utility/schedules/remindCardCommands'
import type { RemindDerived } from 'src/ts/process/utility/schedules/remindDue'
import type { EffectiveOutcome, ReminderCard } from 'src/ts/process/utility/conversations/reminderCards'

const mocks = vi.hoisted(() => ({
    getSaved: vi.fn(),
    confirm: vi.fn(),
    dismiss: vi.fn(),
    view: vi.fn(),
    alertToast: vi.fn(),
    battery: vi.fn(async () => {}),
}))
vi.mock('src/ts/process/utility/conversations/conversationStore', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/utility/conversations/conversationStore')>()),
    getSavedConversation: mocks.getSaved,
}))
vi.mock('src/ts/process/utility/schedules/remindCardCommands', () => ({
    confirmReminderCard: mocks.confirm,
    dismissReminderCard: mocks.dismiss,
    readCardView: mocks.view,
}))
vi.mock('src/ts/process/utility/schedules/remindCommands', () => ({ createRemind: vi.fn(), editRemind: vi.fn() }))
vi.mock('src/ts/process/utility/schedules/batteryNotice', () => ({ askAboutBattery: mocks.battery }))
vi.mock('src/ts/alert', () => ({ alertToast: mocks.alertToast }))
vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selIdState: { selId: -1 },
        SettingsMenuIndex: writable(-1),
        settingsOpen: writable(false),
        alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { reminderCardsMember } from 'src/ts/process/utility/conversations/reminderCards'
import { SettingsMenuIndex, settingsOpen } from 'src/ts/stores.svelte'
import ReminderCardView from '../ReminderCard.svelte'

const text = language.reminders
const mounted: Array<ReturnType<typeof mount>> = []
const RLO = String.fromCharCode(0x202e)

const card = (over: Partial<ReminderCard> = {}): ReminderCard => ({
    n: 1, reminderId: 'rid-1', text: 'Call the dentist', date: '2027-01-05', h: 9, m: 5, zone: 'Asia/Seoul', state: 'pending', ...over,
})

type View = { outcome: EffectiveOutcome, item: null, listedOnly: boolean, derived: RemindDerived | null }
const view = (outcome: EffectiveOutcome, derived: RemindDerived | null = null, listedOnly = false): View => ({ outcome, item: null, listedOnly, derived })

/** A stored assistant turn with the members the run writes. */
function store(cards: ReminderCard[] | { v: number }): void {
    const member = Array.isArray(cards) ? reminderCardsMember(cards) : cards
    mocks.getSaved.mockReturnValue({ turns: [{ id: 't1', role: 'assistant', content: 'ok', reminderCards: member }] })
}

async function settle(): Promise<void> {
    for (let round = 0; round < 5; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

async function open(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(ReminderCardView, { target, props: { conversationId: 'c1', turnId: 't1' } }))
    await settle()
    return target
}

const byId = (root: HTMLElement, id: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const buttons = (root: HTMLElement): string[] =>
    ['confirm', 'edit', 'dismiss'].filter((name) => byId(root, `reminder-card-${name}`) !== null)

beforeEach(() => {
    vi.clearAllMocks()
    mocks.view.mockResolvedValue(view('pending'))
    mocks.confirm.mockResolvedValue({ ok: true, id: 'rid-1', armed: true, duplicate: false, outcomeWritten: true })
    mocks.dismiss.mockReturnValue({ ok: true })
    store([card()])
    SettingsMenuIndex.set(-1)
    settingsOpen.set(false)
})

afterEach(() => {
    for (const component of mounted.splice(0)) unmount(component)
    document.body.replaceChildren()
})

describe('a pending card', () => {
    test('(R) shows the text, the local time with its zone, the state and all three buttons with accessible names', async () => {
        const root = await open()
        expect(byId(root, 'reminder-card-text')!.textContent).toBe('Call the dentist')
        expect(byId(root, 'reminder-card-when')!.textContent).toContain('(Asia/Seoul)')
        expect(byId(root, 'reminder-card-state')!.textContent).toContain(text.cardPending)
        expect(buttons(root)).toEqual(['confirm', 'edit', 'dismiss'])
        expect(byId(root, 'reminder-card-confirm')!.getAttribute('aria-label')).toBe(text.cardConfirmLabel(1))
        expect(byId(root, 'reminder-card-edit')!.getAttribute('aria-label')).toBe(text.cardEditLabel(1))
        expect(byId(root, 'reminder-card-dismiss')!.getAttribute('aria-label')).toBe(text.cardDismissLabel(1))
    })

    test('(R) Confirm calls the command with the conversation, turn and card number, shows busy while in flight, then reads again', async () => {
        let release: (value: unknown) => void = () => {}
        mocks.confirm.mockReturnValue(new Promise((resolve) => { release = resolve }))
        const root = await open()
        byId(root, 'reminder-card-confirm')!.click()
        await settle()
        expect(mocks.confirm).toHaveBeenCalledTimes(1)
        expect(mocks.confirm).toHaveBeenCalledWith({ conversationId: 'c1', turnId: 't1', n: 1 })
        const confirm = byId(root, 'reminder-card-confirm') as HTMLButtonElement
        expect(confirm.textContent).toBe(text.cardConfirming)
        expect(confirm.disabled).toBe(true)
        expect((byId(root, 'reminder-card-dismiss') as HTMLButtonElement).disabled).toBe(true)
        expect(byId(root, 'reminder-card')!.getAttribute('aria-busy')).toBe('true')

        mocks.view.mockResolvedValue(view('confirmed', { kind: 'upcoming', instant: 1, remindersOff: false, notificationsOff: false }))
        release({ ok: true, id: 'rid-1', armed: true, duplicate: false, outcomeWritten: true })
        await settle()
        expect(byId(root, 'reminder-card-state')!.textContent).toContain(text.cardConfirmed)
        expect(buttons(root)).toEqual([])
    })

    test('(R) a Confirm that saved triggers the battery question once; a refused one does not', async () => {
        mocks.confirm.mockResolvedValueOnce({ ok: false, reason: 'past' })
        const root = await open()
        byId(root, 'reminder-card-confirm')!.click()
        await settle()
        expect(mocks.confirm).toHaveBeenCalledTimes(1)
        expect(mocks.battery).not.toHaveBeenCalled()
        byId(root, 'reminder-card-confirm')!.click()
        await settle()
        expect(mocks.confirm).toHaveBeenCalledTimes(2)
        expect(mocks.battery).toHaveBeenCalledTimes(1)
    })

    test('(R) Dismiss calls the command and the card then reads dismissed with no buttons', async () => {
        const root = await open()
        mocks.view.mockResolvedValue(view('dismissed'))
        byId(root, 'reminder-card-dismiss')!.click()
        await settle()
        expect(mocks.dismiss).toHaveBeenCalledWith({ conversationId: 'c1', turnId: 't1', n: 1 })
        expect(byId(root, 'reminder-card-state')!.textContent).toContain(text.cardDismissed)
        expect(buttons(root)).toEqual([])
    })

    test('(R) Edit opens the editor prefilled with the card, and its Save confirms with the edited values', async () => {
        const root = await open()
        byId(root, 'reminder-card-edit')!.click()
        await settle()
        const textarea = byId(root, 'reminder-text') as HTMLTextAreaElement
        expect(textarea.value).toBe('Call the dentist')
        expect((byId(root, 'reminder-date') as HTMLInputElement).value).toBe('2027-01-05')
        expect((byId(root, 'reminder-time') as HTMLInputElement).value).toBe('09:05')

        const time = byId(root, 'reminder-time') as HTMLInputElement
        time.value = '10:30'
        time.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
        const save = [...root.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text.editorSave)!
        save.click()
        await settle()
        expect(mocks.confirm).toHaveBeenCalledWith({ conversationId: 'c1', turnId: 't1', n: 1 }, { text: 'Call the dentist', date: '2027-01-05', h: 10, m: 30 })
        expect(mocks.battery).toHaveBeenCalledTimes(1)
        expect(byId(root, 'reminder-text')).toBeNull()
    })

    test('(R) an editor refusal shows its message in the editor and leaves it open', async () => {
        mocks.confirm.mockResolvedValue({ ok: false, reason: 'past' })
        const root = await open()
        byId(root, 'reminder-card-edit')!.click()
        await settle()
        const save = [...root.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text.editorSave)!
        save.click()
        await settle()
        expect(byId(root, 'reminder-error')!.textContent).toBe(text.failPast)
        expect(byId(root, 'reminder-text')).not.toBeNull()
    })

    test('(R) card text is plain text with bidi controls escaped, never markup', async () => {
        store([card({ text: '<b>x</b> a‮b' })])
        const root = await open()
        const shown = byId(root, 'reminder-card-text')!
        expect(shown.querySelector('b')).toBeNull()
        expect(shown.textContent).toContain('<b>x</b>')
        expect(shown.textContent).not.toContain('‮')
    })
})

describe('the other outcomes', () => {
    test('(R) an expired card offers Edit and Dismiss but no Confirm', async () => {
        mocks.view.mockResolvedValue(view('expired'))
        const root = await open()
        expect(byId(root, 'reminder-card-state')!.textContent).toContain(text.cardExpired)
        expect(buttons(root)).toEqual(['edit', 'dismiss'])
    })

    test.each<[string, View, string]>([
        ['confirmed upcoming', view('confirmed', { kind: 'upcoming', instant: 1, remindersOff: false, notificationsOff: false }), text.cardConfirmed],
        ['confirmed listed only', view('confirmed', { kind: 'listed', instant: 1, reason: 'host' }), 'Confirmed · Listed only'],
        ['confirmed notified', view('confirmed', { kind: 'notified', instant: 1 }), 'Confirmed · Notified'],
        ['confirmed missed', view('confirmed', { kind: 'missed', instant: 1, cause: 'recorded', reason: null }), 'Confirmed · Missed'],
        ['confirmed, removed from the list', view('confirmed-removed'), 'Confirmed; no longer in your list'],
        ['dismissed', view('dismissed'), 'Dismissed'],
    ])('(R) %s reads %j with no buttons', async (_name, shown, words) => {
        mocks.view.mockResolvedValue(shown)
        const root = await open()
        expect(byId(root, 'reminder-card-state')!.textContent).toContain(words)
        expect(buttons(root)).toEqual([])
    })

    test('(R) a confirmed card that needs turning on here says so and links to Settings > Reminders', async () => {
        mocks.view.mockResolvedValue(view('confirmed', { kind: 'needs-confirmation', instant: 1 }))
        const root = await open()
        expect(byId(root, 'reminder-card-state')!.textContent).toContain('Confirmed; needs turning on on this device')
        byId(root, 'reminder-card-open-settings')!.click()
        expect(get(settingsOpen)).toBe(true)
        expect(get(SettingsMenuIndex)).toBe(21)
    })

    test('(R) a card made by a newer version is read-only text and the list is not read', async () => {
        store({ v: 2 })
        const root = await open()
        expect(byId(root, 'reminder-card-newer')!.textContent).toBe('Made by a newer version')
        expect(buttons(root)).toEqual([])
        expect(mocks.view).not.toHaveBeenCalled()
    })

    test('(G) a turn with no cards renders nothing', async () => {
        mocks.getSaved.mockReturnValue({ turns: [{ id: 't1', role: 'assistant', content: 'ok' }] })
        const root = await open()
        expect(root.textContent).toBe('')
    })
})

describe('a host that cannot notify', () => {
    test('(R) a pending and a confirmed card on such a host show no text that promises a notification', async () => {
        let root = await open()
        expect(root.textContent).not.toMatch(/notif/i)
        for (const component of mounted.splice(0)) unmount(component)
        document.body.replaceChildren()

        mocks.view.mockResolvedValue(view('confirmed', { kind: 'listed', instant: 1, reason: 'app' }, true))
        root = await open()
        expect(byId(root, 'reminder-card-state')!.textContent).toContain('Confirmed · Listed only')
        expect(root.textContent).not.toMatch(/notif/i)
    })
})

describe('refusals', () => {
    const reasons: Record<CardFailureReason, true> = {
        'empty-text': true, 'text-too-long': true, 'invalid-time': true, 'past': true, 'too-soon': true, 'cap-reached': true,
        'arm-store-unreadable': true, 'arm-failed': true, 'sealed': true, 'no-arm-store': true, 'list-refused': true, 'absent': true,
        'not-editable': true, 'not-future': true, 'not-missed': true, 'edit-failed': true, 'count-changed': true, 'store-refused': true,
        'server-failed': true, 'server-changed': true, 'server-deleted': true, 'server-replaced': true, 'server-not-told': true,
        'switch-not-told': true,
        'in-flight': true, 'read-only': true, 'no-turn': true, 'unreadable': true, 'no-card': true, 'not-pending': true,
    }

    test.each(Object.keys(reasons) as CardFailureReason[])('(R) Confirm refused with %s shows a sentence, never the code', async (reason) => {
        mocks.confirm.mockResolvedValue({ ok: false, reason })
        const root = await open()
        byId(root, 'reminder-card-confirm')!.click()
        await settle()
        const shown = byId(root, 'reminder-card-error')!.textContent!
        expect(shown).not.toBe('')
        expect(shown).not.toContain(reason)
        expect(shown.startsWith('undefined')).toBe(false)
        // The card stays answerable after a refusal.
        expect(buttons(root)).toContain('confirm')
    })

    test('(R) a refused Dismiss shows its message and a thrown Confirm shows the generic one', async () => {
        mocks.dismiss.mockReturnValue({ ok: false, reason: 'not-pending' })
        const root = await open()
        byId(root, 'reminder-card-dismiss')!.click()
        await settle()
        expect(byId(root, 'reminder-card-error')!.textContent).toBe(text.cardFailAnswered)

        mocks.confirm.mockRejectedValue(new Error('boom'))
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
        byId(root, 'reminder-card-confirm')!.click()
        await settle()
        expect(byId(root, 'reminder-card-error')!.textContent).toBe(text.failGeneric)
        quiet.mockRestore()
    })
})

describe('a Confirm the server did not confirm', () => {
    const notSent = { ok: true, id: 'rid-1', armed: true, duplicate: false, outcomeWritten: true, notSent: true }

    test('T58 the Confirm button says so as a status, not as an error', async () => {
        mocks.confirm.mockResolvedValue(notSent)
        const root = await open()
        mocks.view.mockResolvedValue(view('confirmed'))
        byId(root, 'reminder-card-confirm')!.click()
        await settle()
        const said = byId(root, 'reminder-card-not-sent')!
        expect(said.textContent).toBe(text.savedNotSent)
        expect(said.getAttribute('role')).toBe('status')
        expect(byId(root, 'reminder-card-error')).toBeNull()
    })

    test("T58 the card's editor says so instead of saved", async () => {
        mocks.confirm.mockResolvedValue(notSent)
        const root = await open()
        byId(root, 'reminder-card-edit')!.click()
        await settle()
        const save = [...root.querySelectorAll('button')].find((button) => button.textContent?.trim() === text.editorSave)!
        save.click()
        await settle()
        expect(mocks.alertToast.mock.calls).toEqual([[text.savedNotSent]])
    })

    test('(G) a Confirm the server took says nothing about it', async () => {
        const root = await open()
        byId(root, 'reminder-card-confirm')!.click()
        await settle()
        expect(byId(root, 'reminder-card-not-sent')).toBeNull()
    })
})
