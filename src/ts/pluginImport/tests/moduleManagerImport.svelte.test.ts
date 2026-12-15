/**
 * The module-manager import through the library run, over the shared import rig: the real save loop and change effects, the
 * real residency and module commit verdict, the real meta writers. The fixture is built like the producer leaves its data
 * (`moduleManagerFixture.ts`). A pass here says nothing about a native backend.
 *
 * Labels: regression reproducers are new-feature tests (the phase does not exist on the base, so each one's red reason is the
 * missing import); the guards name the rule whose removal turns them red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { importMarker } from 'src/ts/characterMeta'
import { readModulePresets } from 'src/ts/process/modulePresets'
import { readPersonaModuleSets } from 'src/ts/process/personaModuleSets'
import { moduleStubOf } from 'src/ts/storage/store2/moduleStubMatch'
import type { RunCommitDeps } from '../commitWait'
import { charactersOf, installImportRigHooks, modulesOf, stubOut, type Entry, type Page } from './importRig.svelte'
import { HIDDEN_KEY, FOLDERS_KEY, folderValue, depsOf, installMmMocks, mmAlerts, mmBoot, mmProfile, ready, type MmOptions } from './moduleManagerFixture'

vi.setConfig({ testTimeout: 60_000 })

installImportRigHooks()

type RunModule = typeof import('../run')
let text: typeof import('src/lang').language
let folderKey = ''
/** The save request of the run, after the meta and the rows batch, that falls in the folder pass. */
const FOLDER_PASS_REQUEST = 3

beforeEach(() => {
    installMmMocks()
})

async function runModule(): Promise<RunModule> {
    folderKey = (await import('src/ts/studio/assets/assetOwnerKeys')).ASSET_FOLDER_KEY
    const run = await import('../run')
    text = (await import('src/lang')).language
    return run
}

async function start(options: MmOptions = {}): Promise<{ page: Page, run: RunModule }> {
    const page = await ready(await mmProfile(options))
    return { page, run: await runModule() }
}

const rowsWith = (page: Page, id: string): Entry[] => modulesOf(page).filter((slot) => slot.id === id)
const presetsOf = (page: Page) => {
    const read = readModulePresets(page.db.risutaniumModulePresets)
    return read.kind === 'readable' ? read.value : null
}
const setsOf = (page: Page): Record<string, string[]> => {
    const read = readPersonaModuleSets(page.db.risutaniumPersonaModules)
    return read.kind === 'readable' ? Object.fromEntries(read.value.sets.map((entry) => [entry.persona, entry.modules])) : {}
}
const skipsOf = (report: Awaited<ReturnType<RunModule['runPluginImport']>>, reason: string) => report.skips.filter((entry) => entry.source === 'moduleManager' && entry.reason === reason)
const docOf = (slot: Entry): { additional: { order: string[], of: [string, string][] } } | undefined => slot[folderKey] as never
const finalNotice = (): string => mmAlerts.normal[mmAlerts.normal.length - 1] ?? ''

async function storageList(page: Page): Promise<unknown> {
    const { readPluginStorageValue, readPluginUnitFromDb } = await import('src/ts/plugins/apiV3/pluginColdStorage')
    return readPluginStorageValue(page.db as never, HIDDEN_KEY, readPluginUnitFromDb(() => page.db as never))
}

