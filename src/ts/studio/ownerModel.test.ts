import { beforeEach, describe, expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { language } from '../../lang'
import { itemLabelOf } from '../../lib/Studio/TreeRow.svelte'
import type { RisuModule } from '../process/modules'
import { toAssetList } from '../storage/assetList'
import { buildOwnerModel, ownerKeyOf, type LoreLike, type OwnerModel, type OwnerModelInput, type OwnerNode } from './ownerModel'
import { buildMergedView } from './mergedView'
import { resolveStudioTarget } from './resolveTarget'
import {
    STUB_BODY_KEYS,
    bodyKeyListIsComplete,
    loreEntries,
    makeCharacter,
    makeChat,
    makeInput,
    makePlugin,
    makePreset,
    makeScaleFixture,
    regexEntries,
    residentModule,
    stubModule,
    v2Scripts,
    watchBodyKeys,
} from './studioFixtures.test-helpers'

// Any call into the module load path from the model is a write path; the doubles record it.
const loadCalls = vi.hoisted(() => ({ acquire: 0, useRow: 0, useById: 0 }))
vi.mock('../process/moduleUse', () => ({
    useModuleRow: vi.fn(async () => { loadCalls.useRow += 1; return null }),
    useModuleById: vi.fn(async () => { loadCalls.useById += 1; return null }),
    realmModuleJson: vi.fn(async () => null),
}))
vi.mock('../storage/store2/moduleAcquire', () => ({
    acquireModule: vi.fn(async () => { loadCalls.acquire += 1; return null }),
}))

beforeEach(() => {
    loadCalls.acquire = 0
    loadCalls.useRow = 0
    loadCalls.useById = 0
})

function kindsOf(owner: OwnerNode): { kind: string, count: number }[] {
    return owner.kinds().map((node) => ({ kind: node.kind, count: node.count }))
}

function touchEverything(model: OwnerModel): void {
    for (const owner of model.owners) {
        void owner.name
        for (const kind of owner.kinds()) kind.items()
    }
    for (const group of buildMergedView(model).groups) group.rows()
}

describe('3a owners, kinds and counts', () => {
    const lore = [...loreEntries(3), { comment: 'Folder', key: 'folder', mode: 'folder' }]
    const model = buildOwnerModel(makeInput({
        character: makeCharacter({
            globalLore: lore,
            customscript: regexEntries(2),
            triggerscript: v2Scripts,
            customModuleToggle: 'combat=Combat',
            backgroundHTML: '<div></div>',
            additionalAssets: [['a', 'p', 'png'], ['b', 'q', 'png']],
            emotionImages: [['happy', 'x']],
            chats: [makeChat({ id: 'c1', name: 'Chat', localLore: loreEntries(2, 'chat') })],
        }),
        modules: [residentModule('m1', {
            lorebook: [{
                key: 'k', secondkey: '', insertorder: 1, comment: 'c', content: 'b', mode: 'normal', alwaysActive: false, selective: false,
            }],
            regex: [{ comment: 'r', in: '', out: '', type: 'editinput' }],
            trigger: [{ comment: 't', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code: '' }] }],
            customModuleToggle: 'x=X',
            backgroundEmbedding: '<style></style>',
            assets: toAssetList([['a', 'p', 'png'], ['b', 'q', 'png'], ['c', 'r', 'png']]),
        })],
        enabledModules: ['m1'],
        presets: [makePreset('Main', { regex: regexEntries(1), toggles: 't=T' }), makePreset('Other')],
        activePreset: 0,
        plugins: [makePlugin('legacy', 1), makePlugin('old', '2.1'), makePlugin('v2', 2), makePlugin('new', '3.0'), makePlugin('plain')],
    }))

    test('the character supports eight kinds in fixed order with counts', () => {
        expect(kindsOf(model.character)).toEqual([
            { kind: 'basic', count: 1 },
            { kind: 'display', count: 3 },
            { kind: 'lore', count: 3 },
            { kind: 'regex', count: 2 },
            { kind: 'scripts', count: 1 },
            { kind: 'toggles', count: 1 },
            { kind: 'html', count: 1 },
            { kind: 'advanced', count: 1 },
        ])
    })

    test('lorebook folder rows are counted apart and stay in the item list', () => {
        const loreKind = model.character.kinds().find((node) => node.kind === 'lore')
        expect(loreKind?.folderCount).toBe(1)
        const items = loreKind?.items() ?? []
        expect(items).toHaveLength(4)
        expect(items.map((item) => item.folder)).toEqual([false, false, false, true])
        expect(items[3].id).toBe('cha-1/lore:3')
    })

    test('the scripts item carries its mode and an empty list has no item', () => {
        const scripts = model.character.kinds().find((node) => node.kind === 'scripts')
        expect(scripts?.items().map((item) => item.mode)).toEqual(['v2'])
        const bare = buildOwnerModel(makeInput({ character: makeCharacter({ triggerscript: [] }) }))
        const empty = bare.character.kinds().find((node) => node.kind === 'scripts')
        expect(empty?.count).toBe(0)
        expect(empty?.items()).toEqual([])
    })

    test('the chat owner supports lore alone', () => {
        expect(model.chat?.name).toBe('Chat')
        expect(kindsOf(model.chat as OwnerNode)).toEqual([{ kind: 'lore', count: 2 }])
    })

    test('a resident module lists lore, regex, scripts, toggles, html, advanced and an asset count', () => {
        expect(model.modules.map((owner) => owner.id)).toEqual(['m1'])
        expect(kindsOf(model.modules[0])).toEqual([
            { kind: 'lore', count: 1 },
            { kind: 'regex', count: 1 },
            { kind: 'scripts', count: 1 },
            { kind: 'toggles', count: 1 },
            { kind: 'html', count: 1 },
            { kind: 'advanced', count: 1 },
            { kind: 'display', count: 3 },
        ])
    })

    test('the active preset comes first and the rest are other presets', () => {
        expect(model.presets.map((owner) => owner.name)).toEqual(['Main'])
        expect(model.otherPresets.map((owner) => owner.name)).toEqual(['Other'])
        expect(kindsOf(model.presets[0])).toEqual([
            { kind: 'regex', count: 1 }, { kind: 'toggles', count: 1 }, { kind: 'advanced', count: 1 },
        ])
    })

    test('a plugin is retired for version 1 and 2.1 only, and says which', () => {
        const tags = Object.fromEntries(model.plugins.map((owner) => [owner.id, owner.tags]))
        expect(tags).toEqual({ legacy: ['retired'], old: ['retired'], v2: [], new: [], plain: [] })
        const versions = Object.fromEntries(model.plugins.map((owner) => [owner.id, owner.retiredVersion]))
        expect(versions.legacy).toBe('1')
        expect(versions.old).toBe('2.1')
        expect(versions.v2).toBeUndefined()
        expect(kindsOf(model.plugins[0])).toEqual([{ kind: 'plugin', count: 1 }])
    })

    test('owners are found by type and id, and the key names both', () => {
        expect(model.ownerOf('character', 'cha-1')).toBe(model.character)
        expect(model.ownerOf('module', 'm1')?.key).toBe(ownerKeyOf('module', 'm1'))
        expect(model.ownerOf('module', 'cha-1')).toBeUndefined()
        expect(model.ownerOf('character', 'someone-else')).toBeUndefined()
    })
})

