// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { proxy } from 'svelte/internal/client'
import { handleIndexOf, previousEntriesOf, previousFrom, stubFromEntry, type PreviousEncoding } from '../../store2/codec'
import type { ShardEntry } from '../../store2/format'
import { createSaveEncoder, type NetScan, type SaveEncoder } from '../../store2/saveEncoder'
import type { Database } from '../../database.svelte'
import { asDatabase, buildSmall, encodeWith, fakeLists, mulberry32, seededEnv, type Obj } from './codecFixtures'

/**
 * `SaveEncoder.netScan` with a trust window: a stub overlay a scan verified is skipped only while its memo is current
 * (same slot object, same acknowledged entry object, inside `[verifiedAt, dueAt)` with `dueAt` within the window), and every
 * other check still runs on every scan. The reproducers (R1, R3, R5) count overlay reads through an accessor on each
 * stub's `name`, so a base that ignores the trust argument fails on an assertion about reads, never on a missing field.
 * G-titles are compatibility guards: they pass before and after except where a title names the skip itself.
 */

vi.mock('../../store2/codec', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../store2/codec')>()
    return { ...actual, previousEntriesOf: vi.fn(actual.previousEntriesOf) }
})

const T0 = 1_800_000_000_000
const WITHIN = 30_000
const STEP = 2_000

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
})

function clone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T
}

const REAL = previousFrom(encodeWith(asDatabase(clone(buildSmall(2)) as unknown as Obj)))
const TEMPLATE: ShardEntry = (() => {
    const first = (REAL.objects?.shards ?? []).flatMap(shard => shard.entries)[0]
    if (first === undefined) {
        throw new Error('The fixture encoding holds no shard entry.')
    }
    return first
})()

interface EntrySpec {
    id: string
    occurrence: number
    group?: boolean
    name?: string
}

function entryFor(spec: EntrySpec, index: number): ShardEntry {
    const loose: Obj = { ...TEMPLATE }
    for (const key of ['image', 'lastInteraction', 'trashTime', 'characters', 'tags', 'creator']) {
        delete loose[key]
    }
    Object.assign(loose, {
        u: String(index + 1).padStart(26, '0'),
        type: spec.group === true ? 'group' : 'character',
        name: spec.name ?? `name-${spec.id}-${spec.occurrence}`,
        chaId: spec.id,
        creatorNotes: 'notes',
        image: `img-${spec.id}`,
        lastInteraction: 5,
        trashTime: 7,
        chats: [],
    })
    if (spec.group === true) {
        loose.characters = ['m1', 'm2']
    } else {
        loose.tags = ['t1', 't2']
        loose.creator = 'cr'
    }
    return loose as unknown as ShardEntry
}

/** An acknowledged encoding that holds exactly the given handles, over the real encoding's units. */
function held(specs: readonly EntrySpec[]): { previous: PreviousEncoding, entries: ShardEntry[] } {
    const entries = specs.map((spec, index) => entryFor(spec, index))
    const entities = new Map<string, string>()
    specs.forEach((spec, index) => entities.set(`${spec.id}#${spec.occurrence}`, entries[index].u))
    return { previous: { units: REAL.units, entities, objects: { shards: [{ v: 1, entries }] } }, entries }
}

function stubOf(entry: ShardEntry, edit: (stub: Obj) => void = () => {}): Obj {
    const stub = stubFromEntry(entry) as unknown as Obj
    edit(stub)
    return stub
}

/** Makes `name` an accessor that counts its reads in `counts[key]`: the overlay check reads it once per verification. */
function counting(stub: Obj, counts: Map<unknown, number>, key: unknown): Obj {
    let value = stub.name
    Object.defineProperty(stub, 'name', {
        get() {
            counts.set(key, (counts.get(key) ?? 0) + 1)
            return value
        },
        set(next: unknown) {
            value = next
        },
        enumerable: true,
        configurable: true,
    })
    return stub
}

function encoderOver(previous: PreviousEncoding): SaveEncoder {
    return createSaveEncoder({ previous, lists: fakeLists, env: seededEnv(5), now: () => T0 })
}

