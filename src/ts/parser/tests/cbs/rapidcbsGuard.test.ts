/**
 * The guard around the default RapidCBS engine, on a mocked SDK.
 *
 * REAL: `rapidcbs.ts` (host, buffer, cache, breaker), the fork parser, `chatVar` and the run subject. MOCKED: the SDK
 * (`rcbsChatParser` runs a script against the captured host, `dropPanpkaRcbs` is a spy), the database and the stores.
 * Every case ends with the drop spy uncalled: no branch of the guard may drop the live engine.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { RCBSHost } from '@panpka/rapidcbs'
import { risuChatParser, type RisuChatParserArg } from '../../parser.svelte'
import { initRapidCBS, RapidCBSRefusal, resetRapidCBSForTesting, type RapidCBSArgs } from '../../rapidcbs'
import { promptViewOf, splitSentMessages } from '../../../cbs'
import { createRunSubject, originOf, type RunSubject } from '../../../process/chatOrigin'
import type { Message } from '../../../storage/database.svelte'
import { resetWorld, world, type WorldChar } from '../../rcbs/tests/realEngine.test-helpers'

type Host = RCBSHost<RapidCBSArgs>

const h = vi.hoisted(() => ({
    host: null as unknown,
    init: vi.fn(async () => { }),
    render: vi.fn((_text: string, _args: unknown): string => 'OUT'),
    drop: vi.fn(() => true),
}))

vi.mock('@panpka/rapidcbs', () => ({
    initPanpkaRcbs: async (_source: unknown, host: unknown) => {
        h.host = host
        await h.init()
    },
    dropPanpkaRcbs: h.drop,
    rcbsChatParser: (text: string, args: unknown) => h.render(text, args),
}))
vi.mock('@panpka/rapidcbs/rcbs.wasm?url', () => ({ default: 'rcbs.wasm' }))
vi.mock(import('../../../storage/database.svelte'), async () => (await import('../../rcbs/tests/realEngine.test-helpers')).worldModules.database() as unknown as typeof import('../../../storage/database.svelte'))
vi.mock(import('../../../globalApi.svelte'), async () => (await import('../../rcbs/tests/realEngine.test-helpers')).worldModules.globalApi())
vi.mock(import('../../../stores.svelte'), async () => (await import('../../rcbs/tests/realEngine.test-helpers')).worldModules.stores() as unknown as typeof import('../../../stores.svelte'))

const db = world.db as typeof world.db & { useLegacyCBS?: boolean }
const host = () => h.host as Host
const state = () => world.char.chats[0].scriptstate
const calls = () => h.render.mock.calls.length
const RENDER_ERROR = 'RCBS: render error'

// The next SDK call runs `fn` against the captured host with the args the parser built.
function script(fn: (args: RapidCBSArgs, text: string) => string): void {
    h.render.mockImplementationOnce((text, args) => fn(args as RapidCBSArgs, text))
}

function subjectOf(char: WorldChar, resolve?: RunSubject['resolve']): RunSubject {
    const origin = originOf(char as unknown as Parameters<typeof originOf>[0], char.chats[0] as unknown as Parameters<typeof originOf>[1])
    if (!origin) throw new Error('no origin')
    const real = createRunSubject(origin)
    return { ...real, resolve: resolve ?? real.resolve }
}

const RUN: RisuChatParserArg = { runVar: true }
const parse = (text: string, options: RisuChatParserArg = {}) => risuChatParser(text, { ...RUN, ...options })

beforeEach(async () => {
    resetWorld()
    db.useLegacyCBS = false
    resetRapidCBSForTesting()
    h.drop.mockClear()
    h.init.mockClear()
    h.render.mockReset()
    h.render.mockImplementation(() => 'OUT')
    expect(await initRapidCBS(new Uint8Array())).toBe(true)
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    expect(h.drop).not.toHaveBeenCalled()
    vi.restoreAllMocks()
})

describe('the write buffer', () => {
    // Regression reproducer: a host that writes straight to the chat leaves 6 behind, and the legacy render adds 1 again.
    test('a write followed by an engine error is discarded and the legacy render applies it once', () => {
        state().$n = '5'
        script((args) => { host().setChatVar('n', '6', args); throw new Error(RENDER_ERROR) })

        expect(parse('{{addvar::n::1}}')).toBe('')

        expect(state().$n).toBe('6')
    })

    test('a write followed by a refusal is discarded, and the same text reaches the engine again', () => {
        script((args) => { host().setChatVar('k', 'v', args); throw new RapidCBSRefusal('hidden') })
        expect(parse('{{user}}{{setvar::k::v}}')).toBe('Alice')
        expect(state().$k).toBe('v')
        delete state().$k
        expect(calls()).toBe(1)

        parse('{{user}}{{setvar::k::v}}')

        expect(calls()).toBe(2)
    })

    test('a successful render commits its writes in first-write order', () => {
        script((args) => {
            for (const key of ['a', 'b', 'c']) host().setChatVar(key, key.toUpperCase(), args)
            return 'DONE'
        })

        expect(parse('{{user}}')).toBe('DONE')

        expect(Object.keys(state())).toEqual(['$a', '$b', '$c'])
        expect(state().$b).toBe('B')
    })

    // Regression reproducer: without a per-key catch one failing write stops the others and discards the output.
    test('a failing key is logged and does not stop the others', () => {
        const subject = subjectOf(world.char)
        let renderEnd = -1
        let resolves = 0
        const counting = () => {
            resolves++
            if (renderEnd >= 0 && resolves === renderEnd + 2) throw new Error('commit failed')
            return subject.resolve()
        }
        script((args) => {
            for (const key of ['a', 'b', 'c']) host().setChatVar(key, '1', args)
            renderEnd = resolves
            return 'DONE'
        })

        expect(parse('{{user}}', { subject: { ...subject, resolve: counting } })).toBe('DONE')

        expect(Object.keys(state())).toEqual(['$a', '$c'])
        const logged = vi.mocked(console.error).mock.calls.filter((call) => String(call[0]).includes('variable write failed'))
        expect(logged).toHaveLength(1)
        expect(logged[0][1]).toBe('b')
    })

    test('a read sees the buffered write, and a buffered clear reads the variable\'s default', () => {
        world.char.defaultVariables = 'D=dflt'
        state().$D = 'stored'
        script((args) => {
            host().setChatVar('k', 'x', args)
            const written = host().getChatVar('k', args)
            host().setChatVar('D', undefined, args)
            return `${written}|${host().getChatVar('D', args)}`
        })

        expect(parse('{{user}}')).toBe('x|dflt')
    })

    // The index-only read: no macro text is read afterwards, so only this callback can keep a hidden message out.
    test('getLastMsg refuses a hidden last message of the role and answers a visible one', () => {
        world.char.chats[0].message = [{ role: 'user', data: 'u0' }, { role: 'char', data: 'c1', disabled: true } as typeof world.char.chats[0]['message'][number]]
        const view = promptViewOf(splitSentMessages(world.char.chats[0].message as unknown as Message[]), true)
        script((args) => `${host().getLastMsg('char', 2, args)}`)

        expect(parse('{{user}}hidden', { promptView: view })).toBe('Alicehidden')
        expect(calls()).toBe(1)

        script((args) => `${host().getLastMsg('user', 2, args)}`)
        expect(parse('{{user}}visible', { promptView: view })).toBe('0')
    })

    test('greetingIndex under an unresolved subject is undefined and does not throw', () => {
        const subject = subjectOf(world.other)
        world.db.characters = world.db.characters.filter((c) => c !== world.other)
        script((args) => String(host().getText('greetingIndex', args)))

        expect(parse('{{user}}', { subject })).toBe('undefined')
    })
})

describe('a parse that starts during an engine render', () => {
    const nestedParse = (options: RisuChatParserArg) => () => { risuChatParser('{{addvar::n::1}}', options) }
    const expectOnce = (text: string) => {
        state().$n = '5'
        const before = calls()
        expect(parse(text)).toBe('')
        expect(state().$n).toBe('6')
        expect(state().$w).toBeUndefined()
        expect(calls()).toBe(before + 1)
        state().$n = '5'
        parse(text)
        expect(calls()).toBe(before + 2)
    }
    const outer = (args: RapidCBSArgs, nested: () => void): string => {
        host().setChatVar('w', 'p', args)
        nested()
        return 'X'
    }

    // f1: the SDK rethrows the host exception unchanged.
    test('the refusal thrown in the nested parse leaves the render; the outer renders with the legacy parser once', () => {
        script((args) => outer(args, () => nestedParse(RUN)()))
        expectOnce('{{addvar::n::1}}')
    })

    // f2: an SDK that wraps the exception.
    test('a wrapped refusal is neither cached nor counted', () => {
        const wrapped = () => script((args) => outer(args, () => { try { nestedParse(RUN)() } catch { throw new Error(RENDER_ERROR) } }))
        wrapped()
        expectOnce('{{addvar::n::1}}')
        for (const text of ['{{addvar::n::2}}', '{{addvar::n::3}}', '{{addvar::n::4}}']) {
            wrapped()
            parse(text)
        }
        const before = calls()
        parse('{{user}}')
        expect(calls()).toBe(before + 1)
    })

    // f3: an SDK that swallows the exception and returns a value.
    test('a swallowed refusal still discards the render', () => {
        script((args) => outer(args, () => { try { nestedParse(RUN)() } catch { /* swallowed */ } return 'X' }))
        state().$n = '5'
        expect(parse('{{addvar::n::1}}')).toBe('')
        expect(state().$n).toBe('6')
        expect(state().$w).toBeUndefined()
    })

    // The nested parse is ineligible (it carries a call depth) and still must not apply its write.
    test('an ineligible nested parse during the render applies nothing; the outer falls back once', () => {
        script((args) => outer(args, () => { nestedParse({ runVar: true, callStack: 1 })() }))
        expectOnce('{{addvar::n::1}}')
    })
})

