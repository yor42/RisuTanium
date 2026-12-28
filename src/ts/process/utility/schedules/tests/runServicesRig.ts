/**
 * Shared by the tests of a scheduled run's picked servers: a scripted `fetch` standing in for the server route, one origin per
 * server, and records written by the real library writers. The test file that imports it owns every mock.
 */
import { DBState } from '../../../../stores.svelte'
import type { libraryNativeFetch } from '../../../../network/untrustedFetch'
import { addServerRecord, type NewServerInput } from '../../../mcp/library/mcpServerModel.svelte'
import { defHash } from '../../../mcp/library/mcpServerHash'
import type { McpServerRecord } from '../../../mcp/library/mcpServerRecord'
import type { ScheduleArmAuth } from '../scheduleState'
import { createSdkStdin, stdoutEvents, type SdkMessage } from '../../../mcp/tests/stdioFraming'

/** One program the fake shell started. */
export type FakeProgram = {
    command: string
    args: string[]
    options: { env?: Record<string, string>, processGroup?: boolean } | undefined
    /** Every payload written, as written. */
    raw: string[]
    /** The messages the program read, in order. */
    received: SdkMessage[]
    killed: number
    message: (message: SdkMessage) => void
    reply: (to: SdkMessage, result: unknown) => void
    /** The program ends by itself. */
    exit: () => void
}

export type ProgramScript = {
    tools?: unknown[]
    capabilities?: Record<string, unknown>
    /** Answers a message itself; true when it did. */
    on?: (program: FakeProgram, message: SdkMessage) => boolean
    spawn?: () => void | Promise<void>
    /** Runs before the program reads a write; a throw is a failed write. */
    write?: (program: FakeProgram, data: string) => void | Promise<void>
}

/** The programs of the fake shell, keyed by their first argument. The test file mocks `@tauri-apps/plugin-shell` with `fakeShell`. */
export const shell = { created: [] as FakeProgram[], scripts: new Map<string, ProgramScript>() }

export function resetShell(): void {
    shell.created.length = 0
    shell.scripts.clear()
}

export const fakeShell = {
    Command: {
        create: (command: string, args: string[], options?: { env?: Record<string, string>, processGroup?: boolean }) => {
            const script = shell.scripts.get(args[0]) ?? {}
            let onLine: ((line: string) => void) | null = null
            let onClose: (() => void) | null = null
            const program: FakeProgram = {
                command, args, options, raw: [], received: [], killed: 0,
                message: (message) => { for (const event of stdoutEvents(message, '\n')) { onLine?.(event) } },
                reply: (to, result) => program.message({ jsonrpc: '2.0', id: to.id, result }),
                exit: () => onClose?.(),
            }
            shell.created.push(program)
            const later = (run: () => void) => { setTimeout(run, 0) }
            const stdin = createSdkStdin((message) => {
                program.received.push(message)
                if (script.on?.(program, message)) {
                    return
                }
                if (message.method === 'ping') {
                    program.reply(message, {})
                } else if (message.method === 'initialize') {
                    later(() => program.reply(message, { protocolVersion: '2025-03-26', capabilities: script.capabilities ?? { tools: {} }, serverInfo: { name: 's', version: '1' } }))
                } else if (message.method === 'tools/list') {
                    later(() => program.reply(message, { tools: script.tools ?? [tool('a_tool')] }))
                } else if (message.method === 'tools/call') {
                    later(() => program.reply(message, textResult('ok')))
                }
            }, () => {})
            return {
                stdout: { on: (_event: string, callback: (line: string) => void) => { onLine = callback } },
                on: (_event: string, callback: () => void) => { onClose = callback },
                spawn: async () => {
                    await script.spawn?.()
                    return {
                        write: async (data: string) => {
                            await script.write?.(program, data)
                            program.raw.push(data)
                            stdin.write(data)
                        },
                        kill: async () => {
                            program.killed += 1
                            // The plugin's close event arrives after the kill.
                            later(() => onClose?.())
                        },
                    }
                },
            }
        },
    },
}

export type Call = {
    url: string
    origin: string
    method: string
    headers: Record<string, string>
    body: string | undefined
    rpc: string | undefined
    id: string | number | undefined
    params: unknown
    signal: AbortSignal | undefined
}
export type Handler = (call: Call) => Response | Promise<Response>

export const wire = {
    calls: [] as Call[],
    handlers: new Map<string, Handler>(),
    keys: new Map<string, string>(),
    keyReads: [] as string[],
}

export function resetWire(): void {
    wire.calls.length = 0
    wire.handlers.clear()
    wire.keys.clear()
    wire.keyReads.length = 0
}

export const fetchSeam = (async (url: string, arg: Parameters<typeof libraryNativeFetch>[1]) => {
    const message = arg.body ? JSON.parse(arg.body) as { method?: string, id?: string | number, params?: unknown } : {}
    const call: Call = {
        url, origin: new URL(url).origin, method: arg.method, headers: arg.headers, body: arg.body,
        rpc: message.method, id: message.id, params: message.params, signal: arg.signal,
    }
    wire.calls.push(call)
    const handler = wire.handlers.get(call.origin)
    if (handler === undefined) {
        throw new TypeError('no server')
    }
    return await handler(call)
}) as typeof libraryNativeFetch

