// @vitest-environment jsdom
/**
 * The tools of a run nobody watches (a schedule's), through the real Iris and app-data clients, the real card sink and real
 * store2 placeholders: which characters it may read, how a refused or private read is reported, what a delete names, how
 * many suggestions it may make and what its tool texts say. Only the database store, the stores of the permission file,
 * the key vault and the change log are doubles.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({ audit: vi.fn(), grants: null as import('src/ts/storage/store/contract').ByteStore | null }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return { DBState: state, selectedCharID: writable(-1), selIdState: { selId: 0 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.grants }))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))
vi.mock('src/ts/process/mcp/toolAudit', async (importOriginal) => ({ ...(await importOriginal<object>()), appendAudit: h.audit }))

import { DBState, selIdState } from 'src/ts/stores.svelte'
import type { Database } from 'src/ts/storage/database.svelte'
import { resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import { addReadGrant, APPDATA_READ_GRANTS_KEY } from 'src/ts/process/mcp/appdata/appDataReadGrants'
import { clearConversationGrants, recordConversationGrant } from 'src/ts/process/mcp/appdata/appDataSessionGrants'
import { grantOnce, PRIVATE, registerAppDataRun, SCOPE, UNATTENDED_PRIVATE, UNATTENDED_SCOPE } from 'src/ts/process/mcp/appdata/appDataRun'
import { hybridIrisTools } from 'src/ts/process/mcp/irisclient'
import { unattendedSchema, unattendedText } from '../irisUnattendedText'
import { newToolLoop } from 'src/ts/process/request/toolLoop'
import { suppressInterceptorsFor } from 'src/ts/process/request/interceptorSuppression'
import { IRIS_CREATE_TOOL, IRIS_DELETE_TOOL, irisCardsMember } from 'src/ts/process/utility/conversations/irisCards'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { createIrisCardSink } from '../irisCardSink'
import { registerIrisProposalSink } from '../irisProposalSink'
import { characterStamp } from '../irisDeleteStamp'
import { ASSISTANT, EPOCH, putBackCharacters, textOf, unattendedRun } from './unattendedKit.test-helpers'
import { AppDataClient } from 'src/ts/process/mcp/appdata/appDataClient'
import { IrisClient } from 'src/ts/process/mcp/irisclient'

type Row = Record<string, unknown>

const mk = (chaId: string, extra: Row = {}): Row => ({
    type: 'character', chaId, name: `Name ${chaId}`, desc: `desc of ${chaId}`, firstMessage: `greeting of ${chaId}`, creatorNotes: '',
    chatPage: 0, chats: [{ id: `${chaId}-chat`, message: [{ role: 'char', data: `hello from ${chaId}` }], note: '', name: '', localLore: [] }],
    globalLore: [{ key: 'k0', comment: 'E0', content: `lore of ${chaId}`, mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2 }],
    customscript: [], alternateGreetings: [], ...extra,
})

function install(rows: Row[], extra: Row = {}): void {
    DBState.db = {
        characters: rows, modules: [], enabledModules: [], botPresets: [], botPresetsId: 0, temperature: 80, maxContext: 4000, maxResponse: 300,
        personas: [{ id: 'p1', name: 'Me', personaPrompt: 'old persona', note: '', icon: '' }], selectedPersona: 0, username: 'Me', personaPrompt: 'old persona', userNote: '', userIcon: '',
        ...extra,
    } as unknown as Database
}

const allow = async (...chaIds: string[]) => {
    for (const chaId of chaIds) {
        expect(await addReadGrant(ASSISTANT, chaId, EPOCH)).toBe(true)
    }
}

/** The audit rows as (decision, source, target id). */
const audits = () => h.audit.mock.calls.map(([row]) => [row.dec, row.src, row.target?.id])

beforeEach(() => {
    h.audit.mockReset()
    h.grants = createMemoryByteStore()
    selIdState.selId = 0
    install([mk('O'), mk('C')])
})

afterEach(() => {
    resetResidencyForTest()
    clearConversationGrants('page-conversation')
})

