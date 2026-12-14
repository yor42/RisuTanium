// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { createKeyMint } from '../../store2/commit'
import { previousEntryOf, previousFrom, type PreviousEncoding, type ReusableUnit } from '../../store2/codec'
import type { ShardEntry } from '../../store2/format'
import { createSaveEncoder, type SaveEncoder, type SliceHow, type SliceVerdict, type VerdictLimits } from '../../store2/saveEncoder'
import { createListDerivation } from '../../store2/lists/derive'
import type { character, Database } from '../../database.svelte'
import { chat, encodeWith, message, mulberry32, profileWithChats, prosePool, seededEnv, type Obj } from './codecFixtures'

/**
 * The sliced verdict of the save encoder: a character whose whole verdict was refused a shadow is judged a few members at
 * a time (the core side, then each chat), and a sweep that judged every member clean under one verdict basis may set the
 * loop's clean clock. The refusal is forced with `verdictLimits.shadowBudget`; `sliceBytes` is set from the framed sizes
 * of the acknowledged units so a slot holds one or two members. The character and its previous encoding are built like the
 * real producer's: `profileWithChats` encoded by the real list derivation, and a plan that is built and acknowledged.
 */

const NOW = 1_700_000_000_000
const CHATS = 6

interface Rig {
    db: Database
    slot: character
    chats: Obj[]
    chaId: string
    encoder: SaveEncoder
    previous: PreviousEncoding
    entry: ShardEntry
    sizes: number[]
    windowMs: number
}

async function noPause(): Promise<void> {}

function sliceOf(encoder: SaveEncoder): NonNullable<SaveEncoder['sliceVerdictOf']> {
    const found = encoder.sliceVerdictOf
    if (found === undefined) {
        throw new Error('The encoder has no sliceVerdictOf.')
    }
    return found.bind(encoder)
}

function sizesOf(entry: ShardEntry, previous: PreviousEncoding): number[] {
    const bytesOf = (identity: string): number => previous.units.get(identity)?.ref[1] ?? 0
    const head = bytesOf(`char:${entry.u}:core`) + bytesOf(`al:char:${entry.u}`) + (entry.lore === null ? 0 : bytesOf(`char:${entry.u}:lore`))
        + (entry.scripts === null ? 0 : bytesOf(`char:${entry.u}:scripts`))
    return [head, ...entry.chats.map((one) => {
        const base = `chat:${entry.u}:${one.cid}:`
        return bytesOf(`${base}core`) + one.chunks.reduce((sum, _, k) => sum + bytesOf(`${base}chunk:${k}`), 0)
    })]
}

function worldOf(inlay: boolean): { db: Database, slot: character, chats: Obj[] } {
    const rng = mulberry32(41)
    const pool = prosePool(rng, 20, 100, 300)
    const chats = Array.from({ length: CHATS }, (_, c) => chat(rng, c, Array.from({ length: 4 }, (_, m) => message(rng, pool, m, 200))))
    if (inlay) {
        const last = chats[CHATS - 1].message as Obj[]
        last[0].data = `${String(last[0].data)} {{inlay::picture-one}}`
    }
    const db = profileWithChats(chats)
    const slot = (db.characters as unknown as Obj[])[0]
    return { db, slot: slot as unknown as character, chats: slot.chats as Obj[] }
}

interface RigOptions {
    inlay?: boolean
    windowMs?: number
    limits?: VerdictLimits
    /** Marks the character sliced with a whole verdict, as the loop does; off for a character that must stay whole. */
    mark?: boolean
}

async function rigOf(options: RigOptions = {}): Promise<Rig> {
    const world = worldOf(options.inlay === true)
    const lists = createListDerivation()
    const previous = previousFrom(encodeWith(world.db, { lists }))
    const chaId = String(world.slot.chaId)
    const u = previous.entities.get(`${chaId}#0`)
    const entry = u === undefined ? undefined : previousEntryOf(previous, u)
    if (entry === undefined) {
        throw new Error('The previous encoding holds no entry for the character.')
    }
    const sizes = sizesOf(entry, previous)
    const sliceBytes = Math.ceil(Math.max(...sizes.slice(1)) * 1.2)
    const encoder = createSaveEncoder({
        previous, lists, env: seededEnv(77), now: () => NOW, chatKeyOf: one => one,
        verdictLimits: { sliceBytes, shadowBudget: 1024, ...(options.limits ?? {}) },
    })
    const rig: Rig = { db: world.db, slot: world.slot, chats: world.chats, chaId, encoder, previous, entry, sizes, windowMs: options.windowMs ?? 0 }
    if (options.mark !== false) {
        expect(await encoder.verdictOfYielding(rig.slot, noPause)).toBe('clean')
        expect(encoder.sliceStatus?.(chaId, 0, 0)).toBe('slice')
    }
    return rig
}

