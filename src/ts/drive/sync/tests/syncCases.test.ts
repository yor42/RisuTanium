// @vitest-environment node
/**
 * The pure decisions of a sync run (#410 S5): the tables, tips, warnings, the choice an answer records and what an ask
 * shows. Labels: "guard" has no pre-fix base and is falsified by scratch mutants of the module it covers.
 */
import { describe, expect, test } from 'vitest'
import { FRAME_CODEC, FRAME_FMT } from 'src/ts/storage/store2/format/versions'
import { ASSET_BUCKET_COUNT, INLAY_BUCKET_COUNT } from '../buckets'
import { readBase, type BaseRead } from '../baseRecord'
import { id32ToText } from '../objectIds'
import { classifyRoot, encodeRoot, type RootBody } from '../snapshotRoot'
import { keyOf, parseChoice, type BrokenSync, type KeyedCase, type StoreChoice, type SyncAnswer, type SyncAsk, type SyncCase, type SyncChoice } from '../syncAsk'
import {
    answerStands, askOf, choiceFor, choiceValid, emptyPublishAsk, judgeChoice, overOf, ownStateOf, relationOf, restoredSince,
    rootSupersedes, supersedingSet, tableT, tipChoices, unreadableOf, warningsOf,
    type AskFacts, type BaseLinks, type CaseRoot, type ChoiceFacts, type PullFacts, type TableFacts, type TableOutcome,
} from '../syncCases'
import type { PullBeginBody } from '../syncNative'
import { ignoredRoots, tipsOf } from '../tips'
import { FakeSyncNative } from './syncNativeFake'

/** A 26-character id from a short name. */
const id = (name: string): string => name.padEnd(26, 'q')
const FOLDER = id('folder')
const OID = id32ToText(new Uint8Array(32).fill(1))

// ---------------------------------------------------------------- roots

/** A root that went through the real root writer and reader, so its links are what a view answers. */
function read(snapId: string, parent: string | null, lineage: string[], supersedes: string[], createdAt = 1_000): CaseRoot {
    const body: RootBody = {
        rts: 1, snapId, folderId: FOLDER, parent, lineage, supersedes,
        device: { label: `device-${snapId.slice(0, 3)}`, platform: 'windows', tag: 'abcd1234' }, writer: 'w',
        createdAt, committedAt: createdAt, state: OID, manifest: { oid: OID, req: [] },
        max: { frameFmt: FRAME_FMT, codec: FRAME_CODEC, unitTypes: [], sideV: {} },
        assets: new Array<string>(ASSET_BUCKET_COUNT).fill(OID), inlays: new Array<string>(INLAY_BUCKET_COUNT).fill(OID), side: {},
        omitted: { counts: [], list: null }, counts: { objects: 1, bytes: 1 },
    }
    const got = classifyRoot(encodeRoot(body), { snapId, folderId: FOLDER })
    if (got.status !== 'ok') {
        throw new Error(got.reason)
    }
    return { snapId, status: 'ok', lineage: got.root.lineage, supersedes: got.root.supersedes, body: got.root }
}

/** A root published on `parent` as a push does it: the lineage is the parent and its lineage, and `supersedes` is inherited. */
function on(parent: CaseRoot | null, name: string, superseding: string[] = [], verifyFailed: string[] = []): CaseRoot {
    const lineage = parent === null ? [] : [parent.snapId, ...parent.lineage].slice(0, 256)
    return read(id(name), parent?.snapId ?? null, lineage, rootSupersedes(verifyFailed, superseding, parent?.supersedes ?? []))
}

const damaged = (snapId: string): CaseRoot => ({ snapId, status: 'damaged', lineage: [], supersedes: [], body: null })
const linksOf = (root: CaseRoot): BaseLinks => ({ snapId: root.snapId, lineage: root.lineage, supersedes: root.supersedes })
const idsOf = (roots: readonly { snapId: string }[]): string[] => roots.map(root => root.snapId).sort()
const tipIds = (roots: readonly CaseRoot[]): string[] => idsOf(tipsOf(roots))

// ---------------------------------------------------------------- facts

const NO_WARNINGS = { restored: null, table: false } as const

function tableFacts(base: BaseLinks | null, kept: readonly CaseRoot[], extra: Partial<TableFacts> = {}): TableFacts {
    return { base, kept, dirty: false, changedStores: false, plainPush: false, warnings: NO_WARNINGS, broken: null, ...extra }
}

function askFacts(kind: KeyedCase, base: BaseLinks | null, kept: readonly CaseRoot[], extra: Partial<AskFacts> = {}): AskFacts {
    return {
        case: kind, base, kept, pull: null, recorded: null, broken: null, mark: 'mark', warnings: { ...NO_WARNINGS, recordDamaged: false },
        stores: [], interrupted: false, dirty: false, items: [], unreadable: [], state: 'state', held: {}, ...extra,
    }
}

let serial = 0
function choiceFacts(kind: SyncCase, base: BaseLinks | null, kept: readonly CaseRoot[], extra: Partial<ChoiceFacts> = {}): ChoiceFacts {
    return { case: kind, base, kept, pull: null, recorded: null, warnings: NO_WARNINGS, newSnapId: () => id(`n${serial++}`), ...extra }
}

const answerFor = (asked: SyncAsk) => ({ fingerprint: asked.fingerprint })
const mineFor = (asked: SyncAsk): SyncAnswer => ({ ...answerFor(asked), act: 'mine' })
const useFor = (asked: SyncAsk, snapId: string): SyncAnswer => ({ ...answerFor(asked), act: 'use', snapId })

const askCase = (outcome: TableOutcome): string => outcome.act === 'ask' ? outcome.case : outcome.act

/** The root a Publish over `kept` writes, as the writer builds its links from the recorded choice. */
function published(base: CaseRoot | null, kept: readonly CaseRoot[], choice: SyncChoice): CaseRoot {
    const snapId = choice.snapId ?? id('none')
    const lineage = base === null ? [] : [base.snapId, ...base.lineage].slice(0, 256)
    return read(snapId, base?.snapId ?? null, lineage, rootSupersedes([], choice.supersedes, base?.supersedes ?? []))
}

/** Publishes the Mine of an ask and answers the tips left. */
function afterMine(kind: KeyedCase, base: CaseRoot, kept: readonly CaseRoot[], known: CaseRoot = base): string[] {
    const made = choiceFor(choiceFacts(kind, linksOf(known), kept), mineFor(askOf(askFacts(kind, linksOf(known), kept))))
    if (made === null) {
        throw new Error('no choice')
    }
    return tipIds([...kept, published(base, kept, made.choice)])
}

// ---------------------------------------------------------------- the rows

