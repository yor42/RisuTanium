// @vitest-environment jsdom

/**
 * The shared vectors between the preparer and the native due store. The entries are the preparer's own output (the real producer),
 * so the Kotlin side reads exactly what the page writes. The files are rewritten only when SCHED_WRITE_VECTORS=1; otherwise the
 * committed files must equal what the producer makes now, so a change to the entry shape fails here until the vectors are
 * regenerated and the Kotlin test (SchedDueVectorsTest) has read them.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

const hoisted = vi.hoisted(() => ({ interceptors: [] as unknown[] }))

vi.mock('src/ts/android/keyVault', async () => {
    const harness = await import('./schedulePrepareHarness')
    return { wrapKey: harness.vaultFake.wrapKey, unwrapKey: harness.vaultFake.unwrapKey, watchdogFired: harness.vaultFake.watchdogFired }
})
vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 }, bodyIntercepterStore: hoisted.interceptors }))
vi.mock('../../../mcp/library/mcpServerRecord', () => ({ readServerList: () => ({ ok: true, entries: [] }) }))
vi.mock('../../../mcp/library/mcpServerModel.svelte', () => ({ workspacesReferencing: () => [] }))
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => rig.stopped,
    isSaveLoopParked: () => rig.parked,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { prepareDueEntry } from '../schedulePrepare'
import { RESERVED_HEADER_NAMES, headersAreSendable } from '../scheduleTripwire'
import { SCHEDULE_GRACE_MS as SCHED_GRACE_MS } from '../scheduleGrace'
import { ITEM_ID } from './scheduledRunHarness'
import { prepSetup, type FormatName, type Prep } from './schedulePrepareHarness'

const RESOURCES = join(__dirname, '../../../../../../src-tauri/gen/android/app/src/test/resources/sched')
const DUE_FILE = join(RESOURCES, 'due-entry-vectors.json')
const HEADER_FILE = join(RESOURCES, 'header-control-vectors.json')
const WRITE = process.env.SCHED_WRITE_VECTORS === '1'

type EntryObject = Record<string, unknown>
type Slot = { key: string, at: number }

let p: Prep | undefined

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    hoisted.interceptors.length = 0
})

afterEach(() => {
    p?.h.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

function isRecord(value: unknown): value is EntryObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function slotsOf(entry: EntryObject): Slot[] {
    const slots = entry.slots
    if (!Array.isArray(slots)) {
        throw new Error('entry has no slots')
    }
    return slots.map((slot) => {
        if (!isRecord(slot) || typeof slot.key !== 'string' || typeof slot.at !== 'number') {
            throw new Error('malformed slot')
        }
        return { key: slot.key, at: slot.at }
    })
}

function member(entry: EntryObject, name: string): EntryObject {
    const value = entry[name]
    if (!isRecord(value)) {
        throw new Error(`entry has no ${name}`)
    }
    return value
}

/** The entry the preparer makes for one format, through the real producer. */
async function produce(format: FormatName): Promise<EntryObject> {
    p?.h.runner.stop()
    abortAllUtilityRuns()
    p = await prepSetup({ format })
    const result = await prepareDueEntry(p.item, p.ctx)
    if (result.ok === false) {
        throw new Error(`refused: ${result.reason}`)
    }
    return JSON.parse(JSON.stringify(result.entry)) as EntryObject
}

function clone(entry: EntryObject): EntryObject {
    return JSON.parse(JSON.stringify(entry)) as EntryObject
}

type Variant = { name: string, entry: EntryObject }

function inertVariants(entry: EntryObject): Variant[] {
    const make = (name: string, edit: (copy: EntryObject) => void): Variant => {
        const copy = clone(entry)
        edit(copy)
        return { name, entry: copy }
    }
    return [
        make('slots-empty', (copy) => { copy.slots = [] }),
        make('slots-not-increasing', (copy) => { const [first] = slotsOf(copy); copy.slots = [first, first] }),
        make('rev-empty', (copy) => { copy.rev = '' }),
        make('envelope-not-base64', (copy) => { member(copy, 'credential').envelope = '***' }),
        make('envelope-too-short', (copy) => { member(copy, 'credential').envelope = 'AAAA' }),
        make('placement-kind-unknown', (copy) => { member(member(copy, 'credential'), 'placement').kind = 'cookie' }),
        make('prepAt-fractional', (copy) => { copy.prepAt = 1.5 }),
        make('arm-hv-2', (copy) => { member(copy, 'arm').hv = 2 }),
        make('notice-missing', (copy) => { delete copy.notice }),
        make('request-headers-missing', (copy) => { delete member(copy, 'request').headers }),
    ]
}

