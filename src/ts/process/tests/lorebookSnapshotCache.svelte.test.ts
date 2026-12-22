// @vitest-environment happy-dom

/**
 * The per-lorebook copy cache of `loadLoreBookV3Prompt` (`../loreSnapshot.svelte`): a scan reads each lorebook as a
 * frozen plain copy that is reused while the lorebook is unchanged, and child-mode rewrites replace a slot of the
 * per-call array instead of writing into a shared entry.
 *
 * The real `loadLoreBookV3Prompt`, `getModuleLorebooks`, chat variables and origin run on a database that is a real
 * `$state` proxy, assigned `JSON.parse(serialized)` as the loader does. The recall tap (`cap: 0`) is the observation
 * point: it receives the scan's own `entries` array. `tokenize` is an async mock.
 *
 * Classes, per test title:
 * - `regression reproducer:` fails on the engine before the cache (identity of the entries across two sends).
 * - `guard:` compatibility guards that pass before and after, comparing against a fresh `safeStructuredClone` of the
 *   live lists (the "oracle") or pinning edit visibility.
 * - `invariant:` rules the cache adds (holder bounds, freezing, context bypass); they have no counterpart before it.
 * - `diagnostic:` timing, reported and never asserted.
 *
 * The held-outro test comes first on purpose: it asserts that no holder exists before its own scan, which only holds
 * while it is the first scan of this module instance.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount, untrack } from 'svelte'
import { writable } from 'svelte/store'
import { isProxy } from 'node:util/types'
import type { Database, character, loreBook } from '../../storage/database.svelte'
import type { LoreRecallEntry, LoreRecallTap } from '../memory/chroMemory/loreRecall'
import { MODULE_STUB_KEY, MODULE_STUB_VALUE } from '../../storage/moduleStub'
import '../../polyfill'

const h = vi.hoisted(() => ({
    proxied: null as unknown as { db: unknown },
    plainRoot: { db: {} } as { db: unknown },
    plain: false,
    tokenizeCount: 0,
    onTokenize: null as null | ((n: number) => void),
}))

//#region module mocks

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    h.proxied = state
    return {
        get DBState() {
            return h.plain ? h.plainRoot : h.proxied
        },
        selectedCharID: writable(0),
        ReloadGUIPointer: writable(0),
        HideIconStore: writable(false),
        moduleBackgroundEmbedding: writable(''),
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../../storage/database.svelte'), () => ({
    presetTemplate: {},
    getDatabase: () => (h.plain ? h.plainRoot : h.proxied).db,
    setDatabase: vi.fn(),
    getCurrentChat: () => undefined,
    getCurrentCharacter: () => undefined,
    setCurrentCharacter: vi.fn(),
    setCurrentChat: vi.fn(),
}) as unknown as typeof import('../../storage/database.svelte'))

vi.mock('../../alert', () => ({
    alertError: vi.fn(),
    alertInput: vi.fn(async () => ''),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true),
    alertClear: vi.fn(),
    alertModuleSelect: vi.fn(async () => -1),
    alertStore: writable({ type: '', msg: '' }),
    alertWait: vi.fn(),
}))
vi.mock('../../../lang', () => ({ language: {} }))
vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(),
    readImage: vi.fn(),
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
    AppendableBuffer: class {},
    AssetSourceChangedError: class extends Error {},
    LocalWriter: class {},
    VirtualWriter: class {},
    downloadFile: vi.fn(),
    saveAsset: vi.fn(async () => ''),
    saveAssetFromPieces: vi.fn(async () => ''),
}))
vi.mock('../../util', () => ({
    asBuffer: vi.fn(),
    findCharacterbyId: vi.fn(() => undefined),
    getPersonaPrompt: vi.fn(() => ''),
    getUserIcon: vi.fn(() => ''),
    getUserName: vi.fn(() => 'User'),
    checkPersonaBinded: vi.fn(() => false),
    pickHashRand: (_cid: number, word: string) => word.length,
    selectSingleFile: vi.fn(),
    selectFileByDom: vi.fn(),
    parseKeyValue: () => [],
    sleep: (ms: number) => new Promise((res) => setTimeout(res, ms)),
}))
vi.mock('../../parser/parser.svelte', () => ({ risuChatParser: (text: string) => text }))
vi.mock('../../tokenizer', () => ({
    tokenize: async (text: string) => {
        h.tokenizeCount++
        h.onTokenize?.(h.tokenizeCount)
        return text.length
    },
}))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn() }))
vi.mock('../memory/busyActions', () => ({ beginBusy: vi.fn(), withBusy: vi.fn() }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))
vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    BaseDirectory: { AppData: 0 },
}))
vi.mock('../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../../rpack/rpack_js', () => ({
    decodeRPack: vi.fn(async () => new Uint8Array()),
    encodeRPack: vi.fn(async () => new Uint8Array()),
}))
vi.mock('../../interchangeability', () => ({
    convertCharacterToModule: vi.fn(),
    convertModuleToCharacter: vi.fn(),
}))
vi.mock('../../characterCards', () => ({
    exportCharacterCard: vi.fn(),
    importCharacterFile: vi.fn(),
    importCharacterProcess: vi.fn(),
}))

//#endregion

import { loadLoreBookV3Prompt } from '../lorebook.svelte'
import { getModuleLorebooks } from '../modules'
import { createRunSubject, originOf } from '../chatOrigin'
import { KEEP_SCANS, loreViewHolderCount, withLoreViews } from '../loreSnapshot.svelte'
import { DBState } from '../../stores.svelte'
import Fixture from './LoreScanOutroFixture.svelte'

type Entry = Record<string, unknown>
type Seen = ReadonlyArray<LoreRecallEntry>

/** `fullLore` indexes of the fixture: character 0-4, chat 5-6, module A 7-8, module B (a non-array lorebook) 9. */
const CHILD = 3
const TOTAL = 10

