// @vitest-environment jsdom
/**
 * A script proposal through the real session and the real card. The session and the card are real; the request layer,
 * the storage and the apply module are doubles, and the apply double asks the real review state, so the test shows that
 * the box the user ticks in the card is the one Apply consumes, and that nothing applies without the card.
 */
import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

const h = vi.hoisted(() => ({
    values: new Map<string, unknown>(),
    requests: [] as Array<{ args: Record<string, unknown>, resolve: (value: { type: string, result: string }) => void }>,
    db: { characters: [] as unknown[], seperateModels: undefined, subModel: 'm' } as { characters: unknown[], seperateModels: undefined, subModel: string },
    sel: { selId: 0 },
    iris: { open: true, view: 'sheet' },
    applied: [] as unknown[],
    confirmed: [] as boolean[],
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
vi.mock('../../alert', () => ({ alertConfirm: vi.fn(async () => true), alertError: vi.fn() }))
vi.mock('../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: h.db },
        irisStore: h.iris,
        selIdState: h.sel,
        CurrentTriggerIdStore: writable(null),
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: () => {},
    }
})
vi.mock('../../process/chatOrigin', () => ({
    originOf: (entry: { chaId: string }, chat: { id: string }) => ({ chaId: entry.chaId, chatId: chat.id }),
    createRunSubject: (origin: { chaId: string, chatId: string }) => ({ origin }),
}))
vi.mock('../../process/request/request', () => ({
    requestChatDataMain: vi.fn((args: Record<string, unknown>) => new Promise((resolve) => { h.requests.push({ args, resolve }) })),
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
vi.mock('../../process/mcp/irisclient', () => ({
    IRIS_URL: 'internal:iris',
    irisToolList: async () => [{ name: 'iris-read-skill' }],
}))
vi.mock('../irisApply', async () => {
    const { isScriptProposal } = await import('../irisScriptKind')
    const { takeScriptConfirmation } = await import('../irisScriptReview.svelte')
    return {
        applyIrisProposal: vi.fn(async (proposal: object) => {
            h.applied.push(proposal)
            if (isScriptProposal(proposal)) {
                const confirmed = takeScriptConfirmation(proposal)
                h.confirmed.push(confirmed)
                return confirmed ? { kind: 'applied', labels: ['Lua code'], banner: null, studioReachable: true } : { kind: 'failed' }
            }
            return { kind: 'applied', labels: ['Description'], banner: null, studioReachable: true }
        }),
    }
})

import IrisProposalCard from '../../../lib/Others/IrisProposalCard.svelte'
import * as irisSession from '../irisSession.svelte'
import type { character } from '../../storage/database.svelte'
import { LUA_ROW, V1, type Row } from '../../studio/edit/tests/triggerOpsFixtures.test-helpers'

const session = irisSession
const mounted: object[] = []

function owner(): character {
    const list: Row[] = [{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code: 'print(1)' }] }, V1('R1')]
    return { type: 'character', chaId: 'A', name: 'Name A', desc: 'd', chatPage: 0, chats: [{ id: 'chat-A' }], triggerscript: list } as unknown as character
}

async function scriptProposal(code = 'print(2)') {
    const { parseScriptArgs, snapshotScriptProposal } = await import('../irisScriptProposal')
    const parsed = parseScriptArgs({ lua: code }, { chaId: 'A', name: 'Name A' })
    if (parsed.ok === false) {
        throw new Error(parsed.error)
    }
    const snapshot = snapshotScriptProposal(h.db.characters[0] as character, parsed.parsed)
    if (snapshot.ok === false) {
        throw new Error(snapshot.error)
    }
    return snapshot.proposal
}

function fieldProposal() {
    return Object.freeze({
        id: 'iris-1', key: 'dialogue:A', chaId: 'A', characterName: 'Name A',
        changes: Object.freeze([Object.freeze({
            kind: 'field', arg: 'description', path: 'desc', label: 'Description',
            before: Object.freeze({ had: true, value: 'd' }), after: 'new',
            beforeSize: Object.freeze({ chars: 1, lines: 1 }), afterSize: Object.freeze({ chars: 3, lines: 1 }),
        })]),
        addedHosts: Object.freeze([] as string[]), addedMore: 0,
    })
}

/** Delivers `proposals` through the run's own sink, then ends the run so Apply is allowed. */
async function deliver(...proposals: object[]): Promise<void> {
    const { irisProposalSinkOf } = await import('../irisProposalSink')
    session.syncIrisEntry()
    await vi.waitFor(() => expect(session.irisSession.status).toBe('ready'))
    const sending = session.sendIris('suggest')
    await vi.waitFor(() => expect(h.requests).toHaveLength(1))
    const sink = irisProposalSinkOf(h.requests[0].args.toolLoop as never)
    for (const proposal of proposals) {
        expect(sink?.(proposal as never)).toBe(true)
    }
    h.requests[0].resolve({ type: 'success', result: 'Shown.' })
    await sending
}

function mountCard(id: string): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const card = session.irisCardList().find((each) => each.proposal.id === id)!
    mounted.push(mount(IrisProposalCard, {
        target,
        props: { card, running: false, applyingAny: false, onapply: () => { void session.applyIrisCard(id) }, ondiscard: () => {} },
    }))
    flushSync()
    return target
}

beforeEach(async () => {
    h.values.clear()
    h.requests.length = 0
    h.applied.length = 0
    h.confirmed.length = 0
    h.db.characters = [owner()]
    h.sel.selId = 0
    h.iris.open = true
})

afterEach(async () => {
    session.teardownIris()
    for (const instance of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.innerHTML = ''
})

describe('a script proposal through the session', () => {
    test('T23 the box ticked in the real card reaches the apply, and the card settles as applied', async () => {
        const proposal = await scriptProposal()
        await deliver(proposal)
        expect(session.irisCardList()[0].proposal).toBe(proposal)
        const root = mountCard(proposal.id)
        const apply = root.querySelector('[data-part="iris-proposal-apply"]') as HTMLButtonElement
        expect(apply.disabled).toBe(true)
        ;(root.querySelector('[data-part="iris-code-confirm"] input') as HTMLInputElement).click()
        flushSync()
        expect(apply.disabled).toBe(false)
        apply.click()
        await vi.waitFor(() => expect(session.irisCardList()[0].state).toBe('applied'))
        expect(h.confirmed).toEqual([true])
    })

    test('T23n with no card mounted nothing is confirmed: the card is refused and the apply sees no tick', async () => {
        const proposal = await scriptProposal()
        await deliver(proposal)
        await session.applyIrisCard(proposal.id)
        expect(h.confirmed).toEqual([false])
        expect(session.irisCardList()[0].state).toBe('refused')
    })

    test('T24 a field card and a script card have distinct ids and Apply on one leaves the other pending', async () => {
        const script = await scriptProposal()
        const field = fieldProposal()
        expect(script.id).not.toBe(field.id)
        expect(script.id).toMatch(/^iris-script-\d+$/)
        await deliver(field, script)
        const root = mountCard(script.id)
        ;(root.querySelector('[data-part="iris-code-confirm"] input') as HTMLInputElement).click()
        flushSync()
        ;(root.querySelector('[data-part="iris-proposal-apply"]') as HTMLButtonElement).click()
        await vi.waitFor(() => expect(session.irisCardList().find((card) => card.proposal.id === script.id)?.state).toBe('applied'))
        expect(session.irisCardList().find((card) => card.proposal.id === field.id)?.state).toBe('pending')
        expect(h.applied).toEqual([script])
    })
})
