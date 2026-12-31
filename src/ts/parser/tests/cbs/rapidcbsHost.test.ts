/**
 * The default RapidCBS engine through the fork parser, on the pinned wasm.
 *
 * REAL: the wasm, `rapidcbs.ts`, the fork parser, `chatVar`, the run subject and the prompt view. MOCKED: the database
 * and the stores (one shared world), and the SDK's `rcbsChatParser` only as a pass-through spy that counts engine calls.
 * Each differential runs the same text on a reset world with the engine and with `useLegacyCBS` on, and compares what the
 * parse returned and what it left in the chats.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { rcbsChatParser } from '@panpka/rapidcbs'
import type { RisuChatParserArg } from '../../parser.svelte'
import { risuChatParser } from '../../parser.svelte'
import { initRapidCBS, renderRapidCBS, resetRapidCBSForTesting, type RapidCBSArgs } from '../../rapidcbs'
import { promptViewAt, promptViewOf, splitSentMessages } from '../../../cbs'
import { createRunSubject, originOf, type RunSubject } from '../../../process/chatOrigin'
import type { Message } from '../../../storage/database.svelte'
import { resetWorld, wasmBytes, world, type WorldChar, type WorldChat } from './rapidcbsWorld.test-helpers'

const nested = vi.hoisted(() => ({ run: null as (() => void) | null }))

vi.mock('@panpka/rapidcbs', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@panpka/rapidcbs')>()
    return { ...actual, rcbsChatParser: vi.fn(actual.rcbsChatParser) }
})
vi.mock('@panpka/rapidcbs/rcbs.wasm?url', () => ({ default: 'rcbs.wasm' }))
vi.mock(import('../../../storage/database.svelte'), async () => (await import('./rapidcbsWorld.test-helpers')).worldModules.database() as unknown as typeof import('../../../storage/database.svelte'))
vi.mock(import('../../../globalApi.svelte'), async () => (await import('./rapidcbsWorld.test-helpers')).worldModules.globalApi())
vi.mock(import('../../../stores.svelte'), async () => (await import('./rapidcbsWorld.test-helpers')).worldModules.stores() as unknown as typeof import('../../../stores.svelte'))
// A one-shot hook inside a host callback: the real host reads the user name while the wasm renders.
vi.mock(import('../../../util'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        getUserName: (...args: Parameters<typeof actual.getUserName>) => {
            const run = nested.run
            if (run) {
                nested.run = null
                run()
            }
            return actual.getUserName(...args)
        },
    }
})

const sdkCalls = () => vi.mocked(rcbsChatParser).mock.calls.length

type Db = typeof world.db & { useLegacyCBS?: boolean }
const db = world.db as Db
type TestMessage = WorldChat['message'][number] & { disabled?: boolean | 'allBefore' }

beforeAll(async () => {
    expect(await initRapidCBS(wasmBytes())).toBe(true)
}, 60_000)

afterAll(() => {
    resetRapidCBSForTesting()
})

beforeEach(() => {
    resetWorld()
    db.useLegacyCBS = false
    nested.run = null
    vi.mocked(rcbsChatParser).mockClear()
})

function subjectOf(char: WorldChar | typeof world.group, mark = vi.fn()): { subject: RunSubject, mark: ReturnType<typeof vi.fn> } {
    const origin = originOf(char as unknown as Parameters<typeof originOf>[0], char.chats[0] as unknown as Parameters<typeof originOf>[1])
    if (!origin) throw new Error('no origin')
    return { subject: { ...createRunSubject(origin), mark }, mark }
}

interface Run {
    out: string
    sdk: number
    state: Record<string, string>
    other: Record<string, string>
}

// One parse on a reset world: the engine, or the legacy parser when `legacy` is set.
function parseOn(text: string, options: () => RisuChatParserArg, legacy: boolean, setup?: () => void): Run {
    resetWorld()
    setup?.()
    db.useLegacyCBS = legacy
    const before = sdkCalls()
    const out = risuChatParser(text, options())
    const sdk = sdkCalls() - before
    db.useLegacyCBS = false
    return { out, sdk, state: { ...world.char.chats[0].scriptstate }, other: { ...world.other.chats[0].scriptstate } }
}

describe('the engine skips untaken arms (lazy #when and #if)', () => {
    const modes: [string, () => RisuChatParserArg][] = [
        ['no subject', () => ({ runVar: true })],
        ['a subject on the selected owner', () => ({ runVar: true, subject: subjectOf(world.char).subject })],
    ]
    const seed = () => { world.char.chats[0].scriptstate.$n = '5' }

    // Regression reproducer: on the pre-fix base every parse is the legacy parser, which runs the write in the untaken arm.
    test.each(modes)('setvar in a #when::0 arm leaves the key absent (%s)', (_name, options) => {
        const engine = parseOn('{{#when::0}}{{setvar::k::bad}}{{/when}}', options, false)
        const legacy = parseOn('{{#when::0}}{{setvar::k::bad}}{{/when}}', options, true)
        expect(engine.sdk).toBe(1)
        expect(engine.state.$k).toBeUndefined()
        expect(legacy.sdk).toBe(0)
        expect(legacy.state.$k).toBe('bad')
    })

    test.each(modes)('addvar in a #when::0 arm keeps the value (%s)', (_name, options) => {
        const engine = parseOn('{{#when::0}}{{addvar::n::1}}{{/when}}', options, false, seed)
        const legacy = parseOn('{{#when::0}}{{addvar::n::1}}{{/when}}', options, true, seed)
        expect(engine.state.$n).toBe('5')
        expect(legacy.state.$n).toBe('6')
    })

    test.each(modes)('the taken arm of #when::1 runs once (%s)', (_name, options) => {
        const text = '{{#when::1}}{{settempvar::x::a}}{{:else}}{{settempvar::x::b}}{{/when}}{{tempvar::x}}'
        expect(parseOn(text, options, false).out).toBe('a')
        expect(parseOn(text, options, true).out).toBe('b')
    })

    // Compatibility guard (passes before and after): the legacy parser already skips an untaken #if arm.
    test.each(modes)('setvar in a {{#if 0}} arm leaves the key absent in both parsers (%s)', (_name, options) => {
        const engine = parseOn('{{#if 0}}{{setvar::j::bad}}{{/if}}', options, false)
        const legacy = parseOn('{{#if 0}}{{setvar::j::bad}}{{/if}}', options, true)
        expect(engine.sdk).toBe(1)
        expect(engine.state.$j).toBeUndefined()
        expect(legacy.state.$j).toBeUndefined()
    })
})

describe('an unselected owner is read and written as the legacy parser does', () => {
    const TEXT = '{{char}}|{{user}}|{{getvar::d}}|{{lastmessage}}|{{setvar::a::1}}{{addvar::n::2}}'
    const setup = () => {
        world.other.defaultVariables = 'd=fromOther'
        world.other.chats[0].scriptstate.$n = '1'
        world.other.chats[0].message = [{ role: 'user', data: 'o-user' }, { role: 'char', data: 'o-last' }]
    }

    test('output, the owner\'s variables and the marks equal the legacy parse; the selection is untouched', () => {
        const legacyMark = vi.fn()
        const legacy = parseOn(TEXT, () => ({ runVar: true, chara: world.other as never, subject: subjectOf(world.other, legacyMark).subject }), true, setup)
        const engineMark = vi.fn()
        const engine = parseOn(TEXT, () => ({ runVar: true, chara: world.other as never, subject: subjectOf(world.other, engineMark).subject }), false, setup)

        expect(engine.sdk).toBe(1)
        expect(engine.out).toBe(legacy.out)
        expect(engine.other).toEqual(legacy.other)
        expect(engine.other.$a).toBe('1')
        expect(engine.other.$n).toBe('3')
        expect(engine.state).toEqual({})
        // One mark per changed key, as the legacy `setvar` and `addvar` make.
        expect(engineMark).toHaveBeenCalledTimes(legacyMark.mock.calls.length)
        expect(engineMark).toHaveBeenCalledTimes(2)
    })

    // Regression reproducer: a user name read from the selection shows the selected chat's persona, not this chat's.
    test('the user and persona text follow the persona bound to the subject\'s chat', () => {
        const bound = () => {
            world.db.personas = [...world.db.personas.filter((p) => p.id !== 'p2'), { id: 'p2', name: 'Pers2', personaPrompt: 'PP2', icon: '', note: '' }]
            world.other.chats[0].bindedPersona = 'p2'
        }
        const options = () => ({ chara: world.other as never, subject: subjectOf(world.other).subject })
        const engine = parseOn('{{user}}|{{persona}}', options, false, bound)
        const legacy = parseOn('{{user}}|{{persona}}', options, true, bound)

        expect(legacy.out).toContain('Pers2')
        expect(engine.sdk).toBe(1)
        expect(engine.out).toBe(legacy.out)
    })

    // Regression reproducer: a global read without the subject shows the selection's value, not this chat's own.
    test('a global variable set locally on the subject\'s chat is read from that chat', () => {
        const setup = () => {
            const chat = world.other.chats[0] as WorldChat & { useLocallySetGlobalVariables?: boolean, GLGlobalVariables?: Record<string, string> }
            chat.useLocallySetGlobalVariables = true
            chat.GLGlobalVariables = { gv: 'fromOther' }
            world.db.globalChatVariables = { gv: 'shared' }
        }
        const options = () => ({ chara: world.other as never, subject: subjectOf(world.other).subject })
        const engine = parseOn('{{getglobalvar::gv}}', options, false, setup)
        const legacy = parseOn('{{getglobalvar::gv}}', options, true, setup)

        expect(legacy.out).toBe('fromOther')
        expect(engine.sdk).toBe(1)
        expect(engine.out).toBe(legacy.out)
    })

    // Regression reproducer: the jailbreak toggle of a chat set separately beats the global toggle.
    test.each([
        ['the selected chat', false],
        ['the subject\'s chat', true],
    ])('jbtoggled follows the chat-scoped jailbreak of %s', (_name, viaSubject) => {
        const owner = viaSubject ? world.other : world.char
        const setup = () => {
            const chat = owner.chats[0] as WorldChat & { useLocallySetGlobalVariables?: boolean, scopedJailbreak?: boolean }
            chat.useLocallySetGlobalVariables = true
            chat.scopedJailbreak = true
            world.db.jailbreakToggle = false
        }
        const options = () => viaSubject ? { chara: owner as never, subject: subjectOf(world.other).subject } : {}
        const engine = parseOn('{{jbtoggled}}', options, false, setup)
        const legacy = parseOn('{{jbtoggled}}', options, true, setup)

        expect(legacy.out).toBe('1')
        expect(engine.sdk).toBe(1)
        expect(engine.out).toBe('1')
    })

    test('a subject that resolves to nothing writes nowhere and renders as the legacy parser does', () => {
        const options = () => {
            const { subject } = subjectOf(world.other)
            world.db.characters = world.db.characters.filter((c) => c !== world.other)
            return { runVar: true, subject } satisfies RisuChatParserArg
        }
        const text = '{{setvar::z::1}}{{user}}|{{char}}'
        const engine = parseOn(text, options, false)
        const legacy = parseOn(text, options, true)

        expect(engine.out).toBe(legacy.out)
        expect(engine.state).toEqual({})
        expect(engine.other).toEqual({})
    })
})

describe('values the engine and the legacy parser compute on their own', () => {
    // Compatibility guard: the host does not name the mobile key, so the engine reads false for it, as the legacy parser.
    test('metadata::mobile is 0 in both parsers', () => {
        const engine = parseOn('{{metadata::mobile}}', () => ({}), false)
        expect(engine.sdk).toBe(1)
        expect(engine.out).toBe('0')
        expect(parseOn('{{metadata::mobile}}', () => ({}), true).out).toBe('0')
    })

    // Diagnostic of a known engine defect (#2964): the A of April and August is read again as the AM/PM token. When an
    // engine update fixes it, this fails: move both months into the equal set and close the issue.
    test.each(['date', 'time'])('month names of %s equal the legacy parser except in April and August', (tag) => {
        vi.useFakeTimers({ toFake: ['Date'] })
        try {
            const differing: string[] = []
            for (let month = 0; month < 12; month++) {
                vi.setSystemTime(new Date(2026, month, 5, 9, 7, 3))
                for (const format of ['MMMM', 'MMM D']) {
                    const text = `{{${tag}::${format}}}`
                    const engine = parseOn(text, () => ({}), false)
                    expect(engine.sdk, text).toBe(1)
                    if (engine.out !== parseOn(text, () => ({}), true).out) differing.push(`${month + 1} ${format}: ${engine.out}`)
                }
            }
            expect(differing).toEqual(['4 MMMM: AMpril', '4 MMM D: AMpr D', '8 MMMM: AMugust', '8 MMM D: AMug D'])
        } finally {
            vi.useRealTimers()
        }
    })
})

describe('a prompt parse that would read hidden content renders with the legacy parser', () => {
    const SECRET = 'SECRET-HIDDEN'
    const chat = (...messages: TestMessage[]) => () => { world.char.chats[0].message = messages }

    function viewOptions(firstSent: boolean, at?: number): () => RisuChatParserArg {
        return () => {
            const view = promptViewOf(splitSentMessages(world.char.chats[0].message as unknown as Message[]), firstSent)
            return { chatID: at ?? -1, promptView: at === undefined ? view : promptViewAt(view, at) }
        }
    }

    function expectLegacyEqual(text: string, setup: () => void, options: () => RisuChatParserArg, secret: string | null) {
        const engine = parseOn(text, options, false, setup)
        const legacy = parseOn(text, options, true, setup)
        expect(engine.sdk, `${text} reaches the engine`).toBeGreaterThanOrEqual(1)
        expect(engine.out, text).toBe(legacy.out)
        if (secret !== null) {
            expect(engine.out, `${text} leaks`).not.toContain(secret)
        }
    }

    // Regression reproducer: a host that returns the raw chat item shows the hidden message.
    test.each(['{{lastmessage}}', '{{history}}', '{{history::role}}', '{{previouschatlog::1}}'])('a disabled last message with %s', (text) => {
        expectLegacyEqual(text, chat({ role: 'user', data: 'u0' }, { role: 'char', data: 'c1' }, { role: 'user', data: SECRET, disabled: true }), viewOptions(true), SECRET)
    })

    test('a hidden char message with previous_char_chat', () => {
        expectLegacyEqual('{{previous_char_chat}}', chat({ role: 'user', data: 'u0' }, { role: 'char', data: SECRET, disabled: true }, { role: 'user', data: 'u2' }), viewOptions(true, 2), SECRET)
    })

    test('allBefore hides everything before it with userhistory', () => {
        expectLegacyEqual('{{userhistory}}', chat({ role: 'user', data: SECRET }, { role: 'char', data: 'c1', disabled: 'allBefore' }, { role: 'user', data: 'u2' }), viewOptions(true), SECRET)
    })

    test.each(['{{history}}', '{{previous_char_chat}}'])('an unsent first message with %s', (text) => {
        const setup = () => { world.char.firstMessage = 'SECRET-GREETING' }
        expectLegacyEqual(text, setup, viewOptions(false, 0), 'SECRET-GREETING')
    })

    // Compatibility guard: nothing hidden, so the engine's own render stands and equals the legacy parser's.
    test('a view with nothing hidden renders through the engine and equals the legacy parser', () => {
        expectLegacyEqual('{{lastmessage}}|{{history::role}}', chat({ role: 'user', data: 'u0' }, { role: 'char', data: 'c1' }), viewOptions(true), null)
    })

    // Compatibility guard: the message times are read raw by the legacy parser too, so this read is never refused.
    test('messageunixtimearray with a hidden message equals the legacy parser', () => {
        const setup = chat({ role: 'user', data: 'u0', time: 111 }, { role: 'char', data: 'c1', time: 222, disabled: true })
        const engine = parseOn('{{messageunixtimearray}}', viewOptions(true), false, setup)
        const legacy = parseOn('{{messageunixtimearray}}', viewOptions(true), true, setup)
        expect(engine.out).toBe(legacy.out)
        expect(engine.out).toContain('222')
        expect(engine.sdk).toBe(1)
    })
})

describe('nested parses during an engine render', () => {
    // Guard on the real SDK's host-exception propagation: the refusal thrown in a host callback leaves the render, the
    // outer parse renders with the legacy parser, and the write applies once.
    test('a parse started inside a host callback aborts the render; the write applies once and the output equals the legacy parser', () => {
        const text = '{{user}}{{addvar::n::1}}'
        const seed = () => { world.char.chats[0].scriptstate.$n = '5' }
        const legacy = parseOn(text, () => ({ runVar: true }), true, seed)
        nested.run = () => { risuChatParser('{{addvar::n::1}}', { runVar: true }) }
        const engine = parseOn(text, () => ({ runVar: true }), false, seed)

        expect(nested.run).toBeNull()
        expect(engine.state.$n).toBe('6')
        expect(engine.out).toBe(legacy.out)
        expect(engine.sdk).toBe(1)
    })

    // Regression reproducer for the nested-parse check: an ineligible nested parse (a text with `callStack`) must not
    // apply its write while the outer render falls back and applies it again.
    test('an ineligible nested parse during a render applies nothing; the outer falls back once', () => {
        const text = '{{user}}{{addvar::n::1}}'
        const seed = () => { world.char.chats[0].scriptstate.$n = '5' }
        nested.run = () => { risuChatParser('{{addvar::n::1}}', { runVar: true, callStack: 1 }) }
        const engine = parseOn(text, () => ({ runVar: true }), false, seed)

        expect(engine.state.$n).toBe('6')
    })
})

describe('identity text through the engine', () => {
    const SAMPLES = ['', 'plain text', 'a { b } c', '<b>bold</b>', 'x}}', '{ one brace', 'less < than', 'line\nbreak', '[[1]] (2)', 'emoji \u{1F600} text', 'a\\{{b']
    const args = (): RapidCBSArgs => ({ chatID: -1, db: world.db as unknown as RapidCBSArgs['db'], chara: null, consistantChar: false, cbsConditions: {} })

    test.each(SAMPLES)('renderRapidCBS returns %j unchanged', (sample) => {
        expect(renderRapidCBS(sample, args())).toBe(sample)
    })
})

// Last: it drops the engine and starts a new one.
describe('a failed init', () => {
    // Regression reproducer: an init that rejected would leave boot waiting on a rejected promise.
    test('resolves false and every parse renders with the legacy parser; a valid init then resolves true', async () => {
        expect(resetRapidCBSForTesting()).toBe(true)
        expect(await initRapidCBS(new Uint8Array([0, 1, 2]))).toBe(false)

        const before = sdkCalls()
        expect(risuChatParser('{{user}}-{{char}}', {})).toBe('Alice-Chara')
        expect(sdkCalls()).toBe(before)

        expect(await initRapidCBS(wasmBytes())).toBe(true)
    }, 60_000)
})
