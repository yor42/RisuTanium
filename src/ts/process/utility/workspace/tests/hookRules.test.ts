import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
    EVENT_RULES, HOOK_LIST_READ_MAX, HOOK_RULES_READ_MAX, HOOK_TEXT_SCAN_MAX, HOOK_VERBS, HOOKS_ABSENT, HOOKS_LOCKED_CONFIG, blockLock,
    cleanHookText, clipCodePoints, matchRule, prepareHookText, readHooks,
    type CompiledRule, type HookFacts, type HooksRead,
} from '../hookRules'

// H1 hook rules: the reader's decision table, clean-at-use, the matcher and the detectors (MC-8520, MC-8526, MC-8528).

type Obj = Record<string, unknown>

function rule(over: Obj = {}): Obj {
    return { id: 'abcd1234', label: 'No writes', on: 'before-tool-call', do: 'deny', when: { tools: ['write_file'] }, at: 1, ...over }
}

function context(over: Obj = {}): Obj {
    return { id: 'ctx00001', label: 'Note', on: 'run-start', do: 'context', text: 'Be careful.', at: 1, ...over }
}

function cfg(rules: unknown, hooksOver: Obj = {}): Obj {
    return { v: 1, hooks: { v: 1, rules, ...hooksOver } }
}

function ids(count: number): string[] {
    return Array.from({ length: count }, (_, i) => `r${String(i).padStart(7, '0')}`)
}

function kinds(issues: HooksRead['blocking']): string[] {
    return issues.map(issue => `${issue.index}:${issue.kind}`)
}

function compile(over: Obj): CompiledRule {
    const read = readHooks(cfg([rule(over)]))
    expect(read.state).toBe('ok')
    return read.rules[0]
}

