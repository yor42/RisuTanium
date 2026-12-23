/**
 * The Iris client binds every read to the run's own subject: the model's `id` can name the open character and nothing
 * else, a call without a subject reads nothing, and a name outside the 8 is refused before RisuAccess is reached.
 * Drives the real `IrisClient` over the real `RisuAccessClient` handlers and the real run subject; only the stores,
 * storage and alert modules are doubles.
 *
 * Titles: B1..B9 are acceptance tests of the new binding (the module is absent on the pre-Iris base).
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock(import('katex'), () => ({}))
vi.mock(import('src/ts/lite'), () => ({}))
vi.mock(import('src/ts/alert'), () => ({
    alertConfirm: vi.fn(async () => true),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    return {
        DBState: { db: { characters: [], modules: [], enabledModules: [] } },
        selIdState: { selId: 0 },
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    BaseDirectory: { AppData: 0 },
}))

import { DBState, selIdState } from 'src/ts/stores.svelte'
import type { Database } from 'src/ts/storage/database.svelte'
import { createRunSubject, originOf, type RunSubject } from 'src/ts/process/chatOrigin'
import { newToolLoop } from 'src/ts/process/request/toolLoop'
import { irisTargetFromSubject, registerIrisTarget, type IrisTarget } from 'src/ts/iris/irisTarget'
import { registerIrisProposalSink, irisSinkRefusalText } from 'src/ts/iris/irisProposalSink'
import { createIrisCardSink } from 'src/ts/iris/irisCardSink'
import type { IrisAnyProposal } from 'src/ts/iris/irisProposal'
import { suppressInterceptorsFor } from 'src/ts/process/request/interceptorSuppression'
import { grantForConversation, registerAppDataRun, type AppDataRunInput } from '../appdata/appDataRun'
import { clearConversationGrants } from '../appdata/appDataSessionGrants'
import { RisuAccessClient } from '../risuaccess'
import { IRIS_READ_TOOLS, IrisClient, irisToolList } from '../irisclient'

type Message = { role: 'user' | 'char', data: string }

function chat(id: string, messages: Message[]) {
    return { id, name: id, message: messages, note: '', localLore: [] }
}

function character(chaId: string, name: string, chats = [chat(`${chaId}-chat`, [{ role: 'char', data: `hello from ${chaId}` }])]) {
    return { chaId, name, type: 'character', chatPage: 0, chats, firstMessage: `greeting of ${chaId}`, desc: `desc of ${chaId}`, globalLore: [], customscript: [], additionalAssets: [] }
}

function install(characters: unknown[]): void {
    DBState.db = { characters, modules: [], enabledModules: [] } as unknown as Database
}

function subjectOf(index: number) {
    const owner = DBState.db.characters[index]
    return createRunSubject(originOf(owner, owner.chats[owner.chatPage])!)
}

/** A call context whose loop carries subject as the run target, as a real run registers it. */
function registeredLoop(subject: RunSubject) {
    const toolLoop = newToolLoop(new AbortController().signal)
    registerIrisTarget(toolLoop, irisTargetFromSubject(subject))
    return { subject, toolLoop }
}

const textOf = (result: { type: string, text?: string }[]) => result.map((part) => part.text ?? '').join('\n')
const info = (extra: Record<string, unknown> = {}) => ({ id: '', fields: ['name', 'greeting'], ...extra })

let accessSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
    install([character('cha-a', 'Alice'), character('cha-b', 'Bob')])
    selIdState.selId = 1
    accessSpy = vi.spyOn(RisuAccessClient.prototype, 'callTool')
})

afterEach(() => {
    accessSpy.mockRestore()
})

