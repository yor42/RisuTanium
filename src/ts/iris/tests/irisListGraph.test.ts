// @vitest-environment node
/**
 * The list suggestion's heavy modules (the proposal reader, the planner, the apply module and the Studio list ops behind
 * them) are loaded by dynamic import only: no static, value import path leads from the Iris sheet, the card, the Iris
 * client or the list tools to any of them. The graph is walked over the source text, so the walk does not run the app's
 * module bodies. The apply module is one of the heavy names, so only the dynamic import of the Iris apply reaches it.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

const ROOT = process.cwd()
const HEAVY = ['irisListProposal', 'irisListPlan', 'irisListApply', 'loreListOps', 'regexListOps']
const ENTRIES = [
    'src/lib/Others/IrisSheet.svelte',
    'src/lib/Others/IrisProposalCard.svelte',
    'src/ts/process/mcp/irisclient.ts',
    'src/ts/iris/irisListTools.ts',
    'src/ts/iris/irisListKind.ts',
]

function resolveImport(from: string, spec: string): string | null {
    const base = spec.startsWith('.') ? resolve(dirname(from), spec) : spec.startsWith('src/') ? resolve(ROOT, spec) : null
    if (base === null) return null
    for (const candidate of [base, `${base}.ts`, `${base}.svelte.ts`, `${base}.svelte`, resolve(base, 'index.ts')]) {
        if (existsSync(candidate) && /\.(ts|svelte)$/.test(candidate)) return candidate
    }
    return null
}

/** The static value imports and re-exports of one source file; `import type` and dynamic `import()` are not edges. */
function staticEdges(file: string): string[] {
    const text = readFileSync(file, 'utf8')
    const source = file.endsWith('.svelte') ? [...text.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((match) => match[1]).join('\n') : text
    const edges: string[] = []
    for (const match of source.matchAll(/^\s*(import|export)\s+(type\s+)?([^'";]*?\s+from\s+)?['"]([^'"]+)['"]/gm)) {
        if (match[2] !== undefined) continue
        edges.push(match[4])
    }
    return edges
}

function reachable(entry: string): { files: Set<string>, named: string[] } {
    const files = new Set<string>()
    const named: string[] = []
    const queue = [resolve(ROOT, entry)]
    while (queue.length > 0) {
        const file = queue.pop() as string
        if (files.has(file)) continue
        files.add(file)
        for (const spec of staticEdges(file)) {
            if (HEAVY.some((name) => spec.endsWith(`/${name}`) || spec === name)) named.push(`${file} -> ${spec}`)
            const next = resolveImport(file, spec)
            if (next !== null) queue.push(next)
        }
    }
    return { files, named }
}

describe('G4 the static graph of the Iris surfaces', () => {
    test('the walk finds the app\'s real edges: the client reaches the list tools and the sink', () => {
        const { files } = reachable('src/ts/process/mcp/irisclient.ts')
        expect([...files].some((file) => file.endsWith('irisListTools.ts'))).toBe(true)
        expect([...files].some((file) => file.endsWith('irisProposalSink.ts'))).toBe(true)
    })

    test.each(ENTRIES)('%s reaches none of the heavy list modules by a static value import', (entry) => {
        const { files, named } = reachable(entry)
        expect(named).toEqual([])
        expect([...files].filter((file) => HEAVY.some((name) => file.replace(/\.svelte\.ts$|\.ts$|\.svelte$/, '').endsWith(`/${name}`)))).toEqual([])
    })

    test('the leaf kind module has no value import at all', () => {
        expect(staticEdges(resolve(ROOT, 'src/ts/iris/irisListKind.ts'))).toEqual([])
    })
})
