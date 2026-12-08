// @vitest-environment node
/**
 * The persona reader and the persona split of the system prompt. R1 is a new-unit test; P1 and P2 are reproducers
 * (the base prompt has no plain voice); P3 and P5 pin that the rules and the Iris voice stay as they were.
 */
import { createHash } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { getIrisSystemPrompt, irisPersonaBlock, irisRulesBlock, type IrisPromptContext } from '../../iris'
import { irisPersonaOf } from '../irisPersona'

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex')

const skills = [{ name: 'alpha', description: 'first' }]
const MATRIX: IrisPromptContext[] = [
    { characterName: 'Alice', group: false, afterCap: false, skills: [] },
    { characterName: null, group: true, afterCap: false, skills: [] },
    { characterName: null, group: false, afterCap: false, skills: [] },
    { characterName: 'Alice', group: false, afterCap: true, skills: [] },
    { characterName: 'Alice', group: false, afterCap: false, skills },
    { characterName: null, group: true, afterCap: true, skills },
]

describe('irisPersonaOf', () => {
    test('R1 only the exact stored value plain is plain, and the reader never writes', () => {
        expect(irisPersonaOf(null)).toBe('iris')
        expect(irisPersonaOf(undefined)).toBe('iris')
        expect(irisPersonaOf({})).toBe('iris')
        expect(irisPersonaOf({ assistantPersona: 'iris' })).toBe('iris')
        expect(irisPersonaOf({ assistantPersona: 'Plain' })).toBe('iris')
        expect(irisPersonaOf({ assistantPersona: true })).toBe('iris')
        expect(irisPersonaOf({ assistantPersona: 'plain' })).toBe('plain')
        const db: { assistantPersona?: unknown } = { assistantPersona: 'junk' }
        irisPersonaOf(db)
        expect(db).toEqual({ assistantPersona: 'junk' })
        const empty: { assistantPersona?: unknown } = {}
        irisPersonaOf(empty)
        expect(Object.keys(empty)).toEqual([])
    })
})

describe('the plain voice', () => {
    test('P1 the plain prompt has no Iris voice, names RisuTanium and never RisuAI', async () => {
        const prompt = await getIrisSystemPrompt({ ...MATRIX[0], persona: 'plain' })
        const block = irisPersonaBlock('plain')
        expect(prompt.startsWith(block)).toBe(true)
        expect(prompt).not.toContain('You are Iris')
        expect(prompt).not.toContain('IRIS_INFO')
        expect(block).toContain('RisuTanium')
        expect(block).not.toContain('RisuAI')
        expect(block).not.toMatch(/Iris/)
    })

    test('P2 the plain voice keeps both shared style sentences and says nothing about the app language', () => {
        const block = irisPersonaBlock('plain')
        expect(block).toContain('Answer in the language the user writes in.')
        expect(block).toContain('Plain text is fine; a short list or a code example is welcome when it makes the answer clearer.')
        expect(block).not.toContain('app language')
    })
})

describe('the rules do not depend on the voice', () => {
    test('P3 the text from the situation on is identical in both voices, and the prompt is voice plus rules', async () => {
        for (const ctx of MATRIX) {
            const iris = await getIrisSystemPrompt({ ...ctx, persona: 'iris' })
            const plain = await getIrisSystemPrompt({ ...ctx, persona: 'plain' })
            expect(iris.slice(iris.indexOf('<Situation>'))).toBe(plain.slice(plain.indexOf('<Situation>')))
            expect(iris.split('<Situation>')).toHaveLength(2)
            expect(plain.split('<Situation>')).toHaveLength(2)
            expect(iris).toBe(irisPersonaBlock('iris') + irisRulesBlock(ctx))
            expect(plain).toBe(irisPersonaBlock('plain') + irisRulesBlock(ctx))
            expect(await getIrisSystemPrompt(ctx)).toBe(iris)
        }
    })

    test('P5 the Iris voice block hashes to the pinned value', () => {
        expect(sha256(irisPersonaBlock('iris'))).toBe('7a691f7ca4200d0daaedac3c737ef74618a5e3ed86a445f3fa80474423870c6e')
    })
})