describe('the Iris client binding', () => {
    test('a read with no id reads the bound character, not the selected one', async () => {
        const result = await new IrisClient().callTool('risu-get-character-info', info(), registeredLoop(subjectOf(0)))
        expect(JSON.parse(textOf(result))).toEqual({ name: 'Alice', greeting: 'greeting of cha-a' })
    })

    test('B1 another character\'s chaId is refused, naming the open character', async () => {
        const result = textOf(await new IrisClient().callTool('risu-get-character-info', info({ id: 'cha-b' }), registeredLoop(subjectOf(0))))
        expect(result).toMatch(/^Error: /)
        expect(result).toContain('Alice')
        expect(result).not.toContain('greeting of cha-b')
        expect(accessSpy).not.toHaveBeenCalled()
    })

    test('B2 another character\'s name is refused', async () => {
        const result = textOf(await new IrisClient().callTool('risu-get-character-info', info({ id: 'Bob' }), registeredLoop(subjectOf(0))))
        expect(result).toMatch(/^Error: /)
        expect(accessSpy).not.toHaveBeenCalled()
    })

    test('B3 a name shared by two characters reads the bound one', async () => {
        install([character('cha-a', 'Twin'), character('cha-b', 'Twin')])
        const result = textOf(await new IrisClient().callTool('risu-get-character-info', info({ id: 'Twin' }), registeredLoop(subjectOf(1))))
        expect(JSON.parse(result).greeting).toBe('greeting of cha-b')
        expect(accessSpy.mock.calls[0][1]).toMatchObject({ id: '' })
    })

    test('the bound chaId and name are accepted and the id is never forwarded', async () => {
        const client = new IrisClient()
        for (const id of ['cha-a', 'Alice', '', undefined, null]) {
            const result = textOf(await client.callTool('risu-get-character-info', info({ id }), registeredLoop(subjectOf(0))))
            expect(JSON.parse(result).name).toBe('Alice')
        }
        for (const call of accessSpy.mock.calls) {
            expect(call[1]).toMatchObject({ id: '' })
        }
    })

    test('B4 with no subject nothing is read, whatever the selection holds', async () => {
        const result = textOf(await new IrisClient().callTool('risu-get-character-info', info(), {}))
        expect(result).toMatch(/^Error: /)
        expect(result).not.toContain('Bob')
        expect(accessSpy).not.toHaveBeenCalled()
        const noCtx = textOf(await new IrisClient().callTool('risu-get-chat-history', { id: '' }))
        expect(noCtx).toMatch(/^Error: /)
    })

    test('B5 a setter, a module tool and the character list are refused before RisuAccess is reached', async () => {
        const client = new IrisClient()
        const names = ['risu-set-character-info', 'risu-delete-character-lorebook', 'risu-list-characters', 'risu-list-modules', 'risu-get-module-info', 'risu-set-module-lorebook', 'unknown-tool']
        for (const name of names) {
            const result = textOf(await client.callTool(name, { id: '', data: { name: 'Owned' } }, registeredLoop(subjectOf(0))))
            expect(result, name).toMatch(/^Error: /)
        }
        expect(accessSpy).not.toHaveBeenCalled()
        expect(DBState.db.characters[0].name).toBe('Alice')
    })

    test('B6 a group, a deleted owner and a cold-storage owner are refused', async () => {
        const group = { chaId: 'grp', name: 'Group', type: 'group', chatPage: 0, chats: [chat('grp-chat', [])] }
        install([character('cha-a', 'Alice'), group])
        expect(textOf(await new IrisClient().callTool('risu-get-character-info', info(), registeredLoop(subjectOf(1))))).toMatch(/^Error: /)

        install([character('cha-a', 'Alice')])
        const subject = subjectOf(0)
        DBState.db.characters.splice(0, 1)
        expect(textOf(await new IrisClient().callTool('risu-get-character-info', info(), registeredLoop(subject)))).toMatch(/^Error: /)

        install([character('cha-a', 'Alice')])
        const cold = subjectOf(0)
        ;(DBState.db.characters[0] as unknown as { coldstorage: boolean }).coldstorage = true
        expect(textOf(await new IrisClient().callTool('risu-get-character-info', info(), registeredLoop(cold)))).toMatch(/^Error: /)
        expect(accessSpy).not.toHaveBeenCalled()
    })

    test('B7 the chat read is the chat captured at send, not the chat page the character is on now', async () => {
        install([character('cha-a', 'Alice', [chat('chat-0', [{ role: 'char', data: 'first chat' }]), chat('chat-1', [{ role: 'char', data: 'second chat' }])])])
        DBState.db.characters[0].chatPage = 1
        const subject = subjectOf(0)
        DBState.db.characters[0].chatPage = 0
        const result = textOf(await new IrisClient().callTool('risu-get-chat-history', { id: '' }, registeredLoop(subject)))
        expect(result).toContain('second chat')
        expect(result).not.toContain('first chat')
    })

    test('B8 a selection change between calls keeps reading the bound character', async () => {
        const subject = subjectOf(0)
        const client = new IrisClient()
        selIdState.selId = 0
        const first = textOf(await client.callTool('risu-get-character-info', info(), registeredLoop(subject)))
        selIdState.selId = 1
        const second = textOf(await client.callTool('risu-get-character-info', info(), registeredLoop(subject)))
        expect(JSON.parse(first).name).toBe('Alice')
        expect(JSON.parse(second).name).toBe('Alice')
    })

    test('B9 the tool list is the 7 reads, the skill, creator notes, triggers and lorebook reads, and the character, script and list proposals, with no required id and no setter', async () => {
        // Regression reproducer for the new names; the no-setter assertions pass before and after.
        const listed = await irisToolList(true)
        expect(listed.map((tool) => tool.name).sort()).toEqual([...IRIS_READ_TOOLS, 'iris-read-skill', 'iris-read-creator-notes', 'iris-propose-character-edit', 'iris-read-triggers', 'iris-propose-script-edit', 'iris-propose-lorebook-edit', 'iris-propose-regex-edit', 'iris-propose-greeting-edit', 'iris-read-lorebook-entries'].sort())
        expect(listed.some((tool) => tool.name.startsWith('risu-set-') || tool.name.startsWith('risu-delete-'))).toBe(false)
        for (const tool of listed.filter((entry) => entry.name !== 'iris-read-skill')) {
            expect(tool.inputSchema.required ?? []).not.toContain('id')
            expect(tool.inputSchema.properties.id.description).toMatch(/Leave empty/)
        }
        const source = (await new RisuAccessClient().getToolList()).find((tool) => tool.name === 'risu-get-chat-history')!
        expect(source.inputSchema.required).toContain('id')
        const only = await irisToolList(false)
        expect(only.map((tool) => tool.name)).toEqual(['iris-read-skill'])
        expect(await new IrisClient().getToolList()).toEqual([])
    })

    test('T6 the creator-notes read returns the bound character\'s sections only, and refuses another id or no subject', async () => {
        const alice = { ...character('cha-a', 'Alice'), creatorNotes: 'plain english\n# `ko`\n안녕' }
        const bob = { ...character('cha-b', 'Bob'), creatorNotes: 'bob notes' }
        install([alice, bob])
        const client = new IrisClient()
        const result = JSON.parse(textOf(await client.callTool('iris-read-creator-notes', { id: '' }, registeredLoop(subjectOf(0)))))
        expect(result.character).toBe('Alice')
        expect(result.sections.map((section: { language: string }) => section.language)).toEqual(['ko', 'en'])
        expect(result.sections.find((section: { language: string }) => section.language === 'ko').text).toBe('안녕')
        expect(JSON.stringify(result)).not.toContain('bob notes')
        expect(textOf(await client.callTool('iris-read-creator-notes', { id: 'cha-b' }, registeredLoop(subjectOf(0))))).toMatch(/^Error: .*Alice/)
        expect(textOf(await client.callTool('iris-read-creator-notes', {}, {}))).toMatch(/^Error: /)
        expect(accessSpy).not.toHaveBeenCalled()
    })

    test('the propose tool refuses with no subject and, with no sink for the run, says suggestions are unavailable', async () => {
        const client = new IrisClient()
        expect(textOf(await client.callTool('iris-propose-character-edit', { description: 'x' }, {}))).toMatch(/^Error: /)
        expect(textOf(await client.callTool('iris-propose-character-edit', { description: 'x' }, registeredLoop(subjectOf(0)))))
            .toBe('Error: suggestions are not available in this run')
        expect((DBState.db.characters[0] as { desc?: string }).desc).toBe('desc of cha-a')
    })

    test('the skill tool is served with no subject and never reaches RisuAccess', async () => {
        const result = textOf(await new IrisClient().callTool('iris-read-skill', { name: 'cbs-basics' }, {}))
        expect(result).toContain('CBS')
        expect(accessSpy).not.toHaveBeenCalled()
    })
})