function slice(rig: Rig, at: number, extra: Partial<SliceHow> = {}, slot: character = rig.slot): Promise<SliceVerdict> {
    return sliceOf(rig.encoder)(slot, noPause, { at, windowMs: rig.windowMs, ...extra })
}

/** Runs own slots from `from`, `step` apart, until one is not a partial answer (a dirty one, or a certified one); returns every answer. */
async function ring(rig: Rig, from = 100, step = 100, slot: character = rig.slot): Promise<SliceVerdict[]> {
    const answers: SliceVerdict[] = []
    for (let k = 0; k < 40; k++) {
        const answer = await slice(rig, from + k * step, {}, slot)
        answers.push(answer)
        if (answer.verdict !== 'clean' || answer.cleanSince !== null || !answer.served) {
            return answers
        }
    }
    throw new Error('The sweep did not end within 40 slots.')
}

function counter(): { reads: number } {
    return { reads: 0 }
}

/** A counting getter on each chat's `message` list and on the character's `desc`, which only the core member reads. */
function instrument(rig: Rig): { chatReads: number[], core: { reads: number } } {
    const chatReads = rig.chats.map(() => 0)
    const core = counter()
    rig.chats.forEach((one, index) => {
        const held = one.message
        Object.defineProperty(one, 'message', { get() { chatReads[index]++; return held }, enumerable: true, configurable: true })
    })
    const record = rig.slot as unknown as Obj
    const desc = record.desc
    Object.defineProperty(record, 'desc', { get() { core.reads++; return desc }, enumerable: true, configurable: true })
    return { chatReads, core }
}

/**
 * A marked pass over the character, built and acknowledged, the way the loop lands one. With `mustRead` it is a narrowed
 * pass: only those chats are read, and any other chat is carried from the acknowledged entry by the carry memo.
 */
async function ownPass(rig: Rig, seq: number, mustRead?: readonly object[]): Promise<void> {
    const plan = await rig.encoder.plan(rig.db, {
        marked: new Set([rig.chaId]), modules: false, whole: false,
        ...(mustRead === undefined ? {} : { narrow: new Map([[rig.chaId, { mustRead: (one: object) => mustRead.includes(one) }]]) }),
    })
    const { mint } = createKeyMint(seededEnv(900 + seq), null)
    await plan.commitRequest().build({ mint, seq, now: NOW })
    plan.acknowledge()
}

describe('a sliced verdict reads only its members', () => {
    test('T-S1 a slot reads the chats it judges, and the core side is read once per sweep', async () => {
        const rig = await rigOf()
        const reads = instrument(rig)
        const first = await slice(rig, 100)
        expect(first).toEqual({ verdict: 'clean', cleanSince: null, served: true })
        const afterFirst = reads.chatReads.filter(count => count > 0).length
        expect(afterFirst).toBeLessThan(CHATS)
        expect(reads.core.reads).toBe(1)
        // The rest of the ring: every chat is read once in all, and the core side stays at its one read.
        const rest = await ring(rig, 200)
        expect(rest[rest.length - 1].verdict).toBe('clean')
        expect(reads.chatReads).toEqual(rig.chats.map(() => 1))
        expect(reads.core.reads).toBe(1)
    })

    test('a slot that holds no core member never reads the core side', async () => {
        const rig = await rigOf()
        await slice(rig, 100)
        const reads = instrument(rig)
        const next = await slice(rig, 200)
        expect(next.verdict).toBe('clean')
        expect(reads.core.reads).toBe(0)
        expect(reads.chatReads.some(count => count > 0)).toBe(true)
    })
})