describe('K2 the reader table', () => {
    const newerBlocks: [string, unknown][] = [
        ['R4 a newer config version with hooks', { v: 2, hooks: { v: 1, rules: [] } }],
        ['R8 a newer hooks version with an array of rules', { v: 1, hooks: { v: 2, rules: [rule()] } }],
        ['R8 a newer hooks version with an object of rules (reshaped block)', { v: 1, hooks: { v: 2, rules: {} } }],
        ['R8 a newer hooks version with a string for rules', { v: 1, hooks: { v: 2, rules: 'x' } }],
    ]
    test.each(newerBlocks)('%s locks as newer with no rule data', (_name, config) => {
        const read = readHooks(config)
        expect(read.state).toBe('locked')
        expect(read.lock).toBe('newer')
        expect(read.rules).toEqual([])
        expect(read.skipped).toEqual([])
        expect(read.blocking).toEqual([])
        expect(blockLock(read)).toBe('newer')
    })

    const configLocks: [string, unknown][] = [
        ['R2 a string config', 'x'],
        ['R2 a null config', null],
        ['R2 an array config', []],
        ['R5 a string config version with hooks', { v: 'x', hooks: { v: 1, rules: [] } }],
        ['R5 a fractional config version with hooks', { v: 1.5, hooks: { v: 1, rules: [] } }],
        ['R5 a zero config version with hooks', { v: 0, hooks: { v: 1, rules: [] } }],
        ['a getter that throws on rules', { v: 1, hooks: { v: 1, get rules(): unknown { throw new Error('x') } } }],
    ]
    test.each(configLocks)('%s locks as config', (_name, config) => {
        const read = readHooks(config)
        expect(read.state).toBe('locked')
        expect(read.lock).toBe('config')
        expect(read.rules).toEqual([])
        expect(blockLock(read)).toBe('config')
    })

    const corruptBlocks: [string, unknown][] = [
        ['R7 an array hooks', { v: 1, hooks: [1] }],
        ['R7 a string hooks', { v: 1, hooks: 'x' }],
        ['R7 a null hooks', { v: 1, hooks: null }],
        ['R9 a hooks without v', { v: 1, hooks: { rules: [] } }],
        ['R9 a string hooks version', { v: 1, hooks: { v: '1', rules: [] } }],
        ['R9 a fractional hooks version', { v: 1, hooks: { v: 1.5, rules: [] } }],
        ['R9 a negative hooks version', { v: 1, hooks: { v: -1, rules: [] } }],
        ['R9b an object for rules under v 1', { v: 1, hooks: { v: 1, rules: {} } }],
        ['R9b a string for rules under v 1', { v: 1, hooks: { v: 1, rules: 'x' } }],
    ]
    test.each(corruptBlocks)('%s locks as corrupt with no rule data', (_name, config) => {
        const read = readHooks(config)
        expect(read.state).toBe('locked')
        expect(read.lock).toBe('corrupt')
        expect(read.rules).toEqual([])
        expect(read.skipped).toEqual([])
        expect(read.blocking).toEqual([])
        expect(blockLock(read)).toBe('corrupt')
    })

    test('R1 and R3: no config, or a config without hooks under any version, reads as absent', () => {
        expect(readHooks(undefined)).toBe(HOOKS_ABSENT)
        expect(readHooks({ v: 1 })).toBe(HOOKS_ABSENT)
        expect(readHooks({ v: 2 })).toBe(HOOKS_ABSENT)
        expect(readHooks({ v: 'x', denyTools: [] })).toBe(HOOKS_ABSENT)
        expect(HOOKS_ABSENT.state).toBe('absent')
        expect(HOOKS_ABSENT.lock).toBeUndefined()
        expect(blockLock(HOOKS_ABSENT)).toBeNull()
        expect(HOOKS_LOCKED_CONFIG.lock).toBe('config')
    })

    test('R6: a v1 config whose other fields are unreadable still has its hooks read', () => {
        const read = readHooks({ v: 1, enabledSkills: 'x', denyTools: 5, hooks: { v: 1, rules: [rule()] } })
        expect(read.state).toBe('ok')
        expect(read.rules).toHaveLength(1)
    })

    test('a block without rules is ok and empty', () => {
        const read = readHooks({ v: 1, hooks: { v: 1 } })
        expect(read.state).toBe('ok')
        expect(read.rules).toEqual([])
    })

    test('R10: 257 rules lock as newer and nothing is compiled; 256 are read', () => {
        const over = ids(HOOK_RULES_READ_MAX + 1).map(id => rule({ id }))
        const read = readHooks(cfg(over))
        expect(read.state).toBe('locked')
        expect(read.lock).toBe('newer')
        expect(read.rules).toEqual([])
        expect(blockLock(read)).toBe('newer')
        const edge = readHooks(cfg(over.slice(0, HOOK_RULES_READ_MAX)))
        expect(edge.state).toBe('ok')
        expect(edge.rules).toHaveLength(HOOK_RULES_READ_MAX)
    })

    test('40 rules with a 3000-point text read ok; the text is clipped at use', () => {
        const forty = ids(40).map(id => context({ id, text: 'x'.repeat(3000) }))
        const read = readHooks(cfg(forty))
        expect(read.state).toBe('ok')
        expect(read.rules).toHaveLength(40)
        expect(Array.from(read.rules[0].text ?? '')).toHaveLength(1000)
    })

    describe('the F2 split', () => {
        test('an unknown on with do context is skipped and never locks', () => {
            const entry = context({ on: 'before-compaction' })
            const read = readHooks(cfg([entry]))
            expect(read.state).toBe('ok')
            expect(kinds(read.skipped)).toEqual(['0:newer'])
            expect(read.skipped[0].entry).toBe(entry)
            expect(read.blocking).toEqual([])
            expect(read.rules).toEqual([])
        })

        test('an unknown on with do deny blocks as newer and locks the block', () => {
            const entry = rule({ on: 'before-compaction' })
            const read = readHooks(cfg([entry]))
            expect(read.state).toBe('locked')
            expect(read.lock).toBe('newer')
            expect(kinds(read.blocking)).toEqual(['0:newer'])
            expect(read.blocking[0].entry).toBe(entry)
            expect(read.skipped).toEqual([])
            expect(blockLock(read)).toBeNull()
        })

        test('allow and approve verbs are newer and block; a verb that is not a string is corrupt and blocks', () => {
            for (const verb of ['allow', 'approve']) {
                const read = readHooks(cfg([rule({ do: verb })]))
                expect(read.state, verb).toBe('locked')
                expect(read.lock, verb).toBe('newer')
                expect(kinds(read.blocking), verb).toEqual(['0:newer'])
            }
            const seven = readHooks(cfg([rule({ do: 7 })]))
            expect(seven.state).toBe('locked')
            expect(kinds(seven.blocking)).toEqual(['0:corrupt'])
        })

        test('a verb the event does not take reads as newer (deny after a tool call)', () => {
            const read = readHooks(cfg([rule({ on: 'after-tool-call', when: undefined })]))
            expect(read.lock).toBe('newer')
            expect(kinds(read.blocking)).toEqual(['0:newer'])
        })

        test('a context rule that cannot be read stays skipped even when switched off', () => {
            const read = readHooks(cfg([context({ on: 'before-compaction', off: true })]))
            expect(read.state).toBe('ok')
            expect(read.skipped).toHaveLength(1)
        })

        test('a non-object element is corrupt and blocks', () => {
            const read = readHooks(cfg([5]))
            expect(read.lock).toBe('corrupt')
            expect(kinds(read.blocking)).toEqual(['0:corrupt'])
            expect(read.blocking[0].entry).toBe(5)
        })

        test('a mix of corrupt and newer blocking rules locks as newer', () => {
            const read = readHooks(cfg([rule({ id: 'BAD' }), rule({ id: 'zzzz9999', on: 'before-compaction' })]))
            expect(read.lock).toBe('newer')
            expect(kinds(read.blocking)).toEqual(['0:corrupt', '1:newer'])
        })

        test('a locked read from rules keeps the compiled rules', () => {
            const read = readHooks(cfg([rule(), rule({ id: 'BAD' })]))
            expect(read.state).toBe('locked')
            expect(read.rules).toHaveLength(1)
            expect(blockLock(read)).toBeNull()
        })
    })

    describe('per-rule corrupt', () => {
        test('a bad id is corrupt', () => {
            for (const id of ['BAD', 'abc', 'abcd12345', 'abcd-123', 5]) {
                const read = readHooks(cfg([rule({ id })]))
                expect(kinds(read.blocking), String(id)).toEqual(['0:corrupt'])
                expect(read.lock).toBe('corrupt')
            }
        })

        test('a duplicate id makes only the later rule corrupt', () => {
            const read = readHooks(cfg([rule(), rule({ label: 'Again' })]))
            expect(read.rules).toHaveLength(1)
            expect(read.rules[0].label).toBe('No writes')
            expect(kinds(read.blocking)).toEqual(['1:corrupt'])
        })

        test('a newer rule followed by a valid rule with the same id makes the valid rule corrupt', () => {
            const read = readHooks(cfg([rule({ on: 'before-compaction' }), rule()]))
            expect(kinds(read.blocking)).toEqual(['0:newer', '1:corrupt'])
            expect(read.rules).toEqual([])
        })

        test('a missing label blocks a deny rule and skips a context rule', () => {
            const deny = readHooks(cfg([rule({ label: undefined })]))
            expect(kinds(deny.blocking)).toEqual(['0:corrupt'])
            const note = readHooks(cfg([context({ label: undefined })]))
            expect(note.state).toBe('ok')
            expect(kinds(note.skipped)).toEqual(['0:corrupt'])
        })

        test('a label of bidi characters only is corrupt', () => {
            const read = readHooks(cfg([rule({ label: '\u202E\u200F\u061C' })]))
            expect(kinds(read.blocking)).toEqual(['0:corrupt'])
        })

        test('a context rule with no text, or text that cleans to nothing, is skipped as corrupt', () => {
            for (const text of [undefined, '', '  \n\u202E ']) {
                const read = readHooks(cfg([context({ text })]))
                expect(read.state).toBe('ok')
                expect(kinds(read.skipped), JSON.stringify(text)).toEqual(['0:corrupt'])
            }
        })

        test('known keys with a wrong type are corrupt', () => {
            const wrong: Obj[] = [{ on: 7 }, { when: 'x' }, { when: { tools: 'x' } }, { when: { tools: [5] } }, { text: 5 }, { off: 'yes' }, { label: 5 }]
            for (const over of wrong) {
                const read = readHooks(cfg([rule(over)]))
                expect(kinds(read.blocking), JSON.stringify(over)).toEqual(['0:corrupt'])
                expect(read.lock).toBe('corrupt')
            }
        })
    })

    describe('read normally', () => {
        test('a deny rule with no text, or empty text, compiles with no note', () => {
            expect(compile({}).text).toBeNull()
            expect(compile({ text: '' }).text).toBeNull()
            expect(compile({ text: 'why' }).text).toBe('why')
        })

        test('a missing or malformed at or from is ignored', () => {
            for (const over of [{ at: undefined }, { at: 'x' }, { from: 'x' }, { from: { preset: 5 } }, { from: null }]) {
                const read = readHooks(cfg([rule(over)]))
                expect(read.state, JSON.stringify(over)).toBe('ok')
                expect(read.rules).toHaveLength(1)
            }
        })

        test('an unknown rule key and an unknown block key are ignored and the stored record keeps them', () => {
            const entry = rule({ futureKey: { n: 1 } })
            const config = cfg([entry], { futureBlock: [1] })
            const read = readHooks(config)
            expect(read.state).toBe('ok')
            expect(read.rules).toHaveLength(1)
            expect((config.hooks as Obj).futureBlock).toEqual([1])
            expect(entry.futureKey).toEqual({ n: 1 })
        })

        test('off compiles to a flag and stays a rule', () => {
            expect(compile({ off: true }).off).toBe(true)
            expect(compile({ off: false }).off).toBe(false)
            expect(compile({}).off).toBe(false)
        })

        test('the compiled index is the stored position', () => {
            const read = readHooks(cfg([context({ id: 'aaaaaaaa', on: 'before-compaction' }), rule({ id: 'bbbbbbbb' })]))
            expect(read.rules.map(compiled => compiled.index)).toEqual([1])
        })
    })

    describe('list and literal bounds', () => {
        test('17 tools and 64 tools read ok; 65 block as newer', () => {
            const tools = (count: number): string[] => Array.from({ length: count }, (_, i) => `tool${i}`)
            expect(readHooks(cfg([rule({ when: { tools: tools(17) } })])).state).toBe('ok')
            expect(readHooks(cfg([rule({ when: { tools: tools(HOOK_LIST_READ_MAX) } })])).state).toBe('ok')
            const over = readHooks(cfg([rule({ when: { tools: tools(HOOK_LIST_READ_MAX + 1) } })]))
            expect(over.lock).toBe('newer')
            expect(kinds(over.blocking)).toEqual(['0:newer'])
        })

        test('a textContains literal over 1000 code points blocks as newer; 1000 reads ok', () => {
            const base = { on: 'before-send', do: 'deny' }
            expect(readHooks(cfg([rule({ ...base, when: { textContains: ['a'.repeat(1000)] } })])).state).toBe('ok')
            const over = readHooks(cfg([rule({ ...base, when: { textContains: ['a'.repeat(1001)] } })]))
            expect(kinds(over.blocking)).toEqual(['0:newer'])
        })

        test('an id outside a vocabulary is newer: detector, class, mode, outcome', () => {
            const cases: Obj[] = [
                { on: 'before-send', do: 'deny', when: { detectors: ['credit-card'] } },
                { on: 'before-send', do: 'deny', when: { modes: ['cloud'] } },
                { on: 'before-tool-call', do: 'deny', when: { classes: ['teleport'] } },
                { on: 'after-tool-call', do: 'context', text: 't', when: { outcomes: ['exploded'] } },
            ]
            for (const over of cases) {
                const read = readHooks(cfg([rule(over)]))
                expect(kinds([...read.blocking, ...read.skipped]), JSON.stringify(over)).toEqual(['0:newer'])
            }
        })

        test('a when key on an event that does not take it reads as newer (tools on before-send)', () => {
            const read = readHooks(cfg([rule({ on: 'before-send', when: { tools: ['write_file'] } })]))
            expect(read.lock).toBe('newer')
            expect(kinds(read.blocking)).toEqual(['0:newer'])
        })
    })

    describe('E3-1 newer is judged before corrupt', () => {
        test('an unknown when key on a deny rule blocks as newer, not corrupt', () => {
            const entry = rule({ when: { minBytes: 4096 } })
            const read = readHooks(cfg([entry]))
            expect(read.lock).toBe('newer')
            expect(kinds(read.blocking)).toEqual(['0:newer'])
            expect(read.blocking[0].entry).toBe(entry)
        })

        test('an unknown when key on a context rule is skipped as newer and sends continue', () => {
            const read = readHooks(cfg([context({ when: { sizes: [1, 2] } })]))
            expect(read.state).toBe('ok')
            expect(kinds(read.skipped)).toEqual(['0:newer'])
            expect(read.blocking).toEqual([])
        })

        test('an unknown key beside a known key with a wrong type is newer', () => {
            const read = readHooks(cfg([rule({ when: { minBytes: 4096, tools: 'x' } })]))
            expect(read.lock).toBe('newer')
            expect(kinds(read.blocking)).toEqual(['0:newer'])
        })

        test('a newer element beside a corrupt known key is newer (bad id, unknown on)', () => {
            const read = readHooks(cfg([rule({ id: 'BAD', on: 'before-compaction' })]))
            expect(kinds(read.blocking)).toEqual(['0:newer'])
        })
    })

    test('entries are the stored elements themselves and are never frozen or copied', () => {
        const bad = rule({ id: 'BAD' })
        const read = readHooks(cfg([bad]))
        expect(read.blocking[0].entry).toBe(bad)
        expect(Object.isFrozen(bad)).toBe(false)
        expect(Object.isFrozen(bad.when)).toBe(false)
    })
})

