/**
 * Undo of the module-manager import over the real save loop, residency and module verdict (the shared import rig and the
 * `moduleManagerFixture`). A row is judged by store-entry identity: the recorded acknowledged entry, then the recorded stub or
 * the `clean` verdict. A pass here says nothing about a native backend.
 *
 * Labels: the Undo rules are new behaviour (no base run exists); each test names the rule whose removal turns it red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { importMarker } from 'src/ts/characterMeta'
import { readModulePresets } from 'src/ts/process/modulePresets'
import { readPersonaModuleSets } from 'src/ts/process/personaModuleSets'
import { moduleStubOf } from 'src/ts/storage/store2/moduleStubMatch'
import { installImportRigHooks, modulesOf, stubOut, type Entry, type Page } from './importRig.svelte'
import { HIDDEN_KEY, FOLDERS_KEY, depsOf, installMmMocks, mmAlerts, mmProfile, ready, type MmOptions } from './moduleManagerFixture'

vi.setConfig({ testTimeout: 60_000 })

installImportRigHooks()

type RunModule = typeof import('../run')
let folderKey = ''

beforeEach(() => {
    installMmMocks()
})

interface Ran {
    page: Page
    run: RunModule
    /** Runs the posted Undo once, without waiting. */
    act(): { ok: boolean, text: string }
    /** Runs the posted Undo and waits for its folder job; the text is the final notice when one is shown. */
    undo(): Promise<{ ok: boolean, text: string }>
}

async function ran(options: MmOptions = {}, prepare?: (page: Page) => Promise<void>): Promise<Ran & { report: Awaited<ReturnType<RunModule['runPluginImport']>> }> {
    folderKey = (await import('src/ts/studio/assets/assetOwnerKeys')).ASSET_FOLDER_KEY
    const page = await ready(await mmProfile(options))
    const run = await import('../run')
    const deps = depsOf(run)
    await prepare?.(page)
    const report = await run.runPluginImport({ deps })
    const init = deps.undo.mock.calls[0][0] as { action: { run(): { ok: boolean, text: string } } }
    return {
        page, run, report,
        act: () => init.action.run(),
        undo: async () => {
            const outcome = init.action.run()
            await vi.waitFor(() => expect(run.pluginImportRunning()).toBe(false))
            return { ok: outcome.ok, text: mmAlerts.normal.at(-1) ?? outcome.text }
        },
    }
}

const rowsWith = (page: Page, id: string): Entry[] => modulesOf(page).filter((slot) => slot.id === id)
const enabled = (page: Page): string[] => page.db.enabledModules as string[]

async function commit(): Promise<void> {
    const wait = await import('../commitWait')
    const deps = wait.productionRunCommitDeps()
    expect(await wait.saveAndWait(deps, deps.getMarkCount(), new AbortController().signal)).toBe('covered')
}

/** Turns the resident row into the stub the put-back mints from its acknowledged entry. */
async function stubRow(page: Page, id: string): Promise<void> {
    const entry = page.k.residency.moduleEntryOf(`${id}#0`)
    modulesOf(page)[modulesOf(page).findIndex((slot) => slot.id === id)] = moduleStubOf(entry!) as unknown as Entry
    page.flush()
}

async function storageList(page: Page): Promise<unknown> {
    const { readPluginStorageValue, readPluginUnitFromDb } = await import('src/ts/plugins/apiV3/pluginColdStorage')
    return readPluginStorageValue(page.db as never, HIDDEN_KEY, readPluginUnitFromDb(() => page.db as never))
}

const ROWS = ['m-hidden', 'm-hidden-ll2', 'm-hidden-ns', 'm-hidden-ll5']

