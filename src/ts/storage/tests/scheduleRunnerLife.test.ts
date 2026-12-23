// @vitest-environment node
/**
 * The supervisor's life: the pairing code's only path (T4a-1), the restart and hang rules (T4a-3), the pairing decisions
 * per page snapshot (T4a-7) and the signal handling (T4a-14). The browser is a fake that answers the debugging protocol
 * over a fake pipe; the clock, the sleeps, the file system and the signals are injected, so every row is deterministic.
 * Each row is a new rule proven by a mutant of the supervisor; there is no base to run them against.
 */
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import { describe, expect, test } from 'vitest'

interface Snapshot {
    tick: number
    bootId: string
    state: string
    reason: string
    awaitingCode?: boolean
    visible: string
}

type SnapshotOrError = Snapshot | 'error'

interface RunnerSettings {
    url: string
    navUrl: string
    https: boolean
    browser: string
    profile: string
    save: string
    tz?: string
    spki?: string
    platform: string
    requestPath: string
    codePath: string
    pairedPath: string
    pidPath: string
    dropUser: { uid: number, gid: number } | null
}

interface SpawnOptions {
    stdio: string[]
    env: Record<string, string | undefined>
    detached: boolean
    windowsHide: boolean
    uid?: number
    gid?: number
}

interface FakeChildLike extends EventEmitter {
    pid: number
    stdio: [null, null, null, { write(text: string): void }, EventEmitter]
}

interface FsLike {
    existsSync(target: string): boolean
    readFileSync(target: string, encoding: string): string
    writeFileSync(target: string, data: string, options: { flag: string, mode: number }): void
    unlinkSync(target: string): void
}

interface SupervisorDeps {
    settings: RunnerSettings
    spawn(exe: string, args: string[], options: SpawnOptions): FakeChildLike
    killTree(pid: number): void
    fsImpl: FsLike
    now(): number
    sleep(ms: number): Promise<void>
    log(line: string): void
    proc: EventEmitter
    exit(code: number): void
    env: Record<string, string | undefined>
    releasePid(): void
    timers: { setTimeout(fn: () => void, ms: number): number, clearTimeout(handle: number): void }
}

interface RestartPolicy {
    observe(snapshot: SnapshotOrError | null): void
    noteRestart(): { delayMs: number } | { giveUp: true }
}

interface HangMonitor {
    observe(snapshot: SnapshotOrError | null): 'ok' | 'restart'
}

interface RunnerModule {
    LINE_GIVE_UP: string
    LINE_OLD_DIST: string
    LINE_PRE_PAIRING: string
    LINE_UNBOUND: string
    LINE_UNPAIRED: string
    LINE_SANDBOX: string
    LINE_SANDBOX_OK: string
    createRestartPolicy(deps: { now(): number }): RestartPolicy
    createHangMonitor(deps: { now(): number }): HangMonitor
    createKillTree(deps: {
        platform: string
        kill(target: number, signal: string | number): void
        spawn?(command: string, args: string[], options: Record<string, unknown>): { pid?: number, unref(): void, on?(event: string, listener: () => void): void }
        waitSync?(ms: number): void
        systemRoot?: string
    }): (pid: number) => void
    decideEnrol(snapshot: SnapshotOrError | null, state: { pairedThisRun: boolean }): string
    installSupervisorSignals(deps: { proc: EventEmitter, killTree(): void, cleanup(): void, exit(code: number): void }): void
    parseSettings(env: Record<string, string>, deps: {
        cwd: string
        platform: string
        exists(target: string): boolean
        stat(target: string): null
        geteuid: (() => number) | null
        readFile(target: string, encoding: string): string
        realpath(target: string): string
    }): { ok: true, settings: RunnerSettings } | { ok: false, reason: string }
    runSupervisor(deps: SupervisorDeps): Promise<number>
}

const requireCjs = createRequire(import.meta.url)
const runner = requireCjs('../../../../server/node/scheduleRunner.cjs') as RunnerModule

const CODES = Array.from({ length: 8 }, (_, index) => (0xc0 + index).toString(16).repeat(32))
const START = 1_000_000
const SAVE = '/srv/app/save'

// The spike's chrome://sandbox page text, and the same page with a failing seccomp layer.
const SANDBOX_POSITIVE = 'Sandbox Status\nLayer 1 Sandbox\tNamespace\nPID namespaces\tYes\nNetwork namespaces\tYes\nSeccomp-BPF sandbox\tYes\nSeccomp-BPF sandbox supports TSYNC\tYes\nPtrace Protection with Yama LSM (Broker)\tYes\nPtrace Protection with Yama LSM (Non-broker)\tNo\n\nYou are adequately sandboxed.'
const SANDBOX_NEGATIVE = SANDBOX_POSITIVE.replace('Seccomp-BPF sandbox\tYes', 'Seccomp-BPF sandbox\tNo').replace('You are adequately sandboxed.', 'You are NOT adequately sandboxed.')

function settingsFixture(): RunnerSettings {
    const parsed = runner.parseSettings(
        { RISU_RUNNER_BROWSER: '/usr/bin/chromium', RISU_RUNNER_URL: 'http://127.0.0.1:6001', RISU_RUNNER_TZ: 'Europe/Berlin' },
        {
            cwd: '/srv/app',
            platform: 'linux',
            exists: (target) => target === '/usr/bin/chromium',
            stat: () => null,
            geteuid: () => 1000,
            readFile: () => '',
            realpath: (target) => target,
        },
    )
    if ('reason' in parsed) {
        throw new Error(`fixture settings refused: ${parsed.reason}`)
    }
    return parsed.settings
}

const settings = settingsFixture()

interface SnapshotSpec {
    state: string
    reason?: string
    awaitingCode?: boolean
    tick?: number
    bootId?: string
}

type Entry = SnapshotSpec | 'error' | null

interface Plan {
    /** The browser exits as soon as it is spawned and never answers. */
    crash?: boolean
    /** One entry per snapshot evaluate, in order; the script ends after the last one is processed. */
    snapshots?: Entry[]
    /** The snapshot as a function of the milliseconds since this browser was spawned. */
    at?: (ms: number) => SnapshotSpec | 'error'
    /** The browser exits on the first sleep at or after this many milliseconds since the spawn. */
    exitAfterMs?: number
    /** Evaluates of the snapshot expression that answer a protocol error before the plan's own answers. */
    failFirst?: number
    /** Fails every second snapshot evaluate. */
    failEveryOther?: boolean
    /** The status a crashed browser reports; the default is 1. */
    exitCode?: number
    /** The text chrome://sandbox answers on its own session; '' is a page that shows nothing. The default is a passing page. */
    sandbox?: string
    /** A half-rendered page: the first N reads of the sandbox page answer this text before the real one. */
    sandboxPartial?: { text: string, reads: number }
    /** After a kill the browser exits once this many milliseconds have passed on the fake clock; without it a kill leaves the browser running. */
    exitOnKill?: number
    /** A crashing browser resets its pipe before the exit event, as a dying child does. */
    resetPipe?: boolean
    /** The pipe resets while the page is being opened and the browser exits only later (see exitAfterMs); the open gets no answer. */
    resetOnCreate?: boolean
}

interface WorldOptions {
    plans: Plan[]
    holder?: 'respond' | 'silent'
    files?: Record<string, string>
    callAnswers?: Array<{ ok: boolean } | 'reject'>
    probeAnswers?: Array<string | 'reject'>
    /** The script ends on the first sleep that would pass this many milliseconds after the start. */
    endAt?: number
    /** Called at the start of every sleep with the number of sleeps so far, this one included. */
    onSleep?: (count: number) => void
    /** The platform the supervisor believes it runs on; the fixture default is linux. */
    platform?: string
    /** The user the browser is dropped to; the fixture default is none. */
    dropUser?: { uid: number, gid: number }
}

