/**
 * The page-side driver of the native `.bin` copy (`src/ts/drive/nativeImport.ts`) over the TypeScript fake of the eight
 * commands: every refusal before the copy closes the job and falls back (or ends as canceled), a Cancel leaves no copy
 * behind, the copy ends only after a close that answered `closed`, and the reattach follow keeps the job flag until the job
 * is gone. A mocked command is not evidence about the native backend; `native_import` in `src-tauri` covers that side.
 */
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { createNativeImportPlanner } from '../nativeImportPlan'
import { BACKUP_ENCRYPTION_MARKER_NAME, indexBackupEntries, type BackupIndexEntry, type BackupWalkResult } from '../backupContainer'

// A measurement build (the default here, as under the dev server) walks the file and compares it with the listing; the
// release rows below switch `MEASURE` off. Only call-time readers of the flag follow it; import-time values do not.
const measureBox = vi.hoisted(() => ({ on: true }))
vi.mock('src/ts/process/memory/measureFlag', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/memory/measureFlag')>()),
    get MEASURE() { return measureBox.on },
}))

const harness = vi.hoisted(() => import('./nativeImportFake').then((module) => module.createNativeImportFake(new Map<string, Uint8Array>())))
let fake: Awaited<typeof harness>

vi.mock('@tauri-apps/api/core', async () => {
    const made = await harness
    return { invoke: async (command: string, args?: unknown) => made.invoke(command, (args ?? {}) as Record<string, unknown>) }
})

const alerts = vi.hoisted(() => ({ normal: [] as string[] }))
vi.mock('../../alert', () => ({ alertNormal: (text: string) => { alerts.normal.push(text) } }))

// The marker module's real notice path pulls page modules whose effects need a
// live page; the follower's marker delete is covered by the route and marker suites. Each adoption and each end is recorded with
// the number of texts shown at that moment.
const markerBox = vi.hoisted(() => ({ adopts: 0, ends: [] as { outcome: string, texts: number }[] }))
vi.mock('../restoreMarker', () => ({
    clearAdoptedRestoreMarker: async () => { },
    adoptRestoreMarker: () => {
        markerBox.adopts += 1
        return { end: async (outcome: string) => { markerBox.ends.push({ outcome, texts: alerts.normal.length }) } }
    },
}))

const cardBox = vi.hoisted(() => ({ left: 0, bytes: [] as number[] }))
vi.mock('../restoreProgress', () => ({
    nativeReattachCardDef: () => ({}),
    cardRestoreProgress: () => ({
        bytes: (_step: string, done: number) => { cardBox.bytes.push(done) },
        leave: () => { cardBox.left += 1 },
    }),
}))

import * as fs from 'node:fs'
import * as path from 'node:path'
import { language } from 'src/lang'
import { beginBusy, resetBusyActionsForTest, isBusy } from '../../process/memory/busyActions'
import {
    closeNativeJobQuietly, firstIndexDifference, measureLayoutKey, nativeCopyKnobsArg, nativeMeasureKnobsNote, nativeMeasureKnobsOf, followNativeImport, indexOfNativeListing, nativeCheckKnob, nativeClose, nativeImportAtBoot,
    nativeImportJobActive, nativeImportWorkers, nativeIdentityKnob, nativeList, nativeStageNotes, nativeStageTotalNote, nativeOpenSource, openNativeImport, overrideNativePollSleepForTests,
    parseNativeWorkersKnob, planNativeImport, routingName, runNativeCopy, sampleOffsets, setNativeImportJob,
    type NativeListedEntry, type NativeOpenDeps,
} from '../nativeImport'

const KNOB_KEYS = ['risu-measure-native-layout', 'risu-measure-native-sync', 'risu-measure-native-temp'] as const
const URI = 'content://example.invalid/document/1'

function u32(value: number): Uint8Array {
    const out = new Uint8Array(4)
    new DataView(out.buffer).setUint32(0, value, true)
    return out
}

/** A container of `(name, data)` entries as the producer frames them: name length, name, data length, data. */
function container(rows: readonly (readonly [string, string])[]): { bytes: Uint8Array, entries: BackupIndexEntry[] } {
    const parts: Uint8Array[] = []
    const entries: BackupIndexEntry[] = []
    let at = 0
    for (const [name, data] of rows) {
        const nameBytes = new TextEncoder().encode(name)
        const dataBytes = new TextEncoder().encode(data)
        const headerLength = 4 + nameBytes.length + 4
        entries.push({ headerOffset: at, nameLength: nameBytes.length, dataLength: dataBytes.length, headerLength })
        parts.push(u32(nameBytes.length), nameBytes, u32(dataBytes.length), dataBytes)
        at += headerLength + dataBytes.length
    }
    const bytes = new Uint8Array(at)
    let write = 0
    for (const part of parts) {
        bytes.set(part, write)
        write += part.length
    }
    return { bytes, entries }
}

const ROWS: (readonly [string, string])[] = [['one.png', 'AAAA'], ['two.png', 'BBBBBB'], ['three.png', 'CC']]

/** An open's dependencies over `rows` (the file the page holds is the file the fake serves): the notes, the walks made and the progress reports are recorded. */
function arranged(rows: readonly (readonly [string, string])[] = ROWS): {
    file: File, bytes: Uint8Array, entries: BackupIndexEntry[], notes: string[], walks: { count: number }, progress: [number, number][], deps: NativeOpenDeps
} {
    const { bytes, entries } = container(rows)
    fake.sources.set(URI, bytes)
    const notes: string[] = []
    const progress: [number, number][] = []
    const walks = { count: 0 }
    const file = new File([bytes as unknown as Uint8Array<ArrayBuffer>], 'backup.bin')
    return {
        file, bytes, entries, notes, walks, progress,
        deps: {
            source: { kind: 'contentUri', uri: URI },
            file,
            cancelRequested: () => false,
            note: (text) => { notes.push(text) },
            onProgress: (covered, total) => { progress.push([covered, total]) },
            hasDatabase: () => true,
            measureWalk: async () => {
                walks.count += 1
                return indexBackupEntries(file)
            },
        },
    }
}

/** The rows the fake lists for `bytes`, as the page receives them. */
async function listedRows(bytes: Uint8Array): Promise<NativeListedEntry[]> {
    fake.sources.set(URI, bytes)
    const opened = await nativeOpenSource({ kind: 'contentUri', uri: URI })
    const rows: NativeListedEntry[] = []
    for (let cursor = 0; ;) {
        const page = await nativeList(opened.job, cursor)
        rows.push(...page.entries)
        if (page.status !== 'next') {
            break
        }
        cursor = page.cursor
    }
    await closeNativeJobQuietly(opened.job)
    return rows
}

function commands(): string[] {
    return fake.calls.map((call) => call.command)
}

beforeAll(async () => {
    fake = await harness
})

