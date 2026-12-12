// The markdown-it / KaTeX / stylesheet-scoper stack is a lazy chunk: nothing the entry reaches through static imports
// may pull it in.
import { sep } from 'node:path'
import { describe, expect, test } from 'vitest'
import { SRC, eagerGraph } from 'src/lib/Utility/eagerGraphKit'

describe('Renderer stack leaves the eager module graph', () => {
    // Regression reproducer: fails on a base where parser.svelte.ts statically imports the renderer packages.
    test('no static path from the entry reaches the renderer stack or its modules', () => {
        const { files, packages } = eagerGraph()
        const reached = [...files].map((f) => f.slice(SRC.length + 1).split(sep).join('/'))
        expect(reached).toContain('ts/parser/parser.svelte.ts')
        expect(reached).not.toContain('ts/parser/parserRender.ts')
        expect(reached).not.toContain('ts/parser/sceneBreak.ts')
        expect(['markdown-it', 'katex', 'postcss-selector-parser', '@adobe/css-tools'].filter((p) => packages.has(p))).toEqual([])
    }, 60000)
})