describe('R11: Undo removes only what is unchanged', () => {
    test('unchanged rows (resident and stub), presets, sets and the done marker go; the stale id returns for a removed row; the list is refreshed; plugin data is equal (A5, A11)', async () => {
        const { page, undo } = await ran()
        await stubRow(page, 'm-hidden-ll2')
        const before = { plugins: JSON.stringify(page.db.plugins), hidden: JSON.stringify(await storageList(page)), folders: JSON.stringify(modulesOf(page)[0][FOLDERS_KEY]) }
        const { refreshModules } = await import('src/ts/process/modules')
        vi.mocked(refreshModules).mockClear()

        const outcome = await undo()

        expect(outcome.ok).toBe(true)
        for (const id of ROWS) {
            expect(rowsWith(page, id), id).toHaveLength(0)
        }
        // Only the stale id the import took out comes back; ids it never removed are not added.
        expect(enabled(page)).toEqual(['m-hidden'])
        expect(vi.mocked(refreshModules)).toHaveBeenCalled()
        const presets = readModulePresets(page.db.risutaniumModulePresets)
        expect(presets.kind === 'readable' ? presets.value.presets : []).toEqual([])
        const sets = readPersonaModuleSets(page.db.risutaniumPersonaModules)
        expect(sets.kind === 'readable' ? sets.value.sets : []).toEqual([])
        expect(importMarker(page.db as never, 'moduleManager')?.done).toBeUndefined()
        expect(JSON.stringify(page.db.plugins)).toBe(before.plugins)
        expect(JSON.stringify(await storageList(page))).toBe(before.hidden)
        expect(JSON.stringify(modulesOf(page)[0][FOLDERS_KEY])).toBe(before.folders)
    })

    test('M22: a resident row edited and committed since the import stays and is named; M35: its stale id is not re-added', async () => {
        const { page, undo } = await ran()
        ;(rowsWith(page, 'm-hidden')[0].lorebook as Entry[]).push({ key: 'edited', content: 'y' })
        page.flush()
        await commit()

        const outcome = await undo()

        expect(rowsWith(page, 'm-hidden')).toHaveLength(1)
        expect(enabled(page)).not.toContain('m-hidden')
        expect(outcome.text).toContain('Hidden m-hidden')
        expect(rowsWith(page, 'm-hidden-ll2')).toHaveLength(0)
    })

    test('M22: a resident row edited and not committed yet (the verdict is dirty) stays', async () => {
        const { page, undo } = await ran()
        ;(rowsWith(page, 'm-hidden-ns')[0].lorebook as Entry[]).push({ key: 'edited', content: 'y' })
        page.flush()

        await undo()

        expect(rowsWith(page, 'm-hidden-ns')).toHaveLength(1)
    })

    test('S2: a Studio folder added to a row and committed changes its stored unit, so the row stays', async () => {
        const { page, undo } = await ran()
        rowsWith(page, 'm-hidden-ll2')[0][folderKey] = { additional: { order: ['Mine'], of: [] } }
        page.flush()
        await commit()

        await undo()

        expect(rowsWith(page, 'm-hidden-ll2')).toHaveLength(1)
    })

    test('M22b: a row turned into a stub and renamed since stays; an untouched stub is removed', async () => {
        const { page, undo } = await ran()
        await stubRow(page, 'm-hidden-ll2')
        await stubRow(page, 'm-hidden-ns')
        const at = modulesOf(page).findIndex((slot) => slot.id === 'm-hidden-ns')
        modulesOf(page)[at] = { ...modulesOf(page)[at], name: 'Renamed stub' }
        page.flush()

        await undo()

        expect(rowsWith(page, 'm-hidden-ll2')).toHaveLength(0)
        expect(rowsWith(page, 'm-hidden-ns')).toHaveLength(1)
    })

    test('E2: a row whose id the user turned on since, or whose id a second slot holds, stays; the id is not re-added', async () => {
        const { page, undo } = await ran()
        enabled(page).push('m-hidden-ll2')
        modulesOf(page).push({ ...rowsWith(page, 'm-hidden-ns')[0] })
        page.flush()

        await undo()

        expect(rowsWith(page, 'm-hidden-ll2')).toHaveLength(1)
        expect(rowsWith(page, 'm-hidden-ns')).toHaveLength(2)
        expect(enabled(page)).toContain('m-hidden-ll2')
        expect(rowsWith(page, 'm-hidden')).toHaveLength(0)
        expect(enabled(page)).toContain('m-hidden')
    })

    test('E2b: a recorded stub whose id a second slot holds stays: the stub path has no verdict, so only the holder count keeps it', async () => {
        const { page, undo } = await ran()
        await stubRow(page, 'm-hidden-ns')
        const at = modulesOf(page).findIndex((slot) => slot.id === 'm-hidden-ns')
        modulesOf(page).push({ ...modulesOf(page)[at] })
        page.flush()

        await undo()

        expect(rowsWith(page, 'm-hidden-ns')).toHaveLength(2)
    })

    test('E3: a resident verdict that throws keeps the row and does not end the Undo half done', async () => {
        const { page, undo } = await ran()
        page.k.residency.moduleVerdict = () => { throw new Error('verdict failed') }

        const outcome = await undo()

        expect(outcome.ok).toBe(true)
        for (const id of ROWS) {
            expect(rowsWith(page, id), id).toHaveLength(1)
        }
        expect(importMarker(page.db as never, 'moduleManager')?.done).toBeUndefined()
    })

    test('M38 and M32: an edited preset and an edited persona set stay; a recorded default that still names its preset is cleared', async () => {
        const { page, undo } = await ran({ both: true })
        const { commitModulePresets } = await import('src/ts/process/modulePresets')
        const { commitPersonaModuleSets } = await import('src/ts/process/personaModuleSets')
        const presets = readModulePresets(page.db.risutaniumModulePresets)
        const stored = presets.kind === 'readable' ? presets.value : null
        expect(stored?.defaultMobile).toBe('Light')
        const edited = { ...stored!, presets: stored!.presets.map((entry) => entry.name === 'Light' ? { ...entry, modules: ['m-a'] } : entry) }
        expect(commitModulePresets(page.db as never, edited)).toBe('written')
        const sets = readPersonaModuleSets(page.db.risutaniumPersonaModules)
        const editedSets = { v: 1, sets: (sets.kind === 'readable' ? sets.value.sets : []).map((entry) => entry.persona === 'persona-uuid-2' ? { ...entry, modules: ['m-a'] } : entry) }
        expect(commitPersonaModuleSets(page.db as never, editedSets)).toBe('written')

        const outcome = await undo()

        const after = readModulePresets(page.db.risutaniumModulePresets)
        expect(after.kind === 'readable' ? after.value.presets.map((entry) => entry.name) : []).toEqual(['Light'])
        expect(after.kind === 'readable' ? after.value.defaultMobile : 'unreadable').toBeUndefined()
        expect(after.kind === 'readable' ? after.value.defaultDesktop : 'unreadable').toBeUndefined()
        const setsAfter = readPersonaModuleSets(page.db.risutaniumPersonaModules)
        expect(setsAfter.kind === 'readable' ? setsAfter.value.sets.map((entry) => entry.persona) : []).toEqual(['persona-uuid-2'])
        expect(outcome.text).toContain('Light')
        expect(outcome.text).toContain('Night Persona')
        expect(outcome.text).not.toContain('persona-uuid-2')
    })

    test('F2: an edited persona set of a persona that is gone is still named, by its id', async () => {
        const { page, undo } = await ran()
        const { commitPersonaModuleSets } = await import('src/ts/process/personaModuleSets')
        const sets = readPersonaModuleSets(page.db.risutaniumPersonaModules)
        const edited = { v: 1, sets: (sets.kind === 'readable' ? sets.value.sets : []).map((entry) => entry.persona === 'persona-uuid-2' ? { ...entry, modules: ['m-a'] } : entry) }
        expect(commitPersonaModuleSets(page.db as never, edited)).toBe('written')
        ;(page.db.personas as Entry[]).splice(1, 1)

        const outcome = await undo()

        expect(outcome.text).toContain('persona-uuid-2')
    })

    test('a row whose commit was never confirmed has no recorded entry and is never removed, only named', async () => {
        let untouched: Entry | null = null
        const { page, report, act } = await ran({}, async (started) => {
            await stubOut(started, 3)
            const entry = started.k.residency.moduleEntryOf(started.handles[3])
            untouched = modulesOf(started)[3]
            modulesOf(started)[3] = { ...(moduleStubOf(entry!) as unknown as Entry), name: 'Edited stub' }
            started.flush()
        })
        expect(report.stop).toBe('module-blocked')

        // The blocked stop ends before the folder pass, so the record holds no folders and the notice comes back at once.
        const outcome = act()
        expect(outcome.ok).toBe(true)
        expect(rowsWith(page, 'm-hidden')).toHaveLength(1)
        expect(outcome.text).toContain('Hidden m-hidden')
        // The block is lifted so the page can close its commit.
        modulesOf(page)[3] = untouched!
        page.flush()
    })
})

