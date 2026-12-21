import { describe, expect, it } from 'vitest'
import { applyDatabasePatch, type DbPath } from '../apiV3/databaseFieldAccess'
import { FORK_RESERVED_FIELDS, forkPatchRefusal, pluginStorageReadOnlyPaths } from '../patchGuards'
import { MODULE_STUB_KEY } from '../../storage/moduleStub'
import { coldStorageHeader } from '../../process/coldstorageData'

type Db = Record<string, any>

const allowedKeys = ['characters', 'modules', 'plugins', 'pluginCustomStorage', 'temperature']

function makeDb(): Db {
    return {
        characters: [
            {
                chaId: 'a',
                name: 'Alice',
                modules: ['m1'],
                risutanium_asset_retained: ['x'],
                chats: [{
                    id: 'chat-a',
                    name: 'one',
                    alt: [{ id: 'alt-1' }],
                    message: [{ role: 'user', data: 'hi', chatId: 'chat-a' }],
                }],
            },
            { chaId: 'b', name: 'Bob', coldstorage: 'unit-b', chats: [] },
            {
                chaId: 'c',
                name: 'Cy',
                chats: [{ id: 'chat-c', message: [{ role: 'char', data: `${coldStorageHeader}key` }] }],
            },
            { chaId: 'd', name: 'Dee', lightEntry: true, chats: [] },
        ],
        modules: [
            { id: 'm1', name: 'Mod', assets: [['a', 'b']], risutanium_asset_retained: ['y'] },
            { id: 'm2', [MODULE_STUB_KEY]: 1, name: 'Stub' },
        ],
        plugins: [{ name: 'p' }],
        pluginCustomStorage: { mine: 'v', _coldplugin: { k: 'unit-1' }, 'unit-1': 'unit value' },
        temperature: 80,
    }
}

const staticReadOnly: DbPath[] = [['plugins'], ['pluginCustomStorage', '_coldpluginIndex']]

function patch(db: Db, operations: unknown) {
    return applyDatabasePatch(db, operations, {
        allowedKeys,
        readOnlyPaths: [...staticReadOnly, ...pluginStorageReadOnlyPaths(db)],
        checkOperation: forkPatchRefusal,
    })
}

function refusalText(db: Db, operations: unknown): string {
    try {
        patch(db, operations)
    } catch (error) {
        return (error as Error).message
    }
    throw new Error('the patch was not refused')
}

function expectRefused(operations: unknown, text: string, db: Db = makeDb()) {
    const before = structuredClone(db)
    expect(() => patch(db, operations)).toThrow(text)
    expect(db).toEqual(before)
}

describe('G1 whole lists and entries', () => {
    it.each([
        [['characters']],
        [['characters', 0]],
        [['modules']],
        [['modules', 0]],
    ])('refuses a replace at %j', (path) => {
        expectRefused([{ op: 'replace', path, value: [] }], 'Use setDatabase or setCharacterToIndex')
    })

    it('allows a replace of a leaf next to them', () => {
        const db = makeDb()
        patch(db, [{ op: 'replace', path: ['characters', 0, 'name'], value: 'Alicia' }])
        expect(db.characters[0].name).toBe('Alicia')
    })

    it('does not take a character module-id list for a module entry', () => {
        const db = makeDb()
        patch(db, [
            { op: 'replace', path: ['characters', 0, 'modules'], value: ['m2'] },
        ])
        patch(db, [{ op: 'replace', path: ['characters', 0, 'modules', 0], value: 'm3' }])
        expect(db.characters[0].modules).toEqual(['m3'])
    })
})

describe('G2 identity fields', () => {
    it.each([
        [['characters', 0, 'chaId']],
        [['characters', 0, 'chats', 0, 'id']],
        [['characters', 0, 'chats', 0, 'message', 0, 'chatId']],
        [['modules', 0, 'id']],
    ])('refuses a replace at %j', (path) => {
        expectRefused([{ op: 'replace', path, value: 'x' }], 'identifies the')
    })

    it('lets a test read an identity field', () => {
        const db = makeDb()
        patch(db, [{ op: 'test', path: ['characters', 0, 'chaId'], value: 'a' }, { op: 'test', path: ['modules', 1, 'id'], value: 'm2' }])
    })
})

