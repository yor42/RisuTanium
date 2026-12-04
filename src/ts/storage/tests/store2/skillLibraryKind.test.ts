// @vitest-environment node
/**
 * The skill library in the store2 format (#1267 S3a): `utilityLibrary` and `utilityLibraryLimits` are plain config fields,
 * and a store that has held a library carries the `skill-library` token, which is never lowered, which a `.bin` import of a
 * page keeps when the page held a library, and which the import never creates from the file's own keys. Literals
 * ('skill-library', the field names) are used where a reproducer must fail on a base that has no such token. Labels: R
 * reproducer (fails on the base), G guard (passes before and after).
 */
import { describe, expect, test, vi } from 'vitest'
import type { ForageLike } from 'src/ts/storage/tests/forageBackedStore'

vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => { }), removeItem: vi.fn(async () => { }) }) },
}))
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => { }), removeItem: vi.fn(async () => { }) },
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/storage/store/appStore'), async () => {
    const { appStoreModuleOver } = await import('src/ts/storage/tests/appStoreMock')
    const { forageStorage } = await import('src/ts/globalApi.svelte')
    return appStoreModuleOver(() => forageStorage as unknown as ForageLike) as unknown as typeof import('src/ts/storage/store/appStore')
})
vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({})),
    presetTemplate: { name: 'test-preset' },
}) as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/platform'), () => ({ isTauri: false, isNodeServer: true }))
vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 },
}))

import type { JsonObject } from 'src/ts/storage/blockFrame'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryBackend, type MemoryBackend } from 'src/ts/storage/store2/backend'
import { assembleDatabase, previousFrom, type EncodedTree } from 'src/ts/storage/store2/codec'
import { KNOWN_REQ, parseManifest, type Manifest } from 'src/ts/storage/store2/format'
import { importLegacyTree, type ImportOutcome, type ImportRequest } from 'src/ts/storage/store2/legacy/importTree'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import { createClock, seedTree, testEnv } from '../store2SaveKit'
import { asDatabase, bodyOf, buildSmall, encodeWith, fakeLists, seededEnv, unitOf, type Obj } from './codecFixtures'
import { committerOf, parsedCommit } from './commitFixtures'
import { readerOver } from './legacyFixtures'

const TOKEN = 'skill-library'
const ARCHIVE = `assets/sk-${'ab'.repeat(32)}.risuskill`
const accept = { async confirmIncomplete() { return true } }

const RECORD = (): JsonObject => ({ v: 1, id: 'skill-one', kind: 'skill', name: 'Skill one', asset: ARCHIVE })
const LIMITS = (): JsonObject => ({ fileBytes: 1024, entryFiles: 0, entries: 4_000_000_000, future: { deep: [1, { x: 'y' }] }, odd: -1.5 })

function withLibrary(value: unknown, extra: Obj = {}): Database {
    return asDatabase({ ...buildSmall(2) as unknown as Obj, utilityLibrary: value, ...extra })
}

function assemble(tree: EncodedTree): Database {
    const bytes = new Map<string, Uint8Array>()
    for (const unit of tree.units) {
        if (unit.reused === false) {
            bytes.set(unit.key, unit.bytes)
        }
    }
    return assembleDatabase(tree.manifest, { get: key => bytes.get(key) })
}

describe('T13 the skill-library requirement token', () => {
    test('R: a library with a record writes the token, and the library is a config field', () => {
        const tree = encodeWith(withLibrary([RECORD()]))
        expect(tree.manifest.req).toContain(TOKEN)
        expect((bodyOf(unitOf(tree, 'config')).f as JsonObject).utilityLibrary).toEqual([RECORD()])
    })

    test('R: the token is in the key set, so a build that knows it reads the manifest', () => {
        expect(KNOWN_REQ.has(TOKEN)).toBe(true)
        const tree = encodeWith(withLibrary([RECORD()]))
        const parsed = parseManifest(JSON.parse(JSON.stringify(tree.manifest)))
        expect(parsed.status).toBe('ok')
        expect(parsed.status === 'ok' && parsed.value.req).toContain(TOKEN)
    })

    test('G: a manifest that also lists a token this build does not know is too-new, so an older build stays read-only', () => {
        const tree = encodeWith(withLibrary([RECORD()]))
        const future = JSON.parse(JSON.stringify(tree.manifest)) as Manifest
        future.req = [TOKEN, 'skill-library-next']
        expect(parseManifest(future as unknown as JsonObject).status).toBe('too-new')
    })

    test('R: a container that is not an array counts as present and writes the token', () => {
        expect(encodeWith(withLibrary({ v: 2, future: ['assets/sk-q.risuskill'] })).manifest.req).toContain(TOKEN)
    })

    test('G: an empty array, an absent field and limits alone write no token', () => {
        expect(encodeWith(withLibrary([])).manifest.req).not.toContain(TOKEN)
        expect(encodeWith(buildSmall(2)).manifest.req).not.toContain(TOKEN)
        expect(encodeWith(asDatabase({ ...buildSmall(2) as unknown as Obj, utilityLibraryLimits: LIMITS() })).manifest.req).not.toContain(TOKEN)
    })

    test('R: the token is never lowered by a later write, whether the library empties or the field goes', () => {
        const first = encodeWith(withLibrary([RECORD()]))
        const emptied = encodeWith(withLibrary([]), { previous: previousFrom(first), seq: 2, env: seededEnv(2) })
        expect(emptied.manifest.req).toContain(TOKEN)
        const gone = encodeWith(buildSmall(2), { previous: previousFrom(emptied), seq: 3, env: seededEnv(3) })
        expect(gone.manifest.req).toContain(TOKEN)
    })
})