describe('K2-clean cleaning and clipping at use', () => {
    test('each bidi control is removed', () => {
        const bidi = ['\u061C', '\u200E', '\u200F', '\u202A', '\u202B', '\u202C', '\u202D', '\u202E', '\u2066', '\u2067', '\u2068', '\u2069']
        for (const mark of bidi) {
            expect(cleanHookText(`a${mark}b`), mark.charCodeAt(0).toString(16)).toBe('ab')
        }
    })

    test('a run of control characters, line separators or paragraph separators becomes one space; the ends are trimmed', () => {
        expect(cleanHookText('a\n\tb')).toBe('a b')
        expect(cleanHookText('a\u2028b')).toBe('a b')
        expect(cleanHookText('a\u2029\u2028b')).toBe('a b')
        expect(cleanHookText('a\u0001\u007F\u0085b')).toBe('a b')
        expect(cleanHookText('  \n x \r\n ')).toBe('x')
        expect(cleanHookText('\u202E\u200F')).toBe('')
    })

    test('clipping counts code points, so an astral character counts as one', () => {
        expect(Array.from(clipCodePoints('\u{1F600}'.repeat(100), 80))).toHaveLength(80)
        expect(clipCodePoints('\u{1F600}'.repeat(3), 80)).toBe('\u{1F600}'.repeat(3))
        expect(clipCodePoints('abc', 2)).toBe('ab')
    })

    test('a compiled rule has a cleaned, clipped label and text', () => {
        const compiled = compile({ label: '\u202Ea\nb', text: `x\u2028${'y'.repeat(1200)}` })
        expect(compiled.label).toBe('a b')
        expect(compiled.text?.startsWith('x y')).toBe(true)
        expect(Array.from(compiled.text ?? '')).toHaveLength(1000)
        expect(Array.from(compile({ label: '\u{1F600}'.repeat(100) }).label)).toHaveLength(80)
    })

    test('a compiled rule holds no reference into the stored record', () => {
        const tools = ['write_file']
        const stored = rule({ when: { tools } })
        const read = readHooks(cfg([stored]))
        tools.push('read_file')
        tools[0] = 'changed'
        expect(read.rules[0].when.tools).toEqual(['write_file'])
        expect(read.rules[0].when.tools).not.toBe(tools)
    })
})

