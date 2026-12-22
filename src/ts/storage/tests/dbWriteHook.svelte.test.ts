// @vitest-environment jsdom
// The explicit write hook on its own and on the real DBState. Probe groups:
// - hook reads leave Svelte reactivity as on the stock proxy (deletes of absent keys, foreign state values,
//   read-only properties, freezing), checked against the raw `$state` root and, for literal values, against what
//   unpatched Svelte 5.61.1 produces;
// - the list rule and spread rule (a held reference after a spread clone, a deep move, a foreign character);
// - the real `DBState` with the real change effects and save scheduler: identity, owner by identity after a splice,
//   rename, spread clone, same value, snapshots, deletes, moves and `$state` over a db object.
import { describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { DBState, selectedCharID, selIdState } from '../../stores.svelte'
import { describeDbWriteMark, installDbWriteHook, isDbWriteHookLive, isStaticsNodeTracked, ownersOf, uninstallDbWriteHook } from '../dbWriteHook'
import * as staticsSignalModule from '../staticsWriteSignal'
import { installCharacterSaveMarks, markCharacterForSave, markDbWrite, resetCharacterSaveMarksForTest, WHOLE } from '../characterSaveMarks'
import { createRunSubject, createSendSubject, writeAt } from '../../process/chatOrigin'
import { existingRecordOf } from '../svelteStatePatch'
import type { DbWriteMark } from '../characterSaveMarks'
import { makeDb, startMiniPage } from './dbWriteMarksMiniPage.svelte'

// The parser's module-level effect reads selIdState while the stores module is still initialising; these tests never parse.
vi.mock('../../parser/parser.svelte', () => ({
    hasher: vi.fn((s: string) => s),
    risuChatParser: vi.fn((text: string) => text ?? ''),
    assetRegex: /{{asset:[^}]+}}/g,
}))
vi.mock('../../parser/chatML', () => ({ parseChatML: vi.fn(() => []) }))

// Every mark the hook reports, as text (`char:<id>`, `newChar:<id>`, `top:<key>`, ...).
const hits: string[] = []
function wrap<T extends object>(root: T): T {
    return installDbWriteHook(root, {
        sink: (mark) => { hits.push(describeDbWriteMark(mark)) },
        onError: (error) => { hits.push('sink:' + String(error)) },
        selectedChaId: () => undefined,
    })
}
// The real DBState with the real sink: marks land in the page's tracker and scheduler.
function installOnDBState() {
    installDbWriteHook(DBState, {
        sink: (mark) => { hits.push(describeDbWriteMark(mark)); markDbWrite(mark) },
        onError: (error) => { hits.push('sink:' + String(error)) },
        selectedChaId: () => undefined,
    })
}

// Each reactivity case runs the raw $state (base) and the hooked root and asserts parity.
function setup(hooked: boolean) {
    const raw = $state({ db: { characters: [{ chaId: 'cA', chats: [{ id: 'A0', note: 'n' }] as Record<string, unknown>[] }, { chaId: 'cB', chats: [] as Record<string, unknown>[] }] } })
    return (hooked ? wrap(raw) : raw) as typeof raw
}

function delAbsentReruns(hooked: boolean, readFirst: boolean): number {
    const root = setup(hooked)
    if (readFirst) void (root.db.characters[0].chats[0] as Record<string, unknown>).absentKey
    let runs = 0
    const stop = $effect.root(() => { $effect(() => { runs++; void Object.keys(root.db.characters[0].chats[0]) }) })
    flushSync()
    const r0 = runs
    delete (root.db.characters[0].chats[0] as Record<string, unknown>).absentKey
    flushSync()
    stop()
    return runs - r0
}
function delInDerived(hooked: boolean): string {
    const root = setup(hooked)
    let err = 'none'
    const stop = $effect.root(() => {
        const d = $derived.by(() => {
            try { delete (root.db.characters[0].chats[0] as Record<string, unknown>).absentKey2 } catch (e) { err = String((e as Error).message).slice(0, 40) }
            return 1
        })
        $effect(() => { void d })
    })
    flushSync()
    stop()
    return err
}
function foreign(hooked: boolean) {
    const root = setup(hooked)
    const innerBefore = root.db.characters[0].chats
    const local = $state({ inner: innerBefore, other: 0 }) as Record<string, unknown>
    let runs = 0
    const stop = $effect.root(() => { $effect(() => { runs++; (root.db.characters[0] as Record<string, unknown>).extra = local }) })
    flushSync()
    const r0 = runs
    local.other = 1
    flushSync()
    local.added = 2
    flushSync()
    stop()
    return { reruns: runs - r0, innerKept: local.inner === innerBefore }
}
function readOnlyNested(hooked: boolean): string {
    const root = setup(hooked)
    const obj = {} as Record<string, unknown>
    Object.defineProperty(obj, 'ro', { value: root.db.characters[0].chats, writable: false, enumerable: true, configurable: true })
    try { (root.db.characters[1] as Record<string, unknown>).extra = obj; return 'ok' } catch (e) { return 'threw:' + String((e as Error).message).slice(0, 40) }
}

describe('F1 hook reads leave Svelte reactivity unchanged', () => {
    it('DELABSENT: delete of an absent key reruns an ownKeys reader exactly as the raw proxy', () => {
        const base = delAbsentReruns(false, false), hook = delAbsentReruns(true, false)
        expect(hook).toBe(base)
    })
    it('DELABSENT-read: the same after the absent key was read once (source exists)', () => {
        const base = delAbsentReruns(false, true), hook = delAbsentReruns(true, true)
        expect(hook).toBe(base)
    })
    it('DELDERIVED: delete of an absent key inside $derived throws exactly as on the raw proxy', () => {
        const base = delInDerived(false), hook = delInDerived(true)
        expect(hook).toBe(base)
    })
    it('FOREIGN: assigning a foreign $state value adds no dependency and does not mutate it', () => {
        const base = foreign(false), hook = foreign(true)
        expect(hook).toEqual(base)
    })
    it('RONESTED: a non-writable own property holding a db object does not make the write throw', () => {
        const base = readOnlyNested(false), hook = readOnlyNested(true)
        expect(hook).toBe(base)
    })
})

