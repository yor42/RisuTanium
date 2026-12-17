/**
 * The entry-count trigger of the Android import notice (`confirmImportScale`): above `IMPORT_TIME_WARNING_ENTRIES` entries
 * the notice appears even when the asset bytes are under `IMPORT_TIME_WARNING_BYTES`, with a qualitative time sentence and
 * no minutes figure; both triggers true shows the minutes notice once; other platforms are unchanged.
 *
 * Labels: new behaviour (red on the base, which has no count trigger), guard (passes with or without the change).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { IMPORT_TIME_WARNING_BYTES, IMPORT_TIME_WARNING_ENTRIES, importFreeSpaceBytes, importGigabytesText } from '../importEstimate'

const box = vi.hoisted(() => ({ kind: 'android' as string, free: null as number | null, texts: [] as string[] }))

vi.mock('../../alert', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../alert')>()),
    alertConfirm: async (text: string) => {
        box.texts.push(text)
        return true
    },
}))
vi.mock('../../storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../storage/tauriByteTransport')>()),
    transportKind: () => box.kind,
}))
vi.mock('../../stores.svelte', async () => {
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
        savingStoppedReason: writable(''),
        frozenSaveKeysStore: writable([]),
    } as unknown as typeof import('../../stores.svelte')
})
vi.mock('../../storage/appFreeSpace', () => ({ readAppDataFreeBytes: async () => box.free }))

import { confirmImportScale } from '../storeImport'
const KEEP_LINE = '\n\n' + language.restoreKeepAppInFront

const SMALL_BYTES = 0.65e9
const DATABASE = 100

function fileSize(assetBytes: number): number {
    return assetBytes + DATABASE
}

beforeEach(() => {
    box.kind = 'android'
    box.free = null
    box.texts = []
})

describe('the entry-count trigger on Android', () => {
    test('new behaviour: 150,070 entries with 0.65 GB show the count notice, without a minutes figure (the measured phone case)', async () => {
        expect(await confirmImportScale(fileSize(SMALL_BYTES), 150_070, DATABASE, 0)).toBe(true)
        expect(box.texts).toEqual([language.store2ImportCountWarning(150_070, importGigabytesText(importFreeSpaceBytes(SMALL_BYTES)), null, null, false) + KEEP_LINE])
        expect(box.texts[0]).toContain('150070 files')
        expect(box.texts[0]).toContain('may take a long time')
        expect(box.texts[0]).not.toMatch(/minutes|hours/)
    })

    test.each([
        [19_999, false],
        [20_000, false],
        [20_001, true],
    ])('new behaviour: %i entries under the byte threshold show the count notice: %s', async (entries, shown) => {
        await confirmImportScale(fileSize(1000), entries, DATABASE, 0)
        expect(box.texts.some((text) => text.includes('of the number of files'))).toBe(shown)
    })

    test('guard: the entry threshold is 20,000', () => {
        expect(IMPORT_TIME_WARNING_ENTRIES).toBe(20_000)
    })

    test('new behaviour: the count notice carries the free-space sentence, short or enough', async () => {
        box.free = 1_000_000_000
        await confirmImportScale(fileSize(1000), 30_000, DATABASE, 0)
        box.free = 100
        await confirmImportScale(fileSize(1000), 30_000, DATABASE, 0)
        expect(box.texts).toEqual([
            language.store2ImportCountWarning(30_000, 0.6, null, 1, false) + KEEP_LINE,
            language.store2ImportCountWarning(30_000, 0.6, null, 0, true) + KEEP_LINE,
        ])
        expect(box.texts[1]).toContain('the import stops')
    })

    test('guard: bytes just over the threshold with few entries keep the minutes notice', async () => {
        await confirmImportScale(fileSize(IMPORT_TIME_WARNING_BYTES + 1), 10, DATABASE, 0)
        expect(box.texts).toHaveLength(1)
        expect(box.texts[0]).toContain('minutes')
        expect(box.texts[0]).not.toContain('of the number of files')
    })

    test('guard: bytes exactly at the threshold with few entries show no notice', async () => {
        await confirmImportScale(fileSize(IMPORT_TIME_WARNING_BYTES), 10, DATABASE, 0)
        expect(box.texts).toEqual([])
    })

    test('guard: both triggers true show one notice, the minutes one', async () => {
        await confirmImportScale(fileSize(IMPORT_TIME_WARNING_BYTES + 1), 30_000, DATABASE, 0)
        expect(box.texts).toHaveLength(1)
        expect(box.texts[0]).toContain('minutes')
        expect(box.texts[0]).not.toContain('of the number of files')
    })

    test('guard: a non-Android platform shows nothing for a high entry count', async () => {
        box.kind = 'other'
        await confirmImportScale(fileSize(1000), 150_070, DATABASE, 0)
        expect(box.texts).toEqual([])
    })
})