function textFacts(text: string, over: Partial<HookFacts> = {}): HookFacts {
    return { event: 'before-send', text: prepareHookText(text), ...over }
}

function sendRule(when: Obj, over: Obj = {}): CompiledRule {
    return compile({ on: 'before-send', do: 'deny', when, ...over })
}

describe('K4 the matcher', () => {
    test('tools match exactly, and a list matches any entry', () => {
        const compiled = compile({ when: { tools: ['write_file', 'edit_file'] } })
        expect(matchRule(compiled, { event: 'before-tool-call', tool: 'edit_file' })).toBe(true)
        expect(matchRule(compiled, { event: 'before-tool-call', tool: 'read_file' })).toBe(false)
        expect(matchRule(compiled, { event: 'before-tool-call', tool: 'Write_File' })).toBe(false)
    })

    test('classes match on the capability or on the base class', () => {
        const compiled = compile({ when: { classes: ['workspace-write'] } })
        expect(matchRule(compiled, { event: 'before-tool-call', cap: 'workspace-write' })).toBe(true)
        expect(matchRule(compiled, { event: 'before-tool-call', cap: 'read', base: 'workspace-write' })).toBe(true)
        expect(matchRule(compiled, { event: 'before-tool-call', cap: 'read', base: 'read' })).toBe(false)
        expect(matchRule(compiled, { event: 'before-tool-call', base: 'workspace-write' })).toBe(true)
        expect(matchRule(compiled, { event: 'before-tool-call', base: 'read' })).toBe(false)
    })

    test('outcomes and modes match their lists', () => {
        const after = compile({ on: 'after-tool-call', do: 'context', text: 't', when: { outcomes: ['error'] } })
        expect(matchRule(after, { event: 'after-tool-call', outcome: 'error' })).toBe(true)
        expect(matchRule(after, { event: 'after-tool-call', outcome: 'ran' })).toBe(false)
        const start = compile({ on: 'run-start', do: 'context', text: 't', when: { modes: ['utility'] } })
        expect(matchRule(start, { event: 'run-start', mode: 'utility' })).toBe(true)
        expect(matchRule(start, { event: 'run-start', mode: 'hybrid' })).toBe(false)
    })

    test('keys are ANDed and list entries are ORed', () => {
        const compiled = compile({ when: { tools: ['write_file', 'edit_file'], classes: ['workspace-write'] } })
        expect(matchRule(compiled, { event: 'before-tool-call', tool: 'edit_file', cap: 'workspace-write' })).toBe(true)
        expect(matchRule(compiled, { event: 'before-tool-call', tool: 'edit_file', cap: 'read' })).toBe(false)
        expect(matchRule(compiled, { event: 'before-tool-call', tool: 'other', cap: 'workspace-write' })).toBe(false)
    })

    test('an absent or empty when matches every occurrence of the event; an empty list never holds', () => {
        expect(matchRule(compile({ when: undefined }), { event: 'before-tool-call' })).toBe(true)
        expect(matchRule(compile({ when: {} }), { event: 'before-tool-call' })).toBe(true)
        const emptyList = readHooks(cfg([rule({ when: { tools: [] } })]))
        expect(emptyList.state).toBe('ok')
        expect(matchRule(emptyList.rules[0], { event: 'before-tool-call', tool: 'write_file' })).toBe(false)
    })

    test('an off rule and another event never match', () => {
        expect(matchRule(compile({ off: true, when: undefined }), { event: 'before-tool-call' })).toBe(false)
        expect(matchRule(compile({ when: undefined }), { event: 'run-start' })).toBe(false)
    })

    test('textContains is a literal: .*, ( and a backslash match only themselves', () => {
        expect(matchRule(sendRule({ textContains: ['.*'] }), textFacts('hello'))).toBe(false)
        expect(matchRule(sendRule({ textContains: ['.*'] }), textFacts('a.*b'))).toBe(true)
        expect(matchRule(sendRule({ textContains: ['('] }), textFacts('f(x)'))).toBe(true)
        expect(matchRule(sendRule({ textContains: ['('] }), textFacts('none'))).toBe(false)
        expect(matchRule(sendRule({ textContains: ['\\'] }), textFacts('C:\\dir'))).toBe(true)
        expect(matchRule(sendRule({ textContains: ['\\'] }), textFacts('C:/dir'))).toBe(false)
    })

    test('textContains folds Unicode form, case and the final sigma on both sides', () => {
        const composed = '\u00E9'
        const decomposed = 'e\u0301'
        expect(matchRule(sendRule({ textContains: [decomposed] }), textFacts(`x ${composed} y`))).toBe(true)
        expect(matchRule(sendRule({ textContains: [composed] }), textFacts(`x ${decomposed} y`))).toBe(true)
        expect(matchRule(sendRule({ textContains: ['secret'] }), textFacts('The SeCrEt plan'))).toBe(true)
        expect(matchRule(sendRule({ textContains: ['\u03BF\u03B4\u03BF\u03C2'] }), textFacts('\u039F\u0394\u039F\u03A3'))).toBe(true)
        expect(matchRule(sendRule({ textContains: ['\u039F\u0394\u039F\u03A3'] }), textFacts('\u03BF\u03B4\u03BF\u03C3'))).toBe(true)
        expect(matchRule(sendRule({ textContains: ['abc'] }), textFacts('ab'))).toBe(false)
    })

    test('the event text is folded once: ten matches add no normalize call', () => {
        const prepared = textFacts('some text with secret inside')
        const rules = ids(10).map((id, i) => sendRule({ textContains: [`secret${i}`] }, { id }))
        const spy = vi.spyOn(String.prototype, 'normalize')
        try {
            for (const compiled of rules) {
                matchRule(compiled, prepared)
            }
            expect(spy).toHaveBeenCalledTimes(0)
        } finally {
            spy.mockRestore()
        }
    })

    test('a fact a present key needs but the caller left out throws a TypeError', () => {
        expect(() => matchRule(sendRule({ textContains: ['a'] }), { event: 'before-send' })).toThrow(TypeError)
        expect(() => matchRule(sendRule({ detectors: ['api-key'] }), { event: 'before-send' })).toThrow(TypeError)
        expect(() => matchRule(compile({ on: 'run-start', do: 'context', text: 't', when: { modes: ['utility'] } }), { event: 'run-start' })).toThrow(TypeError)
        expect(() => matchRule(compile({ when: { tools: ['x'] } }), { event: 'before-tool-call' })).toThrow(TypeError)
        expect(() => matchRule(compile({ when: { classes: ['workspace-write'] } }), { event: 'before-tool-call' })).toThrow(TypeError)
        expect(() => matchRule(compile({ on: 'run-end', do: 'context', text: 't', when: { outcomes: ['done'] } }), { event: 'run-end' })).toThrow(TypeError)
    })
})

