// The first-run Welcome flow is a lazy chunk: nothing the entry reaches through static imports may pull it in,
// nor the backup/restore stack that only it uses.
import { sep } from 'node:path'
import { describe, expect, test } from 'vitest'
import { SRC, eagerGraph } from '../Utility/eagerGraphKit'

describe('first-run Welcome flow leaves the eager module graph', () => {
    // Regression reproducer: fails on a base where App.svelte statically imports WelcomeRisu.svelte.
    test('no static path from the entry reaches WelcomeRisu.svelte or its restore stack', () => {
        const { files } = eagerGraph()
        const reached = [...files].map((f) => f.slice(SRC.length + 1).split(sep).join('/'))
        expect(reached.length).toBeGreaterThan(200)
        expect(reached).toContain('App.svelte')
        expect(reached).not.toContain('lib/Others/WelcomeRisu.svelte')
        expect(reached).not.toContain('ts/drive/settingsRestore.ts')
    }, 60000)
})
