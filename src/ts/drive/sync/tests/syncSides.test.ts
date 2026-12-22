// @vitest-environment node
/**
 * The synced side stores of the sync folder (#410 S3a). S3-SIDE: a side-only change changes the body, its oid and so the
 * state (M30). S3-LOCAL, pure half: the device-local stores are never read (M10). Labels: "guard" has no pre-fix base and
 * is falsified by the scratch mutant named beside it.
 */
import { describe, expect, test } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { StoreSideSectionId } from '../../rtb/entryNames'
import { encodeSideLine } from '../../rtb/sideLines'
import type { SideBackends } from '../../rtb/sideStores'
import {
    GOOGLE_SEARCH_STORE, HYPA_VECTOR_STORE, IRIS_STORE, MCP_TOOL_CALLS_STORE, PLUGIN_PERMISSIONS_STORE, PLUGIN_SAFE_STORE,
    SAFE_PLUGIN_LS_PREFIX, UI_PREFS_KEYS, VECTORS_KEY_PREFIX, type ForageStoreConfig,
} from '../../rtb/sideStoreConfig'
import { RTB_SIDE_TAGS } from '../../rtb/sideTags'
import { oidOf } from '../objectIds'
import { buildSide, isSyncedSide, KIND_SIDE, SYNCED_SIDE_IDS, unreadableSideOid } from '../syncSides'

const K_ID = new Uint8Array(32).map((_, i) => 5 * i + 2)
const hexOf = (bytes: Uint8Array): string => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')

class FakeForage {
    data = new Map<string, unknown>()
    failKeys = false
    failGet = new Set<string>()
    async ready(): Promise<void> {}
    async keys(): Promise<string[]> {
        if (this.failKeys) {
            throw new Error('keys failed')
        }
        return [...this.data.keys()]
    }
    async getItem(key: string): Promise<unknown> {
        if (this.failGet.has(key)) {
            throw new Error('get failed')
        }
        return this.data.has(key) ? this.data.get(key) : null
    }
}

class FakeStorage {
    data = new Map<string, string>()
    get length(): number {
        return this.data.size
    }
    key(index: number): string | null {
        return [...this.data.keys()][index] ?? null
    }
    getItem(key: string): string | null {
        return this.data.get(key) ?? null
    }
}

interface Fakes {
    backends: SideBackends
    storage: FakeStorage
    forage(config: ForageStoreConfig): FakeForage
    opened: string[]
    vectors: Map<string, Uint8Array>
}

function makeFakes(): Fakes {
    const forages = new Map<string, FakeForage>()
    const opened: string[] = []
    const vectors = new Map<string, Uint8Array>()
    const storage = new FakeStorage()
    const forage = (config: ForageStoreConfig): FakeForage => {
        const name = `${config.name}/${config.storeName ?? 'keyvaluepairs'}`
        let found = forages.get(name)
        if (found === undefined) {
            found = new FakeForage()
            forages.set(name, found)
        }
        return found
    }
    const byteStore = {
        async list(prefix: string): Promise<string[]> {
            return [...vectors.keys()].filter(key => key.startsWith(prefix))
        },
        async read(key: string): Promise<{ bytes: Uint8Array | null }> {
            return { bytes: vectors.get(key) ?? null }
        },
    } as unknown as ByteStore
    return {
        storage,
        forage,
        opened,
        vectors,
        backends: {
            forage: (config) => {
                opened.push(`${config.name}/${config.storeName ?? 'keyvaluepairs'}`)
                return forage(config) as unknown as LocalForage
            },
            local: () => storage as unknown as Storage,
            vectors: async () => byteStore,
        },
    }
}

const nameOf = (config: ForageStoreConfig): string => `${config.name}/${config.storeName ?? 'keyvaluepairs'}`
const FORAGE_BY_ID = [
    ['side.iris', IRIS_STORE], ['side.google-search', GOOGLE_SEARCH_STORE], ['side.hypa-vector', HYPA_VECTOR_STORE],
    ['side.plugin-safe', PLUGIN_SAFE_STORE], ['side.mcp-tool-calls', MCP_TOOL_CALLS_STORE],
] as const

