/**
 * The private-character confirm and the revocation of an app-data run, through the client's tool entry. A private card's
 * content, chat and attached modules are read only after the user confirmed that card in this run; a switch that went off
 * revokes the run for good. Runs the real client over the pure layer and the real run registry; only the stores, the key
 * vault and the audit sink are doubles.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ audit: vi.fn(), toast: vi.fn(), store: null as import('src/ts/storage/store/contract').ByteStore | null }))

vi.mock(import('src/ts/stores.svelte'), () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))
vi.mock('../../toolAudit', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../toolAudit')>()), appendAudit: h.audit }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alert', () => ({ alertToast: h.toast }))

import { AppDataClient } from '../appDataClient'
import { PRIVATE, REFUSAL, SCOPE, UNAVAILABLE, type AppDataQuestion } from '../appDataRun'
import { clearConversationGrants, conversationGrantsOf, recordConversationGrant } from '../appDataSessionGrants'
import { addReadGrant, APPDATA_READ_GRANTS_KEY, forgetAssistantReadGrants, readGrantsOf, removeReadGrant, resetReadGrantsForTests } from '../appDataReadGrants'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { CONNECTION_KEY, coldReader, makeCharacter, stubOf } from './fixtures'
import { install, resultOf, startRun, textOf } from './clientFixtures'
import { makeModule } from './moduleFixtures'

const client = new AppDataClient()
const readInfo = (run: ReturnType<typeof startRun>, id: string, kind = 'character') => client.callTool('app_read', { kind, id, part: 'info' }, run)

let store: MemoryByteStore

beforeEach(() => {
    h.audit.mockReset()
    h.toast.mockReset()
    store = createMemoryByteStore()
    h.store = store
    resetReadGrantsForTests()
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

/*
 * The remembered permissions, over the real store module and a memory byte store. (NR) = new rule with no base behavior
 * to reproduce; the permission is read afresh from the file before every call.
 */
const KEY_A = { conversationId: 'c-mem', assistantId: 'as-mem', readsEpoch: 'e1' }

/** Writes the file as another page of the server does: no count is raised on this page. */
const writeFileAsAnotherPage = (assistants: Record<string, unknown>): void => {
    store.files.set(APPDATA_READ_GRANTS_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, assistants })))
}

const savedIds = async (): Promise<string[]> => [...(await readGrantsOf(KEY_A.assistantId, KEY_A.readsEpoch)).entries.keys()]

const rowsOf = (dec: string): unknown[] => h.audit.mock.calls.map((call) => call[0] as { dec: string }).filter((row) => row.dec === dec)

function world(bob: Partial<Parameters<typeof makeCharacter>[0]> = {}) {
    const alice = makeCharacter({ name: 'Alice' })
    const bobby = makeCharacter({ name: 'Bob', desc: 'BOB-DESC', ...bob })
    install([alice, bobby])
    return { alice, bob: bobby }
}

/** An asker that gives the next of `answers`, then no. */
function scripted(answers: Array<boolean | 'conversation' | 'always' | 'auto'>) {
    const questions: AppDataQuestion[] = []
    return { questions, asker: async (question: AppDataQuestion) => { questions.push(question); return answers.shift() ?? false } }
}

describe('R1 (NR) always saves the permission, and a removal ends it in the run that saved it', () => {
    test('removed through the list, and removed by a write of another page', async () => {
        const { alice, bob } = world()
        const { questions, asker } = scripted(['always', 'always'])
        const run = startRun(alice, { grantKey: KEY_A, asker })
        expect(textOf(await readInfo(run, bob.chaId))).toContain('BOB-DESC')
        expect(await savedIds()).toEqual([bob.chaId])
        expect(textOf(await readInfo(run, bob.chaId))).toContain('BOB-DESC')
        expect(questions).toHaveLength(1)
        expect(questions[0]).toMatchObject({ kind: 'character', rememberable: true })

        await removeReadGrant(KEY_A.assistantId, bob.chaId)
        expect(textOf(await readInfo(run, bob.chaId))).toContain('BOB-DESC')
        expect(questions).toHaveLength(2)

        writeFileAsAnotherPage({})
        expect(textOf(await readInfo(run, bob.chaId))).toBe(SCOPE)
        expect(questions).toHaveLength(3)
    })

    test('a second conversation of the same assistant reads unasked, another assistant asks', async () => {
        const { alice, bob } = world()
        await addReadGrant(KEY_A.assistantId, bob.chaId, KEY_A.readsEpoch)
        const other = startRun(alice, { grantKey: { ...KEY_A, conversationId: 'c-other' }, asker: async () => false })
        expect(textOf(await readInfo(other, bob.chaId))).toContain('BOB-DESC')
        const stranger = startRun(alice, { grantKey: { ...KEY_A, assistantId: 'as-other' }, asker: async () => false })
        expect(textOf(await readInfo(stranger, bob.chaId))).toBe(SCOPE)
    })
})

