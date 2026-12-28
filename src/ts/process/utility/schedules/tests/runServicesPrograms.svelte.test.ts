/**
 * The local programs picked for a scheduled run of the desktop app, through the run's own server object.
 *
 * Real: the object, `spawnStdioClient`, `MCPClient`, the arm reader and writer, the record writers, the own-program list.
 * MOCKED: the platform flags, the shell plugin (the fake of `runServicesRig`, over the SDK's stdio framing), the native
 * allow command, the byte store (in memory), the vault, `sleep` (immediate unless a test asks for the clock), the fetch of
 * the online server, alerts and global API modules. Nothing here says anything about a native process.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'
import type { ByteStore } from '../../../../storage/store/contract'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1), selIdState: { selId: -1 } } as typeof import('../../../../stores.svelte')
})

const h = vi.hoisted(() => ({
    tauri: true,
    android: false,
    /** `sleep` waits on `setTimeout` instead of returning at once. */
    timed: false,
    store: null as ByteStore | null,
    /** Resolves before the native allow of a program answers. */
    allow: null as Promise<void> | null,
}))

vi.mock('../../../../platform', () => ({ get isTauri() { return h.tauri }, get isNodeServer() { return !h.tauri } }))
vi.mock('../../../../storage/tauriByteTransport', () => ({ isAndroidTransport: () => h.android }))
vi.mock('../../../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../../../network/privateNetworkConsent', () => ({ getAllowPrivate: async () => false }))
vi.mock('../../../../network/mcpServerNetworkConsent', () => ({ hasServerLanConsent: async () => false }))
vi.mock(import('../../../../network/untrustedFetch'), async (importOriginal) => ({
    ...await importOriginal(),
    nodeLibraryCaps: async () => (h.tauri ? null : { ok: true, workspace: true, libraryProxy: true, privateProxy: false, scheduleRunner: false, serverClockOffset: 0, workspaceUndo: 'default' }),
    nodeLibraryAvailable: async () => !h.tauri,
}))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../../globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn(),
    addFetchLog: vi.fn(() => ({ success: true, response: '' })),
    fetchLogRedactor: () => (_field: string, text: string) => text,
}))
vi.mock('../../../../alert', () => ({ alertInput: vi.fn(async () => ''), alertError: vi.fn(), waitUnreadNotice: vi.fn(async () => {}), alertConfirm: vi.fn(async () => false) }))
vi.mock('../../../../util', () => ({ sleep: async (ms: number) => { if (h.timed) { await new Promise<void>((resolve) => { setTimeout(resolve, ms) }) } } }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => { await h.allow }) }))
vi.mock('@tauri-apps/plugin-os', () => ({ type: () => 'linux' }))
// Automocked, not built by a factory: two programs load the module at once, and vitest hands the second of two concurrent
// imports of a factory-mocked module the real one.
vi.mock('@tauri-apps/plugin-shell')

import { Command } from '@tauri-apps/plugin-shell'
import { DBState } from '../../../../stores.svelte'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
import { addOwnProgram, resetOwnProgramsForTests } from '../../../mcp/ownPrograms'
import { resetMcpLimitsForTests, setMcpLimit } from '../../../mcp/mcpLimits'
import { defHash } from '../../../mcp/library/mcpServerHash'
import { createRunServices, type RunServices } from '../runServices'
import { makeArm } from '../scheduleArmHash'
import { armAuthOf, type ScheduleArmAuth } from '../scheduleState'
import {
    addHttp, addStdio, armOf, connectionKey, fakeShell, fetchSeam, gate, originOf, pickOf, recordOf, resetShell, resetWire, resultOf,
    shell, stdioUrlOf, streamable, textResult, tool, urlOf, wire, type FakeProgram,
} from './runServicesRig'

let controller: AbortController
let current: ScheduleArmAuth | null
let made: RunServices[]
let printed: string[]

function make(): RunServices {
    const services = createRunServices(controller.signal, { fetch: fetchSeam, connectionKey })
    services.sync(current)
    made.push(services)
    return services
}

