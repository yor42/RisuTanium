// @vitest-environment node
/**
 * The pull's commit and replacing phase (b0 to b9 with the two durability flushes) over the recording fake: B pushes the
 * target with the real push, this PC (A) pulls it into its own real store2 profile and inlay store; the platform side
 * (hold, guarded committer, reload) is injected. Synthetic data only.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { classifyCommitRead } from 'src/ts/storage/store2/commitKey'
import type { Committer, CommitResult } from 'src/ts/storage/store2/commit'
import { keyOfTail, UNIT_TYPE, type CommitKey } from 'src/ts/storage/store2/format'
import { rowId } from 'src/ts/storage/store2/rtb/rows'
import { damagedFrame, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { clearLandedPageForTests, pageHoldsLandedPull, pullCommitDepsOf } from '../pullCommit'
import type { PullDeps, PullResult, PullStop } from '../syncPull'
import { buildLocal } from '../syncPush'
import { NO_HELD } from '../heldSides'
import { id32ToText } from '../objectIds'
import { GOOGLE_SEARCH_STORE, IRIS_STORE, PLUGIN_PERMISSIONS_STORE, RESTORED_KEYS_STORE, UI_PREFS_KEYS } from '../../rtb/sideStoreConfig'
import { SyncNativeError } from '../syncNative'
import {
    LITERAL_BYTES, LITERAL_KEY, NAMED_BYTES, NAMED_KEY, PULL_INLAY_ID, addInlay, bytesOfText, peerCommit, pullWorld, type PullWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

/** One spy per approval-clear export a restore or import calls; a pull must never reach any of them. */
const approvalClears = vi.hoisted(() => ({
    toolGrants: vi.fn(async () => ({})),
    stdio: vi.fn(async () => ({})),
    folderConsent: vi.fn(async () => ({})),
    grantHistory: vi.fn(async () => ({})),
    scriptApprovals: vi.fn(async () => ({})),
    deviceConsent: vi.fn(async () => ({})),
}))
vi.mock('src/ts/process/mcp/toolGrants', () => ({ clearToolGrantsForRestore: approvalClears.toolGrants }))
vi.mock('src/ts/process/mcp/stdioApproval', () => ({ clearWorkspaceStdioApprovalsForRestore: approvalClears.stdio }))
vi.mock('src/ts/process/mcp/folder/folderConsent', () => ({ clearFolderConsentForRestore: approvalClears.folderConsent }))
vi.mock('src/ts/process/mcp/folder/folderGrantHistory', () => ({ clearGrantHistoryForRestore: approvalClears.grantHistory }))
vi.mock('src/ts/process/mcp/scriptApprovals', () => ({ clearScriptApprovalsForRestore: approvalClears.scriptApprovals }))
vi.mock('src/ts/drive/deviceConsentClear', () => ({ clearDeviceConsentForImport: approvalClears.deviceConsent }))

afterEach(() => {
    clearLandedPageForTests()
    for (const spy of Object.values(approvalClears)) {
        spy.mockClear()
    }
})

const OTHER_LITERAL = Uint8Array.from(LITERAL_BYTES, byte => byte ^ 1)

function stopOf(result: PullResult): PullStop {
    if (result.kind !== 'stopped') {
        throw new Error(`Expected a stop, got ${result.kind}`)
    }
    return result.stop
}

function pulledOf(result: PullResult): Extract<PullResult, { kind: 'pulled' }> {
    if (result.kind !== 'pulled') {
        throw new Error(`Expected a pulled result, got ${result.kind}${result.kind === 'stopped' ? ` ${JSON.stringify(result.stop)}` : ''}`)
    }
    return result
}

async function commitSeq(world: PullWorld): Promise<number> {
    const read = classifyCommitRead(await world.a.backend.readCommit())
    if (read.status !== 'parsed') {
        throw new Error('The commit key is not parsed.')
    }
    return read.value.seq
}

const pendingOf = (world: PullWorld) => world.native.record?.pending ?? null

/** This PC's state and portable manifest as a push would build them now. */
async function localBuild(world: PullWorld): Promise<{ state: string, manifest: string }> {
    const { native } = world
    const { token } = await native.sessionOpen(world.a.kId, new Uint8Array(32), native.folderId)
    try {
        const build = await buildLocal({ deps: world.a.deps, native, token, kId: world.a.kId }, null, new Set(), NO_HELD)
        return { state: build.state, manifest: id32ToText(build.portable.manifestOid) }
    } finally {
        await native.sessionClose(token)
    }
}

function answering(committer: Committer, result: CommitResult): Committer {
    return { ...committer, commit: async () => result }
}

const REFUSED = (reason: string): CommitResult => ({ status: 'refused', reason, detail: `refused: ${reason}` } as unknown as CommitResult)

describe('S4-ONE and S4-EQ: one commit, and afterwards this PC digests to the base state', () => {
    test('a join pull commits once and lands the target as this PC\'s state', async () => {
        const world = await pullWorld()
        const before = await commitSeq(world)
        const done = pulledOf(await world.pull())
        expect(done.omittedUnits).toEqual([])
        expect(await commitSeq(world)).toBe(before + 1)
        expect(world.native.log.filter(name => name === 'pullCommitting')).toHaveLength(1)
        expect(world.native.assets.get(NAMED_KEY)).toEqual(NAMED_BYTES)
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
        const built = await localBuild(world)
        expect(built.manifest).toBe(world.root.manifest.oid)
        expect(world.native.record?.base).toMatchObject({ snapId: world.snapId, state: built.state })
        expect(world.native.record?.pending).toBeNull()
        expect(world.platform.events).toEqual(['acquire', 'finish', 'release:true'])
    })

    test.each([
        ['every asset held equal', { local: [[NAMED_KEY, NAMED_BYTES], [LITERAL_KEY, LITERAL_BYTES]] as const }],
        ['a literal asset held with another value', { local: [[LITERAL_KEY, OTHER_LITERAL]] as const }],
        ['an inlay held with another value', { targetInlay: 'target body', localInlay: 'local body' }],
    ])('%s', async (_name, spec) => {
        const world = await pullWorld(spec)
        pulledOf(await world.pull())
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
        const built = await localBuild(world)
        expect(world.native.record?.base?.state).toBe(built.state)
    })

    test('an asset the target left out is kept at the value held at the decision (C6)', async () => {
        const world = await pullWorld({ targetDrift: LITERAL_KEY, local: [[LITERAL_KEY, OTHER_LITERAL]] })
        pulledOf(await world.pull())
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(OTHER_LITERAL)
        const built = await localBuild(world)
        expect(world.native.record?.base?.state).toBe(built.state)
    })

    test('an omitted literal edited after the decision leaves the next state different from the base (S4b-A1)', async () => {
        const world = await pullWorld({ targetDrift: LITERAL_KEY, local: [[LITERAL_KEY, OTHER_LITERAL]] })
        let edited = false
        pulledOf(await world.pull({
            noteAndSettle: async () => {
                if (!edited) {
                    edited = true
                    world.native.assets.set(LITERAL_KEY, bytesOfText('edited while the pull ran'))
                }
            },
        }))
        const built = await localBuild(world)
        expect(world.native.record?.base?.state).not.toBe(built.state)
    })
})

