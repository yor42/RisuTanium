// @vitest-environment node
import os from 'node:os'
import { describe, expect, test, vi } from 'vitest'
import {
    assembleDatabase, assertNarrowedIdentities, bucketOfKey, chatSig, CodecInputError, encodeScoped, IDENTITY, normalizeCharacter, normalizeCharacterNarrowed, previousFrom, shardOfU, SharedChaIdStubError, StubRefusedError, unitsToWrite, viewEntryOf,
    type ChatCarryEntry, type EncodedTree, type ListDerivation, type PreviousEncoding, type ReusableUnit,
} from '../../store2/codec'
import { buildColdStub } from '../../../process/tests/coldStubFixture'
import { checkBuiltUnits, createKeyMint, type BuildContext } from '../../store2/commit'
import { encodeUnit, UNIT_TYPE, type ShardEntry } from '../../store2/format'
import { MODULE_STUB_KEY, MODULE_STUB_VALUE } from '../../moduleStub'
import { createSaveEncoder, SavePlanError, type SaveEncoder, type SavePassRequest, type SavePlan } from '../../store2/saveEncoder'
import type { character, Database } from '../../database.svelte'
import { createListDerivation } from '../../store2/lists/derive'
import {
    asDatabase, buildSmall, buildT3, bytesOf, chat, encodeWith, fakeLists, message, mulberry32, profileWithChats, prosePool, seededEnv, type Obj,
} from './codecFixtures'
import { moduleBucketIdentity } from './descentTable'

const NOW = 1_700_000_000_000

// How many times each character's live data was read for a full encode, by chaId: scoped.ts takes normalizeCharacter from this module.
const normalizeCounts = vi.hoisted(() => new Map<string, number>())
// A unit identity the finished tree is made to lose (null: none), to prove the check that follows the tree's assembly.
const treeFault = vi.hoisted(() => ({ drop: null as string | null }))

vi.mock(import('../../store2/codec/split'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        normalizeCharacter: (...args: Parameters<typeof actual.normalizeCharacter>) => {
            const chaId = String((args[0] as { chaId?: unknown }).chaId ?? '')
            normalizeCounts.set(chaId, (normalizeCounts.get(chaId) ?? 0) + 1)
            return actual.normalizeCharacter(...args)
        },
        finishTree: (...args: Parameters<typeof actual.finishTree>) => {
            const tree = actual.finishTree(...args)
            if (treeFault.drop !== null) {
                (tree.index.units as Map<string, unknown>).delete(treeFault.drop)
            }
            return tree
        },
    }
})


function clone(db: Database): Obj {
    return JSON.parse(JSON.stringify(db)) as Obj
}

function chaIdOf(db: Database, index: number): string {
    return (db.characters[index] as { chaId: string }).chaId
}

function request(extra: Partial<SavePassRequest> = {}): SavePassRequest {
    return { marked: new Set(), modules: false, whole: false, ...extra }
}

function attemptOf(attempt: number): { context: BuildContext, issued: Set<string> } {
    const { mint, issued } = createKeyMint(seededEnv(900 + attempt), null)
    return { context: { mint, seq: 2, now: NOW }, issued }
}

function encoderOf(previous: PreviousEncoding, lists: ListDerivation = fakeLists): SaveEncoder {
    return createSaveEncoder({ previous, lists, env: seededEnv(77), now: () => NOW })
}

interface Pass {
    plan: SavePlan
    /** The identities whose unit the pass wrote: a new key on the acknowledged encoding, the manifest included. */
    written: string[]
    issued: Set<string>
}

/** One pass the way a committed attempt runs it: plan, build under the attempt's mint, acknowledge. */
async function commitPass(encoder: SaveEncoder, db: Database, extra: Partial<SavePassRequest> = {}, attempt = 1): Promise<Pass> {
    const before = encoder.acknowledged()
    const plan = await encoder.plan(db, request(extra))
    const { context, issued } = attemptOf(attempt)
    const built = await plan.commitRequest().build(context)
    expect(checkBuiltUnits(built, issued, plan.newUnits, false)).toBeNull()
    plan.acknowledge()
    const after = encoder.acknowledged()
    const written = [...after.units].filter(([identity, unit]) => before.units.get(identity)?.key !== unit.key).map(([identity]) => identity).sort()
    expect(written.length).toBe(plan.newUnits)
    return { plan, written, issued }
}

/** `db` with the character `chaId` replaced by the stub that names the entity the default-seeded encoding of `db` gives it. */
function withStub(db: Database, chaId: string, trashTime: number | undefined): Database {
    const next = clone(db)
    const characters = next.characters as Obj[]
    const index = characters.findIndex(slot => slot.chaId === chaId)
    const source = JSON.parse(JSON.stringify(characters[index])) as Obj
    if (trashTime !== undefined) {
        source.trashTime = trashTime
    }
    const u = encodeWith(db).index.entities.get(`${chaId}#0`) as string
    characters[index] = buildColdStub(source as unknown as character, u, ['chat-a']) as unknown as Obj
    return asDatabase(next)
}

function countingLists(): { lists: ListDerivation, encoded: string[] } {
    const encoded: string[] = []
    return {
        encoded,
        lists: {
            ...fakeLists,
            characterAssets: (owner) => {
                encoded.push(String(owner.chaId))
                return fakeLists.characterAssets(owner)
            },
        },
    }
}

describe('guard: dependency closure through the encoder, each field changes the expected units and nothing else', () => {
    const db = buildSmall(6)
    const first = encodeWith(db)
    const previous = previousFrom(first)
    const chaId = chaIdOf(db, 0)
    const u = previous.entities.get(`${chaId}#0`) as string
    const shard = `shard:${shardOfU(u)}`
    const chatId = (((db.characters[0] as unknown as { chats: { id: string }[] }).chats)[0]).id
    const moduleId = (db.modules as unknown as { id: string }[])[1].id
    const named = new Set([chaId])

    interface Case {
        label: string
        mutate: (db: Obj) => void
        extra: Partial<SavePassRequest>
        expected: string[]
        unchanged: boolean
    }

    const slot = (d: Obj): Obj => (d.characters as Obj[])[0]
    const fixed = (label: string, mutate: (d: Obj) => void, expected: string[]): Case => ({
        label, mutate, extra: {}, expected: [...expected, 'manifest'].sort(), unchanged: false,
    })
    const owned = (label: string, mutate: (d: Obj) => void, expected: string[]): Case => ({
        label, mutate, extra: { marked: named }, expected: [...expected, shard, 'manifest'].sort(), unchanged: false,
    })

    const cases: Case[] = [
        fixed('a preset', d => { ((d.botPresets as Obj[])[1]).temperature = 999 }, ['preset:1']),
        fixed('pluginV2', d => { ((d.pluginV2 as Obj[])[0]).enabled = false }, ['plugin:pluginV2:0']),
        fixed('plugins', d => { ((d.plugins as Obj[])[1]).version = 9 }, ['plugin:plugins:1']),
        fixed('characterOrder', d => { (d.characterOrder as string[]).reverse() }, ['order']),
        fixed('statics', d => { d.statics = { messages: 99 } }, ['statics']),
        fixed('a removed statics key', d => { delete (d.statics as Obj).imports }, ['statics']),
        fixed('loadouts', d => { d.loadouts = [{ name: 'one' }] }, ['loadouts']),
        fixed('a plugin storage value', d => { ((d.pluginCustomStorage as Obj)['plugin-3'] as Obj).counter = 77 }, ['psv:plugin-3', `bucket:${bucketOfKey('plugin-3')}`]),
        fixed('a new plugin storage key', d => { (d.pluginCustomStorage as Obj)['fresh-key'] = { n: 1 } }, ['psv:fresh-key', `bucket:${bucketOfKey('fresh-key')}`]),
        fixed('a removed plugin storage key', d => { delete (d.pluginCustomStorage as Obj)['plugin-3'] }, [`bucket:${bucketOfKey('plugin-3')}`]),
        fixed('a config field', d => { d.username = 'Someone Else' }, ['config']),
        {
            label: 'a module when flagged', mutate: d => { (d.modules as Obj[])[1].description = 'flagged edit' }, extra: { modules: true },
            expected: [`${IDENTITY.module}${moduleId}#0`, moduleBucketIdentity(first, moduleId), 'manifest'].sort(), unchanged: false,
        },
        {
            label: 'a module when not flagged is carried', mutate: d => { (d.modules as Obj[])[1].description = 'unflagged edit' }, extra: {},
            expected: ['manifest'], unchanged: true,
        },
        owned('a character core field', d => { slot(d).personality = 'new personality' }, [`${IDENTITY.char}${u}:core`]),
        owned('a character lore entry', d => { ((slot(d).globalLore as Obj[])[0]).content = 'new lore' }, [`${IDENTITY.char}${u}:lore`]),
        owned('a character script', d => { slot(d).customscript = [{ comment: 'x', in: 'a', out: 'b', type: 'editinput' }] }, [`${IDENTITY.char}${u}:scripts`]),
        owned('a chat message', d => { (((slot(d).chats as Obj[])[0].message as Obj[])[0]).data = 'edited message' }, [`${IDENTITY.chat}${u}:${chatId}:chunk:0`]),
        owned('a chat core field', d => { (slot(d).chats as Obj[])[0].note = 'a note' }, [`${IDENTITY.chat}${u}:${chatId}:core`]),
        owned('a moved field of a resident (trashTime)', d => { slot(d).trashTime = 4242 }, []),
        {
            label: 'a character field when it is not marked is carried', mutate: d => { slot(d).personality = 'unmarked edit' }, extra: {},
            expected: ['manifest'], unchanged: true,
        },
        {
            label: 'a character field when another character is marked is carried', mutate: d => { slot(d).personality = 'wrong mark' },
            extra: { marked: new Set([chaIdOf(db, 3)]) }, expected: ['manifest'], unchanged: true,
        },
    ]

    test.each(cases.map(one => [one.label, one] as const))('new behaviour and guard: %s', async (_label, one) => {
        const encoder = encoderOf(previous)
        // An unchanged pass first: the encoder is warm, as it is after its first save.
        await commitPass(encoder, db)
        const next = clone(db)
        one.mutate(next)
        const pass = await commitPass(encoder, asDatabase(next), one.extra, 2)
        expect(pass.written).toEqual(one.expected)
        expect(pass.plan.unchanged).toBe(one.unchanged)
    })

    test('guard: a stub trashTime writes the entry\'s shard and the manifest, and the stub is never encoded', async () => {
        const lists = countingLists()
        const encoder = encoderOf(previous, lists.lists)
        const stubChaId = chaIdOf(db, 1)
        const stubU = previous.entities.get(`${stubChaId}#0`) as string
        const pass = await commitPass(encoder, withStub(db, stubChaId, 1234))
        expect(pass.written).toEqual([`shard:${shardOfU(stubU)}`, 'manifest'].sort())
        expect(lists.encoded).not.toContain(stubChaId)
        // Named by a mark, a stub is still not encoded.
        const named = await commitPass(encoder, withStub(db, stubChaId, 1234), { marked: new Set([stubChaId]) }, 2)
        expect(named.written).toEqual(['manifest'])
        expect(lists.encoded).not.toContain(stubChaId)
    })

    test('guard: a stub restored from the trash clears the entry trashTime and the encoder carries its units', async () => {
        const encoder = encoderOf(previous)
        const stubChaId = chaIdOf(db, 1)
        const stubU = previous.entities.get(`${stubChaId}#0`) as string
        await commitPass(encoder, withStub(db, stubChaId, 1234))
        const restored = await commitPass(encoder, withStub(db, stubChaId, undefined), {}, 2)
        expect(restored.written).toEqual([`shard:${shardOfU(stubU)}`, 'manifest'].sort())
        const entry = encoder.acknowledged().objects?.shards?.flatMap(one => one.entries).find(one => one.u === stubU)
        expect(entry?.trashTime).toBeUndefined()
        expect([...encoder.acknowledged().units.keys()].filter(identity => identity.startsWith(`${IDENTITY.char}${stubU}:`)).length).toBeGreaterThan(0)
    })

    test('new behaviour: the fixed group is encoded on every pass, whatever is marked', async () => {
        const encoder = encoderOf(previous)
        const next = clone(db)
        ;((next.pluginV2 as Obj[])[0]).enabled = false
        next.statics = { messages: 5 }
        ;(next.botPresets as Obj[])[0].temperature = 1
        const pass = await commitPass(encoder, asDatabase(next), { marked: new Set([chaIdOf(db, 4)]) })
        expect(pass.written).toEqual(['manifest', 'plugin:pluginV2:0', 'preset:0', 'statics'])
    })
})

describe('new behaviour: the no-change pass', () => {
    test('nothing marked and nothing edited is unchanged with only the manifest to write', async () => {
        const db = buildSmall(4)
        const encoder = encoderOf(previousFrom(encodeWith(db)))
        const plan = await encoder.plan(db, request())
        expect(plan.unchanged).toBe(true)
        expect(plan.newUnits).toBe(1)
    })

    test('whole-resident mode over an unchanged database is unchanged too, and so is the pass after an acknowledged one', async () => {
        const db = buildSmall(4)
        const encoder = encoderOf(previousFrom(encodeWith(db)))
        const whole = await encoder.plan(db, request({ whole: true }))
        expect(whole.unchanged).toBe(true)
        expect(whole.newUnits).toBe(1)
        const pass = await commitPass(encoder, db)
        expect(pass.written).toEqual(['manifest'])
        expect((await encoder.plan(db, request())).unchanged).toBe(true)
    })

    test('a changed unit is never unchanged', async () => {
        const db = buildSmall(4)
        const encoder = encoderOf(previousFrom(encodeWith(db)))
        const next = clone(db)
        next.statics = { messages: 7 }
        const plan = await encoder.plan(asDatabase(next), request())
        expect(plan.unchanged).toBe(false)
        expect(plan.newUnits).toBe(2)
    })
})