describe('R2 (NR) a save that fails gives this run only', () => {
    test('the character is read once, audited once, a toast says so and a second run asks', async () => {
        const { alice, bob } = world()
        store.failWrite = () => new Error('full')
        vi.spyOn(console, 'error').mockImplementation(() => { })
        const run = startRun(alice, { grantKey: KEY_A, asker: async () => 'always' })
        expect(textOf(await readInfo(run, bob.chaId))).toContain('BOB-DESC')
        expect(h.toast).toHaveBeenCalledTimes(1)
        expect(rowsOf('once')).toHaveLength(1)
        expect(rowsOf('always')).toHaveLength(0)
        const second = scripted([false])
        expect(textOf(await readInfo(startRun(alice, { grantKey: KEY_A, asker: second.asker }), bob.chaId))).toBe(SCOPE)
        expect(second.questions).toHaveLength(1)
    })
})

describe('R3 and R9 (NR) a remembered entry is never the private yes', () => {
    test('R3 a private character with an entry asks the private question in each of two runs', async () => {
        const { alice, bob } = world({ license: 'private' })
        await addReadGrant(KEY_A.assistantId, bob.chaId, KEY_A.readsEpoch)
        for (let at = 0; at < 2; at++) {
            const { questions, asker } = scripted([true])
            expect(textOf(await readInfo(startRun(alice, { grantKey: KEY_A, asker }), bob.chaId))).toContain('BOB-DESC')
            expect(questions.map((question) => question.kind)).toEqual(['private-character'])
        }
    })

    test('R9 an entry made while Bob was not private: once marked private a no leaves him unread and search gives no hit', async () => {
        const { alice, bob } = world({ desc: 'needle-bob' })
        await addReadGrant(KEY_A.assistantId, bob.chaId, KEY_A.readsEpoch)
        bob.license = 'private'
        const { questions, asker } = scripted([false])
        const run = startRun(alice, { grantKey: KEY_A, asker })
        expect(textOf(await readInfo(run, bob.chaId))).toBe(PRIVATE)
        expect(questions.map((question) => question.kind)).toEqual(['private-character'])
        expect(textOf(await client.callTool('app_search', { query: 'needle' }, run))).not.toContain('needle-bob')
    })
})

describe('R4 (NR) abort and switch-off around the save', () => {
    test('an abort or a switch off before the answer saves nothing', async () => {
        const { alice, bob } = world()
        const controller = new AbortController()
        const aborted = startRun(alice, { grantKey: KEY_A, controller, asker: async () => { controller.abort(); return 'always' } })
        expect(textOf(await readInfo(aborted, bob.chaId))).toBe(SCOPE)
        let on = true
        const off = startRun(alice, { grantKey: KEY_A, allowed: () => on, asker: async () => { on = false; return 'always' } })
        expect(textOf(await readInfo(off, bob.chaId))).toBe(SCOPE)
        expect(await savedIds()).toEqual([])
    })

    test('a switch off while the save runs is refused and leaves no entry', async () => {
        const { alice, bob } = world()
        let on = true
        const inner = store.write.bind(store)
        let release = (): void => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        let arrived = (): void => { }
        const writing = new Promise<void>((resolve) => { arrived = resolve })
        let held = false
        store.write = async (key, bytes, condition) => {
            if (!held) {
                held = true
                arrived()
                await gate
            }
            return await inner(key, bytes, condition)
        }
        const run = startRun(alice, { grantKey: KEY_A, allowed: () => on, asker: async () => 'always' })
        const reading = readInfo(run, bob.chaId)
        await writing
        on = false
        const forgetting = forgetAssistantReadGrants(KEY_A.assistantId)
        release()
        expect(textOf(await reading)).toBe(SCOPE)
        await forgetting
        expect(await savedIds()).toEqual([])
    })
})

