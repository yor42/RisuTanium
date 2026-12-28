/**
 * The stdio transport of `spawnStdioClient`. The workspace branch speaks the stdio framing of the MCP specification (one
 * message per write, ended by `\n`; one stdout event per line, trimmed) and answers or ignores what a server sends on
 * its own; the module branch now speaks the same framing (#1455).
 *
 * Real: `spawnStdioClient`, `classifyStdioLine`, `MCPClient`. MOCKED: the shell plugin. Its workspace child is the SDK
 * framed child of `stdioFraming.ts`; its "whole" child takes each write as a whole message, like a program that parses bare text,
 * and the module branch still starts it. Nothing here says anything about a native process.
 *
 * Tests whose title says "passes before and after" pin behaviour that must be preserved.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { SdkMessage, StdioEnding } from './stdioFraming'

type FakeChild = {
    /** Every payload of `child.write`, as written. */
    raw: string[]
    /** Messages the program parsed. */
    received: SdkMessage[]
    /** Writes that were not one message plus `\n` (SDK framed children only). */
    violations: string[]
    killed: number
    /** Delivers stdout events as the shell plugin would. */
    events: (events: string[]) => void
    message: (message: SdkMessage, ending?: StdioEnding) => void
    text: (text: string, ending?: StdioEnding) => void
}

type Behaviour = {
    /** Returns true when it handled the message; the default program answers ping, initialize and tools/list. */
    override: ((child: FakeChild, message: SdkMessage) => boolean) | null
    holdNotification: Promise<void> | null
    /** `sdk`: newline framed program; `whole`: each write is one message. */
    framing: 'sdk' | 'whole'
    env: Record<string, string> | undefined
    /** The options the program was created with. */
    options: unknown
    /** Runs inside `Command.create`. */
    created: (() => void) | null
}

const sh = vi.hoisted(() => ({
    children: [] as unknown[],
    behaviour: { override: null, holdNotification: null, framing: 'sdk', env: undefined } as unknown as Behaviour,
}))

vi.mock('../../../globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn() }))
vi.mock('../../../alert', () => ({ alertInput: vi.fn(), alertError: vi.fn(), alertConfirm: vi.fn(async () => true) }))
vi.mock('../../../util', () => ({ sleep: async () => {} }))
// The native grant of a program that is not built in.
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => {}) }))
vi.mock('@tauri-apps/plugin-shell', async () => {
    const { createSdkStdin, lineEvents, stdoutEvents } = await import('./stdioFraming')
    return {
        Command: {
            create: (_command: string, _args: string[], options?: { env?: Record<string, string> }) => {
                let onLine: ((line: string) => void) | null = null
                sh.behaviour.env = options?.env
                sh.behaviour.options = options
                sh.behaviour.created?.()
                const child: FakeChild = {
                    raw: [],
                    received: [],
                    violations: [],
                    killed: 0,
                    events: (events) => { for (const event of events) { onLine?.(event) } },
                    message: (message, ending = '\n') => child.events(stdoutEvents(message, ending)),
                    text: (text, ending = '\n') => child.events(lineEvents(text, ending)),
                }
                sh.children.push(child)
                const reply = (message: SdkMessage, result: unknown) => child.message({ jsonrpc: '2.0', id: message.id, result })
                // A real program answers after its write returned, not inside it.
                const replyLater = (message: SdkMessage, result: unknown) => { setTimeout(() => reply(message, result), 0) }
                const handle = async (message: SdkMessage) => {
                    child.received.push(message)
                    if (sh.behaviour.override?.(child, message)) {
                        return
                    }
                    if (message.method === 'ping') {
                        reply(message, {})
                    }
                    else if (message.method === 'initialize') {
                        replyLater(message, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } })
                    }
                    else if (message.method === 'tools/list') {
                        replyLater(message, { tools: [{ name: 'real_tool', description: 'does it', inputSchema: { type: 'object' } }] })
                    }
                }
                const stdin = createSdkStdin((message) => { void handle(message) }, (data) => { child.violations.push(data) })
                return {
                    stdout: { on: (_event: string, callback: (line: string) => void) => { onLine = callback } },
                    on: () => {},
                    spawn: async () => ({
                        write: async (data: string) => {
                            child.raw.push(data)
                            if (sh.behaviour.framing === 'sdk') {
                                stdin.write(data)
                            }
                            else {
                                void handle(JSON.parse(data) as SdkMessage)
                            }
                            if ((JSON.parse(data) as SdkMessage).method === 'notifications/initialized' && sh.behaviour.holdNotification) {
                                await sh.behaviour.holdNotification
                            }
                        },
                        kill: async () => { child.killed++ },
                    }),
                }
            },
        },
    }
})

