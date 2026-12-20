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
import { irisTargetFromSubject, registerIrisTarget } from 'src/ts/iris/irisTarget'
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
