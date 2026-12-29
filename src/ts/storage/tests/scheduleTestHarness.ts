/**
 * Shared rig for the schedule lease and schedule state unit tests: a recording
 * synchronous fs with per-operation fault and hook points, a fake monotonic
 * clock, fake timers and real temporary directories. The two modules under test
 * (`server/node/scheduleLease.cjs`, `server/node/scheduleState.cjs`) are loaded
 * from the repository, or from the directory named by
 * `RISU_SCHEDULE_MODULE_DIR` when a scratch copy is mutated.
 */
import * as nodeFs from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

export interface LeaseCallbacks {
    onAcquired?: () => void
    onRegained?: () => void
    onLost?: () => void
}

export type LeaseState = 'idle' | 'contender' | 'holder'

export interface LeaseApi {
    setCallbacks(callbacks: LeaseCallbacks): void
    startIfTriggered(): void
    ensure(): { state: LeaseState, ioError: boolean }
    tick(): void
    writeCheck(): 'own' | 'foreign' | 'fenced' | 'io-error'
    isHolder(): boolean
    state(): LeaseState
    releaseSync(): void
    stop(): void
}

export interface Periods {
    refreshMs: number
    staleMs: number
    pollMs: number
}

export interface LockFields {
    nonce: string
    lockBeat: number
    refreshMs: number
    staleMs: number
    pid: number
    host: string
    startedAt: number
}

export interface LeaseModule {
    LOCK_NAME: string
    LOCK_TEMP_PATTERN: RegExp
    DEFAULT_PERIODS: Periods
    DECLARED_STALE_CAP_MS: number
    encodeLock(fields: LockFields): string
    parseDeclaredStaleMs(buffer: Buffer | string): number | null
    resolvePeriods(periods: Periods, log?: (message: string) => void): Periods
    createScheduleLease(options: Record<string, unknown>): LeaseApi
    installReleaseOnSignals(options: {
        proc: { on(name: string, listener: () => void): unknown }
        lease: { releaseSync(): void }
        exit: (code: number) => void
    }): void
}

export interface Answer {
    status: number
    body: Record<string, unknown>
}

export interface PutValue {
    kind: 'change' | 'notice' | 'restore-clear'
    ifRev: number
    writeId: string
    doc: Record<string, unknown>
    replaceUnreadable?: boolean
}

export interface DecodedState {
    mode: 'absent' | 'unreadable' | 'ok'
    rev: number
    doc: Record<string, unknown> | null
    extra: Record<string, unknown>
}

export interface OutboxView {
    mode: 'absent' | 'unreadable' | 'ok'
    g: number
    epoch: string
}

export interface StateApi {
    read(query?: { since?: number, writeId?: string }): Answer
    put(value: PutValue): Answer
    loadSync(): void
    sweepTemps(): void
    isLoaded(): boolean
    outboxView(): OutboxView
    holderReady(kind: string): Answer | null
    guardWrite(kind: string, tmp: string | null): Answer | null
    loadGeneration(): number
    acquisitionCount(): number
}

export interface StateModule {
    STATE_NAME: string
    STATE_LIMIT_BYTES: number
    SWEEP_PATTERN: RegExp
    StateIoError: new (code: string, message?: string) => Error & { code: string }
    encodeStateFile(value: { rev: number, doc: Record<string, unknown>, extra?: Record<string, unknown> }): string
    decodeStateFile(fs: ScheduleFs, filePath: string, limitBytes: number): DecodedState
    restoreGenOf(doc: Record<string, unknown> | null): number
    outboxEpochOf(extra: Record<string, unknown> | undefined): string
    parsePutBody(body: unknown): { ok: true, value: PutValue } | { status: number, body: Record<string, unknown> }
    parseReadQuery(query: unknown): { ok: true, value: { since?: number, writeId?: string } } | { status: number, body: Record<string, unknown> }
    createScheduleState(options: Record<string, unknown>): StateApi
}

export interface ScheduleFs {
    openSync(target: string, flags: string, mode?: number): number
    writeSync(fd: number, buffer: Buffer, offset: number, length: number): number
    fsyncSync(fd: number): void
    closeSync(fd: number): void
    readFileSync(target: string): Buffer
    renameSync(from: string, to: string): void
    linkSync(from: string, to: string): void
    unlinkSync(target: string): void
    existsSync(target: string): boolean
    statSync(target: string): nodeFs.Stats
    readdirSync(target: string): string[]
    mkdirSync(target: string, options?: nodeFs.MakeDirectoryOptions): void
    readSync(fd: number, buffer: Buffer, offset: number, length: number, position: number): number
    fstatSync(fd: number): nodeFs.Stats
}