/** An app-data run as the engine registers it: interceptors skipped, the run registered, a sink spy on the loop. */
function appDataLoop(target: IrisTarget | null, input: Partial<AppDataRunInput> = {}) {
    const toolLoop = newToolLoop(new AbortController().signal)
    suppressInterceptorsFor(toolLoop.signal)
    registerAppDataRun(toolLoop, { target, ...input })
    const sink = vi.fn((_proposal: IrisAnyProposal, _origin?: { tool: string, args: unknown }) => true)
    registerIrisProposalSink(toolLoop, sink)
    return { toolLoop, sink }
}

const SECRET = 'sk-conn-0123456789abcdefKEY1'

describe('E3b the Iris tools on an app-data run', () => {
    test('T3 a run revoked before the call refuses the proposal and the sink is not called', async () => {
        const { toolLoop, sink } = appDataLoop(irisTargetFromSubject(subjectOf(0)), { allowed: () => false })
        const result = textOf(await new IrisClient().callTool('iris-propose-character-edit', { description: 'new' }, { toolLoop }))
        expect(result).toMatch(/^Error: /)
        expect(sink).not.toHaveBeenCalled()
    })

    test('T3 a run that is still allowed hands the proposal to the sink with the tool and the arguments', async () => {
        const { toolLoop, sink } = appDataLoop(irisTargetFromSubject(subjectOf(0)), { allowed: () => true })
        const result = textOf(await new IrisClient().callTool('iris-propose-character-edit', { description: 'new' }, { toolLoop }))
        expect(result).toContain('Shown to the user')
        expect(sink).toHaveBeenCalledTimes(1)
        expect(sink.mock.calls[0][1]).toEqual({ tool: 'iris-propose-character-edit', args: { description: 'new' } })
        expect((DBState.db.characters[0] as { desc?: string }).desc).toBe('desc of cha-a')
    })

    test('F1 a size refusal tells the model to suggest less, a count-limit refusal keeps the not-shown text, and nothing is stored', async () => {
        const run = async (over: { limit: number, storedPending: number }, description: string) => {
            const { toolLoop } = appDataLoop(irisTargetFromSubject(subjectOf(0)))
            const held = createIrisCardSink({ ...over, turnBytesLimit: 16384, signal: toolLoop.signal, allowed: () => true })
            registerIrisProposalSink(toolLoop, held.sink)
            const result = textOf(await new IrisClient().callTool('iris-propose-character-edit', { description }, { toolLoop }))
            return { result, held }
        }
        const size = await run({ limit: 3, storedPending: 0 }, 'x'.repeat(10 * 1024))
        expect(size.result).toBe(`Error: ${irisSinkRefusalText(true)}`)
        expect(size.result).not.toMatch(/not shown/)
        expect(size.held.items()).toEqual([])
        const count = await run({ limit: 1, storedPending: 1 }, 'new')
        expect(count.result).toMatch(/not shown to the user/)
        expect(count.result).not.toMatch(/too large/)
        expect(count.held.items()).toEqual([])
    })

    test('F1 an oversized list proposal and an oversized script proposal each get the size text from the card sink, and nothing is stored', async () => {
        const big = 'x'.repeat(10 * 1024)
        const cases: [string, Record<string, unknown>][] = [
            ['iris-propose-lorebook-edit', { changes: [{ op: 'add', comment: 'n', content: big }] }],
            ['iris-propose-script-edit', { lua: big }],
        ]
        for (const [tool, args] of cases) {
            install([{ ...character('cha-a', 'Alice'), triggerscript: [{ comment: '', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code: 'x = 1' }] }] }])
            const { toolLoop } = appDataLoop(irisTargetFromSubject(subjectOf(0)))
            const held = createIrisCardSink({ limit: 3, storedPending: 0, turnBytesLimit: 16384, signal: toolLoop.signal, allowed: () => true })
            registerIrisProposalSink(toolLoop, held.sink)
            const result = textOf(await new IrisClient().callTool(tool, args, { toolLoop }))
            expect(result, tool).toBe(`Error: ${irisSinkRefusalText(true)}`)
            expect(held.items(), tool).toEqual([])
        }
    })

    test('T3 a loop whose interceptors are not suppressed is not an app-data run and refuses the proposal', async () => {
        const toolLoop = newToolLoop(new AbortController().signal)
        registerAppDataRun(toolLoop, { target: irisTargetFromSubject(subjectOf(0)) })
        const sink = vi.fn(() => true)
        registerIrisProposalSink(toolLoop, sink)
        const result = textOf(await new IrisClient().callTool('iris-propose-character-edit', { description: 'new' }, { toolLoop }))
        expect(result).toMatch(/^Error: /)
        expect(sink).not.toHaveBeenCalled()
    })

    test('T4 a dropped initial target refuses the proposal with no read in between', async () => {
        const { toolLoop, sink } = appDataLoop(irisTargetFromSubject(subjectOf(0)), { targetHeld: () => false })
        const result = textOf(await new IrisClient().callTool('iris-propose-character-edit', { description: 'new' }, { toolLoop }))
        expect(result).toMatch(/^Error: No character is open/)
        expect(sink).not.toHaveBeenCalled()
    })

    test('T22 risu-get tools and the creator-notes read are refused on an app-data run and never reach RisuAccess', async () => {
        const { toolLoop } = appDataLoop(irisTargetFromSubject(subjectOf(0)))
        const client = new IrisClient()
        for (const name of ['risu-get-character-info', 'risu-get-chat-history', 'iris-read-creator-notes', 'risu-set-character-info']) {
            expect(textOf(await client.callTool(name, { id: '', fields: ['name'] }, { toolLoop })), name).toMatch(/^Error: /)
        }
        expect(accessSpy).not.toHaveBeenCalled()
    })

    test('T18 a character-id target resolves only when listable, sole, resident and in scope', async () => {
        const args = { description: 'new' }
        const proposeOn = async (chaId: string, characters: unknown[]) => {
            install(characters)
            const { toolLoop, sink } = appDataLoop({ kind: 'character-id', chaId })
            const result = textOf(await new IrisClient().callTool('iris-propose-character-edit', args, { toolLoop }))
            return { result, sink }
        }
        const valid = await proposeOn('cha-a', [character('cha-a', 'Alice')])
        expect(valid.result).toContain('Shown to the user')
        expect(valid.sink).toHaveBeenCalledTimes(1)
        for (const [label, characters] of [
            ['trashed', [{ ...character('cha-a', 'Alice'), trashTime: 1 }]],
            ['twin', [character('cha-a', 'Alice'), character('cha-a', 'Alice')]],
            ['cold', [{ ...character('cha-a', 'Alice'), coldstorage: 'unit-1' }]],
            ['group', [{ ...character('cha-a', 'Alice'), type: 'group' }]],
        ] as const) {
            const refused = await proposeOn('cha-a', [...characters])
            expect(refused.result, label).toMatch(/^Error: /)
            expect(refused.sink, label).not.toHaveBeenCalled()
        }
    })

    test('T18 the lookup refuses a listable character outside the run\'s scope', async () => {
        const { characterIdLookup } = await import('../appdata/appDataOwner')
        install([character('cha-a', 'Alice'), character('cha-b', 'Bob')])
        const { toolLoop } = appDataLoop({ kind: 'character-id', chaId: 'cha-a' })
        const lookup = characterIdLookup(toolLoop)
        expect(lookup('cha-a')?.chaId).toBe('cha-a')
        expect(lookup('cha-b')).toBeNull()
    })

    test('T-ID a character-id target on a loop with no app-data registration is refused', async () => {
        const toolLoop = newToolLoop(new AbortController().signal)
        registerIrisTarget(toolLoop, { kind: 'character-id', chaId: 'cha-a' })
        registerIrisProposalSink(toolLoop, () => true)
        expect(textOf(await new IrisClient().callTool('iris-propose-character-edit', { description: 'new' }, { toolLoop }))).toMatch(/^Error: /)
    })

    test('T23 the lorebook read redacts a configured key, and a private character is refused', async () => {
        const lore = [{ key: 'k', comment: 'entry', content: `token ${SECRET} here`, mode: 'normal', insertorder: 100, alwaysActive: false, selective: false, secondkey: '' }]
        install([{ ...character('cha-a', 'Alice'), globalLore: lore }])
        ;(DBState.db as unknown as { connections: unknown[] }).connections = [{ key: SECRET }]
        const { toolLoop } = appDataLoop(irisTargetFromSubject(subjectOf(0)))
        const read = textOf(await new IrisClient().callTool('iris-read-lorebook-entries', { indexes: [0] }, { toolLoop }))
        expect(read).toContain('token')
        expect(read).not.toContain(SECRET)
        install([{ ...character('cha-a', 'Alice'), globalLore: lore, license: 'private' }])
        const priv = appDataLoop(irisTargetFromSubject(subjectOf(0)))
        expect(textOf(await new IrisClient().callTool('iris-read-lorebook-entries', { indexes: [0] }, { toolLoop: priv.toolLoop }))).toMatch(/^Error: /)
    })

    test('T23b a list refusal that names a row holding a configured key is redacted on an app-data run, and unchanged on a sheet loop', async () => {
        const lore = [{ key: 'k', comment: `named ${SECRET}`, content: 'c', mode: 'normal', insertorder: 100, alwaysActive: false, selective: false, secondkey: '' }]
        install([{ ...character('cha-a', 'Alice'), globalLore: lore }])
        ;(DBState.db as unknown as { connections: unknown[] }).connections = [{ key: SECRET }]
        const args = { changes: [{ op: 'change', index: 0, name: 'wrong', comment: 'renamed' }] }
        const { toolLoop } = appDataLoop(irisTargetFromSubject(subjectOf(0)))
        const redacted = textOf(await new IrisClient().callTool('iris-propose-lorebook-edit', args, { toolLoop }))
        expect(redacted).toMatch(/^Error: /)
        expect(redacted).toContain('is named')
        expect(redacted).not.toContain(SECRET)
        const sheet = registeredLoop(subjectOf(0))
        registerIrisProposalSink(sheet.toolLoop, () => true)
        expect(textOf(await new IrisClient().callTool('iris-propose-lorebook-edit', args, sheet))).toContain(SECRET)
    })
})

