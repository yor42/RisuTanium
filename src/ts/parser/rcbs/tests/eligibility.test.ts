// Which parses may reach the engine: only the display group, marked by `engineGroup: 'display'` in the display options
// and on a display script pass without a prompt view. Every other parse site renders with the fork, with the engine ready.
// REAL: the dispatcher, loader.ts, engine.ts, scripts.ts. MOCKED: the SDK (a spy), the database and the stores.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => {
    const chat = { id: 'chat1', fmIndex: -1, note: '', message: [{ role: 'user', data: 'hi' }], scriptstate: {} }
    const char = {
        type: 'character',
        chaId: 'c1',
        name: 'Chara',
        chatPage: 0,
        chats: [chat],
        defaultVariables: '',
        customscript: [] as unknown[],
        additionalAssets: [] as unknown[],
        emotionImages: [] as unknown[],
    }
    const db = {
        username: 'Alice',
        useExperimental: true,
        rapidCbsEngine: true,
        characters: [char],
        presetRegex: [] as unknown[],
        globalChatVariables: {},
        templateDefaultVariables: '',
        modules: [] as unknown[],
        enabledModules: [] as unknown[],
    }
    return { db, chat, char, parse: vi.fn((_text: string, _args?: object): string => 'ENGINE'), drop: vi.fn(() => true) }
})

vi.mock('@panpka/rapidcbs', () => ({
    initPanpkaRcbs: () => Promise.resolve(),
    dropPanpkaRcbs: h.drop,
    rcbsChatParser: h.parse,
}))

vi.mock(import('../../../storage/database.svelte'), () => ({
    appVer: '1234.5.67',
    getCurrentCharacter: () => h.db.characters[0],
    getCurrentChat: () => h.db.characters[0].chats[0],
    getDatabase: () => h.db,
}) as unknown as typeof import('../../../storage/database.svelte'))

vi.mock(import('../../../globalApi.svelte'), () => ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: () => Promise.resolve(''),
    readImage: () => Promise.resolve(undefined),
}))

vi.mock(import('../../../stores.svelte'), () => ({
    DBState: { db: h.db },
    selIdState: { selId: 0 },
    selectedCharID: writable(0),
}) as unknown as typeof import('../../../stores.svelte'))

const ON = { useExperimental: true, rapidCbsEngine: true }

async function flush(): Promise<void> {
    await vi.dynamicImportSettled()
    for (let turn = 0; turn < 3; turn++) {
        await new Promise<void>((done) => setTimeout(done, 0))
    }
}

async function ready() {
    vi.resetModules()
    const parser = await import('../../parser.svelte')
    const loader = await import('../loader')
    loader.sync(ON)
    await flush()
    expect(loader.rcbsLoaderState()).toBe('ready')
    return { parser }
}

const subject = { resolve: () => ({ owner: h.char, chat: h.chat }), mark: () => undefined }

beforeEach(() => {
    h.parse.mockReset()
    h.parse.mockImplementation(() => 'ENGINE')
    h.db.useExperimental = true
    h.db.rapidCbsEngine = true
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('T25 only the display group reaches the engine', () => {
    // Regression reproducer: an eligibility test that ignores the marker sends these parses to the engine.
    test.each([
        ['a v3 plugin parse', { chara: 'Chara', chatID: 1, role: 'user', runVar: true, rmVar: false, tokenizeAccurate: undefined, cbsConditions: {} }],
        ['a Lua parse', { chara: 'Chara', subject }],
        ['a trigger parse', { chara: 'Chara', subject }],
        ['a trigger prompt parse', { chara: 'Chara', subject, runVar: true }],
        ['a studio preview parse', { subject, chara: 'Chara', runVar: true, rmVar: false, var: {}, functions: new Map() }],
        ['a parse with no options', {}],
    ])('%s makes no attempt with the engine ready', async (_name, options) => {
        const { parser } = await ready()

        expect(parser.risuChatParser('{{user}}', options as never)).toBe('Alice')
        expect(h.parse).not.toHaveBeenCalled()
    })

    test('the marked display options make an attempt', async () => {
        const { parser } = await ready()

        expect(parser.risuChatParser('{{user}}', { chara: 'Chara', chatID: -1, rmVar: true, visualize: true, engineGroup: 'display', cbsConditions: {} })).toBe('ENGINE')
        expect(h.parse).toHaveBeenCalledTimes(1)
    })

    test('a nested parse inside a marked parse never reaches the engine', async () => {
        const { parser } = await ready()
        h.parse.mockImplementation(() => {
            expect(parser.risuChatParser('{{user}}', { chara: 'Chara', engineGroup: 'display', cbsConditions: {} })).toBe('Alice')
            return 'ENGINE'
        })

        parser.risuChatParser('{{user}}', { chara: 'Chara', engineGroup: 'display', cbsConditions: {} })
        expect(h.parse).toHaveBeenCalledTimes(1)
    })
})

describe('T25 the display script pass', () => {
    function pass(mode: 'editdisplay' | 'editinput' | 'editoutput', promptView?: object) {
        return import('../../../process/scripts').then(({ processScriptFull }) =>
            processScriptFull(h.char as never, 'a {{user}} b', mode, -1, {}, undefined, undefined, undefined, promptView as never),
        )
    }

    // Regression reproducers for the scripts.ts marker: a pass of another mode, or an `editdisplay` pass that carries a
    // prompt view, must not mark its parses.
    test('an editdisplay pass without a prompt view attempts the engine', async () => {
        await ready()
        await pass('editdisplay')
        expect(h.parse).toHaveBeenCalled()
    })

    test.each(['editinput', 'editoutput'] as const)('an %s pass makes no attempt', async (mode) => {
        await ready()
        await pass(mode)
        expect(h.parse).not.toHaveBeenCalled()
    })

    test('an editdisplay pass with a prompt view makes no attempt', async () => {
        await ready()
        await pass('editdisplay', { hidden: () => false, firstSent: true })
        expect(h.parse).not.toHaveBeenCalled()
    })
})

describe('T25 source guard', () => {
    test('`engineGroup` appears only in the parser type, the display option builder, the script passes and the engine', () => {
        const src = join(__dirname, '../../../../')
        const found: string[] = []
        for (const entry of readdirSync(src, { recursive: true, withFileTypes: true })) {
            if (!entry.isFile() || !/\.(ts|svelte)$/.test(entry.name) || /\.test\./.test(entry.name)) continue
            const path = join(entry.parentPath, entry.name)
            if (readFileSync(path, 'utf8').includes('engineGroup')) {
                found.push(relative(src, path).split(sep).join('/'))
            }
        }
        expect(found.sort()).toEqual([
            'ts/parser/parser.svelte.ts',
            'ts/parser/rcbs/engine.ts',
            'ts/process/displayParseOptions.ts',
            'ts/process/scripts.ts',
        ])
    })
})
