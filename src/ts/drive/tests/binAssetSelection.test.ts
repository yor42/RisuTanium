/**
 * The selection seam of a full `.bin` export (`drive/binAssetSelection.ts`): which `assets/` keys a store2 page writes.
 * Pure functions over plain objects; the export that calls them is covered by `backuplocalReferencedAssets*.test.ts`.
 *
 * G1 holds every location of the sweep parity fixture (one asset per field kind, written the way the application writes
 * it), G2 holds everything upstream's keep-set collector reads (a hand transcription, `upstreamUncleanablesMirror.ts`),
 * G4 reads a module stub's rows through the snapshot, and F3/F-fallbacks name each case where the selection keeps every
 * key. Titles starting `guard:` hold before and after the change; the seam is new, so every test here fails without it.
 */
import { describe, test, expect, vi } from 'vitest'

// The unit under test imports `exportInline` for the resolvers, which loads the cold-storage readers.
vi.mock('src/ts/process/coldstorage.svelte', () => ({
    collectColdStorageBackupPayloads: vi.fn(),
    readColdStorageItem: vi.fn(),
}))

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        botMakerMode: writable(false),
        loadedStore: writable(false),
        LoadingStatusState: { text: '' },
        ReloadGUIPointer: writable(0),
        bodyIntercepterStore: writable(null),
        savingStoppedReason: writable(null),
    }
})

import { filterAssetListing, lateAssetsOf, selectBinAssets, type AssetTopUp, type BinAssetSelection, type StubAssetList } from 'src/ts/drive/binAssetSelection'
import { entityStubAssetList, inlineKeyOf, mintedStubAssetList, type MintedStubEntry } from 'src/ts/drive/exportInline'
import { deriveCharacterAssets } from 'src/ts/storage/store2/lists/assetList'
import { MODULE_STUB_KEY, MODULE_STUB_VALUE } from 'src/ts/storage/moduleStub'
import { PARITY_ASSETS, PARITY_ORPHANS, parityDatabase } from 'src/ts/storage/tests/store2/sweepParityFixture'
import { upstreamUncleanables, upstreamUncleanablesSync, type MirrorDatabase } from './upstreamUncleanablesMirror'
import { hashedName } from './referencedAssetFixtures'

const noStubs: StubAssetList = () => null

function selectOf(db: object, extra: { pageMode?: 'unset' | 'store2' | 'read-only', modules?: readonly unknown[] | null, stubList?: StubAssetList } = {}): BinAssetSelection {
    return selectBinAssets({ pageMode: extra.pageMode ?? 'store2', db, modules: extra.modules ?? null, stubList: extra.stubList ?? noStubs })
}

function filterOf(selection: BinAssetSelection): (key: string) => boolean {
    if (selection.mode !== 'filter') {
        throw new Error(`the selection is ${selection.mode}`)
    }
    return selection.holds
}

const keyOf = (name: string): string => `assets/${name}`

/** Named only by a Hybrid assistant record: a `.bin` has no assistant record, so none of these is selected. */
const ASSISTANT_LABELS = ['assistantIcon', 'assistantState', 'assistantUnreadable']

describe('G1: every location of the parity fixture is held, and no orphan is', () => {
    const selection = selectOf(parityDatabase())

    test.each(Object.entries(PARITY_ASSETS).filter(([label]) => label !== 'charMetaExtra' && !ASSISTANT_LABELS.includes(label)))('%s is held', (_label, asset) => {
        expect(filterOf(selection)(keyOf(asset.name)), asset.kind).toBe(true)
    })

    test.each(ASSISTANT_LABELS)('guard: %s, named only by an assistant record, is not held', (label) => {
        expect(filterOf(selection)(keyOf(PARITY_ASSETS[label as keyof typeof PARITY_ASSETS].name))).toBe(false)
    })

    test('a file no field names is not held', () => {
        expect(filterOf(selection)(keyOf(PARITY_ASSETS.charMetaExtra.name))).toBe(false)
    })

    test.each(PARITY_ORPHANS)('the orphan %s is not held', (name) => {
        expect(filterOf(selection)(keyOf(name))).toBe(false)
    })
})

