// @vitest-environment node
/**
 * The epoch of an assistant's folder switch as the page reads it (`fs/bound`) and the page API of the saved file-changes
 * approval built on it, over the real `server/node/server.cjs` where it can answer and over the fetch seam for the answers it
 * never produces. Grants are the real writer over a memory byte store. (NR) = new rule: each row fails on the base, which has no
 * epoch read. (CG) = compatibility guard.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
import type { NodeFolderSource } from '../../../mcp/folder/folderBackendNode'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    db: { utilityAssistants: [] as unknown[] },
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: h.db }, selIdState: { selId: 0 } }))
vi.mock('src/lang', () => ({ language: {} }))

import { folderRootKey } from '../../../mcp/folder/folderUndo'
import { addFolderTierGrant, listToolGrants, lookupFolderTierGrant, resetToolGrantsForTests, type ToolGrantRow } from '../../../mcp/toolGrants'
import { readFileChangesGrant, readNodeWorkspaceEpoch, readNodeWorkspaceEpochs, setFileChangesGrant, setSwitch } from '../nodeWorkspace'

const X = 'aaaaaaaa-1111-4111-8111-11111111111a'
const Y = 'bbbbbbbb-2222-4222-8222-22222222222b'
const SCOPE_X = `assistant:${X}`
const E1 = '1'.repeat(32)
const E2 = '2'.repeat(32)
const GRANTS_KEY = 'consent/workspace-tool-grants.json'

let fixture: NodeServerFixture
let sent: string[] = []

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status })
}

function realSource(): NodeFolderSource {
    return { origin: fixture.baseUrl, authHeader: () => fixture.authHeader() }
}

/** A server whose answers to successive requests are `answers`, the last one repeating; a function answer may throw. */
function seam(...answers: Array<Response | (() => Response)>): NodeFolderSource {
    let next = 0
    return {
        origin: 'http://h',
        authHeader: async () => 't',
        fetch: async (url, init) => {
            sent.push(`${init.method} ${url.slice('http://h'.length)}`)
            const answer = answers[Math.min(next++, answers.length - 1)]
            return typeof answer === 'function' ? answer() : answer.clone()
        },
    }
}

const bound = (on: string[], epochs: Record<string, unknown>): Response => json({ ok: true, on, epochs })
const down = (): never => { throw new TypeError('down') }

async function rawSwitch(id: string, on: boolean): Promise<void> {
    const response = await fetch(`${fixture.baseUrl}/api/workspace/${id}/switch`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'risu-auth': await fixture.authHeader() },
        body: JSON.stringify({ on }),
    })
    expect(response.status).toBe(200)
}

function addAssistant(id: string): void {
    h.db.utilityAssistants.push({ v: 1, id, presetId: 'p1' })
}

beforeAll(async () => {
    fixture = await startNodeServer()
}, 60_000)

afterAll(async () => {
    await fixture?.stop()
})