describe('G3 chat alternatives', () => {
    it.each([
        [['characters', 0, 'chats', 0, 'alt']],
        [['characters', 0, 'chats', 0, 'alt', 0]],
        [['characters', 0, 'chats', 0, 'alt', 0, 'id']],
    ])('refuses a replace at %j', (path) => {
        expectRefused([{ op: 'replace', path, value: [] }], 'chat alternatives')
    })

    it.each([
        [['characters']],
        [['characters', 0]],
        [['characters', 0, 'chats']],
        [['characters', 0, 'chats', 0]],
        [['characters', 0, 'chats', 0, 'alt']],
        [['characters', 0, 'chats', 0, 'alt', 0, 'id']],
    ])('refuses a test at %j', (path) => {
        expectRefused([{ op: 'test', path, value: 1 }], 'chat alternatives')
    })

    it('gives the same refusal for a matching value, a non-matching value and a missing index', () => {
        const path = ['characters', 0, 'chats', 0, 'alt', 0, 'id']
        const matching = refusalText(makeDb(), [{ op: 'test', path, value: 'alt-1' }])
        const nonMatching = refusalText(makeDb(), [{ op: 'test', path, value: 'other' }])
        const missing = makeDb()
        missing.characters[0].chats = []
        const missingIndex = refusalText(missing, [{ op: 'test', path, value: 'alt-1' }])

        expect(nonMatching).toBe(matching)
        expect(missingIndex).toBe(matching)
    })

    it('allows tests on a character leaf field and on a chat or message leaf field', () => {
        const db = makeDb()
        patch(db, [
            { op: 'test', path: ['characters', 0, 'name'], value: 'Alice' },
            { op: 'test', path: ['characters', 0, 'coldstorage'], value: undefined },
            { op: 'test', path: ['characters', 0, 'modules'], value: ['m1'] },
            { op: 'test', path: ['characters', 0, 'modules', 0], value: 'm1' },
            { op: 'test', path: ['characters', 0, 'chats', 0, 'name'], value: 'one' },
            { op: 'test', path: ['characters', 0, 'chats', 0, 'message', 0, 'data'], value: 'hi' },
            { op: 'test', path: ['characters', 0, 'chats', 0, 'message'], value: [{ role: 'user', data: 'hi', chatId: 'chat-a' }] },
        ])
    })
})

describe('G4 chat and message containers', () => {
    it.each([
        [['characters', 0, 'chats']],
        [['characters', 0, 'chats', 0]],
        [['characters', 0, 'chats', 0, 'message']],
        [['characters', 0, 'chats', 0, 'message', 0]],
    ])('refuses a replace at %j', (path) => {
        expectRefused([{ op: 'replace', path, value: [] }], 'Use setChatToIndex')
    })

    it('allows a chat leaf and a message leaf', () => {
        const db = makeDb()
        patch(db, [
            { op: 'replace', path: ['characters', 0, 'chats', 0, 'name'], value: 'two' },
            { op: 'replace', path: ['characters', 0, 'chats', 0, 'message', 0, 'data'], value: 'bye' },
        ])
        expect(db.characters[0].chats[0].message[0].data).toBe('bye')
        expect(db.characters[0].chats[0].alt).toEqual([{ id: 'alt-1' }])
    })
})

describe('G5 cold stubs', () => {
    it('refuses a replace under a live cold stub', () => {
        expectRefused([{ op: 'replace', path: ['characters', 1, 'name'], value: 'x' }], 'cold-storage placeholder')
    })

    it('refuses a replace of the marker itself', () => {
        expectRefused([{ op: 'replace', path: ['characters', 1, 'coldstorage'], value: '' }], 'cold storage')
    })

    it('lets a test on the marker through', () => {
        patch(makeDb(), [{ op: 'test', path: ['characters', 1, 'coldstorage'], value: 'unit-b' }])
    })
})

describe('G6 cold chats', () => {
    it('refuses a replace inside a chat whose first message is a pointer', () => {
        expectRefused([{ op: 'replace', path: ['characters', 2, 'chats', 0, 'name'], value: 'x' }], 'chat is still a cold-storage placeholder')
    })
})

