// @vitest-environment happy-dom
/**
 * The scheduled-reply side of an export (T-B4): what the probe and the intake pass make of the count, the unchecked cases, the
 * ceiling, the export's cancel and the confirm text. The probe and the hub are scripted; the cancel token, the shell's confirm and
 * the language table are real. Mutants the rows turn red: an `unknown` probe read as none, an unregistered or null pass read as
 * none, the wait not raced with the cancel, the ceiling treated as none or removed.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const probe = vi.hoisted(() => ({ state: vi.fn() }))
const hub = vi.hoisted(() => ({ run: vi.fn() }))
const alerts = vi.hoisted(() => ({ confirm: vi.fn(async (_text: string) => true) }))

vi.mock('src/ts/android/schedHost', () => ({ nativeSyncState: () => probe.state() }))
vi.mock('src/ts/process/utility/schedules/scheduleHostLifecycle', () => ({ runIntakeForCount: (trigger: string) => hub.run(trigger) }))
vi.mock('src/ts/alert', () => ({ alertConfirm: (text: string) => alerts.confirm(text) }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable({ type: 'none', msg: '' }), DBState: { db: {} }, selIdState: { selId: -1 } }
})
// The shell's own module pulls the whole page graph; its confirm step is restated here as the shell writes it.
vi.mock('../exportShell', () => ({
    confirmDuringExport: async (session: ExportSession, asks: boolean, confirm: () => Promise<boolean>): Promise<boolean> => {
        session.cancel.throwIfCancelled()
        const answer = asks ? await session.progress.prompt(confirm) : await confirm()
        session.cancel.throwIfCancelled()
        return answer
    },
}))

import { language } from 'src/lang'
import { ExportCancelToken, ExportCancelledError } from 'src/ts/exportCancel'
import {
    confirmScheduledReplies, EXPORT_INTAKE_CEILING_MS, liveRtbExportScheduledReplies, scheduledRepliesConfirmText, scheduledRepliesLeftOut,
} from '../exportScheduledReplies'
import type { ExportSession } from '../exportShell'

function sessionOf(cancel: ExportCancelToken): ExportSession {
    return {
        writer: null,
        describeAsset: (key) => key,
        cancel,
        progress: {
            phase: () => { },
            count: () => { },
            bytes: () => { },
            prompt: (ask) => ask(),
            sheet: (ask) => ask(),
            dialog: (open) => open(),
            dismissed: () => { },
            done: () => { },
            notice: () => { },
        },
    }
}

let cancel: ExportCancelToken
let session: ExportSession

beforeEach(() => {
    vi.useFakeTimers()
    cancel = new ExportCancelToken()
    session = sessionOf(cancel)
    probe.state.mockReset()
    hub.run.mockReset()
    alerts.confirm.mockReset()
    alerts.confirm.mockImplementation(async () => true)
})

afterEach(() => {
    vi.useRealTimers()
})

describe('T-B4 what a backup written now would leave out', () => {
    test.each(['dormant', 'unavailable'] as const)('a %s probe leaves nothing out and runs no pass', async (state) => {
        probe.state.mockResolvedValue(state)
        await expect(scheduledRepliesLeftOut(session)).resolves.toEqual({ kind: 'none' })
        expect(hub.run).not.toHaveBeenCalled()
    })

    test('an unknown probe is unchecked, never none, and runs no pass', async () => {
        probe.state.mockResolvedValue('unknown')
        await expect(scheduledRepliesLeftOut(session)).resolves.toEqual({ kind: 'unchecked' })
        expect(hub.run).not.toHaveBeenCalled()
    })

    test('an open probe runs the pass with the export trigger and names the total and the unreadable part', async () => {
        probe.state.mockResolvedValue('open')
        hub.run.mockResolvedValue({ held: 2, deferred: 1, unreadable: 1 })
        await expect(scheduledRepliesLeftOut(session)).resolves.toEqual({ kind: 'counted', total: 4, unreadable: 1 })
        expect(hub.run).toHaveBeenCalledWith('export')
    })

    test('an open probe with an all-zero count leaves nothing out', async () => {
        probe.state.mockResolvedValue('open')
        hub.run.mockResolvedValue({ held: 0, deferred: 0, unreadable: 0 })
        await expect(scheduledRepliesLeftOut(session)).resolves.toEqual({ kind: 'none' })
    })

    test.each([['no registered intake', 'unregistered'], ['a pass that could not list or rejected', null]])('%s is unchecked, never none', async (_name, answer) => {
        probe.state.mockResolvedValue('open')
        hub.run.mockResolvedValue(answer)
        await expect(scheduledRepliesLeftOut(session)).resolves.toEqual({ kind: 'unchecked' })
    })

    test('a pass that never settles ends at the ceiling as unchecked', async () => {
        probe.state.mockResolvedValue('open')
        hub.run.mockReturnValue(new Promise(() => { }))
        const pending = scheduledRepliesLeftOut(session)
        await vi.advanceTimersByTimeAsync(EXPORT_INTAKE_CEILING_MS - 1)
        let settled = false
        void pending.then(() => { settled = true })
        await vi.advanceTimersByTimeAsync(0)
        expect(settled).toBe(false)
        await vi.advanceTimersByTimeAsync(1)
        await expect(pending).resolves.toEqual({ kind: 'unchecked' })
    })

    test('a probe that never settles ends at the ceiling as unchecked', async () => {
        probe.state.mockReturnValue(new Promise(() => { }))
        const pending = scheduledRepliesLeftOut(session)
        await vi.advanceTimersByTimeAsync(EXPORT_INTAKE_CEILING_MS)
        await expect(pending).resolves.toEqual({ kind: 'unchecked' })
    })

    test('a cancel during the wait rejects with the export cancel error and clears the ceiling timer', async () => {
        probe.state.mockResolvedValue('open')
        hub.run.mockReturnValue(new Promise(() => { }))
        const pending = scheduledRepliesLeftOut(session)
        const failure = expect(pending).rejects.toBeInstanceOf(ExportCancelledError)
        await vi.advanceTimersByTimeAsync(10)
        cancel.cancel()
        await failure
        expect(vi.getTimerCount()).toBe(0)
    })

    test('a settled wait clears the ceiling timer', async () => {
        probe.state.mockResolvedValue('open')
        hub.run.mockResolvedValue({ held: 0, deferred: 0, unreadable: 0 })
        await scheduledRepliesLeftOut(session)
        expect(vi.getTimerCount()).toBe(0)
    })
})

describe('T-B4 the confirm', () => {
    test('nothing is asked when nothing is left out', async () => {
        await expect(confirmScheduledReplies(session, { kind: 'none' })).resolves.toBe(true)
        expect(alerts.confirm).not.toHaveBeenCalled()
    })

    test('the counted confirm names the total and the unreadable part, and a decline is false', async () => {
        alerts.confirm.mockResolvedValue(false)
        await expect(confirmScheduledReplies(session, { kind: 'counted', total: 4, unreadable: 1 })).resolves.toBe(false)
        expect(alerts.confirm).toHaveBeenCalledWith(language.backupScheduledRepliesConfirm(4, 1))
        expect(language.backupScheduledRepliesConfirm(4, 1)).toContain('4 scheduled replies')
        expect(language.backupScheduledRepliesConfirm(4, 1)).toContain('1 of them could not be read')
    })

    test('the unchecked confirm asks its own text', async () => {
        await expect(confirmScheduledReplies(session, { kind: 'unchecked' })).resolves.toBe(true)
        expect(alerts.confirm).toHaveBeenCalledWith(language.backupScheduledRepliesUncheckedConfirm)
    })

    test('the text keeps singular and plural forms and names an unreadable part only when there is one', () => {
        expect(scheduledRepliesConfirmText({ kind: 'none' })).toBeNull()
        const one = language.backupScheduledRepliesConfirm(1, 0)
        expect(one).toContain('1 scheduled reply ')
        expect(one).toContain('does not include it')
        expect(one).not.toContain('could not be read')
        expect(language.backupScheduledRepliesConfirm(1, 1)).toContain('It could not be read.')
        expect(language.backupScheduledRepliesConfirm(3, 0)).not.toContain('could not be read')
    })

    test('the live side carries both steps', () => {
        const live = liveRtbExportScheduledReplies()
        expect(live.leftOut).toBe(scheduledRepliesLeftOut)
        expect(live.confirm).toBe(confirmScheduledReplies)
    })
})