function entry(key: string, comment: string, content: string, over: Entry = {}): Entry {
    return {
        key,
        comment,
        content,
        mode: 'normal',
        insertorder: 100,
        alwaysActive: false,
        secondkey: '',
        selective: false,
        ...over,
    }
}

interface BuildOptions {
    characters?: number
    chatLore?: boolean
    modules?: boolean
    bulk?: boolean
}

/** The serialized database, in the shape a loader reads back; entries omit optional keys the way a card does. */
function dbSource(options: BuildOptions = {}): string {
    const characterCount = options.characters ?? 1
    const characters: Entry[] = []
    for (let c = 0; c < characterCount; c++) {
        const globalLore: Entry[] = [
            entry('never0', `c${c}-0`, `char zero ${c}`, { id: `c${c}-0` }),
            entry('never1', `c${c}-1`, `char one ${c}`, { extentions: { risu_case_sensitive: true }, loreCache: { key: 'never1', data: ['a', 'b'] } }),
            entry('never2', `c${c}-orig`, `original content ${c}`, { id: `p${c}`, activationPercent: 100 }),
            entry('never3', `c${c}-child`, `child content ${c}`, { id: `p${c}`, mode: 'child', extentions: { risu_case_sensitive: false } }),
            entry('', `c${c}-always`, `always on ${c}`, { alwaysActive: true }),
        ]
        const localLore: Entry[] = options.chatLore === false ? [] : [
            entry('never5', `l${c}-0`, `chat zero ${c}`),
            entry('never6', `l${c}-1`, `chat one ${c}`),
        ]
        characters.push({
            name: `Char ${c}`,
            chaId: `cha-${c}`,
            chatPage: 0,
            globalLore,
            loreSettings: { scanDepth: 5, tokenBudget: 100000, fullWordMatching: false, recursiveScanning: true },
            chats: [{ id: `chat-${c}`, name: 'Chat', localLore, message: [{ role: 'user', data: 'hello', time: 0 }] }],
        })
    }
    const modules: Entry[] = []
    if (options.modules !== false) {
        modules.push(
            { id: 'modA', name: 'A', description: '', lorebook: [
                entry('never7', 'm0', 'module zero'),
                entry('never8', 'm1', 'module one', { extentions: { risu_case_sensitive: true } }),
            ] },
            { id: 'modB', name: 'B', description: '', lorebook: entry('never9', 'mb', 'module object') },
            { id: 'modS', name: 'S', description: '', [MODULE_STUB_KEY]: MODULE_STUB_VALUE, lorebook: [entry('x', 'stub', 'stub body')] },
        )
    }
    if (options.bulk) {
        for (let m = 0; m < 15; m++) {
            const lorebook: Entry[] = []
            for (let i = 0; i < 150; i++) {
                lorebook.push(entry(`never-${m}-${i}`, `b${m}-${i}`, `bulk entry ${m} ${i} `.repeat(60), { extentions: { risu_case_sensitive: false } }))
            }
            modules.push({ id: `bulk${m}`, name: `Bulk ${m}`, description: '', lorebook })
        }
    }
    return JSON.stringify({
        username: 'User',
        loreBookDepth: 5,
        loreBookToken: 100000000,
        templateDefaultVariables: '',
        characters,
        modules,
        enabledModules: modules.map((m) => m.id),
        moduleIntergration: '',
    })
}

