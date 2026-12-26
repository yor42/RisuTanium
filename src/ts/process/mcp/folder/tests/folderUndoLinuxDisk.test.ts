// @vitest-environment happy-dom
/**
 * "Undo this reply" on a Node server that runs on Linux with its workspace on a disk that ignores letter case: the real undo
 * engine and the real Node backend over the real server file engine. The page's requests go straight to that engine instead of
 * through HTTP. (RR) = regression reproducer.
 */
import * as nodeFs from 'node:fs'
import * as nodeOs from 'node:os'
import * as nodePath from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { linuxDisk } from 'src/ts/storage/tests/linuxDiskFs'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { FolderBackend } from '../folderBackend'
import { createNodeFolderBackend } from '../folderBackendNode'
import { executeFolderUndo, replyUndoAvailable } from '../folderUndo'
import { createRig, journalOps, type Rig } from './folderUndoRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null, backend: null as FolderBackend | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('../../toolAudit', () => ({ appendAudit: () => { } }))
vi.mock('../folderBackend', async (original) => ({ ...(await original<typeof import('../folderBackend')>()), createFolderBackend: () => h.backend }))

type Answer = { ok: boolean, code?: string, frame?: Uint8Array<ArrayBuffer> }
type Call = (id: string, ...args: unknown[]) => Promise<Answer>
type ServerEngine = Record<'check' | 'list' | 'hash' | 'readMany' | 'write' | 'move' | 'delete' | 'removeTemp', Call>
type Body = Record<string, unknown>
const { createWorkspaceEngine, parseWriteArgs } = createRequire(import.meta.url)('../../../../../../server/node/workspaceFs.cjs') as {
    createWorkspaceEngine(options: Record<string, unknown>): ServerEngine
    parseWriteArgs(header: string, length: number): { args: Body }
}

const ID = 'aaaaaaaa-1111-4111-8111-11111111111a'
const ROOT = `node-workspace:${ID}`
let root = ''
let rig: Rig
const ops = journalOps(() => rig)

/** The page's Node backend, answered by the server engine as the `fs/*` routes answer. */
function serverBackend(engine: ServerEngine): FolderBackend {
    const routes: Record<string, (body: Body) => Promise<Answer>> = {
        check: () => engine.check(ID),
        list: (body) => engine.list(ID, body.dir, body.cap),
        hash: (body) => engine.hash(ID, body.rel),
        'read-many': (body) => engine.readMany(ID, body.rels, body.options),
        move: (body) => engine.move(ID, body),
        delete: (body) => engine.delete(ID, body),
        'remove-temp': (body) => engine.removeTemp(ID, body),
    }
    const page = createNodeFolderBackend({
        authHeader: async () => '',
        fetch: async (url, init) => {
            const route = url.slice(url.lastIndexOf('/') + 1)
            const bytes = init.body as Uint8Array
            const header = (init.headers as Record<string, string>)['x-risu-folder-args']
            const answer = await (route === 'write'
                ? engine.write(ID, parseWriteArgs(header, bytes.length).args, Buffer.from(bytes))
                : routes[route](JSON.parse(init.body as string) as Body))
            return answer.frame === undefined ? Response.json(answer, { status: answer.ok ? 200 : 409 }) : new Response(answer.frame)
        },
    })
    // The rig binds a desktop folder; the calls go to the workspace.
    return {
        ...page,
        checkRoot: () => page.checkRoot(ROOT),
        list: (_at, ...rest) => page.list(ROOT, ...rest),
        hash: (_at, ...rest) => page.hash(ROOT, ...rest),
        readMany: (_at, ...rest) => page.readMany(ROOT, ...rest),
        write: (_at, ...rest) => page.write(ROOT, ...rest),
        move: (_at, ...rest) => page.move(ROOT, ...rest),
        delete: (_at, ...rest) => page.delete(ROOT, ...rest),
        removeTemp: (_at, ...rest) => page.removeTemp(ROOT, ...rest),
    }
}

const files = (): Record<string, string> => Object.fromEntries(nodeFs.readdirSync(nodePath.join(root, ID)).sort()
    .map((name) => [name, nodeFs.readFileSync(nodePath.join(root, ID, name), 'utf8')]))

beforeEach(async () => {
    root = nodeFs.realpathSync.native(nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'undo-linux-')))
    nodeFs.mkdirSync(nodePath.join(root, ID))
    setPageStorageMode({ kind: 'store2' })
    rig = createRig(h)
    h.backend = serverBackend(createWorkspaceEngine({
        fs: { constants: nodeFs.constants, promises: linuxDisk(root, 'folds') },
        realRoot: root, caps: { maxBytes: 1 << 20, maxFiles: 100 }, isOn: () => true, platform: 'linux',
    }))
    await rig.bind()
})

afterEach(() => {
    rig.dispose()
    resetPageStorageModeForTests()
    nodeFs.rmSync(root, { recursive: true, force: true })
})

describe('S8 a rename by letter case, made as a delete and a create', () => {
    test.each([
        ['the same text', 'v0', 'skip'], ['the same text', 'v0', 'restore-anyway'],
        ['another text', 'v1', 'skip'], ['another text', 'v1', 'restore-anyway'],
    ] as const)('(RR) README.md with %s (%s), %s: the file stays and both names are listed', async (_what, made, choice) => {
        for (const [name, text] of [['readme.md', 'v0'], ['b.md', 'w0']]) {
            nodeFs.writeFileSync(nodePath.join(root, ID, name), text)
        }
        await ops.remove('readme.md', 'v0')
        await ops.create('README.md', made)
        await ops.edit('b.md', 'w0', 'w1')
        const left = [{ rel: 'README.md', reason: 'chained' }, { rel: 'readme.md', reason: 'blocked' }]

        const first = await ops.reply()
        if (first.kind !== 'choose') {
            throw new Error(`expected a choice, got ${JSON.stringify(first)}`)
        }
        const answer = await executeFolderUndo(first.ticket, choice)
        expect(files()).toEqual({ 'README.md': made, 'b.md': 'w0' })
        expect(first).toMatchObject({ conflicts: left, offer: 'rest' })
        expect(answer).toMatchObject({ restored: 1, total: 1, stop: null, skipped: left })
        expect(await replyUndoAvailable('ws1', rig.canon, 'r1')).toBe(true)
        expect(await ops.reply()).toMatchObject({ kind: 'choose', conflicts: left, offer: 'close' })
        expect(files()).toEqual({ 'README.md': made, 'b.md': 'w0' })
    })
})
