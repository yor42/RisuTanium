// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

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
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    markIdentitySeen: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))
vi.mock(import('src/ts/characters'), () => ({
    characterFormatUpdate: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))
vi.mock(import('src/ts/storage/store/appStore'), () => ({
    getAppStore: vi.fn(async () => ({
        read: async () => ({ bytes: null, version: null }),
        has: async () => false,
    })),
}) as unknown as typeof import('src/ts/storage/store/appStore'))

import type { JsonObject } from 'src/ts/storage/blockFrame'
import type { Database } from 'src/ts/storage/database.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { commitWorkspaceChange, type WorkspaceOp } from 'src/ts/process/utility/workspace/workspaceModel.svelte'
import { leavesDenyRule } from 'src/ts/process/utility/workspace/workspacePolicy'
import { MAX_PATH_BYTES, MAX_SEGMENT_BYTES, normalizeWorkspacePath, workspacePathKey } from '../../../process/utility/workspace/paths'
import {
    assembleDatabase, encodeScoped, isWrittenUnit, planScopedEncode, previousFrom, unitMapSource,
    type EncodedTree, type PreviousEncoding,
} from 'src/ts/storage/store2/codec'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { workspaceCopyPath } from '../../store2/fastForward/chatCopy'
import { advancePrevious } from 'src/ts/storage/store2/fastForward/advancePrevious'
import { applyVerified } from 'src/ts/storage/store2/fastForward/apply'
import { createGuardB } from 'src/ts/storage/store2/fastForward/guard'
import { prepareFastForward, type Prepared } from 'src/ts/storage/store2/fastForward/prepare'
import { readPeerTree } from 'src/ts/storage/store2/fastForward/read'
import { textMissing } from 'src/ts/storage/store2/fastForward/workspaceMerge'
import type { ConflictAnswers, ConflictChoice, ConflictRecord } from 'src/ts/storage/store2/fastForward/records'
import { previousOfTree, type StoredTree } from 'src/ts/storage/store2/previousOfTree'
import { defaultKeyEnv, encodeUnit, keyOfRef, newUnitKey, readUnit, refOfFrame, UNIT_TYPE, type WorkspaceRecord } from 'src/ts/storage/store2/format'
import { asDatabase, buildSmall, encodeWith, fakeLists, mulberry32, seededEnv, storeOf, type Obj } from './codecFixtures'
import { testHost, SCOPE, NOW } from './ffFixtures'

/**
 * The three-way merge of the utility workspaces: base is the tree both pages had, "theirs" a tree the peer committed over
 * it with the real encoder, "mine" this page's list edited through the workspace model. The peer's source holds what the
 * peer wrote, and a `need` is answered from the units the peer's tree names, never from units only base names. Labels: R
 * fails where a list both pages changed parks, N a rule of the merge itself.
 */

// ---- fixtures ----

let serial = 0
let clock = 100
const env = { now: () => ++clock, newId: () => `n${String(++serial).padStart(4, '0')}` }

function file(id: string, path: string, text: string): Obj {
    return { id, path, text, size: new TextEncoder().encode(text).length, mtime: 5 }
}

function baseList(): Obj[] {
    return [
        { id: 'w1', name: 'First', createdAt: 1000, files: [file('f1', 'AGENTS.md', 'rules'), file('f2', 'a.md', 'aaa'), file('f3', 'b.md', 'bbb'), file('f6', 'keys.txt', 'secret')] },
        { id: 'w2', name: 'Second', createdAt: 2000, files: [file('f4', 'x.txt', 'ex')] },
        { id: 'w3', name: 'Third', createdAt: 3000, files: [file('f5', 'y.md', 'why')] },
    ]
}

function clone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T
}

const listOf = (db: Obj | Database): Obj[] => ((db as unknown as Obj).utilityWorkspaces ?? []) as Obj[]
const workspaceOf = (db: Obj | Database, id: string): Obj => {
    const found = listOf(db).find(item => item.id === id)
    if (found === undefined) {
        throw new Error(`No workspace ${id}.`)
    }
    return found
}
const filesOf = (db: Obj | Database, id = 'w1'): Obj[] => workspaceOf(db, id).files as Obj[]
const fileAt = (db: Obj | Database, path: string, id = 'w1'): Obj => {
    const found = filesOf(db, id).find(item => item.path === path)
    if (found === undefined) {
        throw new Error(`No file ${path} in ${id}: ${filesOf(db, id).map(item => item.path).join()}.`)
    }
    return found
}
const configOf = (db: Obj | Database, id = 'w1'): Obj => workspaceOf(db, id).config as Obj

type Edit = (db: Obj) => void

function ops(db: Obj, id: string, list: WorkspaceOp[]): void {
    ;(DBState as unknown as { db: unknown }).db = db
    const result = commitWorkspaceChange(id, list, env)
    expect(result, JSON.stringify(list)).toEqual({ ok: true })
}
const write = (path: string, text: string, id = 'w1'): Edit => db => ops(db, id, [{ kind: 'write', path, text }])
const del = (path: string, id = 'w1'): Edit => db => ops(db, id, [{ kind: 'delete', path }])
const move = (from: string, to: string, id = 'w1'): Edit => db => ops(db, id, [{ kind: 'move', from, to }])
const all = (...edits: Edit[]): Edit => db => edits.forEach(edit => edit(db))
const config = (value: unknown, id = 'w1'): Edit => db => { workspaceOf(db, id).config = value as Obj }
const rename = (name: string, id = 'w1'): Edit => db => { workspaceOf(db, id).name = name }
const addWorkspace = (id: string, ...files: Obj[]): Edit => db => { listOf(db).push({ id, name: id, createdAt: 9, files }) }
const dropWorkspace = (id: string): Edit => db => { db.utilityWorkspaces = listOf(db).filter(item => item.id !== id) }
const setField = (path: string, name: string, value: unknown): Edit => db => { fileAt(db, path)[name] = value as Obj }
const nothing: Edit = () => { }

const rule = (...paths: string[]): Obj => ({ v: 1, denyPaths: paths })

function changedOnly(tree: EncodedTree): StoredTree {
    return { manifestKey: tree.manifestKey, manifest: tree.manifest, source: unitMapSource(tree.units.filter(isWrittenUnit)) }
}

let seq = 100

function encodeOver(previous: PreviousEncoding, db: Obj): Promise<EncodedTree> {
    seq++
    return encodeScoped(asDatabase(db), { env: seededEnv(seq), lists: fakeLists, seq, createdAt: NOW, previous }, SCOPE)
}

type Extras = Record<string, JsonObject>

/** `previous` with `extras` as the unknown top-level fields of those records, as a newer writer keeps them. */
function withExtras(previous: PreviousEncoding, extras: Extras): PreviousEncoding {
    return { ...previous, objects: { ...previous.objects, workspaces: new Map(Object.entries(extras)) } }
}

interface Options {
    base?: Obj[]
    mine?: Edit
    theirs?: Edit
    /** Ids of files this page could not read at boot. */
    unread?: string[]
    /** Ids of files the peer page could not read. */
    theirsUnread?: string[]
    /** Record extras of the base tree, and of the peer's commit where they differ. */
    extras?: Extras
    theirsExtras?: Extras
    /** Edits this page's acknowledged encoding. */
    old?: (old: PreviousEncoding) => void
}

interface Decided {
    prepared: Prepared
    next: PreviousEncoding
    /** The identities the decision asked to read, in order of asking. */
    needed: string[]
    calls: Array<{ id: string, before: unknown, after: unknown }>
}

