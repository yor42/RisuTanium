/**
 * The page keys the Android native side serves, against the shared boundary fixture. The capability file equals
 * the fixture, the real key producers give keys inside the set, and the measurement build's scratch key (seen on
 * the wire while the real bench function runs) is inside the set and under neither `assets/` nor `inlays/`.
 *
 * Tests titled `guard:` pass with or without the fix; the capability and bench-key tests fail without it.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import androidBoundary from '../../../src-tauri/tests/fixtures/android-boundary.json'
import { installTauriWire, keyInsideAndroidStore, type TauriWire } from 'src/ts/storage/tests/tauriWireFake'

let wire: TauriWire

beforeEach(() => {
    wire = installTauriWire({ os: 'android' })
})

afterEach(() => {
    wire.uninstall()
})

interface ScopeEntry {
    identifier: string
    allow?: string[]
    deny?: string[]
}

interface CapabilityFile {
    identifier: string
    platforms?: string[]
    permissions: (string | ScopeEntry)[]
}

function androidCapability(): CapabilityFile | undefined {
    return ['android.json']
        .map((name) => resolve(__dirname, '../../../src-tauri/capabilities', name))
        .map((path) => {
            try {
                return JSON.parse(readFileSync(path, 'utf8')) as CapabilityFile
            } catch {
                return undefined
            }
        })[0]
}

describe('the Android capability and the boundary fixture', () => {
    test('the Android capability is present and its fs scope allows exactly the fixture directories', () => {
        const capability = androidCapability()
        expect(capability, 'src-tauri/capabilities/android.json').toBeDefined()
        const scope = capability!.permissions.find((entry): entry is ScopeEntry => typeof entry !== 'string' && entry.identifier === 'fs:scope')
        expect(scope).toBeDefined()
        expect([...(scope!.allow ?? [])].sort()).toEqual(
            androidBoundary.directories.flatMap((directory) => [`$APPDATA/${directory}`, `$APPDATA/${directory}/**/*`]).sort(),
        )
    })

    test('the sweep list the page sends equals the fixture directories, so no store directory keeps its temps', async () => {
        const { WRITE_TEMP_DIRECTORIES } = await import('src/ts/storage/tauriAtomicWrite')
        expect([...WRITE_TEMP_DIRECTORIES].sort()).toEqual([...androidBoundary.directories].sort())
    })

    test('the Android capability grants exactly the read-only fs commands the fixture lists', () => {
        const capability = androidCapability()
        expect(capability, 'src-tauri/capabilities/android.json').toBeDefined()
        const granted = capability!.permissions
            .filter((entry): entry is string => typeof entry === 'string' && entry.startsWith('fs:'))
            .map((id) => id.slice('fs:allow-'.length).replace(/-/g, '_'))
            .sort()
        expect(granted).toEqual(Object.keys(androidBoundary.androidFsCommands).sort())
    })
})

describe('the keys the fixture and the real producers give', () => {
    test('guard: every fixture key is inside the set and every outside first segment is not', () => {
        for (const group of Object.values(androidBoundary.keys)) {
            for (const key of group) {
                expect(keyInsideAndroidStore(key), key).toBe(true)
            }
        }
        expect(keyInsideAndroidStore('Derived/x'), 'the first segment is compared byte-exact').toBe(false)
        for (const segment of androidBoundary.outsideStoreFirstSegments) {
            expect(keyInsideAndroidStore(segment), segment).toBe(false)
            expect(keyInsideAndroidStore(`${segment}/x`), `${segment}/x`).toBe(false)
        }
    })

    test('guard: the keys the real functions and constants produce lie inside the set', async () => {
        const blocks = await import('src/ts/storage/blockKeys')
        const store2 = await import('src/ts/storage/store2/format/keys')
        const inlays = await import('src/ts/process/files/inlayKeys')
        const owner = await import('src/ts/storage/store2/ownerStore')
        const age = await import('src/ts/storage/store2/gc/unitAge')
        const consent = await import('src/ts/network/privateNetworkConsent')
        const grants = await import('src/ts/process/mcp/toolGrants')
        const openrouter = await import('src/ts/model/modelData/openrouterData')
        const litellm = await import('src/ts/model/modelData/litellmData')
        const providers = await import('src/ts/model/modelData/providerListData')
        const cold = await import('src/ts/process/coldUnitLocation')

        const meta = inlays.inlayMetaKey('picture')
        const body = inlays.inlayBodyKey('picture', inlays.newBodyToken())
        expect(meta).not.toBeNull()
        expect(body).not.toBeNull()
        const stagingId = store2.newStagingId()
        const produced: [string, string][] = [
            ['blocks head', blocks.HEAD_KEY],
            ['blocks prefix', `${blocks.BLOCKS_PREFIX}0123456789abcdef/root`],
            ['legacy main file', blocks.LEGACY_MAIN_FILE_KEY],
            ['pre-blocks copy', blocks.PRE_BLOCKS_PREFIX],
            ['numbered backup', `${blocks.NUMBERED_BACKUP_PREFIX}3.bin`],
            ['store2 commit', store2.COMMIT_KEY],
            ['store2 sweep', store2.SWEEP_KEY],
            ['store2 fence', store2.FENCE_KEY],
            ['store2 owner', owner.OWNER_KEY],
            ['store2 gc age', age.GC_AGE_KEY],
            ['store2 manifest', store2.newManifestKey()],
            ['store2 shard', store2.newShardKey()],
            ['store2 unit', store2.newUnitKey()],
            ['store2 staged shard', store2.newStagedKey(stagingId, 's')],
            ['store2 staged unit', store2.newStagedKey(stagingId, 'u')],
            ['store2 staged manifest', store2.newStagedManifestKey(stagingId)],
            ['inlay meta', meta!],
            ['inlay body', body!],
            ['private network consent', consent.NATIVE_PRIVATE_NETWORK_KEY],
            ['workspace tool grants', grants.WORKSPACE_TOOL_GRANTS_KEY],
            ['openrouter data', openrouter.OPENROUTER_DATA_KEY],
            ['litellm data', litellm.LITELLM_DATA_KEY],
            ['provider lists', providers.PROVIDER_LISTS_KEY],
            ['cold unit', cold.coldUnitStoreKey('0123456789abcdef')],
            // The literal shape the search-vector persistence writes (head and a chunk under a per-chat segment);
            // its producer must match this string exactly.
            ['search vector head', 'derived/chromemory-vectors/0123456789abcdef/head'],
            ['search vector chunk', 'derived/chromemory-vectors/0123456789abcdef/c1'],
        ]
        for (const [name, key] of produced) {
            expect(keyInsideAndroidStore(key), `${name}: ${key}`).toBe(true)
        }
    })
})

describe('the search-vector keys', () => {
    test('guard: the real key builders give the shape of the fixture head keys, inside the set, under a key the page can create', async () => {
        const vectors = await import('src/ts/process/memory/chroMemory/vectorPersist')
        const keyRules = await import('src/ts/storage/store/keyRules')
        const seg = vectors.segOf(vectors.chatKeyOf('owner-id', 'chat-id'))
        const asFixture = (key: string): string => key.replace(`/${seg}/`, '/0123456789abcdef/')
        const head = vectors.headKey(seg)
        const chunk = vectors.chunkKey(seg, 1)
        expect(androidBoundary.keys.head).toContain(asFixture(head))
        expect(androidBoundary.keys.head).toContain(asFixture(chunk))
        for (const key of [head, chunk]) {
            expect(keyInsideAndroidStore(key), key).toBe(true)
            expect(keyRules.nodeCreatableViolation(key), key).toBeNull()
            expect(keyRules.tauriCreatableViolation(key), key).toBeNull()
        }
        expect(vectors.PREFIX.split('/')[0]).toBe(androidBoundary.directories.find((directory) => directory === 'derived'))
    })
})

// A variable specifier keeps the base loadable while the module does not exist yet.
const LORE_VECTORS_SPEC = '../process/memory/chroMemory/loreVectors'

describe('the lore vector keys (guard, new behaviour: the producer is new)', () => {
    test('G24 the keys the real cache writes, in their worst cases, lie inside the set, are creatable on both backends and fit the Node key limit', async () => {
        const { createLoreVectorCache } = await import(/* @vite-ignore */ LORE_VECTORS_SPEC) as typeof import('src/ts/process/memory/chroMemory/loreVectors')
        const { unitsPerChunk } = await import('src/ts/process/memory/chroMemory/vectorPersist')
        const keyRules = await import('src/ts/storage/store/keyRules')
        const { ATOMIC_TEMP_NAME_PATTERN } = await import('src/ts/storage/tauriAtomicWrite')
        const { createMemoryByteStore } = await import('src/ts/process/files/tests/memoryByteStore')

        // A model key long enough that its hash length prefix has five digits, written at a sixteen-digit write time.
        const longModel = `m${'x'.repeat(10_050)}`
        const cases: Array<{ dim: number, rows: number }> = [
            { dim: 1, rows: unitsPerChunk(1) },
            { dim: 8192, rows: unitsPerChunk(8192) },
        ]
        const produced: string[] = []
        for (const { dim, rows } of cases) {
            const mem = createMemoryByteStore()
            const cache = createLoreVectorCache({
                store: () => Promise.resolve(mem),
                mode: () => ({ kind: 'store2' as const }),
                hidden: () => false,
                now: () => 9_999_999_999_999_999,
                tag: () => 'ffff',
            })
            await cache.open(longModel)
            cache.add(longModel, Array.from({ length: rows }, (_, i) => ({ textHash: `t${i}`, vec: new Float32Array(dim).fill(0.5) })))
            await cache.persist()
            produced.push(...mem.files.keys())
        }
        expect(produced.length).toBeGreaterThanOrEqual(2)
        for (const key of produced) {
            expect(key.startsWith('derived/lore-vectors/v1/'), key).toBe(true)
            expect(keyInsideAndroidStore(key), key).toBe(true)
            expect(keyRules.nodeCreatableViolation(key), key).toBeNull()
            expect(keyRules.tauriCreatableViolation(key), key).toBeNull()
            expect(new TextEncoder().encode(key).length, key).toBeLessThanOrEqual(keyRules.NODE_MAX_WRITE_KEY_BYTES)
            expect(ATOMIC_TEMP_NAME_PATTERN.test(key.slice(key.lastIndexOf('/') + 1)), key).toBe(false)
        }
        expect(androidBoundary.directories).toContain('derived')
    })
})

describe('the measurement build scratch key', () => {
    test('is inside the set and under neither assets nor inlays', async () => {
        const { installImportBench } = await import('src/ts/drive/importBench')
        const bench = installImportBench({})

        await bench.run(new File([], 'empty.bin'), { windows: [], smallReads: 0, ipcSizes: [16], ipcCalls: 1 })

        const keys = wire.calls.flatMap((call) => {
            const header = call.headers?.['x-risu-key']
            const named = (call.args as { key?: unknown } | undefined)?.key
            return [typeof header === 'string' ? decodeURIComponent(header) : undefined, typeof named === 'string' ? named : undefined]
        }).filter((key): key is string => key !== undefined)
        expect(keys.length, 'the bench sent no keyed command').toBeGreaterThan(0)
        for (const key of keys) {
            expect(keyInsideAndroidStore(key), `scratch key ${key}`).toBe(true)
            expect(key.startsWith('assets/') || key.startsWith('inlays/'), `scratch key ${key} lies under assets or inlays`).toBe(false)
        }
    })
})
