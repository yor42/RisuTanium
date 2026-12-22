// @vitest-environment node
/**
 * The Iris system prompt: it carries the skill index only when the skill tool is offered, names the bound character
 * or says why nothing can be read, and carries no tool schema text.
 */
import { describe, expect, test } from 'vitest'
import { getIrisSystemPrompt } from '../../iris'
import { irisSkills, irisSkillIndex, type IrisSkillIndexEntry } from '../irisSkills'

const base = { characterName: 'Alice', group: false, afterCap: false }

describe('getIrisSystemPrompt', () => {
    test('T-K8 the Skills lines equal the registry, in order', async () => {
        const prompt = await getIrisSystemPrompt({ ...base, skills: irisSkillIndex() })
        const lines = prompt.split('\n').filter((line) => line.startsWith('- ') && irisSkills().some((skill) => line.startsWith(`- ${skill.name}:`)))
        expect(lines).toEqual(irisSkills().map((skill) => `- ${skill.name}: ${skill.description}`))
        expect(prompt).toContain('iris-read-skill')
        expect(prompt).not.toContain('inputSchema')
    })

    test('T-K8 an injected index is listed as given, and an empty index leaves no Skills block', async () => {
        const injected: IrisSkillIndexEntry[] = [{ name: 'alpha', description: 'first' }, { name: 'beta', description: 'second' }]
        const prompt = await getIrisSystemPrompt({ ...base, skills: injected })
        expect(prompt).toContain('- alpha: first\n- beta: second')
        expect(prompt).not.toContain('cbs-basics')
        const none = await getIrisSystemPrompt({ ...base, skills: [] })
        expect(none).not.toContain('Skills (')
        expect(none).not.toContain('iris-read-skill')
    })

    test('the situation names the bound character, a group, or no character', async () => {
        expect(await getIrisSystemPrompt({ ...base, skills: [] })).toContain('"Alice"')
        const group = await getIrisSystemPrompt({ characterName: null, group: true, afterCap: false, skills: irisSkillIndex() })
        expect(group).toContain('group chat')
        expect(group).toContain('cannot read anything')
        expect(group).toContain('- cbs-basics:')
        const none = await getIrisSystemPrompt({ characterName: null, group: false, afterCap: false, skills: [] })
        expect(none).toContain('No character is open')
    })

    test('T7 the bound prompt names the propose tool and no longer says nothing can change; group and none are unchanged', async () => {
        // Regression reproducer: the base bound text contains "You cannot change anything".
        const bound = await getIrisSystemPrompt({ ...base, skills: [] })
        expect(bound).toContain('iris-propose-character-edit')
        expect(bound).toContain('iris-read-creator-notes')
        expect(bound).toContain('iris-propose-script-edit')
        expect(bound).toContain('iris-read-triggers')
        expect(bound).toContain('[Note]')
        for (const name of ['iris-propose-lorebook-edit', 'iris-propose-regex-edit', 'iris-propose-greeting-edit', 'iris-read-lorebook-entries']) {
            expect(bound).toContain(name)
        }
        expect(bound).toContain('at most 10 changes')
        expect(bound).not.toContain('alternate greetings, lorebook, scripts, regex')
        expect(bound).not.toContain('You cannot change anything')
        const group = await getIrisSystemPrompt({ characterName: null, group: true, afterCap: false, skills: [] })
        expect(group).toContain('you cannot change anything')
        expect(group).not.toContain('iris-propose-character-edit')
        expect(group).not.toContain('iris-propose-lorebook-edit')
        const none = await getIrisSystemPrompt({ characterName: null, group: false, afterCap: false, skills: [] })
        expect(none).toContain('you cannot change anything')
        expect(none).not.toContain('iris-propose-character-edit')
        expect(none).not.toContain('iris-propose-greeting-edit')
    })

    test('the after-cap note appears only after a capped reply', async () => {
        expect(await getIrisSystemPrompt({ ...base, skills: [] })).not.toContain('most tool rounds')
        expect(await getIrisSystemPrompt({ ...base, afterCap: true, skills: [] })).toContain('most tool rounds')
    })

    test('P1 a tool-free run names no tool, skill or after-cap note, whatever the caller passes, and says it cannot read or apply anything', async () => {
        for (const persona of ['iris', 'plain'] as const) {
            const prompt = await getIrisSystemPrompt({ characterName: 'Alice', group: false, afterCap: true, skills: irisSkillIndex(), toolless: true, persona })
            expect(prompt).not.toContain('iris-')
            expect(prompt).not.toContain('With your tools')
            expect(prompt).not.toContain('most tool rounds')
            expect(prompt).not.toContain('Skills (')
            expect(prompt).not.toContain('"Alice"')
            expect(prompt).toContain('This conversation has no tools.')
            expect(prompt).toContain('cannot read')
            expect(prompt).toContain('propose edits that the user can apply')
            expect(prompt).toContain('[Note]')
        }
    })

    test('P1b G: the tool wording is unchanged while toolless is absent or false', async () => {
        const absent = await getIrisSystemPrompt({ ...base, skills: [] })
        const off = await getIrisSystemPrompt({ ...base, skills: [], toolless: false })
        expect(off).toBe(absent)
        expect(absent).toContain('With your tools')
    })
})
