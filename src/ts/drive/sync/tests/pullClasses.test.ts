// @vitest-environment node
/**
 * The pull's classification of the target (#410 S4a, step 1.6): the key-set check, the hash-name binding, the class of every
 * ref and this PC's values for what the target left out. Targets and this PC's stores come from the real S3 push through the
 * recording fake where a real producer exists; key sets are plain inputs. Synthetic data only. "Guard" has no pre-fix base and
 * is falsified by the scratch mutant named beside it.
 */
import { describe, expect, test, vi } from 'vitest'
import { assetOidFromName } from '../buckets'
import { id32ToText } from '../objectIds'
import {
    classifyAssets, classifyInlays, classifySides, foldKey, hashBindViolations, keySetViolations, oneClassEach, preOmittedOf,
    preSidesOf, probeSetOf, probeTargetKeys, type InlayPresence, type KeyEntry, type KeySetInput, type LocalSide,
} from '../pullClasses'
import { walkTarget, type TargetItem, type TargetTree } from '../pullTree'
import { probeKeyViolation } from '../syncNative'
import { SYNCED_SIDE_IDS } from '../syncSides'
import type { LocalRun } from '../syncPush'
import { inlayMetaKey } from 'src/ts/process/files/inlayKeys'
import {
    addInlay, bytesOfText, hashName, LITERAL_BYTES, LITERAL_KEY, NAMED_BYTES, NAMED_KEY, plainWorld, publishedOf, rootOf,
    type PushWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) },
}))

const text = id32ToText

// ---------------------------------------------------------------- key sets

function keys(extra: Partial<KeySetInput>): KeySetInput {
    return {
        platform: 'posix', assetKeys: [], omittedAssets: [], inlayIds: [], local: [], folder: new Set(), cannotHold: new Set(), ...extra,
    }
}

/** `assets/` then `count` segments of 240 `a` (each within a segment's 255) and a last of `last`. */
function longKey(segments: number, last = 240): string {
    return `assets/${[...Array.from({ length: segments }, () => 'a'.repeat(240)), 'a'.repeat(last)].join('/')}`
}

const refsOf = (entries: readonly KeyEntry[]): string[] => entries.map(entry => `${entry.origin}:${entry.kind}:${entry.ref}`)

describe('the key set: the store rule (S4a-KEYS; guard; mutants MA35, MA48, MA65, MA82)', () => {
    test('outside assets/, the create rule, an omitted ref, a key over the cap and an unmapped inlay id: every one named, sorted, reason store', () => {
        const over = longKey(16)
        expect(new TextEncoder().encode(over).length).toBe(4103)
        const entries = keySetViolations(keys({
            assetKeys: ['docs/x.png', 'assets/a:b.png', over],
            omittedAssets: ['assets/c:d.png'],
            inlayIds: [''],
        }))
        expect(entries.map(entry => [entry.origin, entry.kind, entry.ref])).toEqual([
            ['target', 'asset', 'assets/a:b.png'],
            ['target', 'asset', over],
            ['target', 'asset', 'assets/c:d.png'],
            ['target', 'asset', 'docs/x.png'],
            ['target', 'inlay', ''],
        ])
        expect(entries.every(entry => entry.reasons.length === 1 && entry.reasons[0] === 'store')).toBe(true)
        expect(entries).toHaveLength(5)
    })

    test('none of the five is probed', () => {
        const probed = probeSetOf(keys({
            assetKeys: ['docs/x.png', 'assets/a:b.png', longKey(16), 'assets/ok.png'], omittedAssets: ['assets/c:d.png'],
        }))
        expect(probed).toEqual(['assets/ok.png'])
    })

    test('a key of exactly 4,096 bytes is admitted and one of 4,097 is refused', () => {
        const at = `assets/${[...Array.from({ length: 16 }, () => 'a'.repeat(240)), 'a'.repeat(233)].join('/')}`
        expect(new TextEncoder().encode(at).length).toBe(4096)
        const past = `${at}a`
        expect(new TextEncoder().encode(past).length).toBe(4097)
        expect(keySetViolations(keys({ assetKeys: [at] }))).toEqual([])
        expect(refsOf(keySetViolations(keys({ assetKeys: [past] })))).toEqual([`target:asset:${past}`])
    })

    test('an omitted asset ref gets the same rule as a bucket key', () => {
        expect(refsOf(keySetViolations(keys({ omittedAssets: ['assets/c:d.png'] })))).toEqual(['target:asset:assets/c:d.png'])
    })

    test('a target of sound keys is not stopped', () => {
        expect(keySetViolations(keys({ assetKeys: ['assets/a.png', 'assets/b/c.png'], inlayIds: ['inlay-one.png'], local: ['assets/x'] }))).toEqual([])
    })
})