describe('new behaviour: modules only when flagged', () => {
    const db = buildSmall(4)
    const firstTree = encodeWith(db)
    const previous = previousFrom(firstTree)
    const editedModuleId = (db.modules as unknown as { id: string }[])[2].id
    const edited = (): Database => {
        const next = clone(db)
        ;(next.modules as Obj[])[2].description = 'module edit'
        return asDatabase(next)
    }
    const moduleUnits = (written: string[]): string[] => written.filter(identity => identity.includes('module'))

    test('an unflagged pass carries the modules, so an unflagged module edit is not written', async () => {
        const pass = await commitPass(encoderOf(previous), edited())
        expect(moduleUnits(pass.written)).toEqual([])
    })

    test.each([
        ['the module flag', { modules: true }],
        ['the idle net\'s first tick', { net: { chaId: null, modules: true } }],
        ['a whole-resident pass', { whole: true }],
        ['save mine', { rewriteAll: true }],
    ] as const)('%s writes the edited module', async (_label, extra) => {
        const pass = await commitPass(encoderOf(previous), edited(), extra)
        expect(moduleUnits(pass.written)).toContain(moduleBucketIdentity(firstTree, editedModuleId))
        expect(moduleUnits(pass.written).some(identity => identity.startsWith(IDENTITY.module))).toBe(true)
    })

    test.each([
        ['the module flag', { modules: true }],
        ['the idle net\'s first tick', { net: { chaId: null, modules: true } }],
        ['a whole-resident pass', { whole: true }],
        ['save mine', { rewriteAll: true }],
    ] as const)('new behaviour: %s with carryModules carries the modules whole: an edited module is not written', async (_label, extra) => {
        const pass = await commitPass(encoderOf(previous), edited(), { ...extra, carryModules: true })
        expect(moduleUnits(pass.written)).toEqual([])
    })

    test.each([
        ['a whole-resident pass', { whole: true }],
        ['save mine', { rewriteAll: true }],
    ] as const)('new behaviour: %s with carryModules still encodes every resident character', async (_label, extra) => {
        const plan = await encoderOf(previous).plan(edited(), request({ ...extra, carryModules: true }))
        for (let index = 0; index < db.characters.length; index += 1) {
            expect(plan.encoded).toContain(chaIdOf(db, index))
        }
    })

    test('new behaviour: the encoder carries the modules only when the acknowledged encoding holds the module index and its unit', () => {
        expect(encoderOf(previous).carriesModules()).toBe(true)
        const units = new Map(previous.units)
        units.delete(IDENTITY.moduleIndex)
        expect(encoderOf({ ...previous, units }).carriesModules()).toBe(false)
        expect(encoderOf({ units: previous.units, entities: previous.entities }).carriesModules()).toBe(false)
    })
})

describe('new behaviour: whole-resident mode, the idle net and the new-character rule', () => {
    test('whole-resident mode writes what a full encode writes, over every character and the modules', async () => {
        const db = buildSmall(5)
        const first = encodeWith(db)
        const previous = previousFrom(first)
        const next = clone(db)
        ;(next.characters as Obj[])[0].personality = 'whole 0'
        ;(next.characters as Obj[])[3].personality = 'whole 3'
        ;(next.modules as Obj[])[1].description = 'whole module'
        next.statics = { messages: 3 }
        const pass = await commitPass(encoderOf(previous), asDatabase(next), { whole: true })
        const full = encodeWith(asDatabase(next), { env: seededEnv(2), previous, seq: 2 })
        expect(pass.written).toEqual(unitsToWrite(full).map(unit => unit.identity).sort())
    })

    test('whole-resident mode yields once after each module and between and after the stages of each resident character that it encodes, a stub excluded', async () => {
        const db = buildSmall(5)
        const previous = previousFrom(encodeWith(db))
        const lists = countingLists()
        let yields = 0
        const stubChaId = chaIdOf(db, 2)
        const next = withStub(db, stubChaId, undefined)
        // The module set yields once per module before any character is encoded.
        const moduleCount = next.modules.length
        // A character's emit yields between its stages, so the per-character count is taken from a marked pass over one
        // character of the same fixture.
        const one = chaIdOf(db, 0)
        let oneYields = 0
        await encoderOf(previous).plan(next, request({ marked: new Set([one]), yield: async () => { oneYields++ } }))
        expect(oneYields).toBeGreaterThan(2)
        await encoderOf(previous, lists.lists).plan(next, request({
            whole: true,
            yield: async () => {
                yields++
            },
        }))
        expect(yields).toBe(4 * oneYields + moduleCount)
        expect(lists.encoded.length).toBe(4)
        expect(lists.encoded).not.toContain(stubChaId)
    })

    test('a marked pass yields between the stages of each marked character and an unmarked pass never', async () => {
        const db = buildSmall(5)
        const previous = previousFrom(encodeWith(db))
        let yields = 0
        const yielding = async (): Promise<void> => { yields++ }
        await encoderOf(previous).plan(db, request({ marked: new Set([chaIdOf(db, 1)]), yield: yielding }))
        const perCharacter = yields
        expect(perCharacter).toBeGreaterThan(2)
        yields = 0
        await encoderOf(previous).plan(db, request({ marked: new Set([chaIdOf(db, 1), chaIdOf(db, 3)]), yield: yielding }))
        expect(yields).toBe(2 * perCharacter)
        yields = 0
        await encoderOf(previous).plan(db, request({ yield: yielding }))
        expect(yields).toBe(0)
    })

    test('the idle net encodes the one character it names and carries the others', async () => {
        const db = buildSmall(5)
        const previous = previousFrom(encodeWith(db))
        const u3 = previous.entities.get(`${chaIdOf(db, 3)}#0`) as string
        const next = clone(db)
        ;(next.characters as Obj[])[3].personality = 'caught by the net'
        ;(next.characters as Obj[])[1].personality = 'not named'
        const pass = await commitPass(encoderOf(previous), asDatabase(next), { net: { chaId: chaIdOf(db, 3), modules: false } })
        expect(pass.written).toEqual([`${IDENTITY.char}${u3}:core`, `shard:${shardOfU(u3)}`, 'manifest'].sort())
    })

    test('an unmarked new resident character is named implicitly: it is encoded, never carried', async () => {
        const db = buildSmall(4)
        const previous = previousFrom(encodeWith(db))
        const u0 = previous.entities.get(`${chaIdOf(db, 0)}#0`) as string
        const next = clone(db)
        const characters = next.characters as Obj[]
        characters.push({ ...JSON.parse(JSON.stringify(characters[0])) as Obj, chaId: 'brand-new-character', name: 'Brand new' })
        const encoder = encoderOf(previous)
        const pass = await commitPass(encoder, asDatabase(next))
        const newU = encoder.acknowledged().entities.get('brand-new-character#0') as string
        expect(newU).toBeDefined()
        expect(pass.written).toContain(`${IDENTITY.char}${newU}:core`)
        expect(pass.written).toContain('order')
        expect(pass.written.some(identity => identity.includes(u0))).toBe(false)
        expect(pass.plan.unchanged).toBe(false)
    })

    test('a removed character drops its units from the acknowledged encoding and rewrites only the order and its shard', async () => {
        const db = buildSmall(4)
        const previous = previousFrom(encodeWith(db))
        const removedU = previous.entities.get(`${chaIdOf(db, 2)}#0`) as string
        const next = clone(db)
        ;(next.characters as Obj[]).splice(2, 1)
        const encoder = encoderOf(previous)
        const pass = await commitPass(encoder, asDatabase(next))
        expect(pass.written).toEqual(['order', `shard:${shardOfU(removedU)}`, 'manifest'].sort())
        expect([...encoder.acknowledged().units.keys()].some(identity => identity.includes(removedU))).toBe(false)
        expect([...previous.units.keys()].some(identity => identity.includes(removedU))).toBe(true)
    })

    test('save mine writes every unit but the stubs\', with no unit reused and the stubs carried', async () => {
        const db = buildSmall(4)
        const first = encodeWith(db)
        const previous = previousFrom(first)
        const stubChaId = chaIdOf(db, 1)
        const stubU = previous.entities.get(`${stubChaId}#0`) as string
        const next = withStub(db, stubChaId, undefined)
        const encoder = encoderOf(previous)
        const pass = await commitPass(encoder, next, { rewriteAll: true })
        const stubOwned = (identity: string): boolean => identity.includes(stubU)
        expect(pass.written.some(stubOwned)).toBe(false)
        expect(pass.written.length).toBe(first.units.filter(unit => !stubOwned(unit.identity)).length)
        expect(pass.plan.unchanged).toBe(false)
        expect([...encoder.acknowledged().units.keys()].filter(stubOwned).length).toBeGreaterThan(0)
        for (const [identity, unit] of encoder.acknowledged().units) {
            if (!stubOwned(identity)) {
                expect(unit.key, identity).not.toBe(previous.units.get(identity)?.key)
            }
        }
    })

    test('save mine over an unchanged database is still not unchanged', async () => {
        const db = buildSmall(3)
        const plan = await encoderOf(previousFrom(encodeWith(db))).plan(db, request({ rewriteAll: true }))
        expect(plan.unchanged).toBe(false)
    })
})

describe('new behaviour: the per-attempt mint and the acknowledged encoding', () => {
    const db = buildSmall(4)
    const previous = previousFrom(encodeWith(db))
    const edited = (): Database => {
        const next = clone(db)
        next.statics = { messages: 41 }
        return asDatabase(next)
    }

    test('every build mints its own keys through the context, and the last build is the attempt that is acknowledged', async () => {
        const encoder = encoderOf(previous)
        const plan = await encoder.plan(edited(), request())
        const request1 = plan.commitRequest()
        const a = attemptOf(1)
        const b = attemptOf(2)
        const builtA = await request1.build(a.context)
        const builtB = await request1.build(b.context)
        expect(checkBuiltUnits(builtA, a.issued, plan.newUnits, false)).toBeNull()
        expect(checkBuiltUnits(builtB, b.issued, plan.newUnits, false)).toBeNull()
        expect([...a.issued].some(key => b.issued.has(key))).toBe(false)
        plan.acknowledge()
        expect(encoder.manifestKey).toBe(builtB.manifest.key)
        expect(encoder.manifestKey).not.toBe(builtA.manifest.key)
    })

    test('the plan states the units the commit writes before any key exists, and the build writes exactly that many', async () => {
        const plan = await encoderOf(previous).plan(edited(), request())
        const commit = plan.commitRequest()
        expect(commit.newUnits).toBe(plan.newUnits)
        const { context } = attemptOf(3)
        const built = await commit.build(context)
        expect(built.units.length + 1).toBe(plan.newUnits)
    })

    test('an attempt that did not commit does not advance the acknowledged encoding, and the next plan still sees every change', async () => {
        const encoder = encoderOf(previous)
        const before = encoder.acknowledged()
        const beforeKey = encoder.manifestKey
        const failed = await encoder.plan(edited(), request())
        await failed.commitRequest().build(attemptOf(4).context)
        expect(encoder.acknowledged()).toBe(before)
        expect(encoder.manifestKey).toBe(beforeKey)
        const retry = await encoder.plan(edited(), request())
        expect(retry.newUnits).toBe(failed.newUnits)
        expect(retry.unchanged).toBe(false)
    })

    test('the acknowledged encoding is the committed tree: the same edit is then unchanged', async () => {
        const encoder = encoderOf(previous)
        await commitPass(encoder, edited())
        const again = await encoder.plan(edited(), request())
        expect(again.unchanged).toBe(true)
    })

    test('acknowledge and keepAsPending refuse a plan whose build never ran', async () => {
        const plan = await encoderOf(previous).plan(edited(), request())
        expect(() => plan.acknowledge()).toThrow(SavePlanError)
        expect(() => plan.keepAsPending()).toThrow(SavePlanError)
    })

    test('a stale plan cannot be acknowledged after another plan was', async () => {
        const encoder = encoderOf(previous)
        const one = await encoder.plan(edited(), request())
        const other = await encoder.plan(edited(), request())
        await one.commitRequest().build(attemptOf(5).context)
        await other.commitRequest().build(attemptOf(6).context)
        one.acknowledge()
        expect(() => other.acknowledge()).toThrow(SavePlanError)
    })

    test('an unknown attempt is adopted only when its own manifest is the one found current', async () => {
        const encoder = encoderOf(previous)
        const beforeKey = encoder.manifestKey
        const plan = await encoder.plan(edited(), request())
        const built = await plan.commitRequest().build(attemptOf(7).context)
        plan.keepAsPending()
        expect(encoder.adoptIfCurrent(null)).toBe(false)
        expect(encoder.adoptIfCurrent(beforeKey)).toBe(false)
        expect(encoder.adoptIfCurrent('store2/m-someone-elses-manifest')).toBe(false)
        expect(encoder.manifestKey).toBe(beforeKey)
        expect(encoder.adoptIfCurrent(built.manifest.key)).toBe(true)
        expect(encoder.manifestKey).toBe(built.manifest.key)
        expect(encoder.adoptIfCurrent(built.manifest.key)).toBe(false)
        expect((await encoder.plan(edited(), request())).unchanged).toBe(true)
    })

    test('a later acknowledged attempt supersedes the pending one', async () => {
        const encoder = encoderOf(previous)
        const unknown = await encoder.plan(edited(), request())
        const pending = await unknown.commitRequest().build(attemptOf(8).context)
        unknown.keepAsPending()
        const next = clone(db)
        next.statics = { messages: 42 }
        // A plan made over the same base is stale once the pending attempt is adopted, and a committed one clears it.
        await commitPass(encoder, asDatabase(next), {}, 9)
        expect(encoder.adoptIfCurrent(pending.manifest.key)).toBe(false)
    })
})