describe('S5-CASES: Table T, every row (guard)', () => {
    const b0 = on(null, 'b0')
    const base = on(b0, 'b')
    const above = on(base, 'above')
    const chose = read(id('chose'), null, [], [base.snapId])
    const older = b0
    const apart = on(null, 'apart')
    // The base root reads ok and another root names it, while the only tip shares no lineage with it.
    const namer = read(id('namer'), base.snapId, [base.snapId, b0.snapId], [])
    const beyond = read(id('beyond'), null, [], [namer.snapId])
    const links = linksOf(base)
    const warned = { restored: 'yes', table: false } as const
    const noTable = { restored: null, table: true } as const

    const rows: readonly [string, TableFacts, string][] = [
        ['T1 nothing at all', tableFacts(null, []), 'first-push'],
        ['T1 changed store', tableFacts(null, [], { changedStores: true, dirty: true }), 'held-store'],
        ['T1 restored', tableFacts(null, [], { warnings: warned }), 'publish'],
        ['T1 bad table', tableFacts(null, [], { warnings: noTable }), 'publish'],
        ['T1 restored and changed store', tableFacts(null, [], { warnings: warned, changedStores: true, dirty: true }), 'publish'],
        ['T2 damaged only', tableFacts(null, [damaged(id('d'))]), 'join'],
        ['T3 one', tableFacts(null, [apart]), 'join'],
        ['T3 several', tableFacts(null, [apart, above]), 'join'],
        ['T4 clean', tableFacts(links, [base]), 'unchanged'],
        ['T4 dirty', tableFacts(links, [base], { dirty: true }), 'push'],
        ['T4 plain push pending', tableFacts(links, [base], { plainPush: true }), 'push'],
        ['T4 dirty, restored', tableFacts(links, [base], { dirty: true, warnings: warned }), 'publish'],
        ['T4 dirty, bad table', tableFacts(links, [base], { dirty: true, warnings: noTable }), 'publish'],
        ['T4 clean with a plain push pending, restored', tableFacts(links, [base], { plainPush: true, warnings: warned }), 'publish'],
        ['T4 clean, a warning from a kept choice only', tableFacts(links, [base], { warnings: warned }), 'unchanged'],
        ['T4 changed store, clean state', tableFacts(links, [base], { dirty: true, changedStores: true }), 'held-store'],
        ['T4 changed store, restored', tableFacts(links, [base], { dirty: true, changedStores: true, warnings: warned }), 'publish'],
        ['T5 above, clean', tableFacts(links, [base, above]), 'pull'],
        ['T5 above, dirty', tableFacts(links, [base, above], { dirty: true }), 'diverged'],
        ['T5 above, broken', tableFacts(links, [base, above], { broken: above.snapId }), 'broken-sync'],
        ['T5 above, dirty and broken', tableFacts(links, [base, above], { broken: above.snapId, dirty: true }), 'diverged'],
        ['T6 chose, clean', tableFacts(links, [base, chose]), 'pull'],
        ['T6 chose, dirty', tableFacts(links, [base, chose], { dirty: true }), 'superseded'],
        ['T6 chose, broken', tableFacts(links, [base, chose], { broken: chose.snapId }), 'broken-sync'],
        ['T7a older, own absent', tableFacts(links, [older]), 'rollback'],
        ['T7b older, own damaged', tableFacts(links, [older, damaged(base.snapId)]), 'own-unreadable'],
        ['T8a unlinked, own absent, clean', tableFacts(links, [apart]), 'pull'],
        ['T8a unlinked, own absent, dirty', tableFacts(links, [apart], { dirty: true }), 'unlinked'],
        ['T8a unlinked, own absent, broken', tableFacts(links, [apart], { broken: apart.snapId }), 'broken-sync'],
        ['T8b unlinked, own damaged', tableFacts(links, [apart, damaged(base.snapId)]), 'competing'],
        ['T8c unlinked, own ok, clean', tableFacts(links, [base, namer, beyond]), 'pull'],
        ['T8c unlinked, own ok, dirty', tableFacts(links, [base, namer, beyond], { dirty: true }), 'unlinked'],
        ['T8c unlinked, own ok, broken', tableFacts(links, [base, namer, beyond], { broken: beyond.snapId }), 'broken-sync'],
        ['T9 no tip', tableFacts(links, []), 'own-unreadable'],
        ['T10c older and separate, own damaged', tableFacts(links, [older, read(id('o2'), null, [], []), damaged(base.snapId)]), 'competing'],
        ['T10c two tips', tableFacts(links, [above, apart]), 'competing'],
        ['T10c base and another', tableFacts(links, [base, apart]), 'competing'],
    ]

    test.each(rows)('%s', (_name, facts, expected) => {
        expect(askCase(tableT(facts))).toBe(expected)
    })

    test('T10a and T10b: tips that the base names are all older', () => {
        const first = on(null, 'o1')
        const second = on(null, 'o2')
        const rolled: BaseLinks = { snapId: base.snapId, lineage: [first.snapId], supersedes: [second.snapId] }
        expect(tableT(tableFacts(rolled, [first, second, damaged(base.snapId)]))).toEqual({ act: 'ask', case: 'own-unreadable' })
        expect(tableT(tableFacts(rolled, [first, second]))).toEqual({ act: 'ask', case: 'rolled-back' })
    })

    test('the pull outcomes carry the repair and the notice', () => {
        expect(tableT(tableFacts(links, [base, above]))).toEqual({ act: 'pull', snapId: above.snapId, repair: true, notice: null })
        expect(tableT(tableFacts(links, [above]))).toEqual({ act: 'pull', snapId: above.snapId, repair: false, notice: null })
        expect(tableT(tableFacts(links, [chose]))).toMatchObject({ act: 'pull', notice: 'superseded' })
        expect(tableT(tableFacts(links, [apart]))).toEqual({ act: 'pull', snapId: apart.snapId, repair: false, notice: 'unlinked' })
        expect(tableT(tableFacts(links, [base, namer, beyond]))).toEqual({ act: 'pull', snapId: beyond.snapId, repair: true, notice: 'unlinked' })
    })

    test('the impossible combination, an older single tip beside a readable own root, is internal', () => {
        const stale: BaseLinks = { ...links, lineage: [apart.snapId] }
        expect(tableT(tableFacts(stale, [base, namer, read(id('apart'), null, [], [namer.snapId])]))).toEqual({ act: 'internal' })
    })

    test('an own verify-failed root is no root for T1, T2 and T9 and hides no tip', () => {
        const failed = on(null, 'failed')
        const failedDamaged = damaged(failed.snapId)
        for (const root of [failed, failedDamaged]) {
            const { kept } = ignoredRoots([root], [failed.snapId])
            expect(tableT(tableFacts(null, kept))).toEqual({ act: 'first-push' })
            expect(tableT(tableFacts(links, kept))).toEqual({ act: 'ask', case: 'own-unreadable' })
            expect(unreadableOf(kept.filter(held => held.status === 'damaged').map(held => ({
                snapId: held.snapId, state: 'damaged' as const, sightings: 1, firstSeen: 1,
            })), 10)).toEqual([])
        }
        const peer = on(null, 'peer')
        const hiding = read(failed.snapId, peer.snapId, [peer.snapId], [])
        const { kept } = ignoredRoots([peer, hiding], [hiding.snapId])
        expect(askOf(askFacts('join', null, kept)).tips.map(tip => tip.snapId)).toEqual([peer.snapId])
        expect(tableT(tableFacts(null, kept))).toEqual({ act: 'ask', case: 'join' })
    })
})

describe('S5-TIPS: tips over real root links (guard)', () => {
    const base = on(null, 'b')

    test('(a) R1 and R3 with R2 absent or late: one tip', () => {
        const r2 = on(base, 'r2')
        const r3 = on(r2, 'r3')
        expect(tipIds([base, r3])).toEqual([r3.snapId])
        expect(tipIds([base, r3, r2])).toEqual([r3.snapId])
    })

    test('(b) the superseder is pruned: the loser stays no tip', () => {
        const loser = on(base, 'loser')
        const winner = on(base, 'super', [loser.snapId])
        const child = on(winner, 'child')
        expect(tipIds([base, loser, child])).toEqual([child.snapId])
    })

    test('(d) the ancestors of the losing branch are not resurrected', () => {
        const a1 = on(base, 'a1')
        const a2 = on(a1, 'a2')
        const mine = on(base, 'mine')
        const made = choiceFor(choiceFacts('competing', linksOf(mine), [base, mine, a2]), mineFor(askOf(askFacts('competing', linksOf(mine), [mine, a2]))))
        const next = published(mine, [mine, a2], made!.choice)
        expect(tipIds([base, mine, next, a2])).toEqual([next.snapId])
        expect(tipIds([base, mine, next, a1])).toEqual([next.snapId])
    })

    test('(e) b1 absent at the choice, b2 pruned, b1 arrives: one tip and b1 is named', () => {
        const b1 = on(base, 'm1')
        const b2 = on(b1, 'm2')
        const mine = on(base, 'mine')
        const asked = askOf(askFacts('competing', linksOf(mine), [base, mine, b2]))
        const made = choiceFor(choiceFacts('competing', linksOf(mine), [base, mine, b2]), mineFor(asked))!
        expect(made.choice.supersedes).toContain(b1.snapId)
        const next = published(mine, [], made.choice)
        expect(tipIds([base, mine, next, b1])).toEqual([next.snapId])
    })

    test('(f) what a loser superseded stays superseded after the loser is deleted', () => {
        const r0 = on(null, 'r0')
        const s = read(id('s'), base.snapId, [base.snapId], [r0.snapId])
        const mine = on(base, 'mine')
        const made = choiceFor(choiceFacts('competing', linksOf(mine), [mine, s]), mineFor(askOf(askFacts('competing', linksOf(mine), [mine, s]))))!
        expect(made.choice.supersedes).toContain(r0.snapId)
        const next = published(mine, [], made.choice)
        expect(tipIds([base, mine, next, r0])).toEqual([next.snapId])
    })
})