describe('R5 (NR) the audit of a remembered permission', () => {
    test('always once when saved, covered once per run and character, revoked when removed', async () => {
        const { alice, bob } = world()
        const saving = startRun(alice, { grantKey: KEY_A, asker: async () => 'always' })
        await readInfo(saving, bob.chaId)
        await readInfo(saving, bob.chaId)
        expect(rowsOf('always')).toEqual([expect.objectContaining({ src: 'dialog', target: { kind: 'character', id: bob.chaId } })])
        expect(rowsOf('covered')).toHaveLength(0)
        const later = startRun(alice, { grantKey: KEY_A, asker: async () => false })
        await readInfo(later, bob.chaId)
        await readInfo(later, bob.chaId)
        expect(rowsOf('covered')).toEqual([expect.objectContaining({ src: 'grant', target: { kind: 'character', id: bob.chaId } })])
        await removeReadGrant(KEY_A.assistantId, bob.chaId)
        expect(rowsOf('revoked')).toEqual([expect.objectContaining({ src: 'settings', target: { kind: 'character', id: bob.chaId } })])
    })
})

describe('R8 (NR) a loaded private character is not rememberable', () => {
    test('an always answer to its question saves nothing', async () => {
        const { alice, bob } = world({ license: 'private' })
        const { questions, asker } = scripted(['always', true])
        const run = startRun(alice, { grantKey: KEY_A, asker })
        expect(textOf(await readInfo(run, bob.chaId))).toBe(SCOPE)
        expect(questions[0]).not.toHaveProperty('rememberable')
        expect(await savedIds()).toEqual([])
    })

    test('a stub that is not loaded is rememberable, and its private question follows', async () => {
        const alice = makeCharacter({ name: 'Alice' })
        const full = makeCharacter({ name: 'Bob', license: 'private', desc: 'PRIVATE-COLD' })
        install([alice, stubOf(full)])
        const cold = new AppDataClient({ readCold: coldReader([full]).read })
        const { questions, asker } = scripted(['always', true])
        const run = startRun(alice, { grantKey: KEY_A, asker })
        expect(textOf(await cold.callTool('app_read', { kind: 'character', id: full.chaId, part: 'info' }, run))).toContain('PRIVATE-COLD')
        expect(questions.map((question) => [question.kind, question.rememberable])).toEqual([['character', true], ['private-character', undefined]])
        expect(await savedIds()).toEqual([full.chaId])
    })
})

describe('R10 (NR) a target opened only through a permission ends with it', () => {
    test.each([
        ['removed through the list', async (chaId: string) => { await removeReadGrant(KEY_A.assistantId, chaId) }],
        ['removed by a write of another page', async () => { writeFileAsAnotherPage({}) }],
    ])('%s: Bob, his modules and his chat are asked or refused, and the open character still reads', async (_name, remove) => {
        const alice = makeCharacter({ name: 'Alice', desc: 'ALICE-DESC' })
        const bob = makeCharacter({ name: 'Bob', desc: 'BOB-DESC', modules: ['m-b'] })
        install([alice, bob], { modules: [makeModule({ id: 'm-b', name: 'Beta' })] })
        await addReadGrant(KEY_A.assistantId, bob.chaId, KEY_A.readsEpoch)
        const { questions, asker } = scripted([])
        const run = startRun(alice, { grantKey: KEY_A, asker })
        await client.callTool('app_open_character', { id: bob.chaId }, run)
        expect(textOf(await readInfo(run, 'm-b', 'module'))).toContain('name: Beta')
        expect(resultOf(await client.callTool('app_read_chat', {}, run)).total).toBe(1)
        expect(questions).toHaveLength(0)

        await remove(bob.chaId)
        expect(textOf(await readInfo(run, 'm-b', 'module'))).not.toContain('name: Beta')
        expect(textOf(await client.callTool('app_read_chat', {}, run))).not.toContain('total')
        expect(textOf(await readInfo(run, bob.chaId))).toBe(SCOPE)
        expect(questions).toHaveLength(1)
        expect(textOf(await readInfo(run, alice.chaId))).toContain('ALICE-DESC')
    })
})

