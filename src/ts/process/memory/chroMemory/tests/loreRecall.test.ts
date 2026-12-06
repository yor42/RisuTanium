import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { get } from 'svelte/store'
import type { Message } from 'src/ts/storage/database.svelte'
import { pickHashRand } from 'src/ts/util'
import { splitSentMessages } from 'src/ts/cbs'
import { admits, Bm25Index, tokenize } from '../lexical'
import { createLoreIndexStore, type LoreIndexDeps, type LoreIndexStore } from '../loreIndex'
import {
    EXCLUDED_DECORATORS,
    INERT_DECORATORS,
    LORE_MAX_PICKS,
    NEUTRAL_DECORATORS,
    createLoreRecallStep,
    loreQueryOf,
    markLoreRecallTrimmed,
    scoreLoreCandidates,
    staticExclusion,
    staticallyEligible,
    type LoreRecallEntry,
    type LoreRecallView,
    type LoreRender,
} from '../loreRecall'
import { chroLoreTrace } from '../traceStore'
import { PAUSE_AUTH_MS, PAUSE_ERROR_MS, QUERY_TIMEOUT_MS, currentDensePause, pauseDenseAfter, resetDensePauseForTests, type DenseEmbedder, type DenseEmbedderResult } from '../dense'
import { rawHash } from '../records'
import type { LoreRecallDeps } from '../loreRecall'
import type { LoreVectorSource, LoreVectorStatus } from '../loreVectorFill'
import { conceptEmbedder, conceptVector } from './denseFixtures'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { injectAppStore } from 'src/ts/storage/store/appStore'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'

// util.ts and cbs.ts pull the app's reactive modules in; these start effects at import that need a running app.
vi.mock('src/ts/parser/parser.svelte', () => ({ risuChatParser: (text: string) => text }))
vi.mock('src/ts/process/modules', () => ({ moduleUpdate: () => {}, getModules: () => [] }))

function manual() {
    const queue: Array<() => void> = []
    let clock = 0
    let hashCalls = 0
    const deps: LoreIndexDeps = {
        hash: (c) => { hashCalls++; return pickHashRand(5555, c) },
        schedule: (run) => { queue.push(run) },
        now: () => ++clock,
    }
    return {
        deps,
        pending: () => queue.length,
        hashCalls: () => hashCalls,
        resetHashCalls: () => { hashCalls = 0 },
        drain: () => { while (queue.length) queue.shift()!() },
    }
}

const TARGET: LoreRecallEntry = {
    key: 'zorvath',
    content: 'The glacier bastion of Zorvath holds frozen cannons',
    id: 'target',
    mode: 'normal',
}

function fillers(n: number): LoreRecallEntry[] {
    return Array.from({ length: n }, (_, i) => ({
        key: `key${i}`,
        content: `Filler number ${i} market weather harvest road`,
        id: `f${i}`,
        mode: 'normal',
    }))
}

interface Options {
    missed?: number[]
    decorators?: Record<number, string[]>
    limit?: number
    cut?: boolean
    linked?: string[]
    tokens?: (i: number, text: string) => number
    texts?: Record<number, string>
    query?: string
    mode?: 'shadow' | 'inject'
    tau?: number | null
    /** Overrides the shipped N; the render bound follows as 2N + 2. */
    picks?: number
    /** Passes only `maxPicks`, so the render bound is the step's own default for that cap. */
    picksOnly?: number
    unused?: number
    render?: (i: number) => Promise<LoreRender>
    /** The entries the index is built from; defaults to the live ones. */
    indexed?: LoreRecallEntry[]
    store?: LoreIndexStore
    /** The scheduler harness the given store was built with. */
    m?: ReturnType<typeof manual>
}

async function recall(entries: LoreRecallEntry[], o: Options = {}) {
    const m = o.m ?? manual()
    const store = o.store ?? createLoreIndexStore(m.deps)
    const missed = new Map<number, { body: string, decorators: readonly string[] }>()
    entries.forEach((e, i) => {
        if (!o.missed || o.missed.includes(i)) missed.set(i, { body: e.content, decorators: o.decorators?.[i] ?? [] })
    })
    const rendered: number[] = []
    const limit = o.limit ?? 100000
    const view: LoreRecallView = {
        entries,
        characterCount: entries.length,
        chatCount: 0,
        moduleOwners: [],
        missed,
        cutForBudget: o.cut === true,
        loreToken: limit,
        unusedTokens: o.unused ?? limit,
        limit,
        linkedIds: new Set(o.linked ?? []),
        render: o.render
            ? (i) => { rendered.push(i); return o.render!(i) }
            : async (i) => {
                rendered.push(i)
                const text = o.texts?.[i] ?? entries[i].content
                return { text, tokens: o.tokens ? o.tokens(i, text) : text.length }
            },
    }
    const indexView = { ...view, entries: o.indexed ?? entries }
    store.ensure('c', indexView)
    m.drain()
    m.resetHashCalls()
    const step = createLoreRecallStep({
        mode: o.mode ?? 'inject',
        settings: { loreRecallCap: 5000 },
        query: o.query ?? 'what about the frozen cannons',
        ownerKey: 'c',
        chatKey: 'chat1',
        deps: { store, hash: (c) => { m.deps.hash(c); return pickHashRand(5555, c) }, now: m.deps.now, tau: o.tau, ...(o.picks === undefined ? {} : { maxPicks: o.picks, maxRenders: 2 * o.picks + 2 }), ...(o.picksOnly === undefined ? {} : { maxPicks: o.picksOnly }) },
    })
    const picks = await step.run(view)
    return { picks, trace: get(chroLoreTrace)!, rendered, m, store, view, step }
}