import { classifyStdioLine, spawnStdioClient, type WorkspaceSpawnOptions } from '../stdioSpawn'

const children = () => sh.children as FakeChild[]
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 50))

function workspaceOptions(signal: AbortSignal): WorkspaceSpawnOptions {
    return { client: { oauth: 'off' }, signal, beforeCreate: () => true, onClose: () => {} }
}

const methodsOf = (child: FakeChild) => child.received.map((message) => message.method)

async function settledState(promise: Promise<unknown>): Promise<'pending' | 'settled'> {
    return await Promise.race([promise.then(() => 'settled' as const, () => 'settled' as const), flush().then(() => 'pending' as const)])
}

beforeEach(() => {
    sh.children.length = 0
    sh.behaviour.override = null
    sh.behaviour.holdNotification = null
    sh.behaviour.framing = 'sdk'
    sh.behaviour.env = undefined
    sh.behaviour.options = undefined
    sh.behaviour.created = null
})

afterEach(() => {
    for (const child of children()) {
        expect(child.violations).toEqual([])
    }
    vi.restoreAllMocks()
})

describe('the handshake of a spec-compliant stdio server, which never answers a notification', () => {
    test('T63f the workspace branch starts against a newline framed program: every write is one message and a newline, the real client lists its tool', async () => {
        const life = new AbortController()
        const client = await spawnStdioClient('stdio:w', 'cmd', [], {}, workspaceOptions(life.signal))

        const tools = await client.getToolList()

        expect(tools.map((tool) => tool.name)).toEqual(['real_tool'])
        expect(methodsOf(children()[0])).toEqual(['ping', 'initialize', 'notifications/initialized', 'tools/list'])
        expect(children()[0].raw.every((write) => /^[^\n]+\n$/.test(write))).toBe(true)
        expect(children()[0].violations).toEqual([])
        expect(children()[0].killed).toBe(0)
        client.destroy()
    })

    test('T63w the workspace branch starts, and a later request still waits for the real reply of the child', async () => {
        const life = new AbortController()
        const client = await spawnStdioClient('stdio:w', 'cmd', [], {}, workspaceOptions(life.signal))

        const tools = await client.getToolList()

        expect(tools.map((tool) => tool.name)).toEqual(['real_tool'])
        expect(children()[0].killed).toBe(0)
        client.destroy()
    })

    test('T63h the module branch starts against a newline framed program that never answers the notification (reproducer: hung before the fix)', async () => {
        const client = await spawnStdioClient('stdio:m', 'cmd', [], {})

        const tools = await client.getToolList()

        expect(tools.map((tool) => tool.name)).toEqual(['real_tool'])
        expect(methodsOf(children()[0])).toEqual(['ping', 'initialize', 'notifications/initialized', 'tools/list'])
        client.destroy()
        expect(children()[0].killed).toBe(1)
    })

    test('T63u the module branch writes each message as one JSON text and a newline (reproducer: no newline before the fix)', async () => {
        const client = await spawnStdioClient('stdio:m', 'cmd', [], {})
        await client.getToolList()

        const raw = children()[0].raw
        expect(raw.length).toBeGreaterThanOrEqual(4)
        for (const write of raw) {
            expect(write).toBe(JSON.stringify(JSON.parse(write)) + '\n')
        }
        client.destroy()
    })

    test('T63x a module program that parses each write as a whole message still starts; the trailing newline is harmless to it (compatibility guard)', async () => {
        sh.behaviour.framing = 'whole'
        const client = await spawnStdioClient('stdio:m', 'cmd', [], {})

        const tools = await client.getToolList()

        expect(tools.map((tool) => tool.name)).toEqual(['real_tool'])
        client.destroy()
    })

    test('T63s the module branch does not answer a server request (passes before and after)', async () => {
        sh.behaviour.framing = 'whole'
        sh.behaviour.override = (child, message) => {
            if (message.method === 'ping') {
                child.message({ jsonrpc: '2.0', id: 'srv-1', method: 'ping' })
                child.message({ jsonrpc: '2.0', id: message.id, result: {} })
                return true
            }
            return false
        }
        const pending = spawnStdioClient('stdio:m', 'cmd', [], {})
        await settledState(pending)

        expect(children()[0].received.filter((message) => message.id === 'srv-1')).toEqual([])
    })

    test('T63w-b the workspace branch settles the notification only after its write resolved', async () => {
        let release: () => void = () => {}
        sh.behaviour.holdNotification = new Promise<void>((resolve) => { release = resolve })
        const life = new AbortController()
        const pending = spawnStdioClient('stdio:w', 'cmd', [], {}, workspaceOptions(life.signal))

        expect(await settledState(pending)).toBe('pending')
        release()
        const client = await pending

        expect(methodsOf(children()[0]).at(-1)).toBe('notifications/initialized')
        client.destroy()
    })

    test('T63l a non-compliant child that answers the notification with an id-less message still starts once (passes before and after)', async () => {
        sh.behaviour.override = (child, message) => {
            if (message.method === 'notifications/initialized') {
                child.message({ jsonrpc: '2.0', method: 'notifications/ready' })
                return true
            }
            return false
        }
        const life = new AbortController()
        const client = await spawnStdioClient('stdio:w', 'cmd', [], {}, workspaceOptions(life.signal))

        const tools = await client.getToolList()

        expect(tools.map((tool) => tool.name)).toEqual(['real_tool'])
        expect(children()).toHaveLength(1)
        client.destroy()
    })
})

