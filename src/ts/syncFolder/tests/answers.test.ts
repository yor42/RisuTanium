// @vitest-environment node
/**
 * The choices of every question of a Sync and the answers they give, each pressed through the real engine over the shared
 * scenes, and what a "Use" really takes from this PC. Synthetic data only. Every row is a compatibility guard: the subject is new,
 * so it has no pre-fix base.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { clearLandedPageForTests } from '../../drive/sync/pullCommit'
import type { SyncAsk, SyncCase } from '../../drive/sync/syncAsk'
import type { SyncResult } from '../../drive/sync/syncRun'
import {
    askOfResult, didOf, editPreset, editShards, manifestBodyOf, rootOf, runWorld, syncedWorld, useAnswer, type RunWorld,
} from '../../drive/sync/tests/syncNativeFake'
import {
    baseAsTip, baseDiverged, baseReplaced, baseRolledBack, baseUnlinked, emptyJoinWithStore, hasKeptCharacter, KEPT_CHARACTER,
    LATER_NOTE, MORE_SCENES, SCENES, type LossScene,
} from '../../drive/sync/tests/syncScenes'
import { answerFor, changedSinceChoice, CHOICES, optionsFor, type AskOption, type StorePick, type StorePicks } from '../answers'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

const SOURCE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../drive/sync/syncAsk.ts'), 'utf8').replace(/\r/g, '')

/** The members of the `SyncCase` union, read from the source. */
function sourceCases(): string[] {
    const union = /export type SyncCase =\n((?: {4}\|.*\n)+)/.exec(SOURCE)
    return [...(union?.[1] ?? '').matchAll(/'([a-z-]+)'/g)].map(match => match[1]).sort()
}

const ALL_SCENES: Readonly<Record<string, { readonly case: SyncCase, readonly make: () => Promise<{ world: RunWorld, asked?: SyncAsk }> }>> = {
    ...SCENES, ...MORE_SCENES,
}

/** The scene and the question under test. */
async function asking(name: string): Promise<{ world: RunWorld, asked: SyncAsk }> {
    const held = await ALL_SCENES[name].make()
    const asked = held.asked ?? askOfResult(await held.world.sync())
    expect(asked.case).toBe(ALL_SCENES[name].case)
    return { world: held.world, asked }
}

function label(option: AskOption, picks: StorePicks): string {
    const what = option.kind === 'use' ? `use ${option.device}/${option.relation}` : option.kind
    const decided = Object.values(picks)
    return decided.length === 0 ? what : `${what} [${decided.join(',')}]`
}

/** What each choice is pressed with: an answer carries picks only for the choices that send them. */
function variantsOf(option: AskOption, asked: SyncAsk, carried: StorePicks): StorePicks[] {
    if (option.kind === 'upload-empty') {
        return [carried]
    }
    if (option.kind !== 'mine' && option.kind !== 'apply-stores') {
        return [{}]
    }
    const groups = optionsFor(asked).stores
    if (groups.length === 0) {
        return [{}]
    }
    return groups.flatMap(group => group.picks.map((pick): StorePicks => ({ [group.id]: pick })))
}

function outcomeOf(result: SyncResult): string {
    if (result.kind === 'done') {
        return result.did.action
    }
    return result.kind === 'ask' ? `asks ${result.ask.case}` : JSON.stringify(result)
}