async function scenario(options: Options) {
    const base = options.base ?? baseList()
    const profile = { ...clone(buildSmall(1) as unknown as Obj), utilityWorkspaces: clone(base) }
    let tree0 = encodeWith(asDatabase(profile))
    const trees: EncodedTree[] = [tree0]
    if (options.extras !== undefined) {
        tree0 = await encodeOver(withExtras(previousFrom(tree0), options.extras), profile)
        trees.push(tree0)
    }
    const keyOfFile = (id: string): string => tree0.units.find(unit => unit.identity.endsWith(`:${id}`) && unit.identity.startsWith('wsf:'))!.key
    const placeholders = (ids: readonly string[]) => new Set(ids.map(keyOfFile))
    const assembled = (ids: readonly string[] = []): Obj =>
        clone(assembleDatabase(tree0.manifest, storeOf(...trees), { placeholderWorkspaceFiles: placeholders(ids) })) as unknown as Obj

    const lost = placeholders(options.unread ?? [])
    const whole = storeOf(...trees)
    const old = previousOfTree({ manifestKey: tree0.manifestKey, manifest: tree0.manifest, source: { get: key => lost.has(key) ? undefined : whole.get(key) } })
    options.old?.(old)

    const mine = assembled(options.unread)
    options.mine?.(mine)
    const theirsDb = assembled(options.theirsUnread)

    let tree1: EncodedTree
    const commitTheirs = async (edit: Edit) => {
        edit(theirsDb)
        const previous = previousFrom(tree0)
        tree1 = await encodeOver(options.theirsExtras === undefined ? previous : withExtras(previous, options.theirsExtras), theirsDb)
    }
    await commitTheirs(options.theirs ?? nothing)

    const decide = (decision: { answers?: ConflictAnswers, collect?: boolean, seam?: boolean, target?: (target: StoredTree) => StoredTree, ids?: string[] } = {}): Decided => {
        const test = testHost()
        test.state.noWorkspaces = decision.seam === false
        let target = changedOnly(tree1)
        target = decision.target?.(target) ?? target
        // What a read can still find: the units the peer's tree names.
        const named = new Set(tree1.units.map(unit => unit.key))
        const store = storeOf(...trees, tree1)
        const needed: string[] = []
        const ids = [...decision.ids ?? []]
        for (let reads = 0; ; reads++) {
            const next = advancePrevious(old, target)
            const prepared = prepareFastForward({
                db: mine as unknown as Database, old, target, next, host: test.host, replyOwners: new Set(), env: defaultKeyEnv, lists: fakeLists,
                collect: decision.collect ?? true, answers: decision.answers, newId: () => ids.shift() ?? env.newId(),
            })
            if (prepared.kind !== 'need') {
                return { prepared, next, needed, calls: (test.state.replaced ??= []) }
            }
            expect(reads).toBeLessThan(2)
            const fetched = new Map<string, Uint8Array | undefined>()
            for (const unit of prepared.units) {
                const key = keyOfRef(unit.ref)
                needed.push(tree1.units.find(candidate => candidate.key === key)?.identity ?? key)
                fetched.set(key, named.has(key) ? store.get(key) : undefined)
            }
            const held = target.source
            target = { ...target, source: { get: key => held.get(key) ?? fetched.get(key) } }
        }
    }

    const rows = (decision: Parameters<typeof decide>[0] = {}): ConflictRecord[] => {
        const found = decide(decision).prepared
        return found.kind === 'conflict' ? found.conflicts : []
    }

    /** Applies a ready decision and returns the encoding the page adopts. */
    const apply = (found: Decided): PreviousEncoding => {
        const prepared = found.prepared
        if (prepared.kind !== 'ready') {
            throw new Error(`The prepare came to ${prepared.kind} ${prepared.kind === 'park' ? prepared.reason : JSON.stringify(prepared.kind === 'conflict' ? prepared.conflicts : prepared)}.`)
        }
        expect(applyVerified(prepared.steps).result).toBe('applied')
        expect(prepared.oracle.every(check => check())).toBe(true)
        prepared.steps.forEach(step => step.after?.())
        return prepared.next ?? found.next
    }

    /** Asks, answers every row with `choose`, decides again and applies. */
    const merge = (choose: (record: ConflictRecord) => ConflictChoice = () => 'both', ids?: string[]) => {
        const asked = rows()
        const answers: ConflictAnswers = new Map(asked.map(record => [record.id, { choice: choose(record), fingerprint: record.fingerprint }]))
        const found = decide({ answers, ids })
        const adopted = apply(found)
        const restorePoint = found.prepared.kind === 'ready' && found.prepared.restorePoint
        return { asked, found, adopted, restorePoint }
    }

    /** This page commits over `adopted`; a page still at the peer's tree takes that commit: no row, the same list. */
    const follow = async (adopted: PreviousEncoding) => {
        const tree2 = await encodeOver(adopted, mine)
        const peerOld = previousOfTree({ manifestKey: tree1.manifestKey, manifest: tree1.manifest, source: storeOf(...trees, tree1) })
        const peer = clone(assembleDatabase(tree1.manifest, storeOf(...trees, tree1), { placeholderWorkspaceFiles: placeholders(options.theirsUnread ?? []) })) as unknown as Obj
        let target = changedOnly(tree2)
        const store = storeOf(...trees, tree1, tree2)
        const test = testHost()
        for (let reads = 0; ; reads++) {
            const next = advancePrevious(peerOld, target)
            const prepared = prepareFastForward({
                db: peer as unknown as Database, old: peerOld, target, next, host: test.host, replyOwners: new Set(), env: defaultKeyEnv, lists: fakeLists, collect: true,
            })
            if (prepared.kind === 'need') {
                const fetched = new Map(prepared.units.map(unit => [keyOfRef(unit.ref), store.get(keyOfRef(unit.ref))]))
                const held = target.source
                target = { ...target, source: { get: key => held.get(key) ?? fetched.get(key) } }
                expect(reads).toBeLessThan(2)
                continue
            }
            expect(prepared.kind === 'park' ? prepared.reason : prepared.kind).toBe('ready')
            if (prepared.kind === 'ready') {
                expect(applyVerified(prepared.steps).result).toBe('applied')
                expect(prepared.oracle.every(check => check())).toBe(true)
            }
            expect(listOf(peer)).toEqual(listOf(mine))
            return
        }
    }

    /** A page still at the peer's tree cannot read this page's commit: its store lacks what only base named. */
    const followParks = async (adopted: PreviousEncoding) => {
        const tree2 = await encodeOver(adopted, mine)
        const memory = createMemoryBackend()
        const named = new Set(tree1.units.map(unit => unit.key))
        const store = storeOf(...trees, tree1)
        const held = new Map<string, Uint8Array | undefined>()
        for (const unit of [...tree1.units, ...tree2.units]) {
            held.set(unit.key, isWrittenUnit(unit) ? unit.bytes : named.has(unit.key) ? store.get(unit.key) : held.get(unit.key))
        }
        for (const [key, bytes] of held) {
            if (bytes !== undefined) {
                await memory.putUnit(key, bytes)
            }
        }
        const peerOld = previousOfTree({ manifestKey: tree1.manifestKey, manifest: tree1.manifest, source: store })
        const read = await readPeerTree(memory, tree2.manifestKey, peerOld)
        expect(read).toMatchObject({ status: 'park', reason: 'structure' })
    }

    /** The unit keys this page's next save names for `identity`, and the identities it writes. */
    const written = async (adopted: PreviousEncoding) =>
        (await planScopedEncode(mine as unknown as Database, { env: seededEnv(++seq), lists: fakeLists, seq, createdAt: NOW, previous: adopted }, SCOPE)).written

    return { mine, theirsDb, old, decide, rows, apply, merge, follow, followParks, written, commitTheirs, keyOfFile }
}

type Scenario = Awaited<ReturnType<typeof scenario>>

/** The list by content, in an order independent of positions. */
const content = (db: Obj | Database): unknown[] => [...listOf(db)]
    .map((workspace): [string, unknown, unknown[]] => [
        String(workspace.id), workspace.name,
        (workspace.files as Obj[]).map(item => `${item.path}=${item.text ?? '<unread>'}`).sort(),
    ])
    .sort((a, b) => a[0].localeCompare(b[0]))

/** The files of one workspace as `path=text`, sorted. */
const files = (db: Obj | Database, id = 'w1'): string[] => filesOf(db, id).map(item => `${item.path}=${item.text ?? '<unread>'}`).sort()

const BASE_FILES = ['AGENTS.md=rules', 'a.md=aaa', 'b.md=bbb', 'keys.txt=secret']
/** The base files of `w1` with `changes` applied: a name removed, then entries added. */
const expected = (removed: string[], ...added: string[]): string[] =>
    [...BASE_FILES.filter(item => !removed.includes(item.split('=')[0])), ...added].sort()

const ORDERS: Array<[string, boolean]> = [['', false], [' (the other save order)', true]]

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    serial = 0
    clock = 100
})
afterEach(() => { vi.restoreAllMocks() })

async function both(a: Edit, b: Edit, swapped: boolean, options: Options = {}) {
    return scenario({ ...options, mine: swapped ? b : a, theirs: swapped ? a : b })
}

// ---- WM1: what does not overlap ----

describe.each(ORDERS)('WM1 changes that do not overlap merge silently%s', (_name, swapped) => {
    const CASES: Array<[string, Edit, Edit, (db: Obj) => void]> = [
        ['two workspaces', write('a.md', 'A'), write('x.txt', 'X', 'w2'), (db) => {
            expect(files(db)).toEqual(expected(['a.md'], 'a.md=A'))
            expect(files(db, 'w2')).toEqual(['x.txt=X'])
        }],
        ['two files', write('a.md', 'A'), write('b.md', 'B'), (db) => {
            expect(files(db)).toEqual(expected(['a.md', 'b.md'], 'a.md=A', 'b.md=B'))
        }],
        ['a file added on each side', write('n1.md', 'one'), write('n2.md', 'two'), (db) => {
            expect(files(db)).toEqual(expected([], 'n1.md=one', 'n2.md=two'))
        }],
        ['a file against settings', write('a.md', 'A'), config({ v: 1, denyTools: ['t'] }), (db) => {
            expect(files(db)).toEqual(expected(['a.md'], 'a.md=A'))
            expect(configOf(db)).toEqual({ v: 1, denyTools: ['t'] })
        }],
        ['a workspace added on each side', addWorkspace('w9', file('g9', 'z.md', 'nine')), addWorkspace('w8', file('g8', 'z.md', 'eight')), (db) => {
            expect(listOf(db).map(item => item.id).sort()).toEqual(['w1', 'w2', 'w3', 'w8', 'w9'])
            expect(files(db, 'w9')).toEqual(['z.md=nine'])
            expect(files(db, 'w8')).toEqual(['z.md=eight'])
        }],
        ['a rename against an edit of the file', move('a.md', 'c.md'), write('a.md', 'new'), (db) => {
            expect(files(db)).toEqual(expected(['a.md'], 'c.md=new'))
        }],
        ['a rename chain against an edit', all(move('b.md', 'c.md'), move('a.md', 'b.md')), write('a.md', 'new'), (db) => {
            expect(files(db)).toEqual(expected(['a.md', 'b.md'], 'b.md=new', 'c.md=bbb'))
        }],
        ['a move over a file against an edit of the moved one', all(del('b.md'), move('a.md', 'b.md')), write('a.md', 'new'), (db) => {
            expect(files(db)).toEqual(expected(['a.md', 'b.md'], 'b.md=new'))
        }],
        ['a rename that changes only the case against no change of the file', move('a.md', 'A.md'), write('b.md', 'B'), (db) => {
            expect(files(db)).toEqual(expected(['a.md', 'b.md'], 'A.md=aaa', 'b.md=B'))
        }],
        ['a rename that changes only the case against an edit', move('a.md', 'A.md'), write('a.md', 'new'), (db) => {
            expect(files(db)).toEqual(expected(['a.md'], 'A.md=new'))
        }],
    ]

    test.each(CASES)('R: %s', async (_case, a, b, check) => {
        const run = await both(a, b, swapped)
        const beforeThird = workspaceOf(run.mine, 'w3')
        expect(run.rows()).toEqual([])
        const found = run.decide()
        const adopted = run.apply(found)
        check(run.mine)
        expect(workspaceOf(run.mine, 'w3')).toBe(beforeThird)
        // Each file carries the peer's mtime where its content is the peer's, else the later of the two (a file
        // mixed from both has its own test below).
        for (const workspace of listOf(run.mine)) {
            for (const item of workspace.files as Obj[]) {
                const theirs = listOf(run.theirsDb).find(other => other.id === workspace.id)?.files as Obj[] | undefined
                const peer = theirs?.find(other => other.id === item.id)
                if (peer !== undefined && peer.path === item.path && peer.text === item.text) {
                    expect(item.mtime, String(item.path)).toBe(peer.mtime)
                }
            }
        }
        await run.follow(adopted)
    })

    test('R: both orders give the same list', async () => {
        const first = await both(write('a.md', 'A'), move('b.md', 'c.md'), swapped)
        first.apply(first.decide())
        expect(files(first.mine)).toEqual(expected(['a.md', 'b.md'], 'a.md=A', 'c.md=bbb'))
    })

    test('R: a file only one page added stands after the file it followed there', async () => {
        const run = await both(write('n1.md', 'one'), write('a.md', 'A'), swapped)
        run.apply(run.decide())
        expect(filesOf(run.mine).map(item => item.path)).toEqual(['AGENTS.md', 'a.md', 'b.md', 'keys.txt', 'n1.md'])
    })

    test('R: a file added on each side: this page\'s stands after the file it followed here', async () => {
        const run = await both(write('n2.md', 'two'), write('n1.md', 'one'), swapped)
        run.apply(run.decide())
        expect(filesOf(run.mine).map(item => item.path)).toEqual(['AGENTS.md', 'a.md', 'b.md', 'keys.txt', ...swapped ? ['n1.md', 'n2.md'] : ['n2.md', 'n1.md']])
    })

    test('R: a file renamed on one page and written on the other has the size of its text and the later mtime', async () => {
        for (const mineIsLater of [false, true]) {
            const run = await both(move('a.md', 'c.md'), write('a.md', 'a longer text'), swapped)
            if (mineIsLater) {
                fileAt(run.mine, swapped ? 'a.md' : 'c.md').mtime = 10_000
            }
            const later = Math.max(...[...filesOf(run.mine), ...filesOf(run.theirsDb)].filter(item => item.id === 'f2').map(item => Number(item.mtime)))
            run.apply(run.decide())
            expect(fileAt(run.mine, 'c.md')).toMatchObject({ text: 'a longer text', size: 13, mtime: later })
        }
    })
})

// ---- WM2: the same change on both ----

