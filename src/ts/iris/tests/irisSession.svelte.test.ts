// @vitest-environment node
/**
 * The Iris session over the real conversation store and an in-memory localforage that structured-clones every write.
 * The request layer, the alert layer and the model catalogue are stand-ins; the session logic, the store, the tool
 * loop state and the skill index are real.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { alertConfirm } from '../../alert'
import { roundLimitOf } from '../../process/request/toolLoop'

type Deferred = {
    args: Record<string, unknown>
    mode: string
    signal: AbortSignal
    resolve: (value: { type: string, result: string }) => void
}

const h = vi.hoisted(() => ({
    values: new Map<string, unknown>(),
    events: [] as string[],
    failSet: false,
    setDelay: 0,
    getDelay: 0,
    holdKeys: new Set<string>(),
    held: new Map<string, Array<() => void>>(),
    confirm: true,
    errors: [] as string[],
    requests: [] as Deferred[],
    suppressed: [] as AbortSignal[],
    prompts: [] as Array<Record<string, unknown>>,
    db: { characters: [] as unknown[], seperateModels: undefined, subModel: 'm' } as { characters: unknown[], seperateModels: undefined, subModel: string, assistantPersona?: string, irisToolRounds?: unknown, irisCardLimit?: unknown, irisHigherLimits?: unknown },
    sel: { selId: 0 },
    iris: { open: true, view: 'sheet' },
    apply: null as null | ((proposal: unknown, isLive: () => boolean) => Promise<unknown>),
    applied: [] as unknown[],
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: async (key: string) => {
                if (h.getDelay) await new Promise((resolve) => setTimeout(resolve, h.getDelay))
                if (h.holdKeys.has(key)) {
                    await new Promise<void>((resolve) => { h.held.set(key, [...(h.held.get(key) ?? []), resolve]) })
                }
                return h.values.has(key) ? structuredClone(h.values.get(key)) : null
            },
            setItem: async (key: string, value: unknown) => {
                h.events.push(`set:${key}:start`)
                if (h.setDelay) await new Promise((resolve) => setTimeout(resolve, h.setDelay))
                if (h.failSet) throw new Error('disk full')
                h.values.set(key, structuredClone(value))
                h.events.push(`set:${key}:end`)
            },
            keys: async () => [...h.values.keys()],
            clear: async () => { h.events.push('clear'); h.values.clear() },
        }),
    },
}))

vi.mock('../../alert', () => ({
    alertConfirm: vi.fn(async () => { h.events.push('confirm'); return h.confirm }),
    alertError: vi.fn((message: string) => { h.errors.push(message) }),
}))
vi.mock('../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { DBState: { db: h.db }, irisStore: h.iris, selIdState: h.sel, CurrentTriggerIdStore: writable(null) }
})
vi.mock('../../process/chatOrigin', () => ({
    originOf: (entry: { chaId: string }, chat: { id: string }) => ({ chaId: entry.chaId, chatId: chat.id }),
    createRunSubject: (origin: { chaId: string, chatId: string }) => ({ origin }),
}))
vi.mock('../../process/request/request', () => ({
    requestChatDataMain: vi.fn((args: Record<string, unknown>, mode: string, signal: AbortSignal) =>
        new Promise((resolve) => { h.requests.push({ args, mode, signal, resolve }) })),
}))
vi.mock('../../process/request/interceptorSuppression', () => ({
    suppressInterceptorsFor: vi.fn((signal: AbortSignal) => { h.suppressed.push(signal) }),
}))
vi.mock('../../process/moduleEnsure', () => ({ ensureCurrentModulesOrAlert: vi.fn(async () => true) }))
vi.mock('../../process/moduleRefList', () => ({ hasModuleStubs: () => false }))
vi.mock('../../model/modellist', () => ({
    LLMFormat: { Anthropic: 1, OpenAICompatible: 2, VertexAIGemini: 3, GoogleCloud: 4 },
    getModelInfo: () => ({ format: 2 }),
}))
vi.mock('../../process/request/auxModelSlot', () => ({ auxSlotModel: () => '' }))
vi.mock('../../iris', () => ({
    getIrisSystemPrompt: vi.fn(async (context: Record<string, unknown>) => { h.prompts.push(context); return 'SYSTEM' }),
}))
vi.mock('../irisApply', () => ({
    applyIrisProposal: vi.fn((proposal: unknown, isLive: () => boolean) => {
        h.applied.push(proposal)
        return h.apply ? h.apply(proposal, isLive) : Promise.resolve({ kind: 'failed' })
    }),
}))
vi.mock('../../process/mcp/irisclient', () => ({
    IRIS_URL: 'internal:iris',
    irisToolList: async (withCharacter: boolean) => withCharacter
        ? [{ name: 'risu-get-chat-history' }, { name: 'iris-read-skill' }]
        : [{ name: 'iris-read-skill' }],
}))

type Session = typeof import('../irisSession.svelte')
let session: Session

const character = (chaId: string) => ({ type: 'character', chaId, name: `Name ${chaId}`, chatPage: 0, chats: [{ id: `chat-${chaId}` }] })
const stored = (key: string) => h.values.get(key) as Array<{ speaker: string, text: string }> | undefined
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 2)) }

async function open(): Promise<void> {
    session.syncIrisEntry()
    await vi.waitFor(() => expect(session.irisSession.status).toBe('ready'))
}

beforeEach(async () => {
    vi.resetModules()
    h.values.clear()
    h.events.length = 0
    h.failSet = false
    h.setDelay = 0
    h.getDelay = 0
    h.holdKeys.clear()
    h.held.clear()
    h.confirm = true
    h.errors.length = 0
    h.requests.length = 0
    h.suppressed.length = 0
    h.prompts.length = 0
    h.apply = null
    h.applied.length = 0
    delete h.db.assistantPersona
    delete h.db.irisToolRounds
    delete h.db.irisCardLimit
    delete h.db.irisHigherLimits
    h.db.characters = [character('A'), character('B'), { type: 'group', chaId: 'G', name: 'Group' }]
    h.sel.selId = 0
    h.iris.open = true
    session = await import('../irisSession.svelte')
})

describe('a run', () => {
    test('T-S1 one signal serves the request, the loop and the suppression, and the reply is saved to its own bucket', async () => {
        await open()
        const sending = session.sendIris('  hello  ')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        const request = h.requests[0]
        expect(request.mode).toBe('otherAx')
        expect(h.suppressed).toEqual([request.signal])
        expect(request.args).toMatchObject({ noMultiGen: true, useStreaming: false, extractJson: '', noJsonSchema: true, blockPlugins: true })
        expect(request.args).not.toHaveProperty('workspace')
        expect((request.args.subject as { origin: unknown }).origin).toEqual({ chaId: 'A', chatId: 'chat-A' })
        expect((request.args.tools as Array<{ mcpURL: string }>).every((tool) => tool.mcpURL === 'internal:iris')).toBe(true)
        expect(session.irisSession.running).toBe(true)
        expect(session.irisSession.lines.at(-1)).toEqual({ speaker: 'You', text: 'hello' })
        request.resolve({ type: 'success', result: 'Done.' })
        await sending
        expect(session.irisSession.running).toBe(false)
        expect(session.irisSession.lines.at(-1)).toEqual({ speaker: 'Iris', text: 'Done.' })
        await flush()
        expect(stored('dialogue:A')?.map((line) => line.text)).toEqual([expect.any(String), 'hello', 'Done.'])
        expect(stored('dialogue:B')).toBeUndefined()
    })

    test('T-S1b a group offers only the skill tool and binds no subject', async () => {
        h.sel.selId = 2
        await open()
        const sending = session.sendIris('hi')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        const { args } = h.requests[0]
        expect(args).not.toHaveProperty('subject')
        expect((args.tools as Array<{ name: string }>).map((tool) => tool.name)).toEqual(['iris-read-skill'])
        expect(h.prompts[0]).toMatchObject({ group: true, characterName: null })
        h.requests[0].resolve({ type: 'success', result: 'ok' })
        await sending
    })

    test('T-S2 a selection change mid-run aborts it, takes the question out of its own bucket and ignores the late reply', async () => {
        await open()
        const sending = session.sendIris('about A')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        h.sel.selId = 1
        session.syncIrisEntry()
        expect(h.requests[0].signal.aborted).toBe(true)
        await vi.waitFor(() => expect(session.irisSession.key).toBe('dialogue:B'))
        await vi.waitFor(() => expect(session.irisSession.status).toBe('ready'))
        h.requests[0].resolve({ type: 'success', result: 'late' })
        await sending
        await flush()
        expect(session.irisSession.lines.map((line) => line.text)).not.toContain('late')
        expect((stored('dialogue:A') ?? []).some((line) => line.speaker === 'You' || line.text === 'late')).toBe(false)
        expect((stored('dialogue:B') ?? []).some((line) => line.text === 'late')).toBe(false)
    })

    test('T-S3 a capped reply offers a continue that asks again with the capped note, and a stop clears it', async () => {
        await open()
        const first = session.sendIris('long job')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        ;(h.requests[0].args.toolLoop as { capped: boolean }).capped = true
        h.requests[0].resolve({ type: 'fail', result: 'cap' })
        await first
        expect(session.irisSession.capped).toBe(true)
        expect(h.errors).toEqual([])
        expect(session.irisSession.lines.at(-1)).toEqual({ speaker: 'You', text: 'long job' })

        const again = session.continueIris()
        await vi.waitFor(() => expect(h.requests).toHaveLength(2))
        expect(h.prompts[1]).toMatchObject({ afterCap: true })
        expect(session.irisSession.capped).toBe(false)
        h.requests[1].resolve({ type: 'success', result: 'finished' })
        await again
        expect(session.irisSession.lines.at(-1)).toEqual({ speaker: 'Iris', text: 'finished' })

        const second = session.sendIris('another')
        await vi.waitFor(() => expect(h.requests).toHaveLength(3))
        ;(h.requests[2].args.toolLoop as { capped: boolean }).capped = true
        h.requests[2].resolve({ type: 'fail', result: 'cap' })
        await second
        expect(session.irisSession.capped).toBe(true)
        session.stopIris()
        expect(session.irisSession.capped).toBe(false)
        await session.continueIris()
        expect(h.requests).toHaveLength(3)
    })

    test('T-S4 a failed request alerts and takes the question back out', async () => {
        await open()
        const sending = session.sendIris('oops')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        h.requests[0].resolve({ type: 'fail', result: 'boom' })
        await sending
        expect(h.errors).toHaveLength(1)
        expect(h.errors[0]).toContain('boom')
        expect(session.irisSession.lines.some((line) => line.speaker === 'You')).toBe(false)
        expect(session.irisSession.running).toBe(false)
    })

    test('T-S5 a second send while one runs, an empty send and a send before the bucket is ready start nothing', async () => {
        session.syncIrisEntry()
        await session.sendIris('too early')
        expect(h.requests).toHaveLength(0)
        await vi.waitFor(() => expect(session.irisSession.status).toBe('ready'))
        await session.sendIris('   ')
        expect(h.requests).toHaveLength(0)
        const sending = session.sendIris('one')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        await session.sendIris('two')
        expect(h.requests).toHaveLength(1)
        h.requests[0].resolve({ type: 'success', result: 'ok' })
        await sending
    })

    test('T-S6 stop aborts the signal and removes only the run\'s own question', async () => {
        await open()
        const sending = session.sendIris('stop me')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        session.stopIris()
        expect(h.requests[0].signal.aborted).toBe(true)
        expect(session.irisSession.running).toBe(false)
        expect(session.irisSession.lines.some((line) => line.speaker === 'You')).toBe(false)
        h.requests[0].resolve({ type: 'success', result: 'late' })
        await sending
        expect(session.irisSession.lines.some((line) => line.text === 'late')).toBe(false)
    })

    test('an unreadable stored value opens as the intro and is never rewritten', async () => {
        h.values.set('dialogue:A', { broken: true })
        // An unreadable value opens as the intro with a preserved copy; the bucket itself is never rewritten.
        await open()
        expect(h.values.get('unreadable:dialogue:A')).toEqual({ broken: true })
        expect(h.values.get('dialogue:A')).toEqual({ broken: true })
    })
})

describe('reset and delete all', () => {
    test('T-S7 a confirmed reset replaces only the open bucket with a fresh intro', async () => {
        h.values.set('dialogue:A', [{ speaker: 'Iris', text: 'hi' }, { speaker: 'You', text: 'q' }])
        h.values.set('dialogue:B', [{ speaker: 'Iris', text: 'hi' }, { speaker: 'You', text: 'kept' }])
        await open()
        h.confirm = false
        await session.resetIris()
        expect(session.irisSession.lines.some((line) => line.text === 'q')).toBe(true)
        h.confirm = true
        await session.resetIris()
        expect(session.irisSession.lines.map((line) => line.speaker)).toEqual(['Iris'])
        await flush()
        expect(stored('dialogue:A')?.map((line) => line.speaker)).toEqual(['Iris'])
        expect(stored('dialogue:B')?.map((line) => line.text)).toEqual(['hi', 'kept'])
    })

    test('C2 a rejected write alerts once and the next save still runs', async () => {
        await open()
        h.failSet = true
        const first = session.sendIris('one')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        h.requests[0].resolve({ type: 'success', result: 'a' })
        await first
        await flush()
        const second = session.sendIris('two')
        await vi.waitFor(() => expect(h.requests).toHaveLength(2))
        h.requests[1].resolve({ type: 'success', result: 'b' })
        await second
        await flush()
        expect(h.errors).toHaveLength(1)
        h.failSet = false
        const third = session.sendIris('three')
        await vi.waitFor(() => expect(h.requests).toHaveLength(3))
        h.requests[2].resolve({ type: 'success', result: 'c' })
        await third
        await flush()
        expect(stored('dialogue:A')?.map((line) => line.text)).toContain('c')
    })

    test('T-DEL1 delete all asks, stops the run, waits for pending saves, clears, then shows a fresh intro when open', async () => {
        await open()
        h.setDelay = 300
        h.events.length = 0
        const sending = session.sendIris('keep?')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        const deleting = session.deleteAllIrisConversations()
        await deleting
        expect(h.requests[0].signal.aborted).toBe(true)
        const order = h.events
        const clearAt = order.indexOf('clear')
        expect(order.indexOf('confirm')).toBeGreaterThanOrEqual(0)
        expect(order.indexOf('confirm')).toBeLessThan(clearAt)
        expect(order.some((event) => event.startsWith('set:') && event.endsWith(':end'))).toBe(true)
        for (const [at, event] of order.entries()) {
            if (event.startsWith('set:') && event.endsWith(':start')) {
                const endAt = order.indexOf(event.replace(':start', ':end'), at)
                expect(endAt).toBeGreaterThan(at)
                expect(endAt).toBeLessThan(clearAt)
            }
        }
        h.requests[0].resolve({ type: 'success', result: 'late' })
        await sending
        await flush()
        expect(order.slice(clearAt + 1).filter((event) => event.startsWith('set:'))).toEqual([])
        expect(h.values.size).toBe(0)
        await vi.waitFor(() => expect(session.irisSession.status).toBe('ready'))
        expect(session.irisSession.lines.map((line) => line.speaker)).toEqual(['Iris'])
    })

    test('T-DEL1 a declined confirm changes nothing', async () => {
        await open()
        const sending = session.sendIris('x')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        h.confirm = false
        h.events.length = 0
        await session.deleteAllIrisConversations()
        expect(h.events).toEqual(['confirm'])
        expect(h.requests[0].signal.aborted).toBe(false)
        h.requests[0].resolve({ type: 'success', result: 'ok' })
        await sending
    })

    test('T-DEL2 delete all with Iris closed leaves no shown conversation, and a load in flight cannot write after the clear', async () => {
        h.values.set('dialogue:A', [{ speaker: 'Iris', text: 'hi' }, { speaker: 'You', text: 'old' }])
        h.getDelay = 20
        session.syncIrisEntry()
        h.iris.open = false
        h.events.length = 0
        await session.deleteAllIrisConversations()
        await flush()
        expect(h.values.size).toBe(0)
        expect(session.irisSession.key).toBeNull()
        expect(h.events.filter((event) => event.startsWith('set:'))).toEqual([])
    })
})

describe('closing', () => {
    test('close stops the run, hides Iris and the next open reads the store again', async () => {
        await open()
        const sending = session.sendIris('q')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        session.closeIris()
        expect(h.iris.open).toBe(false)
        expect(h.requests[0].signal.aborted).toBe(true)
        h.requests[0].resolve({ type: 'success', result: 'late' })
        await sending
        await flush()
        h.values.set('dialogue:A', [{ speaker: 'Iris', text: 'fresh' }])
        h.iris.open = true
        session.syncIrisEntry()
        await vi.waitFor(() => expect(session.irisSession.lines.map((line) => line.text)).toEqual(['fresh']))
    })

    test('teardown leaves no key, no lines and no run', async () => {
        await open()
        session.teardownIris()
        expect(session.irisSession).toMatchObject({ key: null, lines: [], running: false, capped: false })
    })
})

describe('capped clearing and load order', () => {
    async function capRun(): Promise<void> {
        await open()
        const sending = session.sendIris('long')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        ;(h.requests[0].args.toolLoop as { capped: boolean }).capped = true
        h.requests[0].resolve({ type: 'fail', result: 'cap' })
        await sending
        expect(session.irisSession.capped).toBe(true)
    }

    test('C3 Close clears the capped state and Continue then starts nothing', async () => {
        await capRun()
        session.closeIris()
        expect(session.irisSession.capped).toBe(false)
        await session.continueIris()
        expect(h.requests).toHaveLength(1)
    })

    test('C3 Delete all clears the capped state', async () => {
        await capRun()
        await session.deleteAllIrisConversations()
        expect(session.irisSession.capped).toBe(false)
        await session.continueIris()
        expect(h.requests).toHaveLength(1)
    })

    test('T-H10 a slow load of A cannot replace B once B is shown, and a send on B leaves A untouched', async () => {
        h.values.set('dialogue:A', [{ speaker: 'Iris', text: 'A-old' }, { speaker: 'You', text: 'A-q' }])
        h.values.set('dialogue:B', [{ speaker: 'Iris', text: 'B-old' }])
        h.holdKeys.add('dialogue:A')
        session.syncIrisEntry()
        await flush()
        h.sel.selId = 1
        session.syncIrisEntry()
        await vi.waitFor(() => expect(session.irisSession.status).toBe('ready'))
        expect(session.irisSession.key).toBe('dialogue:B')
        h.holdKeys.delete('dialogue:A')
        for (const release of h.held.get('dialogue:A') ?? []) release()
        h.held.delete('dialogue:A')
        await flush()
        expect(session.irisSession.key).toBe('dialogue:B')
        expect(session.irisSession.lines.map((line) => line.text)).toEqual(['B-old'])
        const sending = session.sendIris('to B')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        h.requests[0].resolve({ type: 'success', result: 'B-reply' })
        await sending
        await flush()
        expect(stored('dialogue:B')?.map((line) => line.text)).toEqual(['B-old', 'to B', 'B-reply'])
        expect(stored('dialogue:A')).toEqual([{ speaker: 'Iris', text: 'A-old' }, { speaker: 'You', text: 'A-q' }])
        expect(h.events.filter((event) => event === 'set:dialogue:A:start')).toEqual([])
    })
})

type Proposal = import('../irisProposal').IrisProposal
type IrisListProposal = import('../irisListKind').IrisListProposal

function proposalOf(id: string, key = 'dialogue:A', chaId = 'A'): Proposal {
    const change = Object.freeze({
        kind: 'field' as const, arg: 'description' as const, path: 'desc' as const, label: 'Description',
        before: Object.freeze({ had: true as const, value: 'old' }), after: 'new',
        beforeSize: Object.freeze({ chars: 3, lines: 1 }), afterSize: Object.freeze({ chars: 3, lines: 1 }),
    })
    return Object.freeze({
        id, key, chaId, characterName: `Name ${chaId}`, changes: Object.freeze([change]),
        addedHosts: Object.freeze([] as string[]), addedMore: 0,
    })
}

/** A run in flight whose tool loop is the one a propose call would reach. */
async function runWith(text = 'suggest'): Promise<{ sending: Promise<void>, deliver: (proposal: Proposal | IrisListProposal) => boolean, finish: () => Promise<void> }> {
    const { irisProposalSinkOf } = await import('../irisProposalSink')
    await open()
    const sending = session.sendIris(text)
    await vi.waitFor(() => expect(h.requests).toHaveLength(1))
    const request = h.requests[h.requests.length - 1]
    const sink = irisProposalSinkOf(request.args.toolLoop as never)
    return {
        sending,
        deliver: (proposal) => sink?.(proposal) ?? false,
        finish: async () => { request.resolve({ type: 'success', result: 'Shown.' }); await sending },
    }
}