const open = async (services: RunServices) => (await services.open(async () => current)).map((entry) => entry.name)
const rows = (services: RunServices) => services.report()!.servers
const whyOf = (services: RunServices, at = 0) => rows(services)[at].why
const methodsOf = (program: FakeProgram) => program.received.map((message) => message.method)
const programOf = (id: string): FakeProgram => {
    const found = shell.created.find((program) => program.args[0] === id)
    if (found === undefined) {
        throw new Error(`no program ${id}`)
    }
    return found
}
const createdFor = (id: string) => shell.created.filter((program) => program.args[0] === id)
const textOf = (answer: { content: Array<{ type: string, text?: string }> }) => answer.content.map((part) => part.text ?? '').join('')
const bytesOf = (writes: string[]) => writes.reduce((sum, write) => sum + new TextEncoder().encode(write).length, 0)
const writesOf = (program: FakeProgram, ...methods: string[]) => program.raw.filter((write) => methods.includes((JSON.parse(write) as { method?: string }).method ?? ''))
/** Lets the zero-delay replies and a kill's later `close` event run. */
const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 20) })

function pickAll(...ids: string[]): void {
    current = armOf(...ids)
}

beforeAll(async () => {
    await Promise.all([
        import('@tauri-apps/plugin-shell'), import('../../../mcp/stdioSpawn'), import('../../../mcp/stdioSpec'),
        import('../../runServerTools'), import('../../../mcp/libraryTransport'), import('../../../mcp/mcplib'),
        import('../../advertisedFor'), import('../../../mcp/library/mcpOAuthStore'), import('../../../../connections/keyAccess'),
        import('../../../../secretRef'),
    ])
}, 120_000)

beforeEach(() => {
    DBState.db = {} as unknown as Database
    resetWire()
    resetShell()
    vi.mocked(Command.create).mockImplementation(((command: string, args: string[], options?: { env?: Record<string, string>, processGroup?: boolean }) => fakeShell.Command.create(command, args, options)) as unknown as typeof Command.create)
    Object.assign(h, { tauri: true, android: false, timed: false, store: createMemoryByteStore(), allow: null })
    resetMcpLimitsForTests()
    resetOwnProgramsForTests()
    controller = new AbortController()
    current = null
    made = []
    printed = []
    for (const level of ['log', 'warn', 'error'] as const) {
        vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { printed.push(args.map((arg) => arg instanceof Error ? arg.message : JSON.stringify(arg)).join(' ')) })
    }
})