describe.each(ORDERS)('WM2 the same change on both pages is one file, without a question%s', (_name, swapped) => {
    const CASES: Array<[string, Edit, Edit, string[]]> = [
        ['the same text', write('a.md', 'same'), write('a.md', 'same'), expected(['a.md'], 'a.md=same')],
        ['two new files with one path and one text', write('n.md', 'same'), write('n.md', 'same'), expected([], 'n.md=same')],
        ['a rename onto a name the other page created with the same text', move('a.md', 'n.md'), write('n.md', 'aaa'), expected(['a.md'], 'n.md=aaa')],
        ['the same settings', config(rule('q')), config(rule('q')), BASE_FILES],
    ]

    test.each(CASES)('R: %s', async (_case, a, b, want) => {
        const run = await both(a, b, swapped)
        expect(run.rows()).toEqual([])
        const adopted = run.apply(run.decide())
        expect(files(run.mine)).toEqual([...want].sort())
        const peer = filesOf(run.theirsDb)
        for (const item of filesOf(run.mine)) {
            const theirs = peer.find(other => workspacePathKey(String(other.path)) === workspacePathKey(String(item.path)))
            if (theirs !== undefined && theirs.text === item.text) {
                expect([item.id, item.mtime]).toEqual([theirs.id, theirs.mtime])
            }
        }
        await run.follow(adopted)
    })
})

// ---- WM3: delete against change ----

describe.each(ORDERS)('WM3 a change wins over a deletion without a question%s', (_name, swapped) => {
    const CASES: Array<[string, Edit, string[]]> = [
        ['the text', write('a.md', 'new'), expected(['a.md'], 'a.md=new')],
        ['the name', move('a.md', 'c.md'), expected(['a.md'], 'c.md=aaa')],
    ]

    test.each(CASES)('R: a file deleted on one page and changed in %s on the other stays', async (_case, change, want) => {
        const run = await both(del('a.md'), change, swapped, {})
        expect(run.rows()).toEqual([])
        const adopted = run.apply(run.decide())
        expect(files(run.mine)).toEqual(want)
        await run.follow(adopted)
    })

    const WHOLE: Array<[string, Edit, (db: Obj) => void]> = [
        ['a text', write('a.md', 'new'), db => expect(files(db)).toEqual(expected(['a.md'], 'a.md=new'))],
        ['a name', move('a.md', 'c.md'), db => expect(files(db)).toEqual(expected(['a.md'], 'c.md=aaa'))],
        ['a setting', config(rule('q')), (db) => {
            expect(files(db)).toEqual(BASE_FILES.slice().sort())
            expect(configOf(db)).toEqual(rule('q'))
        }],
    ]

    test.each(WHOLE)('R: a workspace deleted on one page and changed in %s on the other returns with every text', async (_case, change, check) => {
        const run = await both(dropWorkspace('w1'), change, swapped)
        expect(run.rows()).toEqual([])
        const adopted = run.apply(run.decide())
        check(run.mine)
        expect(listOf(run.mine).map(item => item.id)).toEqual(['w1', 'w2', 'w3'])
        await run.follow(adopted)
    })
})

test('R: a workspace deleted on one page stays when the other changed only a record field this build does not know', async () => {
    const run = await scenario({ mine: dropWorkspace('w1'), extras: { w1: { future: 'one' } }, theirsExtras: { w1: { future: 'peer' } } })
    const adopted = run.apply(run.decide())
    expect(listOf(run.mine).map(item => item.id)).toContain('w1')
    expect(adopted.objects?.workspaces?.get('w1')?.future).toBe('peer')
})

// ---- WM4: the same text or name changed differently ----

interface Answered { mine: string[], theirs: string[], both: string[] }

describe.each(ORDERS)('WM4 a part both pages changed differently is one row%s', (_name, swapped) => {
    /** `a` and `b`, then what each answer gives when `a` is this page's edit; with the orders swapped, mine and theirs swap. */
    const CASES: Array<[string, Edit, Edit, string[], Answered]> = [
        ['edit against edit', write('a.md', 'A'), write('a.md', 'B'), ['a.md'], {
            mine: expected(['a.md'], 'a.md=A'), theirs: expected(['a.md'], 'a.md=B'), both: expected(['a.md'], 'a.md=B', 'a (Copy).md=A'),
        }],
        ['a rename and edit against an edit', all(move('a.md', 'c.md'), write('c.md', 'A')), write('a.md', 'B'), ['c.md', 'a.md'], {
            mine: expected(['a.md'], 'c.md=A'), theirs: expected(['a.md'], 'a.md=B'), both: expected(['a.md'], 'a.md=B', 'c (Copy).md=A'),
        }],
        ['two different renames', move('a.md', 'm.md'), move('a.md', 'n.md'), ['m.md', 'n.md'], {
            mine: expected(['a.md'], 'm.md=aaa'), theirs: expected(['a.md'], 'n.md=aaa'), both: expected(['a.md'], 'n.md=aaa', 'm (Copy).md=aaa'),
        }],
        ['two new files under one path', write('n.md', 'A'), write('n.md', 'B'), ['n.md'], {
            mine: expected([], 'n.md=A'), theirs: expected([], 'n.md=B'), both: expected([], 'n.md=B', 'n (Copy).md=A'),
        }],
        ['two new paths that differ only in case', write('N.md', 'A'), write('n.md', 'B'), ['N.md', 'n.md'], {
            mine: expected([], 'N.md=A'), theirs: expected([], 'n.md=B'), both: expected([], 'n.md=B', 'N (Copy).md=A'),
        }],
    ]

    test.each(CASES)('R: %s: the row and its three answers', async (_case, a, b, paths, answered) => {
        for (const choice of ['mine', 'theirs', 'both'] as const) {
            const run = await both(a, b, swapped)
            const asked = run.rows()
            expect(asked).toHaveLength(1)
            expect(asked[0]).toMatchObject({ choices: ['mine', 'theirs', 'both'], keepBoth: 'copy', preselect: 'both', legacy: 'workspaces' })
            expect(asked[0].id).toMatch(/^workspace:w1:file:(f2|n\d+)$/)
            expect(asked[0].label).toMatchObject({ kind: 'workspaceFile', workspace: 'First' })
            const label = asked[0].label as { paths: string[] }
            expect([...label.paths].sort()).toEqual([...paths].sort())
            expect(label.paths[0]).toBe((swapped ? b : a) === a ? paths[0] : paths[paths.length - 1])
            const held = JSON.stringify(run.mine)
            expect(JSON.stringify(run.mine)).toBe(held)
            const merged = run.merge(() => choice)
            const want = choice === 'both'
                ? swapped ? null : answered.both
                : answered[(choice === 'mine') !== swapped ? 'mine' : 'theirs']
            if (want !== null) {
                expect(files(run.mine), choice).toEqual(want)
            } else {
                // The peer's version keeps the name and this page's becomes the copy.
                expect(files(run.mine)).toContain(answered.mine.filter(item => !BASE_FILES.includes(item))[0])
                expect(filesOf(run.mine).filter(item => String(item.path).includes('(Copy)'))).toHaveLength(1)
            }
            expect(merged.restorePoint).toBe(false)
            expect(new Set(filesOf(run.mine).map(item => workspacePathKey(String(item.path)))).size).toBe(filesOf(run.mine).length)
            await run.follow(merged.adopted)
        }
    })

    test('R: a copy has a fresh id, the "(Copy)" marker when the name is free, this page\'s unknown fields and stands after the group', async () => {
        const other = await scenario({ mine: all(setField('a.md', 'future', { deep: 1 }), move('a.md', 'm.md')), theirs: move('a.md', 'n.md') })
        const merged = other.merge(() => 'both', ['copy-id'])
        const copy = fileAt(other.mine, 'm (Copy).md')
        expect(copy.id).toBe('copy-id')
        expect(copy.future).toEqual({ deep: 1 })
        expect(filesOf(other.mine).map(item => item.path)).toEqual(['AGENTS.md', 'n.md', 'm (Copy).md', 'b.md', 'keys.txt'])
        await other.follow(merged.adopted)
    })

    test('R: a copy takes a name neither list holds, nor an earlier copy', async () => {
        const held = await scenario({
            mine: all(write('a.md', 'A'), write('a (Copy).md', 'mine only')), theirs: all(write('a.md', 'B'), write('a (Copy 2).md', 'theirs only')),
        })
        held.merge(() => 'both')
        expect(files(held.mine)).toEqual(expected(['a.md'], 'a.md=B', 'a (Copy).md=mine only', 'a (Copy 2).md=theirs only', 'a (Copy 3).md=A'))

        const two = await scenario({
            mine: all(write('a.md', 'A'), write('a (Copy).md', 'C')), theirs: all(write('a.md', 'B'), write('a (Copy).md', 'D')),
        })
        two.merge(() => 'both')
        const paths = filesOf(two.mine).map(item => String(item.path))
        expect(new Set(paths).size).toBe(paths.length)
        expect(files(two.mine)).toEqual(expected(['a.md'], 'a.md=B', 'a (Copy).md=D', 'a (Copy 2).md=A', 'a (Copy 3).md=C'))
    })

    test('R: a preselected answer is not applied without a choice', async () => {
        const run = await both(write('a.md', 'A'), write('a.md', 'B'), swapped)
        const before = JSON.stringify(run.mine)
        expect(run.decide().prepared.kind).toBe('conflict')
        expect(JSON.stringify(run.mine)).toBe(before)
    })
})

// ---- WM5: files that meet at one name ----

describe('WM5 files that meet at one name are one row', () => {
    const CASES: Array<[string, Edit, Edit, string[], Answered]> = [
        ['a rename onto a file created there', move('a.md', 'n.md'), write('n.md', 'B'), ['n.md', 'a.md'], {
            mine: expected(['a.md'], 'n.md=aaa'), theirs: expected([], 'n.md=B'), both: expected([], 'n.md=B', 'n (Copy).md=aaa'),
        }],
        ['a delete and create against an edit', all(del('a.md'), write('a.md', 'A')), write('a.md', 'B'), ['a.md'], {
            mine: expected(['a.md'], 'a.md=A'), theirs: expected(['a.md'], 'a.md=B'), both: expected(['a.md'], 'a.md=B', 'a (Copy).md=A'),
        }],
        ['a move over a file against an edit of that file', all(del('b.md'), move('a.md', 'b.md')), write('b.md', 'B'), ['b.md', 'a.md'], {
            mine: expected(['a.md', 'b.md'], 'b.md=aaa'), theirs: expected(['b.md'], 'b.md=B'), both: expected(['b.md'], 'b.md=B', 'b (Copy).md=aaa'),
        }],
        ['a rename chain with one overlapping text', all(move('b.md', 'c.md'), move('a.md', 'b.md'), write('c.md', 'mine-b')), write('b.md', 'theirs-b'), ['b.md', 'c.md', 'a.md'], {
            mine: expected(['a.md', 'b.md'], 'b.md=aaa', 'c.md=mine-b'), theirs: expected(['b.md'], 'b.md=theirs-b'), both: expected(['b.md'], 'b.md=theirs-b', 'b (Copy).md=aaa', 'c (Copy).md=mine-b'),
        }],
    ]

    test.each(CASES)('R: %s', async (_case, a, b, paths, answered) => {
        for (const choice of ['mine', 'theirs', 'both'] as const) {
            const run = await both(a, b, false)
            const asked = run.rows()
            expect(asked).toHaveLength(1)
            const label = asked[0].label as { paths: string[] }
            expect([...label.paths].sort()).toEqual([...paths].sort())
            const merged = run.merge(() => choice)
            expect(files(run.mine), choice).toEqual(answered[choice])
            expect(new Set(filesOf(run.mine).map(item => workspacePathKey(String(item.path)))).size).toBe(filesOf(run.mine).length)
            expect(new Set(filesOf(run.mine).map(item => item.id)).size).toBe(filesOf(run.mine).length)
            await run.follow(merged.adopted)
        }
    })

    test.each(CASES)('R: %s, the other order: one row too, and no name twice', async (_case, a, b) => {
        for (const choice of ['mine', 'theirs', 'both'] as const) {
            const run = await both(a, b, true)
            expect(run.rows()).toHaveLength(1)
            run.merge(() => choice)
            expect(new Set(filesOf(run.mine).map(item => workspacePathKey(String(item.path)))).size).toBe(filesOf(run.mine).length)
        }
    })

    test('R: keep theirs gives the renamed file its old name back', async () => {
        const run = await both(move('a.md', 'n.md'), write('n.md', 'B'), false)
        run.merge(() => 'theirs')
        expect(fileAt(run.mine, 'a.md').id).toBe('f2')
    })
})

