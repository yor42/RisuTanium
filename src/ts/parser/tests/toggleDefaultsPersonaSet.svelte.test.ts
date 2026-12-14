// @vitest-environment jsdom
/**
 * `engineToggleTextsOf` reads the persona module set of the chat it is given: the bound persona's set, or the selected
 * persona's set for an unbound chat, in database order with the other referenced modules. Reproducers (the set module's
 * toggle text is missing on the base). One `$state` database as in production.
 */
import { get, writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} })
    const selection = $state({ selId: 0 })
    return {
        DBState: state,
        selIdState: selection,
        selectedCharID: writable(0),
        ReloadGUIPointer: writable(0),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const stores = await import('src/ts/stores.svelte')
    const characterAt = () => stores.DBState.db.characters?.[get(stores.selectedCharID)]
    return {
        appVer: '1234.5.67',
        getDatabase: () => stores.DBState.db,
        getCurrentCharacter: () => characterAt(),
        getCurrentChat: () => {
            const owner = characterAt()
            return owner?.chats?.[owner.chatPage]
        },
    } as unknown as typeof import('src/ts/storage/database.svelte')
})

import { DBState } from 'src/ts/stores.svelte'
import type { Database } from 'src/ts/storage/database.svelte'
import { engineToggleTextsOf } from 'src/ts/parser/toggleDefaultsLive.svelte'

function buildDatabase(): Database {
    return {
        customPromptTemplateToggle: '',
        botPresets: [{ name: 'Preset' }],
        botPresetsId: 0,
        modules: [
            { id: 'ma', name: 'Module A', customModuleToggle: 'a=A===1' },
            { id: 'sp', name: 'Set P', customModuleToggle: 'sp=SP===1' },
            { id: 'sq', name: 'Set Q', customModuleToggle: 'sq=SQ===1' },
        ],
        enabledModules: ['ma'],
        moduleIntergration: '',
        personas: [{ id: 'pid-p' }, { id: 'pid-q' }],
        selectedPersona: 1,
        risutaniumPersonaModules: { v: 1, sets: [{ persona: 'pid-p', modules: ['sp'] }, { persona: 'pid-q', modules: ['sq'] }] },
        characters: [
            {
                type: 'character',
                chaId: 'cha-a',
                name: 'Ari',
                chatPage: 0,
                modules: [],
                chats: [{ modules: [], message: [] }],
            },
        ],
    } as unknown as Database
}

beforeEach(() => {
    DBState.db = buildDatabase()
})

function textsOf(): (string | undefined)[] {
    const owner = DBState.db.characters[0]
    if (owner.type !== 'character') throw new Error('fixture owner is a character')
    return engineToggleTextsOf(owner, owner.chats[owner.chatPage])
}

describe('engineToggleTextsOf and the persona module set', () => {
    test('a chat bound to P reads the set of P (reproducer)', () => {
        DBState.db.characters[0].chats[0].bindedPersona = 'pid-p'
        expect(textsOf()).toEqual(['', 'a=A===1', 'sp=SP===1', undefined])
    })

    test('an unbound chat reads the selected persona set, and a switch moves it (reproducer)', () => {
        expect(textsOf()).toEqual(['', 'a=A===1', 'sq=SQ===1', undefined])
        DBState.db.selectedPersona = 0
        expect(textsOf()).toEqual(['', 'a=A===1', 'sp=SP===1', undefined])
    })

    test('a stub set module contributes no text and a missing ref selects nothing (guard)', () => {
        DBState.db.risutaniumPersonaModules = { v: 1, sets: [{ persona: 'pid-q', modules: ['not-installed'] }] }
        expect(textsOf()).toEqual(['', 'a=A===1', undefined])
    })
})
