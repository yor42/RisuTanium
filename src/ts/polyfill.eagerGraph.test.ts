// The stream ponyfill must not sit in the entry's static import graph: engines with native streams never need it.
import { sep } from 'node:path'
import { describe, expect, test } from 'vitest'
import { eagerGraph } from '../lib/Utility/eagerGraphKit'

describe('stream ponyfill leaves the eager module graph', () => {
    // Regression reproducer: fails on a base where polyfill.ts statically imports web-streams-polyfill.
    test('no static path from the entry reaches web-streams-polyfill', () => {
        const { files, packages } = eagerGraph()
        expect([...files].some((f) => f.split(sep).join('/').endsWith('/ts/polyfill.ts'))).toBe(true)
        expect([...packages].filter((p) => p.startsWith('web-streams-polyfill'))).toEqual([])
    }, 60000)
})