describe('K5 text over the scan bound', () => {
    test('a text over the bound is neither folded nor kept', () => {
        const spy = vi.spyOn(String.prototype, 'normalize')
        try {
            const prepared = prepareHookText('a'.repeat(HOOK_TEXT_SCAN_MAX + 1))
            expect(prepared).toEqual({ raw: '', folded: '', oversize: true })
            expect(spy).toHaveBeenCalledTimes(0)
        } finally {
            spy.mockRestore()
        }
        expect(prepareHookText('a'.repeat(HOOK_TEXT_SCAN_MAX)).oversize).toBe(false)
    })

    test('over the bound a deny rule on text or on a detector matches and a context rule does not', () => {
        const facts = textFacts('a'.repeat(HOOK_TEXT_SCAN_MAX + 1))
        expect(matchRule(sendRule({ textContains: ['never-present'] }), facts)).toBe(true)
        expect(matchRule(sendRule({ detectors: ['api-key'] }), facts)).toBe(true)
        const note: Obj = { do: 'context', text: 't' }
        expect(matchRule(sendRule({ textContains: ['never-present'] }, note), facts)).toBe(false)
        expect(matchRule(sendRule({ detectors: ['api-key'] }, note), facts)).toBe(false)
    })

    test('DG: a text at the bound against 32 rules of 16 literals gives the plain result', () => {
        const filler = 'lorem ipsum '.repeat(Math.ceil(HOOK_TEXT_SCAN_MAX / 12)).slice(0, HOOK_TEXT_SCAN_MAX)
        const facts = textFacts(filler)
        const rules = ids(32).map(id => sendRule({ textContains: Array.from({ length: 16 }, (_, i) => `needle-${id}-${i}`) }, { id }))
        expect(rules.some(compiled => matchRule(compiled, facts))).toBe(false)
        expect(matchRule(sendRule({ textContains: ['ipsum lorem'] }), facts)).toBe(true)
    })
})