describe('S5-CAP: the ids of a new root (guard)', () => {
    test('two losers of 300 ids: 256 entries, one per loser in turn', () => {
        const losers = ['m', 'n'].map(prefix => {
            const lineage = Array.from({ length: 299 }, (_, i) => id(`${prefix}${i}`))
            return { snapId: id(prefix), lineage, supersedes: [] }
        })
        const got = supersedingSet(losers, [])
        expect(got).toHaveLength(256)
        expect(got.slice(0, 4)).toEqual([id('m'), id('n'), id('m0'), id('n0')])
        expect(got.filter(held => held.startsWith('m'))).toHaveLength(128)
    })

    test('a loser gives its id, then its lineage, then what it superseded, without the ids of the new root', () => {
        const loser = { snapId: id('l'), lineage: [id('l1'), id('own')], supersedes: [id('s1')] }
        const other = { snapId: id('o'), lineage: [id('l1')], supersedes: [] }
        expect(supersedingSet([loser, other], [id('own')])).toEqual([id('l'), id('o'), id('l1'), id('s1')])
    })

    test('verify-failed ids come first, inherited ids last, each once, at most 256', () => {
        const x = Array.from({ length: 300 }, (_, i) => id(`x${i}`))
        const got = rootSupersedes([id('f'), x[0]], x, [id('h')])
        expect(got.slice(0, 3)).toEqual([id('f'), x[0], x[1]])
        expect(got).toHaveLength(256)
        expect(rootSupersedes([id('f')], [id('x')], [id('h'), id('x')])).toEqual([id('f'), id('x'), id('h')])
    })
})

describe('S5-VALID: whether a recorded choice still settles the folder (guard)', () => {
    const b0 = on(null, 'b0')
    const base = on(b0, 'b')
    const loser = on(base, 'loser')
    const lineage = [base.snapId, ...base.lineage]
    const choice: SyncChoice = { kind: 'mine', kept: base.snapId, snapId: id('s'), supersedes: [loser.snapId], tipsAtChoice: [], noted: [] }

    test('every tip in supersedes, kept or in the lineage: valid; a tip outside: not', () => {
        expect(choiceValid(choice, [base, loser], lineage)).toBe(true)
        expect(choiceValid(choice, [base, loser, on(base, 'outside')], lineage)).toBe(false)
    })

    test('a kept root that is damaged or gone: not valid; a null kept asks for none', () => {
        expect(choiceValid(choice, [damaged(base.snapId), loser], lineage)).toBe(false)
        expect(choiceValid(choice, [loser], lineage)).toBe(false)
        expect(choiceValid({ ...choice, kept: null }, [loser], lineage)).toBe(true)
    })

    test('an older tip the lineage names is no outside tip', () => {
        const past = on(null, 'past')
        expect(choiceValid({ ...choice, kept: null }, [past, loser], [past.snapId])).toBe(true)
        expect(choiceValid({ ...choice, kept: null }, [past, loser], lineage)).toBe(false)
    })
})

describe('S5-ROLLBACK and S5-ROLLEDBACK: older syncs (guard)', () => {
    const o = on(null, 'o')
    const base = on(o, 'b')

    test('one older tip and no own root: rollback, never a pull; the ask names that sync; Publish leaves one tip', () => {
        expect(tableT(tableFacts(linksOf(base), [o]))).toEqual({ act: 'ask', case: 'rollback' })
        const asked = askOf(askFacts('rollback', linksOf(base), [o]))
        expect(asked.tips).toEqual([{ snapId: o.snapId, device: o.body!.device.label, createdAt: o.body!.createdAt, relation: 'older', broken: null }])
        expect(asked.options).toEqual({ use: [], finish: null, mine: true })
        expect(asked.own).toBe('absent')
        expect(afterMine('rollback', base, [o])).toHaveLength(1)
    })

    test('a tip the base only superseded is older too', () => {
        const gone = on(null, 'gone')
        const chosen: BaseLinks = { snapId: base.snapId, lineage: [], supersedes: [gone.snapId] }
        expect(relationOf(gone, chosen)).toBe('older')
        expect(tableT(tableFacts(chosen, [gone]))).toEqual({ act: 'ask', case: 'rollback' })
    })

    test('two older tips: rolled-back with labels; one older and one separate: competing', () => {
        const p = on(null, 'p')
        const links: BaseLinks = { snapId: base.snapId, lineage: [o.snapId, p.snapId], supersedes: [] }
        expect(tableT(tableFacts(links, [o, p]))).toEqual({ act: 'ask', case: 'rolled-back' })
        const asked = askOf(askFacts('rolled-back', links, [o, p]))
        expect(asked.tips.map(tip => tip.relation)).toEqual(['older', 'older'])
        expect(asked.options.use).toEqual(asked.tips)
        const apart = on(null, 'apart')
        expect(tableT(tableFacts(links, [o, apart]))).toEqual({ act: 'ask', case: 'competing' })
    })
})

describe('S5-UNLINKED and S5-OWN (guard)', () => {
    const base = on(null, 'b')
    const links = linksOf(base)
    const apart = on(null, 'apart')
    const chose = read(id('chose'), null, [], [base.snapId])
    const older = on(null, 'older')
    const rolled: BaseLinks = { snapId: base.snapId, lineage: [older.snapId], supersedes: [] }
    const above = on(base, 'above')

    test('S5-UNLINKED: a clean PC takes an unconnected or a superseding sync with a notice, a dirty one is asked', () => {
        expect(tableT(tableFacts(links, [apart]))).toMatchObject({ act: 'pull', notice: 'unlinked' })
        expect(tableT(tableFacts(links, [chose]))).toMatchObject({ act: 'pull', notice: 'superseded' })
        expect(tableT(tableFacts(links, [apart], { dirty: true }))).toEqual({ act: 'ask', case: 'unlinked' })
        expect(tableT(tableFacts(links, [chose], { dirty: true }))).toEqual({ act: 'ask', case: 'superseded' })
    })

    test('S5-OWN: a damaged own root alone, with older, separate and descendant tips; no roots at all', () => {
        const own = damaged(base.snapId)
        expect(ownStateOf([own], links)).toBe('damaged')
        expect(tableT(tableFacts(links, [own]))).toEqual({ act: 'ask', case: 'own-unreadable' })
        expect(tableT(tableFacts(rolled, [own, older]))).toEqual({ act: 'ask', case: 'own-unreadable' })
        expect(tableT(tableFacts(links, [own, apart]))).toEqual({ act: 'ask', case: 'competing' })
        expect(askOf(askFacts('competing', links, [own, apart])).warnings.ownUnreadable).toBe(true)
        expect(tableT(tableFacts(links, [own, above]))).toEqual({ act: 'pull', snapId: above.snapId, repair: false, notice: null })
        expect(askOf(askFacts('competing', links, [own, above, apart])).warnings.ownUnreadable).toBe(false)
        expect(tableT(tableFacts(links, []))).toEqual({ act: 'ask', case: 'own-unreadable' })
        expect(ownStateOf([], links)).toBe('absent')
        expect(ownStateOf([base], links)).toBe('ok')
        expect(ownStateOf([base], null)).toBeNull()
    })

    test('ownUnreadable is given on competing and the unfinished-pull asks only', () => {
        const kept = [damaged(base.snapId), apart]
        const given = (['restored-pull', 'neutral', 'own-unreadable', 'mixed'] as const).map(kind => askOf(askFacts(kind, links, kept)).warnings.ownUnreadable)
        expect(given).toEqual([true, true, false, false])
    })
})