describe('F2 seen check before fill', () => {
    it('T6: a character that is already a $state proxy, assigned into a list slot, is marked by id', () => {
        const root = setup(true)
        void root.db.characters[0]; void root.db.characters[1]
        const foreignChar = $state({ chaId: 'cF', chats: [] as Record<string, unknown>[] })
        hits.length = 0
        root.db.characters[1] = foreignChar
        const got = [...hits]
        expect(got).toContain('newChar:cF')
    })
    it('T5-guard: a splice shift of seen elements marks no id', () => {
        const root = setup(true)
        void root.db.characters[0]; void root.db.characters[1]
        hits.length = 0
        root.db.characters.splice(0, 1)
        const got = [...hits]
        expect(got.filter((h) => h.startsWith('newChar:'))).toEqual([])
    })
})

describe('E5 preventExtensions', () => {
    it('FREEZE: a refused freeze leaves the wrapper readable (keys, JSON) as the raw proxy', () => {
        const res = (hooked: boolean) => {
            const root = setup(hooked)
            const c = root.db.characters[0]
            let froze = 'ok'
            try { Object.freeze(c) } catch (e) { froze = 'threw' }
            let keys = 'ok'
            try { Object.keys(c); JSON.stringify(c) } catch (e) { keys = 'threw:' + String((e as Error).message).slice(0, 40) }
            return { froze, keys }
        }
        const base = res(false), hook = res(true)
        expect(hook.froze).toBe('threw')
        expect(hook.keys).toBe(base.keys)
    })
})

describe('F1 second delete', () => {
    it('DELTWICE: two deletes of the same absent key rerun an ownKeys reader exactly as the raw proxy', () => {
        const run = (hooked: boolean) => {
            const root = setup(hooked)
            let runs = 0
            const stop = $effect.root(() => { $effect(() => { runs++; void Object.keys(root.db.characters[0].chats[0]) }) })
            flushSync()
            const r0 = runs
            delete (root.db.characters[0].chats[0] as Record<string, unknown>).absentKey3
            flushSync()
            delete (root.db.characters[0].chats[0] as Record<string, unknown>).absentKey3
            flushSync()
            stop()
            return runs - r0
        }
        const base = run(false), hook = run(true)
        expect(hook).toBe(base)
    })
})

// The literal values below were produced by unpatched Svelte 5.61.1, so they pin parity with the stock proxy.
describe('stock-Svelte literals', () => {
    it('LITERALS: hooked results equal the stock base values', () => {
        const twice = () => {
            const root = setup(true)
            let runs = 0
            const stop = $effect.root(() => { $effect(() => { runs++; void Object.keys(root.db.characters[0].chats[0]) }) })
            flushSync()
            const r0 = runs
            delete (root.db.characters[0].chats[0] as Record<string, unknown>).absentKey4
            flushSync()
            delete (root.db.characters[0].chats[0] as Record<string, unknown>).absentKey4
            flushSync()
            stop()
            return runs - r0
        }
        const got = { delAbsent: delAbsentReruns(true, false), delAbsentRead: delAbsentReruns(true, true), derived: delInDerived(true), foreign: foreign(true), ro: readOnlyNested(true), twice: twice() }
        expect(got).toEqual({ delAbsent: 0, delAbsentRead: 1, derived: 'state_unsafe_mutation\nUpdating state ins', foreign: { reruns: 0, innerKept: true }, ro: 'ok', twice: 0 })
    })
})

type Msg = { data: string }
type Chat = { id: string, message: Msg[] }
type Char = { chaId: string, chats: Chat[] }
function setupMoves() {
    const raw = $state({ db: { characters: [
        { chaId: 'cA', chats: [{ id: 'A0', message: [{ data: 'a' }] }] },
        { chaId: 'cB', chats: [] },
    ] as Char[] } })
    return wrap(raw) as typeof raw
}

describe('moves and spread clones', () => {
    it('T4+: a chats array held from A before a spread clone into C marks A and C on push', () => {
        const root = setupMoves()
        const a = root.db.characters[0]
        const aChats = a.chats
        root.db.characters.push({ ...a, chaId: 'cC' })
        hits.length = 0
        aChats.push({ id: 'x', message: [] })
        const got = [...hits]
        expect(got).toContain('char:cA')
        expect(got).toContain('char:cC')
    })
})

describe('failure handling', () => {
    it('NOID-SELECTED: a write under a character with no usable id takes the per-write fallback with the selected id', () => {
        const marks: DbWriteMark[] = []
        const raw = $state({ db: { characters: [{ chats: [{ id: 'x' }] }] } })
        installDbWriteHook(raw, { sink: (mark) => { marks.push(mark) }, selectedChaId: () => 'selected' })
        raw.db.characters[0].chats[0].id = 'y'
        expect(marks).toContainEqual({ kind: 'fallback', cause: 'noCharId', id: 'selected' })
        expect(marks.some((mark) => mark.kind === 'owner')).toBe(false)
    })

    it('SINKFAIL: a sink that throws never fails the write; the failure is reported and a fallback is attempted', () => {
        const errors: unknown[] = []
        const marks: DbWriteMark[] = []
        let first = true
        const raw = $state({ db: { characters: [{ chaId: 'cA', chats: [{ id: 'x' }] }] } })
        installDbWriteHook(raw, {
            sink: (mark) => { if (first) { first = false; throw new Error('sink boom') } marks.push(mark) },
            onError: (error) => { errors.push(error) },
            selectedChaId: () => 'selected',
        })
        expect(() => { raw.db.characters[0].chats[0].id = 'y' }).not.toThrow()
        expect(raw.db.characters[0].chats[0].id).toBe('y')
        expect(errors.length).toBe(1)
        expect(marks).toContainEqual({ kind: 'fallback', cause: 'error', id: 'selected' })
    })

    it('an uninstalled hook reports nothing', () => {
        const marks: DbWriteMark[] = []
        const raw = $state({ db: { characters: [{ chaId: 'cA', chats: [{ id: 'x' }] }] } })
        installDbWriteHook(raw, { sink: (mark) => { marks.push(mark) }, selectedChaId: () => undefined })
        uninstallDbWriteHook()
        raw.db.characters[0].chats[0].id = 'y'
        expect(marks).toEqual([])
    })
})

