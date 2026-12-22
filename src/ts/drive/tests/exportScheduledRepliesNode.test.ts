// @vitest-environment happy-dom
/**
 * N-5, the Node side of the scheduled-reply export: an absent intake leaves nothing out, a deciding boot is waited for inside
 * the ceiling, a page whose boot never asked reads the capabilities itself, a record the server holds is named in a server confirm,
 * and a listing the pass could not read is unchecked.
 * Mutants the rows turn red: the Node branch dropped (the Android probe read instead), an absent intake read as unchecked, a pending
 * boot read as absent or waited for without bound, an undecided page read as none when the capabilities are unreadable, the Node
 * wording replaced by the device wording.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const platform = vi.hoisted(() => ({ node: true }))
const probe = vi.hoisted(() => ({ state: vi.fn() }))
const hub = vi.hoisted(() => ({ run: vi.fn(), status: vi.fn() }))

vi.mock('src/ts/platform', () => ({ get isNodeServer() { return platform.node } }))
vi.mock('src/ts/android/schedHost', () => ({ nativeSyncState: () => probe.state() }))
vi.mock('src/ts/process/utility/schedules/scheduleHostLifecycle', () => ({
    runIntakeForCount: (trigger: string) => hub.run(trigger),
    intakeStatus: () => hub.status(),
}))
const caps_ = vi.hoisted(() => vi.fn())
vi.mock('src/ts/process/utility/schedules/nodeRunnerTransport', () => ({ outboxCapable: () => caps_() }))
vi.mock('src/ts/alert',() => ({ alertConfirm: async () => true }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable({ type: 'none', msg: '' }), DBState: { db: {} }, selIdState: { selId: -1 } }
})
vi.mock('../exportShell', () => ({ confirmDuringExport: async () => true }))

import { language } from 'src/lang'
import { ExportCancelToken } from 'src/ts/exportCancel'
import { EXPORT_INTAKE_CEILING_MS, scheduledRepliesConfirmText, scheduledRepliesLeftOut } from '../exportScheduledReplies'
import type { ExportSession } from '../exportShell'

function sessionOf(): ExportSession {
    return {
        writer: null,
        describeAsset: (key) => key,
        cancel: new ExportCancelToken(),
        progress: {
            phase: () => { }, count: () => { }, bytes: () => { }, prompt: (ask) => ask(), sheet: (ask) => ask(),
            dialog: (open) => open(), dismissed: () => { }, done: () => { }, notice: () => { },
        },
    }
}

beforeEach(() => {
    vi.useFakeTimers()
    platform.node = true
    probe.state.mockReset()
    hub.run.mockReset()
    hub.status.mockReset()
    caps_.mockReset()
})

afterEach(() => {
    vi.useRealTimers()
})

describe('N-5 Node export', () => {
    test('an absent intake leaves nothing out and asks neither the pass nor the Android probe', async () => {
        hub.status.mockReturnValue('absent')
        await expect(scheduledRepliesLeftOut(sessionOf())).resolves.toEqual({ kind: 'none' })
        expect(hub.run).not.toHaveBeenCalled()
        expect(probe.state).not.toHaveBeenCalled()
    })

    test('one waiting record is counted and the confirm names the server and one reply', async () => {
        hub.status.mockReturnValue('registered')
        hub.run.mockResolvedValue({ held: 1, deferred: 0, unreadable: 0 })
        const left = await scheduledRepliesLeftOut(sessionOf())
        expect(left).toEqual({ kind: 'counted', total: 1, unreadable: 0 })
        expect(hub.run).toHaveBeenCalledWith('export')
        expect(scheduledRepliesConfirmText(left)).toBe(language.backupServerRepliesConfirm(1, 0))
        expect(language.backupServerRepliesConfirm(1, 0)).toContain('1 scheduled reply')
        expect(language.backupServerRepliesConfirm(1, 0)).toContain('server')
        expect(language.backupServerRepliesConfirm(1, 0)).not.toContain('device')
    })

    test('a pass counting nothing leaves nothing out', async () => {
        hub.status.mockReturnValue('registered')
        hub.run.mockResolvedValue({ held: 0, deferred: 0, unreadable: 0 })
        await expect(scheduledRepliesLeftOut(sessionOf())).resolves.toEqual({ kind: 'none' })
    })

    test.each([['a listing that could not be read (500)', null], ['no registered intake', 'unregistered']])('%s is unchecked with the server wording', async (_name, answer) => {
        hub.status.mockReturnValue('registered')
        hub.run.mockResolvedValue(answer)
        const left = await scheduledRepliesLeftOut(sessionOf())
        expect(left).toEqual({ kind: 'unchecked' })
        expect(scheduledRepliesConfirmText(left)).toBe(language.backupServerRepliesUncheckedConfirm)
        expect(language.backupServerRepliesUncheckedConfirm).not.toContain('device')
    })

    test('dropped records are not part of the count: only the pass count is read', async () => {
        hub.status.mockReturnValue('registered')
        hub.run.mockResolvedValue({ held: 0, deferred: 0, unreadable: 0, busy: 3 })
        await expect(scheduledRepliesLeftOut(sessionOf())).resolves.toEqual({ kind: 'none' })
    })

    test('a pending boot is waited for, then the decision is used', async () => {
        let decided = 'pending'
        hub.status.mockImplementation(() => decided)
        hub.run.mockResolvedValue({ held: 2, deferred: 0, unreadable: 1 })
        const pending = scheduledRepliesLeftOut(sessionOf())
        await vi.advanceTimersByTimeAsync(1000)
        expect(hub.run).not.toHaveBeenCalled()
        decided = 'registered'
        await vi.advanceTimersByTimeAsync(200)
        await expect(pending).resolves.toEqual({ kind: 'counted', total: 3, unreadable: 1 })
    })

    test.each([
        ['a failed capabilities read', 'unknown', { kind: 'unchecked' }],
        ['a server that reports an outbox no intake of this page reads', 'capable', { kind: 'unchecked' }],
        ['a readable answer without the outbox', 'not-capable', { kind: 'none' }],
    ])('a page whose boot never asked (undecided) asks the capabilities once, at once: %s', async (_name, caps, expected) => {
        hub.status.mockReturnValue('undecided')
        caps_.mockResolvedValue(caps)
        await expect(scheduledRepliesLeftOut(sessionOf())).resolves.toEqual(expected)
        expect(caps_).toHaveBeenCalledTimes(1)
        expect(hub.run).not.toHaveBeenCalled()
    })

    test('a boot that was deciding and then failed its capabilities read ends unchecked, never none', async () => {
        let decided = 'pending'
        hub.status.mockImplementation(() => decided)
        const pending = scheduledRepliesLeftOut(sessionOf())
        await vi.advanceTimersByTimeAsync(500)
        decided = 'undecided'
        await vi.advanceTimersByTimeAsync(200)
        await expect(pending).resolves.toEqual({ kind: 'unchecked' })
        expect(hub.run).not.toHaveBeenCalled()
    })

    test('a pending boot that becomes absent leaves nothing out', async () => {
        let decided = 'pending'
        hub.status.mockImplementation(() => decided)
        const pending = scheduledRepliesLeftOut(sessionOf())
        await vi.advanceTimersByTimeAsync(500)
        decided = 'absent'
        await vi.advanceTimersByTimeAsync(200)
        await expect(pending).resolves.toEqual({ kind: 'none' })
        expect(hub.run).not.toHaveBeenCalled()
    })

    test('a boot that never decides ends at the ceiling as unchecked and leaves no timer', async () => {
        hub.status.mockReturnValue('pending')
        const pending = scheduledRepliesLeftOut(sessionOf())
        await vi.advanceTimersByTimeAsync(EXPORT_INTAKE_CEILING_MS)
        await expect(pending).resolves.toEqual({ kind: 'unchecked' })
        await vi.advanceTimersByTimeAsync(1000)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('the Android path is unchanged off the Node server: the probe is asked and the device wording is used', async () => {
        platform.node = false
        probe.state.mockResolvedValue('open')
        hub.run.mockResolvedValue({ held: 1, deferred: 0, unreadable: 0 })
        const left = await scheduledRepliesLeftOut(sessionOf())
        expect(left).toEqual({ kind: 'counted', total: 1, unreadable: 0 })
        expect(hub.status).not.toHaveBeenCalled()
        expect(scheduledRepliesConfirmText(left)).toBe(language.backupScheduledRepliesConfirm(1, 0))
    })
})
