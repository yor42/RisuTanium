// @vitest-environment node
/**
 * The workspace files panel module against the real `server/node/server.cjs` (#2622): the page's own Node folder backend sends
 * its requests over real HTTP to a child server, so the bytes, the NFC name and the refusal codes are the engine's. This is a
 * compatibility guard for the reused `fs/*` routes (the raw routes already pass before; the page module is new).
 */
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import type { NodeFolderSource } from 'src/ts/process/mcp/folder/folderBackendNode'
import { downloadWorkspaceFile, listWorkspaceDir, uploadWorkspaceBatch, uploadWorkspaceFile } from 'src/ts/process/utility/nodeWorkspace/nodeWorkspaceFiles'
import { startNodeServer, type NodeServerFixture, type NodeServerOptions } from './nodeServerFixture'

const ID = 'aaaaaaaa-1111-4111-8111-11111111111a'

let fixtures: NodeServerFixture[] = []

afterEach(async () => {
    for (const fixture of fixtures) {
        await fixture.stop()
    }
    fixtures = []
}, 60_000)

async function start(options: NodeServerOptions = {}): Promise<{ fixture: NodeServerFixture, deps: NodeFolderSource }> {
    const fixture = await startNodeServer(options)
    fixtures.push(fixture)
    const response = await fetch(`${fixture.baseUrl}/api/workspace/${ID}/switch`, {
        method: 'PUT',
        headers: { 'risu-auth': await fixture.authHeader(), 'content-type': 'application/json' },
        body: JSON.stringify({ on: true }),
    })
    expect(response.status).toBe(200)
    const deps: NodeFolderSource = {
        origin: fixture.baseUrl,
        authHeader: () => fixture.authHeader(),
        fetch: (url, init) => fetch(url, init),
    }
    return { fixture, deps }
}

const folderOf = (fixture: NodeServerFixture) => join(fixture.saveDir, '__workspaces', ID)
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const yes = async () => true

function picked(name: string, bytes: Uint8Array): Pick<File, 'name' | 'size' | 'arrayBuffer'> {
    return { name, size: bytes.byteLength, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer }
}

describe('WS-T10 the panel module over the real server', () => {
    test('(guard) a binary file and an NFD name upload, list and download byte-equal', async () => {
        const { fixture, deps } = await start()
        const binary = new Uint8Array(randomBytes(4096))
        binary[0] = 0
        binary[1] = 255

        const outcome = await uploadWorkspaceFile(ID, '', picked('é.bin', binary), yes, { deps })

        expect(outcome).toEqual({ kind: 'uploaded', name: 'é.bin', replaced: false })
        expect(sha(readFileSync(join(folderOf(fixture), 'é.bin')))).toBe(sha(binary))
        const listing = await listWorkspaceDir(ID, '', deps)
        if (listing.ok === false) throw new Error('listing failed')
        const entry = listing.entries.find((candidate) => candidate.name === 'é.bin')
        expect(entry).toMatchObject({ kind: 'file', size: 4096 })
        const downloaded = await downloadWorkspaceFile(ID, '', entry!, deps)
        if (downloaded.kind !== 'bytes') throw new Error('no bytes')
        expect(sha(downloaded.bytes)).toBe(sha(binary))
    }, 60_000)

    test('(guard) a file changed on the host while the prompt is open is not overwritten: changed, and the host copy stays', async () => {
        const { fixture, deps } = await start()
        await uploadWorkspaceFile(ID, '', picked('a.txt', new TextEncoder().encode('first')), yes, { deps })

        const outcome = await uploadWorkspaceFile(ID, '', picked('a.txt', new TextEncoder().encode('second')), async () => {
            writeFileSync(join(folderOf(fixture), 'a.txt'), 'host edit')
            return true
        }, { deps })

        expect(outcome).toMatchObject({ kind: 'refused', reason: 'changed', stop: false })
        expect(readFileSync(join(folderOf(fixture), 'a.txt'), 'utf8')).toBe('host edit')
    }, 60_000)

    test('(guard) a confirmed replace of an unchanged file lands, and No leaves it', async () => {
        const { fixture, deps } = await start()
        await uploadWorkspaceFile(ID, '', picked('a.txt', new TextEncoder().encode('first')), yes, { deps })

        const kept = await uploadWorkspaceFile(ID, '', picked('a.txt', new TextEncoder().encode('second')), async () => false, { deps })
        expect(kept).toEqual({ kind: 'kept', name: 'a.txt' })
        expect(readFileSync(join(folderOf(fixture), 'a.txt'), 'utf8')).toBe('first')

        const replaced = await uploadWorkspaceFile(ID, '', picked('a.txt', new TextEncoder().encode('second')), yes, { deps })
        expect(replaced).toEqual({ kind: 'uploaded', name: 'a.txt', replaced: true })
        expect(readFileSync(join(folderOf(fixture), 'a.txt'), 'utf8')).toBe('second')
    }, 60_000)

    test('(guard) the file cap of the server stops the batch with full', async () => {
        const { deps } = await start({ env: { RISU_WORKSPACE_MAX_FILES: '2' } })
        const files = ['a.txt', 'b.txt', 'c.txt', 'd.txt'].map((name) => picked(name, new TextEncoder().encode(name)))

        const batch = await uploadWorkspaceBatch(ID, '', files, yes, { deps })

        expect(batch.outcomes.map((outcome) => outcome.kind)).toEqual(['uploaded', 'uploaded', 'refused'])
        expect(batch.outcomes[2]).toMatchObject({ reason: 'full', stop: true })
        expect(batch.skipped).toBe(1)
    }, 60_000)

    test('(guard) a name the engine grammar refuses is bad-name and the batch continues', async () => {
        const { fixture, deps } = await start()

        const batch = await uploadWorkspaceBatch(ID, '', [picked('a:b.txt', new Uint8Array([1])), picked('ok.txt', new Uint8Array([2]))], yes, { deps })

        expect(batch.outcomes[0]).toMatchObject({ kind: 'refused', reason: 'bad-name', stop: false })
        expect(batch.outcomes[1]).toMatchObject({ kind: 'uploaded' })
        expect(readFileSync(join(folderOf(fixture), 'ok.txt'))[0]).toBe(2)
    }, 60_000)
})