describe('placement and deep moves', () => {
    it('DEEPMOVE: a message held two levels below a moved chat marks the new owner', () => {
        const raw = $state({ db: { characters: [
            { chaId: 'cA', chats: [{ id: 'A0', message: [{ data: 'a' }] }] },
            { chaId: 'cB', chats: [] as { id: string, message: { data: string }[] }[] },
        ] } })
        const root = wrap(raw)
        const msg = root.db.characters[0].chats[0].message[0]
        root.db.characters[1].chats.push(root.db.characters[0].chats[0])
        root.db.characters[0].chats.splice(0, 1)
        hits.length = 0
        msg.data = 'after move'
        expect([...hits]).toContain('char:cB')
    })

    it('PT7: a write to component-local $state reaches the hook and marks nothing', () => {
        const root = $state({ db: { characters: [] as unknown[] } })
        wrap(root)
        const local = $state({ items: [{ n: 1 }] })
        hits.length = 0
        local.items[0].n = 2
        local.items.push({ n: 3 })
        expect(hits.filter((h) => h.startsWith('char:') || h.startsWith('newChar:'))).toEqual([])
    })
})

function fresh() {
    installOnDBState()
    DBState.db = makeDb() as never
    selectedCharID.set(0)
    selIdState.selId = 0
    flushSync()
    const page = startMiniPage()
    page.snapshot()
    hits.length = 0
    return page
}

describe('DBState properties', () => {
    it('P1 identity: the same element reads as the same object', () => {
        const page = fresh()
        try {
            const a = DBState.db.characters[1]
            expect(a).toBe(DBState.db.characters[1])
            expect(DBState.db.characters.indexOf(a)).toBe(1)
            expect(a.chats[0]).toBe(DBState.db.characters[1].chats[0])
        } finally { page.stop() }
    })
    it('P2 owner by identity after splice: a held reference marks its own character', () => {
        const page = fresh()
        try {
            const b = DBState.db.characters[1]
            const chat = b.chats[0]
            DBState.db.characters.splice(0, 1)
            page.snapshot(); hits.length = 0
            chat.message[0].data = 'after splice'
            expect(page.tracker.character).toContain('cB')
        } finally { page.stop() }
    })
    it('P3 rename: the id is read at write time', () => {
        const page = fresh()
        try {
            const b = DBState.db.characters[1]
            b.chaId = 'cB2'
            page.snapshot(); hits.length = 0
            b.personality = 'x'
            expect(page.tracker.character).toContain('cB2')
        } finally { page.stop() }
    })
    it('P4 spread clone: nested objects copied from A mark the new owner', () => {
        const page = fresh()
        try {
            const a = DBState.db.characters[0]
            DBState.db.characters.push({ ...a, chaId: 'cC' } as never)
            page.snapshot(); hits.length = 0
            DBState.db.characters[2].chats[0].message[0].data = 'cloned edit'
            expect(page.tracker.character).toContain('cC')
        } finally { page.stop() }
    })
    it('P5 same value: no mark', () => {
        const page = fresh()
        try {
            const n = page.marks
            DBState.db.characters[1].personality = DBState.db.characters[1].personality
            expect(page.marks).toBe(n)
        } finally { page.stop() }
    })
    it('P6 an effect that writes a db key does not come to depend on it', () => {
        const page = fresh()
        let runs = 0
        const stop = $effect.root(() => {
            $effect(() => {
                runs++
                DBState.db.characters[1].name = 'derived-' + DBState.db.theme
            })
        })
        try {
            flushSync()
            const r0 = runs
            DBState.db.characters[1].name = 'external'
            flushSync()
            expect(runs).toBe(r0)
        } finally { stop(); page.stop() }
    })
    it('P7 snapshot, JSON and moves', () => {
        const page = fresh()
        try {
            const snap = $state.snapshot(DBState.db.characters[1])
            expect(snap.chaId).toBe('cB')
            expect(JSON.parse(JSON.stringify(DBState.db.characters[1])).chaId).toBe('cB')
            DBState.db.characters.reverse()
            expect(page.tracker.character.filter((id) => id === 'cB').length).toBe(0)
        } finally { page.stop() }
    })
    it('P8 descriptor read returns the raw child: a write through it is not seen (accepted bypass class)', () => {
        const page = fresh()
        try {
            const d = Object.getOwnPropertyDescriptor(DBState.db.characters[1], 'chats')!
            d.value[0].message[0].data = 'via descriptor'
            // Stock Svelte hands out the raw child, so no proxy trap runs and nothing is reported for cB.
            expect(hits).not.toContain('char:cB')
            expect(page.tracker.character).not.toContain('cB')
        } finally { page.stop() }
    })
})

function freshWithOrder() {
    const db = makeDb() as Record<string, unknown>
    db.characterOrder = ['cA', 'cB']
    ;(db.characters as Record<string, unknown>[])[1].chats = [{ id: 'B0', note: 'n', localLore: [], message: [{ role: 'char', data: 'base', chatId: 'B0-m0' }] }]
    installOnDBState()
    DBState.db = db as never
    selectedCharID.set(0)
    selIdState.selId = 0
    flushSync()
    const page = startMiniPage()
    flushSync()
    page.snapshot()
    hits.length = 0
    return page
}