describe('static eligibility (T8)', () => {
    // Spelled out so a name dropped from EXCLUDED_DECORATORS still has its own row.
    const specNames = [
        'probability', 'activate_only_after', 'activate_only_every', 'keep_activate_after_match', 'dont_activate_after_match',
        'is_greeting', 'activate', 'dont_activate', 'additional_keys', 'exclude_keys', 'exclude_keys_all', 'position', 'depth',
        'reverse_depth', 'role', 'disable_ui_prompt', 'ignore_on_max_context', 'end', 'scan_depth',
    ]
    const excludedNames = [...specNames, 'inject_lore', 'inject_at', 'inject_replace', 'inject_prepend', 'inject_future']
    const rows: Array<[string, Partial<LoreRecallEntry>, string[]]> = [
        ...excludedNames.map((n): [string, Partial<LoreRecallEntry>, string[]] => [`decorator ${n}`, {}, [n]]),
        ['selective', { selective: true }, []],
        ['regex keys', { useRegex: true }, []],
        ['empty key', { key: '' }, []],
        ['whitespace key', { key: '  ' }, []],
        ['comma-only key', { key: ' , ' }, []],
        ['constant mode', { mode: 'constant' }, []],
    ]

    test('new rule: the table is 19 spec names plus 5 inject variants and the entry-property rows', () => {
        expect(EXCLUDED_DECORATORS.size).toBe(19)
        expect(rows).toHaveLength(24 + 6)
    })

    test('control: the unmodified target ranks first and is recalled', async () => {
        const r = await recall([...fillers(30), TARGET])
        expect(r.picks).toEqual([30])
        expect(r.trace.outcome).toBe('placed')
        expect(r.trace.items[0].rank.lexical).toBe(1)
    })

    test.each(rows)('new rule: %s excludes a top-ranked miss', async (_name, patch, decorators) => {
        const target = { ...TARGET, ...patch }
        const r = await recall([...fillers(30), target], { decorators: { 30: decorators } })
        expect(r.picks).toEqual([])
        expect(r.trace.candidates.staticExcluded).toBe(1)
        expect(r.trace.items).toEqual([])
    })

    test('new rule: child and folder modes are never eligible', () => {
        for (const mode of ['child', 'folder', 'constant']) {
            expect(staticallyEligible({ ...TARGET, mode }, [], new Set()), mode).toBe(false)
        }
        expect(staticallyEligible(TARGET, [], new Set())).toBe(true)
    })

    test.each([...NEUTRAL_DECORATORS, ...INERT_DECORATORS])('new rule: neutral or inert decorator %s does not exclude', async (name) => {
        const r = await recall([...fillers(30), TARGET], { decorators: { 30: [name] } })
        expect(r.picks).toEqual([30])
    })

    test('new rule: an unknown decorator name neither excludes nor matters', () => {
        expect(staticExclusion(TARGET, ['some_future_decorator'], new Set())).toBeNull()
    })

    test('R-L: a parent a child entry links to is never recalled and is counted', async () => {
        const r = await recall([...fillers(30), TARGET], { linked: ['target'] })
        expect(r.picks).toEqual([])
        expect(r.trace.candidates.linked).toBe(1)
        expect(staticExclusion(TARGET, [], new Set(['target']))).toBe('linked')
        expect(staticExclusion({ ...TARGET, id: undefined }, [], new Set(['target']))).toBeNull()
    })
})

describe('identity and live content (T9, T9d)', () => {
    test('T9 a: two live entries sharing an id are both skipped', async () => {
        const dup = { ...TARGET, id: 'same' }
        const r = await recall([...fillers(30), dup, { ...dup, content: dup.content + ' also' }], { tau: null })
        expect(r.picks).toEqual([])
        expect(r.trace.candidates.duplicate).toBeGreaterThan(0)
    })

    test('T9 a: two live id-less entries with identical content are both skipped', async () => {
        const a: LoreRecallEntry = { key: 'a', content: TARGET.content, mode: 'normal' }
        const r = await recall([...fillers(30), a, { ...a, key: 'b' }], { tau: null })
        expect(r.picks).toEqual([])
        expect(r.trace.candidates.duplicate).toBeGreaterThan(0)
    })

    test('T9 b: a same-length edit ranks from the stale index and packs the live text', async () => {
        const live: LoreRecallEntry = { ...TARGET, content: TARGET.content.replace('cannons', 'cannont') }
        expect(live.content.length).toBe(TARGET.content.length)
        const r = await recall([...fillers(30), live], { indexed: [...fillers(30), TARGET], tau: null })
        expect(r.picks).toEqual([30])
        expect(r.rendered).toEqual([30])
        expect(r.trace.items[0].tokens).toBe(live.content.length)
    })

    test('T9 c: an id-less entry edited at the same length is an identity miss and requests a rebuild', async () => {
        const original: LoreRecallEntry = { key: 'zorvath', content: TARGET.content, mode: 'normal' }
        const edited: LoreRecallEntry = { ...original, content: original.content.replace('cannons', 'cannont') }
        const m = manual()
        const store = createLoreIndexStore(m.deps)
        const requestRebuild = vi.spyOn(store, 'requestRebuild')
        const r = await recall([...fillers(30), edited], { indexed: [...fillers(30), original], store, m })
        expect(r.picks).toEqual([])
        expect(r.trace.candidates.identityMiss).toBe(1)
        expect(requestRebuild).toHaveBeenCalledTimes(1)
    })

    test('T9d 2: two live entries with id "" and different contents are duplicates and request no rebuild', async () => {
        const a: LoreRecallEntry = { ...TARGET, id: '' }
        const b: LoreRecallEntry = { ...TARGET, id: '', content: TARGET.content + ' again' }
        const m = manual()
        const store = createLoreIndexStore(m.deps)
        const requestRebuild = vi.spyOn(store, 'requestRebuild')
        const r = await recall([...fillers(30), a, b], { tau: null, store, m })
        expect(r.picks).toEqual([])
        expect(r.trace.candidates.duplicate).toBe(2)
        expect(requestRebuild).not.toHaveBeenCalled()
    })

    test('T9d 3: a single entry with id "" is recalled and requests no rebuild', async () => {
        const m = manual()
        const store = createLoreIndexStore(m.deps)
        const requestRebuild = vi.spyOn(store, 'requestRebuild')
        const r = await recall([...fillers(30), { ...TARGET, id: '' }], { store, m })
        expect(r.picks).toEqual([30])
        expect(requestRebuild).not.toHaveBeenCalled()
    })

    test('T9d 4: an id-less entry is recalled through the real content-hash identity', async () => {
        const r = await recall([...fillers(30), { ...TARGET, id: undefined }])
        expect(r.picks).toEqual([30])
    })
})

