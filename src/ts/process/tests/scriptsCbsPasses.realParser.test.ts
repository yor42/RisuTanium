/**
 * The CBS passes of one regex-script call (`processScriptFull`, `../scripts`) with the real parser, on RapidCBS and
 * on the legacy parser: nested tags resolve, the pass stays on its engine and its prompt view, and the size stop and
 * the engine errors leave the text as they promise.
 *
 * RapidCBS is the pinned wasm; only the database, the stores, the global API, the wasm URL, the Lua edit hook and the
 * trigger engine are mocked, so nothing here says anything about a native backend.
 *
 * Tests titled `regression reproducer:` fail on the pre-fix base; tests titled `guard:` pass before and after.
 */
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { resetWorld, wasmBytes, world } from '../../parser/rcbs/tests/realEngine.test-helpers'
import type { character, customscript, Message } from '../../storage/database.svelte'
import type { PromptView } from '../../cbs'
import type { RunSubject } from '../chatOrigin'
import type { MessageRef, ScriptMode } from '../scripts'

vi.mock('@panpka/rapidcbs/rcbs.wasm?url', async () => (await import('../../parser/rcbs/tests/realEngine.test-helpers')).worldModules.wasmUrl())
vi.mock(import('../../storage/database.svelte'), async () => (await import('../../parser/rcbs/tests/realEngine.test-helpers')).worldModules.database() as unknown as typeof import('../../storage/database.svelte'))
vi.mock(import('../../globalApi.svelte'), async () => (await import('../../parser/rcbs/tests/realEngine.test-helpers')).worldModules.globalApi() as unknown as typeof import('../../globalApi.svelte'))
vi.mock(import('../../stores.svelte'), async () => (await import('../../parser/rcbs/tests/realEngine.test-helpers')).worldModules.stores() as unknown as typeof import('../../stores.svelte'))
vi.mock(import('../scriptings'), () => ({ runLuaEditTrigger: (_char: unknown, _mode: string, data: string) => Promise.resolve(data) }) as unknown as typeof import('../scriptings'))
vi.mock(import('../triggers'), () => ({ runTrigger: () => Promise.resolve(undefined) }) as unknown as typeof import('../triggers'))

import { initRapidCBS } from '../../parser/rapidcbs'
import { risuChatParser } from '../../parser/parser.svelte'
import { createRunSubject, originOf } from '../chatOrigin'
import { processScript, processScriptFull, resetScriptCache } from '../scripts'

const Mi = 1024 * 1024
const ALLOC = 'ERROR: Allocation limit reached'
const DEPTH = 'ERROR: Call stack limit reached'

const chat = () => world.char.chats[0]
const asChar = () => world.char as unknown as character
const messages = () => chat().message as unknown as Message[]

function scripts(list: Partial<customscript>[]): void {
    (world.char as unknown as character).customscript = list.map((s) => ({ comment: '', type: 'editoutput', in: '', out: '', ...s }) as customscript)
}

function subject(): RunSubject {
    const origin = originOf(asChar(), chat() as unknown as character['chats'][number])
    return createRunSubject(origin!)
}

interface CallOptions {
    chatID?: number
    mode?: ScriptMode
    subject?: RunSubject
    ref?: MessageRef | null
    promptView?: PromptView
}

async function out(data: string, o: CallOptions = {}): Promise<string> {
    return (await processScriptFull(asChar(), data, o.mode ?? 'editoutput', o.chatID ?? -1, {}, undefined, o.subject, o.ref, o.promptView)).data
}

/** The call on the message at `index` of the chat. */
function onMessage(index: number, mode: ScriptMode = 'editoutput'): CallOptions {
    return { mode, chatID: index, subject: subject(), ref: { message: messages()[index], index } }
}

/** Upstream's loop over the same parser: at most five passes, ending at a fixed point or a text without `{` and `<`. */
function upstreamLoop(text: string): string {
    let current = text
    for(let i = 0; i < 5; i++){
        const next = risuChatParser(current, { chatID: 1, cbsConditions: {} })
        if(next === current || (!next.includes('{') && !next.includes('<'))){
            return next
        }
        current = next
    }
    return current
}

const NESTED: [string, string][] = [
    ['{{getvar::t}}', 'Alice'],
    ['{{#pure}}{{user}}{{/pure}}', 'Alice'],
    ['keep {{#pure}}{{return::X}}{{/pure}} this', 'X'],
]