describe('R1, R1b, R7: presets and device defaults', () => {
    test('R1: shape A and shape B presets are imported with the globally enabled ids, and a lone default is not copied (A1)', async () => {
        const { page, run } = await start()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        const stored = presetsOf(page)
        expect(stored?.presets).toEqual([
            { name: '기본', modules: ['m-a'] },
            { name: 'Light', modules: ['m-b', 'm-gone', 'm-hidden-ll5'] },
            { name: 'Night', modules: ['m-a'] },
        ])
        expect(stored?.defaultMobile).toBeUndefined()
        expect(stored?.defaultDesktop).toBeUndefined()
        expect(report.imported.presets).toBe(3)
        expect(report.imported.defaults).toBe(0)
        expect(skipsOf(report, 'default-not-copied')).toEqual([{ reason: 'default-not-copied', transient: false, source: 'moduleManager', count: 1, name: undefined }])
    })

    test('R1b: with both defaults, the fork gets both where it has none', async () => {
        const { page, run } = await start({ both: true })

        const report = await run.runPluginImport({ deps: depsOf(run) })

        const stored = presetsOf(page)
        expect(stored?.defaultMobile).toBe('Light')
        expect(stored?.defaultDesktop).toBe('기본')
        expect(report.imported.defaults).toBe(2)
        expect(finalNotice()).toContain(text.pluginImportModuleDefaults('Light', '기본'))
        expect(finalNotice()).toContain('"Light" set as the phone default.')
        expect(finalNotice()).toContain('"기본" set as the PC default.')
    })

    test('F6: one preset that is both defaults is named once, as the phone and PC default', async () => {
        const { page, run } = await start({ sameDefault: true })

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(presetsOf(page)?.defaultMobile).toBe('Light')
        expect(presetsOf(page)?.defaultDesktop).toBe('Light')
        expect(report.imported.defaults).toBe(2)
        expect(finalNotice()).toContain('"Light" set as the phone and PC default.')
        expect(finalNotice()).not.toContain('set as the phone default')
    })

    test('R7: an existing fork default is kept and only the missing kind is set', async () => {
        const { page, run } = await start({ both: true, forkDefaultMobile: true })

        await run.runPluginImport({ deps: depsOf(run) })

        const stored = presetsOf(page)
        expect(stored?.defaultMobile).toBe('Mine')
        expect(stored?.defaultDesktop).toBe('기본')
    })
})

describe('R2: persona sets', () => {
    test('persona sets are imported for personas the app holds; a persona it does not hold is counted', async () => {
        const { page, run } = await start()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(setsOf(page)).toEqual({ 'persona-uuid-1': ['m-a', 'm-b', 'm-hidden-ll3'], 'persona-uuid-2': ['m-b', 'ns-p'] })
        expect(report.imported.personaSets).toBe(2)
        expect(skipsOf(report, 'persona-not-found')).toEqual([{ reason: 'persona-not-found', transient: false, source: 'moduleManager', count: 1, name: undefined }])
    })
})

describe('R3, R3b, R3c: hidden modules become rows', () => {
    test('R3: a hidden module becomes one stored row without enabled, its stale id leaves enabledModules, the row is in the acknowledged index, the module list is refreshed and the boot write is marked', async () => {
        const { page, run } = await start()
        const { refreshModules } = await import('src/ts/process/modules')

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.stop).toBeNull()
        const rows = rowsWith(page, 'm-hidden')
        expect(rows).toHaveLength(1)
        expect(Object.hasOwn(rows[0], 'enabled')).toBe(false)
        expect((page.db.enabledModules as string[])).not.toContain('m-hidden')
        expect(page.k.residency.moduleEntryOf('m-hidden#0')).not.toBeNull()
        const stored = await page.k.residency.readModule('m-hidden#0')
        expect(stored.status).toBe('ok')
        expect(refreshModules).toHaveBeenCalled()
        expect(mmBoot.mark).toHaveBeenCalled()
        expect(report.done).toContain('moduleManager')
        expect(importMarker(page.db as never, 'moduleManager')?.done).toBeTypeOf('number')
        expect(report.record.moduleRows?.find((row) => row.id === 'm-hidden')?.entry).not.toBeNull()
    })

    test('R3b: a low-level hidden module that something names is skipped and named, by id or namespace, loaded or global; one nothing names becomes a row (MC-12138)', async () => {
        const { page, run } = await start()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        // ns-ll: the integration string. m-hidden-ll3: a persona set imported in this run. m-hidden-ll4: a chat's module list.
        for (const id of ['m-hidden-ll', 'm-hidden-ll3', 'm-hidden-ll4']) {
            expect(rowsWith(page, id), id).toHaveLength(0)
        }
        expect(skipsOf(report, 'low-level-in-use').map((entry) => entry.name).sort()).toEqual(['Hidden m-hidden-ll', 'Hidden m-hidden-ll3', 'Hidden m-hidden-ll4'])
        expect(rowsWith(page, 'm-hidden-ll2')).toHaveLength(1)
        expect(report.done).toContain('moduleManager')
        // The final notice names each module left out, not only the count.
        const notice = finalNotice()
        expect(notice).toContain(text.pluginImportLowLevelLeftOut('Hidden m-hidden-ll, Hidden m-hidden-ll3, Hidden m-hidden-ll4'))
    })

    test('E6: a preset copied as a device default counts as turning a low-level module on; the same preset not copied does not', async () => {
        const withDefaults = await start({ both: true })
        await withDefaults.run.runPluginImport({ deps: depsOf(withDefaults.run) })
        expect(rowsWith(withDefaults.page, 'm-hidden-ll5')).toHaveLength(0)

        const without = await start()
        await without.run.runPluginImport({ deps: depsOf(without.run) })
        expect(rowsWith(without.page, 'm-hidden-ll5')).toHaveLength(1)
    })

    test('R3c: the report counts imported rows that a loaded character, chat or persona set turns on, by id or namespace, and says archived characters were not checked', async () => {
        const { page, run } = await start()
        // An archived slot, as the put-back leaves one: not loaded, so its module list is never read.
        const { stubFromEntry } = await import('src/ts/storage/store2/codec')
        const unit = page.k.context.previous.entities.get(`${String(charactersOf(page)[2].chaId)}#0`) as string
        const entry = page.k.residency.entryOf(unit)
        charactersOf(page)[2] = stubFromEntry(entry!) as Entry
        page.flush()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        // m-hidden by the character's own list; m-hidden-ns by its namespace in the persona set imported in this run.
        expect(report.hiddenInUse).toBe(2)
        expect(report.archivedNotChecked).toBe(true)
        expect(finalNotice()).toContain(text.pluginImportHiddenInUse(2))
        expect(finalNotice()).toContain((await import('src/lang')).language.pluginImportArchivedNotChecked)
    })

    test('R3c: without an archived character the archived line is not shown', async () => {
        const { page, run } = await start()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(page.db.characters).toBeDefined()
        expect(report.archivedNotChecked).toBe(false)
    })
})