describe('the key set: one folded name and file against folder (S4a-KEYSET; guard; mutants MA51-MA59, MA52)', () => {
    const fold = (...assetKeys: string[]): KeyEntry[] => keySetViolations(keys({ assetKeys }))

    test.each(['posix', 'windows'] as const)('assets/Pic.png beside assets/pic.png stops on %s with both keys, reason fold', platform => {
        const entries = keySetViolations(keys({ platform, assetKeys: ['assets/Pic.png', 'assets/pic.png'] }))
        expect(entries).toEqual([
            { origin: 'target', kind: 'asset', ref: 'assets/Pic.png', reasons: ['fold'] },
            { origin: 'target', kind: 'asset', ref: 'assets/pic.png', reasons: ['fold'] },
        ])
    })

    test('the fold covers every segment: a folder-case pair', () => {
        expect(refsOf(fold('assets/Sub/x.png', 'assets/sub/x.png'))).toEqual(['target:asset:assets/Sub/x.png', 'target:asset:assets/sub/x.png'])
    })

    test('a bucket key beside an omitted ref that folds equal', () => {
        const entries = keySetViolations(keys({ assetKeys: ['assets/Pic.png'], omittedAssets: ['assets/pic.png'] }))
        expect(refsOf(entries)).toEqual(['target:asset:assets/Pic.png', 'target:asset:assets/pic.png'])
    })

    test('NFC and NFD of one name are one name', () => {
        expect(refsOf(fold('assets/café.png', 'assets/café.png'))).toHaveLength(2)
        expect(foldKey('assets/café.png')).toBe(foldKey('assets/café.png'))
    })

    test('a three-key group names all three', () => {
        expect(fold('assets/Pic.png', 'assets/pic.png', 'assets/PIC.png')).toHaveLength(3)
    })

    test('the fold is the locale-independent lower case', () => {
        expect(foldKey('assets/I.png')).toBe('assets/i.png')
    })

    test('R2: a final sigma folds with the lower sigma, as a whole key, a pair and a folder over a local file (reproducer; mutant M11)', () => {
        expect(foldKey('assets/a\u03A3')).toBe(foldKey('assets/a\u03C3'))
        expect(fold('assets/a\u03A3', 'assets/a\u03C3')).toEqual([
            { origin: 'target', kind: 'asset', ref: 'assets/a\u03A3', reasons: ['fold'] },
            { origin: 'target', kind: 'asset', ref: 'assets/a\u03C3', reasons: ['fold'] },
        ])
        expect(refsOf(keySetViolations(keys({ assetKeys: ['assets/a\u03A3/b.png'], local: ['assets/a\u03C3'] })))).toEqual([
            'local:asset:assets/a\u03C3', 'target:asset:assets/a\u03A3/b.png',
        ])
    })

    test.each([
        ['J and j before one combining mark', 'assets/J\u030C.png', 'assets/j\u030C.png'],
        ['W and w before one combining mark', 'assets/W\u030A.png', 'assets/w\u030A.png'],
    ])('R2c: %s are one name (reproducer; mutant M12)', (_name, upper, lower) => {
        expect(fold(upper, lower)).toEqual([
            { origin: 'target', kind: 'asset', ref: upper, reasons: ['fold'] },
            { origin: 'target', kind: 'asset', ref: lower, reasons: ['fold'] },
        ])
    })

    test.each([
        ['a case pair', 'assets/Pic.png', 'assets/pic.png'],
        ['NFC and NFD of one name', 'assets/caf\u00E9.png', 'assets/cafe\u0301.png'],
        ['a capital sigma and a final sigma', 'assets/a\u03A3', 'assets/a\u03C2'],
        ['a capital sigma and a lower sigma inside a name', 'assets/a\u03A3.png', 'assets/a\u03C3.png'],
        ['a precomposed and a decomposed letter', 'assets/\u01F0.png', 'assets/j\u030C.png'],
    ])('R2b: %s still stops as one name (compatibility guard; passes before and after the sigma and mark folds)', (_name, a, b) => {
        const entries = fold(a, b)
        expect(entries.map(entry => entry.ref).sort()).toEqual([a, b].sort())
        expect(entries.every(entry => entry.reasons.join() === 'fold')).toBe(true)
    })

    test('R2d: the fold output is the composed lower case with the lower sigma (guard on the ruled form)', () => {
        expect(foldKey('assets/E\u0301.png')).toBe('assets/\u00E9.png')
        expect(foldKey('assets/a\u03A3')).toBe('assets/a\u03C3')
    })

    test('R3: the create rule keeps admitting a Windows device stem, which the probe stops by name instead (compatibility guard; mutant M14)', () => {
        expect(probeKeyViolation('assets/con.png', 'windows')).toBeNull()
        expect(probeKeyViolation('assets/nul', 'windows')).toBeNull()
    })

    test.each([
        ['assets/a', 'assets/a/b.png'],
        ['assets/A', 'assets/a/b.png'],
    ])('target %s with target %s: reason folder, both keys', (file, deep) => {
        const entries = fold(file, deep)
        expect(entries).toEqual([
            { origin: 'target', kind: 'asset', ref: file < deep ? file : deep, reasons: ['folder'] },
            { origin: 'target', kind: 'asset', ref: file < deep ? deep : file, reasons: ['folder'] },
        ])
    })

    test('target assets/a/b.png over a local file assets/a: the local key is named with origin local', () => {
        expect(keySetViolations(keys({ assetKeys: ['assets/a/b.png'], local: ['assets/a'] }))).toEqual([
            { origin: 'local', kind: 'asset', ref: 'assets/a', reasons: ['folder'] },
            { origin: 'target', kind: 'asset', ref: 'assets/a/b.png', reasons: ['folder'] },
        ])
    })

    test('target assets/a over a local assets/a/b.png: the local key is named with origin local', () => {
        expect(keySetViolations(keys({ assetKeys: ['assets/a'], local: ['assets/a/b.png'] }))).toEqual([
            { origin: 'local', kind: 'asset', ref: 'assets/a/b.png', reasons: ['folder'] },
            { origin: 'target', kind: 'asset', ref: 'assets/a', reasons: ['folder'] },
        ])
    })

    test('the folder rule folds: target assets/A over a local assets/a/b.png', () => {
        expect(refsOf(keySetViolations(keys({ assetKeys: ['assets/A'], local: ['assets/a/b.png'] })))).toEqual([
            'local:asset:assets/a/b.png', 'target:asset:assets/A',
        ])
    })

    test('assets/a:b.png beside assets/A:b.png: each key once with the reasons store and fold', () => {
        expect(fold('assets/a:b.png', 'assets/A:b.png')).toEqual([
            { origin: 'target', kind: 'asset', ref: 'assets/A:b.png', reasons: ['store', 'fold'] },
            { origin: 'target', kind: 'asset', ref: 'assets/a:b.png', reasons: ['store', 'fold'] },
        ])
    })

    test('not stopped: different names, a file beside a differently named folder, a local-only pair, and a target key equal to a local fold variant', () => {
        expect(fold('assets/pic.png', 'assets/pic2.png')).toEqual([])
        expect(fold('assets/a.png', 'assets/a/b.png')).toEqual([])
        expect(keySetViolations(keys({ local: ['assets/x', 'assets/X/y.png'], assetKeys: ['assets/other.png'] }))).toEqual([])
        expect(keySetViolations(keys({ assetKeys: ['assets/Pic.png'], local: ['assets/pic.png'] }))).toEqual([])
    })

    test('a key this PC holds and the target holds too is one file, not a pair', () => {
        expect(keySetViolations(keys({ assetKeys: ['assets/a', 'assets/b/c.png'], local: ['assets/a', 'assets/b/c.png'] }))).toEqual([])
    })
})