describe('the durable order and the two flushes', () => {
    test('W1 before N16, the commit before N18, W2 after the writes and before N21', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        pulledOf(await world.pull())
        const log = world.native.log
        const flush1 = log.indexOf('pullFlush')
        const committing = log.indexOf('pullCommitting')
        const landed = log.indexOf('pullLanded')
        const flush2 = log.indexOf('pullFlush', landed)
        const advance = log.indexOf('pullAdvance')
        expect(flush1).toBeGreaterThan(-1)
        expect(flush1).toBeLessThan(committing)
        expect(committing).toBeLessThan(landed)
        expect(landed).toBeLessThan(flush2)
        expect(flush2).toBeLessThan(advance)
    })

    test('a file W1 cannot flush stops `flush-failed`: no N16, nothing held, the pull stays pending', async () => {
        const world = await pullWorld()
        world.native.failSyncs.add(`f:${NAMED_KEY}`)
        const before = await commitSeq(world)
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('flush-failed')
        expect(world.native.log).not.toContain('pullCommitting')
        expect(world.platform.events).toEqual([])
        expect(await commitSeq(world)).toBe(before)
    })

    test('a replacing file W2 cannot flush is a failed item with cause `flush`: no N21, the hold kept', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        world.native.failSyncs.add(`f:${LITERAL_KEY}`)
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('replace-failed')
        expect(stop.items).toEqual([{ kind: 'asset', ref: LITERAL_KEY, state: 'failed', cause: 'flush' }])
        expect(world.native.log).not.toContain('pullAdvance')
        expect(world.platform.events).toEqual(['acquire'])
        expect(pageHoldsLandedPull()).toBe(true)
        clearLandedPageForTests()
    })
})

describe('b3: what the decision rested on is checked again under the hold', () => {
    test('a save between the flush and the hold moves the commit key: `saved`, nothing replaced', async () => {
        const world = await pullWorld()
        world.platform.beforeHold = async () => { await peerCommit(world) }
        const before = await commitSeq(world)
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('saved')
        expect(await commitSeq(world)).toBe(before + 1)
        expect(world.platform.events).toEqual(['acquire', 'release:false'])
        expect(world.native.log).not.toContain('pullCommitting')
    })

    test.each([['refused'], ['declined']] as const)('a hold the platform %s stops `busy` with no N16 and nothing replaced', async kind => {
        const world = await pullWorld()
        const stop = stopOf(await world.pull({ acquireHold: async () => ({ kind }) }))
        expect(stop.code).toBe('busy')
        expect(world.native.log).not.toContain('pullCommitting')
        expect(pendingOf(world)).not.toBeNull()
    })

    test('a declined unsaved-edits question commits nothing', async () => {
        const world = await pullWorld()
        world.platform.guard = false
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('guard-declined')
        expect(world.native.log).not.toContain('pullCommitting')
        expect(world.platform.events).toEqual(['acquire', 'release:false'])
    })

    test('a replacing literal asset saved between the decision and the hold is `changed`, named: nothing committed, the lock released', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        world.platform.beforeHold = async () => { world.native.assets.set(LITERAL_KEY, bytesOfText('saved while the hold was taken')) }
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('changed')
        expect(stop.refs).toEqual([`asset:${LITERAL_KEY}`])
        expect(world.native.log).not.toContain('pullCommitting')
        expect(world.platform.events).toEqual(['acquire', 'release:false'])
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(bytesOfText('saved while the hold was taken'))
    })

    test('a replacing inlay saved between the decision and the hold is `changed`, named', async () => {
        const world = await pullWorld({ targetInlay: 'target body', localInlay: 'local body' })
        world.platform.beforeHold = async () => { await addInlay(world.a, PULL_INLAY_ID, 'saved while the hold was taken') }
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('changed')
        expect(stop.refs).toEqual([`inlay:${PULL_INLAY_ID}`])
        expect(world.native.log).not.toContain('pullCommitting')
        expect(world.platform.events).toEqual(['acquire', 'release:false'])
    })

    test('a synced side changed between the decision and the hold is `changed`, named', async () => {
        const world = await pullWorld()
        world.platform.beforeHold = async () => { world.a.sides.forage(IRIS_STORE).data.set('k', { v: 'x' }) }
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('changed')
        expect(world.native.log).not.toContain('pullCommitting')
        expect(world.platform.events).toEqual(['acquire', 'release:false'])
    })
})