interface Sent {
    method: string
    params: Record<string, unknown>
    sessionId?: string
}

interface Reply {
    result?: Record<string, unknown>
    error?: { code: number, message: string }
}

interface Active {
    child: FakeChildLike
    plan: Plan
    spawnedAt: number
    exited: boolean
    snapshotCursor: number
    evaluates: number
    sandboxReads: number
    exitAt: number | null
}

function makeWorld(options: WorldOptions) {
    const files = new Map<string, string>(Object.entries(options.files ?? {}))
    const world = {
        t: START,
        logs: [] as string[],
        exits: [] as number[],
        killed: [] as number[],
        spawned: [] as Array<{ exe: string, args: string[], options: SpawnOptions }>,
        spawnTimes: [] as number[],
        sent: [] as Sent[],
        writes: [] as Array<{ path: string, data: string, flag: string }>,
        sleeps: [] as number[],
        callTimes: [] as number[],
        released: 0,
        sentAtExit: -1,
        files,
        proc: new EventEmitter(),
        active: [] as Active[],
        codeIndex: 0,
        callCount: 0,
        probeCount: 0,
        snapshotsDone: false,
        plansDone: false,
        end: (): void => undefined,
        logsAtRequest: [] as number[],
        events: [] as string[],
        unlinked: [] as string[],
    }
    let planIndex = 0

    const fsImpl: FsLike = {
        existsSync: (target) => files.has(target),
        readFileSync: (target) => {
            const value = files.get(target)
            if (value === undefined) {
                throw Object.assign(new Error('missing'), { code: 'ENOENT' })
            }
            return value
        },
        writeFileSync: (target, data, writeOptions) => {
            world.writes.push({ path: target, data, flag: writeOptions.flag })
            if (target === settings.requestPath) {
                world.logsAtRequest.push(world.logs.length)
            }
            if (writeOptions.flag === 'wx' && files.has(target)) {
                throw Object.assign(new Error('exists'), { code: 'EEXIST' })
            }
            files.set(target, data)
        },
        unlinkSync: (target) => {
            world.unlinked.push(target)
            world.events.push('unlink:' + target.slice(target.lastIndexOf('/') + 1))
            if (!files.delete(target)) {
                throw Object.assign(new Error('missing'), { code: 'ENOENT' })
            }
        },
    }

    function snapshotReply(active: Active): Reply {
        active.evaluates += 1
        if (active.plan.failEveryOther && active.evaluates % 2 === 0) {
            return { error: { code: -32000, message: 'detached' } }
        }
        if (active.plan.failFirst !== undefined && active.evaluates <= active.plan.failFirst) {
            return { error: { code: -32000, message: 'detached' } }
        }
        let entry: Entry | undefined
        if (active.plan.snapshots !== undefined) {
            const list = active.plan.snapshots
            const index = Math.min(active.snapshotCursor, list.length - 1)
            entry = list[index]
            active.snapshotCursor += 1
            if (active.snapshotCursor >= list.length) {
                world.snapshotsDone = true
            }
        } else if (active.plan.at !== undefined) {
            entry = active.plan.at(world.t - active.spawnedAt)
        } else {
            entry = null
        }
        if (entry === 'error') {
            return { error: { code: -32000, message: 'detached' } }
        }
        if (entry === null || entry === undefined) {
            return { result: { result: { type: 'object', subtype: 'null', value: null } } }
        }
        const full: Snapshot = {
            tick: entry.tick ?? (active.plan.snapshots !== undefined ? active.snapshotCursor : Math.floor((world.t - active.spawnedAt) / 10_000)),
            bootId: entry.bootId ?? 'boot-aaaa',
            state: entry.state,
            reason: entry.reason ?? '',
            awaitingCode: entry.awaitingCode,
            visible: 'visible',
        }
        return { result: { result: { type: 'object', value: JSON.parse(JSON.stringify(full)) as Snapshot } } }
    }

    function answer(active: Active, message: Sent): Reply | null {
        switch (message.method) {
            case 'Target.setDiscoverTargets':
            case 'Inspector.enable':
            case 'Runtime.releaseObject':
                return { result: {} }
            case 'Target.getTargets':
                return { result: { targetInfos: [{ targetId: 'target-1', type: 'page' }] } }
            case 'Target.createTarget':
                return { result: { targetId: 'sandbox-target' } }
            case 'Target.attachToTarget':
                return { result: { sessionId: message.params.targetId === 'sandbox-target' ? 'session-sandbox' : 'session-1' } }
            case 'Page.navigate':
                return { result: { frameId: 'frame-1' } }
            case 'Runtime.evaluate': {
                const expression = String(message.params.expression)
                if (expression.includes('innerText')) {
                    let text = message.sessionId === 'session-sandbox' ? (active.plan.sandbox ?? SANDBOX_POSITIVE) : ''
                    const partial = active.plan.sandboxPartial
                    if (partial !== undefined && message.sessionId === 'session-sandbox' && active.sandboxReads < partial.reads) {
                        text = partial.text
                    }
                    if (message.sessionId === 'session-sandbox') {
                        active.sandboxReads += 1
                    }
                    return { result: { result: { type: 'string', value: text } } }
                }
                if (expression.startsWith('globalThis.__risuRunner')) {
                    return { result: { result: { type: 'object', objectId: 'object-1' } } }
                }
                if (expression.includes('test_auth')) {
                    const list = options.probeAnswers ?? ['incorrect']
                    const given = list[Math.min(world.probeCount, list.length - 1)]
                    world.probeCount += 1
                    return given === 'reject'
                        ? { error: { code: -32000, message: 'fetch failed' } }
                        : { result: { result: { type: 'string', value: given } } }
                }
                return snapshotReply(active)
            }
            case 'Runtime.callFunctionOn': {
                const list = options.callAnswers ?? [{ ok: true }]
                const given = list[Math.min(world.callCount, list.length - 1)]
                world.callCount += 1
                world.callTimes.push(world.t)
                return given === 'reject'
                    ? { error: { code: -32000, message: 'enrol failed' } }
                    : { result: { result: { type: 'object', value: given } } }
            }
            default:
                return { result: {} }
        }
    }

    function spawn(exe: string, args: string[], spawnOptions: SpawnOptions): FakeChildLike {
        world.spawned.push({ exe, args, options: spawnOptions })
        world.spawnTimes.push(world.t)
        const plan: Plan = options.plans[planIndex] ?? { crash: true }
        if (planIndex >= options.plans.length) {
            world.plansDone = true
        }
        planIndex += 1
        const fromChrome = new EventEmitter()
        const child = new EventEmitter() as FakeChildLike
        child.pid = 1000 + planIndex
        world.events.push('spawn:' + child.pid)
        const active: Active = { child, plan, spawnedAt: world.t, exited: false, snapshotCursor: 0, evaluates: 0, sandboxReads: 0, exitAt: null }
        child.stdio = [null, null, null, {
            write: (text: string) => {
                for (const part of text.split('\0')) {
                    if (part === '') {
                        continue
                    }
                    const parsed = JSON.parse(part) as { id: number, method: string, params: Record<string, unknown>, sessionId?: string }
                    const message: Sent = { method: parsed.method, params: parsed.params, sessionId: parsed.sessionId }
                    world.sent.push(message)
                    if (plan.crash) {
                        return
                    }
                    if (plan.resetOnCreate && message.method === 'Target.createTarget') {
                        queueMicrotask(() => fromChrome.emit('error', Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })))
                        return
                    }
                    const given = answer(active, message)
                    if (given !== null) {
                        fromChrome.emit('data', JSON.stringify({ id: parsed.id, ...given }) + '\0')
                    }
                }
            },
        }, fromChrome]
        world.active.push(active)
        if (plan.crash) {
            active.exited = true
            queueMicrotask(() => {
                if (plan.resetPipe) {
                    fromChrome.emit('error', Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }))
                }
                world.events.push('exit:' + child.pid)
                child.emit('exit', plan.exitCode ?? 1)
            })
        }
        return child
    }

    function exitActive(active: Active, code: number): void {
        active.exited = true
        world.events.push('exit:' + active.child.pid)
        active.child.emit('exit', code)
    }

    function sleep(ms: number): Promise<void> {
        options.onSleep?.(world.sleeps.length + 1)
        const scriptEnded = (world.snapshotsDone && ms === 10_000) || world.plansDone || (options.endAt !== undefined && world.t + ms - START > options.endAt)
        if (scriptEnded) {
            // The script is over: the run stays suspended here and the row reads the recorded world.
            world.end()
            return new Promise<void>(() => undefined)
        }
        world.t += ms
        world.sleeps.push(ms)
        if (options.holder !== 'silent' && files.has(settings.requestPath)) {
            files.delete(settings.requestPath)
            files.set(settings.codePath, CODES[Math.min(world.codeIndex, CODES.length - 1)])
            world.codeIndex += 1
        }
        for (const active of world.active) {
            if (!active.exited && active.plan.exitAfterMs !== undefined && world.t - active.spawnedAt >= active.plan.exitAfterMs) {
                exitActive(active, 1)
            } else if (!active.exited && active.exitAt !== null && world.t >= active.exitAt) {
                exitActive(active, 0)
            }
        }
        return Promise.resolve()
    }

    const deps: SupervisorDeps = {
        settings: { ...settings, ...(options.platform === undefined ? {} : { platform: options.platform }), dropUser: options.dropUser ?? null },
        spawn,
        killTree: (pid) => {
            world.killed.push(pid)
            const active = world.active.find((entry) => entry.child.pid === pid)
            if (active !== undefined && !active.exited && active.exitAt === null && active.plan.exitOnKill !== undefined) {
                active.exitAt = world.t + active.plan.exitOnKill
            }
        },
        fsImpl,
        now: () => world.t,
        sleep,
        log: (line) => {
            world.logs.push(line)
        },
        proc: world.proc,
        exit: (code) => {
            world.exits.push(code)
            world.sentAtExit = world.sent.length
        },
        env: { PATH: '/usr/bin', HOME: '/home/runner' },
        releasePid: () => {
            world.released += 1
        },
        timers: { setTimeout: () => 0, clearTimeout: () => undefined },
    }

    async function run(): Promise<{ code: number | null }> {
        const ended = new Promise<{ code: number | null }>((resolve) => {
            world.end = () => resolve({ code: null })
        })
        const finished = runner.runSupervisor(deps).then((code) => ({ code }))
        return Promise.race([finished, ended])
    }

    return { world, deps, run }
}

