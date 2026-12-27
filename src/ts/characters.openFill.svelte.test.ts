/**
 * What `characterFormatUpdate` makes of a character, written out, over a bare character, a bare group and every legacy
 * shape of the codec fixtures, with ids and the clock fixed; and the image prompt table of the leaf module. The sync judge
 * calls the same fills, so a default changed there changes what it takes for an opening. Synthetic data only.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const uuid = vi.hoisted(() => ({ next: 0 }))
vi.mock('uuid', () => ({ v4: () => `id-${++uuid.next}` }))
vi.mock('src/ts/process/chatOrigin', () => ({ isWriting: () => false }))
vi.mock('src/ts/storage/dbChangeEffects.svelte', () => ({ markIdentitySeen: vi.fn() }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({}), config: vi.fn() } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, selectedCharID: writable(-1), selIdState: { selId: -1 }, CharEmotion: writable({}),
        alertStore: writable({ type: 'none', msg: '' }), OpenRealmStore: writable(false),
    }
})
vi.mock('src/ts/globalApi.svelte', () => ({
    AppendableBuffer: class {}, changeChatTo: vi.fn(), checkCharOrder: vi.fn(), downloadFile: vi.fn(), getFileSrc: vi.fn(),
    pickedAssetLimitBytes: vi.fn(), requiresFullEncoderReload: { state: false }, saveAsset: vi.fn(), forageStorage: {},
}))
vi.mock('src/ts/storage/database.svelte', () => ({
    getDatabase: vi.fn(), saveImage: vi.fn(), getCharacterByIndex: vi.fn(), setCharacterByIndex: vi.fn(), getCurrentChat: vi.fn(),
    // The table by value, for a build where the fill reads it from here.
    defaultSdDataFunc: () => [['always', 'solo, 1girl'], ['negative', ''], ["|character's appearance", ''], ['current situation', ''], ["$character's pose", ''], ["$character's emotion", ''], ['current location', '']],
}))
vi.mock('src/ts/util', () => ({
    checkNullish: (value: unknown) => value === null || value === undefined, findCharacterbyId: vi.fn(), findCharacterIndexbyId: vi.fn(),
    getUserName: vi.fn(),
}))
vi.mock('src/ts/media', () => ({ getImageType: vi.fn() }))
vi.mock('src/ts/media/avatarThumb', () => ({ getAvatarThumbSrc: vi.fn(), isThumbEligible: vi.fn() }))
vi.mock('src/ts/process/inlayScreen', async () => await import('src/ts/process/inlayScreenFill'))
vi.mock('src/ts/parser/parser.svelte', () => ({ parseMarkdownSafe: vi.fn(), sanitizeMarkdownSafe: vi.fn(), risuChatParser: vi.fn(), hasher: vi.fn() }))
vi.mock('src/ts/translator/translator', () => ({ translateHTML: vi.fn() }))
vi.mock('src/ts/characterCards', () => ({ importCharacter: vi.fn() }))
vi.mock('src/ts/pngChunk', () => ({ PngChunk: class {} }))

import { characterFormatUpdate } from 'src/ts/characters'
import { defaultSdDataFunc } from 'src/ts/storage/defaultSdData'
import { buildLegacyCases, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'

const NOW = 1_750_000_000_000

beforeEach(() => {
    uuid.next = 0
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
})
afterEach(() => vi.useRealTimers())

const SD = [
    ['always', 'solo, 1girl'], ['negative', ''], ["|character's appearance", ''], ['current situation', ''],
    ["$character's pose", ''], ["$character's emotion", ''], ['current location', ''],
]

const NEW_GEN_DATA = { prompt: '', negative: '', instructions: '', emotionInstructions: '' }

/** What the first opening adds to a character that the fixtures already gave a name, lore, scripts and greetings. */
const SPARSE_FILL = {
    additionalData: { tag: [], creator: '', character_version: '' },
    voicevoxConfig: { SPEED_SCALE: 1, PITCH_SCALE: 0, INTONATION_SCALE: 1, VOLUME_SCALE: 1 },
    depth_prompt: { depth: 0, prompt: '' },
    hfTTS: { model: '', language: 'en' },
    backgroundHTML: '',
    backgroundCSS: '',
    creation_date: NOW,
    newGenData: NEW_GEN_DATA,
    ttsMode: '',
}

const firstChat = (id: string) => ({ id, message: [], note: '', name: 'Chat 1', localLore: [], fmIndex: -1 })

const chatsOf = (cha: Obj): Obj[] => cha.chats as Obj[]
const loreOf = (cha: Obj): Obj[] => cha.globalLore as Obj[]

/** The changes of a sparse legacy character: what most cases get, plus the case's own. */
function sparse(own: (cha: Obj) => void = () => {}, without: readonly string[] = []) {
    return (cha: Obj): void => {
        chatsOf(cha)[0].fmIndex = -1
        loreOf(cha)[0].bookVersion = 2
        for (const [member, value] of Object.entries(SPARSE_FILL)) {
            if (!without.includes(member)) {
                cha[member] = structuredClone(value)
            }
        }
        own(cha)
    }
}