describe('T32 the limits encoding', () => {
    test('G: the real encoder keeps the limits object verbatim, unknown keys and odd values included', () => {
        const tree = encodeWith(withLibrary([RECORD()], { utilityLibraryLimits: LIMITS() }))
        expect(assemble(tree).utilityLibraryLimits).toEqual(LIMITS())
        expect(assemble(tree).utilityLibrary).toEqual([RECORD()])
    })

    test('G: limits with no library round trip alone', () => {
        const tree = encodeWith(asDatabase({ ...buildSmall(2) as unknown as Obj, utilityLibraryLimits: LIMITS() }))
        expect(assemble(tree).utilityLibraryLimits).toEqual(LIMITS())
    })
})

interface Rig {
    memory: MemoryBackend
    request(tree: Database): ImportRequest
}

/** A page over a memory backend whose current tree is the real producer's encoding of `base`, and the page's carry as the import call site passes it. */
async function rig(base: Obj, carry: Pick<ImportRequest, 'utilityLibrary' | 'utilityLibraryLimits'>): Promise<Rig> {
    const memory = createMemoryBackend()
    const clock = createClock()
    const source = asDatabase({ ...buildSmall(2) as unknown as Obj, ...base })
    await seedTree(memory, JSON.parse(JSON.stringify(source)) as Database, testEnv(clock, 1), fakeLists)
    const committer = committerOf(memory, clock, 100)
    clock.advance(1000)
    return {
        memory,
        request: tree => ({
            source: { tree },
            reader: readerOver(new Map()),
            committer,
            backend: memory,
            lists: fakeLists,
            env: testEnv(clock, 300),
            resolve: { newId: () => 'placeholder-chat-id', now: () => 1_700_000_000_001 },
            ...carry,
        }),
    }
}

async function currentTree(memory: MemoryBackend): Promise<{ manifest: Manifest, stored: Database }> {
    const key = (await parsedCommit(memory)).current
    const read = await readTreeBytes(memory, key?.key ?? '')
    if (read.status !== 'ok') {
        throw new Error(`The stored tree reads ${read.status}.`)
    }
    return { manifest: read.tree.manifest, stored: assembleDatabase(read.tree.manifest, read.tree.source) }
}

function committed(outcome: ImportOutcome): void {
    expect(outcome.status).toBe('committed')
}

const FILE_TREE = (): Database => asDatabase({ ...buildSmall(3) as unknown as Obj, utilityLibrary: [{ v: 1, id: 'FROM-FILE' }], utilityLibraryLimits: { fileBytes: 7 } })

describe('T13b the token over a page .bin import', () => {
    test('R (a): a page that held a library keeps its keys and its token, and the file\'s own are gone', async () => {
        const page = await rig({ utilityLibrary: [RECORD()], utilityLibraryLimits: LIMITS() }, { utilityLibrary: [RECORD()], utilityLibraryLimits: LIMITS() })
        expect((await currentTree(page.memory)).manifest.req).toContain(TOKEN)

        committed(await importLegacyTree(page.request(FILE_TREE()), accept))

        const { manifest, stored } = await currentTree(page.memory)
        expect(manifest.req).toContain(TOKEN)
        expect(stored.utilityLibrary).toEqual([RECORD()])
        expect(stored.utilityLibraryLimits).toEqual(LIMITS())
        expect(JSON.stringify(stored)).not.toContain('FROM-FILE')
    })

    test('R (b): a page with no library and a file that has one end with no key and no token', async () => {
        const page = await rig({}, {})

        committed(await importLegacyTree(page.request(FILE_TREE()), accept))

        const { manifest, stored } = await currentTree(page.memory)
        expect(Object.hasOwn(stored, 'utilityLibrary')).toBe(false)
        expect(Object.hasOwn(stored, 'utilityLibraryLimits')).toBe(false)
        expect(manifest.req).not.toContain(TOKEN)
        expect(JSON.stringify(stored)).not.toContain('FROM-FILE')
    })
})