describe('3b private licence', () => {
    const model = buildOwnerModel(makeInput({
        character: makeCharacter({
            license: 'private',
            globalLore: loreEntries(5),
            customscript: regexEntries(2),
            chats: [makeChat({ id: 'c1', name: 'Chat', localLore: loreEntries(2, 'chat') })],
        }),
        presets: [makePreset('Main', { regex: regexEntries(1) })],
        activePreset: 0,
    }))

    test('the character and its chat show no kinds and are tagged private', () => {
        expect(model.character.restricted).toBe(true)
        expect(model.character.kinds()).toEqual([])
        expect(model.character.tags).toContain('private')
        expect(model.chat?.restricted).toBe(true)
        expect(model.chat?.kinds()).toEqual([])
    })

    test('their content stays out of every merged group while a preset still shows', () => {
        const groups = buildMergedView(model).groups
        const lore = groups.find((group) => group.kind === 'lore')
        const regex = groups.find((group) => group.kind === 'regex')
        expect(lore?.rows()).toEqual([])
        expect(regex?.rows().map((row) => row.ownerKey)).toEqual(['preset:0'])
    })

    test('a public character is not restricted', () => {
        const open = buildOwnerModel(makeInput({ character: makeCharacter({ license: 'CC BY-SA 4.0' }) }))
        expect(open.character.restricted).toBe(false)
        expect(open.character.kinds().length).toBeGreaterThan(0)
    })
})