describe('certification', () => {
    test('a complete clean ring answers with the instant the sweep began, and a partial slot answers none; the sweep is closed by it', async () => {
        const rig = await rigOf()
        const answers = await ring(rig, 100, 100)
        expect(answers.length).toBeGreaterThan(1)
        for (const partial of answers.slice(0, -1)) {
            expect(partial).toEqual({ verdict: 'clean', cleanSince: null, served: true })
        }
        expect(answers[answers.length - 1]).toEqual({ verdict: 'clean', cleanSince: 100, served: true })
        // Certification closes the sweep: no slot serves it, and a spare slot finds nothing.
        expect(rig.encoder.openSweeps?.(10_000, 0)).toEqual([])
        expect(await slice(rig, 10_000, { continueOnly: true })).toEqual({ verdict: 'clean', cleanSince: null, served: false })
    })

    test('a sweep a spare slot continues dates from the slot that opened it', async () => {
        const rig = await rigOf()
        const opened = await slice(rig, 500)
        expect(opened.cleanSince).toBeNull()
        expect(rig.encoder.openSweeps?.(600, 0)).toEqual([rig.chaId])
        let last = opened
        for (let at = 600; last.cleanSince === null && at < 5000; at += 100) {
            last = await slice(rig, at, { continueOnly: true })
        }
        expect(last).toEqual({ verdict: 'clean', cleanSince: 500, served: true })
    })

    test('a continueOnly slot never opens a sweep', async () => {
        const rig = await rigOf()
        expect(await slice(rig, 100, { continueOnly: true })).toEqual({ verdict: 'clean', cleanSince: null, served: false })
        expect(rig.encoder.openSweeps?.(100, 0)).toEqual([])
    })
})

describe('a slice answers dirty for exactly the member that differs', () => {
    test('T-S3 a raw write to the last chat is found in the slot that holds it, and the whole verdict agrees', async () => {
        const rig = await rigOf()
        ;(rig.chats[CHATS - 1].message as Obj[])[1].data = 'changed behind every mark'
        const answers = await ring(rig)
        const last = answers[answers.length - 1]
        expect(last).toEqual({ verdict: 'dirty', cleanSince: null, served: true })
        expect(answers.slice(0, -1).every(answer => answer.verdict === 'clean' && answer.cleanSince === null)).toBe(true)
        expect(rig.encoder.verdictOf(rig.slot)).toBe('dirty')
        expect(rig.encoder.openSweeps?.(10_000, 0)).toEqual([])
    })

    test('a change of the core side is found by the first slot, which holds the core member', async () => {
        const rig = await rigOf()
        ;(rig.slot as unknown as Obj).personality = 'changed behind every mark'
        expect((await slice(rig, 100)).verdict).toBe('dirty')
    })

    test('a change of the lore (part of the core side) is found', async () => {
        const rig = await rigOf()
        const lore = (rig.slot as unknown as Obj).globalLore as Obj[]
        lore[0].content = 'changed lore'
        expect((await slice(rig, 100)).verdict).toBe('dirty')
    })

    test('a reordered chats list is dirty in the first slot, whichever member it would have held', async () => {
        const rig = await rigOf()
        const list = (rig.slot as unknown as Obj).chats as Obj[]
        ;[list[0], list[1]] = [list[1], list[0]]
        expect((await slice(rig, 100)).verdict).toBe('dirty')
    })

    test('a moved entry field (lastInteraction) is dirty in the first slot', async () => {
        const rig = await rigOf()
        ;(rig.slot as unknown as Obj).lastInteraction = 12345
        expect((await slice(rig, 100)).verdict).toBe('dirty')
    })

    test('an added chat is dirty in the first slot', async () => {
        const rig = await rigOf()
        ;((rig.slot as unknown as Obj).chats as Obj[]).push({ ...(rig.chats[0] as Obj), id: 'a-new-chat' })
        expect((await slice(rig, 100)).verdict).toBe('dirty')
    })

    test('T-S4 edits of the first chat do not hide a raw write in the last chat across rings', async () => {
        const rig = await rigOf()
        // A whole own pass first, so the narrowed passes below have a basis; then a write no mark names.
        await ownPass(rig, 2)
        ;(rig.chats[CHATS - 1].message as Obj[])[1].data = 'changed behind every mark'
        let found = false
        for (let k = 0; k < 40 && !found; k++) {
            // The narrowed pass the first chat's own edit causes lands between slots, and carries the last chat unread.
            if (k % 2 === 1) {
                ;(rig.chats[0].message as Obj[])[0].data = `edit ${k}`
                await ownPass(rig, 3 + k, [rig.chats[0]])
            }
            found = (await slice(rig, 100 + k * 100)).verdict === 'dirty'
        }
        expect(found).toBe(true)
        expect(rig.encoder.verdictOf(rig.slot)).toBe('dirty')
    })
})