describe('E9-T15 a conversation grant never opens a private character to the Iris tools (guard)', () => {
    test('a granted private target\'s lorebook read is refused, and a granted public one reads (passes before and after the grant)', async () => {
        const lore = [{ key: 'k', comment: 'entry', content: 'lore text', mode: 'normal', insertorder: 100, alwaysActive: false, selective: false, secondkey: '' }]
        install([character('cha-a', 'Alice'), { ...character('cha-b', 'Bob'), globalLore: lore, license: 'private' }, { ...character('cha-c', 'Cara'), globalLore: lore }])
        const grantKey = { conversationId: 'c-t15', assistantId: 'as-1' }
        const { toolLoop } = appDataLoop({ kind: 'character-id', chaId: 'cha-a' }, { grantKey })
        expect(grantForConversation(toolLoop, 'cha-b')).toBe(true)
        expect(grantForConversation(toolLoop, 'cha-c')).toBe(true)
        registerIrisTarget(toolLoop, { kind: 'character-id', chaId: 'cha-c' })
        expect(textOf(await new IrisClient().callTool('iris-read-lorebook-entries', { indexes: [0] }, { toolLoop }))).toContain('lore text')
        registerIrisTarget(toolLoop, { kind: 'character-id', chaId: 'cha-b' })
        expect(textOf(await new IrisClient().callTool('iris-read-lorebook-entries', { indexes: [0] }, { toolLoop }))).toMatch(/^Error: /)
        clearConversationGrants('c-t15')
    })
})