describe('what a program writes on stdout', () => {
    test('T63c log lines, empty lines, non-messages, a CRLF reply and a split reply do not break the start', async () => {
        sh.behaviour.override = (child, message) => {
            if (message.method === 'initialize') {
                child.text('server banner: listening')
                child.events(['\n'])
                child.text('42')
                child.text('[1]')
                child.text(JSON.stringify({ id: 'x', result: {} }))
                setTimeout(() => child.message({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } } }, '\r\n'), 0)
                return true
            }
            if (message.method === 'tools/list') {
                setTimeout(() => child.message({ jsonrpc: '2.0', id: message.id, result: { tools: [{ name: 'real_tool', description: 'd', inputSchema: { type: 'object' } }] } }, 'split'), 0)
                return true
            }
            return false
        }
        const life = new AbortController()
        const client = await spawnStdioClient('stdio:w', 'cmd', [], {}, workspaceOptions(life.signal))

        const tools = await client.getToolList()

        expect(tools.map((tool) => tool.name)).toEqual(['real_tool'])
        client.destroy()
    })

    test('T63w-n a server notification, an id-less error and a null-id error do not settle the pending notification', async () => {
        let release: () => void = () => {}
        sh.behaviour.holdNotification = new Promise<void>((resolve) => { release = resolve })
        sh.behaviour.override = (child, message) => {
            if (message.method === 'notifications/initialized') {
                child.message({ jsonrpc: '2.0', method: 'notifications/message', params: { level: 'info', data: 'hi' } })
                child.message({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' } })
                child.message({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } })
            }
            return false
        }
        const life = new AbortController()
        const pending = spawnStdioClient('stdio:w', 'cmd', [], {}, workspaceOptions(life.signal))

        expect(await settledState(pending)).toBe('pending')
        release()
        const client = await pending

        expect(methodsOf(children()[0]).at(-1)).toBe('notifications/initialized')
        client.destroy()
    })

    test('T63n server notifications during a pending request do not settle it; the reply does', async () => {
        sh.behaviour.override = (child, message) => {
            if (message.method === 'tools/list') {
                child.message({ jsonrpc: '2.0', method: 'notifications/message', params: { level: 'info', data: 'x' } })
                child.message({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: 1, progress: 1 } })
                setTimeout(() => child.message({ jsonrpc: '2.0', id: message.id, result: { tools: [{ name: 'real_tool', description: 'd', inputSchema: { type: 'object' } }] } }), 0)
                return true
            }
            return false
        }
        const life = new AbortController()
        const client = await spawnStdioClient('stdio:w', 'cmd', [], {}, workspaceOptions(life.signal))

        const tools = await client.getToolList()

        expect(tools.map((tool) => tool.name)).toEqual(['real_tool'])
        client.destroy()
    })

    test('T63p a server ping during a pending request is answered with an empty result and the same id', async () => {
        sh.behaviour.override = (child, message) => {
            if (message.method === 'tools/list') {
                child.message({ jsonrpc: '2.0', id: 7, method: 'ping' })
                return true
            }
            if (message.id === 7 && 'result' in message) {
                child.message({ jsonrpc: '2.0', id: children()[0].received.find((m) => m.method === 'tools/list')?.id, result: { tools: [{ name: 'real_tool', description: 'd', inputSchema: { type: 'object' } }] } })
                return true
            }
            return false
        }
        const life = new AbortController()
        const client = await spawnStdioClient('stdio:w', 'cmd', [], {}, workspaceOptions(life.signal))

        const tools = await client.getToolList()

        expect(tools.map((tool) => tool.name)).toEqual(['real_tool'])
        expect(children()[0].received.filter((message) => message.id === 7)).toEqual([{ jsonrpc: '2.0', id: 7, result: {} }])
        expect(children()[0].raw).toContain('{"jsonrpc":"2.0","id":7,"result":{}}\n')
        client.destroy()
    })

    test('T63r a server request for roots or sampling is answered method-not-found with its own id', async () => {
        const answered: SdkMessage[] = []
        sh.behaviour.override = (child, message) => {
            if (message.method === 'tools/list') {
                child.message({ jsonrpc: '2.0', id: 'r1', method: 'roots/list' })
                child.message({ jsonrpc: '2.0', id: 8, method: 'sampling/createMessage', params: {} })
                return true
            }
            if ((message.id === 'r1' || message.id === 8) && 'error' in message) {
                answered.push(message)
                if (answered.length === 2) {
                    child.message({ jsonrpc: '2.0', id: child.received.find((m) => m.method === 'tools/list')?.id, result: { tools: [{ name: 'real_tool', description: 'd', inputSchema: { type: 'object' } }] } })
                }
                return true
            }
            return false
        }
        const life = new AbortController()
        const client = await spawnStdioClient('stdio:w', 'cmd', [], {}, workspaceOptions(life.signal))

        const tools = await client.getToolList()

        expect(tools.map((tool) => tool.name)).toEqual(['real_tool'])
        expect(answered).toEqual([
            { jsonrpc: '2.0', id: 'r1', error: { code: -32601, message: 'Method not found' } },
            { jsonrpc: '2.0', id: 8, error: { code: -32601, message: 'Method not found' } },
        ])
        client.destroy()
    })

    test('T63i no log line carries a secret of the spawn environment', async () => {
        const canary = 'canary-secret-framing'
        const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')]
        for (const spy of logs) { spy.mockImplementation(() => {}) }
        const life = new AbortController()
        const client = await spawnStdioClient('stdio:w', 'cmd', [], { API_TOKEN: canary }, workspaceOptions(life.signal))
        await client.getToolList()

        expect(sh.behaviour.env?.API_TOKEN).toBe(canary)
        for (const spy of logs) {
            expect(JSON.stringify(spy.mock.calls)).not.toContain(canary)
        }
        client.destroy()
    })
})