async function dueVectors(): Promise<unknown> {
    const formats: FormatName[] = ['openai', 'responses', 'anthropic', 'gemini']
    const entries: unknown[] = []
    for (const format of formats) {
        const entry = await produce(format)
        const slot = slotsOf(entry)[0]
        const arm = member(entry, 'arm')
        entries.push({ name: format, id: ITEM_ID, entry, rev: entry.rev, armHash: arm.hash, slot })
    }
    const base = await produce('openai')
    const slot = slotsOf(base)[0]
    const beforeArm = clone(base)
    member(beforeArm, 'arm').at = slot.at + 1
    return {
        v: 1,
        graceMs: SCHED_GRACE_MS,
        entries,
        beforeArm: { id: ITEM_ID, entry: beforeArm, rev: beforeArm.rev, armHash: member(beforeArm, 'arm').hash, slot },
        inert: inertVariants(base).map((variant) => ({ name: variant.name, entry: variant.entry })),
    }
}

function headerVectors(): unknown {
    const cases: Array<{ name: string, headers: Record<string, string>, sendable: boolean }> = [
        { name: 'plain', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer RISU_SCHED_KEY_PLACEHOLDER_V1' }, sendable: true },
        { name: 'empty', headers: {}, sendable: true },
        { name: 'value-with-tab', headers: { 'X-Note': 'a\tb' }, sendable: false },
        { name: 'value-with-cr', headers: { 'X-Note': 'a\rb' }, sendable: false },
        { name: 'value-with-lf', headers: { 'X-Note': 'a\nb' }, sendable: false },
        { name: 'value-with-nul', headers: { 'X-Note': 'a\u0000b' }, sendable: false },
        { name: 'value-with-del', headers: { 'X-Note': 'a\u007fb' }, sendable: false },
        { name: 'value-non-ascii-text', headers: { 'X-Note': 'café' }, sendable: true },
        { name: 'name-with-space', headers: { 'X Note': 'a' }, sendable: false },
        { name: 'name-with-colon', headers: { 'X:Note': 'a' }, sendable: false },
        { name: 'name-empty', headers: { '': 'a' }, sendable: false },
        { name: 'name-non-ascii', headers: { 'Xé': 'a' }, sendable: false },
        { name: 'name-with-nul', headers: { 'X\u0000': 'a' }, sendable: false },
        ...RESERVED_HEADER_NAMES.map((name) => ({ name: `reserved-${name}`, headers: { [name]: 'x' }, sendable: false })),
        { name: 'reserved-mixed-case', headers: { 'Content-LENGTH': '3' }, sendable: false },
    ]
    return { v: 1, reserved: [...RESERVED_HEADER_NAMES], cases }
}

function text(value: unknown): string {
    return JSON.stringify(value, null, 2) + '\n'
}

describe('due-entry vectors', () => {
    test('the committed vector files equal what the producer makes now', async () => {
        const due = text(await dueVectors())
        const header = text(headerVectors())
        if (WRITE) {
            writeFileSync(DUE_FILE, due)
            writeFileSync(HEADER_FILE, header)
        }
        expect(readFileSync(DUE_FILE, 'utf8').replace(/\r\n/g, '\n')).toBe(due)
        expect(readFileSync(HEADER_FILE, 'utf8').replace(/\r\n/g, '\n')).toBe(header)
    })

    test('every produced entry reads as a valid v1 run entry with sorted, distinct slots and a vault envelope', async () => {
        const file = JSON.parse(readFileSync(DUE_FILE, 'utf8')) as { entries: Array<{ entry: EntryObject }> }
        expect(file.entries.length).toBe(4)
        for (const { entry } of file.entries) {
            expect(entry.v).toBe(1)
            expect(entry.kind).toBe('run')
            expect(entry.exec).toBe('e1')
            const slots = slotsOf(entry)
            expect(slots.length).toBeGreaterThan(0)
            expect(slots.map((slot) => slot.at)).toEqual([...slots.map((slot) => slot.at)].sort((a, b) => a - b))
            expect(new Set(slots.map((slot) => slot.key)).size).toBe(slots.length)
            const credential = member(entry, 'credential')
            expect(typeof credential.envelope).toBe('string')
            expect(Buffer.from(String(credential.envelope), 'base64').length).toBeGreaterThanOrEqual(37)
        }
    })

    test('the grace the vectors carry is the grace the page uses', () => {
        const file = JSON.parse(readFileSync(DUE_FILE, 'utf8')) as { graceMs: number }
        expect(file.graceMs).toBe(SCHED_GRACE_MS)
    })
})

describe('header-control vectors', () => {
    test('headersAreSendable agrees with every case', () => {
        const file = JSON.parse(readFileSync(HEADER_FILE, 'utf8')) as { cases: Array<{ name: string, headers: Record<string, string>, sendable: boolean }> }
        for (const row of file.cases) {
            expect(headersAreSendable(row.headers), row.name).toBe(row.sendable)
        }
    })
})
