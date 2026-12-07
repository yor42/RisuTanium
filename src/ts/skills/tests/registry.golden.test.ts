// @vitest-environment node
/**
 * The seven Iris skills moved into SKILL.md files with frontmatter. Their bodies and descriptions must stay
 * byte-identical to what the prompt used before the move; these goldens were captured from the LF-normalized bodies.
 */
import { createHash } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { irisSkillIndex } from '../../iris/irisSkills'
import { bundledFor, skillContentHash } from '../registry'

const GOLDEN = [{"name":"cbs-basics","description":"CBS template syntax: {{ }} calls, variables (setvar/getvar), #if/#when/#each blocks, #func, escaping, when variable writes run. Not for the function list (cbs-functions), Lua or trigger scripts.","sha256":"87e6aebb0129bc7f9e3c53cb40b30a55c5d57698dd96d273ce002b7d2cd00a67","chars":4035},{"name":"cbs-functions","description":"Every CBS function with aliases and usage, generated from the app. Load to look up an exact name or arguments. Not for syntax rules or blocks (cbs-basics).","sha256":"55d2fb2b8b97ecaa8f1de9487f2b608253ae203cf6892ac7dc6cd34a4754a28c","chars":36907},{"name":"triggers-and-scripts","description":"Trigger scripts V1/V2/Lua: events, firing order, manual buttons, conditions, effects, Low Level Access, proposing edits. Not for regex scripts (regex-scripts) or Lua functions (lua-api).","sha256":"b0ed81746b239f46612389c70f1e1a84a5476faf4b4c6e2e34f4a0e9505d7ed1","chars":5893},{"name":"regex-scripts","description":"Regex scripts: types (input, output, display, request), IN/OUT, flags, scope order, move/inject/repeat_back actions. Not for lorebook keys (lorebook) or trigger scripts.","sha256":"a4d10377718ffb6666672493a7bae276bd4f1d9aa50f5a4f748232b9b05af50d","chars":3225},{"name":"lorebook","description":"Lorebook entries: activation keys, regex keys, recursion, budget, @@ decorators, always active. Not for regex scripts or trigger scripts.","sha256":"ef28a48b6c0194d0338bf1336ce901578b71d8553eaecbc86bea7d9c6b98bf40","chars":5229},{"name":"lua-api","description":"Lua trigger scripts: entry points, API functions, async and :await(), Low Level Access, return-value traps. Not for V1/V2 trigger effects (triggers-and-scripts) or CBS.","sha256":"85f8e195595d87813be1388166d20611239be04e45da1b5979561e95da5ef6f9","chars":5449},{"name":"app-howto","description":"Where settings live and how backups work (.bin/.rtb, restore). Not for authoring characters, lorebooks, scripts or CBS.","sha256":"e013db3bc655a28d8171f61f4bc49798fceb5e3a3cca3609f95dd56fd668824d","chars":2153}]

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex')

describe('bundled skill registry goldens', () => {
    test('T25 every Iris skill body and description equals the golden, in the golden order', () => {
        const iris = bundledFor('iris')
        expect(iris.map((skill) => skill.name)).toEqual(GOLDEN.map((entry) => entry.name))
        for (const entry of GOLDEN) {
            const skill = iris.find((candidate) => candidate.name === entry.name)
            expect(skill, entry.name).toBeDefined()
            expect(sha256(skill!.body), entry.name).toBe(entry.sha256)
            expect(skill!.body.length, entry.name).toBe(entry.chars)
            expect(skill!.description, entry.name).toBe(entry.description)
        }
    })

    test('T25 the Iris prompt index lists the golden names and descriptions in order', () => {
        expect(irisSkillIndex()).toEqual(GOLDEN.map(({ name, description }) => ({ name, description })))
    })

    test('T25 every bundled skill is for Iris only, and the workspace gets none', () => {
        const iris = bundledFor('iris')
        expect(iris).toHaveLength(7)
        for (const skill of iris) {
            expect(skill.audience, skill.name).toEqual(['iris'])
        }
        const workspace = bundledFor('workspace')
        expect(workspace).toEqual([])
        for (const entry of GOLDEN) {
            expect(workspace.some((skill) => skill.name === entry.name)).toBe(false)
        }
    })

    test('the content hash is a 64 digit hex of the LF text and equals the node digest of the documented input', () => {
        for (const skill of bundledFor('iris')) {
            expect(skill.hash, skill.name).toMatch(/^[0-9a-f]{64}$/)
        }
        const text = 'a\nb\n'
        expect(skillContentHash([{ path: 'SKILL.md', text }])).toBe(sha256(`SKILL.md\0${text}\0`))
        expect(skillContentHash([{ path: 'SKILL.md', text: 'a\r\nb\r\n' }])).toBe(skillContentHash([{ path: 'SKILL.md', text }]))
        const files = [{ path: 'b.md', text: 'B' }, { path: 'a.md', text: 'A' }]
        expect(skillContentHash(files)).toBe(sha256('a.md\0A\0b.md\0B\0'))
    })
})