describe('DBState changes through the real effects and scheduler', () => {
    it('C1 one wrapper per raw: the same raw reached through two owner paths is ===, and a write marks both owners', () => {
        const page = freshWithOrder()
        try {
            const aChat = DBState.db.characters[0].chats[0]
            DBState.db.characters[1].chats.push(aChat)
            flushSync(); page.snapshot(); hits.length = 0
            const viaA = DBState.db.characters[0].chats[0]
            const viaB = DBState.db.characters[1].chats[1]
            const same = viaA === viaB
            viaB.message[0].data = 'shared edit'
            const ids = [...page.tracker.character]
            expect(same).toBe(true)
            expect(ids).toContain('cA')
            expect(ids).toContain('cB')
        } finally { page.stop() }
    })
    it('C3a self-assignment of a root key (checkCharOrder shape) marks nothing and reruns no effect', () => {
        const page = freshWithOrder()
        let runs = 0
        const stop = $effect.root(() => { $effect(() => { runs++; void DBState.db.characterOrder }) })
        try {
            flushSync()
            const r0 = runs, m0 = page.marks, e0 = page.effectMarks
            DBState.db.characterOrder = DBState.db.characterOrder ?? []
            flushSync()
            const info = { reruns: runs - r0, marks: page.marks - m0, effectMarks: page.effectMarks - e0, hits: [...hits] }
            expect(info.reruns).toBe(0)
            expect(info.marks).toBe(0)
        } finally { stop(); page.stop() }
    })
    it('C3b setCurrentChat shape: writing the same chat wrapper back marks nothing and reruns no effect', () => {
        const page = freshWithOrder()
        let runs = 0
        const stop = $effect.root(() => { $effect(() => { runs++; void DBState.db.characters[0].chats[0] }) })
        try {
            flushSync()
            const r0 = runs, m0 = page.marks
            const char = DBState.db.characters[0]
            const chat = char.chats[char.chatPage]
            char.chats[char.chatPage] = chat
            flushSync()
            const info = { reruns: runs - r0, marks: page.marks - m0, ids: [...page.tracker.character], hits: [...hits] }
            expect(info.reruns).toBe(0)
            expect(info.marks).toBe(0)
        } finally { stop(); page.stop() }
    })
    it('C4 delete of an existing field marks the owner before any flush; delete of an absent key marks nothing', () => {
        const page = freshWithOrder()
        try {
            const chat = DBState.db.characters[1].chats[0] as { absentKey?: string, note?: string }
            delete chat.absentKey
            const afterAbsent = [...page.tracker.character]
            delete chat.note
            const ids = [...page.tracker.character]
            expect(afterAbsent).not.toContain('cB')
            expect(ids).toContain('cB')
            expect(page.dirty).toBe(true)
        } finally { page.stop() }
    })
    it('C4b Reset shape: delete of an existing globalChatVariables key records a setting mark; delete of an absent key records none', () => {
        const page = freshWithOrder()
        try {
            const root = DBState.db as unknown as { globalChatVariables: Record<string, string> }
            root.globalChatVariables = { toggle_reset: '1' }
            page.snapshot(); hits.length = 0
            delete root.globalChatVariables.toggle_absent
            const afterAbsent = [...hits]
            delete root.globalChatVariables.toggle_reset
            expect(afterAbsent).toEqual([])
            expect(hits).toContain('top:globalChatVariables')
            expect(page.dirty).toBe(true)
        } finally { page.stop() }
    })
    it('C5 re-stamp on move: a held chat moved to B marks B on a later write with no traversal through B', () => {
        const page = freshWithOrder()
        try {
            const held = DBState.db.characters[0].chats[0]
            DBState.db.characters[1].chats.push(held)
            DBState.db.characters[0].chats.splice(0, 1)
            flushSync(); page.snapshot(); hits.length = 0
            held.message[0].data = 'after move'
            const heldName = held as { name?: string }
            heldName.name = 'moved chat'
            const ids = [...page.tracker.character]
            expect(ids).toContain('cB')
        } finally { page.stop() }
    })
    it('C8a array identity helpers: indexOf/includes on wrappers match and raise no equality warning', () => {
        const page = freshWithOrder()
        const warn = vi.spyOn(console, 'warn')
        try {
            const list = DBState.db.characters
            const b = list[1]
            const r = { indexOf: list.indexOf(b), includes: list.includes(b), lastIndexOf: list.lastIndexOf(b) }
            const eqWarns = warn.mock.calls.filter((c) => String(c[0]).includes('state_proxy_equality_mismatch')).length
            expect(r).toEqual({ indexOf: 1, includes: true, lastIndexOf: 1 })
            expect(eqWarns).toBe(0)
        } finally { warn.mockRestore(); page.stop() }
    })
    it('C8c $state over a db object (Suggestion shape) keeps the hooked wrapper and marks', () => {
        const page = freshWithOrder()
        try {
            const msgs = DBState.db.characters[1].chats[0].message
            const held = $state(msgs)
            const same = held === msgs
            held.push({ role: 'user', data: 'x', chatId: 'n' } as never)
            const ids = [...page.tracker.character]
            expect(same).toBe(true)
            expect(ids).toContain('cB')
        } finally { page.stop() }
    })
})

