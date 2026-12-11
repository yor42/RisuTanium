/**
 * `fullOwnerForWrite` and `liveFullOwner` over the shared import rig: real module list, real module stubs minted from the
 * residency's entries, the production `loadModule` registered as the module loader, and real in-use holds. The character
 * mapping runs over the real `restoreArchivedForWriteQuiet` except where a test names an injected outcome, which pins the
 * mapping only; the real outcomes of the quiet helper are pinned in `coldCharacterAccess.quiet.test.ts`.
 *
 * Labels: T5-N14 (module part) and T5-N32 are new behaviour; each names the rule whose removal turns it red (M7 the
 * holder count before `acquireModule`, M33 every quiet `gone` permanent, the `edited` mapping, the lorebook check
 * on a resident module).
 */
import { describe, expect, test, vi } from 'vitest'
import { isModuleStub } from 'src/ts/storage/moduleStub'
import { moduleStubOf } from 'src/ts/storage/store2/moduleStubMatch'
import type { QuietWriteTarget } from 'src/ts/process/coldCharacterAccess'
import { charactersOf, currentProfile, installImportRigHooks, modulesOf, startPage, stubOut, type Entry, type Page } from './importRig.svelte'

vi.setConfig({ testTimeout: 40_000 })

installImportRigHooks()

let quietOverride: ((chaId: string) => Promise<QuietWriteTarget>) | null = null

/** The module under test, loaded after the page's modules are in place; `restoreArchivedForWriteQuiet` is the real one unless a test injects an outcome. */
async function access(): Promise<typeof import('../ownerAccess')> {
    quietOverride = null
    // The Studio and process modules the owner access imports reach the markdown parser, whose module-level effect reads
    // the selection store the page mock does not carry; the save-loop suites mock it the same way.
    vi.doMock('src/ts/parser/parser.svelte', () => ({ hasher: (text: string) => text }))
    vi.doMock('src/ts/process/coldCharacterAccess', async () => {
        const actual = await vi.importActual<typeof import('src/ts/process/coldCharacterAccess')>('src/ts/process/coldCharacterAccess')
        return {
            ...actual,
            restoreArchivedForWriteQuiet: (chaId: string) => quietOverride ? quietOverride(chaId) : actual.restoreArchivedForWriteQuiet(chaId),
        }
    })
    return import('../ownerAccess')
}

const signal = (): AbortSignal => new AbortController().signal

/** The hold count the acquire leaves: true while an in-use hold on the module is open. */
async function held(page: Page, id: string): Promise<boolean> {
    return page.holds.moduleHeld(id)
}

describe('T5-N14 modules that share an id are never written', () => {
    test('two resident modules with one id: shared ID, permanent, nothing held or changed', async () => {
        const page = await startPage(currentProfile())
        const { fullOwnerForWrite } = await access()
        modulesOf(page)[1].id = page.ids[0]
        const before = JSON.stringify(modulesOf(page))

        const result = await fullOwnerForWrite({ kind: 'module', id: page.ids[0] }, signal())

        expect(result).toEqual({ status: 'skip', reason: 'shared-id', transient: false, nominate: false })
        expect(await held(page, page.ids[0])).toBe(false)
        expect(JSON.stringify(modulesOf(page))).toBe(before)
    })

    test('a stub and a resident module with one id: shared ID, permanent, the stub stays unloaded', async () => {
        const page = await startPage(currentProfile())
        const { fullOwnerForWrite } = await access()
        await stubOut(page, 1)
        modulesOf(page)[0].id = page.ids[1]

        const result = await fullOwnerForWrite({ kind: 'module', id: page.ids[1] }, signal())

        expect(result).toEqual({ status: 'skip', reason: 'shared-id', transient: false, nominate: false })
        expect(isModuleStub(modulesOf(page)[1])).toBe(true)
        expect(await held(page, page.ids[1])).toBe(false)
    })

    test('no slot holds the id: deleted, permanent', async () => {
        const page = await startPage(currentProfile())
        const { fullOwnerForWrite } = await access()

        expect(await fullOwnerForWrite({ kind: 'module', id: 'no-such-module' }, signal()))
            .toEqual({ status: 'skip', reason: 'deleted', transient: false, nominate: false })
        expect(await held(page, 'no-such-module')).toBe(false)
    })
})