export interface OutboxLimits {
    count: number
    bytes: number
    headerBytes: number
    bodyBytes: number
    rangeBytes: number
    headFirst: number
    headMax: number
}

export type OutboxClass = 'deliver' | 'dropped' | 'unreadable'

export interface ClassifyHead {
    size: number
    bytes: Buffer
}

export interface ClassifyContext {
    docMode: 'absent' | 'unreadable' | 'ok'
    g: number
    epoch: string
}

export interface ClassifyResult {
    class: OutboxClass
    header?: Record<string, unknown>
    headLen?: number
}

export interface OutboxApi {
    append(request: unknown): Answer
    list(query?: Record<string, unknown>): Answer
    readBody(request: { key: unknown, offset: unknown, len: unknown }): Answer
    consume(request: { key: unknown, as: unknown, restoreGen?: unknown }): Answer
    take(request: { key: unknown, by: unknown, restoreGen: unknown, free?: unknown }): Answer
    full(): boolean
    totals(): { count: number, bytes: number }
}

export interface OutboxModule {
    OUTBOX_DIR: string
    KEY_PATTERN: RegExp
    OUTBOX_LIMITS: OutboxLimits
    MAX_RECORD_BYTES: number
    REQUEST_LIMIT: number
    KNOWN_NEEDS: string[]
    TEMP_NAME_PATTERN: RegExp
    encodeRecord(value: { epoch: string, storedAt: number, headerLine: string, body: Buffer }): Buffer
    classifyRecord(head: ClassifyHead, context: ClassifyContext, fileKey: string, limits?: OutboxLimits): ClassifyResult
    createScheduleOutbox(options: Record<string, unknown>): OutboxApi
}

const requireModule = createRequire(import.meta.url)

function moduleFile(name: string): string {
    const override = process.env.RISU_SCHEDULE_MODULE_DIR
    if (override !== undefined && override !== '') {
        return join(override, name)
    }
    return resolve(import.meta.dirname, '../../../../server/node', name)
}

export const leaseModule = requireModule(moduleFile('scheduleLease.cjs')) as LeaseModule
export const stateModule = requireModule(moduleFile('scheduleState.cjs')) as StateModule
export const outboxModule = requireModule(moduleFile('scheduleOutbox.cjs')) as OutboxModule

/* ---------------------------------------------------------------- tmp dirs */

const trackedDirs: string[] = []

export function makeTempDir(prefix = 'risu-schedule-'): string {
    const dir = nodeFs.mkdtempSync(join(tmpdir(), prefix))
    trackedDirs.push(dir)
    return dir
}

export function cleanupTempDirs(): void {
    while (trackedDirs.length > 0) {
        const dir = trackedDirs.pop() as string
        nodeFs.rmSync(dir, { recursive: true, force: true })
    }
}

export function listDir(dir: string): string[] {
    return nodeFs.readdirSync(dir).sort()
}

/* ------------------------------------------------------------ fake clock */

export interface FakeClock {
    now(): number
    advance(ms: number): void
    set(ms: number): void
}

export function createClock(start = 1000): FakeClock {
    let current = start
    return {
        now: () => current,
        advance(ms: number) {
            current += ms
        },
        set(ms: number) {
            current = ms
        },
    }
}

export interface TimerHandle {
    id: number
    unref(): void
}

export interface PendingTimer {
    delay: number
    due: number
}

export interface FakeTimers {
    api: {
        setTimeout(callback: () => void, delay: number): TimerHandle
        clearTimeout(handle: TimerHandle): void
    }
    pending(): PendingTimer[]
    // Runs the earliest pending timer, moving the clock to its due time first
    // unless the clock is already past it.
    fire(): void
}

export function createFakeTimers(clock: FakeClock): FakeTimers {
    interface Entry { handle: TimerHandle, callback: () => void, delay: number, due: number }
    let entries: Entry[] = []
    let nextId = 1
    return {
        api: {
            setTimeout(callback, delay) {
                const handle: TimerHandle = { id: nextId++, unref() {} }
                entries.push({ handle, callback, delay, due: clock.now() + delay })
                return handle
            },
            clearTimeout(handle) {
                entries = entries.filter((entry) => entry.handle !== handle)
            },
        },
        pending: () => entries.map((entry) => ({ delay: entry.delay, due: entry.due })),
        fire() {
            if (entries.length === 0) {
                throw new Error('no pending timer to fire')
            }
            entries.sort((a, b) => a.due - b.due)
            const [first] = entries.splice(0, 1)
            if (first.due > clock.now()) {
                clock.set(first.due)
            }
            first.callback()
        },
    }
}