interface Fixture {
    previous: PreviousEncoding
    entries: ShardEntry[]
    encoder: SaveEncoder
    list: Obj[]
    db: Database
    counts: Map<unknown, number>
}

/** `n` stubs, one per held entry, each counting its overlay reads under its list index. */
function fixture(n: number, group = false): Fixture {
    const { previous, entries } = held(Array.from({ length: n }, (_, i) => ({ id: `c${i}`, occurrence: 0, group })))
    const counts = new Map<unknown, number>()
    const list = entries.map((entry, i) => counting(stubOf(entry), counts, i))
    return { previous, entries, encoder: encoderOver(previous), list, db: asDatabase({ characters: list }), counts }
}

/** The indices (or keys) whose overlay was read since the last call. */
function readSince(counts: Map<unknown, number>): unknown[] {
    const keys = [...counts.entries()].filter(([, count]) => count > 0).map(([key]) => key)
    counts.clear()
    return keys
}

function scan(f: { encoder: SaveEncoder, db: Database }, at: number, trusted = true): NetScan {
    return f.encoder.netScan(f.db, trusted ? { at, withinMs: WITHIN } : undefined)
}

/** The answer a fresh encoder gives to an untrusted scan of the same list: the reference. */
function reference(previous: PreviousEncoding, db: Database): Pick<NetScan, 'unheld' | 'stubsNeedFull' | 'residents'> {
    const { unheld, stubsNeedFull, residents } = encoderOver(previous).netScan(db)
    return { unheld, stubsNeedFull, residents }
}

function answer(scanned: NetScan): Pick<NetScan, 'unheld' | 'stubsNeedFull' | 'residents'> {
    return { unheld: scanned.unheld, stubsNeedFull: scanned.stubsNeedFull, residents: scanned.residents }
}

describe('R1 and R5: the read load is spread and stays inside the window', () => {
    test('R1 60 stubs scanned every 2 s: the first scan reads all, every later one at most 5, each stub within every 30 s', () => {
        const f = fixture(60)
        const lastRead = new Map<unknown, number>()
        let first = true
        for (let at = T0; at <= T0 + 62_000; at += STEP) {
            scan(f, at)
            const read = readSince(f.counts)
            if (first) {
                expect(read).toHaveLength(60)
                first = false
            } else {
                expect(read.length).toBeLessThanOrEqual(5)
            }
            for (const key of read) {
                lastRead.set(key, at)
            }
            for (let i = 0; i < 60; i++) {
                expect(at - (lastRead.get(i) ?? T0)).toBeLessThanOrEqual(WITHIN)
            }
        }
    })

    test('R5 a gap does not collapse the stagger: one catch-up scan, then every trusted scan reads at most 5', () => {
        const f = fixture(60)
        const lastRead = new Map<unknown, number>()
        const trustedAt: number[] = []
        for (let s = 0; s <= 40; s += 2) {
            trustedAt.push(T0 + s * 1000)
        }
        for (let s = 102; s <= 200; s += 2) {
            trustedAt.push(T0 + s * 1000)
        }
        let afterGap = 0
        for (const at of trustedAt) {
            scan(f, at)
            const read = readSince(f.counts)
            const sinceStart = at - T0
            if (sinceStart === 0 || sinceStart === 102_000) {
                afterGap += 1
                expect(read).toHaveLength(60)
            } else {
                expect(read.length).toBeLessThanOrEqual(5)
            }
            for (const key of read) {
                lastRead.set(key, at)
            }
            if (sinceStart > 102_000) {
                for (let i = 0; i < 60; i++) {
                    expect(at - (lastRead.get(i) ?? 0)).toBeLessThanOrEqual(WITHIN)
                }
            }
            // The untrusted stretch between 42 s and 100 s reads everything and changes no memo.
            if (sinceStart === 40_000) {
                for (let s = 42; s <= 100; s += 2) {
                    scan(f, T0 + s * 1000, false)
                    expect(readSince(f.counts)).toHaveLength(60)
                }
            }
        }
        expect(afterGap).toBe(2)
    })
})

