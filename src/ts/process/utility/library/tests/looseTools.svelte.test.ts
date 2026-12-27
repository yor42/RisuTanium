/**
 * The user's list of library skills and servers for chats without a workspace (#3057 L16, MC-17310). Everything here is new
 * behaviour, falsified by the mutants named in the PR.
 *
 * REAL: the list, the workspace config readers, the skill candidates, the server offer test, the scope marker. MOCKED: the byte
 * store (in memory), `DBState`, the bundled skills.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as MemoryByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/skills/registry', () => ({
    bundledFor: (audience: string) => audience === 'workspace' ? [{ name: 'notes', description: 'Takes notes', hash: 'b'.repeat(64), body: 'Note well.' }] : [{ name: 'iris-only', description: 'x', hash: 'c'.repeat(64), body: 'x' }],
}))

import { DBState } from 'src/ts/stores.svelte'
import { defHash } from '../../../mcp/library/mcpServerHash'
import type { McpServerRecord } from '../../../mcp/library/mcpServerRecord'
import { readServerStamp } from '../../../mcp/runServerClients'
import { newToolLoop } from '../../../request/toolLoop'
import { isServerOffered } from '../../runServerTools'
import { libraryScopeOf, LOOSE_SCOPE, markLooseRun } from '../looseRun'
import { LOOSE_TOOLS_KEY, looseConfig, looseToolsState, looseToolsTicked, refreshLooseTools, resetLooseToolsForTests, setLooseServer, setLooseSkill } from '../looseTools.svelte'
import { runSkillCandidates } from '../runSkills'

let db: { utilityMcpServers: McpServerRecord[], utilityLibrary: unknown[] }

const record = (url = 'https://mcp.example.invalid/srv'): McpServerRecord => ({ v: 1, id: 'srv', name: 'Server', kind: 'http', http: { url }, rev: '0'.repeat(32), createdAt: 1, updatedAt: 1 }) as unknown as McpServerRecord
const urlNow = () => `wsmcp:http/srv/${defHash(db.utilityMcpServers[0])}`
const put = (text: string) => h.store!.write(LOOSE_TOOLS_KEY, new TextEncoder().encode(text), 'unconditional')
const stored = async () => { const { bytes } = await h.store!.read(LOOSE_TOOLS_KEY); return bytes === null ? null : new TextDecoder().decode(bytes) }

beforeEach(() => {
    h.store = createMemoryByteStore()
    resetLooseToolsForTests()
    db = { utilityMcpServers: [record()], utilityLibrary: [] }
    ;(DBState as unknown as { db: unknown }).db = db
})

describe('ticking', () => {
    test('a ticked server is offered, survives a new read, and an untick ends it for this scope only', async () => {
        expect(await setLooseServer('srv', true)).toEqual({ ok: true })
        resetLooseToolsForTests()
        expect(isServerOffered(LOOSE_SCOPE, urlNow())).toBe(false)
        await refreshLooseTools()
        expect(isServerOffered(LOOSE_SCOPE, urlNow())).toBe(true)

        const [mine, other] = [readServerStamp('srv', LOOSE_SCOPE).wsEpoch, readServerStamp('srv', 'w1').wsEpoch]
        expect(await setLooseServer('srv', false)).toEqual({ ok: true })
        expect(isServerOffered(LOOSE_SCOPE, urlNow())).toBe(false)
        expect(readServerStamp('srv', LOOSE_SCOPE).wsEpoch).toBe(mine + 1)
        expect(readServerStamp('srv', 'w1').wsEpoch).toBe(other)
        expect(looseToolsTicked()).toBe(false)
    })

    test('a ticked bundled skill is a candidate; a skill of Iris cannot be ticked, and a hand-written tick of one offers nothing', async () => {
        expect(await setLooseSkill('bundled', 'notes', true)).toEqual({ ok: true })
        expect(runSkillCandidates(LOOSE_SCOPE).map((skill) => skill.label)).toEqual(['notes'])
        expect(await setLooseSkill('bundled', 'iris-only', true)).toEqual({ ok: false, reason: 'not-found' })
        await put(JSON.stringify({ v: 1, enabledSkills: [{ src: 'bundled', id: 'iris-only', hash: 'c'.repeat(64), at: 1 }] }))
        await refreshLooseTools()
        expect(runSkillCandidates(LOOSE_SCOPE)).toEqual([])
    })

    test('two changes made back to back both survive, and an unknown key stays', async () => {
        await put(JSON.stringify({ v: 1, later: { a: 1 } }))
        await Promise.all([setLooseServer('srv', true), setLooseSkill('bundled', 'notes', true)])
        const data = JSON.parse((await stored())!) as { enabledMcp: unknown[], enabledSkills: unknown[], later: unknown }
        expect([data.enabledMcp.length, data.enabledSkills.length, data.later]).toEqual([1, 1, { a: 1 }])
    })

    test('nothing is written to the database', async () => {
        const before = JSON.stringify(db)
        await setLooseServer('srv', true)
        await setLooseSkill('bundled', 'notes', true)
        expect(JSON.stringify(db)).toBe(before)
    })
})

describe('a tick holds only for the content it was made for', () => {
    test('a server whose definition changed, as a restored backup can bring it, is not offered until it is ticked again', async () => {
        await setLooseServer('srv', true)
        db.utilityMcpServers = [record('https://other.example.invalid/srv')]
        expect(isServerOffered(LOOSE_SCOPE, urlNow())).toBe(false)
        await setLooseServer('srv', true)
        expect(isServerOffered(LOOSE_SCOPE, urlNow())).toBe(true)
        expect((JSON.parse((await stored())!) as { enabledMcp: unknown[] }).enabledMcp).toHaveLength(1)
    })

    test('a server deleted from the library is not offered and its tick can be taken away', async () => {
        await setLooseServer('srv', true)
        const url = urlNow()
        db.utilityMcpServers = []
        expect(isServerOffered(LOOSE_SCOPE, url)).toBe(false)
        expect(await setLooseServer('srv', true)).toEqual({ ok: false, reason: 'not-found' })
        expect(await setLooseServer('srv', false)).toEqual({ ok: true })
        expect(looseToolsTicked()).toBe(false)
    })
})

describe('a file this build cannot read', () => {
    test.each(['not json', '{"v":2,"enabledMcp":[]}', '[]'])('%s offers nothing and is never overwritten', async (text) => {
        await put(text)
        await refreshLooseTools()
        expect(looseToolsState()).toBe('unreadable')
        expect(looseConfig()).toBeUndefined()
        expect(await setLooseServer('srv', true)).toEqual({ ok: false, reason: 'unreadable' })
        expect(await stored()).toBe(text)
    })

    test('a change that could not be stored is not in force', async () => {
        await refreshLooseTools()
        vi.spyOn(h.store!, 'write').mockRejectedValue(new Error('full'))
        expect(await setLooseServer('srv', true)).toEqual({ ok: false, reason: 'failed' })
        expect(isServerOffered(LOOSE_SCOPE, urlNow())).toBe(false)
    })
})

describe('the scope of a run', () => {
    test('only a marked run without a workspace has the scope of the list', () => {
        const plain = newToolLoop(null)
        const marked = newToolLoop(null)
        markLooseRun(marked)
        const bound = newToolLoop(null)
        bound.workspace = { id: 'w1' }
        markLooseRun(bound)
        expect([libraryScopeOf(undefined), libraryScopeOf(plain), libraryScopeOf(marked), libraryScopeOf(bound)]).toEqual([undefined, undefined, LOOSE_SCOPE, 'w1'])
    })
})
