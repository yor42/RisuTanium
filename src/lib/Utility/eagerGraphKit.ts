// Walks the static import graph from the app entry: the modules and packages the first paint always loads.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'

export const SRC = resolve(__dirname, '..', '..')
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

/** `entry` is relative to `src`. */
export function eagerGraph(entry = 'main.ts'): { files: Set<string>, packages: Set<string> } {
    const files = new Set<string>()
    const packages = new Set<string>()
    const queue = [join(SRC, entry)]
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