// ---- WM6: settings ----

const SCRIPT = { id: 's', body: 'x' }
const HOOKS = { v: 1, rules: [] }

describe.each(ORDERS)('WM6 settings both pages changed are one row, taken whole%s', (_name, swapped) => {
    const a = config(rule('keys.txt'))
    const b = config({ v: 1, hooks: HOOKS, scripts: [SCRIPT] })
    const wsOf = (db: Obj) => Object.fromEntries(Object.entries(workspaceOf(db, 'w1')).filter(([name]) => name !== 'files'))

    test('R: the three answers', async () => {
        for (const choice of ['mine', 'theirs', 'both'] as const) {
            const run = await both(a, b, swapped)
            const mineWs = wsOf(run.mine)
            const theirsWs = wsOf(run.theirsDb)
            const asked = run.rows()
            expect(asked).toHaveLength(1)
            expect(asked[0]).toMatchObject({ id: 'workspace:w1:settings', keepBoth: 'restore-point', preselect: 'both', choices: ['mine', 'theirs', 'both'] })
            const merged = run.merge(() => choice)
            expect(wsOf(run.mine)).toEqual(choice === 'theirs' ? theirsWs : mineWs)
            expect(merged.restorePoint).toBe(choice === 'both')
            await run.follow(merged.adopted)
        }
    })

    test('R: beside a file row in the same workspace each combination of answers applies', async () => {
        for (const settings of ['mine', 'theirs', 'both'] as const) {
            for (const fileChoice of ['mine', 'theirs', 'both'] as const) {
                const run = await both(all(a, write('a.md', 'A')), all(b, write('a.md', 'B')), swapped)
                const theirsWs = wsOf(run.theirsDb)
                const mineWs = wsOf(run.mine)
                const mineText = String(fileAt(run.mine, 'a.md').text)
                const theirsText = String(fileAt(run.theirsDb, 'a.md').text)
                expect(run.rows()).toHaveLength(2)
                const merged = run.merge(record => record.id.endsWith(':settings') ? settings : fileChoice)
                expect(wsOf(run.mine)).toEqual(settings === 'theirs' ? theirsWs : mineWs)
                expect(fileAt(run.mine, 'a.md').text).toBe(fileChoice === 'mine' ? mineText : theirsText)
                await run.follow(merged.adopted)
            }
        }
    })

    test('R: the name, a skill list and a field this build does not know travel with the version taken', async () => {
        const run = await both(all(rename('mine name'), config({ v: 1, enabledSkills: ['s'] })), (db) => { workspaceOf(db, 'w1').future = 'theirs' }, swapped)
        run.merge(() => 'theirs')
        expect(wsOf(run.mine)).toEqual(wsOf(run.theirsDb))
    })
})

// ---- WM7: an answer holds only over what was asked ----

describe('WM7 an answer is asked again when the row changed, and holds when it did not', () => {
    const answersOf = (asked: ConflictRecord[], choice: ConflictChoice): ConflictAnswers =>
        new Map(asked.map(record => [record.id, { choice, fingerprint: record.fingerprint }]))
    const asking = async () => {
        const run = await scenario({ mine: write('a.md', 'A'), theirs: write('a.md', 'B') })
        const answers = answersOf(run.rows(), 'both')
        return { run, answers }
    }
    const askedAgain = (run: Scenario, answers: ConflictAnswers): void => {
        expect(run.decide({ answers }).prepared.kind).toBe('conflict')
    }

    test('R: this page edits the file', async () => {
        const { run, answers } = await asking()
        write('a.md', 'A2')(run.mine)
        askedAgain(run, answers)
    })

    test('R: the peer edits the file', async () => {
        const { run, answers } = await asking()
        await run.commitTheirs(write('a.md', 'B2'))
        askedAgain(run, answers)
    })

    test('R: a new file joins the group', async () => {
        const run = await scenario({ mine: move('a.md', 'n.md'), theirs: write('n.md', 'B') })
        const answers = answersOf(run.rows(), 'both')
        write('a.md', 'third')(run.mine)
        askedAgain(run, answers)
    })

    test('R: a deny rule turns the copy into a restore point', async () => {
        const { run, answers } = await asking()
        config(rule('a.md'))(run.mine)
        const asked = run.rows({ answers })
        expect(asked.map(record => record.keepBoth)).toEqual(['restore-point'])
    })

    test('R: the peer changes the settings again', async () => {
        const run = await scenario({ mine: config({ v: 1, denyTools: ['m'] }), theirs: config(rule('q')) })
        const asked = run.rows()
        expect(asked.map(record => record.id)).toEqual(['workspace:w1:settings'])
        await run.commitTheirs(config({ v: 1 }))
        askedAgain(run, answersOf(asked, 'theirs'))
    })

    test('R: the peer renames a file of the row', async () => {
        const { run, answers } = await asking()
        await run.commitTheirs(move('a.md', 'z.md'))
        askedAgain(run, answers)
    })

    test('R: the peer sets a field this build does not know', async () => {
        const { run, answers } = await asking()
        await run.commitTheirs(setField('a.md', 'future', 'x'))
        askedAgain(run, answers)
    })

    test('R: a rule that arrives after a silent plan turns a rename against an edit into a row', async () => {
        const run = await scenario({ mine: move('a.md', 'c.md'), theirs: write('a.md', 'B') })
        expect(run.decide().prepared.kind).toBe('ready')
        config(rule('a.md'))(run.mine)
        expect(run.rows()).toHaveLength(1)
    })

    test('R: a write to another file leaves the answer standing, and is in the result', async () => {
        const { run, answers } = await asking()
        write('b.md', 'later')(run.mine)
        const adopted = run.apply(run.decide({ answers }))
        expect(files(run.mine)).toEqual(expected(['a.md', 'b.md'], 'a.md=B', 'a (Copy).md=A', 'b.md=later'))
        await run.follow(adopted)
    })

    test('R: a rewrite with the same text asks nothing', async () => {
        const { run, answers } = await asking()
        write('a.md', 'A')(run.mine)
        expect(run.decide({ answers }).prepared.kind).toBe('ready')
    })
})

// ---- WM8: texts the read did not fetch ----

describe('WM8 a text under an unchanged unit is read, never taken from another text', () => {
    test('R: a file this page deleted and the peer only renamed: the unit is needed, then the text is there', async () => {
        const run = await scenario({ mine: all(del('a.md'), write('b.md', 'B')), theirs: move('a.md', 'c.md') })
        const found = run.decide()
        expect(found.needed).toEqual(['wsf:w1:f2'])
        run.apply(found)
        expect(files(run.mine)).toEqual(expected(['a.md', 'b.md'], 'b.md=B', 'c.md=aaa'))
    })

    test('R: keep theirs of a row whose text this page edited needs the base text', async () => {
        const run = await scenario({ mine: all(move('a.md', 'm.md'), write('m.md', 'edited')), theirs: move('a.md', 'n.md') })
        const asked = run.rows()
        const found = run.decide({ answers: new Map(asked.map(record => [record.id, { choice: 'theirs' as const, fingerprint: record.fingerprint }])) })
        expect(found.needed).toEqual(['wsf:w1:f2'])
        run.apply(found)
        expect(files(run.mine)).toEqual(expected(['a.md'], 'n.md=aaa'))
    })
})

// ---- WM9: no base entry ----

describe('WM9 without a base entry a difference is asked and nothing is dropped', () => {
    test('N: the record entry is missing', async () => {
        const run = await scenario({
            mine: all(write('a.md', 'A'), write('only.md', 'mine only')), theirs: write('b.md', 'B'),
            old: (old) => { delete old.objects!.workspaces },
        })
        const asked = run.rows()
        expect(asked.map(record => record.id).sort()).toEqual(['workspace:w1:file:f2', 'workspace:w1:file:f3'])
        run.merge(() => 'mine')
        expect(files(run.mine)).toEqual(expected(['a.md'], 'a.md=A', 'only.md=mine only'))
    })
})

// ---- WM10: files without text, and unknown data ----

const UNREAD: Options = { unread: ['f2'] }

