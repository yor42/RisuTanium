// @vitest-environment node
/**
 * The Docker runner entry: how it starts the server and the supervisor, forwards signals, ends, and makes the save
 * folder private first (TD-1 to TD-1e, TD-12, TD-12b). Each row is a new rule proven by a mutant of the entry.
 */
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

interface SpawnOptions {
    cwd: string
    stdio: string
    env: Record<string, string>
}

interface EntryDeps {
    spawn(execPath: string, args: string[], options: SpawnOptions): FakeChild
    proc: EventEmitter
    exit(code: number): void
    log(line: string): void
    timers: {
        setTimeout(fn: () => void, ms: number): number
        clearTimeout(handle: number): void
    }
    execPath: string
    env: Record<string, string>
    fsImpl: FakeFs
    cwd: string
}

interface FakeStat {
    mode: number
    isDirectory(): boolean
}

interface FakeFs {
    existsSync(target: string): boolean
    mkdirSync(target: string, options: { mode: number }): void
    chmodSync(target: string, mode: number): void
    statSync(target: string): FakeStat
}

interface EntryModule {
    makeSavePrivate(save: string, fsImpl: FakeFs): string | null
    runEntry(deps: EntryDeps): void
}

const requireCjs = createRequire(import.meta.url)
const entry = requireCjs('../../../../server/node/runnerContainer.cjs') as EntryModule

const CWD = '/app'
const SERVER = join(CWD, 'server', 'node', 'server.cjs')
const SUPERVISOR = join(CWD, 'server', 'node', 'scheduleRunner.cjs')

class FakeChild extends EventEmitter {
    kills: string[] = []
    constructor(readonly script: string) {
        super()
    }
    kill(signal: string): boolean {
        this.kills.push(signal)
        return true
    }
    end(code: number | null, signal: string | null = null) {
        this.emit('exit', code, signal)
    }
}

function makeFs(options: { mode?: number, exists?: boolean, chmodError?: string, ignoreChmod?: boolean, events?: string[] } = {}) {
    const state = { mode: options.mode ?? 0o755, exists: options.exists ?? true }
    const events = options.events ?? []
    const calls: string[] = []
    const fsImpl: FakeFs = {
        existsSync() {
            return state.exists
        },
        mkdirSync(target, opts) {
            calls.push(`mkdir ${target} ${opts.mode.toString(8)}`)
            events.push('mkdir')
            state.exists = true
            state.mode = opts.mode
        },
        chmodSync(target, mode) {
            calls.push(`chmod ${target} ${mode.toString(8)}`)
            events.push('chmod')
            if (options.chmodError) {
                throw Object.assign(new Error('denied'), { code: options.chmodError })
            }
            if (!options.ignoreChmod) {
                state.mode = mode
            }
        },
        statSync() {
            events.push('stat')
            return { mode: 0o40000 | state.mode, isDirectory: () => true }
        },
    }
    return { fsImpl, calls, events }
}

function makeWorld(fsOptions: Parameters<typeof makeFs>[0] = {}) {
    const events: string[] = []
    const fake = makeFs({ ...fsOptions, events })
    const spawned: FakeChild[] = []
    const spawnCalls: { execPath: string, args: string[], options: SpawnOptions }[] = []
    const exits: number[] = []
    const logs: string[] = []
    const proc = new EventEmitter()
    const timers: { at: number, fn: () => void, id: number, live: boolean }[] = []
    let now = 0
    const env = { PATH: '/usr/bin', MARK: 'kept' }
    const deps: EntryDeps = {
        spawn(execPath, args, options) {
            const child = new FakeChild(args[0])
            events.push(`spawn ${args[0]}`)
            spawned.push(child)
            spawnCalls.push({ execPath, args, options })
            return child
        },
        proc,
        exit: (code) => exits.push(code),
        log: (line) => logs.push(line),
        timers: {
            setTimeout(fn, ms) {
                const id = timers.length + 1
                timers.push({ at: now + ms, fn, id, live: true })
                return id
            },
            clearTimeout(handle) {
                const timer = timers.find((item) => item.id === handle)
                if (timer) {
                    timer.live = false
                }
            },
        },
        execPath: '/usr/local/bin/node',
        env,
        fsImpl: fake.fsImpl,
        cwd: CWD,
    }
    const advance = (ms: number) => {
        now += ms
        for (const timer of timers) {
            if (timer.live && timer.at <= now) {
                timer.live = false
                timer.fn()
            }
        }
    }
    return { deps, spawned, spawnCalls, exits, logs, proc, advance, events, fsCalls: fake.calls, env }
}

