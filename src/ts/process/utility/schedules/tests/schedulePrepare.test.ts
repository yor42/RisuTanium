// @vitest-environment jsdom

/**
 * The due-entry preparer, the success side: the entry each supported format yields, the content token, the slot window, the
 * allowance and the arm copy. REAL: the preparer, the claim port over the state chain, the conversation engine, the vault store
 * (over a fake Keystore). MOCKED: the byte store (memory), the model request (scripted like the real preview), `DBState`, the
 * save loop. The refusal rows are in schedulePrepareRefusals.test.ts.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

const hoisted = vi.hoisted(() => ({ interceptors: [] as unknown[], mcp: { enabled: false } }))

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
vi.mock('../../../mcp/library/mcpServerRecord', () => ({
    readServerList: () => ({ ok: true, entries: [{ index: 0, raw: {}, shared: false, read: { ok: true, record: { id: 'srv-1' } } }] }),
}))
vi.mock('../../../mcp/library/mcpServerModel.svelte', () => ({ workspacesReferencing: () => (hoisted.mcp.enabled ? [{ id: 'w1', name: 'W' }] : []) }))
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

import { language } from 'src/lang'
import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { appendUserTurn } from '../../conversations/conversationStore'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { dueSlot } from '../scheduleDue'
import { prepareDueEntry } from '../schedulePrepare'
import { CONVERSATION_ID, ITEM_ID, NOW, SLOT_AT } from './scheduledRunHarness'
import { PLAIN, prepSetup, type PrepOptions, type Prep } from './schedulePrepareHarness'
import { SCHED_KEY_PLACEHOLDER } from '../scheduleTripwire'

let p: Prep
const DAY = 24 * 60 * 60 * 1000

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    hoisted.interceptors.length = 0
    hoisted.mcp.enabled = false
})

afterEach(() => {
    p?.h.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

async function ready(options: PrepOptions = {}): Promise<Prep> {
    p = await prepSetup(options)
    return p
}

const prepare = () => prepareDueEntry(p.item, p.ctx)

type Entry = Record<string, any>
async function entryOf(): Promise<{ entry: Entry, token: string }> {
    const result = await prepare()
    if (result.ok === false) {
        throw new Error(`refused: ${result.reason}`)
    }
    return { entry: result.entry as Entry, token: result.token }
}

describe('A2-T9 the entry of each supported format', () => {
    test('openai chat: bearer placement, the key replaced by the placeholder, the envelope beside it', async () => {
        await ready()
        const { entry, token } = await entryOf()
        expect(entry).toMatchObject({ v: 1, kind: 'run', exec: 'e1', conversationId: CONVERSATION_ID, text: 'good morning', stamp: null, convAllowance: 10 })
        expect(entry.request).toMatchObject({ format: 'openai-chat-stream', method: 'POST', url: 'https://api.example.invalid/v1/chat/completions' })
        expect(entry.request.headers).toEqual({ Authorization: `Bearer ${SCHED_KEY_PLACEHOLDER}`, 'Content-Type': 'application/json' })
        expect(entry.request.readRule).toEqual({ kind: 'openai-chat-stream', deepSeekThinkingOutput: false, extractJson: null, jsonSchema: false, multiGen: false })
        expect(entry.credential).toEqual({ envelope: p.conn.keyWrapped, placement: { kind: 'bearer', name: 'Authorization' } })
        expect(JSON.stringify(entry)).not.toContain(PLAIN)
        expect(entry.rev).toBe(token)
        expect(token).toMatch(/^[0-9a-f]{64}$/)
        expect(entry.prepAt).toBe(NOW)
    })

    test('the body is the request a page run sends: preset instructions, earlier turns, the scheduled text, streaming', async () => {
        await ready()
        const { entry } = await entryOf()
        const body = JSON.parse(entry.request.body) as { messages: Array<{ role: string, content: string }>, stream: boolean }
        expect(body.stream).toBe(true)
        expect(body.messages[0]).toMatchObject({ role: 'system' })
        expect(body.messages[0].content).toContain('Do it.')
        expect(body.messages.slice(1).map((message) => message.content)).toEqual(['earlier question', 'earlier answer', 'good morning'])
    })

    test('S1 the preview is asked for exactly as a run asks: streaming, no tools, plugin models not blocked, previewBody, the reply cap', async () => {
        const seen: unknown[] = []
        await ready()
        p.script.seen = seen
        await prepare()
        const arg = seen[0] as Record<string, unknown>
        expect(arg).toMatchObject({ previewBody: true, forceStreaming: true, useStreaming: true, tools: [], noMultiGen: true, noJsonSchema: true, extractJson: '', usagePurpose: 'utility', maxTokens: 1000 })
        expect(arg.usageSink).toBeUndefined()
        expect(arg.blockPlugins).toBeUndefined()
        expect(rig.request).toHaveBeenCalledTimes(1)
    })

    test('responses: the real request sets stream after its preview, so the entry carries stream true', async () => {
        await ready({ format: 'responses' })
        const { entry } = await entryOf()
        expect(entry.request.readRule).toEqual({ kind: 'openai-responses-stream', extractJson: null, jsonSchema: false })
        expect(JSON.parse(entry.request.body)).toMatchObject({ stream: true })
    })

    test('anthropic: header placement on x-api-key, an empty read rule', async () => {
        await ready({ format: 'anthropic' })
        const { entry } = await entryOf()
        expect(entry.request.readRule).toEqual({ kind: 'anthropic-stream' })
        expect(entry.request.headers['x-api-key']).toBe(SCHED_KEY_PLACEHOLDER)
        expect(entry.credential.placement).toEqual({ kind: 'header', name: 'x-api-key' })
    })

    test('gemini: query placement on key, the rule saves no signatures', async () => {
        await ready({ format: 'gemini' })
        const { entry } = await entryOf()
        expect(entry.request.url).toBe(`https://api.example.invalid/v1beta/models/synthetic:streamGenerateContent?key=${SCHED_KEY_PLACEHOLDER}&alt=sse`)
        expect(entry.credential.placement).toEqual({ kind: 'query', name: 'key' })
        expect(entry.request.readRule).toMatchObject({ kind: 'gemini-stream', saveSignatures: false, extractJson: null })
    })

    test('the provider\'s own web search stays in the stored body as the request had it', async () => {
        await ready({ format: 'anthropic' })
        const tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }]
        p.script.edit = (preview) => { preview.body.tools = tools }
        const { entry } = await entryOf()
        expect((JSON.parse(entry.request.body) as { tools: unknown }).tools).toEqual(tools)
    })
})

describe('A2-T13 the arm copy', () => {
    test('the entry carries the state-file arm unchanged, never the preparation time', async () => {
        await ready()
        const { entry } = await entryOf()
        const arm = (p.h.file().arms as Record<string, { hv: number, hash: string, at: number }>)[ITEM_ID]
        expect(entry.arm).toEqual({ hv: 1, hash: arm.hash, at: NOW - 3 * 3_600_000 })
        expect(entry.arm.at).not.toBe(NOW)
    })

    test('the preset of the entry is the record preset of the copy', async () => {
        await ready()
        const { entry } = await entryOf()
        expect(entry.preset).toEqual({ id: 'p1', name: 'Fixer' })
        expect(entry.notice).toEqual({ title: 'earlier', publicTitle: language.replyNoticePublicTitle })
    })
})

describe('A2-T14 the content token', () => {
    test('the same input twice gives the same token and rev, whatever the preparation time', async () => {
        await ready()
        const first = await entryOf()
        p.ctx = { ...p.ctx, now: NOW + 1000 }
        const second = await entryOf()
        expect(second.token).toBe(first.token)
        expect(second.entry.rev).toBe(first.entry.rev)
        expect(second.entry.prepAt).toBe(NOW + 1000)
    })

    test('a one-field change of the request changes the token', async () => {
        await ready()
        const first = await entryOf()
        p.script.edit = (preview) => { preview.body.temperature = 0.5 }
        const second = await entryOf()
        expect(second.token).not.toBe(first.token)
    })

    test('the token is the SHA-256 of the canonical entry without rev and prepAt', async () => {
        await ready()
        const { entry, token } = await entryOf()
        const { canonicalJson } = await import('src/ts/storage/store2/format/canonicalJson')
        const { sha256Hex } = await import('src/ts/assetHash')
        const { rev: _rev, prepAt: _prepAt, ...content } = entry
        expect(token).toBe(await sha256Hex(new TextEncoder().encode(canonicalJson(content))))
    })
})

describe('A2-T11 the allowance', () => {
    const sched = (n: number, at: number) => appendUserTurn(CONVERSATION_ID, { id: `s${n}`, role: 'user', content: 'x', at, sched: { id: ITEM_ID, slot: `2026-12-19T0${n}:00` } }, null)

    test('three scheduled turns today leave seven', async () => {
        await ready()
        for (let n = 0; n < 3; n++) {
            sched(n, NOW - 3_600_000 - n)
        }
        const { entry } = await entryOf()
        expect(entry.convAllowance).toBe(7)
    })

    test('a runsPerDay of 50 allows the conversation 50', async () => {
        await ready({ seed: { caps: { runsPerDay: 50 } } })
        for (let n = 0; n < 2; n++) {
            sched(n, NOW - 3_600_000 - n)
        }
        const { entry } = await entryOf()
        expect(entry.convAllowance).toBe(48)
    })

    test('a runsPerDay of 3 with one turn used leaves 2', async () => {
        await ready({ seed: { caps: { runsPerDay: 3 } } })
        sched(1, NOW - 3_600_000)
        const { entry } = await entryOf()
        expect(entry.convAllowance).toBe(2)
    })

    test('a runsPerDay of 0 is no limit: the member stays, as builds up to 0.1.6 need it, and today is still listed', async () => {
        await ready({ seed: { caps: { runsPerDay: 0 } } })
        for (let n = 0; n < 60; n++) {
            sched(n, NOW - 3_600_000 - n)
        }
        const { entry } = await entryOf()
        expect(entry).toHaveProperty('convAllowance', null)
        expect(entry.slots[0]).toEqual({ key: '2026-12-19T11:55', at: SLOT_AT })
    })

    test('turns of yesterday do not count', async () => {
        await ready()
        sched(1, NOW - DAY)
        const { entry } = await entryOf()
        expect(entry.convAllowance).toBe(10)
    })

    test('the day is the local day of the zone, not the UTC day', async () => {
        await ready()
        // 2026-12-18 16:00 UTC is 01:00 on the 19th in Tokyo: today there, yesterday in UTC.
        sched(1, Date.UTC(2026, 11, 18, 16, 0))
        expect((await entryOf()).entry.convAllowance).toBe(10)
        p.ctx = { ...p.ctx, zone: 'Asia/Tokyo' }
        expect((await entryOf()).entry.convAllowance).toBe(9)
    })

    test('a spent allowance lists no slot of today: the first slot is on the next local day', async () => {
        await ready()
        for (let n = 0; n < 10; n++) {
            sched(n, NOW - 3_600_000 - n)
        }
        const { entry } = await entryOf()
        expect(entry.convAllowance).toBe(0)
        expect(entry.slots[0]).toEqual({ key: '2026-12-20T11:55', at: Date.UTC(2026, 11, 20, 11, 55) })
    })
})

describe('A2-T12 the slot window', () => {
    test('a slot 5 minutes old is inside its grace and is kept first', async () => {
        await ready()
        const { entry } = await entryOf()
        expect(entry.slots[0]).toEqual({ key: '2026-12-19T11:55', at: SLOT_AT })
        expect(entry.slots.length).toBeGreaterThan(30)
    })

    test('slots ascend strictly and the list reaches 31 days past the end of the local day', async () => {
        await ready()
        const { entry } = await entryOf()
        const ats = (entry.slots as Array<{ at: number }>).map((slot) => slot.at)
        expect(ats.every((at, index) => index === 0 || at > ats[index - 1])).toBe(true)
        expect(ats.at(-1)).toBe(Date.UTC(2026, 11, 20, 11, 55) + 30 * DAY)
    })

    test('a slot older than the grace is not listed', async () => {
        await ready()
        p.ctx = { ...p.ctx, now: NOW + 11 * 60_000 }
        const { entry } = await entryOf()
        expect(entry.slots[0].at).toBe(Date.UTC(2026, 11, 20, 11, 55))
    })

    /** The stored late-start limit, with the arm three weeks back so that it hides no missed slot. */
    async function readyLate(lateMinutes: number, itemExtra?: Record<string, unknown>): Promise<void> {
        await ready({ seed: { caps: { lateMinutes } }, ...(itemExtra === undefined ? {} : { itemExtra }) })
        const file = p.h.file()
        ;(file.arms as Record<string, { at: number }>)[ITEM_ID].at = NOW - 21 * DAY
        p.h.put(file)
    }

    test.each([0, 60 * 24 * 7])('with a late start of %s minutes the entry lists the latest missed slot and no earlier one', async (lateMinutes) => {
        await readyLate(lateMinutes)
        p.ctx = { ...p.ctx, now: NOW + 5 * 3_600_000 }
        const { entry } = await entryOf()
        expect((entry.slots as Array<{ at: number }>).slice(0, 2).map((slot) => slot.at)).toEqual([SLOT_AT, SLOT_AT + DAY])
    })

    test('a one-time slot of weeks ago is listed without a limit, and refused as no-slots past the limit', async () => {
        const once = { trigger: { kind: 'wall', time: { h: 11, m: 55 }, repeat: { kind: 'once', date: '2026-12-01' } } }
        await readyLate(0, once)
        expect((await entryOf()).entry.slots).toEqual([{ key: '2026-12-01T11:55', at: SLOT_AT - 18 * DAY }])
        await readyLate(60 * 24 * 17, once)
        expect(await prepare()).toEqual({ ok: false, reason: 'no-slots' })
    })

    test('a slot the state-file ledger resolved is never listed again (the flip boot)', async () => {
        await ready()
        const file = p.h.file()
        file.ledger = { [ITEM_ID]: { slot: '2026-12-19T11:55', slotAt: SLOT_AT, state: 'done', at: NOW - 60_000, owner: null } }
        p.h.put(file)
        const { entry } = await entryOf()
        expect(entry.slots[0].at).toBe(Date.UTC(2026, 11, 20, 11, 55))
    })

    test('a slot that ran before the zone moved west is listed again only within the starting 15 minutes', async () => {
        await readyLate(0)
        const file = p.h.file()
        file.ledger = { [ITEM_ID]: { slot: '2026-12-19T11:55', slotAt: SLOT_AT - 3_600_000, state: 'done', at: SLOT_AT - 3_500_000, owner: null } }
        p.h.put(file)
        expect((await entryOf()).entry.slots[0].at).toBe(SLOT_AT)
        p.ctx = { ...p.ctx, now: SLOT_AT + 15 * 60_000 + 1 }
        expect((await entryOf()).entry.slots[0].at).toBe(SLOT_AT + DAY)
    })

    test('a slot before the arm is not listed', async () => {
        await ready()
        const file = p.h.file()
        const arm = (file.arms as Record<string, { hv: number, hash: string, at: number }>)[ITEM_ID]
        arm.at = NOW - 60_000
        p.h.put(file)
        const { entry } = await entryOf()
        expect(entry.slots[0].at).toBe(Date.UTC(2026, 11, 20, 11, 55))
        expect(entry.arm.at).toBe(NOW - 60_000)
    })

    test('a slot 3 minutes old of a 11:57 trigger is kept', async () => {
        await ready({ itemExtra: { trigger: { kind: 'wall', time: { h: 11, m: 57 }, repeat: { kind: 'daily' } } } })
        const { entry } = await entryOf()
        expect(entry.slots[0]).toEqual({ key: '2026-12-19T11:57', at: Date.UTC(2026, 11, 19, 11, 57) })
    })

    test('a past once trigger has no slot: the typed refusal no-slots, never slots []', async () => {
        await ready({ itemExtra: { trigger: { kind: 'wall', time: { h: 11, m: 55 }, repeat: { kind: 'once', date: '2026-12-18' } } } })
        const result = await prepare()
        expect(result).toEqual({ ok: false, reason: 'no-slots' })
    })
})