describe('WM10 a file this page could not read at boot', () => {
    const renamedUnread = move('a.md', 'renamed.md')

    test('R: theirs has a new text: it is readable again', async () => {
        const run = await scenario({ ...UNREAD, mine: write('b.md', 'B'), theirs: all(write('a.md', 'healed'), move('a.md', 'c.md')) })
        const adopted = run.apply(run.decide())
        expect(files(run.mine)).toEqual(expected(['a.md', 'b.md'], 'b.md=B', 'c.md=healed'))
        await run.follow(adopted)
    })

    test('R: theirs has a new text where base knows the unread unit\'s digest: taken with no row', async () => {
        const run = await scenario({
            ...UNREAD, mine: write('b.md', 'B'), theirs: write('a.md', 'healed'),
            old: (old) => { old.units = new Map(old.units).set('wsf:w1:f2', { ...old.units.get('wsf:w1:f2')!, digest: 'digest of a unit that did not read' }) },
        })
        expect(run.rows()).toEqual([])
        run.apply(run.decide())
        expect(files(run.mine)).toEqual(expected(['a.md', 'b.md'], 'a.md=healed', 'b.md=B'))
    })

    test('R: theirs only renamed it: theirs\' name, still unread, and the next save names the unit', async () => {
        const run = await scenario({ ...UNREAD, mine: write('b.md', 'B'), theirs: move('a.md', 'c.md') })
        const adopted = run.apply(run.decide())
        expect(files(run.mine)).toEqual(expected(['a.md', 'b.md'], 'b.md=B', 'c.md=<unread>'))
        expect(adopted.units.get('wsf:w1:f2')?.key).toBe(run.keyOfFile('f2'))
    })

    test('R: renamed here, not changed there: this page\'s name, still unread', async () => {
        const run = await scenario({ ...UNREAD, mine: renamedUnread, theirs: write('b.md', 'B') })
        run.apply(run.decide())
        expect(files(run.mine)).toEqual(expected(['a.md', 'b.md'], 'b.md=B', 'renamed.md=<unread>'))
    })

    test('R: renamed here, a new text there: silently this page\'s name with the peer\'s text', async () => {
        const run = await scenario({ ...UNREAD, mine: renamedUnread, theirs: write('a.md', 'healed') })
        expect(run.rows()).toEqual([])
        run.apply(run.decide())
        expect(files(run.mine)).toEqual(expected(['a.md'], 'renamed.md=healed'))
    })

    test('R: renamed differently there: a row; keep mine takes the new text, keep both is the restore point', async () => {
        for (const [choice, want] of [['mine', 'renamed.md=healed'], ['theirs', 'other.md=healed'], ['both', 'renamed.md=healed']] as const) {
            const run = await scenario({ ...UNREAD, mine: renamedUnread, theirs: all(write('a.md', 'healed'), move('a.md', 'other.md')) })
            expect(run.rows()).toHaveLength(1)
            expect(run.rows()[0].keepBoth).toBe('restore-point')
            const merged = run.merge(() => choice)
            expect(files(run.mine)).toEqual(expected(['a.md'], want))
            expect(merged.restorePoint).toBe(choice === 'both')
        }
    })

    test('R: renamed here onto a name the peer created: a row, keep both is the restore point', async () => {
        const run = await scenario({ ...UNREAD, mine: move('a.md', 'n.md'), theirs: write('n.md', 'B') })
        const asked = run.rows()
        expect(asked.map(record => record.keepBoth)).toEqual(['restore-point'])
        run.merge(() => 'mine')
        expect(files(run.mine)).toEqual(expected(['a.md'], 'n.md=<unread>'))
    })

    test('R: deleted there: it stays under this page\'s name and the next save names the old unit', async () => {
        const run = await scenario({
            ...UNREAD, mine: renamedUnread, theirs: all(del('a.md'), move('b.md', 'bb.md')),
            extras: { w1: { future: 'one' } }, theirsExtras: { w1: { future: 'peer' } },
        })
        const found = run.decide()
        const adopted = run.apply(found)
        expect(files(run.mine)).toEqual(expected(['a.md', 'b.md'], 'bb.md=bbb', 'renamed.md=<unread>'))
        expect(adopted.units.get('wsf:w1:f2')?.key).toBe(run.keyOfFile('f2'))
        expect(adopted.objects?.workspaces?.get('w1')).toEqual(found.next.objects?.workspaces?.get('w1'))
        const written = await run.written(adopted)
        expect(written.has('wsf:w1:f2')).toBe(false)
        const tree = await encodeOver(adopted, run.mine)
        const record = tree.units.find(unit => unit.identity === 'ws:w1')
        if (record === undefined || !isWrittenUnit(record)) {
            throw new Error('The record was not written.')
        }
        const parsed = readUnit(record.bytes, UNIT_TYPE.workspace)
        const body = (parsed.status === 'ok' ? parsed.value.body : {}) as unknown as WorkspaceRecord & { future?: string }
        expect(body.future).toBe('peer')
        expect(body.files.find(item => item.id === 'f2')?.ref[0]).toBeDefined()
        await run.followParks(adopted)
    })

    test('R: the workspace deleted there: it stays, keeps its record extras and names the unread file\'s old unit', async () => {
        const run = await scenario({ ...UNREAD, mine: renamedUnread, theirs: dropWorkspace('w1'), extras: { w1: { future: 'one' } } })
        const adopted = run.apply(run.decide())
        expect(files(run.mine)).toEqual(expected(['a.md'], 'renamed.md=<unread>'))
        expect(adopted.units.get('wsf:w1:f2')?.key).toBe(run.keyOfFile('f2'))
        expect(adopted.objects?.workspaces?.get('w1')?.future).toBe('one')
        await run.followParks(adopted)
    })

    test('R: written again with a new text here, not changed there: this page\'s text', async () => {
        const run = await scenario({ ...UNREAD, mine: write('a.md', 'typed again'), theirs: write('b.md', 'B') })
        run.apply(run.decide())
        expect(files(run.mine)).toEqual(expected(['a.md', 'b.md'], 'a.md=typed again', 'b.md=B'))
    })

    test('R: edited here and unread there, renamed or not: this page\'s text under the peer\'s name', async () => {
        for (const [theirs, name] of [[write('b.md', 'B'), 'a.md'], [all(write('b.md', 'B'), move('a.md', 'c.md')), 'c.md']] as const) {
            const run = await scenario({ theirsUnread: ['f2'], mine: write('a.md', 'edited'), theirs })
            expect(run.rows()).toEqual([])
            run.apply(run.decide())
            expect(files(run.mine)).toEqual(expected(['a.md', 'b.md'], 'b.md=B', `${name}=edited`))
        }
    })
})

describe.each(ORDERS)('WM10 unknown data%s', (_name, swapped) => {
    test('R: unknown workspace, file and record fields are there after the merge', async () => {
        const run = await both(all(write('a.md', 'A'), (db) => { fileAt(db, 'b.md').mineOnly = 'm' }), (db) => {
            workspaceOf(db, 'w1').futureWorkspace = 'w'
            fileAt(db, 'keys.txt').futureFile = 'f'
        }, swapped, { extras: { w1: { futureRecord: 'r' } } })
        const adopted = run.apply(run.decide())
        expect(workspaceOf(run.mine, 'w1').futureWorkspace).toBe('w')
        expect(fileAt(run.mine, 'keys.txt').futureFile).toBe('f')
        expect(fileAt(run.mine, 'b.md').mineOnly).toBe('m')
        expect(adopted.objects?.workspaces?.get('w1')?.futureRecord).toBe('r')
        await run.follow(adopted)
    })

    test('R: an unknown file field set on one page is kept beside an edit of the other, and against a deletion', async () => {
        for (const other of [write('a.md', 'A'), del('a.md')]) {
            const run = await both(setField('a.md', 'future', 1), other, swapped)
            expect(run.rows()).toEqual([])
            const adopted = run.apply(run.decide())
            expect(fileAt(run.mine, 'a.md').future).toBe(1)
            await run.follow(adopted)
        }
    })

    test('R: two different values of an unknown file field are a row', async () => {
        const run = await both(setField('a.md', 'future', 1), setField('a.md', 'future', 2), swapped)
        expect(run.rows()).toHaveLength(1)
        const merged = run.merge(() => 'both')
        expect(filesOf(run.mine).map(item => item.future).filter(value => value !== undefined).sort()).toEqual([1, 2])
        await run.follow(merged.adopted)
    })
})

// ---- WM11: guard entries ----

async function hits(run: Scenario, adopted: PreviousEncoding, found: Decided, db: Obj = run.mine): Promise<boolean> {
    const armed = createGuardB(() => 0)
    armed.arm(found.prepared.kind === 'ready' ? found.prepared.guard : [])
    const plan = await planScopedEncode(db as unknown as Database, { env: seededEnv(++seq), lists: fakeLists, seq, createdAt: NOW, previous: adopted }, SCOPE)
    return armed.check(plan.written, () => undefined) !== null
}

describe('WM11 the guard entries of a merge', () => {
    test('R: a workspace deleted there and a setting changed here: the next plan does not hit', async () => {
        const run = await scenario({ mine: config(rule('q')), theirs: dropWorkspace('w1') })
        const found = run.decide()
        const adopted = run.apply(found)
        expect(await hits(run, adopted, found)).toBe(false)
    })

    test('R: a file renamed here onto a name created there, its text edited there, keep mine: no hit', async () => {
        const run = await scenario({ mine: move('a.md', 'n.md'), theirs: all(write('a.md', 'edited'), write('n.md', 'B')) })
        const merged = run.merge(() => 'mine')
        expect(await hits(run, merged.adopted, merged.found)).toBe(false)
    })

    test('R: after a rename and edit merged, a rewrite with the same text: no hit', async () => {
        const run = await scenario({ mine: move('a.md', 'c.md'), theirs: write('a.md', 'new') })
        const found = run.decide()
        const adopted = run.apply(found)
        write('c.md', 'new')(run.mine)
        expect(await hits(run, adopted, found)).toBe(false)
    })

    test('R: edited on both, keep mine, then the base text typed here: no hit', async () => {
        const run = await scenario({ mine: write('a.md', 'A'), theirs: write('a.md', 'B') })
        const merged = run.merge(() => 'mine')
        write('a.md', 'aaa')(run.mine)
        expect(await hits(run, merged.adopted, merged.found)).toBe(false)
    })

    test('R: keep theirs of a file renamed here, then its old text typed under the peer\'s name: hit', async () => {
        const run = await scenario({ mine: move('a.md', 'c.md'), theirs: all(write('a.md', 'peer'), move('a.md', 'd.md')) })
        const { found, adopted } = run.merge(() => 'theirs')
        if (found.prepared.kind !== 'ready') {
            throw new Error(`The prepare came to ${found.prepared.kind}.`)
        }
        // Armed, then disarmed of what the result keeps, as the fast-forward does.
        const guard = createGuardB(() => 0)
        guard.arm(found.prepared.guard)
        const kept = guard.check(found.prepared.disarm ?? new Map(), () => undefined)
        guard.disarm(kept?.entries.filter(entry => entry.kind === 'unit') ?? [])
        write('d.md', 'aaa')(run.mine)
        expect(guard.check(await run.written(adopted), () => undefined)).not.toBeNull()
    })

    test('R: the base text of a file the peer edited put back: hit', async () => {
        const run = await scenario({ mine: write('b.md', 'B'), theirs: write('a.md', 'peer') })
        const found = run.decide()
        const adopted = run.apply(found)
        write('a.md', 'aaa')(run.mine)
        expect(await hits(run, adopted, found)).toBe(true)
    })
})

// ---- WM12: what a taken version turns off ----

describe('WM12 the page is told what each workspace now runs', () => {
    const mine = { v: 1, enabledMcp: [{ id: 'server' }], denyTools: ['m'] }
    const theirs = { v: 1, denyTools: ['t'] }

    test.each<[ConflictChoice, unknown]>([['theirs', theirs], ['mine', mine]])('R: keep %s reports the config the result has', async (choice, after) => {
        const run = await scenario({ mine: config(mine), theirs: config(theirs) })
        const merged = run.merge(() => choice)
        expect(merged.found.calls).toEqual([{ id: 'w1', before: mine, after }])
    })

    test('R: a workspace the peer removed is reported with no config left', async () => {
        const base = baseList()
        base[0].config = mine
        const run = await scenario({ base, theirs: dropWorkspace('w1') })
        const found = run.decide()
        run.apply(found)
        expect(found.calls).toEqual([{ id: 'w1', before: mine, after: undefined }])
    })
})

// ---- WM13: limits ----