/* -------------------------------------------------------------- random */

// Distinct bytes per call; `seed` keeps two leases from drawing equal nonces.
export function createRandom(seed = 0): (size: number) => Buffer {
    let counter = 0
    return (size: number) => {
        counter += 1
        const bytes = Buffer.alloc(size, seed & 0xff)
        bytes.writeUInt16BE(counter & 0xffff, 0)
        bytes[size - 1] = (seed >> 8) & 0xff
        return bytes
    }
}

/* --------------------------------------------------------- recording fs */

export interface FsEntry {
    op: string
    label: string
    flags?: string
    mode?: number
}

export type FaultSpec = { code: string } | (() => Error)

interface Fault {
    op: string
    match: string
    make: () => Error
    once: boolean
    spent: boolean
}

interface Hook {
    phase: 'before' | 'after'
    op: string
    match: string
    fn: () => void
    once: boolean
    spent: boolean
}

interface Fake {
    op: string
    match: string
    produce: () => unknown
    once: boolean
    spent: boolean
}

export interface RecordingFs {
    fs: ScheduleFs
    log: FsEntry[]
    // Entries as `op label`, in call order.
    ops(): string[]
    clearLog(): void
    // Makes `op` on `match` (a label such as `state` or `lock-tmp>lock`, or an
    // exact file name) throw until `clearFaults` or, with `once`, a single time.
    fail(op: string, match: string, spec: FaultSpec, once?: boolean): void
    clearFaults(): void
    hook(phase: 'before' | 'after', op: string, match: string, fn: () => void, once?: boolean): void
    openFds(): number[]
    // Answers `op` on `match` with `produce()` instead of touching the disk: a
    // read that happened earlier than the files now say.
    fake(op: string, match: string, produce: () => unknown, once?: boolean): void
}

export function errorWithCode(code: string): Error {
    return Object.assign(new Error(`${code}: injected`), { code })
}