function start(fsOptions: Parameters<typeof makeFs>[0] = {}) {
    const world = makeWorld(fsOptions)
    entry.runEntry(world.deps)
    return world
}

function childOf(world: ReturnType<typeof makeWorld>, script: string) {
    const child = world.spawned.find((item) => item.script === script)
    if (!child) {
        throw new Error(`no child for ${script}`)
    }
    return child
}

describe('TD-1: signals are forwarded and the entry exits after both children', () => {
    test.each([['SIGTERM', 143], ['SIGINT', 130], ['SIGHUP', 129]])('%s gives %i after both exit', (signal, code) => {
        const world = start()
        world.proc.emit(signal)
        const server = childOf(world, SERVER)
        const supervisor = childOf(world, SUPERVISOR)
        expect(server.kills).toEqual([signal])
        expect(supervisor.kills).toEqual([signal])
        expect(world.exits).toEqual([])
        server.end(null, signal)
        expect(world.exits).toEqual([])
        supervisor.end(null, signal)
        expect(world.exits).toEqual([code])
    })

    test('the exit code stays the signal\'s when a child ends with its own status', () => {
        const world = start()
        world.proc.emit('SIGTERM')
        childOf(world, SERVER).end(0)
        childOf(world, SUPERVISOR).end(7)
        expect(world.exits).toEqual([143])
    })
})

describe('TD-1b: a child that ignores the signal is killed at 8 seconds', () => {
    test('SIGKILL goes only to the child still alive, and the exit follows it', () => {
        const world = start()
        world.proc.emit('SIGTERM')
        const server = childOf(world, SERVER)
        const supervisor = childOf(world, SUPERVISOR)
        server.end(0)
        world.advance(7999)
        expect(supervisor.kills).toEqual(['SIGTERM'])
        world.advance(1)
        expect(supervisor.kills).toEqual(['SIGTERM', 'SIGKILL'])
        expect(server.kills).toEqual(['SIGTERM'])
        expect(world.exits).toEqual([])
        supervisor.end(null, 'SIGKILL')
        expect(world.exits).toEqual([143])
    })
})

describe('TD-1c: the server ending on its own takes the supervisor with it', () => {
    test('the supervisor gets TERM and the entry exits with the server\'s status', () => {
        const world = start()
        const server = childOf(world, SERVER)
        const supervisor = childOf(world, SUPERVISOR)
        server.end(3)
        expect(supervisor.kills).toEqual(['SIGTERM'])
        expect(world.exits).toEqual([])
        supervisor.end(null, 'SIGTERM')
        expect(world.exits).toEqual([3])
        // The entry stopped the supervisor itself: no line may claim the server keeps running.
        expect(world.logs).toEqual([])
    })

    test('a server killed by a signal gives 128 plus the signal number', () => {
        const world = start()
        childOf(world, SERVER).end(null, 'SIGKILL')
        childOf(world, SUPERVISOR).end(null, 'SIGTERM')
        expect(world.exits).toEqual([137])
    })

    test('a supervisor that ignores the TERM is killed at 8 seconds', () => {
        const world = start()
        childOf(world, SERVER).end(1)
        world.advance(8000)
        expect(childOf(world, SUPERVISOR).kills).toEqual(['SIGTERM', 'SIGKILL'])
    })
})