afterEach(() => {
    for (const services of made) {
        services.close()
    }
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('T1 a picked program is offered, called and counted', () => {
    test('its tool is offered under its stdio address, a call answers, and calls and bytes are counted', async () => {
        addStdio('one', 'Prog')
        pickAll('one')
        const services = make()

        const offered = await services.open(async () => current)

        expect(offered.map((entry) => [entry.name, entry.mcpURL])).toEqual([['a_tool', stdioUrlOf('one')]])
        expect(textOf(await services.call(stdioUrlOf('one'), 'a_tool', {}))).toBe('ok')
        expect(rows(services)[0]).toMatchObject({ calls: 1, failed: 0, bytes: bytesOf(writesOf(programOf('one'), 'tools/list', 'tools/call')) })
        expect(rows(services)[0].why).toBeUndefined()
    })
})

describe('T2 what reaches the program and what is printed', () => {
    test('the secret and plain entries reach the create; no value, argument or reply is printed', async () => {
        const secret = 'secret-value-marker'
        const argument = 'argument-marker'
        const reply = 'reply-marker'
        addStdio('one', 'Prog', { env: [['MODE', 'fast']], slots: [{ slot: 'API_TOKEN', use: 'env' }] })
        wire.keys.set('mcp:one:API_TOKEN', secret)
        shell.scripts.set('one', { on: (program, message) => {
            if (message.method !== 'tools/call') {
                return false
            }
            program.reply(message, textResult(reply))
            return true
        } })
        pickAll('one')
        const services = make()
        await open(services)

        const answer = await services.call(stdioUrlOf('one'), 'a_tool', { note: argument })

        const program = programOf('one')
        expect(program.options?.env).toEqual({ MODE: 'fast', API_TOKEN: secret })
        expect(JSON.stringify(program.received)).toContain(argument)
        expect(textOf(answer)).toBe(reply)
        const written = [JSON.stringify(services.report()), ...printed].join('\n')
        for (const marker of [secret, argument, reply]) {
            expect(written).not.toContain(marker)
        }
    })
})

describe('T3 a host that cannot start programs (compatibility guard)', () => {
    test.each([['a Node page', { tauri: false }], ['Android', { android: true }]] as const)('%s reads no secret and starts nothing', async (_label, host) => {
        Object.assign(h, host)
        addStdio('one', 'Prog', { slots: [{ slot: 'API_TOKEN', use: 'env' }] })
        wire.keys.set('mcp:one:API_TOKEN', 'k')
        pickAll('one')
        const services = make()

        expect(await open(services)).toEqual([])
        expect(shell.created).toEqual([])
        expect(wire.keyReads).toEqual([])
        expect(whyOf(services)).toBe('program')
    })
})

describe('T4 the arm in the last step before the start', () => {
    test.each([
        ['the tick was removed', { tools: true, files: false } as ScheduleArmAuth, 'turned-off'],
        ['the arm cannot be read', null, 'permission-unread'],
    ] as const)('%s: nothing is created', async (_label, second, why) => {
        addStdio('one', 'Prog')
        pickAll('one')
        const services = make()
        let reads = 0

        await services.open(async () => {
            reads += 1
            return reads === 1 ? current : second
        })

        expect(shell.created).toEqual([])
        expect(whyOf(services)).toBe(why)
    })
})

describe('T5 the record is edited while the program is being allowed', () => {
    test('nothing is created and the row reads changed', async () => {
        expect(await addOwnProgram('my-tool')).toMatchObject({ ok: true })
        addStdio('one', 'Prog', { command: 'my-tool' })
        pickAll('one')
        const held = gate()
        h.allow = held.wait
        const services = make()

        const opening = open(services)
        await settle()
        recordOf('one').stdio = { command: 'my-tool', args: ['one', 'more'], env: [] }
        held.open()

        expect(await opening).toEqual([])
        expect(shell.created).toEqual([])
        expect(whyOf(services)).toBe('changed')
    })
})

describe('T7 and T8 every end of the run kills the program once', () => {
    beforeEach(() => {
        addStdio('one', 'Prog')
        pickAll('one')
    })

    test('T7 the program is its own process group', async () => {
        await open(make())

        expect(programOf('one').options?.processGroup).toBe(true)
    })

    test('close()', async () => {
        const services = make()
        await open(services)

        services.close()
        services.close()
        await settle()

        expect(programOf('one').killed).toBe(1)
    })

    test('the run\'s signal aborts while open', async () => {
        const services = make()
        await open(services)

        controller.abort()
        await settle()

        expect(programOf('one').killed).toBe(1)
    })

    test('the run\'s signal aborts during the start', async () => {
        shell.scripts.set('one', { on: (_program, message) => message.method === 'initialize' })
        const services = make()
        const opening = open(services)
        await vi.waitFor(() => expect(methodsOf(programOf('one'))).toContain('initialize'))

        controller.abort()

        expect(await opening).toEqual([])
        await settle()
        expect(programOf('one').killed).toBe(1)
        expect(whyOf(services)).toBe('not-tried')
    })

    test('the run\'s signal aborts while spawn() is pending', async () => {
        const held = gate()
        shell.scripts.set('one', { spawn: () => held.wait })
        const opening = open(make())
        await vi.waitFor(() => expect(shell.created).toHaveLength(1))

        controller.abort()
        held.open()

        expect(await opening).toEqual([])
        await settle()
        expect(programOf('one').killed).toBe(1)
    })

    test('no usable tool', async () => {
        shell.scripts.set('one', { tools: [] })
        const services = make()

        expect(await open(services)).toEqual([])
        await settle()

        expect(programOf('one').killed).toBe(1)
        expect(whyOf(services)).toBe('no-tools')
    })

    test('a start that is too slow', async () => {
        vi.useFakeTimers()
        shell.scripts.set('one', { on: (_program, message) => message.method === 'tools/list' })
        const services = make()
        const opening = open(services)

        await vi.advanceTimersByTimeAsync(119_000)
        expect(programOf('one').killed).toBe(0)
        await vi.advanceTimersByTimeAsync(2000)

        expect(await opening).toEqual([])
        expect(programOf('one').killed).toBe(1)
        expect(whyOf(services)).toBe('timed-out')
    })
})

describe('T9 the close event after the run\'s own kill changes nothing', () => {
    test('after close() the report is as it was', async () => {
        addStdio('one', 'Prog')
        pickAll('one')
        const services = make()
        await open(services)

        services.close()
        await settle()

        expect(programOf('one').killed).toBe(1)
        expect(whyOf(services)).toBe('not-needed')
    })

    test('after a connect that threw with a program started, the row stays not-tried', async () => {
        addStdio('one', 'Prog')
        pickAll('one')
        const services = make()
        let reads = 0
        // The read after the listing is taken in by `sync`, which then throws.
        const poisoned = { tools: true, files: false, get services(): never { throw new Error('boom') } }

        const offered = await services.open(async () => {
            reads += 1
            return reads < 3 ? current : poisoned
        })
        await settle()

        expect(offered).toEqual([])
        expect(programOf('one').killed).toBe(1)
        expect(whyOf(services)).toBe('not-tried')
    })
})

describe('T10 a change while the program is open', () => {
    beforeEach(() => {
        addStdio('one', 'Prog')
        pickAll('one')
    })

    test('unticked: the next arm read kills it and the next call is refused', async () => {
        const services = make()
        await open(services)
        const url = stdioUrlOf('one')

        services.sync({ tools: true, files: false })
        await settle()

        expect(programOf('one').killed).toBe(1)
        expect((await services.call(url, 'a_tool', {})).outcome).toBe('refused')
        expect(whyOf(services)).toBe('turned-off')
    })

    test('edited: the next gate kills it and reads changed', async () => {
        const services = make()
        await open(services)
        const url = stdioUrlOf('one')

        recordOf('one').stdio = { command: 'npx', args: ['one', 'x'], env: [] }

        expect(services.ready(url)).toBe(false)
        await settle()
        expect(programOf('one').killed).toBe(1)
        expect(whyOf(services)).toBe('changed')
    })
})

type Case = [string, () => void, string]

describe('T11 a program that fails names its reason, and another server still works', () => {
    const CASES: Case[] = [
        ['not on the own-program list', () => { addStdio('one', 'Prog', { command: 'my-tool' }) }, 'program-not-listed'],
        ['a secret is missing', () => { addStdio('one', 'Prog', { slots: [{ slot: 'API_TOKEN', use: 'env' }] }) }, 'key-missing'],
        ['spawn rejects', () => { addStdio('one', 'Prog'); shell.scripts.set('one', { spawn: () => { throw new Error('not found') } }) }, 'program-stopped'],
        ['it exits during the listing', () => {
            addStdio('one', 'Prog')
            shell.scripts.set('one', { on: (program, message) => {
                if (message.method !== 'tools/list') {
                    return false
                }
                program.exit()
                return true
            } })
        }, 'program-stopped'],
        ['the listing write throws', () => {
            addStdio('one', 'Prog')
            shell.scripts.set('one', { write: (_program, data) => { if (data.includes('tools/list')) { throw new Error('broken pipe') } } })
        }, 'program-stopped'],
        ['the listing answers an error', () => {
            addStdio('one', 'Prog')
            shell.scripts.set('one', { on: (program, message) => {
                if (message.method !== 'tools/list') {
                    return false
                }
                setTimeout(() => program.message({ jsonrpc: '2.0', id: message.id, error: { code: -1, message: 'no' } }), 0)
                return true
            } })
        }, 'server-error'],
        ['an empty list', () => { addStdio('one', 'Prog'); shell.scripts.set('one', { tools: [] }) }, 'no-tools'],
        ['no tools capability', () => { addStdio('one', 'Prog'); shell.scripts.set('one', { capabilities: {} }) }, 'no-tools'],
    ]

    test.each(CASES)('%s', async (_label, prepare, why) => {
        prepare()
        addStdio('two', 'Other')
        pickAll('one', 'two')
        const services = make()

        const offered = await services.open(async () => current)

        expect(offered.map((entry) => entry.mcpURL)).toEqual([stdioUrlOf('two')])
        expect(whyOf(services)).toBe(why)
        expect(textOf(await services.call(stdioUrlOf('two'), 'a_tool', {}))).toBe('ok')
    })

    test.each([
        ['it exits during a call', (program: FakeProgram) => program.exit()],
        ['the call write throws', null],
    ] as const)('%s', async (label, act) => {
        addStdio('one', 'Prog')
        shell.scripts.set('one', act === null
            ? { write: (_program, data) => { if (data.includes('tools/call')) { throw new Error('broken pipe') } } }
            : { on: (program, message) => {
                if (message.method !== 'tools/call') {
                    return false
                }
                act(program)
                return true
            } })
        addStdio('two', 'Other')
        // Its own tool name: a second `a_tool` would not be offered.
        shell.scripts.set('two', { tools: [tool('b_tool')] })
        pickAll('one', 'two')
        const services = make()
        await open(services)

        const answer = await services.call(stdioUrlOf('one'), 'a_tool', {})

        expect(answer.outcome, label).toBeDefined()
        expect(whyOf(services)).toBe('program-stopped')
        expect(textOf(await services.call(stdioUrlOf('two'), 'b_tool', {}))).toBe('ok')
    })
})

describe('T12 an exit during the run', () => {
    test('the program is never started again', async () => {
        addStdio('one', 'Prog')
        pickAll('one')
        const services = make()
        await open(services)
        const url = stdioUrlOf('one')

        programOf('one').exit()
        await settle()
        await services.call(url, 'a_tool', {})
        services.sync(current)
        await services.open(async () => current)

        expect(createdFor('one')).toHaveLength(1)
        expect(whyOf(services)).toBe('program-stopped')
    })
})

describe('T13 a program\'s call has no time limit; an online server\'s does', () => {
    test('a program answers after 200 seconds', async () => {
        addStdio('one', 'Prog')
        shell.scripts.set('one', { on: (program, message) => {
            if (message.method !== 'tools/call') {
                return false
            }
            setTimeout(() => program.reply(message, textResult('slow')), 200_000)
            return true
        } })
        pickAll('one')
        const services = make()
        await open(services)
        vi.useFakeTimers()

        const pending = services.call(stdioUrlOf('one'), 'a_tool', {})
        await vi.advanceTimersByTimeAsync(201_000)

        expect(textOf(await pending)).toBe('slow')
        expect(whyOf(services)).toBeUndefined()
    })

    test('an online server still ends at 120 seconds (compatibility guard)', async () => {
        addHttp('web', 'Web')
        wire.handlers.set(originOf('web'), streamable({ call: () => new Promise<Response>(() => {}) }))
        current = { tools: true, files: false, services: [pickOf('web')] }
        const services = make()
        await open(services)
        vi.useFakeTimers()

        const pending = services.call(urlOf('web'), 'a_tool', {})
        await vi.advanceTimersByTimeAsync(121_000)

        expect((await pending).outcome).toBe('refused')
        expect(whyOf(services)).toBe('timed-out')
    })
})

describe('T15 an arm with online and program picks (compatibility guard)', () => {
    test('an arm as an older build wrote it reads and works as before', async () => {
        addHttp('web', 'Web')
        wire.handlers.set(originOf('web'), streamable({ call: (call) => resultOf(call, textResult('done')) }))
        const stored = { hv: 1, hash: 'h', at: 1, auth: { tools: true, files: false, services: [pickOf('web')] } }
        current = armAuthOf(JSON.parse(JSON.stringify(stored)))
        const services = make()

        expect(await open(services)).toEqual(['a_tool'])
        expect(textOf(await services.call(urlOf('web'), 'a_tool', {}))).toBe('done')
    })

    test('an arm with both kinds is written with the same members only', () => {
        addHttp('web', 'Web')
        addStdio('one', 'Prog')
        const auth: ScheduleArmAuth = { tools: true, files: false, services: [pickOf('web'), pickOf('one')] }

        const arm = makeArm('h', 1, auth)

        expect(arm).toEqual({ hv: 1, hash: 'h', at: 1, auth: { tools: true, files: false, services: [{ id: 'web', hash: defHash(recordOf('web')) }, { id: 'one', hash: defHash(recordOf('one')) }] } })
        expect(armAuthOf(JSON.parse(JSON.stringify(arm)))).toEqual(auth)
    })
})

describe('T27 a large call asks the program first', () => {
    const big = { text: 'x'.repeat(20_000) }
    let held: FakeProgram | null

    function holdSecondPing(answer: 'result' | 'error' | 'none'): { release: () => void } {
        const control = { release: () => {} }
        let pings = 0
        shell.scripts.set('one', { on: (program, message) => {
            if (message.method !== 'ping') {
                return false
            }
            pings += 1
            if (pings === 1) {
                return false
            }
            held = program
            if (answer !== 'none') {
                control.release = () => program.message(answer === 'result' ? { jsonrpc: '2.0', id: message.id, result: {} } : { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'no' } })
            }
            return true
        } })
        return control
    }

    beforeEach(() => {
        held = null
        addStdio('one', 'Prog')
        pickAll('one')
    })

    test.each(['result', 'error'] as const)('the call is written only after the ping answers with a %s', async (answer) => {
        const control = holdSecondPing(answer)
        const services = make()
        await open(services)
        const url = stdioUrlOf('one')

        const pending = services.call(url, 'a_tool', big)
        await vi.waitFor(() => expect(held).not.toBeNull())
        await settle()
        expect(methodsOf(programOf('one'))).not.toContain('tools/call')
        control.release()

        expect(textOf(await pending)).toBe('ok')
        const program = programOf('one')
        expect(methodsOf(program)).toEqual(['ping', 'initialize', 'notifications/initialized', 'tools/list', 'ping', 'tools/call'])
        expect(rows(services)[0]).toMatchObject({ calls: 1, failed: 0, bytes: bytesOf(writesOf(program, 'tools/list', 'tools/call')) })
    })

    test('without an answer the call is never written, and close() ends it and kills once', async () => {
        holdSecondPing('none')
        const services = make()
        await open(services)

        const pending = services.call(stdioUrlOf('one'), 'a_tool', big)
        await vi.waitFor(() => expect(held).not.toBeNull())
        services.close()

        expect((await pending).outcome).toBe('stopped')
        await settle()
        expect(methodsOf(programOf('one'))).not.toContain('tools/call')
        expect(programOf('one').killed).toBe(1)
    })

    test('a ping that cannot be written is a failed write, and the call is never written', async () => {
        let pings = 0
        shell.scripts.set('one', { write: (_program, data) => {
            if (data.includes('"ping"') && ++pings > 1) {
                throw new Error('broken pipe')
            }
        } })
        const services = make()
        await open(services)

        const answer = await services.call(stdioUrlOf('one'), 'a_tool', big)

        expect(answer.outcome).toBe('refused')
        expect(methodsOf(programOf('one'))).not.toContain('tools/call')
        expect(whyOf(services)).toBe('program-stopped')
    })

    test('a call just over 4,000 bytes asks first', async () => {
        const services = make()
        await open(services)

        await services.call(stdioUrlOf('one'), 'a_tool', { text: 'x'.repeat(4000) })

        const program = programOf('one')
        expect(bytesOf(writesOf(program, 'tools/call'))).toBeLessThan(4300)
        expect(methodsOf(program).slice(-2)).toEqual(['ping', 'tools/call'])
    })

    test('a call of 1,000 bytes has no ping', async () => {
        const services = make()
        await open(services)

        await services.call(stdioUrlOf('one'), 'a_tool', { text: 'x'.repeat(1000) })

        expect(methodsOf(programOf('one'))).toEqual(['ping', 'initialize', 'notifications/initialized', 'tools/list', 'tools/call'])
    })
})

describe('T25 a program that never reads is not written past its pipe', () => {
    test.each([['the first start', null, 120], ['the setting at 600 seconds', 600, 600]] as const)('%s: timed out at the limit, killed once, the other server works', async (_label, setting, seconds) => {
        if (setting !== null) {
            expect((await setMcpLimit('startSeconds', setting)).ok).toBe(true)
        }
        addStdio('one', 'Prog')
        shell.scripts.set('one', { on: () => true })
        addStdio('two', 'Other')
        pickAll('one', 'two')
        h.timed = true
        vi.useFakeTimers()
        const services = make()

        let done = false
        const opening = services.open(async () => current).then((tools) => { done = true; return tools })
        await vi.advanceTimersByTimeAsync((seconds - 1) * 1000)
        expect(done).toBe(false)
        expect(bytesOf(programOf('one').raw)).toBeLessThan(4096)
        await vi.advanceTimersByTimeAsync(5000)

        expect((await opening).map((entry) => entry.mcpURL)).toEqual([stdioUrlOf('two')])
        expect(whyOf(services)).toBe('timed-out')
        expect(programOf('one').killed).toBe(1)
        expect(bytesOf(programOf('one').raw)).toBeLessThan(4096)
    })
})

describe('an address the offer built', () => {
    test('a program row and an online row each keep their own scheme', async () => {
        addHttp('web', 'Web')
        wire.handlers.set(originOf('web'), streamable({ tools: [tool('web_tool')] }))
        addStdio('one', 'Prog')
        current = { tools: true, files: false, services: [pickOf('web'), pickOf('one')] }
        const services = make()

        const offered = await services.open(async () => current)

        expect(offered.map((entry) => entry.mcpURL)).toEqual([urlOf('web'), stdioUrlOf('one')])
    })
})