beforeEach(() => {
    h.store = createMemoryByteStore()
    h.db.utilityAssistants.length = 0
    sent = []
    resetToolGrantsForTests()
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('T3b-31 the epoch read', () => {
    test('(NR) the real server answers the epoch of an on folder, none for an off one, and a new one after off and on', async () => {
        await rawSwitch(X, true)
        await rawSwitch(Y, false)
        const first = await readNodeWorkspaceEpoch(X, realSource())
        expect(first).toMatch(/^[0-9a-f]{32}$/)
        expect(await readNodeWorkspaceEpoch(Y, realSource())).toBeNull()
        const map = await readNodeWorkspaceEpochs(realSource())
        expect(map?.[X]).toBe(first)
        expect(map !== null && Object.hasOwn(map, Y)).toBe(false)

        await rawSwitch(X, false)
        expect(await readNodeWorkspaceEpoch(X, realSource())).toBeNull()
        await rawSwitch(X, true)
        const second = await readNodeWorkspaceEpoch(X, realSource())
        expect(second).toMatch(/^[0-9a-f]{32}$/)
        expect(second).not.toBe(first)
    })

    test('(NR) a well-formed answer gives the hex of the id, and each call sends exactly one fs/bound request', async () => {
        const source = seam(bound([X, Y], { [X]: E1, [Y]: E2 }))

        expect(await readNodeWorkspaceEpoch(X, source)).toBe(E1)
        expect(sent).toEqual(['POST /api/workspace/fs/bound'])
        expect(await readNodeWorkspaceEpochs(source)).toEqual({ [X]: E1, [Y]: E2 })
        expect(sent).toHaveLength(2)
    })

    test.each([
        ['an id missing from on', bound([Y], { [X]: E1 })],
        ['an id with no epoch', bound([X], {})],
        ['a non-200 answer', json({ ok: true, on: [X], epochs: { [X]: E1 } }, 500)],
        ['a 404 answer', json({}, 404)],
        ['epochs as an array', bound([X], [E1] as unknown as Record<string, unknown>)],
        ['on that is not an array', json({ ok: true, on: X, epochs: { [X]: E1 } })],
        ['no epochs member', json({ ok: true, on: [X] })],
        ['a non-hex epoch', bound([X], { [X]: 'z'.repeat(32) })],
        ['an uppercase epoch', bound([X], { [X]: 'A'.repeat(32) })],
        ['a 31-digit epoch', bound([X], { [X]: '1'.repeat(31) })],
        ['a 33-digit epoch', bound([X], { [X]: '1'.repeat(33) })],
        ['a numeric epoch', bound([X], { [X]: 5 })],
        ['a body that is not an object', json([E1])],
        ['a body that is not JSON', new Response('nope', { status: 200 })],
        ['a transit failure', down],
    ] as Array<[string, Response | (() => Response)]>)('(NR) %s reads no epoch', async (_label, answer) => {
        expect(await readNodeWorkspaceEpoch(X, seam(answer))).toBeNull()
    })

    test('(NR) the map keeps only ids the server lists as on', async () => {
        const map = await readNodeWorkspaceEpochs(seam(bound([X], { [X]: E1, [Y]: E2 })))
        expect(map).toEqual({ [X]: E1 })
    })

    test('(NR) the map is null for a failed read, an array of epochs and a missing on', async () => {
        expect(await readNodeWorkspaceEpochs(seam(down))).toBeNull()
        expect(await readNodeWorkspaceEpochs(seam(bound([X], [E1] as unknown as Record<string, unknown>)))).toBeNull()
        expect(await readNodeWorkspaceEpochs(seam(json({ ok: true, epochs: { [X]: E1 } })))).toBeNull()
    })

    test('(NR) an id that is not a lowercase uuid sends no request and reads null', async () => {
        const source = seam(bound([X], { [X]: E1 }))
        for (const id of ['not-a-uuid', X.toUpperCase(), '', `assistant:${X}`]) {
            expect(await readNodeWorkspaceEpoch(id, source)).toBeNull()
        }
        expect(sent).toEqual([])
    })

    test('(NR) a later answer is read fresh: no epoch is cached between calls', async () => {
        const source = seam(bound([X], { [X]: E1 }), bound([X], { [X]: E2 }), bound([], {}))
        expect(await readNodeWorkspaceEpoch(X, source)).toBe(E1)
        expect(await readNodeWorkspaceEpoch(X, source)).toBe(E2)
        expect(await readNodeWorkspaceEpoch(X, source)).toBeNull()
    })
})

async function rowOf(): Promise<ToolGrantRow | undefined> {
    return (await listToolGrants()).find((row) => row.workspaceId === SCOPE_X && row.tool === 'folder-write')
}

describe('T3b-7d the settings switch and its page API', () => {
    test('(NR) a failed fs/bound read writes nothing and reports failure', async () => {
        addAssistant(X)

        expect(await setFileChangesGrant(X, true, seam(down))).toEqual({ ok: false })
        expect(await setFileChangesGrant(X, true, seam(json({}, 500)))).toEqual({ ok: false })
        expect(await setFileChangesGrant(X, true, seam(bound([], {})))).toEqual({ ok: false })

        expect((await h.store!.read(GRANTS_KEY)).bytes).toBeNull()
    })

    test('(NR) the row is stamped with the epoch read at the click, not an earlier one', async () => {
        addAssistant(X)
        // A page that loaded under E1 reads the switch again at the click and finds E2: the row carries E2.
        expect(await readFileChangesGrant(X, seam(bound([X], { [X]: E1 })))).toBe(false)

        const result = await setFileChangesGrant(X, true, seam(bound([X], { [X]: E2 })))

        expect(result).toEqual({ ok: true, on: true })
        expect(await rowOf()).toMatchObject({ epoch: E2, root: await folderRootKey(`node-workspace:${X}`) })
    })

    test('(NR) the re-read after the save says on only for the same epoch: another epoch is off, a failed read is unknown', async () => {
        addAssistant(X)
        expect(await setFileChangesGrant(X, true, seam(bound([X], { [X]: E1 }), bound([X], { [X]: E1 })))).toEqual({ ok: true, on: true })
        expect(await setFileChangesGrant(X, true, seam(bound([X], { [X]: E1 }), bound([X], { [X]: E2 })))).toEqual({ ok: true, on: false })
        expect(await setFileChangesGrant(X, true, seam(bound([X], { [X]: E1 }), bound([], {})))).toEqual({ ok: true, on: null })
        expect(await setFileChangesGrant(X, true, seam(bound([X], { [X]: E1 }), down))).toEqual({ ok: true, on: null })
    })

    test('(NR) it is refused for an assistant that does not accept work, and for an id that is not an assistant id, with nothing sent', async () => {
        expect(await setFileChangesGrant(X, true, seam(bound([X], { [X]: E1 })))).toEqual({ ok: false })
        addAssistant(X)
        expect(await setFileChangesGrant('not-a-uuid', true, seam(bound([X], { [X]: E1 })))).toEqual({ ok: false })
        expect(sent).toEqual([])
    })

    test('(NR) off takes back the file-changes and the delete rows of the folder and sends nothing', async () => {
        addAssistant(X)
        const root = await folderRootKey(`node-workspace:${X}`)
        expect(await addFolderTierGrant(SCOPE_X, root, 'folder-write', E1)).toBe(true)
        expect(await addFolderTierGrant(SCOPE_X, root, 'folder-delete', E2)).toBe(true)

        expect(await setFileChangesGrant(X, false, seam(down))).toEqual({ ok: true, on: false })

        expect((await listToolGrants()).filter((row) => row.workspaceId === SCOPE_X)).toEqual([])
        expect(sent).toEqual([])
    })

    test('(NR) the row reads on under its own epoch and off under another one, a missing epoch or a failed read', async () => {
        addAssistant(X)
        const root = await folderRootKey(`node-workspace:${X}`)
        await addFolderTierGrant(SCOPE_X, root, 'folder-write', E1)

        expect(await readFileChangesGrant(X, seam(bound([X], { [X]: E1 })))).toBe(true)
        expect(await readFileChangesGrant(X, seam(bound([X], { [X]: E2 })))).toBe(false)
        expect(await readFileChangesGrant(X, seam(bound([], {})))).toBe(false)
        expect(await readFileChangesGrant(X, seam(down))).toBe(false)
        expect(await lookupFolderTierGrant(SCOPE_X, root, 'folder-write', E1)).toBe('active')
    })

    test('(NR) over the real server: a row given under one turn-on reads off after the folder is turned off and on again', async () => {
        addAssistant(X)
        await rawSwitch(X, true)
        expect(await setFileChangesGrant(X, true, realSource())).toEqual({ ok: true, on: true })
        expect(await readFileChangesGrant(X, realSource())).toBe(true)

        // The switch is turned off and on again from elsewhere: the stored row stays but belongs to the earlier turn-on.
        await rawSwitch(X, false)
        await rawSwitch(X, true)

        expect(await rowOf()).toBeDefined()
        expect(await readFileChangesGrant(X, realSource())).toBe(false)
    })

    test('(NR) turning the workspace off through the page API takes the file-changes row back', async () => {
        addAssistant(X)
        await rawSwitch(X, true)
        expect(await setFileChangesGrant(X, true, realSource())).toEqual({ ok: true, on: true })

        expect(await setSwitch(X, false, realSource())).toEqual({ ok: true })

        expect(await rowOf()).toBeUndefined()
    })
})