beforeAll(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    await initRapidCBS(wasmBytes() as unknown as Parameters<typeof initRapidCBS>[0])
}, 60_000)

beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe.each([['RapidCBS', false], ['legacy', true]] as const)('CBS passes with the real parser (%s)', (_engine, legacy) => {
    beforeEach(() => {
        resetScriptCache()
        resetWorld()
        const db = world.db as unknown as { rapidCbsEngine: boolean, useLegacyCBS: boolean }
        db.rapidCbsEngine = false
        db.useLegacyCBS = legacy
        scripts([])
    })

    test('regression reproducer: typed input resolves a tag reached through a second layer', async () => {
        for(const [input, expected] of NESTED){
            resetScriptCache()
            chat().scriptstate = { $t: '{{user}}' }
            expect(await processScript(asChar(), input, 'editinput', {}, undefined, subject())).toBe(expected)
        }
    })

    test('regression reproducer: a reply resolves a tag reached through a second layer', async () => {
        for(const [input, expected] of NESTED){
            resetScriptCache()
            chat().scriptstate = { $t: '{{user}}' }
            expect(await out(input, { chatID: 2, subject: subject(), ref: null })).toBe(expected)
        }
    })

    test('regression reproducer: a Continue resolves a second layer across the stored and new text', async () => {
        chat().message[1].data = 'old {{#pure}}{{user}}{{/pure}}'

        expect(await out(chat().message[1].data + ' new', onMessage(1))).toBe('old Alice new')
    })

    test('regression reproducer: @@inject stores the parsed text before the replacement and parses the rest again', async () => {
        chat().scriptstate = { $t: '{{user}}' }
        scripts([{ in: '\\[i\\]', out: '@@inject' }])

        expect(await out('{{get[i]var::t}} z', onMessage(1))).toBe('Alice z')
        expect(chat().message[1].data).toBe('{{get[i]var::t}} z')
    })

    test('regression reproducer: @@inject stores a tag resolved by the looped first parse', async () => {
        chat().scriptstate = { $t: '{{user}}' }
        scripts([{ in: 'zz', out: '@@inject' }])

        expect(await out('{{getvar::t}} zz', onMessage(1))).toBe('Alice ')
        expect(chat().message[1].data).toBe('Alice zz')
    })

    test('guard: the passes write no chat variable', async () => {
        expect(await out('{{#pure}}{{setvar::z::1}}{{addvar::y::1}}{{/pure}}')).toBe('{{setvar::z::1}}{{addvar::y::1}}')
        expect(chat().scriptstate).toEqual({})
    })

    test('regression reproducer: a later pass of a prompt call skips a hidden message', async () => {
        chat().scriptstate = { $t: '{{lastmessage}}' }
        const promptView: PromptView = { hidden: (m) => m.data === 'general kenobi', firstSent: true }

        expect(await out('q {{getvar::t}}', { ...onMessage(1, 'editprocess'), promptView })).toBe('q hello there')
    })

    test('regression reproducer: a tag that @@repeat_back appends never reads a hidden message', async () => {
        chat().scriptstate = { $t: '{{lastmessage}}' }
        chat().message = [{ role: 'char', data: 'Xshown {{getvar::t}}' }, { role: 'char', data: 'Xhidden' }, { role: 'char', data: 'now' }]
        const promptView: PromptView = { hidden: (m) => m.data === 'Xhidden' || m.data === 'now', firstSent: true }
        scripts([{ type: 'editprocess', in: 'X.*', out: '@@repeat_back end_nl' }])

        const result = await out('now', { ...onMessage(2, 'editprocess'), promptView })

        expect(result).not.toContain('hidden')
        expect(result.startsWith('now\nXshown Xshown')).toBe(true)
    })

    test('guard: twenty-five changing scripts do not use up the passes of the next one', async () => {
        scripts(Array.from({ length: 25 }, (_, i) => ({ in: `<b${i}>`, out: `<b${i + 1}>`, flag: 'g<no_end_nl>', ableFlag: true }))
            .concat([{ in: 'zz', out: '{{user}}', flag: 'g', ableFlag: true }]))

        expect(await out('zz <b0>')).toBe('Alice <b25>')
    })

    test(`${legacy ? 'regression reproducer' : 'guard'}: a further pass stays on the engine of the call`, async () => {
        chat().scriptstate = { $t: 'a{{// c}}b' }
        scripts([{ in: 'foo', out: '{{getvar::t}}' }])

        expect(await out('<i>foo</i>')).toBe(legacy ? '<i>ab</i>' : '<i>a{{// c}}b</i>')
    })

    test('regression reproducer: a self-referencing message stops at the last size within the limit', async () => {
        const data = '{{lastmessage}}'.repeat(10)
        chat().message = [{ role: 'char', data }]

        const result = await out(data, { chatID: 0 })

        expect(result.length).toBe(1_500_000)
        expect(result.replaceAll('{{lastmessage}}', '')).toBe('')
    })

    test('regression reproducer: an oversized first parse stands and no further CBS runs', async () => {
        chat().message = [{ role: 'char', data: 'x'.repeat(1e6) }]
        chat().scriptstate = { $t: '{{user}}' }
        scripts([{ in: 'zz', out: '{{user}}' }])

        const result = await out('{{lastmessage}}'.repeat(9) + '{{getvar::t}} zz', { chatID: 0 })

        expect(result.length).toBe(9e6 + 17)
        expect(result.slice(-18)).toBe('x{{user}} {{user}}')
    })

    test.skipIf(legacy)('regression reproducer: an allocation limit keeps the text, and display shows the sentence', async () => {
        chat().message = [{ role: 'char', data: 'x'.repeat(Mi) }]
        const data = '{{lastmessage}}'.repeat(120)

        expect(await out(data, { chatID: 0 }) === data).toBe(true)
        expect(await out(data, { chatID: 0, mode: 'editdisplay' })).toBe(ALLOC)
    })

    test.runIf(legacy)('regression reproducer: an overflowing parse keeps the text, on a reply and on display', async () => {
        chat().message = [{ role: 'char', data: 'x'.repeat(1e6) }]
        const data = '{{lastmessage}}'.repeat(600)

        expect(await out(data, { chatID: 0 }) === data).toBe(true)
        expect(await out(data, { chatID: 0, mode: 'editdisplay' }) === data).toBe(true)
    })

    test('regression reproducer: a call depth limit keeps the text, and display shows the sentence', async () => {
        const data = '{{#func f}}{{call::f}}{{/func}}{{call::f}}'

        expect(await out(data, { mode: 'editdisplay' })).toBe(DEPTH)
        expect(await out(data)).toBe(data)
    })

    test('regression reproducer: a display @@inject keeps a message that would grow past the limit', { timeout: 60_000 }, async () => {
        const data = 'x'.repeat(6 * Mi) + '{{getvar::t}}zz'
        chat().scriptstate = { $t: 'x'.repeat(3 * Mi) + '{{getvar::t}}' }
        chat().message[1].data = data
        scripts([{ type: 'editdisplay', in: 'zz', out: '@@inject' }])

        for(const through of ['subject', 'selected'] as const){
            resetScriptCache()
            const o: CallOptions = through === 'subject' ? onMessage(1, 'editdisplay') : { mode: 'editdisplay', chatID: 1 }

            const shown = await out(data, o)

            expect(shown.length).toBe(12 * Mi + 13)
            expect(chat().message[1].data.length).toBe(data.length)
        }
    })

    const ORDINARY: [kind: string, text: string][] = [
        ['regression reproducer', '{{getvar::h}}'],
        ['regression reproducer', '{{image::a}} {{getvar::h}}'],
        ['regression reproducer', '{{#when::1::is::1}}{{getvar::n}}{{:else}}no{{/when}}'],
        ['regression reproducer', '{{#each [1,2] as x}}{{slot::x}}{{getvar::n}}{{/each}}'],
        ['regression reproducer', '{{#pure}}{{#if 1}}{{user}}{{/if}}{{/pure}}'],
        ['regression reproducer', '<user> {{#code}}\\u007b\\u007buser\\u007d\\u007d{{/code}}'],
        ['regression reproducer', '가나다 {{getvar::n}}'],
        ['guard', 'plain'],
        ['guard', '<b>x</b> {{user}}'],
        ['guard', '{{unknown::x}} {{lastmessage}}'],
        ['guard', '{{'],
    ]

    test.each(ORDINARY)('%s: an ordinary template gives what the upstream loop gives: %s', async (_kind, template) => {
        chat().scriptstate = { $t: '{{user}}', $n: '{{getvar::t}}', $h: '<div>{{char}}{{#if 1}}{{getvar::n}}{{/if}}</div>' }

        expect(await out(template, { chatID: 1 })).toBe(upstreamLoop(template))
    })
})