describe('T22: how the commit ended decides whether the hold and the record stay', () => {
    test.each([
        ['conflict', { status: 'conflict' } as unknown as CommitResult],
        ['unknown', { status: 'unknown' } as unknown as CommitResult],
        ['failed', { status: 'failed' } as unknown as CommitResult],
        ['abandoned', { status: 'abandoned' } as unknown as CommitResult],
    ])('%s: `unconfirmed`, `committing` and the hold kept', async (_name, result) => {
        const world = await pullWorld()
        const stop = stopOf(await world.pull({ committer: answering(world.deps.committer as Committer, result) }))
        expect(stop.code).toBe('unconfirmed')
        expect(world.platform.events).toEqual(['acquire'])
        expect(pendingOf(world)).toMatchObject({ committing: true })
        expect(world.native.log).not.toContain('pullUncommit')
        expect(world.native.log).not.toContain('pullLanded')
        expect(pageHoldsLandedPull()).toBe(true)
        clearLandedPageForTests()
    })

    test('a commit not known flushed lands nothing', async () => {
        const world = await pullWorld()
        world.platform.durable = false
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('unconfirmed')
        expect(world.native.log).not.toContain('pullLanded')
        clearLandedPageForTests()
    })

    test.each([
        ['base-unnamed', 'saved'],
        ['marker-present', 'refused'],
    ])('a refusal for %s is definite: N17, the hold released, stop `%s`', async (reason, code) => {
        const world = await pullWorld()
        const stop = stopOf(await world.pull({ committer: answering(world.deps.committer as Committer, REFUSED(reason)) }))
        expect(stop.code).toBe(code)
        expect(world.platform.events).toEqual(['acquire', 'release:false'])
        expect(world.native.log).toContain('pullUncommit')
        expect(pageHoldsLandedPull()).toBe(false)
    })

    test('the busy guard\'s refusal at the flip is definite', async () => {
        const world = await pullWorld()
        world.platform.busy = true
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('busy')
        expect(world.platform.events).toEqual(['acquire', 'release:false'])
    })
})

describe('b0: a page that holds a landed pull refuses another pull at once', () => {
    test('after an unconfirmed commit the next pull stops `restart`', async () => {
        const world = await pullWorld()
        world.platform.durable = false
        expect(stopOf(await world.pull()).code).toBe('unconfirmed')
        world.native.log.length = 0
        let flushes = 0
        expect(stopOf(await world.pull({ flush: async () => { flushes++ } })).code).toBe('restart')
        expect(world.native.log).toEqual([])
        // The refusal comes before the page's flush: a flush in a landed page would wait behind the closed write lock.
        expect(flushes).toBe(0)
        clearLandedPageForTests()
    })
})

describe('b7: the replacing items are written from the stage after the commit', () => {
    test('a failed asset write is a failed item, nothing advances', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        world.hooks.failKey = key => key === LITERAL_KEY
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('replace-failed')
        expect(stop.items).toEqual([{ kind: 'asset', ref: LITERAL_KEY, state: 'failed', cause: 'write' }])
        expect(world.native.log).not.toContain('pullAdvance')
        clearLandedPageForTests()
    })

    test('a replacing asset is noted, then written through a writer opened on its key and finished with no final key (S4-NOTE, S4-LITERAL)', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        pulledOf(await world.pull())
        const ops = world.ops.filter(op => op.endsWith(LITERAL_KEY) && !op.startsWith('native:'))
        expect(ops).toEqual([`note:${LITERAL_KEY}`, `store:open:${LITERAL_KEY}`, `store:finish:${LITERAL_KEY}`])
    })

    test('a side that differs is restored from the stage after N19 names it', async () => {
        const world = await pullWorld()
        world.a.sides.forage(IRIS_STORE).data.set('k', { v: 'x' })
        pulledOf(await world.pull())
        const log = world.native.log
        expect(log.indexOf('pullSideStarted')).toBeGreaterThan(log.indexOf('pullLanded'))
    })

    test('a replaced side leaves this PC digesting to the recorded base state, with the side at the target value (S4-EQ)', async () => {
        const world = await pullWorld({ targetSides: sides => { sides.forage(IRIS_STORE).data.set('k', { v: 'target' }) } })
        world.a.sides.forage(IRIS_STORE).data.set('k', { v: 'local' })
        pulledOf(await world.pull())
        expect(world.a.sides.forage(IRIS_STORE).data.get('k')).toEqual({ v: 'target' })
        const built = await localBuild(world)
        expect(world.native.record?.base?.state).toBe(built.state)
    })
})

describe('S4-SIDES and S4-GRANTS (post-commit half): device-local sides and the approval stores are never written by a pull', () => {
    test('a whole pull that replaces a synced side leaves every device-local store byte-identical and calls no approval clear', async () => {
        const world = await pullWorld({ targetSides: sides => { sides.forage(IRIS_STORE).data.set('k', { v: 'target' }) } })
        const { sides } = world.a
        world.a.sides.forage(IRIS_STORE).data.set('k', { v: 'local' })
        sides.forage(PLUGIN_PERMISSIONS_STORE).data.set('plugin', { granted: ['network'] })
        sides.forage(RESTORED_KEYS_STORE).data.set('key', { restored: true })
        sides.storage.data.set(UI_PREFS_KEYS[0], 'a local preference')
        const deviceLocal = (): string => JSON.stringify([
            [PLUGIN_PERMISSIONS_STORE, RESTORED_KEYS_STORE].map(config => [...sides.forage(config).data]),
            [...sides.storage.data],
        ])
        const before = deviceLocal()
        pulledOf(await world.pull())
        expect(deviceLocal()).toBe(before)
        expect(world.a.sides.forage(IRIS_STORE).data.get('k')).toEqual({ v: 'target' })
        const log = world.native.log
        expect(log.indexOf('pullSideStarted')).toBeGreaterThan(log.indexOf('pullLanded'))
        expect(log.indexOf('pullAdvance')).toBeGreaterThan(log.indexOf('pullSideStarted'))
        const names = [PLUGIN_PERMISSIONS_STORE, RESTORED_KEYS_STORE].map(config => `${config.name}/${config.storeName ?? 'keyvaluepairs'}`)
        expect(sides.opened.filter(name => names.includes(name))).toEqual([])
        expect(Object.fromEntries(Object.entries(approvalClears).map(([name, spy]) => [name, spy.mock.calls.length]))).toEqual({
            toolGrants: 0, stdio: 0, folderConsent: 0, grantHistory: 0, scriptApprovals: 0, deviceConsent: 0,
        })
    })

    test('no non-test module under drive/sync imports an approval-clear module', () => {
        const root = fileURLToPath(new URL('..', import.meta.url))
        const sources: string[] = []
        const walk = (dir: string): void => {
            for (const entry of readdirSync(dir, { withFileTypes: true })) {
                if (entry.isDirectory()) {
                    if (entry.name !== 'tests') {
                        walk(join(dir, entry.name))
                    }
                } else if (/\.(ts|svelte)$/.test(entry.name)) {
                    sources.push(join(dir, entry.name))
                }
            }
        }
        walk(root)
        expect(sources.length).toBeGreaterThan(10)
        const specifier = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g
        const forbidden = /(?:^|\/)(?:deviceConsentClear|scriptApprovals|stdioApproval|toolGrants|folderConsent|folderGrantHistory)(?:\.[a-z]+)?$/
        const offenders = sources.flatMap(file => {
            const text = readFileSync(file, 'utf8')
            return [...text.matchAll(specifier)].map(match => match[1]).filter(path => forbidden.test(path)).map(path => `${relative(root, file)} -> ${path}`)
        })
        expect(offenders).toEqual([])
    })
})