beforeEach(() => {
    fake.reset()
    measureBox.on = true
    localStorage.removeItem('risu-measure-native-check')
    for (const key of KNOB_KEYS) {
        localStorage.removeItem(key)
    }
    alerts.normal.length = 0
    markerBox.adopts = 0
    markerBox.ends.length = 0
    cardBox.left = 0
    cardBox.bytes.length = 0
    setNativeImportJob(false)
    resetBusyActionsForTest()
    overrideNativePollSleepForTests(async () => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    overrideNativePollSleepForTests(null)
    vi.restoreAllMocks()
})

describe('the measurement knobs', () => {
    test('a release build ignores both knobs', () => {
        expect(parseNativeWorkersKnob(false, '4')).toBe(1)
        expect(nativeIdentityKnob(false, 'mismatch')).toBe(false)
    })
    test('a measurement build takes 1 to 4 and the word mismatch only', () => {
        expect(parseNativeWorkersKnob(true, '3')).toBe(3)
        expect(parseNativeWorkersKnob(true, '5')).toBe(1)
        expect(parseNativeWorkersKnob(true, null)).toBe(1)
        expect(nativeIdentityKnob(true, 'mismatch')).toBe(true)
        expect(nativeIdentityKnob(true, 'x')).toBe(false)
    })
    test('the default worker count is one', () => {
        expect(nativeImportWorkers()).toBe(1)
    })
    // T14: a release build never reads the check knob; a measurement build takes exactly the two words.
    test('T14: a release build ignores the check knob, a measurement build takes header and nowalk only', () => {
        expect(nativeCheckKnob(false, 'header')).toBeNull()
        expect(nativeCheckKnob(false, 'nowalk')).toBeNull()
        expect(nativeCheckKnob(true, 'header')).toBe('header')
        expect(nativeCheckKnob(true, 'nowalk')).toBe('nowalk')
        expect(nativeCheckKnob(true, 'walk')).toBeNull()
        expect(nativeCheckKnob(true, null)).toBeNull()
    })
})

describe('openNativeImport (T15)', () => {
    // TN1: the command follows the source's kind and carries only that kind's argument.
    test('TN1: a path source invokes native_import_open_path with the path only, a link invokes native_import_open_uri only', async () => {
        const { deps, file } = arranged()
        fake.sources.set('C:\\scratch\\picked.bin', new Uint8Array(await file.arrayBuffer()))

        const byPath = await openNativeImport({ ...deps, source: { kind: 'path', path: 'C:\\scratch\\picked.bin' } })
        expect(byPath.kind).toBe('ready')
        expect(fake.calls[0]).toEqual({ command: 'native_import_open_path', args: { path: 'C:\\scratch\\picked.bin' } })
        expect(commands()).not.toContain('native_import_open_uri')

        fake.calls.length = 0
        await closeNativeJobQuietly(byPath.kind === 'ready' ? byPath.job : '')
        fake.calls.length = 0
        const byLink = await openNativeImport(deps)
        expect(byLink.kind).toBe('ready')
        expect(fake.calls[0]).toEqual({ command: 'native_import_open_uri', args: { uri: URI } })
        expect(commands()).not.toContain('native_import_open_path')
    })

    test('a matching file is ready: the index comes from the listing, names in file order by offset and every name in order, and the job stays open', async () => {
        const { deps, entries, file, progress } = arranged()
        const opened = await openNativeImport(deps)
        expect(opened.kind).toBe('ready')
        if (opened.kind !== 'ready') {
            throw new Error('not ready')
        }
        expect(opened.entries).toEqual(entries)
        expect(opened.routingNames).toEqual(['one.png', 'two.png', 'three.png'])
        expect([...opened.names]).toEqual([[entries[0].headerOffset, 'one.png'], [entries[1].headerOffset, 'two.png'], [entries[2].headerOffset, 'three.png']])
        expect(progress.at(-1)).toEqual([file.size, file.size])
        expect(nativeImportJobActive()).toBe(true)
        expect(fake.slotState()).toBe('listed')
    })

    const refusals: { name: string, arrange: () => void, note: string }[] = [
        { name: 'a reported size that differs', arrange: () => { fake.ctl.sizeOverride = 5 }, note: 'native route: size mismatch' },
        { name: 'a window that differs', arrange: () => { fake.ctl.windowTamper = (_i, bytes) => bytes.map((b) => b ^ 1) }, note: 'native route: sample mismatch' },
        { name: 'a listed offset that differs', arrange: () => { fake.ctl.listTamper = (e) => ({ ...e, offset: e.offset + 1 }) }, note: 'native route: listing differs at ordinal 0 (offset)' },
        { name: 'a listed name length that leaves a gap before the next entry', arrange: () => { fake.ctl.listTamper = (e) => ({ ...e, nameLength: e.nameLength + 1 }) }, note: 'native route: listing differs at ordinal 1 (offset)' },
        { name: 'a listed data length that leaves a gap before the next entry', arrange: () => { fake.ctl.listTamper = (e) => ({ ...e, dataLength: e.dataLength + 1 }) }, note: 'native route: listing differs at ordinal 1 (offset)' },
        { name: 'an offset gap at a later row', arrange: () => { fake.ctl.listTamper = (e) => e.ordinal === 1 ? { ...e, offset: e.offset + 1 } : e }, note: 'native route: listing differs at ordinal 1 (offset)' },
        { name: 'an ordinal gap', arrange: () => { fake.ctl.listTamper = (e) => e.ordinal === 1 ? { ...e, ordinal: 5 } : e }, note: 'native route: listing count differs' },
        { name: 'a truncated listing', arrange: () => { fake.ctl.truncateAfter = 1 }, note: 'native route: listing truncated' },
        { name: 'a listing that answers end before the file ends', arrange: () => { fake.ctl.endAfter = 2 }, note: 'native route: listing ends early' },
        { name: 'a list refused as too large', arrange: () => { fake.ctl.refuse.set('native_import_list', 'overBound') }, note: 'native route: over bound (list)' },
        { name: 'a sample refused', arrange: () => { fake.ctl.refuse.set('native_import_sample', 'badState') }, note: 'native route: check refused (badState)' },
        // The rows frame the file, so the stream checks pass; the page's own re-read of the header is what disagrees.
        { name: 'a listed name that differs from the header in the file', arrange: () => { fake.ctl.listTamper = (e) => e.ordinal === 0 ? { ...e, name: e.name.map((b, i) => i === 0 ? b ^ 1 : b) } : e }, note: 'native route: header differs at ordinal 0 (name)' },
    ]
    for (const refusal of refusals) {
        test(`${refusal.name} falls back, names it, closes the job, never copies and never walks`, async () => {
            const { deps, notes, walks } = arranged()
            refusal.arrange()
            const opened = await openNativeImport(deps)
            expect(opened.kind).toBe('fallback')
            expect(notes).toContain(refusal.note)
            expect(fake.slotState()).toBe('none')
            expect(nativeImportJobActive()).toBe(false)
            expect(commands()).not.toContain('native_import_copy')
            expect(walks.count).toBe(0)
        })
    }

    test('a name that decodes to the encryption marker is a difference', async () => {
        const { deps, notes } = arranged()
        const marker = container([[BACKUP_ENCRYPTION_MARKER_NAME, 'x']])
        fake.sources.set(URI, marker.bytes)
        const opened = await openNativeImport({ ...deps, file: new File([marker.bytes as unknown as Uint8Array<ArrayBuffer>], 'm.bin') })
        expect(opened.kind).toBe('fallback')
        expect(notes).toContain('native route: marker name listed')
    })

    // M5: the listed bytes are decoded before they are compared, so a byte-order mark in front of the marker is still the marker here.
    test('a marker behind a byte-order mark is named as the listed marker, not left to a later check', async () => {
        const { deps, notes } = arranged()
        const marker = container([['\uFEFF' + BACKUP_ENCRYPTION_MARKER_NAME, 'x']])
        fake.sources.set(URI, marker.bytes)
        const opened = await openNativeImport({ ...deps, file: new File([marker.bytes as unknown as Uint8Array<ArrayBuffer>], 'm.bin') })
        expect(opened.kind).toBe('fallback')
        expect(notes).toEqual(['native route: marker name listed'])
        expect(fake.slotState()).toBe('none')
    })

    test('a cut file lists truncated and is named so, not as a listing that ends early', async () => {
        const run = arranged()
        const cut = run.bytes.slice(0, run.bytes.length - 3)
        fake.sources.set(URI, cut)
        const opened = await openNativeImport({ ...run.deps, file: new File([cut as unknown as Uint8Array<ArrayBuffer>], 'cut.bin') })
        expect(opened.kind).toBe('fallback')
        expect(run.notes).toEqual(['native route: listing truncated'])
        expect(fake.slotState()).toBe('none')
    })

    test('a file with no database listed falls back with its own note, closes the job and walks nothing', async () => {
        const { deps, notes, walks } = arranged()
        const seen: { entries: number, names: [number, string][] }[] = []
        const opened = await openNativeImport({
            ...deps,
            hasDatabase: (entries, names) => { seen.push({ entries: entries.length, names: [...names] }); return false },
        })
        expect(opened.kind).toBe('fallback')
        expect(notes).toEqual(['native route: no database listed'])
        // The question is asked of the listing's own index: every entry and the names by header offset.
        expect(seen).toEqual([{ entries: 3, names: [[0, 'one.png'], [19, 'two.png'], [40, 'three.png']] }])
        expect(walks.count).toBe(0)
        expect(fake.slotState()).toBe('none')
        expect(nativeImportJobActive()).toBe(false)
    })

    test('the identity knob forces a mismatch in a measurement build', async () => {
        const { deps, notes } = arranged()
        localStorage.setItem('risu-measure-native-identity', 'mismatch')
        try {
            expect((await openNativeImport(deps)).kind).toBe('fallback')
            expect(notes).toContain('native route: sample mismatch')
        } finally {
            localStorage.removeItem('risu-measure-native-identity')
        }
    })

    test('an unregistered command and a refused target fall back', async () => {
        const { deps, notes } = arranged()
        fake.ctl.missing = true
        expect((await openNativeImport(deps)).kind).toBe('fallback')
        expect(notes[0]).toBe('native route: open refused (unavailable)')
        fake.ctl.missing = false
        fake.sources.clear()
        notes.length = 0
        expect((await openNativeImport(deps)).kind).toBe('fallback')
        expect(notes[0]).toBe('native route: open refused (refused)')
    })

    test('a busy open is busy, never a fallback, and leaves no flag', async () => {
        const { deps, notes } = arranged()
        fake.ctl.refuse.set('native_import_open_uri', 'busy')
        expect((await openNativeImport(deps)).kind).toBe('busy')
        expect(notes).toEqual(['native route: busy'])
        expect(nativeImportJobActive()).toBe(false)
    })

    test('a Cancel at the sample, at a list page, in the header check and after the measurement walk closes the job and copies nothing', async () => {
        // The checks, in order: before the sample, after it, after the one list page, before each of the three headers, after the walk.
        for (const stopAt of [1, 2, 3, 4, 5, 6, 7]) {
            fake.reset()
            const { deps } = arranged()
            let asked = 0
            const opened = await openNativeImport({ ...deps, cancelRequested: () => (asked += 1) >= stopAt })
            expect(opened.kind, `stop at check ${stopAt}`).toBe('canceled')
            expect(fake.slotState()).toBe('none')
            expect(nativeImportJobActive()).toBe(false)
            expect(commands()).not.toContain('native_import_copy')
        }
    })
})

describe('the release and the measurement check of the listing (T13, T14)', () => {
    test('a release build reads no knob, walks nothing and notes nothing on the agreeing path', async () => {
        measureBox.on = false
        localStorage.setItem('risu-measure-native-check', 'header')
        const { deps, notes, walks } = arranged()
        const opened = await openNativeImport(deps)
        expect(opened.kind).toBe('ready')
        expect(opened.kind === 'ready' && opened.walk).toBeUndefined()
        expect(walks.count).toBe(0)
        expect(notes).toEqual([])
        expect(fake.slotState()).toBe('listed')
    })

    test('a release build still falls back on a header that differs, with no walk', async () => {
        measureBox.on = false
        const { deps, notes, walks } = arranged()
        fake.ctl.listTamper = (e) => e.ordinal === 2 ? { ...e, name: e.name.map((b, i) => i === 0 ? b ^ 1 : b) } : e
        const opened = await openNativeImport(deps)
        expect(opened.kind).toBe('fallback')
        expect(notes).toEqual(['native route: header differs at ordinal 2 (name)'])
        expect(walks.count).toBe(0)
        expect(fake.slotState()).toBe('none')
    })

    test('a measurement build walks once, notes the check and the agreement, and hands the walk back on ready', async () => {
        const { deps, notes, walks } = arranged()
        const opened = await openNativeImport(deps)
        expect(opened.kind).toBe('ready')
        expect(walks.count).toBe(1)
        expect(opened.kind === 'ready' && opened.walk?.entries).toHaveLength(3)
        expect(notes).toHaveLength(2)
        expect(notes[0]).toMatch(/^native check: 3 headers, \d+ reads, \d+ ms$/)
        expect(notes[1]).toBe('measure cross-check: agreed, 3 entries')
    })

    const differences: { label: string, change: (walk: BackupWalkResult) => BackupWalkResult, note: string }[] = [
        { label: 'a data length', change: (walk) => ({ ...walk, entries: walk.entries.map((e, i) => i === 1 ? { ...e, dataLength: e.dataLength + 1 } : e) }), note: 'native route: listing differs at ordinal 1 (dataLength)' },
        { label: 'a header length', change: (walk) => ({ ...walk, entries: walk.entries.map((e, i) => i === 1 ? { ...e, headerLength: e.headerLength + 1 } : e) }), note: 'native route: listing differs at ordinal 1 (headerLength)' },
        { label: 'a name', change: (walk) => ({ ...walk, names: new Map<number, string>([...walk.names].map(([at, name]): [number, string] => [at, at === walk.entries[2].headerOffset ? 'other.png' : name])) }), note: 'native route: listing differs at ordinal 2 (name)' },
        { label: 'a missing entry', change: (walk) => ({ ...walk, entries: walk.entries.slice(0, 2) }), note: 'native route: listing count differs' },
    ]
    for (const difference of differences) {
        test(`a walk that differs from the listing in ${difference.label} falls back with that walk, and the job is closed`, async () => {
            const { deps, notes, walks } = arranged()
            let given: BackupWalkResult | null = null
            const opened = await openNativeImport({
                ...deps,
                measureWalk: async () => {
                    walks.count += 1
                    given = difference.change(await indexBackupEntries(deps.file))
                    return given
                },
            })
            expect(opened.kind).toBe('fallback')
            expect(opened.kind === 'fallback' && opened.walk).toBe(given)
            expect(notes).toContain(difference.note)
            expect(walks.count).toBe(1)
            expect(fake.slotState()).toBe('none')
            expect(nativeImportJobActive()).toBe(false)
        })
    }

    test('a Cancel that stops the measurement walk is canceled, not a fallback', async () => {
        const { deps } = arranged()
        let canceled = false
        const opened = await openNativeImport({
            ...deps,
            cancelRequested: () => canceled,
            measureWalk: async () => { canceled = true; throw new Error('scratch: the walk was stopped') },
        })
        expect(opened.kind).toBe('canceled')
        expect(fake.slotState()).toBe('none')
        expect(nativeImportJobActive()).toBe(false)
    })

    test('a measurement walk that fails with no Cancel is a fallback with the job closed', async () => {
        const { deps } = arranged()
        const opened = await openNativeImport({ ...deps, measureWalk: async () => { throw new Error('scratch: the file is unreadable') } })
        expect(opened.kind).toBe('fallback')
        expect(fake.slotState()).toBe('none')
        expect(nativeImportJobActive()).toBe(false)
    })

    test('the nowalk knob skips the measurement walk and keeps the check note', async () => {
        localStorage.setItem('risu-measure-native-check', 'nowalk')
        const { deps, notes, walks } = arranged()
        const opened = await openNativeImport(deps)
        expect(opened.kind).toBe('ready')
        expect(opened.kind === 'ready' && opened.walk).toBeUndefined()
        expect(walks.count).toBe(0)
        expect(notes).toHaveLength(1)
        expect(notes[0]).toMatch(/^native check: 3 headers, \d+ reads, \d+ ms$/)
    })

    test('the header knob forces a disagreement before any header is read, and no walk runs', async () => {
        localStorage.setItem('risu-measure-native-check', 'header')
        const { deps, notes, walks } = arranged()
        const opened = await openNativeImport(deps)
        expect(opened.kind).toBe('fallback')
        expect(notes).toEqual(['native route: header differs (forced)'])
        expect(walks.count).toBe(0)
        expect(fake.slotState()).toBe('none')
    })
})

describe('the listing against the walk (T10)', () => {
    async function expectListingEqualsWalk(bytes: Uint8Array): Promise<void> {
        const rows = await listedRows(bytes)
        const walk = await indexBackupEntries(new File([bytes as unknown as Uint8Array<ArrayBuffer>], 'scratch.bin'))
        const index = indexOfNativeListing(rows)
        expect(index.entries).toEqual(walk.entries)
        expect(index.names).toEqual(walk.names)
        expect(index.routingNames).toHaveLength(walk.entries.length)
        expect(firstIndexDifference(walk, index)).toBeNull()
    }

    test('the producer-shaped container, names of 63, 64 and 65 bytes, and byte-order-mark names agree with the walk', async () => {
        const rows: (readonly [string, string])[] = [
            ['x'.repeat(63), 'a'], ['y'.repeat(64), 'bb'], ['z'.repeat(65), 'ccc'], ['\uFEFFbom.png', 'dddd'], ['caf\u00e9.png', 'e'], ['database.risudat', 'ffffff'],
        ]
        await expectListingEqualsWalk(container(rows).bytes)
        const index = indexOfNativeListing(await listedRows(container(rows).bytes))
        // The short-name cutoff is 64 bytes inclusive; a longer name is routed but not kept in the offset map.
        expect([...index.names.values()]).toEqual(['x'.repeat(63), 'y'.repeat(64), 'bom.png', 'caf\u00e9.png', 'database.risudat'])
        expect(index.routingNames).toEqual(['x'.repeat(63), 'y'.repeat(64), 'z'.repeat(65), 'bom.png', 'caf\u00e9.png', 'database.risudat'])
        expect(index.entries.map((entry) => entry.headerLength)).toEqual([8 + 63, 8 + 64, 8 + 65, 8 + 10, 8 + 9, 8 + 16])
    })

    test('the shared vectors and every committed .bin golden agree with the walk', async () => {
        const dir = path.resolve(process.cwd(), 'src/ts/drive/tests/binGoldens')
        await expectListingEqualsWalk(new Uint8Array(fs.readFileSync(path.join(dir, 'native-copy', 'vectors.bin'))))
        const goldens = fs.readdirSync(dir).filter((name) => name.endsWith('.bin'))
        expect(goldens.length).toBeGreaterThan(10)
        for (const name of goldens) {
            await expectListingEqualsWalk(new Uint8Array(fs.readFileSync(path.join(dir, name))))
        }
    })

    test('firstIndexDifference names the first ordinal and field, and a different count at the first ordinal only one side holds', () => {
        const entry = (headerOffset: number, nameLength: number, dataLength: number) => ({ headerOffset, nameLength, dataLength, headerLength: 8 + nameLength })
        const base = { entries: [entry(0, 3, 5), entry(16, 3, 7)], names: new Map([[0, 'aaa'], [16, 'bbb']]) }
        expect(firstIndexDifference(base, { entries: [...base.entries], names: new Map(base.names) })).toBeNull()
        expect(firstIndexDifference(base, { ...base, entries: [entry(1, 3, 5), base.entries[1]] })).toEqual({ ordinal: 0, field: 'offset' })
        expect(firstIndexDifference(base, { ...base, entries: [base.entries[0], entry(16, 4, 7)] })).toEqual({ ordinal: 1, field: 'nameLength' })
        expect(firstIndexDifference(base, { ...base, entries: [base.entries[0], entry(16, 3, 8)] })).toEqual({ ordinal: 1, field: 'dataLength' })
        expect(firstIndexDifference(base, { ...base, entries: [base.entries[0], { ...entry(16, 3, 7), headerLength: 12 }] })).toEqual({ ordinal: 1, field: 'headerLength' })
        expect(firstIndexDifference(base, { ...base, names: new Map([[0, 'aaa'], [16, 'bbc']]) })).toEqual({ ordinal: 1, field: 'name' })
        expect(firstIndexDifference(base, { ...base, entries: [base.entries[0]] })).toEqual({ ordinal: 1, field: 'count' })
        expect(firstIndexDifference({ ...base, entries: [base.entries[0]] }, base)).toEqual({ ordinal: 1, field: 'count' })
    })
})

describe('the fake of the listing (T17)', () => {
    test('D: a file cut inside its last entry lists its complete entries and ends truncated; endAfter ends the same listing as end', async () => {
        const { bytes } = container(ROWS)
        fake.sources.set(URI, bytes.slice(0, bytes.length - 3))
        const opened = await nativeOpenSource({ kind: 'contentUri', uri: URI })
        const cutPage = await nativeList(opened.job, 0)
        expect(cutPage.entries).toHaveLength(2)
        expect(cutPage.status).toBe('truncated')
        await closeNativeJobQuietly(opened.job)

        fake.sources.set(URI, bytes)
        fake.ctl.endAfter = 2
        const second = await nativeOpenSource({ kind: 'contentUri', uri: URI })
        const earlyPage = await nativeList(second.job, 0)
        expect(earlyPage.entries).toHaveLength(2)
        expect(earlyPage.status).toBe('end')
        await closeNativeJobQuietly(second.job)

        fake.ctl.endAfter = null
        const third = await nativeOpenSource({ kind: 'contentUri', uri: URI })
        expect((await nativeList(third.job, 0)).status).toBe('end')
        await closeNativeJobQuietly(third.job)
    })
})

describe('planNativeImport', () => {
    async function readyJob() {
        const arrangedRun = arranged()
        const opened = await openNativeImport(arrangedRun.deps)
        if (opened.kind !== 'ready') {
            throw new Error('not ready')
        }
        return { ...arrangedRun, job: opened.job, names: opened.routingNames }
    }
    function planDeps(run: Awaited<ReturnType<typeof readyJob>>, extra: Partial<Parameters<typeof planNativeImport>[2]> = {}): Parameters<typeof planNativeImport>[2] {
        return { judge: null, noteWritten: () => { }, tooLarge: () => false, entries: run.entries, cancelRequested: () => false, note: (text) => { run.notes.push(text) }, ...extra }
    }

    test('at least one plan call is made, and every planned key is noted before the copy', async () => {
        const run = await readyJob()
        const written: string[] = []
        const planned = await planNativeImport(run.job, run.names, planDeps(run, { noteWritten: (key) => { written.push(key) } }))
        expect(planned.kind).toBe('ready')
        expect(commands().filter((c) => c === 'native_import_plan').length).toBeGreaterThanOrEqual(1)
        expect(commands()).not.toContain('native_import_copy')
        const sent = fake.calls.filter((c) => c.command === 'native_import_plan').flatMap((c) => (c.args.entries as { key: string }[]).map((item) => item.key))
        expect(sent.length).toBeGreaterThan(0)
        expect([...written].sort()).toEqual([...sent].sort())
    })

    test('a plan refused as too large falls back with its note and closes the job', async () => {
        const run = await readyJob()
        fake.ctl.refuse.set('native_import_plan', 'overBound')
        expect((await planNativeImport(run.job, run.names, planDeps(run))).kind).toBe('fallback')
        expect(run.notes).toContain('native route: over bound (plan)')
        expect(fake.slotState()).toBe('none')
    })

    test('a Cancel after the plan page closes the job; no copy starts', async () => {
        const run = await readyJob()
        expect((await planNativeImport(run.job, run.names, planDeps(run, { cancelRequested: () => true }))).kind).toBe('canceled')
        expect(fake.slotState()).toBe('none')
        expect(commands()).not.toContain('native_import_copy')
    })
})

describe('runNativeCopy (T16, TC1)', () => {
    async function plannedJob() {
        const run = arranged()
        const opened = await openNativeImport(run.deps)
        if (opened.kind !== 'ready') {
            throw new Error('not ready')
        }
        const planned = await planNativeImport(opened.job, opened.routingNames, {
            judge: null, noteWritten: () => { }, tooLarge: () => false, entries: run.entries, cancelRequested: () => false, note: () => { },
        })
        if (planned.kind !== 'ready') {
            throw new Error('not planned')
        }
        return { ...run, job: opened.job }
    }

    test('three copying polls, then done: the job is closed with the answer closed and the flag is cleared after it', async () => {
        const run = await plannedJob()
        fake.ctl.copyingPolls = 3
        const flagAtClose: boolean[] = []
        fake.ctl.before = (command) => {
            if (command === 'native_import_close') {
                flagAtClose.push(nativeImportJobActive())
            }
        }
        const end = await runNativeCopy(run.job, { workers: 1, entryCount: 3, onBytes: () => { }, note: (text) => { run.notes.push(text) } })
        expect(end.state).toBe('done')
        expect(commands().filter((c) => c === 'native_import_status').length).toBe(4)
        expect(commands().at(-1)).toBe('native_import_close')
        expect(flagAtClose).toEqual([true])
        expect(nativeImportJobActive()).toBe(false)
        expect(fake.slotState()).toBe('none')
        expect(run.notes).toContain('native route: copy started, 3 entries, workers 1')
    })

    test('TC1: a close that is refused throws and leaves the flag set', async () => {
        const run = await plannedJob()
        fake.ctl.refuse.set('native_import_close', 'badState')
        await expect(runNativeCopy(run.job, { workers: 1, entryCount: 3, onBytes: () => { }, note: () => { } })).rejects.toBeDefined()
        expect(nativeImportJobActive()).toBe(true)
    })

    test('a close answered busy after the end throws and leaves the flag set', async () => {
        const run = await plannedJob()
        fake.ctl.refuse.set('native_import_close', 'busy')
        await expect(runNativeCopy(run.job, { workers: 1, entryCount: 3, onBytes: () => { }, note: () => { } })).rejects.toMatchObject({ reason: 'busy' })
        expect(nativeImportJobActive()).toBe(true)
    })

    test('a job that is already gone counts as closed', async () => {
        fake.ctl.refuse.set('native_import_close', 'noJob')
        expect(await nativeClose('x')).toBe('closed')
    })

    test('the terminal states changed, sourceRead and failed are reported, and the job is closed', async () => {
        for (const terminal of ['changed', 'sourceRead', 'failed'] as const) {
            fake.reset()
            const run = await plannedJob()
            fake.ctl.terminal = terminal
            const end = await runNativeCopy(run.job, { workers: 1, entryCount: 3, onBytes: () => { }, note: () => { } })
            expect(end.state).toBe(terminal)
            expect(fake.slotState()).toBe('none')
        }
    })

    test('a copy that cannot start closes the job and rethrows', async () => {
        const run = await plannedJob()
        fake.ctl.refuse.set('native_import_copy', 'badState')
        await expect(runNativeCopy(run.job, { workers: 1, entryCount: 3, onBytes: () => { }, note: () => { } })).rejects.toBeDefined()
        expect(fake.slotState()).toBe('none')
    })

    test('a Cancel after the copy started has no hook: the invalid rows come back in pages and the copy still ends', async () => {
        const run = await plannedJob()
        fake.ctl.invalidKeys = new Set([...fake.calls.filter((c) => c.command === 'native_import_plan').flatMap((c) => (c.args.entries as { key: string }[]).map((i) => i.key))])
        fake.ctl.invalidPageSize = 1
        const end = await runNativeCopy(run.job, { workers: 1, entryCount: 3, onBytes: () => { }, note: () => { } })
        expect(end.invalid.map((row) => row.ordinal)).toEqual([...end.invalid.map((row) => row.ordinal)].sort((a, b) => a - b))
        expect(end.invalid.length).toBe(end.status.counts.invalid)
    })
})

// The stage timing of a Rust build made with the `measure` feature (#1154 N1): the page notes each closed window once, and
// the totals once at the end. Release builds never read the block.
const stageBlock = (us: number, maxUs: number) => ({ n: 1000, us, maxUs })
function windowRow(index: number, files: number) {
    return {
        w: index, files, wallMs: 9000,
        stages: {
            sourceRead: stageBlock(1000, 50), create: stageBlock(2_000_000, 9000), write: stageBlock(500_000, 100), sync: stageBlock(4_000_000, 30_000),
            rename: stageBlock(1_500_000, 8000), dirSync: stageBlock(0, 0), other: stageBlock(20_000, 70), wall: stageBlock(8_021_000, 31_000),
        },
    }
}

describe('the native stage notes (N1)', () => {
    test('a window becomes one note with the mean milliseconds per file and the slowest call of each stage', () => {
        const { notes, next } = nativeStageNotes({ windows: [windowRow(0, 1000)] }, 0)
        expect(next).toBe(1)
        expect(notes).toEqual([
            'native stage w0 files=1000 wallMs=9000 sourceRead=0.00ms(max 0.1) create=2.00ms(max 9.0) write=0.50ms(max 0.1) sync=4.00ms(max 30.0) rename=1.50ms(max 8.0) other=0.02ms(max 0.1)',
        ])
    })

    test('a row already noted is skipped and the cursor moves past the newest one', () => {
        const block = { windows: [windowRow(3, 4000), windowRow(4, 5000), windowRow(5, 6000)] }
        const first = nativeStageNotes(block, 4)
        expect(first.notes.map((note) => note.split(' ')[3])).toEqual(['files=5000', 'files=6000'])
        expect(first.next).toBe(6)
        expect(nativeStageNotes(block, first.next).notes).toEqual([])
    })

    test('a malformed block gives no note and does not throw', () => {
        expect(nativeStageNotes(null, 0)).toEqual({ notes: [], next: 0 })
        expect(nativeStageNotes({ windows: [{ w: 'x' }] }, 2)).toEqual({ notes: [], next: 2 })
        expect(nativeStageTotalNote({ totals: {} })).toBeNull()
    })

    test('the totals note names the files, the elapsed time and the directory flush', () => {
        const note = nativeStageTotalNote({ elapsedMs: 12345, totals: { ...windowRow(0, 1000).stages, dirSync: { n: 1, us: 2500, maxUs: 2500 } } })
        expect(note).toMatch(/^native stage totals files=1000 elapsedMs=12345 dirSyncMs=2\.5 sourceRead=/)
    })

    test('a measurement build notes the windows and the totals while it copies; a release build reads none of it', async () => {
        for (const measure of [true, false]) {
            fake.reset()
            measureBox.on = measure
            const run = arranged()
            const opened = await openNativeImport(run.deps)
            if (opened.kind !== 'ready') {
                throw new Error('not ready')
            }
            const planned = await planNativeImport(opened.job, opened.routingNames, {
                judge: null, noteWritten: () => { }, tooLarge: () => false, entries: run.entries, cancelRequested: () => false, note: () => { },
            })
            expect(planned.kind).toBe('ready')
            fake.ctl.copyingPolls = 2
            let polls = 0
            fake.ctl.measure = () => ({
                elapsedMs: 100, windows: Array.from({ length: ++polls }, (_, i) => windowRow(i, 1000 * (i + 1))),
                totals: windowRow(0, 1000).stages,
            })
            const notes: string[] = []
            const end = await runNativeCopy(opened.job, { workers: 1, entryCount: 3, onBytes: () => { }, note: (text) => { notes.push(text) } })
            const staged = notes.filter((note) => note.startsWith('native stage w'))
            if (measure) {
                // Three polls: windows 0, 0-1 and 0-2 are on offer; each is noted exactly once.
                expect(staged.map((note) => note.split(' ')[3])).toEqual(['files=1000', 'files=2000', 'files=3000'])
                expect(notes.filter((note) => note.startsWith('native stage totals')).length).toBe(1)
                expect(end.status.measure).toBeDefined()
            } else {
                expect(notes.some((note) => note.startsWith('native stage'))).toBe(false)
                expect(end.status.measure).toBeUndefined()
            }
        }
    })
})

describe('closeNativeJobQuietly', () => {
    test('clears the flag only after a closed answer and never throws', async () => {
        setNativeImportJob(true)
        fake.ctl.refuse.set('native_import_close', 'busy')
        expect(await closeNativeJobQuietly('x')).toBe(false)
        expect(nativeImportJobActive()).toBe(true)
        fake.ctl.refuse.set('native_import_close', 'badState')
        expect(await closeNativeJobQuietly('x')).toBe(false)
        expect(nativeImportJobActive()).toBe(true)
        fake.ctl.refuse.clear()
        expect(await closeNativeJobQuietly('x')).toBe(true)
        expect(nativeImportJobActive()).toBe(false)
    })
})

describe('the reattach follow (T19)', () => {
    test('a copy still running is followed to its end; the flag stays set meanwhile and the notice is shown at the end', async () => {
        fake.seedSlot({ state: 'copying', copyingPolls: 3, bytesDone: 10 })
        const flags: boolean[] = []
        const busy = beginBusy('backupLoad')
        setNativeImportJob(true)
        await followNativeImport(busy, { sleep: async () => { flags.push(nativeImportJobActive()) } })
        expect(flags.length).toBeGreaterThanOrEqual(3)
        expect(flags.every((flag) => flag)).toBe(true)
        expect(nativeImportJobActive()).toBe(false)
        expect(isBusy()).toBe(false)
        expect(cardBox.left).toBe(1)
        expect(alerts.normal).toEqual([language.nativeImportReattachDone])
        expect(fake.slotState()).toBe('none')
    })

    test('F7: noJob and a none slot mean the job is gone; any other status rejection keeps polling and keeps busy', async () => {
        fake.seedSlot({ state: 'copying', copyingPolls: 1 })
        let polls = 0
        fake.ctl.before = (command) => {
            if (command === 'native_import_status') {
                polls += 1
                if (polls <= 2) {
                    throw 'unreadable scratch failure'
                }
            }
        }
        const busy = beginBusy('backupLoad')
        setNativeImportJob(true)
        const busyDuring: boolean[] = []
        await followNativeImport(busy, { sleep: async () => { busyDuring.push(isBusy()) } })
        expect(busyDuring.slice(0, 2)).toEqual([true, true])
        expect(polls).toBeGreaterThan(2)

        fake.reset()
        setNativeImportJob(true)
        const second = beginBusy('backupLoad')
        fake.ctl.refuse.set('native_import_status', 'noJob')
        await followNativeImport(second, { sleep: async () => { } })
        expect(nativeImportJobActive()).toBe(false)
        expect(isBusy()).toBe(false)
        expect(alerts.normal.at(-1)).toBe(language.nativeImportReattachDone)
    })

    test('a close that is never accepted ends the follow after its bound with the flag still set', async () => {
        fake.seedSlot({ state: 'done' })
        fake.ctl.refuse.set('native_import_close', 'busy')
        const busy = beginBusy('backupLoad')
        setNativeImportJob(true)
        await followNativeImport(busy, { sleep: async () => { } })
        expect(nativeImportJobActive()).toBe(true)
        expect(isBusy()).toBe(false)
        expect(alerts.normal).toEqual([])
        // A follower that gave up shows nothing and ends its adoption as kept, so the marker stays for the next start.
        expect(markerBox.adopts).toBe(1)
        expect(markerBox.ends).toEqual([{ outcome: 'kept', texts: 0 }])
    })

    test('the adoption is registered before the first status read and ends as shown only after exactly one text', async () => {
        fake.seedSlot({ state: 'copying', copyingPolls: 1, bytesDone: 10 })
        const adoptsAtFirstRead: number[] = []
        fake.ctl.before = (command) => {
            if (command === 'native_import_status') {
                adoptsAtFirstRead.push(markerBox.adopts)
            }
        }
        const busy = beginBusy('backupLoad')
        setNativeImportJob(true)
        await followNativeImport(busy, { sleep: async () => { } })
        expect(adoptsAtFirstRead[0]).toBe(1)
        expect(markerBox.ends).toEqual([{ outcome: 'shown', texts: 1 }])
    })
})

describe('nativeImportAtBoot (T19)', () => {
    test('an empty slot does nothing', async () => {
        await nativeImportAtBoot({ sleep: async () => { } })
        expect(nativeImportJobActive()).toBe(false)
        expect(isBusy()).toBe(false)
    })

    test('a job left before its copy is closed at once, with no card, no flag and no busy entry', async () => {
        for (const state of ['opened', 'listed', 'planned'] as const) {
            fake.reset()
            fake.seedSlot({ state })
            await nativeImportAtBoot({ sleep: async () => { } })
            expect(fake.slotState()).toBe('none')
            expect(nativeImportJobActive()).toBe(false)
            expect(isBusy()).toBe(false)
            expect(cardBox.left).toBe(0)
        }
    })

    test('a running copy sets the flag and the busy entry before the function returns', async () => {
        fake.seedSlot({ state: 'copying', copyingPolls: 5 })
        let release: () => void = () => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        await nativeImportAtBoot({ sleep: () => gate })
        expect(nativeImportJobActive()).toBe(true)
        expect(isBusy()).toBe(true)
        release()
    })

    test('T10 beforeFollow is awaited once before the flag, the busy entry and the card on a running copy', async () => {
        fake.seedSlot({ state: 'copying', copyingPolls: 5 })
        let releaseHook: () => void = () => { }
        const hookGate = new Promise<void>((resolve) => { releaseHook = resolve })
        const hook = vi.fn(() => hookGate)
        let release: () => void = () => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        const boot = nativeImportAtBoot({ sleep: () => gate, beforeFollow: hook })
        await vi.waitFor(() => { expect(hook).toHaveBeenCalledTimes(1) })
        expect(nativeImportJobActive()).toBe(false)
        expect(isBusy()).toBe(false)
        expect(markerBox.adopts).toBe(0)
        releaseHook()
        await expect(boot).resolves.toBe('following')
        expect(nativeImportJobActive()).toBe(true)
        expect(isBusy()).toBe(true)
        expect(hook).toHaveBeenCalledTimes(1)
        release()
    })

    test('T10 beforeFollow is not called for an empty slot, a never-started job or a failed status read', async () => {
        const hook = vi.fn(async () => { })
        await nativeImportAtBoot({ sleep: async () => { }, beforeFollow: hook })
        fake.seedSlot({ state: 'opened' })
        await nativeImportAtBoot({ sleep: async () => { }, beforeFollow: hook })
        fake.reset()
        fake.ctl.before = (command) => {
            if (command === 'native_import_status') {
                throw 'unreadable scratch failure'
            }
        }
        await nativeImportAtBoot({ sleep: async () => { }, beforeFollow: hook })
        expect(hook).not.toHaveBeenCalled()
    })

    test('T10 a beforeFollow that rejects is logged and the copy is still adopted', async () => {
        fake.seedSlot({ state: 'copying', copyingPolls: 5 })
        let release: () => void = () => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        await expect(nativeImportAtBoot({ sleep: () => gate, beforeFollow: async () => { throw new Error('locale chunk failed') } })).resolves.toBe('following')
        expect(nativeImportJobActive()).toBe(true)
        expect(isBusy()).toBe(true)
        release()
    })
})

describe('pure helpers (TK1)', () => {
    test('sampleOffsets spreads eight windows with the first at 0 and the last at the final 4096 bytes', () => {
        const offsets = sampleOffsets(1_000_000)
        expect(offsets).toHaveLength(8)
        expect(offsets[0]).toBe(0)
        expect(offsets[7]).toBe(1_000_000 - 4096)
        expect(sampleOffsets(10)).toEqual(Array(8).fill(0))
    })

    test('routingName drops a leading byte-order mark as the container decoder does', () => {
        expect(routingName(new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x62]))).toBe('ab')
    })
})

