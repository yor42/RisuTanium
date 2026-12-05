// @vitest-environment happy-dom

/**
 * The command-line grammar of the REAL `./command` (`splitCommandLine`, `commandParser`).
 *
 * T1.4 compares both against a frozen copy of the splitter and parser as they were before the
 * registry: for every one of the twenty upstream names, slashed and slashless, over a corpus of
 * pipe runs, quotes, `k=v`, `{{pipe}}` and whitespace, the results are identical. The one
 * deliberate difference is `/sendas` with a quoted `name=` value (R19), which has its own rows (T1.8).
 *
 * Test kinds: "guard:" rows give the base parser's own result and would pass before and after the
 * registry were `commandParser` exported there; the other rows fail on the base.
 */

import { describe, expect, test, vi } from 'vitest'

const dbBox = vi.hoisted(() => ({ db: { characters: [] as unknown[] } }))

vi.mock(import('../../alert'), () => ({
    alertInput: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
}) as unknown as typeof import('../../alert'))
vi.mock(import('../tts'), () => ({ sayTTS: vi.fn() }) as unknown as typeof import('../tts'))
vi.mock(import('../../parser/parser.svelte'), () => ({
    risuChatParser: vi.fn((text: string) => text),
}) as unknown as typeof import('../../parser/parser.svelte'))
vi.mock(import('../index.svelte'), () => ({
    doingChat: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } },
    sendChat: vi.fn(),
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
}) as unknown as typeof import('../../stores.svelte'))
vi.mock(import('../../storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => dbBox.db),
    getCurrentCharacter: vi.fn(),
    getCurrentChat: vi.fn(),
    setDatabase: vi.fn(),
}) as unknown as typeof import('../../storage/database.svelte'))

import { commandParser, commandSourceOf, splitCommandLine } from '../command'

//#region frozen base copy

function baseSplit(command: string): string[] {
    const splited: string[] = []
    let lastIndex = 0
    let quoteDepth = false
    for (let i = 0; i < command.length; i++) {
        const char = command[i]
        if (char === '"') {
            quoteDepth = !quoteDepth
        }
        else if (char === '|' && quoteDepth === false) {
            let run = 1
            while (command[i + run] === '|') {
                run++
            }
            if (run >= 3) {
                i += run - 1
                continue
            }
            splited.push(command.slice(lastIndex, i))
            lastIndex = i + 1
        }
    }
    splited.push(command.slice(lastIndex))
    return splited
}

function baseParser(command: string, pipe: string) {
    if (command.startsWith('/')) {
        command = command.slice(1)
    }
    const sliced = command.split(' ').filter((e) => e != '')
    const commandName = sliced[0]
    const argArray: string[] = []
    const namedArg: { [key: string]: string } = {}
    for (let i = 1; i < sliced.length; i++) {
        if (sliced[i].includes('=')) {
            const [key, value] = sliced[i].split('=')
            namedArg[key] = value
        }
        else {
            argArray.push(sliced[i])
        }
    }
    const arg = argArray.join(' ')
        .replace('{{pipe}}', pipe)
        .replace('{{slot}}', pipe)
    return { commandName, arg, namedArg }
}

//#endregion

const UPSTREAM_NAMES = [
    'input', 'echo', 'popup', 'pass', 'buttons', 'setinput', 'speak', 'send', 'sendas', 'comment',
    'cut', 'del', 'len', 'multisend', 'setvar', 'addvar', 'getvar', 'test_lorebook', 'trigger', '?',
]

const ARG_TAILS = [
    '', ' hi', ' hi there', ' k=v', ' a=b=c', ' {{pipe}} x {{pipe}}', ' {{slot}} {{slot}}', ' key=a b', '  double  space ',
    ' "q uo" ted', ' name="Bob Smith" hi', ' name=Bob hi', ' labels=["a","b"]', ' hi\tthere', ' hi\nthere', ' a|||b', ' x=',
    ' =y', ' ="z" w', ' x="y z" ok', ' mood="very happy" hello', ' <font color="dark red" >hi', ' he said x="y z" ok',
]

const SPLIT_CORPUS = [
    '', 'a', 'a|b', 'a||b', 'a|||b', 'a||||b', '"a|b"', 'a "|" b | c', '/multisend x|||y|/send z', '|', '||', '|||', 'x|', '|x',
    '"unterminated|a', 'send hi|send hi', '/send a | /send b', 'a|||b||c|d', '"a"|"b"',
]

describe('splitCommandLine (T1.4, T1.9)', () => {
    test.each(SPLIT_CORPUS)('guard: T1.4 splits %j exactly as the base splitter', (line) => {
        expect(splitCommandLine(line).map((segment) => segment.text)).toEqual(baseSplit(line))
    })

    test.each(SPLIT_CORPUS)('guard: T1.4 start of every segment of %j is its offset in the line', (line) => {
        for (const segment of splitCommandLine(line)) {
            expect(line.slice(segment.start, segment.start + segment.text.length)).toBe(segment.text)
        }
    })

    test('guard: T1.9 a pipe inside quotes does not split; an unquoted pair splits and leaves an empty segment', () => {
        expect(splitCommandLine('/sendas name="a|b" hi').map((s) => s.text)).toEqual(['/sendas name="a|b" hi'])
        expect(splitCommandLine('/a||/b').map((s) => s.text)).toEqual(['/a', '', '/b'])
        expect(splitCommandLine('/a|||/b').map((s) => s.text)).toEqual(['/a|||/b'])
    })
})