describe('the key set over a real push (S4a-KEYSET; guard; mutants MA51, MA53)', () => {
    test('referenced assets/Pic.png and assets/pic.png of one real root stop with both keys, reason fold', async () => {
        const { push } = await plainWorld(['assets/Pic.png', 'assets/pic.png'])
        push.native.assets.set('assets/Pic.png', bytesOfText('one'))
        push.native.assets.set('assets/pic.png', bytesOfText('two'))
        const pushed = publishedOf(await push.run())
        await push.native.sessionOpen(push.kId, push.kId, push.native.folderId)
        await push.native.view(push.native.sessionToken())
        const walked = await walkTarget({ native: push.native, token: push.native.sessionToken(), root: rootOf(push, pushed.snapId) })
        if (walked.status !== 'ok') {
            throw new Error('The walk of a real push must be ok.')
        }
        const entries = keySetViolations(keys({ assetKeys: walked.tree.assets.map(item => item.ref) }))
        expect(refsOf(entries)).toEqual(['target:asset:assets/Pic.png', 'target:asset:assets/pic.png'])
        expect(entries.every(entry => entry.reasons.join() === 'fold')).toBe(true)
    })
})

describe('the key set: the native probe (S4a-KEYFOLDER, class arms; guard; mutants MA67, MA71, MA105)', () => {
    async function opened(): Promise<PushWorld> {
        const { push } = await plainWorld()
        await push.native.sessionOpen(push.kId, push.kId, push.native.folderId)
        await push.native.view(push.native.sessionToken())
        return push
    }

    test('the probe set holds the target keys the rule admits and the listing lacks, once each', () => {
        expect(probeSetOf(keys({
            assetKeys: ['assets/p', 'assets/listed.png', 'assets/a:b.png', 'assets/p'], omittedAssets: ['assets/t', 'docs/x.png'],
            local: ['assets/listed.png'],
        }))).toEqual(['assets/p', 'assets/t'])
    })

    test('an empty folder and a temps-only folder at target keys are named with reason folder; a file and an absent key are not', async () => {
        const push = await opened()
        push.native.folders.write('assets/p/q.png')
        push.native.folders.remove('assets/p/q.png')
        push.native.folders.open('assets/t/incoming-1')
        push.native.folders.write('assets/f')
        const asked = ['assets/p', 'assets/t', 'assets/f', 'assets/none']
        const answers = await probeTargetKeys(push.native, push.native.sessionToken(), asked)
        expect([...answers.folder].sort()).toEqual(['assets/p', 'assets/t'])
        expect(answers.cannotHold.size).toBe(0)
        const entries = keySetViolations(keys({ assetKeys: asked, local: ['assets/f'], ...answers }))
        expect(entries).toEqual([
            { origin: 'target', kind: 'asset', ref: 'assets/p', reasons: ['folder'] },
            { origin: 'target', kind: 'asset', ref: 'assets/t', reasons: ['folder'] },
        ])
    })

    test('each folder alone gives one entry; a target key under the empty folder is not stopped', async () => {
        const push = await opened()
        push.native.folders.write('assets/p/q.png')
        const answers = await probeTargetKeys(push.native, push.native.sessionToken(), ['assets/p'])
        expect(keySetViolations(keys({ assetKeys: ['assets/p'], ...answers }))).toHaveLength(1)
        const under = await probeTargetKeys(push.native, push.native.sessionToken(), ['assets/p/r.png'])
        expect(keySetViolations(keys({ assetKeys: ['assets/p/r.png'], ...under }))).toEqual([])
    })

    test('a path the host cannot hold is a rule-5 entry with reason store', async () => {
        const push = await opened()
        push.native.folders.cannotHold('assets/long.png')
        const answers = await probeTargetKeys(push.native, push.native.sessionToken(), ['assets/long.png', 'assets/ok.png'])
        expect([...answers.cannotHold]).toEqual(['assets/long.png'])
        expect(keySetViolations(keys({ assetKeys: ['assets/long.png', 'assets/ok.png'], ...answers }))).toEqual([
            { origin: 'target', kind: 'asset', ref: 'assets/long.png', reasons: ['store'] },
        ])
    })

    test('one stop names a rule-4 pair and a rule-5 folder together; a key both rules name gets reason folder once', async () => {
        const push = await opened()
        push.native.folders.write('assets/p/q.png')
        const answers = await probeTargetKeys(push.native, push.native.sessionToken(), ['assets/p'])
        const entries = keySetViolations(keys({ assetKeys: ['assets/p', 'assets/a', 'assets/a/b.png'], ...answers }))
        expect(refsOf(entries)).toEqual(['target:asset:assets/a', 'target:asset:assets/a/b.png', 'target:asset:assets/p'])
        expect(entries.every(entry => entry.reasons.join() === 'folder')).toBe(true)
        const both = keySetViolations(keys({ assetKeys: ['assets/p', 'assets/P/x.png'], folder: new Set(['assets/p']) }))
        expect(both.find(entry => entry.ref === 'assets/p')?.reasons).toEqual(['folder'])
    })

    test('an empty probe set asks nothing; a failing probe rejects with its own error', async () => {
        const push = await opened()
        const spy = vi.spyOn(push.native, 'pullProbeKeys')
        expect((await probeTargetKeys(push.native, push.native.sessionToken(), [])).folder.size).toBe(0)
        expect(spy).not.toHaveBeenCalled()
        push.native.failAt('pullProbeKeys', 'io')
        await expect(probeTargetKeys(push.native, push.native.sessionToken(), ['assets/p'])).rejects.toMatchObject({ code: 'io' })
    })
})

