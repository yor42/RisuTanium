// @vitest-environment node
/**
 * The walk of a tree may read only the SHAPE of a tree object's plaintext. Over trees built by the real writers
 * (`encodeDatabase`, `buildPortable`, `buildBuckets`, `buildOmitted`, `encodeRoot`) the two test-only rules below find at
 * least every object the page's own walk (`readView`) finds, so nothing a parent names is taken for unused. The rules live
 * here only; no application code implements them in TypeScript.
 *
 *  - parse rule: JSON.parse; `live` is every canonical 52-character oid string anywhere, keys included; `named` is element 0
 *    of every `[text, number, number, ...]` array.
 *  - scan rule: no parse; `live` is every `"<oid>"` token, `named` every `["<oid>",<digits>,<digits>` prefix.
 *  - bucket rows `[key, oid, size]` name element 1; the omitted list names nothing.
 *
 * Invariant: `live` contains every closure member and `named` equals them.
 */
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { WALK_TABLE, rowId } from 'src/ts/storage/store2/rtb/rows'
import { KIND_BUCKET } from '../buckets'
import { id32FromText, id32ToText } from '../objectIds'
import { KIND_PARENT } from '../portable'
import { buildTree, pageClosure, payloadOf, rowsFilled, type Tree, type TreeExtra } from './syncTreeFixture'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

const K_ID = new Uint8Array(32).map((_, i) => 3 * i + 5)
const FOLDER = 'f'.repeat(26)
const SNAP = 'a'.repeat(26)
const NAMES = { kId: K_ID, folderId: FOLDER, snapId: SNAP }
/** A canonical oid text that names nothing in any tree built here. */
const X = id32ToText(new Uint8Array(32).fill(0x5a))

// ---- the two rules -------------------------------------------------------------------------------------------------

interface Found { live: string[], named: string[] }
type Rule = (kind: number, plain: Uint8Array) => Found

const isOid = (value: unknown): value is string => typeof value === 'string' && id32FromText(value) !== null

const parseRule: Rule = (kind, plain) => {
    const found: Found = { live: [], named: [] }
    if (kind === KIND_PARENT) {
        const visit = (node: unknown): void => {
            if (isOid(node)) {
                found.live.push(node)
            } else if (Array.isArray(node)) {
                if (isOid(node[0]) && typeof node[1] === 'number' && typeof node[2] === 'number') {
                    found.named.push(node[0])
                }
                node.forEach(visit)
            } else if (node !== null && typeof node === 'object') {
                for (const [key, value] of Object.entries(node)) {
                    visit(key)
                    visit(value)
                }
            }
        }
        visit(JSON.parse(new TextDecoder().decode(payloadOf(plain))))
    } else if (kind === KIND_BUCKET) {
        for (const row of JSON.parse(new TextDecoder().decode(plain)) as unknown[][]) {
            const oid = row[1]
            if (isOid(oid)) {
                found.live.push(oid)
                found.named.push(oid)
            }
        }
    }
    return found
}

const matches = (text: string, pattern: RegExp): string[] => [...text.matchAll(pattern)].map(match => match[1]).filter(isOid)

