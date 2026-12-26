// @vitest-environment happy-dom
/**
 * What a click on a notification that names a conversation does (`../conversationOpen`). REAL: the module and the Settings
 * entry's choice. STUBBED: the restore and busy state, the Utility gate, the Utility entry and the Settings > Reminders entry.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({ restoring: false, busy: [] as string[], utility: true }))
const entry = vi.hoisted(() => ({ open: vi.fn(), leave: vi.fn() }))
const reminders = vi.hoisted(() => vi.fn())

vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => world.restoring }))
vi.mock('src/ts/process/memory/busyActions', () => ({ busyKinds: () => world.busy }))
vi.mock('src/lib/Utility/utilityGate', () => ({ utilityVisible: () => world.utility }))
vi.mock('src/lib/Utility/hybridEntry', () => ({ openHomeConversation: entry.open, openWaitingQuestions: entry.leave }))
vi.mock('src/lib/Utility/remindersSettingsEntry', () => ({ openRemindersSettings: reminders }))

import { openNoticeConversation } from '../conversationOpen'

beforeEach(() => {
    world.restoring = false
    world.busy = []
    world.utility = true
    entry.open.mockReset().mockResolvedValue(true)
    entry.leave.mockReset().mockResolvedValue(undefined)
    reminders.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('a click that names a conversation', () => {
    test('opens it on the Utility screen and leaves what lies over it', async () => {
        await openNoticeConversation('conv-1')

        expect(entry.open).toHaveBeenCalledWith('conv-1')
        expect(entry.leave).toHaveBeenCalledTimes(1)
        expect(reminders).not.toHaveBeenCalled()
    })

    test.each([
        ['no conversation', null, () => { }],
        ['a deleted or declined conversation', 'conv-1', () => { entry.open.mockResolvedValue(false) }],
        ['a page without Utility', 'conv-1', () => { world.utility = false }],
        ['an open that throws', 'conv-1', () => { entry.open.mockRejectedValue(new Error('engine')) }],
        ['leaving what lies over it that throws', 'conv-1', () => { entry.leave.mockRejectedValue(new Error('leave')) }],
    ] as const)('leads to Settings > Reminders for %s', async (_name, id, arrange) => {
        arrange()

        await openNoticeConversation(id)

        expect(reminders).toHaveBeenCalledTimes(1)
    })

    test.each([
        ['a restore', () => { world.restoring = true }],
        ['an import', () => { world.busy = ['import'] }],
        ['a backup load', () => { world.busy = ['backupLoad'] }],
    ])('opens nothing while %s runs', async (_name, arrange) => {
        arrange()

        await openNoticeConversation('conv-1')

        expect(entry.open).not.toHaveBeenCalled()
        expect(reminders).not.toHaveBeenCalled()
    })

    test('never rejects, even when Settings fails too', async () => {
        entry.open.mockRejectedValue(new Error('engine'))
        reminders.mockImplementation(() => { throw new Error('settings') })

        await expect(openNoticeConversation('conv-1')).resolves.toBeUndefined()
    })
})