describe('T5 which characters an unattended run may read', () => {
    test('a permission given to the page for this conversation and the character open on screen give none; "Always" does', async () => {
        recordConversationGrant('page-conversation', ASSISTANT, 'C', EPOCH)
        const run = unattendedRun()
        for (const chaId of ['O', 'C']) {
            expect(await run.call('app_open_character', { id: chaId }), chaId).toBe(UNATTENDED_SCOPE)
            expect(await run.call('app_read', { kind: 'character', id: chaId, part: 'info' }), chaId).toBe(UNATTENDED_SCOPE)
        }
        expect(await run.call('iris-propose-character-edit', { description: 'x' })).toMatch(/^Error: No character is open/)
        await allow('C')
        expect(await run.call('app_open_character', { id: 'C' })).toContain('"opened"')
        expect(await run.call('app_read', { kind: 'character', id: 'C', part: 'info' })).toContain('desc of C')
        expect(await run.call('app_read', { kind: 'character', id: 'O', part: 'info' })).toBe(UNATTENDED_SCOPE)
    })

    test('a removed permission ends the copy of a placeholder target', async () => {
        await putBackCharacters()
        await allow('C')
        const run = unattendedRun()
        await run.call('app_open_character', { id: 'C' })
        expect(await run.call('iris-read-lorebook-entries', { indexes: [0] })).toContain('lore of C')
        await h.grants!.write(APPDATA_READ_GRANTS_KEY, new TextEncoder().encode('{"v":1,"assistants":{}}'), 'unconditional')
        expect(await run.call('iris-read-lorebook-entries', { indexes: [0] })).not.toContain('lore of C')
        expect(await run.call('iris-propose-character-edit', { description: 'x' })).toMatch(/^Error: /)
        expect(run.held.items()).toEqual([])
    })
})

describe('T6 a refused and a private read are one reported row each', () => {
    test('a character without permission', async () => {
        const run = unattendedRun()
        expect(await run.call('app_read', { kind: 'character', id: 'C', part: 'info' })).toBe(UNATTENDED_SCOPE)
        expect(run.refused).toEqual(['app_read'])
        expect(audits()).toEqual([['refused', 'run', 'C']])
        expect(audits().some(([dec]) => dec === 'deny')).toBe(false)
    })

    test('a private character that is allowed', async () => {
        install([mk('O'), mk('P', { license: 'private', desc: 'PRIVATE-DESC' })])
        await allow('P')
        const run = unattendedRun()
        const text = await run.call('app_read', { kind: 'character', id: 'P', part: 'info' })
        expect(text).toBe(UNATTENDED_PRIVATE)
        expect(run.refused).toEqual(['app_read'])
        expect(audits().filter(([dec]) => dec !== 'covered')).toEqual([['refused', 'run', 'P']])
    })

    test.each([['placeholder', true], ['loaded', false]])('a private %s target is refused by every tool that works on it, with no content', async (_name, placeholder) => {
        install([mk('O'), mk('P', { license: 'private', desc: 'PRIVATE-DESC' })])
        if (placeholder) {
            await putBackCharacters()
        }
        await allow('P')
        const run = unattendedRun()
        expect(await run.call('app_open_character', { id: 'P' })).toContain('"opened"')
        const calls: Array<[string, Row]> = [
            ['iris-read-lorebook-entries', { indexes: [0] }],
            ['iris-read-triggers', {}],
            ['iris-propose-character-edit', { description: 'x' }],
            ['iris-propose-lorebook-edit', { changes: [{ op: 'add', comment: 'n', content: 'c' }] }],
        ]
        for (const [tool, args] of calls) {
            const text = await run.call(tool, args)
            expect(text, tool).toBe(UNATTENDED_PRIVATE)
            expect(text, tool).not.toContain('PRIVATE-DESC')
        }
        expect(run.refused).toEqual(calls.map(([tool]) => tool))
        expect(run.held.items()).toEqual([])
    })

    test('a throwing report changes nothing', async () => {
        const loop = newToolLoop(new AbortController().signal)
        suppressInterceptorsFor(loop.signal)
        registerAppDataRun(loop, { target: null, onRefused: () => { throw new Error('boom') } })
        vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(textOf(await new AppDataClient().callTool('app_read', { kind: 'character', id: 'C', part: 'info' }, { toolLoop: loop }))).toBe(SCOPE)
    })

    test('an attended run without an asker keeps its texts', async () => {
        install([mk('O', { license: 'private' })])
        const loop = newToolLoop(new AbortController().signal)
        suppressInterceptorsFor(loop.signal)
        registerAppDataRun(loop, { target: Object.freeze({ kind: 'character-id' as const, chaId: 'O' }) })
        expect(textOf(await new AppDataClient().callTool('app_read', { kind: 'character', id: 'O', part: 'info' }, { toolLoop: loop }))).toBe(PRIVATE)
    })
})