describe('T23 a start without the new options is as before (compatibility guard)', () => {
    test('the create options hold the environment only, on both branches', async () => {
        const client = await spawnStdioClient('stdio:m', 'cmd', [], { K: 'v' })
        expect(sh.behaviour.options).toEqual({ env: { K: 'v' } })
        client.destroy()

        const life = new AbortController()
        const workspace = await spawnStdioClient('stdio:w', 'cmd', [], { K: 'v' }, workspaceOptions(life.signal))
        expect(sh.behaviour.options).toEqual({ env: { K: 'v' } })
        workspace.destroy()
    })

    test('a boolean `beforeCreate` is judged with no await before the create', async () => {
        let ran = false
        let ranAtCreate: boolean | null = null
        sh.behaviour.created = () => { ranAtCreate = ran }
        const life = new AbortController()

        const client = await spawnStdioClient('stdio:w', 'cmd', [], {}, {
            ...workspaceOptions(life.signal),
            beforeCreate: () => {
                queueMicrotask(() => { ran = true })
                return true
            },
        })

        expect(ranAtCreate).toBe(false)
        client.destroy()
    })

    test('a promised answer is awaited, and a life that ended meanwhile creates nothing', async () => {
        const life = new AbortController()
        const refused = spawnStdioClient('stdio:w', 'cmd', [], {}, { ...workspaceOptions(life.signal), beforeCreate: async () => false })
        await expect(refused).rejects.toThrow()

        const ended = spawnStdioClient('stdio:w', 'cmd', [], {}, {
            ...workspaceOptions(life.signal),
            beforeCreate: async () => {
                life.abort()
                return true
            },
        })
        await expect(ended).rejects.toThrow()

        expect(children()).toHaveLength(0)
    })

    test('a program that never answers is logged and written one ping a second up to the 30th', async () => {
        const logs = vi.spyOn(console, 'log').mockImplementation(() => {})
        sh.behaviour.override = () => true

        await expect(spawnStdioClient('stdio:m', 'cmd', [], {}, undefined, 60_000)).rejects.toThrow('MCP did not respond')

        expect(logs.mock.calls.filter((call) => call[0] === 'Sending ping to MCP:')).toHaveLength(30)
        expect(children()[0].raw).toHaveLength(30)
    })

    test('`killTree` asks for a process group and `quiet` keeps every message out of the console', async () => {
        const logs = vi.spyOn(console, 'log').mockImplementation(() => {})
        const life = new AbortController()

        const client = await spawnStdioClient('stdio:w', 'cmd', [], {}, { ...workspaceOptions(life.signal), killTree: true, quiet: true })
        await client.getToolList()

        expect(sh.behaviour.options).toEqual({ env: {}, processGroup: true })
        const printed = logs.mock.calls.map((call) => call[0])
        for (const label of ['MCP JSON:', 'Sending ping to MCP:', 'Sending data to MCP:']) {
            expect(printed).not.toContain(label)
        }
        client.destroy()
    })
})