const cards = () => session.irisCardList()
const noteTexts = () => session.irisSession.lines.filter((line) => line.speaker === 'Note').map((line) => line.text)

describe('the Iris limits', () => {
    const loopOf = (index: number) => h.requests[index].args.toolLoop as { capped: boolean }
    const limitOf = (index: number) => roundLimitOf(h.requests[index].args.toolLoop as never)

    test('L1 the loop takes the saved rounds when higher limits are on, and Continue starts a fresh loop at the limit then in force', async () => {
        Object.assign(h.db, { irisHigherLimits: true, irisToolRounds: 40 })
        await open()
        const first = session.sendIris('long job')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        expect(limitOf(0)).toBe(40)
        loopOf(0).capped = true
        h.requests[0].resolve({ type: 'fail', result: 'cap' })
        await first
        expect(session.irisSession.capped).toBe(true)
        expect(session.irisSession.capRounds).toBe(40)

        h.db.irisToolRounds = 60
        const again = session.continueIris()
        await vi.waitFor(() => expect(h.requests).toHaveLength(2))
        expect(limitOf(1)).toBe(60)
        expect(session.irisSession.capRounds).toBeNull()
        loopOf(1).capped = true
        h.requests[1].resolve({ type: 'fail', result: 'cap' })
        await again
        expect(session.irisSession.capRounds).toBe(60)
    })

    test('L1 capRounds is cleared by Stop and by a teardown of the view', async () => {
        Object.assign(h.db, { irisHigherLimits: true, irisToolRounds: 40 })
        await open()
        const sending = session.sendIris('long job')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        loopOf(0).capped = true
        h.requests[0].resolve({ type: 'fail', result: 'cap' })
        await sending
        expect(session.irisSession.capRounds).toBe(40)
        session.stopIris()
        expect(session.irisSession.capRounds).toBeNull()

        const second = session.sendIris('again')
        await vi.waitFor(() => expect(h.requests).toHaveLength(2))
        loopOf(1).capped = true
        h.requests[1].resolve({ type: 'fail', result: 'cap' })
        await second
        expect(session.irisSession.capRounds).toBe(40)
        session.teardownIris()
        expect(session.irisSession.capRounds).toBeNull()
    })

    test('L2 with higher limits on and 5 cards, five deliveries are accepted and the sixth is refused', async () => {
        Object.assign(h.db, { irisHigherLimits: true, irisCardLimit: 5 })
        const run = await runWith()
        for (const id of ['p1', 'p2', 'p3', 'p4', 'p5']) {
            expect(run.deliver(proposalOf(id)), id).toBe(true)
        }
        expect(run.deliver(proposalOf('p6'))).toBe(false)
        expect(cards()).toHaveLength(5)
        await run.finish()
    })

    test('L3 with higher limits off, saved 100 rounds and 7 cards read as 25 and 3 and the saved numbers stay', async () => {
        for (const toggle of [undefined, false]) {
            h.requests.length = 0
            Object.assign(h.db, { irisHigherLimits: toggle, irisToolRounds: 100, irisCardLimit: 7 })
            const run = await runWith()
            expect(limitOf(0)).toBe(25)
            expect(run.deliver(proposalOf('p1'))).toBe(true)
            expect(run.deliver(proposalOf('p2'))).toBe(true)
            expect(run.deliver(proposalOf('p3'))).toBe(true)
            expect(run.deliver(proposalOf('p4'))).toBe(false)
            expect(h.db).toMatchObject({ irisToolRounds: 100, irisCardLimit: 7 })
            await run.finish()
            session.stopIris()
        }
    })

    test('L3 with nothing saved the limits are 25 rounds and 3 cards', async () => {
        const run = await runWith()
        expect(limitOf(0)).toBe(25)
        for (const id of ['p1', 'p2', 'p3']) {
            expect(run.deliver(proposalOf(id))).toBe(true)
        }
        expect(run.deliver(proposalOf('p4'))).toBe(false)
        await run.finish()
    })

    test('L4 a run reads the card limit once, when its loop starts; a lower limit drops no card and holds for the next run', async () => {
        Object.assign(h.db, { irisHigherLimits: true, irisCardLimit: 5 })
        const run = await runWith()
        for (const id of ['p1', 'p2', 'p3', 'p4']) {
            run.deliver(proposalOf(id))
        }
        h.db.irisCardLimit = 2
        expect(cards()).toHaveLength(4)
        expect(run.deliver(proposalOf('p5'))).toBe(true)
        await run.finish()

        h.requests.length = 0
        const next = await runWith('again')
        expect(cards()).toHaveLength(5)
        expect(next.deliver(proposalOf('p6'))).toBe(false)
        await next.finish()
    })
})