describe('R4: module-manager folders', () => {
    test('nested names read as "Parent / Child", an orphan path keeps its own name, an orphan mapping creates nothing', async () => {
        const { page, run } = await start()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        const doc = docOf(modulesOf(page)[0])
        expect(doc?.additional.order).toEqual(['Scenes', 'Scenes / Night', 'Orphan / Deep'])
        expect(doc?.additional.of).toContainEqual(['bg1', 'Scenes / Night'])
        expect(doc?.additional.of).toContainEqual(['bg2', 'Scenes'])
        expect(doc?.additional.of).toHaveLength(2)
        expect(report.imported.folders).toBe(3)
        const stored = await page.k.residency.readModule('m-a#0')
        expect(stored.status === 'ok' && docOf(stored.value as unknown as Entry)?.additional.order).toEqual(['Scenes', 'Scenes / Night', 'Orphan / Deep'])
    })

    test('E8: a hidden row whose folder value is unreadable is still pushed, with a skip under module-manager; an absent value writes no document', async () => {
        const { page, run } = await start({ badFolderOnHidden: true })

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(rowsWith(page, 'm-hidden')).toHaveLength(1)
        expect(skipsOf(report, 'plugin-unreadable').map((entry) => entry.name)).toContain('Hidden m-hidden')
        expect(rowsWith(page, 'm-hidden-ll2')[0][folderKey]).toBeUndefined()
        expect(rowsWith(page, 'm-hidden')[0][FOLDERS_KEY]).toBe('not an object')
    })
})

describe('R5: plugin data and character module lists stay as they were (I1, I2)', () => {
    test('compatibility guard: plugin entries, the hidden list, the folder values and character and chat module lists are equal after the run and after an edit of an imported row', async () => {
        const { page, run } = await start()
        const before = {
            plugins: JSON.stringify(page.db.plugins),
            hidden: JSON.stringify(await storageList(page)),
            folders: JSON.stringify(modulesOf(page)[0][FOLDERS_KEY]),
            char: JSON.stringify(charactersOf(page).map((entry) => [entry.modules, (entry.chats as Entry[]).map((chat) => chat.modules)])),
        }
        const check = async (): Promise<void> => {
            expect(JSON.stringify(page.db.plugins)).toBe(before.plugins)
            expect(JSON.stringify(await storageList(page))).toBe(before.hidden)
            expect(JSON.stringify(modulesOf(page)[0][FOLDERS_KEY])).toBe(before.folders)
            expect(JSON.stringify(charactersOf(page).map((entry) => [entry.modules, (entry.chats as Entry[]).map((chat) => chat.modules)]))).toBe(before.char)
        }

        await run.runPluginImport({ deps: depsOf(run) })
        await check()
        // An edit of the imported row must not reach the plugin's copy.
        ;(rowsWith(page, 'm-hidden')[0].lorebook as Entry[]).push({ key: 'edited', content: 'y' })
        page.flush()
        await check()
    })
})

