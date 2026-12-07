// @vitest-environment jsdom
// The visit collector (dbWriteVisit) is fed by the write hook's sink wrapper. These tests pin what it collects per kind
// of write, what it ignores, that the save sink still receives every mark in the same order, and its slot rules.
import { flushSync } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'

// The parser's module-level effect reads selIdState while the stores module is still initialising; these tests never parse.
vi.mock('../../parser/parser.svelte', () => ({
    hasher: vi.fn((s: string) => s),
    risuChatParser: vi.fn((text: string) => text ?? ''),
    assetRegex: /{{asset:[^}]+}}/g,
}))
vi.mock('../../parser/chatML', () => ({ parseChatML: vi.fn(() => []) }))

import { DBState } from '../../stores.svelte'
import { presetFromWorkingSettings, type Database, type WorkingPresetSource } from '../database.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from '../characterSaveMarks'
import type { DbWriteMark, SaveMarkKind } from '../characterSaveMarks'
import { describeDbWriteMark, installDbWriteHook, uninstallDbWriteHook, withQuietCharacterInstall, withQuietPresetSlotWrite } from '../dbWriteHook'
import { resetPresetSlotSyncForTests, syncActivePresetSlot, watchActivePreset } from '../presetSlotSync.svelte'
import { startDbWriteVisit } from '../dbWriteVisit'
import type { DbWriteVisit } from '../dbWriteVisit'
import type { toSaveType } from '../risuSave'

type Plain = Record<string, unknown>

const db = (): Plain => DBState.db as unknown as Plain
const asWorking = (value: Plain): WorkingPresetSource => value as unknown as WorkingPresetSource

function workingOf(): Plain {
    return {
        apiType: 'a', mainPrompt: 'm0', jailbreak: 'j0', globalNote: 'g0', temperature: 70, top_p: 0.9, top_k: 5,
        maxContext: 4000, maxResponse: 300, aiModel: 'model', subModel: 'sub', ooba: { a: 1 }, presetRegex: [],
        reasoningEffort: 1, thinkingType: 'budget', verbosity: 1,
        doNotChangeSeperateModels: false, doNotChangeFallbackModels: false, disableSeperateParameterChangeOnPresetChange: false,
        presetFieldLocks: [],
        modules: [], loadouts: [], plugins: [], pluginCustomStorage: {}, characters: [],
    }
}

function presetDb(): Plain {
    const working = workingOf()
    const first = { ...presetFromWorkingSettings(asWorking(working), 'A', ''), id: 'id-a' }
    const second = { ...presetFromWorkingSettings(asWorking(working), 'B', ''), id: 'id-b', mainPrompt: 'second' }
    return { ...working, botPresets: [first, second], botPresetsId: 0 }
}

function plainDb(): Plain {
    return {
        modules: [], loadouts: [], plugins: [], pluginCustomStorage: {}, num: 1, text: 's', list: [1, 2, 3], obj: { n: 1 }, deep: { x: { y: 1 } },
        characters: [{ chaId: 'c0', name: 'Char', chatPage: 0, chats: [{ id: 'chat0', message: [{ role: 'char', data: 'hello' }] }] }],
    }
}

let stopWatch: (() => void) | null = null
let visit: DbWriteVisit | null = null

afterEach(() => {
    visit?.end()
    visit = null
    stopWatch?.()
    stopWatch = null
    uninstallDbWriteHook()
    resetCharacterSaveMarksForTest()
    resetPresetSlotSyncForTests()
})

/** Installs the hook over the real DBState with a recording sink and puts `content` in as the db. */
function setup(content: Plain, sink?: (mark: DbWriteMark) => void): DbWriteMark[] {
    const marks: DbWriteMark[] = []
    installDbWriteHook(DBState, {
        sink: (mark) => { marks.push(mark); sink?.(mark) },
        onError: () => {},
        selectedChaId: () => undefined,
    })
    DBState.db = content as unknown as Database
    return marks
}

function begin(): DbWriteVisit {
    const started = startDbWriteVisit()
    if (started === null) {
        throw new Error('the hook is not live')
    }
    visit = started
    return started
}

