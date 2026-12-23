// @vitest-environment node
/**
 * The schedule lease (`server/node/scheduleLease.cjs`): lock acquisition,
 * raw-byte staleness on a monotonic clock, refresh, self-fence, takeover,
 * release and the timer set of every transition. Locks come from the real
 * `encodeLock`; the fs, clock and timers are the recording rig in
 * `scheduleTestHarness.ts`. Every row is a new rule proven by its mutant: the
 * base has no schedule lease, so there is no pre-fix reproducer.
 */
import { EventEmitter } from 'node:events'
import { existsSync, readFileSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import {
    DEFAULT_TEST_PERIODS,
    FOREIGN_NONCE,
    cleanupTempDirs,
    createClock,
    createLeaseRig,
    foreignLockText,
    leaseModule,
    listDir,
    lockPathOf,
    readLockFields,
    writeLockText,
    writeStateDoc,
    type LeaseCallbacks,
    type LeaseRig,
} from './scheduleTestHarness'

afterEach(() => {
    cleanupTempDirs()
})

const WRITE_OPS = ['openSync', 'writeSync', 'fsyncSync', 'renameSync', 'linkSync', 'unlinkSync']

function lockTemps(dir: string): string[] {
    return listDir(dir).filter((name) => name.startsWith('__schedule.lock.tmp-'))
}

// Puts the rig's lease behind a foreign lock; the stale count starts now.
function enterContender(rig: LeaseRig, text = foreignLockText()): void {
    writeLockText(rig.dir, text)
    expect(rig.lease.ensure()).toEqual({ state: 'contender', ioError: false })
}

function holderRig(options: Parameters<typeof createLeaseRig>[0] = {}): LeaseRig {
    const rig = createLeaseRig(options)
    expect(rig.lease.ensure().state).toBe('holder')
    return rig
}

function expectTimers(rig: LeaseRig, delays: number[]): void {
    expect(rig.timers.pending().map((entry) => entry.delay)).toEqual(delays)
}

describe('lock format helpers', () => {
    test('encodeLock writes the v1 members and parseDeclaredStaleMs reads only a positive safe integer of a v1 lock', () => {
        const text = foreignLockText({ staleMs: 600000 })
        expect(JSON.parse(text)).toMatchObject({ v: 1, nonce: FOREIGN_NONCE, lockBeat: 7, staleMs: 600000, refreshMs: 60000 })
        expect(leaseModule.parseDeclaredStaleMs(Buffer.from(text))).toBe(600000)
        expect(leaseModule.parseDeclaredStaleMs(Buffer.alloc(0))).toBeNull()
        expect(leaseModule.parseDeclaredStaleMs(Buffer.from('{"v":1,"stal'))).toBeNull()
        expect(leaseModule.parseDeclaredStaleMs(Buffer.from(JSON.stringify({ v: 2, staleMs: 600000 })))).toBeNull()
        expect(leaseModule.parseDeclaredStaleMs(Buffer.from(JSON.stringify({ v: 1, staleMs: 0 })))).toBeNull()
        expect(leaseModule.parseDeclaredStaleMs(Buffer.from(JSON.stringify({ v: 1, staleMs: 1.5 })))).toBeNull()
        expect(leaseModule.parseDeclaredStaleMs(Buffer.from(JSON.stringify({ v: 1, staleMs: '600' })))).toBeNull()
    })

    test('resolvePeriods keeps a set with room for a missed refresh and replaces one without it, with a warning', () => {
        const warnings: string[] = []
        const fine = { refreshMs: 200, staleMs: 400, pollMs: 100 }
        expect(leaseModule.resolvePeriods(fine, (message) => warnings.push(message))).toEqual(fine)
        expect(warnings).toEqual([])
        const tooTight = { refreshMs: 200, staleMs: 399, pollMs: 100 }
        expect(leaseModule.resolvePeriods(tooTight, (message) => warnings.push(message))).toEqual(DEFAULT_TEST_PERIODS)
        expect(warnings).toHaveLength(1)
    })
})

describe('T1-5c acquire', () => {
    test('an absent lock is written durably into a temp, hard-linked into place and the temp removed', () => {
        const rig = createLeaseRig()
        expect(rig.lease.ensure()).toEqual({ state: 'holder', ioError: false })
        expect(rig.rec.ops()).toEqual([
            'openSync lock-tmp',
            'writeSync lock-tmp',
            'fsyncSync lock-tmp',
            'closeSync lock-tmp',
            'linkSync lock-tmp>lock',
            'unlinkSync lock-tmp',
        ])
        expect(rig.rec.log[0]).toMatchObject({ flags: 'wx', mode: 0o600 })
        expect(rig.rec.openFds()).toEqual([])
        expect(lockTemps(rig.dir)).toEqual([])
        expect(readLockFields(rig.dir)).toMatchObject({ v: 1, lockBeat: 1, refreshMs: 60000, staleMs: 180000, pid: 4242, host: 'test-host' })
        expect(String(readLockFields(rig.dir).nonce)).toMatch(/^[0-9a-f]{32}$/)
    })

    test('a lock created between the absence check and the link leaves a contender and no temp', () => {
        const rig = createLeaseRig()
        rig.rec.hook('before', 'linkSync', 'lock-tmp>lock', () => writeLockText(rig.dir, foreignLockText()))
        expect(rig.lease.ensure()).toEqual({ state: 'contender', ioError: false })
        expect(lockTemps(rig.dir)).toEqual([])
        expect(readLockFields(rig.dir).nonce).toBe(FOREIGN_NONCE)
    })

    test('without hard links the lock is created exclusively by name', () => {
        const rig = createLeaseRig()
        rig.rec.fail('linkSync', 'lock-tmp>lock', { code: 'EPERM' })
        expect(rig.lease.ensure().state).toBe('holder')
        expect(rig.rec.ops()).toContain('openSync lock')
        expect(lockTemps(rig.dir)).toEqual([])
        expect(readLockFields(rig.dir)).toMatchObject({ v: 1, lockBeat: 1 })
    })
})

describe('T1-5a staleness is raw bytes on the monotonic clock', () => {
    test('a lock whose mtime and startedAt are old is taken only after 180 s of unchanged bytes', () => {
        const rig = createLeaseRig()
        enterContender(rig, foreignLockText({ startedAt: 1 }))
        const hourAgo = new Date(Date.now() - 3_600_000)
        utimesSync(lockPathOf(rig.dir), hourAgo, hourAgo)
        rig.clock.advance(179_999)
        rig.lease.tick()
        expect(rig.lease.state()).toBe('contender')
        rig.clock.advance(1)
        rig.lease.tick()
        expect(rig.lease.state()).toBe('holder')
    })

    test('the wall clock moving an hour with ten monotonic seconds takes nothing', () => {
        const rig = createLeaseRig()
        enterContender(rig)
        rig.wall.offset += 3_600_000
        rig.clock.advance(10_000)
        rig.lease.tick()
        expect(rig.lease.state()).toBe('contender')
    })

    test('a whitespace-only change that keeps nonce and lockBeat restarts the count', () => {
        const rig = createLeaseRig()
        const text = foreignLockText()
        enterContender(rig, text)
        rig.clock.advance(100_000)
        rig.lease.tick()
        writeLockText(rig.dir, `${text} `)
        rig.lease.tick()
        rig.clock.advance(100_000)
        rig.lease.tick()
        expect(rig.lease.state()).toBe('contender')
        rig.clock.advance(79_999)
        rig.lease.tick()
        expect(rig.lease.state()).toBe('contender')
        rig.clock.advance(1)
        rig.lease.tick()
        expect(rig.lease.state()).toBe('holder')
    })
})

describe('T1-5g unreadable lock bytes use the own period', () => {
    test.each([
        ['zero bytes', ''],
        ['truncated JSON', '{"v":1,"nonce":"abc","stal'],
        ['not JSON', 'garbage'],
    ])('%s: not taken at 179.999 s, taken at 180 s', (_name, text) => {
        const rig = createLeaseRig()
        enterContender(rig, text)
        rig.clock.advance(179_999)
        rig.lease.tick()
        expect(rig.lease.state()).toBe('contender')
        rig.clock.advance(1)
        rig.lease.tick()
        expect(rig.lease.state()).toBe('holder')
    })
})

describe('T1-5i declared stale period', () => {
    test.each([
        ['declared 600 s', foreignLockText({ staleMs: 600_000 }), 600_000],
        ['declared 10 h is capped at 30 min', foreignLockText({ staleMs: 36_000_000 }), 1_800_000],
        ['declared 60 s never shortens the own 180 s', foreignLockText({ staleMs: 60_000 }), 180_000],
        ['a v2 lock declaring 600 s is not honoured', JSON.stringify({ v: 2, nonce: 'x', staleMs: 600_000 }), 180_000],
    ])('%s', (_name, text, takenAfter) => {
        const rig = createLeaseRig()
        enterContender(rig, text)
        rig.clock.advance(takenAfter - 1)
        rig.lease.tick()
        expect(rig.lease.state()).toBe('contender')
        rig.clock.advance(1)
        rig.lease.tick()
        expect(rig.lease.state()).toBe('holder')
    })
})

describe('T1-5b a live holder is never taken over', () => {
    test('ten minutes of refreshes against a contender polling every 30 s keep the holder', () => {
        const clock = createClock()
        const dir = createLeaseRig({ clock }).dir
        const holder = createLeaseRig({ dir, clock, seed: 1 })
        const contender = createLeaseRig({ dir, clock, seed: 2 })
        expect(holder.lease.ensure().state).toBe('holder')
        expect(contender.lease.ensure().state).toBe('contender')
        for (let step = 1; step <= 20; step += 1) {
            clock.advance(30_000)
            if (step % 2 === 0) {
                holder.lease.tick()
            }
            contender.lease.tick()
            expect(contender.lease.state()).toBe('contender')
            expect(holder.lease.writeCheck()).toBe('own')
        }
        expect(readLockFields(dir).lockBeat).toBe(11)
    })
})

describe('T1-5j one winner of a contested takeover', () => {
    test('two contenders racing after the first rename leave exactly one holder', () => {
        const clock = createClock()
        const dir = createLeaseRig({ clock }).dir
        const first = createLeaseRig({ dir, clock, seed: 3 })
        const second = createLeaseRig({ dir, clock, seed: 4 })
        const stale = foreignLockText()
        writeLockText(dir, stale)
        first.lease.ensure()
        second.lease.ensure()
        clock.advance(180_000)
        // The second contender read the stale bytes before the first one's
        // rename, then runs its whole takeover after that rename and before
        // the first reads its own lock back.
        second.rec.fake('readFileSync', 'lock', () => Buffer.from(stale))
        first.rec.hook('after', 'renameSync', 'lock-tmp>lock', () => second.lease.tick())
        first.lease.tick()
        const states = [first.lease.state(), second.lease.state()].sort()
        expect(states).toEqual(['contender', 'holder'])
        expect(second.lease.state()).toBe('holder')
        expect(first.lease.writeCheck()).toBe('foreign')
        expect(second.lease.writeCheck()).toBe('own')
    })

    test('a takeover whose read-back is foreign leaves a contender that restarts its count', () => {
        const rig = createLeaseRig()
        enterContender(rig)
        rig.clock.advance(180_000)
        rig.rec.hook('after', 'renameSync', 'lock-tmp>lock', () => writeLockText(rig.dir, foreignLockText({ lockBeat: 99 })))
        rig.lease.tick()
        expect(rig.lease.state()).toBe('contender')
        rig.clock.advance(179_999)
        rig.lease.tick()
        expect(rig.lease.state()).toBe('contender')
    })
})

describe('T1-5d a foreign nonce ends holdership', () => {
    test('a refresh over a foreign lock leaves the foreign bytes and a contender', () => {
        const rig = holderRig()
        const text = foreignLockText()
        writeLockText(rig.dir, text)
        rig.clock.advance(60_000)
        rig.lease.tick()
        expect(readFileSync(lockPathOf(rig.dir), 'utf8')).toBe(text)
        expect(rig.lease.state()).toBe('contender')
        expect(lockTemps(rig.dir)).toEqual([])
    })
})

describe('writeCheck and the self-fence', () => {
    test('writeCheck answers own up to 119.999 s after the last confirmation and fenced from 120 s', () => {
        const rig = holderRig()
        rig.clock.advance(119_999)
        expect(rig.lease.isHolder()).toBe(true)
        expect(rig.lease.writeCheck()).toBe('own')
        rig.clock.advance(1)
        expect(rig.lease.isHolder()).toBe(false)
        expect(rig.lease.writeCheck()).toBe('fenced')
        expect(rig.lease.state()).toBe('holder')
    })

    test('writeCheck reads the lock: foreign and absent end holdership, a read error is io-error', () => {
        const foreign = holderRig()
        writeLockText(foreign.dir, foreignLockText())
        expect(foreign.lease.writeCheck()).toBe('foreign')
        expect(foreign.lease.state()).toBe('contender')

        const absent = holderRig()
        unlinkSync(lockPathOf(absent.dir))
        expect(absent.lease.writeCheck()).toBe('foreign')
        expect(absent.lease.state()).toBe('contender')

        const failing = holderRig()
        failing.rec.fail('readFileSync', 'lock', { code: 'EIO' })
        expect(failing.lease.writeCheck()).toBe('io-error')
        expect(failing.lease.state()).toBe('holder')
    })

    test('a refresh resets the confirmation, so a holder that keeps refreshing is never fenced', () => {
        const rig = holderRig()
        for (let index = 0; index < 5; index += 1) {
            rig.clock.advance(100_000)
            rig.lease.tick()
            expect(rig.lease.writeCheck()).toBe('own')
        }
    })
})

describe('T1-5k transitions arm exactly their target timer', () => {
    function timerRig(callbacks?: LeaseCallbacks): LeaseRig {
        return createLeaseRig({ autoTimers: true, callbacks })
    }

    function counting() {
        const counts = { acquired: 0, regained: 0, lost: 0 }
        return {
            counts,
            callbacks: {
                onAcquired: () => { counts.acquired += 1 },
                onRegained: () => { counts.regained += 1 },
                onLost: () => { counts.lost += 1 },
            },
        }
    }

    test('X1: no trigger file leaves the lease idle with no timer', () => {
        const rig = timerRig()
        rig.lease.startIfTriggered()
        expect(rig.lease.state()).toBe('idle')
        expectTimers(rig, [])
    })

    test('X2: a start with a trigger file acquires, arms the refresh timer and calls onAcquired once', () => {
        const { counts, callbacks } = counting()
        const rig = timerRig(callbacks)
        writeStateDoc(rig.dir, 1, {})
        rig.lease.startIfTriggered()
        expect(rig.lease.state()).toBe('holder')
        expectTimers(rig, [60_000])
        expect(counts).toEqual({ acquired: 1, regained: 0, lost: 0 })
    })

    test('X2: the runner file alone is a start trigger', () => {
        const rig = timerRig()
        rig.lease.startIfTriggered()
        expect(rig.lease.state()).toBe('idle')
        writeFileSync(join(rig.dir, '__schedule-runner.json'), '{}')
        rig.lease.startIfTriggered()
        expect(rig.lease.state()).toBe('holder')
        expectTimers(rig, [60_000])
    })

    test('X2: the pairing request file alone is a start trigger', () => {
        const rig = timerRig()
        rig.lease.startIfTriggered()
        expect(rig.lease.state()).toBe('idle')
        writeFileSync(join(rig.dir, '__schedule-runner-code.request'), '')
        rig.lease.startIfTriggered()
        expect(rig.lease.state()).toBe('holder')
        expectTimers(rig, [60_000])
    })

    test('X3: a start against a live lock becomes a contender with the poll timer and no callback', () => {
        const { counts, callbacks } = counting()
        const rig = timerRig(callbacks)
        writeStateDoc(rig.dir, 1, {})
        writeLockText(rig.dir, foreignLockText())
        rig.lease.startIfTriggered()
        expect(rig.lease.state()).toBe('contender')
        expectTimers(rig, [30_000])
        expect(counts.acquired).toBe(0)
    })

    test('X5 and X6: ensure from idle acquires with the refresh timer or contends with the poll timer', () => {
        const { counts, callbacks } = counting()
        const acquiring = timerRig(callbacks)
        expect(acquiring.lease.ensure().state).toBe('holder')
        expectTimers(acquiring, [60_000])
        expect(counts.acquired).toBe(1)

        const contending = timerRig()
        writeLockText(contending.dir, foreignLockText())
        expect(contending.lease.ensure().state).toBe('contender')
        expectTimers(contending, [30_000])
    })

    test('X8: ensure on a contender or a holder adds no timer', () => {
        const holder = timerRig()
        holder.lease.ensure()
        holder.lease.ensure()
        expectTimers(holder, [60_000])
        const contender = timerRig()
        writeLockText(contender.dir, foreignLockText())
        contender.lease.ensure()
        contender.lease.ensure()
        expectTimers(contender, [30_000])
    })

    test('X4 and X7: an acquire I/O error from idle stays idle with no timer', () => {
        const rig = timerRig()
        writeStateDoc(rig.dir, 1, {})
        rig.rec.fail('linkSync', 'lock-tmp>lock', { code: 'EACCES' })
        rig.rec.fail('openSync', 'lock', { code: 'EACCES' })
        rig.lease.startIfTriggered()
        expect(rig.lease.state()).toBe('idle')
        expectTimers(rig, [])
        expect(rig.lease.ensure()).toEqual({ state: 'idle', ioError: true })
        expectTimers(rig, [])
        expect(lockTemps(rig.dir)).toEqual([])
    })

    test('X9: a poll that finds the lock absent acquires, clears the poll timer and then holds across ten refreshes', () => {
        const { counts, callbacks } = counting()
        const rig = timerRig(callbacks)
        enterContender(rig)
        expectTimers(rig, [30_000])
        unlinkSync(lockPathOf(rig.dir))
        rig.timers.fire()
        expect(rig.lease.state()).toBe('holder')
        expectTimers(rig, [60_000])
        expect(counts.acquired).toBe(1)
        for (let index = 0; index < 10; index += 1) {
            rig.timers.fire()
            expectTimers(rig, [60_000])
        }
        expect(readLockFields(rig.dir).lockBeat).toBe(11)
        expect(rig.lease.writeCheck()).toBe('own')
        expect(lockTemps(rig.dir)).toEqual([])
    })

    test('X10: a takeover inside a poll tick holds with exactly one refresh timer across ten refreshes', () => {
        const { counts, callbacks } = counting()
        const rig = timerRig(callbacks)
        enterContender(rig)
        for (let poll = 1; poll <= 5; poll += 1) {
            rig.timers.fire()
            expect(rig.lease.state()).toBe('contender')
            expectTimers(rig, [30_000])
        }
        rig.timers.fire()
        expect(rig.lease.state()).toBe('holder')
        expectTimers(rig, [60_000])
        expect(counts.acquired).toBe(1)
        for (let index = 0; index < 10; index += 1) {
            rig.timers.fire()
            expectTimers(rig, [60_000])
        }
        expect(readLockFields(rig.dir).lockBeat).toBe(11)
        expect(rig.lease.writeCheck()).toBe('own')
    })

    test('X11: fresh bytes, changed bytes, a foreign read-back, a lost ENOENT acquire and a read error each leave one poll timer', () => {
        const fresh = timerRig()
        enterContender(fresh)
        fresh.timers.fire()
        expect(fresh.lease.state()).toBe('contender')
        expectTimers(fresh, [30_000])

        const changed = timerRig()
        enterContender(changed)
        writeLockText(changed.dir, foreignLockText({ lockBeat: 8 }))
        changed.timers.fire()
        expectTimers(changed, [30_000])

        const readBack = timerRig()
        enterContender(readBack)
        readBack.clock.advance(180_000)
        readBack.rec.hook('after', 'renameSync', 'lock-tmp>lock', () => writeLockText(readBack.dir, foreignLockText({ lockBeat: 99 })))
        readBack.timers.fire()
        expect(readBack.lease.state()).toBe('contender')
        expectTimers(readBack, [30_000])

        const lostRace = timerRig()
        enterContender(lostRace)
        unlinkSync(lockPathOf(lostRace.dir))
        lostRace.rec.hook('before', 'linkSync', 'lock-tmp>lock', () => writeLockText(lostRace.dir, foreignLockText()))
        lostRace.timers.fire()
        expect(lostRace.lease.state()).toBe('contender')
        expectTimers(lostRace, [30_000])
        expect(lockTemps(lostRace.dir)).toEqual([])

        const failing = timerRig()
        enterContender(failing)
        failing.rec.fail('readFileSync', 'lock', { code: 'EIO' })
        failing.timers.fire()
        expect(failing.lease.state()).toBe('contender')
        expectTimers(failing, [30_000])
    })

    test('X12: a successful refresh re-arms the refresh timer and, after the fence, calls onRegained', () => {
        const { counts, callbacks } = counting()
        const rig = timerRig(callbacks)
        rig.lease.ensure()
        rig.timers.fire()
        expectTimers(rig, [60_000])
        expect(readLockFields(rig.dir).lockBeat).toBe(2)
        expect(counts.regained).toBe(0)
        // The refresh arrives late: no request observed the fence in between.
        rig.clock.advance(125_000)
        rig.timers.fire()
        expect(counts.regained).toBe(1)
        expect(rig.lease.state()).toBe('holder')
        expectTimers(rig, [60_000])
        rig.timers.fire()
        expect(counts.regained).toBe(1)
    })

    test('X12: a fence observed by isHolder or writeCheck still calls onRegained at the next refresh', () => {
        for (const observe of [() => undefined, (rig: LeaseRig) => rig.lease.isHolder(), (rig: LeaseRig) => rig.lease.writeCheck()]) {
            const { counts, callbacks } = counting()
            const rig = timerRig(callbacks)
            rig.lease.ensure()
            rig.clock.advance(120_000)
            observe(rig)
            rig.timers.fire()
            expect(counts.regained).toBe(1)
        }
    })

    test('X13: a refresh I/O failure at the temp write or the rename re-arms and the next refresh succeeds', () => {
        const writing = timerRig()
        writing.lease.ensure()
        writing.rec.fail('writeSync', 'lock-tmp', { code: 'ENOSPC' }, true)
        writing.timers.fire()
        expect(writing.lease.state()).toBe('holder')
        expectTimers(writing, [60_000])
        expect(readLockFields(writing.dir).lockBeat).toBe(1)
        writing.timers.fire()
        expect(readLockFields(writing.dir).lockBeat).toBe(2)
        expect(lockTemps(writing.dir)).toEqual([])

        const renaming = timerRig()
        renaming.lease.ensure()
        renaming.rec.fail('renameSync', 'lock-tmp>lock', { code: 'EPERM' }, true)
        renaming.timers.fire()
        expect(renaming.lease.state()).toBe('holder')
        expectTimers(renaming, [60_000])
        expect(lockTemps(renaming.dir)).toEqual([])
        renaming.timers.fire()
        expect(readLockFields(renaming.dir).lockBeat).toBe(2)

        const reading = timerRig()
        reading.lease.ensure()
        reading.rec.fail('readFileSync', 'lock', { code: 'EIO' }, true)
        reading.timers.fire()
        expect(reading.lease.state()).toBe('holder')
        expectTimers(reading, [60_000])
        expect(lockTemps(reading.dir)).toEqual([])
    })

    test('X14: a foreign nonce or an absent lock at a refresh clears the refresh timer, arms the poll and calls onLost', () => {
        const foreign = counting()
        const rig = timerRig(foreign.callbacks)
        rig.lease.ensure()
        const text = foreignLockText()
        writeLockText(rig.dir, text)
        rig.timers.fire()
        expect(rig.lease.state()).toBe('contender')
        expectTimers(rig, [30_000])
        expect(foreign.counts.lost).toBe(1)
        expect(readFileSync(lockPathOf(rig.dir), 'utf8')).toBe(text)
        expect(lockTemps(rig.dir)).toEqual([])

        const absent = counting()
        const second = timerRig(absent.callbacks)
        second.lease.ensure()
        unlinkSync(lockPathOf(second.dir))
        second.timers.fire()
        expect(second.lease.state()).toBe('contender')
        expectTimers(second, [30_000])
        expect(absent.counts.lost).toBe(1)
        expect(lockTemps(second.dir)).toEqual([])
    })

    test('X15: a foreign nonce found by writeCheck clears the refresh timer, arms the poll and calls onLost', () => {
        const { counts, callbacks } = counting()
        const rig = timerRig(callbacks)
        rig.lease.ensure()
        writeLockText(rig.dir, foreignLockText())
        expect(rig.lease.writeCheck()).toBe('foreign')
        expect(rig.lease.state()).toBe('contender')
        expectTimers(rig, [30_000])
        expect(counts.lost).toBe(1)
    })

    test('X16 / T1-13.vii: a throwing onAcquired is contained at ensure, at a poll acquire and at a takeover', () => {
        const callbacks = { onAcquired: () => { throw new Error('boom') } }
        const ensured = timerRig(callbacks)
        expect(ensured.lease.ensure().state).toBe('holder')
        expectTimers(ensured, [60_000])

        const absent = timerRig(callbacks)
        enterContender(absent)
        unlinkSync(lockPathOf(absent.dir))
        expect(() => absent.timers.fire()).not.toThrow()
        expect(absent.lease.state()).toBe('holder')
        expectTimers(absent, [60_000])

        const stale = timerRig(callbacks)
        enterContender(stale)
        stale.clock.advance(180_000)
        expect(() => stale.timers.fire()).not.toThrow()
        expect(stale.lease.state()).toBe('holder')
        expectTimers(stale, [60_000])
        expect(stale.logs.some((message) => message.includes('onAcquired'))).toBe(true)
    })

    test('X16: a throwing onRegained still advances the refresh', () => {
        const rig = timerRig({ onRegained: () => { throw new Error('boom') } })
        rig.lease.ensure()
        rig.clock.advance(130_000)
        expect(() => rig.timers.fire()).not.toThrow()
        expectTimers(rig, [60_000])
        expect(readLockFields(rig.dir).lockBeat).toBe(2)
    })
})

describe('T1-9u an unused lease does nothing', () => {
    test('with no trigger file and no request, ten minutes of fake time write nothing and arm nothing', () => {
        const rig = createLeaseRig({ autoTimers: true })
        rig.lease.startIfTriggered()
        rig.clock.advance(600_000)
        expect(rig.lease.state()).toBe('idle')
        expectTimers(rig, [])
        expect(rig.rec.log.filter((entry) => WRITE_OPS.includes(entry.op))).toEqual([])
        expect(existsSync(lockPathOf(rig.dir))).toBe(false)
    })
})

describe('T1-10u release on signals and exit', () => {
    function signalRig(prepare: (rig: LeaseRig) => void = () => undefined) {
        const rig = createLeaseRig()
        rig.lease.ensure()
        prepare(rig)
        const proc = new EventEmitter()
        const exits: number[] = []
        leaseModule.installReleaseOnSignals({ proc, lease: rig.lease, exit: (code) => exits.push(code) })
        return { rig, proc, exits }
    }

    test('SIGTERM removes the own lock and exits 143', () => {
        const { rig, proc, exits } = signalRig()
        proc.emit('SIGTERM')
        expect(existsSync(lockPathOf(rig.dir))).toBe(false)
        expect(exits).toEqual([143])
    })

    test('SIGINT exits 130 and also removes the own lock', () => {
        const { rig, proc, exits } = signalRig()
        proc.emit('SIGINT')
        expect(existsSync(lockPathOf(rig.dir))).toBe(false)
        expect(exits).toEqual([130])
    })

    test('SIGHUP removes the own lock and exits 129', () => {
        const { rig, proc, exits } = signalRig()
        proc.emit('SIGHUP')
        expect(existsSync(lockPathOf(rig.dir))).toBe(false)
        expect(exits).toEqual([129])
    })

    test('a foreign lock stays byte-identical and the exit code is still 143', () => {
        const text = foreignLockText()
        const { rig, proc, exits } = signalRig((prepared) => writeLockText(prepared.dir, text))
        proc.emit('SIGTERM')
        expect(readFileSync(lockPathOf(rig.dir), 'utf8')).toBe(text)
        expect(exits).toEqual([143])
    })

    test('an idle lease exits 143 with no fs call at all', () => {
        const rig = createLeaseRig()
        const proc = new EventEmitter()
        const exits: number[] = []
        leaseModule.installReleaseOnSignals({ proc, lease: rig.lease, exit: (code) => exits.push(code) })
        proc.emit('SIGTERM')
        expect(exits).toEqual([143])
        expect(rig.rec.log).toEqual([])
    })

    test('the exit event removes an own lock and keeps a foreign one', () => {
        const own = signalRig()
        own.proc.emit('exit')
        expect(existsSync(lockPathOf(own.rig.dir))).toBe(false)
        expect(own.exits).toEqual([])

        const text = foreignLockText()
        const foreign = signalRig((prepared) => writeLockText(prepared.dir, text))
        foreign.proc.emit('exit')
        expect(readFileSync(lockPathOf(foreign.rig.dir), 'utf8')).toBe(text)
    })

    test('a failing unlink or a throwing releaseSync never skips the exit', () => {
        const unlinking = signalRig((prepared) => prepared.rec.fail('unlinkSync', 'lock', { code: 'EPERM' }))
        unlinking.proc.emit('SIGTERM')
        expect(unlinking.exits).toEqual([143])

        const proc = new EventEmitter()
        const exits: number[] = []
        leaseModule.installReleaseOnSignals({
            proc,
            lease: { releaseSync: () => { throw new Error('boom') } },
            exit: (code) => exits.push(code),
        })
        proc.emit('SIGINT')
        expect(exits).toEqual([130])
    })

    test('releaseSync also clears the pending timer', () => {
        const rig = createLeaseRig({ autoTimers: true })
        rig.lease.ensure()
        expectTimers(rig, [60_000])
        rig.lease.releaseSync()
        expectTimers(rig, [])
    })
})