describe('S3-LOCAL (pure half): the device-local stores are never read (guard; M10)', () => {
    test('the synced ids are exactly the seven, and none of the device-local three', () => {
        expect([...SYNCED_SIDE_IDS]).toEqual([
            'side.iris', 'side.google-search', 'side.hypa-vector', 'side.plugin-safe', 'side.plugin-safe-ls',
            'side.mcp-tool-calls', 'side.chromemory-vectors',
        ])
        for (const id of ['side.ui-prefs', 'side.plugin-permissions', 'side.connection-keys']) {
            expect(isSyncedSide(id)).toBe(false)
        }
    })

    test('with every store populated, building the seven opens no device-local store and carries none of their data', async () => {
        const fakes = makeFakes()
        for (const [, config] of FORAGE_BY_ID) {
            fakes.forage(config).data.set('k', { v: 'synced-value' })
        }
        fakes.forage(PLUGIN_PERMISSIONS_STORE).data.set('perm', { v: 'SECRET-PERMISSION' })
        fakes.storage.data.set(`${SAFE_PLUGIN_LS_PREFIX}one`, 'ls-value')
        fakes.storage.data.set(UI_PREFS_KEYS[0], 'SECRET-UI-PREF')
        fakes.vectors.set(`${VECTORS_KEY_PREFIX}folder/head`, Uint8Array.from([1, 2, 3]))
        const bodies: string[] = []
        for (const id of SYNCED_SIDE_IDS) {
            const built = await buildSide(K_ID, id, fakes.backends)
            expect(built.status, id).toBe('ok')
            if (built.status === 'ok') {
                bodies.push(new TextDecoder().decode(built.body))
            }
        }
        expect(fakes.opened).not.toContain(nameOf(PLUGIN_PERMISSIONS_STORE))
        const all = bodies.join('')
        expect(all).not.toContain('SECRET-PERMISSION')
        expect(all).not.toContain('SECRET-UI-PREF')
        expect(all).toContain('synced-value')
        expect(all).toContain('ls-value')
    })

    test('a device-local id is refused before any store is touched', async () => {
        const fakes = makeFakes()
        for (const id of ['side.ui-prefs', 'side.plugin-permissions', 'side.connection-keys']) {
            await expect(buildSide(K_ID, id as StoreSideSectionId, fakes.backends)).rejects.toThrow(RangeError)
        }
        expect(fakes.opened).toEqual([])
    })
})

describe('S3-SIDE: the body and its oid follow the store (guard; M30)', () => {
    test('the body is the .rtb side lines, sorted by key, and the oid is the kind-5 oid of it', async () => {
        const fakes = makeFakes()
        const iris = fakes.forage(IRIS_STORE)
        iris.data.set('b', { n: 2 })
        iris.data.set('a', { n: 1 })
        const built = await buildSide(K_ID, 'side.iris', fakes.backends)
        if (built.status !== 'ok') {
            throw new Error('The side did not build.')
        }
        const expected = new TextEncoder().encode([['a', { n: 1 }], ['b', { n: 2 }]].map(([k, v]) => new TextDecoder().decode(encodeSideLine(k as string, v, RTB_SIDE_TAGS))).join(''))
        expect(hexOf(built.body)).toBe(hexOf(expected))
        expect(hexOf(built.oid)).toBe(hexOf(oidOf(K_ID, KIND_SIDE, expected)))
    })

    test('a change of one record changes the oid; the same content gives the same oid; another K_id does not', async () => {
        const fakes = makeFakes()
        const iris = fakes.forage(IRIS_STORE)
        iris.data.set('a', { n: 1 })
        const first = await buildSide(K_ID, 'side.iris', fakes.backends)
        const again = await buildSide(K_ID, 'side.iris', fakes.backends)
        iris.data.set('a', { n: 2 })
        const changed = await buildSide(K_ID, 'side.iris', fakes.backends)
        const other = await buildSide(new Uint8Array(32).fill(1), 'side.iris', fakes.backends)
        expect(hexOf(first.oid)).toBe(hexOf(again.oid))
        expect(hexOf(changed.oid)).not.toBe(hexOf(first.oid))
        expect(hexOf(other.oid)).not.toBe(hexOf(changed.oid))
    })

    test('an empty store is a value: an empty body with its own oid, not the sentinel', async () => {
        const fakes = makeFakes()
        const built = await buildSide(K_ID, 'side.google-search', fakes.backends)
        expect(built.status).toBe('ok')
        if (built.status === 'ok') {
            expect(built.body.length).toBe(0)
            expect(hexOf(built.oid)).toBe(hexOf(oidOf(K_ID, KIND_SIDE, new Uint8Array(0))))
        }
        expect(hexOf(built.oid)).not.toBe(hexOf(unreadableSideOid()))
    })
})

describe('an unreadable side has the sentinel and no body (guard; mutant: the failure is rethrown or an empty value is built)', () => {
    test('a probe that throws', async () => {
        const fakes = makeFakes()
        fakes.forage(MCP_TOOL_CALLS_STORE).failKeys = true
        const built = await buildSide(K_ID, 'side.mcp-tool-calls', fakes.backends)
        expect(built.status).toBe('unreadable')
        expect(Array.from(built.oid)).toEqual(new Array(32).fill(0))
    })

    test('a record that fails while the body is read', async () => {
        const fakes = makeFakes()
        const store = fakes.forage(IRIS_STORE)
        store.data.set('a', { n: 1 })
        store.data.set('b', { n: 2 })
        store.failGet.add('b')
        const built = await buildSide(K_ID, 'side.iris', fakes.backends)
        expect(built.status).toBe('unreadable')
        expect(Array.from(built.oid)).toEqual(new Array(32).fill(0))
    })

    test('the sentinel is a fresh array each call', () => {
        const one = unreadableSideOid()
        one[0] = 9
        expect(unreadableSideOid()[0]).toBe(0)
    })
})