describe('fullOwnerForWrite for a module', () => {
    test('a resident module is held, not loaded here, and released on release()', async () => {
        const page = await startPage(currentProfile())
        const { fullOwnerForWrite } = await access()

        const result = await fullOwnerForWrite({ kind: 'module', id: page.ids[0] }, signal())

        expect(result).toMatchObject({ ref: { kind: 'module', id: page.ids[0] }, loadedHere: false })
        expect(await held(page, page.ids[0])).toBe(true)
        if ('release' in result) {
            result.release()
        }
        expect(await held(page, page.ids[0])).toBe(false)
    })

    test('a stub is loaded here through the production loader and becomes a live full owner', async () => {
        const page = await startPage(currentProfile())
        const { fullOwnerForWrite, liveFullOwner } = await access()
        await stubOut(page, 1)
        const ref = { kind: 'module', id: page.ids[1] } as const
        expect(liveFullOwner(ref)).toBeNull()

        const result = await fullOwnerForWrite(ref, signal())

        expect(result).toMatchObject({ loadedHere: true })
        expect(isModuleStub(modulesOf(page)[1])).toBe(false)
        const live = liveFullOwner(ref)
        expect(live).toMatchObject({ kind: 'module', index: 1 })
        expect(live?.kind === 'module' ? live.slot : null).toBe(modulesOf(page)[1])
        if ('release' in result) {
            result.release()
        }
        expect(await held(page, page.ids[1])).toBe(false)
    })

    test('T5-N32 a stub edited outside the app is permanent and leaves no hold', async () => {
        const page = await startPage(currentProfile())
        const { fullOwnerForWrite } = await access()
        await stubOut(page, 1)
        const entry = page.k.residency.moduleEntryOf(page.handles[1])
        modulesOf(page)[1] = { ...moduleStubOf(entry!), name: 'Renamed outside' } as unknown as Entry
        page.flush()

        const result = await fullOwnerForWrite({ kind: 'module', id: page.ids[1] }, signal())

        expect(result).toEqual({ status: 'skip', reason: 'changed-outside', transient: false, nominate: false })
        expect(await held(page, page.ids[1])).toBe(false)
        expect(isModuleStub(modulesOf(page)[1])).toBe(true)
    })

    test('a loader failure or a loader answering null is transient and leaves no hold', async () => {
        const page = await startPage(currentProfile())
        const { fullOwnerForWrite } = await access()
        await stubOut(page, 1)
        // The error class of the module graph the owner access was loaded with, so its `instanceof` sees it.
        const { registerModuleLoader, ModuleLoadError } = await import('src/ts/storage/store2/moduleAcquire')

        registerModuleLoader(async () => { throw new ModuleLoadError('unreadable', page.ids[1], 'M') })
        expect(await fullOwnerForWrite({ kind: 'module', id: page.ids[1] }, signal()))
            .toEqual({ status: 'skip', reason: 'could-not-be-loaded', transient: true, nominate: false })
        expect(await held(page, page.ids[1])).toBe(false)

        registerModuleLoader(async () => null)
        expect(await fullOwnerForWrite({ kind: 'module', id: page.ids[1] }, signal()))
            .toEqual({ status: 'skip', reason: 'could-not-be-loaded', transient: true, nominate: false })
        expect(await held(page, page.ids[1])).toBe(false)
        expect(isModuleStub(modulesOf(page)[1])).toBe(true)
    })

    test('a resident module with a damaged lorebook is acquired as it is: the repair question belongs to a load', async () => {
        const db = currentProfile()
        ;(db as unknown as { modules: Array<{ lorebook: unknown }> }).modules[0].lorebook = {}
        const page = await startPage(db)
        const { fullOwnerForWrite } = await access()

        const result = await fullOwnerForWrite({ kind: 'module', id: page.ids[0] }, signal())

        expect(result).toMatchObject({ loadedHere: false })
        if ('release' in result) {
            result.release()
        }
    })
})

