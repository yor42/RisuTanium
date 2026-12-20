/**
 * Every Iris tool acts on the run's target and on nothing the selection happens to hold: reads and proposals resolve to
 * the target's character, an `id` naming anything else is refused, and the proposals reach the run's sink for that
 * character only. Drives the real `IrisClient` (and with it the list and script tools and the parse modules) over the
 * real run subject; only the stores, storage and alert modules are doubles.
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
import { newToolLoop, type ToolLoopState } from 'src/ts/process/request/toolLoop'
import { LUA_ROW, V1 } from 'src/ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { RisuAccessClient } from 'src/ts/process/mcp/risuaccess'
import { IrisClient } from 'src/ts/process/mcp/irisclient'
import { registerIrisProposalSink } from '../irisProposalSink'
import { irisTargetFromSubject, registerIrisTarget } from '../irisTarget'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { IrisAnyProposal } from '../irisProposal'

const entry = (n: number) => ({ key: `k${n}`, comment: `E${n}`, content: `c${n}`, mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2 })

function character(chaId: string, name: string) {
    return {
        type: 'character', chaId, name, chatPage: 0,
        chats: [{ id: `${chaId}-chat`, name: 'chat', message: [], note: '', localLore: [] }],
        firstMessage: 'greeting', desc: 'desc', creatorNotes: 'shared notes',
        globalLore: [entry(0), entry(1)], customscript: [], additionalAssets: [], alternateGreetings: ['g0'],
        triggerscript: [{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code: 'print(1)' }] }, V1('R1')],
    }
}

function install(): void {
    DBState.db = { characters: [character('cha-a', 'Alice'), character('cha-b', 'Bob')], modules: [], enabledModules: [] } as unknown as Database
}

function subjectOf(index: number): RunSubject {
    const owner = DBState.db.characters[index]
    return createRunSubject(originOf(owner, owner.chats[owner.chatPage])!)
}

/** A call context whose loop carries `subject` as the run target, as a real run registers it. */
function registeredLoop(subject: RunSubject, toolLoop: ToolLoopState = newToolLoop(new AbortController().signal)) {
    registerIrisTarget(toolLoop, irisTargetFromSubject(subject))
    return { subject, toolLoop }
}

const textOf = (result: { type: string, text?: string }[]) => result.map((part) => part.text ?? '').join('\n')

const READS: readonly { tool: string, args: (id: string) => Record<string, unknown> }[] = [
    { tool: 'risu-get-character-info', args: (id) => ({ id, fields: ['name'] }) },
    { tool: 'iris-read-creator-notes', args: (id) => ({ id }) },
    { tool: 'iris-read-lorebook-entries', args: (id) => ({ id, indexes: [0] }) },
    { tool: 'iris-read-triggers', args: (id) => ({ id }) },
]

const PROPOSES: readonly { tool: string, args: (id: string) => Record<string, unknown> }[] = [
    { tool: 'iris-propose-character-edit', args: (id) => ({ id, description: 'new desc' }) },
    { tool: 'iris-propose-greeting-edit', args: (id) => ({ id, changes: [{ op: 'add', text: 'g1' }] }) },
    { tool: 'iris-propose-script-edit', args: (id) => ({ id, lua: 'print(2)' }) },
    { tool: 'iris-propose-lorebook-edit', args: (id) => ({ id, changes: [{ op: 'delete', index: 1, name: 'E1' }] }) },
    { tool: 'iris-propose-regex-edit', args: (id) => ({ id, changes: [{ op: 'add', comment: 'r', in: 'a', out: 'b' }] }) },
]

/** The name a read result reports, or the whole text when it is a refusal. */
function characterOfRead(text: string): string {
    if (text.startsWith('Error: ')) {
        return text
    }
    return JSON.parse(text).character ?? JSON.parse(text).name
}

let accessSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
    install()
    selIdState.selId = 1
    accessSpy = vi.spyOn(RisuAccessClient.prototype, 'callTool')
})

afterEach(() => {
    accessSpy.mockRestore()
})

function loopWithSink(): { toolLoop: ToolLoopState, delivered: IrisAnyProposal[] } {
    const toolLoop = newToolLoop(new AbortController().signal)
    const delivered: IrisAnyProposal[] = []
    registerIrisProposalSink(toolLoop, (proposal) => { delivered.push(proposal); return true })
    return { toolLoop, delivered }
}

describe('the run target governs every Iris tool', () => {
    test('T1 reads act on the run\'s character while another is open, and an id naming the other is refused naming the target', async () => {
        const client = new IrisClient()
        for (const { tool, args } of READS) {
            for (const id of ['', 'cha-a', 'Alice']) {
                const text = textOf(await client.callTool(tool, args(id), registeredLoop(subjectOf(0))))
                expect(characterOfRead(text), `${tool} ${JSON.stringify(id)}`).toBe('Alice')
            }
            for (const id of ['cha-b', 'Bob']) {
                const text = textOf(await client.callTool(tool, args(id), registeredLoop(subjectOf(0))))
                expect(text, `${tool} ${id}`).toMatch(/^Error: .*Alice/)
                expect(text).not.toContain('Bob"')
            }
        }
    })

    test('T2 proposals reach the sink for the run\'s character, and an id naming the other delivers nothing', async () => {
        const client = new IrisClient()
        for (const { tool, args } of PROPOSES) {
            const { toolLoop, delivered } = loopWithSink()
            const ok = textOf(await client.callTool(tool, args(''), registeredLoop(subjectOf(0), toolLoop)))
            expect(ok, tool).toContain('Shown to the user as a suggestion card for "Alice"')
            expect(delivered, tool).toHaveLength(1)
            expect(delivered[0].chaId).toBe('cha-a')
            expect(delivered[0].characterName).toBe('Alice')

            const refused = loopWithSink()
            for (const id of ['cha-b', 'Bob']) {
                const text = textOf(await client.callTool(tool, args(id), registeredLoop(subjectOf(0), refused.toolLoop)))
                expect(text, `${tool} ${id}`).toMatch(/^Error: .*Alice/)
            }
            expect(refused.delivered, tool).toEqual([])
        }
    })
})

