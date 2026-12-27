import { createHash } from 'node:crypto'
import { zipSync } from 'fflate'
import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../storage/database.svelte'

const world = vi.hoisted(() => ({ files: new Map<string, Uint8Array>() }))

vi.mock(import('../../../stores.svelte'), () => ({
    DBState: { db: {} as unknown as Database },
    selectedCharID: writable(-1),
}) as unknown as typeof import('../../../stores.svelte'))
vi.mock(import('../../../storage/store/appStore'), () => ({
    getAppStore: async () => ({ read: async (key: string) => ({ bytes: world.files.get(key) ?? null }) }),
}) as unknown as typeof import('../../../storage/store/appStore'))
// No bundled skill is offered to workspaces today, so a registry stand-in gives the duplicate-name and bundled legs a
// workspace candidate and the Iris leg an Iris-only skill.
vi.mock(import('../../../skills/registry'), () => ({
    bundledFor: (audience: string) => audience === 'workspace'
        ? [{ name: 'shared', description: 'bundled shared', body: 'BUNDLED BODY\n', audience: ['workspace'], hash: 'c'.repeat(64) }]
        : [{ name: 'cbs-basics', description: 'iris only', body: 'IRIS\n', audience: ['iris'], hash: 'd'.repeat(64) }],
}) as unknown as typeof import('../../../skills/registry'))

import { DBState } from '../../../stores.svelte'
import { libraryContentHash, clearLibraryReadMemo } from '../../utility/library/libraryRead'
import { newToolLoop } from '../../request/toolLoop'
import { READ_FILE_MAX_BYTES, WorkspaceClient } from '../workspaceclient'
import { markLooseRun } from '../../utility/library/looseRun'
import { LOOSE_TOOLS_KEY, refreshLooseTools } from '../../utility/library/looseTools.svelte'

// T9: read_skill resolves only against the skills enabled in the run's workspace, read live at call time.

const encoder = new TextEncoder()
const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
const SKILL_MD = '---\nname: my-skill\ndescription: d\n---\nUSER BODY\n'

interface Made { record: Record<string, unknown>, hash: string, id: string }

function makeSkill(id: string, name: string, extra: { path: string, text: string }[] = [], skillText = SKILL_MD): Made {
    const files = [{ path: 'SKILL.md', text: skillText }, ...extra]
    const entries: Record<string, Uint8Array> = {}
    for (const file of files) {
        entries[file.path] = encoder.encode(file.text)
    }
    const zip = zipSync(entries)
    const asset = `assets/sk-${sha(zip)}.risuskill`
    world.files.set(asset, zip)
    const hash = libraryContentHash(files)
    return {
        id, hash,
        record: { v: 1, id, kind: 'skill', name, description: `about ${name}`, hash, bytes: 10, files: files.length, importedAt: 1, source: { type: 'zip', name: 'x.zip' }, asset },
    }
}

const ref = (src: 'bundled' | 'user', id: string, hash: string) => ({ src, id, hash, at: 1 })

function seed(enabled: unknown[], library: Record<string, unknown>[]): void {
    DBState.db = { utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [], config: { v: 1, enabledSkills: enabled } }], utilityLibrary: library } as unknown as Database
}

async function readSkill(args: unknown, workspaceId = 'w1'): Promise<Record<string, unknown>> {
    const toolLoop = newToolLoop(null)
    toolLoop.workspace = { id: workspaceId }
    const [first] = await new WorkspaceClient().callTool('read_skill', args, { toolLoop })
    return JSON.parse((first as { text: string }).text) as Record<string, unknown>
}

beforeEach(() => {
    world.files.clear()
    clearLibraryReadMemo()
    seed([], [])
})

describe('read_skill resolution', () => {
    test('an Iris skill name is not found (M17: bundled resolution must stay workspace-audience only)', async () => {
        seed([ref('bundled', 'cbs-basics', 'd'.repeat(64))], [])

        expect(await readSkill({ name: 'cbs-basics' })).toMatchObject({ code: 'not-found' })
    })

    test('a library skill that exists but is not enabled in this workspace is not found (M16)', async () => {
        const made = makeSkill('u1', 'my-skill')
        seed([], [made.record])

        expect(await readSkill({ name: 'my-skill' })).toMatchObject({ code: 'not-found' })
    })

    test('a reference whose record is gone is not found', async () => {
        const made = makeSkill('u1', 'my-skill')
        seed([ref('user', 'u1', made.hash)], [])

        expect(await readSkill({ name: 'my-skill' })).toMatchObject({ code: 'not-found' })
    })

    test('a missing or empty name is refused without a code', async () => {
        expect(await readSkill({})).toEqual({ error: '"name" must be a non-empty string.' })
        expect(await readSkill({ name: '' })).toEqual({ error: '"name" must be a non-empty string.' })
    })

    test('two candidates with one name answer ambiguous with both qualified names; a qualified name resolves (M18)', async () => {
        const made = makeSkill('u1', 'shared')
        seed([ref('bundled', 'shared', 'c'.repeat(64)), ref('user', 'u1', made.hash)], [made.record])

        expect(await readSkill({ name: 'shared' })).toMatchObject({ code: 'ambiguous', candidates: ['bundled:shared', 'user:shared'] })
        expect(await readSkill({ name: 'user:shared' })).toMatchObject({ name: 'user:shared', text: SKILL_MD })
        expect(await readSkill({ name: 'bundled:shared' })).toMatchObject({ name: 'bundled:shared', text: 'BUNDLED BODY\n', truncated: false })
    })
})

