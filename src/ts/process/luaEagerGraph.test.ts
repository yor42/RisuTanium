// The Lua engine is a lazy chunk: nothing the entry reaches through static imports may pull in the wasmoon package or the runtime module that loads it.
import { sep } from 'node:path'
import { describe, expect, test } from 'vitest'
import { SRC, eagerGraph } from '../../lib/Utility/eagerGraphKit'

describe('Lua engine leaves the eager module graph', () => {
    // Regression reproducer: fails on a base where scriptings.ts or luaTimeCap.ts statically imports a wasmoon value.
    test('no static path from the entry reaches wasmoon or luaRuntime.ts', () => {
        const { files, packages } = eagerGraph()
        const reached = [...files].map((f) => f.slice(SRC.length + 1).split(sep).join('/'))
        expect(reached).toContain('ts/process/scriptings.ts')
        expect(reached).toContain('ts/preloadErrorAlert.ts')
        expect(reached).not.toContain('ts/process/luaRuntime.ts')
        const wasmoonSpecs = [...packages].filter((p) => p === 'wasmoon' || p.startsWith('wasmoon/'))
        expect(wasmoonSpecs).toEqual(['wasmoon/dist/glue.wasm?url'])
    }, 60000)
})