describe('admission (T10, T10b)', () => {
    test('T10: a query of terms common to every entry admits nothing, and nothing is packed', async () => {
        const r = await recall(fillers(40), { query: 'market weather harvest road' })
        expect(r.picks).toEqual([])
        expect(r.trace.outcome).toBe('nothing-admitted')
        expect(r.trace.admission.rejected).toBeGreaterThan(0)
    })

    test('T10: a rare query term is admitted', async () => {
        const r = await recall([...fillers(40), TARGET], { query: 'market weather frozen' })
        expect(r.picks).toEqual([40])
    })

    test('T10: a score of 0 is never packed', async () => {
        const r = await recall([...fillers(40), TARGET], { query: 'unrelated nothing matches qqqq', tau: null })
        expect(r.picks).toEqual([])
        expect(r.trace.outcome).toBe('no-candidates')
        expect(r.rendered).toEqual([])
    })

    test('T10: admission disabled (tau null) packs a common-term hit that tau 0.05 rejects', async () => {
        const entries = fillers(40)
        const off = await recall(entries, { query: 'market', tau: null })
        const on = await recall(entries, { query: 'market' })
        expect(off.picks.length).toBeGreaterThan(0)
        expect(on.picks).toEqual([])
    })

    test('T10b: the rare-token score equals lexical.admits over 40 documents, 20 queries and four taus', () => {
        let seed = 12345
        const rnd = () => {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff
            return seed / 0x7fffffff
        }
        const vocab = Array.from({ length: 60 }, (_, i) => `term${i}`)
        const pick = (n: number) => Array.from({ length: n }, () => vocab[Math.floor(Math.pow(rnd(), 2) * vocab.length)])
        const docs = Array.from({ length: 40 }, () => pick(3 + Math.floor(rnd() * 8)).join(' '))
        const index = new Bm25Index()
        for (const d of docs) index.add(d)
        for (let q = 0; q < 20; q++) {
            const query = pick(1 + Math.floor(rnd() * 5)).join(' ')
            const qTokens = [...new Set(tokenize(query))]
            for (const tau of [0.01, 0.05, 0.2, null]) {
                const scores = index.scoreTokens(qTokens)
                const expected = docs.map((_, i) => i).filter((i) => scores[i] > 0 && admits(index, tokenize(docs[i]), qTokens, tau))
                const got = scoreLoreCandidates(index, query, tau).ranked.map((x) => x.doc).sort((a, b) => a - b)
                expect(got, `${query} @ ${tau}`).toEqual(expected)
            }
        }
    })

    test('new rule: ranking orders by score, then by the lower document id', () => {
        const index = new Bm25Index()
        index.add('frozen frozen cannons')
        index.add('frozen cannons')
        index.add('frozen cannons')
        index.add('market')
        const { ranked } = scoreLoreCandidates(index, 'frozen cannons', null)
        expect(ranked.map((x) => x.doc)).toEqual([0, 1, 2].sort((a, b) => ranked.find((r) => r.doc === b)!.score - ranked.find((r) => r.doc === a)!.score || a - b))
        expect(ranked[1].doc).toBeLessThan(ranked[2].doc)
    })
})

describe('packing (T11)', () => {
    function matching(n: number): LoreRecallEntry[] {
        return Array.from({ length: n }, (_, i) => ({
            key: `m${i}`,
            content: 'frozen ' + 'pad '.repeat(i),
            id: `m${i}`,
            mode: 'normal',
        }))
    }
    const base = () => [...fillers(20), ...matching(6)]
    const idx = (k: number) => 20 + k

    test('new rule: picks follow rank order and stop at N', async () => {
        const r = await recall(base(), { tau: null, query: 'frozen', tokens: () => 5, picks: 3 })
        expect(r.picks).toEqual([idx(0), idx(1), idx(2)])
        const shipped = await recall(base(), { tau: null, query: 'frozen', tokens: () => 5 })
        // R6: the shipped default is a literal three picks, independent of the exported constant.
        expect(shipped.picks).toEqual([idx(0), idx(1), idx(2)])
    })

    test('new rule: whole entries only, an overflowing entry is skipped and the walk continues', async () => {
        const r = await recall(base(), { tau: null, query: 'frozen', limit: 12, picks: 3, tokens: (i) => (i === idx(0) ? 50 : 5) })
        expect(r.picks).toEqual([idx(1), idx(2)])
        expect(r.trace.budget.used).toBe(10)
    })

    test('new rule: the limit binds the total', async () => {
        const r = await recall(base(), { tau: null, query: 'frozen', limit: 9, tokens: () => 5 })
        expect(r.picks).toEqual([idx(0)])
        const none = await recall(base(), { tau: null, query: 'frozen', limit: 4, tokens: () => 5 })
        expect(none.picks).toEqual([])
        expect(none.trace.outcome).toBe('nothing-fit')
    })

    test('new rule: an empty render is dropped and the next entry is taken', async () => {
        const r = await recall(base(), { tau: null, query: 'frozen', texts: { [idx(0)]: '   ' }, tokens: () => 5, picks: 3 })
        expect(r.picks).toEqual([idx(1), idx(2), idx(3)])
        expect(r.trace.droppedEmpty).toBe(1)
    })

    test('new rule: renders are bounded by 2N + 2', async () => {
        const r = await recall([...fillers(20), ...matching(10)], { tau: null, query: 'frozen', texts: Object.fromEntries(Array.from({ length: 10 }, (_, k) => [idx(k), ''])) })
        expect(r.picks).toEqual([])
        expect(r.rendered).toHaveLength(2 * LORE_MAX_PICKS + 2)
    })

    test('T3 regression reproducer: the default render bound follows the effective maxPicks (5 picks after 6 oversized entries)', async () => {
        const entries = [...fillers(20), ...matching(11)]
        const r = await recall(entries, { tau: null, query: 'frozen', limit: 40, picksOnly: 5, tokens: (i) => (i <= idx(5) ? 50 : 5) })
        expect(r.picks).toEqual([idx(6), idx(7), idx(8), idx(9), idx(10)])
        expect(r.rendered).toHaveLength(11)
    })

    test('T3b: the default render bound is 2 x maxPicks + 2 for any cap', async () => {
        const entries = [...fillers(20), ...matching(14)]
        const texts = Object.fromEntries(Array.from({ length: 14 }, (_, k) => [idx(k), '']))
        const r = await recall(entries, { tau: null, query: 'frozen', texts, picksOnly: 5 })
        expect(r.rendered).toHaveLength(12)
        const one = await recall(entries, { tau: null, query: 'frozen', texts, picksOnly: 1 })
        expect(one.rendered).toHaveLength(4)
    })

    test('new rule: only a keyword miss is a candidate', async () => {
        const r = await recall(base(), { tau: null, query: 'frozen', missed: [idx(2), idx(3)], tokens: () => 5, picks: 3 })
        expect(r.picks).toEqual([idx(2), idx(3)])
    })

    test('new rule: a budget-cut turn, no budget, an empty query and a building index return nothing', async () => {
        const cut = await recall(base(), { tau: null, query: 'frozen', cut: true })
        expect(cut.picks).toEqual([])
        expect(cut.trace.outcome).toBe('budget-cut')
        const none = await recall(base(), { tau: null, query: 'frozen', limit: NaN })
        expect(none.picks).toEqual([])
        expect(none.trace.outcome).toBe('no-budget')
        const zero = await recall(base(), { tau: null, query: 'frozen', limit: 0 })
        expect(zero.trace.outcome).toBe('no-budget')
        const empty = await recall(base(), { tau: null, query: '' })
        expect(empty.trace.outcome).toBe('no-query')
        expect(empty.picks).toEqual([])
    })

    test('new rule: an index that is not ready recalls nothing, then recalls once the scheduler drains', async () => {
        const m = manual()
        const store = createLoreIndexStore(m.deps)
        const entries = [...fillers(30), TARGET]
        const view = { entries, characterCount: entries.length, chatCount: 0, moduleOwners: [] as string[] }
        const full: LoreRecallView = {
            ...view,
            missed: new Map(entries.map((e, i) => [i, { body: e.content, decorators: [] as string[] }])),
            cutForBudget: false,
            loreToken: 1000,
            unusedTokens: 1000,
            limit: 1000,
            linkedIds: new Set(),
            render: async (i) => ({ text: entries[i].content, tokens: 10 }),
        }
        const step = createLoreRecallStep({ mode: 'inject', settings: { loreRecallCap: 5000 }, query: 'frozen cannons', ownerKey: 'c', chatKey: 'chat1', deps: { store, hash: (c) => pickHashRand(5555, c), now: m.deps.now } })
        expect(await step.run(full)).toEqual([])
        expect(get(chroLoreTrace)!.outcome).toBe('index-building')
        expect(get(chroLoreTrace)!.index.state).toBe('building')
        m.drain()
        expect(await step.run(full)).toEqual([30])
        expect(get(chroLoreTrace)!.index.state).toBe('ready')
    })
})

