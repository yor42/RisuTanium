/**
 * The app-data client through its tool entry: handler order (registered run, suppressed interceptors, kind, resolve,
 * scope, load), the fixed refusal texts, scope and grants per run, private and cold characters, the chat of the target,
 * the open tool and the audit of refusals. Runs the real client over the pure layer, real run subjects and the real Iris
 * target registry; only the stores, the key vault and the audit sink are doubles.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ audit: vi.fn() }))

vi.mock(import('src/ts/stores.svelte'), () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))
// A run with a grant key reads the permission file: an empty store.
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => ({ capabilities: { conditionalWrites: false }, read: async () => ({ bytes: null, version: null }) }) }))
vi.mock('../../toolAudit', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../toolAudit')>()), appendAudit: h.audit }))

import { DBState } from 'src/ts/stores.svelte'
import { newToolLoop } from 'src/ts/process/request/toolLoop'
import { suppressInterceptorsFor } from 'src/ts/process/request/interceptorSuppression'
import { irisTargetFromSubject, irisTargetOf, registerIrisTarget } from 'src/ts/iris/irisTarget'
import { coldStorageHeader } from 'src/ts/process/coldstorageData'
import { AppDataClient, APPDATA_TOOLS } from '../appDataClient'
import { CHAT_NOT_LOADED, NOT_LOADED, PRIVATE, REFUSAL, SCOPE, UNAVAILABLE } from '../appDataRun'
import { registerAppDataRun } from '../appDataRun'
import type { Slot } from '../appDataAdmit'
import { coldReader, makeCharacter, makeChat, stubOf } from './fixtures'
import { install, resultOf, startRun, subjectOf, textOf } from './clientFixtures'

const client = new AppDataClient()

function group(): Slot {
    return { ...makeCharacter({ name: 'Grp' }), type: 'group' } as unknown as Slot
}

beforeEach(() => {
    h.audit.mockReset()
})

describe('T-REG1 a call needs a registered run that skips interceptors', () => {
    const calls: Array<[string, Record<string, unknown>]> = [
        ['app_list', { kind: 'character' }],
        ['app_search', { query: 'a' }],
        ['app_read', { kind: 'character', id: 'x', part: 'info' }],
        ['app_read_chat', {}],
        ['app_read_settings', {}],
        ['app_open_character', { id: 'x' }],
    ]

    test.each(calls)('%s is refused without a registration, without suppression and without a loop', async (tool, args) => {
        const a = makeCharacter({ name: 'Alice' })
        install([a])
        // Unregistered, though its signal is marked as a real run's is.
        const marked = new AbortController()
        suppressInterceptorsFor(marked.signal)
        const unregistered = newToolLoop(marked.signal)
        expect(textOf(await client.callTool(tool, args, { subject: subjectOf(a), toolLoop: unregistered }))).toBe(UNAVAILABLE)
        // Registered, but its signal was never marked: the plugin interceptors would still see its requests.
        const loop = newToolLoop(new AbortController().signal)
        registerAppDataRun(loop, { target: irisTargetFromSubject(subjectOf(a)) })
        expect(textOf(await client.callTool(tool, args, { subject: subjectOf(a), toolLoop: loop }))).toBe(UNAVAILABLE)
        // The user's own call (the Playground) carries no loop at all.
        expect(textOf(await client.callTool(tool, args, { subject: subjectOf(a) }))).toBe(UNAVAILABLE)
        expect(textOf(await client.callTool(tool, args))).toBe(UNAVAILABLE)
        expect(await client.callTool(tool, args, { subject: subjectOf(a), toolLoop: startRun(a).toolLoop })).not.toEqual([{ type: 'text', text: UNAVAILABLE }])
    })

    test('the client lists no tool; a run offers them only through the flag of advertisedFor', async () => {
        expect(await client.getToolList()).toEqual([])
        expect(APPDATA_TOOLS.map((tool) => tool.name)).toEqual(['app_list', 'app_search', 'app_read', 'app_read_chat', 'app_read_settings', 'app_open_character'])
    })
})

describe('T-LIST1 and T-KIND1', () => {
    test('T-LIST1 the list shows every listable character regardless of scope, by name and id only', async () => {
        const a = makeCharacter({ name: 'Alice', desc: 'ALICE-DESC' })
        const b = makeCharacter({ name: 'Bob', desc: 'BOB-DESC-SECRET' })
        const c = makeCharacter({ name: 'Cy', trashTime: 5 })
        install([a, b, c, group()])
        const out = await client.callTool('app_list', { kind: 'character' }, startRun(a))
        expect(resultOf(out)).toEqual({
            items: [{ kind: 'character', id: a.chaId, name: 'Alice' }, { kind: 'character', id: b.chaId, name: 'Bob' }],
            next: null,
        })
        expect(textOf(out)).not.toContain('BOB-DESC-SECRET')
        expect(textOf(out)).not.toContain('Cy')
        const filtered = resultOf(await client.callTool('app_list', { kind: 'character', query: 'BO' }, startRun(a)))
        expect(filtered.items).toEqual([{ kind: 'character', id: b.chaId, name: 'Bob' }])
    })

    test('T-KIND1 a kind that is not character, module or preset is refused with the single refusal on list and read', async () => {
        const a = makeCharacter({ name: 'Alice' })
        install([a], { modules: [{ id: 'mod-1', name: 'Mod' }], botPresets: [{ name: 'preset', id: 'p1' }] })
        const run = startRun(a)
        for (const kind of ['Character', '', 5, undefined]) {
            expect(textOf(await client.callTool('app_list', { kind }, run)), String(kind)).toBe(REFUSAL)
            expect(textOf(await client.callTool('app_read', { kind, id: a.chaId, part: 'info' }, run)), String(kind)).toBe(REFUSAL)
        }
    })
})

describe('T-REF1 and T-REF2 one refusal for what is not listable, the scope text for what is', () => {
    test('T-REF1 an unknown, trashed, group or duplicate-chaId character gets the same refusal on every item tool and is never asked about', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const trashed = makeCharacter({ name: 'Trashed', trashTime: 5 })
        const dup1 = makeCharacter({ name: 'Dup', chaId: 'dup' })
        const dup2 = makeCharacter({ name: 'Dup2', chaId: 'dup' })
        const grp = group()
        install([a, trashed, grp, dup1, dup2])
        const asker = vi.fn(async () => true)
        const run = startRun(a, { asker })
        for (const given of ['Nobody', 'missing-id', 'Trashed', trashed.chaId, 'Grp', grp.chaId, 'dup', 'Dup', 'Dup2', 42, '', undefined]) {
            expect(textOf(await client.callTool('app_read', { kind: 'character', id: given, part: 'info' }, run)), String(given)).toBe(REFUSAL)
            expect(textOf(await client.callTool('app_open_character', { id: given }, run)), String(given)).toBe(REFUSAL)
        }
        expect(asker).not.toHaveBeenCalled()
        expect(irisTargetOf(run)?.kind).toBe('character')
    })

    test('T-REF2 a listable character outside the scope gets the scope text and no content; a declining asker changes nothing', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob', desc: 'BOB-DESC-SECRET' })
        install([a, b])
        const plain = startRun(a)
        for (const tool of ['app_read', 'app_open_character']) {
            const out = textOf(await client.callTool(tool, { kind: 'character', id: 'Bob', part: 'info' }, plain))
            expect(out, tool).toBe(SCOPE)
        }
        expect(irisTargetOf(plain)?.kind).toBe('character')
        const asker = vi.fn(async () => false)
        const declining = startRun(a, { asker })
        expect(textOf(await client.callTool('app_open_character', { id: b.chaId }, declining))).toBe(SCOPE)
        expect(asker).toHaveBeenCalledWith({ kind: 'character', id: b.chaId, name: 'Bob' })
        expect(irisTargetOf(declining)?.kind).toBe('character')
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: b.chaId, part: 'info' }, declining))).toBe(SCOPE)
    })

    test('several listable characters outside the scope with one name are not asked about: the ids are listed instead', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const t1 = makeCharacter({ name: 'Twin' })
        const t2 = makeCharacter({ name: 'Twin' })
        install([a, t1, t2])
        const asker = vi.fn(async () => true)
        const out = textOf(await client.callTool('app_open_character', { id: 'Twin' }, startRun(a, { asker })))
        expect(out).toContain(t1.chaId)
        expect(out).toContain(t2.chaId)
        expect(asker).not.toHaveBeenCalled()
    })
})

describe('T-SC1..4 scope and grants per run', () => {
    test('T-SC1 the target is readable and another character is not, in read and in search', async () => {
        const a = makeCharacter({ name: 'Alice', desc: 'only-in-alice' })
        const b = makeCharacter({ name: 'Bob', desc: 'only-in-bob' })
        install([a, b])
        const run = startRun(a)
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: 'Alice', part: 'info' }, run))).toContain('only-in-alice')
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: b.chaId, part: 'info' }, run))).toBe(SCOPE)
        const hits = resultOf(await client.callTool('app_search', { query: 'only-in' }, run)).hits as Array<{ id: string }>
        expect(hits.map((hit) => hit.id)).toEqual([a.chaId])
    })

    test('T-SC2 two characters with one name: the in-scope one is read, never the other', async () => {
        const a = makeCharacter({ name: 'Twin', desc: 'desc-of-a' })
        const b = makeCharacter({ name: 'Twin', desc: 'desc-of-b' })
        install([a, b])
        const out = textOf(await client.callTool('app_read', { kind: 'character', id: 'Twin', part: 'info' }, startRun(b)))
        expect(out).toContain('desc-of-b')
        expect(out).not.toContain('desc-of-a')
    })

    test('T-SC3 the asker is asked once for an out-of-scope character, not for one in scope, and a grant widens this run only', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob', desc: 'BOB-DESC' })
        install([a, b])
        const asker = vi.fn(async () => true)
        const run = startRun(a, { asker })
        await client.callTool('app_read', { kind: 'character', id: 'Alice', part: 'info' }, run)
        expect(asker).not.toHaveBeenCalled()
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: 'Bob', part: 'info' }, run))).toContain('BOB-DESC')
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: 'Bob', part: 'info' }, run))).toContain('BOB-DESC')
        expect(asker).toHaveBeenCalledTimes(1)
        expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ dec: 'once', src: 'dialog', target: { kind: 'character', id: b.chaId }, url: 'internal:appdata' }))
        const hits = resultOf(await client.callTool('app_search', { query: 'BOB-DESC' }, run)).hits as Array<{ id: string }>
        expect(hits.map((hit) => hit.id)).toEqual([b.chaId])
    })

    test('T-SC4 a grant of one run is not a grant of another', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob', desc: 'BOB-DESC' })
        install([a, b])
        const first = startRun(a, { asker: async () => true })
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: 'Bob', part: 'info' }, first))).toContain('BOB-DESC')
        const second = startRun(a)
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: 'Bob', part: 'info' }, second))).toBe(SCOPE)
    })

    test('an asker that throws declines', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob' })
        install([a, b])
        const run = startRun(a, { asker: async () => { throw new Error('boom') } })
        expect(textOf(await client.callTool('app_open_character', { id: 'Bob' }, run))).toBe(SCOPE)
    })
})

describe('T-ADM1 admission at each call', () => {
    test('a character granted and then trashed, given a second holder, or turned into a group is refused again', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob', desc: 'BOB-DESC' })
        install([a, b])
        const run = startRun(a, { asker: async () => true })
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: 'Bob', part: 'info' }, run))).toContain('BOB-DESC')
        b.trashTime = 9
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: b.chaId, part: 'info' }, run))).toBe(REFUSAL)
        expect(resultOf(await client.callTool('app_list', { kind: 'character' }, run)).items).toEqual([{ kind: 'character', id: a.chaId, name: 'Alice' }])
        expect(resultOf(await client.callTool('app_search', { query: 'BOB-DESC' }, run)).hits).toEqual([])
        b.trashTime = undefined
        const second = makeCharacter({ name: 'Second', chaId: b.chaId, desc: 'BOB-DESC' })
        DBState.db.characters.push(second)
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: b.chaId, part: 'info' }, run))).toBe(REFUSAL)
        expect(resultOf(await client.callTool('app_search', { query: 'BOB-DESC' }, run)).hits).toEqual([])
    })

    test('a run whose subject is a group reads nothing of its own and asks about everything listable', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const other = makeCharacter({ name: 'Other' })
        install([a, other])
        const run = startRun(a)
        ;(a as unknown as { type: string }).type = 'group'
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: other.chaId, part: 'info' }, run))).toBe(SCOPE)
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: a.chaId, part: 'info' }, run))).toBe(REFUSAL)
        expect(resultOf(await client.callTool('app_search', { query: 'a' }, run)).hits).toEqual([])
    })
})

describe('T-PRIV1 and T-PRIV2 a private character is listable and openable and nothing more', () => {
    const PARTS = ['info', 'greetings', 'creator_notes', 'background', 'lorebook', 'regex', 'scripts']

    test('T-PRIV1 live: with no asker or a no, every part and the chat stay private for the target; the list shows it; open sets the target', async () => {
        const a = makeCharacter({ name: 'Alice', license: 'private', desc: 'PRIVATE-DESC' })
        const b = makeCharacter({ name: 'Bob', license: 'private', desc: 'PRIVATE-DESC-B' })
        install([a, b])
        for (const asker of [undefined, async () => false]) {
            const run = startRun(a, { asker })
            for (const part of PARTS) {
                expect(textOf(await client.callTool('app_read', { kind: 'character', id: a.chaId, part }, run)), part).toBe(PRIVATE)
            }
            expect(textOf(await client.callTool('app_read_chat', {}, run))).toBe(PRIVATE)
            expect((resultOf(await client.callTool('app_list', { kind: 'character' }, run)).items as unknown[]).length).toBe(2)
        }
        const run = startRun(a, { asker: async () => false })
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: b.chaId, part: 'info' }, run))).toBe(SCOPE)
        const opener = startRun(a, { asker: async (question) => question.kind === 'character' })
        expect(resultOf(await client.callTool('app_open_character', { id: b.chaId }, opener)).opened).toMatchObject({ id: b.chaId, name: 'Bob' })
        expect(irisTargetOf(opener)).toEqual({ kind: 'character-id', chaId: b.chaId })
        expect(textOf(await client.callTool('app_read_chat', {}, opener))).toBe(PRIVATE)
    })

    test('T-PRIV1 yes: a confirmed private target reads its content and chat', async () => {
        const a = makeCharacter({ name: 'Alice', license: 'private', desc: 'PRIVATE-DESC' })
        install([a])
        const run = startRun(a, { asker: async () => true })
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: a.chaId, part: 'info' }, run))).toContain('PRIVATE-DESC')
        expect(resultOf(await client.callTool('app_read_chat', {}, run)).total).toBe(1)
    })

    test('T-PRIV1 cold: the licence of the loaded copy decides, since a stub carries none', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const full = makeCharacter({ name: 'Bob', license: 'private', desc: 'PRIVATE-DESC' })
        const stub = stubOf(full)
        expect(stub.license).toBeUndefined()
        install([a, stub])
        const reader = coldReader([full])
        const cold = new AppDataClient({ readCold: reader.read })
        const run = startRun(a, { asker: async (question) => question.kind === 'character' })
        expect(textOf(await cold.callTool('app_read', { kind: 'character', id: full.chaId, part: 'info' }, run))).toBe(PRIVATE)
        await cold.callTool('app_open_character', { id: full.chaId }, run)
        expect(textOf(await cold.callTool('app_read_chat', {}, run))).toBe(PRIVATE)
        expect(reader.reads.length).toBe(2)
    })

    test('T-PRIV2 a query found only in an in-scope private character gives no hit and no marker', async () => {
        const a = makeCharacter({
            name: 'Alice', license: 'private', desc: 'needle-desc',
            globalLore: [{ key: 'k', comment: 'c', content: 'needle-lore', mode: 'normal', insertorder: 1, alwaysActive: false, secondkey: '', selective: false }],
            triggerscript: [{ comment: 'needle-script', type: 'manual', conditions: [], effect: [], lowLevelAccess: false }],
        })
        install([a])
        const out = resultOf(await client.callTool('app_search', { query: 'needle' }, startRun(a)))
        expect(out).toEqual({ hits: [], next: null })
    })
})

describe('T-COLD1 no read without admission', () => {
    test('an out-of-scope cold character is never read, by read, open or search; an in-scope one is read once per call', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob', desc: 'cold-needle' })
        const stub = stubOf(b)
        install([a, stub])
        const reader = coldReader([b])
        const cold = new AppDataClient({ readCold: reader.read })
        const run = startRun(a)
        await cold.callTool('app_read', { kind: 'character', id: 'Bob', part: 'info' }, run)
        await cold.callTool('app_open_character', { id: 'Bob' }, run)
        await cold.callTool('app_search', { query: 'cold-needle' }, run)
        await cold.callTool('app_list', { kind: 'character' }, run)
        expect(reader.reads).toEqual([])
        const granted = startRun(a, { asker: async () => true })
        expect(textOf(await cold.callTool('app_read', { kind: 'character', id: 'Bob', part: 'info' }, granted))).toContain('cold-needle')
        expect(reader.reads).toEqual([b.chaId])
    })

    test('a cold copy that cannot be read is reported as not loaded, and the slot stays the stub', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob' })
        const stub = stubOf(b)
        install([a, stub])
        const cold = new AppDataClient({ readCold: async () => ({ status: 'missing' }) })
        const run = startRun(a, { asker: async () => true })
        expect(textOf(await cold.callTool('app_read', { kind: 'character', id: 'Bob', part: 'info' }, run))).toBe(NOT_LOADED)
        expect(DBState.db.characters[1]).toBe(stub)
        const search = resultOf(await cold.callTool('app_search', { query: 'zzz-unmatched' }, run))
        expect(search.hits).toEqual([{ kind: 'character', id: b.chaId, notLoaded: true }])
    })
})

describe('T-CHAT1 and T-CHAT2 the chat follows the target', () => {
    test('T-CHAT1 a run on chat 0 reads chat 0 although the character shows chat 1', async () => {
        const a = makeCharacter({ name: 'Alice', chats: [makeChat(['zero-first', 'zero-second']), makeChat(['one-first'])], chatPage: 1 })
        install([a])
        const run = startRun(a, { chatIndex: 0 })
        const page = resultOf(await client.callTool('app_read_chat', {}, run)) as { entries: Array<{ index: number, role: string, preview: string }>, total: number, next: number | null }
        expect(page.entries.map((entry) => [entry.index, entry.preview])).toEqual([[1, 'zero-second'], [0, 'zero-first']])
        expect(page.total).toBe(2)
        expect(page.next).toBeNull()
        const one = resultOf(await client.callTool('app_read_chat', { index: 0 }, run))
        expect(one).toMatchObject({ index: 0, text: 'zero-first', next: null, total: 10 })
    })

    test('T-CHAT2 a chat that is still a cold pointer is refused, and nothing is loaded for it', async () => {
        const pointer = makeChat([`${coldStorageHeader}some-key`])
        const a = makeCharacter({ name: 'Alice', chats: [pointer] })
        install([a])
        expect(textOf(await client.callTool('app_read_chat', {}, startRun(a)))).toBe(CHAT_NOT_LOADED)
        expect(pointer.message[0].data).toBe(`${coldStorageHeader}some-key`)
    })

    test('a run with no target, or an index past the chat, gets a refusal', async () => {
        const a = makeCharacter({ name: 'Alice' })
        install([a])
        const run = startRun(a)
        expect(textOf(await client.callTool('app_read_chat', { index: 99 }, run))).toBe('Error: there is no such entry.')
        const targetless = startRun(a)
        registerIrisTarget(targetless.toolLoop, null)
        expect(textOf(await client.callTool('app_read_chat', {}, targetless))).toBe(REFUSAL)
    })
})

describe('T-TGT1..3 the open tool moves the target and nothing else', () => {
    test('T-TGT1 opening a granted character registers a frozen id target; opening the initial one restores the subject target', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob', chats: [makeChat(['bob-says'])] })
        install([a, b])
        const run = startRun(a, { asker: async () => true })
        const initial = irisTargetOf(run)
        expect(await client.callTool('app_open_character', { id: 'Bob' }, run)).toBeDefined()
        const moved = irisTargetOf(run)
        expect(moved).toEqual({ kind: 'character-id', chaId: b.chaId })
        expect(Object.isFrozen(moved)).toBe(true)
        const chat = resultOf(await client.callTool('app_read_chat', {}, run)) as { entries: Array<{ preview: string }> }
        expect(chat.entries.map((entry) => entry.preview)).toEqual(['bob-says'])
        await client.callTool('app_open_character', { id: 'Alice' }, run)
        expect(irisTargetOf(run)).toBe(initial)
    })

    test('T-TGT2 a target that is trashed, held twice, a group or cold is read as refused or from a copy, never from a stale object', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob', chats: [makeChat(['bob-says'])] })
        install([a, b])
        const run = startRun(a, { asker: async () => true })
        await client.callTool('app_open_character', { id: 'Bob' }, run)
        b.trashTime = 4
        expect(textOf(await client.callTool('app_read_chat', {}, run))).toBe(REFUSAL)
        b.trashTime = undefined
        const twin = makeCharacter({ name: 'Twin', chaId: b.chaId })
        DBState.db.characters.push(twin)
        expect(textOf(await client.callTool('app_read_chat', {}, run))).toBe(REFUSAL)
        DBState.db.characters.pop()
        const asGroup = b as unknown as { type: string }
        asGroup.type = 'group'
        expect(textOf(await client.callTool('app_read_chat', {}, run))).toBe(REFUSAL)
        asGroup.type = 'character'
        // Cold: the slot is a stub and the chat comes from the independent copy.
        const stub = stubOf(b)
        DBState.db.characters[1] = stub
        const reader = coldReader([b])
        const cold = new AppDataClient({ readCold: reader.read })
        const page = resultOf(await cold.callTool('app_read_chat', {}, run)) as { entries: Array<{ preview: string }> }
        expect(page.entries.map((entry) => entry.preview)).toEqual(['bob-says'])
        expect(DBState.db.characters[1]).toBe(stub)
    })

    test('T-TGT3 re-opening the current target is a no-op: the registered object and the audit stay as they are', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob' })
        install([a, b])
        const run = startRun(a, { asker: async () => true })
        const initial = irisTargetOf(run)
        await client.callTool('app_open_character', { id: a.chaId }, run)
        expect(irisTargetOf(run)).toBe(initial)
        await client.callTool('app_open_character', { id: 'Bob' }, run)
        const opened = irisTargetOf(run)
        h.audit.mockClear()
        await client.callTool('app_open_character', { id: b.chaId }, run)
        expect(irisTargetOf(run)).toBe(opened)
        expect(h.audit).not.toHaveBeenCalled()
        expect(textOf(await client.callTool('app_open_character', { id: 'Alice' }, run))).toContain('Alice')
    })

    test('the open tool never touches the database or the selection', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob' })
        install([a, b])
        const before = JSON.stringify(DBState.db)
        const run = startRun(a, { asker: async () => true })
        await client.callTool('app_open_character', { id: 'Bob' }, run)
        expect(JSON.stringify(DBState.db)).toBe(before)
        expect(irisTargetFromSubject(subjectOf(a)).kind).toBe('character')
    })
})

describe('T-AUD2 refusals are audited once per run and character', () => {
    test('the scope refusal of one character is one entry per run, and a second run adds its own', async () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob', desc: 'BOB-DESC' })
        install([a, b])
        const first = startRun(a)
        await client.callTool('app_read', { kind: 'character', id: 'Bob', part: 'info' }, first)
        await client.callTool('app_read', { kind: 'character', id: 'Bob', part: 'lorebook' }, first)
        await client.callTool('app_open_character', { id: 'Bob' }, first)
        expect(h.audit).toHaveBeenCalledTimes(1)
        expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ dec: 'refused', url: 'internal:appdata', target: { kind: 'character', id: b.chaId } }))
        await client.callTool('app_read', { kind: 'character', id: 'Bob', part: 'info' }, startRun(a))
        expect(h.audit).toHaveBeenCalledTimes(2)
        // The entry names kind and id only: no name, no argument, no content.
        const logged = JSON.stringify(h.audit.mock.calls.map(([input]) => ({ ...input, toolLoop: undefined })))
        expect(logged).not.toContain('BOB-DESC')
        expect(logged).not.toContain('Bob')
    })

    test('a call that is not refused writes no refusal entry', async () => {
        const a = makeCharacter({ name: 'Alice' })
        install([a])
        await client.callTool('app_read', { kind: 'character', id: 'Alice', part: 'info' }, startRun(a))
        expect(h.audit).not.toHaveBeenCalled()
    })
})

describe('R12 (CG) a target opened under a permission stays readable while it stands', () => {
    test.each([
        ['for this reply', true as const],
        ['for this conversation', 'conversation' as const],
    ])('opened %s, then read and read again with no further question', async (_name, answer) => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob', desc: 'BOB-DESC' })
        install([a, b])
        const asker = vi.fn(async () => answer)
        const run = startRun(a, { asker, grantKey: { conversationId: `c-r12-${answer}`, assistantId: 'as-r12', readsEpoch: '' } })
        await client.callTool('app_open_character', { id: 'Bob' }, run)
        expect(resultOf(await client.callTool('app_read_chat', {}, run)).total).toBe(1)
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: b.chaId, part: 'info' }, run))).toContain('BOB-DESC')
        expect(asker).toHaveBeenCalledTimes(1)
    })
})