describe('3c context chat', () => {
    test('a character without a chat on its page has no This chat owner', () => {
        const none = buildOwnerModel(makeInput({ character: makeCharacter({ chats: [] }) }))
        expect(none.chat).toBeNull()
        expect(none.owners.some((owner) => owner.type === 'chat')).toBe(false)

        const past = buildOwnerModel(makeInput({ character: makeCharacter({ chatPage: 3 }) }))
        expect(past.chat).toBeNull()
    })

    test('a chat on the page makes the owner', () => {
        const some = buildOwnerModel(makeInput({}))
        expect(some.chat?.id).toBe('chat-1')
        expect(some.owners.filter((owner) => owner.type === 'chat')).toHaveLength(1)
    })
})

describe('3h no module load from the model', () => {
    test('building, expanding every owner, merging and resolving never acquire or use a module', () => {
        const scale = makeScaleFixture()
        const model = buildOwnerModel(scale.input)
        touchEverything(model)
        for (const owner of model.owners) {
            resolveStudioTarget(model, { owner: { type: owner.type, id: owner.id }, kind: 'lore', item: `${owner.id}/lore:0` })
        }
        expect(model.owners.length).toBeGreaterThan(150)
        expect(loadCalls).toEqual({ acquire: 0, useRow: 0, useById: 0 })
    })
})

describe('3j a stub is never asked for a body key', () => {
    test('the body key list covers every key a module has and its entry lacks', () => {
        expect(bodyKeyListIsComplete).toBe(true)
        expect([...STUB_BODY_KEYS].sort()).toEqual(
            ['assets', 'backgroundEmbedding', 'cjs', 'customModuleToggle', 'lorebook', 'regex', 'risutanium_asset_folders', 'risutanium_asset_retained', 'trigger'],
        )
    })

    test('the watcher records a body read (so a silent run proves something)', () => {
        const reads: string[] = []
        const watched = watchBodyKeys(stubModule('probe'), reads)
        expect(watched.id).toBe('probe')
        expect(reads).toEqual([])
        void watched.lorebook
        expect('assets' in watched).toBe(false)
        expect(Object.hasOwn(watched, 'risutanium_asset_folders')).toBe(false)
        expect(Object.hasOwn(watched, 'risutanium_asset_retained')).toBe(false)
        expect(reads).toEqual(['lorebook', 'assets', 'risutanium_asset_folders', 'risutanium_asset_retained'])
    })

    test('building, expanding, merging and resolving over watched stubs reads no body key', () => {
        const scale = makeScaleFixture()
        const model = buildOwnerModel(scale.input)
        touchEverything(model)
        const stubOwners = model.owners.filter((owner) => owner.type === 'module' && owner.stub)
        expect(stubOwners).toHaveLength(scale.stubCount)
        for (const owner of stubOwners) {
            expect(owner.kinds()).toEqual([])
            resolveStudioTarget(model, { owner: { type: 'module', id: owner.id }, kind: 'lore' })
        }
        expect(scale.reads).toEqual([])
    })

    test('an active stub is tagged not loaded and shows no kinds', () => {
        const reads: string[] = []
        const stub = watchBodyKeys(stubModule('s1'), reads)
        const model = buildOwnerModel(makeInput({ modules: [stub], enabledModules: ['s1'] }))
        expect(model.modules[0].tags).toContain('notLoaded')
        expect(model.modules[0].kinds()).toEqual([])
        expect(model.modules[0].name).toBe('Module s1')
        expect(reads).toEqual([])
    })

    test('a resident module with the same shape does expose its body kinds (the check is not vacuous)', () => {
        const model = buildOwnerModel(makeInput({
            modules: [residentModule('r1', { lorebook: [] })], enabledModules: ['r1'],
        }))
        expect(model.modules[0].tags).not.toContain('notLoaded')
        expect(model.modules[0].kinds().length).toBeGreaterThan(0)
    })

    test('three-element asset tuples are only counted, never read', () => {
        const assets = toAssetList([['a', 'b', 'c']])
        const probe = new Proxy(assets, {
            get(target, key, receiver) {
                if (typeof key === 'string' && /^\d+$/.test(key)) throw new Error('asset tuple read')
                return Reflect.get(target, key, receiver)
            },
        })
        const model = buildOwnerModel(makeInput({
            modules: [residentModule('a1', { assets: probe })], enabledModules: ['a1'],
        }))
        const display = model.modules[0].kinds().find((node) => node.kind === 'display')
        expect(display?.count).toBe(1)
    })

    test('a character\'s asset rows are only counted when the tree opens: no tuple is read, in any kind or merged group', () => {
        const reads: string[] = []
        const watched = (label: string, rows: unknown[]): unknown[] => new Proxy(rows, {
            get(target, key, receiver) {
                if (typeof key === 'string' && /^\d+$/.test(key)) reads.push(`${label}:${key}`)
                return Reflect.get(target, key, receiver)
            },
        })
        const model = buildOwnerModel(makeInput({
            character: makeCharacter({
                additionalAssets: watched('additional', [['a', 'p', 'png'], ['b', 'q', 'png'], ['c', 'r', 'png']]),
                emotionImages: watched('emotion', [['happy', 'x']]),
            }),
        }))
        touchEverything(model)
        expect(model.character.kinds().find((node) => node.kind === 'display')?.count).toBe(4)
        expect(reads).toEqual([])
    })

    test('lua scripts on a module read as a scripts item', () => {
        const model = buildOwnerModel(makeInput({
            modules: [residentModule('l1', { trigger: [{ comment: '', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code: '' }] }] })],
            enabledModules: ['l1'],
        }))
        expect(model.modules[0].kinds().find((node) => node.kind === 'scripts')?.items()[0].mode).toBe('lua')
    })
})