describe('R3: only a new slot object is read', () => {
    test('push, splice, a new list and a spread copy read exactly the new object', () => {
        const total = 12
        const { previous, entries } = held(Array.from({ length: total + 1 }, (_, i) => ({ id: `c${i}`, occurrence: 0 })))
        const counts = new Map<unknown, number>()
        let list: Obj[] = entries.slice(0, total).map((entry, i) => counting(stubOf(entry), counts, i))
        const encoder = encoderOver(previous)
        const db = asDatabase({ characters: list })
        const run = () => encoder.netScan(db, { at: T0, withinMs: WITHIN })
        run()
        expect(readSince(counts)).toHaveLength(total)

        run()
        expect(readSince(counts)).toEqual([])

        list.push(counting(stubOf(entries[total]), counts, total))
        run()
        expect(readSince(counts)).toEqual([total])

        list.splice(0, 1)
        run()
        expect(readSince(counts)).toEqual([])

        list = [...list]
        ;(db as unknown as { characters: Obj[] }).characters = list
        run()
        expect(readSince(counts)).toEqual([])

        const at = 4
        list[at] = counting({ ...stubOf(entries[at + 1]) }, counts, 'copy')
        run()
        expect(readSince(counts)).toEqual(['copy'])
    })

    test('the same holds behind a real Svelte proxy: a copy is read, the proxied originals are not', () => {
        const total = 6
        const { previous, entries } = held(Array.from({ length: total }, (_, i) => ({ id: `c${i}`, occurrence: 0 })))
        const counts = new Map<unknown, number>()
        const raw = entries.map((entry, i) => counting(stubOf(entry), counts, i))
        const list = proxy(raw) as Obj[]
        const encoder = encoderOver(previous)
        const db = asDatabase({ characters: list })
        const run = () => encoder.netScan(db, { at: T0, withinMs: WITHIN })
        run()
        expect(readSince(counts)).toHaveLength(total)
        run()
        expect(readSince(counts)).toEqual([])
        list[2] = counting({ ...stubOf(entries[2]) }, counts, 'copy')
        run()
        expect(readSince(counts)).toEqual(['copy'])
    })
})

describe('G1 to G6: every check but the overlay runs on every scan', () => {
    const cases: Array<{ title: string, mutate: (f: Fixture) => void }> = [
        { title: 'an unheld resident pushed', mutate: f => { f.list.push({ chaId: 'fresh', name: 'fresh' }) } },
        { title: 'an unheld stub pushed', mutate: f => { f.list.push(stubOf(entryFor({ id: 'fresh', occurrence: 0 }, 40))) } },
        { title: 'a same-id replacement with another name', mutate: f => { f.list[1] = stubOf(f.entries[1], stub => { stub.name = 'other name' }) } },
        { title: 'a chaId changed in place', mutate: f => { f.list[1].chaId = 'moved' } },
        { title: 'a stub whose coldstorage is cleared (now a held resident)', mutate: f => { f.list[1].coldstorage = '' } },
        { title: 'a stub whose coldstorage names another unit', mutate: f => { f.list[1].coldstorage = f.entries[2].u } },
        { title: 'a duplicate of a stubbed id pushed', mutate: f => { f.list.push({ chaId: 'c1', name: 'twin' }) } },
        { title: 'a stub removed and a resident of its id put in', mutate: f => { f.list[1] = { chaId: 'c1', name: 'resident c1' } } },
    ]

    test.each(cases)('$title is answered at the next trusted scan as the reference answers', ({ mutate }) => {
        const f = fixture(5)
        scan(f, T0)
        scan(f, T0)
        mutate(f)
        const trusted = scan(f, T0 + 100)
        expect(answer(trusted)).toEqual(reference(f.previous, f.db))
    })

    test('the add and replace cases are not the trivial answer (they do change it)', () => {
        const f = fixture(5)
        scan(f, T0)
        f.list.push({ chaId: 'fresh', name: 'fresh' })
        expect(scan(f, T0 + 100).unheld).toBe(true)
        const g = fixture(5)
        scan(g, T0)
        g.list[1] = stubOf(g.entries[1], stub => { stub.name = 'other name' })
        expect(scan(g, T0 + 100).stubsNeedFull).toBe(true)
    })
})