// ---------------------------------------------------------------- stage and step helpers

type Stage = NonNullable<ReturnType<PullWorld['native']['stageDirs']['get']>>
const KIND_LEAF = 1
const KIND_PARENT = 2

const stageOf = (world: PullWorld): Stage => world.native.stageDirs.get(world.snapId) as Stage

function flipLast(bytes: Uint8Array): Uint8Array {
    const copy = bytes.slice()
    copy[copy.length - 1] ^= 0xff
    return copy
}

/** Runs `act` once, at the first read of the current manifest after the pending pull exists: where b1 starts and the stage is whole. */
function atPlan(world: PullWorld, act: () => void): Partial<PullDeps> {
    const { backend } = world.a
    let done = false
    return {
        backend: {
            ...backend,
            readUnits: async keys => {
                if (!done && world.native.log.includes('pullBegin')) {
                    done = true
                    act()
                }
                return await backend.readUnits(keys)
            },
        },
    }
}

/** Runs `act` at the start of the first native call named `name`, after the earlier recorder. */
function onNative(world: PullWorld, name: string, act: () => void): void {
    const previous = world.native.onCall
    let done = false
    world.native.onCall = called => {
        previous?.(called)
        if (called === name && !done) {
            done = true
            act()
        }
    }
}

function stagedOidOf(world: PullWorld, bytes: Uint8Array): string {
    for (const [oid, held] of stageOf(world)) {
        if (held.plain.length === bytes.length && held.plain.every((byte, index) => byte === bytes[index])) {
            return oid
        }
    }
    throw new Error('The stage holds no object with these bytes.')
}

const damagedTaskPreset = (profile: RtbWorld): ReadonlyMap<string, Uint8Array | null> => {
    const tail = [...(profile.refsByRow.get(rowId({ type: UNIT_TYPE.manifest, path: 'fixed.taskPresets[]' })) ?? [])][0]
    const key = keyOfTail(tail)
    return new Map([[key, damagedFrame(profile.store.get(key) as Uint8Array)]])
}

describe('S4-OMITPULL and the unit arm of S4-EQ (MC-15730): units the target left out are not restored', () => {
    test('a target that left a damaged unit out is committed as it is and the result names the unit', async () => {
        const world = await pullWorld({ targetReplace: damagedTaskPreset })
        const done = pulledOf(await world.pull())
        expect(done.omittedUnits).toHaveLength(1)
        expect(done.omittedUnits[0]).toMatchObject({ kind: 'unit', reason: 'unreadable' })
        const built = await localBuild(world)
        expect(built.manifest).toBe(world.root.manifest.oid)
        expect(world.native.record?.base).toMatchObject({ state: built.state })
    })

    test('a target that left nothing out names no unit', async () => {
        const world = await pullWorld()
        expect(pulledOf(await world.pull()).omittedUnits).toEqual([])
    })
})

describe('S4b-B2: every staged leaf passes its full frame check, and every parent parses, before the hold', () => {
    const plain = (world: PullWorld, kind: number): [string, Uint8Array][] => [...world.native.objects]
        .filter(([, held]) => held.kind === kind && held.plain.length > 64)
        .map(([oid, held]) => [oid, held.plain])

    test('a leaf above the read cap with a flipped byte stops `damaged` before the hold, and the pull stays pending', async () => {
        const world = await pullWorld()
        for (const [oid, bytes] of plain(world, KIND_LEAF)) {
            world.native.objects.get(oid)!.plain = flipLast(bytes)
        }
        const stop = stopOf(await world.pull({ readObjectCap: 64 }))
        expect(stop).toMatchObject({ code: 'damaged', detail: 'invalid' })
        expect(world.native.log).not.toContain('pullCommitting')
        expect(world.platform.events).toEqual([])
        expect(pendingOf(world)).not.toBeNull()
        expect(world.native.stageDirs.has(world.snapId)).toBe(true)
    })

    test('a staged parent that does not parse stops `damaged` before the hold', async () => {
        const world = await pullWorld()
        const overrides = atPlan(world, () => {
            const stage = stageOf(world)
            const [oid, held] = [...stage].find(([name, entry]) => entry.kind === KIND_PARENT && name !== world.root.manifest.oid) as [string, Stage extends Map<string, infer V> ? V : never]
            stage.set(oid, { ...held, plain: flipLast(held.plain) })
        })
        const stop = stopOf(await world.pull(overrides))
        expect(stop).toMatchObject({ code: 'damaged', detail: 'invalid' })
        expect(world.native.log).not.toContain('pullCommitting')
        expect(world.platform.events).toEqual([])
    })

    test('a staged manifest that does not parse stops `damaged` before the hold', async () => {
        const world = await pullWorld()
        const overrides = atPlan(world, () => {
            const stage = stageOf(world)
            const held = stage.get(world.root.manifest.oid) as Stage extends Map<string, infer V> ? V : never
            stage.set(world.root.manifest.oid, { ...held, plain: flipLast(held.plain) })
        })
        const stop = stopOf(await world.pull(overrides))
        expect(stop).toMatchObject({ code: 'damaged', detail: 'invalid' })
        expect(world.native.log).not.toContain('pullCommitting')
    })
})