describe('G7 module stubs', () => {
    it('refuses a replace beyond the id of a stub module', () => {
        expectRefused([{ op: 'replace', path: ['modules', 1, 'name'], value: 'x' }], 'module is a stub')
    })

    it('refuses a test beyond the id of a stub module, and allows its id', () => {
        expectRefused([{ op: 'test', path: ['modules', 1, 'name'], value: 'Stub' }], 'module is a stub')
        patch(makeDb(), [{ op: 'test', path: ['modules', 1, 'id'], value: 'm2' }])
    })

    it('refuses any path through the stub marker key', () => {
        expectRefused([{ op: 'replace', path: ['modules', 0, MODULE_STUB_KEY], value: 1 }], 'whose body is not resident')
        expectRefused([{ op: 'test', path: ['modules', 0, MODULE_STUB_KEY], value: 1 }], 'whose body is not resident')
    })

    it('refuses a path with the stub marker key at any depth', () => {
        expectRefused([{ op: 'replace', path: ['modules', 0, 'lorebook', MODULE_STUB_KEY], value: 1 }], 'whose body is not resident')
        expectRefused([{ op: 'test', path: ['modules', 0, 'lorebook', MODULE_STUB_KEY], value: 1 }], 'whose body is not resident')
    })

    it('gives the same refusal for a stub, a resident module and a missing index through the marker key', () => {
        const path = ['modules', 1, MODULE_STUB_KEY, 'x']
        const stub = refusalText(makeDb(), [{ op: 'test', path, value: 1 }])
        const resident = makeDb()
        resident.modules[1] = { id: 'm2', name: 'Full' }
        const residentText = refusalText(resident, [{ op: 'test', path, value: 1 }])
        const missing = makeDb()
        missing.modules = []
        const missingText = refusalText(missing, [{ op: 'test', path, value: 1 }])

        expect(residentText).toBe(stub)
        expect(missingText).toBe(stub)
    })

    it('gives the same refusal for a matching and a non-matching value on a stub module', () => {
        const path = ['modules', 1, 'name']
        expect(refusalText(makeDb(), [{ op: 'test', path, value: 'Stub' }])).toBe(refusalText(makeDb(), [{ op: 'test', path, value: 'no' }]))
    })

    it('allows a replace and a test on a resident module', () => {
        const db = makeDb()
        patch(db, [{ op: 'test', path: ['modules', 0, 'name'], value: 'Mod' }, { op: 'replace', path: ['modules', 0, 'name'], value: 'New' }])
        expect(db.modules[0].name).toBe('New')
    })
})

describe('G7b tests of whole modules', () => {
    it('refuses a test at a stub module entry and at the list when any module is a stub', () => {
        expectRefused([{ op: 'test', path: ['modules', 1], value: {} }], 'its value never matches')
        expectRefused([{ op: 'test', path: ['modules'], value: [] }], 'stubs')
    })

    it('allows them when no module is a stub', () => {
        const db = makeDb()
        db.modules = [db.modules[0]]
        patch(db, [{ op: 'test', path: ['modules', 0, 'id'], value: 'm1' }])
        expect(() => patch(db, [{ op: 'test', path: ['modules'], value: [] }])).toThrow('test failed')
    })
})

describe('G8 module asset lists', () => {
    it.each([
        [['modules', 0, 'assets']],
        [['modules', 0, 'assets', 0]],
        [['modules', 0, 'assets', 0, 1]],
    ])('refuses a replace at %j', (path) => {
        expectRefused([{ op: 'replace', path, value: 'x' }], 'asset list')
    })
})

describe('G9 asset retained', () => {
    it.each([
        [['characters', 0, 'risutanium_asset_retained']],
        [['characters', 0, 'risutanium_asset_retained', 0]],
        [['modules', 0, 'risutanium_asset_retained']],
        [['modules', 0, 'risutanium_asset_retained', 0]],
    ])('refuses a replace at %j', (path) => {
        expectRefused([{ op: 'replace', path, value: 'x' }], 'asset history')
    })
})

describe('G10 plugin storage internals', () => {
    it.each([
        [['plugins']],
        [['plugins', 0, 'name']],
        [['pluginCustomStorage']],
        [['pluginCustomStorage', '_coldpluginIndex']],
        [['pluginCustomStorage', '_coldplugin']],
        [['pluginCustomStorage', '_coldplugin', 'k']],
        [['pluginCustomStorage', 'unit-1']],
    ])('refuses a replace at %j', (path) => {
        expectRefused([{ op: 'replace', path, value: {} }], 'plugin storage')
    })

    it('allows the plugin own keys and a key the map no longer names', () => {
        const db = makeDb()
        db.pluginCustomStorage.stale = 1
        patch(db, [
            { op: 'replace', path: ['pluginCustomStorage', 'mine'], value: 'w' },
            { op: 'replace', path: ['pluginCustomStorage', 'stale'], value: 2 },
        ])
        expect(db.pluginCustomStorage.mine).toBe('w')
    })

    it('reads the unit ids of the current map', () => {
        expect(pluginStorageReadOnlyPaths(makeDb())).toEqual([
            ['plugins'],
            ['pluginCustomStorage', '_coldpluginIndex'],
            ['pluginCustomStorage', '_coldplugin'],
            ['pluginCustomStorage', 'unit-1'],
        ])
    })

    it('lets a test read a protected path', () => {
        patch(makeDb(), [{ op: 'test', path: ['pluginCustomStorage', 'unit-1'], value: 'unit value' }])
    })
})