describe('K6 detectors', () => {
    const hits = (text: string, id: 'api-key' | 'private-key'): boolean => matchRule(sendRule({ detectors: [id] }), textFacts(text))

    test('each api-key shape and a PEM header match', () => {
        expect(hits(`token sk-${'a'.repeat(24)} end`, 'api-key')).toBe(true)
        expect(hits(`sk-${'A1_-'.repeat(6)}`, 'api-key')).toBe(true)
        expect(hits(`id AKIA${'A'.repeat(16)}`, 'api-key')).toBe(true)
        expect(hits(`ghp_${'a'.repeat(36)}`, 'api-key')).toBe(true)
        expect(hits(`ghs_${'B'.repeat(36)}`, 'api-key')).toBe(true)
        expect(hits('xoxb-1234567890-abc', 'api-key')).toBe(true)
        expect(hits('-----BEGIN RSA PRIVATE KEY-----', 'private-key')).toBe(true)
        expect(hits('x\n-----BEGIN PRIVATE KEY-----\ny', 'private-key')).toBe(true)
    })

    test('near misses do not match', () => {
        for (const text of [
            'desk-organizer_tips_for_beginners', 'risk-management-and-compliance-policy', `task-sk-${'a'.repeat(24)}`,
            '\uD55C\uAD6D\uC5B4 \uBB38\uC7A5 - \uD558\uC774\uD508 - \uC124\uBA85 sk-', `sk-${'a'.repeat(19)}`, `AKIA${'A'.repeat(15)}`, `ghp_${'a'.repeat(35)}`, 'xoxb-short',
        ]) {
            expect(hits(text, 'api-key'), text).toBe(false)
        }
        expect(hits('BEGIN PRIVATE KEY', 'private-key')).toBe(false)
        expect(hits('x-----BEGIN PRIVATE KEY-----', 'private-key')).toBe(false)
    })

    test('a detector reads the raw text, so case is not folded', () => {
        expect(hits(`SK-${'a'.repeat(24)}`, 'api-key')).toBe(false)
    })
})

describe('K13 the verb set has no allow', () => {
    test('the verbs are exactly deny and context, and every event takes only those', () => {
        expect([...HOOK_VERBS]).toEqual(['deny', 'context'])
        for (const event of Object.values(EVENT_RULES)) {
            for (const verb of event.verbs) {
                expect(['deny', 'context']).toContain(verb)
            }
        }
    })

    test('the source accepts no allow or approve literal', () => {
        for (const file of ['hookRules.ts', 'hookEngine.ts']) {
            const source = readFileSync(`src/ts/process/utility/workspace/${file}`, 'utf8')
            expect(source).not.toMatch(/['"](?:allow|approve)['"]/)
        }
    })
})

afterEach(() => {
    vi.restoreAllMocks()
})
