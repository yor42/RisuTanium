/**
 * The shared owner-shape vectors, read here against `scheduleLedger.ts` and by the JVM `SchedVectorsTest` against the native
 * reader, so the page and the host agree on what an owner is and when two owners are equal. The mutants "an owner with a
 * non-string member reads valid", "empty strings rejected" and "equality ignores the incarnation" turn these red.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { capsOf, ownersEqual, readOwner } from '../scheduleLedger'
import type { ScheduleCaps } from '../scheduleLedger'

interface OwnerVector {
    name: string
    raw: string
    valid: boolean
    host?: string
    incarnation?: string
    instance?: string
}

interface PairVector {
    name: string
    a: string
    b: string
    equal: boolean
}

const FILE = resolve(process.cwd(), 'src-tauri/gen/android/app/src/test/resources/sched/owner-shape-vectors.json')
const vectors = JSON.parse(readFileSync(FILE, 'utf8')) as { v: number, owners: OwnerVector[], pairs: PairVector[] }

interface CapsVector {
    name: string
    raw: string | null
    absent: boolean
    expected: ScheduleCaps
}

interface JsonVector {
    name: string
    text: string
    units?: number[]
    tree?: boolean
}

const RESOURCES = resolve(process.cwd(), 'src-tauri/gen/android/app/src/test/resources/sched')
const capsVectors = JSON.parse(readFileSync(resolve(RESOURCES, 'caps-vectors.json'), 'utf8')) as { v: number, cases: CapsVector[] }
const jsonVectors = JSON.parse(readFileSync(resolve(RESOURCES, 'json-vectors.json'), 'utf8')) as { v: number, cases: JsonVector[] }

// The JVM SchedCapsReader reads the same file; a change to CAP_RANGES or capsOf turns this red until both sides agree.
describe('caps clamp vectors', () => {
    test('the file is version 1 and has an absent row', () => {
        expect(capsVectors.v).toBe(1)
        expect(capsVectors.cases.some((row) => row.absent)).toBe(true)
        expect(capsVectors.cases.length).toBeGreaterThan(5)
    })

    test.each(capsVectors.cases.map((row) => [row.name, row] as const))('capsOf %s', (_name, row) => {
        const raw = row.absent || row.raw === null ? undefined : JSON.parse(row.raw)
        expect(capsOf(raw)).toEqual(row.expected)
    })
})

// The JVM SchedJson codec must emit these exact bytes; Node is the producer the page writes with.
describe('json codec vectors', () => {
    test('the file is version 1 and has both unit and tree rows', () => {
        expect(jsonVectors.v).toBe(1)
        expect(jsonVectors.cases.some((row) => row.tree)).toBe(true)
        expect(jsonVectors.cases.some((row) => row.units)).toBe(true)
    })

    test.each(jsonVectors.cases.map((row) => [row.name, row] as const))('Node serialises %s identically', (_name, row) => {
        if (row.tree) {
            expect(JSON.stringify(JSON.parse(row.text))).toBe(row.text)
        } else {
            expect(JSON.stringify({ k: String.fromCharCode(...(row.units ?? [])) })).toBe(row.text)
        }
    })
})

describe('owner-shape vectors', () => {
    test('the file is version 1 and has both kinds of row', () => {
        expect(vectors.v).toBe(1)
        expect(vectors.owners.some((row) => row.valid)).toBe(true)
        expect(vectors.owners.some((row) => !row.valid)).toBe(true)
        expect(vectors.pairs.some((row) => row.equal)).toBe(true)
        expect(vectors.pairs.some((row) => !row.equal)).toBe(true)
    })

    test.each(vectors.owners.map((row) => [row.name, row] as const))('readOwner %s', (_name, row) => {
        const owner = readOwner(JSON.parse(row.raw))

        if (row.valid) {
            expect(owner).toEqual({ host: row.host, incarnation: row.incarnation, instance: row.instance })
        } else {
            expect(owner).toBeNull()
        }
    })

    test.each(vectors.pairs.map((row) => [row.name, row] as const))('ownersEqual %s', (_name, row) => {
        expect(ownersEqual(JSON.parse(row.a), JSON.parse(row.b))).toBe(row.equal)
    })
})