describe('R6: the app wins', () => {
    test('a fork preset (case folded), an existing persona set and an existing row are kept and counted', async () => {
        const { page, run } = await start({ forkWins: true })

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(presetsOf(page)?.presets.map((entry) => entry.name)).toEqual(['light', '기본', 'Night'])
        expect(setsOf(page)['persona-uuid-1']).toEqual(['m-b'])
        expect(rowsWith(page, 'm-hidden')).toHaveLength(1)
        expect(rowsWith(page, 'm-hidden')[0].name).toBe('Existing row')
        expect(report.kept).toBe(3)
    })
})

describe('R8: lifecycle: done only after confirmed saves', () => {
    test('R8: a meta commit that never confirms stops the run before any row and sets no done, not even in memory', async () => {
        const { page, run } = await start()
        const deps = depsOf(run)
        const flag = { stopped: false }
        const commit: RunCommitDeps = { ...deps.commit, isStopped: () => flag.stopped, requestSaveNow: () => { deps.commit.requestSaveNow(); flag.stopped = true }, afterNextCommit: () => {} }

        const report = await run.runPluginImport({ deps: { ...deps, commit } })

        expect(report.stop).toBe('save-unconfirmed')
        expect(report.done).not.toContain('moduleManager')
        expect(importMarker(page.db as never, 'moduleManager')).toBeUndefined()
        expect(rowsWith(page, 'm-hidden')).toHaveLength(0)
        expect(run.pluginImportRunning()).toBe(false)
    })

    test('R8d: a stop in the folder pass of a module the app already held, after the rows were confirmed, sets no done (the stop check before markDone)', async () => {
        const { page, run } = await start()
        const deps = depsOf(run)
        // The meta and the rows confirm; a later save request, in the folder pass, is the one that never does.
        const flag = { stopped: false, requests: 0 }
        const commit: RunCommitDeps = {
            ...deps.commit,
            isStopped: () => flag.stopped,
            requestSaveNow: () => {
                deps.commit.requestSaveNow()
                flag.requests++
                if (flag.requests >= FOLDER_PASS_REQUEST) {
                    flag.stopped = true
                }
            },
        }

        const report = await run.runPluginImport({ deps: { ...deps, commit } })

        expect(report.imported.modules).toBe(4)
        // The folder pass ran before the stop: its own save request is the one that never confirmed.
        expect(report.imported.folders).toBeGreaterThan(0)
        expect(report.stop).toBe('save-unconfirmed')
        expect(report.skips.some((entry) => entry.transient)).toBe(false)
        expect(report.done).not.toContain('moduleManager')
        expect(importMarker(page.db as never, 'moduleManager')?.done).toBeUndefined()
    })

    test('R8b: a module commit blocked by an edited stub is the module-blocked stop and sets no done; the rows stay in memory', async () => {
        const { page, run } = await start()
        await stubOut(page, 3)
        const entry = page.k.residency.moduleEntryOf(page.handles[3])
        modulesOf(page)[3] = { ...(moduleStubOf(entry!) as unknown as Entry), name: 'Edited stub' }
        page.flush()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.stop).toBe('module-blocked')
        // The stop comes from the rows' own verdict, before the folder pass reads any module.
        expect(report.skips.some((entry) => entry.source === 'moduleManager' && entry.reason === 'changed-outside')).toBe(false)
        expect(report.done).not.toContain('moduleManager')
        expect(importMarker(page.db as never, 'moduleManager')?.done).toBeUndefined()
        expect(rowsWith(page, 'm-hidden')).toHaveLength(1)
        expect(report.record.moduleRows?.every((row) => row.entry === null)).toBe(true)
        expect(finalNotice()).toContain('blocking saves')
    })

    test('R8c: a rerun under the same hold names the row as not saved and sets no done (the guard against "in memory is stored")', async () => {
        const { page, run } = await start()
        await stubOut(page, 3)
        const entry = page.k.residency.moduleEntryOf(page.handles[3])
        modulesOf(page)[3] = { ...(moduleStubOf(entry!) as unknown as Entry), name: 'Edited stub' }
        page.flush()
        await run.runPluginImport({ deps: depsOf(run) })

        const again = await run.runPluginImport({ deps: depsOf(run) })

        expect(again.done).not.toContain('moduleManager')
        expect(importMarker(page.db as never, 'moduleManager')?.done).toBeUndefined()
        expect(skipsOf(again, 'not-saved').every((skip) => skip.transient)).toBe(true)
        expect(skipsOf(again, 'not-saved').map((skip) => skip.name)).toContain('Hidden m-hidden')
        expect(rowsWith(page, 'm-hidden')).toHaveLength(1)
    })
})