export function createRecordingFs(saveDir: string, options: { fakeDirSync?: boolean } = {}): RecordingFs {
    const fakeDirSync = options.fakeDirSync ?? true
    const log: FsEntry[] = []
    const faults: Fault[] = []
    const hooks: Hook[] = []
    const fakes: Fake[] = []
    const fdLabels = new Map<number, string>()
    const fakeFds = new Set<number>()
    let nextFakeFd = 100000
    const saveRoot = resolve(saveDir)
    const outboxRoot = join(saveRoot, '__schedule-outbox')

    function labelOf(target: string): string {
        const resolved = resolve(target)
        if (resolved === saveRoot) {
            return 'dir'
        }
        if (resolved === outboxRoot) {
            return 'outbox-dir'
        }
        const name = basename(target)
        if (name === '__schedule-state.json') return 'state'
        if (name === '__schedule.lock') return 'lock'
        if (name.startsWith('__schedule-state.json.tmp-')) return 'state-tmp'
        if (name.startsWith('__schedule.lock.tmp-')) return 'lock-tmp'
        if (name.endsWith('.rec')) return 'rec'
        if (name.includes('.rec.tmp-')) return 'rec-tmp'
        if (name === '__schedule-runner.json') return 'binding'
        if (name.startsWith('__schedule-runner.json.tmp-')) return 'binding-tmp'
        if (name === '__schedule-runner-code.request') return 'code-request'
        if (name === '__schedule-runner-code') return 'code'
        if (name.startsWith('__schedule-runner-code.tmp-')) return 'code-tmp'
        if (name === '__known_public_key_hashes.json') return 'keys'
        if (name.startsWith('__known_public_key_hashes.json.tmp-')) return 'keys-tmp'
        return name
    }

    function matches(match: string, label: string, names: string[]): boolean {
        return match === label || names.includes(match)
    }

    function runHooks(phase: 'before' | 'after', op: string, label: string, names: string[]): void {
        for (const hook of hooks) {
            if (hook.phase === phase && hook.op === op && !hook.spent && matches(hook.match, label, names)) {
                if (hook.once) {
                    hook.spent = true
                }
                hook.fn()
            }
        }
    }

    function throwFault(op: string, label: string, names: string[]): void {
        for (const fault of faults) {
            if (fault.op === op && !fault.spent && matches(fault.match, label, names)) {
                if (fault.once) {
                    fault.spent = true
                }
                throw fault.make()
            }
        }
    }

    function run<T>(op: string, label: string, names: string[], extra: Partial<FsEntry>, real: () => T): T {
        log.push({ op, label, ...extra })
        runHooks('before', op, label, names)
        throwFault(op, label, names)
        const fake = fakes.find((candidate) => candidate.op === op && !candidate.spent && matches(candidate.match, label, names))
        if (fake) {
            if (fake.once) {
                fake.spent = true
            }
            return fake.produce() as T
        }
        const result = real()
        runHooks('after', op, label, names)
        return result
    }

    function fdLabel(fd: number): string {
        return fdLabels.get(fd) ?? 'fd'
    }

    const fs: ScheduleFs = {
        openSync(target, flags, mode) {
            const label = labelOf(target)
            const names = [basename(target)]
            return run('openSync', label, names, { flags, mode }, () => {
                if ((label === 'dir' || label === 'outbox-dir') && fakeDirSync) {
                    nextFakeFd += 1
                    fakeFds.add(nextFakeFd)
                    fdLabels.set(nextFakeFd, label)
                    return nextFakeFd
                }
                const fd = nodeFs.openSync(target, flags, mode)
                fdLabels.set(fd, label)
                return fd
            })
        },
        writeSync(fd, buffer, offset, length) {
            return run('writeSync', fdLabel(fd), [fdLabel(fd)], {}, () => nodeFs.writeSync(fd, buffer, offset, length))
        },
        fsyncSync(fd) {
            run('fsyncSync', fdLabel(fd), [fdLabel(fd)], {}, () => {
                if (!fakeFds.has(fd)) {
                    nodeFs.fsyncSync(fd)
                }
            })
        },
        closeSync(fd) {
            const label = fdLabel(fd)
            try {
                run('closeSync', label, [label], {}, () => {
                    if (!fakeFds.has(fd)) {
                        nodeFs.closeSync(fd)
                    }
                })
            } finally {
                fdLabels.delete(fd)
                fakeFds.delete(fd)
            }
        },
        readFileSync(target) {
            return run('readFileSync', labelOf(target), [basename(target)], {}, () => nodeFs.readFileSync(target))
        },
        renameSync(from, to) {
            const label = `${labelOf(from)}>${labelOf(to)}`
            run('renameSync', label, [basename(from), basename(to)], {}, () => nodeFs.renameSync(from, to))
        },
        linkSync(from, to) {
            const label = `${labelOf(from)}>${labelOf(to)}`
            run('linkSync', label, [basename(from), basename(to)], {}, () => nodeFs.linkSync(from, to))
        },
        unlinkSync(target) {
            run('unlinkSync', labelOf(target), [basename(target)], {}, () => nodeFs.unlinkSync(target))
        },
        existsSync(target) {
            return run('existsSync', labelOf(target), [basename(target)], {}, () => nodeFs.existsSync(target))
        },
        statSync(target) {
            return run('statSync', labelOf(target), [basename(target)], {}, () => nodeFs.statSync(target))
        },
        readdirSync(target) {
            return run('readdirSync', labelOf(target), [basename(target)], {}, () => nodeFs.readdirSync(target))
        },
        mkdirSync(target, options) {
            run('mkdirSync', labelOf(target), [basename(target)], {}, () => {
                nodeFs.mkdirSync(target, options)
            })
        },
        readSync(fd, buffer, offset, length, position) {
            return run('readSync', fdLabel(fd), [fdLabel(fd)], {}, () => nodeFs.readSync(fd, buffer, offset, length, position))
        },
        fstatSync(fd) {
            return run('fstatSync', fdLabel(fd), [fdLabel(fd)], {}, () => nodeFs.fstatSync(fd))
        },
    }

    return {
        fs,
        log,
        ops: () => log.map((entry) => `${entry.op} ${entry.label}`),
        clearLog() {
            log.length = 0
        },
        fail(op, match, spec, once = false) {
            const make = typeof spec === 'function' ? spec : () => errorWithCode(spec.code)
            faults.push({ op, match, make, once, spent: false })
        },
        clearFaults() {
            faults.length = 0
        },
        hook(phase, op, match, fn, once = true) {
            hooks.push({ phase, op, match, fn, once, spent: false })
        },
        openFds: () => [...fdLabels.keys()],
        fake(op, match, produce, once = true) {
            fakes.push({ op, match, produce, once, spent: false })
        },
    }
}

/* ------------------------------------------------------------ rigs */

export const FOREIGN_NONCE = 'f'.repeat(32)

export function foreignLockText(overrides: Partial<LockFields> = {}): string {
    return leaseModule.encodeLock({
        nonce: FOREIGN_NONCE,
        lockBeat: 7,
        refreshMs: 60000,
        staleMs: 180000,
        pid: 99999,
        host: 'other-host',
        startedAt: 1,
        ...overrides,
    })
}

export function lockPathOf(dir: string): string {
    return join(dir, '__schedule.lock')
}

