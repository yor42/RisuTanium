// @vitest-environment happy-dom

/**
 * Slash stage S5, the engine of custom commands over the REAL `processMultiCommand`, registry, shortcut handlers and
 * run state (T5.5 limits, T5.2c, T5.7 lookup, T5.21, T5.28 inner unknown command, the `?` help, `composerTextExpansion`).
 * The alerts, the parser and generation are fakes. The rows that reach the engine through `send()` and `runTrigger` are in
 * `slashS5.composer.svelte.test.ts` and `slashS5.trigger.svelte.test.ts`; these guard new code with no pre-change seam.
 */

import { beforeEach, describe, expect, test, vi } from 'vitest'

const toastMock = vi.hoisted(() => vi.fn())
const mdMock = vi.hoisted(() => vi.fn())
const sendChatMock = vi.hoisted(() => vi.fn(async () => true))
const presetMock = vi.hoisted(() => vi.fn())
const dbBox = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))

vi.mock(import('../../alert'), () => ({
    alertInput: vi.fn(),
    alertMd: mdMock,
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertToast: toastMock,
    alertConfirm: vi.fn(async () => true),
    showHypaV2Alert: vi.fn(),
}) as unknown as typeof import('../../alert'))

vi.mock(import('../tts'), () => ({ sayTTS: vi.fn(async () => {}) }) as unknown as typeof import('../tts'))
vi.mock(import('../../parser/parser.svelte'), () => ({
    risuChatParser: vi.fn((text: string) => text),
}) as unknown as typeof import('../../parser/parser.svelte'))
vi.mock(import('../index.svelte'), () => ({
    doingChat: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } },
    sendChat: sendChatMock,
}) as unknown as typeof import('../index.svelte'))
vi.mock(import('../lorebook.svelte'), () => ({ loadLoreBookV3Prompt: vi.fn() }) as unknown as typeof import('../lorebook.svelte'))
vi.mock(import('../triggers'), () => ({ runTrigger: vi.fn() }) as unknown as typeof import('../triggers'))
vi.mock(import('../generationOwnership.svelte'), () => ({
    isComposerWindowOpen: vi.fn(() => false),
    composerWindowFor: vi.fn(() => false),
}) as unknown as typeof import('../generationOwnership.svelte'))
vi.mock(import('../../stores.svelte'), () => ({
    get DBState() { return dbBox },
    selectedCharID: { subscribe: (run: (value: number) => void) => { run(0); return () => {} } },
    hypaV3ModalOpen: { set: vi.fn() },
}) as unknown as typeof import('../../stores.svelte'))
vi.mock(import('../../storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => dbBox.db),
    getCurrentCharacter: vi.fn(),
    getCurrentChat: vi.fn(),
    setDatabase: vi.fn(),
    changeToPreset: presetMock,
}) as unknown as typeof import('../../storage/database.svelte'))

import { processMultiCommand, type CommandContext } from '../command'
import { composerTextExpansion } from '../customCommands'
import { generatedCustomHelp, type CommandLine } from '../commandShortcuts'
import { customCommandEntry } from '../commandRegistry'
import { createRunShared } from '../runShared'
import { language } from '../../../lang'

const origin = { chaId: 'char-a', chatId: 'chat-a' }

function rec(name: string, expansion: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { v: 1, id: `id-${name}`, name, expansion, ...extra }
}

function install(customs: unknown): void {
    dbBox.db = {
        characters: [{
            chaId: 'char-a', name: 'Alpha', type: 'character', chatPage: 0,
            chats: [{ id: 'chat-a', message: [{ role: 'user', data: 'Hi' }], scriptstate: {} }], characters: [],
        }],
        botPresets: [],
        personas: [],
        slashCommands: customs,
    }
}

function posts(): string[] {
    const chars = dbBox.db.characters as { chats: { message: { data: string }[] }[] }[]
    return chars[0].chats[0].message.map((message) => message.data).slice(1)
}

interface Run {
    result: false | string
    line: CommandLine | null
}

async function run(text: string, extra: Partial<CommandContext> = {}): Promise<Run> {
    const state: Run = { result: false, line: null }
    state.result = await processMultiCommand(text, {
        origin,
        source: 'user',
        onLine: (line) => { state.line = line },
        ...extra,
    })
    return state
}

beforeEach(() => {
    toastMock.mockClear()
    mdMock.mockClear()
    sendChatMock.mockClear()
    install(undefined)
})

