// @vitest-environment jsdom
/**
 * Bulk rename of the Studio asset list over the real history service: one undo step, a refused clash, and the count of
 * fields that still mention the old names. Feature guards: none of this exists at the stage's base.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('src/ts/globalApi.svelte', () => ({
    getSaveMarkCount: () => h.marks,
    getFileSrc: async (path: string, use: string) => `blob:${use}:${path}`,
}))

const db = $state({ db: { characters: [] as LiveCharacter[], useAdditionalAssetsPreview: false, modules: [] as unknown[] } })
const selection = $state({ selId: 0 })

// Getters: the statically imported modules are evaluated before these consts are initialised.
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        get DBState() { return db },
        get selIdState() { return selection },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        frozenSaveKeysStore: writable([]),
        clearCharEmotionCache: () => {},
    }
})
vi.mock('src/lang', async () => {
    const helpers = await import('src/ts/studio/studioFixtures.test-helpers')
    const base = helpers.studioLanguageMock()
    const call = (key: string) => (...args: (string | number)[]) => `${key}(${args.join(',')})`
    const table: Record<string, unknown> = { sidebarUi: { noAssets: 'noAssets' }, uiCommon: { close: 'close' } }
    for (const key of [
        'studioAssetEmotionsElsewhere', 'studioAssetRowMenu', 'studioAssetDeletedOne', 'studioAssetFileGone', 'studioAssetFileUnchecked',
        'studioAssetFilterEmpty', 'studioAssetSelectedCount', 'studioAssetDeletedMany', 'studioAssetStillUsed', 'studioAssetModuleNowShows', 'studioStepAssetMove',
    ]) table[key] = call(key)
    return { language: new Proxy(table, { get: (target, key) => (typeof key === 'symbol' ? undefined : key in target ? target[key] : base[key]) }) }
})

import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import type { AssetSizeJob, StoredSize } from 'src/ts/studio/assets/assetSizes'
import { resetStudioToastsForTests, retireAssetToasts } from 'src/ts/studio/edit/studioToasts'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { createToastHost, resetToastHostForTests, type ToastClock, type ToastHost } from 'src/ts/toast/toastHost.svelte'
import { ASSET_FOLDER_KEY } from '../../../ts/studio/assets/assetOwnerKeys'
import type { UsedInPort } from '../../../ts/studio/assets/assetPresentation'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../../ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from '../../../ts/studio/history/ownerPhase'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks } from '../../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore, type ClaimDouble } from '../../../ts/studio/history/tests/studioStoreDoubles'
import { assetRow } from '../../../ts/studio/assets/assetFixtures.test-helpers'
import StudioAssetList, { setSessionAssetSizeJobForTests, type EnabledModuleAssets } from './StudioAssetList.svelte'

// No size is ever read: the production size job is not loaded.
const noSizes: AssetSizeJob = { peek: () => undefined, snapshot: () => new Map<string, StoredSize>(), ensure: async () => true }

interface LiveCharacter {
    chaId: string
    type: string
    desc: string
    alternateGreetings: string[]
    chats: { id: string; note: string; fmIndex?: number }[]
    chatPage: number
    additionalAssets: string[][]
    emotionImages: string[][]
    extentions: Record<string, unknown>
    prebuiltAssetExclude?: string[]
    globalLore?: { key: string; content: string }[]
    customscript?: { in: string; out: string }[]
}

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }

const sixRows = () => [
    assetRow('smile', 'assets/smile.png'), assetRow('grin', 'assets/grin.png'), assetRow('frown', 'assets/frown.png'),
    assetRow('hat', 'assets/hat.png'), assetRow('cape', 'assets/cape.png'), assetRow('boots', 'assets/boots.png'),
]

function makeCharacter(additionalAssets: string[][], extentions: Record<string, unknown> = {}): LiveCharacter {
    return { chaId: 'A', type: 'character', desc: 'd0', alternateGreetings: [], chats: [{ id: 'c1', note: '' }], chatPage: 0, additionalAssets, emotionImages: [], extentions }
}

let service: OwnerHistoryService
let toastHost: ToastHost
let claim: ClaimDouble
let mounted: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []

async function settle(): Promise<void> {
    await drainMicrotasks()
    flushSync()
    await drainMicrotasks()
}

async function show(props: Record<string, unknown> = {}): Promise<void> {
    const host = document.createElement('div')
    document.body.appendChild(host)
    mounted.push({ app: mount(StudioAssetList, { target: host, props: { chaId: 'A', host: toastHost, ...props } }), host })
    flushSync()
    await settle()
}

// What the person sees: a hidden row or folder stays in the page, so an element that is itself hidden, or inside a hidden one, is left out.
const parts = (name: string, from: ParentNode = document) => Array.from(from.querySelectorAll<HTMLElement>(`[data-part="${name}"]`)).filter((element) => element.closest('[hidden]') === null)
const part = (name: string, from: ParentNode = document) => parts(name, from)[0]
const rowOf = (name: string): HTMLElement => parts('studio-asset-row').find((row) => (row.querySelector('[data-part="studio-asset-name"]') as HTMLInputElement).value === name) as HTMLElement
const boxOf = (name: string) => rowOf(name).querySelector('[data-part="studio-asset-select"]') as HTMLInputElement
const rowNames = () => db.db.characters[0].additionalAssets.map((row) => row[0])
const countText = () => part('studio-asset-selected-count')?.textContent

async function click(element: HTMLElement): Promise<void> {
    element.click()
    await settle()
}

async function tick(...names: string[]): Promise<void> {
    for (const name of names) await click(boxOf(name))
}

async function filterBy(text: string): Promise<void> {
    const field = part('studio-asset-filter') as HTMLInputElement
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
}

async function startSelecting(): Promise<void> {
    await click(part('studio-asset-select-toggle'))
}

beforeEach(async () => {
    h.marks = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    setSessionAssetSizeJobForTests(noSizes)
    db.db.useAdditionalAssetsPreview = false
    db.db.characters = [makeCharacter(sixRows())]
    selection.selId = 0
    studioScreen.chaId = 'A'
    toastHost = createToastHost({ clock: { now: () => 0, after: () => () => {} } satisfies ToastClock })
    claim = createClaimDouble()
    service = createOwnerHistoryService({
        store: createMemoryStudioStore(),
        claim,
        clock: createFakeClock(),
        pageSession: 'p1',
        registerLeaveFlush: () => () => {},
        onLanded: retireAssetToasts,
    })
    setStudioHistoryServiceForTests(service)
    setStudioVisitAckForTests({ noteEdit: () => {}, dispose: () => {} } as never)
    await service.whenReady(A)
})

afterEach(async () => {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
    vi.restoreAllMocks()
    setSessionAssetSizeJobForTests(undefined)
    resetStudioToastsForTests()
    resetToastHostForTests()
    resetStudioHistoryAccessorForTests()
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

describe('bulk rename', () => {
    async function open(names: string[], mode: string, fill: Record<string, string> = {}): Promise<void> {
        await show()
        await startSelecting()
        await tick(...names)
        await click(part('studio-asset-bulk-rename-open'))
        const select = part('studio-asset-bulk-rename-mode') as HTMLSelectElement
        select.value = mode
        select.dispatchEvent(new Event('change', { bubbles: true }))
        await settle()
        for (const [name, value] of Object.entries(fill)) {
            const input = part(name) as HTMLInputElement
            input.value = value
            input.dispatchEvent(new Event('input', { bubbles: true }))
        }
        await settle()
    }

    test('T6b-N1 applying renames every picked row as one undo step, and T6b-G1 the folder entry follows', async () => {
        const stored = { v: 1, additional: { order: ['F'], of: [['smile', 'F']] } }
        db.db.characters = [makeCharacter(sixRows(), { [ASSET_FOLDER_KEY]: stored })]
        await open(['smile', 'grin'], 'replaceText', { 'studio-asset-bulk-rename-find': 'sm', 'studio-asset-bulk-rename-with': 'x' })
        await click(part('studio-asset-bulk-rename-apply'))
        expect(rowNames()).toEqual(['xile', 'grin', 'frown', 'hat', 'cape', 'boots'])
        const folders = (db.db.characters[0].extentions[ASSET_FOLDER_KEY] as { additional: { of: string[][] } }).additional.of
        expect(folders).toEqual([['xile', 'F']])
        service.undo(A)
        await settle()
        expect(rowNames()).toEqual(['smile', 'grin', 'frown', 'hat', 'cape', 'boots'])
    })

    test('T6b-N2 a clash is refused and nothing is renamed', async () => {
        await open(['smile'], 'replaceText', { 'studio-asset-bulk-rename-find': 'smile', 'studio-asset-bulk-rename-with': 'GRIN' })
        expect((part('studio-asset-bulk-rename-apply') as HTMLButtonElement).disabled).toBe(true)
        expect(parts('studio-asset-bulk-rename-clash')).toHaveLength(1)
        await click(part('studio-asset-bulk-rename-apply'))
        expect(rowNames()).toEqual(['smile', 'grin', 'frown', 'hat', 'cape', 'boots'])
    })

    test('T6b-N3, N4 the count covers three syntaxes by field, and a rename leaves the text alone', async () => {
        const character = makeCharacter(sixRows())
        character.desc = 'see {{image::smile}} and {{image::smile}}'
        character.globalLore = [{ key: 'smile', content: '<img src="smile">' }, { key: 'smile', content: 'nothing' }]
        character.customscript = [{ in: 'x', out: '{{raw::smile}}' }]
        db.db.characters = [character]
        await open(['smile'], 'replaceText', { 'studio-asset-bulk-rename-find': 'smile', 'studio-asset-bulk-rename-with': 'smiley' })
        expect(part('studio-asset-bulk-rename-count')?.textContent).toContain('studioAssetBulkRefs(3)')
        await click(part('studio-asset-bulk-rename-apply'))
        expect(db.db.characters[0].desc).toBe('see {{image::smile}} and {{image::smile}}')
    })

    test('T6b-N5 a name partly built at run time is flagged apart and counted; T6b-G3 a fully computed one is not', async () => {
        const character = makeCharacter(sixRows())
        character.desc = '{{image::smile_{{getvar::x}}}}'
        db.db.characters = [character]
        await open(['smile'], 'replaceText', { 'studio-asset-bulk-rename-find': 'smile', 'studio-asset-bulk-rename-with': 'smiley' })
        expect(part('studio-asset-bulk-rename-count')?.textContent).toContain('studioAssetBulkRefs(1)')
        expect(parts('studio-asset-bulk-rename-flagged')).toHaveLength(1)
        expect(parts('studio-asset-bulk-rename-limits')).toHaveLength(1)
    })

    test('T6b-G2 lore keys are not scanned', async () => {
        const character = makeCharacter(sixRows())
        character.globalLore = [{ key: 'smile', content: 'nothing here' }]
        db.db.characters = [character]
        await open(['smile'], 'replaceText', { 'studio-asset-bulk-rename-find': 'smile', 'studio-asset-bulk-rename-with': 'smiley' })
        expect(part('studio-asset-bulk-rename-count')?.textContent).toBe('studioAssetBulkNoRefs')
    })
})