describe('query (T12)', () => {
    const msg = (data: string, extra: Partial<Message> = {}): Message => ({ role: 'user', data, ...extra })
    const q = (messages: Message[]) => loreQueryOf(messages, splitSentMessages)

    test('new rule: the newest sent message tail is the query', () => {
        expect(q([msg('first'), msg('second', { role: 'char' }), msg('third')])).toBe('third')
    })

    test('new rule: a hidden newest message is skipped', () => {
        expect(q([msg('visible'), msg('hidden', { disabled: true })])).toBe('visible')
    })

    test('new rule: messages before an allBefore reset are not sent', () => {
        expect(q([msg('old'), msg('reset', { disabled: 'allBefore' })])).toBe('')
        expect(q([msg('old'), msg('reset', { disabled: 'allBefore' }), msg('after')])).toBe('after')
    })

    test('new rule: a char message being continued is still the newest sent message', () => {
        expect(q([msg('hello'), msg('half a reply', { role: 'char' })])).toBe('half a reply')
    })

    test('new rule: empty chat and non-string data give an empty query', () => {
        expect(q([])).toBe('')
        expect(loreQueryOf([msg('x')], () => ({ sent: [{ role: 'user', data: 5 as unknown as string }] }))).toBe('')
    })

    test('new rule: only the last 500 code points are used and a surrogate pair is never split', () => {
        const data = 'a'.repeat(100) + 'b'.repeat(500)
        expect(q([msg(data)])).toBe('b'.repeat(500))
        const emoji = '\u{1F600}'.repeat(400)
        const tail = q([msg('x'.repeat(200) + emoji)])
        expect(Array.from(tail)).toHaveLength(500)
        expect(tail.startsWith('x'.repeat(100))).toBe(true)
        expect(tail.endsWith(emoji)).toBe(true)
        const boundary = q([msg('\u{1F600}' + 'z'.repeat(500))])
        expect(boundary).toBe('z'.repeat(500))
    })
})

describe('shadow and errors (T13, T14)', () => {
    test('T13: shadow mode returns nothing and traces what it would place', async () => {
        const r = await recall([...fillers(30), TARGET], { mode: 'shadow' })
        expect(r.picks).toEqual([])
        expect(r.trace.outcome).toBe('would-place')
        expect(r.trace.mode).toBe('shadow')
        expect(r.trace.items).toHaveLength(1)
        expect(r.trace.items[0].source).toEqual({ kind: 'lore', from: 'character', index: 30, name: 'zorvath' })
        expect(r.trace.items[0].rank).toEqual({ lexical: 1, dense: null, fused: null })
    })

    test('T14: a throwing render returns nothing and traces an error', async () => {
        const r = await recall([...fillers(30), TARGET], { render: async () => { throw new Error('render exploded') } })
        expect(r.picks).toEqual([])
        expect(r.trace.outcome).toBe('error')
        expect(r.trace.error).toBe('render exploded')
        expect(r.trace.items).toEqual([])
    })

    test('T14: a throwing index returns nothing and traces an error cut to 200 characters', async () => {
        const m = manual()
        const store = createLoreIndexStore(m.deps)
        const real = store.ensure.bind(store)
        let calls = 0
        vi.spyOn(store, 'ensure').mockImplementation((...args) => {
            if (calls++ === 0) return real(...args)
            throw new Error('x'.repeat(500))
        })
        const r = await recall([...fillers(30), TARGET], { store, m })
        expect(r.picks).toEqual([])
        expect(r.trace.outcome).toBe('error')
        expect(r.trace.error).toHaveLength(200)
    })

    test('new rule: the trace records the budget, the index and the trim, and a trim mark keeps the rest', async () => {
        const r = await recall([...fillers(30), TARGET], { limit: 900, unused: 900 })
        expect(r.trace.budget).toMatchObject({ loreToken: 900, unused: 900, cap: 5000, limit: 900, used: TARGET.content.length })
        expect(r.trace.index).toMatchObject({ state: 'ready', entries: 31 })
        expect(r.trace.trimmed).toBeNull()
        markLoreRecallTrimmed('chat1', 1)
        expect(get(chroLoreTrace)!.trimmed).toEqual({ removed: 1 })
        expect(get(chroLoreTrace)!.outcome).toBe('placed')
        markLoreRecallTrimmed('other-chat', 4)
        expect(get(chroLoreTrace)!.trimmed).toEqual({ removed: 1 })
    })

    test('new rule: a subscriber that throws never reaches the send', async () => {
        let armed = false
        const stop = chroLoreTrace.subscribe(() => { if (armed) throw new Error('subscriber') })
        armed = true
        await expect(recall([...fillers(30), TARGET])).resolves.toBeDefined()
        stop()
    })
})

