// @vitest-environment node
/**
 * The Iris session registers the run's target on the run's tool loop: with a character open it wraps the very subject
 * the request carries; with a group or no character it registers no target, so the run's tools read nothing. The
 * request layer, the alert layer and the model catalogue are stand-ins; the session, the tool loop state and the
 * target registry are real, and the registry is imported in the session's own module registry.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { RunSubject } from '../../process/chatOrigin'
import type { ToolLoopState } from '../../process/request/toolLoop'

const h = vi.hoisted(() => ({
    values: new Map<string, unknown>(),
    requests: [] as Array<{ args: Record<string, unknown>, resolve: (value: { type: string, result: string }) => void }>,
    db: { characters: [] as unknown[], seperateModels: undefined, subModel: 'm' } as { characters: unknown[], seperateModels: undefined, subModel: string },
    sel: { selId: 0 },
    iris: { open: true, view: 'sheet' },
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: async (key: string) => (h.values.has(key) ? structuredClone(h.values.get(key)) : null),
            setItem: async (key: string, value: unknown) => { h.values.set(key, structuredClone(value)) },
            keys: async () => [...h.values.keys()],
            clear: async () => { h.values.clear() },
        }),
    },
}))
vi.mock('../../alert', () => ({
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
}))
vi.mock('../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { DBState: { db: h.db }, irisStore: h.iris, selIdState: h.sel, CurrentTriggerIdStore: writable(null) }
})
// The double has no `resolve`: building a target must not resolve the subject.
vi.mock('../../process/chatOrigin', () => ({
    originOf: (entry: { chaId: string }, chat: { id: string }) => ({ chaId: entry.chaId, chatId: chat.id }),
    createRunSubject: (origin: { chaId: string, chatId: string }) => ({ origin }),
}))
vi.mock('../../process/request/request', () => ({
    requestChatDataMain: vi.fn((args: Record<string, unknown>) =>
        new Promise((resolve) => { h.requests.push({ args, resolve }) })),
}))
vi.mock('../../process/request/interceptorSuppression', () => ({ suppressInterceptorsFor: vi.fn() }))
vi.mock('../../process/moduleEnsure', () => ({ ensureCurrentModulesOrAlert: vi.fn(async () => true) }))
vi.mock('../../process/moduleRefList', () => ({ hasModuleStubs: () => false }))
vi.mock('../../model/modellist', () => ({
    LLMFormat: { Anthropic: 1, OpenAICompatible: 2, VertexAIGemini: 3, GoogleCloud: 4 },
    getModelInfo: () => ({ format: 2 }),
}))
vi.mock('../../process/request/auxModelSlot', () => ({ auxSlotModel: () => '' }))
vi.mock('../../iris', () => ({ getIrisSystemPrompt: vi.fn(async () => 'SYSTEM') }))
vi.mock('../irisApply', () => ({ applyIrisProposal: vi.fn(() => Promise.resolve({ kind: 'failed' })) }))
vi.mock('../../process/mcp/irisclient', () => ({
    IRIS_URL: 'internal:iris',
    irisToolList: async (withCharacter: boolean) => withCharacter
        ? [{ name: 'risu-get-chat-history' }, { name: 'iris-read-skill' }]
        : [{ name: 'iris-read-skill' }],
}))

type Session = typeof import('../irisSession.svelte')
type Target = typeof import('../irisTarget')
let session: Session
let target: Target

// A subject the run never saw, so the registry's fallback cannot produce the run's own.
const OTHER = { origin: { chaId: 'other', chatId: 'other' } } as unknown as RunSubject

const character = (chaId: string) => ({ type: 'character', chaId, name: `Name ${chaId}`, chatPage: 0, chats: [{ id: `chat-${chaId}` }] })

async function open(): Promise<void> {
    session.syncIrisEntry()
    await vi.waitFor(() => expect(session.irisSession.status).toBe('ready'))
}

beforeEach(async () => {
    vi.resetModules()
    h.values.clear()
    h.requests.length = 0
    h.db.characters = [character('A'), character('B'), { type: 'group', chaId: 'G', name: 'Group' }]
    h.sel.selId = 0
    h.iris.open = true
    session = await import('../irisSession.svelte')
    target = await import('../irisTarget')
})

describe('the run registers its target', () => {
    test('S1 with a character open the registered target wraps the subject the request carries', async () => {
        await open()
        const sending = session.sendIris('hi')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        const { args } = h.requests[0]
        const resolved = target.irisTargetOf({ toolLoop: args.toolLoop as ToolLoopState, subject: OTHER })
        expect(resolved).not.toBeNull()
        expect(resolved?.kind).toBe('character')
        const subject = resolved?.kind === 'character' ? resolved.subject : undefined
        expect(subject).toBe(args.subject)
        expect(subject).not.toBe(OTHER)
        h.requests[0].resolve({ type: 'success', result: 'ok' })
        await sending
    })

    test('S2 with a group open, or no character, no target is registered, whatever subject the call carries', async () => {
        h.sel.selId = 2
        await open()
        const sending = session.sendIris('hi')
        await vi.waitFor(() => expect(h.requests).toHaveLength(1))
        expect(h.requests[0].args).not.toHaveProperty('subject')
        expect(target.irisTargetOf({ toolLoop: h.requests[0].args.toolLoop as ToolLoopState, subject: OTHER })).toBeNull()
        h.requests[0].resolve({ type: 'success', result: 'ok' })
        await sending

        h.db.characters = []
        h.sel.selId = 0
        session.syncIrisEntry()
        await vi.waitFor(() => expect(session.irisSession.status).toBe('ready'))
        const bare = session.sendIris('hi')
        await vi.waitFor(() => expect(h.requests).toHaveLength(2))
        expect(target.irisTargetOf({ toolLoop: h.requests[1].args.toolLoop as ToolLoopState, subject: OTHER })).toBeNull()
        h.requests[1].resolve({ type: 'success', result: 'ok' })
        await bare
    })
})