describe('G2: everything upstream keeps is selected', () => {
    test('every name the mirror of upstream collects is held, with an upstream cold character resolved from a store2 stub list', () => {
        const cold = { chaId: 'cold-one', type: 'character', image: 'assets/cold-image.png', emotionImages: [['happy', 'assets/cold-emotion.png']], additionalAssets: [['x', 'assets/cold-extra.png', 'png']], vits: { files: { a: 'cold-voice.wav' } }, ccAssets: [{ uri: 'assets/cold-cc.png' }] } as const
        const db = {
            customBackground: 'assets/background.png',
            userIcon: 'assets/user-icon.png',
            characters: [
                { chaId: 'resident', type: 'character', image: 'assets/resident.png', emotionImages: [['happy', 'assets/resident-emotion.png']], additionalAssets: [['x', 'assets/resident-extra.png', 'png']], vits: { files: { a: 'resident-voice.wav' } }, ccAssets: [{ uri: 'assets/resident-cc.png' }] },
                { chaId: 'cold-one', type: 'character', coldstorage: '0123456789abcdefghijklmnop' },
                { chaId: 'a-group', type: 'group', image: 'assets/group.png', emotionImages: [['happy', 'assets/group-emotion.png']] },
            ],
            modules: [{ assets: [['m', 'assets/module-asset.png', 'png']], icon: 'assets/module-icon.png' }],
            personas: [{ icon: 'assets/persona.png', embeddedModule: { assets: [['p', 'assets/persona-asset.png', 'png']], icon: 'assets/persona-module-icon.png' } }],
            characterOrder: [{ imgFile: 'assets/folder.png', data: [], name: 'folder' }, 'resident'],
        } satisfies MirrorDatabase & Record<string, unknown>
        const upstream = upstreamUncleanables(db as unknown as MirrorDatabase, (key) => key === '0123456789abcdefghijklmnop' ? cold as unknown as MirrorDatabase['characters'] extends (infer C)[] | undefined ? C : never : undefined)
        const stubLists = new Map([[inlineKeyOf('0123456789abcdefghijklmnop', 'cold-one'), deriveCharacterAssets(cold)]])

        const selection = selectOf(db, { stubList: entityStubAssetList(stubLists) })

        expect(upstream.length, 'the mirror collected the fixture').toBeGreaterThan(15)
        for (const name of upstream) {
            expect(filterOf(selection)(keyOf(name)), name).toBe(true)
        }
        expect(upstreamUncleanablesSync(db as unknown as MirrorDatabase).length).toBeGreaterThan(0)
    })
})

describe('G4: a module stub in the live list does not hide the module the export writes', () => {
    const stub = { [MODULE_STUB_KEY]: MODULE_STUB_VALUE, id: 'module-one', icon: 'assets/stub-icon.png' }
    const whole = { id: 'module-one', icon: 'assets/stub-icon.png', assets: [['row', 'assets/module-row.png', 'png']] }

    test('the snapshot is read, not db.modules', () => {
        const selection = selectOf({ modules: [stub] }, { modules: [whole] })

        expect(filterOf(selection)(keyOf('module-row.png'))).toBe(true)
        expect(filterOf(selection)(keyOf('stub-icon.png'))).toBe(true)
    })

    test('a module stub among the modules written selects every key', () => {
        expect(selectOf({}, { modules: [stub] })).toEqual({ mode: 'all', reason: 'module-stub' })
        expect(selectOf({ modules: [stub] })).toEqual({ mode: 'all', reason: 'module-stub' })
    })
})