describe('T7 an unattended delete of a private character is refused', () => {
    test.each([['placeholder', true], ['loaded', false]])('a %s character, named by id or as the current target', async (_name, placeholder) => {
        install([mk('O'), mk('P', { license: 'private' })])
        if (placeholder) {
            await putBackCharacters()
        }
        await allow('P')
        const byId = unattendedRun()
        expect(await byId.call(IRIS_DELETE_TOOL, { id: 'P' })).toMatch(/^Error: .*private/)
        expect(byId.held.items()).toEqual([])
        const current = unattendedRun()
        await current.call('app_open_character', { id: 'P' })
        expect(await current.call(IRIS_DELETE_TOOL, {})).toMatch(/^Error: .*private/)
        expect(current.held.items()).toEqual([])
        expect(current.refused).toEqual([IRIS_DELETE_TOOL])
    })

    test('an attended run is still offered the delete', async () => {
        install([mk('O'), mk('P', { license: 'private' })])
        await putBackCharacters()
        const loop = newToolLoop(new AbortController().signal)
        suppressInterceptorsFor(loop.signal)
        registerAppDataRun(loop, { target: null })
        grantOnce(loop, 'P')
        const held = createIrisCardSink({ limit: 3, storedPending: 0, toolLimits: { delete: 1, create: 1 }, turnBytesLimit: 262144, signal: loop.signal as AbortSignal, allowed: () => true })
        registerIrisProposalSink(loop, held.sink)
        expect(textOf(await new IrisClient().callTool(IRIS_DELETE_TOOL, { id: 'P' }, { toolLoop: loop }))).toContain('Shown to the user')
        expect(held.items()).toHaveLength(1)
        expect(held.items()[0].stamp).toBeUndefined()
    })

    test('a delete of a character that is not private is stored with its stamp, named by id without opening it, and the list stays a placeholder', async () => {
        const live = JSON.parse(JSON.stringify(mk('C'))) as never
        const expected = characterStamp(live)
        await putBackCharacters()
        await allow('C', 'O')
        const run = unattendedRun()
        await run.call('app_open_character', { id: 'O' })
        expect(await run.call(IRIS_DELETE_TOOL, { id: 'C' })).toContain('Shown to the user')
        expect(run.held.items()).toMatchObject([{ tool: IRIS_DELETE_TOOL, target: { k: 'character', id: 'C' }, stamp: expected }])
        expect((DBState.db.characters[1] as unknown as { coldstorage?: string }).coldstorage).toBeTruthy()
    })

    test('a character whose stamp cannot be built refuses the suggestion', async () => {
        install([mk('O'), mk('C', { bias: [BigInt(1)] })])
        await allow('C')
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const run = unattendedRun()
        expect(await run.call(IRIS_DELETE_TOOL, { id: 'C' })).toMatch(/^Error: That character could not be read completely/)
        expect(run.held.items()).toEqual([])
    })
})

describe('T20 only this reply\'s suggestions count against the limits', () => {
    const older = () => irisCardsMember([
        { tool: 'iris-propose-character-edit', target: { k: 'character', id: 'C' }, args: { description: 'a' }, fp: 'x' },
        { tool: IRIS_DELETE_TOOL, target: { k: 'character', id: 'C' }, args: {}, fp: 'x' },
        { tool: IRIS_CREATE_TOOL, target: { k: 'new-character' }, args: { name: 'n' }, fp: 'x' },
    ])

    test('older waiting cards, a delete and a new character among them, do not use up any limit', async () => {
        install([mk('O'), mk('C')], { utilityConversations: [{ id: 'c1', turns: [{ id: 'a1', role: 'assistant', content: 'y', irisCards: older() }] }] })
        await allow('C')
        const run = unattendedRun({ limit: 3, toolLimits: { delete: 1, create: 1 } })
        await run.call('app_open_character', { id: 'C' })
        expect(await run.call('iris-propose-character-edit', { description: 'new' })).toContain('Shown to the user')
        expect(await run.call(IRIS_DELETE_TOOL, {})).toContain('Shown to the user')
        expect(await run.call(IRIS_CREATE_TOOL, { name: 'Mira' })).toContain('Shown to the user')
        expect(run.held.full()).toBe(false)
    })

    test('the card limit within one reply marks it full, on each path', async () => {
        await allow('C')
        const field = unattendedRun({ limit: 1 })
        await field.call('app_open_character', { id: 'C' })
        await field.call('iris-propose-character-edit', { description: 'one' })
        expect(field.held.full()).toBe(false)
        await field.call('iris-propose-character-edit', { description: 'two' })
        expect(field.held.full()).toBe(true)

        const life = unattendedRun({ limit: 1, toolLimits: { delete: 5, create: 5 } })
        await life.call(IRIS_CREATE_TOOL, { name: 'A' })
        await life.call(IRIS_CREATE_TOOL, { name: 'B' })
        expect(life.held.full()).toBe(true)

        const owned = unattendedRun({ limit: 1 })
        await owned.call('iris-propose-settings-edit', { temperature: 90 })
        expect(owned.held.full()).toBe(false)
        await owned.call('iris-propose-settings-edit', { temperature: 100 })
        expect(owned.held.full()).toBe(true)
    })

    test('a lifecycle limit of one marks it full', async () => {
        const run = unattendedRun({ toolLimits: { delete: 1, create: 1 } })
        await run.call(IRIS_CREATE_TOOL, { name: 'A' })
        expect(run.held.full()).toBe(false)
        await run.call(IRIS_CREATE_TOOL, { name: 'B' })
        expect(run.held.full()).toBe(true)
        expect(run.held.items()).toHaveLength(1)
    })
})