describe('TD-1d: the supervisor ending on its own leaves the server running', () => {
    test.each([[1, 'failed repeatedly'], [2, 'setting was refused'], [3, 'sandbox'], [4, 'unpaired or replaced']])('status %i logs one line and starts nothing', (code, reason) => {
        const world = start()
        childOf(world, SUPERVISOR).end(code)
        expect(world.logs).toHaveLength(1)
        expect(world.logs[0]).toContain(`status ${code}`)
        expect(world.logs[0]).toContain(reason)
        expect(world.spawned).toHaveLength(2)
        expect(childOf(world, SERVER).kills).toEqual([])
        expect(world.exits).toEqual([])
        world.advance(60000)
        expect(world.spawned).toHaveLength(2)
    })

    test('a stop signal afterwards reaches the server alone and exits 143', () => {
        const world = start()
        childOf(world, SUPERVISOR).end(4)
        world.proc.emit('SIGTERM')
        expect(childOf(world, SERVER).kills).toEqual(['SIGTERM'])
        expect(childOf(world, SUPERVISOR).kills).toEqual([])
        childOf(world, SERVER).end(null, 'SIGTERM')
        expect(world.exits).toEqual([143])
    })

    test('a supervisor that ends because of the stop signal logs nothing', () => {
        const world = start()
        world.proc.emit('SIGTERM')
        childOf(world, SUPERVISOR).end(143)
        expect(world.logs).toEqual([])
    })
})

describe('TD-1e: how the children are started', () => {
    test('node runs both scripts from the working folder with inherited stdio and the given env', () => {
        const world = start()
        expect(world.spawnCalls.map((call) => call.args)).toEqual([[SERVER], [SUPERVISOR]])
        for (const call of world.spawnCalls) {
            expect(call.execPath).toBe('/usr/local/bin/node')
            expect(call.options.cwd).toBe(CWD)
            expect(call.options.stdio).toBe('inherit')
            expect(call.options.env).toBe(world.env)
        }
        expect(JSON.stringify(world.spawnCalls)).not.toContain('no-sandbox')
    })
})

describe('TD-12: the save folder is made private before anything starts', () => {
    test('chmod and the stat check run before the first spawn, and no chown is used', () => {
        const world = start({ mode: 0o755 })
        expect(world.events).toEqual(['chmod', 'stat', `spawn ${SERVER}`, `spawn ${SUPERVISOR}`])
        expect(world.fsCalls).toEqual([`chmod ${join(CWD, 'save')} 700`])
        expect(world.logs).toEqual([])
    })

    test('an absent folder is created with mode 0700 first', () => {
        const world = start({ exists: false })
        expect(world.events.slice(0, 4)).toEqual(['mkdir', 'chmod', 'stat', `spawn ${SERVER}`])
        expect(world.fsCalls[0]).toBe(`mkdir ${join(CWD, 'save')} 700`)
        expect(world.spawned).toHaveLength(2)
    })

    test('a folder already at 0700 starts both', () => {
        const world = start({ mode: 0o700 })
        expect(world.spawned).toHaveLength(2)
        expect(world.logs).toEqual([])
    })
})

describe('TD-12b: a save folder that cannot be made private leaves the server alone', () => {
    const failures: [string, Parameters<typeof makeFs>[0], string][] = [
        ['chmod fails with EPERM', { chmodError: 'EPERM' }, 'EPERM'],
        ['the mode still reads 0755 afterwards', { ignoreChmod: true }, 'mode 755'],
    ]
    test.each(failures)('%s', (_name, options, why) => {
        const world = start(options)
        expect(world.spawned.map((child) => child.script)).toEqual([SERVER])
        expect(world.logs).toHaveLength(1)
        expect(world.logs[0]).toContain('could not be made private')
        expect(world.logs[0]).toContain(why)
        expect(world.logs[0]).toContain('schedule runner was not started')
        expect(world.exits).toEqual([])
        world.proc.emit('SIGTERM')
        childOf(world, SERVER).end(null, 'SIGTERM')
        expect(childOf(world, SERVER).kills).toEqual(['SIGTERM'])
        expect(world.exits).toEqual([143])
    })

    test('the server ending on its own ends the entry at once', () => {
        const world = start({ chmodError: 'EPERM' })
        childOf(world, SERVER).end(5)
        expect(world.exits).toEqual([5])
    })
})