describe('the inlay list closes the sweep', () => {
    test('T-S7 an inlay only in the last chat is reproduced from the members, and the sweep certifies', async () => {
        const rig = await rigOf({ inlay: true })
        expect(rig.entry.il).not.toBeNull()
        const answers = await ring(rig)
        expect(answers[answers.length - 1]).toEqual({ verdict: 'clean', cleanSince: 100, served: true })
    })

    test('T-S7 an inlay list that the members do not reproduce is a dirty close and sets no clock', async () => {
        const rig = await rigOf({ inlay: true })
        const identity = `il:char:${rig.entry.u}`
        const held = rig.previous.units.get(identity)
        expect(held?.digest).toBeDefined()
        ;(rig.previous.units as Map<string, ReusableUnit>).set(identity, { ...held!, digest: `tampered-${held!.digest}` })
        const answers = await ring(rig)
        expect(answers[answers.length - 1]).toEqual({ verdict: 'dirty', cleanSince: null, served: true })
        expect(answers.every(answer => answer.cleanSince === null)).toBe(true)
        expect(rig.encoder.openSweeps?.(10_000, 0)).toEqual([])
    })

    test('T-S7 a sweep reset before its close sets no clock', async () => {
        const rig = await rigOf({ inlay: true })
        const first = await slice(rig, 100)
        expect(first.cleanSince).toBeNull()
        rig.encoder.fastForward(rig.encoder.acknowledged())
        // No slot serves the reset sweep; only a new sweep, opened by an own slot, can certify, and it dates from there.
        expect(await slice(rig, 200, { continueOnly: true })).toEqual({ verdict: 'clean', cleanSince: null, served: false })
        const answers = await ring(rig, 300)
        expect(answers[answers.length - 1]).toEqual({ verdict: 'clean', cleanSince: 300, served: true })
    })
})