describe('suggestion cards', () => {
    test('T9 the sink delivers the identical frozen proposal as a pending card, and is refused past three undecided cards', async () => {
        const run = await runWith()
        const first = proposalOf('p1')
        expect(run.deliver(first)).toBe(true)
        expect(cards()[0].proposal).toBe(first)
        expect(cards()[0].state).toBe('pending')
        expect(Object.isFrozen(cards()[0])).toBe(true)
        expect(run.deliver(proposalOf('p2'))).toBe(true)
        expect(run.deliver(proposalOf('p3'))).toBe(true)
        expect(run.deliver(proposalOf('p4'))).toBe(false)
        expect(cards().map((card) => card.proposal.id)).toEqual(['p1', 'p2', 'p3'])
        await run.finish()
    })

    test('T9 a proposal that arrives after Stop, or after the run ended, is refused', async () => {
        const stopped = await runWith()
        session.stopIris()
        expect(h.requests[0].signal.aborted).toBe(true)
        expect(stopped.deliver(proposalOf('late'))).toBe(false)
        expect(cards()).toEqual([])
        h.requests[0].resolve({ type: 'success', result: 'ignored' })
        await stopped.sending
    })

    test('A9 Stop, Reset, a bucket switch, Close, teardown and Delete all clear the cards and leave no note', async () => {
        const before = async (): Promise<void> => {
            const run = await runWith()
            expect(run.deliver(proposalOf('p'))).toBe(true)
            await run.finish()
            expect(cards()).toHaveLength(1)
        }
        await before()
        session.stopIris()
        expect(cards()).toEqual([])

        h.requests.length = 0
        await before()
        await session.resetIris()
        expect(cards()).toEqual([])

        h.requests.length = 0
        await before()
        h.sel.selId = 1
        session.syncIrisEntry()
        expect(cards()).toEqual([])
        h.sel.selId = 0

        await vi.waitFor(() => expect(session.irisSession.status).toBe('ready'))
        h.requests.length = 0
        session.syncIrisEntry()
        await vi.waitFor(() => expect(session.irisSession.key).toBe('dialogue:A'))
        await vi.waitFor(() => expect(session.irisSession.status).toBe('ready'))
        await before()
        session.closeIris()
        expect(cards()).toEqual([])

        h.iris.open = true
        h.requests.length = 0
        await before()
        session.teardownIris()
        expect(cards()).toEqual([])

        h.requests.length = 0
        await before()
        await session.deleteAllIrisConversations()
        expect(cards()).toEqual([])
        expect(noteTexts()).toEqual([])
    })

    test('N2 an I2 proposal and a list proposal pending together each apply their own proposal and only their own card changes state', async () => {
        const listProposal: IrisListProposal = Object.freeze({
            id: 'iris-list-1', key: 'dialogue:A', chaId: 'A', characterName: 'Name A', list: 'alternateGreetings' as const,
            changes: Object.freeze([Object.freeze({
                op: 'add' as const, text: 'Hello', label: 'Add: Greeting 2',
                row: Object.freeze({ op: 'add' as const, name: 'Greeting 2', header: 'Greeting 2', settings: Object.freeze([]), from: null, to: null }),
            })]),
            snapshot: Object.freeze(['Hi']), addedHosts: Object.freeze([] as string[]), addedMore: 0,
        })
        const run = await runWith()
        const fieldProposal = proposalOf('iris-1')
        expect(run.deliver(fieldProposal)).toBe(true)
        expect(run.deliver(listProposal)).toBe(true)
        await run.finish()
        expect(cards().map((card) => card.proposal.id)).toEqual(['iris-1', 'iris-list-1'])
        h.apply = async (proposal) => (proposal === listProposal
            ? { kind: 'applied', labels: ['Add: Greeting 2'], studioReachable: true, banner: null }
            : { kind: 'failed' })
        await session.applyIrisCard('iris-list-1')
        expect(h.applied).toEqual([listProposal])
        expect(cards().map((card) => card.state)).toEqual(['pending', 'applied'])
        expect(noteTexts()).toEqual(['Applied to Name A: Add: Greeting 2'])
        await session.applyIrisCard('iris-1')
        expect(h.applied).toEqual([listProposal, fieldProposal])
        expect(cards().map((card) => card.state)).toEqual(['refused', 'applied'])
    })

    test('T9 Apply is refused while a run is in flight, and a double tap applies once and leaves an Applied note', async () => {
        const run = await runWith()
        run.deliver(proposalOf('p1'))
        await session.applyIrisCard('p1')
        expect(h.applied).toHaveLength(0)
        expect(cards()[0].state).toBe('pending')
        await run.finish()

        let release: (value: unknown) => void = () => {}
        h.apply = () => new Promise((resolve) => { release = resolve })
        const first = session.applyIrisCard('p1')
        const second = session.applyIrisCard('p1')
        expect(cards()[0].state).toBe('applying')
        expect(session.irisSession.applying).toBe(true)
        await vi.waitFor(() => expect(h.applied).toHaveLength(1))
        expect(h.applied[0]).toBe(cards()[0].proposal)
        expect(Object.isFrozen(h.applied[0])).toBe(true)
        release({ kind: 'applied', labels: ['Description'], studioReachable: true, banner: null })
        await Promise.all([first, second])
        expect(h.applied).toHaveLength(1)
        expect(session.irisSession.applying).toBe(false)
        expect(cards()[0]).toMatchObject({ state: 'applied', message: 'Applied. Undo it in Studio > History.' })
        expect(noteTexts()).toEqual(['Applied to Name A: Description'])
        await flush()
        expect(stored('dialogue:A')?.at(-1)).toEqual({ speaker: 'Note', text: 'Applied to Name A: Description' })
    })

    test('T9 the outcome texts: Studio off, the banner, partly applied, stale, wrong character and failed', async () => {
        const outcomes: Array<[unknown, string, string]> = [
            [{ kind: 'applied', labels: ['Description'], studioReachable: false, banner: null }, 'applied', 'Applied. To undo it, turn on Studio (preview) in Settings > Accessibility and open History.'],
            [{ kind: 'applied', labels: ['Description'], studioReachable: true, banner: 'Banner text' }, 'applied', 'Applied. Undo it in Studio > History.\nBanner text'],
            [{ kind: 'partial', labels: ['Description'], studioReachable: true }, 'refused', 'Partly applied: Description. Undo it in Studio > History.'],
            [{ kind: 'partial', labels: ['Description'], studioReachable: false }, 'refused', 'Partly applied: Description. To undo it, turn on Studio (preview) in Settings > Accessibility and open History.'],
            [{ kind: 'stale', labels: ['Description', 'Name'] }, 'refused', "Iris's suggestion wasn't applied because these fields have changed: Description, Name."],
            [{ kind: 'wrong-character' }, 'refused', 'Not applied: this suggestion was for Name A.'],
            [{ kind: 'failed' }, 'refused', 'Not applied. Nothing was changed.'],
        ]
        for (const [index, [outcome, state, message]] of outcomes.entries()) {
            h.requests.length = 0
            const run = await runWith(`outcome ${index}`)
            run.deliver(proposalOf(`o${index}`))
            await run.finish()
            h.apply = async () => outcome
            await session.applyIrisCard(`o${index}`)
            expect(cards().find((each) => each.proposal.id === `o${index}`)).toMatchObject({ state, message })
        }
        expect(noteTexts().some((text) => text === 'Applied to Name A: Description')).toBe(true)
        expect(noteTexts()).toContain('Not applied: this suggestion was for Name A.')
    })

    test('T9 a rejecting apply, and a rejecting import, leave the card refused with the failed text and applying false', async () => {
        const run = await runWith()
        run.deliver(proposalOf('p1'))
        run.deliver(proposalOf('p2'))
        await run.finish()
        h.apply = () => Promise.reject(new Error('boom'))
        await session.applyIrisCard('p1')
        expect(cards()[0]).toMatchObject({ state: 'refused', message: 'Not applied. Nothing was changed.' })
        expect(session.irisSession.applying).toBe(false)

        vi.doMock('../irisApply', () => { throw new Error('chunk failed') })
        await session.applyIrisCard('p2')
        expect(cards()[1].state).toBe('refused')
        expect(session.irisSession.applying).toBe(false)
        vi.doMock('../irisApply', () => ({
            applyIrisProposal: (proposal: unknown, isLive: () => boolean) => {
                h.applied.push(proposal)
                return h.apply ? h.apply(proposal, isLive) : Promise.resolve({ kind: 'failed' })
            },
        }))
    })

    test('T9 Send and Continue do nothing while an apply is in flight', async () => {
        const run = await runWith()
        run.deliver(proposalOf('p1'))
        await run.finish()
        let release: (value: unknown) => void = () => {}
        h.apply = () => new Promise((resolve) => { release = resolve })
        const applying = session.applyIrisCard('p1')
        await vi.waitFor(() => expect(h.applied).toHaveLength(1))
        await session.sendIris('while applying')
        await session.continueIris()
        expect(h.requests).toHaveLength(1)
        expect(session.irisSession.lines.some((line) => line.text === 'while applying')).toBe(false)
        release({ kind: 'failed' })
        await applying
    })

    test('T9 isLive is true while applying and false after a Discard, which adds a Discarded note and writes nothing', async () => {
        const run = await runWith()
        run.deliver(proposalOf('p1'))
        await run.finish()
        const seen: boolean[] = []
        let release: (value: unknown) => void = () => {}
        let live: () => boolean = () => false
        h.apply = (_, isLive) => new Promise((resolve) => { live = isLive; seen.push(isLive()); release = resolve })
        const applying = session.applyIrisCard('p1')
        await vi.waitFor(() => expect(seen).toEqual([true]))
        session.discardIrisCard('p1')
        expect(cards()).toEqual([])
        expect(live()).toBe(false)
        expect(noteTexts()).toEqual(['Discarded the suggestion for Name A: Description'])
        release({ kind: 'discarded' })
        await applying
        expect(session.irisSession.applying).toBe(false)
        expect(noteTexts()).toEqual(['Discarded the suggestion for Name A: Description'])
    })

    test('T9 Discard of a pending card is a no-op while a run is in flight and leaves a note when idle', async () => {
        const run = await runWith()
        run.deliver(proposalOf('p1'))
        session.discardIrisCard('p1')
        expect(cards()).toHaveLength(1)
        expect(noteTexts()).toEqual([])
        await run.finish()
        session.discardIrisCard('p1')
        expect(cards()).toEqual([])
        expect(noteTexts()).toEqual(['Discarded the suggestion for Name A: Description'])
    })

    test('T9 decided cards are dropped at the next send; a pending one stays', async () => {
        const run = await runWith()
        run.deliver(proposalOf('done'))
        run.deliver(proposalOf('waiting'))
        await run.finish()
        h.apply = async () => ({ kind: 'failed' })
        await session.applyIrisCard('done')
        expect(cards().map((card) => card.state)).toEqual(['refused', 'pending'])
        h.requests.length = 0
        const sending = session.sendIris('next')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        expect(cards().map((card) => card.proposal.id)).toEqual(['waiting'])
        h.requests[0].resolve({ type: 'success', result: 'ok' })
        await sending
    })

    test('A10 interceptor suppression and the signal hold while a card is pending', async () => {
        const run = await runWith()
        run.deliver(proposalOf('p1'))
        expect(h.suppressed).toEqual([h.requests[0].signal])
        expect(h.requests[0].signal.aborted).toBe(false)
        await run.finish()
        expect(cards()[0].state).toBe('pending')
    })
})

