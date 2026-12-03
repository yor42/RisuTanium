// @vitest-environment node
/**
 * Compatibility guard (passes before and after the persona change): the Iris system prompt, built with no persona,
 * stays byte for byte what it was. The hashes were taken from the code before the persona split.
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
    bound: '29d84c6e8cfc8364a764d6564ffb52b331feb958a80355a1448202bfcb6c5c74',
    group: 'f25bdb53a9811e02ccedaad84a5d63b983c2b873a3c92cec454df10c06508bf8',
    none: '0ac85bec9ba4587714c5847df41181b78cb372c37b3c1604c1ff010adcd03f64',
    afterCap: '9ff1771f56882373f882ce50b3f33b958dafbca4c4c5a9261a93bae62da8924c',
    skills: '350377ce11142dffabc0d3398b9ad0763ad71a3a04b40bf075e65f73b3443f15',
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