function callsOf(sent: Sent[], method: string): Sent[] {
    return sent.filter((message) => message.method === method)
}

function countLine(logs: string[], line: string): number {
    return logs.filter((entry) => entry === line).length
}

function requestWrites(world: ReturnType<typeof makeWorld>['world']): number {
    return world.writes.filter((entry) => entry.path === settings.requestPath).length
}

describe('T4a-1 the pairing code has one path', () => {
    test('the code is only a callFunctionOn argument, and the browser is launched without a port, without --no-sandbox and with fd 2 ignored', async () => {
        const { world, run } = makeWorld({
            plans: [{
                at: (ms) => {
                    if (ms < 10_000) {
                        return { state: 'enrolling', awaitingCode: true }
                    }
                    if (ms < 100_000) {
                        return { state: 'running', awaitingCode: false }
                    }
                    return { state: 'enrolling', awaitingCode: true }
                },
            }],
            probeAnswers: ['unset'],
            endAt: 140_000,
        })
        await run()
        expect(world.callCount).toBe(2)
        const calls = callsOf(world.sent, 'Runtime.callFunctionOn')
        expect(calls).toHaveLength(2)
        for (const [index, call] of calls.entries()) {
            const argumentsList = call.params.arguments as Array<{ value: string }>
            expect(argumentsList).toEqual([{ value: CODES[index] }])
        }
        // Each code occurs in exactly one protocol message, at params.arguments[0].value, and nowhere else.
        for (const code of CODES.slice(0, 2)) {
            const holders = world.sent.filter((message) => JSON.stringify(message).includes(code))
            expect(holders.map((message) => message.method)).toEqual(['Runtime.callFunctionOn'])
            const found = world.sent.filter((message) => JSON.stringify(message.params.arguments ?? null).includes(code))
            expect(found).toHaveLength(1)
            expect((found[0].params.arguments as Array<{ value: string }>)[0].value).toBe(code)
            expect(JSON.stringify(world.spawned)).not.toContain(code)
            expect(world.logs.join('\n')).not.toContain(code)
            expect(world.writes.map((entry) => entry.data).join('\n')).not.toContain(code)
        }
        const expressions = callsOf(world.sent, 'Runtime.evaluate').map((message) => String(message.params.expression))
        expect(expressions.some((expression) => expression.includes('test_auth'))).toBe(true)
        const navigations = callsOf(world.sent, 'Page.navigate').map((message) => String(message.params.url))
        expect(navigations).toEqual(['http://127.0.0.1:6001/#risu-runner'])
        const spawn = world.spawned[0]
        expect(spawn.args).not.toContain('--no-sandbox')
        expect(spawn.args.some((arg) => arg.startsWith('--remote-debugging-port'))).toBe(false)
        expect(spawn.args.some((arg) => arg.startsWith('--ignore-certificate-errors'))).toBe(false)
        expect(spawn.args).toContain('--remote-debugging-pipe')
        expect(spawn.options.stdio).toEqual(['ignore', 'ignore', 'ignore', 'pipe', 'pipe'])
        expect(spawn.options.env.TZ).toBe('Europe/Berlin')
    })
})