describe('the assistant persona', () => {
    test('S1 a send in the plain voice hands the plain persona to the prompt', async () => {
        h.db.assistantPersona = 'plain'
        await open()
        const sending = session.sendIris('hi')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        expect(h.prompts[0]).toMatchObject({ persona: 'plain' })
        h.requests[0].resolve({ type: 'success', result: 'ok' })
        await sending
    })

    test('S1b an absent setting hands the Iris persona to the prompt', async () => {
        await open()
        const sending = session.sendIris('hi')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        expect(h.prompts[0]).toMatchObject({ persona: 'iris' })
        h.requests[0].resolve({ type: 'success', result: 'ok' })
        await sending
    })

    test('S2 the voice is fixed when the send starts, even if the setting flips before the prompt is built', async () => {
        h.db.assistantPersona = 'plain'
        await open()
        const sending = session.sendIris('hi')
        h.db.assistantPersona = 'iris'
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        expect(h.prompts[0]).toMatchObject({ persona: 'plain' })
        h.requests[0].resolve({ type: 'success', result: 'ok' })
        await sending
    })

    test('S3 a continue keeps the voice of the capped run', async () => {
        h.db.assistantPersona = 'plain'
        await open()
        const first = session.sendIris('long job')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        ;(h.requests[0].args.toolLoop as { capped: boolean }).capped = true
        h.requests[0].resolve({ type: 'fail', result: 'cap' })
        await first
        h.db.assistantPersona = 'iris'
        const again = session.continueIris()
        await vi.waitFor(() => expect(h.requests).toHaveLength(2))
        expect(h.prompts[1]).toMatchObject({ persona: 'plain', afterCap: true })
        h.requests[1].resolve({ type: 'success', result: 'done' })
        await again
    })

    test('S4 an empty store opens with the intro of the current voice', async () => {
        h.db.assistantPersona = 'plain'
        await open()
        const lines = session.irisSession.lines
        expect(lines).toHaveLength(1)
        expect(lines[0]).toEqual({ speaker: 'Iris', text: language.iris.assistantIntroText, tip: language.iris.assistantIntroTip })
    })

    test('S4b the Iris voice still opens with the Iris intro', async () => {
        await open()
        expect(session.irisSession.lines[0]).toEqual({ speaker: 'Iris', text: language.iris.introText, tip: language.iris.introTip })
    })

    test('S5 a confirmed reset builds the intro of the voice shown when it was tapped, with the confirm text of that voice', async () => {
        h.values.set('dialogue:A', [{ speaker: 'Iris', text: 'hi' }, { speaker: 'You', text: 'q' }])
        await open()
        h.db.assistantPersona = 'plain'
        await session.resetIris()
        expect(h.errors).toEqual([])
        expect(session.irisSession.lines).toEqual([{ speaker: 'Iris', text: language.iris.assistantIntroText, tip: language.iris.assistantIntroTip }])
        expect(vi.mocked(alertConfirm)).toHaveBeenLastCalledWith(fillLang(language.iris.assistantResetConfirm, { name: 'Name A' }))
    })

    test('S6 a saved bucket opened in the plain voice shows its stored lines, writes nothing and keeps the speaker Iris on a new reply', async () => {
        const saved = [{ speaker: 'Iris', text: 'hi', tip: 'old tip' }, { speaker: 'You', text: 'q' }, { speaker: 'Iris', text: 'a' }]
        h.values.set('dialogue:A', saved)
        h.db.assistantPersona = 'plain'
        await open()
        expect(session.irisSession.lines).toEqual(saved)
        expect(h.events).toEqual([])
        expect(h.errors).toEqual([])
        const sending = session.sendIris('next')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        h.requests[0].resolve({ type: 'success', result: 'plain reply' })
        await sending
        await flush()
        expect(stored('dialogue:A')?.at(-1)).toEqual({ speaker: 'Iris', text: 'plain reply' })
        expect(stored('dialogue:A')?.slice(0, 3)).toEqual(saved)
    })

    test.each([
        ['plain', 'The assistant could not save this conversation: disk full'],
        [undefined, 'Iris could not save this conversation: disk full'],
    ])('S7 a failed save reports in the wording of the voice %s', async (persona, expected) => {
        if (persona) h.db.assistantPersona = persona
        await open()
        h.failSet = true
        const sending = session.sendIris('hi')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        h.requests[0].resolve({ type: 'success', result: 'ok' })
        await sending
        await flush()
        expect(h.errors).toEqual([expected])
    })

    test.each([
        ['plain', "The assistant's suggestion wasn't applied because these fields have changed: Description."],
        [undefined, "Iris's suggestion wasn't applied because these fields have changed: Description."],
    ])('S8 a stale suggestion says so in the wording of the voice %s, on the card and in the note', async (persona, expected) => {
        if (persona) h.db.assistantPersona = persona
        const run = await runWith()
        run.deliver(proposalOf('p1'))
        await run.finish()
        h.apply = async () => ({ kind: 'stale', labels: ['Description'] })
        await session.applyIrisCard('p1')
        expect(cards()[0]).toMatchObject({ state: 'refused', message: expected })
        expect(noteTexts()).toContain(expected)
    })
})

