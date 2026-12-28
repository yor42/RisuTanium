// @vitest-environment jsdom

/**
 * The push part of the Settings page: the warning with its button or the reason why push is not possible, the device list and
 * its actions, and what each test result says.
 *
 * MOCKED: the push client (recorded calls, scripted answers) and `alert`. The component, the mark, the shared button and the
 * language table are real.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { PushDevice, PushDeviceList, PushTestResult, TurnOnResult } from '../../../ts/push/pushClient'

const mocks = vi.hoisted(() => ({
    alertConfirm: vi.fn(async (_message: string) => true),
    alertInput: vi.fn(async (..._args: unknown[]) => ''),
    checkPush: vi.fn(),
    listPushDevices: vi.fn(),
    pushBlocker: vi.fn(),
    removePushDevice: vi.fn(),
    renamePushDevice: vi.fn(),
    testPushDevice: vi.fn(),
    turnPushOff: vi.fn(),
    turnPushOn: vi.fn(),
    runRemindPass: vi.fn(async () => {}),
}))

vi.mock('../../../ts/process/utility/schedules/remindServerSync', () => ({ runRemindPass: mocks.runRemindPass }))
vi.mock('../../../ts/alert', () => ({ alertConfirm: mocks.alertConfirm, alertInput: mocks.alertInput }))
vi.mock('../../../ts/push/pushClient', () => ({
    checkPush: mocks.checkPush, listPushDevices: mocks.listPushDevices, pushBlocker: mocks.pushBlocker,
    removePushDevice: mocks.removePushDevice, renamePushDevice: mocks.renamePushDevice, testPushDevice: mocks.testPushDevice,
    turnPushOff: mocks.turnPushOff, turnPushOn: mocks.turnPushOn,
}))

import { language } from '../../../lang'
import { onRescanRequest } from '../../../ts/process/utility/schedules/remindRuntime'
import { clearPushMark, writePushMark } from '../../../ts/push/pushMark'
import PushDevices from './PushDevices.svelte'

const text = language.pushNotices
const OWN = 'a'.repeat(32)
const OTHER = 'b'.repeat(32)
const own: PushDevice = { id: OWN, name: 'Chrome, Android', addedAt: 1_798_400_000_000 }
const other: PushDevice = { id: OTHER, name: 'Firefox, Windows', addedAt: 1_798_500_000_000 }
const mounted: Array<ReturnType<typeof mount>> = []

async function settle(): Promise<void> {
    for (let round = 0; round < 6; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

const ok = (...devices: PushDevice[]): PushDeviceList => ({ state: 'ok', devices })

async function render(list: PushDeviceList): Promise<HTMLElement> {
    mocks.listPushDevices.mockResolvedValue(list)
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(PushDevices, { target }))
    await settle()
    return target
}

const byId = (root: ParentNode, id: string): HTMLElement | null => root.querySelector(`[data-testid="${id}"]`)
const rows = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[data-testid="push-device"]')]
const labels = (root: ParentNode): string[] => [...root.querySelectorAll('button')].map((button) => button.textContent?.trim() ?? '')

function button(root: ParentNode, label: string): HTMLButtonElement {
    const found = [...root.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === label)
    if (!found) throw new Error(`no button ${label}`)
    return found
}

beforeEach(() => {
    vi.clearAllMocks()
    clearPushMark()
    mocks.checkPush.mockResolvedValue('off')
    mocks.pushBlocker.mockReturnValue(null)
    mocks.alertConfirm.mockResolvedValue(true)
    mocks.alertInput.mockResolvedValue('')
    mocks.turnPushOn.mockResolvedValue({ ok: true })
    mocks.turnPushOff.mockResolvedValue(undefined)
    mocks.removePushDevice.mockResolvedValue('ok')
    mocks.renamePushDevice.mockResolvedValue('ok')
    mocks.testPushDevice.mockResolvedValue('sent')
})

afterEach(() => {
    for (const component of mounted.splice(0)) unmount(component)
    document.body.replaceChildren()
    vi.restoreAllMocks()
})

describe('what the part shows', () => {
    test('nothing until the first list, and nothing on a server without push', async () => {
        mocks.listPushDevices.mockReturnValue(new Promise(() => { }))
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push(mount(PushDevices, { target }))
        await settle()
        expect(target.querySelector('*')).toBeNull()

        expect((await render({ state: 'no-push' })).querySelector('*')).toBeNull()
    })

    test('push off here shows the warning and the button, and no dialog stands in front of the press', async () => {
        const root = await render(ok())
        expect(root.textContent).toContain(text.title)
        expect(root.textContent).toContain(text.about)
        button(root, text.turnOn).click()
        expect(mocks.turnPushOn).toHaveBeenCalledTimes(1)
        expect(mocks.alertConfirm).not.toHaveBeenCalled()
    })

    test.each(['needsHttps', 'needsHomeScreen', 'unsupported', 'denied'] as const)('%s shows its reason in place of the button, and the list stays', async (reason) => {
        mocks.pushBlocker.mockReturnValue(reason)
        const root = await render(ok(other))
        expect(byId(root, 'push-blocker')?.textContent).toBe(text[reason])
        expect(labels(root)).not.toContain(text.turnOn)
        expect(rows(root)).toHaveLength(1)
    })

    test('an unreadable server file is said, with no button that could only fail', async () => {
        const root = await render({ state: 'unreadable' })
        expect(byId(root, 'push-unreadable')?.textContent).toBe(text.unreadable)
        expect(labels(root)).toEqual([])
    })

    test('a list that could not be read is said and the button stays', async () => {
        const root = await render({ state: 'failed' })
        expect(byId(root, 'push-load-failed')?.textContent).toBe(text.loadFailed)
        expect(labels(root)).toEqual([text.turnOn])
    })

    test.each([
        ['could not be read', { state: 'failed' } as PushDeviceList],
        ['is unreadable', { state: 'unreadable' } as PushDeviceList],
    ])('with push on here and a list that %s, push can still be turned off', async (_name, list) => {
        writePushMark({ id: OWN, key: 'k' })
        const root = await render(list)
        button(root, language.pluginsPage.bootLoadTurnOff).click()
        await settle()
        expect(mocks.turnPushOff).toHaveBeenCalledTimes(1)
    })

    test('the own row says This device and offers Turn off, another offers Remove', async () => {
        writePushMark({ id: OWN, key: 'k' })
        const root = await render(ok(own, other))
        const [mine, theirs] = rows(root)
        expect(mine.textContent).toContain(own.name)
        expect(mine.textContent).toContain(text.thisDevice)
        expect(mine.textContent).toContain(text.added(new Date(own.addedAt).toLocaleDateString()))
        expect(labels(mine)).toEqual([text.test, language.chatShellRename, language.pluginsPage.bootLoadTurnOff])
        expect(theirs.textContent).not.toContain(text.thisDevice)
        expect(labels(theirs)).toEqual([text.test, language.chatShellRename, language.remove])
        expect(labels(root)).not.toContain(text.turnOn)
    })

    test('the list shows while the check is still running, and is read again when it ends', async () => {
        let end: (result: string) => void = () => {}
        mocks.checkPush.mockReturnValue(new Promise((resolve) => { end = resolve }))
        writePushMark({ id: OWN, key: 'k' })
        const root = await render(ok(own))
        expect(rows(root)).toHaveLength(1)

        clearPushMark()
        mocks.listPushDevices.mockResolvedValue(ok())
        end('removed')
        await settle()

        expect(rows(root)).toHaveLength(0)
        expect(labels(root)).toEqual([text.turnOn])
    })
})

describe('the actions', () => {
    test.each([
        'dismissed', 'certificate', 'subscribeFailed', 'saveFailed',
    ] as const)('turning on that ends with %s says so', async (reason) => {
        mocks.turnPushOn.mockResolvedValue({ ok: false, reason } satisfies TurnOnResult)
        const root = await render(ok())
        button(root, text.turnOn).click()
        await settle()
        expect(byId(root, 'push-message')?.textContent).toBe(text[reason])
        expect(byId(root, 'push-message')?.getAttribute('role')).toBe('alert')
    })

    test('a permission refused in the prompt is said once', async () => {
        const root = await render(ok())
        mocks.turnPushOn.mockImplementation(async () => {
            mocks.pushBlocker.mockReturnValue('denied')
            return { ok: false, reason: 'denied' }
        })
        button(root, text.turnOn).click()
        await settle()
        expect(byId(root, 'push-blocker')?.textContent).toBe(text.denied)
        expect(byId(root, 'push-message')).toBeNull()
    })

    test('the buttons are off while an action runs, and the new device shows afterwards', async () => {
        let end: (result: TurnOnResult) => void = () => {}
        mocks.turnPushOn.mockReturnValue(new Promise((resolve) => { end = resolve }))
        const root = await render(ok(other))
        button(root, text.turnOn).click()
        await settle()
        expect([...root.querySelectorAll('button')].every((each) => each.disabled)).toBe(true)

        writePushMark({ id: OWN, key: 'k' })
        mocks.listPushDevices.mockResolvedValue(ok(own, other))
        end({ ok: true })
        await settle()

        expect(rows(root)).toHaveLength(2)
        expect([...root.querySelectorAll('button')].some((each) => each.disabled)).toBe(false)
        expect(labels(root)).not.toContain(text.turnOn)
    })

    test('rename asks with the present name and sends the trimmed one, cut to the server limit', async () => {
        const root = await render(ok(other))
        mocks.alertInput.mockResolvedValue(`  ${'x'.repeat(70)}  `)
        button(rows(root)[0], language.chatShellRename).click()
        await settle()
        expect(mocks.alertInput).toHaveBeenCalledWith(text.renamePrompt, [], other.name, { cancel: '' })
        expect(mocks.renamePushDevice).toHaveBeenCalledWith(OTHER, 'x'.repeat(60))
    })

    test.each(['', '   ', other.name])('rename answered with %j changes nothing', async (answer) => {
        const root = await render(ok(other))
        mocks.alertInput.mockResolvedValue(answer)
        button(rows(root)[0], language.chatShellRename).click()
        await settle()
        expect(mocks.renamePushDevice).not.toHaveBeenCalled()
    })

    test('a rename the server could not save is said', async () => {
        mocks.renamePushDevice.mockResolvedValue('failed')
        const root = await render(ok(other))
        mocks.alertInput.mockResolvedValue('Tablet')
        button(rows(root)[0], language.chatShellRename).click()
        await settle()
        expect(byId(root, 'push-message')?.textContent).toBe(text.saveFailed)
    })

    test('remove asks first and says that the device stays signed in', async () => {
        const root = await render(ok(other))
        mocks.alertConfirm.mockResolvedValueOnce(false)
        button(rows(root)[0], language.remove).click()
        await settle()
        expect(mocks.alertConfirm).toHaveBeenCalledWith(text.removeConfirm(other.name))
        expect(mocks.removePushDevice).not.toHaveBeenCalled()

        button(rows(root)[0], language.remove).click()
        await settle()
        expect(mocks.removePushDevice).toHaveBeenCalledWith(OTHER)
    })

    test.each([
        ['sent', 'testSent', 'status'],
        ['gone', 'testGone', 'alert'],
        ['signed-out', 'testSignedOut', 'alert'],
        ['blocked', 'testBlocked', 'alert'],
        ['busy', 'testBusy', 'alert'],
        ['refused', 'testRefused', 'alert'],
        ['unreachable', 'testUnreachable', 'alert'],
        ['failed', 'testFailed', 'alert'],
    ] as const)('a test that ends %s says %s', async (result, key, role) => {
        mocks.testPushDevice.mockResolvedValue(result satisfies PushTestResult)
        const root = await render(ok(other))
        button(root, text.test).click()
        await settle()
        expect(mocks.testPushDevice).toHaveBeenCalledWith(OTHER, text.testText)
        expect(byId(root, 'push-message')?.textContent).toBe(text[key])
        expect(byId(root, 'push-message')?.getAttribute('role')).toBe(role)
    })

    test('Turn off on the own row brings the button back', async () => {
        writePushMark({ id: OWN, key: 'k' })
        const root = await render(ok(own))
        mocks.turnPushOff.mockImplementation(async () => {
            clearPushMark()
            mocks.listPushDevices.mockResolvedValue(ok())
        })
        button(root, language.pluginsPage.bootLoadTurnOff).click()
        await settle()
        expect(labels(root)).toEqual([text.turnOn])
    })
})

describe('the reminders the server sends follow a change of the devices', () => {
    const rescans = vi.fn()
    let stop: () => void = () => {}
    beforeEach(() => { stop = onRescanRequest(rescans) })
    afterEach(() => { stop() })

    test('T45 turning push on runs the pass, then the reminder list is derived again', async () => {
        mocks.turnPushOn.mockResolvedValue({ ok: true })
        const root = await render(ok())
        expect(mocks.runRemindPass).not.toHaveBeenCalled()
        button(root, text.turnOn).click()
        await settle()
        expect(mocks.runRemindPass).toHaveBeenCalledTimes(1)
        expect(rescans).toHaveBeenCalledTimes(1)
    })

    test('a refused turn-on runs no pass', async () => {
        mocks.turnPushOn.mockResolvedValue({ ok: false, reason: 'saveFailed' })
        const root = await render(ok())
        button(root, text.turnOn).click()
        await settle()
        expect(mocks.runRemindPass).not.toHaveBeenCalled()
    })

    test('turning push off, renaming and removing run it too', async () => {
        writePushMark({ id: OWN, key: 'k' })
        mocks.alertInput.mockResolvedValue('New name')
        mocks.renamePushDevice.mockResolvedValue('done')
        mocks.removePushDevice.mockResolvedValue('done')
        const root = await render(ok(own, other))
        for (const label of [language.pluginsPage.bootLoadTurnOff, language.chatShellRename, language.remove]) {
            mocks.runRemindPass.mockClear()
            button(root, label).click()
            await settle()
            expect(mocks.runRemindPass).toHaveBeenCalledTimes(1)
        }
    })
})
