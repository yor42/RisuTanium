// @vitest-environment node
/**
 * Which screen each end of a run gives, and the screen half of the landed page: real stops and results of the engine over the
 * recording fake, mapped with the flag the page reads. Synthetic data only. Compatibility guards: the subject is new.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { MCP_TOOL_CALLS_STORE, PLUGIN_SAFE_STORE } from '../../drive/rtb/sideStoreConfig'
import { clearLandedPageForTests, pageHoldsLandedPull } from '../../drive/sync/pullCommit'
import type { PullDeps } from '../../drive/sync/syncPull'
import type { SyncStopCode, SyncResult } from '../../drive/sync/syncRun'
import {
    askOfResult, cutPull, editPreset, mineAnswer, runWorld, syncedWorld, targetWorld, useAnswer, CrashError, type PullWorldSpec,
    type RunWorld,
} from '../../drive/sync/tests/syncNativeFake'
import { emptyJoinWithStore, MORE_SCENES, SCENES } from '../../drive/sync/tests/syncScenes'
import { language } from '../../../lang'
import { screenOf, type Screen, type ScreenContext } from '../screens'
import type { Formats } from '../texts'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

const FORMATS: Formats = { time: ms => `<${ms}>`, size: bytes => `${bytes} B` }
const context = (more: Partial<ScreenContext> = {}): ScreenContext =>
    ({ landed: false, answered: null, thisName: null, formats: FORMATS, ...more })

const of = (result: SyncResult, more: Partial<ScreenContext> = {}): Screen => screenOf({ kind: 'result', result }, context(more))

const stopped = (code: SyncStopCode, more: Partial<ScreenContext> = {}): Screen => of({ kind: 'stopped', stop: { code } }, more)

const text = () => language.syncFolder

describe('screenOf: a run that did not land', () => {
    test('a stop is a message with its action; no folder asks to choose one', () => {
        expect(stopped('saved')).toEqual({ kind: 'message', text: text().stop.changed, action: 'ok' })
        expect(stopped('not-bound')).toEqual({ kind: 'message', text: text().stop.noFolder, action: 'choose-folder' })
    })

    test('a canceled upload is a result, and only after a question says that the next Sync asks again', () => {
        expect(stopped('canceled')).toEqual({ kind: 'result', lines: [text().stop.canceled] })
        const asked = { ask: {} as never, answer: {} as never }
        expect(stopped('canceled', { answered: asked }))
            .toEqual({ kind: 'result', lines: [`${text().stop.canceled} ${text().stop.canceledAsksAgain}`] })
    })

    test('a restart code, and a throw', () => {
        expect(stopped('restart')).toEqual({ kind: 'restart', lines: [text().stop.restart] })
        expect(screenOf({ kind: 'threw' }, context())).toEqual({ kind: 'message', text: text().stop.error, action: 'ok' })
    })

    test('declined closes; a refused password asks again; another unlock value is a message', () => {
        expect(of({ kind: 'declined' })).toEqual({ kind: 'closed' })
        expect(of({ kind: 'unlock', result: { kind: 'wrong', damagedPresent: false, extraSlots: false } }))
            .toEqual({ kind: 'password', wrong: 'Wrong password.' })
        expect(of({ kind: 'unlock', result: { kind: 'wrong', damagedPresent: true, extraSlots: false } }))
            .toEqual({ kind: 'password', wrong: 'Wrong password, or this password\'s key file is damaged.' })
        expect(of({ kind: 'unlock', result: { kind: 'marker', state: 'absent', copies: true } }))
            .toEqual({ kind: 'message', text: text().stop.twice, action: 'ok' })
        expect(of({ kind: 'unlock', result: { kind: 'marker', state: 'absent', copies: false } }))
            .toEqual({ kind: 'message', text: text().unlock.absent, action: 'ok' })
    })

    test('a question, and the second confirmation of an empty publish', async () => {
        const held = await SCENES.diverged.make()
        const ask = askOfResult(await held.world.sync())
        const screen = of({ kind: 'ask', ask })
        expect(screen).toMatchObject({ kind: 'question', ask })
        const empty = await emptyJoinWithStore()
        const next = of({ kind: 'ask', ask: empty.asked }, { answered: { ask: empty.first, answer: mineAnswer(empty.first) } })
        expect(next).toMatchObject({ kind: 'confirm-empty', ask: empty.asked })
        expect(next.kind === 'confirm-empty' && next.dialog.lines).not.toContain('Something changed since you chose. Look again.')
    })

    test('a question that comes back after an answer that did not count opens with the line', async () => {
        const held = await SCENES.diverged.make()
        const ask = askOfResult(await held.world.sync())
        await editPreset(held.world.a.backend, 'changed again')
        const again = askOfResult(await held.world.sync(useAnswer(ask, ask.tips[0].snapId)))
        const screen = of({ kind: 'ask', ask: again }, { answered: { ask, answer: useAnswer(ask, ask.tips[0].snapId) } })
        expect(screen.kind === 'question' && screen.dialog.lines[0]).toBe('Something changed since you chose. Look again.')
    })

    test('a done run is a result, with the sync its answer pulled named', async () => {
        const held = await SCENES.diverged.make()
        const ask = askOfResult(await held.world.sync())
        const answer = useAnswer(ask, ask.tips[0].snapId)
        const result = await held.world.sync(answer)
        expect(pageHoldsLandedPull()).toBe(true)
        expect(of(result, { landed: true, answered: { ask, answer } }))
            .toEqual({ kind: 'restart', lines: ['This device now has Test PC\'s data from <1002>.'] })
    })

    test('a pull without a question names the PC and the time of the sync it took', async () => {
        const world = await syncedWorld()
        await world.pushOnB(async b => { await editPreset(b.backend, 'two') })
        const result = await world.sync()
        expect(result).toMatchObject({ kind: 'done', did: { action: 'pulled', pulled: { device: 'Test PC' } } })
        const { createdAt } = (result as Extract<SyncResult, { kind: 'done' }>).did.pulled!
        expect(of(result, { landed: true })).toEqual({ kind: 'restart', lines: [`This device now has Test PC's data from <${createdAt}>.`] })
    })

    test('an answer of an earlier question does not name the sync that landed', async () => {
        const world = await syncedWorld()
        await world.pushOnB(async b => { await editPreset(b.backend, 'two') })
        const held = await SCENES.diverged.make()
        const earlier = askOfResult(await held.world.sync())
        const named = { ...earlier, tips: earlier.tips.map(tip => ({ ...tip, device: 'Elsewhere', createdAt: 7 })) }
        // The answer no longer fits anything, so the run takes the newest sync without it.
        const answer = useAnswer(named, named.tips[0].snapId)
        const result = await world.sync(answer)
        expect(result).toMatchObject({ kind: 'done', did: { action: 'pulled' } })
        const screen = of(result, { landed: true, answered: { ask: named, answer } })
        expect(screen.kind === 'restart' && screen.lines[0]).toMatch(/^This device now has Test PC's data from <\d+>\.$/)
    })

    test('a pull finished after a crash, with no question, names the sync it finished', async () => {
        const world = await runWorld({ targetInlay: null })
        await cutPull(world, 'after:pullLanded')
        const result = await world.sync()
        expect(result).toMatchObject({ kind: 'done', did: { action: 'pulled', resumed: true, pulled: { device: 'Test PC' } } })
        const { createdAt } = (result as Extract<SyncResult, { kind: 'done' }>).did.pulled!
        const screen = of(result, { landed: true })
        expect(screen.kind === 'restart' && screen.lines[0]).toBe(`This device now has Test PC's data from <${createdAt}>.`)
    })

    test('the finish of an old pull names the interrupted sync', async () => {
        const held = await MORE_SCENES['restored-pull that can finish'].make()
        const ask = askOfResult(await held.world.sync())
        const answer = { act: 'finish' as const, fingerprint: ask.fingerprint }
        const result = await held.world.sync(answer)
        expect(of(result, { landed: true, answered: { ask, answer } }))
            .toEqual({ kind: 'restart', lines: ['This device now has Test PC\'s data from <1004>.', 'An interrupted sync was finished.'] })
    })
})

describe('T1-LANDED, screen half: every landed end has "Restart now"', () => {
    const SIDES: PullWorldSpec = {
        targetInlay: null,
        targetSides: sides => {
            sides.forage(PLUGIN_SAFE_STORE).data.set('safe_plugin_k', 'new')
            sides.forage(MCP_TOOL_CALLS_STORE).data.set('call', 'new')
        },
    }

    async function changedSides(): Promise<RunWorld> {
        const world = await syncedWorld(SIDES)
        await world.pushOnB(async b => {
            b.sides.forage(PLUGIN_SAFE_STORE).data.set('safe_plugin_k', 'newer')
            b.sides.forage(MCP_TOOL_CALLS_STORE).data.set('call', 'newer')
            await editPreset(b.backend, 'two')
        })
        return world
    }

    const failToolCalls = (world: RunWorld): void => {
        world.a.sides.forage(MCP_TOOL_CALLS_STORE).setItem = async () => { throw new Error('the store cannot write') }
    }

    async function screenAfter(world: RunWorld, deps: Partial<PullDeps> = {}): Promise<{ result: SyncResult, screen: Screen }> {
        const result = await world.sync(undefined, deps)
        expect(pageHoldsLandedPull()).toBe(true)
        return { result, screen: of(result, { landed: pageHoldsLandedPull() }) }
    }

    test('a first pull: the result, with "Restart now"', async () => {
        const { world } = await targetWorld()
        const { screen } = await screenAfter(world)
        expect(screen).toEqual({ kind: 'restart', lines: ['This device now has Test PC\'s data from <1002>.'] })
    })

    test.each([
        ['unconfirmed', () => ({ commitDurable: async () => false })],
        ['replace-failed', (world: RunWorld) => {
            failToolCalls(world)
            return {}
        }],
        ['io', (world: RunWorld) => {
            const onCall = world.native.onCall
            world.native.onCall = name => {
                onCall?.(name)
                if (name === 'pullLanded') {
                    world.native.failAt('stageRead', 'io')
                }
            }
            return {}
        }],
        ['internal', (world: RunWorld) => {
            world.native.failAt('pullAdvance', 'internal')
            return {}
        }],
    ] as const)('%s after the commit shows the restart screen (mutant M31)', async (code, arm) => {
        const world = await changedSides()
        const { result, screen } = await screenAfter(world, arm(world))
        expect(result).toMatchObject({ kind: 'stopped', stop: { code } })
        expect(screen.kind).toBe('restart')
        const expected = code === 'replace-failed'
            ? '1 file couldn\'t be replaced. Restart the app and sync again to finish.'
            : 'The app couldn\'t confirm that all of the new data was saved. Restart the app and sync again. If this happens again, check the free disk space on this device.'
        expect(screen).toEqual({ kind: 'restart', lines: [expected] })
    })

    test('every code but the two with their own text is "unsure" on a landed page, and so is a throw', () => {
        const unsure = 'The app couldn\'t confirm that all of the new data was saved. Restart the app and sync again. If this happens again, check the free disk space on this device.'
        for (const code of ['flush-failed', 'base-damaged', 'newer', 'session-gone', 'canceled', 'busy', 'not-bound'] as const) {
            expect(stopped(code, { landed: true }), code).toEqual({ kind: 'restart', lines: [unsure] })
        }
        expect(screenOf({ kind: 'threw' }, context({ landed: true }))).toEqual({ kind: 'restart', lines: [unsure] })
        expect(of({ kind: 'declined' }, { landed: true })).toEqual({ kind: 'restart', lines: [unsure] })
    })
})

describe('T1-FINISH-STOP, screen half', () => {
    async function unfinished(): Promise<RunWorld> {
        const world = await runWorld({
            targetInlay: null,
            targetSides: sides => {
                sides.forage(PLUGIN_SAFE_STORE).data.set('safe_plugin_k', 'new')
                sides.forage(MCP_TOOL_CALLS_STORE).data.set('call', 'new')
            },
        })
        world.a.sides.forage(PLUGIN_SAFE_STORE).data.set('safe_plugin_k', 'old')
        await cutPull(world, 'after:pullLanded')
        return world
    }
    const failToolCalls = (world: RunWorld): void => {
        world.a.sides.forage(MCP_TOOL_CALLS_STORE).setItem = async () => { throw new Error('the store cannot write') }
    }

    // The page marks itself landed for these ends; the engine does not, so the flag is given as the page's test found it.
    test('(a) stopped after it wrote: the restart screen with the count', async () => {
        const world = await unfinished()
        failToolCalls(world)
        const result = await world.sync()
        expect(of(result, { landed: true }))
            .toEqual({ kind: 'restart', lines: ['1 file couldn\'t be replaced. Restart the app and sync again to finish.'] })
    })

    test('(b) the same file fails again: the question is on screen', async () => {
        const world = await unfinished()
        failToolCalls(world)
        await world.sync()
        clearLandedPageForTests()
        const screen = of(await world.sync())
        expect(screen).toMatchObject({ kind: 'question', ask: { case: 'worn' } })
    })

    test('(c) stopped before the first write: a message with OK', async () => {
        const world = await unfinished()
        world.native.failAt('stageLen', 'busy')
        expect(of(await world.sync())).toEqual({ kind: 'message', text: text().stop.busy, action: 'ok' })
    })

    test('(d) the base advance fails after the writes: the restart screen says it is unsure', async () => {
        const world = await unfinished()
        world.native.failAt('pullAdvance', 'internal')
        const screen = of(await world.sync(), { landed: true })
        expect(screen).toEqual({ kind: 'restart', lines: [text().stop.landedUnsure] })
    })

    test('an error that is no stop is a message while nothing landed', async () => {
        const { world } = await targetWorld()
        const watch = { phase: (phase: string) => { if (phase === 'pull') { world.native.crashAt('before:baseRead') } }, upload: () => { } }
        await expect(world.sync(undefined, { watch })).rejects.toThrow(CrashError)
        expect(screenOf({ kind: 'threw' }, context({ landed: pageHoldsLandedPull() })))
            .toEqual({ kind: 'message', text: text().stop.error, action: 'ok' })
    })
})