describe('S4b-STAGEPLAN (T20): a staged object b1 cannot read stops `io` naming it, with the pending pull and the stage kept', () => {
    test.each([
        ['missing', (world: PullWorld, oid: string) => { stageOf(world).delete(oid) }],
        ['damaged', (world: PullWorld, oid: string) => { world.native.stageDamaged.add(`${world.snapId}:${oid}:0`) }],
        ['io', (world: PullWorld) => { world.native.failAt('stageRead', 'io') }],
    ])('the manifest is %s', async (_name, damage) => {
        const world = await pullWorld()
        const oid = world.root.manifest.oid
        const stop = stopOf(await world.pull(atPlan(world, () => { damage(world, oid) })))
        expect(stop).toMatchObject({ code: 'io', ref: oid })
        expect(world.native.log).not.toContain('pullCommitting')
        expect(world.platform.events).toEqual([])
        expect(pendingOf(world)).not.toBeNull()
        expect(world.native.stageDirs.has(world.snapId)).toBe(true)
    })

    test('a staged leaf that went missing is named by its oid', async () => {
        const world = await pullWorld()
        let named = ''
        const stop = stopOf(await world.pull(atPlan(world, () => {
            const stage = stageOf(world)
            named = [...stage].find(([, held]) => held.kind === KIND_LEAF)![0]
            stage.delete(named)
        })))
        expect(stop).toMatchObject({ code: 'io', ref: named })
    })
})

describe('S4b-STAGEPOST (T20b): a staged copy b7 cannot read is a failed item with cause `io`, not counted in a first run', () => {
    test.each([
        ['missing', (world: PullWorld, oid: string) => { stageOf(world).delete(oid) }],
        ['damaged', (world: PullWorld, oid: string) => { world.native.stageDamaged.add(`${world.snapId}:${oid}:0`) }],
        ['io', (world: PullWorld) => { world.native.failAt('stageRead', 'io') }],
    ])('the replacing asset is %s', async (_name, damage) => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        onNative(world, 'pullLanded', () => { damage(world, stagedOidOf(world, LITERAL_BYTES)) })
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('io')
        expect(stop.items).toEqual([{ kind: 'asset', ref: LITERAL_KEY, state: 'failed', cause: 'io' }])
        expect(world.native.log).not.toContain('pullAdvance')
        expect(world.native.log).not.toContain('pullItemFailed')
        expect(world.platform.events).toEqual(['acquire'])
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(OTHER_LITERAL)
        expect(pageHoldsLandedPull()).toBe(true)
    })
})

describe('S4b-LANDEDPAGE: a page that kept a hold for a landed pull refuses another pull', () => {
    test('after replace-failed the next pull stops `restart` and touches nothing', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        world.hooks.failKey = key => key === LITERAL_KEY
        expect(stopOf(await world.pull()).code).toBe('replace-failed')
        world.native.log.length = 0
        expect(stopOf(await world.pull()).code).toBe('restart')
        expect(world.native.log).toEqual([])
    })

    test('a definite stop leaves the page free: the next pull meets the pending pull, not the landed-page refusal', async () => {
        const world = await pullWorld()
        world.platform.guard = false
        expect(stopOf(await world.pull()).code).toBe('guard-declined')
        expect(pageHoldsLandedPull()).toBe(false)
        expect(stopOf(await world.pull()).code).toBe('pull-pending')
    })

    test('an inlay edited after the hold was granted is skipped, not overwritten, and ends `replace-failed`', async () => {
        const world = await pullWorld({ targetInlay: 'target body', localInlay: 'local body' })
        world.platform.events.length = 0
        const stop = stopOf(await world.pull({
            commitDurable: async () => {
                await addInlay(world.a, PULL_INLAY_ID, 'edited at the last moment')
                return true
            },
        }))
        expect(stop.code).toBe('replace-failed')
        expect(stop.items).toEqual([{ kind: 'inlay', ref: PULL_INLAY_ID, state: 'skipped' }])
        expect(world.native.log).not.toContain('pullAdvance')
        expect(pageHoldsLandedPull()).toBe(true)
    })
})

// ---------------------------------------------------------------- b7 sides: T24

const BIG_SIDE = 'x'.repeat(200)

/** A target whose iris store holds a value this PC lacks, so `side.iris` is a replacing item. */
const sideWorld = (extra: { readonly google?: boolean } = {}) => pullWorld({
    targetSides: sides => { sides.forage(IRIS_STORE).data.set('t', { v: BIG_SIDE }) },
}).then(world => {
    if (extra.google === true) {
        world.a.sides.forage(GOOGLE_SEARCH_STORE).data.set('k', { v: 'local' })
    }
    return world
})

/** `text` as the staged plaintext of the same length: blank lines pad it, and a section skips blank lines. */
const paddedTo = (text: string, length: number): Uint8Array => bytesOfText(text.padEnd(length - 1, '\n') + '\n')

const sideOidOf = (world: PullWorld): string => [...stageOf(world)].find(([, held]) => held.kind === 5 && held.plain.length > 200)![0]

/** Installed before the pull: runs `act` when, after N18, the `n`-th chunk of the staged iris section is read. */
function atSideRead(world: PullWorld, n: number, act: () => void): void {
    const inner = world.native.stageRead.bind(world.native)
    let calls = 0
    world.native.stageRead = async (token, snapId, oid, chunk, plainLen) => {
        if (world.native.log.includes('pullLanded') && id32ToText(oid) === sideOidOf(world)) {
            calls++
            if (calls === n) {
                act()
            }
        }
        return await inner(token, snapId, oid, chunk, plainLen)
    }
}