describe('WM13 a merge keeps everything over a limit, and growth is then refused', () => {
    test('R: 501 files', async () => {
        const base = baseList()
        const held = base[0].files as Obj[]
        for (let index = held.length; index < 499; index++) {
            held.push(file(`g${index}`, `g/${index}.txt`, 'x'))
        }
        const run = await scenario({ base, mine: write('m.md', 'mm'), theirs: write('t.md', 'tt') })
        run.apply(run.decide())
        expect(filesOf(run.mine)).toHaveLength(501)
        ;(DBState as unknown as { db: unknown }).db = run.mine
        expect(commitWorkspaceChange('w1', [{ kind: 'write', path: 'new.md', text: 'n' }], env)).toMatchObject({ ok: false, error: { code: 'too-many-files' } })
        expect(commitWorkspaceChange('w1', [{ kind: 'write', path: 'm.md', text: 'm' }], env)).toEqual({ ok: true })
        expect(commitWorkspaceChange('w1', [{ kind: 'delete', path: 't.md' }], env)).toEqual({ ok: true })
    })

    test('R: over 25 MiB', async () => {
        const base = baseList()
        ;(base[0].files as Obj[])[0].size = 24 * 1024 * 1024
        const big = (path: string): Edit => (db) => { filesOf(db).push({ id: path, path, text: 'xxxxxxxxxx', size: 900_000, mtime: 9 }) }
        const run = await scenario({ base, mine: big('m.md'), theirs: big('t.md') })
        run.apply(run.decide())
        expect(filesOf(run.mine)).toHaveLength(6)
        ;(DBState as unknown as { db: unknown }).db = run.mine
        expect(commitWorkspaceChange('w1', [{ kind: 'write', path: 'new.md', text: 'n' }], env)).toMatchObject({ ok: false, error: { code: 'workspace-too-large' } })
        expect(commitWorkspaceChange('w1', [{ kind: 'write', path: 'b.md', text: 'bbbbbbbbbbbbbbbbbbbb' }], env)).toMatchObject({ ok: false })
        expect(commitWorkspaceChange('w1', [{ kind: 'write', path: 'b.md', text: 'b' }], env)).toEqual({ ok: true })
        expect(commitWorkspaceChange('w1', [{ kind: 'delete', path: 'm.md' }], env)).toEqual({ ok: true })
    })
})

// ---- WM14: the property ----

const NAMES = ['a.md', 'b.md', 'keys.txt', 'n.md', 'c.md', 'A.md']
const RULES = ['a.md', 'b.md', 'keys.txt', 'c.md', 'n.md']

/** One random edit of a page, through the workspace model; a refused change leaves the page as it was. */
function randomEdit(db: Obj, rng: () => number, who: string): void {
    const pick = <T,>(list: readonly T[]): T => list[Math.floor(rng() * list.length)]
    const held = filesOf(db)
    const paths = held.map(item => String(item.path))
    const run = (list: WorkspaceOp[]): void => {
        ;(DBState as unknown as { db: unknown }).db = db
        commitWorkspaceChange('w1', list, env)
    }
    const present = paths.length === 0 ? null : pick(paths)
    switch (pick(['write', 'write', 'same', 'delete', 'recreate', 'move', 'move', 'over', 'case', 'create', 'settings', 'deny'])) {
        case 'write':
            if (present !== null) { run([{ kind: 'write', path: present, text: `${who}-${++serial}` }]) }
            break
        case 'same':
            if (present !== null) { run([{ kind: 'write', path: present, text: String(fileAt(db, present).text) }]) }
            break
        case 'delete':
            if (present !== null) { run([{ kind: 'delete', path: present }]) }
            break
        case 'recreate':
            if (present !== null) {
                const text = String(fileAt(db, present).text)
                run([{ kind: 'delete', path: present }, { kind: 'write', path: present, text }])
            }
            break
        case 'move':
            if (present !== null) { run([{ kind: 'move', from: present, to: pick(NAMES) }]) }
            break
        case 'over': {
            const to = pick(NAMES)
            if (present !== null && to !== present && paths.includes(to)) {
                run([{ kind: 'delete', path: to }, { kind: 'move', from: present, to }])
            }
            break
        }
        case 'case':
            if (present !== null) {
                const name = present[0]
                run([{ kind: 'move', from: present, to: (name === name.toLowerCase() ? name.toUpperCase() : name.toLowerCase()) + present.slice(1) }])
            }
            break
        case 'create':
            run([{ kind: 'write', path: pick(NAMES), text: `${who}-${++serial}` }])
            break
        case 'settings':
            workspaceOf(db, 'w1').config = { ...workspaceOf(db, 'w1').config as Obj, v: 1, denyTools: [`t_${who}`] }
            break
        default: {
            const current = ((workspaceOf(db, 'w1').config as Obj | undefined)?.denyPaths ?? []) as string[]
            const next = rng() < 0.3 ? [] : [...new Set([...current, pick(RULES)])].sort()
            workspaceOf(db, 'w1').config = { ...workspaceOf(db, 'w1').config as Obj, v: 1, denyPaths: next }
        }
    }
}

describe('WM14 random pairs of edit sequences', () => {
    test('R: in both orders and under each answer, names and ids are distinct, nothing changed is lost, no text leaves a rule, and the peer takes the result', async () => {
        const PAIRS = 300
        for (let pair = 0; pair < PAIRS; pair++) {
            const rng = mulberry32(2939 + pair)
            const count = () => 2 + Math.floor(rng() * 4)
            const sides = [0, 1].map((index) => {
                const seed = Math.floor(rng() * 1e9)
                const steps = count()
                return (db: Obj): void => {
                    const own = mulberry32(seed)
                    serial = 10_000 * (index + 1)
                    for (let step = 0; step < steps; step++) {
                        randomEdit(db, own, index === 0 ? 'p' : 'q')
                    }
                }
            })
            /** The files of each answer in the first order, by name without case and text. */
            const first = new Map<ConflictChoice, string>()
            let third: Obj[] = []
            for (const [order, choice] of [false, true].flatMap(order => (['mine', 'theirs', 'both'] as const).map(item => [order, item] as const))) {
            const run = await both(sides[0], sides[1], order)
            const mineBefore = clone(filesOf(run.mine))
            const theirsBefore = clone(filesOf(run.theirsDb))
            const views = [workspaceOf(run.mine, 'w1').config, workspaceOf(run.theirsDb, 'w1').config]
            const asked = run.rows()
            const merged = run.merge(() => choice)
            const result = filesOf(run.mine)
            const where = `pair ${pair} ${choice} ${order ? 'swapped' : ''}`
            expect(new Set(result.map(item => workspacePathKey(String(item.path)))).size, where).toBe(result.length)
            expect(new Set(result.map(item => item.id)).size, where).toBe(result.length)

            const baseFiles = baseList()[0].files as Obj[]
            const inRow = new Set(asked.flatMap(record => record.label.kind === 'workspaceFile' ? record.label.paths.map(workspacePathKey) : []))
            const texts = new Set(result.map(item => item.text))
            const names = new Set(result.map(item => workspacePathKey(String(item.path))))
            for (const [side, before] of [['mine', mineBefore], ['theirs', theirsBefore]] as const) {
                for (const item of before) {
                    const base = baseFiles.find(other => other.id === item.id)
                    const rewritten = base === undefined && baseFiles.some(other => other.path === item.path && other.text === item.text && !before.some(held => held.id === other.id))
                    if (rewritten) {
                        continue
                    }
                    // Keep both with a restore point keeps the peer's state in that point, not in the list.
                    const restored = asked.some(record => record.label.kind === 'workspaceFile' && record.keepBoth === 'restore-point'
                        && record.label.paths.some(path => workspacePathKey(path) === workspacePathKey(String(item.path))))
                    const asMine = choice === 'mine' ? side === 'mine' : choice === 'theirs' ? side === 'theirs' : side === 'mine' || !restored
                    const key = workspacePathKey(String(item.path))
                    const asked_ = inRow.has(key)
                    if ((base === undefined || base.text !== item.text) && (!asked_ || asMine)) {
                        expect(texts.has(item.text), `${where}: ${side} text ${item.text}`).toBe(true)
                    }
                    if ((base === undefined || base.path !== item.path) && !asked_) {
                        expect(names.has(key), `${where}: ${side} name ${item.path}`).toBe(true)
                    }
                }
            }
            // A changed text stays covered by every rule that covered every place it stood.
            for (const item of result) {
                const stood = [...mineBefore, ...theirsBefore].filter(other => other.text === item.text)
                const changed = stood.some(other => baseFiles.find(base => base.id === other.id)?.text !== other.text)
                if (!changed) {
                    continue
                }
                for (const view of views) {
                    const covered = stood.every(other => leavesDenyRule(view, String(other.path), 'zz-nowhere-9.bin') === true)
                    if (covered) {
                        expect(leavesDenyRule(view, String(stood[0].path), String(item.path)), `${where}: ${item.path}`).toBe(false)
                    }
                }
            }
            await run.follow(merged.adopted)
            // Without a row both save orders agree; with one, keep mine in one order is keep theirs in the other.
            const low = JSON.stringify(result.map(item => [workspacePathKey(String(item.path)), item.text]).sort())
            if (!order) {
                first.set(choice, low)
            } else if (asked.length === 0 || choice !== 'both') {
                const other = asked.length === 0 || choice === 'both' ? choice : choice === 'mine' ? 'theirs' : 'mine'
                expect(low, `${where} other order`).toBe(first.get(other))
            }
            third = clone(listOf(run.mine))
            }
            const later = await scenario({ mine: write('third.md', 't'), theirs: (db) => { db.utilityWorkspaces = clone(third) } })
            expect(later.rows(), `pair ${pair} third page`).toEqual([])
            later.apply(later.decide())
            expect(files(later.mine), `pair ${pair} third page`).toEqual([...files({ utilityWorkspaces: third }), 'third.md=t'].sort())
        }
    }, 540_000)

    test('R: adding rewrites with the same text changes neither the rows nor the content', async () => {
        for (let pair = 0; pair < 60; pair++) {
            const rng = mulberry32(5000 + pair)
            const seeds = [Math.floor(rng() * 1e9), Math.floor(rng() * 1e9)]
            const side = (index: number, rewrite: boolean): Edit => (db) => {
                const own = mulberry32(seeds[index])
                serial = 10_000 * (index + 1)
                for (let step = 0; step < 3; step++) {
                    randomEdit(db, own, index === 0 ? 'p' : 'q')
                }
                if (rewrite) {
                    serial = 90_000 + index
                    for (const item of clone(filesOf(db))) {
                        ;(DBState as unknown as { db: unknown }).db = db
                        commitWorkspaceChange('w1', [{ kind: 'write', path: String(item.path), text: String(item.text) }], env)
                    }
                }
            }
            const results: unknown[] = []
            for (const rewrite of [false, true]) {
                const run = await scenario({ mine: side(0, rewrite), theirs: side(1, rewrite) })
                const asked = run.rows()
                run.merge(() => 'both')
                results.push({ rows: asked.map(record => record.id.replace(/n\d+/, 'new')).sort(), content: content(run.mine) })
            }
            expect(results[1], `pair ${pair}`).toEqual(results[0])
        }
    }, 120_000)

    test('R: a third page with its own file takes the merged list and keeps the file', async () => {
        const first = await scenario({ mine: write('a.md', 'A'), theirs: write('a.md', 'B') })
        first.merge(() => 'both')
        const third = await scenario({ mine: write('third.md', 't'), theirs: all(write('a.md', 'B'), write('a (Copy).md', 'A')) })
        expect(third.rows()).toEqual([])
        third.apply(third.decide())
        expect(files(third.mine)).toEqual(expected(['a.md'], 'a.md=B', 'a (Copy).md=A', 'third.md=t'))
    })
})

// ---- WM15: a page that cannot ask ----