describe('view writes: a number into chatPage or lastInteraction of one character', () => {
    type ViewChar = { chaId: string, chatPage: number | string, lastInteraction?: number, chats: Record<string, unknown>[] }
    const marks: DbWriteMark[] = []
    function hooked() {
        marks.length = 0
        const raw = $state({ db: { characters: [{ chaId: 'cA', chatPage: 0, lastInteraction: 1, chats: [{ id: 'A0', chatPage: 0 }] } as ViewChar] } as { characters: ViewChar[], alias?: ViewChar } })
        const root = installDbWriteHook(raw, {
            sink: (mark) => { marks.push(mark) },
            onError: (error) => { marks.push({ kind: 'fallback', cause: 'error', id: String(error) }) },
            selectedChaId: () => undefined,
        })
        void root.db.characters[0]
        marks.length = 0
        return root
    }
    const owners = () => marks.filter((mark) => mark.kind === 'owner')

    it('T12 a number into chatPage or lastInteraction is one owner mark with view', () => {
        const root = hooked()
        root.db.characters[0].chatPage = 3
        root.db.characters[0].lastInteraction = 99
        expect(owners()).toEqual([{ kind: 'owner', id: 'cA', view: true }, { kind: 'owner', id: 'cA', view: true }])
    })

    it('T12 a string value, a delete and a defineProperty carry no view', () => {
        const root = hooked()
        root.db.characters[0].chatPage = '2'
        delete root.db.characters[0].lastInteraction
        Object.defineProperty(root.db.characters[0], 'chatPage', { value: 4, writable: true, enumerable: true, configurable: true })
        expect(owners().length).toBeGreaterThan(0)
        expect(owners().every((mark) => !('view' in mark))).toBe(true)
    })

    it('T12 other character fields and a nested chat key carry no view', () => {
        const root = hooked()
        ;(root.db.characters[0] as Record<string, unknown>).name = 'n'
        ;(root.db.characters[0] as Record<string, unknown>).firstMsgIndex = 3
        root.db.characters[0].chats[0].chatPage = 2
        expect(owners().length).toBeGreaterThan(0)
        expect(owners().every((mark) => !('view' in mark))).toBe(true)
    })

    it('T12 a character also linked under a top key has two owners, so its chatPage write carries no view', () => {
        const root = hooked()
        root.db.alias = root.db.characters[0]
        marks.length = 0
        root.db.characters[0].chatPage = 5
        expect(marks.some((mark) => mark.kind === 'setting' && mark.key === 'alias')).toBe(true)
        expect(owners().every((mark) => !('view' in mark))).toBe(true)
    })

    it('T21 a passing install is live and taints the installed tracker; an uninstall is not live', () => {
        const tracker = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false } as import('../risuSave').toSaveType
        installCharacterSaveMarks({ tracker, schedule: () => {} })
        try {
            hooked()
            expect(isDbWriteHookLive()).toBe(true)
            expect(tracker.evidenceTainted).toBe(true)
            tracker.evidenceTainted = false
            uninstallDbWriteHook()
            expect(isDbWriteHookLive()).toBe(false)
            hooked()
            expect(isDbWriteHookLive()).toBe(true)
            expect(tracker.evidenceTainted).toBe(true)
        } finally {
            uninstallDbWriteHook()
            resetCharacterSaveMarksForTest()
        }
    })

    it('T21 an install whose self-check fails is not live, and still taints', async () => {
        vi.resetModules()
        vi.doMock('../svelteStatePatch', async (importOriginal) => ({
            ...(await importOriginal<typeof import('../svelteStatePatch')>()),
            setStateWriteHook: () => { },
        }))
        try {
            const hookModule = await import('../dbWriteHook')
            const marksModule = await import('../characterSaveMarks')
            const tracker = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false } as import('../risuSave').toSaveType
            marksModule.installCharacterSaveMarks({ tracker, schedule: () => {} })
            const root = $state({ db: { characters: [] } })
            hookModule.installDbWriteHook(root, { selectedChaId: () => undefined })
            expect(hookModule.isDbWriteHookLive()).toBe(false)
            expect(tracker.evidenceTainted).toBe(true)
        } finally {
            vi.doUnmock('../svelteStatePatch')
            vi.resetModules()
        }
    })
})

// The statics write generation (#1589). Labels: N (new behaviour, red on the base by construction: the module is new, so
// these are not regression reproducers), D (diagnostic: the unrelated-key rows measure a cost, they guard no write).
// The module is imported statically so the rows share the instance the statically imported hook installs into.
async function loadStaticsSignal(): Promise<typeof staticsSignalModule> {
    return staticsSignalModule
}

describe('T-GEN (N): the statics write generation follows the hook', () => {
    function page() {
        const root = $state({ db: { characters: [{ chaId: 'cA', chats: [{ id: 'A0' }] as Record<string, unknown>[] }], statics: { messages: 1, o: { x: 0 } } as Record<string, unknown>, temperature: 1 } as Record<string, unknown> & { characters: Record<string, unknown>[], statics: Record<string, unknown> } })
        return root
    }

    it('is null before an install and after an uninstall, a number while the hook is live, and each install and uninstall moves it', async () => {
        const signal = await loadStaticsSignal()
        uninstallDbWriteHook()
        expect(signal.staticsWriteGeneration()).toBeNull()
        const root = page()
        wrap(root)
        expect(isDbWriteHookLive()).toBe(true)
        const first = signal.staticsWriteGeneration()
        expect(first).not.toBeNull()
        wrap(root)
        const second = signal.staticsWriteGeneration()
        expect(second).not.toBe(first)
        uninstallDbWriteHook()
        expect(signal.staticsWriteGeneration()).toBeNull()
        wrap(root)
        expect(signal.staticsWriteGeneration()).not.toBe(second)
        uninstallDbWriteHook()
    })

    it('moves on every shape of statics write, a root replacement and a replaced statics', async () => {
        const signal = await loadStaticsSignal()
        const root = page()
        wrap(root)
        try {
            void root.db.statics.o
            const shapes: Array<[string, () => void]> = [
                ['db-level set', () => { root.db.statics.messages = (root.db.statics.messages as number) + 1 }],
                ['nested set', () => { (root.db.statics.o as Record<string, unknown>).x = 5 }],
                ['add a key', () => { root.db.statics.added = 1 }],
                ['defineProperty', () => { Object.defineProperty(root.db.statics, 'dp', { value: 1, enumerable: true, configurable: true, writable: true }) }],
                ['delete a key', () => { delete root.db.statics.added }],
                ['replacement', () => { root.db.statics = { messages: 100, o: { x: 0 } } }],
                ['root replacement (root mark)', () => { root.db = { characters: [], statics: { messages: 3 }, temperature: 1 } }],
            ]
            for (const [label, run] of shapes) {
                const before = signal.staticsWriteGeneration()
                run()
                expect(signal.staticsWriteGeneration(), label).not.toBe(before)
            }
            expect(hits.some((hit) => hit.startsWith('root:'))).toBe(true)
        } finally {
            uninstallDbWriteHook()
        }
    })

    it('moves on a fallback mark: a write under a character with no usable id, and a sink that throws', async () => {
        const signal = await loadStaticsSignal()
        const noId = $state({ db: { characters: [{ chats: [{ id: 'x' }] }], statics: {} } })
        installDbWriteHook(noId, { sink: () => { }, selectedChaId: () => 'selected' })
        try {
            const before = signal.staticsWriteGeneration()
            noId.db.characters[0].chats[0].id = 'y'
            expect(signal.staticsWriteGeneration()).not.toBe(before)
        } finally {
            uninstallDbWriteHook()
        }
        const failing = $state({ db: { characters: [{ chaId: 'cA', chats: [] }], statics: { messages: 1 } as Record<string, unknown> } })
        installDbWriteHook(failing, { sink: () => { throw new Error('sink boom') }, onError: () => { }, selectedChaId: () => undefined })
        try {
            const before = signal.staticsWriteGeneration()
            expect(() => { failing.db.statics.messages = 2 }).not.toThrow()
            expect(signal.staticsWriteGeneration()).not.toBe(before)
        } finally {
            uninstallDbWriteHook()
        }
    })

    it('D: an unrelated key, a character field and a same-value write leave it where it was (a cost diagnostic, not a guard)', async () => {
        const signal = await loadStaticsSignal()
        const root = page()
        wrap(root)
        try {
            void root.db.characters[0]
            const before = signal.staticsWriteGeneration()
            root.db.temperature = 2
            ;(root.db.characters[0] as Record<string, unknown>).name = 'z'
            root.db.statics.messages = root.db.statics.messages
            expect(signal.staticsWriteGeneration()).toBe(before)
        } finally {
            uninstallDbWriteHook()
        }
    })
})

