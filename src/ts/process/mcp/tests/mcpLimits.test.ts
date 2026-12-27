/**
 * The device-local limits of MCP servers: starting values, ranges, what an unreadable file does, and the longer first start.
 * The byte store is the in-memory test store.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { nodeCreatableViolation, tauriCreatableViolation } from 'src/ts/storage/store/keyRules'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))

import {
    MCP_LIMIT_DEFAULTS, MCP_LIMITS_KEY, mcpResultBytes, noteProgramStarted, programStartMs, readMcpLimits, resetMcpLimitsForTests, setMcpLimit,
} from '../mcpLimits'

const bytes = (value: unknown) => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value))

beforeEach(() => {
    resetMcpLimitsForTests()
    h.store = createMemoryByteStore()
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('the stored limits', () => {
    test('the key is creatable on every store, and nothing stored gives the starting values', async () => {
        expect(tauriCreatableViolation(MCP_LIMITS_KEY)).toBeNull()
        expect(nodeCreatableViolation(MCP_LIMITS_KEY)).toBeNull()
        expect(await readMcpLimits()).toEqual({ toolsPerServer: 64, toolsPerReply: 128, resultKiB: 64, startSeconds: 20 })
        expect(await mcpResultBytes()).toBe(64 * 1024)
    })

    test('the approved highest values are taken, one more is refused and changes nothing', async () => {
        for (const [key, max] of [['toolsPerServer', 1000], ['toolsPerReply', 1000], ['resultKiB', 1024], ['startSeconds', 600]] as const) {
            expect(await setMcpLimit(key, max)).toEqual({ ok: true, persisted: true })
            for (const bad of [max + 1, 0, 1.5, Number.NaN]) {
                expect(await setMcpLimit(key, bad)).toEqual({ ok: false })
            }
        }
        expect(await readMcpLimits()).toEqual({ toolsPerServer: 1000, toolsPerReply: 1000, resultKiB: 1024, startSeconds: 600 })
    })

    test('two changes made back to back both survive', async () => {
        await Promise.all([setMcpLimit('toolsPerServer', 200), setMcpLimit('resultKiB', 256)])
        expect(await readMcpLimits()).toEqual({ ...MCP_LIMIT_DEFAULTS, toolsPerServer: 200, resultKiB: 256 })
    })

    test('a value outside its range reads as its starting value', async () => {
        await h.store!.write(MCP_LIMITS_KEY, bytes({ v: 1, toolsPerServer: 1e9, toolsPerReply: 300, resultKiB: '9', startSeconds: 1 }), 'unconditional')
        expect(await readMcpLimits()).toEqual({ ...MCP_LIMIT_DEFAULTS, toolsPerReply: 300 })
    })

    test.each([['not json'], [{ v: 2, toolsPerServer: 5 }]])('a file this build cannot read is never overwritten: %s', async (content) => {
        await h.store!.write(MCP_LIMITS_KEY, bytes(content), 'unconditional')
        expect(await setMcpLimit('toolsPerServer', 200)).toEqual({ ok: true, persisted: false })
        expect((await readMcpLimits()).toolsPerServer).toBe(200)
        expect((await h.store!.read(MCP_LIMITS_KEY)).bytes).toEqual(bytes(content))
    })
})

describe('the first start of a program', () => {
    test('it gets two minutes until it has started once, then the setting; a longer setting always wins', () => {
        const limits = { ...MCP_LIMIT_DEFAULTS }
        expect(programStartMs('a', limits)).toBe(120_000)
        noteProgramStarted('a')
        expect(programStartMs('a', limits)).toBe(20_000)
        expect(programStartMs('b', limits)).toBe(120_000)
        expect(programStartMs('b', { ...limits, startSeconds: 300 })).toBe(300_000)
    })
})