describe('WM15 a page that cannot ask', () => {
    test('R: merges what does not overlap', async () => {
        const run = await scenario({ mine: write('a.md', 'A'), theirs: write('b.md', 'B') })
        run.apply(run.decide({ collect: false }))
        expect(files(run.mine)).toEqual(expected(['a.md', 'b.md'], 'a.md=A', 'b.md=B'))
    })

    test.each<[string, Edit, Edit]>([
        ['a file row', write('a.md', 'A'), write('a.md', 'B')],
        ['a settings row', config(rule('q')), config(rule('r'))],
    ])('G: parks on %s with the list untouched', async (_name, mine, theirs) => {
        const run = await scenario({ mine, theirs })
        const before = JSON.stringify(run.mine)
        const found = run.decide({ collect: false, answers: new Map() })
        expect(found.prepared).toEqual({ kind: 'park', reason: 'workspaces' })
        expect(JSON.stringify(run.mine)).toBe(before)
    })

    test('G: without the workspace seam every change parks', async () => {
        const run = await scenario({ mine: write('a.md', 'A'), theirs: write('b.md', 'B') })
        expect(run.decide({ seam: false }).prepared).toEqual({ kind: 'park', reason: 'workspaces' })
    })
})

// ---- WM16: the oracle ----

describe('WM16 a merged list that cannot be saved over the peer\'s tree does not pass', () => {
    const checked = (found: Decided): boolean => {
        const prepared = found.prepared
        if (prepared.kind !== 'ready') {
            throw new Error(`The prepare came to ${prepared.kind}.`)
        }
        expect(applyVerified(prepared.steps).result).toBe('applied')
        return prepared.oracle.every(check => check())
    }

    test('N: the peer lists a workspace twice', async () => {
        const run = await scenario({ mine: write('x.txt', 'mine', 'w2'), theirs: write('a.md', 'peer') })
        const found = run.decide({
            target: (target) => {
                const manifest = structuredClone(target.manifest)
                manifest.fixed.workspaces = [manifest.fixed.workspaces![0], ...manifest.fixed.workspaces!]
                return { ...target, manifest }
            },
        })
        expect(checked(found)).toBe(false)
    })

    test('N: a workspace taken whole whose record does not encode to the key the peer\'s tree holds', async () => {
        const run = await scenario({ mine: write('a.md', 'mine'), theirs: write('x.txt', 'peer', 'w2') })
        const found = run.decide({
            target: (target) => {
                const manifest = structuredClone(target.manifest)
                const ref = manifest.fixed.workspaces![1]
                const parsed = readUnit(target.source.get(keyOfRef(ref))!, UNIT_TYPE.workspace)
                if (parsed.status !== 'ok') {
                    throw new Error('The record does not read.')
                }
                const body = structuredClone(parsed.value.body) as unknown as { ws: Obj }
                body.ws.files = [] as unknown as Obj
                const key = newUnitKey(seededEnv(++seq))
                const bytes = encodeUnit(UNIT_TYPE.workspace, body as unknown as WorkspaceRecord)
                manifest.fixed.workspaces![1] = refOfFrame(key, bytes)
                return { ...target, manifest, source: { get: k => k === key ? bytes : target.source.get(k) } }
            },
        })
        expect(checked(found)).toBe(false)
    })
})

// ---- WM17: a rewrite with the same text ----

describe.each(ORDERS)('WM17 a file written again with the same text is no change%s', (_name, swapped) => {
    const rewrites: Array<[string, Edit]> = [
        ['written again', write('a.md', 'aaa')],
        ['deleted and created again', all(del('a.md'), write('a.md', 'aaa'))],
    ]
    const changes: Array<[string, Edit]> = [
        ['an edit', write('a.md', 'new')],
        ['a deletion', del('a.md')],
        ['a rename', move('a.md', 'c.md')],
        ['a deleted workspace', dropWorkspace('w1')],
    ]
    const cases = rewrites.flatMap(([how, rewrite]) => changes.map(([name, change]): [string, Edit, Edit] => [`${how} against ${name}`, rewrite, change]))

    test.each(cases)('R: %s: the other page\'s change applies with no row', async (_case, rewrite, change) => {
        const run = await both(rewrite, change, swapped)
        expect(run.rows()).toEqual([])
        const found = run.decide()
        const adopted = run.apply(found)
        const reference = await scenario({ theirs: change })
        reference.apply(reference.decide())
        expect(content(run.mine)).toEqual(content(reference.mine))
        if (!swapped) {
            // Only this page rewrote: the list is the peer's, byte for byte, and nothing is left to save.
            expect(JSON.stringify(listOf(run.mine))).toBe(JSON.stringify(listOf(run.theirsDb)))
            expect([...(await run.written(adopted)).keys()].filter(identity => identity.startsWith('ws'))).toEqual([])
        }
    })
})

// ---- WM18: the parts a settings row names ----

describe('WM18 the settings row names the parts that differ between the two pages', () => {
    const partsOf = async (mine: Edit, theirs: Edit): Promise<unknown> => {
        const run = await scenario({ mine, theirs })
        const asked = run.rows()
        expect(asked).toHaveLength(1)
        return asked[0].label
    }
    const settings = (value: Obj): Edit => config({ v: 1, ...value })

    test.each<[string, Obj, Obj, string[]]>([
        ['skills', { enabledSkills: ['a'] }, { enabledSkills: ['b'] }, ['skills']],
        ['servers', { enabledMcp: ['a'] }, { enabledMcp: ['b'] }, ['servers']],
        ['denied tools', { denyTools: ['a'] }, { denyTools: ['b'] }, ['denyTools']],
        ['denied paths', { denyPaths: ['a'] }, { denyPaths: ['b'] }, ['denyPaths']],
        ['hooks of a newer shape', { hooks: { v: 9, what: 1 } }, { hooks: HOOKS }, ['hooks']],
        ['scripts', { scripts: [SCRIPT] }, { scripts: [] }, ['scripts']],
        ['memory', { memory: 'a' }, { memory: 'b' }, ['memory']],
        ['the preset', { presetId: 'a' }, { presetId: 'b' }, ['preset']],
        ['instructions', { instructions: { a: 1 } }, { instructions: { a: 2 } }, ['other']],
        ['a folder', { folder: 'a' }, { folder: 'b' }, ['other']],
        ['a key this build does not know', { future: 1 }, { future: 2 }, ['other']],
        ['a part both changed to the same value', { denyTools: ['same'], hooks: HOOKS }, { denyTools: ['same'], scripts: [SCRIPT] }, ['hooks', 'scripts']],
        ['a known part and a key this build does not know', { denyTools: ['a'], future: 1 }, { denyTools: ['b'], future: 2 }, ['denyTools', 'other']],
        ['several parts, in the listing order', { denyPaths: ['a'], enabledSkills: ['a'] }, { hooks: HOOKS }, ['skills', 'denyPaths', 'hooks']],
    ])('N: %s', async (_name, mine, theirs, parts) => {
        expect(await partsOf(settings(mine), settings(theirs))).toEqual({ kind: 'workspaceSettings', workspace: 'First', parts })
    })

    test('N: a newer config version, and a config that is no object, name the other settings and the rules', async () => {
        expect(await partsOf(settings({ denyTools: ['a'] }), config({ v: 2, denyTools: ['a'] }))).toMatchObject({ parts: ['other'] })
        expect(await partsOf(settings({ denyPaths: ['k'] }), config('junk'))).toMatchObject({ parts: ['denyPaths', 'other'] })
    })

    test('N: an unknown field of the workspace, and a name', async () => {
        expect(await partsOf(settings({ denyTools: ['a'] }), (db) => { workspaceOf(db, 'w1').future = 1 })).toMatchObject({ parts: ['denyTools', 'other'] })
        expect(await partsOf(rename('mine'), rename('theirs'))).toEqual({ kind: 'workspaceSettings', workspace: 'mine', parts: ['name'] })
        expect(await partsOf(rename('  '), rename('theirs'))).toMatchObject({ workspace: 'theirs' })
    })
})

// ---- WM19: a text under a deny rule ----

/** The tab that blocks `keys.txt` and writes a new text in it, and the tab that moves it. */
const blocking: Edit = all(config(rule('keys.txt')), write('keys.txt', 'new secret'))
const moving: Edit = move('keys.txt', 'config/keys.txt')

describe.each(ORDERS)('WM19 a changed text is never moved out of a deny rule without a question%s', (_name, swapped) => {
    const hasRuleRow = async (a: Edit, b: Edit) => {
        const run = await both(a, b, swapped)
        const asked = run.rows()
        const fileRows = asked.filter(record => record.label.kind === 'workspaceFile')
        expect(fileRows).toHaveLength(1)
        expect(fileRows[0]).toMatchObject({ keepBoth: 'restore-point', preselect: 'both' })
        expect((fileRows[0].label as { paths: string[] }).paths.sort()).toEqual(expect.arrayContaining(['config/keys.txt', 'keys.txt']))
        return { run, asked }
    }
    const want = (which: 'blocking' | 'moving'): string =>
        which === 'blocking' ? 'keys.txt=new secret' : 'config/keys.txt=secret'

    test('R: (a) a rule and a new text on one page, a move on the other: one row and no copy', async () => {
        for (const choice of ['mine', 'theirs', 'both'] as const) {
            const { run } = await hasRuleRow(blocking, moving)
            const merged = run.merge(() => choice)
            const mineSide = swapped ? 'moving' : 'blocking'
            const theirsSide = swapped ? 'blocking' : 'moving'
            expect(files(run.mine)).toEqual(expected(['keys.txt'], want(choice === 'theirs' ? theirsSide : mineSide)))
            expect(merged.restorePoint).toBe(choice === 'both')
            await run.follow(merged.adopted)
        }
    })

    test('R: (a) under a rule that would cover a copy as well, the row makes no second file', async () => {
        const { run } = await hasRuleRow(all(config(rule('keys*')), write('keys.txt', 'new secret')), moving)
        run.merge(() => 'both')
        expect(filesOf(run.mine).filter(item => String(item.path).includes('(Copy)'))).toEqual([])
    })

    test('R: (b) the rule only in the settings of the page that moved', async () => {
        await hasRuleRow(write('keys.txt', 'new secret'), all(config(rule('keys.txt')), moving))
    })

    test('R: (c) beside a settings row, which names the denied paths, each combination applies', async () => {
        for (const settings of ['mine', 'theirs', 'both'] as const) {
            for (const fileChoice of ['mine', 'theirs', 'both'] as const) {
                const { run, asked } = await hasRuleRow(blocking, all(config({ v: 1, denyTools: ['t'] }), moving))
                const settingsRow = asked.find(record => record.label.kind === 'workspaceSettings')
                expect((settingsRow?.label as { parts: string[] }).parts).toContain('denyPaths')
                run.merge(record => record.id.endsWith(':settings') ? settings : fileChoice)
                expect(filesOf(run.mine).filter(item => String(item.path).endsWith('keys.txt'))).toHaveLength(1)
            }
        }
    })

    test('R: (d) a chain of renames with one such text: one row for the group', async () => {
        const run = await both(blocking, all(move('b.md', 'c.md'), move('keys.txt', 'b.md')), swapped)
        const asked = run.rows()
        expect(asked).toHaveLength(1)
        expect(asked[0]).toMatchObject({ id: 'workspace:w1:file:f3', keepBoth: 'restore-point' })
        run.merge(() => 'mine')
        expect(new Set(filesOf(run.mine).map(item => item.path)).size).toBe(filesOf(run.mine).length)
    })

    const silent: Array<[string, Edit, Edit]> = [
        ['a rule that covers both names', all(config(rule('keys.txt', 'config/keys.txt')), write('keys.txt', 'new secret')), moving],
        ['a text nobody changed', config(rule('keys.txt')), moving],
        ['a new file under a rule', all(config(rule('k2.txt')), write('k2.txt', 'n')), moving],
        ['a rule neither path meets', all(config(rule('other')), write('keys.txt', 'new secret')), moving],
        ['a config that cannot be read on one page', all(config({ v: 2 }), write('keys.txt', 'new secret')), moving],
    ]

    test.each(silent)('R: (f) %s asks nothing', async (_case, a, b) => {
        const run = await both(a, b, swapped)
        expect(run.rows()).toEqual([])
        run.apply(run.decide())
    })
})