describe('3i itemsUpTo and itemById agree with items()', () => {
    const moduleLore = (count: number) => Array.from({ length: count }, (_, index) => ({
        key: `k${index}`, secondkey: '', insertorder: 1, comment: `c${index}`, content: 'b', mode: 'normal' as const, alwaysActive: false, selective: false,
    }))
    const moduleRegex = (count: number) => Array.from({ length: count }, (_, index) => ({
        comment: `r${index}`, in: '', out: '', type: 'editinput' as const,
    }))
    const model = buildOwnerModel(makeInput({
        character: makeCharacter({
            globalLore: [...loreEntries(4), { comment: 'Folder', key: 'folder', mode: 'folder' }, ...loreEntries(2, 'tail')],
            customscript: regexEntries(3),
            triggerscript: v2Scripts,
            customModuleToggle: 'combat=Combat',
            backgroundHTML: '<div></div>',
            additionalAssets: [['a', 'p', 'png']],
            chats: [makeChat({ id: 'c1', name: 'Chat', localLore: loreEntries(2, 'chat') })],
        }),
        modules: [
            residentModule('m:1/x', { lorebook: moduleLore(3), regex: moduleRegex(2), assets: toAssetList([['a', 'p', 'png'], ['b', 'q', 'png']]) }),
            residentModule('dup', { lorebook: moduleLore(2) }),
            residentModule('dup', { lorebook: moduleLore(1), regex: moduleRegex(1) }),
            residentModule('empty'),
        ],
        enabledModules: ['m:1/x', 'dup', 'empty'],
        presets: [makePreset('Main', { regex: regexEntries(2), toggles: 't=T' }), makePreset('Other')],
        activePreset: 0,
        plugins: [makePlugin('plain'), makePlugin('plain')],
    }))

    test('every kind of every owner: itemsUpTo(k) is the first k items of items(), and itemById finds each item', () => {
        let kindsChecked = 0
        let listedItems = 0
        for (const owner of model.owners) {
            for (const node of owner.kinds()) {
                const all = node.items()
                for (const end of [0, 1, all.length, all.length + 5]) {
                    expect(node.itemsUpTo(end)).toEqual({ items: all.slice(0, end), total: all.length })
                }
                for (const item of all) expect(node.itemById(item.id)).toEqual(item)
                kindsChecked += 1
                listedItems += all.length
            }
        }
        // The ids with a colon, a slash and a row suffix are part of the walk.
        expect(model.owners.map((owner) => owner.id)).toEqual(expect.arrayContaining(['m:1/x', 'dup', 'dup#2']))
        expect(kindsChecked).toBeGreaterThan(20)
        expect(listedItems).toBeGreaterThan(20)
    })

    test('an id that items() does not produce finds nothing', () => {
        const lore = model.character.kinds().find((node) => node.kind === 'lore')
        const regex = model.character.kinds().find((node) => node.kind === 'regex')
        expect(lore?.itemById('cha-1/lore:0')?.name).toBe('lore 0')
        const rejected = [
            'cha-1/lore:7', 'cha-1/lore:-1', 'cha-1/lore:+1', 'cha-1/lore:01', 'cha-1/lore:1.0', 'cha-1/lore:1e0', 'cha-1/lore: 1',
            'cha-1/lore:', 'cha-1/lore', 'cha-1/regex:0', 'other/lore:0', 'lore:0', '',
        ]
        for (const id of rejected) expect(lore?.itemById(id), id).toBeUndefined()
        expect(regex?.itemById('cha-1/regex:2')?.name).toBe('regex 2')
        expect(regex?.itemById('cha-1/regex:3')).toBeUndefined()
    })

    test('a list is read only as far as the items asked for', () => {
        const reads: number[] = []
        const counting = Array.from({ length: 50 }, (_, index) => ({
            get comment() {
                reads.push(index)
                return `r${index}`
            },
        }))
        const loreReads: number[] = []
        const countingLore = Array.from({ length: 50 }, (_, index) => ({
            get comment() {
                loreReads.push(index)
                return `l${index}`
            },
            key: `k${index}`,
            mode: 'normal',
        }))
        const counted = buildOwnerModel(makeInput({ character: makeCharacter({ customscript: counting, globalLore: countingLore }) }))
        const regex = counted.character.kinds().find((node) => node.kind === 'regex')
        const lore = counted.character.kinds().find((node) => node.kind === 'lore')
        expect(reads).toEqual([])
        expect(loreReads).toEqual([])

        expect(regex?.itemsUpTo(3).items.map((item) => item.name)).toEqual(['r0', 'r1', 'r2'])
        expect(reads).toEqual([0, 1, 2])
        expect(regex?.itemById('cha-1/regex:40')?.name).toBe('r40')
        expect(reads).toEqual([0, 1, 2, 40])

        expect(lore?.itemsUpTo(2).items.map((item) => item.name)).toEqual(['l0', 'l1'])
        expect(loreReads).toEqual([0, 1])
        expect(lore?.itemById('cha-1/lore:49')?.name).toBe('l49')
        expect(loreReads).toEqual([0, 1, 49])
    })
})

