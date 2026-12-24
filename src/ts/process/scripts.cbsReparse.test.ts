/**
 * `processScriptFull` (`./scripts`): the dynamic-asset block runs for a character with no regex script, a regex
 * script that leaves the text unchanged does not trigger another CBS parse, CBS is parsed in up to five bounded passes,
 * and a parse result that the size rule or an engine error refuses is neither written over a message nor cached.
 *
 * Runs the real `processScriptFull`; the CBS parser is a counting stand-in that replaces `{{marker}}`, unless a case
 * gives it another behaviour. It records every options object and counts depth on it, as the real parser does.
 *
 * Tests titled `regression reproducer:` fail on the pre-fix base; tests titled `guard:` pass before and after.
 * The reproducers of the dynamic-asset and re-parse groups are older: they refer to an earlier base, not to that one.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { character, customscript, Chat, Message } from '../storage/database.svelte'
import type { CbsConditions } from '../parser/parser.svelte'
import type { PromptView } from '../cbs'
import type { RunSubject } from './chatOrigin'
import type { MessageRef, ScriptMode } from './scripts'

interface ParseArg {
    chatID?: number
    cbsConditions?: CbsConditions
    subject?: RunSubject
    promptView?: PromptView
    engineGroup?: 'display'
    runVar?: boolean
    callStack?: number
}

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
    parses: 0,
    calls: [] as { arg: ParseArg, depth: number | undefined, copy: ParseArg }[],
    impl: null as null | ((data: string) => string),
    hook: null as null | ((data: string) => string),
    via: '' as '' | 'lua' | 'plugin' | 'trigger',
    plugins: new Set<(data: string) => Promise<string>>(),
    marks: 0,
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
    risuChatParser: (data: string, arg: ParseArg) => {
        h.parses++
        h.calls.push({ arg, depth: arg.callStack, copy: { ...arg } })
        const out = h.impl ? h.impl(data) : data.replaceAll('{{marker}}', 'PARSED')
        arg.callStack = (arg.callStack ?? 0) + 1
        return out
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
    runLuaEditTrigger: async (_char: unknown, _mode: string, data: string) => h.hook && h.via === 'lua' ? h.hook(data) : data,
}))
vi.mock('../plugins/plugins.svelte', () => ({
    pluginV2: {
        editdisplay: h.plugins,
        editoutput: h.plugins,
        editprocess: h.plugins,
        editinput: new Set(),
        chatOutput: new Set(),
    },
}))
vi.mock('./triggers', () => ({
    runTrigger: vi.fn(async (_char: unknown, _mode: string, arg: { displayData: string }) =>
        h.hook && h.via === 'trigger' ? { displayData: h.hook(arg.displayData) } : undefined),
}))
vi.mock('./chatOrigin', () => ({ createRunSubject: vi.fn() }))

import { processScriptFull, resetScriptCache, resetScriptPassCountersForTests, scriptPassCountersForTests } from './scripts'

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
    resetScriptPassCountersForTests()
    h.parses = 0
    h.calls = []
    h.impl = null
    h.hook = null
    h.via = ''
    h.plugins.clear()
    h.marks = 0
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

const Mi = 1024 * 1024
const ALLOC = 'ERROR: Allocation limit reached'
const DEPTH = 'ERROR: Call stack limit reached'

const marker = (v: string) => v.replaceAll('{{marker}}', 'PARSED')
/** Resolves `{{outer}}` to `{{marker}}`, which a further parse resolves. */
const nested = (v: string) => v.includes('{{outer}}') ? v.replaceAll('{{outer}}', '{{marker}}') : marker(v)

interface CallOptions {
    mode?: ScriptMode
    chatID?: number
    cbsConditions?: CbsConditions
    subject?: RunSubject
    ref?: MessageRef
    promptView?: PromptView
}

function parse(data: string, scripts: Partial<customscript>[] = [], o: CallOptions = {}) {
    const mode = o.mode ?? 'editoutput'
    const char = makeChar('cbs', scripts.map((s) => script({ type: mode, ...s })))
    return processScriptFull(char, data, mode, o.chatID ?? -1, o.cbsConditions ?? {}, undefined, o.subject, o.ref, o.promptView)
}

const text = async (data: string, scripts: Partial<customscript>[] = [], o: CallOptions = {}) => (await parse(data, scripts, o)).data

function conversation(): Message[] {
    return [{ role: 'char', data: 'X{{outer}}' }, { role: 'char', data: 'Xhid' }, { role: 'char', data: 'orig' }] as Message[]
}

