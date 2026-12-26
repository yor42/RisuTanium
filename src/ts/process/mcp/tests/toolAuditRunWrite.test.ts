/**
 * T3b-38 (ii) the approval-log signal behind the imported scheduled reply's "no longer available" line: `auditShowsRunWrite`
 * is true only for a `covered`, `auto-create` or `once` folder-write entry of exactly that run that no
 * `revoked` entry of its tool took back. Entries come from the real
 * `appendAuditAwaited` on loops bound with `bindAuditRunId`; the store is in memory.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { newToolLoop } from '../../request/toolLoop'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))

import { appendAuditAwaited, auditShowsRunWrite, bindAuditRunId, resetToolAuditForTests, type AuditInput } from '../toolAudit'

const RUN = 'sched-0123456789abcdef0123456789abcdef'
const OTHER = 'sched-fedcba9876543210fedcba9876543210'

beforeEach(() => {
    h.store = createMemoryByteStore() as unknown as ByteStore
    resetToolAuditForTests()
})

afterEach(() => {
    resetToolAuditForTests()
})

async function log(runId: string | null, input: Partial<AuditInput>): Promise<void> {
    const loop = newToolLoop(new AbortController().signal)
    if (runId !== null) {
        bindAuditRunId(loop, runId)
    }
    expect(await appendAuditAwaited({ dec: 'covered', src: 'slot', cap: 'folder-write', tool: 'folder_write', ws: 'assistant:x', toolLoop: loop, ...input })).toBe(true)
}

describe('auditShowsRunWrite', () => {
    test('a covered folder write of the run is a let-through write', async () => {
        await log(RUN, {})
        expect(await auditShowsRunWrite(RUN)).toBe(true)
    })

    test('an auto-create folder write of the run counts too', async () => {
        await log(RUN, { dec: 'auto-create', src: 'grant' })
        expect(await auditShowsRunWrite(RUN)).toBe(true)
    })

    test('a refused or denied entry of the run never counts', async () => {
        await log(RUN, { dec: 'refused', src: null, why: 'floor' })
        await log(RUN, { dec: 'deny', src: 'dialog' })
        expect(await auditShowsRunWrite(RUN)).toBe(false)
    })

    test('a covered write of another run, or a covered read of this one, never counts', async () => {
        await log(OTHER, {})
        await log(RUN, { cap: 'folder-read', tool: 'folder_read' })
        expect(await auditShowsRunWrite(RUN)).toBe(false)
    })

    test('an entry with no run id (an attended run) never matches a scheduled run id', async () => {
        await log(null, {})
        expect(await auditShowsRunWrite(RUN)).toBe(false)
    })

    test('a once folder write of the run is a let-through write', async () => {
        await log(RUN, { dec: 'once', src: 'dialog' })
        expect(await auditShowsRunWrite(RUN)).toBe(true)
    })

    test('a revoked folder-write entry takes the write back', async () => {
        await log(RUN, { dec: 'once', src: 'dialog' })
        await log(RUN, { dec: 'revoked', src: 'dialog' })
        expect(await auditShowsRunWrite(RUN)).toBe(false)
    })

    test('a revoked entry takes back one write, so an earlier one still counts', async () => {
        await log(RUN, {})
        await log(RUN, { dec: 'once', src: 'dialog' })
        await log(RUN, { dec: 'revoked', src: 'dialog' })
        expect(await auditShowsRunWrite(RUN)).toBe(true)
    })

    test('a revoked entry of another tool, or of no tool, or of another run takes nothing back', async () => {
        await log(RUN, { dec: 'once', src: 'dialog' })
        await log(RUN, { dec: 'revoked', src: 'dialog', tool: 'folder_edit' })
        await log(RUN, { dec: 'revoked', src: 'run', tool: null })
        await log(OTHER, { dec: 'revoked', src: 'dialog' })
        expect(await auditShowsRunWrite(RUN)).toBe(true)
    })

    test('an empty log shows nothing', async () => {
        expect(await auditShowsRunWrite(RUN)).toBe(false)
    })
})
