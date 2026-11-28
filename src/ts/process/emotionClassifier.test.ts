import { describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { emotionClassifierInput, emotionClassifierSchema, parseEmotionAnswer, recentEmotionHint } from './emotionClassifier'

const labels = ['happy', 'sad', 'neutral']

describe('emotionClassifierInput', () => {
    test('keeps a short reply whole', () => {
        expect(emotionClassifierInput('  Hello there.  ')).toBe('Hello there.')
    })
    test('keeps only the last sentences of a long reply', () => {
        const long = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} goes here.`).join(' ')
        const tail = emotionClassifierInput(long)
        expect(tail.length).toBeLessThanOrEqual(800)
        expect(tail).toContain('Sentence number 59')
        expect(tail).not.toContain('Sentence number 0 ')
    })
    test('caps a long reply with no sentence ends', () => {
        expect(emotionClassifierInput('a'.repeat(5000)).length).toBe(800)
    })
})

describe('emotionClassifierSchema', () => {
    test('is an enum of the distinct labels', () => {
        const schema = JSON.parse(emotionClassifierSchema(['a', 'b', 'a']))
        expect(schema.properties.emotion.enum).toEqual(['a', 'b'])
        expect(schema.required).toEqual(['emotion'])
    })
})

describe('parseEmotionAnswer', () => {
    test('reads a bare word, a JSON object and noise around a label', () => {
        expect(parseEmotionAnswer(' Happy\n', labels)).toBe('happy')
        expect(parseEmotionAnswer('{"emotion":"sad"}', labels)).toBe('sad')
        expect(parseEmotionAnswer('I think sad.', labels)).toBe('sad')
    })
    test('answers empty for a word outside the set', () => {
        expect(parseEmotionAnswer('furious', labels)).toBe('')
        expect(parseEmotionAnswer('{"emotion":"furious"}', labels)).toBe('')
        expect(parseEmotionAnswer('', labels)).toBe('')
    })
})

describe('recentEmotionHint', () => {
    test('is empty without history and lists distinct labels otherwise', () => {
        expect(recentEmotionHint([])).toBe('')
        expect(recentEmotionHint(['sad', 'sad', 'happy'])).toContain('sad, happy')
    })
})

describe('classifier call site', () => {
    const src = readFileSync('src/ts/process/index.svelte.ts', 'utf8')
    test('no longer takes bias ids from the main model tokenizer and sends no tool list', () => {
        expect(src).not.toContain('tokenizeNum')
        expect(src).toContain('const classifierInput = emotionClassifierInput(result)')
        expect(src).toContain('content: classifierInput')
        expect(src).toContain('schema: emotionClassifierSchema(emotionList)')
        expect(src).toMatch(/tools: \[\],\s+schema: emotionClassifierSchema/)
    })
    test('falls through to the stage-4 timing instead of returning past it', () => {
        expect(src).toContain('const classified = await (async () => {')
        expect(src).toMatch(/if\(!classified\)\{\s+return false/)
    })
})