const scanRule: Rule = (kind, plain) => {
    // latin1 maps each byte to one character, so the scan is over the bytes; every pattern is ASCII.
    const decoder = new TextDecoder('latin1')
    if (kind === KIND_PARENT) {
        const text = decoder.decode(payloadOf(plain))
        return {
            live: matches(text, /"(?=([0-9a-v]{52})")/g),
            named: matches(text, /\["([0-9a-v]{52})",(?=[0-9]+,[0-9]+)/g),
        }
    }
    if (kind === KIND_BUCKET) {
        const rows = matches(decoder.decode(plain), /","([0-9a-v]{52})",[0-9]+\]/g)
        return { live: rows, named: rows }
    }
    return { live: [], named: [] }
}

const RULES: readonly (readonly ['parse' | 'scan', Rule])[] = [['parse', parseRule], ['scan', scanRule]]

/** The walk of a rule from the root: the fixed root positions, then every tree object a `live` oid points at, by its kind. */
function walk(tree: Tree, rule: Rule): { live: Set<string>, named: Set<string> } {
    const { root } = tree
    const top = [root.manifest.oid, ...root.assets, ...root.inlays, ...Object.values(root.side), ...(root.omitted.list === null ? [] : [root.omitted.list])]
    const live = new Set(top)
    const named = new Set(top)
    const queue = [...top]
    const seen = new Set<string>()
    while (queue.length > 0) {
        const oid = queue.pop() as string
        const object = tree.objects.get(oid)
        if (object === undefined || seen.has(oid)) {
            continue
        }
        seen.add(oid)
        const found = rule(object.kind, object.plain)
        for (const child of found.live) {
            live.add(child)
            queue.push(child)
        }
        for (const child of found.named) {
            named.add(child)
        }
    }
    return { live, named }
}

interface Difference { liveMissed: string[], liveExtra: string[], namedMissed: string[], namedExtra: string[] }

const minus = (a: ReadonlySet<string>, b: ReadonlySet<string>): string[] => [...a].filter(x => !b.has(x)).sort()

async function differences(tree: Tree, rule: Rule): Promise<Difference> {
    const page = await pageClosure(tree, NAMES)
    const got = walk(tree, rule)
    return {
        liveMissed: minus(page, got.live), liveExtra: minus(got.live, page),
        namedMissed: minus(page, got.named), namedExtra: minus(got.named, page),
    }
}

const NONE: Difference = { liveMissed: [], liveExtra: [], namedMissed: [], namedExtra: [] }

// ---- the tests -----------------------------------------------------------------------------------------------------

describe('rows and agreement on a full tree', () => {
    let trees: Tree[]

    beforeAll(async () => {
        trees = [await buildTree(NAMES, 1), await buildTree(NAMES, 2)]
    })

    test('the two module layouts together give every WALK_TABLE row a target', () => {
        const [one, two] = trees.map(rowsFilled)
        const all = WALK_TABLE.map(rowId)
        const union = new Set([...one, ...two])
        expect(all.filter(id => !union.has(id))).toEqual([])
    })

    test.each(RULES)('%s rule: nothing is missed and nothing extra is named, both layouts', async (_name, rule) => {
        for (const tree of trees) {
            const size = (await pageClosure(tree, NAMES)).size
            expect(size).toBeGreaterThan(100)
            expect(await differences(tree, rule)).toEqual(NONE)
        }
    })

    test('control: a rule that takes only three-element tuples as named is seen to differ', async () => {
        const narrow: Rule = (kind, plain) => {
            const found = scanRule(kind, plain)
            return kind === KIND_PARENT
                ? { live: found.live, named: matches(new TextDecoder().decode(payloadOf(plain)), /\["([0-9a-v]{52})",[0-9]+,[0-9]+\]/g) }
                : found
        }
        const difference = await differences(trees[1], narrow)
        expect(difference.liveMissed).toEqual([])
        expect(difference.namedMissed.length).toBeGreaterThan(0)
    })

    test('control: a rule that does not look into the buckets misses in live', async () => {
        const blind: Rule = (kind, plain) => kind === KIND_BUCKET ? { live: [], named: [] } : scanRule(kind, plain)
        expect((await differences(trees[0], blind)).liveMissed.length).toBeGreaterThan(0)
    })
})

/** Text in every position that carries user text. The two flags say whether each rule takes `X` into `live`. */
const TEXT_CASES: readonly { name: string, hostile: string, parse: boolean, scan: boolean }[] = [
    { name: 'lone high surrogate', hostile: '\ud800', parse: false, scan: false },
    { name: 'lone low surrogate', hostile: '\udc00', parse: false, scan: false },
    { name: 'surrogate followed by another escape', hostile: '\ud83d\n\udc00\\u0041\u0001', parse: false, scan: false },
    { name: 'a text that is a canonical id', hostile: X, parse: true, scan: true },
    { name: 'quotes, brackets and backslashes', hostile: '"][{\\"}],["\\\\', parse: false, scan: false },
    { name: 'the literal text of a Ref tuple', hostile: `["${X}",1,2]`, parse: false, scan: false },
    { name: 'a quote before an id that ends the text', hostile: `x"${X}`, parse: false, scan: true },
    { name: 'a backslash and a quote before an id that ends the text', hostile: `[\\"${X}`, parse: false, scan: true },
    { name: 'an opening bracket ending the text, after an id', hostile: `${X}",1,2 [`, parse: false, scan: false },
]

describe('hostile text in every text position of a parent body', () => {
    test.each(TEXT_CASES)('$name: nothing is missed and named does not change', async (made) => {
        for (const moduleLayout of [1, 2] as const) {
            const tree = await buildTree(NAMES, moduleLayout, made.hostile)
            // The case is real only when the text reached a parent body as the encoder spells it.
            const escaped = JSON.stringify(made.hostile).slice(1, -1)
            const holding = [...tree.objects.values()].filter(object => object.kind === KIND_PARENT
                && new TextDecoder().decode(payloadOf(object.plain)).includes(escaped))
            expect(holding.length).toBeGreaterThan(0)
            for (const [ruleName, rule] of RULES) {
                expect(await differences(tree, rule), ruleName).toEqual({ ...NONE, liveExtra: made[ruleName] ? [X] : [] })
            }
        }
    })
})

/**
 * User-controlled ARRAYS of mixed values: every unknown field of a workspace and of a workspace file is copied into the
 * workspace record, a kind 2 body, as it stands. These assert the rules' present behaviour, including the false `named`.
 */
const ARRAY_CASES: readonly { name: string, value: unknown[], parse: boolean, scan: boolean }[] = [
    { name: '[id, 1, 2]', value: [X, 1, 2], parse: true, scan: true },
    { name: '[id, 1, 2, "more"]', value: [X, 1, 2, 'more'], parse: true, scan: true },
    { name: '[id, -1, -2]', value: [X, -1, -2], parse: true, scan: false },
    { name: '[id, 1e+21, 2]', value: [X, 1e21, 2], parse: true, scan: false },
    { name: '[id, 2, 1e-7]', value: [X, 2, 1e-7], parse: true, scan: true },
    { name: '[id, 1.5, 2]', value: [X, 1.5, 2], parse: true, scan: false },
    { name: '[id, "1", 2]', value: [X, '1', 2], parse: false, scan: false },
    { name: '[id, 1]', value: [X, 1], parse: false, scan: false },
]

describe('user arrays in a workspace record', () => {
    test.each(ARRAY_CASES)('$name: whether each rule counts it as named', async (made) => {
        const extras: readonly TreeExtra[] = [{ wsFields: { pluginData: made.value } }, { fileFields: { pluginData: made.value } }]
        for (const extra of extras) {
            const tree = await buildTree(NAMES, 2, '', extra)
            for (const [ruleName, rule] of RULES) {
                expect(await differences(tree, rule), ruleName).toEqual({ ...NONE, liveExtra: [X], namedExtra: made[ruleName] ? [X] : [] })
            }
        }
    })
})
