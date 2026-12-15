/**
 * CHORE-01.
 *
 * Drives the real `src/ts/storage/characterSaveMarks.ts` module directly --
 * no mocks needed, since it only imports a *type* from `risuSave.ts` (erased
 * at runtime) and otherwise imports only the build flag and the character-id
 * helpers; it reaches the net-signal meter only through its published handle.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
    appendIfAbsent,
    installCharacterSaveMarks,
    markCharacterForSave,
    markDbWrite,
    noteEvidence,
    resetCharacterSaveMarksForTest,
    setHeldChaIdProbe,
    taintViewEvidence,
    uninstallCharacterSaveMarks,
} from '../characterSaveMarks'
import { ensureInstalled, resetNetSignalsForTest, type NetSignalHandle } from '../netSignalMeter'
import type { toSaveType } from '../risuSave'

function makeTracker(character: string[] = []): toSaveType {
    return {
        character,
        chat: [],
        botPreset: false,
        modules: false,
        loadouts: false,
        plugins: false,
        pluginCustomStorage: false,
    }
}

afterEach(() => {
    resetCharacterSaveMarksForTest()
})

describe('appendIfAbsent', () => {
    test('appends an id not already present', () => {
        const tracker = makeTracker(['a'])
        appendIfAbsent(tracker, 'b')
        expect(tracker.character).toEqual(['a', 'b'])
    })

    test('is a no-op when the id is already present, at any position', () => {
        const tracker = makeTracker(['a', 'b', 'c'])
        appendIfAbsent(tracker, 'b')
        expect(tracker.character).toEqual(['a', 'b', 'c'])
    })

    test('appends to an empty tracker (becomes the only, and therefore front, entry)', () => {
        const tracker = makeTracker([])
        appendIfAbsent(tracker, 'x')
        expect(tracker.character).toEqual(['x'])
    })
})

describe('markCharacterForSave', () => {
    test('falsy or unusable ids are a no-op: does not touch the tracker or call schedule', () => {
        const tracker = makeTracker(['existing'])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        markCharacterForSave(undefined)
        markCharacterForSave(null)
        markCharacterForSave('')
        markCharacterForSave(0 as unknown as string)
        markCharacterForSave(Infinity)

        expect(tracker.character).toEqual(['existing'])
        expect(schedule).not.toHaveBeenCalled()
    })

    test('append-if-absent: marking an id already in the tracker does not duplicate it or move it', () => {
        const tracker = makeTracker(['front', 'existing'])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        markCharacterForSave('existing')

        expect(tracker.character).toEqual(['front', 'existing'])
        expect(schedule).toHaveBeenCalledTimes(1)
    })

    test('never displaces a non-empty character[0] (the sticky front)', () => {
        const tracker = makeTracker(['front'])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        markCharacterForSave('new-id')

        expect(tracker.character[0]).toBe('front')
        expect(tracker.character).toEqual(['front', 'new-id'])
    })

    test('Home case: becomes the front when the tracker is empty', () => {
        const tracker = makeTracker([])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        markCharacterForSave('home-char')

        expect(tracker.character).toEqual(['home-char'])
    })

    test('calls the installed schedule exactly once per mark that actually mutates or re-confirms the tracker', () => {
        const tracker = makeTracker([])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        markCharacterForSave('a')
        markCharacterForSave('b')

        expect(schedule).toHaveBeenCalledTimes(2)
    })

    test('marks before install are queued, not dropped, and drained into the tracker on install', () => {
        // No installCharacterSaveMarks() call yet.
        markCharacterForSave('queued-1')
        markCharacterForSave('queued-2')

        const tracker = makeTracker([])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        expect(tracker.character).toContain('queued-1')
        expect(tracker.character).toContain('queued-2')
        // Draining the queue on install requests exactly one save, not one per
        // queued id.
        expect(schedule).toHaveBeenCalledTimes(1)
    })

    test('a mark made after uninstall is queued again, not dropped, until the next install', () => {
        const trackerA = makeTracker([])
        const scheduleA = vi.fn()
        installCharacterSaveMarks({ tracker: trackerA, schedule: scheduleA })
        uninstallCharacterSaveMarks()

        markCharacterForSave('post-uninstall')
        expect(trackerA.character).toEqual([]) // not written to the old, now-uninstalled tracker
        expect(scheduleA).not.toHaveBeenCalled()

        const trackerB = makeTracker([])
        const scheduleB = vi.fn()
        installCharacterSaveMarks({ tracker: trackerB, schedule: scheduleB })

        expect(trackerB.character).toEqual(['post-uninstall'])
        expect(scheduleB).toHaveBeenCalledTimes(1)
    })

    test('re-installing (swapping the scheduler) with an already-empty queue does not spuriously call the new schedule', () => {
        const tracker = makeTracker([])
        const scheduleA = vi.fn()
        installCharacterSaveMarks({ tracker, schedule: scheduleA })

        const scheduleB = vi.fn()
        installCharacterSaveMarks({ tracker, schedule: scheduleB })

        expect(scheduleB).not.toHaveBeenCalled()
    })
})

describe('markCharacterForSave — net-signal counters (CHORE-205 counter experiment)', () => {
    function handleOf(): NetSignalHandle | undefined {
        return (globalThis as { __risuNetSignals?: NetSignalHandle }).__risuNetSignals
    }

    function enable(on: boolean): void {
        localStorage.setItem('risu-measure-savepass', on ? 'on' : 'off')
        resetNetSignalsForTest()
        ensureInstalled(() => null)
    }

    afterEach(() => {
        localStorage.clear()
        resetNetSignalsForTest()
    })

    test('a mark counts as an api signal both before and after the tracker is installed', () => {
        enable(true)
        markCharacterForSave('a')
        installCharacterSaveMarks({ tracker: makeTracker([]), schedule: vi.fn() })
        markCharacterForSave('a')
        markCharacterForSave('b')
        expect(handleOf()?.signals('a')?.api.n).toBe(2)
        expect(handleOf()?.signals('b')?.api.n).toBe(1)
    })

    test('falsy and unusable ids are not counted', () => {
        enable(true)
        installCharacterSaveMarks({ tracker: makeTracker([]), schedule: vi.fn() })
        markCharacterForSave(undefined)
        markCharacterForSave('')
        markCharacterForSave(0 as unknown as string)
        markCharacterForSave(Infinity)
        expect(handleOf()?.dump().perChar).toEqual([])
    })

    // Compatibility guard: passes with the switch on and off; it fails if the hook alters the tracker, the queue or the schedule.
    test.each([true, false])('the tracker, the queue and the schedule are identical with the switch %s', (on) => {
        enable(on)
        markCharacterForSave('queued')
        const tracker = makeTracker(['front'])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })
        markCharacterForSave('b')
        markCharacterForSave('b')
        expect(tracker.character).toEqual(['front', 'queued', 'b'])
        expect(schedule).toHaveBeenCalledTimes(3)
        expect(handleOf() !== undefined).toBe(on)
    })
})

describe('markDbWrite (the explicit write hook\'s sink)', () => {
    // T30: a usable numeric chaId is appended raw, as the tracker holds ids at runtime, not coerced to a string.
    test('T30: a character with a numeric chaId is marked, raw, as the tracker holds ids at runtime', () => {
        const tracker = makeTracker([])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        markDbWrite({ kind: 'owner', id: 7 })
        markDbWrite({ kind: 'placed', id: 8 })

        expect(tracker.character as unknown[]).toEqual([7, 8])
        expect(schedule).toHaveBeenCalledTimes(2)
    })

    test('an unusable id marks no character but still schedules once', () => {
        const tracker = makeTracker(['front'])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        markDbWrite({ kind: 'placed', id: undefined })
        markDbWrite({ kind: 'owner', id: '' })
        markDbWrite({ kind: 'owner', id: Number.NaN })

        expect(tracker.character).toEqual(['front'])
        expect(schedule).toHaveBeenCalledTimes(3)
    })

    test('a numeric 0 or -0 id marks no character but still schedules once each', () => {
        const tracker = makeTracker(['front'])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        markDbWrite({ kind: 'owner', id: 0 })
        markDbWrite({ kind: 'placed', id: -0 })
        markDbWrite({ kind: 'fallback', cause: 'error', id: 0 })

        expect(tracker.character).toEqual(['front'])
        expect(schedule).toHaveBeenCalledTimes(3)
    })

    test('a reserved string id is a legal store2 handle: it is appended, as markCharacterForSave appends it', () => {
        const tracker = makeTracker(['front'])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        markDbWrite({ kind: 'fallback', cause: 'error', id: 'config' })

        expect(tracker.character).toEqual(['front', 'config'])
        expect(schedule).toHaveBeenCalledTimes(1)
    })

    test('an oversized string id is a legal store2 handle: it is appended, as markCharacterForSave appends it', () => {
        const tracker = makeTracker(['front'])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })
        const oversized = 'x'.repeat(300)

        markDbWrite({ kind: 'owner', id: oversized })

        expect(tracker.character).toEqual(['front', oversized])
        expect(schedule).toHaveBeenCalledTimes(1)
    })

    test('a malformed string id (a lone surrogate) is a legal store2 handle: it is appended, as markCharacterForSave appends it', () => {
        const tracker = makeTracker(['front'])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })
        const malformed = 'a\uD800b'

        markDbWrite({ kind: 'placed', id: malformed })

        expect(tracker.character).toEqual(['front', malformed])
        expect(schedule).toHaveBeenCalledTimes(1)
    })

    test('markCharacterForSave and markDbWrite accept and refuse the same ids', () => {
        const ids: unknown[] = ['config', 'x'.repeat(300), 'a\uD800b', 'a', 7, 0, -0, Number.NaN, Infinity, '', undefined, null, {}]
        for (const id of ids) {
            const viaApi = makeTracker([])
            installCharacterSaveMarks({ tracker: viaApi, schedule: vi.fn() })
            markCharacterForSave(id)
            const viaHook = makeTracker([])
            installCharacterSaveMarks({ tracker: viaHook, schedule: vi.fn() })
            markDbWrite({ kind: 'placed', id })
            expect(viaHook.character, String(id)).toEqual(viaApi.character)
        }
    })

    test('an id already present is not appended twice, and the front stays the front', () => {
        const tracker = makeTracker(['front', 'b'])
        installCharacterSaveMarks({ tracker, schedule: vi.fn() })

        markDbWrite({ kind: 'owner', id: 'b' })
        markDbWrite({ kind: 'owner', id: 'c' })

        expect(tracker.character).toEqual(['front', 'b', 'c'])
    })

    test.each([
        ['botPresets', 'botPreset'],
        ['botPresetsId', 'botPreset'],
        ['modules', 'modules'],
        ['loadouts', 'loadouts'],
        ['plugins', 'plugins'],
        ['pluginCustomStorage', 'pluginCustomStorage'],
    ] as const)('a write under db.%s sets the %s flag', (key, flag) => {
        const tracker = makeTracker([])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        markDbWrite({ kind: 'setting', key })

        expect(tracker[flag]).toBe(true)
        expect(schedule).toHaveBeenCalledTimes(1)
    })

    test('a write under any other db key sets no flag (the root block is encoded by every pass) and schedules', () => {
        const tracker = makeTracker([])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        markDbWrite({ kind: 'setting', key: 'theme' })

        expect([tracker.botPreset, tracker.modules, tracker.loadouts, tracker.plugins, tracker.pluginCustomStorage]).toEqual([false, false, false, false, false])
        expect(schedule).toHaveBeenCalledTimes(1)
    })

    test('replacing db marks every settings block; other root writes only schedule', () => {
        const tracker = makeTracker([])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        markDbWrite({ kind: 'root', prop: 'other' })
        expect([tracker.botPreset, tracker.modules, tracker.loadouts, tracker.plugins, tracker.pluginCustomStorage]).toEqual([false, false, false, false, false])

        markDbWrite({ kind: 'root', prop: 'db' })
        expect([tracker.botPreset, tracker.modules, tracker.loadouts, tracker.plugins, tracker.pluginCustomStorage]).toEqual([true, true, true, true, true])
        expect(schedule).toHaveBeenCalledTimes(2)
    })

    test('list shape, whole-list and fallback marks schedule; a fallback appends the selected id when it is usable', () => {
        const tracker = makeTracker([])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        markDbWrite({ kind: 'listShape', prop: '1' })
        markDbWrite({ kind: 'listWhole' })
        markDbWrite({ kind: 'fallback', cause: 'noCharId' })
        expect(tracker.character).toEqual([])
        markDbWrite({ kind: 'fallback', cause: 'error', id: 'selected' })

        expect(tracker.character).toEqual(['selected'])
        expect(schedule).toHaveBeenCalledTimes(4)
    })

    test('before the first install nothing is applied and nothing is queued (the base page has no marks then either)', () => {
        markDbWrite({ kind: 'owner', id: 'early' })
        markDbWrite({ kind: 'setting', key: 'modules' })
        const tracker = makeTracker([])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        expect(tracker.character).toEqual([])
        expect(tracker.modules).toBe(false)
        expect(schedule).not.toHaveBeenCalled()
    })

    test('after an install, a mark made while nothing is installed is queued and drained by the next install', () => {
        installCharacterSaveMarks({ tracker: makeTracker([]), schedule: vi.fn() })
        uninstallCharacterSaveMarks()

        markDbWrite({ kind: 'owner', id: 'late' })
        markDbWrite({ kind: 'setting', key: 'plugins' })
        const tracker = makeTracker(['front'])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        expect(tracker.character).toEqual(['front', 'late'])
        expect(tracker.plugins).toBe(true)
        expect(schedule).toHaveBeenCalledTimes(1)
    })
})

// The kind a mark schedules with: `judged` when a value verdict (a character's content verdict or the front verdict) sees
// the change, `content` otherwise. An absent kind is `content`.
describe('mark kinds (MC-2293)', () => {
    test.each([
        ['an owner mark with a markable id', { kind: 'owner', id: 'a' }, 'judged'],
        ['a placed mark with a markable id', { kind: 'placed', id: 'a' }, 'judged'],
        ['a setting other than modules', { kind: 'setting', key: 'username' }, 'judged'],
        ['a setting that sets a tracker flag', { kind: 'setting', key: 'botPresets' }, 'judged'],
        ['the modules setting', { kind: 'setting', key: 'modules' }, 'content'],
        ['a list shape change', { kind: 'listShape', prop: '1' }, 'judged'],
        ['a whole-list replacement', { kind: 'listWhole' }, 'judged'],
        ['a root replacement', { kind: 'root', prop: 'db' }, 'content'],
        ['another root write', { kind: 'root', prop: 'other' }, 'content'],
        ['a fallback with a usable selected id', { kind: 'fallback', cause: 'error', id: 'selected' }, 'content'],
        ['a fallback with no id', { kind: 'fallback', cause: 'noCharId' }, 'content'],
    ] as const)('K1 %s schedules as %s', (_label, mark, kind) => {
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker: makeTracker([]), schedule })

        markDbWrite(mark)

        expect(schedule).toHaveBeenCalledTimes(1)
        expect(schedule).toHaveBeenCalledWith(kind)
    })

    test('K2 markCharacterForSave schedules as judged', () => {
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker: makeTracker([]), schedule })

        markCharacterForSave('a')

        expect(schedule).toHaveBeenCalledWith('judged')
    })

    test('K3 the install drain schedules with no kind, which counts as content', () => {
        markCharacterForSave('early')
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker: makeTracker([]), schedule })

        expect(schedule).toHaveBeenCalledTimes(1)
        expect(schedule).toHaveBeenCalledWith()
    })

    test.each([
        ['an owner mark with the refused id 0', { kind: 'owner', id: 0 }],
        ['an owner mark with an empty id', { kind: 'owner', id: '' }],
        ['a placed mark with the refused id 0', { kind: 'placed', id: 0 }],
        ['a placed mark with an empty id', { kind: 'placed', id: '' }],
        ['a placed mark with a value that is no id', { kind: 'placed', id: undefined }],
    ] as const)('K4/K5 %s names no tracked character, so it is content', (_label, mark) => {
        const tracker = makeTracker(['front'])
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        markDbWrite(mark)

        expect(tracker.character).toEqual(['front'])
        expect(schedule).toHaveBeenCalledWith('content')
    })
})

describe('save evidence ledger', () => {
    test('a view note records view, and a content note overwrites it in either order', () => {
        const tracker = makeTracker()
        noteEvidence(tracker, 'a', 'view')
        expect(tracker.evidence?.get('a')).toBe('view')
        noteEvidence(tracker, 'a', 'content')
        expect(tracker.evidence?.get('a')).toBe('content')
        noteEvidence(tracker, 'a', 'view')
        expect(tracker.evidence?.get('a')).toBe('content')
        noteEvidence(tracker, 'b', 'content')
        noteEvidence(tracker, 'b', 'view')
        expect(tracker.evidence?.get('b')).toBe('content')
    })

    test('the key is the id as a string, so a numeric id and its text share one entry', () => {
        const tracker = makeTracker()
        noteEvidence(tracker, 7, 'view')
        noteEvidence(tracker, '7', 'content')
        expect([...tracker.evidence!]).toEqual([['7', 'content']])
    })

    test('appendIfAbsent records content by default and the given evidence when named, an id already present included', () => {
        const tracker = makeTracker(['front'])
        appendIfAbsent(tracker, 'front')
        appendIfAbsent(tracker, 'b', 'view')
        expect(tracker.character).toEqual(['front', 'b'])
        expect(tracker.evidence?.get('front')).toBe('content')
        expect(tracker.evidence?.get('b')).toBe('view')
    })

    test('markCharacterForSave, the install drain and an owner mark without view are content', () => {
        markCharacterForSave('early')
        const tracker = makeTracker()
        installCharacterSaveMarks({ tracker, schedule: vi.fn() })
        expect(tracker.evidence?.get('early')).toBe('content')
        markCharacterForSave('direct')
        markDbWrite({ kind: 'owner', id: 'owned' })
        expect(tracker.evidence?.get('direct')).toBe('content')
        expect(tracker.evidence?.get('owned')).toBe('content')
        expect(tracker.evidenceTainted).toBeUndefined()
    })

    test('an owner mark with view records view without tainting, and a later content mark wins', () => {
        const tracker = makeTracker()
        installCharacterSaveMarks({ tracker, schedule: vi.fn() })
        markDbWrite({ kind: 'owner', id: 'a', view: true })
        expect(tracker.evidence?.get('a')).toBe('view')
        expect(tracker.evidenceTainted).toBeUndefined()
        markDbWrite({ kind: 'owner', id: 'a' })
        expect(tracker.evidence?.get('a')).toBe('content')
        markDbWrite({ kind: 'owner', id: 'a', view: true })
        expect(tracker.evidence?.get('a')).toBe('content')
    })

    test.each([
        ['a placed mark', { kind: 'placed', id: 'p' }],
        ['a list shape mark', { kind: 'listShape', prop: '0' }],
        ['a whole list mark', { kind: 'listWhole' }],
        ['a root mark', { kind: 'root', prop: 'db' }],
        ['a fallback mark', { kind: 'fallback', cause: 'error' }],
        ['an owner mark with a refused id', { kind: 'owner', id: 0, view: true }],
        ['a placed mark with a refused id', { kind: 'placed', id: '' }],
    ] as const)('%s taints the snapshot', (_label, mark) => {
        const tracker = makeTracker()
        installCharacterSaveMarks({ tracker, schedule: vi.fn() })
        markDbWrite(mark)
        expect(tracker.evidenceTainted).toBe(true)
    })

    test('a settings mark does not taint', () => {
        const tracker = makeTracker()
        installCharacterSaveMarks({ tracker, schedule: vi.fn() })
        markDbWrite({ kind: 'setting', key: 'modules' })
        expect(tracker.evidenceTainted).toBeUndefined()
    })

    test('a taint requested before an install is handed to the tracker the install receives, once', () => {
        taintViewEvidence()
        const first = makeTracker()
        installCharacterSaveMarks({ tracker: first, schedule: vi.fn() })
        expect(first.evidenceTainted).toBe(true)
        const second = makeTracker()
        installCharacterSaveMarks({ tracker: second, schedule: vi.fn() })
        expect(second.evidenceTainted).toBeUndefined()
    })

    test('a taint with a tracker installed lands on that tracker', () => {
        const tracker = makeTracker()
        installCharacterSaveMarks({ tracker, schedule: vi.fn() })
        taintViewEvidence()
        expect(tracker.evidenceTainted).toBe(true)
    })

    test('a taint queued before an install is dropped by the test reset', () => {
        taintViewEvidence()
        resetCharacterSaveMarksForTest()
        const tracker = makeTracker()
        installCharacterSaveMarks({ tracker, schedule: vi.fn() })
        expect(tracker.evidenceTainted).toBeUndefined()
    })
})


describe('markDbWrite: a tail placement judged at mark time against the held probe', () => {
    function installed(): toSaveType {
        const tracker = makeTracker()
        installCharacterSaveMarks({ tracker, schedule: vi.fn() })
        return tracker
    }

    test('U2 a probe answering "not held" leaves the window untainted and the id marked content', () => {
        const tracker = installed()
        const asked: string[] = []
        setHeldChaIdProbe((id) => { asked.push(id); return false })
        markDbWrite({ kind: 'placed', id: 'x', tail: true })
        expect(tracker.evidenceTainted).not.toBe(true)
        expect(tracker.character).toEqual(['x'])
        expect(tracker.evidence?.get('x')).toBe('content')
        expect(asked).toEqual(['x'])
    })

    test('U2 a numeric id is asked as its string', () => {
        installed()
        const asked: string[] = []
        setHeldChaIdProbe((id) => { asked.push(id); return false })
        markDbWrite({ kind: 'placed', id: 7, tail: true })
        expect(asked).toEqual(['7'])
    })

    test('U2 a probe answering "held" taints and still marks the id', () => {
        const tracker = installed()
        setHeldChaIdProbe(() => true)
        markDbWrite({ kind: 'placed', id: 'x', tail: true })
        expect(tracker.evidenceTainted).toBe(true)
        expect(tracker.character).toEqual(['x'])
    })

    test('U2 no probe set taints (fail closed)', () => {
        const tracker = installed()
        markDbWrite({ kind: 'placed', id: 'x', tail: true })
        expect(tracker.evidenceTainted).toBe(true)
    })

    test('U2 a placement without the tail flag taints whatever the probe says', () => {
        const tracker = installed()
        setHeldChaIdProbe(() => false)
        markDbWrite({ kind: 'placed', id: 'x' })
        expect(tracker.evidenceTainted).toBe(true)
    })

    test('U2 a throwing probe does not throw, taints and keeps the content mark', () => {
        const tracker = installed()
        setHeldChaIdProbe(() => { throw new Error('probe failed') })
        expect(() => markDbWrite({ kind: 'placed', id: 'x', tail: true })).not.toThrow()
        expect(tracker.evidenceTainted).toBe(true)
        expect(tracker.character).toEqual(['x'])
    })

    test.each([[0], [''], [undefined]])('U2 a refused id %j taints at the tail even when the probe says "not held" and marks no character', (id) => {
        const tracker = installed()
        const probe = vi.fn(() => false)
        setHeldChaIdProbe(probe)
        markDbWrite({ kind: 'placed', id, tail: true })
        expect(tracker.evidenceTainted).toBe(true)
        expect(tracker.character).toEqual([])
        expect(probe).not.toHaveBeenCalled()
    })

    test('U2 a tail mark made while uninstalled (after a first install) taints the next installed tracker', () => {
        installed()
        setHeldChaIdProbe(() => false)
        uninstallCharacterSaveMarks()
        markDbWrite({ kind: 'placed', id: 'x', tail: true })
        const next = installed()
        expect(next.evidenceTainted).toBe(true)
    })

    test('U2 the test reset clears the probe', () => {
        installed()
        setHeldChaIdProbe(() => false)
        resetCharacterSaveMarksForTest()
        const tracker = installed()
        markDbWrite({ kind: 'placed', id: 'x', tail: true })
        expect(tracker.evidenceTainted).toBe(true)
    })

    test('U2 setHeldChaIdProbe(null) clears the probe', () => {
        const tracker = installed()
        setHeldChaIdProbe(() => false)
        setHeldChaIdProbe(null)
        markDbWrite({ kind: 'placed', id: 'x', tail: true })
        expect(tracker.evidenceTainted).toBe(true)
    })
})