describe('the loop registration is authoritative', () => {
    test('T3 a target registered on the loop wins over a different call subject in every handler', async () => {
        const client = new IrisClient()
        for (const { tool, args } of READS) {
            const toolLoop = newToolLoop(new AbortController().signal)
            registerIrisTarget(toolLoop, irisTargetFromSubject(subjectOf(0)))
            const text = textOf(await client.callTool(tool, args(''), { subject: subjectOf(1), toolLoop }))
            expect(characterOfRead(text), tool).toBe('Alice')
        }
        const readCall = accessSpy.mock.calls.at(-1)
        expect(readCall?.[2]).toMatchObject({ subject: expect.objectContaining({ origin: expect.objectContaining({ chaId: 'cha-a' }) }) })
        expect(accessSpy).toHaveBeenCalledTimes(1)

        for (const { tool, args } of PROPOSES) {
            const { toolLoop, delivered } = loopWithSink()
            registerIrisTarget(toolLoop, irisTargetFromSubject(subjectOf(0)))
            const text = textOf(await client.callTool(tool, args(''), { subject: subjectOf(1), toolLoop }))
            expect(text, tool).toContain('suggestion card for "Alice"')
            expect(delivered.map((proposal) => proposal.chaId), tool).toEqual(['cha-a'])
        }
    })

    test('T4 a loop registered with no target refuses every handler, whatever subject the call carries', async () => {
        const client = new IrisClient()
        for (const { tool, args } of READS) {
            const toolLoop = newToolLoop(new AbortController().signal)
            registerIrisTarget(toolLoop, null)
            const text = textOf(await client.callTool(tool, args(''), { subject: subjectOf(0), toolLoop }))
            expect(text, tool).toMatch(/^Error: No character is open for this conversation/)
        }
        expect(accessSpy).not.toHaveBeenCalled()
        for (const { tool, args } of PROPOSES) {
            const { toolLoop, delivered } = loopWithSink()
            registerIrisTarget(toolLoop, null)
            const text = textOf(await client.callTool(tool, args(''), { subject: subjectOf(0), toolLoop }))
            expect(text, tool).toMatch(/^Error: No character is open for this conversation/)
            expect(delivered, tool).toEqual([])
        }
    })

    test('T-FB1 a loop with no registration, or a call with no loop, refuses every handler even when the call carries a subject', async () => {
        const client = new IrisClient()
        for (const { tool, args } of READS) {
            const unregistered = newToolLoop(new AbortController().signal)
            for (const ctx of [{ subject: subjectOf(0), toolLoop: unregistered }, { subject: subjectOf(0) }]) {
                const text = textOf(await client.callTool(tool, args(''), ctx))
                expect(text, tool).toMatch(/^Error: No character is open for this conversation/)
            }
        }
        expect(accessSpy).not.toHaveBeenCalled()
        for (const { tool, args } of PROPOSES) {
            const { toolLoop, delivered } = loopWithSink()
            const text = textOf(await client.callTool(tool, args(''), { subject: subjectOf(0), toolLoop }))
            expect(text, tool).toMatch(/^Error: No character is open for this conversation/)
            expect(delivered, tool).toEqual([])
        }
    })

    test('T-ID a character-id target names no run subject, so every handler refuses it', async () => {
        const client = new IrisClient()
        for (const { tool, args } of READS) {
            const toolLoop = newToolLoop(new AbortController().signal)
            registerIrisTarget(toolLoop, { kind: 'character-id', chaId: 'cha-a' })
            const text = textOf(await client.callTool(tool, args(''), { subject: subjectOf(0), toolLoop }))
            expect(text, tool).toMatch(/^Error: /)
            expect(text, tool).not.toContain('Alice')
        }
        expect(accessSpy).not.toHaveBeenCalled()
        for (const { tool, args } of PROPOSES) {
            const { toolLoop, delivered } = loopWithSink()
            registerIrisTarget(toolLoop, { kind: 'character-id', chaId: 'cha-a' })
            const text = textOf(await client.callTool(tool, args(''), { subject: subjectOf(0), toolLoop }))
            expect(text, tool).toMatch(/^Error: /)
            expect(delivered, tool).toEqual([])
        }
    })

    test('T5 the target module imports types only, so it adds nothing to the static Iris and MCP graph', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/ts/iris/irisTarget.ts'), 'utf8')
        const imports = source.split(/\r?\n/).filter((line) => /^\s*(import|export)\b[^(]*\bfrom\b/.test(line) || /^\s*import\s+['"]/.test(line))
        expect(imports.length).toBeGreaterThan(0)
        for (const line of imports) {
            expect(line).toMatch(/^\s*(import|export) type /)
        }
    })
})