describe('a sweep is bound to one verdict basis and one live object', () => {
    test('T-S6 a pass that carries the character unchanged keeps the sweep: it certifies on schedule', async () => {
        const reference = await ring(await rigOf())
        const rig = await rigOf()
        const first = await slice(rig, 100)
        expect(first.cleanSince).toBeNull()
        // An own pass that names no character: the acknowledged encoding moves, the character's basis does not.
        const plan = await rig.encoder.plan(rig.db, { marked: new Set(), modules: false, whole: false })
        const { mint } = createKeyMint(seededEnv(901), null)
        await plan.commitRequest().build({ mint, seq: 2, now: NOW })
        plan.acknowledge()
        const rest = await ring(rig, 200)
        expect(1 + rest.length).toBe(reference.length)
        expect(rest[rest.length - 1].cleanSince).toBe(100)
    })

    test('T-S7b an own pass that adds an inlay to an already-judged chat restarts the sweep without a dirty answer', async () => {
        const rig = await rigOf({ inlay: true })
        const first = await slice(rig, 100)
        expect(first.cleanSince).toBeNull()
        const judgedSoFar = rig.chats.length
        expect(judgedSoFar).toBe(CHATS)
        ;(rig.chats[0].message as Obj[])[0].data = `${String((rig.chats[0].message as Obj[])[0].data)} {{inlay::picture-two}}`
        await ownPass(rig, 3)
        const answers: SliceVerdict[] = []
        for (let at = 200; at < 6000; at += 100) {
            const answer = await slice(rig, at)
            answers.push(answer)
            if (answer.cleanSince !== null || answer.verdict !== 'clean') {
                break
            }
        }
        expect(answers.every(answer => answer.verdict === 'clean')).toBe(true)
        const closing = answers[answers.length - 1]
        // The restart dates the sweep from the first slot after it.
        expect(closing.cleanSince).toBe(200)
        expect(rig.encoder.sliceStatus?.(rig.chaId, 6000, 0)).toBe('slice')
    })

    test('T-S7b the same for an inlay added to a core-side field', async () => {
        const rig = await rigOf({ inlay: true })
        await slice(rig, 100)
        ;(rig.slot as unknown as Obj).desc = `${String((rig.slot as unknown as Obj).desc)} {{inlay::picture-three}}`
        await ownPass(rig, 3)
        const answers: SliceVerdict[] = []
        for (let at = 200; at < 6000; at += 100) {
            const answer = await slice(rig, at)
            answers.push(answer)
            if (answer.cleanSince !== null || answer.verdict !== 'clean') {
                break
            }
        }
        expect(answers.every(answer => answer.verdict === 'clean')).toBe(true)
        expect(answers[answers.length - 1].cleanSince).toBe(200)
    })

    test('T-S6 a reset of the acknowledged encoding closes the sweep', async () => {
        const rig = await rigOf()
        await slice(rig, 100)
        expect(rig.encoder.openSweeps?.(150, 0)).toEqual([rig.chaId])
        rig.encoder.fastForward(rig.encoder.acknowledged())
        expect(rig.encoder.openSweeps?.(150, 0)).toEqual([])
        expect(await slice(rig, 200, { continueOnly: true })).toEqual({ verdict: 'clean', cleanSince: null, served: false })
    })

    test('T-S6 closeSweeps closes every sweep', async () => {
        const rig = await rigOf()
        await slice(rig, 100)
        rig.encoder.closeSweeps?.()
        expect(rig.encoder.openSweeps?.(150, 0)).toEqual([])
    })

    test('T-S6 a slot object that is not the one the sweep opened on restarts it', async () => {
        const reference = await ring(await rigOf())
        const rig = await rigOf()
        await slice(rig, 100)
        // The same content in another object, as a put-back and a restore between two slots leave it.
        const clone = JSON.parse(JSON.stringify(rig.slot)) as character
        const answers = await ring(rig, 200, 100, clone)
        expect(answers.length).toBe(reference.length)
        expect(answers[answers.length - 1].cleanSince).toBe(200)
    })

    test('T-S10 a verdict answered for an acknowledged encoding that moved while it waited closes the sweep and is unknown', async () => {
        const rig = await rigOf()
        await slice(rig, 100)
        const answered = await sliceOf(rig.encoder)(rig.slot, async () => { rig.encoder.fastForward({ ...rig.encoder.acknowledged() }) }, { at: 200, windowMs: 0 })
        expect(answered.verdict).toBe('unknown')
        expect(rig.encoder.openSweeps?.(250, 0)).toEqual([])
    })

    test('T-S10 an own pass that lands while the slot waits closes the sweep even though its basis is unchanged', async () => {
        const rig = await rigOf()
        await slice(rig, 100)
        expect(rig.encoder.openSweeps?.(150, 0)).toEqual([rig.chaId])
        let landed = false
        const answered = await sliceOf(rig.encoder)(rig.slot, async () => {
            if (!landed) {
                landed = true
                await ownPass(rig, 1)
            }
        }, { at: 200, windowMs: 0 })
        expect(landed).toBe(true)
        expect(answered.verdict).toBe('unknown')
        expect(rig.encoder.openSweeps?.(250, 0)).toEqual([])
    })
})

describe('a character that is not sliced', () => {
    test('T-S8 a small character that was refused a shadow is judged whole, and its whole clean answer dates now', async () => {
        const rig = await rigOf({ mark: false, limits: { sliceBytes: 64 * 1024 * 1024 } })
        expect(await rig.encoder.verdictOfYielding(rig.slot, noPause)).toBe('clean')
        expect(rig.encoder.sliceStatus?.(rig.chaId, 0, 0)).toBe('whole')
        const answered = await slice(rig, 777)
        expect(answered).toEqual({ verdict: 'clean', cleanSince: 777, served: true })
    })

    test('T-S8 a character no whole verdict refused is never sliced', async () => {
        const rig = await rigOf({ mark: false, limits: { shadowBudget: 64 * 1024 * 1024 } })
        expect(await rig.encoder.verdictOfYielding(rig.slot, noPause)).toBe('clean')
        expect(rig.encoder.sliceStatus?.(rig.chaId, 0, 0)).toBe('whole')
        expect(rig.encoder.openSweeps?.(0, 0)).toEqual([])
    })

    test('a whole verdict closes the open sweep', async () => {
        const rig = await rigOf()
        await slice(rig, 100)
        expect(rig.encoder.openSweeps?.(150, 0)).toEqual([rig.chaId])
        expect(await rig.encoder.verdictOfYielding(rig.slot, noPause)).toBe('clean')
        expect(rig.encoder.openSweeps?.(150, 0)).toEqual([])
    })

    test('T-S11 a read the slice cannot trust is answered by the whole verdict, never unknown', async () => {
        const rig = await rigOf()
        const odd = rig.chats[3]
        Object.defineProperty(odd, 'toJSON', { value: () => ({ ...odd }), enumerable: false, configurable: true })
        const twin = createSaveEncoder({ previous: rig.previous, lists: createListDerivation(), env: seededEnv(77), now: () => NOW })
        const wholeAnswer = twin.verdictOf(rig.slot)
        const answered = await slice(rig, 100)
        expect(answered.served).toBe(true)
        expect(answered.verdict).toBe(wholeAnswer)
        expect(answered.verdict).not.toBe('unknown')
    })
})