describe('T4a-3 restarts and the hang rules', () => {
    const state = (name: string, bootId = 'a'): Snapshot => ({ tick: 0, bootId, state: name, reason: '', awaitingCode: false, visible: 'visible' })

    function clock() {
        let t = START
        return { now: () => t, advance: (ms: number) => { t += ms } }
    }

    test('(a) one bootId with a frozen tick restarts after 180 s', () => {
        const c = clock()
        const monitor = runner.createHangMonitor({ now: c.now })
        const results: string[] = []
        for (let i = 0; i <= 18; i += 1) {
            results.push(monitor.observe({ ...state('running'), tick: 5 }))
            c.advance(10_000)
        }
        expect(results.slice(0, 18).every((entry) => entry === 'ok')).toBe(true)
        expect(results[18]).toBe('restart')
    })

    test('(b) a new bootId is progress, however long the tick stays frozen', () => {
        const c = clock()
        const monitor = runner.createHangMonitor({ now: c.now })
        for (let elapsed = 0; elapsed <= 1_200_000; elapsed += 10_000) {
            expect(monitor.observe({ ...state('running', `boot-${Math.floor(elapsed / 170_000)}`), tick: 5 })).toBe('ok')
            c.advance(10_000)
        }
    })

    test('(c) three failed evaluates in a row restart; two and a success do not', () => {
        const c = clock()
        const failing = runner.createHangMonitor({ now: c.now })
        expect(failing.observe('error')).toBe('ok')
        expect(failing.observe('error')).toBe('ok')
        expect(failing.observe('error')).toBe('restart')
        const recovering = runner.createHangMonitor({ now: c.now })
        for (let round = 0; round < 3; round += 1) {
            expect(recovering.observe('error')).toBe('ok')
            expect(recovering.observe('error')).toBe('ok')
            c.advance(10_000)
            expect(recovering.observe({ ...state('running'), tick: round })).toBe('ok')
        }
    })

    function crashLoop(policy: RestartPolicy, crashes: number): Array<number | 'give-up'> {
        const results: Array<number | 'give-up'> = []
        for (let i = 0; i < crashes; i += 1) {
            const next = policy.noteRestart()
            results.push('giveUp' in next ? 'give-up' : next.delayMs)
        }
        return results
    }

    function runFor(policy: RestartPolicy, c: ReturnType<typeof clock>, snapshots: (elapsed: number) => SnapshotOrError, ms: number): void {
        for (let elapsed = 0; elapsed <= ms; elapsed += 10_000) {
            const given = snapshots(elapsed)
            policy.observe(typeof given === 'string' ? given : { ...given, tick: elapsed / 10_000 })
            c.advance(10_000)
        }
    }

    test('(d) a crash loop backs off 1, 5, 30, then 300 s, and the 11th restart gives up', () => {
        const policy = runner.createRestartPolicy({ now: clock().now })
        expect(crashLoop(policy, 11)).toEqual([1000, 5000, 30_000, ...Array<number>(7).fill(300_000), 'give-up'])
    })

    test('(e) 600 s of continuous running resets the count and the backoff', () => {
        const c = clock()
        const policy = runner.createRestartPolicy({ now: c.now })
        expect(crashLoop(policy, 3)).toEqual([1000, 5000, 30_000])
        runFor(policy, c, () => state('running'), 600_000)
        const after = crashLoop(policy, 11)
        expect(after).toEqual([1000, 5000, 30_000, ...Array<number>(7).fill(300_000), 'give-up'])
    })

    test('(f) 590 s of running resets nothing: the delay and the count continue', () => {
        const c = clock()
        const policy = runner.createRestartPolicy({ now: c.now })
        expect(crashLoop(policy, 4)).toEqual([1000, 5000, 30_000, 300_000])
        runFor(policy, c, () => state('running'), 590_000)
        expect(crashLoop(policy, 7)).toEqual([300_000, 300_000, 300_000, 300_000, 300_000, 300_000, 'give-up'])
    })

    test('(g) ticks that advance for 20 minutes without running reset nothing', () => {
        const c = clock()
        const policy = runner.createRestartPolicy({ now: c.now })
        expect(crashLoop(policy, 3)).toEqual([1000, 5000, 30_000])
        runFor(policy, c, (elapsed) => ({ ...state(elapsed % 20_000 === 0 ? 'parked' : 'booting'), tick: elapsed / 10_000 }), 1_200_000)
        expect(crashLoop(policy, 1)).toEqual([300_000])
    })

    test('(h) a bootId change restarts the 10-minute streak', () => {
        const half = (exitAt: number) => {
            const c = clock()
            const policy = runner.createRestartPolicy({ now: c.now })
            crashLoop(policy, 3)
            runFor(policy, c, (elapsed) => state('running', elapsed < 300_000 ? 'a' : 'b'), exitAt)
            return crashLoop(policy, 1)
        }
        // 300 s on a, then 500 s on b: neither streak reaches 600 s.
        expect(half(790_000)).toEqual([300_000])
        // 300 s on a, then 650 s on b: the second streak resets.
        expect(half(950_000)).toEqual([1000])
    })

    test('the loop restarts a stalled browser after 180 s, then waits 1 s', async () => {
        const { world, run } = makeWorld({
            plans: [{ at: () => ({ state: 'running', awaitingCode: false, tick: 5 }) }],
        })
        await run()
        expect(world.spawnTimes.slice(0, 2)).toEqual([START, START + 181_000])
        expect(world.killed).toContain(1001)
        expect(world.sleeps).toContain(1000)
    })

    test('the loop gives up on the 11th crash with 10 waits, exit status 1 and no further spawn', async () => {
        const { world, run } = makeWorld({ plans: Array.from({ length: 11 }, () => ({ crash: true })) })
        const { code } = await run()
        expect(code).toBe(1)
        expect(world.exits).toEqual([1])
        expect(world.spawned).toHaveLength(11)
        expect(world.sleeps).toEqual([1000, 5000, 30_000, ...Array<number>(7).fill(300_000)])
        expect(world.logs).toContain(runner.LINE_GIVE_UP)
        expect(world.released).toBe(1)
    })

    test('the loop: a 600 s run resets the backoff, 590 s does not, and idle ticks do not', async () => {
        const running = (ms: number) => ({ state: 'running', awaitingCode: false, bootId: 'boot-run', tick: Math.floor(ms / 10_000) })
        const crash = { crash: true }
        const waits = (world: { sleeps: number[] }) => world.sleeps.filter((ms) => ms !== 10_000)
        const good = makeWorld({ plans: [crash, crash, crash, { at: running, exitAfterMs: 610_000 }, crash] })
        await good.run()
        expect(waits(good.world)).toEqual([1000, 5000, 30_000, 1000, 5000])
        const short = makeWorld({ plans: [crash, crash, crash, { at: running, exitAfterMs: 590_000 }, crash] })
        await short.run()
        expect(waits(short.world)).toEqual([1000, 5000, 30_000, 300_000, 300_000])
        const parked = makeWorld({
            plans: [crash, crash, crash, { at: (ms) => ({ state: 'parked', awaitingCode: false, bootId: 'boot-park', tick: Math.floor(ms / 10_000) }), exitAfterMs: 1_200_000 }, crash],
        })
        await parked.run()
        expect(waits(parked.world)).toEqual([1000, 5000, 30_000, 300_000, 300_000])
    })

    test('three failed evaluates in the loop restart; one failure in two does not', async () => {
        const failing = makeWorld({ plans: [{ at: () => 'error' }] })
        await failing.run()
        expect(failing.world.spawnTimes.slice(0, 2)).toEqual([START, START + 21_000])
        const flaky = makeWorld({
            plans: [{ at: (ms) => ({ state: 'running', awaitingCode: false, tick: Math.floor(ms / 10_000) }), failEveryOther: true }],
            endAt: 600_000,
        })
        await flaky.run()
        expect(flaky.world.spawned).toHaveLength(1)
    })
})