// ---------------------------------------------------------------- the hash-name binding and the classes

interface Pushed {
    push: PushWorld
    tree: TargetTree
    run: LocalRun
}

async function pushed(): Promise<Pushed> {
    const { push } = await plainWorld()
    await addInlay(push, 'inlay-one.png', 'inlay body')
    const result = publishedOf(await push.run())
    await push.native.sessionOpen(push.kId, push.kId, push.native.folderId)
    await push.native.view(push.native.sessionToken())
    const token = push.native.sessionToken()
    const walked = await walkTarget({ native: push.native, token, root: rootOf(push, result.snapId) })
    if (walked.status !== 'ok') {
        throw new Error('The walk of a real push must be ok.')
    }
    return { push, tree: walked.tree, run: { deps: push.deps, native: push.native, token, kId: push.kId } }
}

const itemOf = (tree: TargetTree, ref: string): TargetItem => {
    const found = [...tree.assets, ...tree.inlays].find(item => item.ref === ref)
    if (found === undefined) {
        throw new Error(`The target holds no ${ref}.`)
    }
    return found
}

const presenceOf = (world: PushWorld, legacy: string[] = []): InlayPresence => ({
    has: async key => (await world.inlayStore.read(key)).bytes !== null,
    legacyIds: new Set(legacy),
})