describe('R8e: a module-manager folder document held only in memory', () => {
    test('T5 a rerun after a refused folder save names the module not saved and sets no done while the stored unit lacks the document', async () => {
        const { page, run } = await start({ noHidden: true })
        await stubOut(page, 3)
        const entry = page.k.residency.moduleEntryOf(page.handles[3])
        // An edited stub holds the module set whole, so every other module's commit reads blocked.
        modulesOf(page)[3] = { ...(moduleStubOf(entry!) as unknown as Entry), name: 'Edited stub' }
        page.flush()
        const first = await run.runPluginImport({ only: 'moduleManager', deps: depsOf(run) })
        expect(first.stop).toBe('module-blocked')
        expect(docOf(modulesOf(page)[0])?.additional.order).toEqual(['Scenes', 'Scenes / Night', 'Orphan / Deep'])

        const again = await run.runPluginImport({ only: 'moduleManager', deps: depsOf(run) })

        const stored = await page.k.residency.readModule('m-a#0')
        expect(stored.status === 'ok' && docOf(stored.value as unknown as Entry)).toBeFalsy()
        expect(again.done).not.toContain('moduleManager')
        expect(importMarker(page.db as never, 'moduleManager')?.done).toBeUndefined()
        expect(skipsOf(again, 'not-saved').map((skip) => [skip.transient, skip.name])).toEqual([[true, 'Module A']])
        expect(again.stop).toBeNull()
    })

    // New-behaviour guard (fails on the pre-fix base, which has no fresh wait): Cancel during the fresh wait is the run's stop.
    test('Cancel during the module-manager fresh wait before done stops the run and sets no done', async () => {
        const { page, run } = await start({ noHidden: true })
        await stubOut(page, 3)
        const entry = page.k.residency.moduleEntryOf(page.handles[3])
        modulesOf(page)[3] = { ...(moduleStubOf(entry!) as unknown as Entry), name: 'Edited stub' }
        page.flush()
        const first = await run.runPluginImport({ only: 'moduleManager', deps: depsOf(run) })
        expect(first.stop).toBe('module-blocked')

        const base = depsOf(run)
        const commit: RunCommitDeps = { ...base.commit, requestSaveNow: () => { base.commit.requestSaveNow(); run.cancelPluginImport() } }
        const again = await run.runPluginImport({ only: 'moduleManager', deps: { ...base, commit } })

        expect(again.stop).toBe('cancelled')
        expect(importMarker(page.db as never, 'moduleManager')?.done).toBeUndefined()
    })
})

describe('R9: unreadable fork fields are never overwritten', () => {
    test('R9: an unreadable preset root stays the same value, the sets still import, the skip is transient and no done is set', async () => {
        const { page, run } = await start({ unreadablePresets: true })
        const before = JSON.stringify(page.db.risutaniumModulePresets)

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(JSON.stringify(page.db.risutaniumModulePresets)).toBe(before)
        expect(setsOf(page)['persona-uuid-1']).toBeDefined()
        expect(skipsOf(report, 'presets-unreadable')).toEqual([{ reason: 'presets-unreadable', transient: true, source: 'moduleManager', count: 1, name: undefined }])
        expect(report.done).not.toContain('moduleManager')
        expect(rowsWith(page, 'm-hidden')).toHaveLength(1)
    })

    test('R9: an unreadable persona-set root stays the same value, the presets still import and no done is set', async () => {
        const { page, run } = await start({ unreadableSets: true })
        const before = JSON.stringify(page.db.risutaniumPersonaModules)

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(JSON.stringify(page.db.risutaniumPersonaModules)).toBe(before)
        expect(presetsOf(page)?.presets).toHaveLength(3)
        expect(skipsOf(report, 'persona-sets-unreadable')).toHaveLength(1)
        expect(report.done).not.toContain('moduleManager')
    })

    test('R9b: a transient folder skip on an existing module is attributed to module-manager and withholds its done only', async () => {
        const { page, run } = await start()
        await stubOut(page, 0)
        const { registerModuleLoader, ModuleLoadError } = await import('src/ts/storage/store2/moduleAcquire')
        registerModuleLoader(async () => { throw new ModuleLoadError('unreadable', page.ids[0], 'M') })

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.skips.filter((skip) => skip.reason === 'could-not-be-loaded').map((skip) => [skip.source, skip.transient])).toEqual([['moduleManager', true]])
        expect(report.done).not.toContain('moduleManager')
        expect(importMarker(page.db as never, 'assetGod')?.done).toBeTypeOf('number')
    })

    test('R9c: a folder value the plugin wrote in a shape this build cannot read is a permanent skip attributed to module-manager, named, and done is still set', async () => {
        const { page, run } = await start()
        modulesOf(page)[1][FOLDERS_KEY] = 'not an object'
        page.flush()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(skipsOf(report, 'plugin-unreadable').map((entry) => [entry.name, entry.transient])).toContainEqual(['Module B', false])
        expect(report.skips.filter((entry) => entry.source === 'assetGod' && entry.reason === 'plugin-unreadable')).toEqual([])
        expect(modulesOf(page)[1][FOLDERS_KEY]).toBe('not an object')
        expect(report.done).toContain('moduleManager')
    })
})