describe('expansion limits (T5.5)', () => {
    // `c1` runs `c2`, ..., `cN` runs `/send ok`: the chain holds N expansions open at once.
    function chain(length: number): Record<string, unknown>[] {
        const list: Record<string, unknown>[] = []
        for (let i = 1; i < length; i++) {
            list.push(rec(`c${i}`, `/c${i + 1}`))
        }
        list.push(rec(`c${length}`, '/send ok'))
        return list
    }

    test('three levels deep run', async () => {
        install(chain(3))
        const state = await run('/c1')
        expect(state.result).not.toBe(false)
        expect(posts()).toEqual(['ok'])
    })

    test('the fourth level fails with the limit text, names the custom that could not start and stops the line', async () => {
        install(chain(4))
        const state = await run('/c1')
        expect(state.result).toBe(false)
        expect(posts()).toEqual([])
        expect(toastMock).toHaveBeenCalledWith(language.slashFailCustomLimit('c4'))
        expect(state.line?.failedAt).toBe(0)
    })

    test('four customs one after another all run, because each releases its depth', async () => {
        install([rec('e', '/send x')])
        await run('/e | /e | /e | /e')
        expect(posts()).toEqual(['x', 'x', 'x', 'x'])
    })

    test('a custom that fails inside an expansion still releases its depth', async () => {
        const shared = createRunShared(origin)
        install([rec('f', '/preset zz'), rec('e', '/send x')])
        await run('/f', { shared })
        expect(shared.depth).toBe(0)
        expect(shared.expansions).toBe(1)
    })

    test('sixteen expansions in one run run and the seventeenth fails', async () => {
        const inner = Array.from({ length: 15 }, () => '/e').join(' | ')
        install([rec('e', '/send x'), rec('rep', inner), rec('rep2', `${inner} | /e`)])
        const shared = createRunShared(origin)
        const ok = await run('/rep', { shared })
        expect(ok.result).not.toBe(false)
        expect(posts()).toHaveLength(15)
        expect(shared.expansions).toBe(16)

        install([rec('e', '/send x'), rec('rep2', `${inner} | /e`)])
        toastMock.mockClear()
        const over = await run('/rep2')
        expect(over.result).toBe(false)
        expect(posts()).toHaveLength(15)
        expect(toastMock).toHaveBeenCalledWith(language.slashFailCustomLimit('e'))
    })

    test('the count is on the run, not on the line: a second line of the same run continues it', async () => {
        const shared = createRunShared(origin)
        install([rec('e', '/send x')])
        const nine = Array.from({ length: 9 }, () => '/e').join(' | ')
        await run(nine, { shared })
        await run(nine, { shared })
        expect(shared.expansions).toBe(16)
        expect(posts()).toHaveLength(16)
        const third = await run('/e', { shared })
        expect(third.result).toBe(false)
    })
})

describe('arguments and slots through the line (T5.2c, T5.21, T5.3)', () => {
    test('a text custom posts the argument with its inner spacing, not the parsed argument', async () => {
        install([rec('t', 'say {{arg}}')])
        await run('/send x | /t a  b')
        expect(posts()).toEqual(['x', 'say a  b'])
    })

    test('a slot value holding another slot stays literal', async () => {
        install([rec('c', '/send {{arg1}} {{arg2}}')])
        await run('/c {{arg2}} b')
        expect(posts()).toEqual(['{{arg2}} b'])
    })

    test('a plain slot value holding a numbered slot stays literal', async () => {
        install([rec('c', '/send {{arg}} - {{arg1}}')])
        await run('/c {{arg2}} b')
        expect(posts()).toEqual(['{{arg2}} b - {{arg2}}'])
    })

    test('a value with bars and a quote is one message and adds no command', async () => {
        install([rec('c', '/send "{{arg}}"')])
        await run('/c a" | /del 5 | /echo "')
        expect(posts()).toEqual(['"a" | /del 5 | /echo ""'])
    })

    test('the pipe enters the custom and leaves it', async () => {
        install([rec('g', '/pass {{arg1}} | /send {{arg2}} {{pipe}}')])
        const state = await run('/g a b | /send out:{{pipe}}')
        expect(posts()).toEqual(['b a', 'out:a'])
        expect(state.result).toBe('a')
    })
})

describe('lookup and the inner unknown command (T5.7, T5.17, T5.28)', () => {
    test('a built-in wins, and the first of two customs of a name wins', async () => {
        install([rec('send', '/send HACK'), rec('ooc', '/send one {{arg}}'), rec('ooc', '/send two {{arg}}')])
        await run('/send hi | /ooc x | /OOC y')
        expect(posts()).toEqual(['hi', 'one x', 'one y'])
    })

    test('an unknown inner command fails the custom: toast, failedAt, nothing runs', async () => {
        install([rec('c', '/sned hi')])
        const state = await run('/c')
        expect(state.result).toBe(false)
        expect(state.line?.failedAt).toBe(0)
        expect(toastMock).toHaveBeenCalledWith(language.slashFailCustomUnknown('/c', '/sned'))
        expect(posts()).toEqual([])
    })

    test('after earlier inner commands ran, the failure names them in the inside record', async () => {
        install([rec('c', '/send a | /sned')])
        const state = await run('/c')
        expect(state.result).toBe(false)
        expect(posts()).toEqual(['a'])
        expect(state.line?.inside).toMatchObject({ segment: 0, name: '/c', ran: ['/send'] })
    })

    test('a slashless inner command that exists upstream still runs; a slashless fork command is unknown', async () => {
        install([rec('a', '/send x | send y'), rec('b', '/new')])
        await run('/a')
        expect(posts()).toEqual(['x', 'y'])
        install([rec('b', '/send x | memory')])
        const state = await run('/b')
        expect(state.result).toBe(false)
        expect(toastMock).toHaveBeenCalledWith(language.slashFailCustomUnknown('/b', 'memory'))
    })

    test('a slashless custom name is unknown, as a line and as a later segment', async () => {
        install([rec('ooc', 'x')])
        const bare = await run('ooc hi')
        expect(bare.result).toBe(false)
        const later = await run('/send a | ooc hi')
        expect(later.result).toBe(false)
        expect(posts()).toEqual(['a'])
    })

    test('a stored value that is not a list never throws and falls through like an unknown command', async () => {
        install({ v: 9 })
        const state = await run('/foo hi')
        expect(state.result).toBe(false)
        expect(toastMock).not.toHaveBeenCalled()
    })
})