describe('G13 light entry marker', () => {
    it.each([
        [['characters', 0, 'lightEntry']],
        [['characters', 3, 'lightEntry']],
        [['characters', 0, 'lightEntry', 'x']],
    ])('refuses a replace at %j', (path) => {
        expectRefused([{ op: 'replace', path, value: true }], 'light character entry')
    })
})

describe('G12 guidance', () => {
    it('names the operation index, the path and the API to use', () => {
        const text = refusalText(makeDb(), [
            { op: 'replace', path: ['temperature'], value: 1 },
            { op: 'replace', path: ['characters', 0, 'chaId'], value: 'z' },
        ])
        expect(text).toContain('operation 1')
        expect(text).toContain('characters.0.chaId')
        expect(text).toContain('setCharacterToIndex')
    })
})

describe('reserved field registry', () => {
    const literal: [string, DbPath][] = [
        ['character chaId', ['characters', 0, 'chaId']],
        ['character coldstorage', ['characters', 0, 'coldstorage']],
        ['character lightEntry', ['characters', 0, 'lightEntry']],
        ['character retained', ['characters', 0, 'risutanium_asset_retained']],
        ['chat id', ['characters', 0, 'chats', 0, 'id']],
        ['chat alt', ['characters', 0, 'chats', 0, 'alt']],
        ['message chatId', ['characters', 0, 'chats', 0, 'message', 0, 'chatId']],
        ['module id', ['modules', 0, 'id']],
        ['module stub key', ['modules', 0, 'moduleStub']],
        ['module retained', ['modules', 0, 'risutanium_asset_retained']],
        ['module assets', ['modules', 0, 'assets']],
    ]

    it.each(literal)('refuses a replace of %s', (_label, path) => {
        const db = makeDb()
        db.characters[0].lightEntry = true
        db.characters[0].coldstorage = ''
        expect(() => patch(db, [{ op: 'replace', path, value: 'x' }])).toThrow(/patchDatabase operation 0 cannot replace/)
    })

    it('lists exactly the literal entries', () => {
        const registered = Object.entries(FORK_RESERVED_FIELDS).flatMap(([level, fields]) => fields.map((field) => `${level}:${field}`)).sort()
        expect(registered).toEqual([
            'character:chaId', 'character:coldstorage', 'character:lightEntry', 'character:risutanium_asset_retained',
            'chat:alt', 'chat:id', 'message:chatId',
            'module:assets', 'module:id', 'module:risutanium_asset_retained', 'module:moduleStub',
        ].sort())
    })
})

describe('path at a character name', () => {
    it('writes and tests a leaf field of a character', () => {
        const db = makeDb()
        patch(db, [
            { op: 'test', path: ['characters', 0, 'name'], value: 'Alice' },
            { op: 'replace', path: ['characters', 0, 'name'], value: 'Alicia' },
        ])
        expect(db.characters[0].name).toBe('Alicia')
    })
})

describe('C1 upstream documented example', () => {
    it('succeeds through the guard and the applier', () => {
        const db = makeDb()
        const result = patch(db, [
            { op: 'test', path: ['characters', 0, 'chaId'], value: 'a' },
            { op: 'test', path: ['characters', 0, 'coldstorage'], value: undefined },
            { op: 'test', path: ['characters', 0, 'name'], value: 'Alice' },
            { op: 'test', path: ['characters', 0, 'modules'], value: ['m1'] },
            { op: 'replace', path: ['characters', 0, 'modules'], value: ['m1', 'm2'] },
        ])
        expect(db.characters[0].modules).toEqual(['m1', 'm2'])
        expect(result.characterIds).toEqual(['a'])
    })
})

describe('three-fixture ordering', () => {
    it('refuses before resolving the path, whatever the data', () => {
        const ops = [{ op: 'replace', path: ['characters', 9, 'chats', 9, 'alt', 0], value: 1 }]
        expect(refusalText(makeDb(), ops)).toContain('chat alternatives')
    })
})