describe('S4b-SIDERESULT (T24): a side that does not restore whole is a failed item, and the loop ends there', () => {
    const failedSide = (cause: 'io' | 'write') => [{ kind: 'side', ref: 'side.iris', state: 'failed', cause }]

    test('a side that restores whole is written from the stage', async () => {
        const world = await sideWorld()
        pulledOf(await world.pull())
        expect(world.a.sides.forage(IRIS_STORE).data.get('t')).toEqual({ v: BIG_SIDE })
    })

    test('write-failed at the clear (MB46d)', async () => {
        const world = await sideWorld()
        world.a.sides.forage(IRIS_STORE).failClear = true
        const stop = stopOf(await world.pull())
        expect(stop).toMatchObject({ code: 'replace-failed', items: failedSide('write') })
        expect(world.native.log).not.toContain('pullAdvance')
    })

    test('write-failed at a write (MB46e)', async () => {
        const world = await sideWorld()
        world.a.sides.forage(IRIS_STORE).setItem = async () => { throw new Error('the store cannot write') }
        const stop = stopOf(await world.pull())
        expect(stop).toMatchObject({ code: 'replace-failed', items: failedSide('write') })
    })

    test('malformed: a staged section that is not lines (MB46b)', async () => {
        const world = await sideWorld()
        onNative(world, 'pullLanded', () => {
            const oid = sideOidOf(world)
            stageOf(world).set(oid, { kind: 5, plain: paddedTo('this is not a line', stageOf(world).get(oid)!.plain.length) })
        })
        const stop = stopOf(await world.pull())
        expect(stop).toMatchObject({ code: 'replace-failed', items: failedSide('write') })
        expect(world.a.sides.forage(IRIS_STORE).data.has('t')).toBe(false)
    })

    test('changed: the section holds fewer lines the second time it is read (MB46c)', async () => {
        const world = await sideWorld()
        atSideRead(world, 2, () => {
            const oid = sideOidOf(world)
            stageOf(world).set(oid, { kind: 5, plain: paddedTo('', stageOf(world).get(oid)!.plain.length) })
        })
        const stop = stopOf(await world.pull())
        expect(stop).toMatchObject({ code: 'replace-failed', items: failedSide('write') })
    })

    test('ok with a skipped line is a failed item (MB46a)', async () => {
        const world = await sideWorld()
        onNative(world, 'pullLanded', () => {
            const oid = sideOidOf(world)
            stageOf(world).set(oid, { kind: 5, plain: paddedTo('{"k":"t","t":"future-tag","b":""}', stageOf(world).get(oid)!.plain.length) })
        })
        const stop = stopOf(await world.pull())
        expect(stop).toMatchObject({ code: 'replace-failed', items: failedSide('write') })
    })

    test('a staged section that cannot be read is a failed item with cause `io` and stops `io` (MB46f)', async () => {
        const world = await sideWorld()
        onNative(world, 'pullLanded', () => { world.native.stageDamaged.add(`${world.snapId}:${sideOidOf(world)}:0`) })
        const stop = stopOf(await world.pull())
        expect(stop).toMatchObject({ code: 'io', items: failedSide('io') })
    })

    test('a throw while a side is being restored is a failed item, not `internal` (MB46g)', async () => {
        const world = await sideWorld()
        world.native.pullSideStarted = async () => { throw new Error('the record cannot name the side') }
        const stop = stopOf(await world.pull())
        expect(stop).toMatchObject({ code: 'replace-failed', items: failedSide('write') })
        expect(world.a.sides.forage(IRIS_STORE).data.has('t')).toBe(false)
    })

    test('a side store that cannot even be opened ends in a failed clear, not a crash', async () => {
        const world = await sideWorld()
        const stop = stopOf(await world.pull({
            sideBackends: {
                ...world.a.sides.backends,
                forage: config => {
                    if (world.native.log.includes('pullSideStarted')) {
                        throw new Error('the side store cannot be opened')
                    }
                    return world.a.sides.backends.forage(config)
                },
            },
        }))
        expect(stop).toMatchObject({ code: 'replace-failed', items: failedSide('write') })
    })

    test('the side after a failed one is not started: it is listed `not-started` and N19 is not asked for it', async () => {
        const world = await sideWorld({ google: true })
        world.a.sides.forage(IRIS_STORE).failClear = true
        const stop = stopOf(await world.pull())
        expect(stop.items).toEqual([
            ...failedSide('write'),
            { kind: 'side', ref: 'side.google-search', state: 'not-started' },
        ])
        expect(world.native.log.filter(name => name === 'pullSideStarted')).toHaveLength(1)
        expect(world.a.sides.forage(GOOGLE_SEARCH_STORE).data.get('k')).toEqual({ v: 'local' })
    })
})

// ---------------------------------------------------------------- T29: throws

/** The hold the platform grants, with its guard replaced. */
function guardedBy(world: PullWorld, check: () => Promise<boolean>): Partial<PullDeps> {
    return {
        acquireHold: async busy => {
            const acquired = await world.deps.acquireHold!(busy)
            return acquired.kind === 'held' ? { kind: 'held', hold: { ...acquired.hold, guard: { check } } } : acquired
        },
    }
}

const BOOM = new Error('an unexpected failure')

