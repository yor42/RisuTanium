// @vitest-environment node
/**
 * Compatibility guard (passes before and after the persona change): the Iris system prompt, built with no persona,
 * stays byte for byte what it was. The bound, afterCap and skills hashes were re-pinned deliberately when the bound
 * situation gained the script tools (the rules block changed on purpose); group and none stay as they were before the
 * persona split.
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
    bound: '25309d4f8ba188c7967efde9f5826bd0b346109d120ae3ecce8869248c8368a7',
    group: 'f25bdb53a9811e02ccedaad84a5d63b983c2b873a3c92cec454df10c06508bf8',
    none: '0ac85bec9ba4587714c5847df41181b78cb372c37b3c1604c1ff010adcd03f64',
    afterCap: '316525ec4dce2ac7d1ecf642629a0bc9320b81af4cc2c45fb2c754b71c2ab8d5',
    skills: '7f38cd30337bb6ffe97a43ec0531c10aedaaf2a0d4e26f05629ba0896e1bd98a',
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