// ---- S2: dense ranking inside the recall step -------------------------------------------------------------------
//
// Labels. Regression reproducers (fail on the base for the intended reason: the base `recallInto` ignores the new deps and
// returns `no-candidates` or the BM25 pick): R1, R2, RG1b. Guards that pass before and after: G1, and the zero-query and
// lexical-pick parts of G5/G14/G26/G27/G29/G33/G34. Guards for new behaviour (fail on the base only on the new `dense`
// field or the new source calls): the remaining rows. Modules that do not exist on the base are imported inside the test,
// so the S1 rows above stay runnable on the base.
//
// Assumed shapes: `LoreVectorSource` is `{ prepare, lookup, noteQueryDim, noteMissing, trackQuery, request }`; the trace
// carries `dense?: { state, reason, vectors, candidates, denseOnly, floor, queryMs, ms }` and items carry `cosine`.

const DENSE_MODEL = 'concept-v1'
const PUPPY: LoreRecallEntry = { key: 'pup', content: 'My puppy chewed the sofa again yesterday', id: 'pup', mode: 'normal' }

interface DenseOptions {
    query?: string
    picks?: number
    tau?: number | null
    limit?: number
    cut?: boolean
    missed?: number[]
    bodies?: Record<number, string>
    skipDrain?: boolean
    render?: (i: number) => Promise<LoreRender>
}

function denseHarness(entries: LoreRecallEntry[], o: DenseOptions = {}) {
    const m = manual()
    const store = createLoreIndexStore(m.deps)
    const missed = new Map<number, { body: string, decorators: readonly string[] }>()
    entries.forEach((e, i) => {
        if (!o.missed || o.missed.includes(i)) missed.set(i, { body: o.bodies?.[i] ?? e.content, decorators: [] })
    })
    const limit = o.limit ?? 100000
    const view: LoreRecallView = {
        entries,
        characterCount: entries.length,
        chatCount: 0,
        moduleOwners: [],
        missed,
        cutForBudget: o.cut === true,
        loreToken: limit,
        unusedTokens: limit,
        limit,
        linkedIds: new Set<string>(),
        render: o.render ?? (async (i) => ({ text: entries[i].content, tokens: entries[i].content.length })),
    }
    store.ensure('c', view)
    if (!o.skipDrain) m.drain()
    const step = (extra: Partial<LoreRecallDeps>) => createLoreRecallStep({
        mode: 'inject',
        settings: { loreRecallCap: 5000 },
        query: o.query ?? 'Remind me about the dog',
        ownerKey: 'c',
        chatKey: 'chat1',
        deps: { store, hash: (c) => pickHashRand(5555, c), now: m.deps.now, tau: o.tau, ...(o.picks === undefined ? {} : { maxPicks: o.picks, maxRenders: 2 * o.picks + 2 }), ...extra },
    })
    return {
        view,
        step,
        async run(extra: Partial<LoreRecallDeps>) {
            const picks = await step(extra).run(view)
            return { picks, trace: get(chroLoreTrace)! }
        },
    }
}

function fakeSource(model: string, bodies: string[], over: { omit?: number[], status?: Partial<LoreVectorStatus> } = {}) {
    const calls = { prepare: 0, request: [] as unknown[], noteMissing: 0, trackQuery: 0, noteQueryDim: [] as number[] }
    const vectors = new Map<string, Float32Array>()
    bodies.forEach((b, i) => {
        if (!over.omit?.includes(i)) vectors.set(rawHash(b), conceptVector(b))
    })
    const status: LoreVectorStatus = { storage: 'persist', loaded: true, stopped: false, busy: false, capped: false, queryPending: false, ...over.status }
    const source: LoreVectorSource = {
        prepare: () => { calls.prepare++; return { ...status } },
        lookup: (m, h) => (m === model ? vectors.get(h) : undefined),
        noteQueryDim: (_m, d) => { calls.noteQueryDim.push(d) },
        noteMissing: () => { calls.noteMissing++ },
        trackQuery: (p) => { calls.trackQuery++; p.catch(() => {}) },
        request: (r) => { calls.request.push(r) },
    }
    return { source, calls }
}

const resolverOf = (e: DenseEmbedder | null, reason: string | null = null) => (): DenseEmbedderResult => ({ embedder: e, reason })
const denseOf = () => get(chroLoreTrace)!.dense as unknown as Record<string, unknown>

interface DenseWorld {
    entries: LoreRecallEntry[]
    bodies: string[]
}
function puppyWorld(extra: LoreRecallEntry[] = []): DenseWorld {
    const entries = [...fillers(10), PUPPY, ...extra]
    return { entries, bodies: entries.map((e) => e.content) }
}