describe('G7: a new acknowledged entry object is verified again', () => {
    test('after a real rename is acknowledged, a stub reverted in place with no mark needs a full pass', () => {
        const specs: EntrySpec[] = Array.from({ length: 4 }, (_, i) => ({ id: `c${i}`, occurrence: 0 }))
        const before = held(specs)
        const counts = new Map<unknown, number>()
        const list = before.entries.map((entry, i) => counting(stubOf(entry), counts, i))
        const encoder = encoderOver(before.previous)
        const db = asDatabase({ characters: list })
        expect(encoder.netScan(db, { at: T0, withinMs: WITHIN }).stubsNeedFull).toBe(false)
        const after = held(specs.map((spec, i) => i === 1 ? { ...spec, name: 'renamed' } : spec))
        encoder.fastForward(after.previous)
        const scanned = encoder.netScan(db, { at: T0 + 100, withinMs: WITHIN })
        expect(scanned.stubsNeedFull).toBe(true)
    })

    test('a new acknowledged encoding with equal entries re-verifies each stub once, keeping its phase', () => {
        const specs: EntrySpec[] = Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, occurrence: 0 }))
        const first = held(specs)
        const second = held(specs)
        const counts = new Map<unknown, number>()
        const list = first.entries.map((entry, i) => counting(stubOf(entry), counts, i))
        const encoder = encoderOver(first.previous)
        const db = asDatabase({ characters: list })
        encoder.netScan(db, { at: T0, withinMs: WITHIN })
        expect(readSince(counts)).toHaveLength(30)
        encoder.fastForward(second.previous)
        encoder.netScan(db, { at: T0 + 100, withinMs: WITHIN })
        expect(readSince(counts)).toHaveLength(30)
        encoder.netScan(db, { at: T0 + 100, withinMs: WITHIN })
        expect(readSince(counts)).toEqual([])
    })
})

describe('G8, G9, G18: an in-place edit waits at most the window; every failure leaves no memo', () => {
    const edits: Array<{ title: string, group?: boolean, edit: (stub: Obj) => void }> = [
        { title: 'name', edit: stub => { stub.name = 'edited' } },
        { title: 'creatorNotes', edit: stub => { stub.creatorNotes = 'edited notes' } },
        { title: 'image', edit: stub => { stub.image = 'edited-image' } },
        { title: 'lastInteraction', edit: stub => { stub.lastInteraction = 99 } },
        { title: 'trashTime', edit: stub => { stub.trashTime = 99 } },
        { title: 'tags', edit: stub => { stub.tags = ['t1'] } },
        { title: 'creator', edit: stub => { stub.creator = 'other' } },
        { title: 'additionalData.creator', edit: stub => { stub.additionalData = { creator: 'author' } } },
        { title: 'a group\'s characters', group: true, edit: stub => { stub.characters = ['m1'] } },
    ]

    test.each(edits)('$title: not found before its phase boundary, found at the first trusted scan at or after it, at once untrusted', ({ edit, group }) => {
        for (const phaseIndex of [0, 7, 14]) {
            const f = fixture(15, group === true)
            scan(f, T0)
            edit(f.list[phaseIndex])
            // An untrusted scan deletes the memo of a stub it finds failing, so it runs on its own fixture.
            const other = fixture(15, group === true)
            scan(other, T0)
            edit(other.list[phaseIndex])
            expect(scan(other, T0 + 1, false).stubsNeedFull).toBe(true)
            let foundAt: number | null = null
            for (let at = T0 + 1000; at <= T0 + WITHIN; at += 1000) {
                if (scan(f, at).stubsNeedFull) {
                    foundAt = at
                    break
                }
            }
            expect(foundAt).not.toBeNull()
            expect(foundAt as number).toBeLessThanOrEqual(T0 + WITHIN)
            // Phases 1 and 15 sit at the two ends of the window: the first stub is due soonest, the last at the full window.
            if (phaseIndex === 14) {
                expect(foundAt as number).toBe(T0 + WITHIN)
            }
            if (phaseIndex === 0) {
                expect(foundAt as number).toBe(T0 + STEP)
            }
        }
    })

    test('G9 a clock that moved below verifiedAt re-verifies', () => {
        const f = fixture(5)
        scan(f, T0 + 10_000)
        f.list[2].name = 'edited'
        expect(scan(f, T0).stubsNeedFull).toBe(true)
    })

    test('G18 a failed verification leaves no memo: untrusted and trusted scans keep saying so, and so does a clock moved back', () => {
        const f = fixture(15)
        scan(f, T0)
        f.list[14].name = 'edited'
        expect(scan(f, T0 + 1000, false).stubsNeedFull).toBe(true)
        expect(scan(f, T0 + STEP).stubsNeedFull).toBe(true)
        expect(scan(f, T0 + 4 * STEP).stubsNeedFull).toBe(true)

        const g = fixture(15)
        scan(g, T0)
        g.list[14].name = 'edited'
        expect(scan(g, T0 + 31_000).stubsNeedFull).toBe(true)
        expect(scan(g, T0 + 10_000).stubsNeedFull).toBe(true)
    })

    test('G18b a verification that throws leaves no memo: the trusted scan after it still answers a full pass', () => {
        const f = fixture(15)
        scan(f, T0)
        Object.defineProperty(f.list[14], 'name', {
            get() {
                throw new Error('the overlay read failed')
            },
            enumerable: true,
            configurable: true,
        })
        expect(scan(f, T0 + 1000, false).stubsNeedFull).toBe(true)
        expect(scan(f, T0 + STEP).stubsNeedFull).toBe(true)
    })

    test('G10 a stub that needs a full pass is reported on every scan until it is saved, then no more', () => {
        const f = fixture(8)
        scan(f, T0)
        f.list[3].name = 'edited'
        // The edit is found at the stub's boundary (phase 4: 8 s); from then on every scan reports it.
        expect(scan(f, T0 + 4 * STEP).stubsNeedFull).toBe(true)
        for (let k = 5; k <= 9; k++) {
            expect(scan(f, T0 + k * STEP).stubsNeedFull).toBe(true)
        }
        f.list[3].name = f.entries[3].name as unknown as string
        expect(scan(f, T0 + 20_000).stubsNeedFull).toBe(false)
    })

    test('G11 nothing of a stub is read after one needs a full pass', () => {
        const f = fixture(10)
        f.list[3].name = 'edited'
        const scanned = scan(f, T0)
        expect(scanned.stubsNeedFull).toBe(true)
        expect(readSince(f.counts)).toEqual([0, 1, 2, 3])
        expect(scanned.stubsRead).toBe(4)
        expect(scanned.stubs).toBe(10)
    })
})

