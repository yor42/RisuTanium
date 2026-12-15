import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../database.svelte'
import { registerDbChangeEffects } from '../dbChangeEffects.svelte'
import type { toSaveType } from '../risuSave'

// A throw inside a contained 6b effect (the active-chat effect, a character-field child, the chats shape, a slot's settle
// child, any family effect, or 6b-char's own read of the selected character and its mark) never reaches a flush, never
// leaves a chat untracked, and is reported once from a microtask. The one uncontained throw is 6b-char's own front call:
// it reaches the flush, after the effect has recorded its selection, made its mark and set its first-run flag.

// Every tree evidence note with the partition that made it, so a test can tell the selection effect's own notes apart.
const noteLog = vi.hoisted(() => [] as unknown[][])
const tagBox = vi.hoisted(() => ({ tag: '' }))
vi.mock(import('../characterSaveMarks'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        noteTreeEvidence: (...args: Parameters<typeof actual.noteTreeEvidence>) => {
            noteLog.push([tagBox.tag, args[1], args[2]])
            return actual.noteTreeEvidence(...args)
        },
    }
})
import { WHOLE } from '../characterSaveMarks'

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as typeof import('../../stores.svelte')
})

import { DBState, selectedCharID } from '../../stores.svelte'

//#region fixture

type Obj = Record<string, any>

class Marker {}

function makeMessage(seed: string): Obj {
    return { role: 'char', data: `data-${seed}`, time: 1 }
}

function altRecord(seed: string): Obj {
    return { m: makeMessage(`alt-${seed}`), p: null, a: 1 }
}

// Every array chat the file builds carries an alternatives list, so the `alts` and `alt` effects exist.
function makeChat(id: string, messageCount: number): Obj {
    const message: Obj[] = []
    for (let i = 0; i < messageCount; i++) {
        message.push(makeMessage(`${id}-${i}`))
    }
    return { id, message, note: '', name: '', localLore: [], alt: [altRecord(id)] }
}

// Malformed data: `message` is one message object, not an array.
function makeMalformedChat(id: string): Obj {
    return { id, note: '', name: '', localLore: [], message: makeMessage(`${id}-pointer`) }
}

function makeSelected(chaId: string): Obj {
    return {
        chaId,
        name: 'Selected',
        type: 'character',
        desc: 'original description',
        notes: 'original notes',
        chatPage: 2,
        chats: [makeChat('chat-0', 2), makeChat('chat-1', 2), makeChat('chat-2', 3), makeChat('chat-3', 2), makeMalformedChat('chat-malformed')],
        globalLore: [],
        emotionImages: [],
    }
}

function makeOther(chaId: string): Obj {
    return { chaId, name: chaId, type: 'character', desc: 'd', notes: 'n', chatPage: 0, chats: [makeChat(`${chaId}-chat`, 2)], globalLore: [], emotionImages: [] }
}

function installFixture(selected: Obj = makeSelected('char-1'), patch?: (raw: Obj) => void): void {
    const raw: Obj = {
        botPresetsId: 0,
        botPresets: [],
        modules: [],
        loadouts: [],
        plugins: [],
        pluginCustomStorage: {},
        characters: [makeOther('char-0'), selected, makeOther('char-2')],
    }
    patch?.(raw)
    DBState.db = raw as unknown as Database
    selectedCharID.set(1)
}

function selectedChar(): Obj {
    return DBState.db.characters[1] as unknown as Obj
}

function chatsOf(): Obj[] {
    return selectedChar().chats
}