describe('isStaticsNodeTracked (N): a pure read of what the hook links', () => {
    it('answers for a node of the db, the top of statics, a foreign object and a second root, and allocates no mark', async () => {
        const tracked = isStaticsNodeTracked
        const root = $state({ db: { characters: [{ chaId: 'cA', chats: [] }], statics: { messages: 1, o: { x: 0 } } as Record<string, unknown> } })
        wrap(root)
        try {
            const second = $state({ db: { statics: { messages: 1 } } })
            const nested = root.db.statics.o as object
            hits.length = 0
            expect(tracked(nested, false)).toBe(true)
            expect(tracked(root.db.statics, true)).toBe(true)
            expect(tracked(root.db.statics, false)).toBe(true)
            // A character sits under the list, not under `statics`: it is a state node but not a top.
            expect(tracked(root.db.characters[0], false)).toBe(true)
            expect(tracked(root.db.characters[0], true)).toBe(false)
            expect(tracked({ x: 1 }, false)).toBe(false)
            expect(tracked(new Date(0), false)).toBe(false)
            // The second root was never installed, so its statics is no db role record.
            expect(tracked(second.db.statics, true)).toBe(false)
            expect(hits).toEqual([])
        } finally {
            uninstallDbWriteHook()
        }
    })
})

// T6: the chats a write is under, reported as the owner mark's part. Labels: D-unit (the part does not exist before
// this change). The chat key is the chat proxy's state record, the key the effect tree and the writers use.
describe('the chats an owner mark is under', () => {
    type Chat = { id: string, message: { data: string }[], alt?: { data: string }[], name?: string }
    type Root = { db: { characters: { chaId: string, name: string, chats: Chat[] }[] } }
    const marks: DbWriteMark[] = []
    function chatRoot(): Root {
        const root = $state<Root>({ db: { characters: [
            { chaId: 'cA', name: 'a', chats: [
                { id: 'c0', message: [{ data: 'm0' }], alt: [{ data: 'alt0' }] },
                { id: 'c1', message: [{ data: 'm1' }] },
                { id: 'c2', message: [{ data: 'm2' }] },
            ] },
            { chaId: 'cB', name: 'b', chats: [{ id: 'b0', message: [{ data: 'bm' }] }] },
        ] } })
        installDbWriteHook(root, {
            sink: (mark) => { marks.push(mark) },
            onError: (error) => { hits.push('sink:' + String(error)) },
            selectedChaId: () => undefined,
        })
        // Read every chat and message once so each proxy has its link, as the effect tree does.
        for (const c of root.db.characters) for (const chat of c.chats) { void chat.message.length; void chat.message[0]; void chat.alt?.[0] }
        marks.length = 0
        return root
    }
    const ownerMark = (id: string): Extract<DbWriteMark, { kind: 'owner' }>[] =>
        marks.filter((m): m is Extract<DbWriteMark, { kind: 'owner' }> => m.kind === 'owner' && m.id === id)
    const keyOf = (chat: object): object => existingRecordOf(chat)!

    it('a message write names its chat', () => {
        const root = chatRoot()
        try {
            root.db.characters[0].chats[0].message[0].data = 'edited'
            const owners = ownerMark('cA')
            expect(owners.length).toBeGreaterThan(0)
            for (const mark of owners) expect(mark.part?.chats).toEqual([keyOf(root.db.characters[0].chats[0])])
            expect(ownerMark('cB')).toEqual([])
        } finally { uninstallDbWriteHook() }
    })

    it('a push onto a chat message array, an alt write and a chat field write name that chat', () => {
        const root = chatRoot()
        try {
            root.db.characters[0].chats[1].message.push({ data: 'new' })
            root.db.characters[0].chats[0].alt![0].data = 'edited'
            root.db.characters[0].chats[2].name = 'renamed'
            expect(ownerMark('cA').map((m) => m.part?.chats)).toEqual([
                [keyOf(root.db.characters[0].chats[1])],
                [keyOf(root.db.characters[0].chats[0])],
                [keyOf(root.db.characters[0].chats[2])],
            ])
        } finally { uninstallDbWriteHook() }
    })

    it('a write on the chat list itself, or on the character chats key, names no part (every chat)', () => {
        const root = chatRoot()
        try {
            root.db.characters[0].chats.push({ id: 'c3', message: [] })
            root.db.characters[0].chats.splice(0, 1)
            root.db.characters[0].chats.length = 1
            root.db.characters[0].chats = [{ id: 'z', message: [] }]
            const owners = ownerMark('cA')
            expect(owners.length).toBeGreaterThanOrEqual(4)
            for (const mark of owners) expect(mark.part).toBeUndefined()
        } finally { uninstallDbWriteHook() }
    })

    it('a character field write names the core only: an empty part', () => {
        const root = chatRoot()
        try {
            root.db.characters[0].name = 'renamed'
            expect(ownerMark('cA').map((m) => m.part?.chats)).toEqual([[]])
        } finally { uninstallDbWriteHook() }
    })

    it('a message shared by two chats names both', () => {
        const root = chatRoot()
        try {
            root.db.characters[0].chats[2].message.push(root.db.characters[0].chats[1].message[0])
            marks.length = 0
            root.db.characters[0].chats[1].message[0].data = 'edited'
            const parts = ownerMark('cA').map((m) => m.part?.chats ?? [])
            expect(parts.length).toBeGreaterThan(0)
            for (const chats of parts) {
                expect(chats).toHaveLength(2)
                expect(chats).toContain(keyOf(root.db.characters[0].chats[1]))
                expect(chats).toContain(keyOf(root.db.characters[0].chats[2]))
            }
        } finally { uninstallDbWriteHook() }
    })

    it('a chat held by two characters gives every owner the same part', () => {
        const root = chatRoot()
        try {
            root.db.characters[1].chats.push(root.db.characters[0].chats[0])
            void root.db.characters[1].chats[1].message[0]
            marks.length = 0
            root.db.characters[0].chats[0].message[0].data = 'edited'
            const a = ownerMark('cA')
            const b = ownerMark('cB')
            expect(a.length).toBeGreaterThan(0)
            expect(b.length).toBeGreaterThan(0)
            const chat0 = keyOf(root.db.characters[0].chats[0])
            for (const mark of [...a, ...b]) expect(mark.part?.chats).toEqual([chat0])
        } finally { uninstallDbWriteHook() }
    })

    it('a write made inside a mark gets its own facts: the outer write keeps its part', () => {
        const root = $state<Root>({ db: { characters: [{ chaId: 'cA', name: 'a', chats: [{ id: 'c0', message: [{ data: 'm' }] }, { id: 'c1', message: [{ data: 'n' }] }] }] } })
        let nested = true
        installDbWriteHook(root, {
            sink: (mark) => {
                marks.push(mark)
                if (nested && mark.kind === 'owner') {
                    nested = false
                    root.db.characters[0].name = 'nested'
                }
            },
            onError: (error) => { hits.push('sink:' + String(error)) },
            selectedChaId: () => undefined,
        })
        try {
            for (const chat of root.db.characters[0].chats) void chat.message[0]
            marks.length = 0
            root.db.characters[0].chats[1].message[0].data = 'edited'
            const owners = ownerMark('cA')
            expect(owners.map((m) => m.part?.chats?.length)).toEqual([1, 0])
            expect(owners[0].part?.chats[0]).toBe(keyOf(root.db.characters[0].chats[1]))
        } finally { uninstallDbWriteHook() }
    })

    it('the part is a copy: a later write does not change a part the sink kept', () => {
        const root = chatRoot()
        try {
            root.db.characters[0].chats[0].message[0].data = 'first'
            const kept = ownerMark('cA')[0].part!
            const before = [...kept.chats]
            root.db.characters[0].chats[1].message[0].data = 'second'
            expect(kept.chats).toEqual(before)
        } finally { uninstallDbWriteHook() }
    })
})