describe('WM19 (e) an unread file under a rule', () => {
    test.each<ConflictChoice>(['mine', 'theirs', 'both'])('R: keep %s', async (choice) => {
        const run = await scenario({
            unread: ['f6'],
            mine: moving,
            theirs: all(config(rule('keys.txt')), write('keys.txt', 'new secret'), move('b.md', 'bb.md')),
            extras: { w1: { future: 'one' } }, theirsExtras: { w1: { future: 'peer' } },
        })
        const asked = run.rows()
        expect(asked.map(record => record.keepBoth)).toEqual(['restore-point'])
        const merged = run.merge(() => choice)
        const keys = filesOf(run.mine).filter(item => String(item.path).endsWith('keys.txt'))
        expect(merged.adopted.objects?.workspaces?.get('w1')).toEqual(merged.found.next.objects?.workspaces?.get('w1'))
        expect(merged.adopted.objects?.workspaces?.get('w1')?.future).toBe('peer')
        if (choice === 'theirs') {
            expect(keys.map(item => `${item.path}=${item.text}`)).toEqual(['keys.txt=new secret'])
            await run.follow(merged.adopted)
            return
        }
        expect(keys.map(item => `${item.path}=${item.text ?? '<unread>'}`)).toEqual(['config/keys.txt=<unread>'])
        expect(merged.adopted.units.get('wsf:w1:f6')?.key).toBe(run.keyOfFile('f6'))
        await run.followParks(merged.adopted)
    })
})

// ---- WM20: a returned workspace ----

describe('WM20 a workspace this page deleted and the peer changed returns with every readable text', () => {
    const base = (): Obj[] => {
        const list = baseList()
        list[0].files = (list[0].files as Obj[]).slice(0, 3)
        return list
    }
    test.each<[string, Edit, string[]]>([
        ['its name', rename('renamed'), ['wsf:w1:f1', 'wsf:w1:f3']],
        ['a setting', config(rule('q')), ['wsf:w1:f1', 'wsf:w1:f3']],
        ['one text', write('AGENTS.md', 'peer rules'), ['wsf:w1:f3']],
    ])('R: the peer changed %s', async (_name, change, needed) => {
        const run = await scenario({ base: base(), unread: ['f2'], mine: dropWorkspace('w1'), theirs: change })
        const found = run.decide()
        expect([...found.needed].sort()).toEqual(needed)
        const adopted = run.apply(found)
        expect(filesOf(run.mine).map(item => item.text)).toEqual([
            String(fileAt(run.theirsDb, 'AGENTS.md').text), undefined, 'bbb',
        ])
        expect([...(await run.written(adopted)).keys()].filter(identity => identity.startsWith('ws'))).toEqual([])
    })

    test('R: the other order: the workspace stays by reference', async () => {
        const run = await scenario({ base: base(), mine: rename('renamed'), theirs: dropWorkspace('w1') })
        const before = workspaceOf(run.mine, 'w1')
        run.apply(run.decide())
        expect(workspaceOf(run.mine, 'w1')).toBe(before)
    })
})

// ---- WU2 (the merge part): a copy under a deny rule ----

describe('keep both on a blocked file makes no second file', () => {
    test.each<[string, boolean]>([['this page', false], ['the peer', true]])('N: the rule is in the settings of %s', async (_name, theirsRule) => {
        const block = config(rule('keys.txt'))
        const run = await scenario({
            mine: all(write('keys.txt', 'mine secret'), theirsRule ? nothing : block),
            theirs: all(write('keys.txt', 'peer secret'), theirsRule ? block : nothing),
        })
        expect(run.rows().filter(record => record.label.kind === 'workspaceFile').map(record => record.keepBoth)).toEqual(['restore-point'])
        const merged = run.merge(() => 'both')
        expect(files(run.mine)).toEqual(expected(['keys.txt'], 'keys.txt=mine secret'))
        expect(merged.restorePoint).toBe(true)
    })

    test('N: with one blocked file in a group of two, the whole row is a restore point', async () => {
        const run = await scenario({
            mine: all(write('a.md', 'mine-a'), write('keys.txt', 'mine-k'), move('keys.txt', 'z.md')),
            theirs: all(config(rule('keys.txt')), move('a.md', 'z.md')),
        })
        const asked = run.rows()
        expect(asked.map(record => [record.id, record.keepBoth])).toEqual([['workspace:w1:file:f2', 'restore-point']])
        const merged = run.merge(() => 'both')
        expect(merged.restorePoint).toBe(true)
        expect(filesOf(run.mine).filter(item => String(item.path).includes('(Copy)'))).toEqual([])
    })
})

// ---- WU6: the refusal of a missing text ----

describe('WU6 a result file without text is refused', () => {
    const base = { key: 'k1', digest: 'd' }
    const undigested = { key: 'k1' }

    test('N: when base has a digest, when it is new in theirs, and when it names another unit than base\'s', () => {
        expect(textMissing({ text: undefined, unit: 'k1', own: false }, base)).toBe(true)
        expect(textMissing({ text: undefined, unit: 'k1', own: true }, base)).toBe(true)
        expect(textMissing({ text: undefined, unit: 'k9', own: false }, undefined)).toBe(true)
        expect(textMissing({ text: undefined, unit: 'k2', own: true }, undigested)).toBe(true)
    })

    test('N: not for a file with text, one whose base unit has no digest, or this page\'s own entry base has no unit for', () => {
        expect(textMissing({ text: '', unit: 'k2', own: false }, base)).toBe(false)
        expect(textMissing({ text: undefined, unit: 'k1', own: true }, undigested)).toBe(false)
        expect(textMissing({ text: undefined, unit: 'k1', own: false }, undigested)).toBe(false)
        expect(textMissing({ text: undefined, unit: undefined, own: true }, undefined)).toBe(false)
    })
})

// ---- WU1 ----

const bytes = (text: string): number => new TextEncoder().encode(text).length

/** The copy of `path` beside `held` (its own path included, as a list holds it), checked against the path rules. */
function copyOf(path: string, held: readonly string[] = []): string {
    const copy = workspaceCopyPath(path, [path, ...held])
    expect(normalizeWorkspacePath(copy), copy).toEqual({ ok: true, path: copy })
    expect(bytes(copy)).toBeLessThanOrEqual(MAX_PATH_BYTES)
    for (const segment of copy.split('/')) {
        expect(bytes(segment)).toBeLessThanOrEqual(MAX_SEGMENT_BYTES)
    }
    return copy
}

describe('the name of a keep-both copy of a workspace file', () => {
    test('the folder and the extension stay, and the number counts past taken names', () => {
        expect(copyOf('notes.md')).toBe('notes (Copy).md')
        expect(copyOf('a/b/notes.md')).toBe('a/b/notes (Copy).md')
        expect(copyOf('notes.md', ['notes (Copy).md'])).toBe('notes (Copy 2).md')
        expect(copyOf('notes.md', ['notes (Copy).md', 'notes (Copy 2).md'])).toBe('notes (Copy 3).md')
        expect(copyOf('a/notes.md', ['notes (Copy).md'])).toBe('a/notes (Copy).md')
    })

    test('a name that differs only in case or in normalization is taken, whichever list holds it', () => {
        expect(copyOf('notes.md', ['NOTES (COPY).MD'])).toBe('notes (Copy 2).md')
        expect(copyOf('é.md', ['e\u0301 (copy).md'])).toBe('é (Copy 2).md')
        const mine = ['notes.md']
        const theirs = ['notes.md', 'notes (Copy).md']
        expect(workspaceCopyPath('notes.md', [...mine, ...theirs])).toBe('notes (Copy 2).md')
    })

    test('a dot file has no extension, and only the text after the last dot is one', () => {
        expect(copyOf('.env')).toBe('.env (Copy)')
        expect(copyOf('.env (Copy)')).toBe('.env (Copy 2)')
        expect(copyOf('a.tar.gz')).toBe('a.tar (Copy).gz')
        expect(copyOf('Makefile')).toBe('Makefile (Copy)')
        expect(copyOf(`a.${'x'.repeat(32)}`)).toBe(`a (Copy).${'x'.repeat(32)}`)
        expect(copyOf(`a.${'x'.repeat(33)}`)).toBe(`a.${'x'.repeat(33)} (Copy)`)
    })

    test('a copy marker the name already has is replaced, not doubled', () => {
        expect(copyOf('notes (Copy).md')).toBe('notes (Copy 2).md')
        expect(copyOf('notes (Copy 7).md')).toBe('notes (Copy).md')
        expect(copyOf('(Copy).md')).toBe('(Copy 2).md')
    })

    test('a long stem is cut by code points until the segment fits', () => {
        expect(copyOf(`${'x'.repeat(252)}.md`)).toBe(`${'x'.repeat(245)} (Copy).md`)
        expect(copyOf(`${'가'.repeat(84)}.md`)).toBe(`${'가'.repeat(81)} (Copy).md`)
        expect(copyOf(`${'😀'.repeat(63)}.md`)).toBe(`${'😀'.repeat(61)} (Copy).md`)
        expect(copyOf(`${'x'.repeat(244)} yyyyyyy.md`)).toBe(`${'x'.repeat(244)} (Copy).md`)
    })

    test('a long folder cuts the stem, and one that leaves no room sends the copy to the root', () => {
        const folder = `${['d', 'e', 'f'].map(letter => letter.repeat(255)).join('/')}/`
        const roomy = `${folder}${'g'.repeat(231)}/`
        expect(bytes(roomy)).toBe(1000)
        expect(copyOf(`${roomy}abcdefghijklmnopqrst.md`)).toBe(`${roomy}abcdefghijklmn (Copy).md`)
        const full = `${folder}${'g'.repeat(250)}/`
        expect(bytes(full)).toBe(1019)
        expect(copyOf(`${full}n.md`)).toBe('n (Copy).md')
        expect(copyOf(`${full}n.md`, ['n (Copy).md'])).toBe('n (Copy 2).md')
    })

    test('a path the rules refuse gives the bare marker at the root', () => {
        expect(workspaceCopyPath('a/../x.md', [])).toBe('(Copy)')
        expect(workspaceCopyPath('con/x.md', ['(copy)'])).toBe('(Copy 2)')
    })
})