describe('S2 dense recall in the step', () => {
    beforeEach(() => {
        resetDensePauseForTests()
    })
    afterEach(() => {
        vi.useRealTimers()
        resetDensePauseForTests()
    })

    test('R1 regression reproducer (S1): a dense-only entry with no shared word and a cosine at the floor is placed and traced', async () => {
        const { entries, bodies } = puppyWorld()
        const emb = conceptEmbedder(DENSE_MODEL)
        const src = fakeSource(DENSE_MODEL, bodies)
        const h = denseHarness(entries)
        const { picks, trace } = await h.run({ embedder: resolverOf(emb), vectors: src.source, denseFloor: () => 0.5 })
        const i = entries.indexOf(PUPPY)
        expect(picks).toContain(i)
        expect(trace.outcome).toBe('placed')
        const item = trace.items.find((it) => it.source.index === i)!
        expect(item.rank.lexical).toBe(0)
        expect(typeof item.rank.dense).toBe('number')
        expect(typeof item.rank.fused).toBe('number')
        expect((item as unknown as { cosine: number }).cosine).toBeGreaterThanOrEqual(0.5)
        expect(denseOf()).toMatchObject({ state: 'ready', floor: 0.5 })
        expect(emb.queries).toHaveLength(1)
    })

    test('R2 regression reproducer (S2): with one pick the stronger fused candidate wins over the stronger lexical one', async () => {
        const A: LoreRecallEntry = { key: 'a', content: 'frozen cannons stored in the yard', id: 'a', mode: 'normal' }
        const B: LoreRecallEntry = { key: 'b', content: 'My dog hound barked at frozen pond', id: 'b', mode: 'normal' }
        const entries = [...fillers(8), A, B]
        const src = fakeSource(DENSE_MODEL, entries.map((e) => e.content), { omit: [8] })
        const h = denseHarness(entries, { query: 'frozen cannons puppy', picks: 1, tau: null })
        const { picks } = await h.run({ embedder: resolverOf(conceptEmbedder(DENSE_MODEL)), vectors: src.source, denseFloor: () => 0.5 })
        expect(picks[0]).toBe(9)
    })

    test('RG1b regression reproducer (F11): a lexical member below the floor keeps its dense term and outranks the lexical leader', async () => {
        const L1: LoreRecallEntry = { key: 'l1', content: 'frozen cannons depot', id: 'l1', mode: 'normal' }
        const L2: LoreRecallEntry = { key: 'l2', content: 'frozen swamp mud', id: 'l2', mode: 'normal' }
        const entries = [...fillers(8), L1, L2]
        const src = fakeSource(DENSE_MODEL, entries.map((e) => e.content), { omit: [8] })
        const h = denseHarness(entries, { query: 'frozen cannons', picks: 1, tau: null })
        const { picks, trace } = await h.run({ embedder: resolverOf(conceptEmbedder(DENSE_MODEL)), vectors: src.source, denseFloor: () => 0.5 })
        expect(conceptVector(L2.content).reduce((s, x, k) => s + x * conceptVector('frozen cannons')[k], 0)).toBeLessThan(0.5)
        expect(picks[0]).toBe(9)
        expect(trace.outcome).toBe('placed')
    })

    test('G1 guard: an unrelated entry below the floor is not picked; a lexical entry with a low cosine still is', async () => {
        const LX: LoreRecallEntry = { key: 'lx', content: 'frozen alpha beta gamma delta epsilon', id: 'lx', mode: 'normal' }
        const entries = [...fillers(10), LX]
        const src = fakeSource(DENSE_MODEL, entries.map((e) => e.content))
        const h = denseHarness(entries, { query: 'frozen cannons', tau: null })
        const { picks } = await h.run({ embedder: resolverOf(conceptEmbedder(DENSE_MODEL)), vectors: src.source, denseFloor: () => 0.5 })
        expect(picks).toEqual([10])
    })

    test('G5 guard (S6a): a lore query that never settles times out to lexical picks, off/timeout, and no pause', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
        const all = [TARGET, ...fillers(10)]
        const src = fakeSource(DENSE_MODEL, all.map((e) => e.content))
        const queries = vi.fn()
        const emb: DenseEmbedder = { ...conceptEmbedder(DENSE_MODEL), embedQuery: (t) => { queries(t); return new Promise(() => {}) } }
        const h = denseHarness(all, { query: 'what about the frozen cannons' })
        const run = h.run({ embedder: resolverOf(emb), vectors: src.source, denseFloor: () => 0.5 })
        await vi.advanceTimersByTimeAsync(QUERY_TIMEOUT_MS + 1)
        const { picks } = await run
        expect(picks).toEqual([0])
        expect(queries).toHaveBeenCalledTimes(1)
        expect(denseOf()).toMatchObject({ state: 'off', reason: 'timeout' })
        expect(currentDensePause()).toBeNull()
    })

    test('G33 guard (S6c): a real query error pauses once with its class, the send is lexical, and a second send inside the pause makes no query', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
        vi.setSystemTime(1_000_000)
        const all = [TARGET, ...fillers(10)]
        for (const [err, reason, ms] of [['401 unauthorized', 'auth', PAUSE_AUTH_MS], ['boom', 'error', PAUSE_ERROR_MS]] as const) {
            resetDensePauseForTests()
            const src = fakeSource(DENSE_MODEL, all.map((e) => e.content))
            const embedQuery = vi.fn(async (_t: string): Promise<Float32Array> => { throw new Error(err) })
            const emb: DenseEmbedder = { ...conceptEmbedder(DENSE_MODEL), embedQuery }
            const h = denseHarness(all, { query: 'what about the frozen cannons' })
            const first = await h.run({ embedder: resolverOf(emb), vectors: src.source, denseFloor: () => 0.5 })
            expect(first.picks).toEqual([0])
            expect(currentDensePause()).toEqual({ reason, until: Date.now() + ms })
            expect(denseOf()).toMatchObject({ state: 'paused', reason })
            await h.run({ embedder: resolverOf(emb), vectors: src.source, denseFloor: () => 0.5 })
            expect(embedQuery).toHaveBeenCalledTimes(1)
        }
    })

    test('G34 guard (S6d): a pause set elsewhere stops the lore query and reports paused', async () => {
        const all = [TARGET, ...fillers(10)]
        const src = fakeSource(DENSE_MODEL, all.map((e) => e.content))
        const emb = conceptEmbedder(DENSE_MODEL)
        pauseDenseAfter(new Error('boom'))
        const h = denseHarness(all, { query: 'what about the frozen cannons' })
        const { picks } = await h.run({ embedder: resolverOf(emb), vectors: src.source, denseFloor: () => 0.5 })
        expect(emb.queries).toHaveLength(0)
        expect(picks).toEqual([0])
        expect(denseOf()).toMatchObject({ state: 'paused', reason: 'error' })
    })

    test('G14 guard (S15): a model with no floor gets off/no-floor, no query, no batch, no prepare and no request', async () => {
        const all = [TARGET, ...fillers(10)]
        const src = fakeSource(DENSE_MODEL, all.map((e) => e.content))
        const emb = conceptEmbedder(DENSE_MODEL)
        const h = denseHarness(all, { query: 'what about the frozen cannons' })
        const { picks } = await h.run({ embedder: resolverOf(emb), vectors: src.source, denseFloor: () => null })
        expect(picks).toEqual([0])
        expect(denseOf()).toMatchObject({ state: 'off', reason: 'no-floor' })
        expect(emb.queries).toHaveLength(0)
        expect(emb.documents).toHaveLength(0)
        expect(src.calls.prepare).toBe(0)
        expect(src.calls.request).toHaveLength(0)
    })

    test('G26 guard (I-7): a resolver that throws gives off/internal, keeps the lexical picks and does not make the outcome an error', async () => {
        const all = [TARGET, ...fillers(10)]
        const src = fakeSource(DENSE_MODEL, all.map((e) => e.content))
        const h = denseHarness(all, { query: 'what about the frozen cannons' })
        const { picks, trace } = await h.run({ embedder: () => { throw new Error('resolver failed') }, vectors: src.source, denseFloor: () => 0.5 })
        expect(picks).toEqual([0])
        expect(trace.outcome).toBe('placed')
        expect(denseOf()).toMatchObject({ state: 'off', reason: 'internal' })
    })

    describe('G27 script skip for English-only models (MC-8129)', () => {
        const all = puppyWorld()
        const run = async (model: string, query: string, omit: number[] = []) => {
            const emb = conceptEmbedder(`${model}|||r1`)
            const src = fakeSource(`${model}|||r1`, all.bodies, { omit })
            const h = denseHarness(all.entries, { query })
            const res = await h.run({ embedder: resolverOf(emb), vectors: src.source, denseFloor: () => 0.5 })
            return { emb, src, res }
        }

        test('a Hangul, kana or Han query on MiniLM or MiniLMGPU makes no query embed, places no dense-only pick, sets no pause and still requests the fill', async () => {
            for (const model of ['MiniLM', 'MiniLMGPU']) {
                for (const query of ['고양이 이야기', 'ねこ の はなし', 'カタカナ', '猫的故事']) {
                    resetDensePauseForTests()
                    const { emb, src, res } = await run(model, query)
                    expect(emb.queries, `${model} ${query}`).toHaveLength(0)
                    expect(res.picks).toEqual([])
                    expect(currentDensePause()).toBeNull()
                    expect(denseOf()).toMatchObject({ state: 'off', reason: 'script' })
                    expect(src.calls.request, `${model} ${query}`).toHaveLength(1)
                }
            }
        })

        test('E5b: the skip still reports a missing eligible vector so the fill is re-armed', async () => {
            const { src } = await run('MiniLM', '고양이 이야기', [10])
            expect(src.calls.noteMissing).toBeGreaterThan(0)
        })

        test('controls: a multilingual model embeds a Hangul query; MiniLM embeds an English and a Cyrillic one', async () => {
            expect((await run('bgem3', '고양이 이야기')).emb.queries).toHaveLength(1)
            expect((await run('MiniLM', 'Remind me about the dog')).emb.queries).toHaveLength(1)
            expect((await run('MiniLM', 'Расскажи про собаку')).emb.queries).toHaveLength(1)
        })
    })

    describe('G29 the fill request does not depend on the dense path (F6)', () => {
        const base = [TARGET, ...fillers(10)]
        const call = async (o: DenseOptions, over: Partial<LoreVectorStatus> = {}) => {
            const emb = conceptEmbedder(DENSE_MODEL)
            const src = fakeSource(DENSE_MODEL, base.map((e) => e.content), { status: over })
            const h = denseHarness(base, { query: 'what about the frozen cannons', ...o })
            const res = await h.run({ embedder: resolverOf(emb), vectors: src.source, denseFloor: () => 0.5 })
            return { emb, src, res }
        }

        test('index-building, budget-cut, no-budget and no-query each request without a query embed', async () => {
            const cases: Array<[string, DenseOptions]> = [
                ['index-building', { skipDrain: true }],
                ['budget-cut', { cut: true }],
                ['no-budget', { limit: 0 }],
                ['no-query', { query: '' }],
            ]
            for (const [outcome, o] of cases) {
                const { emb, src, res } = await call(o)
                expect(res.trace.outcome, outcome).toBe(outcome)
                expect(src.calls.request, outcome).toHaveLength(1)
                expect(emb.queries, outcome).toHaveLength(0)
            }
        })

        test('an error outcome does not request; a pending storage status does', async () => {
            const bad = await call({ render: async () => { throw new Error('render failed') } })
            expect(bad.res.trace.outcome).toBe('error')
            expect(bad.src.calls.request).toHaveLength(0)
            const pending = await call({}, { storage: 'pending', loaded: false })
            expect(pending.src.calls.request).toHaveLength(1)
        })

        test('the request names the model, the owner and the view entries', async () => {
            const { src } = await call({})
            const req = src.calls.request[0] as { modelKey: string, ownerKey: string, entries: unknown }
            expect(req.modelKey).toBe(DENSE_MODEL)
            expect(req.ownerKey).toBe('c')
            expect(req.entries).toBe(base)
        })
    })

    describe('the status the step reports without a query (I-7)', () => {
        const base = [TARGET, ...fillers(10)]
        const statusRow = async (over: Partial<LoreVectorStatus>) => {
            const emb = conceptEmbedder(DENSE_MODEL)
            const src = fakeSource(DENSE_MODEL, base.map((e) => e.content), { status: over })
            const h = denseHarness(base, { query: 'what about the frozen cannons' })
            const res = await h.run({ embedder: resolverOf(emb), vectors: src.source, denseFloor: () => 0.5 })
            return { emb, src, res }
        }

        test('no store, a pending load, a stopped fill, a busy fill and a pending query each give lexical picks and no query', async () => {
            const rows: Array<[Partial<LoreVectorStatus>, Record<string, unknown>]> = [
                [{ storage: 'none', loaded: false }, { state: 'off', reason: 'no-store' }],
                [{ loaded: false }, { state: 'building', reason: 'loading' }],
                [{ stopped: true }, { state: 'paused', reason: 'error' }],
                [{ busy: true }, { reason: 'fill-busy' }],
                [{ queryPending: true }, { state: 'off', reason: 'query-pending' }],
            ]
            for (const [over, expected] of rows) {
                const { emb, res } = await statusRow(over)
                expect(res.picks, JSON.stringify(over)).toEqual([0])
                expect(emb.queries, JSON.stringify(over)).toHaveLength(0)
                expect(denseOf(), JSON.stringify(over)).toMatchObject(expected)
                expect(currentDensePause()).toBeNull()
            }
        })

        test('a loading folder does not report a missing vector', async () => {
            const { src } = await statusRow({ loaded: false })
            expect(src.calls.noteMissing).toBe(0)
        })
    })

    describe('G8 (b) and E5a the missing-vector report', () => {
        test('an entry whose body has no stored vector makes the state partial and calls noteMissing; an empty body does not', async () => {
            const { entries, bodies } = puppyWorld()
            const emb = conceptEmbedder(DENSE_MODEL)
            const src = fakeSource(DENSE_MODEL, bodies, { omit: [0] })
            const h = denseHarness(entries)
            await h.run({ embedder: resolverOf(emb), vectors: src.source, denseFloor: () => 0.5 })
            expect(denseOf()).toMatchObject({ state: 'partial' })
            expect(src.calls.noteMissing).toBeGreaterThan(0)

            const src2 = fakeSource(DENSE_MODEL, bodies, { omit: [0] })
            const h2 = denseHarness(entries, { bodies: { 0: '' } })
            await h2.run({ embedder: resolverOf(emb), vectors: src2.source, denseFloor: () => 0.5 })
            expect(src2.calls.noteMissing).toBe(0)
        })
    })

    describe('G23 budget and pick limits hold for dense picks (I-8)', () => {
        const puppies = Array.from({ length: 6 }, (_, i): LoreRecallEntry => ({ key: `p${i}`, content: `puppy note number ${i} here`, id: `p${i}`, mode: 'normal' }))
        const entries = [...fillers(6), ...puppies]

        test('picks stay within maxPicks and the token limit, and an entry the scan did not miss is never picked', async () => {
            const src = fakeSource(DENSE_MODEL, entries.map((e) => e.content))
            const missed = entries.map((_, i) => i).filter((i) => i !== 6)
            const h = denseHarness(entries, { query: 'dog', limit: 60, missed })
            const { picks, trace } = await h.run({ embedder: resolverOf(conceptEmbedder(DENSE_MODEL)), vectors: src.source, denseFloor: () => 0.5 })
            expect(picks.length).toBeGreaterThan(0)
            expect(picks.length).toBeLessThanOrEqual(2)
            expect(picks).not.toContain(6)
            expect(trace.budget.used).toBeLessThanOrEqual(60)
            const unlimited = await denseHarness(entries, { query: 'dog' }).run({ embedder: resolverOf(conceptEmbedder(DENSE_MODEL)), vectors: src.source, denseFloor: () => 0.5 })
            expect(unlimited.picks.length).toBe(3)
        })

        test('a send the scan cut for budget makes no query embed', async () => {
            const emb = conceptEmbedder(DENSE_MODEL)
            const src = fakeSource(DENSE_MODEL, entries.map((e) => e.content))
            const { picks, trace } = await denseHarness(entries, { query: 'dog', cut: true }).run({ embedder: resolverOf(emb), vectors: src.source, denseFloor: () => 0.5 })
            expect(trace.outcome).toBe('budget-cut')
            expect(picks).toEqual([])
            expect(emb.queries).toHaveLength(0)
        })
    })

    describe('G18 and G19 reasons for the persistence modes (MC-8127)', () => {
        test('a memory-only cache reports persist-failed and a read-only page reports read-only, both still placing the dense-only pick', async () => {
            for (const [storage, reason] of [['memory-only', 'persist-failed'], ['read-only', 'read-only']] as const) {
                const { entries, bodies } = puppyWorld()
                const src = fakeSource(DENSE_MODEL, bodies, { status: { storage } })
                const { picks } = await denseHarness(entries).run({ embedder: resolverOf(conceptEmbedder(DENSE_MODEL)), vectors: src.source, denseFloor: () => 0.5 })
                expect(picks, storage).toContain(entries.indexOf(PUPPY))
                expect(denseOf(), storage).toMatchObject({ state: 'ready', reason })
            }
        })
    })

    test('without the embedder dep the trace carries no dense key and no cosine (S22 parity)', async () => {
        const { entries } = puppyWorld()
        const h = denseHarness(entries, { query: 'frozen cannons' })
        const { trace } = await h.run({})
        expect(trace).not.toHaveProperty('dense')
        for (const item of trace.items) expect(item).not.toHaveProperty('cosine')
    })

    describe('G5b one unsettled lore query per page (S6b), over the real cache and fill', () => {
        test('a timed-out query keeps the next send off the model; a late rejection sets no pause; the send after it queries again', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
            const mem = createMemoryByteStore()
            injectAppStore(mem, 'tauri')
            setPageStorageMode({ kind: 'store2' })
            try {
                const { createLoreVectorCache } = await import(/* @vite-ignore */ ['..', 'loreVectors'].join('/')) as typeof import('../loreVectors')
                const { createLoreVectorFill } = await import(/* @vite-ignore */ ['..', 'loreVectorFill'].join('/')) as typeof import('../loreVectorFill')
                const all = [TARGET, ...fillers(10)]
                const writer = createLoreVectorCache({ now: () => 5, hidden: () => false })
                await writer.open(DENSE_MODEL)
                writer.add(DENSE_MODEL, all.map((e) => ({ textHash: rawHash(e.content), vec: conceptVector(e.content) })))
                await writer.persist()
                await vi.advanceTimersByTimeAsync(50)
                const cache = createLoreVectorCache({ hidden: () => false })
                const emb = conceptEmbedder(DENSE_MODEL)
                const fill = createLoreVectorFill(cache, { embedder: resolverOf(emb) })
                await cache.open(DENSE_MODEL)
                await vi.advanceTimersByTimeAsync(50)

                let rejectFirst: (e: Error) => void = () => {}
                let calls = 0
                const embedder: DenseEmbedder = {
                    ...emb,
                    embedQuery: (t) => {
                        calls++
                        if (calls === 1) return new Promise<Float32Array>((_, reject) => { rejectFirst = reject })
                        return Promise.resolve(conceptVector(t))
                    },
                }
                const h = denseHarness(all, { query: 'what about the frozen cannons' })
                const deps = { embedder: resolverOf(embedder), vectors: fill, denseFloor: () => 0.5 }
                const send1 = h.run(deps)
                await vi.advanceTimersByTimeAsync(QUERY_TIMEOUT_MS + 1)
                await send1
                expect(denseOf()).toMatchObject({ state: 'off', reason: 'timeout' })
                await h.run(deps)
                expect(calls).toBe(1)
                expect(denseOf()).toMatchObject({ state: 'off', reason: 'query-pending' })
                rejectFirst(new Error('401 unauthorized'))
                await vi.advanceTimersByTimeAsync(50)
                expect(currentDensePause()).toBeNull()
                await h.run(deps)
                expect(calls).toBe(2)
            } finally {
                injectAppStore(null)
                resetPageStorageModeForTests()
            }
        })
    })
})