export function statePathOf(dir: string): string {
    return join(dir, '__schedule-state.json')
}

export function writeLockText(dir: string, text: string): void {
    nodeFs.writeFileSync(lockPathOf(dir), text)
}

export function readLockFields(dir: string): Record<string, unknown> {
    return JSON.parse(nodeFs.readFileSync(lockPathOf(dir), 'utf8')) as Record<string, unknown>
}

export function writeStateDoc(dir: string, rev: number, doc: Record<string, unknown>, extra: Record<string, unknown> = {}): void {
    nodeFs.writeFileSync(statePathOf(dir), stateModule.encodeStateFile({ rev, doc, extra }))
}

export function readStateText(dir: string): string {
    return nodeFs.readFileSync(statePathOf(dir), 'utf8')
}

export const DEFAULT_TEST_PERIODS: Periods = { refreshMs: 60000, staleMs: 180000, pollMs: 30000 }

export interface LeaseRig {
    dir: string
    clock: FakeClock
    timers: FakeTimers
    rec: RecordingFs
    lease: LeaseApi
    logs: string[]
    // Wall time handed to the lease, kept apart from the monotonic clock.
    wall: { offset: number }
}

export interface LeaseRigOptions {
    dir?: string
    clock?: FakeClock
    seed?: number
    periods?: Periods
    autoTimers?: boolean
    callbacks?: LeaseCallbacks
    fakeDirSync?: boolean
}

export function createLeaseRig(options: LeaseRigOptions = {}): LeaseRig {
    const dir = options.dir ?? makeTempDir()
    const clock = options.clock ?? createClock()
    const timers = createFakeTimers(clock)
    const rec = createRecordingFs(dir, { fakeDirSync: options.fakeDirSync })
    const logs: string[] = []
    const wall = { offset: 0 }
    const lease = leaseModule.createScheduleLease({
        fs: rec.fs,
        saveDir: dir,
        monoNow: clock.now,
        wallNow: () => 1_700_000_000_000 + clock.now() + wall.offset,
        randomBytes: createRandom(options.seed ?? 1),
        hostname: 'test-host',
        pid: 4242,
        periods: options.periods ?? DEFAULT_TEST_PERIODS,
        timers: timers.api,
        autoTimers: options.autoTimers ?? false,
        log: (message: string) => logs.push(message),
    })
    if (options.callbacks) {
        lease.setCallbacks(options.callbacks)
    }
    return { dir, clock, timers, rec, lease, logs, wall }
}

export interface StateRig extends LeaseRig {
    state: StateApi
}

export interface StateRigOptions extends LeaseRigOptions {
    limitBytes?: number
}

// The state module installs its own lease callbacks, so `callbacks` is unused.
export function createStateRig(options: StateRigOptions = {}): StateRig {
    const rig = createLeaseRig(options)
    const state = stateModule.createScheduleState({
        fs: rig.rec.fs,
        saveDir: rig.dir,
        lease: rig.lease,
        limitBytes: options.limitBytes ?? stateModule.STATE_LIMIT_BYTES,
        log: (message: string) => rig.logs.push(message),
        randomBytes: createRandom((options.seed ?? 1) + 100),
    })
    return { ...rig, state }
}

export interface OutboxRig extends StateRig {
    outbox: OutboxApi
}

export interface OutboxRigOptions extends StateRigOptions {
    limits?: Partial<OutboxLimits>
}

// The outbox shares the rig's lease, recording fs and state, so a doc write and
// a record write interleave exactly as on the server.
export function createOutboxRig(options: OutboxRigOptions = {}): OutboxRig {
    const rig = createStateRig(options)
    const outbox = outboxModule.createScheduleOutbox({
        fs: rig.rec.fs,
        saveDir: rig.dir,
        lease: rig.lease,
        state: rig.state,
        log: (message: string) => rig.logs.push(message),
        randomBytes: createRandom((options.seed ?? 1) + 200),
        wallNow: () => 1_700_000_000_000 + rig.clock.now() + rig.wall.offset,
        limits: { ...outboxModule.OUTBOX_LIMITS, ...options.limits },
    })
    return { ...rig, outbox }
}

let writeCounter = 0

export function nextWriteId(): string {
    writeCounter += 1
    return writeCounter.toString(16).padStart(32, '0')
}

export function change(ifRev: number, doc: Record<string, unknown>, kind: PutValue['kind'] = 'change'): PutValue {
    return { kind, ifRev, writeId: nextWriteId(), doc }
}

export function expectNoThen(value: unknown): boolean {
    return typeof (value as { then?: unknown }).then !== 'function'
}