describe('T4a-7 pairing decisions per page snapshot', () => {
    const waiting = { state: 'enrolling', awaitingCode: true }

    test('(a) one wx request, a stale code is not used, one callFunctionOn per code, three failures wait 10 minutes', async () => {
        const stale = 'ab'.repeat(32)
        const { world, run } = makeWorld({
            plans: [{ at: (ms) => ({ ...waiting, tick: Math.floor(ms / 10_000) }) }],
            files: { [settings.codePath]: stale },
            callAnswers: [{ ok: false }],
            endAt: 1_000_000,
        })
        await run()
        const request = world.writes.filter((entry) => entry.path === settings.requestPath)
        expect(request.length).toBe(world.callCount)
        expect(request.every((entry) => entry.flag === 'wx')).toBe(true)
        expect(world.callCount).toBeGreaterThanOrEqual(4)
        const arguments0 = callsOf(world.sent, 'Runtime.callFunctionOn').map((call) => (call.params.arguments as Array<{ value: string }>)[0].value)
        expect(arguments0).not.toContain(stale)
        expect(arguments0.slice(0, 3)).toEqual(CODES.slice(0, 3))
        // Attempts 1-3 are at least 60 s apart; the 4th comes 10 minutes after the 3rd.
        expect(world.callTimes[1] - world.callTimes[0]).toBeGreaterThanOrEqual(60_000)
        expect(world.callTimes[3] - world.callTimes[2]).toBeGreaterThanOrEqual(600_000)
        expect(world.files.has(settings.pairedPath)).toBe(false)
        expect(countLine(world.logs, runner.LINE_PRE_PAIRING)).toBe(world.callCount)
    })

    test('(a) an old code with a silent server is never handed to the page, and the request is withdrawn', async () => {
        const stale = 'ab'.repeat(32)
        const { world, run } = makeWorld({
            plans: [{ at: (ms) => ({ ...waiting, tick: Math.floor(ms / 10_000) }) }],
            files: { [settings.codePath]: stale },
            holder: 'silent',
            endAt: 65_000,
        })
        await run()
        expect(world.callCount).toBe(0)
        expect(world.files.has(settings.requestPath)).toBe(false)
    })

    test('(a) a request that already exists is waited for, not replaced', async () => {
        const { world, run } = makeWorld({
            plans: [{ at: (ms) => ({ ...waiting, tick: Math.floor(ms / 10_000) }) }],
            files: { [settings.requestPath]: 'earlier' },
            holder: 'silent',
            endAt: 30_000,
        })
        await run()
        expect(world.callCount).toBe(0)
        expect(world.files.get(settings.requestPath)).toBe('earlier')
    })

    test('(a) the pre-pairing line and .paired: first only without .paired, second only after {ok:true}', async () => {
        const first = makeWorld({ plans: [{ snapshots: [waiting, { state: 'booting' }] }] })
        await first.run()
        expect(countLine(first.world.logs, runner.LINE_PRE_PAIRING)).toBe(1)
        expect(first.world.logs.indexOf(runner.LINE_PRE_PAIRING)).toBeLessThan(first.world.logsAtRequest[0])
        expect(first.world.writes.map((entry) => entry.path)).toContain(settings.pairedPath)
        const writeOrder = first.world.writes.map((entry) => entry.path)
        expect(writeOrder.indexOf(settings.pairedPath)).toBeGreaterThan(writeOrder.indexOf(settings.requestPath))
        const failed = makeWorld({ plans: [{ snapshots: [waiting] }], callAnswers: [{ ok: false }] })
        await failed.run()
        expect(failed.world.files.has(settings.pairedPath)).toBe(false)
        const known = makeWorld({ plans: [{ snapshots: [waiting] }], files: { [settings.pairedPath]: '' } })
        await known.run()
        expect(countLine(known.world.logs, runner.LINE_PRE_PAIRING)).toBe(0)
        expect(known.world.callCount).toBe(1)
    })

    test('(b) enrolling with awaitingCode false asks for no code and calls nothing', async () => {
        const { world, run } = makeWorld({ plans: [{ snapshots: [{ state: 'enrolling', awaitingCode: false }, { state: 'enrolling', awaitingCode: false }, { state: 'enrolling', awaitingCode: false }] }] })
        await run()
        expect(requestWrites(world)).toBe(0)
        expect(world.callCount).toBe(0)
        expect(world.exits).toEqual([])
    })

    test('(c) unpaired, with either reason and before or after pairing, asks for no code and calls nothing', async () => {
        const cases: Array<Plan['snapshots']> = [
            [{ state: 'unpaired', reason: 'replaced', awaitingCode: false }],
            [{ state: 'unpaired', reason: '', awaitingCode: true }],
            [{ state: 'booting' }, { state: 'unpaired', reason: 'replaced', awaitingCode: true }],
            [{ state: 'running' }, { state: 'unpaired', reason: '', awaitingCode: true }],
        ]
        for (const snapshots of cases) {
            const { world, run } = makeWorld({ plans: [{ snapshots }] })
            await run()
            expect(requestWrites(world)).toBe(0)
            expect(world.callCount).toBe(0)
            expect(world.exits).toEqual([4])
        }
    })

    test('(d) unpaired/replaced after an enrol that answered ok: kill tree, line L1 once, pid file removed, exit 4, nothing after', async () => {
        const { world, run } = makeWorld({
            plans: [{ snapshots: [waiting, { state: 'booting' }, { state: 'running' }, { state: 'unpaired', reason: 'replaced' }, { state: 'running' }] }],
        })
        const { code } = await run()
        expect(code).toBe(4)
        expect(world.exits).toEqual([4])
        expect(world.killed).toEqual([1001])
        expect(countLine(world.logs, runner.LINE_UNPAIRED)).toBe(1)
        expect(world.logs.includes(runner.LINE_UNBOUND)).toBe(false)
        expect(world.released).toBe(1)
        expect(world.spawned).toHaveLength(1)
        expect(world.sent).toHaveLength(world.sentAtExit)
        expect(world.callCount).toBe(1)
    })

    test('(e) unpaired with reason "" as the first snapshot: line L2, exit 4', async () => {
        const { world, run } = makeWorld({ plans: [{ snapshots: [{ state: 'unpaired', reason: '' }] }] })
        await run()
        expect(world.exits).toEqual([4])
        expect(countLine(world.logs, runner.LINE_UNBOUND)).toBe(1)
        expect(world.logs.includes(runner.LINE_UNPAIRED)).toBe(false)
        expect(world.killed).toEqual([1001])
    })

    test('(f) awaitingCode after this run paired: a probe saying incorrect exits 4 with L1 and asks for no second code', async () => {
        const { world, run } = makeWorld({
            plans: [{ snapshots: [waiting, { state: 'booting' }, { state: 'enrolling', awaitingCode: true }] }],
            probeAnswers: ['incorrect'],
        })
        await run()
        expect(world.exits).toEqual([4])
        expect(countLine(world.logs, runner.LINE_UNPAIRED)).toBe(1)
        expect(requestWrites(world)).toBe(1)
        expect(world.callCount).toBe(1)
        expect(world.probeCount).toBe(1)
    })

    test('(g) the same with a probe saying unset enrols again', async () => {
        const { world, run } = makeWorld({
            plans: [{
                at: (ms) => {
                    if (ms < 10_000) {
                        return { ...waiting, tick: 1 }
                    }
                    if (ms < 100_000) {
                        return { state: 'running', awaitingCode: false, tick: Math.floor(ms / 10_000) }
                    }
                    return { ...waiting, tick: Math.floor(ms / 10_000) }
                },
            }],
            probeAnswers: ['unset'],
            endAt: 130_000,
        })
        await run()
        expect(world.exits).toEqual([])
        expect(world.probeCount).toBeGreaterThanOrEqual(1)
        expect(world.callCount).toBe(2)
    })

    test('(g2) a supervisor that started on an already paired profile and saw booting never enrols on a later awaitingCode page', async () => {
        const { world, run } = makeWorld({
            plans: [{ snapshots: [{ state: 'booting' }, { state: 'running' }, waiting] }],
            probeAnswers: ['incorrect'],
        })
        await run()
        expect(world.exits).toEqual([4])
        expect(countLine(world.logs, runner.LINE_UNPAIRED)).toBe(1)
        expect(requestWrites(world)).toBe(0)
        expect(world.callCount).toBe(0)
        expect(world.probeCount).toBe(1)
    })

    test('(h) a fresh profile pairs through enrolling, awaitingCode, booting and running without exiting', async () => {
        const { world, run } = makeWorld({
            plans: [{ snapshots: [{ state: 'enrolling', awaitingCode: false }, waiting, { state: 'booting' }, { state: 'running' }] }],
        })
        await run()
        expect(world.exits).toEqual([])
        expect(world.callCount).toBe(1)
        expect(world.files.has(settings.pairedPath)).toBe(true)
        expect(world.killed).toEqual([])
    })

    test('(i) enrolling, then booting, then unpaired with reason "" prints L2, not L1, and exits 4', async () => {
        const { world, run } = makeWorld({
            plans: [{ snapshots: [{ state: 'enrolling', awaitingCode: false }, { state: 'booting' }, { state: 'unpaired', reason: '' }] }],
        })
        await run()
        expect(world.exits).toEqual([4])
        expect(countLine(world.logs, runner.LINE_UNBOUND)).toBe(1)
        expect(world.logs.includes(runner.LINE_UNPAIRED)).toBe(false)
        expect(world.killed).toEqual([1001])
    })

    test('(j) unpaired/replaced as the first snapshot prints L1 and exits 4', async () => {
        const { world, run } = makeWorld({ plans: [{ snapshots: [{ state: 'unpaired', reason: 'replaced' }] }] })
        await run()
        expect(world.exits).toEqual([4])
        expect(countLine(world.logs, runner.LINE_UNPAIRED)).toBe(1)
        expect(world.logs.includes(runner.LINE_UNBOUND)).toBe(false)
    })

    test('(k) a served app without awaitingCode logs one rebuild line, asks for no code and keeps waiting', async () => {
        const old = { state: 'enrolling', awaitingCode: undefined }
        const { world, run } = makeWorld({ plans: [{ snapshots: [old, old, old] }] })
        await run()
        expect(countLine(world.logs, runner.LINE_OLD_DIST)).toBe(1)
        expect(requestWrites(world)).toBe(0)
        expect(world.callCount).toBe(0)
        expect(world.exits).toEqual([])
        const later = makeWorld({ plans: [{ snapshots: [old, old, waiting] }] })
        await later.run()
        expect(countLine(later.world.logs, runner.LINE_OLD_DIST)).toBe(1)
        expect(later.world.callCount).toBe(1)
    })

    test('decideEnrol chooses by the page, and the exit line by the reason only', () => {
        const base = { tick: 1, bootId: 'x', visible: 'visible' }
        const decide = (state: string, reason: string, awaitingCode: boolean | undefined, pairedThisRun: boolean) =>
            runner.decideEnrol({ ...base, state, reason, awaitingCode }, { pairedThisRun })
        for (const paired of [false, true]) {
            expect(decide('unpaired', '', false, paired)).toBe('exit-unbound')
            expect(decide('unpaired', '', true, paired)).toBe('exit-unbound')
            expect(decide('unpaired', 'replaced', true, paired)).toBe('exit-unpaired')
            expect(decide('unpaired', 'something-new', false, paired)).toBe('exit-unpaired')
            expect(decide('enrolling', '', false, paired)).toBe('wait')
            expect(decide('enrolling', '', undefined, paired)).toBe('wait')
            expect(decide('running', '', false, paired)).toBe('wait')
        }
        expect(decide('enrolling', '', true, false)).toBe('enrol')
        expect(decide('enrolling', '', true, true)).toBe('probe')
        expect(runner.decideEnrol(null, { pairedThisRun: false })).toBe('wait')
        expect(runner.decideEnrol('error', { pairedThisRun: false })).toBe('wait')
    })
})

