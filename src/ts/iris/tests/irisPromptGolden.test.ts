// @vitest-environment node
/**
 * Compatibility guard (passes before and after the persona change): the Iris system prompt, built with no persona,
 * stays byte for byte what it was except for deliberate re-pins. All six hashes were re-pinned from computed values on
 * purpose, five times: once when the bound situation gained the script tools, once when it gained the list-editing
 * sentence (lorebook, regex scripts, alternate greetings), which the composed rules block now carries together with
 * the script clause, and once when that sentence said the lorebook tool can also create, rename, move and delete empty
 * folders, once when both persona blocks gained the scope statement, and once when both persona blocks gained the shared
 * workshop-context and fictional-material blocks (the scope statement was dropped again).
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
    bound: '3cca9a6ece5f0208329576550e37906d812182c77537f723afe326a07565b851',
    group: 'ddf8bcd71833af5d064f9ab35cccc16a7082ee66bdf14faef9d13e42bfbec2ee',
    none: '51599f4524d91fe57573e6d59b067883514e29e6a33823edd72e0fd0393cc47e',
    afterCap: 'b7646205fbb5eddf5ab57679ee14fa8aa6ab8db5cdf49792ed370f70e8e180e6',
    skills: '87645c2b224ed8a9435f6db88b8fecde0b4e57bbf426eb1903a5b37a407de000',
    groupSkillsAfterCap: '4572f39ee6e31ce051827d36d2ab76669f5df634817cec48d459234c933529a6',
}

describe('getIrisSystemPrompt golden bytes without a persona', () => {
    for (const name of Object.keys(MATRIX)) {
        test(`the ${name} prompt hashes to the pinned value`, async () => {
            const prompt = await getIrisSystemPrompt(MATRIX[name])
            expect(sha256(prompt)).toBe(GOLDEN[name])
        })
    }
})