describe('S5-JOIN: a PC without a base (guard)', () => {
    const three = [on(null, 'v1'), on(null, 'v2'), on(null, 'v3')]
    const bad = damaged(id('d'))

    test.each([
        ['no tips', [] as CaseRoot[], 0],
        ['damaged only', [bad], 0],
        ['one', [three[0]], 1],
        ['three', three, 3],
    ] as const)('%s, also over a damaged record', (_name, kept, count) => {
        for (const recordDamaged of [false, true]) {
            const asked = askOf(askFacts('join', null, kept, { warnings: { ...NO_WARNINGS, recordDamaged } }))
            expect(asked.tips).toHaveLength(count)
            expect(asked.options).toEqual({ use: asked.tips, finish: null, mine: true })
            expect(asked.tips.every(tip => tip.relation === 'separate')).toBe(true)
            expect(asked.own).toBeNull()
            expect(asked.warnings.recordDamaged).toBe(recordDamaged)
        }
    })
})

describe('S5-DAMAGED: a damaged root (guard)', () => {
    const DAY = 24 * 60 * 60 * 1000

    test('(a) is no tip', () => {
        expect(tipChoices([damaged(id('d')), on(null, 'v')], null, null).map(tip => tip.snapId)).toEqual([id('v')])
    })

    test('(b) is arriving until it was first seen 7 days ago and in 2 runs', () => {
        const at = (sightings: number | null, firstSeen: number | null, now: number): boolean =>
            unreadableOf([{ snapId: id('d'), state: 'damaged', sightings, firstSeen }], now)[0].arriving
        expect(at(2, 1_000, 1_000 + 7 * DAY)).toBe(false)
        expect(at(2, 1_000, 1_000 + 7 * DAY - 1)).toBe(true)
        expect(at(1, 1_000, 1_000 + 30 * DAY)).toBe(true)
        expect(at(null, null, 30 * DAY)).toBe(true)
    })

    test('(c) a root that opened and whose body this page refuses is listed and never arriving (mutant G-T3)', () => {
        for (const seen of [{ sightings: 1, firstSeen: 1 }, { sightings: null, firstSeen: null }]) {
            expect(unreadableOf([{ snapId: id('d'), state: 'ok', ...seen }], 2)).toEqual([{ snapId: id('d'), ...seen, arriving: false }])
        }
    })
})

describe('S5-WARN, S5-MAYBE, the restore tests and the kept choice (guard)', () => {
    const base = on(null, 'b')
    const links = linksOf(base)
    const above = on(base, 'above')
    const apart = on(null, 'apart')
    const older = on(null, 'older')
    const rolled: BaseLinks = { ...links, lineage: [older.snapId] }

    test('a restore joins diverged, competing and rollback: one ask that says so', () => {
        const warnings = { ...warningsOf({ publishable: true, restored: 'yes', tableBad: false, recordDamaged: false }) }
        for (const [kind, kept, known] of [['diverged', [base, above], links], ['competing', [above, apart], links], ['rollback', [older], rolled]] as const) {
            expect(tableT(tableFacts(known, kept, { dirty: true, warnings }))).toEqual({ act: 'ask', case: kind })
            expect(askOf(askFacts(kind, known, kept, { warnings })).warnings.restored).toBe('yes')
        }
    })

    test('nothing to publish: no restore and no table warning', () => {
        expect(warningsOf({ publishable: false, restored: 'yes', tableBad: true, recordDamaged: true }))
            .toEqual({ restored: null, table: false, recordDamaged: true })
        expect(warningsOf({ publishable: true, restored: null, tableBad: true, recordDamaged: false }))
            .toEqual({ restored: null, table: true, recordDamaged: false })
    })

    test('S5-MAYBE: a missing table with changes asks; without changes the PC is unchanged', () => {
        const warnings = { restored: null, table: true } as const
        expect(tableT(tableFacts(links, [base], { dirty: true, warnings }))).toEqual({ act: 'ask', case: 'publish' })
        expect(tableT(tableFacts(links, [base], { warnings: NO_WARNINGS }))).toEqual({ act: 'unchanged' })
    })

    test('a restore is another mark than the recorded one; without a mark the signal decides over a base only', () => {
        expect(restoredSince({ mark: 'a', hasBase: true }, 'b', false)).toBe(true)
        expect(restoredSince({ mark: 'a', hasBase: false }, 'b', false)).toBe(true)
        expect(restoredSince({ mark: 'a', hasBase: true }, 'a', true)).toBe(false)
        expect(restoredSince({ mark: null, hasBase: true }, 'b', true)).toBe(true)
        expect(restoredSince({ mark: null, hasBase: false }, 'b', true)).toBe(false)
        expect(restoredSince({ mark: null, hasBase: true }, 'b', false)).toBe(false)
    })

    const loser = on(base, 'loser')
    const choice: SyncChoice = { kind: 'mine', kept: base.snapId, snapId: id('s'), supersedes: [loser.snapId], tipsAtChoice: [], noted: [] }
    const judged = (extra: Partial<Parameters<typeof judgeChoice>[0]> = {}) => judgeChoice({
        value: choice, pendingMark: 'm', mark: 'm', base: links, table: 'ok', kept: [base, loser], ...extra,
    })

    test('S5-CHOICE: a kept choice that still settles the folder is resumed; a tip outside it drops it, with the notice', () => {
        expect(judged()).toEqual({ act: 'resume', choice })
        expect(judged({ kept: [base, loser, apart] })).toEqual({ act: 'drop', interrupted: true })
        // An interrupted join has no base, and a table state of none is no warning.
        expect(judged({ value: { ...choice, kept: null }, base: null, table: 'none', kept: [loser] })).toMatchObject({ act: 'resume' })
    })

    test('S5-CHOICE-RESTORE: another mark, or none, keeps the choice and says restored', () => {
        expect(judged({ mark: 'other' })).toEqual({ act: 'keep', choice, restored: true, table: false })
        expect(judged({ pendingMark: null })).toMatchObject({ act: 'keep', restored: true })
        expect(judged({ mark: 'other', kept: [base, loser, apart] })).toMatchObject({ act: 'keep' })
    })

    test('S5-CHOICE-TABLE: a lost table keeps the choice once; with table in noted it resumes', () => {
        for (const table of ['missing', 'damaged'] as const) {
            expect(judged({ table })).toEqual({ act: 'keep', choice, restored: false, table: true })
            expect(judged({ table, value: { ...choice, noted: ['table'] } })).toMatchObject({ act: 'resume' })
        }
        expect(judged({ table: 'missing', mark: 'other' })).toMatchObject({ restored: true, table: true })
    })

    test('a value that does not parse is dropped with the notice; a pull choice without one', () => {
        expect(judged({ value: { kind: 'keep' } })).toEqual({ act: 'drop', interrupted: true })
        expect(judged({ value: { ...choice, kind: 'theirs' } })).toEqual({ act: 'drop', interrupted: false })
    })

    test('the choice reader takes what this build writes and nothing else', () => {
        expect(parseChoice(choice)).toEqual(choice)
        const theirs: SyncChoice = { kind: 'theirs', kept: base.snapId, snapId: null, supersedes: [], tipsAtChoice: [base.snapId], noted: [] }
        expect(parseChoice(theirs)).toEqual(theirs)
        for (const bad of [
            null, [], 'mine', { ...choice, kind: 'other' }, { ...choice, snapId: null }, { ...theirs, kept: null },
            { ...choice, kept: 'x' }, { ...choice, supersedes: ['x'] }, { ...choice, supersedes: Array(257).fill(base.snapId) },
            { ...choice, tipsAtChoice: null }, { ...choice, noted: ['other'] },
        ]) {
            expect(parseChoice(bad), JSON.stringify(bad)).toBeNull()
        }
    })

    // Each row changes one member of a choice that otherwise parses; the kind is one that needs that member.
    const mine: SyncChoice = { ...choice, tipsAtChoice: [base.snapId] }
    const theirs: SyncChoice = { kind: 'theirs', kept: base.snapId, snapId: null, supersedes: [], tipsAtChoice: [], noted: [] }
    const letters = Array<string>(26).fill('a')
    const without = (from: SyncChoice, member: keyof SyncChoice): unknown =>
        Object.fromEntries(Object.entries(from).filter(([held]) => held !== member))
    const malformed: readonly [string, unknown][] = ([['kept', theirs], ['snapId', mine], ['supersedes', mine], ['tipsAtChoice', mine]] as const)
        .flatMap(([member, from]): [string, unknown][] => [
            [`${member} missing`, without(from, member)],
            [`${member} null`, { ...from, [member]: null }],
            [`${member} a number`, { ...from, [member]: 26 }],
            [`${member} an object`, { ...from, [member]: {} }],
            [`${member} 26 one-letter texts`, { ...from, [member]: letters }],
        ])
        .concat((['supersedes', 'tipsAtChoice'] as const).flatMap((member): [string, unknown][] => [
            [`${member} holds null`, { ...mine, [member]: [base.snapId, null] }],
            [`${member} holds a number`, { ...mine, [member]: [26] }],
            [`${member} holds an object`, { ...mine, [member]: [{}] }],
            [`${member} holds 26 one-letter texts`, { ...mine, [member]: [letters] }],
        ]))

    test.each(malformed)('the choice reader answers null, without a throw: %s', (_name, value) => {
        expect(() => parseChoice(value)).not.toThrow()
        expect(parseChoice(value)).toBeNull()
    })
})