describe('new behaviour: codec errors surface typed and the encoder is left as it was', () => {
    test('SharedChaIdStubError names the id of the shared stub', async () => {
        const base = clone(buildSmall(3))
        const chars = base.characters as Obj[]
        chars[1] = { ...chars[1], chaId: chars[0].chaId as string, name: 'Second holder', personality: 'SECOND BODY' }
        const db = asDatabase(base)
        const shared = chars[0].chaId as string
        const encoder = encoderOf(previousFrom(encodeWith(db)))
        const before = encoder.acknowledged()
        const next = clone(db)
        const second = JSON.parse(JSON.stringify((next.characters as Obj[])[1])) as Obj
        ;(next.characters as Obj[]).splice(0, 2, buildColdStub(second as unknown as character, 'k', []) as unknown as Obj)
        const attempt = encoder.plan(asDatabase(next), request({ marked: new Set([shared]) }))
        await expect(attempt).rejects.toBeInstanceOf(SharedChaIdStubError)
        await expect(attempt).rejects.toMatchObject({ chaId: shared })
        await expect(attempt).rejects.toBeInstanceOf(CodecInputError)
        expect(encoder.acknowledged()).toBe(before)
    })

    test('a stub the acknowledged encoding does not hold is refused as a stub, not invented', async () => {
        const db = buildSmall(3)
        const encoder = encoderOf(previousFrom(encodeWith(db)))
        const next = clone(db)
        const source = JSON.parse(JSON.stringify((next.characters as Obj[])[0])) as Obj
        ;(next.characters as Obj[]).push({ ...(buildColdStub(source as unknown as character, 'k', []) as unknown as Obj), chaId: 'unknown-stub' })
        await expect(encoder.plan(asDatabase(next), request())).rejects.toBeInstanceOf(StubRefusedError)
    })

    test('a slot that is not an object is a codec input error', async () => {
        const db = buildSmall(3)
        const encoder = encoderOf(previousFrom(encodeWith(db)))
        const next = clone(db)
        ;(next.characters as unknown[])[1] = null
        await expect(encoder.plan(asDatabase(next), request())).rejects.toBeInstanceOf(CodecInputError)
    })
})

describe('new behaviour: hasStubs and the manifest key', () => {
    test('hasStubs sees a stub and nothing else', () => {
        const db = buildSmall(3)
        const encoder = encoderOf(previousFrom(encodeWith(db)))
        expect(encoder.hasStubs(db)).toBe(false)
        expect(encoder.hasStubs(withStub(db, chaIdOf(db, 1), undefined))).toBe(true)
    })

    test('hasStubs-sees-a-module-stub: a module that holds the stub marker counts, a module that holds another value does not', () => {
        const db = buildSmall(3)
        const encoder = encoderOf(previousFrom(encodeWith(db)))
        const next = clone(db)
        expect(encoder.hasStubs(asDatabase(next))).toBe(false)
        ;(next.modules as Obj[])[1] = { ...(next.modules as Obj[])[1], [MODULE_STUB_KEY]: MODULE_STUB_VALUE }
        expect(encoder.hasStubs(asDatabase(next))).toBe(true)
        ;(next.modules as Obj[])[1][MODULE_STUB_KEY] = 2
        expect(encoder.hasStubs(asDatabase(next))).toBe(false)
        expect(encoder.hasStubs(withStub(asDatabase(next), chaIdOf(db, 1), undefined))).toBe(true)
    })

    test('the manifest key is the acknowledged encoding\'s, and an encoding with no manifest is refused', () => {
        const first = encodeWith(buildSmall(3))
        expect(encoderOf(previousFrom(first)).manifestKey).toBe(first.manifestKey)
        const noManifest: PreviousEncoding = { ...previousFrom(first), units: new Map([...previousFrom(first).units].filter(([identity]) => identity !== 'manifest')) }
        expect(() => encoderOf(noManifest)).toThrow(CodecInputError)
    })
})

// Timing is hardware-bound: the measurement runs only on request (RISU_MEASURE=1) and prints; it asserts nothing about speed.
describe.skipIf(process.env.RISU_MEASURE !== '1')('measurement: one pass on the T3 profile', () => {
    function median(values: number[]): number {
        const sorted = [...values].sort((a, b) => a - b)
        return sorted[Math.floor(sorted.length / 2)]
    }

    async function timed(run: () => Promise<SavePlan>, runs = 7): Promise<{ plan: number, finalize: number, units: number }> {
        await run()
        const plans: number[] = []
        const finalizes: number[] = []
        let units = 0
        for (let i = 0; i < runs; i++) {
            const start = performance.now()
            const plan = await run()
            plans.push(performance.now() - start)
            const { context } = attemptOf(100 + i)
            const mid = performance.now()
            const built = await plan.commitRequest().build(context)
            finalizes.push(performance.now() - mid)
            units = built.units.length + 1
        }
        return { plan: median(plans), finalize: median(finalizes), units }
    }

    test('plan and finalize, median of seven runs after a warm-up', async () => {
        const { db } = buildT3()
        const first: EncodedTree = encodeWith(db)
        const previous = previousFrom(first)
        const encoder = createSaveEncoder({ previous, lists: fakeLists, env: seededEnv(5), now: () => NOW })
        const chaId = chaIdOf(db, 250)
        const rows: [string, Partial<SavePassRequest>][] = [
            ['unchanged', {}],
            ['one marked character', { marked: new Set([chaId]) }],
            ['modules flagged', { modules: true }],
            ['one idle slice (one character, modules)', { net: { chaId, modules: true } }],
            ['whole-resident', { whole: true }],
        ]
        const lines: string[] = [`cpu=${os.cpus()[0]?.model ?? 'unknown'} cores=${os.cpus().length} node=${process.version} characters=${db.characters.length} modules=${db.modules.length}`]
        for (const [label, extra] of rows) {
            const result = await timed(() => encoder.plan(db, request(extra)))
            lines.push(`${label}: plan ${result.plan.toFixed(1)} ms, finalize ${result.finalize.toFixed(1)} ms, units written ${result.units}`)
        }
        process.stdout.write(`${lines.join('\n')}\n`)
        expect(lines.length).toBe(rows.length + 1)
    }, 600_000)
})

describe('guard: the encoder\'s scoped result is the codec\'s', () => {
    test('a marked pass writes what encodeScoped writes for the same scope', async () => {
        const db = buildSmall(5)
        const previous = previousFrom(encodeWith(db))
        const next = clone(db)
        ;(next.characters as Obj[])[2].personality = 'same as the codec'
        const chaId = chaIdOf(db, 2)
        const pass = await commitPass(encoderOf(previous), asDatabase(next), { marked: new Set([chaId]) })
        const direct = await encodeScoped(asDatabase(next), { env: seededEnv(2), lists: fakeLists, seq: 2, createdAt: NOW, previous }, { modules: false, characters: new Set([chaId]) })
        expect(pass.written).toEqual(unitsToWrite(direct).map(unit => unit.identity).sort())
    })
})

describe('new behaviour: a yielding pass encodes the character list as it stood when the pass began', () => {
    for (const change of ['splice-front', 'unshift-front', 'reassign-filter'] as const) {
        test(`whole pass, ${change} at the first yield: the committed tree holds exactly the pre-pass characters`, async () => {
            const db = clone(buildSmall(5))
            const first = encodeWith(asDatabase(db))
            const before = (db.characters as Obj[]).map(slot => String(slot.chaId))
            const extra = JSON.parse(JSON.stringify((db.characters as Obj[])[0])) as Obj
            extra.chaId = 'inserted-during-yield'
            let fired = false
            const encoder = encoderOf(previousFrom(first))
            const plan = await encoder.plan(asDatabase(db), request({
                whole: true,
                yield: async () => {
                    if (fired) {
                        return
                    }
                    fired = true
                    const live = db.characters as Obj[]
                    if (change === 'splice-front') {
                        live.splice(0, 1)
                    } else if (change === 'unshift-front') {
                        live.unshift(extra)
                    } else {
                        db.characters = live.filter((_slot, index) => index !== 0)
                    }
                },
            }))
            expect(fired).toBe(true)
            const { context } = attemptOf(1)
            const built = await plan.commitRequest().build(context)
            const store = new Map(first.units.map(unit => [unit.key, bytesOf(unit)] as const))
            for (const unit of built.units) {
                store.set(unit.key, unit.bytes)
            }
            store.set(built.manifest.key, encodeUnit(UNIT_TYPE.manifest, built.manifest.body))
            const decoded = assembleDatabase(built.manifest.body, { get: key => store.get(key) }) as unknown as { characters: { chaId: string }[] }
            const saved = decoded.characters.map(slot => slot.chaId)
            expect(saved).toEqual(before)
            expect(new Set(saved).size).toBe(saved.length)
        })
    }
})

describe('new behaviour: a pending attempt keeps the next plan from reporting unchanged', () => {
    function edited(db: Database): Database {
        const next = clone(db)
        next.statics = { messages: 999 }
        return asDatabase(next)
    }

    test('edit, keepAsPending, revert: the next plan is not unchanged', async () => {
        const db = buildSmall(3)
        const encoder = encoderOf(previousFrom(encodeWith(db)))
        const first = await encoder.plan(edited(db), request())
        const built = await first.commitRequest().build(attemptOf(1).context)
        first.keepAsPending()
        expect(encoder.pendingKey).toBe(built.manifest.key)
        const revert = await encoder.plan(db, request())
        expect(revert.unchanged).toBe(false)
        const result = await revert.commitRequest().build(attemptOf(2).context)
        expect(result.manifest.key).not.toBe(built.manifest.key)
    })

    test('with nothing pending an unchanged pass stays unchanged', async () => {
        const db = buildSmall(3)
        const encoder = encoderOf(previousFrom(encodeWith(db)))
        expect(encoder.pendingKey).toBeNull()
        expect((await encoder.plan(db, request())).unchanged).toBe(true)
    })

    test('pendingKey clears when the attempt is adopted', async () => {
        const db = buildSmall(3)
        const encoder = encoderOf(previousFrom(encodeWith(db)))
        const plan = await encoder.plan(edited(db), request())
        const built = await plan.commitRequest().build(attemptOf(1).context)
        plan.keepAsPending()
        expect(encoder.pendingKey).toBe(built.manifest.key)
        expect(encoder.adoptIfCurrent(built.manifest.key)).toBe(true)
        expect(encoder.pendingKey).toBeNull()
    })

    test('pendingKey clears when a later plan is acknowledged', async () => {
        const db = buildSmall(3)
        const encoder = encoderOf(previousFrom(encodeWith(db)))
        const plan = await encoder.plan(edited(db), request())
        await plan.commitRequest().build(attemptOf(1).context)
        plan.keepAsPending()
        const later = await encoder.plan(db, request())
        await later.commitRequest().build(attemptOf(2).context)
        later.acknowledge()
        expect(encoder.pendingKey).toBeNull()
    })

    test('adopt, then plan: the plan over the adopted encoding acknowledges cleanly', async () => {
        const db = buildSmall(3)
        const encoder = encoderOf(previousFrom(encodeWith(db)))
        const plan = await encoder.plan(edited(db), request())
        const built = await plan.commitRequest().build(attemptOf(1).context)
        plan.keepAsPending()
        expect(encoder.adoptIfCurrent(built.manifest.key)).toBe(true)
        const revert = await encoder.plan(db, request())
        expect(revert.unchanged).toBe(false)
        await revert.commitRequest().build(attemptOf(2).context)
        expect(() => revert.acknowledge()).not.toThrow()
    })

    test('a plan made before the adoption is stale and cannot be acknowledged', async () => {
        const db = buildSmall(3)
        const encoder = encoderOf(previousFrom(encodeWith(db)))
        const plan = await encoder.plan(edited(db), request())
        const built = await plan.commitRequest().build(attemptOf(1).context)
        plan.keepAsPending()
        const early = await encoder.plan(db, request())
        await early.commitRequest().build(attemptOf(2).context)
        expect(encoder.adoptIfCurrent(built.manifest.key)).toBe(true)
        expect(() => early.acknowledge()).toThrow(SavePlanError)
    })

    test('new behaviour: an adoption during a yield never yields an unchanged plan, and its acknowledgement throws', async () => {
        const db = buildSmall(4)
        const encoder = encoderOf(previousFrom(encodeWith(db)))
        const first = await encoder.plan(edited(db), request())
        const built = await first.commitRequest().build(attemptOf(1).context)
        first.keepAsPending()
        let adopted = false
        const straddled = await encoder.plan(db, request({
            whole: true,
            yield: async () => {
                if (!adopted) {
                    adopted = true
                    expect(encoder.adoptIfCurrent(built.manifest.key)).toBe(true)
                }
            },
        }))
        expect(adopted).toBe(true)
        expect(straddled.unchanged).toBe(false)
        await straddled.commitRequest().build(attemptOf(2).context)
        expect(() => straddled.acknowledge()).toThrow(SavePlanError)
    })
})