describe('the hash-name binding (S4a-HASHBIND; guard; mutant MA38)', () => {
    test('an honest root passes', async () => {
        const world = await pushed()
        expect(hashBindViolations(world.run.kId, world.tree.assets)).toEqual([])
        expect(world.tree.assets.map(item => item.ref)).toContain(NAMED_KEY)
    })

    test('a hash-named key bound to another authentic asset oid is named; a literal key is never judged', async () => {
        const world = await pushed()
        const other = itemOf(world.tree, LITERAL_KEY).oid
        const lying = world.tree.assets.map(item => (item.ref === NAMED_KEY ? { ...item, oid: other } : item))
        expect(hashBindViolations(world.run.kId, lying)).toEqual([NAMED_KEY])
        const literal = world.tree.assets.map(item => (item.ref === LITERAL_KEY ? { ...item, oid: itemOf(world.tree, NAMED_KEY).oid } : item))
        expect(hashBindViolations(world.run.kId, literal)).toEqual([])
    })
})

describe('asset classes (S4-LITERAL, S4a-UNREF, S4a-HASHRULE, S4a-INVREF; guard; mutants MA4, MA5, MA41, MA89)', () => {
    const classes = async (world: Pushed, assets: readonly TargetItem[] = world.tree.assets) =>
        classifyAssets(world.run, assets, await world.push.deps.assets.listSized())
    const byRef = <T extends { ref: string }>(list: readonly T[], ref: string): T => {
        const found = list.find(item => item.ref === ref)
        if (found === undefined) {
            throw new Error(`No class for ${ref}.`)
        }
        return found
    }

    test('this PC holding everything the target holds: every asset is equal, with no preOid', async () => {
        const world = await pushed()
        const out = await classes(world)
        expect(out.length).toBe(world.tree.assets.length)
        expect(out.every(item => item.cls === 'equal' && item.preOid === null)).toBe(true)
    })

    test('a key this PC lacks is additive', async () => {
        const world = await pushed()
        world.push.native.assets.delete(LITERAL_KEY)
        world.push.native.assets.delete(NAMED_KEY)
        const out = await classes(world)
        expect(out.map(item => item.cls)).toEqual(out.map(() => 'additive'))
    })

    test('a literal key of equal size and other bytes is replacing at its own oid, not written', async () => {
        const world = await pushed()
        const other = Uint8Array.from(LITERAL_BYTES, byte => byte ^ 1)
        world.push.native.assets.set(LITERAL_KEY, other)
        const got = byRef(await classes(world), LITERAL_KEY)
        expect(got.cls).toBe('replacing')
        expect(got.targetOid).toBe(itemOf(world.tree, LITERAL_KEY).oid)
        const hashed = await world.push.native.hashAssets(world.run.token, [{ literal: true, oid: new Uint8Array(32), key: LITERAL_KEY }])
        expect(got.preOid).toBe(text((hashed[0] as { oid: Uint8Array }).oid))
        expect(got.preOid).not.toBe(got.targetOid)
    })

    test('T12: a literal key whose hash cannot be read is replacing with a null preOid', async () => {
        const world = await pushed()
        const listing = [{ key: LITERAL_KEY, size: 3 }]
        world.push.native.assets.delete(LITERAL_KEY)
        const out = await classifyAssets(world.run, world.tree.assets.filter(item => item.ref === LITERAL_KEY), listing)
        expect(out).toMatchObject([{ ref: LITERAL_KEY, cls: 'replacing', preOid: null }])
    })

    test('a hash-named key: equal size is equal; another size is replacing at the name oid', async () => {
        const world = await pushed()
        const named = text(assetOidFromName(world.run.kId, NAMED_KEY) as Uint8Array)
        expect(byRef(await classes(world), NAMED_KEY)).toMatchObject({ cls: 'equal', preOid: null })
        world.push.native.assets.set(NAMED_KEY, new Uint8Array(NAMED_BYTES.length + 1))
        expect(byRef(await classes(world), NAMED_KEY)).toMatchObject({ cls: 'replacing', preOid: named, targetOid: named })
    })

    test('a present key outside what the chats reference is never additive: the full listing decides', async () => {
        const world = await pushed()
        const unreferenced = hashName(bytesOfText('unreferenced bytes'))
        world.push.native.assets.set(unreferenced, bytesOfText('unreferenced bytes'))
        const target: TargetItem = { ref: unreferenced, oid: text(assetOidFromName(world.run.kId, unreferenced) as Uint8Array), size: 18 }
        expect((await classes(world, [target]))[0]).toMatchObject({ cls: 'equal' })
    })

    test('a literal key under a folder is literal, not hash-named', async () => {
        const world = await pushed()
        const key = `assets/sub/${NAMED_KEY.slice('assets/'.length)}`
        world.push.native.assets.set(key, LITERAL_BYTES)
        const target: TargetItem = { ref: key, oid: itemOf(world.tree, LITERAL_KEY).oid, size: LITERAL_BYTES.length }
        expect((await classes(world, [target]))[0]).toMatchObject({ cls: 'equal', preOid: null })
        world.push.native.assets.set(key, Uint8Array.from(LITERAL_BYTES, byte => byte ^ 1))
        expect((await classes(world, [target]))[0].cls).toBe('replacing')
    })

    test('two refs with one target oid are classified one by one, each at its own value', async () => {
        const world = await pushed()
        const oid = itemOf(world.tree, LITERAL_KEY).oid
        const k1 = 'assets/k1'
        const k2 = 'assets/k2'
        const targets: TargetItem[] = [k1, k2].map(ref => ({ ref, oid, size: LITERAL_BYTES.length }))
        world.push.native.assets.set(k1, LITERAL_BYTES)
        let out = await classes(world, targets)
        expect(out.map(item => [item.ref, item.cls])).toEqual([[k1, 'equal'], [k2, 'additive']])
        world.push.native.assets.delete(k1)
        out = await classes(world, targets)
        expect(out.map(item => item.cls)).toEqual(['additive', 'additive'])
        world.push.native.assets.set(k1, LITERAL_BYTES)
        world.push.native.assets.set(k2, Uint8Array.from(LITERAL_BYTES, byte => byte ^ 1))
        out = await classes(world, targets)
        expect(out.map(item => item.cls)).toEqual(['equal', 'replacing'])
        expect(out[1].preOid).not.toBeNull()
        expect(out[1].preOid).not.toBe(oid)
        expect(oneClassEach(targets, out)).toBe(true)
    })
})