// The folder row the classic `addLorebookFolder` wrote, from the golden of the classic producers.
const classicFolder: LoreLike = (JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'history/tests/fixtures/loreClassic.golden.json'), 'utf8')) as { blank: { globalLore: LoreLike[] } }).blank.globalLore[1]

describe('T31: the tree names an unnamed folder', () => {
    test('a folder whose name was cleared in place, as the classic Folder name field writes it, lists as Unnamed Folder', () => {
        // The classic Folder name field is `TextInput bind:value={value.comment}`, so clearing it assigns '' in place.
        const cleared = { ...classicFolder }
        cleared.comment = ''
        const model = buildOwnerModel(makeInput({ character: makeCharacter({ globalLore: [cleared, ...loreEntries(1)] }) }))
        const items = model.character.kinds().find((node) => node.kind === 'lore')?.items() ?? []
        expect(items[0].name).toBe('')
        expect(itemLabelOf(items[0])).toBe(language.sidebarUi.unnamedFolder)
        expect(itemLabelOf(items[1])).toBe('lore 0')
    })

    test('a named folder keeps its name', () => {
        const model = buildOwnerModel(makeInput({ character: makeCharacter({ globalLore: [classicFolder] }) }))
        const items = model.character.kinds().find((node) => node.kind === 'lore')?.items() ?? []
        expect(itemLabelOf(items[0])).toBe(classicFolder.comment)
    })
})

