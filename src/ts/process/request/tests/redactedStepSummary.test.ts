/**
 * What a stored step may keep of a call's arguments (#1265 S4, X7, TS-16): the normalized paths of a workspace file tool and
 * nothing else. A canary in any other argument, a third-party tool that happens to be named like a file tool, a stdio or a
 * risuai call must leave an empty text.
 */
import { describe, expect, test } from 'vitest'
import { newToolLoop, redactedStepSummary, reportToolStep, TOOL_STEP_SUMMARY_MAX, type ToolStep } from '../toolLoop'

const WS = 'internal:workspace'
const CANARY = 'CANARY-ARGUMENT-TEXT'

describe('redactedStepSummary', () => {
    test.each([
        ['read_file', { path: './notes/a.md' }, 'notes/a.md'],
        ['write_file', { path: '/notes/a.md', content: CANARY }, 'notes/a.md'],
        ['edit_file', { path: 'a.md', old_text: CANARY, new_text: CANARY }, 'a.md'],
        ['move_file', { from: 'a.md', to: './b.md', overwrite: true }, 'a.md -> b.md'],
        ['list_files', { dir: 'docs/' }, 'docs'],
        ['search_files', { query: CANARY }, ''],
        ['list_files', {}, ''],
        ['write_file', { content: CANARY }, '<invalid path>'],
        ['write_file', { path: `../${CANARY}` }, '<invalid path>'],
        ['write_file', { path: 7 }, '<invalid path>'],
        ['move_file', { from: 'a.md', to: `../${CANARY}` }, 'a.md -> <invalid path>'],
        ['read_skill', { name: CANARY }, ''],
        ['not_a_tool', { path: CANARY }, ''],
    ])('workspace %s %j gives %j', (name, args, expected) => {
        const text = redactedStepSummary(WS, name, args)
        expect(text).toBe(expected)
        if (expected.includes('<invalid path>')) {
            expect(text).not.toContain(CANARY)
        }
    })

    test('every other server gives an empty text, whatever the tool is named', () => {
        for (const url of ['https://srv.example/mcp', 'stdio:{"command":"x","args":["y"]}', 'internal:fs', 'internal:risuai', 'internal:aiaccess', 'plugin:p1', 'internal:nothing', undefined]) {
            expect(redactedStepSummary(url, 'write_file', { path: CANARY, content: CANARY })).toBe('')
            expect(redactedStepSummary(url, 'fs_write_file', { path: CANARY })).toBe('')
        }
    })

    test('a bidi control is escaped and a long path is cut with a mark', () => {
        expect(redactedStepSummary(WS, 'read_file', { path: 'a‮b.md' })).toBe('a\\u202eb.md')
        const long = redactedStepSummary(WS, 'read_file', { path: `${'d/'.repeat(25)}${'x'.repeat(100)}.md` })
        expect(Array.from(long)).toHaveLength(TOOL_STEP_SUMMARY_MAX + 3)
        expect(long.endsWith('...')).toBe(true)
    })

    test('it never throws on an argument object that throws on read', () => {
        const args = new Proxy({}, { get: () => { throw new Error('boom') } })
        expect(redactedStepSummary(WS, 'read_file', args)).toBe('<invalid path>')
        expect(() => redactedStepSummary(WS, 'move_file', null)).not.toThrow()
    })

    test('a step carries it, empty without a server, while the live summary is unchanged', () => {
        const steps: ToolStep[] = []
        const state = newToolLoop(null)
        state.onStep = (step) => { steps.push(step) }
        reportToolStep(state, 'write_file', { path: 'a.md', content: CANARY }, 'ran', undefined, undefined, WS)
        reportToolStep(state, 'write_file', { path: 'a.md', content: CANARY }, 'ran')
        reportToolStep(state, 'search', { q: CANARY }, 'ran', undefined, undefined, 'https://srv.example/mcp')

        expect(steps.map((step) => step.redacted)).toEqual(['a.md', '', ''])
        expect(steps[0].summary).toBe('a.md')
        expect(steps[2].summary).toContain(CANARY)
    })
})
