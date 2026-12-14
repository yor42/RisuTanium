/**
 * The plugin-manager display-name import through the Settings run, over the shared import rig: the real save loop and
 * change effects, the real meta writers, plugin entries shaped the way plugin-manager and the app leave them
 * (`importRig.svelte.ts` `pluginManagerEntries`). The thumbnail pipeline and the Undo toast are injected. A pass here says
 * nothing about a native backend.
 *
 * Labels: feature (the phase is new; red evidence comes from the mutants named in each title), except the order legs, which
 * are guards of the run's contract.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { importMarker } from 'src/ts/characterMeta'
import { applyAliasImport, planAliasImport, readPluginManagerAliases } from 'src/ts/pluginImport/pluginManager'
import { setPluginAlias } from 'src/ts/plugins/pluginMeta'
import type { Database } from 'src/ts/storage/database.svelte'
import type { RunDeps, RunReport } from '../run'
import type { RunCommitDeps } from '../commitWait'
import { ensureAliasStrings, currentProfile, installImportRigHooks, pluginManagerEntries, startPage, type Entry, type Page } from './importRig.svelte'

vi.setConfig({ testTimeout: 60_000 })

installImportRigHooks()

const alerts = vi.hoisted(() => ({ normal: [] as string[], wait: [] as string[], toast: [] as string[] }))

type RunModule = typeof import('../run')
let text: Record<string, (...args: number[]) => string> = {}

beforeEach(async () => {
    vi.doMock('src/ts/parser/parser.svelte', () => ({ hasher: (value: string) => value }))
    alerts.normal.length = 0
    alerts.wait.length = 0
    alerts.toast.length = 0
    vi.doMock('src/ts/alert', async () => {
        const actual = await vi.importActual<typeof import('src/ts/alert')>('src/ts/alert')
        return {
            ...actual,
            alertNormal: (message: string) => { alerts.normal.push(message) },
            alertWait: (message: string) => { alerts.wait.push(message); return { type: 'wait', msg: message } },
            alertToast: (message: string) => { alerts.toast.push(message) },
            alertClear: () => {},
            alertError: () => {},
            alertMd: async () => {},
            waitAlert: async () => {},
            alertConfirm: vi.fn(async () => false),
        }
    })
})

async function runModule(): Promise<RunModule> {
    const run = await import('../run')
    // The table is the one this run module reads, so the strings are defined after it is loaded.
    text = await ensureAliasStrings()
    return run
}

async function ready(db: Database): Promise<Page> {
    const { setPageStorageMode } = await import('src/ts/storage/pageStorageMode')
    setPageStorageMode({ kind: 'store2' })
    return startPage(db)
}

function fakeThumb(): RunDeps['thumb'] {
    return {
        decode: async () => ({ source: {} as CanvasImageSource, width: 480, height: 640, release: () => {} }),
        encodeJpeg: async () => new Uint8Array(1000),
        save: async () => 'assets/thumb-1.jpg',
    }
}

function depsOf(run: RunModule, over: Partial<RunDeps> = {}): RunDeps & { undo: ReturnType<typeof vi.fn> } {
    const undo = vi.fn()
    return { ...run.productionRunDeps(), thumb: fakeThumb(), postUndo: undo, ...over, undo }
}

/** A profile whose plugin list is plugin-manager-shaped; `forkAliases` seeds the fork's own display names. */
const FORK_EPSILON = { v: 1, aliases: [{ name: 'Epsilon', alias: 'Fork Epsilon' }] }

function profileWith(forkAliases: unknown = FORK_EPSILON): Database {
    const db = currentProfile() as unknown as Entry
    db.plugins = pluginManagerEntries()
    db.risutaniumPluginMeta = forkAliases
    return db as unknown as Database
}
const metaOf = (page: Page): { v: number, aliases: { name: string, alias: string }[] } | undefined => page.db.risutaniumPluginMeta as never
const aliasMap = (page: Page): Record<string, string> => Object.fromEntries((metaOf(page)?.aliases ?? []).map((entry) => [entry.name, entry.alias]))
const finalNotice = (): string => alerts.normal[alerts.normal.length - 1] ?? ''
const imported = (report: RunReport): number => report.imported.aliases