describe('R9d: a shared module id', () => {
    test('F5: a later holder of the id that carries module-manager folders is counted as skipped even when the first holder carries none', async () => {
        const { page, run } = await start()
        modulesOf(page).push({ ...modulesOf(page)[1], [FOLDERS_KEY]: folderValue() })
        page.flush()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(skipsOf(report, 'shared-id').map((entry) => [entry.name, entry.count])).toEqual([['Module B', 1]])
        expect(report.done).toContain('moduleManager')
    })

    test('F5: holders of the id that carry no module-manager folders are skipped silently', async () => {
        const { page, run } = await start()
        modulesOf(page).push({ ...modulesOf(page)[1] })
        page.flush()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(skipsOf(report, 'shared-id')).toEqual([])
    })
})

describe('R10: a rerun', () => {
    test('the first run counts what it wrote and posts one Undo; a rerun writes nothing and posts none', async () => {
        const { page, run } = await start()
        const first = depsOf(run)

        const report = await run.runPluginImport({ deps: first })

        expect(report.imported).toMatchObject({ presets: 3, personaSets: 2, modules: 4 })
        expect(first.undo).toHaveBeenCalledTimes(1)
        const stored = JSON.stringify([page.db.risutaniumModulePresets, page.db.risutaniumPersonaModules, page.db.enabledModules])
        const rows = modulesOf(page).length
        const second = depsOf(run)

        const again = await run.runPluginImport({ deps: second })

        expect(again.imported).toMatchObject({ presets: 0, personaSets: 0, modules: 0, defaults: 0 })
        expect(JSON.stringify([page.db.risutaniumModulePresets, page.db.risutaniumPersonaModules, page.db.enabledModules])).toBe(stored)
        expect(modulesOf(page)).toHaveLength(rows)
        expect(second.undo).not.toHaveBeenCalled()
    })
})

describe('R16: the memory budget', () => {
    test('a small budget stops with the memory stop after a batch, counts what was not reached, and a rerun completes', async () => {
        const { page, run } = await start({ bulk: 12 })

        const report = await run.runPluginImport({ budgetBytes: 1, moduleBatchUnits: 1, deps: depsOf(run) })

        expect(report.stop).toBe('memory')
        expect(report.notReached).toBeGreaterThan(0)
        expect(report.done).not.toContain('moduleManager')
        const first = modulesOf(page).length

        const again = await run.runPluginImport({ moduleBatchUnits: 1, deps: depsOf(run) })

        expect(again.stop).toBeNull()
        expect(modulesOf(page).length).toBeGreaterThan(first)
        expect(rowsWith(page, 'bulk-11')).toHaveLength(1)
        expect(again.done).toContain('moduleManager')
    })
})

describe('R14: only the module-manager source', () => {
    test('only moduleManager runs that phase alone', async () => {
        const { page, run } = await start({ openMarkers: true })

        const report = await run.runPluginImport({ only: 'moduleManager', deps: depsOf(run) })

        expect(report.done).toEqual(['moduleManager'])
        expect(presetsOf(page)?.presets).toHaveLength(3)
        expect(importMarker(page.db as never, 'cmv5')).toBeUndefined()
    })
})