describe('S5-STALE (pure half): what the fingerprint and an answer are bound to (guard)', () => {
    const base = on(null, 'b')
    const links = linksOf(base)
    const above = on(base, 'above')
    const facts = askFacts('diverged', links, [base, above], { dirty: true })
    const asked = askOf(facts)
    const key = (extra: Partial<AskFacts>): string => askOf({ ...facts, ...extra }).fingerprint.key

    test('a new tip, another mark, another warning, another case or a named store changes the key', () => {
        const own = asked.fingerprint.key
        expect(key({ kept: [base, above, on(null, 'late')] })).not.toBe(own)
        expect(key({ mark: 'restored' })).not.toBe(own)
        expect(key({ warnings: { restored: 'yes', table: false, recordDamaged: false } })).not.toBe(own)
        expect(key({ case: 'competing' })).not.toBe(own)
        expect(key({ base: { ...links, snapId: id('other') } })).not.toBe(own)
        expect(key({ stores: [{ id: 'side.iris', synced: true }] })).not.toBe(own)
    })

    test('shown-only facts leave the key: interrupted, dirty, which sync broke, state, unreadable, the order of the tips', () => {
        const own = asked.fingerprint.key
        const broken: BrokenSync = { snapId: above.snapId, code: 'missing', device: 'x', createdAt: 1, count: 2 }
        expect(key({ interrupted: true })).toBe(own)
        expect(key({ dirty: false })).toBe(own)
        expect(key({ broken })).toBe(own)
        expect(key({ state: 'later' })).toBe(own)
        expect(key({ unreadable: unreadableOf([{ snapId: id('d'), state: 'damaged', sightings: 1, firstSeen: 1 }], 2) })).toBe(own)
        expect(key({ kept: [above, base] })).toBe(own)
        expect(key({ pull: { snapId: above.snapId, phase: 'landed', lineage: [], supersedes: [] } })).toBe(own)
    })

    test('the pending pull counts on the unfinished-pull asks, by id and phase', () => {
        const pull = (phase: PullFacts['phase'], snapId = above.snapId): string =>
            key({ case: 'restored-pull', pull: { snapId, phase, lineage: [], supersedes: [] } })
        expect(pull('pending')).not.toBe(pull('committing'))
        expect(pull('landed')).not.toBe(pull('committing'))
        expect(pull('landed')).not.toBe(pull('landed', id('other')))
        expect(keyOf({ case: 'mixed', base: null, tips: [], pull: null, mark: '', warnings: asked.warnings, stores: [] })).toContain('"pull":null')
    })

    test('use and finish are bound to this PC state and held values; mine is not', () => {
        const later = askOf({ ...facts, state: 'later' })
        expect(answerStands(useFor(asked, above.snapId), asked)).toBe(true)
        expect(answerStands(useFor(asked, above.snapId), later)).toBe(false)
        expect(answerStands(mineFor(asked), later)).toBe(true)
        expect(answerStands(useFor(asked, above.snapId), askOf({ ...facts, held: { 'side.iris': 'at' } }))).toBe(false)
        expect(answerStands(useFor(asked, id('absent')), asked)).toBe(false)
        expect(answerStands(useFor(askOf({ ...facts, mark: 'other' }), above.snapId), asked)).toBe(false)
    })

    test('a store decision needs a named store, and synced needs a copy and this state', () => {
        const stores: StoreChoice[] = [{ id: 'side.iris', synced: false }, { id: 'side.other', synced: true }]
        const held = askOf({ ...facts, stores })
        const answer = (decisions: Record<string, 'mine' | 'synced'>): SyncAnswer => ({ ...answerFor(held), act: 'mine', stores: decisions })
        expect(answerStands(answer({ 'side.iris': 'mine', 'side.other': 'synced' }), held)).toBe(true)
        expect(answerStands(answer({ 'side.iris': 'synced' }), held)).toBe(false)
        expect(answerStands(answer({ 'side.unnamed': 'mine' }), held)).toBe(false)
        expect(answerStands(answer({ 'side.other': 'synced' }), askOf({ ...facts, stores, state: 'later' }))).toBe(false)
        expect(answerStands(answer({ 'side.other': 'mine' }), askOf({ ...facts, stores, state: 'later' }))).toBe(true)
    })

    test('finish is taken only where it is offered, and stores only on held-store', () => {
        expect(answerStands({ ...answerFor(asked), act: 'finish' }, asked)).toBe(false)
        expect(answerStands({ ...answerFor(asked), act: 'stores', stores: {} }, asked)).toBe(false)
        const only = askOf(askFacts('held-store', links, [base], { stores: [{ id: 'side.iris', synced: true }] }))
        expect(only.options).toEqual({ use: [], finish: null, mine: false })
        expect(answerStands({ ...answerFor(only), act: 'stores', stores: { 'side.iris': 'mine' } }, only)).toBe(true)
        expect(answerStands(mineFor(only), only)).toBe(false)
    })
})