describe('T21 the unattended tool texts', () => {
    const forbidden = ['taps Apply', 'the user applies', 'Wait for the user']

    function everyText(value: unknown): string[] {
        if (typeof value === 'string') {
            return [value]
        }
        if (Array.isArray(value)) {
            return value.flatMap(everyText)
        }
        return typeof value === 'object' && value !== null ? Object.values(value).flatMap(everyText) : []
    }

    test('no unattended definition asks the user to answer a card; the attended ones are unchanged', () => {
        const unattended = hybridIrisTools().map((tool) => ({ ...tool, description: unattendedText(tool.description), inputSchema: unattendedSchema(tool.inputSchema) }))
        for (const text of everyText(unattended)) {
            for (const phrase of forbidden) {
                expect(text).not.toContain(phrase)
            }
            expect(text).not.toContain('confirms it before it applies')
            expect(text).not.toContain('only while')
        }
        const attended = everyText(hybridIrisTools()).join('\n')
        expect(attended).toContain('Nothing changes until the user taps Apply on the suggestion card; you then see the outcome as a [Note] line.')
        expect(attended).toContain('The card can be applied only while that character is open.')
        expect(attended).toContain('The module is applied only while a character that uses it is open.')
    })

    test('no unattended result does either, and a read keeps the user\'s own words', async () => {
        install([mk('O'), mk('C', { globalLore: [{ key: 'k0', comment: 'E0', content: 'Wait for the user to decide on them.', mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2 }] })])
        await allow('C')
        const run = unattendedRun({ toolLimits: { delete: 1, create: 1 } })
        await run.call('app_open_character', { id: 'C' })
        const results = [
            await run.call('iris-propose-character-edit', { description: 'new' }),
            await run.call('iris-propose-lorebook-edit', { changes: [{ op: 'add', comment: 'n', content: 'c' }] }),
            await run.call('iris-propose-settings-edit', { temperature: 90 }),
            await run.call(IRIS_DELETE_TOOL, {}),
            await run.call(IRIS_DELETE_TOOL, {}),
            await run.call(IRIS_CREATE_TOOL, { name: 'A' }),
            await run.call(IRIS_CREATE_TOOL, { name: 'B' }),
        ]
        const limited = unattendedRun({ limit: 1 })
        await limited.call('iris-propose-settings-edit', { temperature: 90 })
        results.push(await limited.call('iris-propose-settings-edit', { temperature: 100 }))
        for (const text of results) {
            for (const phrase of forbidden) {
                expect(text).not.toContain(phrase)
            }
        }
        expect(results[0]).toContain('The app applies it after this reply.')
        expect(results[4]).toMatch(/^Error: this reply has reached the limit for delete/)
        expect(await run.call('iris-read-lorebook-entries', { indexes: [0] })).toContain('Wait for the user to decide on them.')
    })

    test('an attended run keeps its result texts', async () => {
        const loop = newToolLoop(new AbortController().signal)
        suppressInterceptorsFor(loop.signal)
        registerAppDataRun(loop, { target: Object.freeze({ kind: 'character-id' as const, chaId: 'C' }) })
        registerIrisProposalSink(loop, createIrisCardSink({ limit: 3, storedPending: 0, turnBytesLimit: 262144, signal: loop.signal as AbortSignal, allowed: () => true }).sink)
        expect(textOf(await new IrisClient().callTool('iris-propose-character-edit', { description: 'new' }, { toolLoop: loop }))).toContain('the user applies or discards it')
    })
})