describe('E5 the delete and create tools on an app-data run', () => {
    function lifecycleRun(target: IrisTarget | null, over: Partial<Parameters<typeof createIrisCardSink>[0]> = {}) {
        const run = appDataLoop(target)
        const held = createIrisCardSink({
            limit: 3, storedPending: 0, toolLimits: { delete: 1, create: 1 }, turnBytesLimit: 262144, signal: run.toolLoop.signal, allowed: () => true, ...over,
        })
        registerIrisProposalSink(run.toolLoop, held.sink)
        return { toolLoop: run.toolLoop, held }
    }
    const call = async (toolLoop: ReturnType<typeof appDataLoop>['toolLoop'], tool: string, args: unknown) => textOf(await new IrisClient().callTool(tool, args, { toolLoop }))
    const DELETE = 'iris-propose-character-delete'
    const CREATE = 'iris-propose-character-create'

    test('T4 an empty id and the run owner by id or name store a delete of the run owner; the target is the run owner\'s chaId', async () => {
        for (const args of [{}, { id: '' }, { id: 'cha-a' }, { id: 'Alice' }]) {
            const { toolLoop, held } = lifecycleRun(irisTargetFromSubject(subjectOf(0)))
            const text = await call(toolLoop, DELETE, args)
            expect(text, JSON.stringify(args)).toContain('Shown to the user')
            expect(held.items()).toMatchObject([{ tool: DELETE, target: { k: 'character', id: 'cha-a' }, args: {} }])
        }
    })

    test('T4 an id outside the run\'s scope is refused until it is granted; a twin, trashed, group and hidden run owner are refused', async () => {
        const { toolLoop, held } = lifecycleRun(irisTargetFromSubject(subjectOf(0)))
        expect(await call(toolLoop, DELETE, { id: 'cha-b' })).toMatch(/^Error: /)
        expect(held.items()).toEqual([])
        const { grantOnce } = await import('../appdata/appDataRun')
        grantOnce(toolLoop, 'cha-b')
        expect(await call(toolLoop, DELETE, { id: 'cha-b' })).toContain('Shown to the user')
        expect(held.items()).toMatchObject([{ target: { k: 'character', id: 'cha-b' } }])
        for (const [label, characters] of [
            ['twin', [character('cha-a', 'Alice'), character('cha-a', 'Alice')]],
            ['trashed', [{ ...character('cha-a', 'Alice'), trashTime: 1 }]],
            ['group', [{ ...character('cha-a', 'Alice'), type: 'group' }]],
            ['hidden', [character('§playground', 'Playground')]],
        ] as const) {
            install([...characters])
            const run = lifecycleRun(irisTargetFromSubject(subjectOf(0)))
            expect(await call(run.toolLoop, DELETE, {}), label).toMatch(/^Error: /)
            expect(run.held.items(), label).toEqual([])
        }
    })

    test('T20 a private run owner and a private character named by id are accepted for a delete', async () => {
        install([{ ...character('cha-a', 'Alice'), license: 'private' }, { ...character('cha-b', 'Bob'), license: 'private' }])
        const { toolLoop, held } = lifecycleRun(irisTargetFromSubject(subjectOf(0)))
        expect(await call(toolLoop, DELETE, {})).toContain('Shown to the user')
        const { grantOnce } = await import('../appdata/appDataRun')
        grantOnce(toolLoop, 'cha-b')
        const second = createIrisCardSink({ limit: 3, storedPending: 0, toolLimits: { delete: 2, create: 1 }, turnBytesLimit: 262144, signal: toolLoop.signal, allowed: () => true })
        registerIrisProposalSink(toolLoop, second.sink)
        expect(await call(toolLoop, DELETE, { id: 'cha-b' })).toContain('Shown to the user')
        expect(held.items()).toHaveLength(1)
        expect(second.items()).toMatchObject([{ target: { k: 'character', id: 'cha-b' } }])
    })

    test('a delete with an unknown argument is refused, and the per-tool limit refuses a second one with its own text', async () => {
        const { toolLoop, held } = lifecycleRun(irisTargetFromSubject(subjectOf(0)))
        expect(await call(toolLoop, DELETE, { id: '', name: 'x' })).toMatch(/^Error: .*cannot be suggested/)
        expect(await call(toolLoop, DELETE, {})).toContain('Shown to the user')
        expect(await call(toolLoop, DELETE, {})).toMatch(/^Error: a delete is already waiting/)
        expect(held.items()).toHaveLength(1)
    })

    test('a create is stored as a new-character card with no id, repeats are refused by the create limit, a bad one is refused with its text', async () => {
        const { toolLoop, held } = lifecycleRun(null)
        expect(await call(toolLoop, CREATE, { name: 'Mira', description: 'About' })).toContain('Shown to the user')
        expect(held.items()).toEqual([{ tool: CREATE, target: { k: 'new-character' }, args: { name: 'Mira', description: 'About' }, fp: expect.any(String) }])
        expect(await call(toolLoop, CREATE, { name: 'Other' })).toMatch(/^Error: a new character is already waiting/)
        const other = lifecycleRun(null)
        expect(await call(other.toolLoop, CREATE, { name: '' })).toMatch(/^Error: "name" is required/)
        expect(await call(other.toolLoop, CREATE, { name: 'x', triggerscript: [] })).toMatch(/^Error: "triggerscript" cannot be suggested/)
        expect(other.held.items()).toEqual([])
    })

    test('a sink that stores no lifecycle suggestion refuses, and the sheet loop (not an app-data run) refuses both tools', async () => {
        const { toolLoop, sink } = appDataLoop(irisTargetFromSubject(subjectOf(0)))
        expect(await call(toolLoop, CREATE, { name: 'x' })).toMatch(/^Error: /)
        expect(await call(toolLoop, DELETE, {})).toMatch(/^Error: /)
        expect(sink).not.toHaveBeenCalled()
        const sheet = registeredLoop(subjectOf(0))
        registerIrisProposalSink(sheet.toolLoop, () => true)
        for (const tool of [CREATE, DELETE]) {
            expect(textOf(await new IrisClient().callTool(tool, { name: 'x' }, sheet)), tool).toMatch(/^Error: Iris cannot use/)
        }
    })

    test('a character name that holds a configured key is redacted in the answer', async () => {
        install([character('cha-a', `Alice ${SECRET}`)])
        ;(DBState.db as unknown as { connections: unknown[] }).connections = [{ key: SECRET }]
        const { toolLoop } = lifecycleRun(irisTargetFromSubject(subjectOf(0)))
        const text = await call(toolLoop, DELETE, {})
        expect(text).toContain('Shown to the user')
        expect(text).not.toContain(SECRET)
    })

    test('the Hybrid tool list names both tools', async () => {
        const { hybridIrisTools } = await import('../irisclient')
        const names = hybridIrisTools().map((tool) => tool.name)
        expect(names).toContain(DELETE)
        expect(names).toContain(CREATE)
        const create = hybridIrisTools().find((tool) => tool.name === CREATE)!
        const { LORE_VALUE_ARGS } = await import('src/ts/iris/irisListProposal')
        const properties = (create.inputSchema as { properties: { lorebook: { items: { properties: Record<string, unknown>, additionalProperties: boolean } } } }).properties
        expect(Object.keys(properties.lorebook.items.properties)).toEqual([...LORE_VALUE_ARGS])
        expect(properties.lorebook.items.additionalProperties).toBe(false)
    })
})
