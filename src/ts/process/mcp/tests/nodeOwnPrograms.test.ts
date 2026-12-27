// @vitest-environment node
/**
 * The page's side of the own programs of a Node server, and the rule that only the settings screen adds one. The server's
 * side is in `nodeMcpPrograms.test.ts` and `nodeProgramsLive.test.ts`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
    nodeAddOwnProgram, nodeCheckOwnProgram, nodeListOwnPrograms, nodeRemoveOwnProgram, setNodeProgramsSourceForTests,
} from '../nodePrograms'

vi.mock('src/ts/storage/tauriByteTransport', () => ({ transportKind: () => 'other' }))

const sent: Array<{ url: string, body: unknown }> = []

function answer(status: number, body: unknown): void {
    setNodeProgramsSourceForTests({
        authHeader: async () => 'auth',
        fetch: async (url, init) => {
            sent.push({ url, body: JSON.parse(String(init.body)) })
            return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
        },
    })
}

afterEach(() => {
    sent.length = 0
    setNodeProgramsSourceForTests()
})

describe('the page calls', () => {
    test('the list is the server\'s', async () => {
        answer(200, { programs: ['python'], unreadable: false })
        expect(await nodeListOwnPrograms()).toEqual({ state: 'loaded', programs: ['python'] })
        expect(sent).toEqual([{ url: '/api/mcp-programs/own-list', body: {} }])
        answer(200, { programs: [], unreadable: true })
        expect(await nodeListOwnPrograms()).toEqual({ state: 'unreadable' })
    })

    test('a server without the routes, or with the programs off, is unavailable', async () => {
        answer(404, '<html>Cannot POST</html>')
        expect(await nodeListOwnPrograms()).toEqual({ state: 'unavailable' })
    })

    test('any other failure rejects the list', async () => {
        answer(500, { ok: false, code: 'io' })
        await expect(nodeListOwnPrograms()).rejects.toThrow()
    })

    test('the reasons of the server are passed on, and anything else is not saved', async () => {
        answer(200, { ok: false, reason: 'script' })
        expect(await nodeCheckOwnProgram('a.bat')).toEqual({ ok: false, reason: 'script' })
        answer(200, { ok: true, program: 'python' })
        expect(await nodeAddOwnProgram(' python ')).toEqual({ ok: true, program: 'python' })
        expect(sent.at(-1)).toEqual({ url: '/api/mcp-programs/own-add', body: { program: ' python ' } })
        answer(404, '<html>Cannot POST</html>')
        expect(await nodeCheckOwnProgram('python')).toEqual({ ok: false, reason: 'not-saved' })
        answer(200, { ok: true })
        expect(await nodeRemoveOwnProgram('python')).toEqual({ ok: true })
        answer(200, { ok: false, reason: 'unreadable' })
        expect(await nodeRemoveOwnProgram('python')).toEqual({ ok: false, reason: 'unreadable' })
    })
})

describe('who adds a program', () => {
    const root = fileURLToPath(new URL('../../../../', import.meta.url))

    function sources(dir: string): string[] {
        return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
            const path = join(dir, entry.name)
            if (entry.isDirectory()) {
                return entry.name === 'tests' ? [] : sources(path)
            }
            return /\.(ts|svelte)$/.test(entry.name) && !entry.name.includes('.test.') ? [path] : []
        })
    }

    test('only the settings screen calls the add functions', () => {
        const callers = sources(root)
            .filter((path) => /\b(addOwnProgram|nodeAddOwnProgram)\b/.test(readFileSync(path, 'utf8')))
            .map((path) => relative(root, path).replaceAll('\\', '/'))
            .sort()
        expect(callers).toEqual([
            'lib/Setting/Pages/Advanced/OwnPrograms.svelte',
            'ts/process/mcp/nodePrograms.ts',
            'ts/process/mcp/ownPrograms.ts',
        ])
    })
})
