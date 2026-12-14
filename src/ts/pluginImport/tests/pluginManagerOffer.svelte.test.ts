/**
 * The Plugins-page offer of the plugin-manager display names, over the shared import rig (the real save loop and change
 * effects, the real meta writers): its states, the count, the Import click that never writes `done`, the run-lock check at
 * the click, Not now, and the Undo of the offer's own toast. The owner fixture carries AssetGod-importable data, so an
 * `offerState('pluginManager', owner)` that fell through to the owner offers would show it. A pass here says nothing about a
 * native backend.
 *
 * Labels: feature (the offer is new; red evidence comes from the mutants named in each title).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { importMarker, readCharMeta } from 'src/ts/characterMeta'
import { setPluginAlias } from 'src/ts/plugins/pluginMeta'
import type { Database } from 'src/ts/storage/database.svelte'
import type { RunDeps } from '../run'
import { currentProfile, ensureAliasStrings, installImportRigHooks, pluginManagerEntries, startPage, type Entry, type Page } from './importRig.svelte'

vi.setConfig({ testTimeout: 60_000 })

installImportRigHooks()

const alerts = vi.hoisted(() => ({ normal: [] as string[] }))

type RunModule = typeof import('../run')
type OfferModule = typeof import('../offer')
let text: Record<string, (...args: number[]) => string> = {}

beforeEach(() => {
    vi.doMock('src/ts/parser/parser.svelte', () => ({ hasher: (value: string) => value }))
    alerts.normal.length = 0
    vi.doMock('src/ts/alert', async () => {
        const actual = await vi.importActual<typeof import('src/ts/alert')>('src/ts/alert')
        return {
            ...actual,
            alertNormal: (message: string) => { alerts.normal.push(message) },
            alertWait: () => ({ type: 'wait', msg: '' }),
            alertToast: () => {},
            alertClear: () => {},
            alertError: () => {},
            alertMd: async () => {},
            waitAlert: async () => {},
            alertConfirm: vi.fn(async () => false),
        }
    })
})

const FORK_EPSILON = { v: 1, aliases: [{ name: 'Epsilon', alias: 'Fork Epsilon' }] }

/** A page with plugin-manager-shaped plugins and one character that carries AssetGod data the owner offer would show. */
async function pageOf(meta?: unknown): Promise<Page> {
    const db = currentProfile() as unknown as Entry
    db.plugins = pluginManagerEntries()
    if (meta !== undefined) {
        db.risutaniumPluginMeta = meta
    }
    const characters = db.characters as Entry[]
    characters[0].extentions = { assetGod: { folders: { smile: 'Faces' } } }
    characters[0].additionalAssets = [['smile', 'assets/smile.png', 'png']]
    const { setPageStorageMode } = await import('src/ts/storage/pageStorageMode')
    setPageStorageMode({ kind: 'store2' })
    return startPage(db as unknown as Database)
}

async function modules(): Promise<{ run: RunModule, offer: OfferModule }> {
    const run = await import('../run')
    const offer = await import('../offer')
    text = await ensureAliasStrings()
    return { run, offer }
}

function depsOf(run: RunModule): RunDeps & { undo: ReturnType<typeof vi.fn> } {
    const undo = vi.fn()
    return { ...run.productionRunDeps(), postUndo: undo, undo }
}

const aliasMap = (page: Page): Record<string, string> => Object.fromEntries(((page.db.risutaniumPluginMeta as { aliases?: { name: string, alias: string }[] } | undefined)?.aliases ?? []).map((entry) => [entry.name, entry.alias]))

describe('the offer state', () => {
    test('shows how many display names an import would write, skipping a name equal to its default label and a fork alias', async () => {
        const page = await pageOf(FORK_EPSILON)
        const { offer } = await modules()

        // Alpha, Beta and Delta: Gamma equals its default label and Epsilon already has a fork alias.
        expect(offer.pluginManagerOfferState()).toEqual({ count: 3 })
        expect(page.db.risutaniumPluginMeta).toEqual(FORK_EPSILON)
    })

    test('A10: hidden with no alias to write, with an unreadable plugin meta, an unreadable character meta, a closed marker or a run in progress', async () => {
        const page = await pageOf()
        const { offer } = await modules()
        expect(offer.pluginManagerOfferState()).toEqual({ count: 4 })
        expect(offer.pluginManagerOfferState(true)).toBe('hidden')

        page.db.risutaniumPluginMeta = { v: 9 }
        expect(offer.pluginManagerOfferState()).toBe('hidden')
        page.db.risutaniumPluginMeta = undefined
        page.db.risutaniumCharMeta = { v: 9 }
        expect(offer.pluginManagerOfferState()).toBe('hidden')
        page.db.risutaniumCharMeta = undefined
        expect(offer.pluginManagerOfferState()).toEqual({ count: 4 })

        const { setPageStorageMode } = await import('src/ts/storage/pageStorageMode')
        setPageStorageMode({ kind: 'read-only', reason: 'too-new', source: 'config' as never })
        expect(offer.pluginManagerOfferState()).toBe('hidden')
        setPageStorageMode({ kind: 'store2' })

        page.db.plugins = (page.db.plugins as Entry[]).map((entry) => { const { alias: _alias, ...rest } = entry; return rest })
        expect(offer.pluginManagerOfferState()).toBe('hidden')
    })

    test('M11: the per-owner state of this source is hidden even for an owner that carries AssetGod data', async () => {
        const page = await pageOf()
        const { offer } = await modules()
        const owner = { kind: 'character' as const, chaId: String((page.db.characters as Entry[])[0].chaId) }

        const assetGod = await offer.offerState('assetGod', owner)
        expect(assetGod).not.toBe('hidden')
        expect(await offer.offerState('pluginManager', owner)).toBe('hidden')
    })
})