describe('budget errors', () => {
    const DEPTH = 'ERROR: Call stack limit reached'
    const ALLOC = 'ERROR: Allocation limit reached'

    test.each([
        ['depth', 'RCBS: depth budget of 10000 exceeded', DEPTH],
        ['alloc', 'RCBS: alloc budget of 1 bytes exceeded', ALLOC],
    ])('a %s budget error shows its string, commits nothing and is remembered for the same text, owner and flags', (_kind, message, shown) => {
        script((args) => { host().setChatVar('k', 'w', args); throw new Error(message) })

        expect(parse('{{user}}{{setvar::k::w}}')).toBe(shown)
        expect(state().$k).toBeUndefined()
        expect(calls()).toBe(1)

        expect(parse('{{user}}{{setvar::k::w}}')).toBe(shown)
        expect(calls()).toBe(1)

        // Another flag set, and another owner, are other keys.
        parse('{{user}}{{setvar::k::w}}', { runVar: false })
        expect(calls()).toBe(2)
        parse('{{user}}{{setvar::k::w}}', { subject: subjectOf(world.other) })
        expect(calls()).toBe(3)
    })

    test('budget errors never count toward the breaker', () => {
        for (const text of ['{{user}}1', '{{user}}2', '{{user}}3']) {
            script(() => { throw new Error('RCBS: depth budget of 10000 exceeded') })
            parse(text)
        }
        const before = calls()

        parse('{{user}}clean')

        expect(calls()).toBe(before + 1)
    })
})

