/**
 * T4: the arm hash against an independently written canonical string. The mutants "the hash keeps paused or updatedAt",
 * "the hash strips a nested paused", "model:null when absent", "isArmed accepts a null hash or another hv" and "the input skips
 * toPlainJson" turn these red.
 */
import { createHash } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { isArmed, makeArm, scheduleArmHash, scheduleArmHashInput } from '../scheduleArmHash'

const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex')

const DEFINITION = {
    v: 1, id: 'a', action: 'remind', target: { kind: 'self', extra: { deep: [1, { z: 1, a: 2 }] } }, trigger: { kind: 'at', at: 5 },
    createdAt: 1, updatedAt: 2, paused: false, text: 'café',
}

describe('scheduleArmHash', () => {
    test('is the SHA-256 of the hand-written canonical string, with no model key when none is given', async () => {
        const text = '{"hv":1,"item":{"action":"remind","createdAt":1,"id":"a","target":{"extra":{"deep":[1,{"a":2,"z":1}]},"kind":"self"},'
            + '"text":"café","trigger":{"at":5,"kind":"at"},"v":1}}'
        expect(await scheduleArmHash(DEFINITION)).toBe(sha(text))
    })

    test('a given model enters the input under its own key and changes the hash', async () => {
        const text = '{"hv":1,"item":{"a":1},"model":{"m":[true,null]}}'
        expect(await scheduleArmHash({ a: 1 }, { m: [true, undefined] })).toBe(sha(text))
        expect(await scheduleArmHash({ a: 1 }, { m: 1 })).not.toBe(await scheduleArmHash({ a: 1 }))
        expect(await scheduleArmHash({ a: 1 }, null)).toBe(sha('{"hv":1,"item":{"a":1},"model":null}'))
    })

    test('the top-level paused and updatedAt never enter', async () => {
        const base = await scheduleArmHash(DEFINITION)
        expect(await scheduleArmHash({ ...DEFINITION, paused: true, updatedAt: 99 })).toBe(base)
        const { paused: _p, updatedAt: _u, ...without } = DEFINITION
        expect(await scheduleArmHash(without)).toBe(base)
    })

    test('a nested change, a nested paused and an unknown member all change the hash', async () => {
        const base = await scheduleArmHash(DEFINITION)
        expect(await scheduleArmHash({ ...DEFINITION, target: { ...DEFINITION.target, extra: { deep: [1, { z: 2, a: 2 }] } } })).not.toBe(base)
        expect(await scheduleArmHash({ ...DEFINITION, trigger: { ...DEFINITION.trigger, paused: true } })).not.toBe(base)
        expect(await scheduleArmHash({ ...DEFINITION, later: 1 })).not.toBe(base)
        expect(await scheduleArmHash({ ...DEFINITION, text: 'other' })).not.toBe(base)
    })

    test('the input is the JSON image: undefined, NaN, -0 and a Date hash as their JSON forms', async () => {
        const image = '{"hv":1,"item":{"d":"1970-01-01T00:00:00.000Z","l":[null,null,0],"n":null,"z":0}}'
        const live = { u: undefined, n: Number.NaN, z: -0, l: [undefined, Number.POSITIVE_INFINITY, -0], d: new Date(0) }
        expect(await scheduleArmHash(live)).toBe(sha(image))
        expect(await scheduleArmHash(JSON.parse(JSON.stringify(live)))).toBe(sha(image))
    })

    test('fails closed: not a plain object, a cycle, a bigint and an unserializable model give null', async () => {
        const cycle: Record<string, unknown> = { a: 1 }
        cycle.self = cycle
        expect(await scheduleArmHash(cycle)).toBeNull()
        expect(await scheduleArmHash({ a: 1n })).toBeNull()
        expect(await scheduleArmHash({ a: 1 }, () => 1)).toBeNull()
        expect(await scheduleArmHash({ a: 1 }, 1n)).toBeNull()
        for (const value of [null, undefined, 'x', 4, [1], () => 1]) {
            expect(await scheduleArmHash(value)).toBeNull()
        }
    })
})