describe('T4a-14 signals', () => {
    test('SIGTERM, SIGINT and SIGHUP kill the tree, clean up and exit 143, 130 and 129', () => {
        for (const [name, status] of [['SIGTERM', 143], ['SIGINT', 130], ['SIGHUP', 129]] as const) {
            const proc = new EventEmitter()
            const order: string[] = []
            const exits: number[] = []
            runner.installSupervisorSignals({
                proc,
                killTree: () => order.push('kill'),
                cleanup: () => order.push('cleanup'),
                exit: (code) => exits.push(code),
            })
            proc.emit(name)
            proc.emit(name)
            expect(order).toEqual(['kill', 'cleanup'])
            expect(exits).toEqual([status])
        }
    })

    test('a signal during a run kills the browser tree, removes the pid file and writes nothing under save', async () => {
        for (const [name, status] of [['SIGTERM', 143], ['SIGINT', 130], ['SIGHUP', 129]] as const) {
            let deliver: () => void = () => undefined
            const { world, run } = makeWorld({
                plans: [{ at: (ms) => ({ state: 'running', awaitingCode: false, tick: Math.floor(ms / 10_000) }) }],
                endAt: 600_000,
                onSleep: (count) => {
                    if (count === 3) {
                        deliver()
                    }
                },
            })
            deliver = () => {
                world.proc.emit(name)
            }
            await run()
            expect(world.exits).toEqual([status])
            expect(world.killed).toEqual([1001])
            expect(world.released).toBe(1)
            expect(world.writes.filter((entry) => entry.path.startsWith(SAVE))).toEqual([])
        }
    })

    test('on Windows a browser that exited during the pairing code wait is not tree-killed by a later signal', async () => {
        let deliver: () => void = () => undefined
        const { world, run } = makeWorld({
            platform: 'win32',
            plans: [{ snapshots: [{ state: 'enrolling', awaitingCode: true }], exitAfterMs: 5_000 }],
            holder: 'silent',
            endAt: 600_000,
            onSleep: () => {
                if (world.active[0]?.exited) {
                    deliver()
                }
            },
        })
        deliver = () => {
            world.proc.emit('SIGINT')
        }
        await run()
        expect(world.active[0].exited).toBe(true)
        expect(world.exits).toEqual([130])
        expect(world.killed).toEqual([])
    })

    test('the tree kill is kill(-pid) on POSIX and taskkill /T /F /PID on Windows', () => {
        const kills: Array<[number, string | number]> = []
        const commands: Array<[string, string[], Record<string, unknown>]> = []
        const spawn = (command: string, args: string[], options: Record<string, unknown>) => {
            commands.push([command, args, options])
            return { pid: 777, unref() {} }
        }
        const posix = runner.createKillTree({
            platform: 'linux',
            kill: (target, signal) => { kills.push([target, signal]) },
            spawn,
            waitSync: () => {},
        })
        posix(4242)
        expect(kills).toEqual([[-4242, 'SIGKILL']])
        expect(commands).toEqual([])
        kills.length = 0
        // The root is gone as soon as taskkill ran: probing it throws, so no direct kill follows.
        let rootAlive = true
        const windows = runner.createKillTree({
            platform: 'win32',
            kill: (target, signal) => {
                kills.push([target, signal])
                if (signal === 0 && !rootAlive) {
                    throw Object.assign(new Error('gone'), { code: 'ESRCH' })
                }
            },
            spawn: (command, args, options) => {
                rootAlive = false
                return spawn(command, args, options)
            },
            waitSync: () => {},
        })
        windows(4242)
        expect(commands.map(([command, args]) => [command, args])).toEqual([['C:\\Windows\\System32\\taskkill.exe', ['/T', '/F', '/PID', '4242']]])
        expect(commands[0][2]).toMatchObject({ detached: true, windowsHide: true })
        expect(kills.filter(([, signal]) => signal === 'SIGKILL')).toEqual([])
    })

    test('on Windows a taskkill that cannot start falls back to killing the root directly', () => {
        const calls: Array<[number, string | number]> = []
        const windows = runner.createKillTree({
            platform: 'win32',
            kill: (target, signal) => { calls.push([target, signal]) },
            spawn: () => { throw new Error('taskkill could not start') },
            waitSync: () => {},
        })
        windows(4242)
        expect(calls.filter(([, signal]) => signal === 'SIGKILL')).toEqual([[4242, 'SIGKILL']])
    })

    test('on Windows a slow taskkill is waited for a bounded time and the root is not killed under it', () => {
        const calls: Array<[number, string | number]> = []
        let waited = 0
        const windows = runner.createKillTree({
            platform: 'win32',
            kill: (target, signal) => { calls.push([target, signal]) },
            spawn: () => ({ pid: 777, unref() {} }),
            waitSync: (ms) => {
                waited += ms
                expect(calls.filter(([, signal]) => signal === 'SIGKILL')).toEqual([])
            },
        })
        windows(4242)
        expect(waited).toBeGreaterThan(0)
        expect(waited).toBeLessThanOrEqual(3000)
        // A root that outlives the bounded wait is killed directly.
        expect(calls.filter(([, signal]) => signal === 'SIGKILL')).toEqual([[4242, 'SIGKILL']])
    })

    test('on Windows taskkill is resolved under SystemRoot, not by name', () => {
        const commands: string[] = []
        const windows = runner.createKillTree({
            platform: 'win32',
            kill: () => { throw Object.assign(new Error('gone'), { code: 'ESRCH' }) },
            spawn: (command) => {
                commands.push(command)
                return { pid: 777, unref() {} }
            },
            waitSync: () => {},
            systemRoot: 'D:\\WinX',
        })
        windows(4242)
        expect(commands).toEqual(['D:\\WinX\\System32\\taskkill.exe'])
    })

    test('on Windows a taskkill that spawns without a pid and fails later with an error event kills the root directly', () => {
        const calls: Array<[number, string | number]> = []
        let waits = 0
        const windows = runner.createKillTree({
            platform: 'win32',
            kill: (target, signal) => { calls.push([target, signal]) },
            spawn: () => {
                const failed = new EventEmitter() as EventEmitter & { pid?: number, unref(): void }
                failed.pid = undefined
                failed.unref = () => {}
                queueMicrotask(() => failed.emit('error', Object.assign(new Error('spawn taskkill ENOENT'), { code: 'ENOENT' })))
                return failed
            },
            waitSync: () => { waits += 1 },
        })
        windows(4242)
        expect(calls.filter(([, signal]) => signal === 'SIGKILL')).toEqual([[4242, 'SIGKILL']])
        // No pid means no taskkill is running: nothing to wait for.
        expect(waits).toBe(0)
    })
})