/** Installs a database whose lists are state proxies. */
function load(options: BuildOptions = {}): void {
    h.plain = false
    h.proxied.db = JSON.parse(dbSource(options)) as Database
}

/** Installs the same database as plain objects (no proxy anywhere). */
function loadPlain(options: BuildOptions = {}): void {
    h.plain = true
    h.plainRoot.db = JSON.parse(dbSource(options)) as Database
}

const charOf = (index = 0): character => DBState.db.characters[index] as character
const chatOf = (index = 0) => charOf(index).chats[charOf(index).chatPage]
const moduleAt = (index: number) => DBState.db.modules[index]
const macrotask = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** One send. The scan's synchronous prefix runs inside the call, before its first await. */
function send(index = 0): Promise<Seen> {
    const char = charOf(index)
    const chat = chatOf(index)
    const origin = originOf(char, chat)
    if (!origin) {
        throw new Error('fixture has no origin')
    }
    let seen: Seen | null = null
    const tap: LoreRecallTap = { cap: 0, run: (view) => { seen = view.entries; return [] } }
    return loadLoreBookV3Prompt(createRunSubject(origin), undefined, undefined, tap).then(() => {
        if (!seen) {
            throw new Error('the recall tap was not called')
        }
        return seen
    })
}

/** What the scan must see: a copy of the live lists, joined in scan order, with the linked child rewritten. */
function expected(): loreBook[] {
    let all: loreBook[] = charOf().globalLore.concat(chatOf().localLore)
    for (const module of DBState.db.modules) {
        if (module[MODULE_STUB_KEY as keyof typeof module] === MODULE_STUB_VALUE) {
            continue
        }
        all = all.concat(module.lorebook)
    }
    const copy: loreBook[] = safeStructuredClone(all)
    copy.forEach((e, i) => {
        if (e.mode !== 'child') {
            return
        }
        const original = copy.findIndex((o, j) => j < i && o.id === e.id)
        if (original !== -1) {
            copy[i] = { ...e, comment: copy[original].comment, content: copy[original].content, alwaysActive: true }
        }
    })
    return copy
}

function expectSameAsLive(seen: Seen): void {
    const want = expected()
    expect(seen).toStrictEqual(want)
    seen.forEach((e, i) => {
        expect(Object.keys(e)).toEqual(Object.keys(want[i]))
    })
}

// A bypassed scan still works on its own plain copy: no entry is a live proxy, and every entry but the rewritten child is frozen.
function expectPlainCopy(seen: Seen): void {
    seen.forEach((e, i) => {
        expect(isProxy(e)).toBe(false)
        if (i !== CHILD) {
            expect(Object.isFrozen(e)).toBe(true)
        }
    })
}

beforeEach(() => {
    h.plain = false
    h.tokenizeCount = 0
    h.onTokenize = null
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    h.onTokenize = null
    vi.restoreAllMocks()
})

// ---------------------------------------------------------------------------

describe('a scan whose synchronous prefix runs under an inert effect', () => {
    test('invariant: no holder is created or read, and a later send after the outro sees an edit', async () => {
        load()
        // This is the first scan over these lists in this module instance.
        expect(loreViewHolderCount()).toBe(0)
        const animations: { onfinish: null | (() => void), cancel: () => void, currentTime: number, playState: string, effect: null }[] = []
        const hadAnimate = Object.hasOwn(Element.prototype, 'animate')
        const realAnimate = Element.prototype.animate
        Element.prototype.animate = (() => {
            const animation = { onfinish: null as null | (() => void), cancel() {}, currentTime: 0, playState: 'running', effect: null }
            animations.push(animation)
            return animation
        }) as unknown as typeof Element.prototype.animate
        let read: () => unknown = () => undefined
        const props = $state({
            show: true,
            // An untracked first evaluation: a tracking caller would take the `$effect.tracking()` bypass instead.
            run: () => untrack(() => send()),
            expose: (getter: () => unknown) => { read = getter; return '' },
            held: () => ({ delay: 0, duration: 100, css: () => '' }),
        })
        const target = document.createElement('div')
        document.body.appendChild(target)
        const component = mount(Fixture, { target, props })
        try {
            flushSync()
            expect(target.querySelector('div')).not.toBeNull()
            props.show = false
            flushSync()
            await Promise.resolve()
            // The delay animation ends, the main outro is held: the branch stays alive and inert.
            animations[0].onfinish?.()
            expect(animations.length).toBe(2)
            const seen = await (read() as Promise<Seen>)
            expect(loreViewHolderCount()).toBe(0)
            expectSameAsLive(seen)
            expectPlainCopy(seen)
            animations[1].onfinish?.()
            flushSync()
            expect(target.querySelector('div')).toBeNull()
            charOf().globalLore[0].content = 'edited after the outro'
            const after = await send()
            expect(after[0].content).toBe('edited after the outro')
            expectSameAsLive(after)
        } finally {
            unmount(component)
            target.remove()
            if (hadAnimate) {
                Element.prototype.animate = realAnimate
            } else {
                delete (Element.prototype as { animate?: unknown }).animate
            }
        }
    })
})