function subjectFor(message: Message[]): RunSubject {
    const chat = { message, fmIndex: -1 } as unknown as Chat
    const owner = makeChar('owner', [])
    return {
        origin: { chaId: 'owner', chatId: 'chat' },
        resolve: () => ({ owner, ownerIndex: 0, chat, chatIndex: 0, member: null, memberIndex: null }),
        status: () => 'ok',
        memberStatus: () => null,
        mark: () => { h.marks++ },
    }
}

/** A view that does not send `message[1]`. */
const viewOf = (message: Message[]): PromptView => ({ hidden: (m) => m === message[1], firstSent: true })

/** The `@@inject` call on the last message, through a subject or through the selected chat. */
function injectCall(path: 'subject' | 'selected', message: Message[], mode: ScriptMode = 'editoutput'): CallOptions {
    if(path === 'selected'){
        h.db.characters = [{ chatPage: 0, chats: [{ message }] }]
        return { mode, chatID: 2 }
    }
    return { mode, chatID: 2, subject: subjectFor(message), ref: { message: message[2], index: 2 } }
}

const paths = ['subject', 'selected'] as const

describe('CBS passes of a regex-script call', () => {
    beforeEach(() => {
        h.db.dynamicAssets = false
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.spyOn(console, 'warn').mockImplementation(() => {})
    })
    afterEach(() => {
        vi.restoreAllMocks()
    })

    test('regression reproducer: a tag that resolves to a tag is resolved by a further pass', async () => {
        h.impl = nested

        expect(await text('foo bar', [{ in: 'foo', out: '{{outer}}' }])).toBe('PARSED bar')
    })

    test('regression reproducer: the tags that move scripts write are resolved', async () => {
        const moves = [
            { in: 'foo', out: '@@move_top {{marker}} $&' },
            { in: 'bar', out: '{{marker}} $&', flag: 'g<move_bottom>', ableFlag: true },
        ]

        expect(await text('foo bar', moves)).toBe('PARSED foo\n \nPARSED bar')
    })

    test('regression reproducer: a text that never settles stops after five passes', async () => {
        let count = 0
        h.impl = (v) => v.includes('{{loop}}') ? `{{loop}}-${++count}` : v

        expect(await text('foo', [{ in: 'foo', out: '{{loop}}' }])).toBe('{{loop}}-5')
        expect(h.parses).toBe(6)
    })

    test('regression reproducer: the initial parse loops when no script runs', async () => {
        h.impl = nested

        expect(await text('a {{outer}}')).toBe('a PARSED')
    })

    test.each(paths)('regression reproducer: @@inject stores the text before the replacement and the rest is parsed again (%s path)', async (path) => {
        h.impl = nested
        const message = conversation()

        expect(await text('{{out[i]er}}', [{ in: '\\[i\\]', out: '@@inject' }], injectCall(path, message))).toBe('PARSED')
        expect(message[2].data).toBe('{{out[i]er}}')
        expect(h.marks).toBe(path === 'subject' ? 1 : 0)
    })

    test('regression reproducer: a tag that @@repeat_back appends is resolved', async () => {
        h.impl = nested
        const message = conversation()
        message.splice(1, 1)

        expect(await text('hey', [{ in: 'X.*', out: '@@repeat_back end' }], { chatID: 1, subject: subjectFor(message), ref: { message: message[1], index: 1 } })).toBe('heyXPARSED')
    })

    test('regression reproducer: @@repeat_back with a prompt view skips a hidden message and its tag is resolved', async () => {
        h.impl = nested
        const message = conversation()
        const o: CallOptions = { chatID: 2, subject: subjectFor(message), ref: { message: message[2], index: 2 }, promptView: viewOf(message) }

        expect(await text('hey', [{ in: 'X.*', out: '@@repeat_back start' }], o)).toBe('XPARSEDhey')
    })

    test.each(['editdisplay', 'editprocess'] as const)('regression reproducer: every pass gets a new options object with the fields of the call (%s)', async (mode) => {
        h.impl = nested
        const message = conversation()
        const promptView = mode === 'editprocess' ? viewOf(message) : undefined
        const subject = subjectFor(message)
        const cbsConditions = { firstmsg: false }

        await text('{{outer}} foo', [{ in: 'foo', out: '{{outer}}' }], { mode, chatID: 2, subject, ref: { message: message[2], index: 2 }, promptView, cbsConditions })

        expect(h.calls.length).toBeGreaterThanOrEqual(4)
        expect(new Set(h.calls.map((c) => c.arg)).size).toBe(h.calls.length)
        for(const call of h.calls){
            expect(call.depth).toBeUndefined()
            expect(call.copy.chatID).toBe(2)
            expect(call.copy.subject).toBe(subject)
            expect(call.copy.promptView).toBe(promptView)
            expect(call.copy.cbsConditions).toBe(cbsConditions)
            expect(call.copy.engineGroup).toBe(promptView ? undefined : 'display')
            expect(call.copy.runVar).toBeFalsy()
        }
    })

    test.each([
        ['inject', '(?=foo)', '@@inject'],
        ['move', 'foo\\n', '@@move_top foo'],
        ['repeat_back', '^$', '@@repeat_back'],
    ])('guard: a %s script that leaves the text unchanged adds no parse', async (_name, input, out) => {
        h.impl = (v) => v
        const message = conversation()
        message.splice(1, 1)
        message[0].data = ''

        expect(await text('foo\n{{k}}', [{ in: input, out }], { chatID: 1, subject: subjectFor(message), ref: { message: message[1], index: 1 } })).toBe('foo\n{{k}}')
        expect(h.parses).toBe(1)
    })

    test('regression reproducer: passes go on while the text holds < and stop when no { or < is left', async () => {
        h.impl = (v) => v === '{{a}}' ? '<u>' : v === '<u>' ? 'U' : v

        expect(await text('{{a}}')).toBe('U')
        expect(h.parses).toBe(2)
    })

    test.each([
        [8 * Mi, ' PARSED PARSED', 3],
        [8 * Mi + 1, ' {{marker}} {{marker}}', 1],
    ])('regression reproducer: without a prompt view a first parse that adds %i characters stands', async (growth, tail, parses) => {
        const big = 'x'.repeat(growth + '{{big}}'.length)
        h.impl = (v) => v.startsWith('{{big}}') ? v.replace('{{big}}', big) : marker(v)

        const out = await text('{{big}} {{marker}} foo', [{ in: 'foo', out: '{{marker}}' }])

        expect(out.length).toBe(big.length + tail.length)
        expect(out.slice(-tail.length)).toBe(tail)
        expect(h.parses).toBe(parses)
    })

    test.each([
        [8 * Mi, true],
        [8 * Mi + 1, false],
    ])('regression reproducer: a later pass that adds %i characters is accepted: %s', async (growth, accepted) => {
        const big = 'x'.repeat(growth + '{{big}}'.length)
        h.impl = (v) => v === '{{pre}}' ? '{{big}}' : v === '{{big}}' ? big : v

        expect((await text('{{pre}}')).length).toBe(accepted ? big.length : '{{big}}'.length)
        expect(h.parses).toBe(2)

        resetScriptCache()
        expect((await text('foo', [{ in: 'foo', out: '{{big}}' }])).length).toBe(accepted ? big.length : '{{big}}'.length)
    })

    test('regression reproducer: the allowance is shared by every script of the call', async () => {
        const part = 'x'.repeat(3 * Mi)
        h.impl = (v) => marker(v.replaceAll('{{p}}', part))
        const scripts = ['a', 'b', 'c'].map((k) => ({ in: k, out: '{{p}}' })).concat([{ in: 'd', out: '{{marker}}!' }])

        const out = await text('a b c d <', scripts)

        expect(out.length).toBe(6 * Mi + '  {{p}} {{marker}}! <'.length)
        expect(out.slice(-21)).toBe('x {{p}} {{marker}}! <')
    })

    test('regression reproducer: a long input whose tags add little still resolves', async () => {
        h.impl = nested

        expect((await text('x'.repeat(9 * Mi) + '{{outer}}')).length).toBe(9 * Mi + 'PARSED'.length)
    })

    test('regression reproducer: text the first parse removes does not add to the allowance', async () => {
        const big = 'x'.repeat(8 * Mi + 1 + '{{big}}'.length)
        h.impl = (v) => v.startsWith('{{drop}}') ? v.slice('{{drop}}'.length + 100) : v.replaceAll('{{big}}', big)

        expect(await text('{{drop}}' + 'y'.repeat(100) + 'foo <', [{ in: 'foo', out: '{{big}}' }])).toBe('{{big}} <')
    })

    test.each([
        [8 * Mi, true],
        [8 * Mi + 1, false],
    ])('regression reproducer: with a prompt view a first parse that adds %i characters is accepted: %s', async (growth, accepted) => {
        const big = 'x'.repeat(growth + '{{big}}'.length)
        h.impl = (v) => marker(v.replace('{{big}}', big))
        const message = conversation()

        const out = await text('{{big}} <c> foo', [{ in: 'foo', out: '{{marker}}' }], { mode: 'editprocess', promptView: viewOf(message) })

        expect(out.length).toBe(accepted ? big.length + ' <c> PARSED'.length : '{{big}} <c> {{marker}}'.length)
        expect(h.parses).toBe(accepted ? 4 : 1)
    })

    test('regression reproducer: a prompt pass that grows past the limit with tags left is dropped and the call goes on', async () => {
        const part = 'x'.repeat(3 * Mi)
        const input = 'x'.repeat(6 * Mi) + '{{p}}foo'
        h.impl = (v) => marker(v.startsWith('x') ? v.replace('{{p}}', part + '{{p}}') : v)
        const promptView = viewOf(conversation())

        expect(await text(input, [], { mode: 'editprocess', promptView })).toBe(input)
        expect(h.parses).toBe(1)

        const scripts = [{ in: 'x+', out: '' }, { in: 'foo', out: '{{marker}}' }]
        expect(await text(input, scripts, { mode: 'editprocess', promptView })).toBe('{{p}}PARSED')

        expect((await text(input, [], { mode: 'editprocess' })).length).toBe(input.length + 6 * Mi)
    })

    test.each(['editinput', 'editoutput', 'editprocess', 'editdisplay'] as const)('guard: without a prompt view an oversized first parse stands (%s)', async (mode) => {
        const big = 'x'.repeat(9 * Mi)
        h.impl = (v) => v.replace('{{big}}', big)

        expect((await text('{{big}} {{k}}', [], { mode })).length).toBe(big.length + ' {{k}}'.length)
    })
})