describe('A8: a Settings run on plugin-manager-shaped data', () => {
    test('aliases are written, a fork alias is kept and counted, a cut and a tab alias are normalised, same-as-default is skipped, entries stay byte-equal', async () => {
        const page = await ready(profileWith())
        const run = await runModule()
        const entriesBefore = JSON.stringify(page.db.plugins)

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.stop).toBeNull()
        expect(aliasMap(page)).toEqual({ Epsilon: 'Fork Epsilon', Alpha: 'Alpha (mine)', Beta: 'B'.repeat(50), Delta: 'Tab Alias' })
        expect(imported(report)).toBe(3)
        expect(report.kept).toBe(1)
        expect(report.aliasesShortened).toBe(1)
        expect(report.record.aliases).toEqual([['Alpha', 'Alpha (mine)'], ['Beta', 'B'.repeat(50)], ['Delta', 'Tab Alias']])
        // I3: the import reads `alias` and writes no key of any plugin entry.
        expect(JSON.stringify(page.db.plugins)).toBe(entriesBefore)
        expect(report.done).toContain('pluginManager')
        expect(importMarker(page.db as never, 'pluginManager')?.done).toBeTypeOf('number')
    })

    test('M19b, M19c, M19d: the notice says the display names, the cut in its own sentence, no memo-cut sentence and no turn-off line for an alias-only run', async () => {
        const page = await ready(profileWith())
        const run = await runModule()

        const report = await run.runPluginImport({ deps: depsOf(run) })
        const { language } = await import('src/lang')

        expect(report.shortened).toBe(0)
        expect(finalNotice()).toContain(text.pluginImportImportedAliases(3))
        expect(finalNotice()).toContain(text.pluginImportAliasesShortened(1))
        expect(finalNotice()).not.toContain(language.pluginImportShortened(1))
        expect(finalNotice()).not.toContain(language.pluginImportTurnOff)
        expect(finalNotice()).not.toContain(language.pluginImportNothing)
        expect(aliasMap(page).Delta).toBe('Tab Alias')
    })

    test('M19: an alias-only run posts the Undo toast, and one Undo reverts the aliases and the done markers', async () => {
        const page = await ready(profileWith())
        const run = await runModule()
        const deps = depsOf(run)

        const report = await run.runPluginImport({ deps })

        expect(deps.undo).toHaveBeenCalledTimes(1)
        const init = deps.undo.mock.calls[0][0] as { text: string, action: { run(): Promise<{ ok: boolean }> | { ok: boolean } } }
        expect(init.text).toContain(text.pluginImportImportedAliases(3))
        expect(report.done).toContain('pluginManager')

        const outcome = await init.action.run()

        expect(outcome.ok).toBe(true)
        expect(aliasMap(page)).toEqual({ Epsilon: 'Fork Epsilon' })
        expect(importMarker(page.db as never, 'pluginManager')?.done).toBeUndefined()
        expect(run.pluginImportRunning()).toBe(false)
    })

    test('M13: Undo leaves an alias edited since and removes the rest', async () => {
        const page = await ready(profileWith())
        const run = await runModule()
        const deps = depsOf(run)
        await run.runPluginImport({ deps })
        expect(setPluginAlias(page.db as never, 'Beta', 'Edited since')).toBe('written')
        const init = deps.undo.mock.calls[0][0] as { action: { run(): Promise<{ ok: boolean }> | { ok: boolean } } }

        await init.action.run()

        expect(aliasMap(page)).toEqual({ Epsilon: 'Fork Epsilon', Beta: 'Edited since' })
    })

    test('a rerun changes nothing and writes no second Undo', async () => {
        const page = await ready(profileWith())
        const run = await runModule()
        const first = depsOf(run)
        await run.runPluginImport({ deps: first })
        const stored = JSON.stringify(metaOf(page))
        const second = depsOf(run)

        const report = await run.runPluginImport({ deps: second })

        expect(imported(report)).toBe(0)
        expect(JSON.stringify(metaOf(page))).toBe(stored)
        expect(report.done).not.toContain('pluginManager')
        expect(second.undo).not.toHaveBeenCalled()
    })

    test('nothing to import is not an import: no alias in any entry sets no done and no skip', async () => {
        const db = currentProfile() as unknown as Entry
        db.plugins = pluginManagerEntries().map((entry) => { const { alias: _alias, ...rest } = entry; return rest })
        const page = await ready(db as unknown as Database)
        const run = await runModule()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.done).not.toContain('pluginManager')
        expect(report.skips.filter((skip) => skip.source === 'pluginManager')).toEqual([])
        expect(importMarker(page.db as never, 'pluginManager')).toBeUndefined()
        expect(metaOf(page)).toBeUndefined()
    })
})

