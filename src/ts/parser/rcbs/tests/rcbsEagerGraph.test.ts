// The RapidCBS engine is a lazy chunk: the entry reaches the loader, never engine.ts or the SDK package.
import { sep } from 'node:path'
import { describe, expect, test } from 'vitest'
import { SRC, eagerGraph } from '../../../../lib/Utility/eagerGraphKit'

describe('RapidCBS engine leaves the eager module graph', () => {
    // Regression reproducer: fails on a loader that statically imports ./engine, including the inline `type` form.
    test('the loader is reached, the engine module and the SDK are not', () => {
        const { files, packages } = eagerGraph()
        const reached = [...files].map((f) => f.slice(SRC.length + 1).split(sep).join('/'))
        expect(reached).toContain('ts/parser/rcbs/loader.ts')
        expect(reached).not.toContain('ts/parser/rcbs/engine.ts')
        expect([...packages].filter((p) => p.startsWith('@panpka/rapidcbs'))).toEqual([])
    }, 60000)
})