describe('the selection keeps every key when it cannot judge', () => {
    test('F1 a page that is not store2', () => {
        expect(selectOf(parityDatabase(), { pageMode: 'unset' })).toEqual({ mode: 'all', reason: 'page-not-store2' })
        expect(selectOf(parityDatabase(), { pageMode: 'read-only' })).toEqual({ mode: 'all', reason: 'page-not-store2' })
    })

    test('F3 a stub whose list is unknown', () => {
        const db = { characters: [{ chaId: 'c', coldstorage: '0123456789abcdefghijklmnop' }] }
        expect(selectOf(db, { stubList: () => null })).toEqual({ mode: 'all', reason: 'character-unread' })
        expect(selectOf(db, { stubList: entityStubAssetList(new Map()) })).toEqual({ mode: 'all', reason: 'character-unread' })
        expect(selectOf(db, { stubList: entityStubAssetList(undefined) })).toEqual({ mode: 'all', reason: 'character-unread' })
    })

    test('F3 a stub that names a legacy unit (not an entity) is unknown', () => {
        const db = { characters: [{ chaId: 'c', coldstorage: 'legacy-unit-key' }] }
        const lists = new Map([[inlineKeyOf('legacy-unit-key', 'c'), deriveCharacterAssets({ image: 'assets/x.png' })]])
        expect(selectOf(db, { stubList: entityStubAssetList(lists) })).toEqual({ mode: 'all', reason: 'character-unread' })
    })

    test('F3 a getter that throws selects every key and does not rethrow', () => {
        const db = { get characters(): unknown { throw new Error('a throwing getter') } }
        expect(selectOf(db)).toEqual({ mode: 'all', reason: 'selection-error' })
    })

    test('F3 the late resolver with no recorded lists, or an unminted uuid, answers unknown', () => {
        const entry: MintedStubEntry = { uuid: 'minted-uuid', name: 'Stub', backupName: 'coldstorage_minted-uuid.json', rawLength: 1, packed: new Uint8Array(0) }
        const stubs = new Map([['entity\u0000cha', entry]])
        expect(mintedStubAssetList(stubs, undefined)({ coldstorage: 'minted-uuid' })).toBeNull()
        expect(mintedStubAssetList(stubs, new Map())({ coldstorage: 'minted-uuid' })).toBeNull()
        expect(mintedStubAssetList(stubs, new Map([['entity\u0000cha', deriveCharacterAssets({ image: 'assets/x.png' })]]))({ coldstorage: 'other' })).toBeNull()
        expect(mintedStubAssetList(stubs, new Map([['entity\u0000cha', deriveCharacterAssets({ image: 'assets/x.png' })]]))({ coldstorage: 'minted-uuid' })).not.toBeNull()
    })
})

describe('U-align: filtering keeps keys and sizes index-aligned', () => {
    test('the sized list names the keys at the same indexes after the filter', () => {
        const names = ['0-orphan.png', 'kept-a.png', '1-orphan.png', 'kept-b.png']
        const listing = { keys: names.map(keyOf), sized: names.map((name, index) => ({ key: keyOf(name), size: index + 1 })) }

        const filtered = filterAssetListing(listing, (key) => key.includes('kept'))

        expect(filtered.keys).toEqual([keyOf('kept-a.png'), keyOf('kept-b.png')])
        expect(filtered.sized?.map((item) => item.key)).toEqual(filtered.keys)
        expect(filtered.sized?.map((item) => item.size)).toEqual([2, 4])
    })

    test('a listing with no sizes stays without sizes', () => {
        expect(filterAssetListing({ keys: [keyOf('a.png'), keyOf('b.png')], sized: null }, (key) => key.includes('a.png'))).toEqual({ keys: [keyOf('a.png')], sized: null })
    })
})

describe('N1: how a stored name is compared', () => {
    const hash = hashedName('0a1b2c3d', 'png').slice(0, 64)

    test('a nested file is held only when its basename is referenced', () => {
        const filter = filterOf(selectOf({ characters: [{ chaId: 'c', image: `assets/${hash}.png` }] }))

        expect(filter(`assets/sub/${hash}.png`)).toBe(true)
        expect(filter('assets/sub/not-referenced.png')).toBe(false)
    })

    test('a hash name differing only in case or extension case is the same file', () => {
        const filter = filterOf(selectOf({ characters: [{ chaId: 'c', image: `assets/${hash}.png` }] }))

        expect(filter(`assets/${hash.toUpperCase()}.PNG`)).toBe(true)
    })

    test('a literal name is compared by its lower-cased basename', () => {
        const filter = filterOf(selectOf({ characters: [{ chaId: 'c', image: 'assets/Voice.WAV' }] }))

        expect(filter('assets/voice.wav')).toBe(true)
        expect(filter('assets/voice.mp3')).toBe(false)
    })
})

