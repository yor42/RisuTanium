// The error-stack mapper is a lazy chunk: nothing the entry reaches through static imports may pull in sourcemap.ts or the source-map package.
import { sep } from 'node:path'
import { describe, expect, test } from 'vitest'
import { SRC, eagerGraph } from '../Utility/eagerGraphKit'

describe('error-stack mapper leaves the eager module graph', () => {
    // Regression reproducer: fails on a base where AlertComp.svelte statically imports ts/sourcemap.
    test('no static path from the entry reaches ts/sourcemap.ts or the source-map package', () => {
        const { files, packages } = eagerGraph()
        const reached = [...files].map((f) => f.slice(SRC.length + 1).split(sep).join('/'))
        expect(reached).toContain('lib/Others/AlertComp.svelte')
        expect(reached).not.toContain('ts/sourcemap.ts')
        expect(packages.has('source-map')).toBe(false)
    }, 60000)
})
