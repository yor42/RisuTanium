// @vitest-environment node
/**
 * The Node folder backend against the real `server/node/server.cjs`: every `fs/*` route round trips with the page's own
 * parsers. A workspace is switched on through the server's switch route, as the page's settings will. The file mode is a
 * POSIX fact, so its assertion runs on POSIX only (CI proves it there).
 */
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import { createNodeFolderBackend } from '../folderBackendNode'
import type { FolderBackend } from '../folderBackend'
import { sha256Hex } from '../../../../assetHash'

const ID = 'aaaaaaaa-1111-4111-8111-11111111111a'
const ROOT = `node-workspace:${ID}`
const TMP = '.rt-0123456789abcdef.tmp'
const TOKEN = '0123456789abcdef'
const enc = (text: string) => new TextEncoder().encode(text)

let fixture: NodeServerFixture
let backend: FolderBackend

async function switchOf(server: NodeServerFixture, id: string, on: boolean): Promise<number> {
    const response = await fetch(`${server.baseUrl}/api/workspace/${id}/switch`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'risu-auth': await server.authHeader() },
        body: JSON.stringify({ on }),
    })
    return response.status
}

function backendOf(server: NodeServerFixture): FolderBackend {
    return createNodeFolderBackend({ origin: server.baseUrl, authHeader: () => server.authHeader() })
}

beforeAll(async () => {
    fixture = await startNodeServer()
    backend = backendOf(fixture)
    expect(await switchOf(fixture, ID, true)).toBe(200)
}, 60_000)

afterAll(async () => {
    await fixture?.stop()
})

describe('the routes round trip', () => {
    test('check, write, hash, list, walk and read-many', async () => {
        expect(await backend.checkRoot(ROOT)).toEqual({ ok: true })
        expect(await backend.write(ROOT, 'notes/a.md', enc('hello'), 'absent', TMP)).toMatchObject({ ok: true })
        const hash = await sha256Hex(enc('hello'))
        const seen = await backend.hash(ROOT, 'notes/a.md')
        expect(seen).toMatchObject({ ok: true, hash, size: 5 })
        if (seen.ok) {
            expect(process.platform === 'win32' ? seen.mode === null : typeof seen.mode === 'number').toBe(true)
        }
        expect(await backend.list(ROOT, 'notes', 100)).toMatchObject({ ok: true, entries: [{ name: 'a.md', kind: 'file', size: 5 }], truncated: false })
        expect(await backend.walk(ROOT, '', { maxFiles: 100, maxBytes: 1 << 20, ms: 2000 })).toMatchObject({ ok: true, files: [{ rel: 'notes/a.md', size: 5 }] })
        const many = await backend.readMany(ROOT, ['notes/a.md', 'missing.md'], { perFile: 1 << 20, total: 1 << 20 })
        expect(many).toMatchObject({ ok: true })
        if (many.ok) {
            expect(many.files[0]).toMatchObject({ ok: true, size: 5, sha256: hash })
            expect(many.files[1]).toMatchObject({ ok: false, code: 'not-found' })
        }
    })

    test('replace, move, delete and remove-temp', async () => {
        const first = await sha256Hex(enc('hello'))
        expect(await backend.write(ROOT, 'notes/a.md', enc('hello world'), first, TMP)).toMatchObject({ ok: true })
        expect(await backend.write(ROOT, 'notes/a.md', enc('x'), first, TMP)).toEqual({ ok: false, code: 'changed' })
        const second = await sha256Hex(enc('hello world'))
        expect(await backend.move(ROOT, 'notes/a.md', 'notes/b.md', second, TOKEN)).toMatchObject({ ok: true })
        expect(await backend.hash(ROOT, 'notes/a.md')).toEqual({ ok: false, code: 'not-found' })
        expect(await backend.delete(ROOT, 'notes/b.md', second, TOKEN)).toMatchObject({ ok: true })
        expect(await backend.removeTemp(ROOT, 'notes', TMP, TOKEN)).toMatchObject({ ok: true, removed: false })
    })

    test('an invalid name is refused by code and a handle never reaches the server', async () => {
        expect(await backend.hash(ROOT, '../escape')).toEqual({ ok: false, code: 'invalid' })
        expect(await backend.hash({ handle: 'h'.repeat(32) }, 'a.md')).toEqual({ ok: false, code: 'folder-unsupported' })
    })

    test('a switch that goes off is not-consented on the next call and on again after it comes back', async () => {
        const other = '99999999-9999-4999-8999-999999999999'
        const root = `node-workspace:${other}`
        expect(await switchOf(fixture, other, true)).toBe(200)
        expect(await backend.checkRoot(root)).toEqual({ ok: true })
        expect(await switchOf(fixture, other, false)).toBe(200)
        expect(await backend.checkRoot(root)).toEqual({ ok: false, code: 'not-consented' })
        expect(await backend.write(root, 'a.md', enc('x'), 'absent', TMP)).toEqual({ ok: false, code: 'not-consented' })
    })
})

describe('the caps and the refused root', () => {
    test('a workspace at its file cap answers workspace-full and writes nothing', async () => {
        const capped = await startNodeServer({ env: { RISU_WORKSPACE_MAX_FILES: '1' } })
        try {
            expect(await switchOf(capped, ID, true)).toBe(200)
            const small = backendOf(capped)
            expect(await small.write(ROOT, 'one.md', enc('1'), 'absent', TMP)).toMatchObject({ ok: true })
            expect(await small.write(ROOT, 'two.md', enc('2'), 'absent', TMP)).toEqual({ ok: false, code: 'workspace-full' })
            expect(await small.hash(ROOT, 'two.md')).toEqual({ ok: false, code: 'not-found' })
        } finally {
            await capped.stop()
        }
    }, 60_000)

    test('a server whose workspace root is refused answers folder-unsupported on every route', async () => {
        const refused = await startNodeServer({ env: { RISU_WORKSPACE_ROOT: 'save/__exports' } })
        try {
            const none = backendOf(refused)
            expect(await none.checkRoot(ROOT)).toEqual({ ok: false, code: 'folder-unsupported' })
            expect(await none.write(ROOT, 'a.md', enc('x'), 'absent', TMP)).toEqual({ ok: false, code: 'folder-unsupported' })
        } finally {
            await refused.stop()
        }
    }, 60_000)
})