function makeTracker(): toSaveType {
    return { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
}

//#endregion

//#region harness

// What `flushSync` threw, and what queued jobs threw, are two lists: a contained error must be in the second only.
let flushErrors: unknown[] = []
let laterReports: unknown[] = []
let events: string[] = []
let sites: string[] = []
const realQueueMicrotask = globalThis.queueMicrotask
let cleanup: (() => void) | undefined

// `after` arms the mark that directly follows the named event; `every` makes the front throw on every call.
type Injector = { armed: boolean, countdown: number, fired: boolean, after: string | null, every: boolean }

const markInjector: Injector = { armed: false, countdown: 0, fired: false, after: null, every: false }
const frontInjector: Injector = { armed: false, countdown: 0, fired: false, after: null, every: false }
let lastTag = ''
let tracker: toSaveType
let markCalls: boolean[] = []
const gate = { armed: false }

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

// Runs `op`, flushes, waits for the queued jobs, and returns what the step produced.
async function step(op: () => void): Promise<{ flushErrors: unknown[], laterReports: unknown[], events: string[], sites: string[] }> {
    flushErrors = []
    laterReports = []
    events = []
    sites = []
    op()
    flushNoting()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    return { flushErrors, laterReports, events, sites }
}

function armMark(n: number): void {
    Object.assign(markInjector, { armed: true, countdown: n, fired: false, after: null, every: false })
}

// The mark that directly follows `event` (for example `P:char`, 6b-char's own mark) throws.
function armMarkAfter(event: string): void {
    Object.assign(markInjector, { armed: true, countdown: 1, fired: false, after: event, every: false })
}

function armFront(n = 1, every = false): void {
    Object.assign(frontInjector, { armed: true, countdown: n, fired: false, after: null, every })
}

function disarm(): void {
    markInjector.armed = false
    frontInjector.armed = false
    gate.armed = false
}

function kindOf(tag: string): string {
    return tag.split(':')[0]
}

// Mounts the registration over a fresh fixture. The injectors throw the real failures: the `markChanged` option throws on
// its N-th call (or on the call after a given event), and the tracker's character list throws from its own `unshift`.
// `arm` runs after the tracker exists and before the registration, so an injector can fire during the mount itself.
function mount(options: { armedAtMount?: boolean, selected?: Obj, patch?: (raw: Obj) => void, arm?: () => void } = {}): void {
    cleanup?.()
    flushErrors = []
    laterReports = []
    events = []
    sites = []
    markCalls = []
    markInjector.armed = false
    frontInjector.armed = false
    gate.armed = options.armedAtMount === true
    installFixture(options.selected, options.patch)
    tracker = makeTracker()
    const list: string[] = []
    list.unshift = (...items: string[]): number => {
        if (frontInjector.armed && (frontInjector.every || --frontInjector.countdown === 0)) {
            if (!frontInjector.every) {
                frontInjector.armed = false
            }
            frontInjector.fired = true
            sites.push(kindOf(lastTag))
            throw new Error('inj')
        }
        return Array.prototype.unshift.apply(list, items)
    }
    tracker.character = list
    options.arm?.()
    cleanup = $effect.root(() => {
        registerDbChangeEffects({
            tracker,
            markChanged: (markDirty) => {
                const previous = events[events.length - 1]
                events.push(markDirty ? 'M:t' : 'M:f')
                markCalls.push(markDirty)
                const due = markInjector.after === null ? --markInjector.countdown === 0 : previous === markInjector.after
                if (markInjector.armed && due) {
                    markInjector.armed = false
                    markInjector.fired = true
                    sites.push(markInjector.after === null ? kindOf(lastTag) : kindOf(markInjector.after.slice(2)))
                    throw new Error('inj')
                }
            },
            onPartitionRun: (kind, index) => {
                lastTag = index === undefined ? kind : `${kind}:${index}`
                tagBox.tag = lastTag
                events.push(`P:${lastTag}`)
            },
        })
    })
    flushNoting()
}

afterEach(() => {
    globalThis.queueMicrotask = realQueueMicrotask
    cleanup?.()
    cleanup = undefined
    disarm()
    selectedCharID.set(-1)
})

// An array chat is edited through `message[0].data` and counts `message` runs; the malformed chat is edited through
// `message.data` and counts `chat` runs. Tracked is at least one such run and a `true` mark in that edit's flush.
async function editRuns(chat: Obj): Promise<{ runs: number, marked: boolean, flushErrors: unknown[] }> {
    const malformed = !Array.isArray(chat.message)
    const result = await step(() => {
        if (malformed) {
            chat.message.data += '!'
        } else {
            chat.message[0].data += '!'
        }
    })
    const prefix = malformed ? 'P:chat:' : 'P:message:'
    return {
        runs: result.events.filter((event) => event.startsWith(prefix)).length,
        marked: result.events.includes('M:t'),
        flushErrors: result.flushErrors,
    }
}

async function expectTracked(chat: Obj): Promise<void> {
    const edit = await editRuns(chat)
    expect(edit.runs).toBeGreaterThanOrEqual(1)
    expect(edit.marked).toBe(true)
}

async function expectUntracked(chat: Obj): Promise<void> {
    expect((await editRuns(chat)).runs).toBe(0)
}

// Svelte appends the effect's name to the message of an error that reached a flush.
function messagesOf(errors: unknown[]): string[] {
    return errors.map((error) => (error as Error).message.split('\n')[0])
}

// The event right after the first `tag` in `list`.
function afterTag(list: string[], tag: string): string | undefined {
    const at = list.indexOf(tag)
    return at < 0 ? undefined : list[at + 1]
}

// A character slot, or the database's character list, that throws while `gate` is armed. Defined on the raw object
// before it becomes reactive, so the proxy's read of it is the throw.
function gateSlot(raw: Obj, index: number, message: string): void {
    const held = raw.characters[index]
    Object.defineProperty(raw.characters, index, {
        enumerable: true,
        configurable: true,
        get() {
            if (gate.armed) {
                throw new Error(message)
            }
            return held
        },
    })
}

const CAP = 128

//#endregion

describe('containment of the chat-tracking tree', () => {
    // Compatibility guard: the mount marks only `false`, with chats.
    test('mount marks only false', () => {
        mount()
        expect(markCalls.length).toBeGreaterThan(0)
        expect(markCalls.every((value) => value === false)).toBe(true)
    })

    const pushKinds = ['chats', 'chat', 'chatFields', 'alts', 'alt', 'messageChunks', 'messageChunk', 'message']

    // Sweeps a throw at every markChanged call of a push flush. Every site of a push flush is a contained effect.
    async function sweepPush(contained: boolean): Promise<void> {
        const visited = new Set<string>()
        let reached = 0
        for (let n = 1; n <= CAP; n++) {
            mount()
            armMark(n)
            const pushed = makeChat('pushed', 2)
            const result = await step(() => { chatsOf().push(pushed) })
            const fired = markInjector.fired
            disarm()
            if (!fired) {
                reached = n
                break
            }
            visited.add(result.sites[0])
            if (contained) {
                expect(result.flushErrors, `flush at N=${n}`).toEqual([])
                expect(messagesOf(result.laterReports), `reports at N=${n}`).toEqual(['inj'])
            }
            await step(() => { chatsOf()[0] = makeChat('Z', 2) })
            for (const chat of [chatsOf()[1], chatsOf()[2], chatsOf()[3], chatsOf()[4]]) {
                await expectTracked(chat)
            }
            if (contained) {
                await expectTracked(chatsOf()[5])
            }
        }
        expect(reached, 'the sweep stopped before the cap').toBeGreaterThan(0)
        for (const kind of pushKinds) {
            expect(visited.has(kind), `site kind ${kind} visited`).toBe(true)
        }
    }

    // Regression reproducer: a throw at the shape's mark (or at a first-run leaf mark) left every chat untracked.
    test('a mark that throws anywhere in a push flush leaves every earlier chat tracked', async () => {
        captureReports()
        await sweepPush(false)
    })

    // Regression reproducer: the same sweep, with the new chat tracked, nothing thrown in the flush, one report.
    test('a mark that throws anywhere in a push flush is reported once, outside the flush, and tracks the pushed chat', async () => {
        captureReports()
        await sweepPush(true)
    })

    // Regression reproducer: a replaced slot's family is rebuilt around a throwing mark.
    test('a mark that throws anywhere in an in-place replacement flush leaves the new chat and every other chat tracked', async () => {
        captureReports()
        const visited = new Set<string>()
        let reached = 0
        for (let n = 1; n <= CAP; n++) {
            mount()
            const old = chatsOf()[1]
            armMark(n)
            const result = await step(() => { chatsOf()[1] = makeChat('X', 2) })
            const fired = markInjector.fired
            disarm()
            if (!fired) {
                reached = n
                break
            }
            visited.add(result.sites[0])
            expect(result.flushErrors, `flush at N=${n}`).toEqual([])
            expect(messagesOf(result.laterReports), `reports at N=${n}`).toEqual(['inj'])
            for (const chat of [chatsOf()[1], chatsOf()[0], chatsOf()[2], chatsOf()[3], chatsOf()[4]]) {
                await expectTracked(chat)
            }
            await step(() => { selectedChar().extraKey = 1 })
            await expectUntracked(old)
        }
        expect(reached, 'the sweep stopped before the cap').toBeGreaterThan(0)
        for (const kind of ['chatSlot', 'chat', 'chatFields', 'alts', 'alt', 'messageChunks', 'messageChunk', 'message']) {
            expect(visited.has(kind), `site kind ${kind} visited`).toBe(true)
        }
    })

    // Regression reproducer: a key add re-runs 6b-char; every site, 6b-char's own mark included, is contained.
    test('a mark that throws anywhere in a key-add flush leaves every chat tracked after the next write', async () => {
        captureReports()
        const visited = new Set<string>()
        let reached = 0
        for (let n = 1; n <= CAP; n++) {
            mount()
            armMark(n)
            const result = await step(() => { selectedChar().customKey = 1 })
            const fired = markInjector.fired
            disarm()
            if (!fired) {
                reached = n
                break
            }
            visited.add(result.sites[0])
            expect(result.flushErrors, `flush at N=${n}`).toEqual([])
            expect(messagesOf(result.laterReports), `reports at N=${n}`).toEqual(['inj'])
            await step(() => { DBState.db.loadouts = [{ name: 'poke' }] as unknown as Database['loadouts'] })
            for (const chat of chatsOf()) {
                await expectTracked(chat)
            }
        }
        expect(reached, 'the sweep stopped before the cap').toBeGreaterThan(0)
        for (const kind of ['char', 'field', 'chats', 'chat', 'chatFields', 'alts', 'alt', 'messageChunks', 'messageChunk', 'message']) {
            expect(visited.has(kind), `site kind ${kind} visited`).toBe(true)
        }
    })

    // Regression reproducer: 6b-char's own mark throws in a key-add flush. The children it created run in that same flush.
    test('a mark that throws in 6b-char\'s own mark is reported once and its children run in that flush', async () => {
        captureReports()
        mount()
        armMarkAfter('P:char')
        const result = await step(() => { selectedChar().customKey = 1 })
        disarm()
        expect(result.sites).toEqual(['char'])
        expect(result.flushErrors).toEqual([])
        expect(messagesOf(result.laterReports)).toEqual(['inj'])
        expect(result.events).toContain('P:chats')
        expect(result.events).toContain('P:field')
        for (const chat of chatsOf()) {
            await expectTracked(chat)
        }
    })

    // Regression reproducer: 6b-char's own read of the selected character throws. The error is reported, the run still
    // marks (false at the mount), and the next change of the list rebuilds the tree.
    test('a read of the selected character that throws is reported, still marks, and the next change rebuilds', async () => {
        captureReports()
        mount({ armedAtMount: true, patch: (raw) => gateSlot(raw, 1, 'slot read') })
        const mountEvents = events.slice()
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        expect(flushErrors).toEqual([])
        expect(new Set(messagesOf(laterReports))).toEqual(new Set(['slot read']))
        expect(afterTag(mountEvents, 'P:char')).toBe('M:f')
        disarm()
        const result = await step(() => {
            DBState.db.characters = [makeOther('char-0'), makeSelected('char-1'), makeOther('char-2')] as unknown as Database['characters']
        })
        expect(result.flushErrors).toEqual([])
        expect(afterTag(result.events, 'P:char')).toBe('M:t')
        await expectTracked(chatsOf()[1])
    })

    // Compatibility guard (passes before and after the containment): 6b-char's own front call is not contained. A later
    // write that traverses the registration root tracks the chats again, and an old chat of the earlier run runs nothing
    // after a wholesale replacement. The throw stays after the owner and the shape child are created, so creating either
    // after the front would fail this row.
    test('a throw in 6b-char\'s own front reaches the flush, and a later write restores tracking', async () => {
        captureReports()
        mount()
        const old0 = chatsOf()[0]
        tracker.character.length = 0
        armFront()
        const first = await step(() => { selectedChar().firstKey = 1 })
        disarm()
        expect(first.sites).toEqual(['char'])
        expect(messagesOf(first.flushErrors)).toEqual(['inj'])

        await step(() => { DBState.db.loadouts = [{ name: 'poke' }] as unknown as Database['loadouts'] })
        await expectTracked(chatsOf()[1])
        await step(() => { selectedChar().secondKey = 2 })
        await step(() => { selectedChar().chats = chatsOf().map((chat) => JSON.parse(JSON.stringify($state.snapshot(chat)))) })
        await expectUntracked(old0)
        await expectTracked(chatsOf()[0])
    })

    // Regression reproducer: the effect that threw in its own front still makes its mark in that run.
    test('a throw in 6b-char\'s own front still makes its mark in that run', async () => {
        captureReports()
        mount()
        tracker.character.length = 0
        armFront()
        const first = await step(() => { selectedChar().firstKey = 1 })
        disarm()
        expect(first.sites).toEqual(['char'])
        expect(afterTag(first.events, 'P:char')).toBe('M:t')
    })

    // Regression reproducer: a first-run mark that throws is reported once and the first-run flag is still set.
    test('a first-run mark that throws in 6b-char is reported once and its next run marks true', async () => {
        captureReports()
        mount({ arm: () => armMarkAfter('P:char') })
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        expect(markInjector.fired).toBe(true)
        expect(flushErrors).toEqual([])
        expect(messagesOf(laterReports)).toEqual(['inj'])
        for (const chat of chatsOf()) {
            await expectTracked(chat)
        }
        const result = await step(() => { selectedChar().customKey = 1 })
        expect(afterTag(result.events, 'P:char')).toBe('M:t')
    })

    // Regression reproducer: a first run whose own front throws still sets the first-run flag. The row relies on the
    // effect re-running after the aborted mount flush, which holds because the dependencies it read before the throw are
    // kept; the P:char assertion fails first if a framework change breaks that.
    test('a first run whose own front throws in 6b-char still counts as its first run', async () => {
        captureReports()
        mount({ arm: () => armFront(1, true) })
        disarm()
        expect(messagesOf(flushErrors)).toEqual(['inj'])
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        await step(() => { DBState.db.loadouts = [{ name: 'poke' }] as unknown as Database['loadouts'] })
        const result = await step(() => { selectedChar().customKey = 1 })
        expect(result.events).toContain('P:char')
        expect(afterTag(result.events, 'P:char')).toBe('M:t')
    })

    // Regression reproducer: the bomb is in chat 0's first message, defined after `data`.
    test('a deep read that throws in a message leaf is reported once and the chat stays tracked', async () => {
        captureReports()
        const selected = makeSelected('char-1')
        Object.defineProperty(selected.chats[0].message[0], 'bomb', {
            enumerable: true,
            configurable: true,
            get() {
                if (gate.armed) {
                    throw new Error('deep read')
                }
                return 1
            },
        })
        flushErrors = []
        laterReports = []
        gate.armed = true
        mount({ armedAtMount: true, selected })
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        expect(flushErrors).toEqual([])
        expect(messagesOf(laterReports)).toEqual(['deep read'])

        disarm()
        const edit = await step(() => { chatsOf()[0].message[0].data += '!' })
        expect(edit.events.filter((event) => event.startsWith('P:message:')).length).toBe(1)
        expect(edit.events).toContain('M:t')

        gate.armed = true
        const same = await step(() => {
            chatsOf()[0].message[0].data += '?'
            chatsOf()[3].message[1].data += '?'
        })
        expect(same.flushErrors).toEqual([])
        expect(messagesOf(same.laterReports)).toEqual(['deep read'])
        expect(same.events).toContain('M:t')
        expect(same.events).toContain('P:message:1')
    })

    // Regression reproducer: a front call that throws in the slot's settle child.
    test('a front call that throws in a slot settle child is reported once and the new chat stays tracked', async () => {
        captureReports()
        mount()
        tracker.character.length = 0
        armFront()
        const result = await step(() => { chatsOf()[1] = makeChat('X', 2) })
        disarm()
        expect(frontInjector.fired).toBe(true)
        expect(result.sites).toEqual(['chatSlot'])
        expect(result.flushErrors).toEqual([])
        expect(result.events).toContain('M:t')
        expect(messagesOf(result.laterReports)).toEqual(['inj'])
        await expectTracked(chatsOf()[1])
    })

    // Regression reproducer: 6b-front's mark, at the active index.
    test('a mark that throws in the active-chat effect is reported once and the new active chat stays tracked', async () => {
        captureReports()
        mount()
        armMark(1)
        const result = await step(() => { chatsOf()[2] = makeChat('X', 2) })
        disarm()
        expect(result.sites).toEqual(['front'])
        expect(result.flushErrors).toEqual([])
        expect(messagesOf(result.laterReports)).toEqual(['inj'])
        await expectTracked(chatsOf()[2])
    })

    // Regression reproducer: 6b-front's front call has its own `try`, so the active chat's pair is still recorded.
    test('a front call that throws in the active-chat effect still records the active chat pair', async () => {
        captureReports()
        mount()
        tracker.character.length = 0
        armFront()
        const result = await step(() => { chatsOf()[2] = makeChat('X', 2) })
        disarm()
        expect(result.sites).toEqual(['front'])
        expect(result.flushErrors).toEqual([])
        expect(messagesOf(result.laterReports)).toEqual(['inj'])
        expect(tracker.chat[0]).toEqual(['char-1', 'X'])
        expect(result.events).toContain('M:t')
        await expectTracked(chatsOf()[2])
    })

    // Regression reproducer: the write itself makes a family leaf's deep read throw. That run is contained and still fronts
    // the id and marks `true`, so the write is not lost.
    test('a write that makes a family leaf read throw is fronted and marked by that run, and reported once', async () => {
        captureReports()
        mount()
        tracker.character.length = 0
        const bomb: Obj = {}
        Object.defineProperty(bomb, 'x', {
            enumerable: true,
            configurable: true,
            get() {
                throw new Error('deep read')
            },
        })
        const result = await step(() => { chatsOf()[0].message[0].extra = bomb })
        expect(result.flushErrors).toEqual([])
        expect(result.events).toEqual(['P:message:0', 'M:t'])
        expect(tracker.character).toContain('char-1')
        expect(messagesOf(result.laterReports)).toEqual(['deep read'])
    })

    // Regression reproducer: the active-chat effect's own body throws; its mark still runs in the same run.
    test('an active-chat effect whose read throws still marks true in that run and is reported', async () => {
        captureReports()
        mount()
        const replacement = makeChat('Y', 2)
        Object.defineProperty(replacement, 'id', {
            enumerable: true,
            configurable: true,
            get() {
                throw new Error('front read')
            },
        })
        const result = await step(() => { chatsOf()[2] = replacement })
        expect(result.flushErrors).toEqual([])
        const at = result.events.indexOf('P:front')
        expect(at).toBeGreaterThanOrEqual(0)
        const rest = result.events.slice(at + 1)
        const next = rest.findIndex((event) => event.startsWith('P:'))
        expect(next < 0 ? rest : rest.slice(0, next)).toEqual(['M:t'])
        expect(result.laterReports.length).toBeGreaterThan(0)
        expect(new Set(messagesOf(result.laterReports))).toEqual(new Set(['front read']))
    })

    // Regression reproducer: a character field whose deep read throws.
    test('a character field whose read throws is reported once and the chats stay tracked', async () => {
        captureReports()
        mount()
        const extra: Obj = { v: 1 }
        Object.defineProperty(extra, 'bomb', {
            enumerable: true,
            configurable: true,
            get() {
                if (gate.armed) {
                    throw new Error('deep read')
                }
                return 1
            },
        })
        gate.armed = true
        const added = await step(() => { selectedChar().extra = extra })
        disarm()
        expect(added.flushErrors).toEqual([])
        expect(messagesOf(added.laterReports)).toEqual(['deep read'])
        await expectTracked(chatsOf()[1])

        const edit = await step(() => { selectedChar().extra.v = 2 })
        expect(edit.events).toContain('P:field')
        expect(edit.events).toContain('M:t')
    })

    // Regression reproducer: a message holding a class instance is read, never copied through structuredClone.
    test('a message holding a class instance is never passed to structuredClone', () => {
        const selected = makeSelected('char-1')
        selected.chats = [0, 1, 2].map((c) => {
            const chat = makeChat(`big-${c}`, 40)
            for (const message of chat.message) {
                message.marker = new Marker()
            }
            return chat
        })
        const original = globalThis.structuredClone
        let markers = 0
        globalThis.structuredClone = ((value: unknown, options?: StructuredSerializeOptions) => {
            if (value instanceof Marker) {
                markers++
            }
            return original(value, options)
        }) as typeof structuredClone
        try {
            mount({ selected })
        } finally {
            globalThis.structuredClone = original
        }
        expect(markers).toBe(0)
    })

    // Regression reproducer: 6b-front reports what it fronts on the live tracker, the id or null for no character.
    test('S1 the selection effect reports the character it fronts, and null when none is selected', async () => {
        mount()
        expect(tracker.fronted).toBe('char-1')
        await step(() => selectedCharID.set(-1))
        expect(tracker.fronted).toBeNull()
        await step(() => selectedCharID.set(2))
        expect(tracker.fronted).toBe('char-2')
        await step(() => selectedCharID.set(-1))
        expect(tracker.fronted).toBeNull()
    })

    // Regression reproducer of the `null` write on its Home step, and a guard that a read that throws leaves the signal as
    // it was, whether it was never reported or last reported as nothing selected (kills a write before the read or in
    // `catch`).
    test('S2 a read of the selected character that throws leaves the signal as it was', async () => {
        captureReports()
        mount({ armedAtMount: true, patch: (raw) => gateSlot(raw, 1, 'slot read') })
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        expect(tracker.fronted).toBeUndefined()
        disarm()

        mount({ patch: (raw) => gateSlot(raw, 1, 'slot read') })
        await step(() => selectedCharID.set(-1))
        expect(tracker.fronted).toBeNull()
        gate.armed = true
        await step(() => selectedCharID.set(1))
        expect(tracker.fronted).toBeNull()
    })
})

describe('the evidence the selection effect notes after a run that found no character', () => {
    const resetLedger = (): void => {
        tracker.evidence = new Map()
        tracker.chats = new Map()
        tracker.character.length = 0
        noteLog.length = 0
    }
    // The notes the selection effect (6b-front) made itself: [id, evidence].
    const frontNotes = (): [string, unknown][] => noteLog.filter((note) => note[0] === 'front').map((note) => [note[1] as string, note[2]])

    // Regression reproducer: the run after Home compares with no earlier tuple, so the character is `view`, with no chat ledger entry.
    test('E1 Home and then the same character is view evidence with no chat ledger entry', async () => {
        mount()
        await step(() => selectedCharID.set(-1))
        resetLedger()
        await step(() => selectedCharID.set(1))
        expect(tracker.evidence?.get('char-1')).toBe('view')
        expect(tracker.chats?.get('char-1')).toBeUndefined()
    })

    // Rule pin: the run directly after a run that found no character notes nothing.
    test('E4 the selection effect makes no note on the run after Home', async () => {
        mount()
        await step(() => selectedCharID.set(-1))
        resetLedger()
        await step(() => selectedCharID.set(1))
        expect(frontNotes()).toEqual([])
    })

    // Regression reproducer: a selection outside the list finds no character either, so it is treated as Home.
    test('E6 an out-of-range selection and then the same character notes no front evidence and view', async () => {
        mount()
        await step(() => selectedCharID.set(3))
        resetLedger()
        await step(() => selectedCharID.set(1))
        expect(frontNotes()).toEqual([])
        expect(tracker.evidence?.get('char-1')).toBe('view')
    })

    // Compatibility guard (passes before and after): a direct switch away and back is `view` from the selection effect.
    test('E2 a direct switch away and back is view, noted by the selection effect', async () => {
        mount()
        await step(() => selectedCharID.set(2))
        resetLedger()
        await step(() => selectedCharID.set(1))
        expect(tracker.evidence?.get('char-1')).toBe('view')
        expect(frontNotes()).toEqual([['char-1', 'view']])
    })

    // Compatibility guard: a change of the active chat alone is `view` from the selection effect.
    test('E2b a chat page change of the selected character is a view note of the selection effect', async () => {
        mount()
        resetLedger()
        await step(() => { selectedChar().chatPage = 0 })
        expect(frontNotes()).toEqual([['char-1', 'view']])
    })

    // Compatibility guard: a Home read that throws leaves the previous tuple, so the re-selection stays `content` for every chat.
    test('E3 a throwing Home read keeps the previous tuple and the re-selection is content for every chat', async () => {
        captureReports()
        mount({ patch: (raw) => gateSlot(raw, -1, 'home read') })
        gate.armed = true
        await step(() => selectedCharID.set(-1))
        disarm()
        resetLedger()
        await step(() => selectedCharID.set(1))
        expect(tracker.evidence?.get('char-1')).toBe('content')
        expect(tracker.chats?.get('char-1')).toBe(WHOLE)
    })

    // Compatibility guard: a boot at no selection has no tuple, so the first selection notes nothing from the selection effect.
    test('E5 a boot with nothing selected and then the first selection makes no front note', async () => {
        mount({ arm: () => selectedCharID.set(-1) })
        resetLedger()
        await step(() => selectedCharID.set(1))
        expect(frontNotes()).toEqual([])
        expect(tracker.evidence?.get('char-1')).toBe('view')
    })
})