describe('commandParser (T1.4, T1.8, T1.9, T1.10)', () => {
    const lines: string[] = []
    for (const name of UPSTREAM_NAMES) {
        for (const tail of ARG_TAILS) {
            // `/sendas` with a quoted `name=` value is the one deliberate change (T1.8).
            if (name === 'sendas' && tail.includes('name="')) {
                continue
            }
            lines.push(name + tail, '/' + name + tail)
        }
    }
    lines.push('/Send hi', 'Send hi', '/foo hi', 'foo hi', '', '/', ' send hi', '/ send hi', '/send', 'send')

    test('guard: T1.4 the corpus covers all twenty names, slashed and slashless', () => {
        for (const name of UPSTREAM_NAMES) {
            expect(lines).toContain(name + ' hi')
            expect(lines).toContain('/' + name + ' hi')
        }
    })

    test('guard: T1.4 name, arg and named arguments are the base parser\'s for every corpus line', () => {
        const mismatches: string[] = []
        for (const line of lines) {
            const base = baseParser(line, 'P')
            const now = commandParser(line, 'P')
            const same = base.commandName === now.commandName && base.arg === now.arg
                && JSON.stringify(base.namedArg) === JSON.stringify(now.namedArg)
            if (!same) {
                mismatches.push(line)
            }
        }
        expect(mismatches).toEqual([])
    })

    test('guard: T1.4 the quoted-value reading is limited to /sendas: every other name keeps the quotes in its text', () => {
        const parsed = commandParser('/send name="Bob Smith" hi', '')
        expect(parsed.arg).toBe('Smith" hi')
        expect(parsed.namedArg).toEqual({ name: '"Bob' })
    })

    test('guard: T1.4 all twenty names resolve with or without the slash; case and unknown names do not', () => {
        for (const name of UPSTREAM_NAMES) {
            expect(commandParser(name + ' hi', '').entry?.id).toBe(name)
            expect(commandParser('/' + name + ' hi', '').entry?.id).toBe(name)
        }
        for (const line of ['/Send hi', 'Send hi', '/foo hi', 'foo hi', '', '/']) {
            expect(commandParser(line, '').entry).toBeNull()
        }
    })

    test('T1.8 /sendas reads name="Bob Smith" as one named value and keeps the rest as text', () => {
        const parsed = commandParser('/sendas name="Bob Smith" hi there', '')
        expect(parsed.namedArg).toEqual({ name: 'Bob Smith' })
        expect(parsed.arg).toBe('hi there')
    })

    test('guard: T1.8 /sendas keeps a quote that does not open a complete named value in its text', () => {
        expect(commandParser('/sendas He said "hi" there', '').arg).toBe('He said "hi" there')
        expect(commandParser('/sendas name="Bob hi', '').namedArg).toEqual({ name: '"Bob' })
    })

    test('guard: T1.8 a closing quote must be followed by a space or the end, else the base reading stays', () => {
        const parsed = commandParser('/sendas name="a b"c d', '')
        expect(parsed.namedArg).toEqual({ name: '"a' })
        expect(parsed.arg).toBe('b"c d')
    })

    test('T1.8 a closing quote at the end of the line closes the quoted name', () => {
        expect(commandParser('/sendas name="a b"', '').namedArg).toEqual({ name: 'a b' })
    })

    test('T1.8 /sendas reads the quoted reading for name only: any other key parses as the base does', () => {
        expect(commandParser('/sendas he said x="y z" ok', '').namedArg).toEqual({ x: '"y' })
        expect(commandParser('/sendas he said x="y z" ok', '').arg).toBe('he said z" ok')
        expect(commandParser('sendas mood="very happy" hello', '').arg).toBe('happy" hello')
        expect(commandParser('/sendas <font color="dark red" >hi', '').arg).toBe('<font red" >hi')
        expect(commandParser('/sendas x="y z" name="a b" hi', '').namedArg).toEqual({ x: '"y', name: 'a b' })
    })

    test('guard: T1.9 an unquoted name is the base reading', () => {
        expect(commandParser('/sendas name=Bob hi', '').namedArg).toEqual({ name: 'Bob' })
    })

    test('T1.9 a quoted value may hold =', () => {
        expect(commandParser('/sendas name="a=b" hi', '').namedArg).toEqual({ name: 'a=b' })
    })

    test('T1.10 slashed is whether the segment starts with the slash; rawArg is the text after the name, untouched', () => {
        expect(commandParser('/send  a   b', '').slashed).toBe(true)
        expect(commandParser('send a', '').slashed).toBe(false)
        expect(commandParser('/send  a   b', '').rawArg).toBe('  a   b')
        expect(commandParser('/sendas name="x y" hi', '').rawArg).toBe(' name="x y" hi')
        expect(commandParser('/send', '').rawArg).toBe('')
    })
})

describe('commandSourceOf (T1.7)', () => {
    test('a context that does not say where the line came from is a trigger\'s', () => {
        expect(commandSourceOf({})).toBe('trigger')
        expect(commandSourceOf({ source: 'trigger' })).toBe('trigger')
        expect(commandSourceOf({ source: 'user' })).toBe('user')
    })
})