describe('an engine error in a regex-script call', () => {
    beforeEach(() => {
        h.db.dynamicAssets = false
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.spyOn(console, 'warn').mockImplementation(() => {})
    })
    afterEach(() => {
        vi.restoreAllMocks()
    })

    const sentences = [ALLOC, DEPTH]
    const keeping: [string, ScriptMode, boolean][] = [
        ['editinput', 'editinput', false],
        ['editoutput', 'editoutput', false],
        ['editprocess', 'editprocess', false],
        ['editprocess with a prompt view', 'editprocess', true],
        ['editdisplay with a prompt view', 'editdisplay', true],
    ]

    test.each(keeping)('regression reproducer: the text is kept on the first parse, a later pass and a script (%s)', async (_name, mode, withView) => {
        const message = conversation()
        const o: CallOptions = { mode, chatID: 2, subject: subjectFor(message), ref: { message: message[2], index: 2 }, promptView: withView ? viewOf(message) : undefined }
        for(const sentence of sentences){
            h.impl = (v) => v.includes('{{boom}}') ? sentence : v.replaceAll('{{pre}}', '{{boom}}')
            resetScriptCache()

            expect(await text('a {{boom}}', [], o)).toBe('a {{boom}}')
            expect(await text('a {{pre}}', [], o)).toBe('a {{boom}}')
            expect(await text('a foo', [{ in: 'foo', out: '{{boom}}' }], o)).toBe('a {{boom}}')
        }
    })

    test('regression reproducer: display shows the sentence at every place and runs no more CBS', async () => {
        const o: CallOptions = { mode: 'editdisplay' }
        for(const sentence of sentences){
            h.impl = (v) => v.includes('{{boom}}') ? sentence : marker(v.replaceAll('{{pre}}', '{{boom}}'))
            resetScriptCache()

            expect(await text('a {{boom}}', [], o)).toBe(sentence)
            expect(await text('a {{pre}}', [], o)).toBe(sentence)
            expect(await text('a foo', [{ in: 'foo', out: '{{boom}}' }, { in: 'ERROR', out: '{{marker}}' }], o)).toBe(sentence.replace('ERROR', '{{marker}}'))
        }
    })

    test('guard: a text that quotes, equals or becomes the sentence is returned as it is', async () => {
        h.impl = marker

        expect(await text(`{{marker}} ${ALLOC} <`)).toBe(`PARSED ${ALLOC} <`)
        expect(await text(ALLOC)).toBe(ALLOC)
        expect(await text(`<${ALLOC}>`, [{ in: '[<>]', out: '' }])).toBe(ALLOC)
        resetScriptCache()
        expect(await text(ALLOC, [{ in: 'ERROR', out: '{{marker}}' }])).toBe('PARSED: Allocation limit reached')
    })

    const overflow = (v: string) => {
        if(v.includes('{{boom}}')){
            throw new RangeError('Invalid string length')
        }
        return marker(v.replaceAll('{{pre}}', '{{boom}}'))
    }

    test('regression reproducer: a RangeError keeps the text and stops CBS for the rest of the call', async () => {
        h.impl = overflow

        expect(await text('a {{boom}} foo', [{ in: 'foo', out: '{{marker}}' }])).toBe('a {{boom}} {{marker}}')
        expect(await text('a {{pre}}')).toBe('a {{boom}}')
        expect(await text('a foo', [{ in: 'foo', out: '{{boom}}' }])).toBe('a {{boom}}')
        expect(h.parses).toBe(5)
    })

    test('regression reproducer: a RangeError keeps the text of a display call too', async () => {
        h.impl = overflow

        expect(await text('a {{boom}}', [], { mode: 'editdisplay' })).toBe('a {{boom}}')
    })

    test('guard: an ordinary parser error on the first pass of a site keeps its old outcome', async () => {
        h.impl = (v) => {
            if(v.includes('{{bad}}')){
                throw new Error('bad')
            }
            return v
        }

        await expect(parse('a {{bad}}')).rejects.toThrow('bad')
        expect(await text('a foo', [{ in: 'foo', out: '{{bad}}' }])).toBe('a foo')
    })

    test('guard: an ordinary parser error on a later pass does not stop the parses of later scripts', async () => {
        h.impl = (v) => {
            if(v === '{{bad}} foo'){
                throw new Error('bad')
            }
            return marker(v.replaceAll('{{pre}}', '{{bad}}'))
        }

        expect(await text('{{pre}} foo', [{ in: 'foo', out: '{{marker}}' }])).toBe('{{bad}} PARSED')
    })

    test('regression reproducer: a call stopped in its initial parse neither stores nor reads a cache entry', async () => {
        const scripts = [{ in: 'foo', out: '{{marker}}' }]
        const failing = (v: string) => v.includes('{{q}}') ? ALLOC : v

        h.impl = failing
        expect(await text('{{q}} foo', scripts)).toBe('{{q}} {{marker}}')
        h.impl = marker
        expect(await text('{{q}} foo', scripts)).toBe('{{q}} PARSED')
        resetScriptPassCountersForTests()
        h.impl = failing
        expect(await text('{{q}} foo', scripts)).toBe('{{q}} {{marker}}')
        expect(scriptPassCountersForTests().cacheHits).toBe(0)
    })

    test.each(['editoutput', 'editdisplay'] as const)('regression reproducer: a call stopped at a script is not stored (%s)', async (mode) => {
        const scripts = [{ in: 'foo', out: '{{boom}}' }]
        h.impl = (v) => v.includes('{{boom}}') ? ALLOC : v
        await text('foo', scripts, { mode })

        h.impl = (v) => v.replaceAll('{{boom}}', 'fine')

        expect(await text('foo', scripts, { mode })).toBe('fine')
    })

    test('guard: a call whose first parse is oversized is not stored', async () => {
        const scripts = [{ in: 'zzz', out: '' }]
        const big = 'x'.repeat(8 * Mi + 20) + '{{marker}}'
        h.impl = (v) => v === '{{q}}' ? big : marker(v)

        expect((await text('{{q}}', scripts)).slice(-3)).toBe('r}}')
        expect((await text(big, scripts)).slice(-3)).toBe('SED')
    })
})

