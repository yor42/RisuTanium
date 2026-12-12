// The Utility screen is a lazy chunk: nothing the entry reaches through static imports may pull it in, nor its `yaml` consumers.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { describe, expect, test } from 'vitest'

const SRC = resolve(__dirname, '..', '..')
const EXTS = ['', '.ts', '.svelte.ts', '.svelte', '.js', '/index.ts', '/index.svelte.ts', '/index.js']

// Static value imports and re-exports only: `import type`, `export type` and `import(...)` are not edges.
const STATIC_EDGE = /(?:^|[;\n}])\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/g

function resolveSpec(from: string, spec: string): string | null {
    const base = spec.startsWith('src/') ? join(SRC, spec.slice(4)) : spec.startsWith('.') ? resolve(dirname(from), spec) : null
    if (!base) return null
    for (const ext of EXTS) {
        const candidate = base + ext
        if (/\.(ts|svelte|js)$/.test(candidate) && existsSync(candidate) && !candidate.endsWith('/')) {
            try { if (readFileSync(candidate, 'utf8') !== undefined) return candidate } catch { /* directory */ }
        }
    }
    return null
}

function eagerGraph(): { files: Set<string>, packages: Set<string> } {
    const files = new Set<string>()
    const packages = new Set<string>()
    const queue = [join(SRC, 'main.ts')]
    while (queue.length) {
        const file = queue.pop()!
        if (files.has(file)) continue
        files.add(file)
        const text = readFileSync(file, 'utf8')
        for (const match of text.matchAll(STATIC_EDGE)) {
            const spec = match[1]
            const target = resolveSpec(file, spec)
            if (target) queue.push(target)
            else if (!spec.startsWith('.') && !spec.startsWith('src/')) packages.add(spec)
        }
    }
    return { files, packages }
}

describe('Utility screen leaves the eager module graph', () => {
    // Regression reproducer: fails on a base where DefaultChatScreen statically imports UtilityScreen.svelte.
    test('no static path from the entry reaches UtilityScreen.svelte or the yaml package', () => {
        const { files, packages } = eagerGraph()
        const reached = [...files].map((f) => f.slice(SRC.length + 1).split(sep).join('/'))
        expect(reached.length).toBeGreaterThan(200)
        expect(reached).toContain('lib/ChatScreens/DefaultChatScreen.svelte')
        expect(reached).not.toContain('lib/Utility/UtilityScreen.svelte')
        expect(packages.has('yaml')).toBe(false)
    })
})