describe('inlay classes (S4a-LEGACY, S4-SPLIT classes; guard; mutants MA30, MA89)', () => {
    test('present at the target bytes is equal; absent is additive; legacy-only is replacing with no preOid', async () => {
        const world = await pushed()
        const target = itemOf(world.tree, 'inlay-one.png')
        const presence = presenceOf(world.push, ['legacy-only.png'])
        const out = await classifyInlays(world.run, [target, { ref: 'absent.png', oid: target.oid, size: 1 }, { ref: 'legacy-only.png', oid: target.oid, size: 1 }], presence)
        expect(out.map(item => [item.ref, item.cls, item.preOid])).toEqual([
            ['inlay-one.png', 'equal', null], ['absent.png', 'additive', null], ['legacy-only.png', 'replacing', null],
        ])
    })

    test('present with other bytes is replacing at this PC\'s own oid', async () => {
        const world = await pushed()
        const target = itemOf(world.tree, 'inlay-one.png')
        await addInlay(world.push, 'inlay-one.png', 'changed body')
        const [got] = await classifyInlays(world.run, [target], presenceOf(world.push))
        expect(got.cls).toBe('replacing')
        expect(got.preOid).toMatch(/^[0-9a-z]+$/)
        expect(got.preOid).not.toBe(target.oid)
    })

    test('T12: a present inlay that cannot be read is replacing with a null preOid', async () => {
        const world = await pushed()
        const target = itemOf(world.tree, 'inlay-one.png')
        const presence: InlayPresence = { has: async () => true, legacyIds: new Set() }
        const [got] = await classifyInlays(world.run, [{ ...target, ref: 'unreadable.png' }], presence)
        expect(got).toMatchObject({ cls: 'replacing', preOid: null })
    })

    test('a legacy id the app store also holds is judged by the app store', async () => {
        const world = await pushed()
        const target = itemOf(world.tree, 'inlay-one.png')
        const [got] = await classifyInlays(world.run, [target], presenceOf(world.push, ['inlay-one.png']))
        expect(got.cls).toBe('equal')
    })

    test('an id with no meta key is a programming error here: the key-set check names it first', async () => {
        const world = await pushed()
        expect(inlayMetaKey('')).toBeNull()
        await expect(classifyInlays(world.run, [{ ref: '', oid: 'x', size: 1 }], presenceOf(world.push))).rejects.toThrow(RangeError)
    })
})