describe('the slot list of the new repeats (T11)', () => {
    type Slots = Array<{ key: string, at: number }>

    async function slotsAt(now: number, zone: string, time: { h: number, m: number }, repeat: Record<string, unknown>): Promise<Slots> {
        await ready({ itemExtra: { trigger: { kind: 'wall', time, repeat } } })
        const arms = p.h.file().arms as Record<string, Record<string, unknown>>
        p.h.put({ ...p.h.file(), arms: { [ITEM_ID]: { ...arms[ITEM_ID], at: now - 5 * 60_000 } } })
        p.h.clock.now = now
        p.ctx = { ...p.ctx, now, zone }
        return (await entryOf()).entry.slots as Slots
    }

    test('T11 hourly on the New York spring day: the key is the one dueSlot names, and keys and times are distinct', async () => {
        const hourly = { kind: 'hours', every: 1 }
        const zone = 'America/New_York'
        const now = Date.UTC(2027, 2, 14, 7, 5)
        const due = dueSlot({ trigger: { kind: 'wall', time: { h: 0, m: 0 }, repeat: { kind: 'hours', every: 1 } }, zone, now, floorAt: now - 5 * 60_000 - 1, last: null })
        expect(due).toMatchObject({ kind: 'due', slot: '2027-03-14T02:00' })
        const slots = await slotsAt(now, zone, { h: 0, m: 0 }, hourly)
        expect(slots[0].key).toBe('2027-03-14T02:00')
        expect(new Set(slots.map((slot) => slot.key)).size).toBe(slots.length)
        expect(slots.every((slot, i) => i === 0 || slots[i - 1].at < slot.at)).toBe(true)
        const earlier = await slotsAt(Date.UTC(2027, 2, 14, 6, 30), zone, { h: 0, m: 0 }, hourly)
        expect(earlier.map((slot) => slot.key)).toContain('2027-03-14T02:00')
    })

    test('T11 monthly lists about three months ahead', async () => {
        const slots = await slotsAt(Date.UTC(2026, 9, 5, 23, 45), 'UTC', { h: 23, m: 30 }, { kind: 'monthly', day: 5 })
        expect(slots.map((slot) => slot.key)).toEqual(['2026-11-05T23:30', '2026-12-05T23:30', '2027-01-05T23:30'])
    })
})