describe('G19: a thrown entries build is logged, answers a full pass and is retried', () => {
    test('the next scan builds it and answers correctly', () => {
        const f = fixture(4)
        vi.mocked(previousEntriesOf).mockImplementationOnce(() => {
            throw new Error('the entries build failed')
        })
        expect(scan(f, T0).stubsNeedFull).toBe(true)
        expect(console.error).toHaveBeenCalled()
        expect(scan(f, T0 + STEP).stubsNeedFull).toBe(false)
        expect(scan(f, T0 + STEP).stubsRead).toBe(0)
    })
})

describe('G14 to G16: the handle index agrees with the entity lookup', () => {
    test('G14 ids that hold # and a number, an empty id and a plain id', () => {
        const ids = ['a#b', 'x#0', 'x#0#0', '7', '', 'plain', 'x', 'y#1', 'y']
        const entities = new Map<string, string>()
        ids.forEach((id, i) => {
            entities.set(`${id}#0`, `u${i}`)
            if (i % 3 === 0) {
                entities.set(`${id}#1`, `v${i}`)
            }
        })
        entities.set('no-hash', 'w')
        entities.set('z#2', 'w2')
        const index = handleIndexOf(entities)
        for (const id of [...ids, 'none', 'z', 'no-hash']) {
            expect(index.heldU.get(id)).toBe(entities.get(`${id}#0`))
            expect(index.sharedHeld.has(id)).toBe(entities.has(`${id}#1`))
        }
        const real = handleIndexOf(REAL.entities)
        for (const [handle, u] of REAL.entities) {
            if (handle.endsWith('#0')) {
                expect(real.heldU.get(handle.slice(0, -2))).toBe(u)
            }
        }
    })

    test('G15 an encoding that holds id#1 with a single stub of id needs a full pass', () => {
        const h = held([{ id: 'a', occurrence: 0 }, { id: 'a', occurrence: 1 }])
        const encoder = encoderOver(h.previous)
        const db = asDatabase({ characters: [stubOf(h.entries[0])] })
        expect(encoder.netScan(db, { at: T0, withinMs: WITHIN }).stubsNeedFull).toBe(true)
        expect(encoder.netScan(db).stubsNeedFull).toBe(true)
    })

    test('G16 a duplicated resident whose second handle is not held is unheld', () => {
        const h = held([{ id: 'a', occurrence: 0 }])
        const encoder = encoderOver(h.previous)
        const db = asDatabase({ characters: [{ chaId: 'a' }, { chaId: 'a' }] })
        expect(encoder.netScan(db, { at: T0, withinMs: WITHIN }).unheld).toBe(true)
        expect(encoder.netScan(db).unheld).toBe(true)
    })
})