export const connectionKey = async (carrier: { id: string }): Promise<string> => {
    wire.keyReads.push(carrier.id)
    return wire.keys.get(carrier.id) ?? ''
}

export const json = (value: unknown, status = 200, headers: Record<string, string> = {}): Response => (
    new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } })
)
export const resultOf = (call: Call, result: unknown, headers?: Record<string, string>): Response => json({ jsonrpc: '2.0', id: call.id, result }, 200, headers)
export const textResult = (text: string): unknown => ({ content: [{ type: 'text', text }] })
export const tool = (name: string): unknown => ({ name, description: `does ${name}`, inputSchema: { type: 'object' } })

export type ScriptedServer = {
    tools?: unknown[]
    /** The session id the server answers `initialize` with. */
    session?: string
    init?: Handler
    list?: Handler
    call?: Handler
}

/** A streamable server: each step answers JSON unless the script replaces it. */
export function streamable(script: ScriptedServer = {}): Handler {
    return (call) => {
        if (call.id === undefined) {
            return new Response('', { status: 202 })
        }
        if (call.rpc === 'initialize') {
            return script.init?.(call) ?? resultOf(call, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } }, script.session === undefined ? undefined : { 'Mcp-Session-Id': script.session })
        }
        if (call.rpc === 'tools/list') {
            return script.list?.(call) ?? resultOf(call, { tools: script.tools ?? [tool('a_tool')] })
        }
        return script.call?.(call) ?? resultOf(call, textResult('ok'))
    }
}

export const originOf = (name: string): string => `https://${name}.example.invalid`

export function recordOf(id: string): McpServerRecord {
    const found = (DBState.db.utilityMcpServers as unknown as McpServerRecord[]).find((record) => record.id === id)
    if (found === undefined) {
        throw new Error(`no record ${id}`)
    }
    return found
}

export function addHttp(id: string, name: string, input: Partial<NewServerInput> & { url?: string } = {}): McpServerRecord {
    const result = addServerRecord({ kind: 'http', name, url: `${originOf(id)}/mcp`, ...input } as NewServerInput, { newId: () => id, newRev: () => 'a'.repeat(32), now: () => 1 })
    if (result.ok === false) {
        throw new Error(`fixture refused: ${result.reason}`)
    }
    return recordOf(id)
}

/** A local program server, written by the library's own writer. The first argument is the id, which keys the fake shell's script. */
export function addStdio(id: string, name: string, input: Partial<NewServerInput> = {}): McpServerRecord {
    const result = addServerRecord({ kind: 'stdio', name, command: 'npx', args: [id], ...input } as NewServerInput, { newId: () => id, newRev: () => 'a'.repeat(32), now: () => 1 })
    if (result.ok === false) {
        throw new Error(`fixture refused: ${result.reason}`)
    }
    return recordOf(id)
}

export const stdioUrlOf = (id: string): string => `wsmcp:stdio/${id}/${defHash(recordOf(id))}`

export const pickOf = (id: string): { id: string, hash: string } => ({ id, hash: defHash(recordOf(id)) })

export const armOf = (...ids: string[]): ScheduleArmAuth => ({ tools: true, files: false, services: ids.map(pickOf) })

export const urlOf = (id: string): string => `wsmcp:http/${id}/${defHash(recordOf(id))}`

export const callsTo = (id: string): Call[] => wire.calls.filter((call) => call.origin === originOf(id))
export const sentMethods = (id: string): Array<string | undefined> => callsTo(id).map((call) => call.rpc)
export const bytesTo = (id: string): number => callsTo(id).reduce((sum, call) => sum + new TextEncoder().encode(call.body ?? '').length, 0)

export type SseServer = {
    handler: Handler
    push: (event: string, data: unknown) => void
}

/** A legacy SSE server: the stream names the message address, and answers to posted requests arrive on it. */
export function sseServer(options: { onPost?: (call: Call, send: (result: unknown) => void, push: (event: string, data: unknown) => void) => Response | Promise<Response> | null } = {}): SseServer {
    let stream: ReadableStreamDefaultController<Uint8Array> | null = null
    const encoder = new TextEncoder()
    const push = (event: string, data: unknown): void => {
        stream?.enqueue(encoder.encode(`event: ${event}\ndata: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`))
    }
    const handler: Handler = async (call) => {
        if (call.method === 'GET') {
            return new Response(new ReadableStream<Uint8Array>({
                start(controller) {
                    stream = controller
                    push('endpoint', '/messages?session=1')
                },
            }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
        }
        if (call.url.endsWith('/mcp')) {
            return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } })
        }
        const send = (result: unknown): void => push('message', { jsonrpc: '2.0', id: call.id, result })
        const scripted = options.onPost?.(call, send, push)
        if (scripted !== null && scripted !== undefined) {
            return await scripted
        }
        if (call.rpc === 'initialize') {
            send({ protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } })
        } else if (call.rpc === 'tools/list') {
            send({ tools: [tool('a_tool')] })
        } else if (call.rpc === 'tools/call') {
            send(textResult('ok'))
        }
        return new Response('Accepted', { status: 202 })
    }
    return { handler, push }
}

export type Gate = { wait: Promise<void>, open: () => void }

export function gate(): Gate {
    let open: () => void = () => { }
    const wait = new Promise<void>((resolve) => { open = resolve })
    return { wait, open }
}