describe('the breaker', () => {
    async function netPass(rig: Rig, seq: number): Promise<void> {
        const plan = await rig.encoder.plan(rig.db, { marked: new Set(), modules: false, whole: false, net: { chaId: rig.chaId, modules: false } })
        const { mint } = createKeyMint(seededEnv(900 + seq), null)
        await plan.commitRequest().build({ mint, seq, now: NOW })
        plan.acknowledge()
    }

    /** The cid of a chat of the acknowledged entry, which the fault seam names. */
    function cidOf(rig: Rig, index: number): string {
        return rig.entry.chats[index].cid
    }

    test('T-S12 a false dirty on a chat is retired by the net pass it caused: that pass is the only whole pass', async () => {
        let faulted: string | null = null
        const rig = await rigOf({ limits: { sliceFault: member => member === faulted } })
        faulted = cidOf(rig, 4)
        let answer: SliceVerdict = { verdict: 'clean', cleanSince: null, served: true }
        for (let at = 100; at < 4000 && answer.verdict === 'clean'; at += 100) {
            answer = await slice(rig, at)
        }
        expect(answer.verdict).toBe('dirty')
        // A real edit of chat 1 lands after its member was judged and before the net pass, which then writes chat 1 as well.
        ;(rig.chats[1].message as Obj[])[0].data = 'edited by the person'
        await netPass(rig, 3)
        expect(rig.encoder.sliceStatus?.(rig.chaId, 5000, 0)).toBe('whole')
        // Whole verdicts only from here: a slice call falls back to the whole verdict, never to a member.
        const after = await slice(rig, 6000)
        expect(after.served).toBe(true)
        expect(rig.encoder.openSweeps?.(6000, 0)).toEqual([])
    })

    test('T-S12b a dirty chat that the net pass really writes is not retired, and the next verdict is still a slice', async () => {
        const rig = await rigOf()
        ;(rig.chats[4].message as Obj[])[0].data = 'edited behind every mark'
        let answer: SliceVerdict = { verdict: 'clean', cleanSince: null, served: true }
        for (let at = 100; at < 4000 && answer.verdict === 'clean'; at += 100) {
            answer = await slice(rig, at)
        }
        expect(answer.verdict).toBe('dirty')
        await netPass(rig, 3)
        expect(rig.encoder.sliceStatus?.(rig.chaId, 5000, 0)).toBe('slice')
    })

    test('T-S12b a raw change of a moved entry field is not retired either', async () => {
        const rig = await rigOf()
        ;(rig.slot as unknown as Obj).lastInteraction = 4242
        expect((await slice(rig, 100)).verdict).toBe('dirty')
        await netPass(rig, 3)
        expect(rig.encoder.sliceStatus?.(rig.chaId, 5000, 0)).toBe('slice')
    })

    test('T-S12 the trip uses the known-field comparator: an acknowledged entry that carries a field this build does not know still trips', async () => {
        let faulted: string | null = null
        const rig = await rigOf({ limits: { sliceFault: member => member === faulted } })
        faulted = cidOf(rig, 2)
        ;(rig.entry as unknown as Obj).fromANewerBuild = { value: 1 }
        ;(rig.entry.chats[2] as unknown as Obj).fromANewerBuild = 'chat field'
        let answer: SliceVerdict = { verdict: 'clean', cleanSince: null, served: true }
        for (let at = 100; at < 4000 && answer.verdict === 'clean'; at += 100) {
            answer = await slice(rig, at)
        }
        expect(answer.verdict).toBe('dirty')
        await netPass(rig, 3)
        expect(rig.encoder.sliceStatus?.(rig.chaId, 5000, 0)).toBe('whole')
    })

    test('T-S12 a core fault trips on the core side comparator, whatever the overlay fields did meanwhile', async () => {
        const rig = await rigOf({ limits: { sliceFault: member => member === 'core' } })
        expect((await slice(rig, 100)).verdict).toBe('dirty')
        // A send in the debounce window moves a field the core comparator does not read before the net pass.
        ;(rig.slot as unknown as Obj).lastInteraction = 99
        await netPass(rig, 3)
        expect(rig.encoder.sliceStatus?.(rig.chaId, 5000, 0)).toBe('whole')
    })

    test('a dirty answer whose pass never plans is cleared at the next verdict: a later net pass decides nothing', async () => {
        let faulted: string | null = null
        const rig = await rigOf({ limits: { sliceFault: member => member === faulted } })
        faulted = cidOf(rig, 3)
        let answer: SliceVerdict = { verdict: 'clean', cleanSince: null, served: true }
        for (let at = 100; at < 4000 && answer.verdict === 'clean'; at += 100) {
            answer = await slice(rig, at)
        }
        expect(answer.verdict).toBe('dirty')
        faulted = null
        await slice(rig, 5000)
        await netPass(rig, 3)
        expect(rig.encoder.sliceStatus?.(rig.chaId, 6000, 0)).toBe('slice')
    })

    test('a net pass that did not encode the character decides nothing', async () => {
        const rig = await rigOf({ limits: { sliceFault: member => member === 'core' } })
        expect((await slice(rig, 100)).verdict).toBe('dirty')
        // The character cannot be read by the pass: it is skipped and carried, so there is no planned entry to compare.
        const cyclic: Obj = {}
        cyclic.self = cyclic
        ;(rig.slot as unknown as Obj).personality = cyclic
        await netPass(rig, 3)
        expect(rig.encoder.sliceStatus?.(rig.chaId, 5000, 0)).toBe('slice')
    })
})