describe('classifyStdioLine', () => {
    const response = { jsonrpc: '2.0', id: 1, result: {} }

    test('T63k each kind of stdout line is sorted as the SDK sorts it', () => {
        expect(classifyStdioLine('')).toEqual({ kind: 'ignored' })
        expect(classifyStdioLine('\r\n')).toEqual({ kind: 'ignored' })
        expect(classifyStdioLine('listening on stdio')).toEqual({ kind: 'ignored' })
        expect(classifyStdioLine('42')).toEqual({ kind: 'ignored' })
        expect(classifyStdioLine('null')).toEqual({ kind: 'ignored' })
        expect(classifyStdioLine(JSON.stringify([response]))).toEqual({ kind: 'ignored' })
        expect(classifyStdioLine(JSON.stringify({ id: 1, result: {} }))).toEqual({ kind: 'ignored' })
        expect(classifyStdioLine(JSON.stringify({ jsonrpc: '1.0', id: 1, result: {} }))).toEqual({ kind: 'ignored' })
        expect(classifyStdioLine(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/message' }))).toEqual({ kind: 'ignored' })
        expect(classifyStdioLine(JSON.stringify({ jsonrpc: '2.0', error: { code: -1, message: 'x' } }))).toEqual({ kind: 'ignored' })
        expect(classifyStdioLine(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -1, message: 'x' } }))).toEqual({ kind: 'ignored' })
        expect(classifyStdioLine(JSON.stringify({ jsonrpc: '2.0', id: 1 }))).toEqual({ kind: 'ignored' })
        expect(classifyStdioLine(JSON.stringify({ jsonrpc: '2.0', id: 'a', method: 'ping' }))).toEqual({ kind: 'request', id: 'a', method: 'ping' })
        expect(classifyStdioLine(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'roots/list' }))).toEqual({ kind: 'request', id: 3, method: 'roots/list' })
        expect(classifyStdioLine(JSON.stringify(response))).toEqual({ kind: 'response', message: response })
        expect(classifyStdioLine(`${JSON.stringify(response)}\r`)).toEqual({ kind: 'response', message: response })
        const failure = { jsonrpc: '2.0', id: 'e', error: { code: -1, message: 'x' } }
        expect(classifyStdioLine(JSON.stringify(failure))).toEqual({ kind: 'response', message: failure })
    })
})
