import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../database.svelte'
import { registerDbChangeEffects } from '../dbChangeEffects.svelte'
import type { toSaveType } from '../risuSave'

// A throw inside a settings-level effect (the preset, loadouts, plugins, pluginCustomStorage and generic top-level effects,
// the identity effect, the modules slot effect and the module reader) never reaches a flush and is reported once from a
// microtask. Every read that registers a dependency runs in `try`; the save flag, the mark and the first-run flag run
// whether or not a read or a mark threw. Each row sets a sentinel effect created after the registration, which runs after
// every registered effect in any flush that reaches it, so a throw that abandoned the queue would starve it.

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as typeof import('../../stores.svelte')
})

// The preset effect's echo comparison, passed through except when a row arms it.
const echoBomb = vi.hoisted(() => ({ armed: false }))
vi.mock(import('../presetSlotEcho'), async (importOriginal) => {
    const real = await importOriginal()
    return {
        ...real,
        takePresetSlotEcho: (db: object, list: unknown, id: unknown) => {
            if (echoBomb.armed) {
                echoBomb.armed = false
                throw new Error('echo')
            }
            return real.takePresetSlotEcho(db, list, id)
        },
    }
})

import { DBState, selectedCharID } from '../../stores.svelte'

//#region fixture

type Obj = Record<string, any>

function makeMessage(seed: string): Obj {
    return { role: 'char', data: `data-${seed}`, time: 1 }
}

function altRecord(seed: string): Obj {
    return { m: makeMessage(`alt-${seed}`), p: null, a: 1 }
}

function makeChat(id: string, messageCount: number): Obj {
    const message: Obj[] = []
    for (let i = 0; i < messageCount; i++) {
        message.push(makeMessage(`${id}-${i}`))
    }
    return { id, message, note: '', name: '', localLore: [], alt: [altRecord(id)] }
}

function makeSelected(chaId: string): Obj {
    return {
        chaId,
        name: 'Selected',
        type: 'character',
        desc: 'original description',
        notes: 'original notes',
        chatPage: 2,
        chats: [makeChat('chat-0', 2), makeChat('chat-1', 2)],
        globalLore: [],
        emotionImages: [],
    }
}

function makeOther(chaId: string): Obj {
    return { chaId, name: chaId, type: 'character', desc: 'd', notes: 'n', chatPage: 0, chats: [makeChat(`${chaId}-chat`, 2)], globalLore: [], emotionImages: [] }
}

// In-place-editable settings: `aSetting` precedes `zSetting` in the generic effect's key order.
function rawDb(): Obj {
    return {
        botPresetsId: 0,
        botPresets: [{ name: 'p0', v: 1 }],
        modules: [{ name: 'm0', v: 1 }],
        loadouts: [{ name: 'l0', v: 1 }],
        plugins: [{ name: 'pl0', v: 1 }],
        pluginCustomStorage: { k: { v: 1 } },
        aSetting: { v: 1 },
        zSetting: { v: 1 },
        characters: [makeOther('char-0'), makeSelected('char-1'), makeOther('char-2')],
    }
}

function db(): Obj {
    return DBState.db as unknown as Obj
}