describe('cached copies across sends', () => {
    test('regression reproducer: two sends without an edit reuse every entry, and none is a proxy', async () => {
        load()
        const first = await send()
        const second = await send()
        expect(first.length).toBe(TOTAL)
        expect(second.length).toBe(TOTAL)
        for (let i = 0; i < TOTAL; i++) {
            expect(isProxy(second[i])).toBe(false)
            if (i === CHILD) {
                // A linked child is a per-call replacement that carries the original's text.
                expect(second[i]).not.toBe(first[i])
                expect(second[i].comment).toBe('c0-orig')
                expect(second[i].content).toBe('original content 0')
            } else {
                expect(second[i]).toBe(first[i])
            }
        }
    })

    test('guard: the entries equal a fresh copy of the live lists, key order included', async () => {
        load()
        expectSameAsLive(await send())
        expectSameAsLive(await send())
    })

    test.each([
        ['character field', () => { charOf().globalLore[0].content = 'edited c0' }],
        ['character nested extentions', () => { charOf().globalLore[1].extentions!.risu_case_sensitive = false }],
        ['character push', () => { charOf().globalLore.push(JSON.parse(JSON.stringify(entry('n', 'pushed', 'pushed content')))) }],
        ['chat splice', () => { chatOf().localLore.splice(0, 1) }],
        ['chat whole-array replacement', () => { chatOf().localLore = [JSON.parse(JSON.stringify(entry('n', 'replaced', 'replaced content')))] }],
        ['module field', () => { moduleAt(0).lorebook[0].content = 'edited m0' }],
        ['module nested extentions', () => { moduleAt(0).lorebook[1].extentions!.risu_case_sensitive = false }],
        ['module push', () => { moduleAt(0).lorebook.push(JSON.parse(JSON.stringify(entry('n', 'mpushed', 'mpushed content')))) }],
        ['module whole-array replacement', () => { moduleAt(0).lorebook = [JSON.parse(JSON.stringify(entry('n', 'mreplaced', 'mreplaced content')))] }],
        ['non-array module lorebook field', () => { (moduleAt(1).lorebook as unknown as loreBook).content = 'edited mb' }],
    ] as [string, () => void][])('guard: an edit before a send is seen (%s), flushed or not', async (_name, edit) => {
        load()
        await send()
        edit()
        // No await between the edit and the call.
        expectSameAsLive(await send())
        load()
        await send()
        edit()
        await macrotask()
        expectSameAsLive(await send())
    })

    test('guard: a linked child leaves the database entry and the cache untouched, and an active original suppresses the link', async () => {
        for (const options of [{}, { chatLore: false, modules: false }]) {
            load(options)
            const before = $state.snapshot(charOf().globalLore[CHILD])
            const first = await send()
            expect(first[CHILD].content).toBe('original content 0')
            expect($state.snapshot(charOf().globalLore[CHILD])).toEqual(before)
            // The original activates, so the child keeps its own text and is not linked.
            charOf().globalLore[2].alwaysActive = true
            const second = await send()
            expect(second[CHILD].content).toBe('child content 0')
            expect(second[CHILD].comment).toBe('c0-child')
            charOf().globalLore[2].alwaysActive = false
            const third = await send()
            expect(third[CHILD].content).toBe('original content 0')
            expect($state.snapshot(charOf().globalLore[CHILD])).toEqual(before)
        }
    })

    test('guard: an edit made during the scan own await is not seen by that scan, and is seen by the next', async () => {
        load()
        await send()
        const want = expected()
        h.tokenizeCount = 0
        h.onTokenize = (n) => {
            if (n === 1) {
                charOf().globalLore[0].content = 'mid-scan character'
                chatOf().localLore[0].content = 'mid-scan chat'
                moduleAt(0).lorebook[0].content = 'mid-scan module'
            }
        }
        const during = await send()
        expect(during).toStrictEqual(want)
        h.onTokenize = null
        const next = await send()
        expect(next[0].content).toBe('mid-scan character')
        expect(next[5].content).toBe('mid-scan chat')
        expect(next[7].content).toBe('mid-scan module')
    })

    test('guard: a plain (non-proxy) database is copied every call, never cached, and edits are seen', async () => {
        loadPlain()
        // Enough scans age every earlier holder out, so only a holder this test caused can show in the count.
        for (let i = 0; i < KEEP_SCANS; i++) {
            await send()
        }
        const before = loreViewHolderCount()
        expect(before).toBe(0)
        const first = await send()
        expectSameAsLive(first)
        charOf().globalLore[0].content = 'plain edit'
        chatOf().localLore[0].content = 'plain chat edit'
        const second = await send()
        expect(second[0].content).toBe('plain edit')
        expect(second[5].content).toBe('plain chat edit')
        expect(second[0]).not.toBe(first[0])
        expect(loreViewHolderCount()).toBe(before)
        // A module lorebook with no prototype joins as one element too.
        moduleAt(1).lorebook = Object.assign(Object.create(null), entry('never9', 'mb', 'null prototype')) as never
        const third = await send()
        expect(third[9].content).toBe('null prototype')
        expect(loreViewHolderCount()).toBe(before)
        const list: loreBook[] = [entry('k', 'c', 'v') as unknown as loreBook]
        withLoreViews((view) => {
            const out = view(list)
            expect(out).not.toBe(list)
            expect(out).toStrictEqual(list)
        })
        expect(loreViewHolderCount()).toBe(before)
    })

    test('invariant: holders are bounded across many characters and a deleted character holder is released', async () => {
        load({ characters: 10 })
        for (let c = 0; c < 10; c++) {
            await send(c)
        }
        // The last KEEP_SCANS scans hold two lists each, plus the two shared module lists.
        expect(loreViewHolderCount()).toBeGreaterThan(0)
        expect(loreViewHolderCount()).toBeLessThanOrEqual(KEEP_SCANS * 2 + 2)
        DBState.db.characters.splice(0, 1)
        const last = DBState.db.characters.length - 1
        for (let i = 0; i < KEEP_SCANS; i++) {
            await send(last)
        }
        expect(loreViewHolderCount()).toBe(4)
    })

    test('invariant: getModuleLorebooks with a view keeps owners, starts and the stub rule', () => {
        load()
        const calls: loreBook[][] = []
        const view = (list: loreBook[]) => { calls.push(list); return list }
        const ownersPlain: string[] = []
        const startsPlain: number[] = []
        const plain = getModuleLorebooks(undefined, ownersPlain, startsPlain)
        const owners: string[] = []
        const starts: number[] = []
        const viewed = getModuleLorebooks(undefined, owners, starts, view)
        expect(owners).toEqual(ownersPlain)
        expect(starts).toEqual(startsPlain)
        expect(owners).toEqual(['modA', 'modA', 'modB'])
        expect(starts).toEqual([0, 0, 2])
        expect(viewed).toStrictEqual(plain)
        // Once per non-stub module, including the non-array lorebook; never for the stub.
        expect(calls.length).toBe(2)
        expect(calls[0]).toBe(moduleAt(0).lorebook)
        expect(calls[1]).toBe(moduleAt(1).lorebook)
        const copied = getModuleLorebooks(undefined, [], [], (list) => safeStructuredClone(list))
        expect(copied).toStrictEqual(plain)
        expect(copied.length).toBe(3)
    })

    test('invariant: every entry and nested object is frozen, and an older call keeps its call-start content', async () => {
        load()
        const first = await send()
        first.forEach((e, i) => {
            if (i !== CHILD) {
                expect(Object.isFrozen(e)).toBe(true)
            }
            const nested = (e as { extentions?: object }).extentions
            if (nested) {
                expect(Object.isFrozen(nested)).toBe(true)
            }
        })
        expect((first[CHILD] as { extentions?: object }).extentions).toBeDefined()
        const callStart = first[0].content
        charOf().globalLore[0].content = 'edited later'
        const second = await send()
        expect(second[0].content).toBe('edited later')
        expect(first[0].content).toBe(callStart)
    })

    test('invariant: a holder first created inside an $effect.root that is then destroyed still sees later edits', async () => {
        load()
        let started: Promise<Seen> | null = null
        const destroy = $effect.root(() => {
            started = send()
        })
        destroy()
        await started
        charOf().globalLore[0].content = 'edited after the root'
        moduleAt(0).lorebook[0].content = 'module edited after the root'
        const seen = await send()
        expect(seen[0].content).toBe('edited after the root')
        expect(seen[7].content).toBe('module edited after the root')
    })
})

