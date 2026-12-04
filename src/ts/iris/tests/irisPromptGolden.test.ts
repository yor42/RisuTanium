// @vitest-environment node
/**
 * Compatibility guard (passes before and after the persona change): the Iris system prompt, built with no persona,
 * stays byte for byte what it was. The bound, afterCap and skills hashes were re-pinned from computed values on
 * purpose, three times: once when the bound situation gained the script tools, once when it gained the list-editing
 * sentence (lorebook, regex scripts, alternate greetings), which the composed rules block now carries together with
 * the script clause, and once when that sentence said the lorebook tool can also create, rename, move and delete empty
 * folders. The group, none and groupSkillsAfterCap hashes are unchanged from before the persona split.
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
    bound: '4e48e6ffe801336f6d46bee0ba9baaabedead4b660865576059e94e4567c92bf',
    group: 'f25bdb53a9811e02ccedaad84a5d63b983c2b873a3c92cec454df10c06508bf8',
    none: '0ac85bec9ba4587714c5847df41181b78cb372c37b3c1604c1ff010adcd03f64',
    afterCap: '07071d5e2f5076c3595c40a31ad737daeabdc9a38ec2d405e85552d981cd6a6a',
    skills: '016a3d43742c193ff5e93aac3a181d7750c42f071245a262c988f2949768386d',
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
