/**
 * The private-character confirm and the revocation of an app-data run, through the client's tool entry. A private card's
 * content, chat and attached modules are read only after the user confirmed that card in this run; a switch that went off
 * revokes the run for good. Runs the real client over the pure layer and the real run registry; only the stores, the key
 * vault and the audit sink are doubles.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ audit: vi.fn() }))

vi.mock(import('src/ts/stores.svelte'), () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))
vi.mock('../../toolAudit', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../toolAudit')>()), appendAudit: h.audit }))

import { AppDataClient } from '../appDataClient'
import { PRIVATE, SCOPE, UNAVAILABLE, type AppDataQuestion } from '../appDataRun'
import { clearConversationGrants, conversationGrantsOf } from '../appDataSessionGrants'
import { CONNECTION_KEY, coldReader, makeCharacter, stubOf } from './fixtures'
import { install, resultOf, startRun, textOf } from './clientFixtures'
import { makeModule } from './moduleFixtures'

const client = new AppDataClient()
const readInfo = (run: ReturnType<typeof startRun>, id: string, kind = 'character') => client.callTool('app_read', { kind, id, part: 'info' }, run)

beforeEach(() => {
    h.audit.mockReset()
})

describe('T-ASK1 a private character is read after its own confirm', () => {
    test('live: a yes reads content and chat, once asked; a no or no asker stays private', async () => {
        const a = makeCharacter({ name: 'Alice', license: 'private', desc: 'PRIVATE-DESC' })
        install([a])
        const questions: AppDataQuestion[] = []
        const run = startRun(a, { asker: async (question) => { questions.push(question); return true } })
        expect(textOf(await readInfo(run, a.chaId))).toContain('PRIVATE-DESC')
        expect(textOf(await readInfo(run, a.chaId))).toContain('PRIVATE-DESC')
        expect(resultOf(await client.callTool('app_read_chat', {}, run)).total).toBe(1)
        expect(questions).toEqual([{ kind: 'private-character', id: a.chaId, name: 'Alice' }])
        expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ dec: 'once', src: 'dialog', target: { kind: 'character', id: a.chaId } }))
        for (const asker of [undefined, async () => false]) {
            expect(textOf(await readInfo(startRun(a, { asker }), a.chaId))).toBe(PRIVATE)
        }
        expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ dec: 'deny', src: 'dialog' }))
    })

    test('cold: the stub is admitted by its own chaId and the loaded private copy reads after the yes', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const full = makeCharacter({ name: 'Bob', license: 'private', desc: 'PRIVATE-COLD' })
        install([a, stubOf(full)])
        const cold = new AppDataClient({ readCold: coldReader([full]).read })
        // Both questions are asked: the stub is outside the scope and its loaded copy is private.
        const run = startRun(a, { asker: async () => true })
        const answered = await cold.callTool('app_read', { kind: 'character', id: full.chaId, part: 'info' }, run)
        expect(textOf(answered)).toContain('PRIVATE-COLD')
    })
})

describe('T-ASK2 widening and private are two questions, in order', () => {
    test('a private character outside the scope asks character, then private-character', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob', license: 'private', desc: 'BOB-PRIVATE' })
        install([a, b])
        const kinds: string[] = []
        const run = startRun(a, { asker: async (question) => { kinds.push(question.kind); return true } })
        expect(textOf(await readInfo(run, b.chaId))).toContain('BOB-PRIVATE')
        expect(kinds).toEqual(['character', 'private-character'])
    })

    test('a yes to the widening and a no to the private ask leaves the character private, and the next read asks only the private question', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob', license: 'private', desc: 'BOB-PRIVATE' })
        install([a, b])
        const kinds: string[] = []
        const run = startRun(a, { asker: async (question) => { kinds.push(question.kind); return question.kind === 'character' } })
        expect(textOf(await readInfo(run, b.chaId))).toBe(PRIVATE)
        expect(textOf(await readInfo(run, b.chaId))).toBe(PRIVATE)
        expect(kinds).toEqual(['character', 'private-character', 'private-character'])
    })

    test('a private confirm covers only the card it names: a second private card still asks and stays private on a no', async () => {
        const a = makeCharacter({ name: 'Alice', license: 'private', desc: 'ALICE-PRIVATE' })
        const b = makeCharacter({ name: 'Bob', license: 'private', desc: 'BOB-PRIVATE' })
        install([a, b])
        const kinds: string[] = []
        const run = startRun(a, { asker: async (question) => { kinds.push(`${question.kind}:${question.name}`); return question.kind === 'character' || question.id === a.chaId } })
        expect(textOf(await readInfo(run, a.chaId))).toContain('ALICE-PRIVATE')
        expect(textOf(await readInfo(run, b.chaId))).toBe(PRIVATE)
        expect(kinds).toEqual(['private-character:Alice', 'character:Bob', 'private-character:Bob'])
    })
})

describe('T-ASK3 a confirmed private target gives its chat and attached modules', () => {
    test('chat and module reads follow the confirm', async () => {
        const alice = makeCharacter({ name: 'Alice', license: 'private', modules: ['m-a'], desc: 'ALICE-PRIVATE' })
        install([alice], { modules: [makeModule({ id: 'm-a', name: 'Alpha' })] })
        const run = startRun(alice, { asker: async () => true })
        expect(resultOf(await client.callTool('app_read_chat', {}, run)).total).toBe(1)
        expect(textOf(await readInfo(run, 'm-a', 'module'))).toContain('name: Alpha')
    })

    test('a granted private non-target adds no module to the scope', async () => {
        const alice = makeCharacter({ name: 'Alice' })
        const bob = makeCharacter({ name: 'Bob', license: 'private', modules: ['m-b'] })
        install([alice, bob], { modules: [makeModule({ id: 'm-b', name: 'Beta' })] })
        const run = startRun(alice, { asker: async () => true })
        expect(textOf(await readInfo(run, bob.chaId))).toContain('a description')
        expect(textOf(await readInfo(run, 'm-b', 'module'))).not.toContain('name: Beta')
    })
})

describe('T-ASK4 search never asks and finds private text only after a confirm', () => {
    test('unasked, a private target gives no hit; after the confirm it does', async () => {
        const a = makeCharacter({ name: 'Alice', license: 'private', desc: 'needle-private' })
        install([a])
        const asker = vi.fn(async () => true)
        const run = startRun(a, { asker })
        expect(resultOf(await client.callTool('app_search', { query: 'needle' }, run))).toEqual({ hits: [], next: null })
        expect(asker).not.toHaveBeenCalled()
        await readInfo(run, a.chaId)
        expect((resultOf(await client.callTool('app_search', { query: 'needle' }, run)).hits as unknown[]).length).toBeGreaterThan(0)
    })
})

describe('T-ASK6 an answer that arrives after an abort grants nothing', () => {
    test('a yes after the abort gives SCOPE for the widening and PRIVATE for the private ask, and audits a refusal', async () => {
        const a = makeCharacter({ name: 'Alice', license: 'private' })
        const b = makeCharacter({ name: 'Bob' })
        install([a, b])
        const controller = new AbortController()
        const run = startRun(a, { controller, asker: async () => { controller.abort(); return true } })
        expect(textOf(await readInfo(run, b.chaId))).toBe(SCOPE)
        expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ dec: 'refused', src: 'run' }))
        const second = new AbortController()
        const own = startRun(a, { controller: second, asker: async () => { second.abort(); return true } })
        expect(textOf(await readInfo(own, a.chaId))).toBe(PRIVATE)
    })
})

describe('T-ASK9 grants stay in their own run', () => {
    test('a confirm and a widening in one run are unseen by another run on the same characters', async () => {
        const a = makeCharacter({ name: 'Alice', license: 'private', desc: 'ALICE-PRIVATE' })
        const b = makeCharacter({ name: 'Bob', desc: 'BOB-DESC' })
        install([a, b])
        const first = startRun(a, { asker: async () => true })
        expect(textOf(await readInfo(first, a.chaId))).toContain('ALICE-PRIVATE')
        expect(textOf(await readInfo(first, b.chaId))).toContain('BOB-DESC')
        const second = startRun(a)
        expect(textOf(await readInfo(second, a.chaId))).toBe(PRIVATE)
        expect(textOf(await readInfo(second, b.chaId))).toBe(SCOPE)
    })
})

describe('T-SEC1 a configured key never reaches a confirmed private result', () => {
    test('the connection key in a private description is redacted', async () => {
        const a = makeCharacter({ name: 'Alice', license: 'private', desc: `token ${CONNECTION_KEY} end` })
        install([a])
        const text = textOf(await readInfo(startRun(a, { asker: async () => true }), a.chaId))
        expect(text).toContain('token')
        expect(text).not.toContain(CONNECTION_KEY)
    })
})

describe('T-REV1 a revoked run is refused for good', () => {
    test('allowed false refuses every tool and a throw does the same', async () => {
        const a = makeCharacter({ name: 'Alice', desc: 'ALICE-DESC' })
        install([a])
        for (const allowed of [() => false, (): boolean => { throw new Error('gone') }]) {
            const run = startRun(a, { allowed })
            for (const [tool, args] of [['app_list', { kind: 'character' }], ['app_read', { kind: 'character', id: a.chaId, part: 'info' }], ['app_read_settings', {}]] as const) {
                expect(textOf(await client.callTool(tool, args, run)), tool).toBe(UNAVAILABLE)
            }
        }
        expect(textOf(await readInfo(startRun(a, { allowed: () => true }), a.chaId))).toContain('ALICE-DESC')
    })

    test('off then on: grants given before the off are gone and the run stays refused', async () => {
        const a = makeCharacter({ name: 'Alice', license: 'private', desc: 'ALICE-PRIVATE' })
        const b = makeCharacter({ name: 'Bob', desc: 'BOB-DESC' })
        install([a, b])
        let on = true
        const asker = vi.fn(async () => true)
        const run = startRun(a, { asker, allowed: () => on })
        expect(textOf(await readInfo(run, a.chaId))).toContain('ALICE-PRIVATE')
        expect(textOf(await readInfo(run, b.chaId))).toContain('BOB-DESC')
        on = false
        expect(textOf(await readInfo(run, a.chaId))).toBe(UNAVAILABLE)
        on = true
        expect(textOf(await readInfo(run, a.chaId))).toBe(UNAVAILABLE)
        expect(textOf(await readInfo(run, b.chaId))).toBe(UNAVAILABLE)
        expect(asker).toHaveBeenCalledTimes(2)
    })

    test('a switch turned off while a question is open refuses the answer and grants nothing', async () => {
        const a = makeCharacter({ name: 'Alice', license: 'private', desc: 'ALICE-PRIVATE' })
        install([a])
        let on = true
        const run = startRun(a, { asker: async () => { on = false; return true }, allowed: () => on })
        expect(textOf(await readInfo(run, a.chaId))).toBe(PRIVATE)
        on = true
        expect(textOf(await readInfo(run, a.chaId))).toBe(UNAVAILABLE)
    })
})

describe('E9-T6c a conversation answer to a private question grants nothing', () => {
    test('the private card stays private, the answer is audited deny and no conversation grant is recorded', async () => {
        const a = makeCharacter({ name: 'Alice', license: 'private', desc: 'ALICE-PRIVATE' })
        install([a])
        clearConversationGrants('c-t6c')
        const run = startRun(a, { grantKey: { conversationId: 'c-t6c', assistantId: 'as-1', readsEpoch: '' }, asker: async () => 'conversation' })
        expect(textOf(await readInfo(run, a.chaId))).toBe(PRIVATE)
        expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ dec: 'deny', src: 'dialog' }))
        expect(h.audit).not.toHaveBeenCalledWith(expect.objectContaining({ dec: 'session' }))
        expect([...conversationGrantsOf('c-t6c', 'as-1', '')]).toEqual([])
    })
})

describe('E9-T12 the audit names the width of the grant', () => {
    test('a conversation grant is audited session, a run grant once, both from the dialog', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob' })
        const c = makeCharacter({ name: 'Cara' })
        install([a, b, c])
        clearConversationGrants('c-t12')
        const run = startRun(a, { grantKey: { conversationId: 'c-t12', assistantId: 'as-1', readsEpoch: '' }, asker: async (question) => (question.id === b.chaId ? 'conversation' : true) })
        await readInfo(run, b.chaId)
        expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ dec: 'session', src: 'dialog', target: { kind: 'character', id: b.chaId } }))
        await readInfo(run, c.chaId)
        expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ dec: 'once', src: 'dialog', target: { kind: 'character', id: c.chaId } }))
        expect([...conversationGrantsOf('c-t12', 'as-1', '')]).toEqual([b.chaId])
    })

    test('a run with no grant key reads the character for the run and audits once, not session', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob', desc: 'BOB-DESC' })
        install([a, b])
        const run = startRun(a, { asker: async () => 'conversation' })
        expect(textOf(await readInfo(run, b.chaId))).toContain('BOB-DESC')
        expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ dec: 'once', src: 'dialog' }))
        expect(h.audit).not.toHaveBeenCalledWith(expect.objectContaining({ dec: 'session' }))
    })
})