describe('overOf: which pending a begin replaces (guard; records made by the fake, which refuses a wrong one)', () => {
    const pull: PullBeginBody = {
        snapId: id('t'), target: { state: 'st-t', manifestOid: 'm-t' }, pre: { state: 'st-a', manifestOid: 'm-a', baseSeq: 1, sides: {}, omitted: [] },
    }
    async function world(): Promise<{ fake: FakeSyncNative, token: number, record(): Promise<BaseRead> }> {
        const fake = new FakeSyncNative(FOLDER)
        const { token } = await fake.sessionOpen(new Uint8Array(32), new Uint8Array(32), FOLDER)
        await fake.view(token)
        return { fake, token, record: () => readBase(fake, token) }
    }
    const choice = { kind: 'mine', kept: null, snapId: id('s'), supersedes: [], tipsAtChoice: [], noted: [] }

    test('nothing pending: no over', async () => {
        const { record } = await world()
        expect(overOf(await record(), 'push-plain')).toEqual({})
        expect(overOf(await record(), 'push-choice')).toEqual({})
        expect(overOf(await record(), 'pull')).toEqual({})
    })

    test('a push pending: a push replaces it as it is, a pull names it', async () => {
        const { fake, token, record } = await world()
        await fake.pushBegin(token, id('p'))
        expect(overOf(await record(), 'push-plain')).toEqual({})
        expect(overOf(await record(), 'pull')).toEqual({ over: { kind: 'push', snapId: id('p') } })
    })

    test('a push pending with a choice: a plain push must not be made, a pull names it', async () => {
        const { fake, token, record } = await world()
        await fake.pushBegin(token, id('s'), choice)
        expect(overOf(await record(), 'push-plain')).toBeNull()
        expect(overOf(await record(), 'push-choice')).toEqual({})
        const made = overOf(await record(), 'pull')
        expect(made).toEqual({ over: { kind: 'push', snapId: id('s') } })
        await fake.pullBegin(token, { ...pull, ...made })
        expect(fake.record?.pending?.kind).toBe('pull')
    })

    test('a pull pending in each phase is named with it, by either begin', async () => {
        const { fake, token, record } = await world()
        await fake.pullBegin(token, pull)
        expect(overOf(await record(), 'pull')).toEqual({ over: { kind: 'pull', snapId: id('t'), phase: 'pending' } })
        await fake.pullCommitting(token, { baseState: 'st', lineage: [], omittedList: null })
        expect(overOf(await record(), 'push-choice')).toEqual({ over: { kind: 'pull', snapId: id('t'), phase: 'committing' } })
        await fake.pullLanded(token)
        expect(overOf(await record(), 'push-plain')).toBeNull()
        const made = overOf(await record(), 'push-choice')
        expect(made).toEqual({ over: { kind: 'pull', snapId: id('t'), phase: 'landed' } })
        await fake.pushBegin(token, id('n'), choice, made?.over)
        expect(fake.record?.pending).toMatchObject({ kind: 'push', snapId: id('n') })
    })

    test('a damaged record is named by a choice or a pull, never by a plain push', async () => {
        const { fake, record } = await world()
        fake.recordDamaged = true
        expect(overOf(await record(), 'push-plain')).toBeNull()
        expect(overOf(await record(), 'push-choice')).toEqual({ over: 'damaged' })
        expect(overOf(await record(), 'pull')).toEqual({ over: 'damaged' })
    })
})

describe('the choice an answer records (guard)', () => {
    const b0 = on(null, 'b0')
    const base = on(b0, 'b')
    const links = linksOf(base)
    const t = on(base, 't')
    const other = on(base, 'u')
    const apart = on(null, 'apart')
    const chosen: SyncChoice = { kind: 'theirs', kept: t.snapId, snapId: id('s'), supersedes: [other.snapId], tipsAtChoice: [], noted: [] }
    const pull: PullFacts = { snapId: t.snapId, phase: 'pending', lineage: [], supersedes: [] }
    const make = (kind: SyncCase, kept: CaseRoot[], answer: (asked: SyncAsk) => SyncAnswer, extra: Partial<ChoiceFacts> = {}) =>
        choiceFor(choiceFacts(kind, links, kept, extra), answer(askOf(askFacts(kind === 'empty-publish' ? 'join' : kind, links, kept))))

    test('one tip needs no superseding root', () => {
        expect(make('diverged', [base, t], asked => useFor(asked, t.snapId))).toEqual({
            choice: { kind: 'theirs', kept: t.snapId, snapId: null, supersedes: [], tipsAtChoice: [t.snapId], noted: [] }, losers: [],
        })
    })

    test('two tips: a superseding root over the other one', () => {
        const got = make('competing', [t, other], asked => useFor(asked, t.snapId))!
        expect(got.choice.snapId).not.toBeNull()
        expect(got.losers).toEqual([other.snapId])
        expect(got.choice.supersedes).toEqual([other.snapId])
    })

    test('an own root that is damaged and unnamed by the used tip is a loser even over one tip', () => {
        const got = make('competing', [damaged(base.snapId), apart], asked => useFor(asked, apart.snapId))!
        expect(got.losers).toEqual([base.snapId])
        expect(got.choice.supersedes).toEqual([base.snapId, b0.snapId])
    })

    test('a replaced target the used tip does not name is a loser, with its recorded choice; one it names is not', () => {
        const gone: PullFacts = { ...pull, lineage: [base.snapId], phase: 'landed' }
        const got = make('restored-pull', [base, other], asked => useFor(asked, other.snapId), { pull: gone, recorded: chosen })!
        expect(got.losers).toEqual([t.snapId])
        const child = on(t, 'child')
        expect(make('restored-pull', [base, child], asked => useFor(asked, child.snapId), { pull: gone })!.choice.snapId).toBeNull()
    })

    test('Mine supersedes the other tips and the ids of the choice it replaces, never the base lineage', () => {
        const replaced: SyncChoice = { ...chosen, kind: 'mine', supersedes: [id('gone'), b0.snapId] }
        const got = make('publish', [base], mineFor, { recorded: replaced, warnings: { restored: 'yes', table: true } })!
        expect(got.choice).toMatchObject({ kind: 'mine', kept: base.snapId, supersedes: [id('gone')], noted: ['restored', 'table'] })
        expect(got.choice.snapId).not.toBeNull()
        expect(make('join', [t], mineFor)!.choice.supersedes).toEqual([t.snapId])
    })

    test('Mine keeps no base when its root is damaged or absent', () => {
        expect(make('rollback', [b0], mineFor)!.choice.kept).toBeNull()
        expect(make('own-unreadable', [damaged(base.snapId)], mineFor)!.choice.kept).toBeNull()
    })

    test('finish records the pending choice unchanged, or an empty one without a superseding root', () => {
        const finish = (asked: SyncAsk): SyncAnswer => ({ ...answerFor(asked), act: 'finish' })
        expect(make('restored-pull', [t, other], finish, { pull, recorded: chosen })!.choice).toEqual(chosen)
        expect(make('restored-pull', [t, other], finish, { pull })!.choice).toEqual({
            kind: 'theirs', kept: t.snapId, snapId: null, supersedes: [], tipsAtChoice: expect.any(Array), noted: [],
        })
    })

    test('use on mixed writes items only, so the recorded choice stands', () => {
        const use = (asked: SyncAsk): SyncAnswer => useFor(asked, t.snapId)
        expect(make('mixed', [t, other], use, { pull, recorded: chosen })).toEqual({ choice: chosen, losers: chosen.supersedes })
        expect(make('mixed', [t, other], use, { pull })).toBeNull()
    })

    test('an answer about stores, a pick that is no tip and a finish without a pull record nothing', () => {
        expect(make('held-store', [base], asked => ({ ...answerFor(asked), act: 'stores', stores: {} }))).toBeNull()
        expect(make('competing', [t, other], asked => useFor(asked, id('absent')))).toBeNull()
        expect(make('join', [t], asked => ({ ...answerFor(asked), act: 'finish' }))).toBeNull()
    })
})