// T20: what the writers name. The hook is off here, so the ledger holds the writers' own notes only. D-unit.
describe('the chat a writer names in the ledger', () => {
    type Tracker = import('../risuSave').toSaveType
    const bare = (): Tracker => ({ character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false })
    function install(chatKeyOf?: (chat: object) => object | undefined): Tracker {
        resetCharacterSaveMarksForTest()
        const tracker = bare()
        installCharacterSaveMarks({ tracker, schedule: () => {}, ...(chatKeyOf === undefined ? {} : { chatKeyOf }) })
        return tracker
    }
    function mountDb() {
        uninstallDbWriteHook()
        DBState.db = makeDb() as never
        const chars = DBState.db.characters as unknown as { chaId: string, chats: { id: string, message: { data: string }[] }[] }[]
        // Reading through the proxies gives every chat its record, as any read of the live tree does.
        for (const c of chars) for (const chat of c.chats) void chat.message[0]
        return chars
    }
    const setOf = (tracker: Tracker, id: string): object[] => [...(tracker.chats!.get(id) as Set<object>)]

    it('markCharacterForSave with a chat names that chat; without one, with an unkeyed chat or with no key wiring it is WHOLE', () => {
        const chars = mountDb()
        let tracker = install(existingRecordOf)
        markCharacterForSave('cA', chars[0].chats[0])
        expect(setOf(tracker, 'cA')).toEqual([existingRecordOf(chars[0].chats[0])])
        markCharacterForSave('cA')
        expect(tracker.chats!.get('cA')).toBe(WHOLE)
        tracker = install(existingRecordOf)
        markCharacterForSave('cA', { id: 'plain', message: [] })
        expect(tracker.chats!.get('cA')).toBe(WHOLE)
        tracker = install()
        markCharacterForSave('cA', chars[0].chats[0])
        expect(tracker.chats!.get('cA')).toBe(WHOLE)
        tracker = install(() => { throw new Error('boom') })
        markCharacterForSave('cA', chars[0].chats[0])
        expect(tracker.chats!.get('cA')).toBe(WHOLE)
    })

    it('a mark queued before an install, a placed mark and a fallback mark carry no part', () => {
        const chars = mountDb()
        resetCharacterSaveMarksForTest()
        markCharacterForSave('cQ', chars[0].chats[0])
        const tracker = bare()
        installCharacterSaveMarks({ tracker, schedule: () => {}, chatKeyOf: existingRecordOf })
        expect(tracker.chats!.get('cQ')).toBe(WHOLE)
        markDbWrite({ kind: 'placed', id: 'cP' })
        markDbWrite({ kind: 'fallback', cause: 'error', id: 'cF' })
        expect(tracker.chats!.get('cP')).toBe(WHOLE)
        expect(tracker.chats!.get('cF')).toBe(WHOLE)
    })

    it('an owner mark with a part names its chats, with an empty part the core only, and a view mark makes no entry', () => {
        const tracker = install(existingRecordOf)
        const k0 = {}
        markDbWrite({ kind: 'owner', id: 'cA', part: { chats: [k0] } })
        expect(setOf(tracker, 'cA')).toEqual([k0])
        markDbWrite({ kind: 'owner', id: 'cB', part: { chats: [] } })
        expect(setOf(tracker, 'cB')).toEqual([])
        markDbWrite({ kind: 'owner', id: 'cV', view: true })
        expect(tracker.evidence!.get('cV')).toBe('view')
        expect(tracker.chats!.has('cV')).toBe(false)
        markDbWrite({ kind: 'owner', id: 'cA' })
        expect(tracker.chats!.get('cA')).toBe(WHOLE)
        markDbWrite({ kind: 'owner', id: 'cA', part: { chats: [k0] } })
        expect(tracker.chats!.get('cA')).toBe(WHOLE)
    })

    it('writeAt names the origin chat for the owner, and the member stays WHOLE', () => {
        const chars = mountDb()
        const tracker = install(existingRecordOf)
        expect(writeAt({ chaId: 'cA', chatId: 'A0', memberChaId: 'cB' }, (ctx) => { ctx.chat.message[0].data = 'written' })).toBe(true)
        expect(setOf(tracker, 'cA')).toEqual([existingRecordOf(chars[0].chats[0])])
        expect(tracker.chats!.get('cB')).toBe(WHOLE)
    })

    it('a run subject marks the chat only when asked, and the member stays WHOLE', () => {
        const chars = mountDb()
        const tracker = install(existingRecordOf)
        const subject = createRunSubject({ chaId: 'cA', chatId: 'A0', memberChaId: 'cB' })
        subject.mark('chat')
        expect(setOf(tracker, 'cA')).toEqual([existingRecordOf(chars[0].chats[0])])
        expect(tracker.chats!.get('cB')).toBe(WHOLE)
        const whole = install(existingRecordOf)
        createRunSubject({ chaId: 'cA', chatId: 'A0' }).mark()
        expect(whole.chats!.get('cA')).toBe(WHOLE)
        const send = install(existingRecordOf)
        createSendSubject({ chaId: 'cA', chatId: 'A0', memberChaId: 'cB' }).mark('chat')
        expect(setOf(send, 'cA')).toEqual([existingRecordOf(chars[0].chats[0])])
        expect(send.chats!.get('cB')).toBe(WHOLE)
        const sendWhole = install(existingRecordOf)
        createSendSubject({ chaId: 'cA', chatId: 'A0' }).mark()
        expect(sendWhole.chats!.get('cA')).toBe(WHOLE)
    })
})