describe('a character whose data cannot be read is skipped by every save pass', () => {
    function cyclic(): Obj {
        const value: Obj = {}
        value.self = value
        return value
    }

    function slotOf(db: Database, index: number): Obj {
        return db.characters[index] as unknown as Obj
    }

    /** A saved character (index 1) that now holds an unreadable value, and the previous encoding that holds it. */
    function savedOffender(): { db: Database, previous: PreviousEncoding, id1: string, id2: string } {
        const db = buildSmall(4)
        const previous = previousFrom(encodeWith(db))
        slotOf(db, 1).personality = cyclic()
        return { db, previous, id1: chaIdOf(db, 1), id2: chaIdOf(db, 2) }
    }

    test('reproducer: a pass that names only the unreadable saved character changes nothing', async () => {
        const { db, previous, id1 } = savedOffender()
        const plan = await encoderOf(previous).plan(db, request({ marked: new Set([id1]) }))
        expect(plan.unchanged).toBe(true)
        expect(plan.skipped.map(({ chaId, saved }) => ({ chaId, saved }))).toEqual([{ chaId: id1, saved: true }])
        expect(plan.encoded).toEqual([])
    })

    test('reproducer: an unreadable character that was never saved is named by the new-character rule and left out', async () => {
        const db = buildSmall(4)
        const previous = previousFrom(encodeWith(db))
        const fresh = { ...JSON.parse(JSON.stringify(slotOf(db, 0))) as Obj, chaId: 'never-saved-character', name: 'Never saved', personality: cyclic() }
        ;(db.characters as unknown as Obj[]).push(fresh)
        const encoder = encoderOf(previous)
        const plan = await encoder.plan(db, request())
        expect(plan.unchanged).toBe(true)
        expect(plan.skipped.map(({ chaId, saved }) => ({ chaId, saved }))).toEqual([{ chaId: 'never-saved-character', saved: false }])
        expect(plan.encoded).toEqual([])
    })

    test.each([
        ['a marked pass', (id1: string, id2: string) => request({ marked: new Set([id1, id2]) })],
        ['a whole pass', () => request({ whole: true })],
        ['a Save mine pass', () => request({ rewriteAll: true })],
        ['an idle net tick', (id1: string, id2: string) => request({ marked: new Set([id2]), net: { chaId: id1, modules: false } })],
    ])('reproducer: %s skips the unreadable saved character instead of failing', async (_label, make) => {
        const { db, previous, id1, id2 } = savedOffender()
        slotOf(db, 2).personality = 'edited next to it'
        const plan = await encoderOf(previous).plan(db, make(id1, id2))
        expect(plan.skipped.map(({ chaId }) => chaId)).toEqual([id1])
        expect(plan.encoded).toContain(id2)
    })

    test('reproducer: Save mine carries the unreadable saved character under its previous unit keys and rewrites the rest', async () => {
        const { db, previous, id1 } = savedOffender()
        const u = previous.entities.get(`${id1}#0`) as string
        const encoder = encoderOf(previous)
        const pass = await commitPass(encoder, db, { rewriteAll: true })
        const owned = (identity: string): boolean => identity.includes(u)
        expect(pass.plan.skipped.map(({ chaId }) => chaId)).toEqual([id1])
        expect(pass.written.some(owned)).toBe(false)
        const acknowledged = encoder.acknowledged()
        expect(acknowledged.entities.get(`${id1}#0`)).toBe(u)
        for (const [identity, unit] of acknowledged.units) {
            if (owned(identity)) {
                expect(unit.key, identity).toBe(previous.units.get(identity)?.key)
            } else if (identity.startsWith(IDENTITY.char)) {
                expect(unit.key, identity).not.toBe(previous.units.get(identity)?.key)
            }
        }
    })

    test('the acknowledged encoding keeps holding a skipped saved character, pass after pass', async () => {
        const { db, previous, id1 } = savedOffender()
        const encoder = encoderOf(previous)
        await commitPass(encoder, db, { marked: new Set([id1, chaIdOf(db, 2)]) }, 1)
        slotOf(db, 2).personality = 'a later edit'
        const second = await commitPass(encoder, db, { marked: new Set([id1, chaIdOf(db, 2)]) }, 2)
        expect(second.plan.skipped.map(({ chaId }) => chaId)).toEqual([id1])
        expect(encoder.acknowledged().entities.get(`${id1}#0`)).toBe(previous.entities.get(`${id1}#0`))
    })

    describe('what a pass that does not name the character costs', () => {
        test('a saved character is not read again by a pass that names another character', async () => {
            const { db, previous, id2 } = savedOffender()
            let reads = 0
            slotOf(db, 1).personality = { toJSON() { reads++; throw new Error('toJSON fault') } }
            const encoder = encoderOf(previous)
            await encoder.plan(db, request({ net: { chaId: id2, modules: false } }))
            await encoder.plan(db, request({ net: { chaId: id2, modules: false } }))
            expect(reads).toBe(0)
        })

        test('a never-saved character is named by the new-character rule, so each pass reads it once up to its first bad value', async () => {
            const db = buildSmall(4)
            const previous = previousFrom(encodeWith(db))
            let reads = 0
            const fresh: Obj = { ...JSON.parse(JSON.stringify(slotOf(db, 0))) as Obj, chaId: 'never-saved-character', name: 'Never saved' }
            fresh.personality = { toJSON() { reads++; throw new Error('toJSON fault') } }
            ;(db.characters as unknown as Obj[]).push(fresh)
            const encoder = encoderOf(previous)
            const id2 = chaIdOf(db, 2)
            for (let pass = 1; pass <= 3; pass++) {
                await encoder.plan(db, request({ net: { chaId: id2, modules: false } }))
                expect(reads).toBe(pass)
            }
        })
    })

    test('new behaviour: a character the pass rewrote is no longer listed, and one fixed afterwards is encoded again', async () => {
        const { db, previous, id1 } = savedOffender()
        const encoder = encoderOf(previous)
        await commitPass(encoder, db, { marked: new Set([id1]) }, 1)
        slotOf(db, 1).personality = 'fixed'
        const fixed = await commitPass(encoder, db, { marked: new Set([id1]) }, 2)
        expect(fixed.plan.skipped).toEqual([])
        expect(fixed.plan.encoded).toEqual([id1])
    })
})

describe('what a plan carries from the acknowledged encoding is counted and named when it is planned', () => {
    function unitsOf(previous: PreviousEncoding, u: string): number {
        return [...previous.units.keys()].filter(identity => identity.includes(u)).length
    }

    test('R11: a Save mine pass with nothing to carry counts zero units and names no one; the request names the acknowledged manifest', async () => {
        const db = buildSmall(4)
        const previous = previousFrom(encodeWith(db))
        const encoder = encoderOf(previous)
        const plan = await encoder.plan(db, request({ rewriteAll: true }))
        expect(plan.carried.units).toBe(0)
        expect(plan.carried.owners.size).toBe(0)
        expect(plan.carried.modules).toEqual([])
        expect(plan.commitRequest().carry).toEqual({ from: encoder.manifestKey, units: 0 })
        expect(encoder.manifestKey).toBe(previous.units.get('manifest')?.key)
    })

    test('R11: a cold stub carried by a Save mine pass counts the units of that character and names it by its display name', async () => {
        const db = buildSmall(4)
        const previous = previousFrom(encodeWith(db))
        const id1 = chaIdOf(db, 1)
        const u = previous.entities.get(`${id1}#0`) as string
        const plan = await encoderOf(previous).plan(withStub(db, id1, undefined), request({ rewriteAll: true }))
        expect(plan.carried.units).toBe(unitsOf(previous, u))
        expect(plan.carried.units).toBeGreaterThan(0)
        expect([...plan.carried.owners]).toEqual([[u, 'Small 1']])
        expect(plan.commitRequest().carry).toMatchObject({ units: plan.carried.units })
    })

    test('R11: a skipped saved character is carried and counted the same way', async () => {
        const db = buildSmall(4)
        const previous = previousFrom(encodeWith(db))
        const id1 = chaIdOf(db, 1)
        const u = previous.entities.get(`${id1}#0`) as string
        const cyclic: Obj = {}
        cyclic.self = cyclic
        ;(db.characters as unknown as Obj[])[1].personality = cyclic
        const plan = await encoderOf(previous).plan(db, request({ rewriteAll: true }))
        expect(plan.carried.units).toBe(unitsOf(previous, u))
        expect([...plan.carried.owners]).toEqual([[u, 'Small 1']])
    })

    test('R11: a digested pass that edits one character counts every reused unit though it names no one', async () => {
        const db = buildSmall(4)
        const previous = previousFrom(encodeWith(db))
        const next = clone(db)
        ;(next.characters as Obj[])[0].personality = 'edited'
        const plan = await encoderOf(previous).plan(asDatabase(next), request({ marked: new Set([chaIdOf(db, 0)]), whole: true }))
        expect(plan.carried.owners.size).toBe(0)
        expect(plan.carried.units).toBeGreaterThan(0)
        expect(plan.carried.units).toBe(previous.units.size - plan.newUnits)
        expect(plan.commitRequest().carry).toMatchObject({ units: plan.carried.units })
    })

    test('R19: an entry without a name is named by its entity id', async () => {
        const db = buildSmall(4)
        const previous = previousFrom(encodeWith(db))
        const id1 = chaIdOf(db, 1)
        const u = previous.entities.get(`${id1}#0`) as string
        const live = withStub(db, id1, undefined)
        ;(live.characters as unknown as Obj[])[1].name = ''
        const plan = await encoderOf(previous).plan(live, request({ rewriteAll: true }))
        expect([...plan.carried.owners]).toEqual([[u, u]])
    })

    test('R19: the names are fixed when the plan is made, whatever the live database becomes afterwards', async () => {
        const db = buildSmall(4)
        const previous = previousFrom(encodeWith(db))
        const id1 = chaIdOf(db, 1)
        const live = withStub(db, id1, undefined)
        const plan = await encoderOf(previous).plan(live, request({ rewriteAll: true }))
        ;(live.characters as unknown as Obj[])[1].name = 'Renamed after the plan'
        expect([...plan.carried.owners.values()]).toEqual(['Small 1'])
    })
})

// ---- view-only passes (the view path of the marked pass) ----

type Twin = Awaited<ReturnType<typeof twin>>

interface TwinOptions {
    /** Applied to the first database, which the previous encoding and the warm-up pass hold. */
    seed?: (db: Obj) => void
    /** Applied to the live database both plans read. */
    mutate: (db: Obj) => void
    /** The index of the character the view names; the others stay as they are. */
    target?: number
    /** Whether the two encoders ran a marked pass over the first database, which is what records the view basis. */
    warm?: boolean
    /** Runs between the full plan and the view plan. */
    between?: () => void
    /** Characters marked next to the target in both plans without a view claim. */
    alsoMarked?: number[]
}

/**
 * The same live database planned twice from the same previous encoding: once as a plain marked pass naming the target
 * (the full path) and once with the target also named as view-only. A view plan that wrote anything else is a defect.
 */
async function twin(options: TwinOptions) {
    const first = clone(buildSmall(4))
    options.seed?.(first)
    const db0 = asDatabase(first)
    const previous = previousFrom(encodeWith(db0))
    const target = options.target ?? 1
    const chaId = chaIdOf(db0, target)
    const marked = new Set([chaId, ...(options.alsoMarked ?? []).map(index => chaIdOf(db0, index))])
    const fullEncoder = encoderOf(previous)
    const viewEncoder = encoderOf(previous)
    if (options.warm !== false) {
        await commitPass(fullEncoder, db0, { marked })
        await commitPass(viewEncoder, db0, { marked })
    }
    const next = clone(db0)
    options.mutate(next)
    const live = asDatabase(next)
    normalizeCounts.clear()
    const full = await fullEncoder.plan(live, request({ marked }))
    const fullReads = normalizeCounts.get(chaId) ?? 0
    options.between?.()
    normalizeCounts.clear()
    const view = await viewEncoder.plan(live, request({ marked: new Set([...marked].filter(id => id !== chaId)), viewOnly: new Set([chaId]) }))
    const viewReads = normalizeCounts.get(chaId) ?? 0
    const fullBuilt = await full.commitRequest().build(attemptOf(2).context)
    const viewBuilt = await view.commitRequest().build(attemptOf(2).context)
    return { chaId, live, fullEncoder, viewEncoder, full, view, fullBuilt, viewBuilt, fullReads, viewReads, previous }
}

/** Everything a commit would write and everything the next pass would be planned over, equal between the two plans. */
function expectSameSave(t: Twin): void {
    expect(t.viewBuilt.units).toEqual(t.fullBuilt.units)
    expect(t.viewBuilt.manifest).toEqual(t.fullBuilt.manifest)
    expect(t.view.newUnits).toBe(t.full.newUnits)
    expect(t.view.unchanged).toBe(t.full.unchanged)
    expect([...t.view.written]).toEqual([...t.full.written])
    expect(t.view.skipped.map(item => item.chaId)).toEqual(t.full.skipped.map(item => item.chaId))
    t.full.acknowledge()
    t.view.acknowledge()
    const full = t.fullEncoder.acknowledged()
    const view = t.viewEncoder.acknowledged()
    expect([...view.entities]).toEqual([...full.entities])
    expect([...view.units.keys()].filter(identity => !full.units.has(identity))).toEqual([])
    expect([...full.units.keys()].filter(identity => !view.units.has(identity))).toEqual([])
    // The index is a map: the order a carried unit is listed in is not part of the saved state.
    expect(new Map([...view.units].sort(([a], [b]) => a < b ? -1 : 1))).toEqual(new Map([...full.units].sort(([a], [b]) => a < b ? -1 : 1)))
    expect(view.objects?.shards).toEqual(full.objects?.shards)
}

function entryOf(encoder: SaveEncoder, chaId: string): ShardEntry {
    const entry = encoder.acknowledged().objects?.shards?.flatMap(shard => shard.entries).find(one => one.chaId === chaId)
    if (entry === undefined) {
        throw new Error(`no entry for ${chaId}`)
    }
    return entry
}

