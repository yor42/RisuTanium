// @vitest-environment node
/**
 * Compatibility guard (passes before and after the persona change): the Iris system prompt, built with no persona,
 * stays byte for byte what it was except for deliberate re-pins. All six hashes were re-pinned from computed values on
 * purpose, four times: once when the bound situation gained the script tools, once when it gained the list-editing
 * sentence (lorebook, regex scripts, alternate greetings), which the composed rules block now carries together with
 * the script clause, and once when that sentence said the lorebook tool can also create, rename, move and delete empty
 * folders, and once when both persona blocks gained the scope statement.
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
    bound: 'fbd27fc9bf299250829ebff1e38866ba9e8649a712a72a470ab4c53ab7fee961',
    group: '9d6c45d1214d2c57bfb950ca71eed2b77016dc759e58a1b56a15d9b64c460c06',
    none: '7af3e60f7bda7fe2fc7e7c177a2b6117835ac42aa44545db7e08e39ecf543bbf',
    afterCap: 'f31060d38753a641773a632025d3ccca1b7da5bfcb722d9a5f4b87bad7885659',
    skills: '3b40882deb4260ea71e3a31b43c4a181f2082a6860aa969179645202184568c2',
    groupSkillsAfterCap: '2feb1f597f0d3a28cc95a1a81f99d90f6c3daae33ecab3f008c2dcbeb449add9',
}

describe('getIrisSystemPrompt golden bytes without a persona', () => {
    for (const name of Object.keys(MATRIX)) {
        test(`the ${name} prompt hashes to the pinned value`, async () => {
            const prompt = await getIrisSystemPrompt(MATRIX[name])
            expect(sha256(prompt)).toBe(GOLDEN[name])
        })
    }
})