describe('contexts that bypass the cache', () => {
    test('guard: a scan started from an effect teardown sees flushed edits for all three kinds', async () => {
        load()
        await send()
        charOf().globalLore[0].content = 'teardown character edit'
        chatOf().localLore[0].content = 'teardown chat edit'
        moduleAt(0).lorebook[0].content = 'teardown module edit'
        await macrotask()
        let started: Promise<Seen> | null = null
        const destroy = $effect.root(() => () => {
            started = send()
        })
        destroy()
        const seen = await started!
        expect(seen[0].content).toBe('teardown character edit')
        expect(seen[5].content).toBe('teardown chat edit')
        expect(seen[7].content).toBe('teardown module edit')
        expectSameAsLive(seen)
        expectPlainCopy(seen)
    })

    // A teardown that the write itself triggers reads the lists as the teardown sees them (the pre-write values);
    // the scan must return exactly what direct reads of the live lists return in that same teardown, and must leave
    // no wrong copy behind for later scans (the later-scan assertions are what detect a stale holder).
    test('invariant: a teardown caused by a lorebook write scans what the live lists show there and leaves later scans correct', async () => {
        load()
        await send()
        let started: Promise<Seen> | null = null
        let direct: string[] = []
        const destroy = $effect.root(() => {
            $effect(() => {
                void charOf().globalLore[0].content
                void chatOf().localLore[0].content
                void moduleAt(0).lorebook[0].content
                return () => {
                    direct = [charOf().globalLore[0].content, chatOf().localLore[0].content, moduleAt(0).lorebook[0].content]
                    started = send()
                }
            })
        })
        try {
            flushSync()
            charOf().globalLore[0].content = 'write before teardown'
            chatOf().localLore[0].content = 'chat write before teardown'
            moduleAt(0).lorebook[0].content = 'module write before teardown'
            flushSync()
            expect(started).not.toBeNull()
            expect(direct).toHaveLength(3)
            const seen = await started!
            expect([seen[0].content, seen[5].content, seen[7].content]).toEqual(direct)
            expectPlainCopy(seen)
        } finally {
            destroy()
        }
        const later = await send()
        expect(later[0].content).toBe('write before teardown')
        expectSameAsLive(later)
        charOf().globalLore[0].content = 'write after teardown'
        const last = await send()
        expect(last[0].content).toBe('write after teardown')
        expectSameAsLive(last)
    })

    test('guard: a scan inside a tracking effect re-runs it on a lorebook edit and creates no holder', async () => {
        load()
        await send()
        const before = loreViewHolderCount()
        let runs = 0
        const started: Promise<Seen>[] = []
        const destroy = $effect.root(() => {
            $effect(() => {
                runs++
                started.push(send())
            })
        })
        try {
            flushSync()
            expect(runs).toBe(1)
            charOf().globalLore[0].content = 'edited under a tracking effect'
            flushSync()
            expect(runs).toBe(2)
            const seen = await Promise.all(started)
            expect(seen[1][0].content).toBe('edited under a tracking effect')
            expect(loreViewHolderCount()).toBe(before)
        } finally {
            destroy()
        }
    })
})

describe('diagnostic: send time on a library-sized lorebook set', () => {
    test('diagnostic: 20 sends over 15 modules of 150 entries, reported and not asserted', async () => {
        load({ bulk: true })
        const times: number[] = []
        for (let i = 0; i < 20; i++) {
            const start = performance.now()
            await send()
            times.push(performance.now() - start)
        }
        const rest = times.slice(1)
        process.stdout.write(`D1 first send ${times[0].toFixed(1)} ms; sends 2-20 mean ${(rest.reduce((a, b) => a + b, 0) / rest.length).toFixed(1)} ms; total ${times.reduce((a, b) => a + b, 0).toFixed(1)} ms\n`)
        expect(times.length).toBe(20)
    })
})