describe('G13: random operation sequences answer as the reference, except for an unread in-place edit', () => {
    function sequence(seed: number, wrap: boolean): void {
        const rng = mulberry32(seed)
        const specs: EntrySpec[] = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, occurrence: 0 }))
        const { previous, entries } = held(specs)
        const encoder = encoderOver(previous)
        const list: Obj[] = entries.slice(0, 8).map(entry => stubOf(entry))
        const holder = { characters: wrap ? proxy(list) as Obj[] : list }
        const db = asDatabase(holder)
        const entryOf = new Map<Obj, ShardEntry>()
        list.forEach((stub, i) => entryOf.set(stub, entries[i]))
        // Every in-place edit made so far: a trusted answer may miss one that a memo still covers, which an untrusted scan
        // that exits at an earlier failing stub leaves in place.
        const edited = new Set<Obj>()
        let at = T0
        let lastTrusted = T0
        const pick = (n: number) => Math.floor(rng() * n)
        for (let step = 0; step < 14; step++) {
            const target = holder.characters
            const op = pick(9)
            if (op === 0 && target.length < 14) {
                target.push(stubOf(entries[pick(entries.length)]))
            } else if (op === 1 && target.length > 1) {
                target.splice(pick(target.length), 1)
            } else if (op === 2 && target.length > 0) {
                const i = pick(target.length)
                const slot = target[i]
                if (slot.coldstorage) {
                    slot.name = `edit-${step}`
                    edited.add(slot)
                }
            } else if (op === 3 && target.length > 0) {
                const i = pick(target.length)
                target[i] = { ...target[i] }
            } else if (op === 4 && target.length > 0) {
                target[pick(target.length)].chaId = `c${pick(12)}`
            } else if (op === 5 && target.length > 0) {
                target[pick(target.length)].coldstorage = rng() < 0.5 ? '' : entries[pick(entries.length)].u
            } else if (op === 6) {
                target.push({ chaId: `c${pick(12)}`, name: 'dup' })
            }
            at += rng() < 0.3 ? 1000 * (1 + pick(40)) : STEP
            const trusted = rng() < 0.7
            const scanned = encoder.netScan(db, trusted ? { at, withinMs: WITHIN } : undefined)
            const expected = reference(previous, db)
            if (trusted) {
                lastTrusted = at
            } else {
                expect(answer(scanned)).toEqual(expected)
            }
            const got = answer(scanned)
            if (JSON.stringify(got) !== JSON.stringify(expected)) {
                expect(got.unheld).toBe(expected.unheld)
                expect(got.residents).toEqual(expected.residents)
                expect(got.stubsNeedFull).toBe(false)
                expect(expected.stubsNeedFull).toBe(true)
                expect(edited.size).toBeGreaterThan(0)
            }
        }
        // After the whole window every memo has expired, so the trusted answer is the reference answer.
        const final = encoder.netScan(db, { at: lastTrusted + WITHIN, withinMs: WITHIN })
        expect(answer(final)).toEqual(reference(previous, db))
    }

    test('500 sequences, plain lists', () => {
        for (let seed = 1; seed <= 500; seed++) {
            sequence(seed, false)
        }
    })

    test('500 sequences behind a Svelte proxy', () => {
        for (let seed = 1001; seed <= 1500; seed++) {
            sequence(seed, true)
        }
    })
})
