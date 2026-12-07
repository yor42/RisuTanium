// @vitest-environment node
/**
 * The Iris skills: the tool serves only the bundled skill texts, rejects anything that is not a plain skill name,
 * answers a repeat within one run with a note, and refuses a fourth distinct load. The shipped bodies stay inside
 * their size budget and their CBS examples stay valid against the real CBS registry and checker.
 */
import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

vi.mock(import('src/ts/stores.svelte'), () => ({
    CurrentTriggerIdStore: writable(null),
}) as unknown as typeof import('src/ts/stores.svelte'))

import { IRIS_SKILLS, IRIS_SKILL_LOAD_MAX, irisSkillIndex, readIrisSkill, type IrisSkill } from '../irisSkills'
import { newToolLoop } from '../../process/request/toolLoop'
import { splitSkillText } from '../../skills/frontmatter'
import { checkCbs } from '../../studio/longText/cbsCheck'
import { collectMacroEntries } from '../../studio/longText/macroRegistry'
import { createMacroIndex } from '../../studio/longText/macroIndex'

const skillNameOf = (path: string): string => path.replace(/\/SKILL\.md$/, '').replace(/^.*\//, '')

function bodyOf(text: string): string {
    const split = splitSkillText(text)
    if ('reason' in split) {
        throw new Error(split.reason)
    }
    return split.body
}

const loadedFiles = import.meta.glob('../../skills/bundled/*/SKILL.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

/** The generated references are checked against the live table by irisCbsReference.test.ts; their entries are registry text, not authored examples. */
const GENERATED = ['cbs-functions', 'cbs-common']
const BODY_MAX = 6000
const GENERATED_BODY_MAX = 45000
const INDEX_MAX_SKILLS = 12
const INDEX_MAX_CHARS = 1900

const four: IrisSkill[] = ['one', 'two', 'three', 'four'].map((name) => ({ name, description: `d ${name}`, body: `body ${name}` }))

describe('iris-read-skill', () => {
    test('T-K1 a known name returns the body', () => {
        expect(readIrisSkill({ name: 'cbs-basics' })).toBe(IRIS_SKILLS[0].body)
    })

    test('T-K2 an unknown name is an Error that lists the skills', () => {
        const text = readIrisSkill({ name: 'nosuchskill' })
        expect(text).toMatch(/^Error: No skill named "nosuchskill"/)
        for (const skill of IRIS_SKILLS) {
            expect(text).toContain(skill.name)
        }
    })

    test.each([['../x'], ['a/b'], ['cbs-basics.md'], [''], [42], [null], ['CBS-Basics'], ['x'.repeat(200)]])('T-K3 %j is not a skill name', (name) => {
        const text = readIrisSkill({ name })
        expect(text).toMatch(/^Error: ".*" is not a skill name\. Skills: /)
        expect(text.endsWith(`Skills: ${IRIS_SKILLS.map((skill) => skill.name).join(', ')}.`)).toBe(true)
    })

    test('T-K3 missing arguments are not a skill name either', () => {
        expect(readIrisSkill(undefined)).toMatch(/^Error: /)
        expect(readIrisSkill('cbs-basics')).toMatch(/^Error: /)
    })

    test('T-K4 a repeat in one run is a note, a new run gets the body again', () => {
        const loop = newToolLoop(null)
        expect(readIrisSkill({ name: 'cbs-basics' }, loop)).toBe(IRIS_SKILLS[0].body)
        expect(readIrisSkill({ name: 'cbs-basics' }, loop)).toBe('Skill cbs-basics is already loaded earlier in this reply; use that text.')
        expect(readIrisSkill({ name: 'cbs-basics' }, newToolLoop(null))).toBe(IRIS_SKILLS[0].body)
    })

    test('T-K5 the fourth distinct load in a run is refused, and repeats never count', () => {
        const loop = newToolLoop(null)
        for (const skill of four.slice(0, IRIS_SKILL_LOAD_MAX)) {
            expect(readIrisSkill({ name: skill.name }, loop, four)).toBe(skill.body)
            expect(readIrisSkill({ name: skill.name }, loop, four)).toMatch(/already loaded/)
        }
        expect(readIrisSkill({ name: 'four' }, loop, four)).toBe('Error: Skill limit reached for this reply (3 skills).')
        expect(readIrisSkill({ name: 'one' }, loop, four)).toMatch(/already loaded/)
    })
})

describe('the shipped skills', () => {
    const index = createMacroIndex(collectMacroEntries())

    test('T-K7 every body and description stays in budget and the registry equals the shipped files', () => {
        for (const skill of IRIS_SKILLS) {
            expect(skill.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
            expect(skill.name.length).toBeLessThanOrEqual(40)
            expect(skill.body.length).toBeLessThanOrEqual(skill.name === 'cbs-functions' ? GENERATED_BODY_MAX : BODY_MAX)
            expect(skill.body.length).toBeGreaterThan(200)
            expect(skill.description.length).toBeLessThanOrEqual(200)
            expect(skill.body).not.toContain('<!--')
            expect(skill.body).not.toContain('[[')
        }
        const shipped = Object.keys(loadedFiles).map(skillNameOf).sort()
        expect(IRIS_SKILLS.map((skill) => skill.name).sort()).toEqual(shipped)
        for (const [path, text] of Object.entries(loadedFiles)) {
            const name = skillNameOf(path)
            expect(IRIS_SKILLS.find((skill) => skill.name === name)?.body).toBe(bodyOf(text))
        }
        expect(irisSkillIndex().map((entry) => entry.name)).toEqual(IRIS_SKILLS.map((skill) => skill.name))
    })

    test('T-K7 the generated cbs-common skill stays under the ordinary body budget', () => {
        const common = IRIS_SKILLS.find((skill) => skill.name === 'cbs-common')
        expect(common, 'cbs-common').toBeDefined()
        expect(common!.body.length).toBeLessThanOrEqual(BODY_MAX)
    })

    test('T-K6 every CBS example in a body is valid against the real registry and checker', () => {
        let examples = 0
        for (const skill of IRIS_SKILLS.filter((candidate) => !GENERATED.includes(candidate.name))) {
            const fenced = [...skill.body.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((match) => match[1])
            const inline = [...skill.body.matchAll(/`([^`\n]*\{\{[^`\n]*)`/g)].map((match) => match[1])
            for (const example of [...fenced, ...inline]) {
                if (!example.includes('{{')) {
                    continue
                }
                examples++
                // A block opener or closer shown alone in prose is judged with its partner in the fenced examples.
                const unpaired = /^\{\{[#/:][^}]*\}\}$/.test(example.trim())
                if (unpaired) {
                    continue
                }
                // `{{arg::N}}` is parser syntax of a `#func` body, not a registry function.
                const problems = checkCbs(example.replace(/\{\{arg::\d+\}\}/g, ''), index, { mode: 'cbs', slotAllowed: true }).problems
                    .filter((problem) => problem.severity !== 'info')
                expect(problems, `${skill.name}: ${example}`).toEqual([])
            }
        }
        expect(examples).toBeGreaterThan(10)
    })

    test('T-K8 the index stays small, and every listed skill exists and loads', () => {
        const listed = irisSkillIndex()
        expect(listed.length).toBeLessThanOrEqual(INDEX_MAX_SKILLS)
        expect(listed.map((entry) => `- ${entry.name}: ${entry.description}`).join('\n').length).toBeLessThanOrEqual(INDEX_MAX_CHARS)
        expect(new Set(listed.map((entry) => entry.name)).size).toBe(listed.length)
        for (const entry of listed) {
            const path = Object.keys(loadedFiles).find((candidate) => candidate.endsWith(`/${entry.name}/SKILL.md`))
            expect(path, entry.name).toBeDefined()
            expect(readIrisSkill({ name: entry.name }), entry.name).toBe(bodyOf(loadedFiles[path as string]))
        }
        expect(listed.map((entry) => entry.name)).toEqual(expect.arrayContaining(['cbs-basics', 'cbs-common', 'cbs-functions', 'triggers-and-scripts', 'regex-scripts', 'lorebook', 'lua-api', 'bot-patterns', 'modules', 'app-howto']))
    })

    test('T-K6 the checker does fail on a function the registry does not know (the guard bites)', () => {
        const problems = checkCbs('{{nosuchfunctionxyz::1}}', index, { mode: 'cbs', slotAllowed: true }).problems
        expect(problems.some((problem) => problem.kind === 'unknown-macro')).toBe(true)
    })
})