describe('an assistant image and the .bin selection', () => {
    const shared = hashedName('3d4e5f60', 'png')
    const assistantOnly = hashedName('4e5f6071', 'gif')
    const db = {
        personas: [{ icon: keyOf(shared) }],
        utilityAssistants: [{ v: 1, id: 'assistant-one', presetId: 'preset-one', name: 'A', icon: keyOf(shared), states: { working: keyOf(assistantOnly) } }],
    }

    test('guard: a key a persona also names stays held, a key only the assistant names is not', () => {
        const holds = filterOf(selectOf(db))

        expect(holds(keyOf(shared))).toBe(true)
        expect(holds(keyOf(assistantOnly))).toBe(false)
    })

    test('guard: the encode-time top-up adds neither: the shared key is early, the assistant-only key is in no encoded tree', () => {
        const early = selectOf(db)
        const encoded = selectOf({ personas: db.personas })
        const fullListing = { keys: [keyOf(shared), keyOf(assistantOnly)], sized: [{ key: keyOf(shared), size: 1 }, { key: keyOf(assistantOnly), size: 1 }] }

        expect(lateAssetsOf({ early, fullListing, limitBytes: 100 }, encoded)).toEqual({ lateKeys: [], lateTooLarge: [] })
    })

    test('guard: a key a character names and an assistant names too stays held', () => {
        const holds = filterOf(selectOf({ ...db, characters: [{ chaId: 'c', image: keyOf(assistantOnly) }] }))

        expect(holds(keyOf(assistantOnly))).toBe(true)
    })
})

describe('the late top-up', () => {
    const early = (held: string[]): BinAssetSelection => ({ mode: 'filter', holds: (key) => held.includes(key), size: held.length })
    const listing = (sizes: Record<string, number>): AssetTopUp['fullListing'] => ({ keys: Object.keys(sizes), sized: Object.entries(sizes).map(([key, size]) => ({ key, size })) })

    test('a dropped key the encoded data references is late, one the early selection held is not', () => {
        const topUp: AssetTopUp = { early: early(['assets/a']), fullListing: listing({ 'assets/a': 1, 'assets/b': 1, 'assets/c': 1 }), limitBytes: 100 }

        const late = lateAssetsOf(topUp, early(['assets/a', 'assets/b']))

        expect(late).toEqual({ lateKeys: ['assets/b'], lateTooLarge: [] })
    })

    test('an encoded selection of every key makes every dropped key late', () => {
        const topUp: AssetTopUp = { early: early(['assets/a']), fullListing: listing({ 'assets/a': 1, 'assets/b': 1, 'assets/c': 1 }), limitBytes: 100 }

        expect(lateAssetsOf(topUp, { mode: 'all', reason: 'character-unread' }).lateKeys).toEqual(['assets/b', 'assets/c'])
    })

    test('a late key at or over the limit is only reported', () => {
        const topUp: AssetTopUp = { early: early([]), fullListing: listing({ 'assets/small': 99, 'assets/at': 100, 'assets/over': 101 }), limitBytes: 100 }

        expect(lateAssetsOf(topUp, { mode: 'all', reason: 'selection-error' })).toEqual({ lateKeys: ['assets/small'], lateTooLarge: ['assets/at', 'assets/over'] })
    })

    test('with an early selection of every key nothing is late', () => {
        const topUp: AssetTopUp = { early: { mode: 'all', reason: 'page-not-store2' }, fullListing: listing({ 'assets/a': 1 }), limitBytes: 100 }

        expect(lateAssetsOf(topUp, { mode: 'all', reason: 'page-not-store2' })).toEqual({ lateKeys: [], lateTooLarge: [] })
    })
})
