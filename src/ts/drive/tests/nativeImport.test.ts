/**
 * The page-side driver of the native `.bin` copy (`src/ts/drive/nativeImport.ts`) over the TypeScript fake of the eight
 * commands: every refusal before the copy closes the job and falls back (or ends as canceled), a Cancel leaves no copy
 * behind, the copy ends only after a close that answered `closed`, and the reattach follow keeps the job flag until the job
 * is gone. A mocked command is not evidence about the native backend; `native_import` in `src-tauri` covers that side.
 */
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import type { BackupIndexEntry } from '../backupContainer'

const harness = vi.hoisted(() => import('./nativeImportFake').then((module) => module.createNativeImportFake(new Map<string, Uint8Array>())))
let fake: Awaited<typeof harness>

vi.mock('@tauri-apps/api/core', async () => {
    const made = await harness
    return { invoke: async (command: string, args?: unknown) => made.invoke(command, (args ?? {}) as Record<string, unknown>) }
})

const alerts = vi.hoisted(() => ({ normal: [] as string[] }))
vi.mock('../../alert', () => ({ alertNormal: (text: string) => { alerts.normal.push(text) } }))

const cardBox = vi.hoisted(() => ({ left: 0, bytes: [] as number[] }))
vi.mock('../restoreProgress', () => ({
    nativeReattachCardDef: () => ({}),
    cardRestoreProgress: () => ({
        bytes: (_step: string, done: number) => { cardBox.bytes.push(done) },
        leave: () => { cardBox.left += 1 },
    }),
}))

import { language } from 'src/lang'
import { beginBusy, resetBusyActionsForTest, isBusy } from '../../process/memory/busyActions'
import {
    closeNativeJobQuietly, followNativeImport, nativeClose, nativeImportAtBoot, nativeImportJobActive, nativeImportWorkers,
    nativeIdentityKnob, openNativeImport, overrideNativePollSleepForTests, parseNativeWorkersKnob, planNativeImport, routingName,
    runNativeCopy, sampleOffsets, setNativeImportJob,
} from '../nativeImport'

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

function arranged(): { file: File, entries: BackupIndexEntry[], notes: string[], deps: Parameters<typeof openNativeImport>[0] } {
    const { bytes, entries } = container(ROWS)
    fake.sources.set(URI, bytes)
    const notes: string[] = []
    const file = new File([bytes as unknown as Uint8Array<ArrayBuffer>], 'backup.bin')
    return { file, entries, notes, deps: { source: { kind: 'contentUri', uri: URI }, file, entries, cancelRequested: () => false, note: (text) => { notes.push(text) } } }
}

function commands(): string[] {
    return fake.calls.map((call) => call.command)
}

beforeAll(async () => {
    fake = await harness
})

beforeEach(() => {
    fake.reset()
    alerts.normal.length = 0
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
})

describe('openNativeImport (T14, T15)', () => {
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

    test('a matching file is ready, names come in file order, and the job stays open', async () => {
        const { deps } = arranged()
        const opened = await openNativeImport(deps)
        expect(opened.kind).toBe('ready')
        expect(opened.kind === 'ready' && opened.names).toEqual(['one.png', 'two.png', 'three.png'])
        expect(nativeImportJobActive()).toBe(true)
        expect(fake.slotState()).toBe('listed')
    })

    const refusals: { name: string, arrange: () => void, note: string }[] = [
        { name: 'a reported size that differs', arrange: () => { fake.ctl.sizeOverride = 5 }, note: 'native route: size mismatch' },
        { name: 'a window that differs', arrange: () => { fake.ctl.windowTamper = (_i, bytes) => bytes.map((b) => b ^ 1) }, note: 'native route: sample mismatch' },
        { name: 'a listed offset that differs', arrange: () => { fake.ctl.listTamper = (e) => ({ ...e, offset: e.offset + 1 }) }, note: 'native route: listing differs at ordinal 0 (offset)' },
        { name: 'a listed name length that differs', arrange: () => { fake.ctl.listTamper = (e) => ({ ...e, nameLength: e.nameLength + 1 }) }, note: 'native route: listing differs at ordinal 0 (nameLength)' },
        { name: 'a listed data length that differs', arrange: () => { fake.ctl.listTamper = (e) => ({ ...e, dataLength: e.dataLength + 1 }) }, note: 'native route: listing differs at ordinal 0 (dataLength)' },
        { name: 'a truncated listing', arrange: () => { fake.ctl.truncateAfter = 1 }, note: 'native route: listing truncated' },
        { name: 'a list refused as too large', arrange: () => { fake.ctl.refuse.set('native_import_list', 'overBound') }, note: 'native route: over bound (list)' },
        { name: 'a sample refused', arrange: () => { fake.ctl.refuse.set('native_import_sample', 'badState') }, note: 'native route: check refused (badState)' },
    ]
    for (const refusal of refusals) {
        test(`${refusal.name} falls back, names it, closes the job and never copies`, async () => {
            const { deps, notes } = arranged()
            refusal.arrange()
            const opened = await openNativeImport(deps)
            expect(opened.kind).toBe('fallback')
            expect(notes).toContain(refusal.note)
            expect(fake.slotState()).toBe('none')
            expect(nativeImportJobActive()).toBe(false)
            expect(commands()).not.toContain('native_import_copy')
        })
    }

    test('a name that decodes to the encryption marker is a difference', async () => {
        const { deps, notes } = arranged()
        const { BACKUP_ENCRYPTION_MARKER_NAME } = await import('../backupContainer')
        const marker = container([[BACKUP_ENCRYPTION_MARKER_NAME, 'x']])
        fake.sources.set(URI, marker.bytes)
        const opened = await openNativeImport({ ...deps, file: new File([marker.bytes as unknown as Uint8Array<ArrayBuffer>], 'm.bin'), entries: marker.entries })
        expect(opened.kind).toBe('fallback')
        expect(notes).toContain('native route: marker name listed')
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

    test('a Cancel at the sample, at a list page and after the open closes the job and copies nothing', async () => {
        for (const stopAt of [1, 2, 3]) {
            fake.reset()
            const { deps } = arranged()
            let asked = 0
            const opened = await openNativeImport({ ...deps, cancelRequested: () => (asked += 1) >= stopAt })
            expect(opened.kind).toBe('canceled')
            expect(fake.slotState()).toBe('none')
            expect(nativeImportJobActive()).toBe(false)
            expect(commands()).not.toContain('native_import_copy')
        }
    })
})

describe('planNativeImport', () => {
    async function readyJob() {
        const arrangedRun = arranged()
        const opened = await openNativeImport(arrangedRun.deps)
        if (opened.kind !== 'ready') {
            throw new Error('not ready')
        }
        return { ...arrangedRun, job: opened.job, names: opened.names }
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
        const planned = await planNativeImport(opened.job, opened.names, {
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
        expect(run.notes[0]).toBe('native route: copy started, 3 entries, workers 1')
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