const keysOf = (v: DbWriteVisit) => [...v.keys].sort()

describe('the tap collects one top-level key per kind of write', () => {
    const cases: Array<[string, () => void, string[]]> = [
        ['D1 primitive set', () => { db().num = 2 }, ['num']],
        ['D1 nested set', () => { (db().obj as Plain).n = 2 }, ['obj']],
        ['D1 deeply nested set', () => { ((db().deep as Plain).x as Plain).y = 2 }, ['deep']],
        ['D1 push', () => { (db().list as number[]).push(4) }, ['list']],
        ['D1 splice', () => { (db().list as number[]).splice(0, 1) }, ['list']],
        ['D1 length = 0', () => { (db().list as number[]).length = 0 }, ['list']],
        ['D1 delete', () => { delete db().num }, ['num']],
        ['D1 key addition', () => { db().added = 1 }, ['added']],
        ['D1 Object.assign', () => { Object.assign(db(), { num: 5, text: 't' }) }, ['num', 'text']],
        ['D1 whole-value replacement', () => { db().obj = { n: 9 } }, ['obj']],
        ['D1 $state.snapshot replacement', () => { db().obj = $state.snapshot(db().obj) }, ['obj']],
    ]
    for (const [name, mutate, expected] of cases) {
        test(name, () => {
            setup(plainDb())
            // Read once so the nested proxies are linked, as a page that rendered the value would have.
            JSON.stringify($state.snapshot(DBState.db))
            const v = begin()
            mutate()
            flushSync()
            expect(keysOf(v)).toEqual(expected)
            expect(v.unclassified).toBe(false)
        })
    }
})

describe('what the tap ignores or cannot classify', () => {
    test('D2 a replaced db is unclassified', () => {
        setup(plainDb())
        const v = begin()
        DBState.db = plainDb() as unknown as Database
        expect(v.unclassified).toBe(true)
    })

    test('D2 character writes, list writes and a quiet install add no key and classify nothing', () => {
        setup(plainDb())
        const characters = db().characters as Plain[]
        const v = begin()
        characters[0].name = 'renamed'
        ;((characters[0].chats as Plain[])[0].message as Plain[])[0].data = 'edited'
        characters.push({ chaId: 'c1', name: 'Other', chatPage: 0, chats: [] })
        const resident = characters[1]
        withQuietCharacterInstall(() => { characters[1] = resident })
        flushSync()
        expect(keysOf(v)).toEqual([])
        expect(v.unclassified).toBe(false)
    })

    test('D2 a write under a character that never had a usable id adds no key and classifies nothing', () => {
        setup(plainDb())
        const characters = db().characters as Plain[]
        characters.push({ name: 'no id', chatPage: 0, chats: [] })
        const v = begin()
        characters[1].name = 'still no id'
        flushSync()
        expect(keysOf(v)).toEqual([])
        expect(v.unclassified).toBe(false)
    })

    test('D2 a sink that throws marks the visit unclassified', () => {
        let armed = false
        let thrown = false
        setup(plainDb(), () => {
            if (armed && !thrown) {
                thrown = true
                throw new Error('sink failure')
            }
        })
        const v = begin()
        armed = true
        db().num = 2
        expect(thrown).toBe(true)
        expect(v.unclassified).toBe(true)
    })
})

describe('the quiet preset slot copy', () => {
    test('D3 the slot sync adds the working-field key and no botPresets key', () => {
        setup(presetDb())
        stopWatch = $effect.root(() => { watchActivePreset() })
        flushSync()
        const v = begin()
        db().temperature = 80
        syncActivePresetSlot()
        flushSync()
        expect(((db().botPresets as Plain[])[0]).temperature).toBe(80)
        expect(keysOf(v)).toEqual(['temperature'])
    })

    test('D3 inside a quiet scope a working-field write still marks and a slot write does not', () => {
        setup(presetDb())
        const v = begin()
        withQuietPresetSlotWrite(() => {
            db().temperature = 81
            ;((db().botPresets as Plain[])[0]).temperature = 81
        })
        expect(keysOf(v)).toEqual(['temperature'])
    })

    test('D3 a slot write outside the scope marks botPresets', () => {
        setup(presetDb())
        const v = begin()
        ;((db().botPresets as Plain[])[1]).name = 'renamed'
        expect(keysOf(v)).toEqual(['botPresets'])
    })
})