describe('engine errors', () => {
    test('an engine error renders with the legacy parser and is remembered per owner', () => {
        script(() => { throw new Error(RENDER_ERROR) })
        expect(parse('{{user}}X')).toBe('Alice' + 'X')
        expect(calls()).toBe(1)

        expect(parse('{{user}}X')).toBe('AliceX')
        expect(calls()).toBe(1)

        parse('{{user}}X', { subject: subjectOf(world.other) })
        expect(calls()).toBe(2)
    })

    test('three errors on distinct texts stop engine calls for the session and never write the setting', () => {
        for (const text of ['{{user}}1', '{{user}}2', '{{user}}3']) {
            script(() => { throw new Error(RENDER_ERROR) })
            parse(text)
        }
        expect(calls()).toBe(3)

        parse('{{user}}W')

        expect(calls()).toBe(3)
        expect(db.useLegacyCBS).toBe(false)
    })

    test('hidden refusals neither count nor are remembered', () => {
        for (const text of ['{{user}}1', '{{user}}2', '{{user}}3']) {
            script(() => { throw new RapidCBSRefusal('hidden') })
            parse(text)
        }
        const before = calls()

        parse('{{user}}W')
        expect(calls()).toBe(before + 1)

        script(() => { throw new RapidCBSRefusal('hidden') })
        parse('{{user}}H')
        const afterRefusal = calls()
        parse('{{user}}H')
        expect(calls()).toBe(afterRefusal + 1)
    })
})