const slotAt = (db: Obj, index = 1): Obj => (db.characters as Obj[])[index]

describe('view-only passes: the entry is written from the acknowledged one and the saved bytes are the full path\'s (MC-9261)', () => {
    const rows: Array<[string, (db: Obj) => void, (db: Obj) => void]> = [
        ['chatPage only, lastInteraction held by both', (db) => { slotAt(db).lastInteraction = 1000 }, (db) => { slotAt(db).chatPage = 1 }],
        ['chatPage only, lastInteraction absent on both', () => {}, (db) => { slotAt(db).chatPage = 1 }],
        ['lastInteraction absent then a number', () => {}, (db) => { slotAt(db).lastInteraction = 5 }],
        ['lastInteraction changed', (db) => { slotAt(db).lastInteraction = 1000 }, (db) => { slotAt(db).lastInteraction = 2000 }],
        ['chatPage and lastInteraction changed', (db) => { slotAt(db).lastInteraction = 1000 }, (db) => { slotAt(db).chatPage = 1; slotAt(db).lastInteraction = 2000 }],
        ['a group', (db) => { slotAt(db).type = 'group'; slotAt(db).characters = [String(slotAt(db, 0).chaId)] }, (db) => { slotAt(db).chatPage = 1 }],
        ['an unstable chat id', (db) => { ((slotAt(db).chats as Obj[])[0]).id = '' }, (db) => { slotAt(db).chatPage = 1 }],
        [
            'chats with equal message text',
            (db) => { (slotAt(db).chats as Obj[])[1] = JSON.parse(JSON.stringify((slotAt(db).chats as Obj[])[0])) as Obj },
            (db) => { slotAt(db).chatPage = 1 },
        ],
    ]

    test.each(rows)('T7 %s: viewed, never encoded, byte-equal to the full path', async (_label, seed, mutate) => {
        const t = await twin({ seed, mutate })
        expect(t.view.viewed).toEqual([t.chaId])
        expect(t.view.encoded).not.toContain(t.chaId)
        expect(t.viewReads).toBe(0)
        expect(t.full.viewed).toEqual([])
        expect(t.fullReads).toBe(1)
        expectSameSave(t)
    })

    test('T7 (b): a character without lastInteraction gets no own lastInteraction key', async () => {
        const t = await twin({ mutate: (db) => { slotAt(db).chatPage = 1 } })
        expect(t.view.viewed).toEqual([t.chaId])
        t.view.acknowledge()
        const entry = entryOf(t.viewEncoder, t.chaId)
        expect(Object.hasOwn(entry, 'lastInteraction')).toBe(false)
        expect(entry.chatPage).toBe(1)
    })

    test('T7 (g): an unknown entry field the previous encoding holds is kept', async () => {
        const first = clone(buildSmall(4))
        const db0 = asDatabase(first)
        const previous = previousFrom(encodeWith(db0))
        const chaId = chaIdOf(db0, 1)
        const held = previous.objects?.shards?.flatMap(shard => shard.entries).find(one => one.chaId === chaId) as unknown as Obj
        held.futureEntryField = { level: 'entry' }
        const encoders = [encoderOf(previous), encoderOf(previous)]
        for (const encoder of encoders) {
            await commitPass(encoder, db0, { marked: new Set([chaId]) })
        }
        const next = clone(db0)
        slotAt(next).chatPage = 1
        const full = await encoders[0].plan(asDatabase(next), request({ marked: new Set([chaId]) }))
        const view = await encoders[1].plan(asDatabase(next), request({ viewOnly: new Set([chaId]) }))
        expect(view.viewed).toEqual([chaId])
        const fullBuilt = await full.commitRequest().build(attemptOf(2).context)
        const viewBuilt = await view.commitRequest().build(attemptOf(2).context)
        expect(viewBuilt.units).toEqual(fullBuilt.units)
        full.acknowledge()
        view.acknowledge()
        expect((entryOf(encoders[1], chaId) as unknown as Obj).futureEntryField).toEqual({ level: 'entry' })
        expect(entryOf(encoders[1], chaId)).toEqual(entryOf(encoders[0], chaId))
    })

    test('T7m: a viewed character with alternatives and an encoded one leave the manifest\'s chat-alt token as the full path has it', async () => {
        const t = await twin({
            seed: (db) => { ((slotAt(db).chats as Obj[])[0]).alt = [{ m: { role: 'user', data: 'alternative' }, p: null, a: 0 }] },
            mutate: (db) => { slotAt(db).chatPage = 1; slotAt(db, 0).personality = 'edited A' },
            alsoMarked: [0],
        })
        expect(t.view.viewed).toEqual([t.chaId])
        expect(t.view.encoded).toEqual([chaIdOf(t.live, 0)])
        expect((t.viewBuilt.manifest.body as { req: string[] }).req).toContain('chat-alt')
        expectSameSave(t)
    })

    test('T10: a plan whose view entry is the acknowledged one is unchanged, like the full path\'s', async () => {
        const t = await twin({ mutate: () => {} })
        expect(t.view.viewed).toEqual([t.chaId])
        expect(t.view.unchanged).toBe(true)
        expect(t.full.unchanged).toBe(true)
    })

    test('T11: the basis a view pass records lets the next view pass be a view pass', async () => {
        const first = clone(buildSmall(4))
        const db0 = asDatabase(first)
        const encoder = encoderOf(previousFrom(encodeWith(db0)))
        const chaId = chaIdOf(db0, 1)
        const named = new Set([chaId])
        await commitPass(encoder, db0, { marked: named })
        const one = clone(db0)
        slotAt(one).chatPage = 1
        const firstView = await commitPass(encoder, asDatabase(one), { viewOnly: named }, 2)
        expect(firstView.plan.viewed).toEqual([chaId])
        const two = clone(db0)
        slotAt(two).chatPage = 0
        const secondView = await commitPass(encoder, asDatabase(two), { viewOnly: named }, 3)
        expect(secondView.plan.viewed).toEqual([chaId])
        expect(entryOf(encoder, chaId).chatPage).toBe(0)
    })

    describe('T8: anything but the two view fields is a full read, as the full path would do it', () => {
        const misses: Array<[string, (db: Obj) => void, ((db: Obj) => void)?]> = [
            ['chatPage -1', (db) => { slotAt(db).chatPage = -1 }],
            ['chatPage 1.5', (db) => { slotAt(db).chatPage = 1.5 }],
            ['chatPage as a string', (db) => { slotAt(db).chatPage = '1' }],
            ['chatPage removed', (db) => { delete slotAt(db).chatPage }],
            ['firstMsgIndex -2', (db) => { slotAt(db).firstMsgIndex = -2 }],
            ['firstMsgIndex 1.5', (db) => { slotAt(db).firstMsgIndex = 1.5 }],
            ['firstMsgIndex changed', (db) => { slotAt(db).firstMsgIndex = 2 }],
            ['lastInteraction NaN', (db) => { slotAt(db).lastInteraction = Number.NaN }],
            ['lastInteraction Infinity', (db) => { slotAt(db).lastInteraction = Number.POSITIVE_INFINITY }],
            ['lastInteraction null', (db) => { slotAt(db).lastInteraction = null }],
            ['lastInteraction a string', (db) => { slotAt(db).lastInteraction = '5' }],
            ['lastInteraction removed', (db) => { delete slotAt(db).lastInteraction }, (db) => { slotAt(db).lastInteraction = 1000 }],
            ['trashTime changed', (db) => { slotAt(db).trashTime = 99 }],
            ['trashTime null', (db) => { slotAt(db).trashTime = null }],
            ['name changed', (db) => { slotAt(db).name = 'Renamed' }],
            ['notes changed', (db) => { slotAt(db).creatorNotes = 'other notes' }],
            ['image changed', (db) => { slotAt(db).image = 'other.png' }],
            ['tags changed', (db) => { slotAt(db).tags = ['other'] }],
            ['creator changed', (db) => { slotAt(db).creator = 'someone else' }],
            ['type flipped to group', (db) => { slotAt(db).type = 'group'; slotAt(db).characters = [] }],
            ['an own toJSON', (db) => { Object.defineProperty(slotAt(db), 'toJSON', { value: () => ({}), enumerable: false, configurable: true }) }],
        ]

        test.each(misses)('%s', async (_label, mutate, seed) => {
            const t = await twin({ seed, mutate })
            expect(t.view.viewed).toEqual([])
            expect(t.viewReads).toBe(1)
            expectSameSave(t)
        })

        test('a split core at the emit has no basis', async () => {
            const t = await twin({
                seed: (db) => { slotAt(db).chatPage = '0' },
                mutate: (db) => { slotAt(db).chatPage = 1 },
            })
            expect(t.view.viewed).toEqual([])
            expect(t.viewReads).toBe(1)
            expectSameSave(t)
        })

        test('a core that holds lastInteraction as a string at the emit has no basis', async () => {
            const t = await twin({
                seed: (db) => { slotAt(db).lastInteraction = '5' },
                mutate: (db) => { slotAt(db).chatPage = 1 },
            })
            expect(t.view.viewed).toEqual([])
            expectSameSave(t)
        })

        test('an absent chatPage at the emit has no basis', async () => {
            const t = await twin({
                seed: (db) => { delete slotAt(db).chatPage },
                mutate: (db) => { slotAt(db).chatPage = 1 },
            })
            expect(t.view.viewed).toEqual([])
            expectSameSave(t)
        })

        test('an ambiguous chaId is encoded in full', async () => {
            const t = await twin({
                seed: (db) => { slotAt(db, 2).chaId = slotAt(db, 1).chaId },
                mutate: (db) => { slotAt(db).chatPage = 1 },
            })
            expect(t.view.viewed).toEqual([])
            expectSameSave(t)
        })

        test('F4: a chatPage whose read throws is a miss; the pass skips the character as the full path does', async () => {
            const stacks: string[] = []
            const t = await twin({
                mutate: (db) => {
                    Object.defineProperty(slotAt(db), 'chatPage', {
                        get: () => { stacks.push(new Error('read').stack ?? ''); throw new Error('unreadable chatPage') },
                        enumerable: true,
                        configurable: true,
                    })
                },
                between: () => { stacks.length = 0 },
            })
            expect(stacks.length).toBeGreaterThan(0)
            expect(stacks[0]).toContain('viewEntryOf')
            expect(t.view.viewed).toEqual([])
            expect(t.view.skipped.map(item => [item.chaId, item.saved])).toEqual([[t.chaId, true]])
            expect(t.full.skipped.map(item => [item.chaId, item.saved])).toEqual([[t.chaId, true]])
            expectSameSave(t)
        })

        test('F4: a lastInteraction whose read throws is a miss as well', async () => {
            const stacks: string[] = []
            const t = await twin({
                mutate: (db) => {
                    Object.defineProperty(slotAt(db), 'lastInteraction', {
                        get: () => { stacks.push(new Error('read').stack ?? ''); throw new Error('unreadable lastInteraction') },
                        enumerable: true,
                        configurable: true,
                    })
                },
                between: () => { stacks.length = 0 },
            })
            expect(stacks[0]).toContain('viewEntryOf')
            expect(t.view.viewed).toEqual([])
            expect(t.view.skipped.map(item => item.chaId)).toEqual([t.chaId])
            expectSameSave(t)
        })
    })

    describe('T9: no basis means a full read', () => {
        const live = (index = 1) => (db: Obj) => { slotAt(db, index).chatPage = 1 }

        test('a first pass over a previous encoding the page did not write', async () => {
            const t = await twin({ mutate: live(), warm: false })
            expect(t.view.viewed).toEqual([])
            expect(t.viewReads).toBe(1)
            expectSameSave(t)
        })

        test('after a fast-forward', async () => {
            const first = clone(buildSmall(4))
            const db0 = asDatabase(first)
            const encoder = encoderOf(previousFrom(encodeWith(db0)))
            const chaId = chaIdOf(db0, 1)
            const named = new Set([chaId])
            await commitPass(encoder, db0, { marked: named })
            encoder.fastForward(previousFrom(encodeWith(db0)))
            const next = clone(db0)
            slotAt(next).chatPage = 1
            const plan = await encoder.plan(asDatabase(next), request({ viewOnly: named }))
            expect(plan.viewed).toEqual([])
            expect(plan.encoded).toEqual([chaId])
        })

        test('after an attempt kept as pending and adopted', async () => {
            const first = clone(buildSmall(4))
            const db0 = asDatabase(first)
            const encoder = encoderOf(previousFrom(encodeWith(db0)))
            const chaId = chaIdOf(db0, 1)
            const named = new Set([chaId])
            await commitPass(encoder, db0, { marked: named })
            const edited = clone(db0)
            slotAt(edited, 2).personality = 'edited'
            const pendingPlan = await encoder.plan(asDatabase(edited), request({ marked: new Set([chaIdOf(db0, 2)]) }))
            await pendingPlan.commitRequest().build(attemptOf(2).context)
            pendingPlan.keepAsPending()
            expect(encoder.adoptIfCurrent(encoder.pendingKey)).toBe(true)
            const next = clone(asDatabase(edited))
            slotAt(next).chatPage = 1
            const plan = await encoder.plan(asDatabase(next), request({ viewOnly: named }))
            expect(plan.viewed).toEqual([])
            expect(plan.encoded).toEqual([chaId])
        })

        test('after a stub carry and its restore', async () => {
            const first = clone(buildSmall(4))
            const db0 = asDatabase(first)
            const encoder = encoderOf(previousFrom(encodeWith(db0)))
            const chaId = chaIdOf(db0, 1)
            const named = new Set([chaId])
            await commitPass(encoder, db0, { marked: named })
            await commitPass(encoder, withStub(db0, chaId, undefined), { marked: named }, 2)
            const next = clone(db0)
            slotAt(next).chatPage = 1
            const plan = await encoder.plan(asDatabase(next), request({ viewOnly: named }))
            expect(plan.viewed).toEqual([])
            expect(plan.encoded).toEqual([chaId])
        })

        test('after a skipped-saved carry', async () => {
            const first = clone(buildSmall(4))
            const db0 = asDatabase(first)
            const encoder = encoderOf(previousFrom(encodeWith(db0)))
            const chaId = chaIdOf(db0, 1)
            const named = new Set([chaId])
            await commitPass(encoder, db0, { marked: named })
            const broken = clone(db0)
            const cyclic: Obj = {}
            cyclic.self = cyclic
            slotAt(broken).personality = cyclic
            const skipped = await commitPass(encoder, asDatabase(broken), { marked: named }, 2)
            expect(skipped.plan.skipped.map(item => item.chaId)).toEqual([chaId])
            const next = clone(db0)
            slotAt(next).chatPage = 1
            const plan = await encoder.plan(asDatabase(next), request({ viewOnly: named }))
            expect(plan.viewed).toEqual([])
            expect(plan.encoded).toEqual([chaId])
        })

        test('a plan that was never acknowledged records nothing', async () => {
            const first = clone(buildSmall(4))
            const db0 = asDatabase(first)
            const encoder = encoderOf(previousFrom(encodeWith(db0)))
            const chaId = chaIdOf(db0, 1)
            const named = new Set([chaId])
            const abandoned = await encoder.plan(db0, request({ marked: named }))
            await abandoned.commitRequest().build(attemptOf(1).context)
            const next = clone(db0)
            slotAt(next).chatPage = 1
            const plan = await encoder.plan(asDatabase(next), request({ viewOnly: named }))
            expect(plan.viewed).toEqual([])
        })

        test('a character this pass carried keeps its basis, one it encoded without view evidence gets a fresh one', async () => {
            const first = clone(buildSmall(4))
            const db0 = asDatabase(first)
            const encoder = encoderOf(previousFrom(encodeWith(db0)))
            const chaId = chaIdOf(db0, 1)
            const named = new Set([chaId])
            await commitPass(encoder, db0, { marked: named })
            const edited = clone(db0)
            slotAt(edited, 2).personality = 'edited'
            await commitPass(encoder, asDatabase(edited), { marked: new Set([chaIdOf(db0, 2)]) }, 2)
            const next = clone(asDatabase(edited))
            slotAt(next).chatPage = 1
            const plan = await encoder.plan(asDatabase(next), request({ viewOnly: named }))
            expect(plan.viewed).toEqual([chaId])
        })
    })

    test('T19: a pass made with viewBasisReset drops every earlier basis and records its own', async () => {
        const first = clone(buildSmall(4))
        const db0 = asDatabase(first)
        const encoder = encoderOf(previousFrom(encodeWith(db0)))
        const b = chaIdOf(db0, 1)
        const a = chaIdOf(db0, 0)
        await commitPass(encoder, db0, { marked: new Set([a, b]) })
        // The reset pass carries B: B's earlier basis is gone.
        const edited = clone(db0)
        slotAt(edited, 0).personality = 'edited A'
        await commitPass(encoder, asDatabase(edited), { marked: new Set([a]), viewBasisReset: true }, 2)
        const next = clone(asDatabase(edited))
        slotAt(next).chatPage = 1
        normalizeCounts.clear()
        const afterReset = await encoder.plan(asDatabase(next), request({ viewOnly: new Set([b]) }))
        expect(afterReset.viewed).toEqual([])
        expect(normalizeCounts.get(b)).toBe(1)
        // A character the reset pass itself encoded has a fresh basis.
        const again = clone(asDatabase(edited))
        slotAt(again, 0).personality = 'edited A again'
        await commitPass(encoder, asDatabase(again), { marked: new Set([a, b]), viewBasisReset: true }, 3)
        const last = clone(asDatabase(again))
        slotAt(last).chatPage = 1
        const plan = await encoder.plan(asDatabase(last), request({ viewOnly: new Set([b]) }))
        expect(plan.viewed).toEqual([b])
    })

    test('a whole or rewrite-all pass ignores viewOnly', async () => {
        const first = clone(buildSmall(4))
        const db0 = asDatabase(first)
        const encoder = encoderOf(previousFrom(encodeWith(db0)))
        const chaId = chaIdOf(db0, 1)
        const named = new Set([chaId])
        await commitPass(encoder, db0, { marked: named })
        const whole = await encoder.plan(db0, request({ marked: named, whole: true, viewOnly: named }))
        expect(whole.viewed).toEqual([])
        expect(whole.encoded).toContain(chaId)
        const rewritten = await encoder.plan(db0, request({ marked: named, rewriteAll: true, viewOnly: named }))
        expect(rewritten.viewed).toEqual([])
    })
})