describe('the save sink is unchanged by an active visit', () => {
    function drive() {
        const db0 = db()
        const characters = db0.characters as Plain[]
        db0.num = 2
        ;(db0.obj as Plain).n = 3
        ;(db0.list as number[]).push(9)
        delete db0.text
        characters[0].name = 'renamed'
        characters.push({ chaId: 'c2', name: 'New', chatPage: 0, chats: [] })
        withQuietCharacterInstall(() => { characters[1] = characters[1] })
        db0.obj = { n: 4 }
        DBState.db = plainDb() as unknown as Database
        ;(db().num as number) += 1
    }

    test('D-W the sink receives the same marks in the same order with and without a visit, tap first', () => {
        const without = setup(plainDb())
        JSON.stringify($state.snapshot(DBState.db))
        without.length = 0
        drive()
        flushSync()
        const baseline = without.map(describeDbWriteMark)
        expect(baseline.length).toBeGreaterThan(5)
        uninstallDbWriteHook()

        let active: DbWriteVisit | null = null
        const tapFirst: boolean[] = []
        const withVisit = setup(plainDb(), (mark) => {
            // The tap runs before the target sink: a setting key is already collected when the sink sees its mark.
            if (mark.kind === 'setting' && active !== null) {
                tapFirst.push(active.keys.has(mark.key))
            }
        })
        JSON.stringify($state.snapshot(DBState.db))
        withVisit.length = 0
        active = begin()
        drive()
        flushSync()
        expect(withVisit.map(describeDbWriteMark)).toEqual(baseline)
        expect(tapFirst.length).toBeGreaterThan(0)
        expect(tapFirst.every(Boolean)).toBe(true)
    })

    test('D-W the default sink still schedules the same saves with and without a visit', () => {
        const schedulesOf = (withVisit: boolean): Array<SaveMarkKind | undefined> => {
            resetCharacterSaveMarksForTest()
            const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
            const scheduled: Array<SaveMarkKind | undefined> = []
            installDbWriteHook(DBState, { onError: () => {}, selectedChaId: () => undefined })
            DBState.db = plainDb() as unknown as Database
            installCharacterSaveMarks({ tracker, schedule: (kind) => { scheduled.push(kind) } })
            JSON.stringify($state.snapshot(DBState.db))
            scheduled.length = 0
            if (withVisit) {
                begin()
            }
            db().num = 2
            ;(db().obj as Plain).n = 3
            ;((db().characters as Plain[])[0]).name = 'renamed'
            flushSync()
            visit?.end()
            visit = null
            uninstallDbWriteHook()
            return scheduled
        }
        const idle = schedulesOf(false)
        expect(idle.length).toBeGreaterThan(0)
        expect(schedulesOf(true)).toEqual(idle)
    })
})

describe('the visit slot', () => {
    test('D4 start returns null when the hook is not live', () => {
        setup(plainDb())
        uninstallDbWriteHook()
        expect(startDbWriteVisit()).toBeNull()
    })

    test('D4 a second start replaces the first and the replaced end() leaves the new visit running', () => {
        setup(plainDb())
        const first = begin()
        const second = begin()
        db().num = 2
        expect(keysOf(first)).toEqual([])
        expect(keysOf(second)).toEqual(['num'])
        first.end()
        db().text = 'x'
        expect(keysOf(second)).toEqual(['num', 'text'])
    })

    test('D4 end() is idempotent and stops collecting; the slot is empty afterwards', () => {
        setup(plainDb())
        const v = begin()
        db().num = 2
        v.end()
        v.end()
        db().text = 'x'
        DBState.db = plainDb() as unknown as Database
        expect(keysOf(v)).toEqual(['num'])
        expect(v.unclassified).toBe(false)
    })
})