function makeTracker(): toSaveType {
    return { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
}

// A value whose deep read throws while `gate` is armed. `bomb` is defined after `v`, so `v` is read first.
const gate = { armed: false }

function bombObject(message = 'deep read'): Obj {
    const value: Obj = { v: 1 }
    Object.defineProperty(value, 'bomb', {
        enumerable: true,
        configurable: true,
        get() {
            if (gate.armed) {
                throw new Error(message)
            }
            return 1
        },
    })
    return value
}

//#endregion

//#region harness

// What `flushSync` threw, and what queued jobs threw, are two lists: a contained error must be in the second only.
let flushErrors: unknown[] = []
let laterReports: unknown[] = []
let events: string[] = []
let contentEvents: string[] = []
const realQueueMicrotask = globalThis.queueMicrotask
let cleanup: (() => void) | undefined
let tracker: toSaveType
const sentinel = $state({ n: 0 })
let sentinelRuns = 0

type Injector = { armed: boolean, countdown: number, fired: boolean }

// The page's `markChanged` and the module effects' `markContentChanged` throw on their N-th call.
const markInjector: Injector = { armed: false, countdown: 0, fired: false }
const contentInjector: Injector = { armed: false, countdown: 0, fired: false }

function armMark(n: number): void {
    Object.assign(markInjector, { armed: true, countdown: n, fired: false })
}

function armContent(n: number): void {
    Object.assign(contentInjector, { armed: true, countdown: n, fired: false })
}

function disarm(): void {
    markInjector.armed = false
    contentInjector.armed = false
    gate.armed = false
}

function captureReports(): void {
    globalThis.queueMicrotask = (job) => realQueueMicrotask(() => {
        try {
            job()
        } catch (error) {
            laterReports.push(error)
        }
    })
}

function flushNoting(): void {
    try {
        flushSync()
    } catch (error) {
        flushErrors.push(error)
    }
}

async function settled(): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

// Runs `op`, flushes, waits for the queued jobs, and returns what the step produced.
async function step(op: () => void): Promise<{ flushErrors: unknown[], laterReports: unknown[], events: string[], contentEvents: string[], sentinel: number }> {
    flushErrors = []
    laterReports = []
    events = []
    contentEvents = []
    const before = sentinelRuns
    op()
    flushNoting()
    await settled()
    return { flushErrors, laterReports, events, contentEvents, sentinel: sentinelRuns - before }
}

type MountOptions = { armedAtMount?: boolean, patch?: (raw: Obj) => void, arm?: () => void }

// Mounts the registration over a fresh fixture. `patch` edits the raw database before it becomes reactive; `arm` runs
// before the registration, so an injector can fire during the mount itself.
function mount(options: MountOptions = {}): void {
    cleanup?.()
    flushErrors = []
    laterReports = []
    events = []
    contentEvents = []
    markInjector.armed = false
    contentInjector.armed = false
    gate.armed = options.armedAtMount === true
    const raw = rawDb()
    options.patch?.(raw)
    DBState.db = raw as unknown as Database
    selectedCharID.set(1)
    tracker = makeTracker()
    options.arm?.()
    cleanup = $effect.root(() => {
        registerDbChangeEffects({
            tracker,
            markChanged: (markDirty) => {
                events.push(markDirty ? 'M:t' : 'M:f')
                if (markInjector.armed && --markInjector.countdown === 0) {
                    markInjector.armed = false
                    markInjector.fired = true
                    throw new Error('inj')
                }
            },
            markContentChanged: (markDirty) => {
                contentEvents.push(markDirty ? 'C:t' : 'C:f')
                if (contentInjector.armed && --contentInjector.countdown === 0) {
                    contentInjector.armed = false
                    contentInjector.fired = true
                    throw new Error('inj')
                }
            },
        })
        $effect(() => {
            void sentinel.n
            sentinelRuns++
        })
    })
    flushNoting()
}

afterEach(() => {
    globalThis.queueMicrotask = realQueueMicrotask
    cleanup?.()
    cleanup = undefined
    disarm()
    echoBomb.armed = false
    selectedCharID.set(-1)
})

// Svelte appends the effect's name to the message of an error that reached a flush.
function messagesOf(errors: unknown[]): string[] {
    return errors.map((error) => (error as Error).message.split('\n')[0])
}

//#endregion

type Flag = 'botPreset' | 'loadouts' | 'plugins' | 'pluginCustomStorage'
type Target = { name: string, flag: Flag | null, place: (raw: Obj, value: Obj) => void, edit: () => void }

const targets: Target[] = [
    { name: 'preset', flag: 'botPreset', place: (raw, value) => { raw.botPresets = [value] }, edit: () => { db().botPresets[0].v++ } },
    { name: 'loadouts', flag: 'loadouts', place: (raw, value) => { raw.loadouts = [value] }, edit: () => { db().loadouts[0].v++ } },
    { name: 'plugins', flag: 'plugins', place: (raw, value) => { raw.plugins = [value] }, edit: () => { db().plugins[0].v++ } },
    { name: 'pluginCustomStorage', flag: 'pluginCustomStorage', place: (raw, value) => { raw.pluginCustomStorage = { k: value } }, edit: () => { db().pluginCustomStorage.k.v++ } },
    { name: 'generic top-level', flag: null, place: (raw, value) => { raw.aSetting = value }, edit: () => { db().aSetting.v++ } },
]

describe('settings effects', () => {
    // Regression reproducer: a mark that throws in a re-run abandoned the flush and left the save flag unset.
    test.each(targets)('$name: a mark that throws on a re-run is reported once, a later effect runs, and the next change marks', async (target) => {
        captureReports()
        mount()
        if (target.flag) {
            tracker[target.flag] = false
        }
        armMark(1)
        const result = await step(() => {
            target.edit()
            sentinel.n++
        })
        disarm()
        expect(markInjector.fired).toBe(true)
        expect(result.flushErrors).toEqual([])
        expect(messagesOf(result.laterReports)).toEqual(['inj'])
        expect(result.sentinel).toBe(1)
        if (target.flag) {
            expect(tracker[target.flag]).toBe(true)
            tracker[target.flag] = false
        }
        const next = await step(() => { target.edit() })
        expect(next.events).toEqual(['M:t'])
        if (target.flag) {
            expect(tracker[target.flag]).toBe(true)
        }
    })

    // Regression reproducer: a deep read that throws in the first run abandoned the flush, left the save flag unset and
    // never set the first-run flag, so the next run marked `false`.
    test.each(targets)('$name: a first run whose deep read throws sets its flags, is reported once, and its next run marks true', async (target) => {
        captureReports()
        mount({ armedAtMount: true, patch: (raw) => target.place(raw, bombObject()) })
        await settled()
        expect(flushErrors).toEqual([])
        expect(messagesOf(laterReports)).toEqual(['deep read'])
        if (target.flag) {
            expect(tracker[target.flag]).toBe(true)
        }
        disarm()
        if (target.flag) {
            tracker[target.flag] = false
        }
        const next = await step(() => { target.edit() })
        expect(next.events).toEqual(['M:t'])
        if (target.flag) {
            expect(tracker[target.flag]).toBe(true)
        }
    })

    // Regression reproducer: the generic effect read keys in order and stopped at the first that threw.
    test('generic top-level: a key whose deep read throws does not stop the keys after it from being read', async () => {
        captureReports()
        mount({ armedAtMount: true, patch: (raw) => { raw.aSetting = bombObject() } })
        await settled()
        expect(flushErrors).toEqual([])
        const result = await step(() => { db().zSetting.v++ })
        expect(result.flushErrors).toEqual([])
        expect(result.events).toEqual(['M:t'])
        expect(messagesOf(result.laterReports)).toEqual(['deep read'])
    })

    // Regression reproducer: a throwing list read skipped the id read, so the id stopped being a dependency.
    test('preset: a list read that throws keeps the active id a dependency', async () => {
        captureReports()
        mount({ armedAtMount: true, patch: (raw) => { raw.botPresets = [bombObject(), { name: 'p1', v: 1 }] } })
        await settled()
        expect(flushErrors).toEqual([])
        tracker.botPreset = false
        const result = await step(() => { db().botPresetsId = 1 })
        expect(result.flushErrors).toEqual([])
        expect(tracker.botPreset).toBe(true)
    })

    // Regression reproducer: an echo comparison that throws abandoned the flush before the mark.
    test('preset: an echo comparison that throws still marks', async () => {
        captureReports()
        mount()
        tracker.botPreset = false
        echoBomb.armed = true
        const result = await step(() => { db().botPresets[0].v++ })
        expect(result.flushErrors).toEqual([])
        expect(messagesOf(result.laterReports)).toEqual(['echo'])
        expect(result.events).toEqual(['M:t'])
        expect(tracker.botPreset).toBe(true)
    })
})

describe('identity effect', () => {
    // Regression reproducer: a mark that throws for one replaced character abandoned the loop and the flush.
    test('a mark that throws for one replaced character is reported once; the other is listed and marked; a later effect runs', async () => {
        captureReports()
        mount()
        armMark(1)
        const result = await step(() => {
            db().characters[0] = makeOther('char-0b')
            db().characters[2] = makeOther('char-2b')
            sentinel.n++
        })
        disarm()
        expect(result.flushErrors).toEqual([])
        expect(messagesOf(result.laterReports)).toEqual(['inj'])
        expect(result.events).toEqual(['M:t', 'M:t'])
        expect(tracker.character).toContain('char-0b')
        expect(tracker.character).toContain('char-2b')
        expect(result.sentinel).toBe(1)
        const next = await step(() => { db().characters[0] = makeOther('char-0c') })
        expect(next.events).toEqual(['M:t'])
        expect(tracker.character).toContain('char-0c')
    })

    // Regression reproducer: a slot whose read throws stopped the reads of the slots after it.
    test('a slot whose read throws does not stop the slots after it from being read', async () => {
        captureReports()
        mount({
            armedAtMount: true,
            patch: (raw) => {
                const held = raw.characters[0]
                Object.defineProperty(raw.characters, 0, {
                    enumerable: true,
                    configurable: true,
                    get() {
                        if (gate.armed) {
                            throw new Error('slot read')
                        }
                        return held
                    },
                })
            },
        })
        await settled()
        expect(flushErrors).toEqual([])
        expect(messagesOf(laterReports)).toEqual(['slot read'])
        const result = await step(() => { db().characters[2] = makeOther('char-2b') })
        expect(result.flushErrors).toEqual([])
        expect(tracker.character).toContain('char-2b')
        expect(result.events).toContain('M:t')
        expect(messagesOf(result.laterReports)).toEqual(['slot read'])
    })

    // Regression reproducer: a list read that throws in the first run left the first-run flag unset.
    test('a character list read that throws on the first run still ends the first run', async () => {
        captureReports()
        mount({
            armedAtMount: true,
            patch: (raw) => {
                const list = raw.characters
                Object.defineProperty(raw, 'characters', {
                    enumerable: true,
                    configurable: true,
                    get() {
                        if (gate.armed) {
                            throw new Error('list read')
                        }
                        return list
                    },
                })
            },
        })
        await settled()
        expect(flushErrors).toEqual([])
        expect(laterReports.length).toBeGreaterThan(0)
        expect(new Set(messagesOf(laterReports))).toEqual(new Set(['list read']))
        disarm()
        tracker.character.length = 0
        const result = await step(() => { DBState.db = rawDb() as unknown as Database })
        expect(result.flushErrors).toEqual([])
        expect(tracker.character).toContain('char-0')
        expect(tracker.character).toContain('char-2')
    })
})

describe('module effects', () => {
    // Regression reproducer: the slot effect's mark threw out of the flush and left the effects behind it unrun.
    test('slot effect: a content mark that throws on a re-run is reported once, a later effect runs, and the next push marks', async () => {
        captureReports()
        mount()
        tracker.modules = false
        armContent(1)
        const result = await step(() => {
            db().modules.push({ name: 'm1', v: 1 })
            sentinel.n++
        })
        disarm()
        expect(contentInjector.fired).toBe(true)
        expect(result.flushErrors).toEqual([])
        expect(messagesOf(result.laterReports)).toEqual(['inj'])
        expect(result.sentinel).toBe(1)
        expect(tracker.modules).toBe(true)
        const next = await step(() => { db().modules.push({ name: 'm2', v: 1 }) })
        expect(next.contentEvents[0]).toBe('C:t')
    })

    // Regression reproducer: a first-run mark that throws left the slot effect's first-run flag unset.
    test('slot effect: a first-run content mark that throws still ends the first run', async () => {
        captureReports()
        mount({ arm: () => armContent(1) })
        await settled()
        expect(contentInjector.fired).toBe(true)
        expect(flushErrors).toEqual([])
        expect(messagesOf(laterReports)).toEqual(['inj'])
        const next = await step(() => { db().modules.push({ name: 'm1', v: 1 }) })
        expect(next.contentEvents[0]).toBe('C:t')
    })

    // Regression reproducer: the module reader marks in `finally`, and that mark was not contained.
    test('module reader: a content mark that throws on a re-run is reported once, a later effect runs, and the next edit marks', async () => {
        captureReports()
        mount()
        tracker.modules = false
        armContent(1)
        const result = await step(() => {
            db().modules[0].v++
            sentinel.n++
        })
        disarm()
        expect(contentInjector.fired).toBe(true)
        expect(result.flushErrors).toEqual([])
        expect(messagesOf(result.laterReports)).toEqual(['inj'])
        expect(result.sentinel).toBe(1)
        expect(tracker.modules).toBe(true)
        const next = await step(() => { db().modules[0].v++ })
        expect(next.contentEvents).toEqual(['C:t'])
    })

    // Regression reproducer: a first-run reader mark that throws left the reader's first-run flag unset. The reader's
    // first-run mark is the second content mark of the mount: the slot effect marks first, and the readers are created
    // in the batch that follows.
    test('module reader: a first-run content mark that throws still ends the first run', async () => {
        captureReports()
        mount({ arm: () => armContent(2) })
        await settled()
        expect(contentInjector.fired).toBe(true)
        expect(flushErrors).toEqual([])
        expect(messagesOf(laterReports)).toEqual(['inj'])
        const next = await step(() => { db().modules[0].v++ })
        expect(next.contentEvents).toEqual(['C:t'])
    })
})