describe('T22: viewEntryOf gives the entry a full encode gives, key for key', () => {
    interface Row {
        label: string
        seed?: (db: Obj) => void
        mutate: (db: Obj) => void
    }
    const rows: Row[] = [
        { label: 'lastInteraction absent on both, chatPage 0 to 1', mutate: (db) => { slotAt(db).chatPage = 1 } },
        { label: 'lastInteraction absent then 5', mutate: (db) => { slotAt(db).lastInteraction = 5 } },
        { label: 'lastInteraction 5 to 6', seed: (db) => { slotAt(db).lastInteraction = 5 }, mutate: (db) => { slotAt(db).lastInteraction = 6 } },
        { label: 'chatPage 1 to -0', seed: (db) => { slotAt(db).chatPage = 1 }, mutate: (db) => { slotAt(db).chatPage = -0 } },
        { label: 'lastInteraction 5 to -0', seed: (db) => { slotAt(db).lastInteraction = 5 }, mutate: (db) => { slotAt(db).lastInteraction = -0 } },
        { label: 'lastInteraction absent then -0', mutate: (db) => { slotAt(db).lastInteraction = -0 } },
        {
            label: 'trashTime held and unchanged',
            seed: (db) => { slotAt(db).trashTime = 7 },
            mutate: (db) => { slotAt(db).chatPage = 2 },
        },
        {
            label: 'a group',
            seed: (db) => { slotAt(db).type = 'group'; slotAt(db).characters = [String(slotAt(db, 0).chaId)] },
            mutate: (db) => { slotAt(db).chatPage = 1; slotAt(db).lastInteraction = 3 },
        },
    ]

    test.each(rows.map(row => [row.label, row] as const))('%s', async (_label, row) => {
        const t = await twin({ seed: row.seed, mutate: row.mutate })
        const before = entryOf(t.viewEncoder, t.chaId)
        const slot = (t.live.characters as unknown as Parameters<typeof viewEntryOf>[0][])[1]
        const direct = viewEntryOf(slot, before)
        expect(direct).not.toBeNull()
        t.full.acknowledge()
        const full = entryOf(t.fullEncoder, t.chaId) as unknown as Obj
        const view = direct as unknown as Obj
        expect(Object.keys(view).sort()).toEqual(Object.keys(full).sort())
        for (const key of Object.keys(full)) {
            expect(view[key], key).not.toBeUndefined()
            if (typeof full[key] === 'number') {
                expect(Object.is(view[key], full[key]), key).toBe(true)
            } else {
                expect(view[key], key).toEqual(full[key])
            }
        }
    })

    test('T10: the acknowledged entry itself comes back when nothing differs, also for -0', async () => {
        const first = clone(buildSmall(4))
        first.characters = (first.characters as Obj[]).map((slot, index) => index === 1 ? { ...slot, lastInteraction: 0 } : slot)
        const db0 = asDatabase(first)
        const encoder = encoderOf(previousFrom(encodeWith(db0)))
        const chaId = chaIdOf(db0, 1)
        await commitPass(encoder, db0, { marked: new Set([chaId]) })
        const before = entryOf(encoder, chaId)
        const live = clone(db0)
        slotAt(live).chatPage = -0
        slotAt(live).lastInteraction = -0
        const slot = (live.characters as unknown as Parameters<typeof viewEntryOf>[0][])[1]
        expect(viewEntryOf(slot, before)).toBe(before)
    })

    test('a slot whose read throws is a miss, never an error', () => {
        const entry = { u: 'u', chaId: 'c', type: 'character', name: 'n', chatPage: 0, firstMsgIndex: -1 } as unknown as ShardEntry
        const slot = new Proxy({}, { get: () => { throw new Error('unreadable') } }) as unknown as Parameters<typeof viewEntryOf>[0]
        expect(viewEntryOf(slot, entry)).toBeNull()
    })
})