// The layout, sync and temp knobs of a measurement copy (#1154): read only when MEASURE is on, an unrecognised value refuses
// the import before any copy, and the effective knobs are echoed once at the plan.
describe('the measurement copy knobs', () => {
    const LAYOUT = 'risu-measure-native-layout'
    const SYNC = 'risu-measure-native-sync'
    const TEMP = 'risu-measure-native-temp'
    const NONE = { layout: null, sync: null, temp: null }
    const hexName = (head: string) => `${head}${'0'.repeat(62)}.png`
    const HEX_ROWS: (readonly [string, string])[] = [[hexName('00'), 'a'], [hexName('20'), 'bb'], [hexName('3a'), 'ccc'], [hexName('ff'), 'dddd']]

    async function readyJobOf(rows: readonly (readonly [string, string])[] = HEX_ROWS) {
        const run = arranged(rows)
        const opened = await openNativeImport(run.deps)
        if (opened.kind !== 'ready') {
            throw new Error('not ready')
        }
        return { ...run, job: opened.job, names: opened.routingNames }
    }
    function planDepsOf(run: Awaited<ReturnType<typeof readyJobOf>>, written: string[] = []): Parameters<typeof planNativeImport>[2] {
        return { judge: null, noteWritten: (key) => { written.push(key) }, tooLarge: () => false, entries: run.entries, cancelRequested: () => false, note: (text) => { run.notes.push(text) } }
    }
    const planKeys = () => fake.calls.filter((c) => c.command === 'native_import_plan').flatMap((c) => (c.args.entries as { key: string }[]).map((item) => item.key))
    const copyCalls = () => fake.calls.filter((c) => c.command === 'native_import_copy')
    const knobNotes = (notes: readonly string[]) => notes.filter((note) => note.startsWith('native measure knobs'))

    test('T-P1: an absent or empty value is the default, the recognised words set one knob each, any other value names its field', () => {
        expect(nativeMeasureKnobsOf(false, { layout: 'x', sync: 'on', temp: 'y' })).toEqual({ kind: 'ok', knobs: { layout: null, syncOff: false, tempSub: false } })
        expect(nativeMeasureKnobsOf(true, NONE)).toEqual({ kind: 'ok', knobs: { layout: null, syncOff: false, tempSub: false } })
        expect(nativeMeasureKnobsOf(true, { layout: '', sync: '', temp: '' })).toEqual({ kind: 'ok', knobs: { layout: null, syncOff: false, tempSub: false } })
        expect(nativeMeasureKnobsOf(true, { ...NONE, layout: 'zz' })).toEqual({ kind: 'ok', knobs: { layout: 'zz', syncOff: false, tempSub: false } })
        expect(nativeMeasureKnobsOf(true, { ...NONE, layout: 'shard32' })).toEqual({ kind: 'ok', knobs: { layout: 'shard32', syncOff: false, tempSub: false } })
        expect(nativeMeasureKnobsOf(true, { ...NONE, sync: 'off' })).toEqual({ kind: 'ok', knobs: { layout: null, syncOff: true, tempSub: false } })
        expect(nativeMeasureKnobsOf(true, { ...NONE, temp: 'subdir' })).toEqual({ kind: 'ok', knobs: { layout: null, syncOff: false, tempSub: true } })
        expect(nativeMeasureKnobsOf(true, { ...NONE, layout: 'ZZ' })).toEqual({ kind: 'invalid', fields: ['layout'] })
        expect(nativeMeasureKnobsOf(true, { layout: 'x', sync: 'on', temp: ' subdir' })).toEqual({ kind: 'invalid', fields: ['layout', 'sync', 'temp'] })
        const off = nativeMeasureKnobsOf(true, NONE)
        const set = nativeMeasureKnobsOf(true, { layout: 'zz', sync: 'off', temp: 'subdir' })
        if (off.kind !== 'ok' || set.kind !== 'ok') {
            throw new Error('not ok')
        }
        expect(nativeMeasureKnobsNote(off.knobs)).toBe('native measure knobs layout=none sync=none temp=none')
        expect(nativeMeasureKnobsNote(set.knobs)).toBe('native measure knobs layout=zz sync=off temp=subdir')
        expect(nativeCopyKnobsArg(off.knobs)).toBeNull()
        expect(nativeCopyKnobsArg(set.knobs)).toEqual({ noFileSync: true, tempSubdir: true })
    })

    test('T-P2: zz nests every key, shard32 uses the first hex byte modulo 32 as two lowercase digits, a non-hex name stays flat', () => {
        expect(measureLayoutKey(`assets/${hexName('ab')}`, 'zz')).toBe(`assets/zz/${hexName('ab')}`)
        expect(measureLayoutKey(`assets/${hexName('ff')}`, 'shard32')).toBe(`assets/1f/${hexName('ff')}`)
        expect(measureLayoutKey(`assets/${hexName('3a')}`, 'shard32')).toBe(`assets/1a/${hexName('3a')}`)
        expect(measureLayoutKey(`assets/${hexName('20')}`, 'shard32')).toBe(`assets/00/${hexName('20')}`)
        expect(measureLayoutKey(`assets/${hexName('00')}`, 'shard32')).toBe(`assets/00/${hexName('00')}`)
        expect(measureLayoutKey(`assets/${hexName('0A')}`, 'shard32')).toBe(`assets/0a/${hexName('0A')}`)
        expect(measureLayoutKey('assets/one.png', 'shard32')).toBe('assets/one.png')
    })

    test.each([['zz', ['assets/zz/']], ['shard32', ['assets/00/', 'assets/00/', 'assets/1a/', 'assets/1f/']]] as const)('T-P3m: a measurement build with layout %s plans nested keys in plan order and notes flat and nested keys', async (layout, dirs) => {
        localStorage.setItem(LAYOUT, layout)
        const run = await readyJobOf()
        const written: string[] = []
        expect((await planNativeImport(run.job, run.names, planDepsOf(run, written))).kind).toBe('ready')
        const flat = HEX_ROWS.map(([name]) => `assets/${name}`)
        const expected = flat.map((key, i) => `${dirs[layout === 'zz' ? 0 : i]}${key.slice('assets/'.length)}`)
        expect(planKeys()).toEqual(expected)
        expect(written).toEqual(expect.arrayContaining([...flat, ...expected]))
    })

    test('T-P3r: a release build plans the flat keys whatever the layout key says, and notes nothing', async () => {
        measureBox.on = false
        localStorage.setItem(LAYOUT, 'zz')
        const run = await readyJobOf()
        expect((await planNativeImport(run.job, run.names, planDepsOf(run))).kind).toBe('ready')
        expect(planKeys()).toEqual(HEX_ROWS.map(([name]) => `assets/${name}`))
        expect(run.notes.some((note) => note.startsWith('native measure'))).toBe(false)
    })

    test('T-P4m: sync off and temp subdir ride on the copy call; with neither the call is exactly job and workers', async () => {
        localStorage.setItem(SYNC, 'off')
        localStorage.setItem(TEMP, 'subdir')
        const first = await readyJobOf()
        await planNativeImport(first.job, first.names, planDepsOf(first))
        await runNativeCopy(first.job, { workers: 1, entryCount: 4, onBytes: () => { }, note: () => { } })
        expect(copyCalls().map((c) => c.args)).toEqual([{ job: first.job, workers: 1, knobs: { noFileSync: true, tempSubdir: true } }])

        fake.reset()
        for (const key of KNOB_KEYS) {
            localStorage.removeItem(key)
        }
        const second = await readyJobOf()
        await planNativeImport(second.job, second.names, planDepsOf(second))
        await runNativeCopy(second.job, { workers: 1, entryCount: 4, onBytes: () => { }, note: () => { } })
        expect(copyCalls().map((c) => c.args)).toEqual([{ job: second.job, workers: 1 }])
    })

    test('T-P4r: a release build sends job and workers only, whatever the knob keys say, and notes nothing', async () => {
        measureBox.on = false
        localStorage.setItem(LAYOUT, 'shard32')
        localStorage.setItem(SYNC, 'off')
        localStorage.setItem(TEMP, 'subdir')
        const run = await readyJobOf()
        await planNativeImport(run.job, run.names, planDepsOf(run))
        await runNativeCopy(run.job, { workers: 1, entryCount: 4, onBytes: () => { }, note: (text) => { run.notes.push(text) } })
        expect(copyCalls().map((c) => c.args)).toEqual([{ job: run.job, workers: 1 }])
        expect(run.notes.some((note) => note.startsWith('native measure'))).toBe(false)
    })

    test('T-P5: the planner the JS route shares never maps a key, with a layout set and MEASURE on', () => {
        localStorage.setItem(LAYOUT, 'zz')
        const planner = createNativeImportPlanner({ judge: null, noteWritten: () => { }, withGroups: true })
        expect(planner.planAsset(hexName('ab'), 1).key).toBe(`assets/${hexName('ab')}`)
    })

    test.each([[LAYOUT, 'bogus'], [SYNC, 'on'], [TEMP, 'x']])('T-P6m: an unrecognised %s refuses at open, before any native command, naming the key and never the value', async (key, value) => {
        localStorage.setItem(key, value)
        const { deps, notes } = arranged()
        await expect(openNativeImport(deps)).rejects.toMatchObject({ reason: 'measureKnob' })
        expect(commands()).toEqual([])
        expect(notes).toEqual([`native measure knob invalid ${key}`])
        expect(nativeImportJobActive()).toBe(false)
    })

    test('T-P6p: a value that turns invalid after the open refuses the plan (not a fallback), closes the job and sends no plan', async () => {
        const run = await readyJobOf()
        localStorage.setItem(LAYOUT, 'bogus')
        await expect(planNativeImport(run.job, run.names, planDepsOf(run))).rejects.toMatchObject({ reason: 'measureKnob' })
        expect(commands()).not.toContain('native_import_plan')
        expect(fake.slotState()).toBe('none')
        expect(run.notes).toContain(`native measure knob invalid ${LAYOUT}`)
    })

    test('T-P6c: a value that turns invalid after the plan refuses the copy, closes the job and starts no copy', async () => {
        const run = await readyJobOf()
        await planNativeImport(run.job, run.names, planDepsOf(run))
        localStorage.setItem(SYNC, 'on')
        const notes: string[] = []
        await expect(runNativeCopy(run.job, { workers: 1, entryCount: 4, onBytes: () => { }, note: (text) => { notes.push(text) } })).rejects.toMatchObject({ reason: 'measureKnob' })
        expect(copyCalls()).toEqual([])
        expect(fake.slotState()).toBe('none')
        expect(notes).toEqual([`native measure knob invalid ${SYNC}`])
    })

    test('T-P6r: a release build reads none of the three knob keys and never refuses for them', async () => {
        measureBox.on = false
        for (const key of KNOB_KEYS) {
            localStorage.setItem(key, 'bogus')
        }
        // Spy on the object the code calls: happy-dom stops routing a localStorage read through
        // Storage.prototype after the first access, so a prototype spy is blind in a full-file run.
        const reads = vi.spyOn(localStorage, 'getItem')
        localStorage.getItem('risu-test-spy-sentinel')
        expect(reads.mock.calls.map((call) => call[0])).toContain('risu-test-spy-sentinel')
        const run = await readyJobOf()
        expect((await planNativeImport(run.job, run.names, planDepsOf(run))).kind).toBe('ready')
        const end = await runNativeCopy(run.job, { workers: 1, entryCount: 4, onBytes: () => { }, note: () => { } })
        expect(end.state).toBe('done')
        expect(reads.mock.calls.map((call) => call[0]).filter((key) => (KNOB_KEYS as readonly string[]).includes(key))).toEqual([])
        expect(run.notes.some((note) => note.startsWith('native measure'))).toBe(false)
        reads.mockRestore()
    })

    test('T-P7: a measurement build echoes the effective knobs once at the plan, defaults included', async () => {
        const plain = await readyJobOf()
        await planNativeImport(plain.job, plain.names, planDepsOf(plain))
        expect(knobNotes(plain.notes)).toEqual(['native measure knobs layout=none sync=none temp=none'])
        await closeNativeJobQuietly(plain.job)

        fake.reset()
        localStorage.setItem(LAYOUT, 'zz')
        localStorage.setItem(SYNC, 'off')
        localStorage.setItem(TEMP, 'subdir')
        const set = await readyJobOf()
        await planNativeImport(set.job, set.names, planDepsOf(set))
        expect(knobNotes(set.notes)).toEqual(['native measure knobs layout=zz sync=off temp=subdir'])
    })
})