describe('placement tail flag: the last slot after the write', () => {
    type Slot = { chaId: string, chats: Record<string, unknown>[] }
    const marks: DbWriteMark[] = []
    function hooked() {
        marks.length = 0
        const raw = $state({ db: { characters: [{ chaId: 'cA', chats: [] }, { chaId: 'cB', chats: [] }] as Slot[] } })
        const root = installDbWriteHook(raw, {
            sink: (mark) => { marks.push(mark) },
            onError: (error) => { marks.push({ kind: 'fallback', cause: 'error', id: String(error) }) },
            selectedChaId: () => undefined,
        })
        void root.db.characters[0]
        void root.db.characters[1]
        marks.length = 0
        return root.db.characters
    }
    const shapeMarks = () => marks.filter((mark) => mark.kind === 'placed' || mark.kind === 'listShape')
    const fresh = (chaId: string): Slot => ({ chaId, chats: [] })

    it('U1 push, a splice at the end, an index at the length and an overwrite of the last slot flag the placement as tail', () => {
        const push = hooked()
        push.push(fresh('cN'))
        expect(shapeMarks()).toEqual([{ kind: 'placed', id: 'cN', tail: true }])
        const splice = hooked()
        splice.splice(splice.length, 0, fresh('cN'))
        expect(shapeMarks()).toEqual([{ kind: 'placed', id: 'cN', tail: true }])
        const index = hooked()
        index[index.length] = fresh('cN')
        expect(shapeMarks()).toEqual([{ kind: 'placed', id: 'cN', tail: true }])
        const last = hooked()
        last[last.length - 1] = fresh('cN')
        expect(shapeMarks()).toEqual([{ kind: 'placed', id: 'cN', tail: true }])
    })

    it('U1 a push of two characters flags both placements', () => {
        const list = hooked()
        list.push(fresh('cN'), fresh('cM'))
        expect(shapeMarks()).toEqual([{ kind: 'placed', id: 'cN', tail: true }, { kind: 'placed', id: 'cM', tail: true }])
    })

    it('U1 a middle overwrite and an unshift carry no tail flag', () => {
        const middle = hooked()
        middle[0] = fresh('cN')
        expect(shapeMarks()).toEqual([{ kind: 'placed', id: 'cN' }])
        const front = hooked()
        front.unshift(fresh('cN'))
        expect(shapeMarks().some((mark) => mark.kind === 'placed' && 'tail' in mark)).toBe(false)
    })

    it('U1 a push of a character the list already holds stays a list shape', () => {
        const list = hooked()
        list.push(list[0])
        expect(shapeMarks()).toEqual([{ kind: 'listShape', prop: '2' }])
    })
})
