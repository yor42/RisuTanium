// @vitest-environment node
/**
 * The shipped Iris voice text is persisted identity for every assistant copy that inherits it, so its bytes are pinned.
 */
import { createHash } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { BUILTIN_IRIS_VOICE } from '../builtinIrisVoice'
import { BUILTIN_IRIS_PERSONA } from '../builtinIris'

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex')

describe('the built-in Iris voice text', () => {
    test('the Iris voice block hashes to the pinned value', () => {
        expect(sha256(BUILTIN_IRIS_VOICE)).toBe('05317dad11b794c13301946bcb71f09a16713cc1789d71ed7783b400c89f2876')
    })

    test('the built-in persona is the voice text and never names RisuAI', () => {
        expect(BUILTIN_IRIS_PERSONA).toBe(BUILTIN_IRIS_VOICE)
        expect(BUILTIN_IRIS_VOICE).toContain('RisuTanium')
        expect(BUILTIN_IRIS_VOICE).not.toContain('RisuAI')
    })
})