describe('narrowed encode: a chat the pass need not read is carried from the acknowledged entry', () => {
    const CHATS = 4

    interface World {
        db: Database
        chaId: string
        chats: Obj[]
        reads: number[]
        /** The key of a chat: the object itself, as the page's key is the chat's own state record. */
        keyOf: (chat: object) => object | undefined
    }

    /** One character with four chats; each chat's `message` read is counted. */
    function worldOf(): World {
        const rng = mulberry32(31)
        const pool = prosePool(rng, 20, 100, 300)
        const chats = Array.from({ length: CHATS }, (_, c) => chat(rng, c, Array.from({ length: 5 }, (_, m) => message(rng, pool, m, 200))))
        const db = profileWithChats(chats)
        const slot = (db.characters as unknown as Obj[])[0]
        const live = slot.chats as Obj[]
        const reads = live.map(() => 0)
        live.forEach((one, index) => {
            let value = one.message
            Object.defineProperty(one, 'message', {
                enumerable: true, configurable: true,
                get: () => { reads[index]++; return value },
                set: (next: unknown) => { value = next },
            })
        })
        return { db, chaId: String(slot.chaId), chats: live, reads, keyOf: (one: object) => one }
    }

    function unitsOf(encoder: SaveEncoder): { id: string, key: string, ref: unknown, digest: string | undefined }[] {
        return [...encoder.acknowledged().units].map(([id, unit]) => ({ id, key: unit.key, ref: unit.ref, digest: unit.digest })).sort((a, b) => a.id < b.id ? -1 : 1)
    }

    /**
     * A narrowed encoder and an unnarrowed one over the same previous encoding, each given one whole pass first (the narrowed
     * one remembers every chat it frames). `second` runs the same later pass on both and returns the narrowed pass's reads.
     */
    async function twins(world: World, lists: ListDerivation = createListDerivation()) {
        const previous = previousFrom(encodeWith(world.db, { lists }))
        const narrowed = encoderOf(previous, lists)
        const full = encoderOf(previous, lists)
        const named = new Set([world.chaId])
        await commitPass(narrowed, world.db, { marked: named, chatKeyOf: world.keyOf }, 1)
        await commitPass(full, world.db, { marked: named }, 1)
        expect(unitsOf(narrowed)).toEqual(unitsOf(full))
        return {
            narrowed,
            full,
            async second(changed: readonly number[], extra: Partial<SavePassRequest> = {}): Promise<{ reads: number[], plan: SavePlan }> {
                world.reads.fill(0)
                const changedKeys = new Set<object>(changed.map(index => world.chats[index]))
                const spec = { mustRead: (one: object) => changedKeys.has(one) }
                const pass = await commitPass(narrowed, world.db, {
                    marked: named, chatKeyOf: world.keyOf, narrow: new Map([[world.chaId, spec]]), ...extra,
                }, 2)
                const reads = [...world.reads]
                await commitPass(full, world.db, { marked: named, ...(extra.viewBasisReset === true ? { viewBasisReset: true } : {}) }, 2)
                expect(unitsOf(narrowed)).toEqual(unitsOf(full))
                return { reads, plan: pass.plan }
            },
        }
    }

    test('reproducer: a message edit reads the changed chat and no other chat, and the pass equals the full encode', async () => {
        const world = worldOf()
        const pair = await twins(world)
        ;(world.chats[2].message as Obj[])[1].data = 'an edited reply'
        const { reads } = await pair.second([2])
        // Assertion order: carried chats' message reads first, then the bytes (compared inside `second`).
        expect(reads[0] + reads[1] + reads[3]).toBe(0)
        expect(reads[2]).toBe(1)
    })

    const mutations: { label: string, changed: number[], mutate: (world: World) => void }[] = [
        { label: 'a message pushed', changed: [1], mutate: (w) => { (w.chats[1].message as Obj[]).push({ role: 'user', data: 'tail', time: 1 }) } },
        { label: 'a message deleted', changed: [0], mutate: (w) => { (w.chats[0].message as Obj[]).splice(1, 1) } },
        { label: 'a chat field', changed: [3], mutate: (w) => { w.chats[3].name = 'renamed chat' } },
        { label: 'per-send state', changed: [3], mutate: (w) => { w.chats[3].note = 'a note' } },
        { label: 'an alternative added', changed: [2], mutate: (w) => { w.chats[2].alt = [{ role: 'char', data: 'other', time: 5 }] } },
        { label: 'a core field only (no chat changed)', changed: [], mutate: (w) => { ((w.db.characters as unknown as Obj[])[0]).desc = 'a new description' } },
        { label: 'an inlay id added in the edited chat', changed: [1], mutate: (w) => { (w.chats[1].message as Obj[])[0].data = '{{inlay::0a1b2c3d-0000-4000-8000-00000000abcd}}' } },
    ]
    for (const row of mutations) {
        test(`guard: ${row.label}: bytes equal the full encode; only the changed chats are read`, async () => {
            const world = worldOf()
            const pair = await twins(world)
            row.mutate(world)
            const { reads } = await pair.second(row.changed)
            reads.forEach((count, index) => {
                if (row.changed.includes(index)) {
                    expect(count).toBeGreaterThan(0)
                } else {
                    expect(count).toBe(0)
                }
            })
        })
    }

    test('guard: an inlay id held only by a carried chat stays in the list, and one removed from its only holder drops', async () => {
        const world = worldOf()
        const id = '0a1b2c3d-0000-4000-8000-00000000abcd'
        ;(world.chats[0].message as Obj[])[0].data = `{{inlay::${id}}}`
        const pair = await twins(world)
        ;(world.chats[2].message as Obj[])[0].data = 'edited'
        await pair.second([2])
        // Remove the id from its only holder: the narrowed list drops it exactly as the full list does (compared inside `second`).
        ;(world.chats[0].message as Obj[])[0].data = 'no inlay now'
        const { reads } = await pair.second([0])
        // Chat 2 was edited by the pass before: its memo signature names the refs that pass framed, not the acknowledged ones, so it is read once more.
        expect(reads[1] + reads[3]).toBe(0)
    })

    test('guard: a derivation whose cap the union passes gives the overflow body exactly as the full list does', async () => {
        const world = worldOf()
        const cap = createListDerivation({ maxInlayBodyBytes: 200 })
        const ids = (n: number) => Array.from({ length: n }, (_, i) => `0a1b2c3d-0000-4000-8000-${String(i).padStart(12, '0')}`)
        ;(world.chats[0].message as Obj[])[0].data = ids(3).join(' ')
        const pair = await twins(world, cap)
        ;(world.chats[1].message as Obj[])[0].data = ids(8).slice(3).join(' ')
        const { reads } = await pair.second([1])
        expect(reads[0] + reads[2] + reads[3]).toBe(0)
    })

    describe('every unproven fact reads the whole character with the full encode\'s bytes', () => {
        test('no basis: a view-basis reset reads every chat', async () => {
            const world = worldOf()
            const pair = await twins(world)
            ;(world.chats[2].message as Obj[])[1].data = 'edited'
            const { reads } = await pair.second([2], { viewBasisReset: true })
            expect(reads.every(count => count > 0)).toBe(true)
        })

        test('a net-named character is read whole', async () => {
            const world = worldOf()
            const pair = await twins(world)
            ;(world.chats[2].message as Obj[])[1].data = 'edited'
            const { reads } = await pair.second([2], { net: { chaId: world.chaId, modules: false } })
            expect(reads.every(count => count > 0)).toBe(true)
        })

        test('a view-only listing does not narrow', async () => {
            const world = worldOf()
            const pair = await twins(world)
            ;(world.chats[2].message as Obj[])[1].data = 'edited'
            const { reads } = await pair.second([2], { viewOnly: new Set([world.chaId]) })
            expect(reads.every(count => count > 0)).toBe(true)
        })

        test('a derivation without inlay terms is read whole', async () => {
            const world = worldOf()
            const pair = await twins(world, fakeLists)
            ;(world.chats[2].message as Obj[])[1].data = 'edited'
            const { reads } = await pair.second([2])
            expect(reads.every(count => count > 0)).toBe(true)
        })

        test('a chat with no key is read, the others are carried', async () => {
            const world = worldOf()
            world.keyOf = (one: object) => (one === world.chats[1] ? undefined : one)
            const pair = await twins(world)
            const { reads } = await pair.second([])
            expect(reads[1]).toBeGreaterThan(0)
            expect(reads[0] + reads[2] + reads[3]).toBe(0)
        })

        test('a chat list with a toJSON is read whole', async () => {
            const world = worldOf()
            const pair = await twins(world)
            Object.defineProperty(world.chats, 'toJSON', { value: () => world.chats.map(one => ({ ...one })), enumerable: false, configurable: true })
            const { reads } = await pair.second([])
            // The toJSON copies spread the chats' own properties, so the getter counts: the whole read ran.
            expect(reads.every(count => count > 0)).toBe(true)
        })

        test('a chat added to the list is read, the others are carried', async () => {
            const world = worldOf()
            const pair = await twins(world)
            const added = chat(mulberry32(5), 9, [message(mulberry32(6), ['x y z'], 0, 40)])
            world.chats.push(added)
            const { reads } = await pair.second([])
            expect(reads[0] + reads[1] + reads[2] + reads[3]).toBe(0)
        })

        test('two chats swapped read both', async () => {
            const world = worldOf()
            const pair = await twins(world)
            const [first, second] = [world.chats[0], world.chats[1]]
            world.chats[0] = second
            world.chats[1] = first
            const { reads } = await pair.second([])
            // The handles are the chats' real ids, so a swap changes the order only; a carried chat keeps its units.
            expect(reads.length).toBe(CHATS)
        })

        test('chats with no id (positional handles) swapped are read, bytes equal the full encode', async () => {
            const world = worldOf()
            world.chats.forEach((one) => { delete one.id })
            const pair = await twins(world)
            const [first, second] = [world.chats[0], world.chats[1]]
            world.chats[0] = second
            world.chats[1] = first
            const { reads } = await pair.second([])
            expect(reads[0]).toBeGreaterThan(0)
            expect(reads[1]).toBeGreaterThan(0)
        })

        test('T18 parity: a chat with a toJSON, a slot with a toJSON, a non-list chats value and a hole each read whole with the full encode\'s bytes', async () => {
            const rows: { label: string, wholeRead: boolean, mutate: (world: World) => void }[] = [
                { label: 'toJSON on a chat', wholeRead: true, mutate: (w) => { Object.defineProperty(w.chats[1], 'toJSON', { value() { return { ...w.chats[1], note: 'viaToJSON' } }, enumerable: false, configurable: true }) } },
                { label: 'toJSON on the slot', wholeRead: true, mutate: (w) => { const slot = (w.db.characters as unknown as Obj[])[0]; Object.defineProperty(slot, 'toJSON', { value() { return { ...slot } }, enumerable: false, configurable: true }) } },
                { label: 'chats is not a list', wholeRead: false, mutate: (w) => { ((w.db.characters as unknown as Obj[])[0]).chats = null } },
                { label: 'a hole in the chats list', wholeRead: false, mutate: (w) => { delete w.chats[1] } },
            ]
            for (const row of rows) {
                const world = worldOf()
                const pair = await twins(world)
                row.mutate(world)
                const { reads } = await pair.second([])
                if (row.wholeRead) {
                    expect(reads.every(count => count > 0), row.label).toBe(true)
                }
            }
        })

        test('T21 the post-finishTree check: a narrowed entry naming a unit the finished tree lacks throws an internal fault', async () => {
            expect(() => assertNarrowedIdentities(['chat:u:c:core'], new Map())).toThrow(/does not hold/)
            expect(() => assertNarrowedIdentities(['chat:u:c:core'], new Map([['chat:u:c:core', {}]]))).not.toThrow()
        })
        test('a memo entry whose signature differs from the acknowledged refs is never used', async () => {
            const world = worldOf()
            const pair = await twins(world)
            // A commit this encoder did not make moves the acknowledged refs: a peer's encoding of changed chats.
            const peer = clone(world.db)
            ;(((peer.characters as unknown as Obj[])[0].chats as Obj[])[1].message as Obj[])[0].data = 'a peer edit'
            const next = previousFrom(encodeWith(peer as unknown as Database, { lists: createListDerivation() }))
            pair.narrowed.fastForward(next)
            pair.full.fastForward(next)
            const { reads } = await pair.second([])
            expect(reads.every(count => count > 0)).toBe(true)
        })
    })

    test('F6 guard: a chat the live ledger names after the snapshot is read at the read, not carried', async () => {
        const world = worldOf()
        const pair = await twins(world)
        let late: object | null = null
        const spec = { mustRead: (one: object) => one === late }
        // The write lands between the request and the read: the spec answers for the instant of the read.
        late = world.chats[3]
        ;(world.chats[3].message as Obj[])[0].data = 'written after the snapshot'
        world.reads.fill(0)
        await commitPass(pair.narrowed, world.db, { marked: new Set([world.chaId]), chatKeyOf: world.keyOf, narrow: new Map([[world.chaId, spec]]) }, 2)
        expect(world.reads[3]).toBeGreaterThan(0)
        expect(world.reads[0] + world.reads[1] + world.reads[2]).toBe(0)
    })

    describe('T23 the carry prechecks and the internal check, each guard alone', () => {
        /** A world whose acknowledged entry, previous encoding and chat memo all agree, so every chat is carried until one field is made to disagree. */
        async function carryFixture() {
            const world = worldOf()
            const lists = createListDerivation()
            const encoder = encoderOf(previousFrom(encodeWith(world.db, { lists })), lists)
            await commitPass(encoder, world.db, { marked: new Set([world.chaId]), chatKeyOf: world.keyOf }, 1)
            const before = entryOf(encoder, world.chaId)
            const previous = encoder.acknowledged()
            const memo = new WeakMap<object, ChatCarryEntry>()
            const entryAt = (index: number): ChatCarryEntry => ({ u: before.u, cid: before.chats[index].cid, sig: chatSig(before.chats[index]), term: {} })
            world.chats.forEach((one, index) => { memo.set(one, entryAt(index)) })
            const slot = (world.db.characters as unknown as Obj[])[0] as unknown as Parameters<typeof normalizeCharacterNarrowed>[0]
            const read = (over: { previous?: PreviousEncoding } = {}) => {
                world.reads.fill(0)
                const normalized = normalizeCharacterNarrowed(slot, 0, {
                    before, previous: over.previous ?? previous, carry: { memo, keyOf: world.keyOf }, mustRead: () => false,
                })
                const reads = [...world.reads]
                return { normalized, reads }
            }
            const identityOf = (index: number, tail: string): string => `${IDENTITY.chat}${before.u}:${before.chats[index].cid}:${tail}`
            const withUnit = (identity: string, change: (unit: ReusableUnit) => ReusableUnit): PreviousEncoding => {
                const unit = previous.units.get(identity)
                if (unit === undefined) {
                    throw new Error(`no unit ${identity}`)
                }
                return { ...previous, units: new Map([...previous.units, [identity, change(unit)]]) }
            }
            return { world, memo, entryAt, read, identityOf, withUnit, slot }
        }

        /** The read of chat 1 was whole: it is not carried, its message was read, the others stayed carried, and its plain tree is the full read's. */
        function expectChatOneRead(fixture: Awaited<ReturnType<typeof carryFixture>>, result: ReturnType<Awaited<ReturnType<typeof carryFixture>>['read']>): void {
            const { normalized, reads } = result
            expect(normalized).not.toBeNull()
            expect(normalized?.carried?.has(1)).toBe(false)
            expect(normalized?.carried?.size).toBe(CHATS - 1)
            expect(reads[1]).toBeGreaterThan(0)
            expect(reads[0] + reads[2] + reads[3]).toBe(0)
            const full = normalizeCharacter(fixture.slot, 0)
            expect(normalized?.chatObjects[1]).toEqual(full.chatObjects[1])
        }

        test('guard: with a memo, an entry and units that agree every chat is carried and none is read', async () => {
            const fixture = await carryFixture()
            const { normalized, reads } = fixture.read()
            expect(normalized?.carried?.size).toBe(CHATS)
            expect(reads).toEqual([0, 0, 0, 0])
        })

        test('MB1 reproducer: a memo signature that differs from the acknowledged refs is read', async () => {
            const fixture = await carryFixture()
            fixture.memo.set(fixture.world.chats[1], { ...fixture.entryAt(1), sig: 'another-signature' })
            expectChatOneRead(fixture, fixture.read())
        })

        test('MB2 reproducer: a memo entity id that is not the acknowledged entry\'s is read', async () => {
            const fixture = await carryFixture()
            fixture.memo.set(fixture.world.chats[1], { ...fixture.entryAt(1), u: 'another-entity' })
            expectChatOneRead(fixture, fixture.read())
        })

        test('MB2b reproducer: a memo handle that is not the chat\'s handle is read', async () => {
            const fixture = await carryFixture()
            fixture.memo.set(fixture.world.chats[1], { ...fixture.entryAt(1), cid: 'another-handle' })
            expectChatOneRead(fixture, fixture.read())
        })

        const unitTails = ['core', 'chunk:0']

        test.each(unitTails)('MB3 reproducer: a previous unit of another type than the entry names (%s) is read', async (tail) => {
            const fixture = await carryFixture()
            const identity = fixture.identityOf(1, tail)
            const other = tail === 'core' ? UNIT_TYPE.chatChunk : UNIT_TYPE.chatCore
            expectChatOneRead(fixture, fixture.read({ previous: fixture.withUnit(identity, unit => ({ ...unit, type: other })) }))
        })

        test.each(unitTails.flatMap(tail => [0, 1, 2].map(position => [tail, position] as const)))(
            'MB3b reproducer: a previous unit whose ref differs from the entry\'s (%s, ref position %i) is read', async (tail, position) => {
                const fixture = await carryFixture()
                const identity = fixture.identityOf(1, tail)
                const changed = (unit: ReusableUnit): ReusableUnit => {
                    const ref = [...unit.ref] as ReusableUnit['ref']
                    ref[position] = position === 0 ? 'another-tail' : (ref[position] as number) + 1
                    return { ...unit, ref }
                }
                expectChatOneRead(fixture, fixture.read({ previous: fixture.withUnit(identity, changed) }))
            },
        )

        test.each(unitTails)('MB3c reproducer: a previous unit with no digest (%s) is read', async (tail) => {
            const fixture = await carryFixture()
            const identity = fixture.identityOf(1, tail)
            expectChatOneRead(fixture, fixture.read({ previous: fixture.withUnit(identity, unit => ({ ...unit, digest: undefined })) }))
        })

        test('MB3c reproducer: a previous unit that holds its bytes is read', async () => {
            const fixture = await carryFixture()
            const identity = fixture.identityOf(1, 'core')
            expectChatOneRead(fixture, fixture.read({ previous: fixture.withUnit(identity, unit => ({ ...unit, bytes: new Uint8Array(1) })) }))
        })

        test('guard: a chat unit the previous encoding does not hold is read', async () => {
            const fixture = await carryFixture()
            const held = fixture.withUnit(fixture.identityOf(1, 'core'), unit => unit)
            const units = new Map(held.units)
            units.delete(fixture.identityOf(1, 'core'))
            expectChatOneRead(fixture, fixture.read({ previous: { ...held, units } }))
        })

        test('MB12 reproducer: a narrowed entry naming a unit the finished tree lacks fails the plan with an internal fault', async () => {
            const world = worldOf()
            const pair = await twins(world)
            const before = entryOf(pair.narrowed, world.chaId)
            const spec = { mustRead: (one: object) => one === world.chats[2] }
            ;(world.chats[2].message as Obj[])[0].data = 'edited'
            const wanted = (): Promise<unknown> => pair.narrowed.plan(world.db, request({ marked: new Set([world.chaId]), chatKeyOf: world.keyOf, narrow: new Map([[world.chaId, spec]]) }))
            treeFault.drop = `${IDENTITY.chat}${before.u}:${before.chats[0].cid}:core`
            try {
                await expect(wanted()).rejects.toThrow(/does not hold/)
            } finally {
                treeFault.drop = null
            }
            // Without the fault the same pass plans.
            await expect(wanted()).resolves.toBeDefined()
        })

        test('guard: a narrow spec for a character no marked id names is never read narrowed (the marked rule of the scope)', async () => {
            const world = worldOf()
            const pair = await twins(world)
            world.reads.fill(0)
            const spec = { mustRead: () => true }
            // Nothing names the character: it is carried whole, its chats unread, and the spec changes nothing.
            await commitPass(pair.narrowed, world.db, { marked: new Set(), chatKeyOf: world.keyOf, narrow: new Map([[world.chaId, spec]]) }, 2)
            expect(world.reads).toEqual([0, 0, 0, 0])
        })

        test('guard: a marked character the previous encoding does not hold is read whole whatever its narrow spec says (the unheld rule of the scope)', async () => {
            const world = worldOf()
            const lists = createListDerivation()
            // The previous encoding is of other characters: this one is unheld.
            const encoder = encoderOf(previousFrom(encodeWith(buildSmall(3), { lists })), lists)
            world.reads.fill(0)
            const spec = { mustRead: () => false }
            await commitPass(encoder, world.db, { marked: new Set([world.chaId]), chatKeyOf: world.keyOf, narrow: new Map([[world.chaId, spec]]) }, 1)
            expect(world.reads.every(count => count > 0)).toBe(true)
        })
    })
})