describe('@@inject writes over a stored message', () => {
    beforeEach(() => {
        h.db.dynamicAssets = false
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.spyOn(console, 'warn').mockImplementation(() => {})
    })
    afterEach(() => {
        vi.restoreAllMocks()
    })

    test.each(paths)('regression reproducer: it never saves the engine sentence, also when a script wraps it (%s path)', async (path) => {
        h.impl = (v) => v.includes('{{boom}}') ? ALLOC : v
        const inject = { in: 'limit', out: '@@inject' }
        const wrap = { in: '^ERROR', out: '<b>$&</b>!' }
        const sources: [string, Partial<customscript>, ScriptMode, boolean][] = [
            ['foo', { in: 'foo', out: '{{boom}}' }, 'editdisplay', false],
            [ALLOC, { in: 'zzz', out: '' }, 'editdisplay', false],
            [ALLOC, { in: 'zzz', out: '' }, 'editprocess', true],
        ]
        for(const [input, before, mode, withView] of sources){
            resetScriptCache()
            const message = conversation()
            const o = injectCall(path, message, mode)
            o.promptView = withView ? viewOf(message) : undefined

            expect(await text(input, [before, wrap, inject], o)).toBe('<b>ERROR</b>!: Allocation  reached')
            expect(message[2].data).toBe('orig')
            expect(h.marks).toBe(0)
        }
    })

    test.each(paths)('guard: it still saves a text that only quotes the sentence (%s path)', async (path) => {
        h.impl = (v) => v
        const message = conversation()

        await text(`quote ${ALLOC}`, [{ in: 'limit', out: '@@inject' }], injectCall(path, message, 'editdisplay'))

        expect(message[2].data).toBe(`quote ${ALLOC}`)
    })

    const wrapped: [('lua' | 'plugin' | 'trigger'), (typeof paths)[number], 'editdisplay' | 'editprocess'][] = [
        ['lua', 'subject', 'editdisplay'],
        ['lua', 'subject', 'editprocess'],
        ['lua', 'selected', 'editdisplay'],
        ['lua', 'selected', 'editprocess'],
        ['plugin', 'subject', 'editdisplay'],
        ['plugin', 'subject', 'editprocess'],
        ['plugin', 'selected', 'editdisplay'],
        ['plugin', 'selected', 'editprocess'],
        ['trigger', 'selected', 'editdisplay'],
    ]

    test.each(wrapped)('regression reproducer: it never saves a sentence that a hook wraps (%s, %s path, %s)', async (via, path, mode) => {
        h.impl = (v) => v
        h.via = via
        h.hook = (d) => `<div>${d}</div>`
        if(via === 'plugin'){
            h.plugins.add(async (d) => h.hook!(d))
        }
        for(const sentence of [ALLOC, DEPTH]){
            resetScriptCache()
            const message = conversation()

            expect(await text(sentence, [{ in: 'limit', out: '@@inject' }], injectCall(path, message, mode))).toBe(`<div>${sentence.replace('limit', '')}</div>`)
            expect(message[2].data).toBe('orig')
            expect(h.marks).toBe(0)
        }
    })

    test.each(paths)('regression reproducer: it never saves a sentence that a hook returns for ordinary input (%s path)', async (path) => {
        h.impl = (v) => v
        h.via = 'lua'
        h.hook = () => DEPTH
        const message = conversation()

        await text('foo', [{ in: '^ERROR', out: '<b>$&</b>' }, { in: 'limit', out: '@@inject' }], injectCall(path, message, 'editdisplay'))

        expect(message[2].data).toBe('orig')
    })

    test.each(paths)('regression reproducer: after a failed tag in a prompt call it stores the text a script changed (%s path)', async (path) => {
        h.impl = (v) => v.includes('{{boom}}') ? ALLOC : v
        const message = conversation()
        const o = injectCall(path, message, 'editprocess')
        o.promptView = viewOf(message)

        await text('a {{boom}} foo', [{ in: 'foo', out: 'bar' }, { in: 'bar', out: '@@inject' }], o)

        expect(message[2].data).toBe('a {{boom}} bar')
        expect(h.marks).toBe(path === 'subject' ? 1 : 0)
    })

    const sizeCases = paths.flatMap((path) => (['editdisplay', 'editprocess'] as const).map((mode) => [path, mode] as const))

    test.each(sizeCases)('regression reproducer: it keeps the message only for a longer text past the limit that holds tags (%s path, %s)', async (path, mode) => {
        const part = 'x'.repeat(3 * Mi)
        const x9 = 'x'.repeat(9 * Mi)
        h.impl = (v) => v.startsWith('x') ? v.replace('{{p}}', part + '{{p}}') : v
        const grows = 'x'.repeat(6 * Mi) + '{{p}}ZZ'
        const shorter = x9 + '{{k}}ZZ'
        const plain = x9 + 'ZZ'
        const cases: [stored: string, input: string, saved: string, written: boolean][] = [
            [grows, grows, grows, false],
            [x9 + '{{k}}{{k}}ZZ', shorter, shorter, true],
            ['orig', plain, plain, true],
        ]
        for(const [stored, input, saved, written] of cases){
            resetScriptCache()
            h.marks = 0
            const message = conversation()
            message[2].data = stored

            const out = await text(input, [{ in: 'ZZ', out: '@@inject' }], injectCall(path, message, mode))

            expect(out.includes('ZZ')).toBe(false)
            expect(message[2].data === saved).toBe(true)
            expect(h.marks).toBe(written && path === 'subject' ? 1 : 0)
        }
    })
})