describe('scheduleArmHashInput', () => {
    test('is the canonical string the hash encodes, synchronously, for every input including the null cases', async () => {
        const model = { m: [true, undefined] }
        for (const [definition, withModel] of [[DEFINITION, undefined], [DEFINITION, model], [{ a: 1 }, null]] as const) {
            const input = scheduleArmHashInput(definition, withModel)
            expect(input).not.toBeNull()
            expect(await scheduleArmHash(definition, withModel)).toBe(sha(input as string))
        }
        expect(scheduleArmHashInput({ a: 1 }, { m: [true, undefined] })).toBe('{"hv":1,"item":{"a":1},"model":{"m":[true,null]}}')
        expect(scheduleArmHashInput({ ...DEFINITION, paused: true, updatedAt: 9 })).toBe(scheduleArmHashInput(DEFINITION))
    })

    test('is null exactly where the hash is null, and never throws', async () => {
        const cycle: Record<string, unknown> = { a: 1 }
        cycle.self = cycle
        for (const [definition, model] of [[cycle, undefined], [{ a: 1n }, undefined], [{ a: 1 }, () => 1], [{ a: 1 }, 1n], [null, undefined], [[1], undefined]] as const) {
            expect(scheduleArmHashInput(definition, model)).toBeNull()
            expect(await scheduleArmHash(definition, model)).toBeNull()
        }
    })
})

describe('isArmed and makeArm', () => {
    test('an arm made for a hash is armed for that hash only', () => {
        const arm = makeArm('abc', 10)
        expect(arm).toEqual({ hv: 1, hash: 'abc', at: 10 })
        expect(isArmed(arm, 'abc')).toBe(true)
        expect(isArmed(arm, 'abd')).toBe(false)
    })

    test('T3b-9 makeArm writes auth only with tools on, and files only then; the arm with auth is armed as without', () => {
        expect(makeArm('abc', 10, { tools: true, files: true })).toEqual({ hv: 1, hash: 'abc', at: 10, auth: { tools: true, files: true } })
        expect(makeArm('abc', 10, { tools: true, files: false })).toEqual({ hv: 1, hash: 'abc', at: 10, auth: { tools: true, files: false } })
        expect(makeArm('abc', 10, { tools: false, files: true })).toEqual({ hv: 1, hash: 'abc', at: 10 })
        expect(makeArm('abc', 10, undefined)).toEqual({ hv: 1, hash: 'abc', at: 10 })
        expect(isArmed(makeArm('abc', 10, { tools: true, files: true }), 'abc')).toBe(true)
        expect(isArmed(makeArm('abc', 10, { tools: true, files: true }), 'abd')).toBe(false)
    })

    test('makeArm writes appData only with tools on and only for true, outside the hash', () => {
        expect(makeArm('abc', 10, { tools: true, files: false, appData: true })).toEqual({ hv: 1, hash: 'abc', at: 10, auth: { tools: true, files: false, appData: true } })
        expect(makeArm('abc', 10, { tools: false, files: false, appData: true })).toEqual({ hv: 1, hash: 'abc', at: 10 })
        expect(isArmed(makeArm('abc', 10, { tools: true, files: false, appData: true }), 'abc')).toBe(true)
    })

    test('makeArm writes deletes only with tools and files on and only for true, outside the hash', () => {
        expect(makeArm('abc', 10, { tools: true, files: true, deletes: true })).toEqual({ hv: 1, hash: 'abc', at: 10, auth: { tools: true, files: true, deletes: true } })
        expect(makeArm('abc', 10, { tools: true, files: false, deletes: true })).toEqual({ hv: 1, hash: 'abc', at: 10, auth: { tools: true, files: false } })
        expect(makeArm('abc', 10, { tools: false, files: true, deletes: true })).toEqual({ hv: 1, hash: 'abc', at: 10 })
    })

    test('T3b-1 the hash of a definition without the members is unchanged, and each member changes it', async () => {
        const base = { v: 1, id: 'r', action: 'run', text: 'hi' }
        const golden = '{"hv":1,"item":{"action":"run","id":"r","text":"hi","v":1}}'
        expect(await scheduleArmHash(base)).toBe(sha(golden))
        const withTools = await scheduleArmHash({ ...base, tools: true, onException: 'deny' })
        expect(withTools).not.toBe(sha(golden))
        expect(withTools).not.toBe(await scheduleArmHash({ ...base, tools: true, onException: 'skip' }))
    })

    test('a null hash, another hv, a non-finite at and a non-arm read unarmed', () => {
        expect(isArmed({ hv: 1, hash: 'abc', at: 1 }, null)).toBe(false)
        expect(isArmed({ hv: 1, hash: null, at: 1 }, null)).toBe(false)
        expect(isArmed({ hv: 2, hash: 'abc', at: 1 }, 'abc')).toBe(false)
        expect(isArmed({ hv: 1, hash: 'abc', at: Number.POSITIVE_INFINITY }, 'abc')).toBe(false)
        expect(isArmed({ hv: 1, hash: 'abc', at: Number.NaN }, 'abc')).toBe(false)
        for (const value of [null, undefined, 'abc', 4, []]) {
            expect(isArmed(value, 'abc')).toBe(false)
        }
    })
})
