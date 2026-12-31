/**
 * Unset toggles without an author default through both CBS parsers: 0 for a checkbox or select, empty for text, as
 * upstream RisuAI reads them, and `null` for a key nothing defines.
 *
 * REAL: the engine wasm, `rapidcbs.ts`, the fork parser, `chatVar` and the default lookup. MOCKED: the stores and the
 * database, as `$state` objects, so definition and selection changes reach the lookup's deriveds as in the app.
 */
import { get, writable } from 'svelte/store'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@panpka/rapidcbs', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@panpka/rapidcbs')>()
    return { ...actual, rcbsChatParser: vi.fn(actual.rcbsChatParser) }
})
vi.mock('@panpka/rapidcbs/rcbs.wasm?url', () => ({ default: 'rcbs.wasm' }))
vi.mock(import('../../../stores.svelte'), () => {
    const state = $state({ db: {} })
    const selection = $state({ selId: 0 })
    return { DBState: state, selIdState: selection, selectedCharID: writable(0) } as unknown as typeof import('../../../stores.svelte')
})
vi.mock(import('../../../storage/database.svelte'), async () => {
    const stores = await import('../../../stores.svelte')
    const characterAt = () => stores.DBState.db.characters?.[get(stores.selectedCharID)]
    return {
        appVer: '1234.5.67',
        getDatabase: () => stores.DBState.db,
        getCurrentCharacter: () => characterAt(),
        getCurrentChat: () => {
            const owner = characterAt()
            return owner?.chats?.[owner.chatPage]
        },
    } as unknown as typeof import('../../../storage/database.svelte')
})
vi.mock(import('../../../globalApi.svelte'), () => ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: () => Promise.resolve(''),
    readImage: () => Promise.resolve(undefined),
}))

import { rcbsChatParser } from '@panpka/rapidcbs'
import type { RunSubject } from '../../../process/chatOrigin'
import type { Database } from '../../../storage/database.svelte'
import { DBState, selIdState, selectedCharID } from '../../../stores.svelte'
import { risuChatParser } from '../../parser.svelte'
import { initRapidCBS, resetRapidCBSForTesting } from '../../rapidcbs'
import { wasmBytes } from './rapidcbsWorld.test-helpers'

const chat = () => ({ modules: [] as string[], message: [], scriptstate: {}, GLGlobalVariables: {} })
const character = (chaId: string, customModuleToggle: string, modules: string[] = []) => ({
    type: 'character', chaId, name: chaId, chatPage: 0, modules, customModuleToggle, defaultVariables: '', chats: [chat()],
})

function buildDatabase(): Database {
    return {
        customPromptTemplateToggle: 'box=Box\npick=Pick=select=a,b\nline=Line=text\narea=Area=textarea\non=On===1',
        modules: [{ id: 'mod', name: 'Module', customModuleToggle: 'fromModule=M' }],
        enabledModules: [],
        moduleIntergration: '',
        personas: [],
        globalChatVariables: {},
        templateDefaultVariables: '',
        characters: [character('cha-a', 'ownA=A'), character('cha-b', 'ownB=B=text')],
    } as unknown as Database
}

function select(index: number): void {
    selectedCharID.set(index)
    selIdState.selId = index
}

/** A run of a chat that is not the selected one, as a scheduled run is. */
function runOf(index: number): RunSubject {
    return {
        resolve: () => {
            const owner = DBState.db.characters[index]
            return { owner, chat: owner.chats[0] }
        },
    } as unknown as RunSubject
}

const read = (key: string) => `[{{getglobalvar::toggle_${key}}}]`

beforeAll(async () => {
    expect(await initRapidCBS(wasmBytes())).toBe(true)
}, 60_000)

afterAll(() => {
    resetRapidCBSForTesting()
})

describe.each([['the engine', false], ['the legacy parser', true]] as const)('unset toggles in %s', (_name, legacy) => {
    let calls = 0
    const parse = (text: string, subject?: RunSubject): string => {
        calls++
        return risuChatParser(text, { subject })
    }

    beforeEach(() => {
        select(0)
        DBState.db = buildDatabase()
        DBState.db.useLegacyCBS = legacy
        vi.mocked(rcbsChatParser).mockClear()
        calls = 0
    })

    // Every parse of a case ran in the parser its title names.
    const ranHere = () => expect(vi.mocked(rcbsChatParser).mock.calls.length).toBe(legacy ? 0 : calls)

    // regression reproducer: the base reads `null` for the first four
    test('read 0, 0, empty, empty; an author default stays and an undefined key reads null', () => {
        expect(parse(['box', 'pick', 'line', 'area', 'on', 'nowhere'].map(read).join(''))).toBe('[0][0][][][1][null]')
        ranHere()
    })

    // regression reproducer: on the base `tis::0` compares with `null`
    test('#when tis::0 is true for an unset select, and a checkbox stays off', () => {
        expect(parse('{{#when::pick::tis::0}}first{{/when}}{{#when::toggle::box}}on{{/when}}')).toBe('first')
        ranHere()
    })

    // compatibility guard: stored values win before and after, and a read stores nothing
    test('a stored value wins, shared or of the chat, and reading leaves the saved data as it was', () => {
        parse(read('box') + read('line'))
        expect($state.snapshot(DBState.db.globalChatVariables)).toEqual({})
        expect($state.snapshot(DBState.db.characters[0].chats[0].GLGlobalVariables)).toEqual({})
        DBState.db.globalChatVariables.toggle_box = '1'
        DBState.db.globalChatVariables.toggle_line = 'hello'
        DBState.db.characters[0].chats[0].GLGlobalVariables = { toggle_pick: '1' }
        expect(parse(['box', 'pick', 'line'].map(read).join(''))).toBe('[1][1][hello]')
        ranHere()
    })

    // regression reproducer: the base reads `null` throughout
    test('the default follows a change of the character, the modules and the preset', () => {
        const all = ['ownA', 'ownB', 'fromModule', 'box'].map(read).join('')
        expect(parse(all)).toBe('[0][null][null][0]')
        select(1)
        expect(parse(all)).toBe('[null][][null][0]')
        DBState.db.enabledModules = ['mod']
        expect(parse(all)).toBe('[null][][0][0]')
        DBState.db.enabledModules = []
        DBState.db.customPromptTemplateToggle = 'box=Box=text'
        expect(parse(all)).toBe('[null][][null][]')
        ranHere()
    })

    // regression reproducer: the base reads `null` for ownB
    test('a run of a chat that is not selected reads its own character\'s toggles', () => {
        expect(parse(read('ownA') + read('ownB'), runOf(1))).toBe('[null][]')
        ranHere()
    })
})