describe('the byte budget of a window', () => {
    test('T-L6 a window reads at most the character\'s framed bytes: the ring is read once, then the character is spent until the window ends', async () => {
        const rig = await rigOf({ windowMs: 1000 })
        const reads = instrument(rig)
        let status = rig.encoder.sliceStatus?.(rig.chaId, 0, 1000)
        let slots = 0
        while (status === 'slice' && slots < 60) {
            await slice(rig, 10 + slots)
            slots++
            status = rig.encoder.sliceStatus?.(rig.chaId, 10 + slots, 1000)
        }
        expect(status).toBe('spent')
        expect(reads.chatReads).toEqual(rig.chats.map(() => 1))
        expect(reads.core.reads).toBe(1)
        // A spent character is served by no slot and listed by no sweep list.
        expect(rig.encoder.openSweeps?.(500, 1000)).toEqual([])
        expect((await slice(rig, 500, { continueOnly: true })).served).toBe(false)
        // The next window serves it again.
        expect(rig.encoder.sliceStatus?.(rig.chaId, 1500, 1000)).toBe('slice')
    })

    test('T-L6 steady restarts keep every member judged within a window plus a ring: the cursor survives them', async () => {
        const rig = await rigOf({ windowMs: 1_000_000 })
        const reads = instrument(rig)
        let seq = 2
        for (let k = 0; k < 24; k++) {
            if (k % 2 === 1) {
                // An own pass that rewrites chat 0 changes the character's basis, which restarts the sweep in place.
                ;(rig.chats[0].message as Obj[])[0].data = `steady edit ${k}`
                await ownPass(rig, seq++)
            }
            await slice(rig, 100 + k)
        }
        // Chat 0 is edited and re-read; what matters is that the late chats were reached at all.
        expect(reads.chatReads.slice(1).every(count => count >= 1)).toBe(true)
        expect(rig.encoder.sliceStatus?.(rig.chaId, 200, 1_000_000)).not.toBe('whole')
    })
})