describe('settleUnchanged: an unchanged pass made after a taint reset gives back the bases its own reset took and its encode re-proved', () => {
    const tainted = (chaId: string): SavePassRequest => request({ marked: new Set([chaId]), viewBasisReset: true })

    /** The plan's own statement that it was settled without a commit. */
    function settle(plan: SavePlan): void {
        plan.settleUnchanged()
    }

    /** A view-only pass of the character at `index`: the page changed nothing but the view field. */
    async function viewedOf(encoder: SaveEncoder, db: Database, index: number): Promise<SavePlan> {
        const next = clone(db)
        slotAt(next, index).chatPage = 1
        return await encoder.plan(next as unknown as Database, request({ viewOnly: new Set([chaIdOf(db, index)]) }))
    }

    /** Two residents a and b, both committed with a basis; the preconditions are asserted, so a later empty `viewed` is the reset's effect. */
    async function committedAB() {
        const db0 = clone(buildSmall(4)) as unknown as Database
        const encoder = encoderOf(previousFrom(encodeWith(db0)))
        const a = chaIdOf(db0, 0)
        const b = chaIdOf(db0, 1)
        await commitPass(encoder, db0, { marked: new Set([a, b]) })
        expect((await viewedOf(encoder, db0, 0)).viewed).toEqual([a])
        expect((await viewedOf(encoder, db0, 1)).viewed).toEqual([b])
        return { db0, encoder, a, b }
    }

    function cyclic(): Obj {
        const value: Obj = {}
        value.self = value
        return value
    }

    test('a settled tainted unchanged plan of a gives a its basis back and carried b none', async () => {
        const { db0, encoder, a } = await committedAB()
        const p = await encoder.plan(db0, tainted(a))
        expect(p.unchanged).toBe(true)
        expect(p.encoded).toEqual([a])
        settle(p)
        expect((await viewedOf(encoder, db0, 0)).viewed).toEqual([a])
        expect((await viewedOf(encoder, db0, 1)).viewed).toEqual([])
    })

    test('guard: a changed tainted plan gives nothing back', async () => {
        const { db0, encoder, a } = await committedAB()
        const edited = clone(db0)
        slotAt(edited, 0).personality = 'edited A'
        const p = await encoder.plan(edited as unknown as Database, tainted(a))
        expect(p.unchanged).toBe(false)
        expect(p.encoded).toEqual([a])
        settle(p)
        expect((await viewedOf(encoder, edited as unknown as Database, 0)).viewed).toEqual([])
    })

    test('guard: an attempt kept as pending between the plan and the settle voids the give-back', async () => {
        const { db0, encoder, a } = await committedAB()
        const p = await encoder.plan(db0, tainted(a))
        expect(p.unchanged).toBe(true)
        const edited = clone(db0)
        slotAt(edited, 0).personality = 'edited A'
        const q = await encoder.plan(edited as unknown as Database, request({ marked: new Set([a]) }))
        await q.commitRequest().build(attemptOf(2).context)
        q.keepAsPending()
        expect(encoder.pendingKey).not.toBeNull()
        settle(p)
        expect((await viewedOf(encoder, edited as unknown as Database, 0)).viewed).toEqual([])
    })

    test('guard: a fast-forward to a peer that edited a, between the plan and the settle, voids the give-back', async () => {
        const { db0, encoder, a } = await committedAB()
        const held = encoder.acknowledged().entities.get(`${a}#0`)
        const p = await encoder.plan(db0, tainted(a))
        expect(p.unchanged).toBe(true)
        const peer = clone(db0)
        slotAt(peer, 0).personality = 'peer A'
        const peerPrevious = previousFrom(encodeWith(peer as unknown as Database))
        expect(peerPrevious.entities.get(`${a}#0`)).toBe(held)
        encoder.fastForward(peerPrevious)
        settle(p)
        expect((await viewedOf(encoder, db0, 0)).viewed).toEqual([])
    })

    test('guard: over an encoding the page never acknowledged, the reset took nothing and the settle gives nothing', async () => {
        const db0 = clone(buildSmall(4)) as unknown as Database
        const encoder = encoderOf(previousFrom(encodeWith(db0)))
        const a = chaIdOf(db0, 0)
        const p = await encoder.plan(db0, tainted(a))
        expect(p.unchanged).toBe(true)
        expect(p.encoded).toEqual([a])
        settle(p)
        expect((await viewedOf(encoder, db0, 0)).viewed).toEqual([])
    })

    test('guard: after a fast-forward to an equal tree the settle gives nothing back', async () => {
        const { db0, encoder, a } = await committedAB()
        encoder.fastForward(previousFrom(encodeWith(db0)))
        const p = await encoder.plan(db0, tainted(a))
        expect(p.unchanged).toBe(true)
        settle(p)
        expect((await viewedOf(encoder, db0, 0)).viewed).toEqual([])
    })

    test('guard: an untainted unchanged plan settled changes nothing, carried b keeps its basis', async () => {
        const { db0, encoder, a, b } = await committedAB()
        const p = await encoder.plan(db0, request({ marked: new Set([a]) }))
        expect(p.unchanged).toBe(true)
        settle(p)
        expect((await viewedOf(encoder, db0, 1)).viewed).toEqual([b])
    })

    test('a restore grant made after the reset survives the settle: the settle only adds', async () => {
        const { db0, encoder, a, b } = await committedAB()
        const p = await encoder.plan(db0, tainted(a))
        expect(p.unchanged).toBe(true)
        const u = encoder.acknowledged().entities.get(`${b}#0`) as string
        const entry = encoder.acknowledged().objects?.shards?.flatMap(shard => shard.entries).find(one => one.chaId === b)
        expect(encoder.grantRestoreBasis?.(u, entry!, true)).toBe(true)
        settle(p)
        expect((await viewedOf(encoder, db0, 1)).viewed).toEqual([b])
        expect((await viewedOf(encoder, db0, 0)).viewed).toEqual([a])
    })

    test('guard: a second tainted plan on the same base between the plan and the settle voids the give-back', async () => {
        const { db0, encoder, a, b } = await committedAB()
        const p = await encoder.plan(db0, tainted(a))
        expect(p.unchanged).toBe(true)
        const q = await encoder.plan(db0, tainted(b))
        expect(q.unchanged).toBe(true)
        settle(p)
        expect((await viewedOf(encoder, db0, 0)).viewed).toEqual([])
    })

    test('guard: a second tainted plan that throws after its reset also voids the give-back', async () => {
        const { db0, encoder, a } = await committedAB()
        const p = await encoder.plan(db0, tainted(a))
        expect(p.unchanged).toBe(true)
        const next = clone(db0)
        const source = JSON.parse(JSON.stringify(slotAt(next, 0))) as Obj
        ;(next.characters as Obj[]).push({ ...(buildColdStub(source as unknown as character, 'k', []) as unknown as Obj), chaId: 'unknown-stub' })
        await expect(encoder.plan(next as unknown as Database, tainted(a))).rejects.toBeInstanceOf(StubRefusedError)
        settle(p)
        expect((await viewedOf(encoder, db0, 0)).viewed).toEqual([])
    })

    test('guard: a tainted unchanged plan that is not settled gives nothing back', async () => {
        const { db0, encoder, a } = await committedAB()
        const p = await encoder.plan(db0, tainted(a))
        expect(p.unchanged).toBe(true)
        expect((await viewedOf(encoder, db0, 0)).viewed).toEqual([])
    })

    test('guard: a saved character the pass skipped as unreadable gets no basis back', async () => {
        const { db0, encoder, a } = await committedAB()
        const broken = clone(db0)
        const kept = slotAt(broken, 0).personality
        slotAt(broken, 0).personality = cyclic()
        const p = await encoder.plan(broken as unknown as Database, tainted(a))
        expect(p.unchanged).toBe(true)
        expect(p.skipped.map(one => one.chaId)).toEqual([a])
        expect(p.encoded).toEqual([])
        settle(p)
        slotAt(broken, 0).personality = kept
        expect((await viewedOf(encoder, broken as unknown as Database, 0)).viewed).toEqual([])
    })

    test('a tainted whole pass that is unchanged gives every re-read resident back', async () => {
        const { db0, encoder, a, b } = await committedAB()
        const p = await encoder.plan(db0, request({ whole: true, viewBasisReset: true }))
        expect(p.unchanged).toBe(true)
        expect(p.encoded).toEqual(expect.arrayContaining([a, b]))
        settle(p)
        expect((await viewedOf(encoder, db0, 0)).viewed).toEqual([a])
        expect((await viewedOf(encoder, db0, 1)).viewed).toEqual([b])
    })

    test('a narrowed pass over a given-back basis reads only the named chat and equals the full encode', async () => {
        const rng = mulberry32(31)
        const pool = prosePool(rng, 20, 100, 300)
        const chats = Array.from({ length: 4 }, (_, c) => chat(rng, c, Array.from({ length: 5 }, (_, m) => message(rng, pool, m, 200))))
        const db = profileWithChats(chats)
        const slot = (db.characters as unknown as Obj[])[0]
        const live = slot.chats as Obj[]
        const reads = live.map(() => 0)
        live.forEach((one, index) => {
            let value = one.message
            Object.defineProperty(one, 'message', {
                enumerable: true, configurable: true,
                get: () => { reads[index]++; return value },
                set: (next: unknown) => { value = next },
            })
        })
        const chaId = String(slot.chaId)
        const keyOf = (one: object): object | undefined => one
        const unitsOf = (encoder: SaveEncoder) => [...encoder.acknowledged().units].map(([id, unit]) => ({ id, key: unit.key, ref: unit.ref, digest: unit.digest })).sort((x, y) => x.id < y.id ? -1 : 1)
        const lists = createListDerivation()
        const previous = previousFrom(encodeWith(db, { lists }))
        const narrowed = encoderOf(previous, lists)
        const full = encoderOf(previous, lists)
        const named = new Set([chaId])
        await commitPass(narrowed, db, { marked: named, chatKeyOf: keyOf }, 1)
        await commitPass(full, db, { marked: named }, 1)
        const p = await narrowed.plan(db, request({ marked: named, chatKeyOf: keyOf, viewBasisReset: true }))
        expect(p.unchanged).toBe(true)
        expect(p.encoded).toEqual([chaId])
        settle(p)
        ;(live[2].message as Obj[])[1].data = 'an edited reply'
        reads.fill(0)
        const spec = { mustRead: (one: object) => one === live[2] }
        await commitPass(narrowed, db, { marked: named, chatKeyOf: keyOf, narrow: new Map([[chaId, spec]]) }, 2)
        const narrowedReads = [...reads]
        await commitPass(full, db, { marked: named }, 2)
        expect(unitsOf(narrowed)).toEqual(unitsOf(full))
        expect(narrowedReads[2]).toBeGreaterThan(0)
        expect(narrowedReads[0] + narrowedReads[1] + narrowedReads[3]).toBe(0)
    })
})
