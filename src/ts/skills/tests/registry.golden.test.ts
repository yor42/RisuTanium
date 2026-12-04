// @vitest-environment node
/**
 * The seven Iris skills moved into SKILL.md files with frontmatter. Their bodies and descriptions must stay
 * byte-identical to what the prompt used before the move; these goldens were captured from the LF-normalized bodies.
 */
import { createHash } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { irisSkillIndex } from '../../iris/irisSkills'
import { bundledFor, skillContentHash } from '../registry'

const GOLDEN = [{"name":"cbs-basics","description":"CBS template syntax: calls, variables, conditions, loops, escaping.","sha256":"87e6aebb0129bc7f9e3c53cb40b30a55c5d57698dd96d273ce002b7d2cd00a67","chars":4035},{"name":"cbs-functions","description":"Every CBS function with its aliases and usage, generated from the app.","sha256":"55d2fb2b8b97ecaa8f1de9487f2b608253ae203cf6892ac7dc6cd34a4754a28c","chars":36907},{"name":"triggers-and-scripts","description":"Trigger scripts: styles, when they run, manual buttons, variables, Low Level Access.","sha256":"c1dab04324c0f7cd1f20e8a7d99d28084679a98a2ae1fa7eecd1e0fbd5049a5c","chars":3889},{"name":"regex-scripts","description":"Regex scripts: types, IN and OUT, flags and actions.","sha256":"93af56463b9235edc37ac7446859788b844d7fee3eec206aed46291aa0ffb9d3","chars":2139},{"name":"lorebook","description":"Lorebook entries: keys, fields, scan limits and @@ decorators.","sha256":"0d572a6d48b68d95fd1adda13334f78213ce6cf5944ab2638f665ce1f563ead9","chars":2773},{"name":"lua-api","description":"Lua trigger scripts: entry points and API functions.","sha256":"06a8b4c59093e2e368e72ecb79967aa2d841a9bb15fe7334aef116a96f8cbc7e","chars":3172},{"name":"app-howto","description":"Where settings live and how backups work.","sha256":"e013db3bc655a28d8171f61f4bc49798fceb5e3a3cca3609f95dd56fd668824d","chars":2153}]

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