describe('R11 (NR) a removal ends the permissions for this reply and for a conversation too', () => {
    test.each([['the write lands', false], ['the write fails', true]])('%s: both end at the next call, and Carol and another assistant keep theirs', async (_name, fails) => {
        const alice = makeCharacter({ name: 'Alice' })
        const bob = makeCharacter({ name: 'Bob', desc: 'BOB-DESC' })
        const carol = makeCharacter({ name: 'Carol', desc: 'CAROL-DESC' })
        install([alice, bob, carol])
        clearConversationGrants('c-r11')
        clearConversationGrants('c-r11-other')
        const reply = startRun(alice, { grantKey: KEY_A, asker: scripted([true, true]).asker })
        await readInfo(reply, bob.chaId)
        await readInfo(reply, carol.chaId)
        const conversation = startRun(alice, { grantKey: { ...KEY_A, conversationId: 'c-r11' }, asker: scripted(['conversation']).asker })
        await readInfo(conversation, bob.chaId)
        recordConversationGrant('c-r11', KEY_A.assistantId, carol.chaId, KEY_A.readsEpoch)
        recordConversationGrant('c-r11-other', 'as-other', bob.chaId, KEY_A.readsEpoch)

        if (fails) {
            await addReadGrant(KEY_A.assistantId, bob.chaId, KEY_A.readsEpoch)
            vi.spyOn(console, 'error').mockImplementation(() => { })
            store.failWrite = () => new Error('full')
            expect(await removeReadGrant(KEY_A.assistantId, bob.chaId)).toBe(false)
            // The entry that could not be removed is left out of this check: only the permissions of the page are.
            writeFileAsAnotherPage({})
        } else {
            await removeReadGrant(KEY_A.assistantId, bob.chaId)
        }
        expect(textOf(await readInfo(reply, bob.chaId))).toBe(SCOPE)
        expect(textOf(await readInfo(conversation, bob.chaId))).toBe(SCOPE)
        expect(textOf(await readInfo(reply, carol.chaId))).toContain('CAROL-DESC')
        expect(textOf(await readInfo(conversation, carol.chaId))).toContain('CAROL-DESC')
        expect([...conversationGrantsOf('c-r11-other', 'as-other', KEY_A.readsEpoch)]).toEqual([bob.chaId])
    })
})

describe('the auto-approve choice answers while it is on', () => {
    test('an opened private character stays readable, chat included, and is asked about again once the choice is off', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob', license: 'private', desc: 'BOB-PRIVATE' })
        install([a, b])
        let auto = true
        const kinds: string[] = []
        const run = startRun(a, { autoApproved: async () => auto, asker: async (question) => { kinds.push(question.kind); return auto ? 'auto' : false } })
        expect(textOf(await client.callTool('app_open_character', { id: b.chaId }, run))).toContain('opened')
        expect(resultOf(await client.callTool('app_read_chat', {}, run)).total).toBe(1)
        expect(resultOf(await client.callTool('app_read_chat', {}, run)).total).toBe(1)
        expect(textOf(await readInfo(run, b.chaId))).toContain('BOB-PRIVATE')
        expect(kinds).toEqual(['character', 'private-character'])
        expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ dec: 'auto', src: 'settings', target: { kind: 'character', id: b.chaId } }))

        auto = false
        expect(textOf(await client.callTool('app_read_chat', {}, run))).toBe(REFUSAL)
        expect(textOf(await readInfo(run, b.chaId))).toBe(SCOPE)
        expect(kinds).toEqual(['character', 'private-character', 'character'])
    })

    test('a yes the user gave for this reply is not ended by the choice going off', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob', desc: 'BOB-DESC' })
        install([a, b])
        const run = startRun(a, { autoApproved: async () => false, asker: async () => true })
        expect(textOf(await readInfo(run, b.chaId))).toContain('BOB-DESC')
        expect(textOf(await readInfo(run, b.chaId))).toContain('BOB-DESC')
    })
})