describe('T60: a module lorebook that is not a list', () => {
    test('lists nothing and throws nothing', () => {
        // A module whose `lorebook` is a plain object is what the repair question is asked about; no editor writes one.
        const odd = JSON.parse('{"id":"ask","name":"Ask","description":"d","lorebook":{"unexpected":true}}') as RisuModule
        const model = buildOwnerModel(makeInput({ modules: [odd], enabledModules: ['ask'] }))
        const loreKind = model.modules[0].kinds().find((node) => node.kind === 'lore')
        expect(loreKind?.count).toBe(0)
        expect(loreKind?.items()).toEqual([])
        expect(loreKind?.itemsUpTo(10)).toEqual({ items: [], total: 0 })
        expect(loreKind?.itemById('ask/lore:0')).toBeUndefined()
    })
})
describe('T15: persona module sets in the owner model', () => {
    const personas = [{ id: 'p1' }, { id: 'p2', embeddedModule: { id: 'm-emb' } }]
    const sets = { v: 1, sets: [{ persona: 'p1', modules: ['m-one'] }, { persona: 'p2', modules: ['m-two'] }] }
    const modules = [residentModule('m-one'), residentModule('m-two'), residentModule('m-emb')]
    const build = (over: Partial<OwnerModelInput>) => buildOwnerModel(makeInput({ modules, personas, personaModuleSets: sets, selectedPersona: 1, ...over }))
    const activeOf = (model: OwnerModel) => model.modules.map((owner) => [owner.id, owner.badges])

    test('M21: the bound persona\'s set is active with the persona badge', () => {
        const model = build({ character: makeCharacter({ chats: [makeChat({ id: 'c1', name: 'Chat', bindedPersona: 'p1' })] }) })
        expect(activeOf(model)).toEqual([['m-one', ['persona']]])
        expect(model.otherModules.map((owner) => owner.id)).toEqual(['m-two', 'm-emb'])
    })

    test('an unbound chat, a dead binding and no chat list the selected persona\'s set; its embedded module stays off', () => {
        for (const chats of [[makeChat({ id: 'c1', name: 'Chat' })], [makeChat({ id: 'c1', name: 'Chat', bindedPersona: 'gone' })], []]) {
            const model = build({ character: makeCharacter({ chats }) })
            expect(activeOf(model)).toEqual([['m-two', ['persona']]])
            expect(model.otherModules.map((owner) => owner.id)).toEqual(['m-one', 'm-emb'])
        }
    })

    test('the set adds to the other sources: one persona badge for a set ref and the embedded module, the all-chats badge beside it', () => {
        const model = build({
            enabledModules: ['m-two'],
            personas: [{ id: 'p1' }, { id: 'p2', embeddedModule: { id: 'm-emb' } }],
            personaModuleSets: { v: 1, sets: [{ persona: 'p2', modules: ['m-two', 'm-emb'] }] },
            character: makeCharacter({ chats: [makeChat({ id: 'c1', name: 'Chat', bindedPersona: 'p2' })] }),
        })
        expect(activeOf(model)).toEqual([['m-two', ['allChats', 'persona']], ['m-emb', ['persona']]])
    })

    test('no stored value, an unreadable one and a ref no row holds add nothing', () => {
        const chats = [makeChat({ id: 'c1', name: 'Chat', bindedPersona: 'p1' })]
        for (const stored of [undefined, null, 'text', { v: 9, sets: [] }, { v: 1, sets: [{ persona: 'p1', modules: ['not-installed'] }] }]) {
            const model = build({ personaModuleSets: stored, character: makeCharacter({ chats }) })
            expect(model.modules).toEqual([])
        }
    })

    test('an input without the new fields reads as before', () => {
        const model = buildOwnerModel(makeInput({ modules, enabledModules: ['m-one'] }))
        expect(activeOf(model)).toEqual([['m-one', ['allChats']]])
    })
})