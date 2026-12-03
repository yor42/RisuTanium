// @vitest-environment node
/**
 * Compatibility guard (passes before and after the persona change): the Iris system prompt, built with no persona,
 * stays byte for byte what it was. The bound, afterCap and skills hashes were re-pinned from computed values on
 * purpose, twice: once when the bound situation gained the script tools, and once when it gained the list-editing
 * sentence (lorebook, regex scripts, alternate greetings), which the composed rules block now carries together with
 * the script clause. The group, none and groupSkillsAfterCap hashes are unchanged from before the persona split.
 */
import { createHash } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { getIrisSystemPrompt, type IrisPromptContext } from '../../iris'

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex')

const skills = [{ name: 'alpha', description: 'first' }, { name: 'beta', description: 'second' }]

const MATRIX: Record<string, IrisPromptContext> = {
    bound: { characterName: 'Alice', group: false, afterCap: false, skills: [] },
    group: { characterName: null, group: true, afterCap: false, skills: [] },
    none: { characterName: null, group: false, afterCap: false, skills: [] },
    afterCap: { characterName: 'Alice', group: false, afterCap: true, skills: [] },
    skills: { characterName: 'Alice', group: false, afterCap: false, skills },
    groupSkillsAfterCap: { characterName: null, group: true, afterCap: true, skills },
}

const GOLDEN: Record<string, string> = {
    bound: '65d6b2120656d60940f7b3723017dc242e8b0e0e0f4d140abb8590ad8aecf05c',
    group: 'f25bdb53a9811e02ccedaad84a5d63b983c2b873a3c92cec454df10c06508bf8',
    none: '0ac85bec9ba4587714c5847df41181b78cb372c37b3c1604c1ff010adcd03f64',
    afterCap: 'cc48340e29b85fb355634e502560407a8aa164feeffabc842af84dff36bcfcb6',
    skills: '6107de5d92c902b06d27dee9688b5ca31ea65eca00540879b5879c0e4b622a2e',
    groupSkillsAfterCap: '57df7c0d995ed034c4cc224c888ed533c6de102943a4d8bb1e26c7bb69ce5c7a',
}

describe('getIrisSystemPrompt golden bytes without a persona', () => {
    for (const name of Object.keys(MATRIX)) {
        test(`the ${name} prompt hashes to the pinned value`, async () => {
            const prompt = await getIrisSystemPrompt(MATRIX[name])
            expect(sha256(prompt)).toBe(GOLDEN[name])
        })
    }
})