/** Every choice of every scene with the action the engine ends in: a question asked again is never listed here. */
const EXPECTED: Readonly<Record<string, readonly string[]>> = {
    'join': ['use Test PC/separate > pulled', 'mine > pushed'],
    'diverged': ['use Test PC/newer > pulled', 'mine > pushed'],
    'superseded': ['use Test PC/newer > pulled', 'mine > pushed'],
    'unlinked': ['use Test PC/separate > pulled', 'mine > pushed'],
    'rollback': ['mine > pushed'],
    'own-unreadable': ['mine > pushed'],
    'rolled-back': ['use Test PC/older > pulled', 'use Test PC/older > pulled', 'mine > pushed'],
    'competing': ['use Test PC/newer > pulled', 'use Test PC/newer > pulled', 'mine > pushed'],
    'broken-sync': ['mine > pushed'],
    'publish over an empty folder': ['mine > pushed'],
    'publish with a change over the base': ['mine > pushed'],
    'publish over a plain push still pending': ['mine > pushed'],
    'join whose only sync is damaged': ['mine > pushed'],
    'competing with the base as a tip, pulled': ['use Laptop/own > pulled', 'use Office/separate > pulled', 'mine > pushed'],
    'competing with the base as a tip, made here': ['use Desktop/own > pulled', 'use Office/separate > pulled', 'mine > pushed'],
    'the base replaced': ['use Office/newer > pulled', 'mine > pushed'],
    'competing with a single tip': ['use Office/separate > pulled', 'mine > pushed'],
    'diverged beside a half-written store': [
        'use Test PC/newer > pulled', 'mine [later] > pushed', 'mine [mine] > pushed', 'mine [synced] > pushed',
    ],
    'restored-pull that can finish': ['finish > pulled', 'mine > pushed'],
    'restored-pull whose sync is gone': ['use Test PC/newer > pulled', 'mine > pushed'],
    'neutral that can finish': ['finish > pulled', 'mine > pushed'],
    'neutral whose sync is gone': ['use Test PC/newer > pulled', 'mine > pushed'],
    'mixed': ['use Test PC/newer > pulled', 'mine > pushed'],
    'mixed over a sync that is no longer current': ['use Test PC/null > pulled', 'mine > pushed'],
    'worn': ['mine > pushed'],
    'empty-publish': ['upload-empty > pushed'],
    'empty-publish beside a half-written store': ['upload-empty [mine] > pushed'],
    'held-store': ['apply-stores [mine] > pushed', 'apply-stores [synced] > unchanged'],
    'held-store whose whole copy is gone': ['apply-stores [mine] > pushed'],
}

/** The picks that the first question of a two-question scene was answered with. */
const CARRIED: Readonly<Record<string, StorePicks>> = { 'empty-publish beside a half-written store': { 'side.iris': 'mine' } }

describe('T1-ANSWERS: the table of choices', () => {
    test('has an entry for every case of the source, and a scene for every one', () => {
        const cases = sourceCases()
        expect(cases).toHaveLength(16)
        expect(Object.keys(CHOICES).sort()).toEqual(cases)
        expect([...new Set(Object.values(ALL_SCENES).map(scene => scene.case))].sort()).toEqual(cases)
        expect(Object.keys(EXPECTED).sort()).toEqual(Object.keys(ALL_SCENES).sort())
    })

    test.each(Object.keys(EXPECTED))('%s: Cancel first and default, then every choice is accepted by the engine', async name => {
        const { asked } = await asking(name)
        const offered = optionsFor(asked)
        expect(offered.choices[0]).toEqual({ kind: 'cancel' })
        expect(answerFor(asked, offered.choices[0])).toBeNull()

        const seen: string[] = []
        for (let index = 1; index < offered.choices.length; index++) {
            const count = variantsOf(offered.choices[index], asked, CARRIED[name] ?? {}).length
            for (let variant = 0; variant < count; variant++) {
                const fresh = await asking(name)
                const option = optionsFor(fresh.asked).choices[index]
                const picks = variantsOf(option, fresh.asked, CARRIED[name] ?? {})[variant]
                const answer = answerFor(fresh.asked, option, picks)
                expect(answer?.fingerprint).toBe(fresh.asked.fingerprint)
                if (answer === null) {
                    throw new Error('A choice gave no answer.')
                }
                seen.push(`${label(option, picks)} > ${outcomeOf(await fresh.world.sync(answer))}`)
            }
        }
        expect(seen.sort()).toEqual([...EXPECTED[name]].sort())
    })
})