describe('the Import click', () => {
    test('M23: it writes the display names and an Undo toast, never a done marker, and the offer hides', async () => {
        const page = await pageOf()
        const { run, offer } = await modules()
        const deps = depsOf(run)

        const result = await offer.importPluginManagerAliases(deps)

        expect(result).toMatchObject({ status: 'imported', written: 4, kept: 0, shortened: 1 })
        expect(aliasMap(page)).toEqual({ Alpha: 'Alpha (mine)', Beta: 'B'.repeat(50), Delta: 'Tab Alias', Epsilon: 'Epsilon from plugin-manager' })
        expect(importMarker(page.db as never, 'pluginManager')).toBeUndefined()
        expect(deps.undo).toHaveBeenCalledTimes(1)
        expect(offer.pluginManagerOfferState()).toBe('hidden')
    })

    test('the offer Undo reverts what it wrote and the offer shows again', async () => {
        const page = await pageOf()
        const { run, offer } = await modules()
        const deps = depsOf(run)
        await offer.importPluginManagerAliases(deps)
        // The edit the person makes after the import, through the writer the Rename action uses.
        expect(setPluginAlias(page.db as never, 'Beta', 'Edited since')).toBe('written')
        const init = deps.undo.mock.calls[0][0] as { action: { run(): Promise<{ ok: boolean }> | { ok: boolean } } }

        const outcome = await init.action.run()

        expect(outcome.ok).toBe(true)
        // The alias edited since stays; the others are gone.
        expect(aliasMap(page)).toEqual({ Beta: 'Edited since' })
        expect(offer.pluginManagerOfferState()).toEqual({ count: 3 })
        expect(run.pluginImportRunning()).toBe(false)
    })

    test('M23: while a run holds the lock the click writes nothing, says so in one line and posts no Undo; the lock is checked at the click', async () => {
        const page = await pageOf()
        const { run, offer } = await modules()
        const deps = depsOf(run)
        const lock = run.takeRunLock()
        expect(lock).not.toBeNull()
        // The state drawn before the run started still said "show": the click decides again.
        expect(offer.pluginManagerOfferState()).toEqual({ count: 4 })

        const result = await offer.importPluginManagerAliases(deps)

        expect(result).toEqual({ status: 'busy' })
        expect(page.db.risutaniumPluginMeta).toBeUndefined()
        expect(deps.undo).not.toHaveBeenCalled()
        expect(alerts.normal).toEqual([text.pluginImportBusy as unknown as string])
        run.releaseRunLock(lock as AbortController)
        expect((await offer.importPluginManagerAliases(deps)).status).toBe('imported')
    })

    test('an unreadable plugin meta is not written and is announced', async () => {
        const page = await pageOf({ v: 9 })
        const { run, offer } = await modules()
        const deps = depsOf(run)

        expect(await offer.importPluginManagerAliases(deps)).toEqual({ status: 'unreadable' })

        expect(page.db.risutaniumPluginMeta).toEqual({ v: 9 })
        expect(deps.undo).not.toHaveBeenCalled()
        await vi.waitFor(() => expect(alerts.normal).toContain(text.pluginMetaUnreadable as unknown as string))
    })
})

describe('Not now and the Settings run', () => {
    test('M10: Not now records dismissed for this source only, and the Settings run still imports once', async () => {
        const page = await pageOf()
        const { run, offer } = await modules()

        expect(offer.dismiss('pluginManager')).toBe('written')

        const meta = page.db.risutaniumCharMeta as { imports: Record<string, Record<string, number>> }
        expect(Object.keys(meta.imports)).toEqual(['pluginManager'])
        expect(Object.keys(meta.imports.pluginManager)).toEqual(['dismissed'])
        expect(offer.pluginManagerOfferState()).toBe('hidden')
        expect(readCharMeta(page.db.risutaniumCharMeta).kind).toBe('readable')

        const first = await run.runPluginImport({ deps: depsOf(run) })
        expect(first.imported.aliases).toBe(4)
        expect(importMarker(page.db as never, 'pluginManager')?.dismissed).toBeTypeOf('number')
        const stored = JSON.stringify(page.db.risutaniumPluginMeta)
        const second = await run.runPluginImport({ deps: depsOf(run) })
        expect(second.imported.aliases).toBe(0)
        expect(JSON.stringify(page.db.risutaniumPluginMeta)).toBe(stored)
    })
})
