/**
 * How many start pings `spawnStdioClient` writes, and how long it waits, with a clock that runs: `sleep` waits on
 * `setTimeout` under fake timers. A pipe to a program holds 4,096 bytes on Windows, and a write that does not fit blocks
 * the app, so what a program that never reads is sent must stay under it.
 *
 * Real: `spawnStdioClient`, `MCPClient`. MOCKED: the shell plugin and the native grant. The fake pipe has no end of its
 * own, so the bound is asserted on the bytes written; nothing here says anything about a native process.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { SdkMessage } from './stdioFraming'

const sh = vi.hoisted(() => ({
    /** Every payload written to the program. */
    raw: [] as string[],
    killed: 0,
    /** The program reads nothing before this much time; then it reads what waits and answers it. */
    readsAt: null as number | null,
}))

vi.mock('../../../globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn() }))
vi.mock('../../../alert', () => ({ alertInput: vi.fn(), alertError: vi.fn(), alertConfirm: vi.fn(async () => true) }))
vi.mock('../../../util', () => ({ sleep: async (ms: number) => { await new Promise<void>((resolve) => { setTimeout(resolve, ms) }) } }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => {}) }))
vi.mock('@tauri-apps/plugin-shell', async () => {
    const { createSdkStdin, stdoutEvents } = await import('./stdioFraming')
    return {
        Command: {
            create: () => {
                let onLine: ((line: string) => void) | null = null
                const reply = (message: SdkMessage, result: unknown) => {
                    for (const event of stdoutEvents({ jsonrpc: '2.0', id: message.id, result }, '\n')) {
                        onLine?.(event)
                    }
                }
                const stdin = createSdkStdin((message) => {
                    if (message.method === 'ping') {
                        reply(message, {})
                    } else if (message.method === 'initialize') {
                        setTimeout(() => reply(message, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } }), 0)
                    }
                }, () => {})
                let waiting = ''
                return {
                    stdout: { on: (_event: string, callback: (line: string) => void) => { onLine = callback } },
                    on: () => {},
                    spawn: async () => {
                        const started = Date.now()
                        if (sh.readsAt !== null) {
                            setTimeout(() => stdin.write(waiting), sh.readsAt)
                        }
                        return {
                            write: async (data: string) => {
                                sh.raw.push(data)
                                if (sh.readsAt === null) {
                                    return
                                }
                                if (Date.now() - started < sh.readsAt) {
                                    waiting += data
                                } else {
                                    stdin.write(data)
                                }
                            },
                            kill: async () => { sh.killed += 1 },
                        }
                    },
                }
            },
        },
    }
})

import { spawnStdioClient, type WorkspaceSpawnOptions } from '../stdioSpawn'

const bytes = () => sh.raw.reduce((sum, write) => sum + new TextEncoder().encode(write).length, 0)

function options(signal: AbortSignal): WorkspaceSpawnOptions {
    return { client: { oauth: 'off' }, signal, beforeCreate: () => true, onClose: () => {} }
}

beforeAll(async () => {
    // Loaded once before any fake timer starts.
    await import('@tauri-apps/plugin-shell')
}, 120_000)

beforeEach(() => {
    sh.raw.length = 0
    sh.killed = 0
    sh.readsAt = null
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.useFakeTimers()
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('T25a a program that never reads is written under its pipe, and waited for the whole time', () => {
    test.each([
        [120_000, false], [600_000, false], [120_000, true], [600_000, true],
    ] as const)('%i ms, workspace options %s', async (startMs, workspace) => {
        const life = new AbortController()
        let failed: unknown = null
        const pending = spawnStdioClient('stdio:x', 'cmd', [], {}, workspace ? options(life.signal) : undefined, startMs)
            .catch((error: unknown) => { failed = error })

        await vi.advanceTimersByTimeAsync(startMs - 1000)
        expect(failed).toBeNull()
        expect(bytes()).toBeLessThan(4096)
        await vi.advanceTimersByTimeAsync(2000)
        await pending

        expect(String(failed)).toContain('MCP did not respond')
        expect(bytes()).toBeLessThan(4096)
        expect(sh.killed).toBe(workspace ? 1 : 0)
    })
})

describe('T26 a program that reads late still starts (compatibility guard)', () => {
    test.each([false, true])('it takes its input at second 90 of 120, workspace options %s', async (workspace) => {
        sh.readsAt = 90_000
        const life = new AbortController()
        let started = false
        const pending = spawnStdioClient('stdio:x', 'cmd', [], {}, workspace ? options(life.signal) : undefined, 120_000)
            .then((client) => { started = true; return client })

        await vi.advanceTimersByTimeAsync(89_000)
        expect(started).toBe(false)
        await vi.advanceTimersByTimeAsync(5000)

        const client = await pending
        expect(started).toBe(true)
        expect(sh.killed).toBe(0)
        client.destroy()
    })
})
