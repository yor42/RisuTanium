// The RapidCBS engine is a lazy chunk: the entry reaches the loader, never engine.ts or the SDK package.
import { sep } from 'node:path'
import { describe, expect, test } from 'vitest'
import { SRC, eagerGraph } from '../../../../lib/Utility/eagerGraphKit'

const ENGINE_CHUNK_ONLY = ['engine', 'host', 'route', 'backstop', 'negativeCache', 'breaker', 'diag', 'refusal']

describe('RapidCBS engine leaves the eager module graph', () => {
    // Regression reproducer: fails on a loader that statically imports ./engine, including the inline `type` form.
    test('the loader is reached, the engine module and the SDK are not', () => {
        const { files, packages } = eagerGraph()
        const reached = [...files].map((f) => f.slice(SRC.length + 1).split(sep).join('/'))
        expect(reached).toContain('ts/parser/rcbs/loader.ts')
        expect(reached).not.toContain('ts/parser/rcbs/engine.ts')
        expect([...packages].filter((p) => p.startsWith('@panpka/rapidcbs'))).toEqual([])
    }, 60000)

    // Regression reproducer for a main-graph file that statically imports a module of the engine chunk: that module
    // would then load for every user, with the setting off as well.
    test('every module the engine chunk owns stays out of the eager graph', () => {
        const { files } = eagerGraph()
        const reached = new Set([...files].map((f) => f.slice(SRC.length + 1).split(sep).join('/')))
        for (const name of ENGINE_CHUNK_ONLY) {
            expect(reached.has(`ts/parser/rcbs/${name}.ts`), name).toBe(false)
        }
    }, 60000)
})
