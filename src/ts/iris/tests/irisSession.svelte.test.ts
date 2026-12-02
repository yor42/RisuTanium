// @vitest-environment node
/**
 * The Iris session over the real conversation store and an in-memory localforage that structured-clones every write.
 * The request layer, the alert layer and the model catalogue are stand-ins; the session logic, the store, the tool
 * loop state and the skill index are real.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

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
    db: { characters: [] as unknown[], seperateModels: undefined, subModel: 'm' } as { characters: unknown[], seperateModels: undefined, subModel: string },
    sel: { selId: 0 },
    iris: { open: true, view: 'sheet' },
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