describe('liveFullOwner', () => {
    test('a module needs exactly one holder and a full slot', async () => {
        const page = await startPage(currentProfile())
        const { liveFullOwner } = await access()

        expect(liveFullOwner({ kind: 'module', id: page.ids[0] })).toMatchObject({ kind: 'module', index: 0 })
        expect(liveFullOwner({ kind: 'module', id: 'no-such-module' })).toBeNull()
        modulesOf(page)[1].id = page.ids[0]
        expect(liveFullOwner({ kind: 'module', id: page.ids[0] })).toBeNull()
    })

    test('a character needs exactly one holder and a full body', async () => {
        const page = await startPage(currentProfile())
        const { liveFullOwner } = await access()
        const characters = charactersOf(page)
        const chaId = String(characters[0].chaId)

        const live = liveFullOwner({ kind: 'character', chaId })
        expect(live).toMatchObject({ kind: 'character', index: 0 })
        expect(live?.kind === 'character' ? live.holder : null).toBe(characters[0])

        characters[0].coldstorage = 'some-unit'
        expect(liveFullOwner({ kind: 'character', chaId })).toBeNull()
        delete characters[0].coldstorage
        characters.push({ ...JSON.parse(JSON.stringify(characters[0])) as Entry })
        expect(liveFullOwner({ kind: 'character', chaId })).toBeNull()
        expect(liveFullOwner({ kind: 'character', chaId: 'nobody' })).toBeNull()
    })
})

describe('T5-N32 the character mapping of fullOwnerForWrite (injected quiet outcomes)', () => {
    async function run(outcome: QuietWriteTarget) {
        const page = await startPage(currentProfile())
        const { fullOwnerForWrite } = await access()
        quietOverride = async () => outcome
        return fullOwnerForWrite({ kind: 'character', chaId: String(charactersOf(page)[0].chaId) }, signal())
    }

    test('ready is held with a no-op release and carries restoredHere', async () => {
        const result = await run({ status: 'ready', character: {} as never, index: 0, restoredHere: true })
        expect(result).toMatchObject({ loadedHere: true })
        expect(() => (result as { release(): void }).release()).not.toThrow()
        expect(await run({ status: 'ready', character: {} as never, index: 0, restoredHere: false })).toMatchObject({ loadedHere: false })
    })

    test('gone with a holder left is transient; with none it is deleted and permanent', async () => {
        expect(await run({ status: 'gone', holderRemains: true }))
            .toEqual({ status: 'skip', reason: 'could-not-be-loaded', transient: true, nominate: false })
        expect(await run({ status: 'gone', holderRemains: false }))
            .toEqual({ status: 'skip', reason: 'deleted', transient: false, nominate: false })
    })

    test('refused ambiguous is shared ID and permanent; any other refusal is transient', async () => {
        expect(await run({ status: 'refused', reason: 'ambiguous' }))
            .toEqual({ status: 'skip', reason: 'shared-id', transient: false, nominate: false })
        for (const reason of ['missing', 'unreadable', 'unavailable', 'damaged', 'mismatch'] as const) {
            expect(await run({ status: 'refused', reason }))
                .toEqual({ status: 'skip', reason: 'could-not-be-loaded', transient: true, nominate: false })
        }
    })

    test('a twin chaId reaches shared ID through the real quiet helper', async () => {
        const page = await startPage(currentProfile())
        const { fullOwnerForWrite } = await access()
        const characters = charactersOf(page)
        characters.push({ ...JSON.parse(JSON.stringify(characters[0])) as Entry })

        expect(await fullOwnerForWrite({ kind: 'character', chaId: String(characters[0].chaId) }, signal()))
            .toEqual({ status: 'skip', reason: 'shared-id', transient: false, nominate: false })
    })
})
