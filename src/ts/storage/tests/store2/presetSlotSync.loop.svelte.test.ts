// @vitest-environment jsdom
// The slot sync of the active preset (#150) in the real save loop. One working-field edit must make exactly one marked
// pass, and that pass must write the slot unit the edit changed.
//
// Branch of the write hook (the page's real shape): the page db is the state-proxied, hooked db that `bootB` returns
// (the real write hook through `proxiedDb`, its marks reaching `markDbWrite`), and `DBState.db` is pointed at that same
// db, as ffViewState.hook.svelte.test.ts does. The change effects and the slot watcher run in one effect root over it,
// the scheduler is the real `createSaveScheduler` wired like the page (onMark, onDue), and the port's `beforeSnapshot`
// is the page's `syncActivePresetSlot`. The store is a memory backend; it says nothing about a native backend.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync } from 'svelte'

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        loadedStore: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/process/index.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
})
vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertNormal: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/characters'), () => ({
    characterFormatUpdate: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))
vi.mock(import('src/ts/storage/store/appStore'), () => ({
    getAppStore: vi.fn(async () => ({
        read: async () => ({ bytes: null, version: null }),
        has: async () => false,
    })),
}) as unknown as typeof import('src/ts/storage/store/appStore'))

import { presetFromWorkingSettings, type Database, type WorkingPresetSource } from 'src/ts/storage/database.svelte'
import { installCharacterSaveMarks, markDbWrite, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import { registerDbChangeEffects } from 'src/ts/storage/dbChangeEffects.svelte'
import { resetPresetSlotSyncForTests, syncActivePresetSlot, watchActivePreset } from 'src/ts/storage/presetSlotSync.svelte'
import { createSaveScheduler } from 'src/ts/storage/saveScheduler'
import { DBState } from 'src/ts/stores.svelte'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import type { Store2SaveContext } from 'src/ts/storage/store2/saveActive'
import { runStore2SaveLoop, PARK_CHECK_MAX_MS, type Store2LoopPort } from 'src/ts/storage/store2/saveLoop'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { until } from './lineFixtures'
import { bootB, ffSetup, ffTeardown, ffWorldOver, sleepMs } from './ffFixtures'

type Plain = Record<string, unknown>

const DEBOUNCE_MS = 120

let cleanups: Array<() => void> = []

beforeEach(() => { ffSetup() })
afterEach(() => {
    cleanups.forEach(cleanup => cleanup())
    cleanups = []
    resetCharacterSaveMarksForTest()
    resetPresetSlotSyncForTests()
    ffTeardown()
})

interface Page {
    db: Database
    /** Marked passes begun (`beginIteration`). */
    passes: () => number
    /** The order of the hook and the snapshot, one entry each. */
    events: string[]
    crashed: unknown[]
    /** Waits until the page has been quiet for three debounce periods, with at least one commit saved. */
    quiet(): Promise<void>
}

const slotsOf = (db: Database): Plain[] => db.botPresets as unknown as Plain[]

/** Two presets with ids, seeded through the peer page's real commit path, then the page booted over that store. */
async function bootPage(): Promise<{ page: Page, memory: ReturnType<typeof createMemoryBackend> }> {
    const memory = createMemoryBackend()
    const world = await ffWorldOver(memory, { mintLine: true })
    await world.page.commitEdit((seed) => {
        const working = seed as unknown as Plain
        working.temperature = 70
        const source = seed as unknown as WorkingPresetSource
        const first = { ...presetFromWorkingSettings(source, 'A', ''), id: 'id-a' }
        const second = { ...presetFromWorkingSettings(source, 'B', ''), id: 'id-b' }
        working.botPresets = [first, second]
        working.botPresetsId = 0
    })
    const b = await bootB(memory, { sink: (mark) => { markDbWrite(mark) } })
    const context: Store2SaveContext = b.context
    context.idleNet = null

    const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    const state = { due: false, dirty: false, content: false, marks: 0, saved: 0, passes: 0 }
    const events: string[] = []
    const crashed: unknown[] = []
    let stopped = false
    let tail: Promise<void> = Promise.resolve()
    const scheduler = createSaveScheduler({
        debounceMs: DEBOUNCE_MS,
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        hooks: {
            onMark(markDirty) {
                state.marks += 1
                if (markDirty) {
                    state.dirty = true
                }
            },
            onDue() { state.due = true },
            onRequestNow() { state.marks += 1; state.dirty = true; state.due = true },
        },
    })
    const idle = () => new Promise<void>((resolve) => {
        if (!stopped) {
            setTimeout(resolve, 2)
        }
    })
    const port: Store2LoopPort = {
        tracker,
        reloadFlag: { state: false },
        getDatabase: () => b.db,
        mergeBack(live, snapshot) {
            for (const chaId of snapshot.character) {
                if (!live.character.includes(chaId)) {
                    live.character.push(chaId)
                }
            }
        },
        liveCheck: () => { },
        sweep: () => { },
        isDue: () => state.due,
        isDirty: () => state.dirty,
        contentState: () => ({ unsaved: state.content, marks: state.marks }),
        hasDrafts: () => false,
        beginIteration() {
            state.due = false
            state.passes += 1
        },
        endIteration() { },
        beforeSnapshot: () => {
            events.push('before')
            return syncActivePresetSlot()
        },
        snapshotTaken() {
            events.push('taken')
            state.dirty = false
            state.content = false
        },
        requestPass(content = true) {
            state.dirty = true
            state.due = true
            state.marks += 1
            if (content) {
                state.content = true
            }
        },
        markUnsaved() {
            state.dirty = true
            state.content = true
        },
        unsavable() { },
        saved() { state.saved += 1 },
        broadcast() { },
        peerHeard: () => false,
        setStopped() { },
        notifyTooLarge() { },
        reportFailure: () => 1,
        reportUncountedFailure: () => 1,
        async withWriteLock(run) {
            const before = tail
            let release: () => void = () => { }
            tail = new Promise<void>((resolve) => { release = resolve })
            await before
            try {
                return await run()
            } finally {
                release()
            }
        },
        wait: idle,
        sleep: (ms) => ms === PARK_CHECK_MAX_MS ? new Promise<void>(() => { }) : idle(),
        sleepForever: () => new Promise<never>(() => { }),
        now: () => Date.now(),
    }
    runStore2SaveLoop(context, port).catch((error: unknown) => { crashed.push(error) })
    cleanups.push(() => { stopped = true })

    installCharacterSaveMarks({ tracker, schedule: () => scheduler.schedule() })
    DBState.db = b.db
    cleanups.push($effect.root(() => {
        registerDbChangeEffects({
            tracker,
            markChanged: (markDirty) => scheduler.schedule(markDirty),
            markContentChanged: (markDirty) => scheduler.schedule(markDirty),
        })
        watchActivePreset()
    }))
    flushSync()
    tracker.character.length = 0
    tracker.botPreset = false
    state.dirty = false
    state.content = false
    state.due = false
    state.passes = 0
    events.length = 0

    return {
        memory,
        page: {
            db: b.db,
            passes: () => state.passes,
            events,
            crashed,
            async quiet() {
                await until(() => state.saved >= 1, 'the commit of the edit', 8000)
                await sleepMs(DEBOUNCE_MS * 3)
            },
        },
    }
}

/** What a page booted again over the same store holds. */
async function reboot(memory: ReturnType<typeof createMemoryBackend>): Promise<Database> {
    const again = await bootB(memory)
    return again.db
}

describe('the slot sync in the real loop', () => {
    test('L1 reproducer: one working-field edit makes one marked pass and stores the slot value it made', async () => {
        const { page, memory } = await bootPage()
        ;(page.db as unknown as Plain).temperature = 80
        flushSync()
        await page.quiet()
        console.log(`L1: marked passes=${page.passes()} events=${page.events.join(',')}`)
        expect(page.crashed).toEqual([])
        expect(page.passes()).toBe(1)
        const stored = await reboot(memory)
        expect(slotsOf(stored)[0].temperature).toBe(80)
    })

    test('L2 guard: the hook runs before the snapshot of each marked pass (passes before and after a fix)', async () => {
        const { page } = await bootPage()
        ;(page.db as unknown as Plain).temperature = 80
        flushSync()
        await page.quiet()
        expect(page.events.slice(0, 2)).toEqual(['before', 'taken'])
        expect(page.events.filter((event) => event === 'before').length).toBe(page.passes())
    })

    test('L3 guard: a rename of another slot is stored by one pass (passes before and after a fix)', async () => {
        const { page, memory } = await bootPage()
        slotsOf(page.db)[1].name = 'renamed'
        flushSync()
        await page.quiet()
        expect(page.crashed).toEqual([])
        expect(page.passes()).toBe(1)
        const stored = await reboot(memory)
        expect(slotsOf(stored)[1].name).toBe('renamed')
    })
})