describe('S4b-THROWS (T29): a throw before the commit leaves no write and releases the hold; after it the hold stays', () => {
    const pendingKept = (world: PullWorld): void => {
        expect(pendingOf(world)).not.toBeNull()
        expect(pendingOf(world)).not.toMatchObject({ committing: true })
        expect(world.native.stageDirs.has(world.snapId)).toBe(true)
        expect(world.native.log).not.toContain('pullLanded')
    }

    test.each([
        ['readCommit', (world: PullWorld): Partial<PullDeps> => ({
            committer: { ...(world.deps.committer as Committer), readCommit: async () => { throw BOOM } },
        })],
        ['the asset listing of the re-check', (world: PullWorld): Partial<PullDeps> => ({
            assets: {
                listSized: async () => {
                    if (world.platform.events.includes('acquire')) {
                        throw BOOM
                    }
                    return await world.a.deps.assets.listSized()
                },
            },
        })],
        ['guard.check', (world: PullWorld): Partial<PullDeps> => guardedBy(world, async () => { throw BOOM })],
    ])('a throw at %s under the hold: `internal`, the hold released, the pull stays pending', async (_name, overrides) => {
        const world = await pullWorld()
        const stop = stopOf(await world.pull(overrides(world)))
        expect(stop.code).toBe('internal')
        expect(world.platform.events).toEqual(['acquire', 'release:false'])
        expect(world.native.log).not.toContain('pullCommitting')
        pendingKept(world)
        expect(pageHoldsLandedPull()).toBe(false)
    })

    test('a synced side store that cannot be opened for the re-hash under the hold counts as changed, not as a crash', async () => {
        const world = await pullWorld()
        const stop = stopOf(await world.pull({
            sideBackends: {
                ...world.a.sides.backends,
                forage: config => {
                    if (world.platform.events.includes('acquire')) {
                        throw BOOM
                    }
                    return world.a.sides.backends.forage(config)
                },
            },
        }))
        expect(world.platform.events).toEqual(['acquire', 'release:false'])
        expect(world.native.log).not.toContain('pullCommitting')
        expect(stop.code).toBe('changed')
        expect(stop.refs).toContain('side:side.iris')
        pendingKept(world)
    })

    test('N16 throwing a plain error: `internal`, the hold released, `committing` not recorded', async () => {
        const world = await pullWorld()
        world.native.pullCommitting = async () => { throw BOOM }
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('internal')
        expect(world.platform.events).toEqual(['acquire', 'release:false'])
        pendingKept(world)
    })

    test.each([
        ['stage_read', (world: PullWorld) => { world.native.stageRead = async () => { throw BOOM } }],
        ['the W1 flush', (world: PullWorld) => { world.native.pullFlush = async () => { throw BOOM } }],
    ])('a throw at %s before the hold: `internal`, nothing held', async (_name, install) => {
        const world = await pullWorld()
        install(world)
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('internal')
        expect(world.platform.events).toEqual([])
        expect(world.native.log).not.toContain('pullCommitting')
    })

    test.each([
        ['N18', (world: PullWorld) => { world.native.pullLanded = async () => { throw BOOM } }],
        ['the W2 flush', (world: PullWorld) => {
            const inner = world.native.pullFlush.bind(world.native)
            world.native.pullFlush = async (token, keys) => {
                if (world.native.log.includes('pullLanded')) {
                    throw BOOM
                }
                return await inner(token, keys)
            }
        }],
        ['N21', (world: PullWorld) => { world.native.pullAdvance = async () => { throw BOOM } }],
    ])('a throw at %s after the commit: `internal`, the hold kept, the base not advanced', async (_name, install) => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        install(world)
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('internal')
        expect(world.platform.events).toEqual(['acquire'])
        expect(world.native.record?.base ?? null).toBeNull()
        expect(pageHoldsLandedPull()).toBe(true)
    })

    test('a throw at the end of the pull, after the base advanced, keeps the hold closed', async () => {
        const world = await pullWorld()
        const stop = stopOf(await world.pull({ finishLanded: async () => { throw BOOM } }))
        expect(stop.code).toBe('internal')
        expect(world.platform.events).toEqual(['acquire'])
        expect(pageHoldsLandedPull()).toBe(true)
    })
})

// ---------------------------------------------------------------- T23: native codes

describe('S4b-NATIVEMAP (T23): a native failure maps to its stop code at each step', () => {
    test.each([
        ['io', 'io'],
        ['bad-request', 'internal'],
        ['busy', 'busy'],
        ['session-gone', 'session-gone'],
    ])('W1 answering %s stops `%s` with nothing held and no N16', async (code, expected) => {
        const world = await pullWorld()
        world.native.failAt('pullFlush', code)
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe(expected)
        expect(world.platform.events).toEqual([])
        expect(world.native.log).not.toContain('pullCommitting')
    })

    test.each([['io', 'io'], ['busy', 'busy'], ['session-gone', 'session-gone']])('N16 answering %s stops `%s`, the hold released', async (code, expected) => {
        const world = await pullWorld()
        world.native.failAt('pullCommitting', code)
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe(expected)
        expect(world.platform.events).toEqual(['acquire', 'release:false'])
        expect(pendingOf(world)).not.toMatchObject({ committing: true })
    })

    test('N17 failing after a definite refusal stops with its code and the hold still released', async () => {
        const world = await pullWorld()
        world.native.failAt('pullUncommit', 'io')
        const stop = stopOf(await world.pull({ committer: answering(world.deps.committer as Committer, REFUSED('marker-present')) }))
        expect(stop.code).toBe('io')
        expect(world.platform.events).toEqual(['acquire', 'release:false'])
    })

    test.each([['io'], ['busy']])('N18 answering %s after a durable commit is `unconfirmed`, the hold kept', async code => {
        const world = await pullWorld()
        world.native.failAt('pullLanded', code)
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('unconfirmed')
        expect(world.platform.events).toEqual(['acquire'])
        expect(pageHoldsLandedPull()).toBe(true)
    })

    test('the W2 flush answering io stops `io` with the hold kept and no N21', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        onNative(world, 'pullLanded', () => { world.native.failAt('pullFlush', 'io') })
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('io')
        expect(world.platform.events).toEqual(['acquire'])
        expect(world.native.log).not.toContain('pullAdvance')
    })

    test.each([['io'], ['internal']])('N21 answering %s stops with that code, the hold kept and the base not advanced', async code => {
        const world = await pullWorld()
        world.native.failAt('pullAdvance', code)
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe(code)
        expect(world.platform.events).toEqual(['acquire'])
        expect(world.native.record?.base ?? null).toBeNull()
        expect(pageHoldsLandedPull()).toBe(true)
    })
})

// ---------------------------------------------------------------- T22: the rest of the commit map