describe('side classes (S4a-INVREF, S4a-SIDEIDS; guard; mutants MA17, MA18, MA41)', () => {
    const oidOfByte = (byte: number): Uint8Array => new Uint8Array(32).fill(byte)
    const local = (differing: readonly string[], unreadable: readonly string[] = []): LocalSide[] =>
        SYNCED_SIDE_IDS.map(id => ({
            id, oid: differing.includes(id) ? oidOfByte(9) : oidOfByte(1), unreadable: unreadable.includes(id),
        }))
    const targets = (...ids: string[]): TargetItem[] => ids.map(ref => ({ ref, oid: text(oidOfByte(1)), size: null }))

    test('two sides at one oid: only the one that differs locally is replacing', () => {
        const out = classifySides(targets('side.iris', 'side.hypa-vector'), local(['side.hypa-vector']))
        expect(out.sides.map(item => [item.ref, item.cls, item.preOid])).toEqual([
            ['side.iris', 'equal', null], ['side.hypa-vector', 'replacing', text(oidOfByte(9))],
        ])
        expect(out.ignored).toBe(0)
    })

    test('an unreadable local side is replacing with a null preOid', () => {
        const out = classifySides(targets('side.iris'), local([], ['side.iris']))
        expect(out.sides).toMatchObject([{ ref: 'side.iris', cls: 'replacing', preOid: null }])
    })

    test('ids outside the synced list are ignored and counted, never classified', () => {
        const out = classifySides(targets('ui-prefs', 'plugin-permissions', 'side.iris', 'unknown-side'), local([]))
        expect(out.sides.map(item => item.ref)).toEqual(['side.iris'])
        expect(out.ignored).toBe(3)
    })

    test('pre.sides gives every synced side its oid text or unreadable', () => {
        const sides = preSidesOf(local(['side.iris'], ['side.google-search']))
        expect(Object.keys(sides).sort()).toEqual([...SYNCED_SIDE_IDS].sort())
        expect(sides['side.iris']).toBe(text(oidOfByte(9)))
        expect(sides['side.google-search']).toBe('unreadable')
    })
})

