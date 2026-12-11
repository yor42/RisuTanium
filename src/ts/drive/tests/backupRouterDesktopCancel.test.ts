import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    open: vi.fn(),
    alertError: vi.fn(),
    openDesktopImportSource: vi.fn(),
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: h.open, save: vi.fn() }))
vi.mock('src/ts/platform', () => ({ isTauri: true, isNodeServer: false, isIOS: () => false }))
vi.mock('../../storage/tauriByteTransport', () => ({ transportKind: () => 'desktop' }))
vi.mock('../../alert', () => ({ alertError: h.alertError }))
vi.mock('../backupWorkGuard', () => ({ refuseBackupLoadWhileBusy: () => false }))
vi.mock('../backuplocal', () => ({
    backupPickerAccept: () => null,
    LoadLocalBackup: vi.fn(),
    LoadOpenedLocalBackup: vi.fn(),
    LoadPickedLocalBackup: vi.fn(),
    loadPickedBackupAtBoot: vi.fn(),
}))
vi.mock('../../android/hostBridge', () => ({ importPickArm: vi.fn(), importPickTake: vi.fn() }))
vi.mock('../../importSource', () => ({ openDesktopImportSource: h.openDesktopImportSource }))

import { loadBackupFromPicker } from '../backupRouter'

describe('desktop restore picker cancel', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    test('a cancelled native Open dialog ends canceled: no source opened, no notice, no restore', async () => {
        h.open.mockResolvedValue(null)
        const onPicked = vi.fn()
        const end = await loadBackupFromPicker({}, { onPicked })
        expect(end).toEqual({ outcome: 'canceled' })
        expect(h.open).toHaveBeenCalledTimes(1)
        expect(h.openDesktopImportSource).not.toHaveBeenCalled()
        expect(onPicked).not.toHaveBeenCalled()
        expect(h.alertError).not.toHaveBeenCalled()
    })

    test('a second pick after a cancel opens the dialog again (the router keeps no state of its own)', async () => {
        h.open.mockResolvedValue(null)
        await loadBackupFromPicker({}, {})
        await loadBackupFromPicker({}, {})
        expect(h.open).toHaveBeenCalledTimes(2)
    })
})