describe('R11b and R12: Undo refuses', () => {
    test('R11b: after the database object is replaced Undo refuses and removes nothing', async () => {
        const { page, undo } = await ran()
        const stores = await import('src/ts/stores.svelte')
        const real = (stores.DBState as { db: unknown }).db
        ;(stores.DBState as { db: unknown }).db = { modules: [], enabledModules: [], characters: [], plugins: [] }

        const outcome = await undo()
        ;(stores.DBState as { db: unknown }).db = real

        expect(outcome.ok).toBe(false)
        expect(rowsWith(page, 'm-hidden')).toHaveLength(1)
        expect(importMarker(page.db as never, 'moduleManager')?.done).toBeTypeOf('number')
    })

    test('R11b: while a restore runs Undo refuses', async () => {
        const { page, undo } = await ran()
        const { beginRestoreRun } = await import('src/ts/drive/restoreInProgress')
        const restore = beginRestoreRun()

        const outcome = await undo()
        restore.end('unchanged' as never)

        expect(outcome.ok).toBe(false)
        expect(rowsWith(page, 'm-hidden')).toHaveLength(1)
    })

    test('R12: under a held run lock Undo refuses and changes nothing', async () => {
        const { page, run, act } = await ran()
        const lock = run.takeRunLock()!

        const outcome = act()
        run.releaseRunLock(lock)

        expect(outcome.ok).toBe(false)
        expect(rowsWith(page, 'm-hidden')).toHaveLength(1)
        expect(importMarker(page.db as never, 'moduleManager')?.done).toBeTypeOf('number')
    })
})