describe('the class net (MA22; guard)', () => {
    test('a ref without an outcome, a ref with two and a count that differs are not one class each', () => {
        const refs = [{ ref: 'a' }, { ref: 'b' }]
        expect(oneClassEach(refs, [{ ref: 'a' }, { ref: 'b' }])).toBe(true)
        expect(oneClassEach(refs, [{ ref: 'a' }])).toBe(false)
        expect(oneClassEach(refs, [{ ref: 'a' }, { ref: 'a' }])).toBe(false)
        expect(oneClassEach(refs, [{ ref: 'a' }, { ref: 'a' }, { ref: 'b' }])).toBe(false)
        expect(oneClassEach([{ ref: 'a' }, { ref: 'a' }], [{ ref: 'a' }, { ref: 'a' }])).toBe(false)
        expect(oneClassEach(refs, [{ ref: 'a' }, { ref: 'b' }, { ref: 'c' }])).toBe(false)
    })
})

describe('this PC\'s values for what the target left out (S4a-A1C6; guard; mutants MA16, MA17, MA44)', () => {
    test('an omitted asset and inlay present here but unreferenced are recorded at their local oids; the rest are null; units are not recorded', async () => {
        const world = await pushed()
        const unreferenced = hashName(bytesOfText('only here'))
        world.push.native.assets.set(unreferenced, bytesOfText('only here'))
        await addInlay(world.push, 'only-here.png', 'only here body')
        const listing = await world.push.deps.assets.listSized()
        const inlayIds = new Set(await world.push.deps.inlays.ids())
        const sides = preSidesOf(SYNCED_SIDE_IDS.map(id => ({ id, oid: new Uint8Array(32).fill(2), unreadable: id === 'side.iris' })))
        const literalOid = text((await world.push.native.hashAssets(world.run.token, [{ literal: true, oid: new Uint8Array(32), key: LITERAL_KEY }]))[0].oid)
        const result = await preOmittedOf(world.run, {
            omitted: [
                { kind: 'asset', ref: unreferenced, reason: 'changed' },
                { kind: 'asset', ref: LITERAL_KEY, reason: 'unreadable' },
                { kind: 'asset', ref: 'assets/not-here.png', reason: 'too-large' },
                { kind: 'inlay', ref: 'only-here.png', reason: 'changed' },
                { kind: 'inlay', ref: 'not-listed.png', reason: 'unreadable' },
                { kind: 'unit', ref: 'taskPresets[0]', reason: 'changed' },
                { kind: 'side', ref: 'side.google-search', reason: 'changed' },
                { kind: 'side', ref: 'side.iris', reason: 'unreadable' },
                { kind: 'side', ref: 'ui-prefs', reason: 'changed' },
                { kind: 'asset', ref: LITERAL_KEY, reason: 'unreadable' },
            ],
            listing, inlayIds, sides,
            targetSideIds: new Set(SYNCED_SIDE_IDS.filter(id => id !== 'side.mcp-tool-calls' && id !== 'side.iris' && id !== 'side.google-search')),
        })
        const nameOid = text(assetOidFromName(world.run.kId, unreferenced) as Uint8Array)
        const inlayOid = (await classifyInlays(world.run, [{ ref: 'only-here.png', oid: 'x', size: 1 }], presenceOf(world.push)))[0].preOid
        expect(inlayOid).not.toBeNull()
        expect(result.omitted).toEqual([
            { kind: 'asset', ref: unreferenced, oid: nameOid },
            { kind: 'asset', ref: LITERAL_KEY, oid: literalOid },
            { kind: 'asset', ref: 'assets/not-here.png', oid: null },
            { kind: 'inlay', ref: 'only-here.png', oid: inlayOid },
            { kind: 'inlay', ref: 'not-listed.png', oid: null },
            { kind: 'side', ref: 'side.google-search', oid: text(new Uint8Array(32).fill(2)) },
            { kind: 'side', ref: 'side.iris', oid: null },
            { kind: 'side', ref: 'side.mcp-tool-calls', oid: text(new Uint8Array(32).fill(2)) },
        ])
        expect(result.ignored).toBe(1)
    })

    test('a literal omitted key that cannot be hashed is null', async () => {
        const world = await pushed()
        world.push.native.assets.delete(LITERAL_KEY)
        const result = await preOmittedOf(world.run, {
            omitted: [{ kind: 'asset', ref: LITERAL_KEY, reason: 'unreadable' }],
            listing: [{ key: LITERAL_KEY, size: 3 }], inlayIds: new Set(), sides: {}, targetSideIds: new Set(SYNCED_SIDE_IDS),
        })
        expect(result.omitted).toEqual([{ kind: 'asset', ref: LITERAL_KEY, oid: null }])
    })
})