describe('which parses reach the engine', () => {
    const display: RisuChatParserArg = { chatID: -1, rmVar: true, visualize: true, cbsConditions: { firstmsg: false, chatRole: null } }
    const trigger: RisuChatParserArg = { chatID: 3, runVar: true, cbsConditions: {} }
    const lua: RisuChatParserArg = { chara: 'Chara', runVar: true, rmVar: false }
    const v3: RisuChatParserArg = { chatID: -1, runVar: true, subject: undefined }

    test.each([['display', display], ['trigger', trigger], ['lua', lua], ['v3', v3]])('a %s parse reaches the engine once', (_name, options) => {
        const text = '{{user}} and {{char}}'
        risuChatParser(text, { ...options })
        expect(calls()).toBe(1)
    })

    test.each([
        ['functions', { functions: new Map() }],
        ['var', { var: {} }],
        ['callStack', { callStack: 1 }],
    ] as [string, RisuChatParserArg][])('a parse with %s stays on the legacy parser', (_name, options) => {
        expect(risuChatParser('{{user}}', { ...options })).toBe('Alice')
        expect(calls()).toBe(0)
    })

    test('a nested registry parse stays on the legacy parser: only the outer text reaches the engine', () => {
        script(() => { throw new Error(RENDER_ERROR) })
        expect(parse('{{persona}}')).toBe('')
        expect(calls()).toBe(1)
    })

    test('identity text never reaches the engine and keeps the caller\'s depth increment', () => {
        const options: RisuChatParserArg = {}
        expect(risuChatParser('plain text', options)).toBe('plain text')
        expect(calls()).toBe(0)
        expect(options.callStack).toBe(1)
    })

    test('a non-string input throws as it always did', () => {
        expect(() => risuChatParser(undefined as never, {})).toThrow()
        expect(calls()).toBe(0)
    })

    // Regression reproducer for the string check in the hook: a non-string reaches the engine without it. The outcome
    // of each input equals the legacy parser's.
    test.each([['a number', 5], ['an object', { a: 1 }]])('%s never reaches the engine and behaves as under the legacy parser', (_name, input) => {
        const outcome = () => {
            try {
                return { value: risuChatParser(input as never, {}) }
            } catch (error) {
                return { error: String(error) }
            }
        }
        db.useLegacyCBS = true
        const legacy = outcome()
        db.useLegacyCBS = false
        const before = calls()

        expect(outcome()).toEqual(legacy)
        expect(calls()).toBe(before)
    })

    test('with the legacy switch on, nothing reaches the engine', () => {
        db.useLegacyCBS = true
        expect(risuChatParser('{{user}}', {})).toBe('Alice')
        expect(calls()).toBe(0)
    })
})
