/**
 * The module and preset layer under the client: which modules are listable, which are in scope, that a stub is never
 * composed, that module and preset text reaches a result only through `partText`, and that a module's scope follows the
 * admitted targets of the run and nothing else.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))

import { DBState } from 'src/ts/stores.svelte'
import { registerIrisTarget } from 'src/ts/iris/irisTarget'
import {
    admitModule, attachedModuleRefs, listableModules, listablePresets, loadAdmitted, loadAdmittedModule, loadAdmittedPreset, type ListedModule,
} from '../appDataAdmit'
import { entryCount, isTextPart, partText } from '../appDataText'
import { moduleScopeOf } from '../appDataModules'
import { grantOnce } from '../appDataRun'
import { admitItem } from '../appDataAdmit'
import { CONNECTION_KEY, admittedSourceOf, makeCharacter, makeDb } from './fixtures'
import { install, startRun } from './clientFixtures'
import { makeLoadedModule, makeLore, makeModule, makePreset, stubOfModule } from './moduleFixtures'

function listedOf(modules: unknown[], id: string): ListedModule {
    const found = listableModules(modules).find((item) => item.id === id)
    if (!found) {
        throw new Error(`module ${id} is not listable`)
    }
    return found
}

describe('phase 1 of modules', () => {
    test('a module is listable when it is an object with a non-empty string id held once; a stub is listable too', () => {
        const plain = makeModule({ id: 'plain', name: 'Plain' })
        const stub = stubOfModule(makeModule({ id: 'stubbed', name: 'Stubbed' }))
        const twin1 = makeModule({ id: 'twin' })
        const twin2 = makeModule({ id: 'twin' })
        const noId = { ...makeModule(), id: '' }
        const junk: unknown[] = [plain, stub, twin1, twin2, noId, null, 5, 'x', [], { id: 7 }]
        expect(listableModules(junk).map((item) => item.id)).toEqual(['plain', 'stubbed'])
    })

    test('admission needs the id in the module scope', () => {
        const modules = [makeModule({ id: 'a' }), makeModule({ id: 'b' })]
        expect(admitModule(listedOf(modules, 'a'), new Set(['a']))).not.toBeNull()
        expect(admitModule(listedOf(modules, 'b'), new Set(['a']))).toBeNull()
        expect(admitModule(listedOf(modules, 'b'), new Set())).toBeNull()
    })
})

describe('phase 2 of modules', () => {
    test('a stub is not-loaded and a loaded module composes only the allow-listed fields', () => {
        const modules = [stubOfModule(makeModule({ id: 'stubbed' })), makeLoadedModule({ id: 'full', name: 'Full', namespace: 'ns-full' })]
        const scope = new Set(['stubbed', 'full'])
        const stubbed = admitModule(listedOf(modules, 'stubbed'), scope)!
        expect(loadAdmittedModule(stubbed, { db: makeDb() })).toEqual({ status: 'not-loaded' })
        const loaded = loadAdmittedModule(admitModule(listedOf(modules, 'full'), scope)!, { db: makeDb() })
        expect(loaded.status).toBe('ok')
        if (loaded.status === 'ok') {
            expect(partText(loaded.source, 'info')).toBe(`name: Full\nid: full\nnamespace: ns-full\ndescription: ${modules[1].description}`)
            for (const part of ['info', 'lorebook', 'regex', 'scripts', 'background'] as const) {
                expect(partText(loaded.source, part)).not.toContain('sk-SYNTH')
            }
        }
    })

    test('lore, regex and trigger of a module use the character composers', async () => {
        const trigger = { comment: 'tg', type: 'start', conditions: [], effect: [] }
        const regex = { comment: 'rx', in: 'a', out: 'b', type: 'editinput', flag: 'g' }
        const module = makeModule({ id: 'm', lorebook: [makeLore('lore body', 'kk')], regex: [regex], trigger: [trigger as never], backgroundEmbedding: '<b>bg</b>' })
        const owner = makeCharacter({ globalLore: [makeLore('lore body', 'kk')], customscript: [regex], triggerscript: [trigger as never] })
        const loaded = loadAdmittedModule(admitModule(listedOf([module], 'm'), new Set(['m']))!, { db: makeDb() })
        if (loaded.status !== 'ok') {
            throw new Error('module did not load')
        }
        const character = await admittedSourceOf(owner)
        for (const part of ['lorebook', 'regex', 'scripts'] as const) {
            expect(partText(loaded.source, part)).toBe(partText(character, part))
            expect(entryCount(loaded.source, part)).toBe(1)
            expect(isTextPart(part)).toBe(false)
        }
        expect(partText(loaded.source, 'background')).toBe('backgroundEmbedding: <b>bg</b>')
    })

    test('module text is redacted as a whole before it is sliced', () => {
        const module = makeModule({ id: 'm', description: `use ${CONNECTION_KEY} now`, lorebook: [makeLore(`x ${CONNECTION_KEY}`)] })
        const loaded = loadAdmittedModule(admitModule(listedOf([module], 'm'), new Set(['m']))!, { db: makeDb() })
        if (loaded.status !== 'ok') {
            throw new Error('module did not load')
        }
        expect(partText(loaded.source, 'info')).not.toContain(CONNECTION_KEY)
        expect(partText(loaded.source, 'lorebook', 0)).not.toContain(CONNECTION_KEY)
    })
})

describe('presets', () => {
    test('every object preset with a non-empty id held once is listable; the allow-listed fields are composed and no secret field', async () => {
        const alpha = makePreset('Alpha')
        const beta = makePreset('Beta', { mainPrompt: 'beta main' })
        const dup1 = makePreset('Dup', { id: 'dup' })
        const dup2 = makePreset('Dup', { id: 'dup' })
        const listed = listablePresets([alpha, beta, dup1, dup2, null, 5, { ...alpha, id: '' }], 0)
        expect(listed.map((item) => item.name)).toEqual(['Alpha', 'Beta'])
        expect(listed.map((item) => item.active)).toEqual([true, false])
        const loaded = await loadAdmittedPreset(listed[1], { db: makeDb(), working: null })
        if (loaded.status !== 'ok') {
            throw new Error('preset did not load')
        }
        const info = partText(loaded.source, 'info')
        expect(info).toContain('mainPrompt: beta main')
        expect(info).not.toContain('sk-SYNTH')
        expect(partText(loaded.source, 'prompt_template')).not.toContain('sk-SYNTH')
        expect(entryCount(loaded.source, 'prompt_template')).toBe(2)
        expect(entryCount(loaded.source, 'regex')).toBe(1)
    })
})

describe('moduleScopeOf', () => {
    test('the scope is the modules the admitted targets hold, by id or non-empty namespace', async () => {
        const mA = makeModule({ id: 'm-a' })
        const mB = makeModule({ id: 'm-b', namespace: 'ns-b' })
        const mC = makeModule({ id: 'm-c', namespace: '' })
        const alice = makeCharacter({ name: 'Alice', modules: ['m-a', 'ns-b', ''] })
        install([alice], { modules: [mA, mB, mC] })
        const run = startRun(alice)
        const scope = await moduleScopeOf(run.toolLoop, DBState.db.characters, DBState.db.modules, { db: DBState.db })
        expect([...scope].sort()).toEqual(['m-a', 'm-b'])
    })

    test('a private or unreadable target and a once-granted character add nothing', async () => {
        const mA = makeModule({ id: 'm-a' })
        const mC = makeModule({ id: 'm-c' })
        const alice = makeCharacter({ name: 'Alice', modules: ['m-a'], license: 'private' })
        const bob = makeCharacter({ name: 'Bob', modules: ['m-c'] })
        install([alice, bob], { modules: [mA, mC] })
        const run = startRun(alice)
        expect((await moduleScopeOf(run.toolLoop, DBState.db.characters, DBState.db.modules, { db: DBState.db })).size).toBe(0)
        grantOnce(run.toolLoop, bob.chaId)
        expect((await moduleScopeOf(run.toolLoop, DBState.db.characters, DBState.db.modules, { db: DBState.db })).size).toBe(0)
        registerIrisTarget(run.toolLoop, Object.freeze({ kind: 'character-id' as const, chaId: bob.chaId }))
        expect([...(await moduleScopeOf(run.toolLoop, DBState.db.characters, DBState.db.modules, { db: DBState.db }))]).toEqual(['m-c'])
    })

    test('attachedModuleRefs keeps the string refs of a character source only', async () => {
        const owner = makeCharacter({ modules: ['a', 5 as unknown as string, 'b'] })
        const item = admitItem(owner, [owner], new Set([owner.chaId]))!
        const loaded = await loadAdmitted(item, 'info', { db: makeDb() })
        expect(loaded.status === 'ok' && attachedModuleRefs(loaded.source)).toEqual(['a', 'b'])
    })
})