describe('A13 and A14: the alias phase and its stops', () => {
    test('M21: an unreadable plugin meta imports nothing, sets no done for the source, keeps the value and says so once', async () => {
        const stored = { v: 9, aliases: 'a shape from a later build' }
        const page = await ready(profileWith(stored))
        const run = await runModule()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(JSON.stringify(metaOf(page))).toBe(JSON.stringify(stored))
        expect(report.done).not.toContain('pluginManager')
        expect(report.done).toContain('cmv5')
        expect(report.skips.filter((skip) => skip.source === 'pluginManager')).toEqual([{ reason: 'names-unreadable', transient: true, source: 'pluginManager', count: 1, name: undefined }])
        const unreadableNotice = text.pluginMetaUnreadable as unknown as string
        await vi.waitFor(() => expect(alerts.normal.filter((message) => message === unreadableNotice)).toHaveLength(1))
        expect(imported(report)).toBe(0)
        // C8: the reason is a sentence about the whole value, with no count after it.
        const reason = text.pluginImportReasonNamesUnreadable as unknown as string
        expect(finalNotice()).toContain(reason)
        expect(finalNotice()).not.toContain(`${reason} 1`)
    })

    test('M12, M22: a commit that never confirms stops the run before the library phases, and the source gets no done', async () => {
        const page = await ready(profileWith())
        const run = await runModule()
        const cmv5 = await import('../cmv5')
        const readCmv5 = vi.spyOn(cmv5, 'readCmv5')
        const deps = depsOf(run)
        const flag = { stopped: false }
        const commit: RunCommitDeps = {
            ...deps.commit,
            isStopped: () => flag.stopped,
            requestSaveNow: () => { deps.commit.requestSaveNow(); flag.stopped = true },
            afterNextCommit: () => {},
        }

        const report = await run.runPluginImport({ deps: { ...deps, commit } })

        expect(report.stop).toBe('save-unconfirmed')
        expect(readCmv5).not.toHaveBeenCalled()
        expect(importMarker(page.db as never, 'pluginManager')?.done).toBeUndefined()
        expect(report.record.done).toEqual([])
        expect(report.done).toEqual([])
        expect(run.pluginImportRunning()).toBe(false)
    })

    test('M22: a library phase that fails does not undo the aliases already imported', async () => {
        const page = await ready(profileWith())
        const run = await runModule()
        const cmv5 = await import('../cmv5')
        vi.spyOn(cmv5, 'readCmv5').mockRejectedValue(new Error('the plugin store failed'))

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(imported(report)).toBe(3)
        expect(aliasMap(page)).toEqual({ Epsilon: 'Fork Epsilon', Alpha: 'Alpha (mine)', Beta: 'B'.repeat(50), Delta: 'Tab Alias' })
        expect(finalNotice()).toContain(text.pluginImportImportedAliases(3))
        expect(run.pluginImportRunning()).toBe(false)
    })
})

describe('readPluginManagerAliases and the live re-check', () => {
    test('the first entry per name wins; an entry with no usable name or alias is skipped', () => {
        const read = readPluginManagerAliases([
            { name: 'A', alias: 'first' }, { name: 'A', alias: 'second' }, { name: '', alias: 'x' }, { name: 5, alias: 'x' },
            { name: 'B', alias: '' }, { name: 'C', alias: 7 }, { name: 'D', alias: ' \t ' }, { name: 'E' }, null, 'text', { name: 'F', alias: 'ok\tgo' },
        ])
        expect([...read]).toEqual([['A', { text: 'first', cut: false }], ['F', { text: 'ok go', cut: false }]])
        expect(readPluginManagerAliases(undefined).size).toBe(0)
    })

    test('M18: a plan made earlier is re-checked against live data in the one write: a fork alias set since is kept, a plugin removed since is gone', () => {
        const entries = [{ name: 'X', alias: 'PM X' }, { name: 'Y', alias: 'PM Y' }, { name: 'Z', alias: 'PM Z' }]
        const host: { plugins: { name: string }[], risutaniumPluginMeta?: unknown } = { plugins: entries.map(({ name }) => ({ name })) }
        const read = readPluginManagerAliases(entries)
        expect(planAliasImport(host, read).write.map(([name]) => name)).toEqual(['X', 'Y', 'Z'])

        expect(setPluginAlias(host, 'X', 'Fork X')).toBe('written')
        host.plugins = host.plugins.filter((plugin) => plugin.name !== 'Y')
        const applied = applyAliasImport(host, read)

        expect(applied.status).toBe('written')
        expect(applied.kept).toBe(1)
        expect(applied.gone).toBe(1)
        expect(applied.written).toEqual([['Z', 'PM Z']])
        expect(host.risutaniumPluginMeta).toEqual({ v: 1, aliases: [{ name: 'X', alias: 'Fork X' }, { name: 'Z', alias: 'PM Z' }] })
    })

    test('an unreadable meta is neither planned nor written', () => {
        const stored = { v: 3 }
        const host = { plugins: [{ name: 'X' }], risutaniumPluginMeta: stored as unknown }
        const read = readPluginManagerAliases([{ name: 'X', alias: 'PM X' }])
        expect(planAliasImport(host, read).unreadable).toBe(true)
        expect(applyAliasImport(host, read)).toEqual({ status: 'unreadable', written: [], kept: 0, gone: 0, shortened: 0 })
        expect(host.risutaniumPluginMeta).toBe(stored)
    })
})
