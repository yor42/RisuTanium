// T17: the display and display-script differential. Every template runs through the real router with the pinned wasm and
// again through the fork alone; the outputs must be equal. The cases cover truncated prefixes, group speakers, a persona
// bound on a chat that is not selected, card fields, legacy blocks, role tags, a subject whose chat is gone, and the
// `editdisplay` script pass (including the translator-shaped call).
// REAL: the wasm, loader, engine, host, router, `createRunSubject` and `processScriptFull`. MOCKED: the database, the
// stores, the asset URL, and the Lua and trigger runners the script pass calls (no script or trigger exists here).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { bootRealEngine, displayOptions, displayScriptOptions, pinClock, resetWorld, unpinClock, world, type RealEngine } from 'src/ts/parser/rcbs/tests/realEngine.test-helpers'
import type { RisuChatParserArg } from 'src/ts/parser/parser.svelte'

vi.mock('@panpka/rapidcbs/rcbs.wasm?url', async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.wasmUrl())
vi.mock(import('src/ts/storage/database.svelte'), async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.database() as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/globalApi.svelte'), async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.globalApi())
vi.mock(import('src/ts/stores.svelte'), async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.stores() as unknown as typeof import('src/ts/stores.svelte'))
vi.mock(import('src/ts/process/scriptings'), () => ({
    runLuaEditTrigger: (_char: unknown, _mode: unknown, data: string) => Promise.resolve(data),
}) as unknown as typeof import('src/ts/process/scriptings'))
vi.mock(import('src/ts/process/triggers'), () => ({
    runTrigger: () => Promise.resolve(undefined),
}) as unknown as typeof import('src/ts/process/triggers'))

import { createRunSubject } from 'src/ts/process/chatOrigin'
import { processScriptFull } from 'src/ts/process/scripts'

let rt: RealEngine

beforeAll(async () => {
    pinClock()
    rt = await bootRealEngine()
}, 60_000)

afterAll(() => {
    rt.loader.sync(undefined)
    unpinClock()
})

beforeEach(() => {
    resetWorld()
    rt.cache.clearCache()
    rt.breaker.resetBreaker()
})

afterEach(() => {
    expect(rt.loader.rcbsLoaderState()).toBe('ready')
})

const selectedSubject = () => createRunSubject({ chaId: 'c1', chatId: 'chat1' })
const otherSubject = () => createRunSubject({ chaId: 'c2', chatId: 'chat-c2' })
const groupSubject = () => createRunSubject({ chaId: 'g1', chatId: 'chat-g1' })
const goneSubject = () => createRunSubject({ chaId: 'nobody', chatId: 'nochat' })

type OptionSet = 'display' | 'display-script'

const optionsFor = (set: OptionSet, extra: RisuChatParserArg = {}): RisuChatParserArg =>
    set === 'display' ? displayOptions({ chara: world.char as never, ...extra }) : displayScriptOptions(extra)

function same(template: string, options: RisuChatParserArg): ReturnType<RealEngine['attemptOf']> {
    const fork = rt.fork(template, options)
    const result = rt.attemptOf(template, options)
    expect(result.out).toBe(fork)
    return result
}

const SETS: OptionSet[] = ['display', 'display-script']

describe.each(SETS)('T17 %s options', (set) => {
    // A streamed message is parsed again at every length; each prefix must equal the fork, including the ones that end
    // inside a macro or a block.
    test('every prefix of a message with macros, a block and a legacy block equals the fork', () => {
        const message = 'Hi {{user}}, {{#when::1}}a{{/when}} {{getvar::x}} {#if 1\nyes#} <char> <b>done</b>'
        for (let end = 0; end <= message.length; end++) {
            same(message.slice(0, end), optionsFor(set))
        }
    })

    test('the engine renders a plain macro text (an attempt is made and succeeds)', () => {
        const { attempt } = same('Hello {{user}} and {{char}}', optionsFor(set))
        expect(attempt?.ok).toBe(true)
    })

    test.each([
        ['legacy block true', 'A{#if 1\nhello#}B'],
        ['legacy block false', 'A{#if 0\nhello#}B'],
        ['legacy unclosed', 'a{#b}c'],
        ['role tags', '<user>|<char>|<bot>|<USER>'],
        ['role tag in macro', '{{upper::<char>}}'],
        ['html with braces', '<div style="a:{b}">{x}</div>'],
        ['identity text', 'no macro here'],
        ['empty', ''],
    ])('%s', (_name, template) => {
        const { attempt } = same(template, optionsFor(set))
        expect(attempt === undefined || attempt.ok).toBe(true)
    })

    test('card fields with literal comments and dates fall back and equal the fork', () => {
        for (const desc of ['{{// note}} visible', 'a {#// n}} b', 'now {{date::YYYY}}', 'ts {{date::YYYY::Infinity}}', '{{#when::1}}x{{/when}} plain']) {
            world.char.desc = desc
            same('[{{description}}]', optionsFor(set))
        }
    })

    test('card fields without a row hit are rendered by the engine', () => {
        world.char.desc = 'DESC {{user}} {{#when::1}}x{{/when}}'
        world.char.personality = 'PERS'
        world.char.scenario = 'SCEN'
        const { attempt } = same('{{description}}|{{personality}}|{{scenario}}', optionsFor(set))
        expect(attempt?.ok).toBe(true)
    })

    describe('group speakers', () => {
        const GROUP_TEMPLATE = '{{char}}|{{user}}|{{description}}|{{personality}}|{{scenario}}|{{exampledialogue}}'

        test.each([
            ['the last speaker is a member', [{ role: 'char', data: 'x', saying: 'c2' }]],
            ['the last speaker is unknown', [{ role: 'char', data: 'x', saying: 'zzz' }]],
            ['the group chat is empty', []],
            ['the last message names no speaker', [{ role: 'user', data: 'x' }]],
        ])('%s', (_name, messages) => {
            world.group.chats[0].message = messages
            same(GROUP_TEMPLATE, optionsFor(set, { chara: world.group as never, subject: groupSubject() }))
            same(GROUP_TEMPLATE, optionsFor(set, { chara: world.group as never }))
            same(GROUP_TEMPLATE, optionsFor(set, { chara: 'Grp', subject: groupSubject() }))
        })

        test('a member character speaking in the group owner chat', () => {
            world.group.chats[0].message = [{ role: 'char', data: 'x', saying: 'c2' }]
            const { attempt } = same('{{char}}:{{description}}', optionsFor(set, { chara: world.group as never, subject: groupSubject() }))
            expect(attempt).toBeDefined()
        })
    })

    describe('persona on a chat that is not selected', () => {
        test('the bound persona is read through the subject, not the selection', () => {
            world.other.chats[0].bindedPersona = 'p1'
            const withPersona = same('{{user}}|{{persona}}', optionsFor(set, { subject: otherSubject() }))
            expect(withPersona.attempt?.ok).toBe(true)
            same('{{user}}|{{persona}}', optionsFor(set, { subject: selectedSubject() }))
            // The persona of the other chat never reaches the selected chat's parse.
            expect(rt.fork('{{user}}', optionsFor(set, { subject: otherSubject() }))).toBe('Pers1')
            expect(rt.fork('{{user}}', optionsFor(set, { subject: selectedSubject() }))).toBe('Alice')
        })

        test('a subject that does not resolve reads as no persona', () => {
            world.char.chats[0].bindedPersona = 'p1'
            same('{{user}}|{{persona}}', optionsFor(set, { subject: goneSubject() }))
        })
    })

    describe('a subject whose chat is gone', () => {
        // Regression reproducer for M29 (the no-chat throw removed): the engine would print the message list as empty
        // where the fork prints nothing for the chat. The refusal is `no-chat` and is never cached.
        test.each(['{{lastmessageid}}', '{{lastmessage}}', 'a{{lastmessageid}}b'])('%s falls back and equals the fork', (template) => {
            const { attempt } = same(template, optionsFor(set, { subject: goneSubject() }))
            expect(attempt).toEqual({ ok: false, kind: 'no-chat', stage: 'evaluation' })
            expect(rt.cache.cacheSize()).toBe(0)
        })

        test('a text that reads no chat is still rendered by the engine', () => {
            const { attempt } = same('{{user}}', optionsFor(set, { subject: goneSubject() }))
            expect(attempt?.ok).toBe(true)
        })
    })

    test('message list macros with a chat equal the fork', () => {
        world.char.chats[0].message = [
            { role: 'user', data: 'u0' },
            { role: 'char', data: 'c1' },
            { role: 'user', data: 'u2' },
        ]
        for (const template of ['{{lastmessage}}', '{{lastmessageid}}', '{{lastcharmessage}}', '{{lastusermessage}}', '{{previouscharchat}}', '{{previoususerchat}}']) {
            same(template, optionsFor(set, { subject: selectedSubject() }))
        }
    })

    test('chat variables written by the chat are read by the engine', () => {
        world.char.chats[0].scriptstate = { $x: 'one', $arr: '["a","b"]' }
        const { attempt } = same('{{getvar::x}}|{{#each {{getvar::arr}} as i}}<{{slot::i}}>{{/each}}', optionsFor(set, { subject: selectedSubject() }))
        expect(attempt?.ok).toBe(true)
    })
})

// A display or translator `editdisplay` pass: the marker is set on the script pass's own parse, so the engine attempts.
describe('T17 the editdisplay script pass', () => {
    async function pass(mode: 'editdisplay' | 'editinput', text: string, subject = selectedSubject(), withEngine = true) {
        if (!withEngine) {
            rt.parser.setParseEngineHook(null)
        }
        try {
            return await processScriptFull(world.char as never, text, mode, -1, {}, undefined, subject, undefined, undefined, 'bypass')
        } finally {
            rt.parser.setParseEngineHook(rt.engine.engineHook)
        }
    }

    // Regression reproducer for M-S4d (the marker missing in scripts.ts): the pass makes no attempt at all.
    test('an editdisplay pass attempts the engine and equals the fork', async () => {
        const text = 'Hello {{user}} {{#when::1}}x{{/when}}'
        const forkResult = await pass('editdisplay', text, selectedSubject(), false)
        const before = rt.engine.lastAttempt()
        const engineResult = await pass('editdisplay', text)
        const attempt = rt.engine.lastAttempt()
        expect(attempt).not.toBe(before)
        expect(attempt?.ok).toBe(true)
        expect(engineResult.data).toBe(forkResult.data)
        expect(engineResult.data).toBe('Hello Alice x')
    })

    // The translator calls the pass with no origin and a subject, in the shape below.
    test('the translator-shaped call attempts and equals the fork', async () => {
        const text = '{{char}} says {{user}}'
        const forkResult = await processWithoutEngine(text)
        const before = rt.engine.lastAttempt()
        const engineResult = await processScriptFull(world.char as never, text, 'editdisplay', 2, {}, undefined, selectedSubject())
        const attempt = rt.engine.lastAttempt()
        expect(attempt).not.toBe(before)
        expect(attempt?.ok).toBe(true)
        expect(engineResult.data).toBe(forkResult)
    })

    test('a pass of another mode makes no attempt', async () => {
        const before = rt.engine.lastAttempt()
        await pass('editinput', 'Hello {{user}}')
        // No new record: the attempt objects are fresh per attempt, so the same object means none was made.
        expect(rt.engine.lastAttempt()).toBe(before)
    })

    test('a display parse of a comment falls back through the row and equals the fork', async () => {
        const text = 'a{{// c}}b'
        const forkResult = await pass('editdisplay', text, selectedSubject(), false)
        const before = rt.engine.lastAttempt()
        const engineResult = await pass('editdisplay', text)
        expect(rt.engine.lastAttempt()).not.toBe(before)
        expect(rt.engine.lastAttempt()).toEqual({ ok: false, kind: 'host-text', stage: 'template' })
        expect(engineResult.data).toBe(forkResult.data)
    })
})

async function processWithoutEngine(text: string): Promise<string> {
    rt.parser.setParseEngineHook(null)
    try {
        return (await processScriptFull(world.char as never, text, 'editdisplay', 2, {}, undefined, selectedSubject())).data
    } finally {
        rt.parser.setParseEngineHook(rt.engine.engineHook)
    }
}