describe('S4b-COMMITMAP: what the commit reports decides landed or not', () => {
    // A committed outcome always carries the commit key it wrote; the landed mark is taken from it.
    const committed = (flushed: boolean | undefined, value: CommitKey): CommitResult => ({ status: 'committed', flushed, value } as unknown as CommitResult)

    test.each([
        [false, true, true],
        [undefined, true, true],
        [false, false, false],
        [undefined, false, false],
        [true, true, true],
    ])('committed with flushed %s and a re-flush answering %s: N18 written is %s', async (flushed, durable, landed) => {
        const world = await pullWorld()
        const asked: (boolean | undefined)[] = []
        const key = classifyCommitRead(await world.a.backend.readCommit())
        if (key.status !== 'parsed') {
            throw new Error('The world has no commit key.')
        }
        const stop = await world.pull({
            committer: answering(world.deps.committer as Committer, committed(flushed, key.value)),
            commitDurable: async answer => {
                asked.push(answer)
                return durable
            },
        })
        expect(asked).toEqual([flushed])
        expect(world.native.log.includes('pullLanded')).toBe(landed)
        if (!landed) {
            expect(stopOf(stop).code).toBe('unconfirmed')
            expect(world.platform.events).toEqual(['acquire'])
        }
    })

    test('a durability check that throws is not durable', async () => {
        const world = await pullWorld()
        const stop = stopOf(await world.pull({ commitDurable: async () => { throw BOOM } }))
        expect(stop.code).toBe('unconfirmed')
        expect(world.native.log).not.toContain('pullLanded')
    })

    test('a commit that throws something else is not known: `unconfirmed`, `committing` and the hold kept', async () => {
        const world = await pullWorld()
        const committer = { ...(world.deps.committer as Committer), commit: async () => { throw BOOM } } as Committer
        const stop = stopOf(await world.pull({ committer }))
        expect(stop.code).toBe('unconfirmed')
        expect(world.platform.events).toEqual(['acquire'])
        expect(pendingOf(world)).toMatchObject({ committing: true })
    })

    test('an unnamed-base refusal is `saved` and any other refusal carries its detail', async () => {
        const world = await pullWorld()
        const stop = stopOf(await world.pull({ committer: answering(world.deps.committer as Committer, REFUSED('marker-present')) }))
        expect(stop).toMatchObject({ code: 'refused', message: 'refused: marker-present' })
    })
})

// ---------------------------------------------------------------- COMMITDURABLE

describe('S4b-COMMITDURABLE: the durability answer re-flushes the backend of the committer\'s own session', () => {
    const REFLUSHED = { ok: true, commit: 'flushed', fence: 'absent' } as const

    /** A real committer over a fresh memory backend whose commit-key write answers as the test says and counts. */
    async function sessionOf(answer: boolean | undefined, reflush: typeof REFLUSHED | null) {
        const world = await pullWorld()
        const writes: string[] = []
        const backend = {
            ...world.a.backend,
            casCommit: async (...args: Parameters<typeof world.a.backend.casCommit>) => {
                await world.a.backend.casCommit(...args)
                writes.push('cas')
                return { flushed: answer }
            },
        }
        return { writes, session: { committer: world.deps.committer as Committer, backend, reflush } }
    }

    test.each([[false], [undefined]])('a commit reported flushed %s is re-flushed through the session\'s backend', async reported => {
        const { writes, session } = await sessionOf(true, REFLUSHED)
        const deps = pullCommitDepsOf(session)
        expect(await deps.commitDurable(reported)).toBe(true)
        expect(writes).toEqual(['cas'])
    })

    test('a commit reported flushed is not re-flushed', async () => {
        const { writes, session } = await sessionOf(true, REFLUSHED)
        expect(await pullCommitDepsOf(session).commitDurable(true)).toBe(true)
        expect(writes).toEqual([])
    })

    test.each([[false], [undefined]])('a re-flush the store does not confirm (%s) answers false', async answer => {
        const { session } = await sessionOf(answer, REFLUSHED)
        expect(await pullCommitDepsOf(session).commitDurable(false)).toBe(false)
    })

    test('a session that is not Tauri has no re-flush and its commit stands', async () => {
        const { writes, session } = await sessionOf(false, null)
        expect(await pullCommitDepsOf(session).commitDurable(false)).toBe(true)
        expect(await pullCommitDepsOf(session).commitDurable(undefined)).toBe(true)
        expect(writes).toEqual([])
    })

    test('each session re-flushes its own backend, whichever session was wired first', async () => {
        const first = await sessionOf(true, REFLUSHED)
        const second = await sessionOf(true, REFLUSHED)
        const firstDeps = pullCommitDepsOf(first.session)
        const secondDeps = pullCommitDepsOf(second.session)
        expect(await secondDeps.commitDurable(false)).toBe(true)
        expect(await firstDeps.commitDurable(false)).toBe(true)
        expect(second.writes).toEqual(['cas'])
        expect(first.writes).toEqual(['cas'])
    })

    test('a read-only session cannot commit a pull', () => {
        expect(() => pullCommitDepsOf({ committer: null, backend: null, reflush: null })).toThrow(RangeError)
    })
})

describe('S4b-PORTABLEMAP: a PortableError at the base advance of the run stops with its code and does not advance', () => {
    test('b8 in the run: the base is not advanced, the pending pull stays landed and the page keeps its hold', async () => {
        const world = await pullWorld()
        const { backend } = world.a
        const stop = stopOf(await world.pull({
            backend: {
                ...backend,
                // The manifest build of the base advance is the first read after the pull landed.
                readUnits: async keys => (world.native.log.includes('pullLanded') ? new Map() : await backend.readUnits(keys)),
            },
        }))
        expect(stop.code).toBe('store-damaged')
        expect(world.native.log).toContain('pullLanded')
        expect(world.native.log).not.toContain('pullAdvance')
        expect(pendingOf(world)).toMatchObject({ landed: true })
        expect(pageHoldsLandedPull()).toBe(true)
    })
})