describe('T1-ANSWERS: the answers to the stores', () => {
    const heldIds = (world: RunWorld): string[] => Object.keys(world.native.record?.heldSides ?? {})

    async function pressMine(pick: StorePick): Promise<string[]> {
        const { world, asked } = await asking('diverged beside a half-written store')
        const mine = optionsFor(asked).choices.find(option => option.kind === 'mine') as AskOption
        didOf(await world.sync(answerFor(asked, mine, { 'side.iris': pick }) ?? undefined))
        return heldIds(world)
    }

    test('"Decide later" names nothing, so the store stays undecided', async () => {
        const { asked } = await asking('diverged beside a half-written store')
        expect(answerFor(asked, { kind: 'mine' }, { 'side.iris': 'later' })).toEqual({ act: 'mine', fingerprint: asked.fingerprint })
        expect(await pressMine('later')).toEqual(['side.iris'])
        expect(await pressMine('mine')).toEqual([])
    })

    test('the second confirmation sends the picks of the first answer', async () => {
        const held = await emptyJoinWithStore()
        expect(held.first.stores).toEqual([{ id: 'side.iris', synced: true }])
        expect(optionsFor(held.asked).stores).toEqual([])
        const [, upload] = optionsFor(held.asked).choices
        const answer = answerFor(held.asked, upload, { 'side.iris': 'mine' })
        expect(answer).toEqual({ act: 'mine', confirmedEmpty: true, stores: { 'side.iris': 'mine' }, fingerprint: held.asked.fingerprint })
        didOf(await held.world.sync(answer ?? undefined))
        expect(heldIds(held.world)).toEqual([])
    })

    test('the store question sends nothing while no store is decided, and drops a copy that is gone', async () => {
        const { asked } = await asking('held-store whose whole copy is gone')
        const [, apply] = optionsFor(asked).choices
        expect(answerFor(asked, apply)).toBeNull()
        expect(answerFor(asked, apply, { 'side.iris': 'synced' })).toBeNull()
        expect(answerFor(asked, apply, { 'side.unknown': 'mine' })).toBeNull()
    })
})

describe('T1-ANSWERS: whose sync a choice names', () => {
    test('on mixed it is the interrupted sync, also when no current sync is offered', async () => {
        const { asked } = await asking('mixed over a sync that is no longer current')
        expect(asked.options.use).toEqual([])
        const [, use] = optionsFor(asked).choices
        expect(use).toEqual({
            kind: 'use', snapId: asked.target?.snapId, device: asked.target?.device, createdAt: asked.target?.createdAt, relation: null,
            broken: null, isBase: false,
        })
        expect(asked.target?.createdAt).not.toBeNull()
    })

    test.each([['pulled', 'Laptop'], ['made here', 'Desktop']] as const)('the base as a tip, %s, is %s and marked', async (origin, device) => {
        const held = await baseAsTip(origin)
        const asked = askOfResult(await held.world.sync())
        const uses = optionsFor(asked).choices.filter(option => option.kind === 'use')
        expect(uses.map(option => [option.device, option.isBase, option.snapId === held.base]).sort())
            .toEqual([[device, true, true], ['Office', false, false]])
    })
})

describe('changedSinceChoice: the line that something changed is shown only where the answer did not count', () => {
    async function brokenUse(): Promise<{ world: RunWorld, asked: SyncAsk, again: SyncAsk }> {
        const world = await syncedWorld()
        const t = await world.advanceB('one')
        world.native.objects.delete(rootOf(world.b, t).manifest.oid)
        await editPreset(world.a.backend, 'mine')
        const asked = askOfResult(await world.sync())
        const again = askOfResult(await world.sync(useAnswer(asked, t)))
        return { world, asked, again }
    }

    test('a chosen sync that could not come in: the next question names it broken, and its button stays', async () => {
        const { asked, again } = await brokenUse()
        expect(asked.broken).toBeNull()
        expect(again.broken).not.toBeNull()
        expect(changedSinceChoice(asked, again)).toBe(false)
        const [, use] = optionsFor(again).choices
        expect(use).toMatchObject({ kind: 'use', broken: 'missing' })
    })

    test('pressing the broken choice again, with the sync still not whole, returns the same question, marked broken', async () => {
        const { world, again } = await brokenUse()
        const [, use] = optionsFor(again).choices
        const third = askOfResult(await world.sync(answerFor(again, use) ?? undefined))
        expect(third.case).toBe(again.case)
        expect(third.broken).toEqual(again.broken)
        expect(third.fingerprint).toEqual(again.fingerprint)
        expect(changedSinceChoice(again, third)).toBe(false)
    })

    test('the second confirmation', async () => {
        const held = await emptyJoinWithStore()
        expect(changedSinceChoice(held.first, held.asked)).toBe(false)
    })

    test('any question after the store question', async () => {
        const stores = (await asking('held-store')).asked
        const changed = (await asking('diverged')).asked
        expect(changedSinceChoice(stores, changed)).toBe(false)
    })

    test('otherwise a new question means that the answer did not count', async () => {
        const first = (await asking('join')).asked
        const later = (await asking('diverged')).asked
        expect(changedSinceChoice(first, later)).toBe(true)
        expect(changedSinceChoice(first, first)).toBe(true)
    })
})