describe('closing with pending cards', () => {
    test('T-C1 Close with nothing pending closes at once and asks nothing', async () => {
        await open()
        await session.requestCloseIris()
        expect(h.events).not.toContain('confirm')
        expect(h.iris.open).toBe(false)
    })

    test('T-C2 Close with a pending card asks first; cancel keeps Iris open and the card', async () => {
        const run = await runWith()
        run.deliver(proposalOf('p1'))
        await run.finish()
        h.confirm = false
        await session.requestCloseIris()
        expect(vi.mocked(alertConfirm)).toHaveBeenLastCalledWith(language.iris.closeDiscardConfirm)
        expect(h.iris.open).toBe(true)
        expect(cards().map((card) => card.state)).toEqual(['pending'])
    })

    test('T-C3 confirming closes Iris and drops the pending card; the assistant persona uses its own wording', async () => {
        const run = await runWith()
        run.deliver(proposalOf('p1'))
        await run.finish()
        h.db.assistantPersona = 'plain'
        await session.requestCloseIris()
        expect(vi.mocked(alertConfirm)).toHaveBeenLastCalledWith(language.iris.assistantCloseDiscardConfirm)
        expect(h.iris.open).toBe(false)
        expect(cards()).toEqual([])
    })

    test('T-C4 a second Close while the confirm shows asks nothing more', async () => {
        const run = await runWith()
        run.deliver(proposalOf('p1'))
        await run.finish()
        vi.mocked(alertConfirm).mockClear()
        const first = session.requestCloseIris()
        expect(session.irisCloseAsking()).toBe(true)
        await session.requestCloseIris()
        await first
        expect(vi.mocked(alertConfirm)).toHaveBeenCalledTimes(1)
        expect(session.irisCloseAsking()).toBe(false)
    })
})