describe('read_skill reading', () => {
    test('the default path is SKILL.md and a non-canonical spelling of it reads the same file', async () => {
        const made = makeSkill('u1', 'my-skill')
        seed([ref('user', 'u1', made.hash)], [made.record])

        expect(await readSkill({ name: 'my-skill' })).toEqual({ name: 'my-skill', path: 'SKILL.md', text: SKILL_MD, truncated: false })
        expect(await readSkill({ name: 'my-skill', path: './SKILL.md' })).toMatchObject({ path: 'SKILL.md', text: SKILL_MD })
    })

    test('another file of the skill is read by path; an escaping path is bad-path', async () => {
        const made = makeSkill('u1', 'my-skill', [{ path: 'ref/a.md', text: 'alpha' }])
        seed([ref('user', 'u1', made.hash)], [made.record])

        expect(await readSkill({ name: 'my-skill', path: 'ref/a.md' })).toMatchObject({ path: 'ref/a.md', text: 'alpha' })
        expect(await readSkill({ name: 'my-skill', path: '../x' })).toMatchObject({ code: 'bad-path' })
    })

    test('a file over 64 KiB comes back cut to at most 65536 UTF-8 bytes and marked truncated', async () => {
        const made = makeSkill('u1', 'my-skill', [{ path: 'big.md', text: '가'.repeat(40_000) }])
        seed([ref('user', 'u1', made.hash)], [made.record])

        const result = await readSkill({ name: 'my-skill', path: 'big.md' })

        expect(result.truncated).toBe(true)
        expect(encoder.encode(result.text as string).length).toBeLessThanOrEqual(READ_FILE_MAX_BYTES)
        expect((result.text as string).length).toBeGreaterThan(1000)
    })

    test('an unknown file is not-found', async () => {
        const made = makeSkill('u1', 'my-skill')
        seed([ref('user', 'u1', made.hash)], [made.record])

        expect(await readSkill({ name: 'my-skill', path: 'nope.md' })).toMatchObject({ code: 'not-found' })
    })

    test('a deleted asset is missing and a swapped one is damaged', async () => {
        const made = makeSkill('u1', 'my-skill')
        seed([ref('user', 'u1', made.hash)], [made.record])
        const asset = made.record.asset as string
        const bytes = world.files.get(asset) as Uint8Array

        world.files.delete(asset)
        expect(await readSkill({ name: 'my-skill' })).toMatchObject({ code: 'missing' })

        clearLibraryReadMemo()
        world.files.set(asset, bytes.slice(0, bytes.length - 3))
        expect(await readSkill({ name: 'my-skill' })).toMatchObject({ code: 'damaged' })
    })

    test('a workspace that is not bound answers an error and reads nothing', async () => {
        const made = makeSkill('u1', 'my-skill')
        seed([ref('user', 'u1', made.hash)], [made.record])

        expect(await readSkill({ name: 'my-skill' }, 'other')).toMatchObject({ error: 'The workspace no longer exists.' })
    })
})

describe('read_skill without a workspace (#3057 L16)', () => {
    async function readLoose(args: unknown, marked = true): Promise<Record<string, unknown>> {
        const toolLoop = newToolLoop(null)
        if (marked) {
            markLooseRun(toolLoop)
        }
        const [first] = await new WorkspaceClient().callTool('read_skill', args, { toolLoop })
        return JSON.parse((first as { text: string }).text) as Record<string, unknown>
    }

    async function tick(refs: unknown[]): Promise<void> {
        world.files.set(LOOSE_TOOLS_KEY, encoder.encode(JSON.stringify({ v: 1, enabledSkills: refs })))
        await refreshLooseTools()
    }

    test('a marked run reads any text file of a ticked skill, and a skill only a workspace has on is not found', async () => {
        const made = makeSkill('u1', 'my-skill', [{ path: 'ref/a.md', text: 'alpha' }])
        const other = makeSkill('u2', 'other')
        seed([ref('user', 'u2', other.hash)], [made.record, other.record])
        await tick([ref('user', 'u1', made.hash)])

        expect(await readLoose({ name: 'my-skill', path: 'ref/a.md' })).toMatchObject({ text: 'alpha' })
        expect(await readLoose({ name: 'other' })).toMatchObject({ code: 'not-found' })
    })

    test('an own skill whose content changed since the tick is not read', async () => {
        const made = makeSkill('u1', 'my-skill')
        seed([], [made.record])
        await tick([ref('user', 'u1', 'e'.repeat(64))])

        expect(await readLoose({ name: 'my-skill' })).toMatchObject({ code: 'not-found' })
    })

    test('a run nobody marked reads nothing', async () => {
        const made = makeSkill('u1', 'my-skill')
        seed([], [made.record])
        await tick([ref('user', 'u1', made.hash)])

        expect(await readLoose({ name: 'my-skill' }, false)).toEqual({ error: 'No workspace is bound to this run.' })
    })
})