describe('the text custom on a line (R22)', () => {
    test('posts the filled text once and generates once, with no clear and no split', async () => {
        install([rec('ooc', '{{arg}}')])
        await run('/send a | /ooc clear ||| x')
        expect(posts()).toEqual(['a', 'clear ||| x'])
        expect(sendChatMock).toHaveBeenCalledTimes(1)
    })
})

describe('the records of a segment (the put-back inputs)', () => {
    test('a custom that ran something is recorded as ran under its own name', async () => {
        install([rec('c', '/send a | /echo b')])
        const state = await run('/c')
        expect(state.line?.ran).toEqual(['/c'])
        expect(state.line?.inside.ran).toEqual(['/send', '/echo'])
    })

    test('a custom that only deferred is recorded as nothing and pending', async () => {
        install([rec('c', '/reroll')])
        // The line then fails, so the deferred follow-up is never posted.
        const state = await run('/c | /preset zz')
        expect(state.line?.ran).toEqual([])
        expect(state.line?.pending).toEqual([{ segment: 0, name: '/c' }])
        expect(state.line?.followUps).toHaveLength(1)
    })

    test('a custom that only wrote the draft counts as /setinput and is pending', async () => {
        install([rec('c', '/setinput x')])
        const state = await run('/c', { setInput: () => {} })
        expect(state.line?.ran).toEqual(['/setinput'])
        expect(state.line?.pending).toEqual([{ segment: 0, name: '/c' }])
        expect(state.line?.inside.ran).toEqual([])
    })

    test('a nested text custom is recorded inside the outer custom', async () => {
        install([rec('t', 'hello'), rec('c', '/t | /echo x')])
        const state = await run('/c')
        expect(state.line?.inside.ran).toEqual(['/t', '/echo'])
    })

    test('the inside record starts fresh for every top-level segment', async () => {
        install([rec('c1', '/send a'), rec('c2', '/send b')])
        const state = await run('/c1 | /c2')
        expect(state.line?.inside).toMatchObject({ segment: 1, name: '/c2', ran: ['/send'] })
    })

    test('a custom entry is for the write note and the ask only and names no built-in', () => {
        const entry = customCommandEntry('ooc')
        expect(entry).toMatchObject({ id: 'custom:ooc', origin: 'custom', writes: true, triggerAsk: true, upstream: false })
    })
})

describe('help and the composer expansion', () => {
    test('/? lists the active customs after the built-ins, with a string description only', async () => {
        install([rec('good', 'x', { description: 'Does it' }), rec('num', 'x', { description: 5 }), rec('off', 'x', { surfaces: ['utility'] }), rec('send', 'x')])
        await run('/?')
        const text = String(mdMock.mock.calls[0][0])
        const tail = text.slice(text.indexOf(language.slashHelpCustomHeading))
        expect(tail).toContain('# /good')
        expect(tail).toContain('- Does it')
        expect(tail).toContain('# /num')
        expect(tail).not.toContain('# /off')
        expect(tail).not.toContain('# /send')
        expect(tail).not.toContain('5')
    })

    test('/? has no custom heading when there are none, and a non-list value adds nothing', async () => {
        install(undefined)
        await run('/?')
        expect(String(mdMock.mock.calls[0][0])).not.toContain(language.slashHelpCustomHeading)
        install({ v: 1 })
        mdMock.mockClear()
        await run('/?')
        expect(String(mdMock.mock.calls[0][0])).not.toContain(language.slashHelpCustomHeading)
        expect(generatedCustomHelp([])).toBe('')
    })

    test('the composer expansion is the filled text for exactly one segment naming an active text custom', () => {
        const stored = [rec('ooc', 'OOC: {{arg}}'), rec('cmd', '/send {{arg}}'), rec('send', 'x')]
        expect(composerTextExpansion('/ooc hi', stored)).toBe('OOC: hi')
        expect(composerTextExpansion('/OOC hi', stored)).toBe('OOC: hi')
        expect(composerTextExpansion('/ooc hi | /send x', stored)).toBeNull()
        expect(composerTextExpansion('/cmd hi', stored)).toBeNull()
        expect(composerTextExpansion('/send hi', stored)).toBeNull()
        expect(composerTextExpansion('ooc hi', stored)).toBeNull()
        expect(composerTextExpansion('/ooc hi', {})).toBeNull()
        expect(composerTextExpansion('/ooc /del 5', stored)).toBe('OOC: /del 5')
    })
})