describe('the ask of an unfinished pull (guard)', () => {
    const base = on(null, 'b')
    const links = linksOf(base)
    const target = on(base, 't')
    const other = on(base, 'u')
    const pull: PullFacts = { snapId: target.snapId, phase: 'committing', lineage: [base.snapId], supersedes: [] }
    const recorded: SyncChoice = { kind: 'theirs', kept: target.snapId, snapId: id('s'), supersedes: [other.snapId], tipsAtChoice: [], noted: [] }
    const ask = (kind: KeyedCase, kept: CaseRoot[], extra: Partial<AskFacts> = {}): SyncAsk => askOf(askFacts(kind, links, kept, { pull, ...extra }))

    test('a target that can still come in is finished, and the choice it recorded says what it settles', () => {
        const asked = ask('restored-pull', [base, target, other], { recorded })
        expect(asked.options).toEqual({ use: [], finish: target.snapId, mine: true })
        expect(asked.target).toEqual({ snapId: target.snapId, device: target.body!.device.label, createdAt: 1_000, settles: [other.snapId] })
        expect(ask('neutral', [base, target, other]).target?.settles).toEqual([])
    })

    test('a target that left or broke in this run is replaced by one use per other tip', () => {
        const gone = ask('restored-pull', [base, other])
        expect(gone.options.finish).toBeNull()
        expect(gone.options.use.map(tip => tip.snapId)).toEqual([other.snapId])
        expect(gone.target).toEqual({ snapId: target.snapId, device: null, createdAt: null, settles: [] })
        const broken: BrokenSync = { snapId: target.snapId, code: 'missing', device: null, createdAt: null, count: 1 }
        const after = ask('neutral', [base, target, other], { broken })
        expect(after.options.finish).toBeNull()
        expect(after.options.use.map(tip => tip.snapId)).toEqual([other.snapId])
        expect(after.tips.find(tip => tip.snapId === target.snapId)?.broken).toBe('missing')
    })

    test('use on an unfinished pull is taken for any tip but the interrupted one, also where finish is offered', () => {
        const asked = ask('restored-pull', [base, target, other])
        expect(answerStands(useFor(asked, other.snapId), asked)).toBe(true)
        expect(answerStands(useFor(asked, target.snapId), asked)).toBe(false)
        expect(answerStands({ ...answerFor(asked), act: 'finish' }, asked)).toBe(true)
    })

    test('mixed and worn: the interrupted sync is named, use is for that sync and mine is always there', () => {
        const mixed = ask('mixed', [base, other])
        expect(mixed.options).toEqual({ use: [], finish: null, mine: true })
        expect(answerStands(useFor(mixed, target.snapId), mixed)).toBe(true)
        expect(answerStands(useFor(mixed, other.snapId), mixed)).toBe(false)
        expect(ask('worn', [base, target]).options).toEqual({ use: [], finish: null, mine: true })
        expect(ask('diverged', [base, target], { pull }).target).toBeNull()
    })
})

// ---------------------------------------------------------------- S5-SHOWN

const RELATIONS = ['above', 'chose', 'older', 'unlinked'] as const
type Rel = typeof RELATIONS[number]
const OWN = ['none', 'ok', 'damaged', 'absent'] as const
type Own = typeof OWN[number]
const RECORDED = ['none', 'gone', 'tip'] as const
type Recorded = typeof RECORDED[number]

const BASE: BaseLinks = { snapId: id('b'), lineage: [id('o0'), id('o1'), id('ot'), id('a')], supersedes: [id('p')] }

const plain = (snapId: string, lineage: readonly string[], supersedes: readonly string[] = []): CaseRoot =>
    ({ snapId, status: 'ok', lineage, supersedes, body: { device: { label: snapId.slice(0, 3), platform: 'p', tag: 'abcd1234' }, createdAt: 1 } })

/** A root standing to the base as `rel` says, naming the interrupted sync when `names` is given. */
function related(name: string, rel: Rel, slot: string, base: BaseLinks | null, names: CaseRoot | null): CaseRoot {
    const snapId = rel === 'older' ? id(`o${slot}`) : id(name)
    let lineage = rel === 'above' ? [BASE.snapId, ...BASE.lineage] : rel === 'older' ? [] : [id(`u${name}`)]
    const supersedes = rel === 'chose' && base !== null ? [BASE.snapId] : []
    if (names !== null) {
        const through = [names.snapId, ...names.lineage]
        lineage = [...through, ...lineage.filter(held => !through.includes(held))]
    }
    return plain(snapId, lineage, supersedes)
}

/** Empty, each one, and each pair with repetition. */
function upToTwo<T>(items: readonly T[]): T[][] {
    const out: T[][] = [[]]
    items.forEach((first, i) => {
        out.push([first])
        items.slice(i).forEach(second => out.push([first, second]))
    })
    return out
}

interface Folder {
    readonly own: Own
    readonly base: BaseLinks | null
    readonly others: readonly CaseRoot[]
    readonly target: { readonly root: CaseRoot, readonly state: 'ok' | 'damaged' | 'absent' } | null
    readonly recorded: Recorded
    readonly asks: readonly { readonly case: SyncCase, readonly phase: PullFacts['phase'] | null, readonly broken: boolean }[]
}

const PULL_ASKS = [
    ['restored-pull', 'pending'], ['restored-pull', 'committing'], ['restored-pull', 'landed'],
    ['neutral', 'committing'], ['mixed', 'landed'], ['worn', 'landed'],
] as const

