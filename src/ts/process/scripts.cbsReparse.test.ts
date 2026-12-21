/**
 * `processScriptFull` (`./scripts`): the dynamic-asset block runs for a character with no regex script, and a regex
 * script that leaves the text unchanged does not trigger another CBS parse.
 *
 * Runs the real `processScriptFull`; the CBS parser is a counting stand-in that replaces `{{marker}}`.
 *
 * Tests titled `regression reproducer:` fail on the pre-fix base; tests titled `guard:` pass before and after.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { writable } from 'svelte/store'
import type { character, customscript } from '../storage/database.svelte'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
    parses: 0,
}))

vi.mock('../stores.svelte', () => ({
    CharEmotion: writable({}),
    selectedCharID: writable(0),
}))
vi.mock('../storage/database.svelte', () => ({
    getDatabase: () => h.db,
    getCurrentCharacter: () => ({ type: 'simple' }),
    getCurrentChat: () => ({}),
}))
vi.mock('../globalApi.svelte', () => ({ downloadFile: vi.fn() }))
vi.mock('../alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('src/lang', () => ({ language: {} }))
vi.mock('../util', () => ({ selectSingleFile: vi.fn() }))
vi.mock('../parser/parser.svelte', () => ({
    assetRegex: /{{(raw|path|img|image|video|audio|bgm|bgmloop|emotion|asset|video-img|source)::(.+?)}}/g,
    risuChatParser: (data: string) => {
        h.parses++
        return data.replaceAll('{{marker}}', 'PARSED')
    },
}))
vi.mock('./modules', () => ({
    getModuleAssets: () => [],
    getModuleRegexScripts: () => [],
}))
vi.mock('./memory/hypamemory', () => ({
    HypaProcesser: class {
        names: string[] = []
        async addText(names: string[]) { this.names = names }
        async similaritySearch() { return [this.names[this.names.length - 1]] }
    },
}))
vi.mock('./scriptings', () => ({
    runLuaEditTrigger: async (_char: unknown, _mode: string, data: string) => data,
}))
vi.mock('../plugins/plugins.svelte', () => ({
    pluginV2: {
        editdisplay: new Set(),
        editoutput: new Set(),
        editprocess: new Set(),
        editinput: new Set(),
        chatOutput: new Set(),
    },
}))
vi.mock('./triggers', () => ({ runTrigger: vi.fn() }))
vi.mock('./chatOrigin', () => ({ createRunSubject: vi.fn() }))

import { processScriptFull, resetScriptCache } from './scripts'

const script = (v: Partial<customscript>): customscript => ({
    comment: '',
    in: '',
    out: '',
    type: 'editoutput',
    ...v,
} as customscript)

function makeChar(chaId: string, scripts: customscript[], assetNames: string[] = []): character {
    return {
        type: 'character',
        chaId,
        customscript: scripts,
        additionalAssets: assetNames.map((name) => [name, `assets/${name}.png`, 'png']),
        firstMessage: '',
        alternateGreetings: [],
    } as unknown as character
}

const run = (char: character, data: string) => processScriptFull(char, data, 'editoutput', -1)

beforeEach(() => {
    resetScriptCache()
    h.parses = 0
    h.db = { presetRegex: [], dynamicAssets: true, dynamicAssetsEditDisplay: false, characters: [] }
})

describe('dynamic assets without regex scripts', () => {
    test('regression reproducer: a character with no regex script still gets its asset names matched', async () => {
        const r = await run(makeChar('no-script', [], ['B']), '{{image::X}}')

        expect(r.data).toBe('{{image::B}}')
    })

    test('guard: with dynamic assets off a character with no regex script passes the text through', async () => {
        h.db.dynamicAssets = false

        const r = await run(makeChar('no-script-off', [], ['B']), '{{image::X}}')

        expect(r.data).toBe('{{image::X}}')
    })
})

describe('CBS re-parse after a regex script', () => {
    const misses = (n: number) => Array.from({ length: n }, (_, i) => script({ in: `never-${i}`, out: 'x' }))

    test('regression reproducer: scripts that do not match leave the parse count at the initial one', async () => {
        h.db.dynamicAssets = false

        const r = await run(makeChar('skip-miss', misses(5)), 'hello {{marker}}')

        expect(r.data).toBe('hello PARSED')
        expect(h.parses).toBe(1)
    })

    test('guard: the output does not depend on the number of non-matching scripts', async () => {
        h.db.dynamicAssets = false
        const outputs: string[] = []
        for (const n of [0, 1, 7]) {
            resetScriptCache()
            outputs.push((await run(makeChar(`count-${n}`, misses(n)), 'a {{marker}} b')).data)
        }

        expect(new Set(outputs).size).toBe(1)
    })

    test('regression reproducer: a match that replaces text with identical text does not re-parse', async () => {
        h.db.dynamicAssets = false

        const r = await run(makeChar('skip-same', [script({ in: 'foo', out: 'foo' })]), 'foo {{marker}}')

        expect(r.data).toBe('foo PARSED')
        expect(h.parses).toBe(1)
    })

    test('guard: a script that changes the text re-parses and so resolves CBS it introduced', async () => {
        h.db.dynamicAssets = false

        const r = await run(makeChar('reparse', [script({ in: 'foo', out: '{{marker}}' })]), 'foo bar')

        expect(r.data).toBe('PARSED bar')
        expect(h.parses).toBe(2)
    })

    test('guard: the action-script branch re-parses for the matching script only', async () => {
        h.db.dynamicAssets = false
        const scripts = [
            script({ in: 'foo', out: 'baz', flag: 'g<myaction>', ableFlag: true }),
            script({ in: 'never', out: 'x', flag: 'g<myaction>', ableFlag: true }),
        ]

        const r = await run(makeChar('actions', scripts), 'foo bar')

        // Initial parse plus one re-parse for the matching script only.
        expect(h.parses).toBe(2)
        expect(r.data).toBe('baz bar')
    })
})