// ---------------------------------------------------------------- what a "Use" takes from this PC

/** The note of the first task preset of this PC, which `editPreset` writes. */
async function noteOf(world: RunWorld): Promise<string | null> {
    const { decodeFrame, keyOfTail } = await import('src/ts/storage/store2/format')
    const manifest = await manifestBodyOf(world)
    const key = keyOfTail((manifest.fixed.taskPresets ?? [])[0][0])
    const frame = decodeFrame((await world.a.backend.readUnits([key])).get(key) as Uint8Array)
    if (frame.status !== 'ok') {
        throw new Error('The preset does not parse.')
    }
    return (JSON.parse(new TextDecoder().decode(frame.payload)) as { note?: string }).note ?? null
}

interface Loss {
    readonly character: 'kept' | 'gone'
    readonly edit: 'kept' | 'gone'
}

/** Presses the "Use" of `device` and reads what is left of the character of the sync this PC last had and of the later edit. */
async function lossOf(held: LossScene, device: string, expected: SyncCase): Promise<Loss> {
    const asked = askOfResult(await held.world.sync())
    expect(asked.case).toBe(expected)
    expect(await noteOf(held.world)).toBe(LATER_NOTE)
    expect(await hasKeptCharacter(held.world)).toBe(true)
    const use = optionsFor(asked).choices.find(option => option.kind === 'use' && option.device === device) as AskOption
    expect(didOf(await held.world.sync(answerFor(asked, use) ?? undefined)).action).toBe('pulled')
    return {
        character: await hasKeptCharacter(held.world) ? 'kept' : 'gone',
        edit: await noteOf(held.world) === LATER_NOTE ? 'kept' : 'gone',
    }
}

/** The relation of the offered sync, the scene, the device whose sync is taken and the case that offers it. */
const LOSSES: readonly (readonly [string, () => Promise<LossScene>, string, SyncCase, Loss])[] = [
    ['newer, diverged', baseDiverged, 'Laptop', 'diverged', { character: 'kept', edit: 'gone' }],
    ['newer, superseded', baseReplaced, 'Office', 'superseded', { character: 'gone', edit: 'gone' }],
    ['separate, unlinked', baseUnlinked, 'Office', 'unlinked', { character: 'gone', edit: 'gone' }],
    ['older, rolled-back', baseRolledBack, 'Office', 'rolled-back', { character: 'gone', edit: 'gone' }],
    ['separate, competing, base pulled', () => baseAsTip('pulled'), 'Office', 'competing', { character: 'gone', edit: 'gone' }],
    ['separate, competing, base made here', () => baseAsTip('made here'), 'Office', 'competing', { character: 'gone', edit: 'gone' }],
    ['own, the base pulled from Laptop', () => baseAsTip('pulled'), 'Laptop', 'competing', { character: 'kept', edit: 'gone' }],
    ['own, the base made here', () => baseAsTip('made here'), 'Desktop', 'competing', { character: 'kept', edit: 'gone' }],
]

describe('T1-LOSS (engine half): what is gone on this PC after "Use"', () => {
    test.each(LOSSES)('%s', async (_name, make, device, expected, loss) => {
        expect(await lossOf(await make(), device, expected)).toEqual(loss)
    })

    test('separate, join, with no base: everything only on this PC is gone', async () => {
        const world = await runWorld()
        await editShards(world.a.backend, entries => [...entries, { ...structuredClone(entries[0]), chaId: KEPT_CHARACTER }])
        await editPreset(world.a.backend, LATER_NOTE)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('join')
        const [, use] = optionsFor(asked).choices
        expect(didOf(await world.sync(answerFor(asked, use) ?? undefined)).action).toBe('pulled')
        expect(await hasKeptCharacter(world)).toBe(false)
        expect(await noteOf(world)).not.toBe(LATER_NOTE)
    })

    test('older, rolled-back, on the sync that holds the character: it stays', async () => {
        const held = await baseRolledBack()
        expect(await lossOf(held, 'Laptop', 'rolled-back')).toEqual({ character: 'kept', edit: 'gone' })
    })
})