function* folders(): Generator<Folder> {
    for (const own of OWN) {
        const base = own === 'none' ? null : BASE
        const rels: readonly Rel[] = base !== null ? RELATIONS : ['unlinked']
        for (const picked of upToTwo(rels)) {
            for (const recorded of RECORDED) {
                const others = picked.map((rel, i) => related(`v${i}`, rel, String(i), base, null))
                yield { own, base, others, target: null, recorded, asks: [] }
            }
        }
        for (const state of ['ok', 'damaged', 'absent'] as const) {
            for (const targetRel of rels) {
                const target = related('t', targetRel, 't', base, null)
                const named = rels.flatMap(rel => [[rel, false], [rel, true]] as const)
                for (const picked of upToTwo(named)) {
                    for (const recorded of RECORDED) {
                        const others = picked.map(([rel, namesT], i) => related(`v${i}`, rel, String(i), base, namesT ? target : null))
                        for (const [kind, phase] of PULL_ASKS) {
                            const broken = state === 'ok' && (kind === 'restored-pull' || kind === 'neutral') ? [false, true] : [false]
                            for (const found of broken) {
                                yield { own, base, others, target: { root: target, state }, recorded, asks: [{ case: kind, phase, broken: found }] }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** The roots of a folder; null when two of them would share an id. */
function rootsOf(folder: Folder): CaseRoot[] | null {
    const roots = [...folder.others]
    const { target } = folder
    if (target !== null && target.state !== 'absent' && !roots.some(root => root.snapId === target.root.snapId)) {
        roots.push(target.state === 'ok' ? target.root : damaged(target.root.snapId))
    }
    if (folder.own === 'ok') {
        roots.push(plain(BASE.snapId, BASE.lineage, BASE.supersedes))
    }
    if (folder.own === 'damaged') {
        roots.push(damaged(BASE.snapId))
    }
    return new Set(roots.map(root => root.snapId)).size === roots.length ? roots : null
}

/** The asks Table T gives a folder without a pull, over each set of facts about this PC. */
function tableAsks(base: BaseLinks | null, roots: readonly CaseRoot[]): { case: SyncCase, broken: string | null, warned: boolean, store: boolean }[] {
    const tips = tipsOf(roots)
    const found = new Map<string, { case: SyncCase, broken: string | null, warned: boolean, store: boolean }>()
    const arms = [
        { dirty: false }, { dirty: true }, { dirty: false, broken: tips[0]?.snapId ?? null },
        { dirty: true, changedStores: true }, { dirty: true, warnings: { restored: 'yes' as const, table: false }, plainPush: true },
    ]
    for (const arm of arms) {
        const outcome = tableT(tableFacts(base, roots, arm))
        if (outcome.act === 'ask') {
            const next = { case: outcome.case, broken: arm.broken ?? null, warned: arm.warnings !== undefined, store: arm.changedStores === true }
            found.set(`${next.case}/${next.broken !== null}/${next.warned}/${next.store}`, next)
        }
    }
    return [...found.values()]
}

describe('S5-SHOWN: what an answer replaces was shown by its ask (guard; generated id lists, the real tipsOf)', () => {
    test('every folder, every ask and every answer it accepts', { timeout: 120_000 }, () => {
        const violations = new Map<string, number>()
        const seen = new Set<SyncCase>()
        let count = 0
        let answers = 0
        const check = (ok: boolean, rule: string, asked: SyncAsk, act: string): void => {
            if (!ok) {
                const key = `${rule} | ${asked.case} | ${act}`
                violations.set(key, (violations.get(key) ?? 0) + 1)
            }
        }
        for (const folder of folders()) {
            const roots = rootsOf(folder)
            if (roots === null) {
                continue
            }
            count++
            const { base, target } = folder
            const tips = tipsOf(roots).map(root => root.snapId)
            const tableSets = target === null ? tableAsks(base, roots) : folder.asks.map(held => ({ ...held, warned: false, store: false }))
            for (const set of tableSets) {
                const phase = 'phase' in set ? set.phase : null
                const pull: PullFacts | null = target === null || phase === null ? null : {
                    snapId: target.root.snapId, phase,
                    lineage: phase === 'pending' ? [] : target.root.lineage, supersedes: phase === 'pending' ? [] : target.root.supersedes,
                }
                const recorded: SyncChoice | null = folder.recorded === 'none' ? null : {
                    kind: target !== null ? 'theirs' : 'mine', kept: target?.root.snapId ?? null, snapId: id('s0'),
                    supersedes: folder.recorded === 'gone' ? [id('gone'), id('gone1')]
                        : tips.filter(held => held !== target?.root.snapId && held !== BASE.snapId).slice(0, 1),
                    tipsAtChoice: [], noted: [],
                }
                const brokenId = typeof set.broken === 'string' ? set.broken : set.broken ? pull?.snapId ?? null : null
                const broken: BrokenSync | null = brokenId === null ? null : { snapId: brokenId, code: 'missing', device: null, createdAt: null, count: 1 }
                const stores: StoreChoice[] = set.store ? [{ id: 'side.iris', synced: true }] : []
                const followed = askOf(askFacts(set.case === 'empty-publish' ? 'join' : set.case, base, roots, {
                    pull, recorded, broken, stores, warnings: { restored: set.warned ? 'yes' : null, table: false, recordDamaged: false },
                }))
                const asks = [followed]
                // A PC with nothing in it is asked twice before it publishes: after a join, and over an unfinished pull that has no base.
                if (base === null && (followed.case === 'join' || followed.case === 'restored-pull' || followed.case === 'neutral')) {
                    asks.push(emptyPublishAsk(followed, []))
                }
                for (const asked of asks) {
                    seen.add(asked.case)
                    if (asked !== followed) {
                        const shown = (one: SyncAsk) => JSON.stringify([one.fingerprint, one.tips, one.target, one.own, one.stores])
                        check(shown(asked) === shown(followed), 'the second question shows what the first did', asked, '-')
                    }
                    check(asked.tips.map(tip => tip.snapId).sort().join() === [...tips].sort().join(), 'tips is every current tip', asked, '-')
                    check(asked.options.use.every(tip => asked.tips.some(held => held.snapId === tip.snapId)), 'use is part of tips', asked, '-')
                    const candidates: SyncAnswer[] = [
                        mineFor(followed), { ...answerFor(followed), act: 'finish' }, { ...answerFor(followed), act: 'stores', stores: {} },
                        ...[...new Set([...tips, ...(pull === null ? [] : [pull.snapId])])].map(snapId => useFor(followed, snapId)),
                    ]
                    for (const answer of candidates.filter(one => answerStands(one, followed))) {
                        const made = choiceFor(choiceFacts(asked.case, base, roots, {
                            pull, recorded, warnings: followed.warnings,
                        }), answer)
                        if (made === null) {
                            continue
                        }
                        answers++
                        const { choice, losers } = made
                        // What S5-I9 allows, from the ask and the recorded choice alone.
                        const allowed = new Set([
                            ...asked.tips.map(tip => tip.snapId),
                            ...(asked.target === null ? [] : [asked.target.snapId]),
                            ...(recorded?.supersedes ?? []),
                            ...(asked.own === 'damaged' || asked.own === 'absent' || roots.some(root => root.status === 'ok'
                                && (root.lineage.includes(BASE.snapId) || root.supersedes.includes(BASE.snapId))) ? [BASE.snapId] : []),
                        ])
                        check(losers.every(loser => allowed.has(loser)), 'a loser the ask does not show', asked, answer.act)
                        const reach = new Set(losers)
                        for (const loser of losers) {
                            const links = [
                                ...roots.filter(root => root.snapId === loser && root.status === 'ok'),
                                ...(pull?.snapId === loser ? [pull] : []),
                                ...(base?.snapId === loser ? [base] : []),
                            ]
                            links.forEach(one => [...one.lineage, ...one.supersedes].forEach(held => reach.add(held)))
                        }
                        check(choice.supersedes.every(held => reach.has(held)), 'an id outside the losers', asked, answer.act)
                        if (answer.act === 'finish') {
                            check(recorded !== null
                                ? JSON.stringify(choice) === JSON.stringify(recorded)
                                : choice.snapId === null && choice.supersedes.length === 0, 'finish supersedes nothing of its own', asked, answer.act)
                        }
                        if (answer.act === 'finish' || (asked.case === 'mixed' && answer.act === 'use')) {
                            const settled = tips.filter(held => choice.supersedes.includes(held)).sort()
                            check(settled.join() === [...(asked.target?.settles ?? [])].sort().join(), 'settles', asked, answer.act)
                        }
                        check(tips.filter(held => choice.supersedes.includes(held)).every(held => asked.tips.some(tip => tip.snapId === held)),
                            'a tip vanishes that the ask does not list', asked, answer.act)
                        if (base !== null && !asked.tips.some(tip => tip.snapId === base.snapId) && choice.supersedes.includes(base.snapId)
                            && asked.own === 'ok') {
                            check(roots.some(root => root.status === 'ok' && (root.lineage.includes(base.snapId) || root.supersedes.includes(base.snapId))),
                                'a readable own root is superseded and nothing shows it', asked, answer.act)
                        }
                    }
                }
            }
        }
        expect(Object.fromEntries(violations)).toEqual({})
        expect([...seen].sort()).toEqual([
            'broken-sync', 'competing', 'diverged', 'empty-publish', 'held-store', 'join', 'mixed', 'neutral', 'own-unreadable',
            'publish', 'restored-pull', 'rollback', 'rolled-back', 'superseded', 'unlinked', 'worn',
        ])
        expect(count).toBeLessThan(40_000)
        expect(count).toBeGreaterThan(30_000)
        expect(answers).toBeGreaterThan(50_000)
    })
})