describe('the drop-user start: sandbox preflight and Singleton files', () => {
    const drop = { uid: 10001, gid: 10001 }
    const running = { snapshots: [{ state: 'running', awaitingCode: false }] }
    const LOCKS = ['SingletonLock', 'SingletonSocket', 'SingletonCookie']
    const lockPath = (name: string) => settings.profile + '/' + name
    const seeded = (): Record<string, string> => ({
        [lockPath('SingletonLock')]: 'host-1',
        [lockPath('SingletonSocket')]: '/tmp/socket',
        [lockPath('SingletonCookie')]: '1',
        [settings.pairedPath]: '',
        [settings.pidPath]: '1 2',
        [lockPath('Cookies')]: 'kept',
    })
    const restartLine = (logs: string[]) => logs.some((entry) => entry.includes('starting it again'))

    describe('TD-4 the preflight', () => {
        test('(A) an exit before a verdict is exit 3 after one spawn, with the code and no restart', async () => {
            const { world, run } = makeWorld({ dropUser: drop, plans: [{ crash: true, exitCode: 21 }] })
            const { code } = await run()
            expect(code).toBe(3)
            expect(world.exits).toEqual([3])
            expect(world.spawned).toHaveLength(1)
            const line = world.logs.find((entry) => entry.startsWith(runner.LINE_SANDBOX))
            expect(line).toContain('exited with code 21')
            expect(restartLine(world.logs)).toBe(false)
            expect(world.sleeps).not.toContain(1000)
            expect(world.released).toBe(1)
        })

        test('(B) a negative verdict is exit 3 with the answer as the cause', async () => {
            const { world, run } = makeWorld({ dropUser: drop, plans: [{ sandbox: SANDBOX_NEGATIVE }] })
            const { code } = await run()
            expect(code).toBe(3)
            expect(world.spawned).toHaveLength(1)
            expect(world.logs.find((entry) => entry.startsWith(runner.LINE_SANDBOX))).toContain('the check answered no')
            expect(world.killed).toEqual([1001])
            expect(restartLine(world.logs)).toBe(false)
        })

        test('(C) a positive verdict is logged, the check browser is gone before life 1, and no restart is counted', async () => {
            const { world, run } = makeWorld({ dropUser: drop, plans: [{ exitOnKill: 2000 }, running] })
            await run()
            expect(world.logs).toContain(runner.LINE_SANDBOX_OK)
            expect(world.spawned).toHaveLength(2)
            expect(world.events.filter((entry) => entry.startsWith('spawn:') || entry.startsWith('exit:'))).toEqual(['spawn:1001', 'exit:1001', 'spawn:1002'])
            expect(restartLine(world.logs)).toBe(false)
            for (const entry of world.spawned) {
                expect(entry.options.uid).toBe(10001)
                expect(entry.options.gid).toBe(10001)
                expect(entry.options.stdio).toEqual(['ignore', 'ignore', 'ignore', 'pipe', 'pipe'])
                expect(entry.args).not.toContain('--no-sandbox')
            }
            const created = callsOf(world.sent, 'Target.createTarget')
            expect(created.map((message) => message.params.url)).toEqual(['chrome://sandbox'])
            const attached = callsOf(world.sent, 'Target.attachToTarget')[0]
            expect(attached.params).toEqual({ targetId: 'sandbox-target', flatten: true })
        })

        test('the page text is read on the sandbox target\'s session only', async () => {
            const { world, run } = makeWorld({ dropUser: drop, plans: [{ exitOnKill: 100 }, running] })
            await run()
            const reads = callsOf(world.sent, 'Runtime.evaluate').filter((message) => String(message.params.expression).includes('innerText'))
            expect(reads.length).toBeGreaterThan(0)
            expect(reads.every((message) => message.sessionId === 'session-sandbox')).toBe(true)
        })

        test('(D) a check that never answers is retried once after 5 s, then exit 3; a second attempt can recover', async () => {
            const silent = makeWorld({ dropUser: drop, plans: [{ sandbox: '' }, { sandbox: '' }] })
            const { code } = await silent.run()
            expect(code).toBe(3)
            expect(silent.world.spawned).toHaveLength(2)
            expect(silent.world.logs.find((entry) => entry.startsWith(runner.LINE_SANDBOX))).toContain('no answer in 60 s')
            expect(silent.world.spawnTimes[1] - silent.world.spawnTimes[0]).toBeGreaterThanOrEqual(65_000)
            expect(restartLine(silent.world.logs)).toBe(false)
            const recovered = makeWorld({ dropUser: drop, plans: [{ sandbox: '' }, { exitOnKill: 100 }, running] })
            await recovered.run()
            expect(recovered.world.exits).toEqual([])
            expect(recovered.world.spawned).toHaveLength(3)
            expect(recovered.world.logs).toContain(runner.LINE_SANDBOX_OK)
        })

        test('(A2) a pipe reset before the exit event is handled and the cause still names the exit', async () => {
            const { world, run } = makeWorld({ dropUser: drop, plans: [{ crash: true, exitCode: 21, resetPipe: true }] })
            const { code } = await run()
            expect(code).toBe(3)
            expect(world.logs.find((entry) => entry.startsWith(runner.LINE_SANDBOX))).toContain('exited with code 21')
        })

        test('(A3) a pipe reset whose exit comes one poll later still names the exit, not a silent browser', async () => {
            const { world, run } = makeWorld({ dropUser: drop, plans: [{ resetOnCreate: true, exitAfterMs: 400 }] })
            const { code } = await run()
            expect(code).toBe(3)
            const line = world.logs.find((entry) => entry.startsWith(runner.LINE_SANDBOX))
            expect(line).toContain('exited with code 1')
            expect(line).not.toContain('did not answer')
        })

        test('the sandbox preflight belongs to Linux: a drop-user start on darwin goes straight to the first life', async () => {
            const { world, run } = makeWorld({ dropUser: drop, platform: 'darwin', plans: [running] })
            await run()
            expect(callsOf(world.sent, 'Target.createTarget').map((message) => message.params.url)).not.toContain('chrome://sandbox')
            expect(world.logs).not.toContain(runner.LINE_SANDBOX_OK)
            expect(world.spawned).toHaveLength(1)
        })

        test('(D2) a half-rendered page is polled again: it neither confirms nor fails the sandbox', async () => {
            const heading = { text: 'Sandbox Status', reads: 3 }
            const positive = makeWorld({ dropUser: drop, plans: [{ sandboxPartial: heading, exitOnKill: 100 }, running] })
            await positive.run()
            expect(positive.world.exits).toEqual([])
            expect(positive.world.spawned).toHaveLength(2)
            expect(positive.world.logs).toContain(runner.LINE_SANDBOX_OK)
            expect(positive.world.logs.some((entry) => entry.startsWith(runner.LINE_SANDBOX))).toBe(false)
            // A real negative that appears after the partial reads still stops with 3.
            const negative = makeWorld({ dropUser: drop, plans: [{ sandboxPartial: heading, sandbox: SANDBOX_NEGATIVE }] })
            const { code } = await negative.run()
            expect(code).toBe(3)
            expect(negative.world.spawned).toHaveLength(1)
            expect(negative.world.logs.find((entry) => entry.startsWith(runner.LINE_SANDBOX))).toContain('the check answered no')
        })

        test('(D3) a page that stays half-rendered is never a confirmation: no answer in 60 s, then exit 3', async () => {
            const stuck = { text: 'Sandbox Status', reads: 1_000_000 }
            const { world, run } = makeWorld({ dropUser: drop, plans: [{ sandboxPartial: stuck }, { sandboxPartial: stuck }] })
            const { code } = await run()
            expect(code).toBe(3)
            expect(world.logs).not.toContain(runner.LINE_SANDBOX_OK)
            expect(world.logs.find((entry) => entry.startsWith(runner.LINE_SANDBOX))).toContain('no answer in 60 s')
        })

        test('(E) SIGTERM during the check kills the browser, removes the pid file and exits 143', async () => {
            let deliver: () => void = () => undefined
            const { world, run } = makeWorld({
                dropUser: drop,
                plans: [{ sandbox: '' }],
                onSleep: (count) => {
                    if (count === 3) {
                        deliver()
                    }
                },
            })
            deliver = () => {
                world.proc.emit('SIGTERM')
            }
            await run()
            expect(world.exits).toEqual([143])
            expect(world.killed).toEqual([1001])
            expect(world.released).toBe(1)
            expect(world.logs.some((entry) => entry.startsWith(runner.LINE_SANDBOX))).toBe(false)
        })
    })

    describe('TD-4g without a drop user nothing of this runs', () => {
        test('no sandbox page, no Singleton unlink, and the spawn sequence is unchanged', async () => {
            const { world, run } = makeWorld({ files: seeded(), plans: [{ crash: true }, { crash: true }, { crash: true }] })
            await run()
            expect(callsOf(world.sent, 'Target.createTarget')).toEqual([])
            expect(world.unlinked.filter((target) => LOCKS.some((name) => target.endsWith('/' + name)))).toEqual([])
            for (const name of LOCKS) {
                expect(world.files.has(lockPath(name))).toBe(true)
            }
            expect(world.spawnTimes.slice(0, 3)).toEqual([START, START + 1000, START + 6000])
            expect(world.logs).not.toContain(runner.LINE_SANDBOX_OK)
            expect(world.spawned[0].options.uid).toBeUndefined()
        })
    })

    describe('TD-11 the Singleton files are cleared before every drop-mode spawn', () => {
        test('(a) exactly the three names, before every spawn, with ENOENT ignored and nothing else removed', async () => {
            const { world, run } = makeWorld({ dropUser: drop, files: seeded(), plans: [{ exitOnKill: 100 }, { crash: true }, { crash: true }] })
            await run()
            const spawnAt = world.events.flatMap((entry, index) => (entry.startsWith('spawn:') ? [index] : []))
            expect(spawnAt.length).toBeGreaterThanOrEqual(3)
            for (const index of spawnAt) {
                expect(world.events.slice(index - 3, index).sort()).toEqual(LOCKS.map((name) => 'unlink:' + name).sort())
            }
            expect(world.unlinked.every((target) => LOCKS.some((name) => target === lockPath(name)))).toBe(true)
            for (const name of LOCKS) {
                expect(world.files.has(lockPath(name))).toBe(false)
            }
            expect(world.files.has(settings.pairedPath)).toBe(true)
            expect(world.files.has(settings.pidPath)).toBe(true)
            expect(world.files.has(lockPath('Cookies'))).toBe(true)
        })

        test('(b) after a kill the unlink waits for the previous browser to exit', async () => {
            const { world, run } = makeWorld({
                dropUser: drop,
                files: seeded(),
                plans: [{ exitOnKill: 100 }, { at: () => ({ state: 'running', awaitingCode: false, tick: 5 }), exitOnKill: 2000 }, running],
            })
            await run()
            const exitAt = world.events.indexOf('exit:1002')
            const spawnAt = world.events.indexOf('spawn:1003')
            expect(spawnAt).toBeGreaterThan(0)
            expect(exitAt).toBeGreaterThanOrEqual(0)
            expect(exitAt).toBeLessThan(spawnAt - 3)
            expect(world.events.slice(spawnAt - 3, spawnAt).every((entry) => entry.startsWith('unlink:Singleton'))).toBe(true)
        })

        test('(c) a browser that never exits is waited for 5 s, nothing is unlinked after that and the spawn proceeds', async () => {
            const { world, run } = makeWorld({ dropUser: drop, files: seeded(), plans: [{}, running] })
            await run()
            const first = world.events.indexOf('spawn:1001')
            const second = world.events.indexOf('spawn:1002')
            expect(second).toBeGreaterThan(first)
            expect(world.events.slice(first + 1, second).filter((entry) => entry.startsWith('unlink:'))).toEqual([])
            expect(world.spawnTimes[1] - world.spawnTimes[0]).toBeGreaterThanOrEqual(5000)
        })
    })
})
