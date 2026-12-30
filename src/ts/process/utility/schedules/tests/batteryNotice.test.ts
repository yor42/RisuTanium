// @vitest-environment jsdom

/**
 * When the battery question is asked. REAL: the question's own rules and the device mark. MOCKED: the host channel, the
 * platform test, the dialog state, the dialog and the two readers that say whether the feature is in use.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const mocks = vi.hoisted(() => ({
    android: true,
    exempt: vi.fn(),
    open: vi.fn(() => true),
    confirm: vi.fn(),
    listRemind: vi.fn(),
    listRuns: vi.fn(),
}))
const idle = vi.hoisted(() => ({ store: undefined as unknown as import('svelte/store').Writable<boolean> }))

vi.mock('src/ts/android/remindHost', () => ({ isAndroidPage: () => mocks.android }))
vi.mock('src/ts/android/batteryHost', () => ({ readBatteryExempt: mocks.exempt, openBatterySettings: mocks.open }))
vi.mock('src/ts/alert', () => ({ alertConfirm: mocks.confirm }))
vi.mock('src/ts/alertPrompts', () => ({
    alertIdle: { subscribe: (run: (value: boolean) => void) => idle.store.subscribe(run) },
}))
vi.mock('../remindCommands', () => ({ listRemind: mocks.listRemind }))
vi.mock('../runCommands', () => ({ listRuns: mocks.listRuns }))

import { language } from 'src/lang'

type Notice = typeof import('../batteryNotice')

/** A new module instance, as after a restart of the app; localStorage stays. */
async function start(): Promise<Notice> {
    vi.resetModules()
    return import('../batteryNotice')
}

function reminders(switchOn: boolean, ...kinds: string[]) {
    return { switchOn, entries: kinds.map((kind) => ({ derived: { kind } })) }
}

function runs(switchOn: boolean, ...groups: string[]) {
    return { state: { ok: true, switchOn }, entries: groups.map((group) => ({ group })) }
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.restoreAllMocks()
    localStorage.clear()
    idle.store = writable(true)
    mocks.android = true
    mocks.exempt.mockResolvedValue(false)
    mocks.confirm.mockResolvedValue(true)
    mocks.listRemind.mockResolvedValue(reminders(true, 'upcoming'))
    mocks.listRuns.mockResolvedValue(runs(false))
})

describe('the battery question', () => {
    test('asks with its text and a yes opens the app settings', async () => {
        await (await start()).askAboutBattery()
        expect(mocks.confirm).toHaveBeenCalledExactlyOnceWith(language.reminders.batteryAsk)
        expect(mocks.open).toHaveBeenCalledTimes(1)
    })

    test('a no opens nothing and is not asked again, also after a restart', async () => {
        mocks.confirm.mockResolvedValue(false)
        const first = await start()
        await first.askAboutBattery()
        await first.askAboutBattery()
        await (await start()).askAboutBattery()
        expect(mocks.confirm).toHaveBeenCalledTimes(1)
        expect(mocks.open).not.toHaveBeenCalled()
    })

    test('the mark is stored before the question shows', async () => {
        let marked: string | null = null
        const notice = await start()
        mocks.confirm.mockImplementation(async () => {
            marked = localStorage.getItem(notice.BATTERY_ASKED_KEY)
            return false
        })
        await notice.askAboutBattery()
        expect(marked).not.toBeNull()
    })

    test('two triggers at once read the state once and ask once', async () => {
        let answer: (exempt: boolean) => void = () => {}
        mocks.exempt.mockReturnValue(new Promise<boolean>((resolve) => { answer = resolve }))
        const notice = await start()
        const first = notice.askAboutBattery()
        const second = notice.askAboutBattery()
        expect(mocks.exempt).toHaveBeenCalledTimes(1)
        answer(false)
        await Promise.all([first, second])
        expect(mocks.confirm).toHaveBeenCalledTimes(1)
    })

    test.each([['exempt', true], ['unknown', null]])('is not asked while the state is %s, and nothing is marked', async (_name, state) => {
        mocks.exempt.mockResolvedValue(state)
        const notice = await start()
        await notice.askAboutBattery()
        expect(mocks.confirm).not.toHaveBeenCalled()
        expect(localStorage.getItem(notice.BATTERY_ASKED_KEY)).toBeNull()
    })

    test('is not asked off Android', async () => {
        mocks.android = false
        await (await start()).askAboutBattery()
        expect(mocks.exempt).not.toHaveBeenCalled()
        expect(mocks.confirm).not.toHaveBeenCalled()
    })

    test('covers no dialog, and a later trigger asks', async () => {
        idle.store = writable(false)
        const notice = await start()
        await notice.askAboutBattery()
        expect(mocks.confirm).not.toHaveBeenCalled()
        expect(localStorage.getItem(notice.BATTERY_ASKED_KEY)).toBeNull()
        idle.store.set(true)
        await notice.askAboutBattery()
        expect(mocks.confirm).toHaveBeenCalledTimes(1)
    })

    test('is not asked when the mark cannot be written', async () => {
        const notice = await start()
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
        await notice.askAboutBattery()
        expect(mocks.confirm).not.toHaveBeenCalled()
    })

    test.each([
        ['nothing saved', reminders(true), runs(true)],
        ['reminders off', reminders(false, 'upcoming'), runs(false)],
        ['no coming reminder', reminders(true, 'missed', 'notified', 'needs-confirmation', 'listed'), runs(false)],
        ['scheduled runs off', reminders(true), runs(false, 'active')],
        ['no armed and running run', reminders(true), runs(true, 'paused', 'needs-confirmation', 'newer')],
        ['unreadable run state', reminders(true), { state: { ok: false, reason: 'failed' }, entries: [{ group: 'active' }] }],
    ])('is not asked with %s', async (_name, remind, run) => {
        mocks.listRemind.mockResolvedValue(remind)
        mocks.listRuns.mockResolvedValue(run)
        await (await start()).askAboutBattery()
        expect(mocks.confirm).not.toHaveBeenCalled()
    })

    test('is asked when only a scheduled run is in use', async () => {
        mocks.listRemind.mockResolvedValue(reminders(false))
        mocks.listRuns.mockResolvedValue(runs(true, 'paused', 'active'))
        await (await start()).askAboutBattery()
        expect(mocks.confirm).toHaveBeenCalledTimes(1)
    })

    test('a reader that fails rejects nothing and marks nothing', async () => {
        mocks.listRemind.mockRejectedValue(new Error('no store'))
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        const notice = await start()
        await expect(notice.askAboutBattery()).resolves.toBeUndefined()
        expect(localStorage.getItem(notice.BATTERY_ASKED_KEY)).toBeNull()
        expect(log).toHaveBeenCalled()
    })
})