/** Per label of `buildLegacyCases`, what `characterFormatUpdate` changes. */
const CHANGES: Record<string, (cha: Obj) => void> = {
    'generator-sparse': sparse(),
    postHistoryInstructions: sparse(cha => {
        chatsOf(cha)[0].note = 'Stay in character.'
        cha.postHistoryInstructions = null
    }),
    'ttsMode-none': sparse(),
    'lore-bookVersion-1': sparse(cha => {
        loreOf(cha)[0].content = `@@probability 40\n${loreOf(cha)[0].content as string}`
        loreOf(cha)[0].activationPercent = null
    }),
    'chatPage-out-of-range': sparse(cha => { cha.chatPage = 0 }),
    'chatPage-negative': sparse(cha => { cha.chatPage = 0 }),
    'chatPage-null': sparse(cha => { cha.chatPage = 0 }),
    'chatPage-fraction': sparse(cha => { cha.chatPage = 0 }),
    'chatPage-string': sparse(),
    'chatPage-absent': sparse(cha => { cha.chatPage = 0 }),
    'firstMsgIndex-absent': sparse(cha => { cha.firstMsgIndex = -1 }),
    'firstMsgIndex-positive': sparse(cha => { chatsOf(cha)[0].fmIndex = 3 }),
    'chat-without-message': sparse(cha => { chatsOf(cha)[0].message = [] }),
    'chat-null-message': sparse(cha => { chatsOf(cha)[0].message = [] }),
    'empty-chats': cha => {
        cha.chats = [firstChat('id-1')]
        loreOf(cha)[0].bookVersion = 2
        Object.assign(cha, structuredClone(SPARSE_FILL))
    },
    'chats-absent': cha => {
        cha.chats = [firstChat('id-1')]
        loreOf(cha)[0].bookVersion = 2
        Object.assign(cha, structuredClone(SPARSE_FILL))
    },
    'chat-missing-id': sparse(cha => { chatsOf(cha)[0].id = 'id-1' }),
    'chat-duplicate-id': sparse(cha => { chatsOf(cha)[1].fmIndex = -1 }),
    'chat-missing-localLore': sparse(cha => { chatsOf(cha)[0].localLore = [] }),
    'chat-streaming': sparse(),
    'type-absent': sparse(cha => { cha.type = 'character' }),
    'numeric-chaId': sparse(),
    group: cha => { chatsOf(cha)[0].fmIndex = -1 },
    'group-no-members': cha => {
        chatsOf(cha)[0].fmIndex = -1
        cha.characters = []
        cha.characterTalks = []
        cha.characterActive = []
    },
    stamps: sparse(),
    reloadKeys: sparse(),
    'no-lore-no-scripts': cha => {
        chatsOf(cha)[0].fmIndex = -1
        Object.assign(cha, structuredClone(SPARSE_FILL), { customscript: [], globalLore: [], triggerscript: [] })
    },
    'derived-cold-fields-on-loaded': sparse(),
    'edge-undefined-prop': sparse(),
    'edge-undefined-in-array': sparse(),
    'edge-NaN-Infinity': sparse(undefined, ['depth_prompt', 'creation_date']),
    'edge-negative-zero': sparse(undefined, ['creation_date']),
    'edge-lone-surrogate': sparse(),
    'edge-line-separators': sparse(),
    'edge-integer-like-keys': sparse(),
    'edge-proto-key': sparse(),
    'edge-large-int': sparse(undefined, ['creation_date']),
    'edge-date-object': sparse(undefined, ['creation_date']),
    'inlay-token': sparse(),
}

const cases = buildLegacyCases()

function formatted(input: Obj): { out: Obj, same: boolean } {
    const held = structuredClone(input)
    const out = characterFormatUpdate(held as never) as unknown as Obj
    return { out, same: out === held }
}

describe('characterFormatUpdate gives the written-out result', () => {
    test('every legacy case has a written result', () => {
        expect(cases.map(c => c.label).sort()).toEqual(Object.keys(CHANGES).sort())
    })

    test('a bare character', () => {
        const { out, same } = formatted({})

        expect(same).toBe(true)
        expect(out).toStrictEqual({
            chaId: 'id-1', type: 'character', chatPage: 0, chats: [firstChat('id-2')], customscript: [], firstMessage: '',
            globalLore: [], name: '', viewScreen: 'none', emotionImages: [], bias: [], characterVersion: '', creator: '', desc: '',
            utilityBot: false, tags: [], systemPrompt: '', scenario: '', sdData: SD, triggerscript: [], alternateGreetings: [],
            exampleMessage: '', creatorNotes: '', personality: '', firstMsgIndex: -1, additionalText: '', ...SPARSE_FILL,
        })
    })

    test('a bare group', () => {
        const { out } = formatted({ type: 'group', characters: ['a', 'b'] })

        expect(out).toStrictEqual({
            type: 'group', characters: ['a', 'b'], chaId: 'id-1', chatPage: 0, chats: [firstChat('id-2')], customscript: [],
            firstMessage: '', globalLore: [], name: '', viewScreen: 'none', emotionImages: [],
            characterTalks: [1 / 6 * 4, 1 / 6 * 4], characterActive: [true, true],
        })
    })

    test.each(cases.map(c => [c.label, c.character] as const))('%s', (label, character) => {
        const expected = structuredClone(character)
        CHANGES[label](expected)

        expect(formatted(character).out).toStrictEqual(expected)
    })

    test('an interaction stamps the time, and the fixed values of an old mode are replaced', () => {
        const held = { type: 'character', ttsMode: 'none', viewScreen: 'imggen' }

        const out = characterFormatUpdate(held as never, { updateInteraction: true }) as unknown as Obj

        expect(out.lastInteraction).toBe(NOW)
        expect(out.ttsMode).toBe('')
        expect((out.newGenData as Obj).negative).toBe('worse quality')
    })
})

describe('the image prompt table', () => {
    test('each call answers a new copy of it', () => {
        const first = defaultSdDataFunc()
        const second = defaultSdDataFunc()

        expect(first).toStrictEqual(SD)
        expect(second).not.toBe(first)
        expect(second[0]).not.toBe(first[0])
    })

    test('database.svelte exports the same function', async () => {
        const actual = await vi.importActual<typeof import('src/ts/storage/database.svelte')>('src/ts/storage/database.svelte')

        expect(actual.defaultSdDataFunc).toBe(defaultSdDataFunc)
    })
})