describe('prefilter (T31)', () => {
    const idless = (key: string, content: string): LoreRecallEntry => ({ key, content, mode: 'normal' })
    const D = idless('d', 'frozen cannons here')

    test('T31 a: when every live entry of the doc length is activated, no hash is computed and the next eligible miss is recalled', async () => {
        const E: LoreRecallEntry = { key: 'e', content: 'frozen docks of the north padding padding', id: 'e', mode: 'normal' }
        const entries = [...fillers(30), D, E]
        const r = await recall(entries, { tau: null, missed: [31] })
        expect(r.picks).toEqual([31])
        expect(r.m.hashCalls()).toBe(0)
        // the same entries with D also missed: D ranks first, so the prefilter-off outcome picks D first
        const all = await recall(entries, { tau: null })
        expect(all.picks[0]).toBe(30)
        expect(all.m.hashCalls()).toBeGreaterThan(0)
    })

    test('T31 b: one missed entry of that length makes the send hash each live entry of that length once', async () => {
        const D2 = idless('d2', 'frozen cannons hare')
        expect(D2.content.length).toBe(D.content.length)
        const r = await recall([...fillers(30), D, D2], { tau: null, missed: [31] })
        expect(r.m.hashCalls()).toBe(2)
        expect(r.picks).toEqual([31])
    })
})