describe('the caps', () => {
    test('the reply cap and the maximum entry size follow the snapshot caps', async () => {
        await ready({ seed: { caps: { replyTokens: 400 } } })
        const { entry } = await entryOf()
        expect(entry.maxTokens).toBe(400)
        expect(entry.promptTokensEstimate).toBe(42)
    })

    test('a preset reply limit above the cap is cut to the cap, in the entry and in the sent body', async () => {
        await ready({ presetExtra: { maxTokens: 2000 }, seed: { caps: { replyTokens: 400 } } })
        const { entry } = await entryOf()
        expect(entry.maxTokens).toBe(400)
        expect(JSON.parse(entry.request.body)).toMatchObject({ max_tokens: 400 })
    })

    test('a preset reply limit below the cap wins', async () => {
        await ready({ presetExtra: { maxTokens: 300 } })
        expect((await entryOf()).entry.maxTokens).toBe(300)
    })

    test('with the reply limit off the preset\'s own length is sent', async () => {
        await ready({ presetExtra: { maxTokens: 20_000 }, seed: { caps: { replyTokens: 0 } } })
        const { entry } = await entryOf()
        expect(entry.maxTokens).toBe(20_000)
        expect(JSON.parse(entry.request.body)).toMatchObject({ max_tokens: 20_000 })
    })

    test('with the reply limit off and no length in the preset, the request names none and the entry carries the app\'s setting as a number', async () => {
        await ready({ seed: { caps: { replyTokens: 0 } } })
        ;(p.db as Record<string, unknown>).maxResponse = 700
        const { entry } = await entryOf()
        expect(entry.maxTokens).toBe(700)
        expect(rig.request.mock.calls.at(-1)?.[0].maxTokens).toBeUndefined()
    })
})

