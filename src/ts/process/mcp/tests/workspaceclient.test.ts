/**
 * T17: the workspace client. It acts only on the workspace the run is bound to, reads and writes through the
 * workspace model, and answers every failure as an `{error}` result. Drives the real client and the real model
 * over a plain in-memory database.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, UtilityWorkspace } from '../../../storage/database.svelte'
import type { ByteStore } from '../../../storage/store/contract'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { resetWorkspaceLimitsForTests, setWorkspaceLimit } from '../../utility/workspace/workspaceLimits'
import { newToolLoop, type ToolLoopState } from '../../request/toolLoop'

vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} } }))

const h = vi.hoisted(() => ({ store: null as ByteStore | null, gate: null as Promise<void> | null }))
vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStore: async () => {
        await h.gate
        return h.store
    },
}))
vi.mock('src/ts/platform', () => ({ isMobile: false, isIOS: () => false }))

import { DBState } from '../../../stores.svelte'
import { listFiles, readText, WORKSPACE_LIMITS } from '../../utility/workspace/workspaceModel.svelte'
import { READ_FILE_MAX_BYTES, SEARCH_MATCH_MAX, WORKSPACE_TOOLS, WorkspaceClient } from '../workspaceclient'

type Result = Record<string, unknown>

function seed(workspaces: UtilityWorkspace[]): void {
    DBState.db = { utilityWorkspaces: workspaces } as unknown as Database
}

function file(id: string, path: string, text?: string, size?: number) {
    return { id, path, ...(text === undefined ? {} : { text }), size: size ?? new TextEncoder().encode(text ?? '').length, mtime: 1 }
}

function loopFor(workspaceId: string | null): ToolLoopState {
    const loop = newToolLoop(null)
    if (workspaceId !== null) {
        loop.workspace = { id: workspaceId }
    }
    return loop
}

async function call(name: string, args: unknown, workspaceId: string | null = 'ws-a'): Promise<Result> {
    const content = await new WorkspaceClient().callTool(name, args, { toolLoop: loopFor(workspaceId) })
    expect(content).toHaveLength(1)
    const first = content[0]
    return JSON.parse(first.type === 'text' ? first.text : '') as Result
}

function files(workspaceId = 'ws-a') {
    return listFiles(workspaceId).map(f => f.path).sort()
}

beforeEach(() => {
    resetWorkspaceLimitsForTests()
    h.store = createMemoryByteStore()
    h.gate = null
    seed([
        { id: 'ws-a', name: 'A', createdAt: 1, files: [file('f1', 'notes/a.md', 'alpha\nbeta\ngamma\n'), file('f2', 'SKILL.md', '---\nname: x\n---\nbody')] },
        { id: 'ws-b', name: 'B', createdAt: 1, files: [file('g1', 'secret.md', 'other workspace')] },
    ])
})

describe('the client as a server', () => {
    test('lists no tools itself; the run advertises the constant descriptors', async () => {
        expect(await new WorkspaceClient().getToolList()).toEqual([])
        expect(WORKSPACE_TOOLS.map(t => t.name)).toEqual(['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'delete_file', 'move_file'])
    })

    test('without a bound workspace every tool is refused and nothing changes', async () => {
        expect(await call('write_file', { path: 'x.md', text: 'x' }, null)).toMatchObject({ error: expect.stringContaining('No workspace') })
        expect(await call('read_file', { path: 'notes/a.md' }, null)).toHaveProperty('error')
        expect(files()).toEqual(['SKILL.md', 'notes/a.md'])
    })

    test('a bound workspace that no longer exists is an error result', async () => {
        expect(await call('list_files', {}, 'ws-gone')).toMatchObject({ error: expect.stringContaining('no longer exists') })
    })

    test('a workspace_id argument is ignored: the run\'s workspace is the only one touched', async () => {
        const result = await call('write_file', { workspace_id: 'ws-b', path: 'x.md', text: 'x' })
        expect(result).toMatchObject({ path: 'x.md', created: true })
        expect(files('ws-a')).toContain('x.md')
        expect(files('ws-b')).toEqual(['secret.md'])
        expect(await call('read_file', { workspace_id: 'ws-b', path: 'secret.md' })).toHaveProperty('error')
        expect(await call('list_files', { workspaceId: 'ws-b' })).toMatchObject({ files: expect.arrayContaining([expect.objectContaining({ path: 'x.md' })]) })
    })

    test('an unknown tool, bad arguments and a throwing argument are error results, never throws', async () => {
        expect(await call('format_disk', {})).toMatchObject({ error: expect.stringContaining('Unknown workspace tool') })
        expect(await call('toString', {})).toMatchObject({ error: expect.stringContaining('Unknown workspace tool') })
        expect(await call('write_file', { path: 5, text: 'x' })).toHaveProperty('error')
        expect(await call('write_file', { path: 'x.md' })).toHaveProperty('error')
        expect(await call('write_file', undefined)).toHaveProperty('error')
        const hostile = { get path(): string { throw new Error('boom') } }
        expect(await call('read_file', hostile)).toMatchObject({ error: expect.stringContaining('boom') })
    })
})

describe('the read tools', () => {
    test('list_files lists every file or the files under a directory, sorted', async () => {
        expect(await call('list_files', {})).toEqual({ files: [
            { path: 'SKILL.md', size: 20, mtime: 1 },
            { path: 'notes/a.md', size: 17, mtime: 1 },
        ] })
        expect((await call('list_files', { dir: 'notes/' }) as { files: { path: string }[] }).files.map(f => f.path)).toEqual(['notes/a.md'])
        expect(await call('list_files', { dir: 'note' })).toEqual({ files: [] })
        expect(await call('list_files', { dir: '../x' })).toHaveProperty('error')
    })

    test('read_file returns the lines with their range and also serves SKILL.md in full', async () => {
        expect(await call('read_file', { path: 'notes/a.md' })).toEqual({
            path: 'notes/a.md', size: 17, totalLines: 3, startLine: 1, endLine: 3, text: 'alpha\nbeta\ngamma', truncated: false,
        })
        expect(await call('read_file', { path: 'notes/a.md', offset: 2, limit: 1 })).toMatchObject({ startLine: 2, endLine: 2, text: 'beta', truncated: false })
        expect(await call('read_file', { path: 'notes/a.md', offset: 9 })).toMatchObject({ startLine: 0, endLine: 0, text: '', truncated: false })
        expect(await call('read_file', { path: './SKILL.md' })).toMatchObject({ text: '---\nname: x\n---\nbody' })
        expect(await call('read_file', { path: 'missing.md' })).toMatchObject({ code: 'not-found' })
        expect(await call('read_file', { path: 'notes/a.md', offset: 0 })).toHaveProperty('error')
        expect(await call('read_file', { path: 'a\\b' })).toMatchObject({ code: 'bad-path' })
    })

    test('read_file returns at most 64 KiB per call and says so', async () => {
        const line = 'x'.repeat(99)
        const big = Array.from({ length: 2000 }, () => line).join('\n')
        seed([{ id: 'ws-a', name: 'A', createdAt: 1, files: [file('f1', 'big.txt', big)] }])

        const first = await call('read_file', { path: 'big.txt' }) as { text: string, truncated: boolean, endLine: number }
        expect(new TextEncoder().encode(first.text).length).toBeLessThanOrEqual(READ_FILE_MAX_BYTES)
        expect(first.truncated).toBe(true)
        expect(first.endLine).toBeLessThan(2000)
        const next = await call('read_file', { path: 'big.txt', offset: first.endLine + 1 }) as { startLine: number }
        expect(next.startLine).toBe(first.endLine + 1)
    })

    test('a single line longer than the cap is cut, not dropped', async () => {
        seed([{ id: 'ws-a', name: 'A', createdAt: 1, files: [file('f1', 'long.txt', 'あ'.repeat(40000))] }])
        const result = await call('read_file', { path: 'long.txt' }) as { text: string, truncated: boolean }
        expect(result.truncated).toBe(true)
        expect(new TextEncoder().encode(result.text).length).toBeLessThanOrEqual(READ_FILE_MAX_BYTES)
        expect(result.text.length).toBeGreaterThan(1000)
    })

    test('search_files finds a plain substring, case-insensitively unless asked, within a prefix', async () => {
        expect(await call('search_files', { query: 'BETA' })).toEqual({ matches: [{ path: 'notes/a.md', line: 2, text: 'beta' }], truncated: false })
        expect(await call('search_files', { query: 'BETA', case_sensitive: true })).toEqual({ matches: [], truncated: false })
        expect(await call('search_files', { query: 'a', path_prefix: 'SKILL' })).toEqual({ matches: [{ path: 'SKILL.md', line: 2, text: 'name: x' }], truncated: false })
        expect(await call('search_files', { query: 'a', path_prefix: 'notes/' })).toMatchObject({ matches: [{ path: 'notes/a.md', line: 1 }, { path: 'notes/a.md', line: 2 }, { path: 'notes/a.md', line: 3 }] })
        expect(await call('search_files', { query: '.*' })).toEqual({ matches: [], truncated: false })
        expect(await call('search_files', { query: '' })).toHaveProperty('error')
    })

    test('search_files stops at the match cap and cuts long lines', async () => {
        const body = Array.from({ length: SEARCH_MATCH_MAX + 50 }, () => `hit ${'y'.repeat(400)}`).join('\n')
        seed([{ id: 'ws-a', name: 'A', createdAt: 1, files: [file('f1', 'many.txt', body)] }])
        const result = await call('search_files', { query: 'hit' }) as { matches: { text: string }[], truncated: boolean }
        expect(result.matches).toHaveLength(SEARCH_MATCH_MAX)
        expect(result.truncated).toBe(true)
        expect(result.matches[0].text).toHaveLength(300)
    })
})

describe('a placeholder file whose text could not be read', () => {
    beforeEach(() => {
        seed([{ id: 'ws-a', name: 'A', createdAt: 1, files: [file('f1', 'lost.md', undefined, 40), file('f2', 'ok.md', 'needle here')] }])
    })

    test('read and edit answer an error, never an empty file; list marks it', async () => {
        expect(await call('read_file', { path: 'lost.md' })).toMatchObject({ code: 'damaged' })
        expect(await call('edit_file', { path: 'lost.md', old_text: 'a', new_text: 'b' })).toMatchObject({ code: 'damaged' })
        expect(readText('ws-a', 'lost.md')).toEqual({ state: 'damaged' })
        expect(await call('list_files', {})).toEqual({ files: [
            { path: 'lost.md', size: 40, mtime: 1, damaged: true },
            { path: 'ok.md', size: 11, mtime: 1 },
        ] })
    })

    test('search skips it, names it, and still searches the rest', async () => {
        expect(await call('search_files', { query: 'needle' })).toEqual({
            matches: [{ path: 'ok.md', line: 1, text: 'needle here' }], truncated: false, damaged: ['lost.md'],
        })
    })

    test('write replaces it and delete removes it', async () => {
        expect(await call('write_file', { path: 'lost.md', text: 'fresh' })).toMatchObject({ path: 'lost.md', size: 5, created: false })
        expect(readText('ws-a', 'lost.md')).toEqual({ state: 'ok', text: 'fresh' })
        seed([{ id: 'ws-a', name: 'A', createdAt: 1, files: [file('f1', 'lost.md', undefined, 40)] }])
        expect(await call('delete_file', { path: 'lost.md' })).toEqual({ path: 'lost.md', deleted: true })
        expect(files()).toEqual([])
    })
})

describe('the mutating tools', () => {
    test('write_file creates or replaces and reports the size', async () => {
        expect(await call('write_file', { path: './dir/new.md', text: 'héllo' })).toEqual({ path: 'dir/new.md', size: 6, created: true })
        expect(await call('write_file', { path: 'dir/new.md', text: 'x' })).toEqual({ path: 'dir/new.md', size: 1, created: false })
        expect(readText('ws-a', 'dir/new.md')).toEqual({ state: 'ok', text: 'x' })
    })

    test('write_file refusals come back as error results and change nothing', async () => {
        const big = 'x'.repeat(WORKSPACE_LIMITS.fileBytes + 1)
        expect(await call('write_file', { path: 'big.md', text: big })).toMatchObject({ code: 'file-too-large' })
        expect(await call('write_file', { path: '../up.md', text: 'x' })).toMatchObject({ code: 'bad-path' })
        expect(await call('write_file', { path: 'NOTES/A.md', text: 'x' })).toMatchObject({ code: 'collision' })
        expect(await call('write_file', { path: 'bin.md', text: 'a\u0000b' })).toMatchObject({ code: 'bad-text' })
        expect(files()).toEqual(['SKILL.md', 'notes/a.md'])
    })

    test('write_file past the workspace count cap is refused', async () => {
        seed([{ id: 'ws-a', name: 'A', createdAt: 1, files: Array.from({ length: WORKSPACE_LIMITS.workspaceFiles }, (_, i) => file(`f${i}`, `f${i}.md`, '')) }])
        expect(await call('write_file', { path: 'one-more.md', text: '' })).toMatchObject({ code: 'too-many-files' })
    })

    test('edit_file replaces exactly one match, refuses an ambiguous or missing one, and replace_all replaces every match', async () => {
        seed([{ id: 'ws-a', name: 'A', createdAt: 1, files: [file('f1', 'e.md', 'one two one')] }])
        expect(await call('edit_file', { path: 'e.md', old_text: 'two', new_text: '2' })).toEqual({ path: 'e.md', size: 9, replacements: 1 })
        expect(await call('edit_file', { path: 'e.md', old_text: 'one', new_text: '1' })).toMatchObject({ code: 'ambiguous-match' })
        expect(await call('edit_file', { path: 'e.md', old_text: 'zzz', new_text: '1' })).toMatchObject({ code: 'no-match' })
        expect(await call('edit_file', { path: 'e.md', old_text: '', new_text: '1' })).toHaveProperty('error')
        expect(readText('ws-a', 'e.md')).toEqual({ state: 'ok', text: 'one 2 one' })
        expect(await call('edit_file', { path: 'e.md', old_text: 'one', new_text: '1', replace_all: true })).toMatchObject({ replacements: 2 })
        expect(readText('ws-a', 'e.md')).toEqual({ state: 'ok', text: '1 2 1' })
        expect(await call('edit_file', { path: 'nope.md', old_text: 'a', new_text: 'b' })).toMatchObject({ code: 'not-found' })
    })

    test('a replacement text containing $ patterns is inserted literally', async () => {
        seed([{ id: 'ws-a', name: 'A', createdAt: 1, files: [file('f1', 'e.md', 'a')] }])
        await call('edit_file', { path: 'e.md', old_text: 'a', new_text: '$& $1 $$' })
        expect(readText('ws-a', 'e.md')).toEqual({ state: 'ok', text: '$& $1 $$' })
    })

    test('delete_file is final and an unknown file is an error', async () => {
        expect(await call('delete_file', { path: 'notes/a.md' })).toEqual({ path: 'notes/a.md', deleted: true })
        expect(files()).toEqual(['SKILL.md'])
        expect(await call('delete_file', { path: 'notes/a.md' })).toMatchObject({ code: 'not-found' })
    })

    test('move_file keeps the file and its text, refuses an existing destination unless overwrite is set', async () => {
        const idBefore = listFiles('ws-a').find(f => f.path === 'notes/a.md')?.id
        expect(await call('move_file', { from: 'notes/a.md', to: 'moved/a.md' })).toEqual({ from: 'notes/a.md', to: 'moved/a.md' })
        expect(listFiles('ws-a').find(f => f.path === 'moved/a.md')?.id).toBe(idBefore)
        expect(readText('ws-a', 'moved/a.md')).toEqual({ state: 'ok', text: 'alpha\nbeta\ngamma\n' })

        expect(await call('move_file', { from: 'moved/a.md', to: 'SKILL.md' })).toMatchObject({ code: 'collision' })
        expect(files()).toEqual(['SKILL.md', 'moved/a.md'])
        expect(await call('move_file', { from: 'moved/a.md', to: 'SKILL.md', overwrite: true })).toEqual({ from: 'moved/a.md', to: 'SKILL.md' })
        expect(files()).toEqual(['SKILL.md'])
        expect(readText('ws-a', 'SKILL.md')).toEqual({ state: 'ok', text: 'alpha\nbeta\ngamma\n' })
    })

    test('an overwrite move onto a destination that does not exist is a plain move', async () => {
        expect(await call('move_file', { from: 'notes/a.md', to: 'fresh/a.md', overwrite: true })).toEqual({ from: 'notes/a.md', to: 'fresh/a.md' })
        expect(files()).toEqual(['SKILL.md', 'fresh/a.md'])
    })

    test('only overwrite: true replaces; a truthy non-boolean overwrite is refused like no overwrite', async () => {
        // The approval prompt warns of a delete only for overwrite === true, so the tool must not delete on anything else.
        for (const overwrite of ['true', 1]) {
            expect(await call('move_file', { from: 'notes/a.md', to: 'SKILL.md', overwrite })).toMatchObject({ code: 'collision' })
        }
        expect(files()).toEqual(['SKILL.md', 'notes/a.md'])
        expect(readText('ws-a', 'SKILL.md')).not.toEqual(readText('ws-a', 'notes/a.md'))
    })

    test('a refused overwrite move leaves the destination in place', async () => {
        expect(await call('move_file', { from: 'missing.md', to: 'SKILL.md', overwrite: true })).toMatchObject({ code: 'not-found' })
        expect(readText('ws-a', 'SKILL.md')).toMatchObject({ state: 'ok' })
    })
})

describe('files and lists above the old sizes', () => {
    const MIB = 1024 * 1024

    function counted(count: number, counter: { reads: number }): UtilityWorkspace['files'] {
        return Array.from({ length: count }, (_, index) => {
            const path = `f${String(index).padStart(5, '0')}.md`
            return { id: `f${index}`, get path() { counter.reads++; return path }, text: 'alpha', size: 5, mtime: 1 }
        })
    }

    test('R: edit_file shrinks a file above the per-file limit but cannot grow it', async () => {
        seed([{ id: 'ws-a', name: 'A', createdAt: 1, files: [file('f1', 'big.md', 'x'.repeat(3 * MIB) + 'END', 3 * MIB + 3)] }])
        expect(await call('edit_file', { path: 'big.md', old_text: 'END', new_text: 'E' })).toMatchObject({ size: 3 * MIB + 1 })
        expect(await call('edit_file', { path: 'big.md', old_text: 'E', new_text: 'EEE' })).toMatchObject({ code: 'file-too-large' })
    })

    test('R: list_files gives 500 entries with the total and the next offset, and the offsets cover every file once', async () => {
        seed([{ id: 'ws-a', name: 'A', createdAt: 1, files: Array.from({ length: 1200 }, (_, index) => file(`f${index}`, `f${index}.md`, '')) }])
        const seen: string[] = []
        let offset: number | undefined
        for (let page = 0; page < 5; page++) {
            const result = await call('list_files', offset === undefined ? {} : { offset }) as { files: { path: string }[], total?: number, nextOffset?: number }
            if (page === 0) {
                expect(result.files).toHaveLength(500)
                expect(result.total).toBe(1200)
                expect(result.nextOffset).toBe(501)
            }
            seen.push(...result.files.map(entry => entry.path))
            if (result.nextOffset === undefined) {
                break
            }
            offset = result.nextOffset
        }
        expect(seen).toHaveLength(1200)
        expect(new Set(seen).size).toBe(1200)
        expect(seen).toEqual([...seen].sort())
    })

    test('R: search_files reads each file path a bounded number of times', async () => {
        const counter = { reads: 0 }
        seed([{ id: 'ws-a', name: 'A', createdAt: 1, files: counted(2000, counter) }])
        expect(await call('search_files', { query: 'nothing here' })).toEqual({ matches: [], truncated: false })
        expect(counter.reads).toBeLessThan(20_000)
    })

    test('G: search keeps denied files out of matches and damaged names, and sorts the rest', async () => {
        seed([{
            id: 'ws-a', name: 'A', createdAt: 1, config: { v: 1, denyPaths: ['secret/**'] },
            files: [
                file('f1', 'z.md', 'needle z'), file('f2', 'secret/a.md', 'needle secret'), file('f3', 'lost.md', undefined, 4),
                file('f4', 'secret/lost.md', undefined, 4), file('f5', 'a.md', 'needle a'), file('f6', 'aa/lost.md', undefined, 4),
            ],
        } as UtilityWorkspace])
        expect(await call('search_files', { query: 'needle' })).toEqual({
            matches: [{ path: 'a.md', line: 1, text: 'needle a' }, { path: 'z.md', line: 1, text: 'needle z' }],
            truncated: false,
            damaged: ['aa/lost.md', 'lost.md'],
        })
    })
})

describe('the limits of the writing tools', () => {
    const MIB = 1024 * 1024

    test('raised limits let write_file and edit_file grow past the starting values, and lowered ones refuse', async () => {
        expect(await call('write_file', { path: 'two.md', text: 'x'.repeat(2 * MIB) })).toMatchObject({ code: 'file-too-large' })
        await setWorkspaceLimit('fileMiB', 4)
        expect(await call('write_file', { path: 'two.md', text: 'x'.repeat(2 * MIB) + 'END' })).toMatchObject({ size: 2 * MIB + 3 })
        expect(await call('edit_file', { path: 'two.md', old_text: 'END', new_text: 'ENDEND' })).toMatchObject({ size: 2 * MIB + 6 })
        await setWorkspaceLimit('workspaceFiles', 3)
        expect(await call('write_file', { path: 'four.md', text: 'x' })).toMatchObject({ code: 'too-many-files' })
        await setWorkspaceLimit('fileMiB', 1)
        expect(await call('edit_file', { path: 'two.md', old_text: 'ENDEND', new_text: 'ENDENDEND' })).toMatchObject({ code: 'file-too-large' })
    })

    /** Holds the store read of the limits open while `during` runs, then lets the call finish. */
    async function heldCall(name: string, args: unknown, during: () => void, signal?: AbortSignal): Promise<Result> {
        let release!: () => void
        h.gate = new Promise<void>(resolve => { release = resolve })
        const loop = newToolLoop(signal)
        loop.workspace = { id: 'ws-a' }
        const running = new WorkspaceClient().callTool(name, args, { toolLoop: loop })
        during()
        release()
        const content = await running
        h.gate = null
        const first = content[0]
        return JSON.parse(first.type === 'text' ? first.text : '') as Result
    }

    test('arguments changed while the limits are read do not change what is written', async () => {
        const write = { path: 'held.md', text: 'approved' }
        await heldCall('write_file', write, () => { write.path = 'other.md'; write.text = 'changed' })
        expect(readText('ws-a', 'held.md')).toEqual({ state: 'ok', text: 'approved' })
        expect(readText('ws-a', 'other.md')).toEqual({ state: 'missing' })

        const edit = { path: 'held.md', old_text: 'approved', new_text: 'edited', replace_all: false }
        await heldCall('edit_file', edit, () => { edit.path = 'notes/a.md'; edit.old_text = 'alpha'; edit.new_text = 'changed' })
        expect(readText('ws-a', 'held.md')).toEqual({ state: 'ok', text: 'edited' })
        expect(readText('ws-a', 'notes/a.md')).toEqual({ state: 'ok', text: 'alpha\nbeta\ngamma\n' })
    })

    test('a run stopped while the limits are read writes nothing', async () => {
        for (const [name, args] of [['write_file', { path: 'notes/a.md', text: 'new' }], ['edit_file', { path: 'notes/a.md', old_text: 'alpha', new_text: 'new' }]] as const) {
            const controller = new AbortController()
            await heldCall(name, args, () => controller.abort(), controller.signal)
            expect(readText('ws-a', 'notes/a.md')).toEqual({ state: 'ok', text: 'alpha\nbeta\ngamma\n' })
        }
    })
})