describe('A2-T7 the vault read does not unwrap an envelope that is already readable', () => {
    test('the first run unwraps once, the second and third none', async () => {
        const { vaultState } = await import('./schedulePrepareHarness')
        await ready()
        await prepare()
        expect(vaultState.unwraps).toHaveLength(1)
        await prepare()
        await prepare()
        expect(vaultState.unwraps).toHaveLength(1)
    })
})

describe('A2-T4 pinned and unpinned credential source', () => {
    const OTHER = 'sk-synthetic-pinned-9999'

    async function withPinned(): Promise<Prep> {
        await ready()
        const { encodeEnvelope } = await import('./schedulePrepareHarness')
        const proxy = { id: 'proxy-1', name: 'Proxy', provider: 'reverse_proxy', key: '', keyWrapped: encodeEnvelope(OTHER), url: 'https://proxy.example.invalid' }
        ;(p.db.connections as unknown[]).push(proxy)
        Object.assign((p.db.taskPresets as Array<Record<string, unknown>>)[0], { model: 'reverse_proxy', connectionId: 'proxy-1', proxyFormat: 0, proxyRequestModel: 'synthetic' })
        p.db.customAPIFormat = 0
        // The pin is part of what the arm confirmed: the person confirms the pinned definition.
        const { runArmHashOf } = await import('../runCommands')
        const { makeArm } = await import('../scheduleArmHash')
        const hash = (await runArmHashOf(p.db as never, p.item.raw)).hash
        expect(hash).not.toBeNull()
        p.h.put({ v: 1, runs: { on: true }, arms: { [ITEM_ID]: makeArm(hash as string, NOW - 3 * 3_600_000) } })
        const original = rig.request.getMockImplementation()!
        rig.request.mockImplementation(async (arg: Record<string, unknown>) => {
            arg.connectionPin = { presetId: 'p1', id: 'proxy-1', proxyFormat: 0 }
            arg.aiModel = 'reverse_proxy'
            const result = await original(arg)
            arg.connectionPin = { presetId: 'p1', id: 'proxy-1', proxyFormat: 0 }
            arg.keyField = undefined
            arg.sentKeyField = undefined
            return result
        })
        return p
    }

    test('a pinned request takes the connection the pin names, not the global slot', async () => {
        await withPinned()
        p.script.placedKey = OTHER
        const { entry } = await entryOf()
        const proxy = (p.db.connections as Array<{ id: string, keyWrapped: string }>).find((conn) => conn.id === 'proxy-1')!
        expect(entry.credential.envelope).toBe(proxy.keyWrapped)
        expect(entry.credential.envelope).not.toBe(p.conn.keyWrapped)
    })

    test('the same preview with the global key fails the equality against the pinned connection', async () => {
        await withPinned()
        const result = await prepare()
        expect(result).toEqual({ ok: false, reason: 'key-mismatch' })
    })

    test('an unpinned request takes the connection of the field the attempt sent, the proxy slot included', async () => {
        await ready()
        const { encodeEnvelope } = await import('./schedulePrepareHarness')
        const proxy = { id: 'proxy-1', name: 'Proxy', provider: 'reverse_proxy', key: '', keyWrapped: encodeEnvelope(OTHER) }
        ;(p.db.connections as unknown[]).push(proxy)
        p.db.proxyConnectionId = 'proxy-1'
        p.script.keyField = 'proxyKey'
        p.script.placedKey = OTHER
        const { entry } = await entryOf()
        expect(entry.credential.envelope).toBe(proxy.keyWrapped)
    })
})
